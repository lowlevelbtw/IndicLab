# Packet 02 development verification
Authoritative prior archive IndicLab_Packet01_Foundations_v0.1.0-alpha.3.zip:
196,487 bytes, 111 entries, SHA-256 a274d8adc628e2f519e1c95106f58b55ad2c7b012292e8d9d445e8073eb4df34; CRC and path checks passed.

Exact local environment Node 24.24.0, npm 11.21.3, Linux x64, ICU 78.3, Unicode 17.0.
Baseline npm ci (explicit writable cache), npm run typecheck, npm run build, npm test:
39 native tests passed, 35 unit + 4 integration.
Candidate npm run typecheck, npm run build, npm test, npm run pack:smoke:
48 native tests passed, 44 unit + 4 integration; offline isolated consumer installation passed.
The native text suite has 15 required draft candidates: 8 pass, 7 incomplete
(version mismatch Unicode 18), exit 2, zero human approvals.
Unicode 17 published rows: 20,034 normalization, 400,680 row-invariant checks,
766 grapheme rows; all match. Unicode 18 mismatch report records 672
normalization and 10 grapheme differential mismatches; exit 2, not a conformance
failure. Official duplicate rows are counted, not filtered away.
Published row suites do not prove all Unicode normalization invariants.
14 entries in original planning manifest match; original manifest itself is retained
(total 15 planning files). No public release, repository push or owner licensing
decision. Browser engines, IME and native review remain blocked or subsequent.
