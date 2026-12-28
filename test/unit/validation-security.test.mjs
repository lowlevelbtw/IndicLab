import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadCorpus,
  resolveSafePath,
  safeJsonParse,
  sanitizeTerminalText,
  validateCorpus,
  verifyManifestAssets,
  writeFileAtomic,
} from '../../dist/core/index.js';

const SEED_PATH = path.resolve('corpus', 'hi-Deva.seed.json');
const MANIFEST_PATH = path.resolve('corpus', 'manifest.seed.json');

function readSeedClone() {
  return JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
}

describe('validation and security guardrails', () => {
  it('validates the bundled hi-Deva seed corpus and manifest SHA-256', () => {
    const raw = readSeedClone();
    const res = validateCorpus(raw);
    assert.equal(res.valid, true, JSON.stringify(res.errors));
    assert.equal(res.corpus?.cases.length, 37);

    const manifestRes = verifyManifestAssets(MANIFEST_PATH);
    assert.equal(manifestRes.valid, true, JSON.stringify(manifestRes.checks));
    assert.equal(manifestRes.checks[0]?.hashMatch, true);
    assert.equal(manifestRes.checks[0]?.caseCountMatch, true);
  });

  it('rejects invalid schema, unsupported versions, duplicates, and scalar surrogates', () => {
    // Unsupported schemaVersion
    const badVer = readSeedClone();
    badVer.schemaVersion = 2;
    const rVer = validateCorpus(badVer);
    assert.equal(rVer.valid, false);
    assert.ok(rVer.errors.some((e) => e.code === 'UNSUPPORTED_SCHEMA_VERSION'));

    // Unsupported profile
    const badProf = readSeedClone();
    badProf.profile = 'ta-Taml';
    const rProf = validateCorpus(badProf);
    assert.equal(rProf.valid, false);
    assert.ok(rProf.errors.some((e) => e.code === 'UNSUPPORTED_PROFILE'));

    // Additional root property
    const extraProp = readSeedClone();
    extraProp.unexpected = true;
    const rExtra = validateCorpus(extraProp);
    assert.equal(rExtra.valid, false);
    assert.ok(rExtra.errors.some((e) => e.code === 'ADDITIONAL_PROPERTY'));

    // Duplicate case ID
    const dup = readSeedClone();
    dup.cases.push({ ...dup.cases[0] });
    const rDup = validateCorpus(dup);
    assert.equal(rDup.valid, false);
    assert.ok(rDup.errors.some((e) => e.code === 'DUPLICATE_CASE_ID'));

    // Scalar surrogate in case.scalars
    const surr = readSeedClone();
    surr.cases[0].scalars = ['D800'];
    const rSurr = validateCorpus(surr);
    assert.equal(rSurr.valid, false);
    assert.ok(rSurr.errors.some((e) => e.code === 'SCALAR_SURROGATE'));

    // Semantic grapheme boundary mismatch
    const badGra = readSeedClone();
    const graCase = badGra.cases.find((c) => c.id === 'GRA-001');
    graCase.expected.scalarBoundaries = [0, 3]; // scalarCount is 4
    const rGra = validateCorpus(badGra);
    assert.equal(rGra.valid, false);
    assert.ok(rGra.errors.some((e) => e.code === 'INVALID_BOUNDARY_END'));

    // Semantic truncation exceeds budget
    const badTru = readSeedClone();
    const truCase = badTru.cases.find((c) => c.id === 'TRU-001');
    truCase.expected.scalars = ['0915']; // 3 UTF-8 bytes > budget 1
    const rTru = validateCorpus(badTru);
    assert.equal(rTru.valid, false);
    assert.ok(rTru.errors.some((e) => e.code === 'TRUNCATION_EXCEEDS_BUDGET'));

    // Semantic truncation not a prefix
    const badPrefix = readSeedClone();
    const truCase2 = badPrefix.cases.find((c) => c.id === 'TRU-002');
    truCase2.expected.scalars = ['092E']; // not prefix of 0915 093F 092E
    const rPre = validateCorpus(badPrefix);
    assert.equal(rPre.valid, false);
    assert.ok(rPre.errors.some((e) => e.code === 'TRUNCATION_NOT_PREFIX'));
  });

  it('rejects oversize JSON, excessive depth, malformed JSON, and prototype pollution keys', () => {
    assert.throws(() => safeJsonParse(''), { code: 'INVALID_JSON' });
    assert.throws(() => safeJsonParse('{not json'), { code: 'INVALID_JSON' });

    // Oversize input against custom ceiling
    const big = JSON.stringify({ a: 'x'.repeat(2048) });
    assert.throws(() => safeJsonParse(big, { maxJsonBytes: 512 }), {
      code: 'INPUT_TOO_LARGE',
    });

    // Excessive nesting depth
    const deep = '['.repeat(40) + ']'.repeat(40);
    assert.throws(() => safeJsonParse(deep, { maxJsonDepth: 16 }), {
      code: 'JSON_DEPTH_EXCEEDED',
    });

    // Prototype pollution keys in raw JSON
    assert.throws(
      () => safeJsonParse('{"__proto__":{"polluted":true}}'),
      { code: 'PROTOTYPE_POLLUTION_KEY' },
    );
    assert.throws(
      () => safeJsonParse('{"nested":{"constructor":{"prototype":{}}}}'),
      { code: 'PROTOTYPE_POLLUTION_KEY' },
    );
    assert.throws(
      () => safeJsonParse('{"prototype":{}}'),
      { code: 'PROTOTYPE_POLLUTION_KEY' },
    );

    // Prototype key passed in-memory to validateCorpus
    const pollutedObj = JSON.parse('{"schemaVersion":1,"constructor":{}}');
    const rPol = validateCorpus(pollutedObj);
    assert.equal(rPol.valid, false);
    assert.ok(rPol.errors.some((e) => e.code === 'PROTOTYPE_POLLUTION_KEY'));
  });

  it('rejects path traversal, null bytes, symlink escapes, and overwriting input files', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-sec-'));
    const safeDir = path.join(tmpRoot, 'safe');
    const outsideDir = path.join(tmpRoot, 'outside');
    fs.mkdirSync(safeDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    const outsideFile = path.join(outsideDir, 'secret.json');
    fs.writeFileSync(outsideFile, '{}');
    const symlinkInside = path.join(safeDir, 'escape.json');
    fs.symlinkSync(outsideFile, symlinkInside);

    try {
      assert.throws(() => resolveSafePath('../outside/secret.json', safeDir), {
        code: 'PATH_TRAVERSAL',
      });
      assert.throws(() => resolveSafePath('foo\0bar.json', safeDir), {
        code: 'PATH_TRAVERSAL',
      });
      assert.throws(() => resolveSafePath('escape.json', safeDir, { mustExist: true }), {
        code: 'SYMLINK_ESCAPE',
      });

      // Atomic write refuses symlink target and refuses overwriting input
      assert.throws(
        () => writeFileAtomic('escape.json', 'hi', { baseDir: safeDir }),
        { code: 'SYMLINK_ESCAPE' },
      );
      const inputFile = path.join(safeDir, 'in.json');
      fs.writeFileSync(inputFile, '{}');
      assert.throws(
        () =>
          writeFileAtomic('in.json', 'overwrite', {
            baseDir: safeDir,
            inputPaths: [inputFile],
          }),
        { code: 'OVERWRITE_INPUT_REFUSED' },
      );

      // Default stable mode refuses seed corpus
      assert.throws(() => loadCorpus(SEED_PATH), {
        code: 'STABLE_CORPUS_UNAVAILABLE',
      });
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('strips ANSI escape sequences and control characters for terminal output', () => {
    const hostile = 'Hello \x1b[31mRED\x1b[0m \x00 \x07 World';
    const clean = sanitizeTerminalText(hostile);
    assert.ok(!clean.includes('\x1b'));
    assert.ok(!clean.includes('\x00'));
    assert.ok(!clean.includes('\x07'));
    assert.ok(clean.includes('Hello RED'));
  });
});
