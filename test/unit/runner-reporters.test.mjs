import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  EXIT_CODES,
  loadCorpus,
  runCases,
} from '../../dist/core/index.js';
import {
  escapeXml,
  formatCliReport,
  formatJsonReport,
  formatJunitReport,
  formatReport,
} from '../../dist/reporters/index.js';

const SEED_PATH = path.resolve('corpus', 'hi-Deva.seed.json');

function makePassingMockAdapter() {
  return {
    id: 'mock-test-adapter',
    version: '0.0.1',
    capabilities: [
      'normalization',
      'grapheme',
      'truncation',
      'shaping',
      'editing',
      'fallback',
      'wrapping',
      'input',
    ],
    unicodeVersion: '18.0.0',
    environment: { test: true },
    probe(testCase) {
      if (testCase.oracle === 'observation') {
        return { kind: 'observation', message: 'Observed <raw> & "\' \x00 \x1b[31mANSI\x1b[0m' };
      }
      if (testCase.category === 'normalization' || testCase.category === 'truncation') {
        return { kind: 'assertion', actualScalars: [...testCase.expected.scalars] };
      }
      if (testCase.category === 'grapheme') {
        return {
          kind: 'assertion',
          actualScalarBoundaries: [...testCase.expected.scalarBoundaries],
        };
      }
      return { kind: 'unsupported' };
    },
  };
}

