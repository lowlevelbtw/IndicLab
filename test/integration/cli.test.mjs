import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CLI_PATH = path.resolve('dist', 'cli', 'index.js');

function runCliProc(args, cwd = process.cwd()) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

describe('CLI integration tests', () => {
  it('prints help and version with exit 0', () => {
    const h = runCliProc(['--help']);
    assert.equal(h.status, 0);
    assert.match(h.stdout, /IndicLab 0\.1\.0-alpha\.12/);
    assert.match(h.stdout, /--allow-seed-draft/);

    const v = runCliProc(['--version']);
    assert.equal(v.status, 0);
    assert.match(v.stdout, /^indiclab 0\.1\.0-alpha\.12/);
  });

  it('refuses an explicit nonmatching strict profile for native truncation policies', () => {
    const runtimeVersion = process.versions.unicode;
    assert.ok(runtimeVersion);
    const requestedVersion = runtimeVersion.startsWith('18.') ? '17.0.0' : '18.0.0';
    const res = runCliProc(['run','--allow-seed-draft','--category','truncation',
      '--strict-profile',requestedVersion,'--format','json']);
    assert.equal(res.status, 2);
    const report = JSON.parse(res.stdout);
    assert.equal(report.body.strictProfile, requestedVersion);
    assert.equal(report.body.summary.requiredPassed, 0);
    assert.equal(report.body.summary.requiredCases, 8);
    assert.equal(report.body.summary.countsByVerdict['version-mismatch'], 8);
  });

  it('refuses candidate corpus in default stable mode (exit 2) and allows --allow-seed-draft', () => {
    const refuseValidate = runCliProc(['validate']);
    assert.equal(refuseValidate.status, 2);
    assert.match(refuseValidate.stderr, /STABLE_CORPUS_UNAVAILABLE/);

    const refuseRun = runCliProc(['run']);
    assert.equal(refuseRun.status, 2);
    assert.match(refuseRun.stderr, /STABLE_CORPUS_UNAVAILABLE/);

    const okValidate = runCliProc(['validate', '--allow-seed-draft', '--corpus', path.resolve('corpus/hi-Deva.seed.json'), '--format', 'json']);
    assert.equal(okValidate.status, 0);
    const vJson = JSON.parse(okValidate.stdout);
    assert.equal(vJson.valid, true);
    assert.equal(vJson.caseCount, 37);
    assert.equal(vJson.reviewedCaseCount, 0);
  });

  it('lists sorted cases, verifies manifest assets, and executes run/report atomic outputs', () => {
    const listRes = runCliProc(['list', '--allow-seed-draft', '--corpus', path.resolve('corpus/hi-Deva.seed.json'), '--format', 'json']);
    assert.equal(listRes.status, 0);
    const listJson = JSON.parse(listRes.stdout);
    assert.equal(listJson.count, 37);
    assert.equal(listJson.cases[0].id, 'EDT-001'); // sorted ASCII order

    const assetsRes = runCliProc(['assets', 'verify']);
    assert.equal(assetsRes.status, 0);
    assert.match(assetsRes.stdout, /\[OK\] hi-Deva/);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-cli-test-'));
    try {
      const jsonOutPath = path.join(tmpDir, 'report.json');
      const xmlOutPath = path.join(tmpDir, 'report.xml');

      // Packet 01 stub adapter must exit 2 (incomplete/unsupported), never 0
      const runRes = runCliProc([
        'run',
        '--adapter', 'stub',
        '--allow-seed-draft',
        '--corpus', path.resolve('corpus/hi-Deva.seed.json'),
        '--format',
        'json',
        '--out',
        jsonOutPath,
        '--out-dir',
        tmpDir,
      ]);
      assert.equal(runRes.status, 2);
      const report = JSON.parse(fs.readFileSync(jsonOutPath, 'utf8'));
      assert.equal(report.body.summary.totalCases, 37);
      assert.equal(report.body.summary.requiredPassed, 0);
      assert.equal(report.body.summary.requiredIncomplete, 15);

      // Reformat saved report to JUnit XML
      const repRes = runCliProc([
        'report',
        '--input',
        jsonOutPath,
        '--format',
        'junit',
        '--out',
        xmlOutPath,
        '--out-dir',
        tmpDir,
      ]);
      assert.equal(repRes.status, 0);
      const xml = fs.readFileSync(xmlOutPath, 'utf8');
      assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
      assert.ok(xml.includes('<error '));
      assert.ok(xml.includes('<skipped '));

      // Reject path traversal on --out
      const travRes = runCliProc([
        'run',
        '--allow-seed-draft',
        '--out',
        '../escape.json',
        '--out-dir',
        tmpDir,
      ]);
      assert.equal(travRes.status, 2);
      assert.match(travRes.stderr, /PATH_TRAVERSAL/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects zero required selected cases, lab stable gate, and unknown commands with exit 2', () => {
    const zeroReq = runCliProc(['run', '--allow-seed-draft', '--category', 'shaping']);
    assert.equal(zeroReq.status, 2);
    assert.match(zeroReq.stderr, /ZERO_REQUIRED_CASES_SELECTED/);

    const labRes = runCliProc(['lab']);
    assert.equal(labRes.status, 2);
    assert.match(labRes.stderr, /STABLE_CORPUS_UNAVAILABLE/);

    const unk = runCliProc(['nonexistent']);
    assert.equal(unk.status, 2);
    assert.match(unk.stderr, /UNKNOWN_COMMAND/);
  });
});
