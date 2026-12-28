// Test-only cooperative worker. Import production operations before readiness;
// awaiting IPC makes startup latency independent of the operation watchdog.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';

const root=path.resolve(process.argv[2]??'');
const startupDelay=Number(process.argv[3]??0);
if (!Number.isInteger(startupDelay)||startupDelay<0||startupDelay>2500||typeof process.send!=='function') {
  throw new Error('Invalid test worker setup');
}
const {runCli}=await import(pathToFileURL(path.join(root,'dist','cli','index.js')).href);
const {readRegularFileBounded}=await import(pathToFileURL(path.join(root,'dist','core','index.js')).href);
// Controlled negative/positive watchdog self-test only; no production option.
if(startupDelay)await delay(startupDelay);

process.once('message',async request=>{
  const started=performance.now();
  let status, errorCode=null;
  try{
    if(request?.kind==='cli'&&Array.isArray(request.args)&&request.args.every(x=>typeof x==='string')){
      status=await runCli(request.args);
    }else if(request?.kind==='readRegular'&&typeof request.file==='string'){
      try{readRegularFileBounded(request.file);status=0;}
      catch(e){status=e?.exitCode??2;errorCode=typeof e?.code==='string'?e.code:'INTERNAL';}
    }else if(request?.kind==='hold'){
      // Watchdog negative control: deliberately never complete within its
      // short operation deadline. This is not a production CLI operation.
      await delay(10_000);
      status=0;
    }else throw new Error('Malformed test operation');
  }catch(e){
    status=2;errorCode=typeof e?.code==='string'?e.code:'INTERNAL';
    process.stderr.write('Unexpected test worker operation error\n');
  }
  const elapsedMs=performance.now()-started;
  if(!Number.isInteger(status))throw new Error('Invalid operation status');
  process.exitCode=status;
  process.send({type:'result',status,errorCode,elapsedMs},err=>{
    if(err)process.exitCode=2;
    if(process.connected)process.disconnect();
  });
});
process.send({type:'ready'});
