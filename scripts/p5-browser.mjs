import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const root=fileURLToPath(new URL('..',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const directory=process.argv[2];
assert.ok(directory,'Supply an empty dedicated evidence directory');
fs.mkdirSync(directory,{recursive:true});
const expectedEngines={chromium:'151.0.7922.34',firefox:'153.0',webkit:'26.5'};
const screenshotBaselines=new Map();
const screenshotManifest=[];
const candidate=JSON.parse(fs.readFileSync(new URL('../corpus/hi-Deva.candidate.json',import.meta.url),'utf8'));
const renderingIds=candidate.cases.filter(c=>['shaping','fallback','wrapping'].includes(c.category)).map(c=>c.id).sort();
assert.equal(renderingIds.length,26);
const baselineFonts=JSON.parse(fs.readFileSync(new URL('../web/fonts/manifest.json',import.meta.url),'utf8')).fonts;
for(let repeat=1;repeat<=3;repeat++){
  const started=performance.now();
  const p=spawnSync(process.execPath,[cli,'lab','--allow-seed-draft','--engine','all','--screenshots'],
    {cwd:root,encoding:'utf8',timeout:300_000,maxBuffer:32*1024*1024});
  if(p.error)throw p.error;
  const r=JSON.parse(p.stdout);
  const elapsedMs=performance.now()-started;
  // Preserve the actual compact report even if a gate fails; PNGs are
  // published separately under fixed, validated paths.
  const compact=structuredClone(r);
  for(const engine of compact.engines??[])for(const shot of engine.screenshots??[])delete shot.pngBase64;
  fs.writeFileSync(`${directory}/browser-repeat-${repeat}.json`,JSON.stringify({elapsedMs,report:compact},null,2), {flag:'wx'});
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
    assert.deepEqual(e.screenshots.map(s=>s.id).sort(),renderingIds);
    const byId=new Map(e.observations.map(o=>[o.id,o.caseDigest]));
    let screenshotBytes=0;
    fs.mkdirSync(`${directory}/screenshots`,{recursive:true});
    for(const shot of e.screenshots){
      assert.match(shot.id,/^(?:SHP|FNT|LAY)-[0-9]{3}$/);
      assert.equal(shot.caseDigest,byId.get(shot.id));
      assert.equal(shot.region,'rendering');
      const png=Buffer.from(shot.pngBase64,'base64');
      assert.equal(png.toString('base64'),shot.pngBase64);
      assert.equal(png.length,shot.byteLength);assert.ok(png.length<=r.screenshotEvidence.maxBytesPerImage);
      assert.equal(sha(png),shot.sha256);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(png.readUInt32BE(16),shot.width);assert.equal(png.readUInt32BE(20),shot.height);
      assert.ok(shot.width>0&&shot.width<=900&&shot.height>0&&shot.height<=700);
      screenshotBytes+=png.length;
      const filename=`screenshots/${e.engine}-${shot.id}-r${repeat}.png`;
      fs.writeFileSync(`${directory}/${filename}`,png,{flag:'wx'});
      const key=`${e.engine}/${shot.id}`;
      if(repeat===1)screenshotBaselines.set(key,shot.sha256);
      else assert.equal(shot.sha256,screenshotBaselines.get(key),`Screenshot differed within pinned engine: ${key}`);
      screenshotManifest.push({filename,repeat,engine:e.engine,engineVersion:e.version,id:shot.id,caseDigest:shot.caseDigest,region:shot.region,width:shot.width,height:shot.height,byteLength:shot.byteLength,sha256:shot.sha256});
    }
    assert.ok(screenshotBytes<=r.screenshotEvidence.maxBytesPerEngine);
  }
  assert.ok(elapsedMs<300_000,'Five-minute measured browser diagnostic budget exceeded');
}
assert.equal(screenshotManifest.length,234);
fs.writeFileSync(`${directory}/screenshot-manifest.json`,JSON.stringify({kind:'synthetic-browser-screenshots',corpusSha256:'3205e8481bf7c0f3c206818a315e472d24b6dd4389b050491809cf3ad01b0f3e',viewport:{width:900,height:700},deviceScaleFactor:1,fonts:baselineFonts.map(f=>({file:f.file,sha256:f.sha256})),screenshots:screenshotManifest},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({runs:3,screenshots:234,byteIdenticalPerEngine:true,scope:'Real pinned-engine diagnostic completion only; no visual correctness, branded browser, real mobile, or human IME claim.'}));
