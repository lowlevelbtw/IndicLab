# Current checkpoint (alpha.12) — synthetic screenshots and Latin fallback control

Screenshot capture is optional, restricted to immutable default rendering fixtures and fixed grid region. Per-image and engine budgets, exact digest and engine/font/viewport metadata apply. PNG equality is tested only across repetitions in each measured engine/environment; never assume cross-engine or OS equality. Latin Control includes only printable ASCII (not all Latin scripts/characters); the previous main-block control remains separately available. Human linguistic/visual approval, actual IME and usefulness gates remain unmet. Original schema-v1 fixture license markers are historical proposals; effective project grant is Apache-2.0 per NOTICE.

# Current checkpoint (alpha.11) — strict profile consistency

A caller-selected strict Unicode profile requires an exact declared adapter version for every required candidate assertion, including app-policy truncation. This version gate does not establish conformance, and version-neutral policy checks without an explicit strict profile remain unchanged. Optional observations are nonassertive. Fresh exact-version CI is required.

# Current checkpoint (alpha.10) — JUnit diagnostic fidelity

XML parsing now preserves TAB, LF and CR in adapter metadata and diagnostic attributes, rather than replacing them with spaces. XML-illegal code points continue to be represented by placeholders; JSON remains the canonical full report. Exact alpha.10 CI passed (see release checklist); external human release gates remain required.

# Current checkpoint (alpha.9) — explicit application chunk policies

`verifyChunksByBoundaries` enforces the caller's explicit, structurally valid scalar boundary policy and never calls the host segmenter. It is not an independent conformance oracle or a linguistic attestation. Cluster-alignment or grapheme-budget evidence is unassessable as declared when reassembly fails or reference cuts split a cluster; the latter budget is reported as null. Existing corpus, Unicode mismatch, human review and physical IME gates remain unchanged. Exact alpha.9 hosted core and browser diagnostics passed (see release checklist); earlier alpha.8 HarfBuzz evidence remains historical.

# Current checkpoint (alpha.8) — Packet 05 development candidate

The candidate corpus remains 67 records / 60 distinct exact scalar sequences, with 26 machine assertion candidates and 41 observations. No native-reviewed corpus, trusted reviewer approvals, real IME evidence, or registry release is claimed. A declared runtime Unicode-version mismatch intentionally returns incomplete (exit 2), not success or a conformance regression.

The local build, tests, dependency audit, deterministic outputs and package checks are distinct from hosted CI. The alpha.8 [core run 52248733234](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733234) and [browser run 52248733166](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733166) verified the supported hosted checks and real synthetic browser diagnostics; they do not establish native review, visual correctness or physical IME. Consult the exact-version evidence and [release checklist](docs/12-release-gates.md) for the tested environment and marked blockers. The actual HarfBuzz 10.2.0 binary completed 153 candidate observations with 51 exact direct-output comparisons; see [HarfBuzz evidence](docs/11-harfbuzz.md). Mock or instrumented tests prove only the controlled API contract; the real diagnostic outputs do not prove visual or linguistic correctness. The proposed 2-vCPU performance benchmark must be described by actual workload and limits; synthetic benchmark rows are not corpus coverage. The public repository, licensing, native/human review, real application usefulness and independent signoff are not inferred from a green test run. No GitHub push or npm publication is performed by the project.

# Current checkpoint (alpha.6)

67 candidate IDs/60 distinct exact scalar arrays; 26 machine assertion candidates, 41 observations, zero reviewed cases/native approvals. Detached review records verify structure, exact digests, and evidence bytes only; identity/authenticity, human competence and rights remain unverified. Stable mode always refuses. HarfBuzz executable optional, no real executable observed in current environment. Browser engine and real IME evidence remain absent. Historical Packet03 limitations below remain applicable.

# Current checkpoint (alpha.5)

Browser Lab is an observation-only development preview. Browser execution evidence must be tied to each actual binary version; missing engines remain incomplete. Synthetic events, Playwright keyboard actions and font availability do not establish real IME, shaping quality or per-glyph font fallback. No native-speaker review or public license is claimed. Historical Packet02 limitations below remain where relevant.

# Current checkpoint (alpha.4)

Packet 02 added native Node text probes and pinned official test-data runs.
Node 24.24.0/ICU 78.3/Unicode 17.0 Linux x64 was measured locally; Node22, Windows and macOS remain pending. The Unicode 18 data-suite mismatch is not a conformance failure. No reference algorithm is inferred from runtime data. The published normalization row suite does not cover every assigned scalar outside Part 1; do not claim full standard conformance. All candidate/owner/human/IME/browser gates remain open. Historical limitations below apply specifically to alpha.3.

# Packet 01 (0.1.0-alpha.3) — Assumptions, Deviations, and Known Limitations

## Execution Environment (Gemini Sandbox)
- OS: Linux `6.12.105+` x64
- Node.js: `v18.20.4` (ICU `72.1`, Node Unicode `15.0`)
- npm: `9.2.0`
- Python: `3.11.2` (`jsonschema` `4.23.0`)

## Node.js Support Policy & Verification Status (ILAB-11)
- `package.json` sets `"engines": { "node": ">=22.0.0" }` to match ADR-01's planned Node 22/24 support lanes.
- **Node 24.24.0 (Linux x64):** Independently verified by ChatGPT on `alpha.1` (must be re-verified on `alpha.3`).
- **Node 18.20.4 (Linux x64):** Historical execution environment in this Gemini sandbox (`npm ci` emits expected `EBADENGINE` warning and exits `0`; all 39 tests and consumer pack smoke pass).
- **Node 22, Windows, macOS:** Not executed yet.

## Security & Integrity Notes (Residual Risks Documented Honestly)
- **Digests vs. signatures:** `manifest.json` `sha256` and report `bodyDigest` detect accidental corruption and casual tampering; they are integrity digests, not cryptographic signatures or provenance attestations.
- **Trusted local adapters:** Per ADR-03 and `docs/06-contributing-security.md`, local JS adapters are trusted developer code, not an OS/VM sandbox. Deep-freezing cloned cases prevents accidental oracle mutation, and output validation bounds serialized report data, but an intentionally hostile synchronous infinite loop inside a JS adapter cannot be preempted within the same single-threaded JS isolate without worker/process isolation (out of Packet 01 scope).
- **Filesystem TOCTOU:** `readRegularFileBounded` (`lstat` + `O_NOFOLLOW` + `O_NONBLOCK` + `fstat`), `assertNotOverwritingInput` (`dev`/`ino` hardlink check), and `writeFileAtomic` (`lstat` segment walk + `wx` temp file + pre-rename `lstat` + `rename`) prevent symlink/hardlink clobbering and FIFO hangs under normal local use; concurrent kernel-level race attacks by a local attacker with write access to the same directory remain a standard POSIX filesystem limitation.

## Unexecuted Checks & Out-of-Scope Items (Packet 01)
- **No Unicode runtime probes or UCD data import:** Deferred to Packet 02 (blocked pending re-audit).
- **No Browser Lab / Playwright / real IME testing:** Deferred to Packet 03.
- **No HarfBuzz (`hb-shape`) diagnostics:** Deferred to Packet 04.
- **Zero native-speaker approvals:** All 37 fixtures in `corpus/hi-Deva.seed.json` remain unreviewed candidates (`review: "candidate"`). Default `stable` mode unconditionally refuses execution.
- **No GitHub repository, npm publication, or external network actions performed.**
