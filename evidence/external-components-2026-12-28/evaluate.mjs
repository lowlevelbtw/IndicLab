import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { graphemeSegments } from 'unicode-segmenter/grapheme';
import GraphemeSplitter from 'grapheme-splitter';
import GraphemerImport from 'graphemer';
import { verifyChunks, observeGraphemeBoundaries } from '../indic/dist/index.js';
const old = new GraphemeSplitter(), legacy15 = new GraphemerImport.default();
const engines = [
 ['unicode-segmenter@0.17.3','17.0.0',s=>[...graphemeSegments(s)].map(x=>x.segment)],
 ['grapheme-splitter@1.0.4','10.0.0',s=>old.splitGraphemes(s)],
 ['graphemer@1.4.0','15.0.0',s=>legacy15.splitGraphemes(s)]
];
function bounds(text, segments) {assert.equal(segments.join(''),text);let n=0;return [0,...segments.map(s=>n+=[...s].length)];}
function parseRows(v){ const file=`../indic/vendor/unicode/${v}/GraphemeBreakTest.txt`; const raw=fs.readFileSync(file); const rows=[]; for(const [i,line] of raw.toString('utf8').split('\n').entries()){const body=line.split('#')[0].trim();if(!body) continue;const tokens=body.split(/\s+/); const scalars=[],expected=[];for(const t of tokens){if(t==='÷') expected.push(scalars.length);else if(t!=='×')scalars.push(t);}rows.push({line:i+1,scalars,expected,text:String.fromCodePoint(...scalars.map(s=>parseInt(s,16)))});} return {sha256:crypto.createHash('sha256').update(raw).digest('hex'),rows};}
const out={source_commit:'ff30faad435b04bedd89128dbcca4ab2e38533428cee809a80b7ca3dcea0b662',environment:{node:process.version,icu:process.versions.icu,unicode:process.versions.unicode,platform:process.platform},scope:'actual external library differential evaluation and actual Voicebox chunk component; only declared matching Unicode row suite judged compatible; no native review or audio loss claim',standards:[],candidate_observations:[]};
for(const version of ['17.0.0','18.0.0']){const {sha256,rows}=parseRows(version);for(const [name,declared,fn] of engines){let mismatches=[];for(const r of rows){const actual=bounds(r.text,fn(r.text));if(JSON.stringify(actual)!==JSON.stringify(r.expected)){mismatches.push({line:r.line,scalars:r.scalars,expected:r.expected,actual});}}out.standards.push({name,declared,version,sha256,rows:rows.length,matches:rows.length-mismatches.length,mismatches:mismatches.length,status:declared===version?(mismatches.length?'published-row-mismatch':'published-rows-match'):'version-mismatch-differential-only',differences:mismatches});}}
const corpus=JSON.parse(fs.readFileSync('../indic/corpus/hi-Deva.candidate.json'));for(const c of corpus.cases.filter(x=>x.category==='grapheme')){const input=String.fromCodePoint(...c.scalars.map(s=>parseInt(s,16))); out.candidate_observations.push({id:c.id,scalars:c.scalars,expected:c.expected,observations:engines.map(([name,declared,fn])=>({name,declared,actual:bounds(input,fn(input)),status:declared===c.expected.unicode?'compatible-candidate-only':'version-mismatch-differential-only'}))});}
const voice=JSON.parse(fs.readFileSync('voicebox-observed.json'));for(const c of voice.cases){c.indiclab=verifyChunks(c.input,c.chunks,'utf8',c.budget);let off=0;const boundaries=new Set(observeGraphemeBoundaries(c.input));c.intermediate_scalar_cuts=c.chunks.slice(0,-1).map(x=>off+=[...x].length);c.cuts_inside_runtime_clusters=c.intermediate_scalar_cuts.filter(x=>!boundaries.has(x));assert.equal(c.indiclab.reassembled,c.python_reassembled);}
out.voicebox=voice;out.dependency_lock=JSON.parse(fs.readFileSync('package-lock.json'));fs.writeFileSync('external-evaluation.json',JSON.stringify(out,null,2)+'\n');for(const a of out.standards)console.log(a.name,a.version,a.rows,a.matches,a.mismatches,a.status);for(const c of voice.cases) console.log(c.id,c.indiclab,c.cuts_inside_runtime_clusters);
