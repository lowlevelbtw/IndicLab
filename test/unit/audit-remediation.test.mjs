import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { runBoundedOperation } from '../helpers/bounded-operation.mjs';

const ROOT = path.resolve(process.env.INDICLAB_TEST_ROOT ?? process.cwd());
const core = await import(pathToFileURL(path.join(ROOT, 'dist', 'core', 'index.js')).href);
const reporters = await import(pathToFileURL(path.join(ROOT, 'dist', 'reporters', 'index.js')).href);

const {
  EXIT_CODES,
  canonicalJsonStringify,
  loadCorpus,
  runCases,
  safeJsonParse,
  sha256Hex,
  validateCorpus,
  validateManifest,
  verifyManifestAssets,
  writeFileAtomic,
} = core;
const { formatCliReport, formatReport } = reporters;

const SEED_PATH = path.join(ROOT, 'corpus', 'hi-Deva.seed.json');
const MANIFEST_PATH = path.join(ROOT, 'corpus', 'manifest.seed.json');

function readSeed() {
  return JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
}

function runCliProc(args, timeout = 3000, options) {
  return runBoundedOperation(ROOT, { kind: 'cli', args }, timeout, options);
}

function makeGraphemeCase() {
  return structuredClone(readSeed().cases.find((c) => c.id === 'GRA-001'));
}

function makeAdapter(overrides = {}) {
  return {
    id: 'audit-regression-mock',
    version: '0.0.1',
    capabilities: ['grapheme', 'normalization', 'truncation', 'shaping'],
    unicodeVersion: '18.0.0',
    environment: { test: true },
    probe(c) {
      if (c.category === 'grapheme') {
        return { kind: 'assertion', actualScalarBoundaries: [0, 4] };
      }
      if (c.category === 'normalization' || c.category === 'truncation') {
        return { kind: 'assertion', actualScalars: [...c.expected.scalars] };
      }
      return { kind: 'observation', message: 'obs' };
    },
    ...overrides,
  };
}

