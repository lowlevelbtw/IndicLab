import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import {
  computeCaseDigest, decodeScalars, DEFAULT_SECURITY_LIMITS, EXIT_CODES,
  IndicLabError, readRegularFileBounded, safeJsonParse, sortCasesDeterministically,
  TOOL_VERSION, validateCaseEntry, type ExitCode, type ObservationCase,
  type SupportedProfile, type ValidationIssue,
} from '../core/index.js';
import { FONT_ASSETS } from '../browser/server.js';

export type HarfBuzzFont = 'sans' | 'serif' | 'main-block-control';
export interface HarfBuzzDiagnosticOptions {
  readonly packageRoot: string;
  readonly executable: string;
  readonly font: HarfBuzzFont;
  readonly cases: readonly ObservationCase[];
  readonly corpusDigest: string;
  readonly profile: SupportedProfile;
  readonly signal?: AbortSignal;
}

const MAX_CASES=128;
const MAX_SCALARS=256;
const MAX_EXECUTABLE_BYTES=64*1024*1024;
const MAX_FONT_BYTES=1024*1024;
const MAX_OUTPUT_BYTES=64*1024;
const MAX_STDERR_BYTES=8*1024;
const PROCESS_TIMEOUT_MS=3000;
const DIAGNOSTIC_TIMEOUT_MS=60_000;
const FONT_INDEX: Readonly<Record<HarfBuzzFont, number>>=Object.freeze({
  sans:0,serif:1,'main-block-control':2,
});
const NON_SINGLE_PARAGRAPH_SCALARS=new Set(['0000','000A','000B','000C','000D','0085','2028','2029']);
const SETTINGS=Object.freeze({
  direction:'ltr',script:'deva',language:'hi',clusterLevel:0,clusterUnit:'utf8-byte-offset',
  fontSize:'upem',featureSettings:'HarfBuzz font defaults; no overrides',
  outputFormat:'json',glyphNames:false,singleParagraph:true,
} as const);

interface Glyph {
  readonly glyph: number | string;
  readonly cluster: number;
  readonly dx:number; readonly dy:number; readonly ax:number; readonly ay:number;
}
export interface HarfBuzzObservation {
  readonly id: string;
  readonly category: ObservationCase['category'];
  readonly caseDigest: string;
  readonly scalars: readonly string[];
  readonly status: 'observation'|'error';
  readonly glyphs?: readonly Glyph[];
  readonly stderrByteLength?: number;
  readonly message?: string;
}
export interface HarfBuzzDiagnosticReport {
  readonly reportVersion:1;
  readonly kind:'harfbuzz-diagnostic';
  readonly toolVersion:string;
  readonly profile:string;
  readonly corpusDigest:string;
  readonly status:'observation'|'unavailable'|'error';
  readonly engineVersion:string|null;
  readonly versionProvenance:'explicit-executable-self-report'|null;
  readonly executableSha256:string|null;
  readonly font:typeof FONT_ASSETS[number]|null;
  readonly settings:typeof SETTINGS;
  readonly platform:string;
  readonly architecture:string;
  readonly nodeVersion:string;
  readonly selectedCases:number;
  readonly observations:readonly HarfBuzzObservation[];
  readonly omittedCases:number;
  readonly message?:string;
  readonly disclaimer:string;
  readonly exitCode:ExitCode;
}
interface ProcessResult {
  readonly status:'ok'|'unavailable'|'error'|'interrupted';
  readonly stdout?:Buffer;
  readonly stderrByteLength:number;
  readonly message?:string;
}

function invalid(message:string):never {
  throw new IndicLabError('HARFBUZZ_INVALID',message,EXIT_CODES.ERROR);
}

