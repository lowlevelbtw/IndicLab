# Alpha.12 independent multi-seed simulation

The separate read-only verifier executed three million additional deterministic generated cases on the exact alpha.12 candidate runtime source snapshot `5c1c1c6697d3e016ad7ade12943f91c7ee6f36dc11bfb943047daf10e904b23a`. This predates evidence-only and test/documentation refinements. Source closure, metadata and font (21 checksum entries, including unchanged original simulation harness and candidate corpus plus current browser sources, Latin font and primary assignment) were verified with SHA-256; see the exact source-checksums receipt. Node v24.24.0 / ICU78.3 / Unicode17.0 Linux x64. All three simulations used separate nonzero uint32 xorshift seeds and tagged inputs; each ran all six families. The original alpha.11 one-million result remains a separate immutable checkpoint.

| Seed | Generated cases | Mismatches | Exit | Input transcript SHA-256 | Sum of measured family durations (seconds) |
|---|---:|---:|---:|---|---:|
| 0x20261230 | 1000000 | 0 | 0 | `240b765a9c0500b92a886f75faad4f035444836671df138e17beb16298e7bccb` | 445.798 |
| 0x20261231 | 1000000 | 0 | 0 | `5524f9f9e25db5f76cc62f5b8ca13d2548a0553e427b6ec0db7a39987154dd6e` | 442.386 |
| 0x20261232 | 1000000 | 0 | 0 | `b50140592a709c142b7cbaff537988d68a28c8d928afa31da6a8c6e836e9e1aa` | 450.798 |

**3,000,000 generated case executions, zero mismatches, all exit 0.** Each seed: scalars 250,000; native normalization/segmentation differential 100,000; truncation 300,000; chunks 300,000; serialization 40,000; runner 10,000. Per-seed family timings are not summed parallel wall clock. Input generation spans synthetic mixed scalar and boundary cases, no private data or external target operations.

The original script is retained; the additional exact harness adapts only seed selection and seed tagging. `scripts/three-seed-simulation.mjs` is an exact copy of the executed harness with SHA-256 5fd8520e9a74edca1efd6293d3f82b5d8d4a579ea2e24834ac9aaa3eb8b16d4b. Full local execution used unchanged source TS through Node native type stripping/import-resolution test hook (see loader) in an isolated temporary source directory:

```sh
INDICLAB_SIM_SEED=0x20261230 node --import ./loader.mjs scripts/three-seed-simulation.mjs
# repeat 0x20261231 and 0x20261232
```

Normal compiled source reproduction from repository root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
for seed in 0x20261230 0x20261231 0x20261232; do
  INDICLAB_SIM_SEED="$seed" node scripts/three-seed-simulation.mjs
done
```

An independently executed 470-case exact screenshot guard test produced 236 expected aborted-before-engine valid controls and 234 expected rejects; that is not 470 actual browser screenshots. The separate actual 234-PNG [browser screenshot evidence](../synthetic-browser-screenshots-2026-12-29/README.md) is preserved. Independent font binary check confirmed two Unicode format-4 cmap tables mapped exactly 95 printable ASCII codepoints U+0020–007E; no Devanagari or other script codepoints. Primary allocation checks counted 60 unique sequences, at least five per domain.

Original verifier receipts are retained byte-for-byte under this directory with exact structure (scripts/, runs/, loader.mjs, changed-guard-checks.mjs); verify `sha256sum -c runs/evidence-checksums.txt` from this evidence directory. This checksum receipt previously verified all 18 referenced local files. `changed-guard-checks.mjs` used source imports in the temporary repository root, not the evidence folder. All current runtime sources in the receipt remain unchanged by evidence-only and targeted regression additions.

The simulated cases, reviewer guard checks and actual browser diagnostics do not establish physical IME usage, linguistic/visual correctness, market validation, adoption, stable corpus, exhaustive standard conformance or absolute security. All original human and release gates remain as documented.
