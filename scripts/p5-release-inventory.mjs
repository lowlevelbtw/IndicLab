import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const out=process.argv[2];
assert.ok(out,'Supply an evidence directory');
fs.mkdirSync(out,{recursive:true});
const sha=(bytes,alg='sha256',encoding='hex')=>createHash(alg).update(bytes).digest(encoding);
function read(p){assert.ok(fs.lstatSync(p).isFile(),`Not a regular file: ${path.relative(root,p)}`);return fs.readFileSync(p)}
const json=p=>JSON.parse(read(p));
const npm=(args,cwd)=>{
  const result=spawnSync('npm',args,{cwd,encoding:'utf8',timeout:120_000,maxBuffer:16*1024*1024});
  if(result.error)throw result.error;
  return result;
};
const write=(file,value)=>fs.writeFileSync(path.join(out,file),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const pkg=json(path.join(root,'package.json'));
assert.equal(pkg.private,true,'Draft checkpoint must not be publishable');
assert.equal(pkg.license,'Apache-2.0');
assert.ok(pkg.files.includes('LICENSE'),'Owner-approved license must be explicitly allowlisted');
assert.deepEqual(pkg.dependencies,{});
assert.equal(pkg.peerDependencies.playwright,'1.62.1');
assert.equal(pkg.peerDependenciesMeta.playwright.optional,true);
function walk(rel){
  const full=path.join(root,rel), stat=fs.lstatSync(full);
  if(stat.isFile())return [rel];
  assert.ok(stat.isDirectory(),`Unexpected non-regular package path: ${rel}`);
  return fs.readdirSync(full).sort().flatMap(name=>walk(path.posix.join(rel,name)));
}
const expected=new Set(['package.json',...pkg.files.flatMap(walk)]);
const rejectedPath=/^\.|(?:^|\/)(?:\.env(?:\..+)?|node_modules|\.git|\.github|planning|evidence|logs|test|scripts|ci)(?:\/|$)|\.(?:pem|key|p12|pfx)$/i;
for(const rel of expected)assert.ok(!rejectedPath.test(rel),`Unexpected package member: ${rel}`);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'indiclab-p5-pack-'));
let pack;
try{
  const result=npm(['pack','--json','--ignore-scripts','--pack-destination',temp],root);
  assert.equal(result.status,0,`npm pack failed: ${result.stderr.slice(0,4096)}`);
  [pack]=JSON.parse(result.stdout);
  assert.equal(pack.filename,`indiclab-${pkg.version}.tgz`);
  const paths=pack.files.map(f=>f.path).sort();
  assert.deepEqual(paths,[...expected].sort(),'Package member allowlist mismatch');
  const tar=read(path.join(temp,pack.filename));
  assert.equal(tar.length,pack.size);
  assert.equal(sha(tar,'sha1'),pack.shasum);
  assert.equal('sha512-'+sha(tar,'sha512','base64'),pack.integrity);
  assert.ok(tar.length<=5*1024*1024,'Draft engineering package size cap exceeded');
  const list=spawnSync('tar',['-tzf',path.join(temp,pack.filename)],{encoding:'utf8',timeout:30_000,maxBuffer:2*1024*1024});
  assert.equal(list.status,0,'Tar archive member inspection failed');
  assert.deepEqual(list.stdout.trimEnd().split(/\r?\n/).sort(),paths.map(p=>`package/${p}`).sort());
  write('package-inventory.json',{name:pack.name,version:pack.version,filename:pack.filename,size:tar.length,sha256:sha(tar),
    integrity:pack.integrity,files:pack.files,scope:'Actual packed archive verified; not published.'});
}finally{fs.rmSync(temp,{recursive:true,force:true})}
const projects=[['core','.'],['schema-toolchain','ci/schema-toolchain'],['browser-toolchain','ci/browser-toolchain']];
const deps=[];
for(const [scope,rel] of projects){
  const cwd=path.join(root,rel), lock=json(path.join(cwd,'package-lock.json'));
  assert.equal(lock.lockfileVersion,3);
  for(const [entry,value] of Object.entries(lock.packages)){
    if(entry==='')continue;
    assert.match(entry,/^node_modules\//);
    assert.match(value.resolved,/^https:\/\/registry\.npmjs\.org\//);
    assert.match(value.integrity,/^sha512-[A-Za-z0-9+/=]+$/);
    const installed=fs.existsSync(path.join(cwd,entry,'package.json'));
    const meta=installed?json(path.join(cwd,entry,'package.json')):null;
    if(meta)assert.equal(meta.version,value.version);
    const license=meta?.license??value.license;
    assert.ok(typeof license==='string'&&license.length>0,`Missing dependency license: ${scope}/${entry}`);
    // Optional fsevents is Darwin-only, potentially has native install hook; CI uses --ignore-scripts and only Linux browser tooling.
    const hooks=meta?['preinstall','install','postinstall'].filter(k=>Object.hasOwn(meta.scripts??{},k)):null;
    if(meta)assert.equal(hooks.length,0,`Unexpected installed lifecycle hook: ${scope}/${entry}`);
    deps.push({scope,entry,version:value.version,integrity:value.integrity,license,installed,
      licenseEvidence:installed?'installed package metadata':'lock metadata only',hooks,lockedInstallScript:value.hasInstallScript??false,optional:value.optional??false});
  }
  const sbom=npm(['sbom','--package-lock-only','--sbom-format','spdx','--sbom-type','library'],cwd);
  assert.equal(sbom.status,0,`SBOM failed for ${scope}: ${sbom.stderr.slice(0,4096)}`);
  const parsed=JSON.parse(sbom.stdout);
  assert.match(parsed.spdxVersion,/^SPDX-/);
  write(`sbom-${scope}.spdx.json`,parsed);
}
write('dependency-inventory.json',{scope:'Separate lock graphs; browser toolchain not part of runtime tarball. License declarations observed, not legal clearance.',runtimeDependencies:0,optionalPeer:'playwright@1.62.1',projectLicense:pkg.license,dependencies:deps});
console.log(JSON.stringify({kind:'release-inventory',packageFiles:pack.files.length,packageBytes:pack.size,dependencyRecords:deps.length,locks:projects.length,projectLicense:pkg.license}));
