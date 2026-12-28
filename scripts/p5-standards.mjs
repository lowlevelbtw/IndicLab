import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
assert.equal(process.versions.unicode,'17.0','CI engine profile must be the pinned verified Unicode 17.0 runtime');
const expectedRows={'17.0.0':[20034,766],'18.0.0':[20171,853]};
const reports=[];
for(const [version,[normalizationRows,graphemeRows]] of Object.entries(expectedRows)){
  const proc=spawnSync(process.execPath,['--max-old-space-size=256',cli,'standards','--unicode',version],
    {cwd:root,encoding:'utf8',timeout:90_000,maxBuffer:2*1024*1024});
  if(proc.error)throw proc.error;
  const r=JSON.parse(proc.stdout);
  assert.equal(r.unicodeDataVersion,version);
  assert.equal(r.runtimeUnicode,process.versions.unicode);
  assert.equal(r.normalization.rows,normalizationRows);
  assert.equal(r.normalization.checks,20*normalizationRows);
  assert.equal(r.grapheme.rows,graphemeRows);
  assert.equal(r.grapheme.checks,graphemeRows);
  assert.equal(r.grapheme.available,true);
  assert.ok(Number.isInteger(r.normalization.duplicateRows));
  assert.ok(Number.isInteger(r.grapheme.duplicateRows));
  if(version==='17.0.0'){
    assert.equal(proc.status,0);assert.equal(r.exitCode,0);assert.equal(r.status,'pass');
    assert.equal(r.normalization.mismatches,0);assert.equal(r.grapheme.mismatches,0);
  }else{
    assert.equal(proc.status,2);assert.equal(r.exitCode,2);assert.equal(r.status,'version-mismatch');
  }
  reports.push(r);
}
console.log(JSON.stringify({scope:'Published rows only; incompatible profile is differential observation, not conformance success.',reports},null,2));
