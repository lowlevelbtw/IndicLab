import path from 'node:path';
import { computeCaseDigest, canonicalJsonStringify, sha256Hex } from '../core/canonical.js';
import { decodeScalars, parseScalarHex } from '../core/scalars.js';
import { readRegularFileBounded, safeJsonParse, hasUnpairedSurrogate } from '../core/security.js';
import { validateCorpus } from '../core/validation.js';
import { EXIT_CODES, IndicLabError, type CorpusCase, type ValidatedCorpus } from '../core/types.js';

const HEX=/^[0-9a-f]{64}$/;
const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const SAFE_EVIDENCE=/^[A-Za-z0-9_.\/-]{1,240}$/;
const REVIEW_ROLES=['technical','native-hindi','devanagari-specialist','ime-human'] as const;
const SCOPES=['technical','linguistic','visual','ime'] as const;
const KINDS=['standard-source','test-report','screenshot','ime-trace','notes'] as const;
const LIMIT_RECORDS=1000;
const LIMIT_EVIDENCE=16;
const MAX_EVIDENCE_BYTES=4*1024*1024;
const TOTAL_EVIDENCE_BYTES=32*1024*1024;

function invalid(message:string):never {
  throw new IndicLabError('REVIEW_LEDGER_INVALID',message,EXIT_CODES.ERROR);
}

function obj(value:unknown,keys:readonly string[],name:string):Record<string,unknown>{
  if(typeof value!=='object'||value===null||Array.isArray(value)||
    (Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)) invalid(`${name} must be a plain object.`);
  const o=value as Record<string,unknown>;
  if(Object.keys(o).length!==keys.length || keys.some(k=>!Object.hasOwn(o,k)) || Object.keys(o).some(k=>!keys.includes(k))) invalid(`${name} has invalid or unknown fields.`);
  return o;
}
function str(v:unknown,max:number,name:string):string {
  if(typeof v!=='string'||v.length<1||v.length>max||v.trim().length===0||hasUnpairedSurrogate(v)||/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(v)) invalid(`${name} must be a bounded nonempty string.`);
  return v;
}
function digest(v:unknown,name:string):string {
  if(typeof v!=='string'||!HEX.test(v)) invalid(`${name} must be a lowercase SHA-256 digest.`);
  return v;
}
function one<T extends readonly string[]>(v:unknown,allowed:T,name:string):T[number] {
  if(typeof v!=='string'||!allowed.includes(v)) invalid(`${name} is invalid.`);
  return v as T[number];
}
function utc(v:unknown):string {
  const t=str(v,24,'createdAt');
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(t)||!Number.isFinite(Date.parse(t))||new Date(t).toISOString()!==t) invalid('createdAt must be an exact UTC ISO timestamp.');
  return t;
}
function relativeEvidence(v:unknown):string{
  const p=str(v,240,'evidence path');
  if(!SAFE_EVIDENCE.test(p)||p.startsWith('/')||p.split('/').some(c=>c===''||c==='.'||c==='..')) invalid('Evidence path must be a bounded local relative path.');
  return p;
}

type ReviewRole=(typeof REVIEW_ROLES)[number];
type Scope=(typeof SCOPES)[number];
interface EvidenceRef {
  readonly path:string;readonly sha256:string;readonly kind:(typeof KINDS)[number];
  /** For screenshot: exact browser version/OS/font digest. For IME: actual manual configuration. */
  readonly context: Record<string,unknown>|null;
}
interface ReviewBody {
  readonly schemaVersion:1;readonly profile:'hi-Deva';readonly caseId:string;
  readonly revision:1;readonly caseDigest:string;readonly oracle:CorpusCase['oracle'];readonly scope:Scope;
  readonly source:{readonly url:string;readonly version:string;readonly sha256:string|null};
  readonly reviewer:{readonly pseudonym:string;readonly competence:ReviewRole;readonly humanDeclared:true;readonly publicPseudonymConsent:true;readonly conflicts:string};
  readonly decision:'approve'|'reject'|'withdraw';readonly rationale:string;readonly createdAt:string;
  readonly supersedes:string|null;readonly evidence:readonly EvidenceRef[];
}
interface ReviewRecord {readonly body:ReviewBody;readonly recordDigest:string}
export interface ReviewLedgerResult {
  readonly valid:true; readonly records:number; readonly referencedCases:number;
  readonly activeClaims:number; readonly withdrawnClaims:number;readonly claimedApprovals:number;
  readonly trustedApprovalCount:0;readonly reviewedCaseCount:0;readonly nativeReviewerApprovals:0;
  readonly stableEligible:false;readonly status:'unverified-human-review';readonly disclaimer:string;
}

