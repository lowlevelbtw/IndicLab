# Packet 05 engineering gates and CI

Public alpha.8 source development preview; Apache-2.0 approved for original material. No registry package, stable corpus, native linguistic review or physical IME support. [core run 52248733234](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733234) passed all six jobs on the exact alpha.8 source commit; [browser run 52248733166](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733166) passed the actual pinned-engine synthetic matrix. Core install is zero runtime dependencies; optional Playwright is not pulled into the consumer by the core package. CI-only tools are separately version/integrity-locked and excluded from the npm package.

## Local equivalent gates

Run from repository root on the pinned Node 22.24.0 or 24.24.0 Linux runtime (both verified to declare Unicode 17.0 in prior independent P4 checks). Use a fresh output directory each run:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix ci/schema-toolchain --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
npm run pack:smoke
node dist/cli/index.js assets verify
mkdir -p ci-evidence
node scripts/p5-quality.mjs > ci-evidence/quality.json
node scripts/p5-engineering.mjs > ci-evidence/engineering.json
node scripts/p5-standards.mjs > ci-evidence/standards.json
node scripts/p5-release-inventory.mjs ci-evidence
node scripts/p5-audit.mjs > ci-evidence/audit.json
```

- Quality: actual Draft 2020-12 schema validation using CI-only Ajv and format validation, negative schema controls, semantic corpus validation, exact corpus/Unicode/font-related asset bytes, source/historical manifests, JS syntax hygiene, targeted private-key/token marker scan of runtime sources. This is not general-purpose lint, comprehensive security review or exhaustive secret scanning.
- Engineering: 11 independent mutation scenarios with positive controls; HTML sink detection uses an instrumented fake DOM, not real browser execution. Three new processes must produce identical canonical body and timestamp-null envelope digests. Separate 60-case synthetic engineering workload tests the proposed two-second after-startup budget on the measured host, not an asserted exact reference 2-vCPU environment. The actual candidate text selection is 26/67 (16 passes and 10 explicit Unicode profile mismatches on the pinned Unicode 17.0 runtime). Candidate counts are 67 IDs, 60 exact distinct scalar arrays and 41 observations; no stable acceptance. Default bounded input bytes, nesting, scalars, and case counts and +1 refusals are checked in a 256 MiB Node heap child, explicit timeout and capped captured output.
- Standards: verify every imported row in both pinned UCD datasets (17.0.0: 20,034 normalization rows, 400,680 checks, 766 grapheme rows; 18.0.0: 20,171, 403,420, 853). On the pinned Unicode 17.0 runtime, all compatible 17 rows must match; 18 explicitly returns exit 2 and status version-mismatch; no conformance success for incompatible profile. No blanket Unicode conformance claim.
- Distribution: actual npm packed member allowlist, digest/size/integrity and tar member inspection (Linux tar), proposed engineering cap 5 MiB, clean offline consumer smoke. Root, schema and browser SPDX inventories generated from exact lock graphs. Separate installed metadata vs lock-only declarations and third-party asset inventory; original project licensing is approved (Apache-2.0); third-party notices remain separate. Audit uses public official npm registry, sends package dependency metadata only, fails explicitly on high/critical findings or blocked registry, and does not imply exploitability review.
- Windows/macOS exact Node 24 smoke runs typecheck/build, validation, assets and isolated offline package consumer only; not the Linux POSIX/FIFO suite. The exact alpha.8 [core run 52248733234](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733234) verified the Windows/macOS package smoke jobs.

The schema toolchain locks Ajv 8.18.0 and ajv-formats 3.0.1 plus transitive registry integrity hashes. Ajv 8.18.0 resolves the prior moderate advisory GHSA-2g4f-4pwh-qvx6 (the $data option is explicitly disabled in the CI validator). CI audits still run against the resulting lock and do not assert permanent absence of vulnerabilities. The optional browser toolchain locks Playwright 1.62.1, playwright-core 1.62.1 and platform-specific optional Darwin fsevents. Every CI npm install uses --ignore-scripts; browser tooling is isolated to the dedicated diagnostics workflow; no browser binary installation during core installation.

## Optional browser gate

The dedicated browser workflow is manually dispatchable and runs on relevant browser workflow, toolchain, source, web assets or corpus pushes. Hosted verification was authorized for the public preview. It explicitly installs pinned Playwright Chromium, Firefox and WebKit and OS dependencies using the official Playwright CLI. It uses local synthetic fixtures and the already-integrated loopback-only diagnostic route. The gate verifies 41 observations per engine with pinned engine-reported versions, fixed dimensions/font identities, three complete repeat runs and <5min per run excluding install. Missing/nonmatching engines fail rather than silently skip. Only explicit synthetic reports are uploaded, no real user/IME data. Changing timing or runner/engine version requires separate evidence. The workflow is not a substitute for manual visual/human review, real branded Safari, physical device testing or physical IME configurations. Actual pinned browsers were unavailable locally at the previous checkpoint. The exact alpha.8 [browser run 52248733166](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733166) verified three repeats on Chromium 151.0.7922.34, Firefox 153.0 and WebKit 26.5. Future observations require their own exact workflow evidence.

CI workflows use pinned official actions checkout v7.0.1, setup-node v7.2.0, upload-artifact v7.0.2 (full SHAs in workflow); read-only contents permissions, no persisted checkout credentials, no auth secrets, no pull_request_target or automatic publishing. Output retention is seven days. No private artifact paths uploaded. Hosted standard public repository runner availability/pricing must be verified before enabling any usage; private runners consume the account's allowance. The public source preview's hosted runs are verified above; future runs require their own evidence.

Official action sources:
- https://github.com/actions/checkout/releases/tag/v7.0.1
- https://github.com/actions/setup-node/releases/tag/v7.2.0
- https://github.com/actions/upload-artifact/releases/tag/v7.0.2
- https://playwright.dev/docs/ci-intro
