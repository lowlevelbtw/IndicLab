# Original Unicode 18 profile follow-up — December 28, 2026

This diagnostic addresses the original G2 Unicode-version-matched profile requirement, without changing the executable package, corpus expectations, review ledger, stable Node toolchain or release decision. All original planning files and candidate case statuses remain intact.

## Actual native IndicLab execution on a matching experimental runtime

Exact tested source: `517f56bd30a949568eae37edc0ff1f0559da86f5091234eaaa4cd960b7ae2078` (alpha.11, runtime unchanged from `78485325e9323e87bf8870137c2c57d45e05e0665080ddb24fa407f3167315b6`). The independent diagnostic workflow was run on branch `evidence/original-unicode18-runtime` at commit `f1e17c78b7f92bf7382273e80930a909dcac3f126d5192554cf7026ecf81762f`, [run 52325031755](https://github.com/lowlevelbtw/IndicLab/actions/runs/52325031755), native job 161829204817, both jobs successful. A Git diff check established that `src`, `vendor`, `corpus`, `web`, package metadata/lock and tsconfig were unchanged.

The actual engine was the official experimental [Node v28.0.0-nightly2026122893d30516a5](https://nodejs.org/download/nightly/v28.0.0-nightly2026122893d30516a5/) Linux x64 build (not an LTS/released supported runtime). The Linux tar.xz matched the [official digest manifest](https://nodejs.org/download/nightly/v28.0.0-nightly2026122893d30516a5/SHASUMS256.txt): SHA-256 `68211044aa85fecf46459f813bb6b4a4b748d4dd4527b14f9f4d6b42e9010ec8`. The actual running binary reported Unicode 18.0, ICU 79.1 and CLDR 49.0 via `process.versions`; [the exact Node source header](https://github.com/nodejs/node/blob/93d30516a5/deps/icu-small/source/common/unicode/uchar.h) independently declares Unicode 18.0. The package was compiled with the project's pinned Node 24.24.0 toolchain, not with an experimental dependency or modified profile.

The diagnostic executed the built IndicLab CLI against its unchanged pinned published Unicode tables and the exact candidate corpus. It verified reported row counts, actual profile, matching/mismatched exit codes, and all required draft verdicts.

| Actual CLI selection | Normalization | Grapheme | Exit/status |
|---|---|---|---|
| Unicode 18.0.0 standards | 20,171 rows × 20 = **403,420 checks**, 0 mismatches | **853 checks**, 0 mismatches | 0 / pass |
| Unicode 17.0.0 standards on Unicode 18 engine | 20,034 rows × 20 = 400,680 checks, 0 differential mismatches | 766 checks, 4 differential mismatches | 2 / version-mismatch |
| Draft text suite, explicit strict profile 18.0.0 | 26 total required normalization/grapheme/truncation assertions, **26 passed** | no required incomplete or failed checks | 0 |
| Draft text suite, explicit strict profile 17.0.0 | 26 total required assertions, **26 version-mismatch**, 0 passed | version guard retained | 2 |

The exact runtime CLI executed duplicate published rows too: Unicode 18 normalization contains 13 duplicate rows and grapheme contains 2. This keeps the published row counts rather than deduplicating tests. The source data hashes are unchanged (see `vendor/unicode/manifest.json`): normalization SHA-256 `25a50d816764b04abfb4a646d3eb2b2a803284c3873d9a06757b94fe4513dde3`; grapheme SHA-256 `b0cf047ee94485bbdc846de2b902f5f8a815f6b674f9d04223cddadd91c9df31`.

## Independent ICU4J diagnostic

A separate job of the same run (161829205511) used the officially distributed [ICU4J 79.1](https://github.com/unicode-org/icu/releases/tag/release-79.1) jar, pinned to SHA-256 `28b292e60d0d00c496bae88a15b2615f89f781be13670aeac9dc90f189570e07` from the [official release assets](https://github.com/unicode-org/icu/releases/expanded_assets/release-79.1). The actual library reported ICU 79.1.0.0 and Unicode 18.0.0.0. Its independent Java driver checked every pinned file byte count/hash, parsed expected UAX #15 five-column assertions and UAX #29 boundary markers directly from corpus data, and compared actual Normalizer2 output and root-locale character BreakIterator UTF-16 boundaries. **403,420 normalization and 853 grapheme checks all passed with zero mismatches.** This is separate matching-runtime published-row evidence, not evidence of a different supported IndicLab adapter.

## Provenance and reproducibility

The [first run 52324752668](https://github.com/lowlevelbtw/IndicLab/actions/runs/52324752668), branch commit `01b08244d1aa23ff8538b83f128d15871dce3136ab86e8cc8645dd3393ef1bba`, successfully executed both engines; the independent Java job passed. The Node verifier failed because its own report schema check incorrectly expected raw `18.0` in the report adapter object, although the existing runner canonicalizes this field to `18.0.0`. This was a diagnostic-verifier bug, not an established failure in runtime Unicode behavior. The correction required exact canonical `18.0.0`, kept all counts, expected statuses, profile checks and corpus assertions unchanged, and reran the actual CLI. Both final jobs passed. Neither library/version nor product source changed between the diagnostic attempts. The first attempt's artifacts remain available during GitHub retention. Their exact text entries are preserved alongside the final artifacts, including the empty first-native verifier summary and absence of a first-native checksum manifest. The first native raw CLI reports themselves record the matching profile's zero-mismatch standards and all 26 draft assertions passed. The [verifier failure log excerpt](../evidence/unicode18-2026-12-28/first-verifier-failure.log) is preserved as an exact excerpt with original log timestamps.

The exact executed [workflow archive](../evidence/unicode18-2026-12-28/workflow.yml) is inert, not an enabled workflow. It shows the original branch-only experimental commands, pinned checkout, pinned stable build setup, official binary/jar retrieval and SHA verification, both actual execution jobs and artifact upload. The [Python report verifier](../evidence/Unicode18NightlyReport.py) and [independent Java driver](../evidence/Unicode18Icu4j.java) are preserved as evidence-only source; neither is part of the runtime package. The evidence branch's temporary ordinary-CI exclusion is not carried to main.

| Actual artifact | SHA-256 | Bytes |
|---|---|---:|
| [Final native](https://github.com/lowlevelbtw/IndicLab/actions/runs/52325031755/artifacts/18063695786) | `6df84626cbedb98dcad1648477098ddfadbcc15e7e5853f757adb2002880d575` | 11073 |
| [Final ICU4J](https://github.com/lowlevelbtw/IndicLab/actions/runs/52325031755/artifacts/18061678631) | `4660d1007000f5adce0e13ea21c80b30958b3dc0cc814bb28aba336281908218` | 1497 |
| [First native (verifier failed)](https://github.com/lowlevelbtw/IndicLab/actions/runs/52324752668/artifacts/18063165654) | `5f10efc335f002278110487f983e7321f6fbb98b5fcee5a98ba859295b06ffe8` | 9243 |
| [First ICU4J](https://github.com/lowlevelbtw/IndicLab/actions/runs/52324752668/artifacts/18062376616) | `93ba569d931011a629974ebfe1c724b45a32d61475ee83d9b2b21bd8683b8` | 1497 |

All 49 ZIP text members are reproduced byte-for-byte in the [evidence directory](../evidence/unicode18-2026-12-28/), separated into final-native, final-icu4j, first-native and first-icu4j. Final-native, final-icu4j and first-icu4j each include their actual hosted checksum manifest. The first-native manifest was not produced because the verifier terminated early; no synthetic manifest is presented as a hosted artifact. SHA-256 and CRC were checked on all four archive payloads and every member listed in the three actual generated manifests was verified. The original filenames and empty stderr files are retained. The first and final native reports preserve exact CLI results; the nightly report generator's independently verified summary on the final run is also present.

## Acceptance limits

This supplies real evidence for the matching Unicode 18 diagnostic on an official experimental Node runtime and independent ICU4J engine. It does **not** promote Node 28 nightly into the supported runtime matrix. Node 22 and 24 remain the verified released toolchain, reporting Unicode 17 on the pinned versions; their version-mismatched Unicode 18 reports remain incomplete by design. The published-row runs are not claims of exhaustive Unicode conformance or of every invariant outside the data tables. The 26 candidate checks remain unreviewed. No native-speaker, real IME, visual, stable-corpus or market-usefulness status changes follow. Independent defects and human/release gates remain separate.
