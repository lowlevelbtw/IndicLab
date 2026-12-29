# Exact source simulation — December 29, 2026

Original `main` base commit: `99146a311a674ccfa8c657ddd5bd0c43801d0c45560dd404810fb385ce9e39d1`.

Actual local Node 24.24.0 / ICU 78.3 / Unicode 17.0 Linux x64 execution used the exact 12 TypeScript files in `source-checksums.txt` (the dependency closure of the tested APIs plus one additional retrieved standards file), and the exact candidate corpus. All 13 source bytesets matched that commit's SHA256SUMS.txt using sha256sum -c. A temporary Node module-resolution hook mapped the built JS specifiers to the corresponding source TS files; Node's native type stripping executed the unchanged source directly. See `loader.mjs.txt` for the exact hook and `summary.json` / `stderr.txt` for observed output. No changes to runtime files or candidate corpus were made.

Full command (inside the isolated temporary source checkout):
```text
node --import ./loader.mjs scripts/million-simulation.mjs
```
Exit code: 0. One million case executions, zero mismatches. Family timers exclude initial module load and include input/reference generation and the case loop; summed measured time 314.021 seconds. These are observed cloud timings under concurrent workloads, not a performance target or physical-device claim.

The normal repository reproduction command after the locked build uses the compiled modules instead. No online systems, human reviewers, live IMEs, private data, or external app outreach were used.