function validate(options:HarfBuzzDiagnosticOptions):readonly ObservationCase[] {
  if(typeof options.executable!=='string'||!path.isAbsolute(options.executable)||
     options.executable.includes('\0')||/^[\\/]{2}/.test(options.executable)) invalid('Use an explicit absolute trusted local hb-shape executable path.');
  if(typeof options.packageRoot!=='string'||!path.isAbsolute(options.packageRoot)) invalid('Use an absolute trusted package root.');
  if(!Object.hasOwn(FONT_INDEX,options.font)) invalid('Select a pinned font: sans, serif, or main-block-control.');
  if(options.profile!=='hi-Deva'||!/^[a-f0-9]{64}$/.test(options.corpusDigest)) invalid('Use a supported candidate corpus profile and digest.');
  if(!Array.isArray(options.cases)||options.cases.length<1||options.cases.length>MAX_CASES) invalid('Select 1–128 candidate shaping or fallback observations.');
  const ids=new Set<string>(), errors:ValidationIssue[]=[];
  for(const [i,c] of options.cases.entries()) {
    validateCaseEntry(c,`cases[${i}]`,ids,{...DEFAULT_SECURITY_LIMITS,maxScalarsPerCase:MAX_SCALARS},errors);
    if(errors.length!==0||c.oracle!=='observation'||c.review!=='candidate'||
       (c.category!=='shaping'&&c.category!=='fallback')||c.scalars.length===0) invalid('Select validated, nonempty candidate shaping or fallback cases only.');
    if(c.scalars.some((s:string)=>NON_SINGLE_PARAGRAPH_SCALARS.has(s))) invalid('HarfBuzz diagnostic accepts one paragraph without NUL or line separators.');
  }
  return sortCasesDeterministically(options.cases);
}
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');

function runTrusted(executable:string,args:readonly string[],signal:AbortSignal|undefined,timeout:number):Promise<ProcessResult> {
  if(signal?.aborted) return Promise.resolve({status:'interrupted',stderrByteLength:0,message:'Diagnostic interrupted.'});
  return new Promise(resolve=>{
    const env:NodeJS.ProcessEnv={LANG:'C',LC_ALL:'C'};
    if(process.platform==='win32'&&process.env.SystemRoot) env.SystemRoot=process.env.SystemRoot;
    let child:ReturnType<typeof spawn>;
    try {
      child=spawn(executable,[...args],{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe'],env});
    } catch {
      resolve({status:'error',stderrByteLength:0,message:'Trusted executable could not be started.'});return;
    }
    let settled=false, stdoutBytes=0,stderrBytes=0;
    const chunks:Buffer[]=[];
    const finish=(result:ProcessResult,stop=false)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);signal?.removeEventListener('abort',onAbort);
      if(stop) {
        try { child.kill('SIGKILL'); } catch { /* report remains incomplete */ }
        child.stdout?.destroy();child.stderr?.destroy();child.unref();
      }
      resolve(result);
    };
    const stop=(status:'error'|'interrupted',message:string)=>finish({status,stderrByteLength:stderrBytes,message},true);
    const onAbort=()=>stop('interrupted','Diagnostic interrupted; process termination requested.');
    const timer=setTimeout(()=>stop('error','Trusted executable exceeded diagnostic deadline; termination requested.'),timeout);
    signal?.addEventListener('abort',onAbort,{once:true});
    if(signal?.aborted)onAbort();
    child.stdout?.on('data',(chunk:Buffer)=>{
      if(settled)return;
      stdoutBytes+=chunk.length;
      if(stdoutBytes>MAX_OUTPUT_BYTES){stop('error','Trusted executable exceeded stdout limit.');return;}
      chunks.push(chunk);
    });
    child.stderr?.on('data',(chunk:Buffer)=>{
      if(settled)return;
      stderrBytes+=chunk.length;
      if(stderrBytes>MAX_STDERR_BYTES)stop('error','Trusted executable exceeded stderr limit.');
    });
    child.once('error',(error:NodeJS.ErrnoException)=>finish({
      status:error.code==='ENOENT'?'unavailable':'error',stderrByteLength:stderrBytes,
      message:error.code==='ENOENT'?'Trusted executable is unavailable.':'Trusted executable could not be started.',
    },true));
    child.once('close',(code,signalName)=>{
      if(code!==0||signalName)finish({status:'error',stderrByteLength:stderrBytes,message:'Trusted executable returned an unsuccessful status.'});
      else finish({status:'ok',stdout:Buffer.concat(chunks),stderrByteLength:stderrBytes});
    });
  });
}

