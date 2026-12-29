# Third-Party Notices and Licensing Status

## Project license

The project owner selected Apache-2.0 for original IndicLab code, original synthetic corpus fixtures and metadata, and original documentation on 2026-12-28. See the root LICENSE. Earlier proposals in preserved planning documents are historical, not additional license grants. Third-party Unicode data and Noto fonts retain the separate licenses and notices below.

## Runtime Dependencies
None (`"dependencies": {}`). The Packet 01 runtime uses Node.js built-in modules only.

## Development Dependencies (Build / Typecheck Only, Not Bundled in Runtime)
Verified directly from `package-lock.json` and installed `node_modules/*/package.json`:
- `typescript` 5.8.3 — Apache-2.0
- `@types/node` 22.15.3 — MIT
- `undici-types` 6.21.0 — MIT (transitive type-only dependency of `@types/node`)

## Upstream Assets
No third-party Unicode UCD data files, WPT cases, HarfBuzz files, or fonts are bundled in Packet 01.

## Unicode test data

The verbatim files under `vendor/unicode` are separate third-party Unicode
Character Database test data, governed by Unicode License v3. The exact license
notice is `vendor/unicode/LICENSE.txt`; file source URLs, versions, byte counts
and SHA-256 digests are in `vendor/unicode/manifest.json`. No IndicLab-owned
license is granted by this notice. Unicode is a trademark of Unicode, Inc.

## Browser Lab fonts and optional engine adapter

Three unmodified Noto fonts are retained under web/fonts for local diagnostics.
See web/fonts/OFL-and-copyright.txt (OFL-1.1 notice) and web/fonts/manifest.json
for font identities, embedded versions, Devanagari cmap counts and file hashes.
The files were obtained from installed local fonts; upstream revision is not
established. Font registration or availability is not evidence of per-glyph
fallback or visual correctness.

Playwright 1.62.1 is an optional peer, not bundled or automatically installed.
Browser binaries are external to IndicLab and must be installed explicitly;
consult their associated licenses. No browser engine or IME support claim is
granted merely by specifying the optional peer.

## Optional HarfBuzz executable

HarfBuzz is not shipped or downloaded by IndicLab. Diagnostics require a caller-
selected trusted local hb-shape executable, with explicit version self-report
and executable/font digests. Consult that binary's license and provenance.
No external executable identity or shaping correctness is certified by the API.

## Packet 05 CI-only dependencies

Schema-checking and optional-browser toolchains are independently lockfile-pinned
under `ci/`, and are not installed into an offline package consumer. See
`docs/packet05-ci.md` and generated release inventory for dependency versions,
integrity and declared licenses. Only project-owned materials carry the Apache-2.0 grant; asset-specific notices remain binding.

## ASCII Latin fallback control derivative

`web/fonts/IndicLabLatinControl-Regular.ttf` is a reproducible, renamed subset of the existing exact Noto Sans Regular font, limited to the 95 printable ASCII code points (Latin and Common). Its embedded Google copyright and OFL-1.1 license records are retained, and the font remains under OFL-1.1, not Apache-2.0. See `web/fonts/OFL-and-copyright.txt`, manifest, and [reproduction recipe](docs/13-synthetic-screenshot-evidence.md). The immutable original fixture metadata string `CC0-1.0-proposed` is a historical schema-v1 marker only: the effective grant for original corpus materials is the owner-approved Apache-2.0 recorded above. No historical fixture IDs, digests, or planning material are rewritten. Any future stable schema must use explicit current license/rights metadata rather than interpreting that historical marker as a grant.
