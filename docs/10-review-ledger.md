# Detached review ledger and minimal candidate reproduction

The default candidate pack is unreviewed. The shipped ledger contains zero
records; no human declarations, approvals, signatures or reviewer identities
have been created by the project. No stable promotion is implemented.

A local reviewer can supply a separate JSON ledger following
schemas/review-ledger.schema.json. Each record includes the existing case digest
and oracle, exact source URL/revision, pseudonym, competence, explicit human and
public-pseudonym-consent declaration, conflict disclosure, decision and rationale,
exact UTC timestamp, and local evidence paths with SHA-256. A record digest
covers canonical JSON of the body only, not the outer recordDigest field.
A subsequent record by the same pseudonym/case/scope must supersede the previous
recordDigest with a later timestamp; withdrawals must refer to a previous active
record. Never modify a candidate fixture to mark it approved. A changed fixture
digest invalidates prior review records.

Programmatic API: computeReviewRecordDigest(body) computes an integrity digest;
loadAndVerifyReviewLedger(file, candidateCorpus, evidenceRoot) checks strict
record shape, exact case binding, evidence bytes, and revision chains. It does
not certify identity or competence and cannot make a candidate stable.
verifyReviewLedger(raw, candidateCorpus, evidenceRoot) handles in-memory data.
No public keys or signatures are accepted from a record itself; future
authentication requires configured trusted anchors and human process. A
structurally valid ledger still reports zero trusted approvals. Evidence kind and
context validation is metadata integrity only, not a file-type or authenticity proof.
withdrawnClaims counts historical withdrawal events. Conflicting
claims require independent human resolution, not automatic consensus. Native
Hindi reviewers (two for linguistic/visual), technical reviewer, typography
specialist, and actual IME user evidence are separate requirements.

For visual records include a screenshot reference with exact browser/version,
OS, font digest and viewport. IME records must declare physical human input,
OS, input method/configuration, human action description, committed scalar
sequence, and whether composition was observed. That declaration is not proof;
a qualified human must verify the actual evidence. Standards records include
source bytes referenced by their exact SHA-256 and Unicode 18.0.0 profile.
Evidence references are bounded regular local files; no network, URLs as
artifact paths, symlinks or traversal. JSON schema is supplemented by strict
semantic verification of enums, lengths, file bytes and record chains.

CLI:
    indiclab review verify --allow-seed-draft
    indiclab review verify --allow-seed-draft --ledger my-review.json --evidence-dir ./evidence
    indiclab repro --allow-seed-draft --case NOR-001 --out reproduction.json

The reproduction includes exact candidate object, case/corpus digests and
scalar-to-UTF8/UTF16 offset maps; no observed result or approval. The CLI hashes the actual loaded corpus bytes; programmatic callers must supply their verified source digest. Output requires
a new file. Inspect before sharing. Never add personal data to fixtures.