function parseVersion(output:Buffer):string|null {
  try {
    const text=new TextDecoder('utf-8',{fatal:true}).decode(output);
    const first=text.split(/\r?\n/,1)[0]??'';
    // Only a bounded recognizable version token, never raw child output.
    const match=/^hb-shape \(HarfBuzz\) ([0-9]+\.[0-9]+\.[0-9]+(?:[-+.][A-Za-z0-9.-]+)?)$/.exec(first);
    return match&&match[1]!.length<=80?match[1]!:null;
  } catch { return null; }
}
function parseGlyphs(output:Buffer,caseEntry:ObservationCase):readonly Glyph[] {
  const raw=safeJsonParse(output,{maxJsonBytes:MAX_OUTPUT_BYTES,maxJsonDepth:8});
  if(!Array.isArray(raw)||raw.length>2048)invalid('HarfBuzz diagnostic output is not a bounded glyph array.');
  const decoded=decodeScalars(caseEntry.scalars);
  const boundaries=new Set(decoded.scalarToUtf8.slice(0,-1));
  const result:Glyph[]=[];
  const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=-2147483648&&v<=2147483647;
  for(const row of raw) {
    if(row===null||typeof row!=='object'||Array.isArray(row)) invalid('Invalid HarfBuzz glyph record.');
    const item=row as Record<string,unknown>;
    if(Object.keys(item).some(k=>!['g','cl','dx','dy','ax','ay'].includes(k))) invalid('Unsupported HarfBuzz glyph fields.');
    const glyph=item.g, cluster=item.cl, dx=item.dx,dy=item.dy,ax=item.ax,ay=item.ay;
    // Numeric IDs are requested. Some tools serialize gid tokens as strings.
    if(!((integer(glyph)&&glyph>=0)||(typeof glyph==='string'&&/^gid[0-9]{1,10}$/.test(glyph)))||
       !integer(cluster)||!boundaries.has(cluster)||!integer(dx)||!integer(dy)||!integer(ax)||!integer(ay)) {
      invalid('Invalid glyph index, UTF-8 cluster boundary or position.');
    }
    result.push({glyph,cluster,dx,dy,ax,ay});
  }
  return result;
}

