import {fork} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';

const WORKER=fileURLToPath(new URL('./bounded-operation-worker.mjs',import.meta.url));
const STARTUP_LIMIT_MS=15_000;
const CLEANUP_LIMIT_MS=5_000;
const OUTPUT_LIMIT_BYTES=1024*1024; // Preserve prior spawnSync default bound per stream.
const exactKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

/**
 * Start the fixed operation deadline only after the real CLI and its imported
 * modules are ready, before submitting the operation. A separate startup cap
 * and bounded cleanup prevent orphaned or indefinitely warming workers.
 */
export function runBoundedOperation(root,request,operationLimitMs,{startupDelayMs=0}={}){
  if(!Number.isInteger(operationLimitMs)||operationLimitMs<=0)throw new Error('Invalid operation deadline');
  return new Promise((resolve,reject)=>{
    const started=performance.now();
    const child=fork(WORKER,[root,String(startupDelayMs)],{
      cwd:root,execArgv:[],stdio:['ignore','pipe','pipe','ipc'],
    });
    let phase='startup',failure=null,result=null,startupMs=null,settled=false;
    let timer,stdoutBytes=0,stderrBytes=0;
    const stdout=[],stderr=[];
    const clear=()=>{if(timer!==undefined)clearTimeout(timer);};
    const finish=(err,value)=>{
      if(settled)return;
      settled=true;clear();
      child.removeListener('message',onMessage);
      child.removeListener('error',onError);
      child.removeListener('close',onClose);
      child.stdout.removeListener('data',onStdout);
      child.stderr.removeListener('data',onStderr);
      if(err)reject(err);else resolve(value);
    };
    const fail=message=>{
      if(failure||settled)return;
      failure=message instanceof Error?message:new Error(message);
      clear();
      try{child.kill('SIGKILL');}catch{}
      // Wait for the killed worker to close; do not wait indefinitely if
      // an abnormal OS/process error prevents the close event.
      timer=setTimeout(()=>finish(failure),CLEANUP_LIMIT_MS);
    };
    const collect=(chunks,isStdout,buffer)=>{
      if(failure||settled)return;
      if(isStdout)stdoutBytes+=buffer.length;else stderrBytes+=buffer.length;
      if((isStdout?stdoutBytes:stderrBytes)>OUTPUT_LIMIT_BYTES){
        fail('Test operation output exceeded 1 MiB per stream');
      }else chunks.push(buffer);
    };
    const onStdout=buffer=>collect(stdout,true,buffer);
    const onStderr=buffer=>collect(stderr,false,buffer);
    const onError=err=>fail(err);
    const onClose=(status,signal)=>{
      if(failure){finish(failure);return;}
      if(phase!=='cleanup'||result===null||signal!==null||status!==result.status){
        finish(new Error(`Test worker exited early or inconsistently (phase=${phase}, status=${status}, signal=${signal})`));return;
      }
      finish(null,{status,stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8'),
        startupMs,operationMs:result.elapsedMs,errorCode:result.errorCode});
    };
    function onMessage(message){
      if(failure||settled)return;
      if(phase==='startup'){
        if(!exactKeys(message,['type'])||message.type!=='ready'){fail('Malformed startup readiness');return;}
        startupMs=performance.now()-started;
        clear();phase='operation';
        // Timer starts before IPC send; the original actual-operation
        // deadlines remain strict and are not extended by slow Node startup.
        timer=setTimeout(()=>fail(`Test operation exceeded ${operationLimitMs} ms after ready`),operationLimitMs);
        try{child.send(request,err=>{if(err)fail(err);});}catch(err){fail(err);}
        return;
      }
      if(phase!=='operation'||!exactKeys(message,['type','status','errorCode','elapsedMs'])||
        message.type!=='result'||!Number.isInteger(message.status)||
        !(message.errorCode===null||typeof message.errorCode==='string')||
        !Number.isFinite(message.elapsedMs)||message.elapsedMs<0){
        fail('Malformed or unexpected test worker result');return;
      }
      // Independently enforce child-reported monotonic operation duration
      // even if the parent event loop was delayed in servicing its timer.
      if(message.elapsedMs>operationLimitMs){
        fail(`Test operation exceeded ${operationLimitMs} ms after ready`);return;
      }
      result=message;clear();phase='cleanup';
      timer=setTimeout(()=>fail('Test worker cleanup exceeded 5000 ms'),CLEANUP_LIMIT_MS);
    }
    child.stdout.on('data',onStdout);
    child.stderr.on('data',onStderr);
    child.on('message',onMessage);
    child.on('error',onError);
    child.on('close',onClose);
    timer=setTimeout(()=>fail('Test worker startup readiness exceeded 15000 ms'),STARTUP_LIMIT_MS);
  });
}
