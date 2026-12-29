# Packet 03: local browser observation lab

**Candidate diagnostic preview.** The exact public alpha.8 [browser run 52248733166](https://github.com/lowlevelbtw/IndicLab/actions/runs/52248733166)
verified 41 synthetic observations per engine in three complete repeats on
Chromium 151.0.7922.34, Firefox 153.0 and WebKit 26.5. This is not visual
correctness, branded browser, real mobile or physical IME evidence. A working
server, TypeScript build, syntax and API tests alone do not establish actual
browser execution.

## Try the static local lab

From an installed development build or trusted built checkout:

```sh
indiclab lab --allow-seed-draft
```

Open the printed loopback URL in a local browser. Stop with Ctrl+C. This mode does
not use Playwright, start any browser, upload diagnostics, download assets, or
collect telemetry. The UI uses only its approved in-memory asset routes; it does
not serve arbitrary directories or accept file uploads. Use synthetic fixture
text only. Do not put names, real documents, account data or other private
information into the editable controls or copy such data into reports.

- Choose a candidate fixture; compare input, textarea, and contenteditable.
- Observe arrow movement, Shift+arrow selections, backspace and delete. Capture
  UTF-16 code units and selection offsets; contenteditable reports DOM node paths
  and offsets (not assumed scalar offsets). Selection may change when keyboard
  focus leaves an editor. Rich content paste/drop is disabled.
- Compare the fixed normal/anywhere/break-all wrapping, spacing, ellipsis,
  first-letter styling, narrow height, sans/serif/fallback boxes. Geometry is
  from browser Range/client/scroll metrics and computed CSS, not a glyph oracle.
  Truncated event/range detail is marked explicitly.
- Use **Dispatch synthetic composition** to demonstrate untrusted synthetic
  events separately. Dispatch itself does not establish native text insertion
  or physical composition; the pre/post values and event trust flag are retained.
- Local JSON includes fixture ID, digest, corpus digest and category. Manually
  copy only after reviewing it. No automatic upload, saved evidence or approval.

## Optional browser automation

```sh
indiclab lab --allow-seed-draft --engine chromium
indiclab lab --allow-seed-draft --engine all
```

Install the optional exact Playwright **1.62.1** yourself if appropriate. The
core package never downloads a browser. Install approved pinned browser
executables explicitly in your own trusted environment. No executable location
or command can be supplied by corpus data. An absent package, mismatched
Playwright version, or absent pinned executable is reported as unavailable
with exit 2; no version is invented. A launch/probe/cleanup error also exits 2.
Exit 0 means selected diagnostics completed, never conformance or review.
Ctrl+C is interruption (130).

The automated browser context uses a fixed 900x700 CSS-pixel viewport and DPR 1,
headless engine, no downloads, blocked service workers, bounded operations and
request routing restricted to the exact loopback origin. The optional browser's
own OS process network and process isolation are not certified; use appropriate
environment-level sandbox/network controls for strict isolation. Diagnostic engine
deadline is 60 seconds and cleanup waits are bounded independently. Failure to
close is an error; actual process termination may require manual cleanup.
At most 128 fixtures, 256 Unicode scalars each; reports bound per-case to 64 KiB
and per-engine diagnostic records to 4 MiB. This may yield incomplete results.

Input observations distinguish `playwright-keyboard-actions` (keyboard
navigation/deletion), `playwright-keyboard-insertion` (insertText), and
`synthetic-event-dispatch`. All are not physical IME. Do not infer physical IME
from event order, event.isTrusted, framework input callbacks, or final text alone.

## Physical IME manual protocol (not yet executed)

1. Choose INP-001 through INP-004, note exact fixture/corpus digest and scalars.
2. Record OS, browser build, device, viewport/DPR, physical keyboard and IME name,
   version, language/layout and configuration (only if known).
3. Select **Manual physical IME (self-reported)**, clear trace, select existing
   fixture text and use the real keyboard/IME to compose and commit the intended
   synthetic text. Repeat in input, textarea and contenteditable.
4. Capture events and resulting UTF-16 units/selection; independently inspect
   committed scalars. Report whether composition events appeared, not a
   universal expected event ordering. Preserve screenshots only if deliberately
   requested and verified to contain no private data.
5. A reviewer must independently validate recorded context and observation;
   linguistic approval is separate. The UI does not attest the operator,
   device, keyboard or actual physical IME; all manual labels are self-reported.

## Font provenance and limits

The first three entries in `web/fonts/manifest.json` identify **unmodified, locally installed**
TTF files, inspected name-table version/copyright and exact SHA-256. The complete
local Noto OFL1.1/copyright notice is retained beside them. No upstream commit
or downloaded font source is claimed. Noto Sans Devanagari and Noto Serif
Devanagari each have 128 main-block Devanagari cmap entries (U+0900–U+097F); Noto Sans has zero such entries but includes other scripts and two script-extension-related characters U+02BC and U+20F0, so it is a no-main-block-Devanagari control, **not Latin-only**. CSS aliases are local lab names, not modified fonts.
Missing or tampered fixed font bytes cause the lab to refuse loading.

Font readiness/check results establish only availability diagnostics;
fallback on an individual glyph is not proved by them. The sample geometry
can be affected by shaping, rasterization, browser and OS fonts. No same-engine
screenshot is a universal reference. Native review for reph, mark placement,
conjuncts and clipping is still required. The current preview adds the separately named OFL ASCII Latin Control subset and bounded opt-in screenshot evidence for fixed synthetic rendering fixtures. See [screenshot and font provenance](13-synthetic-screenshot-evidence.md). Optional CDP per-glyph diagnostics remain future work. Actual historical HarfBuzz 10.2.0 diagnostics are recorded in [HarfBuzz workflow](11-harfbuzz.md); these remain distinct from visual correctness.

## Threat and evidence boundaries

The server binds 127.0.0.1 on a random ephemeral port; only exact fixed asset
URLs, exact loopback Host, GET/HEAD and requests without bodies are supported.
CSP allows only same-origin script/style/font/connect/image, denies frames and
forms; no user-controlled code or paths are embedded. There is no general
authentication boundary against another local process and no claim of
attacker-controlled filesystem or browser process isolation. Use a trusted
local checkout, not a malicious bundled asset directory. There is no public
network listener and no remote font fetch. Do not use a reverse proxy to share
this local preview.

Actual engine, human reviewer, visual or IME results require their own evidence.
During the earlier local preparation, pinned engine executables were unavailable
and a Chromium download attempt failed. The later exact hosted workflow linked
above verifies synthetic engine observations only. The optional adapter reports
absence rather than replacing missing evidence.
