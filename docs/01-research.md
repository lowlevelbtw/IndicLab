# Research and differentiation
Research snapshot: 2026-12-17. Sources inspected through web retrieval, not a systematic literature review; upstream bugs not independently reproduced. Historical reports are leads, not claims about current versions.

## Primary sources and version decisions
| Source | Relevance / action |
|---|---|
| [Unicode 18.0 release](https://unicode.org/versions/Unicode18.0.0/) (2026-09-16) | Latest stable release identified; baseline standards profile 18.0.0. Also support explicit 17.0.0 and 15.1.0 comparison profiles when their data are installed. |
| [UAX 15](https://www.unicode.org/reports/tr15/) | NFC/NFD/NFKC/NFKD; Devanagari nukta composition exclusions. Never assume NFC means one code point. |
| [UAX 29](https://www.unicode.org/reports/tr29/) | Default extended grapheme boundary rules, including GB9c. 15.1 introduced conjunct handling for some Indic scripts; do not equate EGCs with every orthographic or editing unit. |
| [UAX 14](https://www.unicode.org/reports/tr14/tr14-57.html) | Default line break opportunities, not pixel layout or CSS-specific wrapping. |
| [Unicode 18 test data](https://www.unicode.org/Public/18.0.0/ucd/auxiliary/) and [NormalizationTest](https://www.unicode.org/Public/18.0.0/ucd/NormalizationTest.txt) | Import complete official test sets as optional separate conformance jobs, do not relabel as original IndicLab coverage. Verify exact files, licenses, hashes first. |
| [UAX 44](https://www.unicode.org/reports/tr44/) | Property metadata and conformance file semantics. |
| [W3C India Language Enablement](https://www.w3.org/International/ilreq/) / [Devanagari resources](https://www.w3.org/TR/deva-lreq/) / [gap analysis](https://www.w3.org/TR/deva-gap/) | Layout, selection, line wrapping and letter spacing; documents are evolving and may retain old observations. Follow linked issue history and reproduce before claiming present-day failure. |
| [ECMA-402](https://tc39.es/ecma402/#segmenter-objects) | Runtime segmentation API; record runtime Unicode/ICU version and avoid false universal expectations. |
| [CSS Text 3](https://www.w3.org/TR/css-text-3/) / [CSS Fonts 4](https://www.w3.org/TR/css-fonts-4/) | CSS typographic units, font selection and wrapping; test per CSS configuration. |
| [Input Events 2](https://www.w3.org/TR/2026/WD-input-events-2-20261120/) | Working draft; record inputType, isComposing and committed text; do not turn draft behavior into unconditional assertions. |
| [Unicode licensing](https://unicode.org/policies/licensing_policy.html), [terms](https://unicode.org/copyright.html) | Data/software generally Unicode-3.0 with exceptions; document terms differ. Verify per-file rights. |

## Existing projects and what not to duplicate
- Unicode UCD / ICU / CLDR: conformance data, normalization, locale and boundary algorithms. Use upstream data and runtime adapters, not a new character database. ICU is an observation engine unless its exact profile and expected results are independently established.
- [WPT](https://github.com/web-platform-tests/wpt): browser standards interoperability, including existing Indic tests. Link and upstream minimal standards failures; IndicLab adds component-level policies, CI integration and cross-layer evidence. Before adding any upstream-derived test, locate matching WPT cases and record overlap and license.
- [HarfBuzz](https://harfbuzz.github.io/what-does-harfbuzz-do.html): shaping and debugging tools; [upstream test guidance](https://github.com/harfbuzz/harfbuzz/blob/main/AGENTS.md). Use optional hb-shape diagnostics for exact font and settings, not a second shaper. The upstream shape directory could not be opened in this research pass; inventory before importing.
- [Noto Devanagari](https://github.com/notofonts/devanagari): openly licensed fonts and existing QA. Verify release asset OFL and hash; font coverage alone cannot establish correct shaping.
- [unicode-segmenter](https://github.com/cometkim/unicode-segmenter), [grapheme-splitter](https://github.com/orling/grapheme-splitter), [unicode-segmentation](https://github.com/unicode-rs/unicode-segmentation): existing boundary algorithms; treat as differential targets, not universal oracles. Audit version support individually.
- [Playwright](https://playwright.dev/docs/browsers): browser execution; wrap its capabilities rather than writing browser automation. Its WebKit is not Safari and emulation is not real mobile hardware.

## Real defect leads and fixture mapping
| Evidence | Reported issue, not reproduced here | IndicLab action |
|---|---|---|
| [W3C iip #87](https://github.com/w3c/iip/issues/87) (marked fixed) | Historical conjunct boundaries, addressed in Unicode 15.1 onward | GRA-001/002, compare runtime versions; never call the old gap currently unfixed. |
| [Mozilla #1742626](https://bugzilla.mozilla.org/show_bug.cgi?id=1742626) | Historical first-letter conjunct segmentation; WPT regression work | LAY-003; compare existing WPT, no duplicated claim. |
| [W3C line_paragraph_tests #73](https://github.com/w3c/line_paragraph_tests/issues/73) | Reported spacing split across conjuncts | LAY-002; inspect current reports and reproduce. |
| [W3C iip #63](https://github.com/w3c/iip/issues/63) | Danda may wrap to next line | LAY-001; separate no-space from space-before punctuation and CSS policy. |
| [WebKit #15781](https://bugs.webkit.org/show_bug.cgi?id=15781) | Historical IME marked-range and ligature problem | INP-001; real keyboard manual protocol. |
| [Noto #70](https://github.com/notofonts/devanagari/issues/70) | Reported Hindi shaping concern | SHP-004; use independently authored sequence and request expert review, no copied screenshot. |
| [unicode-segmenter changelog](https://github.com/cometkim/unicode-segmenter/blob/main/CHANGELOG.md) | GB9c state reset errors involving matras and ZWNJ | GRA-003/004, differential replay. |
| [PyRIT #4308](https://github.com/microsoft/PyRIT/issues/4308) | Nov 2026 report of Python regex versions splitting Indic clusters | GRA-002; verify dependency version locally before attributing fault. |
| [voicebox #1066](https://github.com/jamiepine/voicebox/issues/1066) | Reported silent loss of long non-Latin input | TRU-003; byte budget and full-text integrity invariant. |

## Market / community hypothesis (not validated)
The unmet need is not a missing segmentation library. It is portable application regression checks with version-aware oracles, reproducible UI evidence, review provenance, and integration into existing component tests. Validate with 5 developer conversations or public feedback threads (no outreach without authorization), 3 independently chosen open-source components, and at least 2 reproducible distinct application defects not already covered by their suites. A historical bug alone is not evidence of current demand. If existing tools cover the workflow, pivot to a maintained fixture pack and upstream tests rather than a new framework.
