import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.env.INDICLAB_TEST_ROOT ?? process.cwd());
const core = await import(pathToFileURL(path.join(ROOT, 'dist', 'core', 'index.js')).href);
const reporters = await import(pathToFileURL(path.join(ROOT, 'dist', 'reporters', 'index.js')).href);

const {
  EXIT_CODES,
  assertNotOverwritingInput,
  canonicalJsonStringify,
  runCases,
  sanitizeTerminalText,
  sha256Hex,
  validateCorpus,
  validateRunReport,
} = core;
const { escapeXml } = reporters;

const SEED_PATH = path.join(ROOT, 'corpus', 'hi-Deva.seed.json');

function readSeed() {
  return JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
}

function makeGraphemeCase() {
  return structuredClone(readSeed().cases.find((c) => c.id === 'GRA-001'));
}

function makeAdapter(overrides = {}) {
  return {
    id: 'alpha3-hardening-mock',
    version: '0.0.1',
    capabilities: ['grapheme'],
    unicodeVersion: '18.0.0',
    environment: { test: true },
    probe() {
      return { kind: 'assertion', actualScalarBoundaries: [0, 4] };
    },
    ...overrides,
  };
}

describe('Packet 01 alpha.3 Deep Hardening Regressions', () => {
  it('canonicalJsonStringify rejects cycles, non-finite numbers, BigInt, and non-plain objects (Date/Map/Set/RegExp)', () => {
    const cyc = {};
    cyc.self = cyc;
    assert.throws(() => canonicalJsonStringify(cyc), { code: 'CYCLIC_DATA' });
    assert.throws(() => canonicalJsonStringify(NaN), { code: 'NON_JSON_VALUE' });
    assert.throws(() => canonicalJsonStringify(Infinity), { code: 'NON_JSON_VALUE' });
    assert.throws(() => canonicalJsonStringify(1n), { code: 'NON_JSON_VALUE' });
    assert.throws(() => canonicalJsonStringify(new Date()), { code: 'NON_JSON_VALUE' });
    assert.throws(() => canonicalJsonStringify(new Map()), { code: 'NON_JSON_VALUE' });
    assert.throws(() => canonicalJsonStringify(/abc/), { code: 'NON_JSON_VALUE' });
  });

  it('validateRunReport rejects loose timestamps, category/oracle mismatch, unpaired surrogates in message, and invalid environment values', async () => {
    const c = makeGraphemeCase();
    const base = await runCases([c], makeAdapter(), { mode: 'seed-draft' });

    // 1. Loose non-ISO-8601 generatedAt
    const looseTs = structuredClone(base);
    looseTs.generatedAt = '2026';
    assert.equal(validateRunReport(looseTs).valid, false);

    // 2. Category/oracle mismatch even with recomputed bodyDigest
    const badOracle = structuredClone(base);
    badOracle.body.results[0].oracle = 'policy-candidate';
    badOracle.bodyDigest = sha256Hex(canonicalJsonStringify(badOracle.body));
    assert.equal(validateRunReport(badOracle).valid, false);

    // 3. Unpaired surrogate in result.message even with recomputed bodyDigest
    const badMsg = structuredClone(base);
    badMsg.body.results[0].message = 'bad \uD800 surrogate';
    badMsg.bodyDigest = sha256Hex(canonicalJsonStringify(badMsg.body));
    assert.equal(validateRunReport(badMsg).valid, false);

    // 4. Non-plain/invalid env value
    const badEnv = structuredClone(base);
    badEnv.body.adapter.environment = { nested: { bad: true } };
    badEnv.bodyDigest = sha256Hex(canonicalJsonStringify(badEnv.body));
    assert.equal(validateRunReport(badEnv).valid, false);
  });

  it('runner rejects non-plain observation objects, invalid adapter.environment, non-ascending boundaries, and explicit empty filters', async () => {
    const c = makeGraphemeCase();

    // Date in observations -> error verdict (exit 2)
    const rDate = await runCases(
      [c],
      makeAdapter({
        probe: () => ({
          kind: 'assertion',
          actualScalarBoundaries: [0, 4],
          observations: { when: new Date() },
        }),
      }),
      { mode: 'seed-draft' },
    );
    assert.equal(rDate.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rDate.body.results[0].verdict, 'error');

    // Non-ascending boundaries -> error verdict (not fail)
    const rNonAsc = await runCases(
      [c],
      makeAdapter({
        probe: () => ({
          kind: 'assertion',
          actualScalarBoundaries: [0, 0, 4],
        }),
      }),
      { mode: 'seed-draft' },
    );
    assert.equal(rNonAsc.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rNonAsc.body.results[0].verdict, 'error');

    // Invalid adapter.environment -> INVALID_ADAPTER
    await assert.rejects(
      () => runCases([c], makeAdapter({ environment: { bad: 1n } }), { mode: 'seed-draft' }),
      { code: 'INVALID_ADAPTER', exitCode: EXIT_CODES.ERROR },
    );

    // Explicit empty caseIds / categories arrays rejected
    await assert.rejects(
      () => runCases([c], makeAdapter(), { mode: 'seed-draft', caseIds: [] }),
      { code: 'INVALID_CASE_FILTER', exitCode: EXIT_CODES.ERROR },
    );
    await assert.rejects(
      () => runCases([c], makeAdapter(), { mode: 'seed-draft', categories: [] }),
      { code: 'INVALID_CATEGORY_FILTER', exitCode: EXIT_CODES.ERROR },
    );
  });

  it('escapeXml replaces lone UTF-16 surrogates while preserving valid astral surrogate pairs', () => {
    const escaped = escapeXml('A😀\uD800B\uDC00C');
    assert.ok(escaped.includes('😀'));
    assert.ok(escaped.includes('[U+D800]'));
    assert.ok(escaped.includes('[U+DC00]'));
  });

  it('sanitizeTerminalText neutralizes bidi override controls while preserving ZWJ/ZWNJ', () => {
    const cleaned = sanitizeTerminalText('क\u094D\u200Cष\u202Espoof\u2066iso\u061C');
    assert.ok(cleaned.includes('\u200C')); // ZWNJ preserved
    assert.ok(!cleaned.includes('\u202E')); // RLO stripped
    assert.ok(!cleaned.includes('\u2066')); // LRI stripped
    assert.ok(!cleaned.includes('\u061C')); // ALM stripped
  });

  it('assertNotOverwritingInput detects hardlink aliases to protected input files', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-hardlink-'));
    try {
      const orig = path.join(tmp, 'input.json');
      const alias = path.join(tmp, 'alias.json');
      fs.writeFileSync(orig, '{}');
      fs.linkSync(orig, alias);
      assert.throws(() => assertNotOverwritingInput(alias, [orig]), {
        code: 'OVERWRITE_INPUT_REFUSED',
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('validateCorpus rejects malformed https:// URLs without hostname', () => {
    const bad = readSeed();
    bad.cases[0].source = 'https://';
    const res = validateCorpus(bad);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === 'INVALID_SOURCE'));
  });
});
