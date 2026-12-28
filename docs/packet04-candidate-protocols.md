# Packet 04 — expanded candidate corpus

**Candidate only. No human linguistic, visual, native or stable approval.**
The original 37 seed records are preserved exactly and their standalone seed file
is unchanged. Those records cover 30 distinct scalar sequences because seven
instances repeat a sequence for a separate domain/purpose. The expanded
`corpus/hi-Deva.candidate.json` contains the 37 original records plus 30 new
synthetic sequences, unique against the old seed and each other: **67 records,
60 distinct exact scalar arrays**. No duplicated sequence is counted twice as a
distinct array. Counts: normalization 8, grapheme 10, shaping 9, editing 8,
truncation 8, fallback 8, wrapping 9, input 7. No claims of real-language spelling
quality, universal rendering equivalence, native approval, or Unicode 18
conformance follow from these counts.

The 30 additions contain 11 machine-candidate expectations (normalization,
grapheme and policy truncation) and 19 observations. Standard-candidate
expectations are rule-derived proposals for independent technical review with
versioned standards evidence. A runtime match is a differential observation,
especially if the runtime reports Unicode 17 rather than the declared Unicode
18 profile. Truncation is the application's whole-EGC UTF-8-prefix policy,
not a Unicode conformance claim. All observation cases have `expected: null`
and `requiresNativeReview: true`; no automated case is promoted to reviewed.

## Evidence and review protocol

Always bind the record ID and revision, case digest, exact scalars,
runtime/browser/font/version/hash/settings, actions, actual observation,
rationale and reviewer qualification/consent according to the original
[corpus governance](04-corpus-review.md). Record source standard version
and exact license/asset rights separately. Proposed CC0-1.0 is not a grant.
Disagreement or missing evidence remains unresolved; do not count a captured
screenshot or event log as native approval.

| Domain | New candidate intent and suggested evidence |
| --- | --- |
| Normalization | NOR-005: combining-class reorder; NOR-006: composition rather than exclusion; NOR-007: mixed Latin composition and Devanagari exclusion; NOR-008: repeated marks preserved through excluded decomposition. Run NFC and record exact input/output scalars; compare against versioned UAX #15 and data during independent technical review. |
| Grapheme | GRA-008: CRLF/control boundaries; GRA-009: leading spacing mark; GRA-010: paired regional indicators adjacent to Indic conjunct and base. Record scalar boundaries, not UTF-16 offsets or caret policy; review against applicable UAX #29 rules and data. |
| Truncation | TRU-005: ZWNJ and exact nine-byte fit; TRU-006: emoji ZWJ cluster one byte over remaining budget; TRU-007: CRLF cannot be partially retained; TRU-008: exactly full-input fit. Record maximal whole-EGC prefix, UTF-8 byte count and next-break cost; this is policy testing. |
| Shaping | SHP-006: reph/rakaar and vowel; SHP-007: stacked lower/upper marks; SHP-008/009: ZWJ/ZWNJ contrasts with lower vowel. Record screenshots at fixed font/hash, sizes and browser; reviewers may accept reasonable glyph variants. |
| Editing | EDT-005: word/number selection navigation; EDT-006: selecting/replacing two conjuncts; EDT-007: textarea Home/End on explicit lines; EDT-008: deletion/selection of canonically equivalent precomposed and decomposed strings. Record start/end selection in UTF-16 and scalar terms where known, actions, actual text, not a fixed expected event order. |
| Fallback | FNT-005: emoji/Deva mixed metrics; FNT-006: canonically equivalent forms; FNT-007: explicit dotted circle; FNT-008: ASCII and Devanagari decimal price metric contrast. Record exact font stack and asset hashes, viewport, rendered evidence, limitations on identifying fallback font. |
| Wrapping | LAY-006: NBSP; LAY-007: ZWSP; LAY-008: ellipsis/clipping and selection; LAY-009: nonbreaking versus ASCII hyphen. Record narrow and wide widths, actual CSS, line heights/rects and screenshots; do not assert universal pixel equality. |
| Input | INP-005: switching keyboard layout for digits; INP-006: cancel/focus loss; INP-007: selected-text replacement during composition. Human operator records keyboard/layout/version/platform, synthetic actions, actual scalar values and whether events were observable. Automation must not claim real IME use. |

Every linguistic/visual claim requires two distinct native Hindi reviewers;
at least one specialist for shaping/layout. Technical reviews must be
independent. The candidate pack remains unapproved until the separate,
digest-bound review and licensing requirements are satisfied. Stable loading
must continue to fail closed when those requirements are absent.
