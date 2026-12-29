## 0.1.0-alpha.12 — bounded synthetic browser screenshot evidence

- Add explicit `lab --engine … --screenshots` for immutable default rendering fixtures only; captures the fixed grid as bounded PNGs with digest/identity metadata.
- Add reproducible OFL ASCII Latin control subset, keep previous no-Devanagari-main-block control in a separate grid sample.
- Add a unique primary-category allocation certificate and regression gate without rewriting original corpus or planning records.
- Browser matrix includes three-repeat screenshot hash comparisons per engine. Native language/visual signoff, physical IME, G7 and registry gates remain separate.

# Changelog

## 0.1.0-alpha.11 — strict Unicode profile consistency
- When explicitly requested, a strict Unicode profile now applies to all required assertions, including truncation; mismatched or unknown adapter Unicode versions remain incomplete (exit 2).
- Retain version-neutral app-policy checks without a strict profile, optional observation semantics, and required assertion failure/incomplete precedence.

## 0.1.0-alpha.10 — JUnit diagnostic fidelity
- Preserve TAB, LF and CR in parsed XML attributes and text with numeric character references, including CRLF evidence.
- Add a regression covering actual runner output for error and observation messages and adapter names. Existing XML markup escaping and prohibited-code-point placeholders remain unchanged.

## 0.1.0-alpha.9 — explicit application chunk-policy diagnostics
- Reject sparse scalar-boundary arrays in the truncation API.
- Add an independent-boundary chunk verification helper with precise cumulative offsets, invalid boundaries, and zero-based over-budget chunk indexes; unassessable grapheme budgets are null.
- Preserve runtime `verifyChunks` behavior, all candidate/Unicode profiles, human review requirements and original historical materials.

## 0.1.0-alpha.8 — independent watchdog reliability correction
- Separate Node import/readiness startup from the original 1500/3000 ms actual-operation watchdogs. Preserve FIFO/path/output negative controls and direct production file-reader rejection; add controlled delayed-startup and stuck-operation controls.
- No change to production filesystem bounds or candidate/human/browser/release gates.

## 0.1.0-alpha.7 — Packet 05 development and release checks
- Preserve all 15 original planning files, restoring the byte-identical nested checksum manifest omitted by earlier recovery archives.
- Prepare pinned, least-privilege CI and explicit local release-gate checks; separate package/asset/dependency checks from hosted engine and human evidence.
- Retain the candidate-only corpus, fail-closed version checks and empty detached review ledger; no stable or public-release claim.
- Package the changelog, known limitations and release-gate checklist for downstream consumers.

## 0.1.0-alpha.6 — Packet 04 candidate corpus and detached review checkpoint
- Expand to 67 candidate IDs / 60 distinct exact scalar sequences, preserving all 37 historical cases and 15 planning files.
- Pin current candidate pack manifest, retain original seed manifest, and fail closed on default asset integrity mismatch.
- Add detached digest-bound structural review/evidence checks, zero trusted approvals, and deterministic minimal reproduction export.
- Add optional explicit trusted HarfBuzz diagnostic, no automatic executable discovery or real shaping claim.

## 0.1.0-alpha.5 — Packet 03 Browser Lab development checkpoint
- Add loopback-only candidate observation lab and optional engine diagnostics, with separate report and explicit incomplete-engine statuses.
- Keep CLI strict assertion runner and stable refusal unchanged.
- Add optional browser peer and package smoke checks; no automatic browser download or IME/visual review claim.

## 0.1.0-alpha.4 — Packet 02 native text development checkpoint
- Implement native normalization, scalar-coordinate grapheme boundaries, exact cluster-prefix truncation and trusted app roundtrip/chunk-policy checks.
- Add complete pinned Unicode 17/18 normalization and grapheme row runners, hash/published-row verification, version-gated verdicts, and third-party notices.
- Provide run --suite text, default native Node adapter, explicit historical stub and standards --unicode CLI; preserve all candidate/stable gates.
- Retain original planning bytes; no browser/IME/human-review or full conformance claim.

