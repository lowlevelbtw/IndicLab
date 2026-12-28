import assert from 'node:assert/strict';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const worker=fileURLToPath(new URL('./p5-engineering-worker.mjs',import.meta.url));
function run(mode){
  const response=spawnSync(process.execPath,['--max-old-space-size=256',worker,root,mode],
    {cwd:root,encoding:'utf8',timeout:30_000,maxBuffer:2*1024*1024});
  if(response.error) throw new Error(`${mode} execution failed: ${response.error.code??response.error.name}`);
  assert.equal(response.status,0,`${mode} worker failed: ${response.stderr.slice(0,4096)}`);
  const report=JSON.parse(response.stdout);
  assert.equal(report.kind,mode);
  return report;
}
const mutation=run('mutation');
assert.equal(mutation.count,11);
assert.equal(new Set(mutation.results.map(x=>x.name)).size,11);
const benchmark=Array.from({length:3},()=>run('benchmark'));
const corpus=Array.from({length:3},()=>run('corpus'));
for(const series of [benchmark,corpus]){
  for(const key of ['bodyDigest','normalizedEnvelopeSha256']) assert.equal(new Set(series.map(x=>x[key])).size,1,`Non-deterministic ${key}`);
}
for(const row of benchmark){
  assert.equal(row.requiredPassed,60);
  assert.equal(row.withinProposed2Sec,true,'Synthetic 60-text engineering timing target missed on this measured host');
}
const bounded=run('bounded');
console.log(JSON.stringify({
  schemaVersion:1, node:process.version,unicode:process.versions.unicode,icu:process.versions.icu,
  platform:process.platform,arch:process.arch,cpuModel:os.cpus()[0]?.model??null,availableParallelism:os.availableParallelism(),memoryBytes:os.totalmem(),
  referenceTwoVcpuRunnerVerified:false,
  scope:'Engineering checks on unreviewed synthetic/selected candidate fixtures; HTML sink instrumentation is fake DOM, not browser execution. Timings are this host only.',
  mutation,benchmark,corpus,bounded
},null,2));
