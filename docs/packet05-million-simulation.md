# IndicLab one-million-case synthetic simulation

This development-only regression experiment exercises the existing IndicLab alpha.11 source preview using deterministic generated inputs. It does not change the runtime, package, candidate corpus, review ledger, language expectations or release gates.

## Reproduce

On pinned Node 24.24.0 with the repository's locked development dependencies:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node scripts/million-simulation.mjs
```

The default scale is 1 (one million generated case executions). An optional integer divider, e.g. `1000`, runs a 1,000-case smoke test. The script emits progress to stderr and a JSON summary to stdout; any encountered assertion mismatch yields process exit 1. Each case can perform several assertions, but is counted once. The generated sequences are synthetic and tagged by ordinal, not linguistic fixtures.

The workload independently enumerates Unicode scalar/UTF-8/UTF-16 offset expectations using JavaScript strings and Buffer, explores malformed scalar controls, calculates all four truncation budgets by explicit candidate enumeration, verifies chunks against a separate direct offset/budget oracle, checks canonical JSON and XML escaping against independent expected encodings, and checks version-gated runner dispositions and JSON/JUnit summaries using a controlled adapter. Native normalization and grapheme comparisons use the same host Unicode engine as IndicLab; these compare adapter conversion behavior, not an independent Unicode standards implementation.

Native Unicode 17 on Node 24 remains distinct from the project's separately recorded experimental Unicode 18 and independent ICU4J diagnostics. These synthetic results cannot establish native Hindi review, physical IME behavior, true app-user feedback, market usefulness, comprehensive conformance, security guarantees or registry release approval. See [the release checklist](12-release-gates.md).

## Observed result

On the exact original main `99146a311a674ccfa8c657ddd5bd0c43801d0c45560dd404810fb385ce9e39d1`, Node 24.24.0 / ICU 78.3 / Unicode 17.0 Linux x64, the actual run passed **1,000,000 case executions; 0 mismatches**, process exit 0. Seed `0x20261229`; generated input transcript SHA-256 `f3fa177232c3b7f330f2ed3fc37e18590a126b2d014ee172f647782dfcc55222`. The sum of measured family timings is 314.021 seconds.

| Family | Cases | Mismatches | Measured ms |
|---|---:|---:|---:|
| scalars | 250000 | 0 | 21696 |
| normalization | 100000 | 0 | 37974 |
| truncation | 300000 | 0 | 171055 |
| chunks | 300000 | 0 | 74582 |
| serialization | 40000 | 0 | 1179 |
| runner | 10000 | 0 | 7535 |

[Raw report](../evidence/million-simulation-2026-12-29/summary.json), [progress log](../evidence/million-simulation-2026-12-29/stderr.txt), [source provenance and limitations](../evidence/million-simulation-2026-12-29/README.md). The original code is unchanged; a 1,000-case smoke invocation is added to the existing Linux core CI jobs, while the full simulation remains an explicit command. Candidate test execution and normal native CI remain separate from the release gates.
