# Packet 05 release checklist

**Status: alpha.11 source development preview. Registry release not approved.** Alpha.11 enforces explicitly requested strict Unicode profiles for required app-policy checks; the exact prior alpha.10 source passed [all six core jobs](https://github.com/lowlevelbtw/IndicLab/actions/runs/52300194976). Fresh exact-version package and diagnostic runs are required.

| Gate | Requirement and current disposition |
|---|---|
| G0 owner | Source preview approved with Apache-2.0 for original materials; third-party notices retained. Separate registry name and release authorization remain pending. |
| G1 integrity | Development candidate only: 67 case IDs / 60 exact unique scalar arrays; 37 historical cases preserved; all draft, ledger empty. Local fixture/schema/manifest tests are not stable corpus review. |
| G2 correctness | [Matching Unicode 18 diagnostic](packet05-original-unicode18.md): actual IndicLab CLI on the official experimental Node 28 nightly / ICU 79.1 passed all 403,420 normalization and 853 grapheme published-row checks with zero mismatches and all 26 strict-profile draft text assertions. Independent ICU4J 79.1 produced the same Unicode 18 published-row results. The pinned released Node 22/24 toolchain still declares Unicode 17; Unicode 18 reports remain incomplete on those runtimes, and nightly support is not promised. Candidate/native review and exhaustive conformance are not established. |
| G3 browsers | COMPLETE for exact prior alpha.10 hosted synthetic diagnostics: [browser run 52300194952](https://github.com/lowlevelbtw/IndicLab/actions/runs/52300194952) on commit e75839eb92b2d144184f9676497ad82907fa280d62b958e19123427bc8e28a10 repeated the 41-fixture observation matrix three times on Chromium 151.0.7922.34, Firefox 153.0 and WebKit 26.5. No visual correctness, branded browser, real mobile or physical IME evidence. |
| G4 human | BLOCKED: zero authentic native-review approvals; no two real IME configurations, no human linguistic or visual signoff. |
| G5 security | Local bounded-input/output, path, escaping, contract and mutation checks must pass. Dependency audit and static review are recorded with scope; no claim that testing establishes security or OS isolation of trusted adapters. |
| G6 distribution | Clean installation, TypeScript build, native tests, offline tarball consumer, data/asset hashes, dependency inventory, SBOM, and exact-version evidence. Registry release remains gated by G0 and G8. |
| G7 usefulness | PARTIAL: the [original follow-up](packet05-original-g7-followup.md) records five public feedback threads and five evaluated application components total, plus three segmentation libraries. Reproduced cluster-policy discrepancies are not adjudicated new defects. Independent IndicLab developer feedback and two confirmed distinct uncovered application defects remain pending; no adoption or usefulness claim follows from synthetic results alone. |
| G8 signoff | BLOCKED: independent actual-version review and explicit owner release approval required. |

**Original text-performance target:** [enforced two-CPU diagnostic](packet05-original-performance.md) passed three independent processes of 60 distinct synthetic text assertions each; worst measured after-startup time was 19.061 ms versus the proposed 2,000 ms target. The actual candidate-corpus text selection remains 26 assertions, with the Unicode 17 version gates intact. This is measured performance evidence, not reviewed corpus coverage.

**Additional synthetic simulation:** [One-million-case execution](packet05-million-simulation.md) completed with zero mismatches on the exact alpha.11 source using Node 24.24.0 / Unicode 17.0. It exercises scalar conversion, native diagnostics, truncation and chunk policy, serialization and runner version gates. It does not change the human review, physical IME, independent application usefulness or release-signoff gates.

## Local development checks

Use the pinned Node toolchain and lockfile. The original proposal is at [docs/05-ci-release.md](05-ci-release.md). See the [current CI guide](packet05-ci.md), workflows and diagnostic scripts for further local checks. Record stdout, stderr and exit statuses for actual execution, and retain exact source checksums. Preserve every original planning byte and prior immutable source archive; source changes require a new checkpoint, not overwriting history. Do not publish automatically. Verify the optional browser dependencies and installed browsers in the intended environment before claiming any browser result. Preserve third-party licensing and notices separately; the project license does not cover third-party assets.

Developer preview status does not bypass the owner's rights/approval or security requirements; it is not a beta or production package. 