function evidenceContext(raw:unknown,kind:EvidenceRef['kind']):Record<string,unknown>|null{
  if(kind==='screenshot'){
    const o=obj(raw,['browser','browserVersion','os','fontSha256','viewport'],'screenshot context');
    str(o.browser,64,'browser');str(o.browserVersion,128,'browserVersion');str(o.os,128,'os');
    digest(o.fontSha256,'fontSha256');str(o.viewport,64,'viewport');
    return o;
  }
  if(kind==='ime-trace'){
    const o=obj(raw,['os','inputMethod','configuration','humanActions','committedScalars','compositionObserved','physicalImeDeclared'],'IME context');
    for(const key of ['os','inputMethod','configuration','humanActions']) str(o[key],key==='humanActions'?2048:128,key);
    if(!Array.isArray(o.committedScalars)||o.committedScalars.length>4096) invalid('IME committedScalars must be a bounded scalar array.');
    for(const v of o.committedScalars) if(typeof v!=='string') invalid('IME committed scalar must be a string.');else parseScalarHex(v);
    if(typeof o.compositionObserved!=='boolean'||o.physicalImeDeclared!==true) invalid('IME trace must explicitly declare physical human input and composition-observation status.');
    return o;
  }
  if(raw!==null) invalid('Unexpected evidence context for this kind.');
  return null;
}
function validateBody(raw:unknown,caseMap:Map<string,CorpusCase>):ReviewBody{
  const b=obj(raw,['schemaVersion','profile','caseId','revision','caseDigest','oracle','scope','source','reviewer','decision','rationale','createdAt','supersedes','evidence'],'review body');
  if(b.schemaVersion!==1||b.profile!=='hi-Deva'||b.revision!==1) invalid('Review schema/profile/revision is unsupported.');
  const id=str(b.caseId,64,'caseId');
  const fixture=caseMap.get(id);
  if(!fixture||b.caseDigest!==computeCaseDigest(fixture)||b.oracle!==fixture.oracle) invalid('Review record is not bound to the exact candidate case digest and oracle.');
  const scope=one(b.scope,SCOPES,'scope');
  if(scope==='ime'&&fixture.category!=='input') invalid('IME review scope only applies to input fixtures.');
  if(scope==='visual'&&!['shaping','fallback','wrapping'].includes(fixture.category)) invalid('Visual review scope only applies to shaping/fallback/wrapping fixtures.');
  if(scope==='linguistic'&&!fixture.requiresNativeReview) invalid('This fixture does not declare a linguistic review requirement.');
  const source=obj(b.source,['url','version','sha256'],'review source');
  if(source.url!==fixture.source) invalid('Review source URL must match the candidate source.');
  const version=str(source.version,64,'source version');
  if(fixture.oracle==='standard-candidate'){
    if(version!=='18.0.0') invalid('Standard-candidate review must identify the Unicode 18.0.0 profile.');
    digest(source.sha256,'standard source SHA-256');
  }else if(source.sha256!==null) digest(source.sha256,'source SHA-256');
  const r=obj(b.reviewer,['pseudonym','competence','humanDeclared','publicPseudonymConsent','conflicts'],'reviewer');
  const pseudonym=str(r.pseudonym,64,'pseudonym');
  if(!SAFE_ID.test(pseudonym)||r.humanDeclared!==true||r.publicPseudonymConsent!==true) invalid('Public pseudonym and explicit human declaration/consent are required.');
  const role=one(r.competence,REVIEW_ROLES,'reviewer competence');
  if(scope==='technical'&&role!=='technical'||scope==='linguistic'&&!['native-hindi','devanagari-specialist'].includes(role)||
    scope==='visual'&&!['native-hindi','devanagari-specialist'].includes(role)||scope==='ime'&&role!=='ime-human') invalid('Review scope and declared competence do not match.');
  str(r.conflicts,512,'conflicts');
  const decision=one(b.decision,['approve','reject','withdraw'] as const,'decision');
  str(b.rationale,2048,'rationale');utc(b.createdAt);
  if(b.supersedes!==null) digest(b.supersedes,'supersedes');
  if(decision==='withdraw'&&b.supersedes===null) invalid('Withdrawal must reference its previous record digest.');
  if(!Array.isArray(b.evidence)||b.evidence.length>LIMIT_EVIDENCE||(decision!=='withdraw'&&b.evidence.length===0)) invalid('Review requires bounded evidence references.');
  const seen=new Set<string>();
  for(const rawRef of b.evidence){
    const e=obj(rawRef,['path','sha256','kind','context'],'evidence reference');
    const p=relativeEvidence(e.path);if(seen.has(p)) invalid('Duplicate evidence path.');seen.add(p);
    digest(e.sha256,'evidence SHA-256');
    const kind=one(e.kind,KINDS,'evidence kind');
    evidenceContext(e.context,kind);
  }
  const refs=b.evidence as EvidenceRef[];
  if(decision!=='withdraw'){
    if(fixture.oracle==='standard-candidate' && !refs.some(e=>e.kind==='standard-source'&&e.sha256===source.sha256)) invalid('Standard claim requires source bytes linked by the exact source hash.');
    if(scope==='visual'&&!refs.some(e=>e.kind==='screenshot')) invalid('Visual review requires a screenshot evidence reference.');
    if(scope==='ime'&&!refs.some(e=>e.kind==='ime-trace')) invalid('IME review requires a physical-input trace reference.');
  }
  return b as unknown as ReviewBody;
}

/** Integrity digest only. It is not an identity signature or an approval. */
export function computeReviewRecordDigest(body:unknown):string{
  return sha256Hex(canonicalJsonStringify(body));
}

