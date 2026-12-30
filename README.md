<h1 align="center">IndicLab</h1>
<p align="center"><strong>Test the text your users actually type.</strong></p>
<p align="center">An application-level regression harness for Indian-language software, starting with Hindi and Devanagari.</p>

<p align="center">
  <a href="LICENSE"><img alt="Apache 2.0 license" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"></a>
  <img alt="Development preview alpha.12" src="https://img.shields.io/badge/preview-0.1.0--alpha.12-orange?style=flat-square">
</p>

## What is IndicLab?

A string can display as a single visible cluster while containing several Unicode
code points. When an application truncates text by bytes or splits it at the wrong
boundary, the result can lose part of a character or change what a user sees.

IndicLab gives developers a way to reproduce and investigate those problems with
exact Unicode sequences, independent expectations and explicit runtime versions.
Start with normalization, grapheme boundaries and truncation. Use the optional
Browser Lab for observations of editing, rendering and layout.

- Check exact text roundtrips and independently specified cluster boundaries.
- Check truncation and chunking against byte, code-point, UTF-16 and grapheme budgets.
- Run pinned Unicode test data and report runtime version mismatches separately.
- Export diagnostics as JSON or JUnit for review.

**Development preview (0.1.0-alpha.12):** the shipped corpus has 67 unreviewed
case IDs and 60 distinct exact scalar sequences, including 26 machine assertion
candidates and 41 observations. Native-speaker review and real IME testing remain
outstanding. Stable mode refuses all candidate corpora. This is not a published
release or a claim of linguistic, visual or Unicode conformance.

