# Packet 05 release checklist

**Status: public alpha.8 source development preview. Registry release not approved.**

| Gate | Requirement and current disposition |
|---|---|
| G0 owner | Source preview approved with Apache-2.0 for original materials; third-party notices retained. Separate registry name and release authorization remain pending. |
| G1 integrity | Development candidate only: 67 case IDs / 60 exact unique scalar arrays; 37 historical cases preserved; all draft, ledger empty. Local fixture/schema/manifest tests are not stable corpus review. |
| G2 correctness | Native candidate assertion checks and version-gated official published Unicode data rows; required grapheme checks are incomplete on Unicode 17 for draft Unicode 18 oracles. Mutation and boundary evidence is separate. Full conformance is not claimed. |
| G3 browsers | BLOCKED: run the locked three-engine matrix on actual binaries three times. Loopback HTTP/API, endpoint restrictions and unavailable-engine reporting are not visual evidence. |
| G4 human | BLOCKED: zero authentic native-review approvals; no two real IME configurations, no human linguistic or visual signoff. |
| G5 security | Local bounded-input/output, path, escaping, contract and mutation checks must pass. Dependency audit and static review are recorded with scope; no claim that testing establishes security or OS isolation of trusted adapters. |
| G6 distribution | Clean installation, TypeScript build, native tests, offline tarball consumer, data/asset hashes, dependency inventory, SBOM, and exact-version evidence. Registry release remains gated by G0 and G8. |
| G7 usefulness | BLOCKED: no three external application components/two reproduced real application defects; synthetic fixtures alone do not establish usefulness. |
| G8 signoff | BLOCKED: independent actual-version review and explicit owner release approval required. |

## Local development checks

Use the pinned Node toolchain and lockfile. The original proposal is at [docs/05-ci-release.md](05-ci-release.md). See the [current CI guide](packet05-ci.md), workflows and diagnostic scripts for further local checks. Record stdout, stderr and exit statuses for actual execution, and retain exact source checksums. Preserve every original planning byte and prior immutable source archive; source changes require a new checkpoint, not overwriting history. Do not publish automatically. Verify the optional browser dependencies and installed browsers in the intended environment before claiming any browser result. Preserve third-party licensing and notices separately; the project license does not cover third-party assets.

Developer preview status does not bypass the owner's rights/approval or security requirements; it is not a beta or production package. 
