import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn,spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cli=path.resolve('dist/cli/index.js');
const run=(args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:90000});
describe('Browser lab CLI integration',()=>{
  it('preserves stable refusal and strict run zero-required gate',()=>{
    let r=run(['lab']);assert.equal(r.status,2);assert.match(r.stderr,/STABLE_CORPUS_UNAVAILABLE/);
    r=run(['run','--allow-seed-draft','--category','editing']);assert.equal(r.status,2);assert.match(r.stderr,/ZERO_REQUIRED_CASES_SELECTED/);
  });
  it('rejects invalid observation filters and engine/output configuration',()=>{
    for(const [args,code] of [
      [['--category','normalization'],'INVALID_LAB_CATEGORY'],
      [['--case','NOR-001'],'INVALID_LAB_CASE'],
      [['--case','no-such'],'INVALID_LAB_CASE'],
      [['--case','SHP-001','--category','editing'],'ZERO_LAB_CASES_SELECTED'],
      [['--engine','safari'],'INVALID_BROWSER_ENGINE'],
      [['--out','report.json'],'INVALID_LAB_OUTPUT'],
      [['--engine','chromium','--out-dir','.'],'INVALID_LAB_OUTPUT'],
      [['--screenshots'],'INVALID_LAB_SCREENSHOTS'],
      [['--engine','chromium','--screenshots','--corpus','corpus/hi-Deva.candidate.json'],'INVALID_LAB_SCREENSHOTS'],
      [['--engine','chromium','--screenshots','--case','EDT-001'],'BROWSER_LAB_INVALID'],
    ]){
      const r=run(['lab','--allow-seed-draft',...args]);assert.equal(r.status,2);assert.match(r.stderr,new RegExp(code));
    }
  });
  it('reports optional engine status without converting diagnostics into assertions',()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-lab-cli-'));
    try {
      const out=path.join(temp,'lab.json');
      const r=run(['lab','--allow-seed-draft','--case','EDT-001','--engine','chromium','--out',out,'--out-dir',temp]);
      const report=JSON.parse(fs.readFileSync(out,'utf8'));
      assert.equal(report.kind,'browser-lab');
      assert.equal(Object.hasOwn(report,'screenshotEvidence'),false);
      assert.equal(Object.hasOwn(report.engines[0],'screenshots'),false);
      assert.equal(r.status,report.exitCode);
      assert.equal(report.engines.length,1);
      assert.equal(report.engines[0].engine,'chromium');
      assert.ok(['observation','unavailable','error'].includes(report.engines[0].status));
      if(report.engines[0].status==='observation') assert.equal(r.status,0);
      else assert.equal(r.status,2);
      const old=fs.readFileSync(out);
      const again=run(['lab','--allow-seed-draft','--case','EDT-001','--engine','chromium','--out',out,'--out-dir',temp]);
      assert.equal(again.status,2);assert.match(again.stderr,/OUTPUT_EXISTS/);
      assert.deepEqual(fs.readFileSync(out),old);
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  });
  it('serves candidate-only manual lab on loopback, then closes on Ctrl+C', {timeout:15000,skip:process.platform==='win32'?'Programmatic POSIX SIGINT child verification; Windows console behavior untested.':false}, async()=>{
    const child=spawn(process.execPath,[cli,'lab','--allow-seed-draft','--case','SHP-001'],{stdio:['ignore','pipe','pipe']});
    let output='',error='',seen=false;
    const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
    try {
      const url=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('Lab startup timeout '+error)),5000);
        child.stdout.on('data',data=>{
          output+=data.toString();
          const match=output.match(/http:\/\/127\.0\.0\.1:\d+\/?/);
          if(match&&!seen){seen=true;clearTimeout(timer);resolve(match[0]);}
        });
        child.stderr.on('data',data=>error+=data.toString());
        child.once('exit',code=>{if(!seen){clearTimeout(timer);reject(new Error('Lab exited '+code+': '+error));}});
      });
      const response=await fetch(url,{signal:AbortSignal.timeout(3000)});
      assert.equal(response.status,200);
      const html=await response.text();assert.match(html,/IndicLab/i);
      child.kill('SIGINT');
      const result=await exit;assert.equal(result.code,130);
    } finally { if(child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');}
  });
});