## 0.1.0-alpha.3 (2026-12-23) — Packet 01 Deep Self-Audit Hardening
Hardening pass closing 8 remaining defects discovered during self-audit of `0.1.0-alpha.2` (no Packet 02+ code added):
- **Canonical JSON safety (`src/core/canonical.ts`):** Added cycle detection (`CYCLIC_DATA`), plain-object enforcement (`NON_JSON_VALUE` rejecting `Date`, `RegExp`, `Map`, `Set`, class instances), and rejection of `NaN`, `Infinity`, `BigInt`, functions, and symbols (`NON_JSON_VALUE`).
- **JUnit XML surrogate safety (`src/reporters/junit.ts`):** Replaced lone UTF-16 surrogates (`U+D800`–`U+DFFF`) with `[U+XXXX]` in `escapeXml` while preserving valid astral surrogate pairs.
- **Hardlink overwrite guard (`src/core/security.ts`):** Updated `assertNotOverwritingInput` to reject hardlink aliases (`dev`/`ino` equality) targeting protected input files.
- **Bidi terminal-injection neutralization (`src/core/security.ts`):** Extended `sanitizeTerminalText` to neutralize Unicode bidi controls (`U+061C`, `U+202A`–`U+202E`, `U+2066`–`U+2069`) while preserving Indic ZWNJ (`U+200C`) and ZWJ (`U+200D`).
- **Strict report & corpus URL validation (`src/core/validation.ts`):** Added strict `ISO_8601_PATTERN` for `generatedAt`, full `new URL()` + `https:` + non-empty `hostname` check for `case.source`, `adapter.environment` key/value validation, `category` vs `oracle` consistency and `requiresNativeReview` checks, `message` length/surrogate checks, and plain-object + `maxObservationBytes` checks for `expected`/`actual`/`observations`.
- **Runner contract hardening (`src/core/runner.ts`):** Enforced plain-object check in `validateBoundedObservations`, validated `adapter.environment` in `validateAdapterContract`, required strictly ascending `actualScalarBoundaries` in `validateProbeResultShape`, and rejected explicit empty `categories: []` / `caseIds: []` filters (`INVALID_CATEGORY_FILTER` / `INVALID_CASE_FILTER`).
- **Programmatic CLI import guard (`src/cli/index.ts`):** Guarded `isMain` `fs.realpathSync(process.argv[1])` with `fs.existsSync` + `try/catch` so programmatic imports from `node -e` do not throw `ENOENT`.
- **Version & tests:** Bumped version to `0.1.0-alpha.3` and added 7 regression tests in `test/unit/alpha3-hardening.test.mjs` (0/7 passing on `alpha.2`, 7/7 passing on `alpha.3`).

## 0.1.0-alpha.2 (2026-12-19) — Packet 01 Independent Audit Remediation
Correction-only release addressing findings `ILAB-01` through `ILAB-12` and CLI flag consistency from ChatGPT's independent audit of `0.1.0-alpha.1`:
- **ILAB-01 (P1):** Unconditional refusal of `stable` mode in Packet 01 regardless of caller-supplied `review` field; strict runtime validation of `mode`, `cases`, `adapter`, `options`, `caseIds` (rejecting unknown IDs), and unconditional zero-required-cases error.
- **ILAB-02 (P1):** Bound required grapheme oracle version strictly to `case.expected.unicode` (`18.0.0`) with version normalization (`18.0` -> `18.0.0`); unknown, mismatched, or contradictory Unicode versions yield `version-mismatch` (exit `2`), never `pass`.
- **ILAB-03 (P1):** Snapshot immutable canonical case + digest before calling `adapter.probe`; pass deep-frozen independent clones to adapters; validate and bound adapter probe outputs and `corpusDigest`.
- **ILAB-04 (P1):** Strict candidate-only manifest validation (`additionalProperties: false`, exact `language`/`script`/`profile`/`license`/`unicodeProfile`/`upstreamSources`, `mode: "candidate"`, `reviewed: false`, `reviewedCaseCount: 0`, `nativeReviewerApprovals: 0`, no duplicate packs) and cross-check against loaded corpus.
- **ILAB-05 (P1):** Added strict `validateRunReport` verifying schema, verdict enums, `mode: "seed-draft"`, recomputed summary/exitCode consistency, and canonical `bodyDigest` before report conversion; sanitized every printable field in `formatCliReport` as single-line output.
- **ILAB-06 (P1):** Added unified bounded regular-file reader `readRegularFileBounded` (`lstat`, `O_NOFOLLOW`, `O_NONBLOCK`, `fstat`, chunked `maxBytes + 1` reads) used across corpus, manifest, assets, and `report --input` so FIFOs never hang and sparse/growing files cannot exhaust memory.
- **ILAB-07 (P1):** Hardened `resolveSafePath` and `writeFileAtomic` to walk every path segment with `lstatSync` before `realpathSync`, rejecting internal, external, dangling, and parent-directory symlinks without modifying referents.
- **ILAB-08 (P2):** Replaced `Buffer.toString('utf8')` with fatal `TextDecoder('utf-8', { fatal: true })` and rejected unpaired UTF-16 surrogates in JSON strings/keys.
- **ILAB-09 (P2):** Switched JSON Schema `minLength`/`maxLength` checks to Unicode code point length (`codePointLength`) for `purpose` and `source`.
- **ILAB-10 (P2):** Marked `package.json` `"private": true` while unpublished and added `docs/04-corpus-review.md` to `package.json` `files`.
- **ILAB-11 (P2):** Aligned `package.json` `engines.node` to `>=22.0.0` per ADR-01 (Node 24 independently verified by ChatGPT; Node 18.20.4 recorded as Gemini sandbox historical evidence).
- **ILAB-12 (P2) & CLI consistency:** Bounded adapter `observations` (no cycles/BigInt/NaN/Infinity, max depth 8, max 64 KiB), enforced `maxOutputBytes` in `formatReport` for both stdout and file outputs, ensured `AbortSignal` cancellation on probe rejection/final iteration throws `INTERRUPTED` (exit `130`), and enforced per-command CLI option validation + `list --case`.

## 0.1.0-alpha.1 (2026-12-19) — Packet 01 Foundations (Initial Candidate)
- Initial TypeScript ESM core, schema/semantic validator, scalar/UTF-16/UTF-8 offset converter, corpus/manifest loader, runner, JSON/JUnit/CLI reporters, CLI skeleton, and 21 unit/integration tests.
