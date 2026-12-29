import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runBrowserLab} from './src/browser/index.ts';
import {FONT_ASSETS} from './src/browser/server.ts';

const data=readFileSync('corpus/hi-Deva.candidate.json');
const digest=createHash('sha256').update(data).digest('hex');
const corpus=JSON.parse(data);
const allocation=JSON.parse(readFileSync('corpus/primary-category-allocation.json'));
const fonts=JSON.parse(readFileSync('web/fonts/manifest.json'));
assert.equal(digest,allocation.corpusSha256);
const byId=new Map(corpus.cases.map(c=>[c.id,c]));
const selected=allocation.primaryIds.map(id=>byId.get(id));
assert.equal(selected.length,60);
assert(selected.every(c=>c!==undefined));
const sequences=new Set(selected.map(c=>JSON.stringify(c.scalars)));
assert.equal(sequences.size,60);
assert.deepEqual(sequences,new Set(corpus.cases.map(c=>JSON.stringify(c.scalars))));
const counts={};for(const c of selected)counts[c.category]=(counts[c.category]??0)+1;
assert.deepEqual(counts,allocation.counts);
assert.equal(Object.keys(counts).length,8);assert(Object.values(counts).every(n=>n>=5));
assert.equal(fonts.fonts.length,FONT_ASSETS.length);
for(let i=0;i<FONT_ASSETS.length;i++)for(const [k,v]of Object.entries(FONT_ASSETS[i]))assert.equal(fonts.fonts[i][k],v);
const control=fonts.fonts.find(f=>f.file==='IndicLabLatinControl-Regular.ttf');
assert.equal(control.bytes,23560); assert.equal(control.unicodeCmapCodepointCount,95);
assert.equal(control.sourceSha256,fonts.fonts.find(f=>f.file===control.sourceFile).sha256);
assert.equal(createHash('sha256').update(readFileSync('web/fonts/'+control.file)).digest('hex'),control.sha256);
const obs=corpus.cases.filter(c=>c.oracle==='observation'), rendering=obs.filter(c=>['shaping','fallback','wrapping'].includes(c.category));
assert.equal(obs.length,41);assert.equal(rendering.length,26);
const signal=AbortSignal.abort();
const base={packageRoot:process.cwd(),profile:'hi-Deva',corpusDigest:digest,engines:['chromium'],signal};
const outcomes={successControls:0,rejected:0};let attempts=0;
async function trial(options,expected){
  attempts++;
  if(expected==='reject'){
    await assert.rejects(()=>runBrowserLab({...base,...options}),e=>e.code==='BROWSER_LAB_INVALID');
    outcomes.rejected++;
  } else {
    const r=await runBrowserLab({...base,...options});
    assert.equal(r.exitCode,130);
    assert.equal(r.toolVersion,'0.1.0-alpha.12');
    assert.equal(r.physicalImeVerified,false); assert.equal(r.engines.length,0);
    assert.equal(!!r.screenshotEvidence,options.captureScreenshots===true);
    if(r.screenshotEvidence)assert.equal(r.screenshotEvidence.syntheticOnly,true);
    outcomes.successControls++;
  }
}
for(const c of obs){
  const isRender=rendering.includes(c);
  await trial({cases:[c],captureScreenshots:true},isRender?'interrupted':'reject');
  await trial({cases:[c],captureScreenshots:false},'interrupted');
  const a=rendering.find(x=>x.id!==c.id);
  const changed={...c,purpose:c.purpose+' synthetic mutation'};
  await trial({cases:[a,changed],captureScreenshots:true},'reject');
  await trial({cases:[a,c],captureScreenshots:true},'interrupted');
  await trial({cases:[a,c],captureScreenshots:true,corpusDigest:'0'.repeat(64)},'reject');
}
let state=0x20261233;
function rnd(n){state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)%n;}
for(let i=0;i<128;i++){
  const choice=obs.filter(()=>rnd(3)!==0);if(!choice.length)choice.push(rendering[0]);
  const hasRender=choice.some(c=>rendering.includes(c));
  await trial({cases:choice,captureScreenshots:true},hasRender?'interrupted':'reject');
  const mutated=choice.map((c,j)=>j===0?{...c,purpose:c.purpose+' altered fixture '+i}:c);
  await trial({cases:mutated,captureScreenshots:true},'reject');
}
for(const b of [1,null,'true',[],{}])await trial({cases:[rendering[0]],captureScreenshots:b},'reject');
for(const b of [[],['chromium','chromium'],['other'],['chromium','firefox','webkit','other']])await trial({cases:[rendering[0]],captureScreenshots:true,engines:b},'reject');
console.log(JSON.stringify({scope:'Exact browser opt-in/selection/pinned-fixture guards; abort-before-engine positive controls, zero actual browser executions. Metadata and actual font hash checked separately.',attempts,outcomes,observations:obs.length,rendering:rendering.length,allocation:counts,uniqueSequences:sequences.size,fonts:FONT_ASSETS.length,corpusSha256:digest},null,2));