## Quick start
Node.js 22+ is required; this checkpoint ran on Node 24.24.0 / ICU 78.3 /
Unicode 17.0 (Linux x64). Zero runtime package dependencies; the initial build
requires the exact development dependencies in the lockfile.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
npm run pack:smoke
```

```sh
node dist/cli/index.js assets verify
node dist/cli/index.js list --allow-seed-draft --profile hi-Deva
node dist/cli/index.js run --allow-seed-draft --category normalization
```

Run the diagnostic commands individually. On the pinned Unicode 17 runtime
the full candidate text suite writes a report but exits 2 (16 passes, ten
Unicode-version mismatches), Unicode 17 standards exits 0, and Unicode 18
standards exits 2. Report conversion exits 0 for a valid report. Exit 2 here
is an intentional incomplete result, not a conformance failure. Do not chain
expected nonzero commands with `&&` or a fail-fast shell script; use new
output paths.

```sh
node dist/cli/index.js run --allow-seed-draft --suite text --format json --out report.json
node dist/cli/index.js report --input report.json --format junit --out report.xml
node dist/cli/index.js standards --unicode 17.0.0
node dist/cli/index.js standards --unicode 18.0.0
```

The original 37-case/30-distinct-sequence seed is retained byte-for-byte; use --corpus corpus/hi-Deva.seed.json explicitly to run it.
The default expanded candidate pack is hash-checked against its manifest before execution.
The text suite executes normalization, grapheme boundaries and cluster-safe
truncation against candidate expectations. On Unicode 17 or 16, candidate grapheme
cases requiring Unicode 18 report **version-mismatch** and exit 2, even if a
different runtime appears to return the same boundaries. An explicit
`--strict-profile` applies to all selected required assertions, including truncation
policies: a different or unknown runtime Unicode version yields exit 2. Without
an explicit strict profile, app-policy checks remain independent of the declared
Unicode standard version. Optional observations remain nonassertive. The authoritative data
suites run every published normalization and grapheme data row for the selected
Unicode version. Only matching runtime versions can pass; mismatch runs
produce differential observations. Passing published rows is not full Unicode
conformance (additional normalization invariants outside the listed rows remain
unaudited). See `vendor/unicode/manifest.json` for exact sources, hashes, counts
and third-party license.

## Install the local development package

This preview is not on the registry. After the source build above, create
the local tarball:

```sh
npm pack
```

In a separate new application directory, initialize the application (if needed)
and install the tarball using its actual absolute path:

```sh
npm init -y
npm install --offline --ignore-scripts --no-audit --no-fund /absolute/path/to/indiclab-0.1.0-alpha.12.tgz
npm exec --offline -- indiclab --version
```

The package has zero runtime dependencies; optional browser tools are separate.

For library consumers, the Node adapter and trusted app-policy helpers expose
native observations, scalar coordinates, all four budget units, explicit
whole-cluster cut points, roundtrip comparison, and chunk reassembly checks.
The truncation suffix is restricted to U+2026 or empty and never splits original
clusters. Candidate fixture expectations are independent of the runtime under
test; never derive your app's expected answer from the same implementation.

```js
import assert from 'node:assert/strict';
import { checkAppTextTarget, truncateGraphemeSafe } from 'indiclab';
const actual = truncateGraphemeSafe('😀कि', 'utf8', 4); // '😀'
const result = checkAppTextTarget(
  { roundtrip: s => s, truncate: (s, unit, budget) => truncateGraphemeSafe(s, unit, budget) },
  '😀कि', '😀', 'utf8', 4
);
assert.equal(actual, '😀');
assert.deepEqual(result, { exactRoundtrip: true, exactTruncation: true });
```

Save the example as `demo.mjs`, then run `node demo.mjs`. This demonstrates
the helper contract using IndicLab itself; in real regression tests, replace
the callbacks with your application's actual functions and independently
specify the expected values.

For chunking regressions, alpha.9 also accepts independently specified scalar
boundaries instead of silently consulting the host segmenter:

```js
import { verifyChunksByBoundaries } from 'indiclab';
const report = verifyChunksByBoundaries('क्षि😀', ['क्', 'षि', '😀'], [0, 4, 5], 'utf8', 6);
// report.reassembled === true; report.withinBudget === true
// report.preservesClusters === false; report.invalidBoundaryOffsets = [2]
```

The caller supplies the independently reviewed or explicitly chosen boundary
policy for the exact input. This helper reports cumulative scalar offsets,
invalid boundary offsets and zero-based over-budget chunk indexes without
normalizing text or calling `Intl.Segmenter`. A grapheme budget that cannot
be assessed because reassembly or reference alignment failed is `null`, not a
false pass. The existing `verifyChunks` runtime-observation helper is unchanged.

CLI exit codes: 0 command succeeded/all selected required checks passed,
1 required assertion failed, 2 invalid/incomplete/version mismatch (takes
precedence), 130 interrupted. An assertion pass against a draft candidate does
not mean native-reviewed correctness. Optional observations are never
assertion passes. Browser diagnostics use a separate observation-only report; detached review ledger verifies record/evidence integrity but cannot promote candidates.

## Licensing and release status

The owner approved Apache-2.0 for original IndicLab code, synthetic corpus and
documentation; see LICENSE. Third-party assets retain their separate licenses. The shipped detached review ledger is empty; no authentic reviewer record or stable approval is bundled. The official Unicode test files
are separately licensed; see [NOTICE](NOTICE.md) and the preserved
[review plan](docs/04-corpus-review.md). Original Packet 01 baseline and
15 immutable planning files remain preserved, including the restored original nested checksum manifest.


## Development and release gates

This is a public source development preview, not a registry package or production-readiness certification. Follow [the release checklist](docs/12-release-gates.md) and the [CI documentation](docs/packet05-ci.md) for the executable local checks. The original [CI proposal](docs/05-ci-release.md) is retained unmodified. The exact previous public alpha.10 source passed all six hosted core jobs ([core run 52300194976](https://github.com/lowlevelbtw/IndicLab/actions/runs/52300194976)) and the real three-engine synthetic observation workflow ([browser run 52300194952](https://github.com/lowlevelbtw/IndicLab/actions/runs/52300194952)): 41 observations per engine, three repeats on pinned Chromium, Firefox and WebKit. This is not visual correctness, native-speaker approval, real IME or physical device evidence. Alpha.11 enforces explicitly requested strict Unicode profiles on all required checks, including app-policy truncation. Fresh exact-version CI is required. Human review, independent application usefulness and package release remain separate gates.

## Browser Lab (candidate observations only)

Start a local page with sample controls and layout diagnostics; it listens only on a random loopback port. Open the printed local URL and stop it with Ctrl+C.

```sh
node dist/cli/index.js lab --allow-seed-draft
node dist/cli/index.js lab --allow-seed-draft --category editing
```

The optional automation adapter requires an explicitly installed compatible Playwright package and browser binaries. Installation is a separate network operation, never performed by IndicLab itself. In an authorized development environment that already has Playwright 1.62.1 and an engine:

```sh
node dist/cli/index.js lab --allow-seed-draft --engine chromium
node dist/cli/index.js lab --allow-seed-draft --engine all --out browser-observations.json
```

Browser report output requires a new local destination: existing files are refused. Missing engines produce an explicit unavailable status and exit 2. An exit 0 says the requested observations completed, not that the browser conforms or that the language looks correct. Synthetic events and scripted keyboard input are not real IME observations. Native reviewers and real IME configurations are still required before those claims. See [Browser Lab usage](docs/09-browser-lab.md).


## Candidate review, minimal reproduction and optional HarfBuzz

The expanded 67 candidate cases preserve all 37 original records, including seven
cross-domain duplicate sequences, and add 30 novel exact sequences. See
[case protocols](docs/packet04-candidate-protocols.md). Candidate rule expectations
are not reviewed linguistic or visual judgments.

Run the structural detached-record verifier (empty packaged review ledger) and
export one exact draft fixture with its coordinate maps:

    node dist/cli/index.js review verify --allow-seed-draft
    node dist/cli/index.js repro --allow-seed-draft --case GRA-006 --out reproduction.json

Record/evidence integrity does not verify a reviewer identity or human approval.
See [review workflow](docs/10-review-ledger.md). Stable mode still refuses.

Optional HarfBuzz diagnostics require an explicitly trusted, absolute local
hb-shape executable and a pinned packaged font. No automatic PATH discovery,
download, shell, or arbitrary remote asset; missing executable reports unavailable.

    node dist/cli/index.js harfbuzz --allow-seed-draft --case SHP-001 --executable /absolute/path/to/hb-shape --font sans

See [HarfBuzz workflow](docs/11-harfbuzz.md). Glyph reports are observations, not
universal glyph IDs, pixel equality, native typography approval or engine conformance.

### Opt-in synthetic screenshot evidence

With an explicitly installed pinned Playwright engine, `node dist/cli/index.js lab --allow-seed-draft --engine all --screenshots --out screenshot-report.json` captures only the fixed rendering grids of the shipped synthetic shaping, fallback and wrapping fixtures. No custom corpus or arbitrary page is accepted for screenshot capture. Each bounded PNG includes its SHA-256, case digest, and exact engine/font/viewport metadata. See [screenshot and Latin-control evidence](docs/13-synthetic-screenshot-evidence.md). No visual or linguistic correctness, physical IME or branded-browser claim follows.