describe('runner exit-code contract and reporters', () => {
  it('refuses candidate cases in default stable mode', async () => {
    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    await assert.rejects(
      () => runCases(loaded.corpus.cases, makePassingMockAdapter(), { mode: 'stable' }),
      { code: 'STABLE_CORPUS_UNAVAILABLE', exitCode: EXIT_CODES.ERROR },
    );
  });

  it('rejects zero required selected cases in strict mode', async () => {
    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    await assert.rejects(
      () =>
        runCases(loaded.corpus.cases, makePassingMockAdapter(), {
          mode: 'seed-draft',
          categories: ['shaping'], // observation-only -> 0 required
        }),
      { code: 'ZERO_REQUIRED_CASES_SELECTED', exitCode: EXIT_CODES.ERROR },
    );
  });

  it('returns exit 0 when all required pass, keeps observations non-assertive, and produces deterministic bodyDigest', async () => {
    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    const reversed = [...loaded.corpus.cases].reverse();
    const r1 = await runCases(loaded.corpus.cases, makePassingMockAdapter(), {
      mode: 'seed-draft',
      corpusDigest: loaded.fileSha256,
    });
    const r2 = await runCases(reversed, makePassingMockAdapter(), {
      mode: 'seed-draft',
      corpusDigest: loaded.fileSha256,
    });

    assert.equal(r1.body.exitCode, EXIT_CODES.PASS);
    assert.equal(r1.body.summary.requiredCases, 15);
    assert.equal(r1.body.summary.requiredPassed, 15);
    assert.equal(r1.body.summary.optionalCases, 22);
    assert.equal(r1.body.summary.countsByVerdict.observation, 22);
    assert.equal(r1.bodyDigest, r2.bodyDigest);
    assert.deepEqual(
      r1.body.results.map((x) => x.id),
      r2.body.results.map((x) => x.id),
    );
  });

  it('returns exit 1 on required assertion failure and exit 2 takes precedence over exit 1', async () => {
    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    const failingAdapter = {
      ...makePassingMockAdapter(),
      probe(testCase) {
        if (testCase.id === 'NOR-001') {
          return { kind: 'assertion', actualScalars: ['0958'] }; // mismatch -> fail
        }
        return makePassingMockAdapter().probe(testCase);
      },
    };
    const rFail = await runCases(loaded.corpus.cases, failingAdapter, {
      mode: 'seed-draft',
    });
    assert.equal(rFail.body.exitCode, EXIT_CODES.FAIL);
    assert.equal(rFail.body.summary.requiredFailed, 1);

    // Now combine a failure AND an unsupported/error -> exit code 2 must win!
    const failAndErrorAdapter = {
      ...makePassingMockAdapter(),
      capabilities: ['normalization', 'truncation'], // grapheme missing -> unsupported
      probe(testCase) {
        if (testCase.id === 'NOR-001') {
          return { kind: 'assertion', actualScalars: ['0958'] }; // fail
        }
        return makePassingMockAdapter().probe(testCase);
      },
    };
    const rPrecedence = await runCases(loaded.corpus.cases, failAndErrorAdapter, {
      mode: 'seed-draft',
    });
    assert.equal(rPrecedence.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rPrecedence.body.summary.requiredFailed, 1);
    assert.ok(rPrecedence.body.summary.requiredIncomplete > 0);
  });

  it('reports version-mismatch with exit 2 under strictProfile when adapter Unicode version differs or is unknown', async () => {
    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    const oldAdapter = { ...makePassingMockAdapter(), unicodeVersion: '16.0.0' };
    const rMismatch = await runCases(loaded.corpus.cases, oldAdapter, {
      mode: 'seed-draft',
      categories: ['grapheme'],
      strictProfile: '18.0.0',
    });
    assert.equal(rMismatch.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rMismatch.body.summary.countsByVerdict['version-mismatch'], 7);
  });

  it('returns exit 130 on AbortSignal interruption', async () => {
    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(
      () =>
        runCases(loaded.corpus.cases, makePassingMockAdapter(), {
          mode: 'seed-draft',
          signal: ac.signal,
        }),
      { code: 'INTERRUPTED', exitCode: EXIT_CODES.INTERRUPTED },
    );
  });

  it('preserves XML attribute whitespace in diagnostic messages and adapter names', async () => {
    // XML parsers normalize raw TAB/LF/CR in attributes to spaces. Numeric
    // character references preserve the exact code points, including CRLF.
    const text = 'before\tक\nafter\r\n😀 & < > " \'';
    const expected = 'before&#x9;क&#xA;after&#xD;&#xA;😀 &amp; &lt; &gt; &quot; &apos;';
    assert.equal(escapeXml(text), expected);
    // A literal character-reference-shaped string must remain literal text.
    assert.equal(escapeXml('literal &#x9;'), 'literal &amp;#x9;');

    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    const cases = loaded.corpus.cases.filter(c => c.id === 'NOR-001' || c.id === 'SHP-001');
    const report = await runCases(cases, {
      ...makePassingMockAdapter(),
      id: 'Deva\tadapter\n1\r2',
      probe: c => ({
        kind: c.id === 'NOR-001' ? 'error' : 'observation',
        message: text,
      }),
    }, { mode: 'seed-draft' });
    const xml = formatJunitReport(report);
    assert.ok(xml.includes('name="adapterId" value="Deva&#x9;adapter&#xA;1&#xD;2"'));
    assert.ok(xml.includes(`<error message="${expected}" type="error">`));
    assert.ok(xml.includes(`<skipped message="${expected}" type="observation" />`));
    assert.equal(report.body.exitCode, EXIT_CODES.ERROR);
  });

  it('escapes XML 1.0 special chars and illegal control chars in JUnit and sanitizes CLI output', async () => {
    const escaped = escapeXml('<tag attr="x&\'y">\x00\x07\x0B\x1F\x7F</tag>');
    assert.ok(!escaped.includes('\x00'));
    assert.ok(!escaped.includes('\x07'));
    assert.ok(!escaped.includes('\x0B'));
    assert.ok(!escaped.includes('\x1F'));
    assert.ok(escaped.includes('&lt;tag attr=&quot;x&amp;&apos;y&quot;&gt;'));
    assert.ok(escaped.includes('[U+0000]'));

    const loaded = loadCorpus(SEED_PATH, { mode: 'seed-draft' });
    const report = await runCases(loaded.corpus.cases, makePassingMockAdapter(), {
      mode: 'seed-draft',
    });

    const jsonOut = formatJsonReport(report);
    const parsedJson = JSON.parse(jsonOut);
    assert.equal(parsedJson.bodyDigest, report.bodyDigest);

    const junitOut = formatJunitReport(report);
    assert.ok(junitOut.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(!junitOut.includes('\x00'));
    assert.ok(junitOut.includes('<skipped '));
    assert.ok(junitOut.includes('&lt;raw&gt; &amp; &quot;&apos;'));

    const cliOut = formatCliReport(report);
    assert.ok(!cliOut.includes('\x1b'));
    assert.ok(!cliOut.includes('\x00'));
    assert.equal(formatReport(report, 'json'), jsonOut);
    assert.equal(formatReport(report, 'junit'), junitOut);
    assert.equal(formatReport(report, 'cli'), cliOut);
  });
});
