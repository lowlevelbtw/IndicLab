import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  observeNormalization, observeGraphemeBoundaries, truncateGraphemeSafe,
  truncateByBoundaries, verifyChunks, checkAppTextTarget, createNodeTextAdapter,
  loadCorpus, runCases,
} from '../../dist/index.js';
import { spawnSync } from 'node:child_process';

describe('Packet 02 native text implementation', () => {
  it('normalization forms use independent literal expectations and reject malformed text', () => {
    assert.deepEqual(observeNormalization('\u0958', 'NFC'), ['0915','093C']);
    assert.deepEqual(observeNormalization('\u00E9', 'NFD'), ['0065','0301']);
    assert.deepEqual(observeNormalization('\uFB01', 'NFKC'), ['0066','0069']);
    assert.deepEqual(observeNormalization('\u2460', 'NFKD'), ['0031']);
    assert.throws(() => observeNormalization('\uD800', 'NFC'));
    assert.throws(() => observeNormalization('ok', 'BAD'));
    assert.deepEqual(observeNormalization('', 'NFC'), []);
  });
  it('grapheme scalar coordinates cover astral text, empty, and CRLF', () => {
    assert.deepEqual(observeGraphemeBoundaries('A😀क्ष'), [0,1,2,5]);
    assert.deepEqual(observeGraphemeBoundaries(''), [0]);
    assert.deepEqual(observeGraphemeBoundaries('a\r\nb'), [0,1,3,4]);
    assert.deepEqual(observeGraphemeBoundaries('क्\u200Cष'), [0,3,4]);
    assert.throws(() => observeGraphemeBoundaries('\uDC00'));
  });
  it('truncation respects all budget units and independent supplied boundaries', () => {
    const input = '😀किX';
    assert.equal(truncateByBoundaries(input,[0,1,3,4],'utf8',4), '😀');
    assert.equal(truncateByBoundaries(input,[0,1,3,4],'utf16',3), '😀');
    assert.equal(truncateByBoundaries(input,[0,1,3,4],'scalar',3), '😀कि');
    assert.equal(truncateByBoundaries(input,[0,1,3,4],'grapheme',2), '😀कि');
    assert.equal(truncateGraphemeSafe('किष','utf8',5),'');
    assert.equal(truncateGraphemeSafe('किष','utf8',6),'कि');
    assert.equal(truncateGraphemeSafe('abcdef','utf8',5,'…'),'ab…');
    assert.equal(truncateGraphemeSafe('abcdef','utf8',2,'…'),'ab');
    assert.equal(truncateGraphemeSafe('ab','utf8',2,'…'),'ab');
    assert.equal(truncateGraphemeSafe('', 'utf8', 0), '');
    assert.throws(()=>truncateGraphemeSafe('abc','grapheme',2,'\u0301'),/Ellipsis/);
    assert.throws(()=>truncateGraphemeSafe('abc','grapheme',2,'...'),/Ellipsis/);
    for (const budget of [-1,NaN,1.5,Infinity,Number.MAX_SAFE_INTEGER+1]) {
      assert.throws(() => truncateGraphemeSafe('x','utf8',budget));
    }
    for (const bad of [[],[0,0,4],[0,3,2,4],[1,4],[0,5],[0,2]]) {
      assert.throws(() => truncateByBoundaries(input,bad,'utf8',1));
    }
    assert.throws(() => truncateByBoundaries(input,[0,1,3,4],'bad',1));
  });
  it('detects lost chunks, split clusters, exceeded budget, and deliberate app mutations', () => {
    assert.throws(()=>verifyChunks('',[],'bad',1));
    assert.deepEqual(verifyChunks('कि😀',['कि','😀'],'utf8',6), {reassembled:true,withinBudget:true,preservesClusters:true});
    assert.deepEqual(verifyChunks('कि😀',['क','ि😀'],'utf8',7), {reassembled:true,withinBudget:true,preservesClusters:false});
    assert.deepEqual(verifyChunks('कि😀',['कि'],'utf8',6), {reassembled:false,withinBudget:true,preservesClusters:false});
    assert.deepEqual(verifyChunks('कि😀',['कि😀'],'utf8',5), {reassembled:true,withinBudget:false,preservesClusters:true});
    const input='क़्\u200Dष😀';
    const expected='क़्\u200Dष';
    const result=checkAppTextTarget({roundtrip:s=>s,truncate:()=>expected},input,expected,'utf8',15);
    assert.deepEqual(result,{exactRoundtrip:true,exactTruncation:true});
    for (const roundtrip of [s=>s.replace('\u093C',''),s=>s.replace('\u200D',''),s=>s.slice(0,-2)]) {
      assert.equal(checkAppTextTarget({roundtrip,truncate:()=>expected},input,expected,'utf8',15).exactRoundtrip,false);
    }
    assert.equal(checkAppTextTarget({roundtrip:s=>s,truncate:s=>s.slice(0,1)},input,expected,'utf8',15).exactTruncation,false);
    assert.throws(()=>checkAppTextTarget({roundtrip:()=> '\uD800',truncate:()=>expected},input,expected,'utf8',15));
  });
  it('candidate run fails closed on Unicode-version mismatch and stable refusal', async () => {
    const loaded=loadCorpus('corpus/hi-Deva.seed.json',{mode:'seed-draft'});
    const adapter=createNodeTextAdapter();
    const norm=await runCases(loaded.corpus.cases,adapter,{mode:'seed-draft',categories:['normalization']});
    assert.equal(norm.body.summary.requiredPassed,4);
    assert.equal(norm.body.exitCode,0);
    const all=await runCases(loaded.corpus.cases,adapter,{mode:'seed-draft',categories:['normalization','grapheme','truncation']});
    const is18=(process.versions.unicode||'').startsWith('18.');
    assert.equal(all.body.summary.requiredPassed,is18?15:8);
    assert.equal(all.body.exitCode,is18?0:2);
    if (!is18) assert.equal(all.body.summary.requiredIncomplete,7);
    const strict=await runCases(loaded.corpus.cases,adapter,{mode:'seed-draft',categories:['normalization'],strictProfile:'99.0.0'});
    assert.equal(strict.body.exitCode,2);
    const cli=spawnSync(process.execPath,['dist/cli/index.js','run','--allow-seed-draft','--profile','hi-Deva','--corpus','corpus/hi-Deva.seed.json','--suite','text','--format','json'],{encoding:'utf8'});
    assert.equal(cli.status,is18?0:2); assert.equal(JSON.parse(cli.stdout).body.summary.totalCases,15);
    assert.equal(spawnSync(process.execPath,['dist/cli/index.js','run','--suite','text']).status,2);
  });
});
