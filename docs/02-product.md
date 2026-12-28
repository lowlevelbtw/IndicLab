# Product specification
## Jobs to be done
Frontend engineer: check Hindi labels, cards, ellipsis and wrapping under narrow widths. Editor engineer: observe cursor movement, selection, deletion and IME commit. Library maintainer: distinguish UTF-8, UTF-16, scalar and grapheme lengths and catch normalization/segmentation regressions. QA: export a reproducible evidence bundle for upstream maintainers. Language reviewer: approve or dispute individual claims without editing code.

## Priorities
P0: portable versioned JSON corpus, schema validator, Unicode/encoding probes, safe truncation contract tests, CLI and JSON/JUnit reports, deterministic fixtures, Node and browser adapters, documented distinction between policy and conformance. P1: local browser lab (input, textarea, contenteditable, CSS wrapping/spacing/ellipsis, fallback), Playwright integration, reproducible screenshots, event logs, manual Hindi input checklist, optional HarfBuzz probe. P2: additional language packs, CI annotation, opt-in integrations with third-party editors. No translation, OCR, spellcheck, custom shaping or segmentation engine, remote crawling, SaaS, or universal language quality score. No automatic arbitrary webpage auditing in v0.1.

## User workflow (planned)
1. Install CLI or consume JSON directly; inspect case IDs and capabilities.
2. Run `indiclab run --profile hi-Deva --suite text --out report.json` against the selected runtime. Explicitly declare any conformance version claim; otherwise report observations and differences.
3. Use app adapter in project tests; compare truncation and roundtrip to the declared policy.
4. Launch local fixture page; run browser lab on pinned browser builds; use manual IME and font review where needed.
5. Export minimal reproduction and evidence; review before sharing. No network except opt-in asset install.

## Acceptance targets (proposed, not results)
- 60 distinct non-padding fixtures, at least 5 per each of eight categories (normalization, grapheme, shaping, cursor/editing, truncation, fallback, wrapping, input); cross-category cases counted once by primary category. All release cases have traceability, rights and deterministic IDs. At least 20 independent executable assertions and 10 deliberate seeded mutations detected; each of eight domains has an automated or documented human protocol. Non-assertive cases never counted as passing.
- Independently review every normative claim; two native Hindi reviewers for Hindi linguistic or visual expectations, at least one with Devanagari orthography/typography competence for shaping or layout. Unreviewed cases excluded from the stable pack; no substitution of AI review for human review.
- Three pinned desktop browser engines tested in Linux plus documented limitations. Two real IME configurations tested by humans if claiming IME support (e.g. Hindi InScript and phonetic input); absence blocks claim, not core preview.
- No silent skips; missing capability/version mismatch explicit. No mandatory network or paid dependency at run time. Clean-room install/pack and consumer smoke test. Stable IDs and schema versioning.
- Performance target: 60 text fixtures in <2s on a documented 2-vCPU runner after startup; browser suite <5 min excluding install, bounded evidence size. Benchmark rather than claim achieved.
