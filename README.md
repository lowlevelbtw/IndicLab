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

You need Node.js 22 or newer.

```bash
git clone https://github.com/lowlevelbtw/IndicLab.git
cd IndicLab
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node dist/cli/index.js run --allow-seed-draft --category normalization
```

The corpus is still under review. Draft execution is explicit.

## Browser lab

```bash
node dist/cli/index.js lab --allow-seed-draft
```

Open the printed local URL to explore Devanagari text in browser controls.

[View a real browser lab screenshot](https://github.com/lowlevelbtw/IndicLab/blob/main/evidence/synthetic-browser-screenshots-2026-12-29/screenshots/chromium-SHP-005-r1.png).

[Browser results](https://github.com/lowlevelbtw/IndicLab/blob/main/evidence/synthetic-browser-screenshots-2026-12-29/README.md) are diagnostic observations, not proof of linguistic correctness.

## Learn more

- [Development guide](https://github.com/lowlevelbtw/IndicLab/blob/main/docs/DEVELOPMENT_GUIDE.md)
- [Corpus review](docs/04-corpus-review.md)
- [Project status](https://github.com/lowlevelbtw/IndicLab/blob/main/docs/PROJECT_STATE.md) · [Limitations](KNOWN_LIMITATIONS.md)

Build from source; the package has not been published. [Apache 2.0](LICENSE).
