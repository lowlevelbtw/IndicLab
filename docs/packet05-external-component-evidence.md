# Original external component evaluation — December 28, 2026

The [original research plan](01-research.md) required evaluating three independent open-source application components and reproducing two distinct, previously unconfirmed application defects before stable usefulness signoff. This follow-up executes actual components on synthetic candidate scalars, without changing their repositories or contacting their maintainers. It is scoped technical evidence, not real adoption or human/native linguistic review.

The [source evidence and reproducible scripts](https://github.com/lowlevelbtw/IndicLab/tree/main/evidence/external-components-2026-12-28) preserve the exact dependency lock, fixture checks and raw observations. IndicLab exact source `ff30faad435b04bedd89128dbcca4ab2e38533428cee809a80b7ca3dcea0b662`; Linux x64, Node 24.24.0, ICU 78.3, Unicode 17.0. Packages were installed with scripts disabled in an isolated research workspace, not added as IndicLab runtime dependencies.

## Three segmentation-library differential targets

Independent parsing of the already pinned published grapheme row suites, actual exported package functions, exact scalar boundary arrays and exact text reassembly:

| Library / declared profile | Unicode 17 rows | Unicode 18 rows |
|---|---:|---:|
| unicode-segmenter 0.17.3 / 17.0 | 766/766 match (compatible) | 843/853 match (different profile) |
| grapheme-splitter 1.0.4 / 10.0 | 746/766 differential matches | 824/853 differential matches |
| graphemer 1.4.0 / 15.0 | 749/766 differential matches | 827/853 differential matches |

Version-mismatch observations are **not** conformance failures or bugs in older implementations. The matching declared Unicode 17 library matched all imported rows, not a comprehensive standard conformance certificate. Candidate Unicode 18 expectations remained version-gated across all three libraries. Raw per-row mismatches are in the evidence, with exact upstream test data fingerprints already maintained by IndicLab.

## Three application components evaluated directly

1. **Voicebox actual text chunking** at upstream commit `3448b18eb769349bf64a1e54737aa368a1446678`, `backend/utils/chunked_tts.py` SHA-256 `b973eb148e6b0271fc464076415fa6c1803546c36049e160563f9204898b2d19`. The historical non-Latin byte-budget issue #1066 is closed; the current component uses a UTF-8 byte measure and Indic punctuation. Actual GRA-001 synthetic repetition with the ordinary 800-byte budget yielded chunks of 798 and 402 bytes, exact reassembly and within budget, but cut inside the runtime grapheme cluster at scalar offset 266. Independent aligned 792-byte and danda control inputs preserved cluster boundaries (exact reassembly and within budget). This is a **cluster-safe policy discrepancy** for an unbroken synthetic input, not proof of audio loss or a documented upstream guarantee that hard cuts preserve EGCs. No model or audio service was run.
2. **CodeMirror exported editor state commands**, @codemirror/state 6.7.6, @codemirror/commands 6.11.2, @marijn/find-cluster-break 1.0.4. On actual `EditorState` selection/dispatch with no DOM, ASCII and astral emoji controls passed. Forward character deletion of GRA-001 and GRA-010 left part of the modern Unicode 17 conjunct: the boundary helper returned UTF-16 offset 3 instead of 5 and 4 respectively in the sentinel-wrapped input. GRA-008 CRLF normalization at document creation is recorded separately; comparison uses the normalized editor state, not a false deletion failure. Backward deletion has documented extending-character behavior, so cluster-policy differences there are observations. This is a reproducible modern-cluster differential in a real editor component; the component does not declare a Unicode profile, so no upstream defect adjudication or universal editor behavior is asserted.
3. **ProseMirror actual explicit selection deletion and text-model roundtrip**, prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-commands 1.7.3. All 11 nonempty candidate/control texts preserved exact text through the model's JSON roundtrip and explicit selected-range deletion preserved both unrelated sentinel characters. Not a claim about browser Backspace, physical IME or view behavior. Empty candidate intentionally excluded from deletion test because it has no selectable text.

These results show why an explicit app-level cluster-safe policy and version-aware report are useful. They fulfill the technical component-evaluation portion of the research plan, but **do not establish two confirmed, distinct uncovered upstream application defects**: the two observed discrepancies require confirmation of intended policies and existing test coverage. No upstream issue was opened and nothing was exaggerated to reach a count. The original developer-feedback, native-human review, physical IME, independent signoff and release gates remain open. See [the volunteer testing issue](https://github.com/lowlevelbtw/IndicLab/issues/1).