/** Validate detached record shape, exact case binding, evidence bytes and revision chain.
 * No identity, competence or human-review claim is certified; stable promotion is always unavailable.
 */
export function verifyReviewLedger(raw:unknown,corpus:ValidatedCorpus,evidenceRoot:string):ReviewLedgerResult{
  const verified=validateCorpus(corpus);
  if(!verified.valid||!verified.corpus) invalid('Candidate corpus failed validation.');
  const root=obj(raw,['schemaVersion','profile','records'],'review ledger');
  if(root.schemaVersion!==1||root.profile!==verified.corpus.profile||!Array.isArray(root.records)||root.records.length>LIMIT_RECORDS) invalid('Review ledger schema/profile/record count is invalid.');
  const caseMap=new Map(verified.corpus.cases.map(c=>[c.id,c]));
  const seenRecords=new Set<string>();
  const active=new Map<string,ReviewRecord>();
  const referenced=new Set<string>();
  const evidenceChecked=new Map<string,string>();
  let totalBytes=0,withdrawn=0;
  for(const rawRecord of root.records){
    const r=obj(rawRecord,['body','recordDigest'],'review record');
    const body=validateBody(r.body,caseMap);
    const recordDigest=digest(r.recordDigest,'recordDigest');
    if(recordDigest!==computeReviewRecordDigest(body)||seenRecords.has(recordDigest)) invalid('Review record digest mismatch or duplicate.');
    seenRecords.add(recordDigest);referenced.add(body.caseId);
    const key=JSON.stringify([body.caseId,body.reviewer.pseudonym,body.scope]);
    const prev=active.get(key);
    if(prev){
      if(body.supersedes!==prev.recordDigest||body.createdAt<=prev.body.createdAt||
        body.reviewer.competence!==prev.body.reviewer.competence) invalid('Review revision/withdrawal must reference the exact preceding claim by the same reviewer and scope.');
      if(body.decision==='withdraw'&&prev.body.decision==='withdraw') invalid('Cannot withdraw an already withdrawn record.');
    }else if(body.supersedes!==null||body.decision==='withdraw') invalid('Review record references a missing prior claim.');
    for(const e of body.evidence){
      const prior=evidenceChecked.get(e.path);
      if(prior!==undefined){if(prior!==e.sha256) invalid('Conflicting evidence hash for one path.');continue;}
      const {rawBytes}=readRegularFileBounded(e.path,{baseDir:evidenceRoot,rejectSymlinks:true,maxBytes:MAX_EVIDENCE_BYTES});
      totalBytes+=rawBytes.byteLength;
      if(totalBytes>TOTAL_EVIDENCE_BYTES||sha256Hex(rawBytes)!==e.sha256) invalid('Evidence hash or aggregate byte limit failed.');
      evidenceChecked.set(e.path,e.sha256);
    }
    if(body.decision==='withdraw') withdrawn++;
    active.set(key,{body,recordDigest});
  }
  const activeRecords=[...active.values()].filter(r=>r.body.decision!=='withdraw');
  return {valid:true,records:root.records.length,referencedCases:referenced.size,activeClaims:activeRecords.length,withdrawnClaims:withdrawn,
    claimedApprovals:activeRecords.filter(r=>r.body.decision==='approve').length,trustedApprovalCount:0,reviewedCaseCount:0,nativeReviewerApprovals:0,
    stableEligible:false,status:'unverified-human-review',disclaimer:'Record shape and evidence integrity only; identity, humanity, competence, visual/linguistic correctness and owner rights require independent human verification. No stable promotion.'};
}

export function loadAndVerifyReviewLedger(file:string,corpus:ValidatedCorpus,evidenceRoot=path.dirname(path.resolve(file))):ReviewLedgerResult{
  const {rawBytes}=readRegularFileBounded(file,{rejectSymlinks:true,maxBytes:1024*1024});
  return verifyReviewLedger(safeJsonParse(rawBytes),corpus,evidenceRoot);
}

/** Minimal deterministic reproduction: fixture, digests and exact coordinates; not a test verdict. */
export function makeMinimalReproduction(corpus:ValidatedCorpus,caseId:string,corpusDigest:string){
  const validated=validateCorpus(corpus);
  if(!validated.valid||!validated.corpus||!HEX.test(corpusDigest)) invalid('Invalid candidate corpus or digest.');
  const c=validated.corpus.cases.find(x=>x.id===caseId);
  if(!c) invalid('Unknown candidate case for reproduction.');
  const d=decodeScalars(c.scalars);
  const body={schemaVersion:1,kind:'candidate-reproduction',profile:validated.corpus.profile,corpusDigest,
    caseDigest:computeCaseDigest(c),fixture:c,
    encoding:{scalarCount:d.scalarCount,utf8ByteLength:d.utf8ByteLength,utf16Length:d.utf16Length,scalarToUtf8:d.scalarToUtf8,scalarToUtf16:d.scalarToUtf16},
    disclaimer:'Draft fixture reproduction, not an execution result, stable review or linguistic approval.'};
  return {body,bodyDigest:sha256Hex(canonicalJsonStringify(body))};
}
