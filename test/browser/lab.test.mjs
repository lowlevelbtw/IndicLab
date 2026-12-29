import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {startBrowserLab,runBrowserLab} from '../../dist/browser/index.js';
import {loadCorpus} from '../../dist/core/index.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const loaded=loadCorpus(path.join(ROOT,'corpus','hi-Deva.seed.json'),{mode:'seed-draft'});
const cases=loaded.corpus.cases.filter(c=>c.oracle==='observation');
const options={packageRoot:ROOT,cases,profile:loaded.corpus.profile,corpusDigest:loaded.fileSha256};
const request=(url,route,method='GET',headers={},body=undefined)=>new Promise((resolve,reject)=>{
  const req=http.request(new URL(url),{path:route,method,headers},res=>{
    const chunks=[];
    res.on('data',chunk=>chunks.push(chunk));
    res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
  });
  req.once('error',reject);
  req.setTimeout(5000,()=>req.destroy(new Error('HTTP test timeout')));
  req.end(body);
});

test('loopback exact allowlist, response security metadata, no arbitrary routes',async()=>{
  const session=await startBrowserLab(options);
  try {
    assert.match(session.url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const html=await request(session.url,'/');
    assert.equal(html.status,200);
    assert.match(html.headers['content-security-policy'],/default-src 'none'/);
    assert.match(html.headers['content-security-policy'],/frame-ancestors 'none'/);
    assert.equal(html.headers['x-content-type-options'],'nosniff');
    assert.equal(html.headers['x-frame-options'],'DENY');
    assert.equal(html.headers['cache-control'],'no-store');
    assert.equal(html.headers['cross-origin-resource-policy'],'same-origin');
    assert.match(html.body.toString(),/src="\/lab.js"/);
    for(const route of ['/lab.js','/lab.css','/cases.json','/fonts/manifest.json','/fonts/OFL-and-copyright.txt']){
      const res=await request(session.url,route); assert.equal(res.status,200,route);assert.ok(res.body.length>0);
    }
    const head=await request(session.url,'/','HEAD');
    assert.equal(head.status,200);assert.equal(head.body.length,0);assert.equal(Number(head.headers['content-length']),html.body.length);
    assert.equal((await request(session.url,'/unlisted.txt')).status,404);
    assert.equal((await request(session.url,'/cases.json?extra=1')).status,404);
    assert.equal((await request(session.url,'/fonts/')).status,404);
    assert.equal((await request(session.url,'/','POST')).status,405);
    assert.equal((await request(session.url,'/','GET',{Host:'example.test'})).status,403);
    assert.equal((await request(session.url,'/','GET',{'Content-Length':'1'},'x')).status,400);
  } finally {await session.close();await session.close();}
  await assert.rejects(request(session.url,'/'));
});

test('exact fixture payload and license-pinned font bytes',async()=>{
  const special={...cases[0],scalars:['003C','0074','0065','0078','0074','003E']};
  const session=await startBrowserLab({...options,cases:[special]});
  try {
    const payload=JSON.parse((await request(session.url,'/cases.json')).body);
    assert.deepEqual(payload.cases[0].scalars,special.scalars);
    assert.match(payload.cases[0].caseDigest,/^[a-f0-9]{64}$/);
    assert.equal(payload.corpusDigest,options.corpusDigest);
    const html=(await request(session.url,'/')).body.toString();
    assert.ok(!html.includes('<text>'));
    assert.equal(payload.fonts.length,4);
    const notice=(await request(session.url,'/fonts/OFL-and-copyright.txt')).body.toString();
    assert.match(notice,/SIL Open Font License/i);
    for(const font of payload.fonts){
      const result=await request(session.url,'/fonts/'+font.file);
      assert.equal(result.status,200);assert.equal(result.headers['content-type'],'font/ttf');
      assert.equal(createHash('sha256').update(result.body).digest('hex'),font.sha256);
    }
    assert.equal(payload.fonts.find(f=>f.file==='NotoSans-Regular.ttf').devanagariMainBlockCmapCount,0);
    assert.equal(payload.fonts.find(f=>f.file==='IndicLabLatinControl-Regular.ttf').sha256,'1c4a79b9a1e8619ca040ed552e3c14af533a6a851dca721e3956c24a4b5b78fd');
  } finally {await session.close();}
});

test('asset integrity failure and invalid observation selections fail closed',async()=>{
  await assert.rejects(startBrowserLab({...options,cases:[]}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(startBrowserLab({...options,cases:[cases[0],cases[0]]}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(startBrowserLab({...options,corpusDigest:'not-a-digest'}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(startBrowserLab({...options,cases:[{...cases[0],scalars:Array(257).fill('0915')}]}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(startBrowserLab({...options,cases:[loaded.corpus.cases.find(c=>c.oracle!=='observation')]}),{code:'BROWSER_LAB_INVALID'});
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'indiclab-browser-test-'));
  try {
    await fs.cp(path.join(ROOT,'web'),path.join(tmp,'web'),{recursive:true});
    const fontPath=path.join(tmp,'web','fonts','NotoSans-Regular.ttf');
    await fs.appendFile(fontPath,Buffer.from([1]));
    await assert.rejects(startBrowserLab({...options,packageRoot:tmp}),{code:'BROWSER_LAB_INVALID'});
    await assert.rejects(runBrowserLab({...options,packageRoot:tmp,engines:['chromium']}),{code:'BROWSER_LAB_INVALID'});
  } finally {await fs.rm(tmp,{recursive:true,force:true});}
});

test('abort and invalid engines preserve explicit incomplete status',async()=>{
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(startBrowserLab({...options,signal:controller.signal}),{exitCode:130});
  const report=await runBrowserLab({...options,signal:controller.signal,engines:['chromium']});
  assert.equal(report.exitCode,130);
  assert.equal(report.kind,'browser-lab');assert.equal(report.physicalImeVerified,false);
  assert.equal(report.engines.length,0);
  await assert.rejects(runBrowserLab({...options,engines:[]}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(runBrowserLab({...options,engines:['chromium','chromium']}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(runBrowserLab({...options,engines:['other']}),{code:'BROWSER_LAB_INVALID'});
  const running=new AbortController();
  const session=await startBrowserLab({...options,signal:running.signal});
  running.abort();
  await session.close();
  await assert.rejects(request(session.url,'/'));
});

test('static module syntax and no inline script or style (not browser execution)',async()=>{
  const result=spawnSync(process.execPath,['--check',path.join(ROOT,'web','lab.js')],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const html=await fs.readFile(path.join(ROOT,'web','index.html'),'utf8');
  assert.ok(!/<style\b|\sstyle\s*=|\son[a-z]+\s*=/i.test(html));
  for(const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
    assert.match(script[1],/\bsrc="\/lab\.js"/);
    assert.equal(script[2].trim(),'');
  }
});


test('screenshots refuse any non-canonical corpus before browser launch',async()=>{
  await assert.rejects(runBrowserLab({...options,engines:['chromium'],captureScreenshots:true}),{code:'BROWSER_LAB_INVALID'});
  const candidate=loadCorpus(path.join(ROOT,'corpus','hi-Deva.candidate.json'),{mode:'seed-draft'});
  const fixture=candidate.corpus.cases.find(c=>c.category==='shaping');
  const pinned={packageRoot:ROOT,cases:[fixture],profile:candidate.corpus.profile,corpusDigest:candidate.fileSha256,engines:['chromium']};
  await assert.rejects(runBrowserLab({...pinned,cases:[{...fixture,scalars:['0041']}],captureScreenshots:true}),{code:'BROWSER_LAB_INVALID'});
  await assert.rejects(runBrowserLab({...pinned,captureScreenshots:'true'}),{code:'BROWSER_LAB_INVALID'});
  const controller=new AbortController();controller.abort();
  const report=await runBrowserLab({...pinned,captureScreenshots:true,signal:controller.signal});
  assert.equal(report.exitCode,130);assert.equal(report.screenshotEvidence.syntheticOnly,true);
});