describe('Packet 01 Independent Audit Remediation (ILAB-01..ILAB-12)', () => {
  it('ILAB-01: unconditionally refuses stable mode even with forged review="approved", rejects invalid mode, unknown caseIds, and zero-required runs', async () => {
    const c = makeGraphemeCase();
    await assert.rejects(
      () => runCases([{ ...c, review: 'approved' }], makeAdapter()),
      { code: 'STABLE_CORPUS_UNAVAILABLE', exitCode: EXIT_CODES.ERROR },
    );

    await assert.rejects(
      () => runCases([c], makeAdapter(), { mode: 'typo' }),
      { code: 'INVALID_MODE', exitCode: EXIT_CODES.ERROR },
    );

    assert.throws(
      () => loadCorpus(SEED_PATH, { mode: 'typo' }),
      { code: 'INVALID_MODE', exitCode: EXIT_CODES.ERROR },
    );

    await assert.rejects(
      () => runCases([c], makeAdapter(), { mode: 'seed-draft', caseIds: ['NOPE'], strictZeroSelected: false }),
      { exitCode: EXIT_CODES.ERROR },
    );

    await assert.rejects(
      () => runCases([c], makeAdapter(), { mode: 'seed-draft', caseIds: ['GRA-001', 'NOPE'] }),
      { code: 'UNKNOWN_CASE_ID', exitCode: EXIT_CODES.ERROR },
    );

    // Direct malformed case and duplicate IDs rejected at runCases boundary
    await assert.rejects(
      () => runCases([c, c], makeAdapter(), { mode: 'seed-draft' }),
      { code: 'CORPUS_VALIDATION_FAILED', exitCode: EXIT_CODES.ERROR },
    );
  });

  it('ILAB-02: binds grapheme oracle version to case.expected.unicode (18.0.0) and rejects mismatched/unknown/contradictory versions', async () => {
    const c = makeGraphemeCase();

    // P03: oracle 18.0.0 vs adapter 16.0.0 + strictProfile 16.0.0 -> version-mismatch (exit 2)
    const r16 = await runCases([c], makeAdapter({ unicodeVersion: '16.0.0' }), {
      mode: 'seed-draft',
      strictProfile: '16.0.0',
    });
    assert.equal(r16.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(r16.body.results[0].verdict, 'version-mismatch');

    // P04: unknown adapter Unicode version without strictProfile -> version-mismatch (exit 2)
    const rUnknown = await runCases([c], makeAdapter({ unicodeVersion: null }), {
      mode: 'seed-draft',
    });
    assert.equal(rUnknown.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rUnknown.body.results[0].verdict, 'version-mismatch');

    // Compatible 18.0 normalized to 18.0.0 -> pass (exit 0)
    const rCompat = await runCases([c], makeAdapter({ unicodeVersion: '18.0' }), {
      mode: 'seed-draft',
    });
    assert.equal(rCompat.body.exitCode, EXIT_CODES.PASS);
    assert.equal(rCompat.body.results[0].verdict, 'pass');

    // Contradictory strictProfile 17.0.0 vs adapter 18.0.0 & oracle 18.0.0 -> version-mismatch (exit 2)
    const rContra = await runCases([c], makeAdapter({ unicodeVersion: '18.0.0' }), {
      mode: 'seed-draft',
      strictProfile: '17.0.0',
    });
    assert.equal(rContra.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rContra.body.results[0].verdict, 'version-mismatch');
  });

  it('ILAB-03: prevents adapter mutation of oracle/expected and validates adapter outputs and corpusDigest', async () => {
    const c = makeGraphemeCase();
    const expectedDigest = sha256Hex(canonicalJsonStringify(c));

    // P05: adapter attempts to mutate expected.scalarBoundaries
    const mutatingAdapter = makeAdapter({
      probe(x) {
        x.expected.scalarBoundaries = [0, 1, 4];
        return { kind: 'assertion', actualScalarBoundaries: [0, 1, 4] };
      },
    });
    const rMut = await runCases([c], mutatingAdapter, { mode: 'seed-draft' });
    assert.equal(rMut.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rMut.body.results[0].verdict, 'error');
    assert.deepEqual(rMut.body.results[0].expected.scalarBoundaries, [0, 4]);
    assert.equal(rMut.body.results[0].caseDigest, expectedDigest);
    assert.deepEqual(c.expected.scalarBoundaries, [0, 4]);

    // Malformed adapter boundary output -> error (exit 2)
    const badOutAdapter = makeAdapter({
      probe() {
        return { kind: 'assertion', actualScalarBoundaries: [-1, 4.5] };
      },
    });
    const rBadOut = await runCases([c], badOutAdapter, { mode: 'seed-draft' });
    assert.equal(rBadOut.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rBadOut.body.results[0].verdict, 'error');

    // Arbitrary non-SHA256 corpusDigest rejected
    await assert.rejects(
      () => runCases([c], makeAdapter(), { mode: 'seed-draft', corpusDigest: 'not-a-hash' }),
      { code: 'INVALID_CORPUS_DIGEST', exitCode: EXIT_CODES.ERROR },
    );
  });

  it('ILAB-04: rejects contradictory manifest review/stable claims, mismatched language/script, extra fields, and duplicate packs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-ilab04-'));
    try {
      const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
      fs.copyFileSync(SEED_PATH, path.join(tmp, m.packs[0].file));

      // P06: forged stable/reviewed manifest
      const forged = structuredClone(m);
      forged.mode = 'stable';
      forged.reviewed = true;
      forged.packs[0].status = 'stable';
      forged.packs[0].reviewedCaseCount = 999;
      forged.packs[0].nativeReviewerApprovals = 999;
      fs.writeFileSync(path.join(tmp, 'manifest-forged.json'), JSON.stringify(forged));
      assert.throws(() => verifyManifestAssets(path.join(tmp, 'manifest-forged.json')), {
        code: 'MANIFEST_VALIDATION_FAILED',
      });

      // Mismatched language/script & extra key & duplicate packs
      const badLang = structuredClone(m);
      badLang.packs[0].language = 'mr';
      assert.equal(validateManifest(badLang).valid, false);

      const extraKey = structuredClone(m);
      extraKey.extra = 'nope';
      assert.equal(validateManifest(extraKey).valid, false);

      const dupPack = structuredClone(m);
      dupPack.packs.push(structuredClone(m.packs[0]));
      assert.equal(validateManifest(dupPack).valid, false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ILAB-05: rejects tampered reports (stale or recomputed digest) across json/cli/junit and strips ESC from all CLI fields', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-ilab05-'));
    try {
      const r = await runCliProc(['run', '--allow-seed-draft', '--format', 'json']);
      assert.equal(r.status, 2);
      const validReport = JSON.parse(r.stdout);

      // P07: tamper mode, summary, exitCode, and inject ESC in verdict
      const tampered = structuredClone(validReport);
      tampered.body.mode = 'stable';
      tampered.body.summary.requiredPassed = 15;
      tampered.body.exitCode = 0;
      tampered.body.results[0].verdict = 'pass\u001b[2J';
      const tamperedPath = path.join(tmp, 'tampered.json');
      fs.writeFileSync(tamperedPath, JSON.stringify(tampered));

      for (const fmt of ['json', 'cli', 'junit']) {
        const out = await runCliProc(['report', '--input', tamperedPath, '--format', fmt]);
        assert.equal(out.status, 2, `Tampered report must fail for ${fmt}`);
        assert.equal(out.stdout.includes('\u001b'), false);
      }

      // Contradictory summary EVEN WITH recomputed bodyDigest must still be rejected
      const recomputed = structuredClone(validReport);
      recomputed.body.summary.requiredPassed = 15;
      recomputed.bodyDigest = sha256Hex(canonicalJsonStringify(recomputed.body));
      const recomputedPath = path.join(tmp, 'recomputed.json');
      fs.writeFileSync(recomputedPath, JSON.stringify(recomputed));
      const outRecomp = await runCliProc(['report', '--input', recomputedPath, '--format', 'json']);
      assert.equal(outRecomp.status, 2);

      // Direct formatCliReport must escape ESC even if passed an unsanitized object
      const cliStr = formatCliReport(tampered);
      assert.equal(cliStr.includes('\u001b'), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ILAB-06: rejects POSIX FIFOs without hanging and rejects oversized sparse regular files', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-ilab06-'));
    try {
      const fifoPath = path.join(tmp, 'fifo');
      const mk = spawnSync('mkfifo', [fifoPath]);
      assert.equal(mk.status, 0);

      const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
      m.packs[0].file = 'fifo';
      const manifestFifo = path.join(tmp, 'manifest.json');
      fs.writeFileSync(manifestFifo, JSON.stringify(m));

      // P09: neither assets verify nor report --input may hang on FIFO
      const assetFifo = await runCliProc(['assets', 'verify', '--manifest', manifestFifo], 1500);
      assert.equal(assetFifo.error, undefined, 'assets verify hung on FIFO');
      assert.equal(assetFifo.status, 2);
      assert.match(assetFifo.stdout, /not a regular file/);

      const reportFifo = await runCliProc(['report', '--input', fifoPath], 1500);
      assert.equal(reportFifo.error, undefined, 'report --input hung on FIFO');
      assert.equal(reportFifo.status, 2);
      assert.match(reportFifo.stderr, /INVALID_FILE/);

      // Direct production file-reader API stays independently watchdog-bounded.
      const directFifo = await runBoundedOperation(ROOT, {kind: 'readRegular', file: fifoPath}, 1500);
      assert.equal(directFifo.status, 2);
      assert.equal(directFifo.errorCode, 'INVALID_FILE');

      // Oversize sparse regular file (11 MiB > 10 MiB limit) rejected cleanly
      const sparsePath = path.join(tmp, 'sparse.json');
      const fd = fs.openSync(sparsePath, 'w');
      fs.ftruncateSync(fd, 11 * 1024 * 1024);
      fs.closeSync(fd);
      const bigRep = await runCliProc(['report', '--input', sparsePath], 1500);
      assert.equal(bigRep.status, 2);
      assert.match(bigRep.stderr, /INPUT_TOO_LARGE/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ILAB-06 watchdog control: slow startup is distinct from a stuck operation', async () => {
    // Deliberately exceed the old whole-child 1500 ms startup+operation budget
    // while retaining a separate 1500 ms actual-operation watchdog.
    const delayed = await runCliProc(['--version'], 1500, {startupDelayMs:1750});
    assert.equal(delayed.status, 0);
    assert.ok(delayed.startupMs >= 1750);
    assert.ok(delayed.operationMs <= 1500);
    // An operation genuinely stalled after readiness is still killed.
    await assert.rejects(() => runBoundedOperation(ROOT,{kind:'hold'},100),/operation exceeded 100 ms after ready/);
  });

  it('ILAB-07: rejects internal, dangling, and parent-directory symlinks in writeFileAtomic without clobbering referent', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-ilab07-'));
    try {
      // P08: internal symlink inside baseDir
      const victim = path.join(tmp, 'victim.txt');
      const link = path.join(tmp, 'link.txt');
      fs.writeFileSync(victim, 'original');
      fs.symlinkSync(victim, link);
      assert.throws(() => writeFileAtomic(link, 'changed', { baseDir: tmp }), {
        code: 'SYMLINK_ESCAPE',
      });
      assert.equal(fs.readFileSync(victim, 'utf8'), 'original');

      // Dangling symlink inside baseDir
      const dangling = path.join(tmp, 'dangling.txt');
      fs.symlinkSync(path.join(tmp, 'nonexistent.txt'), dangling);
      assert.throws(() => writeFileAtomic(dangling, 'changed', { baseDir: tmp }), {
        code: 'SYMLINK_ESCAPE',
      });

      // Symlinked parent directory inside baseDir
      const realSub = path.join(tmp, 'realSub');
      const linkSub = path.join(tmp, 'linkSub');
      fs.mkdirSync(realSub);
      fs.symlinkSync(realSub, linkSub);
      assert.throws(
        () => writeFileAtomic(path.join(linkSub, 'out.txt'), 'changed', { baseDir: tmp }),
        { code: 'SYMLINK_ESCAPE' },
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ILAB-08: rejects invalid UTF-8 bytes and unpaired UTF-16 surrogates in JSON without silent replacement', () => {
    // P10: invalid UTF-8 byte 0xff
    const badBuf = Buffer.concat([
      Buffer.from('{"purpose":"'),
      Buffer.from([0xff]),
      Buffer.from('"}'),
    ]);
    assert.throws(() => safeJsonParse(badBuf), { code: 'INVALID_UTF8' });

    // Unpaired UTF-16 surrogate in JSON escape
    assert.throws(() => safeJsonParse('{"purpose":"\\uD800"}'), {
      code: 'INVALID_UTF8',
    });
  });

  it('ILAB-09: counts JSON Schema string length by Unicode code points (accepts 300 astral chars, rejects 513)', () => {
    const corpusOk = readSeed();
    corpusOk.cases[0].purpose = '😀'.repeat(300); // 600 UTF-16 code units, 300 code points <= 512
    assert.equal(validateCorpus(corpusOk).valid, true);

    const corpusTooLong = readSeed();
    corpusTooLong.cases[0].purpose = '😀'.repeat(513); // 513 code points > 512
    const res = validateCorpus(corpusTooLong);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === 'INVALID_PURPOSE'));
  });

  it('ILAB-10: package.json marks private:true and includes referenced license doc in files', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.private, true);
    assert.ok(Array.isArray(pkg.files) && pkg.files.includes('docs/04-corpus-review.md'));
  });

  it('ILAB-12 & CLI consistency: bounds observations/outputs, handles cancellation on rejection, and rejects conflicting CLI flags', async () => {
    const c = makeGraphemeCase();

    // Cyclic observations -> error (exit 2)
    const cyclic = {};
    cyclic.self = cyclic;
    const rCyc = await runCases([c], makeAdapter({ probe: () => ({ kind: 'assertion', actualScalarBoundaries: [0, 4], observations: cyclic }) }), {
      mode: 'seed-draft',
    });
    assert.equal(rCyc.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rCyc.body.results[0].verdict, 'error');

    // Oversized observations -> error (exit 2)
    const rHugeObs = await runCases(
      [c],
      makeAdapter({
        probe: () => ({
          kind: 'assertion',
          actualScalarBoundaries: [0, 4],
          observations: { big: 'x'.repeat(70 * 1024) },
        }),
      }),
      { mode: 'seed-draft' },
    );
    assert.equal(rHugeObs.body.exitCode, EXIT_CODES.ERROR);
    assert.equal(rHugeObs.body.results[0].verdict, 'error');

    // formatReport enforces maxOutputBytes before stdout/file write
    const okRep = await runCases([c], makeAdapter(), { mode: 'seed-draft' });
    assert.throws(() => formatReport(okRep, 'json', { maxOutputBytes: 64 }), {
      code: 'OUTPUT_TOO_LARGE',
    });

    // Cancellation during probe rejection -> INTERRUPTED (130), not normal error verdict
    const ac = new AbortController();
    await assert.rejects(
      () =>
        runCases(
          [c],
          makeAdapter({
            probe() {
              ac.abort();
              throw new Error('aborted during probe');
            },
          }),
          { mode: 'seed-draft', signal: ac.signal },
        ),
      { code: 'INTERRUPTED', exitCode: EXIT_CODES.INTERRUPTED },
    );

    // CLI consistency checks
    assert.equal((await runCliProc(['validate', '--allow-seed-draft', '--profile', 'ta-Taml'])).status, 2);
    assert.equal((await runCliProc(['validate', '--allow-seed-draft', '--category', 'grapheme'])).status, 2);
    const listOne = await runCliProc(['list', '--allow-seed-draft', '--case', 'GRA-001', '--format', 'json']);
    assert.equal(listOne.status, 0);
    assert.equal(JSON.parse(listOne.stdout).count, 1);
    assert.equal((await runCliProc(['list', '--allow-seed-draft', '--case', 'NOPE'])).status, 2);
  });
});
