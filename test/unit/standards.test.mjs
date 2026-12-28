import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseNormalizationTests, parseGraphemeTests, runUnicodeDataSuite, UCD_FILES } from '../../dist/index.js';

const N='# NormalizationTest-17.0.0.txt\n';
const G='# GraphemeBreakTest-17.0.0.txt\n';
describe('Pinned Unicode tests',()=>{
  it('strict parsers support BOM, CRLF and comments, retaining duplicate upstream rows',()=>{
    const norm=parseNormalizationTests('\uFEFF'+N.replace('\n','\r\n')+'# comment\r\n@Part0 # tests\r\n0958;0915 093C;0915 093C;0915 093C;0915 093C;# remark\r\n0958;0915 093C;0915 093C;0915 093C;0915 093C;\r\n','17.0.0');
    assert.equal(norm.rows.length,2);assert.equal(norm.duplicateRows,1);
    assert.deepEqual(norm.rows[0].columns[1],['0915','093C']);
    const g=parseGraphemeTests(G+'÷ 0041 ÷ 1F600 ÷ 0915 × 093F ÷ # mixed\n÷ 0041 ÷ 1F600 ÷ 0915 × 093F ÷\n','17.0.0');
    assert.equal(g.duplicateRows,1);assert.deepEqual(g.rows[0].scalarBoundaries,[0,1,2,4]);
  });
  it('fails malformed rows, wrong version, empty suites, oversize and invalid scalars',()=>{
    for(const bad of ['','0041;0041;0041;0041;','0041;0041;0041;0041;0041','0041;;0041;0041;0041;','D800;D800;D800;D800;D800;','@Part9\n','0041;0041;0041;0041;0041;garbage']) assert.throws(()=>parseNormalizationTests(N+bad,'17.0.0'));
    for(const bad of ['', '× 0041 ÷','÷ D800 ÷','÷ 0041 ×','÷ 0041 × 0042','÷ 0041 @ 0042 ÷','÷ ÷','÷ 000041 ÷']) assert.throws(()=>parseGraphemeTests(G+bad,'17.0.0'));
    assert.throws(()=>parseNormalizationTests(N+'0041;0041;0041;0041;0041;','18.0.0'));
    assert.throws(()=>parseGraphemeTests(G+'÷ 0041 ÷','18.0.0'));
    assert.throws(()=>parseGraphemeTests(G+'#'.repeat(4*1024*1024),'17.0.0'));
  });
  it('integrity fails closed before running modified or absent files',()=>{
    const d=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-ucd-'));
    try {
      assert.throws(()=>runUnicodeDataSuite(d,'17.0.0'));
      assert.throws(()=>runUnicodeDataSuite(d,'../../etc'));
      fs.copyFileSync('vendor/unicode/LICENSE.txt',path.join(d,'LICENSE.txt'));
      fs.mkdirSync(path.join(d,'17.0.0'));
      fs.writeFileSync(path.join(d,'17.0.0','NormalizationTest.txt'),N+'0041;0041;0041;0041;0041;');
      assert.throws(()=>runUnicodeDataSuite(d,'17.0.0'),/integrity/);
      fs.writeFileSync(path.join(d,'LICENSE.txt'),'fake');
      assert.throws(()=>runUnicodeDataSuite(d,'17.0.0'),/license/);
    } finally { fs.rmSync(d,{recursive:true,force:true}); }
  });
  it('executes entire pinned Unicode17 and Unicode18 datasets without matching version false pass',()=>{
    for(const version of ['17.0.0','18.0.0']){
      const r=runUnicodeDataSuite('vendor/unicode',version);
      assert.equal(r.normalization.rows,UCD_FILES[version].NormalizationTest.rows);
      assert.equal(r.normalization.checks,r.normalization.rows*20);
      assert.equal(r.normalization.duplicateRows,13);
      assert.equal(r.grapheme.rows,UCD_FILES[version].GraphemeBreakTest.rows);
      assert.equal(r.grapheme.checks,r.grapheme.rows);
      assert.equal(r.grapheme.duplicateRows,2);
      if(process.versions.unicode==='17.0'){
        if(version==='17.0.0'){assert.equal(r.exitCode,0);assert.equal(r.normalization.mismatches,0);assert.equal(r.grapheme.mismatches,0);}
        else {assert.equal(r.exitCode,2);assert.equal(r.status,'version-mismatch');assert.equal(r.normalization.mismatches,672);assert.equal(r.grapheme.mismatches,10);}
      }else if(!version.startsWith(process.versions.unicode+'.') && version!==process.versions.unicode){
        assert.equal(r.exitCode,2);assert.equal(r.status,'version-mismatch');
      }
    }
  });
});
