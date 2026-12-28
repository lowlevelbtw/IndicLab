import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../..',import.meta.url));
const out='/evidence';
const cgroup='/sys/fs/cgroup';
const constraints=Object.fromEntries(['cpu.max','memory.max','memory.swap.max','cpuset.cpus.effective'].map(n=>[n,fs.readFileSync(path.join(cgroup,n),'utf8').trim()]));
const cpuList=s=>new Set(s.split(',').flatMap(part=>{const [start,end]=part.split('-').map(Number);return Array.from({length:(end??start)-start+1},(_,i)=>start+i);}));
const status=fs.readFileSync('/proc/self/status','utf8');
const affinity=/^Cpus_allowed_list:\s+(.+)$/m.exec(status)?.[1].trim();
assert.ok(affinity);
const expected=[...cpuList(constraints['cpuset.cpus.effective'])].sort((a,b)=>a-b);
assert.equal(expected.length,2);
assert.deepEqual([...cpuList(affinity)].sort((a,b)=>a-b),expected);
const [quota,period]=constraints['cpu.max'].split(/\s+/).map(Number);
assert.equal(quota/period,2);
assert.equal(constraints['memory.max'],String(4*1024**3));
assert.equal(constraints['memory.swap.max'],'0');
assert.equal(os.availableParallelism(),2);
assert.equal(process.version,'v24.24.0');
assert.equal(process.versions.icu,'78.3');
assert.equal(process.versions.unicode,'17.0');
assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');
const runtime={constraints,affinity,availableParallelism:os.availableParallelism(),cpuModel:os.cpus()[0]?.model,hostVisibleMemoryBytes:os.totalmem(),versions:process.versions,platform:process.platform,arch:process.arch,kernel:os.release(),sourceBase:process.env.BENCHMARK_SOURCE_BASE,workflowCommit:process.env.BENCHMARK_COMMIT,image:process.env.BENCHMARK_IMAGE,workload:'Independent synthetic 60 distinct text fixtures (30 normalization and 30 truncation) from unchanged p5-engineering-worker.mjs. Separate original-corpus text selection is 26 assertions, not a 60-assertion corpus and not an actual Unicode 18 compatible target.'};
fs.writeFileSync(path.join(out,'environment.json'),JSON.stringify(runtime,null,2)+'\n');console.log(JSON.stringify({environment:runtime}));
const worker=path.join(root,'scripts','p5-engineering-worker.mjs');
const samples={benchmark:[],corpus:[]};
for(const mode of ['benchmark','corpus']){
  for(let repetition=1;repetition<=3;repetition++){
    const command=[process.execPath,'--max-old-space-size=256',worker,root,mode];
    const proc=spawnSync(command[0],command.slice(1),{cwd:root,encoding:'utf8',timeout:30_000,maxBuffer:2*1024*1024});
    fs.writeFileSync(path.join(out,mode+'-'+repetition+'.stdout.json'),proc.stdout??'');
    fs.writeFileSync(path.join(out,mode+'-'+repetition+'.stderr.txt'),proc.stderr??'');
    if(proc.error)throw proc.error;
    assert.equal(proc.status,0,mode+' worker failure');
    assert.equal(proc.stderr,'');
    const report=JSON.parse(proc.stdout);assert.equal(report.kind,mode);
    if(mode==='benchmark'){
      assert.equal(report.syntheticCases,60);assert.equal(report.normalization,30);assert.equal(report.truncation,30);
      assert.equal(report.notCorpusCoverage,true);assert.equal(report.requiredPassed,60);assert.equal(report.exit,0);
      assert.ok(Number.isFinite(report.afterStartupMs)&&report.afterStartupMs>=0&&report.afterStartupMs<2000);
      assert.equal(report.withinProposed2Sec,true);
      assert.equal(report.bodyDigest,report.canonicalBodySha256);
    }else{
      assert.equal(report.officialCandidateCount,67);assert.equal(report.distinctArrays,60);assert.equal(report.observationCount,41);
      assert.equal(report.selectedTextCount,26);assert.equal(report.exit,2);
      assert.equal(report.summary.requiredPassed,16);assert.equal(report.summary.requiredIncomplete,10);
      assert.equal(report.summary.countsByVerdict['version-mismatch'],10);
    }
    const entry={repetition,command,workerExit:proc.status,report};samples[mode].push(entry);console.log(JSON.stringify(entry));
  }
  for(const key of ['bodyDigest','normalizedEnvelopeSha256'])assert.equal(new Set(samples[mode].map(x=>x.report[key])).size,1,mode+' nondeterministic '+key);
}
assert.equal(new Set(samples.benchmark.map(x=>x.report.fixtureSha256)).size,1);
const timings=samples.benchmark.map(x=>x.report.afterStartupMs).sort((a,b)=>a-b);
const summary={gate:'Original 60-text fixture after-startup performance target',targetMs:2000,pass:true,repeats:3,medianMs:timings[1],worstMs:timings[2],maxRssKiB:Math.max(...samples.benchmark.map(x=>x.report.maxRSSKiB)),deterministicBodyAndTimestampNullEnvelope:true,scope:runtime.workload,actualCorpus:{selectedTextCount:26,passed:16,versionMismatch:10,reportExit:2},dedicatedPhysicalMachineNotClaimed:true};
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify({summary}));
