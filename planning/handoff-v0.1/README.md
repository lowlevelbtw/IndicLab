# IndicLab — engineering handoff v0.1
Date: 2026-12-17 | Status: proposed, not implemented, not released.

IndicLab is an application-level regression harness for Indian-language text. Initial profile: hi-Deva. It consumes versioned standards data rather than implementing Unicode or inventing linguistic rules. It can run locally without a service, account, telemetry or paid API. The intended users are frontend, editor, design-system, localization and QA engineers.

Read docs/01-research.md, 02-product.md, 03-architecture.md, 04-corpus-review.md, 05-ci-release.md, 06-contributing-security.md, 07-gemini-prompts.md, 08-verification.md in order. corpus/hi-Deva.seed.json is a candidate corpus, not a native-reviewed release. schemas/fixture.schema.json and tools/check_seed.py are planning artifacts; the checker is not the future toolkit. Run `python tools/check_seed.py` from this directory (Python 3, jsonschema). See evidence.txt for local checks. No repository, package or external issue was created. All code/API commands in the architecture are planned unless explicitly identified as executed.

Owner approval required before publishing, opening external issues/PRs or creating a repository. No public claims about standards conformance, language quality, coverage or current browser defects until supported by evidence.