export async function runHarfBuzzDiagnostic(options:HarfBuzzDiagnosticOptions):Promise<HarfBuzzDiagnosticReport> {
  const cases=validate(options);
  let engineVersion:string|null=null,executableSha256:string|null=null,font:typeof FONT_ASSETS[number]|null=null;
  const observations:HarfBuzzObservation[]=[];
  const report=(status:HarfBuzzDiagnosticReport['status'],message?:string):HarfBuzzDiagnosticReport=>({
    reportVersion:1,kind:'harfbuzz-diagnostic',toolVersion:TOOL_VERSION,profile:options.profile,corpusDigest:options.corpusDigest,
    status,engineVersion,versionProvenance:engineVersion===null?null:'explicit-executable-self-report',
    executableSha256,font,settings:SETTINGS,platform:os.platform(),architecture:os.arch(),nodeVersion:process.version,
    selectedCases:cases.length,observations,omittedCases:cases.length-observations.length,...(message?{message}:{}),
    disclaimer:'Trusted local hb-shape reported glyph positions only; no conformance, browser fallback/IME, linguistic visual review, or assertion. Executable identity and version are not independently certified.',
    exitCode:options.signal?.aborted?EXIT_CODES.INTERRUPTED:status==='observation'?EXIT_CODES.PASS:EXIT_CODES.ERROR,
  });
  if(options.signal?.aborted)return report('error','Diagnostic interrupted.');
  let fontPath:string,executable:string;
  try {
    const expected=FONT_ASSETS[FONT_INDEX[options.font]]!;
    const source=readRegularFileBounded(`web/fonts/${expected.file}`,{baseDir:options.packageRoot,maxBytes:MAX_FONT_BYTES,rejectSymlinks:true});
    if(hash(source.rawBytes)!==expected.sha256)return report('error','Pinned font digest verification failed.');
    fontPath=source.resolvedPath;font=expected;
  } catch {return report('error','Pinned font could not be read or verified.');}
  try {
    // Caller explicitly identifies trusted executable. No automatic PATH discovery.
    if(!fs.existsSync(options.executable))return report('unavailable','Explicit trusted hb-shape executable is unavailable.');
    if(fs.realpathSync(options.executable)!==path.resolve(options.executable))return report('error','Executable path must resolve directly to a trusted regular file.');
    const source=readRegularFileBounded(options.executable,{maxBytes:MAX_EXECUTABLE_BYTES,rejectSymlinks:true});
    executable=source.resolvedPath;executableSha256=hash(source.rawBytes);
  } catch{return report('error','Trusted executable could not be read or verified.');}
  const unchanged=()=>{
    try {
      return hash(readRegularFileBounded(executable,{maxBytes:MAX_EXECUTABLE_BYTES,rejectSymlinks:true}).rawBytes)===executableSha256&&
        hash(readRegularFileBounded(fontPath,{maxBytes:MAX_FONT_BYTES,rejectSymlinks:true}).rawBytes)===font!.sha256;
    } catch {return false;}
  };
  const deadline=Date.now()+DIAGNOSTIC_TIMEOUT_MS;
  const version=await runTrusted(executable,['--version'],options.signal,PROCESS_TIMEOUT_MS);
  if(!unchanged())return report('error','Executable or pinned font changed during diagnostic.');
  if(version.status!=='ok'||!version.stdout) return report(version.status==='unavailable'?'unavailable':'error',version.message);
  engineVersion=parseVersion(version.stdout);
  if(engineVersion===null)return report('error','Trusted executable did not report a recognized hb-shape version.');
  for(const fixture of cases) {
    if(options.signal?.aborted)return report('error','Diagnostic interrupted.');
    const remaining=deadline-Date.now();if(remaining<=0)return report('error','Diagnostic total time budget exceeded.');
    const entry={id:fixture.id,category:fixture.category,caseDigest:computeCaseDigest(fixture),scalars:[...fixture.scalars]};
    if(!unchanged())return report('error','Executable or pinned font changed during diagnostic.');
    const args=['--output-format=json','--no-glyph-names','--utf8-clusters','--cluster-level=0',
      '--direction=ltr','--script=deva','--language=hi','--font-size=upem','--single-par',
      `--unicodes=${fixture.scalars.join(',')}`,fontPath];
    const actual=await runTrusted(executable,args,options.signal,Math.min(PROCESS_TIMEOUT_MS,remaining));
    if(!unchanged())return report('error','Executable or pinned font changed during diagnostic.');
    if(actual.status!=='ok'||!actual.stdout) {
      observations.push({...entry,status:'error',message:actual.message});
      return report(actual.status==='unavailable'?'unavailable':'error','One or more shaping diagnostics did not complete.');
    }
    try {
      const glyphs=parseGlyphs(actual.stdout,fixture);
      observations.push({...entry,status:'observation',glyphs,stderrByteLength:actual.stderrByteLength});
    } catch {
      observations.push({...entry,status:'error',message:'Trusted executable output did not match the bounded glyph report contract.'});
      return report('error','Invalid shaping diagnostic output.');
    }
  }
  return report('observation');
}
