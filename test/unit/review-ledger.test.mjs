import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCorpus, computeCaseDigest, sha256Hex, canonicalJsonStringify } from '../../dist/core/index.js';
import { computeReviewRecordDigest, verifyReviewLedger, loadAndVerifyReviewLedger, makeMinimalReproduction } from '../../dist/review/index.js';

const corpus=loadCorpus('corpus/hi-Deva.candidate.json',{mode:'seed-draft'}).corpus;
const case1=corpus.cases.find(c=>c.id==='NOR-001');
const record=body=>({body,recordDigest:computeReviewRecordDigest(body)});
const ledger=(...records)=>({schemaVersion:1,profile:'hi-Deva',records});
function fakeBody(sourceSha) {
  return {
    schemaVersion:1,profile:'hi-Deva',caseId:case1.id,revision:1,caseDigest:computeCaseDigest(case1),oracle:case1.oracle,scope:'technical',
    source:{url:case1.source,version:'18.0.0',sha256:sourceSha},
    // Synthetic test declarations only; never written to the shipped review ledger.
    reviewer:{pseudonym:'synthetic-test-only',competence:'technical',humanDeclared:true,publicPseudonymConsent:true,conflicts:'test fixture only'},
    decision:'approve',rationale:'Synthetic record for structural-validator test only.',createdAt:'2026-01-01T00:00:00.000Z',supersedes:null,
    evidence:[{path:'source.txt',sha256:sourceSha,kind:'standard-source',context:null}],
  };
}
describe('Detached review ledger candidate-only integrity',()=>{
  it('ships empty ledger, zero approvals and no stable promotion',()=>{
    const r=loadAndVerifyReviewLedger('reviews/ledger.json',corpus);
    assert.equal(r.records,0);assert.equal(r.reviewedCaseCount,0);assert.equal(r.nativeReviewerApprovals,0);
    assert.equal(r.trustedApprovalCount,0);assert.equal(r.stableEligible,false);
    assert.throws(()=>loadCorpus('corpus/hi-Deva.candidate.json',{mode:'stable'}));
  });
  it('checks synthetic record integrity but never treats declarations as trusted human approvals',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'indic-review-test-'));
    try {
      const bytes=Buffer.from('synthetic source bytes, no reviewer evidence');
      fs.writeFileSync(path.join(root,'source.txt'),bytes);
      const body=fakeBody(sha256Hex(bytes)),r=record(body);
      const status=verifyReviewLedger(ledger(r),corpus,root);
      assert.equal(status.records,1);assert.equal(status.claimedApprovals,1);
      assert.equal(status.trustedApprovalCount,0);assert.equal(status.reviewedCaseCount,0);
      assert.equal(status.nativeReviewerApprovals,0);assert.equal(status.stableEligible,false);
      const next={...body,decision:'withdraw',supersedes:r.recordDigest,createdAt:'2026-01-02T00:00:00.000Z',evidence:[]};
      const withdrawn=verifyReviewLedger(ledger(r,record(next)),corpus,root);
      assert.equal(withdrawn.claimedApprovals,0);assert.equal(withdrawn.withdrawnClaims,1);assert.equal(withdrawn.activeClaims,0);
      assert.equal(withdrawn.stableEligible,false);
      const replacement={...body,decision:'reject',supersedes:r.recordDigest,createdAt:'2026-01-02T00:00:00.000Z'};
      assert.equal(verifyReviewLedger(ledger(r,record(replacement)),corpus,root).claimedApprovals,0);
      assert.throws(()=>verifyReviewLedger(ledger(record(next)),corpus,root),/previous|prior/);
      assert.throws(()=>verifyReviewLedger(ledger(r,record({...body,createdAt:'2026-01-02T00:00:00.000Z'})),corpus,root),/preceding/);
      assert.throws(()=>verifyReviewLedger(ledger(r,r),corpus,root),/duplicate/);
      assert.throws(()=>verifyReviewLedger(ledger(r,record({...replacement,createdAt:body.createdAt})),corpus,root),/preceding/);
      fs.writeFileSync(path.join(root,'source.txt'),'tampered');
      assert.throws(()=>verifyReviewLedger(ledger(r),corpus,root),/Evidence hash/);
    } finally {fs.rmSync(root,{recursive:true,force:true});}
  });
  it('rejects forged fields, mismatched digests, roles, sources, timestamps and unsafe paths',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'indic-review-test-'));
    try{
      const bytes=Buffer.from('synthetic');fs.writeFileSync(path.join(root,'source.txt'),bytes);
      const good=fakeBody(sha256Hex(bytes)),r=record(good);
      for(const patch of [
        {caseDigest:'0'.repeat(64)},{revision:2},{oracle:'observation'},{profile:'ta-Taml'},{caseId:'NO-CASE'},{schemaVersion:2},
        {scope:'ime'},{source:{...good.source,version:'17.0.0'}},{source:{...good.source,url:'https://other.invalid'}},
        {source:{...good.source,sha256:null}},{reviewer:{...good.reviewer,humanDeclared:false}},{reviewer:{...good.reviewer,publicPseudonymConsent:false}},
        {reviewer:{...good.reviewer,competence:'ime-human'}},{reviewer:{...good.reviewer,pseudonym:'Unsafe Handle'}},
        {createdAt:'2026-02-30T00:00:00.000Z'},{createdAt:'2026-01-01'},{decision:'approved'},{evidence:[]},
        {evidence:[{...good.evidence[0],path:'../source.txt'}]},{evidence:[{...good.evidence[0],path:'/tmp/source.txt'}]},
        {evidence:[{...good.evidence[0],path:'https://invalid'}]},{evidence:[{...good.evidence[0],sha256:'1'.repeat(64)}]},
        {evidence:[good.evidence[0],good.evidence[0]]},{evidence:[{...good.evidence[0],context:{forged:true}}]},
        {trustedApproval:true},{signature:'self-signed-untrusted'}, {rationale:'\x00'},
      ]) assert.throws(()=>verifyReviewLedger(ledger(record({...good,...patch})),corpus,root),undefined,JSON.stringify(patch));
      assert.throws(()=>verifyReviewLedger(ledger({...r,recordDigest:'0'.repeat(64)}),corpus,root),/digest mismatch/);
      assert.throws(()=>verifyReviewLedger({...ledger(r),stable:true},corpus,root),/unknown fields/);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('requires visual and physical IME contexts, but never certifies supplied evidence',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'indic-review-test-'));
    try{
      const src=Buffer.from('synthetic reviewed bytes');fs.writeFileSync(path.join(root,'source.txt'),src);
      const h=sha256Hex(src);
      for(const [id,scope,role,kind,context] of [
        ['SHP-001','visual','devanagari-specialist','screenshot',{browser:'synthetic',browserVersion:'0',os:'synthetic',fontSha256:h,viewport:'900x700'}],
        ['INP-001','ime','ime-human','ime-trace',{os:'synthetic',inputMethod:'synthetic',configuration:'synthetic',humanActions:'synthetic test',committedScalars:['0915'],compositionObserved:false,physicalImeDeclared:true}],
      ]) {
        const c=corpus.cases.find(x=>x.id===id);
        const good={...fakeBody(h),caseId:id,caseDigest:computeCaseDigest(c),oracle:c.oracle,scope,source:{url:c.source,version:'candidate-v1',sha256:null},reviewer:{...fakeBody(h).reviewer,competence:role},evidence:[{path:'source.txt',sha256:h,kind,context}]};
        assert.equal(verifyReviewLedger(ledger(record(good)),corpus,root).trustedApprovalCount,0);
        assert.throws(()=>verifyReviewLedger(ledger(record({...good,evidence:[{...good.evidence[0],context:null}]})),corpus,root));
        if(kind==='ime-trace')assert.throws(()=>verifyReviewLedger(ledger(record({...good,evidence:[{...good.evidence[0],context:{...context,physicalImeDeclared:false}}]})),corpus,root));
      }
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('exports deterministic exact reproduction including independent scalar/UTF offsets',()=>{
    const loaded=loadCorpus('corpus/hi-Deva.candidate.json',{mode:'seed-draft'});
    const a=makeMinimalReproduction(loaded.corpus,'GRA-006',loaded.fileSha256);
    const b=makeMinimalReproduction(loaded.corpus,'GRA-006',loaded.fileSha256);
    assert.deepEqual(a,b);assert.equal(a.bodyDigest,sha256Hex(canonicalJsonStringify(a.body)));
    assert.equal(a.body.caseDigest,computeCaseDigest(a.body.fixture));
    assert.deepEqual(a.body.encoding.scalarToUtf16,[0,1,3,4,5,6]);
    assert.deepEqual(a.body.encoding.scalarToUtf8,[0,1,5,8,11,14]);
    assert.equal(a.body.fixture.review,'candidate');
    assert.throws(()=>makeMinimalReproduction(loaded.corpus,'not-exist',loaded.fileSha256));
    assert.throws(()=>makeMinimalReproduction(loaded.corpus,'GRA-006','wrong'));
  });
});
