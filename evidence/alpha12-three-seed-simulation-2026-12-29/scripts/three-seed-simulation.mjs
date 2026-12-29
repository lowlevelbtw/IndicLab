import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  decodeScalars, encodeTextToScalars, scalarOffsetToUtf8, scalarOffsetToUtf16,
  utf8OffsetToScalar, utf16OffsetToScalar, parseScalarHex
} from '../dist/core/scalars.js';
import { observeNormalization, observeGraphemeBoundaries, truncateGraphemeSafe,
  truncateByBoundaries, verifyChunksByBoundaries, verifyChunks } from '../dist/adapters/node.js';
import { canonicalJsonStringify } from '../dist/core/canonical.js';
import { runCases } from '../dist/core/runner.js';
import { escapeXml, formatReport } from '../dist/reporters/index.js';

const seed = Number(process.env.INDICLAB_SIM_SEED ?? '0x20261229');
assert(Number.isSafeInteger(seed) && seed > 0 && seed <= 0xffffffff, 'seed must be a nonzero uint32');
let state = seed;
function random(n) {
  state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
  return (state >>> 0) % n;
}
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const points = s => Array.from(s);
const hex = s => points(s).map(c => c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
const boundaryChars = [
  'A','\u0000','\u0001','\r','\n','\t','\u007F','\u0080','\u07FF','\u0800','\uD7FF','\uE000','\uFFFF','\u{10000}','\u{10FFFF}',
  'क','ख','ष','ि','्','़','ा','ं','ँ','ॐ','\u200C','\u200D','\u0600','\u0900','\u034F','\u0301','\u0327',
  'é','Å','Å','ﬁ','①','１','\uFE0F','\u{1F600}','\u{1F1EE}','\u{1F1F3}','\u{1F469}','\u{1F4BB}','\u{1F3FB}'
];
const clusters = ['क्षि','क्‍ष','क्‌ष','\r\n','e\u0301','👩‍💻','🇮🇳','👍🏻','\u0600','\u200D','\u093F'];
function sample(i, general=false) {
  const parts = [];
  for (let j = 0, n = random(9); j < n; j++) {
    const roll = random(10);
    if (roll < 6) parts.push(boundaryChars[random(boundaryChars.length)]);
    else if (roll < 9) parts.push(clusters[random(clusters.length)]);
    else if (general) {
      let cp = random(0x110000);
      if (cp >= 0xd800 && cp <= 0xdfff) cp += 0x800;
      parts.push(String.fromCodePoint(cp));
    } else parts.push(String.fromCharCode(0x0900 + random(128)));
  }
  // Distinguish otherwise repeated inputs without human-language semantics.
  const tag = '|' + seed.toString(36).slice(-2) + '-' + i.toString(36) + '|';
  return i % 2 ? tag + parts.join('') : parts.join('') + tag;
}
function segmentBounds(s) {
  const result = [0];
  let count = 0;
  for (const part of segmenter.segment(s)) {
    count += points(part.segment).length;
    result.push(count);
  }
  return result;
}
function metric(s,u) {
  if(u==='utf8')return Buffer.byteLength(s);
  if(u==='utf16')return s.length;
  if(u==='scalar')return points(s).length;
  return segmentBounds(s).length - 1;
}
const units=['utf8','utf16','scalar','grapheme'];
function prefixMetric(chars,bounds,idx,u) {
  return u==='grapheme' ? idx : metric(chars.slice(0,bounds[idx]).join(''),u);
}
const counts={scalars:0,normalization:0,truncation:0,chunks:0,serialization:0,runner:0};
const timings={}; const mismatches={...counts}; const samples=[]; const digest=createHash('sha256');
const scale=process.argv[2]===undefined?1:Number(process.argv[2]);
assert(Number.isInteger(scale)&&scale>=1&&scale<=10000);
const limit=n=>Math.max(1,Math.floor(n/scale));
function record(family,i,input,fn) {
  counts[family]++;digest.update(JSON.stringify([family,i,input])+'\n');
  try { fn(); } catch (err) {
    mismatches[family]++;
    if(samples.length<16)samples.push({family,index:i,input,error:String(err),actual:err?.actual,expected:err?.expected});
  }
}
function family(name, n, f) {
  const t=performance.now();
  for(let i=0;i<limit(n);i++) f(i);
  timings[name]=Math.round(performance.now()-t);
  console.error(name,counts[name],mismatches[name],timings[name]+'ms');
}
family('scalars',250000,i=>{
  const s=sample(i,true), k=random(points(s).length+1);
  record('scalars',i,[s,k],()=>{
    if(i%10===0) {
      const bad=s+(i%20===0?'\uD800':'\uDC00');
      assert.throws(()=>encodeTextToScalars(bad),e=>e.code==='ILL_FORMED_UTF16');
      assert.throws(()=>parseScalarHex(i%20===0?'D800':'DC00'));
      return;
    }
    const expected=hex(s); assert.deepEqual(encodeTextToScalars(s),expected);
    const d=decodeScalars(expected);
    assert.equal(d.text,s); assert.equal(d.scalarCount,points(s).length);
    assert.equal(d.utf8ByteLength,Buffer.byteLength(s)); assert.equal(d.utf16Length,s.length);
    const prefix=points(s).slice(0,k).join('');
    const u8=Buffer.byteLength(prefix),u16=prefix.length;
    assert.equal(scalarOffsetToUtf8(d,k),u8); assert.equal(utf8OffsetToScalar(d,u8),k);
    assert.equal(scalarOffsetToUtf16(d,k),u16); assert.equal(utf16OffsetToScalar(d,u16),k);
    if(k<expected.length) {
      const next=points(s)[k];
      if(Buffer.byteLength(next)>1)assert.throws(()=>utf8OffsetToScalar(d,u8+1));
      if(next.length===2)assert.throws(()=>utf16OffsetToScalar(d,u16+1));
    }
  });
});
family('normalization',100000,i=>{
  const s=sample(i,true), form=['NFC','NFD','NFKC','NFKD'][random(4)];
  record('normalization',i,[s,form],()=>{
    // Compare coordinate/scalar conversion against direct Unicode runtime APIs;
    // this is not an independent implementation of Unicode normalization.
    const expected=s.normalize(form);
    assert.deepEqual(observeNormalization(s,form),hex(expected));
    assert.deepEqual(observeNormalization(expected,form),hex(expected));
    assert.deepEqual(observeGraphemeBoundaries(s),segmentBounds(s));
  });
});
family('truncation',300000,i=>{
  const s=sample(i,true), u=units[random(4)], suffix=random(2)?'…':'', chars=points(s);
  const native=segmentBounds(s);
  const bounds=i%5===0 ? [0,...native.slice(1,-1).filter(()=>random(2)),chars.length] : native;
  const budget=random(prefixMetric(chars,bounds,bounds.length-1,u)+4);
  const useExplicit=i%5===0;
  record('truncation',i,[s,u,budget,suffix,bounds],()=>{
    // Enumerate complete supplied prefixes from largest to smallest.
    let expected=s;
    if(prefixMetric(chars,bounds,bounds.length-1,u)>budget) {
      const tail=metric(suffix,u)<=budget?suffix:'';
      expected=tail;
      for(let k=bounds.length-1;k>=0;k--) {
        const p=chars.slice(0,bounds[k]).join('');
        if(prefixMetric(chars,bounds,k,u)+metric(tail,u)>budget)continue;
        if(tail && p && !segmentBounds(p+tail).includes(bounds[k]))continue;
        expected=p+tail;break;
      }
    }
    const actual=useExplicit ? truncateByBoundaries(s,bounds,u,budget,suffix) : truncateGraphemeSafe(s,u,budget,suffix);
    assert.equal(actual,expected);
    if(u!=='grapheme'||!useExplicit) assert(metric(actual,u)<=budget);
  });
});
family('chunks',300000,i=>{
  const s=sample(i,true),chars=points(s),u=units[random(4)],b=segmentBounds(s);
  let k=random(chars.length+1), z=k+random(chars.length-k+1);
  if(i%4===0){k=b[random(b.length)];z=b.filter(v=>v>=k)[0];}
  const chunks=[chars.slice(0,k).join(''),chars.slice(k,z).join(''),chars.slice(z).join('')];
  if(i%7===0)chunks[1]+='!';
  const budget=random(metric(s,u)+3), explicit=i%2===0;
  record('chunks',i,[s,chunks,b,u,budget,explicit],()=>{
    let offset=0;
    const ends=chunks.map(c=>offset+=points(c).length);
    const reassembled=chunks.join('')===s;
    const invalid=reassembled?ends.filter(o=>!b.includes(o)):null;
    const preserves=invalid!==null&&invalid.length===0;
    if(explicit) {
      let over=null;
      if(u!=='grapheme')over=chunks.flatMap((c,n)=>metric(c,u)>budget?[n]:[]);
      else if(preserves)over=ends.flatMap((end,n)=>b.indexOf(end)-b.indexOf(n?ends[n-1]:0)>budget?[n]:[]);
      assert.deepEqual(verifyChunksByBoundaries(s,chunks,b,u,budget),{
        reassembled,preservesClusters:preserves,withinBudget:over===null?null:over.length===0,
        chunkEndScalarOffsets:ends,invalidBoundaryOffsets:invalid,overBudgetChunkIndexes:over
      });
    } else assert.deepEqual(verifyChunks(s,chunks,u,budget),{
      reassembled,preservesClusters:preserves,withinBudget:chunks.every(c=>metric(c,u)<=budget)
    });
  });
});
const xmlEntities={ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;', '\t':'&#x9;', '\n':'&#xA;', '\r':'&#xD;' };
function safeXml(s){
  return points(s).map(c=>{
    const p=c.codePointAt(0);
    if((p<=31&&![9,10,13].includes(p))||p===127||p===65534||p===65535||(p>=0xd800&&p<=0xdfff))
      return '[U+'+p.toString(16).toUpperCase().padStart(4,'0')+']';
    return xmlEntities[c]??c;
  }).join('');
}
family('serialization',40000,i=>{
  const s=sample(i,true)+'<&"\' >\t\r\n'+(i%5===0?'\uD800':''), obj={z:s,a:[i,true,null],m:{q:'é',p:1}};
  record('serialization',i,s,()=>{
    const expected='{"a":'+JSON.stringify(obj.a)+',"m":{"p":1,"q":"é"},"z":'+JSON.stringify(s)+'}';
    assert.equal(canonicalJsonStringify(obj),expected);
    assert.equal(canonicalJsonStringify({m:{p:1,q:'é'},z:s,a:obj.a}),expected);
    assert.equal(escapeXml(s),safeXml(s));
  });
});
const cases=JSON.parse(readFileSync(new URL('../corpus/hi-Deva.candidate.json',import.meta.url),'utf8')).cases;
const baseCases=['normalization','grapheme','truncation'].map(c=>cases.find(x=>x.category===c));
const t=performance.now();
for(let i=0;i<limit(10000);i++){
  const c=structuredClone(baseCases[random(3)]); c.purpose+=' synthetic simulation '+seed+'-'+i;
  const versions=[null,'17.0','18.0.0'], v=versions[random(3)], strict=versions[random(3)];
  const capability=random(4)!==0, kind=random(4);
  const supplied=kind===0 ? 'error':kind===1?'unsupported':'assertion';
  const adapter={id:'simulation',version:'1',environment:{},unicodeVersion:v,capabilities:capability?[c.category]:[],
    probe(){if(supplied!=='assertion')return {kind:supplied,message:'synthetic'};
      if(c.category==='grapheme')return {kind:'assertion',actualScalarBoundaries:kind===2?c.expected.scalarBoundaries:[0]};
      return {kind:'assertion',actualScalars:kind===2?c.expected.scalars:['0041']};}};
  const norm=x=>x==='17.0'?'17.0.0':x;
  let expected='pass';
  if(!capability)expected='unsupported';
  else if(c.category==='grapheme'&&(norm(v)!=='18.0.0'||(strict!==null&&norm(strict)!=='18.0.0')))expected='version-mismatch';
  else if(c.category==='normalization'&&(v===null||(strict!==null&&norm(strict)!==norm(v))))expected='version-mismatch';
  else if(c.category==='truncation'&&strict!==null&&norm(strict)!==norm(v))expected='version-mismatch';
  else if(kind===0)expected='error';else if(kind===1)expected='unsupported';else if(kind===3)expected='fail';
  const input=[c.id,i,v,strict,capability,kind];counts.runner++;digest.update(JSON.stringify(['runner',i,input])+'\n');
  try{
    const report=await runCases([c],adapter,{mode:'seed-draft',strictProfile:strict});
    const exit=expected==='pass'?0:expected==='fail'?1:2;
    assert.equal(report.body.exitCode,exit);
    assert.equal(report.body.results[0].verdict,expected);
    const json=JSON.parse(formatReport(report,'json'));
    assert.deepEqual(json,report);
    const junit=formatReport(report,'junit');
    const expectedCount=expected==='fail'?'failures="1" errors="0"':expected==='pass'?'failures="0" errors="0"':'failures="0" errors="1"';
    assert(junit.includes(expectedCount));
  }catch(err){mismatches.runner++;if(samples.length<16)samples.push({family:'runner',index:i,input,error:String(err),actual:err?.actual,expected:err?.expected});}
}
timings.runner=Math.round(performance.now()-t);console.error('runner',counts.runner,mismatches.runner,timings.runner+'ms');
const total=Object.values(counts).reduce((a,b)=>a+b,0), failed=Object.values(mismatches).reduce((a,b)=>a+b,0);
console.log(JSON.stringify({seed:'0x'+seed.toString(16),scale,node:process.version,icu:process.versions.icu,unicode:process.versions.unicode,platform:process.platform,arch:process.arch,counts,mismatches,total,failed,inputDigest:digest.digest('hex'),timingsMs:timings,samples},null,2));
if(failed)process.exitCode=1;
