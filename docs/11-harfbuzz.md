# Optional local HarfBuzz diagnostic (Packet 04)

IndicLab can invoke a **trusted, explicitly selected local hb-shape
executable** for candidate shaping and fallback observations. It is an optional
diagnostic, not browser rendering, a reference oracle, linguistic approval,
fallback proof, or Unicode conformance. No HarfBuzz executable is bundled;
no automatic discovery, installation, download, or remote execution is done.

Example (replace the example path with your actual trusted local executable):

```sh
indiclab harfbuzz --allow-seed-draft --executable /absolute/path/to/hb-shape --font sans
```

Choose `sans`, `serif`, or `main-block-control` (the latter has no primary
Devanagari block U+0900–U+097F cmap entries; not Latin-only). The three unchanged
local OFL fonts and their copyright notice are the same exact files used by
Packet 03; see [browser lab](09-browser-lab.md). Actual font-file SHA-256 is
checked against the fixed manifest. A failed read or digest mismatch yields
an error, never a claimed observation.

The executable must be a direct absolute regular-file path on a trusted local
filesystem (no final or ancestor symlink, UNC path, or implicit PATH lookup).
Only select a binary you obtained from an authorized trustworthy source.
The tool fingerprints the executable bytes (up to 64 MiB), calls
`--version`, and records a recognized version token as **executable self-report**.
That is not independent authenticity verification or isolation of an
untrusted program. The font and executable fingerprints are checked between
calls; this is not resistant to hostile filesystem races. A trusted external
binary can perform its own OS operations, so environment-level restrictions
are necessary if stronger isolation is required. IndicLab itself makes no
network calls for this diagnostic.

The child is started directly with shell disabled and a small inherited
environment allowlist, fixed JSON output/cluster settings, UPEM font size,
direction ltr, script deva, language hi, font default features, explicit single paragraph (NUL and line/paragraph separators refused), and validated
canonical scalar hex input through the fixed `--unicodes` argument. No case
contains an executable path, command, shell, arbitrary font or setting.
See the [official HarfBuzz utilities manual](https://harfbuzz.github.io/utilities.html)
and upstream [shape options](https://github.com/harfbuzz/harfbuzz/blob/main/util/shape-options.hh),
[text options](https://github.com/harfbuzz/harfbuzz/blob/main/util/text-options.hh),
[font options](https://github.com/harfbuzz/harfbuzz/blob/main/util/font-options.hh)
and [JSON serializer](https://github.com/harfbuzz/harfbuzz/blob/main/src/hb-buffer-serialize.cc)
for the declared option/serialization semantics. These mutable source links
are engineering references, not verified compatibility with every release.

The report records candidate fixture IDs, digests, scalars, font/executable
fingerprints, version, fixed settings, glyph indices, UTF-8 byte-cluster
offsets validated against scalar starts and signed position values. Glyph
positions/IDs are specific to the exact font and executable. They are not
pixel geometry and cannot establish browser per-glyph fallback or a correct
rendering. Mixed-script fallback cases are probed as a single fixed deva
run with one font; this is intentionally not script itemization or browser
font fallback. Manual visual/native review remains required.

## Bounds and results

- 1–128 shaping/fallback cases, at most 256 scalars per case; invalid
  configuration is an error.
- 3 seconds per child, 60-second total diagnostic deadline, 64 KiB stdout,
  8 KiB stderr, at most 2,048 glyph records per case. Child raw stderr is
  never copied into output; errors are sanitized. On timeout or interrupt
  termination is requested and pipes closed; actual process-tree termination
  is not certified.
- Missing executable is unavailable, exit 2. Invalid version/JSON, bad
  cluster/position, changed asset or timeout are incomplete errors (exit 2).
  Cancellation exits 130. Exit 0 means diagnostic observations completed,
  NOT assertions, conformance, or review.
- No input, font or executable is written and no uncontrolled output files
  are created. Reports are local and contain synthetic scalar sequences.

## Current evidence

The real hb-shape executable was not available on the development computer;
no actual version or glyph output has been claimed. Controlled executable
stubs exercise argument handling, digest checks, parsed result contract,
unavailable/error paths, output limits and interruption. They are explicit
test doubles and **not a renderer or proof of HarfBuzz compatibility**.
Real local hb-shape execution and independent review of its observed results
remain gates for any claim about actual shaping behavior.
