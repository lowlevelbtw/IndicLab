# Original P1 — synthetic screenshots and ASCII Latin font control

This development-preview feature provides opt-in reproducible evidence, not a visual oracle. Run only with an explicitly installed Playwright 1.62.1 and pinned engines:

```sh
node dist/cli/index.js lab --allow-seed-draft --engine all --screenshots --out screenshot-report.json
```

Do not enter private data. The option is unavailable for a custom `--corpus` or the interactive lab. Programmatic screenshot requests verify the shipped default corpus hash and exact selected fixture digests. Captures only the `#rendering` grid for the 26 shaping, fallback and wrapping observation cases; never captures user browser pages or editing inputs. Capture is at DPR 1 and fixed 900×700 viewport, after the local layout probe awaits font readiness; animations disabled and caret hidden. Image dimensions are read from PNG IHDR and must fit the viewport. Each PNG is limited to 128 KiB, all PNG bytes in one engine to 2 MiB; existing observation budget and engine deadlines remain unchanged. Missing engine, capture failure, or exceeded limit yields incomplete/error, not a pass. The JSON carries base64 PNG data, byte length, width/height and SHA-256, case/digest, engine/version, font hashes, corpus digest, viewport and DPR. Only explicit output destinations are written, via existing exclusive atomic output logic.

The actual hosted diagnostic script runs 41 observations per engine and captures all 26 rendering cases, three repeats in pinned Chromium, Firefox and WebKit. It verifies PNG digest/metadata and exact byte equality across the three repeats within each engine for each fixture; writes 234 PNG files plus a machine-readable manifest. No pixel identity across engines/platforms is expected. Artifacts are synthetic only. The `browser-diagnostics.yml` upload retains them seven days. [Actual run and artifact evidence](https://github.com/lowlevelbtw/IndicLab/blob/main/evidence/synthetic-browser-screenshots-2026-12-29/README.md) verifies 234 PNG captures and within-engine byte equality. All 78 distinct PNGs and complete original manifests/reports are preserved durably (identical repeat image bytes deduplicated).

## Latin-only control

`IndicLabLatinControl-Regular.ttf` is an OFL-1.1 modified subset of the existing exact `NotoSans-Regular.ttf` (SHA-256 `89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d`), not an unmodified upstream distribution. FontTools 4.61.1, exact source bytes and the committed script produce identical output. Original source is from local environment-installed Noto font bytes (upstream revision unknown); embedded version/copyright and OFL notice are retained. Derivative uses the new primary family and PostScript names, not upstream reserved names.

```sh
python scripts/build-latin-control.py web/fonts/NotoSans-Regular.ttf web/fonts/IndicLabLatinControl-Regular.ttf --verify
```

This reproduces the exact 23,560-byte font (SHA-256 `1c4a79b9a1e8619ca040ed552e3c14af533a6a851dca721e3956c24a4b5b78fd`). Both Unicode cmap tables contain exactly U+0020–U+007E (95 printable ASCII codepoints, Latin letters plus Common punctuation/digits/space); no other scripts or encoded characters are present. It is a deliberately narrow control, not full Latin coverage. Unencoded component/ligature glyphs are not coverage claims. Existing Noto Sans main-block control is preserved as its own sample; the new `fallback` sample uses Latin Control before Noto Sans Devanagari. CSS/availability evidence cannot prove actual per-glyph fallback or correctness. The CI quality gate separately reads the binary cmap and verifies exact encoded coverage, without requiring Python/fontTools at runtime.

## Primary-category assignment

The original requirement counts each unique scalar sequence only once. Preserve all 67 IDs and original bytes; record an allocation of exactly 60 distinct sequences, with GRA-002/INP-004 counted under input. Counts: normalization 8, grapheme 9, shaping 8, editing 7, truncation 8, fallback 6, wrapping 9, input 5. The [certificate](../corpus/primary-category-allocation.json) is hash-bound to the corpus and validated by the engineering quality gate. This is candidate coverage, not human approval.
