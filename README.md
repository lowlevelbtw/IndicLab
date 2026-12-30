<p align="center">
  <img src="assets/indiclab-hero.webp" alt="Three letterpress-inspired blocks joining along a typesetting rule" width="760">
</p>

<h1 align="center">IndicLab</h1>

<p align="center"><strong>Test the text your users actually type.</strong></p>

<p align="center">Unicode regression tests for Hindi and Devanagari in web applications.</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#browser-lab">Browser lab</a> ·
  <a href="https://github.com/lowlevelbtw/IndicLab/blob/main/docs/DEVELOPMENT_GUIDE.md">Development guide</a> ·
  <a href="https://github.com/lowlevelbtw/IndicLab/actions">CI</a>
</p>

---

A string can contain several Unicode code points even when it looks like one
character. IndicLab tests round trips, normalization, grapheme boundaries,
truncation and chunking against explicit expectations.

<a id="see-it-fail"></a>

### One test, three different answers

```js
import { verifyChunksByBoundaries } from './dist/index.js';

const result = verifyChunksByBoundaries(
  'क्षि😀', ['क्', 'षि', '😀'], [0, 4, 5], 'utf8', 6
);
```

The example fits the byte budget and reassembles correctly, but the caller's
boundary expectations identify scalar offset 2 as invalid. The result is from a real execution against the current source; it is not a rendering-conformance claim.

[Build and test history](https://github.com/lowlevelbtw/IndicLab/actions)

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

One of the committed synthetic Chromium captures. The [browser evidence](https://github.com/lowlevelbtw/IndicLab/blob/main/evidence/synthetic-browser-screenshots-2026-12-29/README.md)
covers 234 captures across Chromium, Firefox and WebKit, including repeat checks.
The images are observations, not approval of visual or linguistic correctness.

## Documentation

- [Application integration, CLI and development](https://github.com/lowlevelbtw/IndicLab/blob/main/docs/DEVELOPMENT_GUIDE.md)
- [Browser diagnostics](docs/09-browser-lab.md)
- [Corpus review](docs/04-corpus-review.md)
- [Release gates](docs/12-release-gates.md)
- [Contributing](https://github.com/lowlevelbtw/IndicLab/blob/main/CONTRIBUTING.md)

## Project status

IndicLab is available as development source. Its candidate corpus contains 67
case IDs covering 60 distinct sequences. Native-speaker review and real IME
evidence are outstanding; stable mode refuses the unreviewed corpus. Results do
not establish complete Unicode conformity.

See the [project state](https://github.com/lowlevelbtw/IndicLab/blob/main/PROJECT_STATE.md) and [known limitations](KNOWN_LIMITATIONS.md)
for the current version, evidence and outstanding checks.

Licensed under [Apache 2.0](LICENSE). See [NOTICE](NOTICE.md) for third-party assets.
