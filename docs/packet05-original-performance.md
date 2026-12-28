# Original 60-text after-startup performance target — December 28, 2026

The immutable [product specification](02-product.md) proposes 60 text fixtures in less than two seconds after startup on a documented two-vCPU runner. This evidence addresses the numeric text-performance criterion only. The exact runtime source is the alpha.11 preview, unchanged from source base `517f56bd30a949568eae37edc0ff1f0559da86f5091234eaaa4cd960b7ae2078`. The temporary [diagnostic commit](https://github.com/lowlevelbtw/IndicLab/commit/1ddf157ed00eb5157301ac1f5c4d66862224bb895aec171eae42e1ad6d9040d7) changed only an evidence wrapper and workflow configuration for its isolated branch; none of its active workflow changes are carried into the source preview.

## Actual execution and constraints

[Hosted run 52324624825](https://github.com/lowlevelbtw/IndicLab/actions/runs/52324624825) and job 161827809368 completed successfully. The official Node Linux/amd64 image was pinned to `docker.io/library/node@sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0`. Its registry index, platform manifest and image configuration content hashes were independently verified before execution. The benchmark used Node 24.24.0, ICU 78.3, Unicode 17.0, Linux x64, kernel 7.0.0-1024-azure on an AMD EPYC 7763 hosted runner. The locked dependencies were installed and source compiled before measurement. During measurement the source was mounted read-only and Docker networking disabled. The wrapper asserted actual cgroup v2 CPU quota `cpu.max=200000 100000`, effective cpuset and process affinity `0-1`, Node available parallelism 2, memory limit `4294967296` bytes and swap limit 0. These are enforced container resource limits, not evidence of a separately provisioned two-vCPU virtual or physical machine.

The exact existing engineering worker (`scripts/p5-engineering-worker.mjs`, mode `benchmark`) executed 60 independent **synthetic text fixtures** (30 normalization and 30 truncation assertions, 60 distinct scalar arrays) in each of three fresh processes. Its timer starts after module load and fixture creation, ends at report completion, and excludes startup, dependency installation, build and report serialization. This is the existing proposed 60-text benchmark, not a claim that all 60 distinct candidate corpus arrays are text assertions. It executes actual IndicLab engine code, not a mock; each report exits 0 with all 60 required assertions passed. The fixture set hash was `4e44b013982e0785b76efd5797f8b20133388e5828e5b700d53d3c9715b28ddf`. The body digest and timestamp-null envelope digest were identical across all three measurements.

| Repetition | After-startup time (ms) | Peak process RSS (KiB) |
|---|---:|---:|
| 1 | 18.532388 | 70,164 |
| 2 | 18.520797 | 70,724 |
| 3 | 19.060570 | 70,396 |
| Median / worst | 18.532388 / 19.060570 | 70,724 (maximum) |

**Numeric target PASS under the enforced resources.** Worst measured 19.061 ms versus the proposed 2,000 ms target. Peak RSS refers to the Node process, not aggregate container memory; no extrapolation to slower hardware, visual correctness or human usability is implied.

## Actual candidate corpus kept separate

All three additional runs of the unchanged worker in `corpus` mode agreed. The genuine candidate corpus has 67 IDs, 60 distinct scalar arrays and 41 observation-only cases; the actual text selection (normalization, grapheme and truncation) comprises 26 required assertions. Node's declared Unicode 17.0 profile passed 16 and correctly reported ten `version-mismatch` results with report exit 2. The wrapper process exits 0 only because this expected incomplete result is verified; this is not an assertion that all candidate cases passed, a Unicode 18 conformance run, or native linguistic review. Determinism checks for the candidate corpus independently passed.

## Preserved evidence

[Hosted artifact 18062671662](https://github.com/lowlevelbtw/IndicLab/actions/runs/52324624825/artifacts/18062671662) — 12,081 bytes, SHA-256 `4c36d7c0367b09df5a2c1ce2acc130405f61d106bf9994d0d0ac08595fd79710`. The exact raw text reports, stderr, host/container metadata and their original checksums are retained under `evidence/original-performance-2026-12-28/`, alongside the exact executed wrapper and an inert archived workflow. The artifact has no real user data.

Original corpus, human/native review, real IME, independent application-defect/usefulness and release-signoff gates remain unchanged. The public preview is not a registry release.
