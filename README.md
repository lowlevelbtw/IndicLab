<p align="center">
  <img src="assets/wordmark.svg" alt="IndicLab" width="350">
</p>

<p align="center">Regression testing for Hindi and Devanagari text in web applications.</p>

<p align="center">
  <a href="https://github.com/lowlevelbtw/IndicLab/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/lowlevelbtw/IndicLab/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-466995"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#browser-lab">Browser Lab</a> ·
  <a href="#documentation">Documentation</a>
</p>

A character count, byte limit or chunking function can break Indic text while its
tests still pass. IndicLab checks the application behavior against explicit
Unicode sequences and boundary expectations.

## See it fail

For the input `क्षि😀`, the following chunks reassemble correctly and fit
the byte budget, but split the first cluster at scalar offset 2.

```js
import { verifyChunksByBoundaries } from './dist/index.js';

const result = verifyChunksByBoundaries(
  'क्षि😀', ['क्', 'षि', '😀'], [0, 4, 5], 'utf8', 6
);
```

```json
{
  "reassembled": true,
  "preservesClusters": false,
  "withinBudget": true,
  "invalidBoundaryOffsets": [2]
}
```

The boundary list is explicitly supplied by the caller. The excerpt above comes
from running the example against the current source; the full report includes
chunk offsets and over-budget indexes.

## Quick start

Requires Node.js 22 or newer. Build from source; there is no registry package.

```bash
git clone https://github.com/lowlevelbtw/IndicLab.git
cd IndicLab
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node dist/cli/index.js list --allow-seed-draft --profile hi-Deva
node dist/cli/index.js run --allow-seed-draft --category normalization
```

The shipped corpus is a candidate set, so draft execution is explicit. A runtime
version mismatch reports an incomplete result rather than a pass.

## What you can test

| Check | Use it for |
| --- | --- |
| Exact roundtrip | Detect unexpected normalization or text loss. |
| Grapheme boundaries | Check where text is allowed to split. |
| Truncation and chunking | Apply byte, UTF-16, scalar and grapheme budgets. |
| Unicode data suites | Compare against pinned published test rows. |
| Browser diagnostics | Inspect editing, shaping, wrapping and fallback observations. |

## Browser Lab

```bash
node dist/cli/index.js lab --allow-seed-draft
```

Open the printed loopback URL to inspect sample controls.

<p align="center">
  <img src="evidence/synthetic-browser-screenshots-2026-12-29/screenshots/chromium-SHP-005-r1.png" alt="Actual IndicLab Browser Lab capture showing the same Devanagari text in ten layout and font conditions." width="700">
</p>

One of the committed synthetic Chromium captures. The [browser evidence](evidence/synthetic-browser-screenshots-2026-12-29/README.md)
covers 234 captures across Chromium, Firefox and WebKit, including repeat checks.
The images are observations, not approval of visual or linguistic correctness.

## Documentation

- [Application integration, CLI and development](https://github.com/lowlevelbtw/IndicLab/blob/main/docs/DEVELOPMENT_GUIDE.md)
- [Browser diagnostics](docs/09-browser-lab.md)
- [Corpus review](docs/04-corpus-review.md)
- [Release gates](docs/12-release-gates.md)
- [Contributing](CONTRIBUTING.md)

## Project status

IndicLab is available as development source. Its candidate corpus contains 67
case IDs covering 60 distinct sequences. Native-speaker review and real IME
evidence are outstanding; stable mode refuses the unreviewed corpus. Results do
not establish complete Unicode conformity.

See the [project state](PROJECT_STATE.md) and [known limitations](KNOWN_LIMITATIONS.md)
for the current version, evidence and outstanding checks.

Licensed under [Apache 2.0](LICENSE). See [NOTICE](NOTICE.md) for third-party assets.
