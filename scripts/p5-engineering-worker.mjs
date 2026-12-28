import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const root=path.resolve(process.argv[2]||fileURLToPath(new URL('..',import.meta.url)));
const target=await import(pathToFileURL(path.join(root,'dist/index.js')).href);
const {runCases,loadCorpus,createNodeTextAdapter,checkAppTextTarget,verifyChunks,formatJsonReport,canonicalJsonStringify,TOOL_VERSION,safeJsonParse,validateCorpus,DEFAULT_SECURITY_LIMITS}=target;
const hex=t=>Array.from(t,c=>c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'));
const hash=x=>createHash('sha256').update(x).digest('hex');
// Independent canonical serialization of parsed JSON, no IndicLab serializer.
const canon=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canon).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canon(value[k])).join(',')+'}';
const make=(id,category,text,expected)=>({id,revision:1,category,scalars:hex(text),purpose:'Independent synthetic engineering verification fixture (not corpus entry)',source:'https://www.unicode.org/reports/tr15/',oracle:category==='truncation'?'policy-candidate':'standard-candidate',expected,review:'candidate',requiresNativeReview:false,license:'CC0-1.0-proposed'});
const norm=(id,text,answer)=>make(id,'normalization',text,{form:'NFC',scalars:hex(answer)});
const grapheme=(id,text,answer)=>({...make(id,'grapheme',text,{unicode:'18.0.0',scalarBoundaries:answer}),source:'https://www.unicode.org/reports/tr29/'});
const trunc=(id,text,budget,answer)=>make(id,'truncation',text,{unit:'utf8',budget,scalars:hex(answer)});
const run=(c,a)=>runCases([c],a,{mode:'seed-draft'});
const native=createNodeTextAdapter();
const summarize=r=>({exit:r.body.exitCode,verdict:r.body.results[0].verdict,actual:r.body.results[0].actual,expected:r.body.results[0].expected});
const results=[];
async function runnerMutation(name,c,correct,bad,type='assertion runner'){
 const control=await run(c,correct); assert.equal(control.body.exitCode,0,name+' control');assert.equal(control.body.results[0].verdict,'pass');
 const mutant=await run(c,bad); assert.ok([1,2].includes(mutant.body.exitCode),name+' failed to detect mutation');assert.notEqual(mutant.body.results[0].verdict,'pass');
 results.push({name,type,control:summarize(control),mutant:summarize(mutant)});
}
const mutateProbe=f=>({...native,probe(c,d){return f(c,d);}});
function fixedGraphemeAdapter(bounds){return {...native,id:'synthetic-mutation-fixture-adapter',capabilities:['grapheme'],unicodeVersion:'18.0.0',environment:{syntheticTest:true,realUnicode18Implementation:false},probe(){return {kind:'assertion',actualScalarBoundaries:bounds}}};}
async function verifyMutations(){
 // Wrong NFC target: deliberately substitute NFD output for a known precomposed form.
 await runnerMutation('wrong NFC',norm('NOR-901','e\u0301','é'),native,mutateProbe((c,d)=>({kind:'assertion',actualScalars:hex(d.text.normalize('NFD'))})));
 // Exact roundtrip probe using independent literal expected prefix and identity positive control.
 const text='क़्\u200Dष😀', expectedPrefix='क़्\u200Dष';
 for(const [name,strip] of [['stripped nukta','\u093C'],['stripped joiner','\u200D']]){
  const freshTarget={roundtrip:s=>s,truncate:()=>expectedPrefix};
  const control=checkAppTextTarget(freshTarget,text,expectedPrefix,'utf8',15);
  const mutant=checkAppTextTarget({...freshTarget,roundtrip:s=>s.replaceAll(strip,'')},text,expectedPrefix,'utf8',15);
  assert.deepEqual(control,{exactRoundtrip:true,exactTruncation:true});assert.equal(mutant.exactRoundtrip,false);assert.equal(mutant.exactTruncation,true);
  results.push({name,type:'exact app roundtrip target',control,mutant});
 }
 // Literal test adapter reports independent boundaries; does NOT impersonate a native 18 runtime.
 const mixed=grapheme('GRA-901','A😀कि',[0,1,2,4]);
 await runnerMutation('broken scalar offset',mixed,fixedGraphemeAdapter([0,1,2,4]),fixedGraphemeAdapter([0,2,3,4]),'synthetic boundary adapter');
 const conjunct=grapheme('GRA-902','क्ष',[0,3]);
 await runnerMutation('legacy conjunct segmentation',conjunct,fixedGraphemeAdapter([0,3]),fixedGraphemeAdapter([0,2,3]),'synthetic boundary adapter');
 const tr=trunc('TRU-901','😀कि',5,'😀');
 await runnerMutation('naive slice',tr,native,mutateProbe((c,d)=>({kind:'assertion',actualScalars:hex(d.text.slice(0,c.expected.budget))})));
 await runnerMutation('byte split',tr,native,mutateProbe((c,d)=>({kind:'assertion',actualScalars:hex(Buffer.from(d.text,'utf8').subarray(0,c.expected.budget).toString('utf8'))})));
 const chunkText='कि😀';
 const chunksControl=verifyChunks(chunkText,['कि','😀'],'utf8',6);
 const dropped=verifyChunks(chunkText,['कि'],'utf8',6);
 assert.deepEqual(chunksControl,{reassembled:true,withinBudget:true,preservesClusters:true});
 assert.equal(dropped.reassembled,false);
 results.push({name:'silent dropped chunk',type:'chunk reassembly',control:chunksControl,mutant:dropped});
 // Compute UTF16 code unit boundary offsets, but wrong mutant incorrectly labels those as scalar offsets.
 const codeUnitBounds=[0,1,3,5]; // A [1 unit], emoji [2 units], कि [2 units]
 await runnerMutation('wrong UTF-16 offset',mixed,fixedGraphemeAdapter([0,1,2,4]),fixedGraphemeAdapter(codeUnitBounds),'synthetic boundary adapter');
 // When required capability absent, probe output must never even be requested.
 let probeCalled=0;
 const missing={...native,capabilities:[],probe(){probeCalled++;return {kind:'assertion',actualScalars:hex('é')}}};
 await runnerMutation('false-pass missing adapter',norm('NOR-902','e\u0301','é'),native,missing);
 assert.equal(probeCalled,0);
}
// Real lab JS evaluated with instrumented fake DOM sinks and harmless local synthetic markup;
// this verifies sink choice, NOT actual browser DOM/CSP/HTML rendering or execution.
function makeDom(){
 const unsafe=[];
 class Element{
  constructor(id){this.id=id;this.children=[];this.dataset={};this.classList={add(){}};this.value='';this._text='';}
  set textContent(v){this._text=String(v)} get textContent(){return this._text}
  set innerHTML(v){unsafe.push({id:this.id,value:String(v)});this._text=String(v)}
  addEventListener(){} replaceChildren(...nodes){this.children=nodes} append(...nodes){this.children.push(...nodes)}
 }
 const elements=new Map();
 const document={getElementById(id){if(!elements.has(id)) elements.set(id,new Element(id));return elements.get(id)},createElement(tag){return new Element(tag)}};
 return {unsafe,document};
}
async function labSinkCheck(source){
 const {unsafe,document}=makeDom(); const markup='<b>synthetic-only</b>';
 const fixture={id:'SHP-901',category:'shaping',scalars:hex(markup),purpose:'Independent benign sink sentinel',caseDigest:'0'.repeat(64)};
 const data={profile:'hi-Deva',corpusDigest:'0'.repeat(64),cases:[fixture],fonts:[]};
 const context=vm.createContext({document,fetch:async()=>({ok:true,json:async()=>data})});
 vm.runInContext(source,context,{timeout:1000});
 for(let i=0;i<20&&!context.indicLab;i++)await new Promise(r=>setImmediate(r));
 assert.ok(context.indicLab,'lab initialization did not complete under fake DOM');
 context.indicLab.setFixture(fixture.id);
 return {unsafe:unsafe.length,fixtureLength:document.getElementById('fixture').textContent.length,fixtureLiteral:document.getElementById('fixture').textContent===markup,sinks:unsafe.map(x=>x.id)};
}
async function htmlMutation(){
 const actual=fs.readFileSync(path.join(root,'web','lab.js'),'utf8');
 const needle="byId('fixture').textContent = text;";
 assert.equal(actual.split(needle).length,2,'review test requires exact single safe sink site');
 const altered=actual.replace(needle,"byId('fixture').innerHTML = text;");
 const control=await labSinkCheck(actual),mutant=await labSinkCheck(altered);
 assert.equal(control.unsafe,0);assert.equal(control.fixtureLiteral,true);assert.ok(mutant.unsafe>=1);assert.ok(mutant.sinks.every(s=>s==='fixture'));
 results.push({name:'unsafe HTML output',type:'actual lab script, in-memory sink mutation, instrumented fake DOM (no browser claim)',control,mutant});
}
async function runBenchmark(){
 const cases=[];
 for(let i=0;i<30;i++){
  const prefix=String.fromCharCode(65+Math.floor(i/26),97+(i%26));
  cases.push(norm('NOR-'+String(901+i),prefix+'e\u0301',prefix+'é'));
  cases.push(trunc('TRU-'+String(901+i),prefix+'कि😀',8,prefix+'कि'));
 }
 assert.equal(cases.length,60);assert.equal(new Set(cases.map(c=>c.scalars.join(','))).size,60);
 const t=performance.now();const report=await runCases(cases,native,{mode:'seed-draft'});const elapsedMs=performance.now()-t;
 assert.equal(report.body.exitCode,0);assert.equal(report.body.summary.totalCases,60);assert.equal(report.body.summary.requiredPassed,60);
 const raw=formatJsonReport(report), parsed=JSON.parse(raw);
 assert.equal(hash(canon(parsed.body)),parsed.bodyDigest);
 return {syntheticCases:60,normalization:30,truncation:30,notCorpusCoverage:true,fixtureBytes:Buffer.byteLength(canon(cases)),fixtureSha256:hash(canon(cases)),afterStartupMs:elapsedMs,withinProposed2Sec:elapsedMs<2000,bodyDigest:report.bodyDigest,canonicalBodySha256:hash(canon(parsed.body)),formattedReportSha256:hash(raw),normalizedEnvelopeSha256:hash(JSON.stringify({...parsed,generatedAt:null},null,2)),generatedAt:parsed.generatedAt,exit:report.body.exitCode,requiredPassed:report.body.summary.requiredPassed,maxRSSKiB:process.resourceUsage().maxRSS};
}
async function actualCorpus(){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'corpus','manifest.json'),'utf8'));
 const loaded=loadCorpus(path.join(root,'corpus',manifest.packs.find(p=>p.profile==='hi-Deva').file),{mode:'seed-draft'});
 const distinctArrays=new Set(loaded.corpus.cases.map(c=>c.scalars.join(','))).size;
 const observationCount=loaded.corpus.cases.filter(c=>c.oracle==='observation').length;
 assert.equal(loaded.corpus.cases.length,67);assert.equal(distinctArrays,60);assert.equal(observationCount,41);
 const result=await runCases(loaded.corpus.cases,native,{mode:'seed-draft',categories:['normalization','grapheme','truncation'],profile:loaded.corpus.profile,corpusDigest:loaded.fileSha256});
 const raw=formatJsonReport(result), parsed=JSON.parse(raw);
 assert.equal(hash(canon(parsed.body)),parsed.bodyDigest);
 assert.equal(result.body.summary.totalCases,26);
 // Exact CI lanes declare Unicode 17.0. Reject an unexpected launch profile rather than silently changing the gate.
 assert.equal(process.versions.unicode,'17.0','CI engine profile must be the pinned verified Unicode 17.0 runtime');
 assert.equal(result.body.summary.requiredPassed,16);assert.equal(result.body.summary.requiredIncomplete,10);assert.equal(result.body.summary.countsByVerdict['version-mismatch'],10);assert.equal(result.body.exitCode,2);
 return {officialCandidateCount:loaded.corpus.cases.length,distinctArrays,observationCount,selectedTextCount:result.body.summary.totalCases,bodyDigest:parsed.bodyDigest,formattedReportSha256:hash(raw),normalizedEnvelopeSha256:hash(JSON.stringify({...parsed,generatedAt:null},null,2)),generatedAt:parsed.generatedAt,exit:result.body.exitCode,summary:result.body.summary};
}
async function bounded(){
 const ok=norm('NOR-901','e\u0301','é');
 const control=await runCases([ok],native,{mode:'seed-draft',limits:{maxCases:1,maxScalarsPerCase:2}});
 assert.equal(control.body.exitCode,0);
 const negative=[];
 for(const [name,cases,limits] of [
  ['case limit',[ok,{...ok,id:'NOR-902'}],{maxCases:1,maxScalarsPerCase:2}],
  ['scalar limit',[ok],{maxCases:1,maxScalarsPerCase:1}]
 ]){
  let blocked;try{const r=await runCases(cases,native,{mode:'seed-draft',limits});blocked={exit:r.body.exitCode};}catch(e){blocked={exit:e.exitCode??null,code:e.code??null,name:e.name};}
  assert.ok(blocked.exit===2,name+' did not fail closed');
  negative.push({test:name,...blocked});
 }
 const caps=DEFAULT_SECURITY_LIMITS;
 const exactJson='{}'+' '.repeat(caps.maxJsonBytes-2);
 assert.deepEqual(safeJsonParse(exactJson),{});
 assert.throws(()=>safeJsonParse(exactJson+' '),e=>e.code==='INPUT_TOO_LARGE'&&e.exitCode===2);
 const depth=caps.maxJsonDepth;
 assert.doesNotThrow(()=>safeJsonParse('['.repeat(depth)+'0'+']'.repeat(depth)));
 assert.throws(()=>safeJsonParse('['.repeat(depth+1)+'0'+']'.repeat(depth+1)),e=>e.code==='JSON_DEPTH_EXCEEDED'&&e.exitCode===2);
 const exactScalars='a'.repeat(caps.maxScalarsPerCase);
 const longControl=await runCases([norm('NOR-950',exactScalars,exactScalars)],native,{mode:'seed-draft'});
 assert.equal(longControl.body.exitCode,0);
 await assert.rejects(()=>runCases([norm('NOR-950',exactScalars+'a',exactScalars+'a')],native,{mode:'seed-draft'}),e=>e.code==='CORPUS_VALIDATION_FAILED'&&e.exitCode===2);
 const toFixture=i=>{const group=Math.floor(i/1000),id='N'+String.fromCharCode(65+Math.floor(group/26),65+group%26)+'-'+String(i%1000).padStart(3,'0');return norm(id,'case-'+i,'case-'+i)};
 const cases=Array.from({length:caps.maxCases},(_,i)=>toFixture(i));
 const corpus={schemaVersion:1,profile:'hi-Deva',status:'candidate',cases};
 const v=validateCorpus(corpus);assert.equal(v.valid,true,JSON.stringify(v.errors.slice(0,4)));
 const over=validateCorpus({...corpus,cases:[...cases,toFixture(caps.maxCases)]});assert.equal(over.valid,false);
 return {control:control.body.exitCode,negative,defaults:{maxJsonBytes:caps.maxJsonBytes,exactJson:'pass',plusOneJson:'INPUT_TOO_LARGE',maxDepth:depth,exactDepth:'pass',plusOneDepth:'JSON_DEPTH_EXCEEDED',maxScalars:caps.maxScalarsPerCase,exactScalarRun:longControl.body.exitCode,plusOneScalarRun:'CORPUS_VALIDATION_FAILED',maxCases:caps.maxCases,exactCaseValidation:v.valid,plusOneCaseValidation:over.valid,oversizeCaseIssue:over.errors[0]?.code,peakRSSKiB:process.resourceUsage().maxRSS}};
}
const mode=process.argv[3]||'all';
assert.ok(['mutation','benchmark','corpus','bounded','all'].includes(mode),'Unknown engineering mode');
if(mode==='mutation'||mode==='all'){await verifyMutations();await htmlMutation();assert.equal(results.length,11);console.log(JSON.stringify({kind:'mutation',toolVersion:TOOL_VERSION,count:results.length,results}));}
if(mode==='benchmark'||mode==='all')console.log(JSON.stringify({kind:'benchmark',toolVersion:TOOL_VERSION,node:process.version,icu:process.versions.icu,unicode:process.versions.unicode,platform:process.platform,arch:process.arch,...await runBenchmark()}));
if(mode==='corpus'||mode==='all')console.log(JSON.stringify({kind:'corpus',...await actualCorpus()}));
if(mode==='bounded'||mode==='all')console.log(JSON.stringify({kind:'bounded',...await bounded()}));
