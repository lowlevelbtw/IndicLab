import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const projectDirs=[['core','.'],['schema-toolchain','ci/schema-toolchain'],['browser-toolchain','ci/browser-toolchain']];
const reports=[];
for(const [scope,rel] of projectDirs){
  const p=spawnSync('npm',['audit','--package-lock-only','--audit-level=high','--json','--ignore-scripts','--registry=https://registry.npmjs.org','--fetch-retries=0','--fetch-timeout=20000'],
    {cwd:path.join(root,rel),encoding:'utf8',timeout:60_000,maxBuffer:4*1024*1024});
  let report;
  try{report=JSON.parse(p.stdout)}catch{}
  let findings;
  if(!p.error&&!report?.error&&report?.metadata?.vulnerabilities){
    const c=report.metadata.vulnerabilities;
    findings={info:c.info??0,low:c.low??0,moderate:c.moderate??0,high:c.high??0,critical:c.critical??0,total:c.total??0};
  }
  const status=(!findings||p.error)?'BLOCKED':(p.status!==0||findings.high>0||findings.critical>0)?'FAIL':'PASS';
  reports.push({scope,status,counts:findings??null,exitCode:p.status,issueNames:report?.vulnerabilities?Object.keys(report.vulnerabilities).sort():[]});
}
console.log(JSON.stringify({scope:'Official npm audit registry; package-lock advisory threshold high, not exploitability analysis.',reports},null,2));
assert.ok(reports.every(r=>r.status==='PASS'),'At least one dependency audit failed or could not be verified; see status report');
