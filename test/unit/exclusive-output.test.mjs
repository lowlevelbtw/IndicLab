import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { writeFileAtomic } from '../../dist/core/index.js';

describe('Exclusive new browser report writer',()=>{
  it('does not overwrite existing regular file or input alias',()=>{
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-exclusive-'));
    try{
      const target=path.join(base,'report.json');
      fs.writeFileSync(target,'existing');
      assert.throws(()=>writeFileAtomic(target,'new',{baseDir:base,exclusive:true}),/already exists/);
      assert.equal(fs.readFileSync(target,'utf8'),'existing');
      const input=path.join(base,'input.json');fs.writeFileSync(input,'input');
      const alias=path.join(base,'hardlink.json');fs.linkSync(input,alias);
      assert.throws(()=>writeFileAtomic(alias,'new',{baseDir:base,exclusive:true,inputPaths:[input]}));
      assert.equal(fs.readFileSync(input,'utf8'),'input');
    }finally{fs.rmSync(base,{recursive:true,force:true});}
  });
  it('publishes exactly one complete file under concurrent creation and cleans temporaries',{timeout:15000},async()=>{
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-exclusive-race-'));
    const target=path.join(base,'race.json');
    const moduleUrl=pathToFileURL(path.resolve('dist/core/index.js')).href;
    try{
      const processes=Array.from({length:8},(_,i)=>new Promise((resolve,reject)=>{
        const script=`import {writeFileAtomic} from ${JSON.stringify(moduleUrl)}; try {writeFileAtomic(process.argv[1],process.argv[3],{baseDir:process.argv[2],exclusive:true});} catch(e){if(e.code==='OUTPUT_EXISTS')process.exitCode=2;else throw e;}`;
        const p=spawn(process.execPath,['--input-type=module','-e',script,target,base,JSON.stringify({writer:i,payload:'x'.repeat(20000)})],{stdio:'ignore'});
        p.once('error',reject);p.once('exit',code=>resolve({id:i,code}));
      }));
      const r=await Promise.all(processes);
      const wins=r.filter(x=>x.code===0);
      assert.equal(wins.length,1);assert.equal(r.filter(x=>x.code===2).length,7);
      const data=JSON.parse(fs.readFileSync(target,'utf8'));
      assert.equal(data.writer,wins[0].id);assert.equal(data.payload,'x'.repeat(20000));
      assert.deepEqual(fs.readdirSync(base),['race.json']);
    }finally{fs.rmSync(base,{recursive:true,force:true});}
  });
});
