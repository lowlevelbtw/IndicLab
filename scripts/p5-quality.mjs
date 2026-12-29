import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const requireTool=createRequire(new URL('../ci/schema-toolchain/package.json',import.meta.url));
const Ajv2020=requireTool('ajv/dist/2020').default;
const addFormats=requireTool('ajv-formats').default;
const ajv=new Ajv2020({allErrors:true,strict:true,$data:false,strictTypes:false,allowUnionTypes:true});
addFormats(ajv);
function regular(rel){
  assert.ok(!path.isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..'),`Unsafe inventory path ${rel}`);
  const full=path.join(root,rel);
  assert.ok(fs.lstatSync(full).isFile(),`Not a regular non-symlink file: ${rel}`);
  return fs.readFileSync(full);
}
const json=rel=>JSON.parse(regular(rel));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const inventory=[];
function verifyFile(rel,expected,bytes){
  const b=regular(rel), actual=sha(b);
  if(expected!==undefined)assert.equal(actual,expected,`Digest mismatch: ${rel}`);
  if(bytes!==undefined)assert.equal(b.length,bytes,`Byte count mismatch: ${rel}`);
  inventory.push({path:rel,bytes:b.length,sha256:actual});
}
for(const [file,schema] of [['corpus/hi-Deva.candidate.json','schemas/fixture.schema.json'],['corpus/hi-Deva.seed.json','schemas/fixture.schema.json'],['reviews/ledger.json','schemas/review-ledger.schema.json']]){
  const validator=ajv.compile(json(schema));
  const data=json(file);
  assert.ok(validator(data),`Draft 2020-12 schema failure: ${file}: ${JSON.stringify(validator.errors)}`);
  const extra={...data,p5UnexpectedProperty:true};
  assert.equal(validator(extra),false,`Schema accepted unknown root property: ${file}`);
  if(file.includes('corpus/')){
    const promoted=structuredClone(data);promoted.cases[0].review='approved';
    assert.equal(validator(promoted),false,'Schema accepted fabricated corpus approval');
  }else{
    assert.equal(data.records.length,0,'Candidate checkpoint unexpectedly contains review records');
    assert.equal(validator({...data,records:[{}]}),false,'Schema accepted malformed review record');
  }
}
const {validateCorpus}=await import('../dist/index.js');
for(const file of ['corpus/hi-Deva.candidate.json','corpus/hi-Deva.seed.json']){
  const corpus=json(file);
  assert.equal(validateCorpus(corpus).valid,true);
  const unique=new Set(corpus.cases.map(c=>c.scalars.join(','))).size;
  assert.equal(corpus.cases.length,file.includes('candidate')?67:37);
  if(file.includes('candidate'))assert.equal(unique,60);
}
for(const m of ['corpus/manifest.json','corpus/manifest.seed.json']){
  const manifest=json(m);
  assert.equal(manifest.mode,'candidate');
  assert.equal(manifest.reviewed,false);
  assert.equal(manifest.packs.length,1);
  const pack=manifest.packs[0];
  assert.equal(pack.reviewedCaseCount,0);
  assert.equal(pack.nativeReviewerApprovals,0);
  const expected=m.includes('seed')?'hi-Deva.seed.json':'hi-Deva.candidate.json';
  assert.equal(pack.file,expected);
  verifyFile(`corpus/${pack.file}`,pack.sha256);
  assert.equal(json(`corpus/${pack.file}`).cases.length,pack.caseCount);
}
// Explicitly count each unique scalar sequence once in its primary category.
const candidate=json('corpus/hi-Deva.candidate.json');
const allocation=json('corpus/primary-category-allocation.json');
const byId=new Map(candidate.cases.map(c=>[c.id,c]));
assert.equal(allocation.corpusSha256,sha(regular('corpus/hi-Deva.candidate.json')));
assert.equal(allocation.primaryIds.length,60);
const allocated=new Set();const categories=new Map();
for(const id of allocation.primaryIds){
  const fixture=byId.get(id);assert.ok(fixture,'Unknown primary fixture');
  const key=fixture.scalars.join(',');assert.ok(!allocated.has(key),'Repeated primary sequence');allocated.add(key);
  categories.set(fixture.category,(categories.get(fixture.category)??0)+1);
}
assert.equal(allocated.size,new Set(candidate.cases.map(c=>c.scalars.join(','))).size);
assert.equal(categories.size,8);assert.ok([...categories.values()].every(n=>n>=5));
assert.deepEqual(Object.fromEntries(categories),allocation.counts);
const ucd=json('vendor/unicode/manifest.json');
assert.equal(ucd.license,'Unicode License v3');
assert.equal(ucd.files.length,4);
verifyFile('vendor/unicode/LICENSE.txt',ucd.licenseSha256);
for(const item of ucd.files){
  assert.match(item.source,/^https:\/\/www\.unicode\.org\/Public\//);
  verifyFile(`vendor/unicode/${item.file}`,item.sha256,item.bytes);
}
const fonts=json('web/fonts/manifest.json');
assert.equal(fonts.license,'OFL-1.1');
assert.equal(fonts.fonts.length,4);
verifyFile('web/fonts/OFL-and-copyright.txt');
for(const font of fonts.fonts)verifyFile(`web/fonts/${font.file}`,font.sha256,font.bytes);
const control=fonts.fonts.find(f=>f.file==='IndicLabLatinControl-Regular.ttf');
assert.equal(control.sourceSha256,fonts.fonts.find(f=>f.file===control.sourceFile).sha256);
assert.equal(control.license,'OFL-1.1');
// Inspect actual Unicode BMP format-4 cmap (both Unicode and Windows Unicode).
const fb=regular('web/fonts/IndicLabLatinControl-Regular.ttf');
const tables=fb.readUInt16BE(4);let cmap=null;
for(let i=0;i<tables;i++){
  const o=12+i*16;
  if(fb.toString('ascii',o,o+4)==='cmap') cmap=fb.readUInt32BE(o+8);
}
assert.notEqual(cmap,null);assert.equal(fb.readUInt16BE(cmap),0);
const count=fb.readUInt16BE(cmap+2);assert.equal(count,2);
for(let i=0;i<count;i++){
  const e=cmap+4+i*8,p=fb.readUInt16BE(e),encoding=fb.readUInt16BE(e+2),sub=cmap+fb.readUInt32BE(e+4);
  assert.ok(p===0 || (p===3&&encoding===1),'Unexpected cmap platform');assert.equal(fb.readUInt16BE(sub),4);
  const segments=fb.readUInt16BE(sub+6)/2;assert.ok(segments>=2&&segments<100);
  const endAt=sub+14,startAt=endAt+segments*2+2,deltaAt=startAt+segments*2,rangeAt=deltaAt+segments*2;
  const mapped=[];
  for(let j=0;j<segments;j++){
    const from=fb.readUInt16BE(startAt+2*j),to=fb.readUInt16BE(endAt+2*j),delta=fb.readInt16BE(deltaAt+2*j),range=fb.readUInt16BE(rangeAt+2*j);
    assert.ok(from<=to&&(to<=0x7e||from===0xffff&&to===0xffff),'Unexpected cmap range');
    for(let cp=from;cp<=to;cp++){
      const v=range===0?(cp+delta)&0xffff:fb.readUInt16BE(rangeAt+2*j+range+2*(cp-from));
      const glyph=range===0?v:v===0?0:(v+delta)&0xffff;
      if(glyph!==0)mapped.push(cp);
    }
  }
  assert.deepEqual(mapped,Array.from({length:95},(_,i)=>i+0x20));
}

function walk(dir){
  const files=[];
  for(const ent of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){
    const rel=path.posix.join(dir,ent.name);
    assert.ok(!ent.isSymbolicLink(),`Unexpected symlink in inspected source: ${rel}`);
    if(ent.isDirectory())files.push(...walk(rel));
    else if(ent.isFile())files.push(rel);
  }
  return files.sort();
}
const checked=[];
for(const rel of [...walk('scripts'),...walk('test'),...walk('web')].filter(x=>/\.(?:m?js|cjs)$/.test(x))){
  const result=spawnSync(process.execPath,['--check',path.join(root,rel)],{cwd:root,encoding:'utf8',timeout:10_000});
  assert.equal(result.status,0,`JS syntax hygiene failure: ${rel}`);checked.push(rel);
}
const runtimeSources=[...walk('src'),...walk('web')].filter(x=>/\.(?:ts|m?js|html|css)$/.test(x));
const unsafe=[/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,/\bgh[pousr]_[A-Za-z0-9]{35,}\b/,/\bAKIA[A-Z0-9]{16}\b/];
for(const rel of runtimeSources){
  const data=regular(rel).toString('utf8');
  assert.ok(!unsafe.some(pattern=>pattern.test(data)),`Credential-like marker in runtime source: ${rel}`);
}
for(const rel of fs.readdirSync(root)){
  assert.ok(!/^\.env(?:\..+)?$|^(?:id_rsa|id_ed25519)$|\.(?:pem|key|p12|pfx)$/i.test(rel),`Unexpected credential-like root filename: ${rel}`);
}
function checkChecksumManifest(file,historical=false){
  const lines=regular(file).toString('utf8').split(/\r?\n/).filter(Boolean);
  const files=new Set();
  for(const line of lines){
    const m=/^([a-f0-9]{64})  (.+)$/.exec(line);
    assert.ok(m,`Malformed checksum line in ${file}`);
    assert.ok(!files.has(m[2]),`Duplicate checksum path in ${file}`);files.add(m[2]);
    const rel=historical&&m[2]==='README.md'?'planning/handoff-v0.1/README.md':m[2];
    assert.ok(!m[2].split(/[\\/]/).includes('..')&&!path.isAbsolute(m[2]));
    assert.equal(sha(regular(rel)),m[1],`Manifest digest mismatch: ${rel}`);
  }
  return files;
}
const historicalFiles=checkChecksumManifest('planning/handoff-v0.1/SHA256SUMS.txt',true);
const sourceFiles=checkChecksumManifest('SHA256SUMS.txt');
assert.equal(historicalFiles.size,14);
assert.ok(sourceFiles.has('planning/handoff-v0.1/SHA256SUMS.txt'),'Historical nested manifest must be verified by top-level checksum');
const historicalChecks=historicalFiles.size,sourceChecks=sourceFiles.size;
console.log(JSON.stringify({kind:'quality',schemaDraft:'2020-12',schemaDocumentsChecked:3,semanticCorpusChecks:2,
  staticHygiene:{jsSyntaxFiles:checked.length,runtimeSourcesCredentialMarkerScanned:runtimeSources.length,scope:'Targeted filename/marker checks, not exhaustive secret scan or general lint.'},
  sourceChecks,historicalChecks,assetInventory:inventory,projectLicense:'Apache-2.0 (original project materials; third-party licenses separate)'},null,2));
