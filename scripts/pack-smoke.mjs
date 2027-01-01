import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const projectRoot = process.cwd();
const npmCli = process.env.npm_execpath;
function npmRun(args, cwd) {
  if (npmCli && fs.existsSync(npmCli)) return spawnSync(process.execPath,[npmCli,...args],{cwd,encoding:'utf8'});
  if (process.platform === 'win32') throw new Error('Run this script via npm run pack:smoke on Windows.');
  return spawnSync('npm',args,{cwd,encoding:'utf8'});
}
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'indiclab-pack-smoke-'));
const consumerDir = path.join(tmpDir, 'consumer');
fs.mkdirSync(consumerDir, { recursive: true });

try {
  // 1. Pack tarball from workspace
  const packRes = npmRun(['pack', '--pack-destination', tmpDir], projectRoot);
  assert.equal(packRes.status, 0, `npm pack failed: ${packRes.stderr}`);
  const tarballName = packRes.stdout.trim().split('\n').pop()?.trim();
  assert.ok(tarballName && path.basename(tarballName) === tarballName && tarballName.endsWith('.tgz'), `Unexpected npm pack output: ${packRes.stdout}`);
  const tarballPath = path.join(tmpDir, tarballName);
  console.log(`Packed tarball: ${tarballName} (${fs.statSync(tarballPath).size} bytes)`);

  // 2. Install tarball in isolated consumer directory (no network needed: 0 runtime deps)
  fs.writeFileSync(
    path.join(consumerDir, 'package.json'),
    JSON.stringify({ name: 'indiclab-consumer-smoke', version: '0.0.0', type: 'module', private: true }, null, 2),
  );
  const installRes = npmRun(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarballPath], consumerDir);
  assert.equal(installRes.status, 0, `Consumer npm install failed: ${installRes.stderr}`);

  // Verify project license, historical corpus-governance document and third-party NOTICE.
  const installedRoot = path.join(consumerDir, 'node_modules', 'indiclab');
  assert.ok(
    fs.existsSync(path.join(installedRoot, 'docs', '04-corpus-review.md')),
    'Historical corpus-governance document missing from packed tarball',
  );
  assert.ok(
    fs.existsSync(path.join(installedRoot, 'NOTICE.md')),
    'NOTICE.md missing from packed tarball',
  );

  assert.deepEqual(fs.readFileSync(path.join(installedRoot,'LICENSE')), fs.readFileSync(path.join(projectRoot,'LICENSE')), 'Installed project LICENSE differs');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installedRoot,'package.json'),'utf8')).license,'Apache-2.0');
  assert.ok(fs.existsSync(path.join(installedRoot,'web','index.html')));
  assert.ok(fs.existsSync(path.join(installedRoot,'web','fonts','manifest.json')));
  assert.ok(fs.existsSync(path.join(installedRoot,'docs','09-browser-lab.md')));
  // The hero stays available offline; diagnostic evidence remains repository-only.
  const image = 'assets/indiclab-hero.webp';
  assert.ok(fs.existsSync(path.join(installedRoot, image)), `Missing README image: ${image}`);
  assert.deepEqual(fs.readFileSync(path.join(installedRoot, image)),
    fs.readFileSync(path.join(projectRoot, image)), `Packaged README image differs: ${image}`);
  assert.equal(fs.existsSync(path.join(installedRoot, 'evidence')), false,
    'Repository diagnostic evidence must not be packaged');
  for (const doc of ['CHANGELOG.md', 'KNOWN_LIMITATIONS.md', 'docs/12-release-gates.md', 'docs/05-ci-release.md', 'docs/packet05-ci.md']) assert.ok(fs.existsSync(path.join(installedRoot, doc)), `Missing release metadata: ${doc}`);
  assert.equal(fs.existsSync(path.join(consumerDir,'node_modules','playwright')),false,'Optional browser peer should not be installed automatically.');

  // 3. Test CLI help, stable-mode refusal, seed-draft validate, assets verify, and run exit code 2
  const cliBin = path.join(installedRoot, 'dist', 'cli', 'index.js');
  assert.ok(fs.existsSync(path.join(consumerDir,'node_modules','.bin',process.platform==='win32'?'indiclab.cmd':'indiclab')));
  const execCli = args => spawnSync(process.execPath,[cliBin,...args],{cwd:consumerDir,encoding:'utf8'});
  const helpRun = execCli(['--help']);
  assert.equal(helpRun.status, 0, `CLI --help failed: ${helpRun.stderr}`);
  assert.match(helpRun.stdout, /IndicLab 0\.1\.0-alpha\.12/);

  const stableRefuse = execCli(['validate']);
  assert.equal(stableRefuse.status, 2, 'Default stable mode must refuse candidate seed');
  assert.match(stableRefuse.stderr, /STABLE_CORPUS_UNAVAILABLE/);

  const seedValidate = execCli(['validate', '--allow-seed-draft']);
  assert.equal(seedValidate.status, 0, `Seed validate failed: ${seedValidate.stderr}`);
  assert.match(seedValidate.stdout, /cases=67/);

  const assetsVerify = execCli(['assets', 'verify']);
  assert.equal(assetsVerify.status, 0, `assets verify failed: ${assetsVerify.stderr}`);

  const seedRun = execCli(['run', '--adapter', 'stub', '--allow-seed-draft', '--format', 'json']);
  assert.equal(seedRun.status, 2, 'Packet 01 stub adapter run must exit 2 (incomplete/unsupported), never 0');
  const report = JSON.parse(seedRun.stdout);
  assert.equal(report.body.summary.totalCases, 67);
  assert.equal(report.body.summary.requiredPassed, 0);

  const normRun=execCli(['run','--allow-seed-draft','--category','normalization','--format','json']);
  assert.equal(normRun.status,0);
  assert.equal(JSON.parse(normRun.stdout).body.summary.requiredPassed,8);
  assert.ok(fs.existsSync(path.join(installedRoot,'vendor','unicode','LICENSE.txt')));
  const standards=execCli(['standards','--unicode','17.0.0']);
  const data=JSON.parse(standards.stdout);
  assert.equal(data.normalization.checks,400680);
  assert.equal(data.grapheme.checks,766);
  assert.equal(standards.status,data.exitCode);

  const lab=execCli(['lab','--allow-seed-draft','--case','SHP-001','--engine','chromium']);
  assert.equal(lab.status,2);
  const labReport=JSON.parse(lab.stdout);
  assert.equal(labReport.kind,'browser-lab');
  assert.equal(labReport.engines[0].status,'unavailable');

  const review=execCli(['review','verify','--allow-seed-draft']);
  assert.equal(review.status,0);
  const ledger=JSON.parse(review.stdout);
  assert.equal(ledger.records,0);assert.equal(ledger.stableEligible,false);
  const repro=execCli(['repro','--allow-seed-draft','--case','NOR-001']);
  assert.equal(repro.status,0);assert.equal(JSON.parse(repro.stdout).body.fixture.id,'NOR-001');
  const defaultList=execCli(['list','--allow-seed-draft','--format','json']);
  assert.equal(defaultList.status,0);assert.equal(JSON.parse(defaultList.stdout).uniqueScalarSequences,60);
  assert.ok(fs.existsSync(path.join(installedRoot,'corpus','hi-Deva.seed.json')));
  assert.ok(fs.existsSync(path.join(installedRoot,'schemas','review-ledger.schema.json')));

  // 4. Test ESM programmatic import from consumer
  const consumerScript = path.join(consumerDir, 'smoke.mjs');
  fs.writeFileSync(
    consumerScript,
    `import assert from 'node:assert/strict';
import { decodeScalars, scalarOffsetToUtf16, utf16OffsetToScalar, validateCorpus, verifyChunksByBoundaries } from 'indiclab';
import { startBrowserLab } from 'indiclab/browser';
import { verifyReviewLedger } from 'indiclab/review';
assert.equal(typeof verifyReviewLedger,'function');
assert.equal(typeof startBrowserLab,'function');
const chunk = verifyChunksByBoundaries('क्षि😀', ['क्','षि','😀'], [0,4,5], 'utf8', 6);
assert.equal(chunk.reassembled,true);
assert.equal(chunk.preservesClusters,false);
assert.deepEqual(chunk.invalidBoundaryOffsets,[2]);
const d = decodeScalars(['0041', '1F600', '0915', '094D', '0937', '093F']);
assert.equal(d.scalarCount, 6);
assert.equal(d.utf16Length, 7);
assert.equal(d.utf8ByteLength, 1 + 4 + 12);
assert.equal(scalarOffsetToUtf16(d, 2), 3);
assert.equal(utf16OffsetToScalar(d, 3), 2);
const bad = validateCorpus({ schemaVersion: 99, profile: 'hi-Deva', status: 'candidate', cases: [] });
assert.equal(bad.valid, false);
console.log('Consumer ESM import smoke passed');
`,
  );
  const esmRun = spawnSync(process.execPath, [consumerScript], { cwd: consumerDir, encoding: 'utf8' });
  assert.equal(esmRun.status, 0, `Consumer ESM script failed: ${esmRun.stderr}`);
  console.log(esmRun.stdout.trim());
  const output = process.env.PREVIEW_ARTIFACT_DIR;
  if (output) {
    assert.ok(path.isAbsolute(output), 'PREVIEW_ARTIFACT_DIR must be an absolute new directory');
    const bytes = fs.readFileSync(tarballPath);
    const digest = createHash('sha256').update(bytes).digest('hex');
    fs.mkdirSync(output);
    fs.writeFileSync(path.join(output, tarballName), bytes, { flag: 'wx' });
    fs.writeFileSync(path.join(output, 'SHA256SUMS.txt'), `${digest}  ${tarballName}\n`, { flag: 'wx' });
    console.log(`Tested artifact SHA-256 ${digest}`);
  }
  console.log('Pack + consumer smoke PASSED.');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
