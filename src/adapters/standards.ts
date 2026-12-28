import path from 'node:path';
import { createHash } from 'node:crypto';
import { decodeScalars, parseScalarHex } from '../core/scalars.js';
import { decodeUtf8Strict, readRegularFileBounded } from '../core/security.js';
import { observeGraphemeBoundaries, observeNormalization, type NormalizationForm } from './node.js';

export type DataVersion = '17.0.0' | '18.0.0';
export const UCD_FILES = {
  '17.0.0': {
    NormalizationTest: { sha256: '5019ffd530751a741900c849c0e010332f142a3612234639bd200b82138a87db', bytes: 2827429, rows: 20034 },
    GraphemeBreakTest: { sha256: 'e2d134d2c52919bace503ebb6a551c1855fe1a1faec18478c78fff254a1793ec', bytes: 126570, rows: 766 },
  },
  '18.0.0': {
    NormalizationTest: { sha256: '25a50d816764b04abfb4a646d3eb2b2a803284c3873d9a06757b94fe4513dde3', bytes: 2863708, rows: 20171 },
    GraphemeBreakTest: { sha256: 'b0cf047ee94485bbdc846de2b902f5f8a815f6b674f9d04223cddadd91c9df31', bytes: 137090, rows: 853 },
  },
} as const;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_ROWS = 30000;
const MAX_SCALARS = 4096;
const MAX_FAILURE_SAMPLES = 20;
export const UNICODE_LICENSE_SHA256 = 'e7a93b009565cfce55919a381437ac4db883e9da2126fa28b91d12732bc53d96';

interface NormalizationRow {
  readonly line: number;
  readonly columns: readonly (readonly string[])[];
}
interface GraphemeRow {
  readonly line: number;
  readonly scalars: readonly string[];
  readonly scalarBoundaries: readonly number[];
}
function boundedLines(input: string): string[] {
  if (Buffer.byteLength(input,'utf8') > MAX_FILE_BYTES) throw new Error('Unicode source exceeds bounded input size.');
  return input.replace(/^\uFEFF/, '').split(/\r?\n/);
}
function scalarSequence(s: string): string[] {
  if (!s.length) return [];
  const tokens = s.split(/\s+/);
  if (tokens.length > MAX_SCALARS) throw new Error('Unicode test row exceeds scalar limit.');
  for (const token of tokens) parseScalarHex(token);
  return tokens;
}
function requireDataHeader(lines: readonly string[], kind: string, version: DataVersion): void {
  if (lines[0] !== `# ${kind}-${version}.txt`) throw new Error('Unicode file header version/type mismatch.');
}
export function parseNormalizationTests(input: string, version: DataVersion): { rows: NormalizationRow[]; duplicateRows: number } {
  const lines = boundedLines(input);
  requireDataHeader(lines, 'NormalizationTest', version);
  const rows: NormalizationRow[] = [], seen = new Set<string>();
  let duplicateRows=0;
  for (let i=1;i<lines.length;i++) {
    const line=lines[i]!.split('#',1)[0]!.trim();
    if (!line) continue;
    if (/^@Part[0-5]$/.test(line)) continue;
    const fields=line.split(';');
    if (fields.length !== 6 || fields[5]!.trim() !== '') throw new Error(`Malformed normalization row at line ${i+1}.`);
    const columns=fields.slice(0,5).map(v=>scalarSequence(v.trim()));
    if (columns.some(c=>c.length===0)) throw new Error(`Empty normalization field at line ${i+1}.`);
    const key=JSON.stringify(columns);
    if (seen.has(key)) duplicateRows++; else seen.add(key);
    rows.push({line:i+1,columns});
    if(rows.length>MAX_ROWS) throw new Error('Unicode test row limit exceeded.');
  }
  if(!rows.length) throw new Error('No normalization test rows.');
  return {rows,duplicateRows};
}
export function parseGraphemeTests(input: string, version: DataVersion): { rows: GraphemeRow[]; duplicateRows: number } {
  const lines=boundedLines(input);
  requireDataHeader(lines,'GraphemeBreakTest',version);
  const rows:GraphemeRow[] = [], seen=new Set<string>();
  let duplicateRows=0;
  for(let i=1;i<lines.length;i++){
    const line=lines[i]!.split('#',1)[0]!.trim();
    if(!line) continue;
    const tokens=line.split(/\s+/);
    if(tokens.length<3 || tokens.length%2!==1 || tokens[0]!=='÷' || tokens.at(-1)!=='÷') throw new Error(`Malformed grapheme row at line ${i+1}.`);
    const scalars:string[]=[], scalarBoundaries:number[]=[];
    for(let j=0;j<tokens.length;j++){
      const token=tokens[j]!;
      if(j%2===0){
        if(token!=='÷' && token!=='×') throw new Error(`Unexpected boundary marker at line ${i+1}.`);
        if(token==='÷') scalarBoundaries.push(scalars.length);
      }else{
        parseScalarHex(token);scalars.push(token);
      }
    }
    if(scalars.length>MAX_SCALARS) throw new Error('Unicode test row exceeds scalar limit.');
    const key=JSON.stringify([scalars,scalarBoundaries]);
    if(seen.has(key)) duplicateRows++;else seen.add(key);
    rows.push({line:i+1,scalars,scalarBoundaries});
    if(rows.length>MAX_ROWS) throw new Error('Unicode test row limit exceeded.');
  }
  if(!rows.length) throw new Error('No grapheme test rows.');
  return {rows,duplicateRows};
}
function sha(bytes:Uint8Array):string{return createHash('sha256').update(bytes).digest('hex');}
function assertVersion(version:string):asserts version is DataVersion {
  if(!Object.hasOwn(UCD_FILES,version)) throw new Error('Unsupported Unicode test-data version.');
}
function verifyLicense(vendorRoot:string):void {
  const {rawBytes}=readRegularFileBounded(path.join(vendorRoot,'LICENSE.txt'),{rejectSymlinks:true});
  if(sha(rawBytes)!==UNICODE_LICENSE_SHA256) throw new Error('Unicode data license file hash mismatch.');
}
function verifiedSource(vendorRoot:string,version:DataVersion,kind:keyof (typeof UCD_FILES)[DataVersion]):string {
  const meta=UCD_FILES[version][kind];
  const {rawBytes}=readRegularFileBounded(path.join(vendorRoot,version,`${kind}.txt`),{rejectSymlinks:true});
  if(rawBytes.byteLength!==meta.bytes || sha(rawBytes)!==meta.sha256) throw new Error(`Pinned ${kind} integrity check failed.`);
  return decodeUtf8Strict(rawBytes);
}
function matches(a:readonly unknown[],b:readonly unknown[]):boolean{return a.length===b.length&&a.every((x,i)=>x===b[i]);}

