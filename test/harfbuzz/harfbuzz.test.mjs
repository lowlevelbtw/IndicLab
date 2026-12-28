// Contract tests only. The controlled executable stubs do NOT perform shaping
// and must never be counted as real HarfBuzz rendering/engine evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {runHarfBuzzDiagnostic} from '../../dist/adapters/harfbuzz.js';
import {loadCorpus} from '../../dist/core/index.js';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const loaded=loadCorpus(path.join(ROOT,'corpus','hi-Deva.seed.json'),{mode:'seed-draft'});
const cases=loaded.corpus.cases.filter(x=>x.oracle==='observation'&&x.category==='shaping').slice(0,2);
const options={packageRoot:ROOT,cases,profile:loaded.corpus.profile,corpusDigest:loaded.fileSha256,font:'sans'};
const stubSupported=process.platform!=='win32'&&!/\s/.test(process.execPath);

async function stub(t,body,version='hb-shape (HarfBuzz) 0.0.0-test-only') {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'indiclab-hb-contract-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const executable=path.join(directory,'controlled-stub');
  await fs.writeFile(executable,`#!${process.execPath}\n// TEST STUB NOT A SHAPER\nconst args=process.argv.slice(2);\nif(args.length===1&&args[0]==='--version'){console.log(${JSON.stringify(version)});process.exit(0);}\n${body}\n`,{mode:0o700});
  return executable;
}

test('missing trusted executable is unavailable, not observed shaping',async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'indiclab-hb-missing-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const report=await runHarfBuzzDiagnostic({...options,executable:path.join(temp,'missing')});
  assert.equal(report.kind,'harfbuzz-diagnostic');
  assert.equal(report.status,'unavailable');
  assert.equal(report.exitCode,2);
  assert.equal(report.engineVersion,null);
  assert.equal(report.executableSha256,null);
  assert.equal(report.observations.length,0);
  assert.equal(report.omittedCases,cases.length);
  assert.match(report.font.sha256,/^[a-f0-9]{64}$/);
});

test('explicit executable path and candidate fixed scope required',async()=>{
  await assert.rejects(runHarfBuzzDiagnostic({...options,executable:'hb-shape'}),{code:'HARFBUZZ_INVALID'});
  await assert.rejects(runHarfBuzzDiagnostic({...options,executable:ROOT,font:'other'}),{code:'HARFBUZZ_INVALID'});
  await assert.rejects(runHarfBuzzDiagnostic({...options,executable:ROOT,cases:[{...cases[0],scalars:['0915','000A']}]}),{code:'HARFBUZZ_INVALID'});
  await assert.rejects(runHarfBuzzDiagnostic({...options,executable:ROOT,cases:[]}),{code:'HARFBUZZ_INVALID'});
  await assert.rejects(runHarfBuzzDiagnostic({...options,executable:ROOT,cases:[{...cases[0],scalars:Array(257).fill('0915')}]}),{code:'HARFBUZZ_INVALID'});
  await assert.rejects(runHarfBuzzDiagnostic({...options,executable:ROOT,cases:[loaded.corpus.cases.find(x=>x.oracle!=='observation')]}),{code:'HARFBUZZ_INVALID'});
});

test('controlled stub verifies exact fixed argument contract and bounded glyph mapping; not real evidence',{skip:!stubSupported},async t=>{
  const executable=await stub(t,`
const assert=require('node:assert/strict');
assert.equal(args.length,11);
assert.deepEqual(args.slice(0,9),['--output-format=json','--no-glyph-names','--utf8-clusters','--cluster-level=0','--direction=ltr','--script=deva','--language=hi','--font-size=upem','--single-par']);
assert.match(args[9],/^--unicodes=[0-9A-F,]+$/);
assert.match(args[10],/NotoSansDevanagari-Regular\\.ttf$/);
console.log(JSON.stringify([{g:42,cl:0,dx:0,dy:0,ax:123,ay:0}]));
`);
  const report=await runHarfBuzzDiagnostic({...options,executable});
  assert.equal(report.status,'observation');
  assert.equal(report.exitCode,0); // contract success only
  assert.equal(report.engineVersion,'0.0.0-test-only');
  assert.equal(report.versionProvenance,'explicit-executable-self-report');
  assert.equal(report.executableSha256,createHash('sha256').update(await fs.readFile(executable)).digest('hex'));
  assert.equal(report.settings.clusterUnit,'utf8-byte-offset');
  assert.equal(report.observations.length,cases.length);
  assert.deepEqual(report.observations[0].glyphs,[{glyph:42,cluster:0,dx:0,dy:0,ax:123,ay:0}]);
  assert.equal(report.omittedCases,0);
  assert.match(report.disclaimer,/no conformance/);
});

test('controlled malformed output, cluster offset, child nonzero and version error are incomplete; raw text redacted',{skip:!stubSupported},async t=>{
  for(const [body,version] of [
    ["console.log('PRIVATE_CANARY invalid JSON')",undefined],
    ["console.log(JSON.stringify([{g:42,cl:1,dx:0,dy:0,ax:123,ay:0}]))",undefined],
    ["console.error('PRIVATE_CANARY');process.exit(7)",undefined],
    ["console.log('[]')","PRIVATE_CANARY bad version"],
  ]) {
    const executable=await stub(t,body,version);
    const report=await runHarfBuzzDiagnostic({...options,executable});
    assert.equal(report.status,'error');
    assert.equal(report.exitCode,2);
    assert.ok(!JSON.stringify(report).includes('PRIVATE_CANARY'));
  }
});

test('controlled stdout/stderr limits and abort yield incomplete reports',{skip:!stubSupported},async t=>{
  for(const stream of ['stdout','stderr']) {
    const executable=await stub(t,`process.${stream}.write('x'.repeat(100000));setTimeout(()=>{},5000);`);
    const report=await runHarfBuzzDiagnostic({...options,executable});
    assert.equal(report.status,'error');assert.equal(report.exitCode,2);
    assert.ok(report.observations[0].message.includes('limit'));
  }
  const executable=await stub(t,"setTimeout(()=>console.log('[]'),5000);");
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),150);
  t.after(()=>clearTimeout(timer));
  const result=await runHarfBuzzDiagnostic({...options,executable,signal:controller.signal});
  assert.equal(result.exitCode,130);
  assert.equal(result.status,'error');
});

test('controlled timeout and tampered font refuse diagnostic',{skip:!stubSupported},async t=>{
  const executable=await stub(t,"setTimeout(()=>console.log('[]'),5000);");
  const result=await runHarfBuzzDiagnostic({...options,executable});
  assert.equal(result.status,'error');assert.equal(result.exitCode,2);
  assert.match(result.observations[0].message,/deadline/);
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'indiclab-hb-font-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  await fs.mkdir(path.join(directory,'web','fonts'),{recursive:true});
  await fs.writeFile(path.join(directory,'web','fonts','NotoSansDevanagari-Regular.ttf'),'invalid font');
  const tampered=await runHarfBuzzDiagnostic({...options,packageRoot:directory,executable});
  assert.equal(tampered.status,'error');
  assert.equal(tampered.executableSha256,null);
  assert.equal(tampered.font,null);
  assert.equal(tampered.observations.length,0);
});
