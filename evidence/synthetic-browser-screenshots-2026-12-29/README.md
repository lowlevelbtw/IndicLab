# Verified pinned browser screenshot evidence — 2026-12-29

Actual [hosted run 52461558363](https://github.com/lowlevelbtw/IndicLab/actions/runs/52461558363), job 162291442394, candidate runtime revision `1fde6c6aa2c0f242a954e2ef46f17ecf4793ec5a49a307bb08532fafbbfc56c6` (alpha.12). Subsequent test version expectation/documentation changes do not alter browser runtime bytes. The source workflow includes three sequential repeats and records exact pinned versions in each report.

Artifact [18119372388](https://github.com/lowlevelbtw/IndicLab/actions/runs/52461558363/artifacts/18119372388) contained 238 entries (234 PNGs, three JSON reports, screenshot manifest), 5,519,630 ZIP bytes, SHA-256 `dca9f71cc82c09fae0d32fb0d7e961dd7f5119a5812d9a4c8e775f296e08080c`. Download verified CRC and ZIP digest independently, then SHA-256 and byte length of every actual PNG against the artifact's original manifest and exact within-engine equality across three repeats.

| Browser diagnostic repeat | Actual wall clock (ms) | Exact raw JSON bytes | SHA-256 of decompressed JSON |
|---|---:|---:|---|
| 1 | 17641.067 | 3308116 | `ddb490dd073ff44923167eb3138efc829f6b8c07ed261498ec240e148b24f6a0` |
| 2 | 9669.593 | 3308115 | `44643cc6ab5dd9f82400cdf923d7b5348d06edb3f31a4ff704be9e62d7c31e2e` |
| 3 | 9868.908 | 3308115 | `3ad5f0edc704d785b62714f206473065f7f309e3391ed0c987b50b33fe18c96e` |

## Preserved artifact members

- `screenshot-manifest.json`: original exact bytes (103,862 bytes, SHA-256 `95f604ebf77cf5dfecfc252ca05ecfe13c2c281d8ec8279fa9942a5e1a953ea9`), mapping all 234 captures including engine, version, fixture ID/digest, dimensions, image SHA-256, byte length; pinned font hashes and viewport are recorded.
- `screenshots/*-r1.png`: all 78 distinct engine/fixture first-repeat PNGs (1,840,983 bytes total), exact artifact members, not regenerated. Every r2/r3 member had byte-identical SHA-256 to matching r1; reconstruct either by copying its matching r1 bytes under exact name listed in original manifest. Duplicate bytes are not stored three times.
- `browser-repeat-1.json.gz`, `browser-repeat-2.json.gz`, `browser-repeat-3.json.gz`: original raw JSON reports compressed losslessly with gzip mtime=0 after artifact receipt; decompress and compare above raw-byte SHA-256. Decompression matched every original report byte before storage.
- Parent source checksum manifest retains every evidence file's exact local digest. This preserves every original artifact member logically (duplicate PNGs deduplicated), not the exact byte encoding of the original ZIP container, which was independently verified as above.

41 synthetic observations/engine per each of three repeats, 26 PNGs/engine/repeat = 234 actual PNG captures. Browser engine versions Chromium 151.0.7922.34, Firefox 153.0 and WebKit 26.5; each group matched the exact pixels/encoded PNG bytes on the measured runner. No generic cross-platform pixel equality, physical IME, native human review, visual correctness, actual per-glyph fallback or adoption claim follows.
