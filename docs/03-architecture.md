# Architecture and contracts (proposed)
## Decision records
ADR-01 TypeScript/Node, ESM-first, small dependency set, JSON interchange so Python/Rust/Java consumers are not locked in. Node 22/24 candidate lanes, pin tested patches and confirm lifecycle before implementation. Native String.normalize and Intl.Segmenter are targets, not expected-answer generators. Alternative Python-first: useful for runtime testing but weaker fit for browser/component consumers; portable corpus preserves option. ADR-02 CLI + core in one npm package initially; optional Playwright adapter separate subpath or dev dependency so core install never downloads browsers. ADR-03 no plugin discovery or arbitrary shell execution; explicit trusted JS adapter imports in developer tests only. ADR-04 Unicode 18 canonical reference data; version mismatch is not a standards failure. Keep historical profiles separate. ADR-05 local artifacts only, no telemetry, no automatic network. ADR-06 original code MIT, original corpus CC0-1.0 proposed; third-party files retain their own licenses.

## Suggested layout
```
src/{core,cli,adapters,node,browser,reporters}/
corpus/{hi-Deva,manifest.json}
schemas/
web/                 # static local lab
vendor/              # optional pinned upstream assets with notices
scripts/             # deterministic import, review and release checks
test/{unit,integration,mutations,consumer,browser}/
.github/workflows/   # only local files, never publish without approval
```
## Data path
versioned source manifests -> schema + semantic validation -> selection by profile/category -> capability negotiation -> probe adapter -> typed raw observations -> oracle evaluator -> verdict -> stable JSON/JUnit + evidence. A separate review pipeline approves fixture claims; runner cannot modify fixtures or approve reviews.

## Case schema
See supplied seed schema; text is represented by scalar hex arrays (single source of truth, no silent NFC). Preserve UTF-8 bytes/UTF-16 units/code point offsets in output; offsets in seed expectations explicitly scalar indices. For ill-formed UTF-16 or byte inputs, add distinct payload variant in next schema version (never encode surrogates as valid scalars). IDs immutable; changed semantics require new revision. Add review attestation files bound to canonical case SHA-256; fixture approval only with matching content digest. Seed status candidate is not promotion. Manifest tracks schema version, corpus release, supported language/script, upstream source URL, version, SHA-256, license, source file and retrieval date. Imported source files retain exact original bytes. No auto-update to latest.

## Proposed public interface
`loadCorpus(input)`, `validateCorpus(corpus)`, `runCases(cases, adapter, options)`, `formatReport(report, format)`; CLI `list`, `validate`, `run`, `lab`, `report`, `assets verify`. `assets fetch` optional explicit action with pinned HTTPS origin and expected hash, no runtime download. `Adapter` exposes id/version, capabilities, environment, probe(case, signal); typed results per probe. No arbitrary eval strings in data. Only fixed probe identifiers and enum arguments.

Verdicts: pass, fail, observation, needs-review, unsupported, version-mismatch, error. Pass requires compatible oracle, supported capability, evidence and review gate in stable mode. Strict profile unknown -> version-mismatch rather than claiming conformance; observation mode may still show difference. Report counts by status and required coverage, no misleading aggregate accuracy. Exit 0 if all required checks pass and no errors; 1 required assertion fails; 2 invalid config/data/internal or incomplete required checks (2 takes precedence), 130 interrupted. Optional observations never pass/fail. Strict zero-selected is error. Report timestamp separated from deterministic sorted body; record runtime, ICU/Unicode where known, OS, engine/build, font hashes, CSS, viewport, device scale, input method/manual flags. JUnit maps incomplete required to error, optional observations to skipped with reason.

## Probe contracts
- Normalization: exact scalar sequence for each form, idempotence, canonical pair equality. Never mutate originals; NFKC not default app sanitation.
- Segmentation: scalar boundary array includes 0 and length (empty [0]); convert UTF-16 offsets explicitly and assert roundtrip. Official UAX tests loaded separately. Language-specific tailoring separate from default profile.
- Truncation: declared budgets bytes/UTF-16/scalars/EGCs; no partial scalar; cluster-safe policy preserves largest whole-cluster prefix that fits, with ellipsis included only when configured and fitting; reject negative/non-integer budgets; no silent loss on chunk reassembly. CSS ellipsis not equivalent to string truncation.
- Editing: capture selectionStart/End for input/textarea; contenteditable DOM Range node paths + offsets, direction and full text; use keyboard actions; record before/after and allow platform-specific backspace granularity. No blanket EGC deletion assertion. For app-level policy, require exact declared behavior and preserved unrelated text.
- Input: distinguish synthetic event dispatch, keyboard insertion, and physical IME; record compositionstart/update/end, beforeinput/input and committed text. Manual real IME required for claims; events are diagnostic, not universal order oracle.
- Layout: test fixed CSS combinations of normal/anywhere/break-all, narrow widths, line-height, overflow and spacing. Range geometry can be noisy due to shaping; compare controlled reference boxes and screenshots with review, never infer exact character breaks from pixel width alone.
- Fonts/shaping: pin licensed Noto Devanagari Sans and Serif assets plus an intentionally Latin-only fixture font after license verification; exact fonts and feature settings, wait document.fonts.ready; browser font availability is not proof of actual per-glyph fallback. Optional Chromium CDP diagnostic where supported, optional hb-shape with exact engine/font/features/cluster unit; no cross-platform glyph ID or pixel equality. Manual review for mark placement, reph, conjuncts and clipping. No unsupported fallback assertion.

## Threat boundaries
Corpus untrusted data; strict length/count/depth bounds; no arbitrary paths or URLs in fixtures; text rendered via textContent, escape JSON/JUnit/HTML/terminal controls; no external page navigation or executable markup. Local server loopback only, random port, no directory listing, no secrets, no remote font fetch. See security doc.
