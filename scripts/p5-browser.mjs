import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import fs from 'node:fs';
const root=fileURLToPath(new URL('..',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const directory=process.argv[2];
assert.ok(directory,'Supply an empty dedicated evidence directory');
fs.mkdirSync(directory,{recursive:true});
const expectedEngines={chromium:'151.0.7922.34',firefox:'153.0',webkit:'26.5'};
const baselineFonts=JSON.parse(fs.readFileSync(new URL('../web/fonts/manifest.json',import.meta.url),'utf8')).fonts;
for(let repeat=1;repeat<=3;repeat++){
  const started=performance.now();
  const p=spawnSync(process.execPath,[cli,'lab','--allow-seed-draft','--engine','all'],
    {cwd:root,encoding:'utf8',timeout:300_000,maxBuffer:16*1024*1024});
  if(p.error)throw p.error;
  const r=JSON.parse(p.stdout);
  const elapsedMs=performance.now()-started;
  // Preserve actual report even when the gate fails (e.g. missing engine).
  fs.writeFileSync(`${directory}/browser-repeat-${repeat}.json`,JSON.stringify({elapsedMs,report:r},null,2), {flag:'wx'});
  assert.equal(p.status,0,'Required browser job did not complete all requested engines');
  assert.equal(r.exitCode,0);
  assert.equal(r.playwrightVersion,'1.62.1');
  assert.equal(r.expectedPlaywrightVersion,'1.62.1');
  assert.deepEqual(r.engineViewport,{width:900,height:700});
  assert.equal(r.deviceScaleFactor,1);
  assert.equal(r.physicalImeVerified,false);
  assert.equal(r.selectedCases,41);
  assert.deepEqual(r.engines.map(e=>e.engine),Object.keys(expectedEngines));
  assert.deepEqual(r.fonts.map(f=>[f.file,f.sha256]),baselineFonts.map(f=>[f.file,f.sha256]));
  for(const e of r.engines){
    assert.equal(e.status,'observation',`Engine ${e.engine} unavailable/incomplete`);
    assert.equal(e.version,expectedEngines[e.engine],`Unexpected engine version for ${e.engine}`);
    assert.equal(e.observations.length,41);
    assert.equal(new Set(e.observations.map(o=>o.id)).size,41);
    assert.ok(e.observations.every(o=>o.status==='observation'));
  }
  assert.ok(elapsedMs<300_000,'Five-minute measured browser diagnostic budget exceeded');
}
console.log(JSON.stringify({runs:3,scope:'Real pinned-engine diagnostic completion only; no visual correctness, branded browser, real mobile, or human IME claim.'}));
