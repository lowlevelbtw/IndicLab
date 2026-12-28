import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const cli=path.resolve('dist/cli/index.js');
const run=(args,entry=cli)=>spawnSync(process.execPath,[entry,...args],{encoding:'utf8',timeout:30000});
describe('Packet04 candidate pack CLI and review/repro',()=>{
  it('defaults to 67 cases/60 distinct sequences and retains opt-in original 37/30 seed',()=>{
    let r=run(['validate','--allow-seed-draft','--format','json']);assert.equal(r.status,0);
    const v=JSON.parse(r.stdout);assert.equal(v.caseCount,67);assert.equal(v.uniqueScalarSequences,60);assert.equal(v.reviewedCaseCount,0);
    r=run(['list','--allow-seed-draft','--format','json']);assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).uniqueScalarSequences,60);
    r=run(['validate','--allow-seed-draft','--corpus','corpus/hi-Deva.seed.json','--format','json']);assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).caseCount,37);assert.equal(JSON.parse(r.stdout).uniqueScalarSequences,30);
    r=run(['assets','verify']);assert.equal(r.status,0);
    r=run(['assets','verify','--manifest','corpus/manifest.seed.json']);assert.equal(r.status,0);
    r=run(['run','--allow-seed-draft','--suite','text','--format','json']);
    const report=JSON.parse(r.stdout);assert.equal(report.body.summary.requiredCases,26);
    if(process.versions.unicode==='17.0'){assert.equal(r.status,2);assert.equal(report.body.summary.requiredPassed,16);assert.equal(report.body.summary.requiredIncomplete,10);}
  });
  it('default pack tampering fails closed before execution',()=>{
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-default-integrity-'));
    try {
      fs.cpSync('dist',path.join(tmp,'dist'),{recursive:true});
      fs.cpSync('corpus',path.join(tmp,'corpus'),{recursive:true});
      fs.copyFileSync('package.json',path.join(tmp,'package.json'));
      const target=path.join(tmp,'corpus','hi-Deva.candidate.json');
      fs.appendFileSync(target,'\n');
      const r=run(['run','--allow-seed-draft','--category','normalization'],path.join(tmp,'dist/cli/index.js'));
      assert.equal(r.status,2);assert.match(r.stderr,/CANDIDATE_ASSET_INTEGRITY/);
      // A valid but wrong historical manifest must not bless another file.
      fs.copyFileSync(path.join(tmp,'corpus','manifest.seed.json'),path.join(tmp,'corpus','manifest.json'));
      const other=run(['run','--allow-seed-draft','--category','normalization'],path.join(tmp,'dist/cli/index.js'));
      assert.equal(other.status,2);assert.match(other.stderr,/CANDIDATE_ASSET_INTEGRITY/);
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  });
  it('validates empty untrusted review ledger; deterministic reproduction new-only output',()=>{
    let r=run(['review','verify','--allow-seed-draft']);assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).stableEligible,false);
    r=run(['review','verify']);assert.equal(r.status,2);assert.match(r.stderr,/STABLE_CORPUS_UNAVAILABLE/);
    r=run(['repro','--allow-seed-draft']);assert.equal(r.status,2);assert.match(r.stderr,/REPRO_CASE_REQUIRED/);
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-repro-'));
    try {
      const out=path.join(tmp,'repro.json');
      r=run(['repro','--allow-seed-draft','--case','GRA-006','--out',out,'--out-dir',tmp]);assert.equal(r.status,0);
      const bytes=fs.readFileSync(out);
      assert.equal(JSON.parse(bytes).body.fixture.id,'GRA-006');
      r=run(['repro','--allow-seed-draft','--case','GRA-006','--out',out,'--out-dir',tmp]);assert.equal(r.status,2);assert.match(r.stderr,/OUTPUT_EXISTS/);
      assert.deepEqual(fs.readFileSync(out),bytes);
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  });
  it('reports absent explicitly selected trusted HarfBuzz executable as unavailable',()=>{
    const executable=path.join(os.tmpdir(),'indiclab-absent-hb-shape-'+process.pid);
    const r=run(['harfbuzz','--allow-seed-draft','--case','SHP-001','--executable',executable,'--font','sans']);
    assert.equal(r.status,2);const x=JSON.parse(r.stdout);
    assert.equal(x.kind,'harfbuzz-diagnostic');assert.equal(x.status,'unavailable');assert.equal(x.exitCode,2);
    const wrong=run(['harfbuzz','--allow-seed-draft','--executable','relative','--font','sans']);assert.equal(wrong.status,2);assert.match(wrong.stderr,/INVALID_HARFBUZZ_OPTIONS/);
  });
});