/** Executes every published data row, including upstream duplicates; not a blanket conformance claim. */
export function runUnicodeDataSuite(vendorRoot:string,version:string) {
  assertVersion(version);verifyLicense(vendorRoot);
  const norm=parseNormalizationTests(verifiedSource(vendorRoot,version,'NormalizationTest'),version);
  const grapheme=parseGraphemeTests(verifiedSource(vendorRoot,version,'GraphemeBreakTest'),version);
  if(norm.rows.length!==UCD_FILES[version].NormalizationTest.rows || grapheme.rows.length!==UCD_FILES[version].GraphemeBreakTest.rows)
    throw new Error('Published test suite row count mismatch.');
  const runtimeUnicode=process.versions.unicode??null;
  const matched=runtimeUnicode!==null && (runtimeUnicode===version || `${runtimeUnicode}.0`===version);
  const sampleNorm:{line:number;form:NormalizationForm;inputColumn:number;expectedColumn:number}[]=[];
  let normFailures=0,normChecks=0;
  for(const row of norm.rows) {
    for(const form of ['NFC','NFD','NFKC','NFKD'] as const) {
      for(let i=0;i<5;i++){
        const j=form==='NFC'?(i<=2?1:3):form==='NFD'?(i<=2?2:4):form==='NFKC'?3:4;
        const actual=observeNormalization(decodeScalars(row.columns[i]!).text,form);
        normChecks++;
        if(!matches(actual,row.columns[j]!)){ normFailures++;
          if(sampleNorm.length<MAX_FAILURE_SAMPLES) sampleNorm.push({line:row.line,form,inputColumn:i+1,expectedColumn:j+1});
        }
      }
    }
  }
  const sampleGrapheme:{line:number;expected:readonly number[];actual:readonly number[]}[]=[];
  let graphemeFailures=0,graphemeChecks=0;
  const segmenterAvailable=typeof Intl.Segmenter==='function';
  if(segmenterAvailable){
    for(const row of grapheme.rows) {
      const actual=observeGraphemeBoundaries(decodeScalars(row.scalars).text);
      graphemeChecks++;
      if(!matches(actual,row.scalarBoundaries)){graphemeFailures++;
        if(sampleGrapheme.length<MAX_FAILURE_SAMPLES) sampleGrapheme.push({line:row.line,expected:row.scalarBoundaries,actual});
      }
    }
  }
  const status=!matched?'version-mismatch':!segmenterAvailable?'unsupported':normFailures+graphemeFailures>0?'fail':'pass';
  return {
    unicodeDataVersion:version,runtimeUnicode,icu:process.versions.icu??null,node:process.version,
    segmentationRequestedLocale:'und',segmentationResolvedLocale:segmenterAvailable?new Intl.Segmenter('und',{granularity:'grapheme'}).resolvedOptions().locale:null,
    status,exitCode:status==='pass'?0:status==='fail'?1:2,
    scope:'Published data rows only; not full Unicode conformance or linguistic review. Version mismatch rows are differential observations, never conformance assertions.',
    normalization:{rows:norm.rows.length,duplicateRows:norm.duplicateRows,checks:normChecks,mismatches:normFailures,samples:sampleNorm},
    grapheme:{rows:grapheme.rows.length,duplicateRows:grapheme.duplicateRows,checks:graphemeChecks,mismatches:graphemeFailures,available:segmenterAvailable,samples:sampleGrapheme},
  };
}
