# Alpha.11 strict-version consistency changes vs alpha.10

- src/core/runner.ts / test/unit/node-text.test.mjs / test/integration/cli.test.mjs
- package.json / package-lock.json / scripts/pack-smoke.mjs (version only)
- README.md / PROJECT_STATE.md / KNOWN_LIMITATIONS.md / CHANGELOG.md / docs/12-release-gates.md / CHANGED_FILES.md / SHA256SUMS.txt

# Alpha.10 report fidelity changes vs alpha.9

- src/reporters/junit.ts / test/unit/runner-reporters.test.mjs
- package.json / package-lock.json / src/core/runner.ts (version only)
- test/integration/cli.test.mjs / scripts/pack-smoke.mjs (version assertions only)
- README.md / PROJECT_STATE.md / KNOWN_LIMITATIONS.md / CHANGELOG.md / docs/12-release-gates.md / CHANGED_FILES.md / SHA256SUMS.txt

# Alpha.8 watchdog-only changes vs frozen alpha.7

- test/helpers/bounded-operation.mjs
- test/helpers/bounded-operation-worker.mjs
- test/unit/audit-remediation.test.mjs
- package.json / package-lock.json / src/core/runner.ts (version only)
- test/integration/cli.test.mjs / scripts/pack-smoke.mjs (version assertions only)
- README.md / KNOWN_LIMITATIONS.md / CHANGELOG.md / docs/12-release-gates.md / CHANGED_FILES.md / SHA256SUMS.txt

# Packet 05 source changes vs corrected alpha.6

## Added or updated
- .gitattributes
- .github/workflows/browser-diagnostics.yml
- .github/workflows/ci.yml
- .gitignore
- CHANGELOG.md
- CONTRIBUTING.md
- KNOWN_LIMITATIONS.md
- NOTICE.md
- README.md
- SECURITY.md
- ci/browser-toolchain/package-lock.json
- ci/browser-toolchain/package.json
- ci/schema-toolchain/package-lock.json
- ci/schema-toolchain/package.json
- docs/12-release-gates.md
- docs/packet05-ci.md
- package-lock.json
- package.json
- scripts/p5-audit.mjs
- scripts/p5-browser.mjs
- scripts/p5-engineering-worker.mjs
- scripts/p5-engineering.mjs
- scripts/p5-quality.mjs
- scripts/p5-release-inventory.mjs
- scripts/p5-standards.mjs
- scripts/pack-smoke.mjs
- src/cli/index.ts
- src/core/runner.ts
- test/integration/cli.test.mjs
- CHANGED_FILES.md

## Removed
