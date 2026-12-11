# Optional HTML section containers

Unreleased source change, 2026-09-08. `HTMLContainerExtension` preserves supported
HTML wrapper structure during import instead of flattening every section into
its child paragraphs. It is optional: installing Fountain or StarterKit does not
activate it or change Markdown's inert-HTML default.

```ts
import { HTMLContainerExtension, composeExtensions, Schema,
  MarkdownImporter, MarkdownExporter } from 'fountainjs-editor/core';
import { StarterKit } from 'fountainjs-editor';
import { ServerHTMLImporter } from 'fountainjs-editor/html/server';

const kit = composeExtensions([...StarterKit.extensions, HTMLContainerExtension]);
const schema = new Schema(kit.schema);
const imported = MarkdownImporter.parseWithSource(source, schema, {
  parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow,
  parseHTMLInline: ServerHTMLImporter.parseInline,
});
const exact = MarkdownExporter.exportWithSource(imported.document, imported.source);
```

For HTML input, use `ServerHTMLImporter.parseWithReport(html, schema)` directly.
The same `parseHTML` rules work with the browser `HTMLImporter`. You can also
import the public `htmlContainer` node specification and use it in your own
schema. The portable core module has no DOM or rendering-service dependency.

## Optional non-link bookmarks (2026-11-02, Unreleased)

`HTMLAnchorExtension` and its `htmlAnchor` node specification are exported from
`fountainjs-editor` and `fountainjs-editor/core`. Add the extension to your
`composeExtensions` list when your application needs to retain HTML bookmarks.
It is not included in StarterKit. The conversion lab's opt-in **Preserve supported
HTML structure** setting installs it alongside sections, comments and inline flow
for subsequently imported files; existing drafts keep their original schema.

The `html_anchor` inline container preserves `<a>` without `href`, including
empty bookmarks and rich inline text. Supported HTML attributes are `id`,
`name`, `title`, `class`, `lang`, and `dir` (`className` is the model attribute).
Missing and explicitly empty attributes remain distinct. `<a href="">` stays
on the hyperlink-mark path; it is not an empty bookmark. Hosts own bookmark ID
uniqueness, link resolution and imported CSS classes. This is a semantic import
adapter, not a bookmark-management toolbar or a source-layout renderer.

The same rules run in `HTMLImporter` and the DOM-free `ServerHTMLImporter`.
For Markdown, enable the desired HTML parsing adapters explicitly. Exact
unchanged-source export uses the existing source sidecar; canonical Markdown
uses HTML and reports that the destination needs HTML support. Unknown or
active attributes cause the bookmark wrapper to be declined and reported;
readable descendants remain available. Keep the original source for recovery.

The node invariant rejects nested bookmarks and link marks within/on a
bookmark. HTML parsers would otherwise relocate them on save/reopen. Unwrap
the bookmark before converting its contents into a link. Empty bookmarks have
no reader-visible glyph, matching HTML; a host can expose whole-node selection
and deletion through `selectNode`, rather than adding fake document text.

An actual Firefox word-selection journey exposed a replacement boundary bug:
Firefox can select from the preceding sibling's text end into the bookmark.
`textReplacementSelection` now starts typing in the first selected inline text
container when the selection ends inside it. Atoms, empty structural nodes and
selections extending beyond that container keep their existing behavior.

Tests: `tests/html-anchors.test.ts`, `tests/html-anchors-browser.test.ts`,
`tests/text-replacement-selection.test.ts`, and the recorded public-package
journey `tests/manual/html-anchors-real.spec.ts`. The latter imports a real
HTML file, replaces a word through native selection, deletes an empty bookmark,
uses undo/redo, and reopens exported HTML. Run it headlessly with one worker:
`pnpm exec playwright test --config playwright.html-anchors-audit.config.ts`.
Its fixture is test-only, not a public bookmark-management demo. The conversion
lab now offers import/edit/export under the optional profile. Additional native
selection/paste combinations and bookmark-creation controls remain separate work;
no CommonMark score or production-readiness claim follows from these scoped checks.

Checkpoint evidence: 3,013 unit tests across 225 files passed; the three native
browser journeys passed without retries. Reopened screenshots from all three
engines were inspected (recorded videos were not reviewed). Packed ESM/CJS
root/core consumers each passed five additional optional-bookmark contracts;
TypeScript and the 105-module headless boundary passed. `--anchor-report` adds
an explicit diagnostic corpus profile; it still matches 613/652 examples with
1,304 separate unchanged-source checks. Existing baseline classifications and
the 22-case backlog remain unchanged.

The two additive exports and replacement fix cost 1.866 KiB ESM / 1.605 KiB
CommonJS relative to the preceding source checkpoint. Reviewed aggregate caps
are 1617.75 / 1346 KiB; the CJS core facade gets 64 additional bytes (measured
8,329 bytes, nine over its former cap). The pre-review failure is retained in
`artifacts/html-anchors-budget-before-review-20261102.log`. This is explicit
feature capacity, not an optimization; no dependency, CSS, latency or heap
ceiling changes. The version remains `0.4.0-beta.2`; this work is unreleased.

## Whole-node clipboard inheritance (2026-11-02, Unreleased)

A whole-node selection omits its ancestors. Copying an English paragraph inside
an RTL automatic quote therefore previously lost the quote's direction, even
though copying the quote itself or selecting its text retained that context.

`src/view/input.ts` now asks the private model helper in
`src/core/shared-direction.ts` to retain the omitted direction boundary before
writing either Fountain JSON or standard HTML. The nearest declared ancestor
wins. Shared automatic owners resolve against the complete source document;
ordinary automatic owners reuse the index's eligible free-text summaries in
`src/core/shared-direction-index.ts`. No DOM or fake DOM is required by that
calculation, and no omitted anchor text is added to the clipboard.

The copied block gets an explicit direction, or a neutral `direction_scope`
wrapper when a custom block cannot carry one itself. A copied block's own
direction remains independent. Implicit alignment follows start; explicitly
authored physical alignment stays unchanged. The source document is untouched.
Cut/paste and their history remain ordinary document transactions.

An omitted automatic context cannot stay live-linked to content that was not
copied. It is a fixed direction snapshot, explicitly reported on paste—not a
claim to preserve the unavailable live context. Fixed inherited direction does
not need that loss report. If a restricted host schema cannot represent the
boundary, Fountain does not emit misleading internal JSON and leaves the copy
to the browser. That native fallback is not a certified custom-schema round trip.

The new browser host is a **test fixture**, not a production toolbar: its visible
button calls the public whole-node selection API. Native copy/cut/paste and an
independent editable destination test the actual clipboard; the final fixture
consumes the built package. Reader pixels, Word/Google Docs, custom renderer
isolation and actual Safari are separate verification requirements. No general
clipboard or production-readiness parity row is promoted by this fix.

Verification: **2,988 tests / 222 files**, including **79 focused checks / five
files**. Four recorded package-backed copy/cut journeys pass in Chromium and
Firefox; eight final destination screenshots were inspected. Videos were
recorded but not watched. Twelve complete/partial/child clipboard cases are
registered across the three desktop engines for Linux display-backed testing.
The current-source Linux result and actual Safari remain unverified.

Runtime output measures **1615.652 KiB ESM / 1344.226 KiB CJS**, an increase of
1.167 / 0.986 KiB over `7ad224a`. Aggregate capacity is explicitly reviewed at
1616 / 1344.5 KiB; per-entry, CSS, latency and heap limits are unchanged. The
initial 100-block server-HTML p95 was **36.39 ms**, above its 35 ms ceiling;
one unchanged-code confirmation measured **31.41 ms** and passed. Both results
remain evidence, with the cause of the variance unproven. Indexed projection
retained 326,344 bytes during 2,000 edits and 488,624 bytes after destroying
40 editors, within the existing 8/16 MiB limits.

Source/log/observation/screenshot bindings are in
`artifacts/inherited-clipboard-verification-20261102.json`; check them with
`node scripts/verify-inherited-clipboard.mjs --check` at the recorded checkpoint.
This is scoped regression evidence. npm remains `0.4.0-beta.2`, and PROD-04
remains Partial.

## Shared automatic direction

To retain `<section dir="auto">`, install this extension before importing. The
wrapper stores the automatic context; its children do not acquire independent
`dir="auto"` declarations. A Hebrew heading can therefore make the following
English paragraph inherit RTL, and replacing that heading with English changes
the whole section to LTR. The document core preserves the structure; the browser
resolves first-strong direction at render time, including after edits and undo.

Try **Create and edit sections** on the Node/Markdown demo: edit the first
section's heading, choose **Automatic** in its Direction menu, apply the section
properties, then preview for readers. Reader snapshots change only when you
refresh them. Recorded Chromium/Firefox/WebKit journeys verify both reading
directions, actual text alignment, undo/redo and independent reader snapshots.
The pure-Node tests retain nested fixed-direction sections and explicit left
alignment through JSON and canonical HTML reopening.

This does not resolve automatic direction in the headless core or preserve an
unsupported wrapper after flattening. Without the extension, the server report
identifies lost wrapper attributes/behavior; paragraphs are not assigned guessed
automatic directions. Full document-shell/body direction, unsupported wrapper
attributes and arbitrary CSS inheritance remain separate contracts. Deliberate
section unwrapping removes the section's properties.

### Inline direction isolation

The default schema now imports HTML `<bdi>` as an editable `inline_direction`
node. Its direction is automatic unless the HTML specifies LTR or RTL. A single
node keeps the whole phrase together across formatting changes. Its contents
do not determine the surrounding paragraph's automatic direction.

In the React toolbar, select a phrase in one inline parent and open
**Text styles → Selected text direction**. Choose automatic isolation, left
to right, or right to left. Put the caret inside an existing isolation to
change it or choose **No isolation** to remove its wrapper. Each edit is
undoable. Hosts with their own toolbar can call
`setInlineDirection(editor, 'auto' | 'ltr' | 'rtl' | undefined)` and read
the current wrapper with `getActiveInlineDirection(editor)` from
`fountainjs-editor/core`.

Copying text wholly inside an isolate keeps the selected characters and the
isolation in rich HTML and Fountain clipboard data. It pastes inline into an
existing paragraph. Copying the whole paragraph also carries its direction and
layout. Plain text retains the selected characters and explicit line breaks.

Browser and server HTML imports retain unadorned `<bdi>` and `<bdi dir>`.
Fountain JSON and semantic HTML preserve the node. Markdown writes a semantic
HTML wrapper that requires an HTML-enabled reader. Native Word export reports
its readable fallback. Other inline CSS, arbitrary wrapper attributes, and
the `<bdo>` direction override are outside this support.
[HTML Standard](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-bdi-element)

### Fixed paragraph direction in DOCX

The DOCX bridge imports Word's paragraph direction from direct properties and
its supported style cascade. Export writes native `w:bidi` for fixed LTR and
RTL. Logical start/end stays logical. Physical alignment compensates for the
direction-dependent meaning of legacy Word left/right. Declared uniform font
faces and sizes apply to complex-script runs as well. Exported headings use
automatic text color unless the content carries an explicit color mark.

The Conversion Lab regression opens, edits, downloads and reopens a mixed
Hebrew and Latin sample. In LibreOffice 24.2 the four baselines matched, and
the aligned horizontal edges moved by at most 0.4 pt. The declared 12 pt
heading gap survived, and the automatic heading color rendered as black in
both files. In a separate control with no spacing declared, LibreOffice added
12 pt above the style named `Heading 2`. Renaming that style or explicitly
declaring zero spacing removed the gap. Fountain projects effective declared
geometry and leaves that reader-specific default out of the document model.
Automatic direction, shared container direction and inline isolation still
require a reported fallback.
[Word alignment interpretation](https://learn.microsoft.com/bs-latn-ba/openspecs/office_standards/ms-oe376/26ecf09a-0f0b-4574-9907-ebd1ddf3015f)

Baseline split-boundary audit (2026-10-08, before the scope fix): converting or lifting a middle item
from a list that owns `dir="auto"` splits/removes its shared context. Native
Chromium, Firefox and WebKit render unchanged English paragraphs differently
after that transform. Converting the entire list retains its context; converting
part of a directionless list inside an automatic section retains that section's
context. This is why a format-only split needs one neutral shared wrapper, not
independent `auto` attributes on fragments. See
`artifacts/auto-scope-boundary-audit-20261008.json`: twelve programmatic transforms
undo exactly, but six results retain a known direction gap. All 24 source/result
screenshots are visually checked. This is diagnostic evidence, not a passing
full-editor or mobile conformance gate; no scope-retention implementation is
introduced by this audit. Deliberate section unwrapping keeps its documented
property-removal contract.

### Format-only list and quote changes

The default core schema now includes `direction_scope`, a neutral shared block
rendered as `<div data-fountain-direction-scope="" dir="auto">`. Converting a
middle list range or lifting its items keeps the prefix, changed blocks and
suffix inside **one** live automatic context. It does not assign `auto` to each
fragment or snapshot RTL onto English children. An independently directed item
keeps its own context when its item wrapper is removed. The document/transaction
engine does not compute first-strong direction; browsers resolve it after edits.

Removing quote formatting from an automatic-direction quote keeps the same
live context and block identity in a neutral scope. Lifting only selected
paragraphs leaves the surrounding quote fragments in that same scope. A nested
list with its own direction keeps that direction when the outer list is lifted.

Sibling paragraphs/headings can be converted to lists inside their existing
parent, including this group, quotes and table cells. Selections, default
`nodeId` group identity and undo are retained. Schemas without the required group
capability and invalid or host-filtered final trees refuse the operation instead
of reporting success. Custom identity-attribute configurations are not certified
by the default-`nodeId` test.

`CoreExtension`, `CoreSchemaSpec` and StarterKit include the group. A custom
schema can register the exported descriptor as `direction_scope: directionScope`
from `fountainjs-editor/core`. No new browser dependency or renderer is required
for Node-only transforms, JSON, Yjs or canonical server HTML processing. The
marker rule declines unknown attributes rather than claiming they survived.

JSON is the exact persistence path. HTML preserves the shared context; Markdown
uses a reported HTML projection, not native CommonMark syntax. DOCX recursively
keeps the child blocks and numbering but reports `direction-scope-omitted` and
direction loss: Word layout is not certified by that export. Deliberate section
unwrapping still removes section properties. Moving a child to another parent
is a different operation and shared-auto reparenting remains open; wrapping that
child alone would not reproduce the old group's live first-strong behavior.

Supported inline `text-align` is a separate projection. Browser and server
importers now materialize the nearest supported ancestor declaration onto text
blocks, even if the surrounding wrapper is flattened. This includes anonymous
list/cell text and physical-left overrides. `inherit`/`unset` continue the inline
chain; `initial` resets alignment to `start`. No direction is guessed, and this
does not retain arbitrary wrapper styles or evaluate stylesheets, variables or
`match-parent`. The container module still declines unsupported style attributes
and reports its structural loss; preserving a paragraph's alignment does not
mean the original wrapper survived.

### Code buffers and direction

First-party `code_block` now supports an optional `dir` declaration. Use
`setTextDirection(editor, 'ltr' | 'rtl' | 'auto')` at a code caret/selection, or
the supplied **Code block and language → Code reading direction** setting.
Choose **Inherit from document** to remove the owned declaration. This changes
presentation, not the technical source, language, normalization or execution.
Code alignment remains a separate unsupported command; adding direction does
not turn code into ordinary prose.

Browser and DOM-free server HTML import preserve a code buffer's supported
owned declaration and fixed inherited direction when its wrapper is flattened.
Retained quotes/sections continue owning their shared context. HTML/JSON retain
the declaration; Markdown fences and DOCX cannot represent this code-direction
contract and report their projection/loss. Custom schemas must explicitly
declare the capability. No browser direction computation enters the core.

HTML also preserves disabled code line numbers with `data-line-numbers="false"`.
The default enabled setting emits no extra flag. Both browser and pure-Node
importers honor the flag; real internal copy/replace/paste checks retain it in
Firefox's HTML-only fallback. Previously this path silently enabled the gutter.
This is a code-setting retention contract, not arbitrary-attribute or identical
reader-theme certification.

For `dir="auto"`, native preformatted HTML resolves each source line's bidi
paragraph separately. The syntax-decorated block `code` child must also use
`unicode-bidi: plaintext`; checking only computed direction on `pre` missed a
real visual regression. Browser verification measures a Latin line against an
independent native source and exercises settings, typing, Enter/Backspace,
undo/redo and downloaded HTML reopening. This is not general bidi certification.

### Remaining automatic-scope gaps

Current-source follow-up: default live code themes now respond to retained solid
colour marks or owned block backgrounds, rather than placing copied black text
on a dark background. Explicit host themes win; no source or marks are stripped.
The native pasted-code contrast journey passes all three Windows browsers and
its nine PNGs are visually inspected. Conflicting mixed colours/custom CSS remain
host policy; this is not identical source styling or universal contrast approval.
The previous Linux checkpoint's twelve headed Xvfb controls transfer rich data
in native/rich event-authored cases. CI now runs the four clipboard workflows
serially against that display and the remainder headless, without new skips or
relaxed assertions. Complete partition/current-source Linux evidence is pending.

Native clipboard handoff: some browsers advertise rich HTML at `paste` but
provide it only in a subsequent cancelable `beforeinput`. Fountain defers just
that announced-but-empty case and reuses the sanitized importer; ordinary plain,
immediate rich, file and table-grid paths remain synchronous. A bounded fallback
keeps the original separated plain payload if no rich data arrives, reporting
`rich-html-unavailable`. Pending work is guarded by unchanged document/selection
and canceled for teardown, focus loss or another input. Explicit paste/beforeinput
plugin handlers still own their supported events. Non-cancelable native input is
not duplicated with a model write; that path is not native-device certification.
Three Windows desktop research-note journeys retain headings, marks, link,
RTL quote, literal code/table and undo/redo; source/theme pixel identity is not
promised. Copied black code marks on the dark theme remain a readability gap.
The final guarded-source regression passes nine cases / three existing Windows
WebKit event-authored clipboard skips; all 33 PNGs are inspected or exact matches
to reviewed captures. See `artifacts/native-rich-handoff-verification-20261008.json`
for the lifecycle, native-browser and remaining performance/transport evidence.

The Linux shared-scope checkpoint `a9af193` passes verification, performance,
Lean and Pages, but its structural browser preflight fails two WebKit rich-paste
restorations (55 passes / two failures). Plain text reaches the target; shared
rich structure does not survive. Copy-event `setData` alone is not proof of
native paste delivery. New diagnostics record delivered MIME payloads and use
an independent native control; no Linux skip or cached-text restoration is added.
The full browser matrix was not reached.

The subsequent `599deae` Linux run passes all nine code-direction journeys and
64 structural preflights, but retains the same two WebKit restoration failures.
All six failure/retry paste events contain exact plain text and no HTML/private
JSON. Native textarea controls reproduce missing rich MIME, but a textarea is
not sufficient evidence about contenteditable. The expanded diagnostic compares
native rich controls as well, preserving delivered formats and rendered bold
state independently of Fountain. Linux rich-control results remain pending;
these diagnostics do not count as passing Fountain restoration or justify a skip.
Windows WebKit's native rich control retains bold and exposes HTML at
`beforeinput`, despite empty HTML at `paste`. That event handoff needs a direct
Fountain audit; it is distinct from event-authored clipboard copies, which these
Windows controls find empty at both events. Do not label all native rich paste
unsupported based solely on its earlier event payload.

The subsequent `e68e41a` Linux run retains three WebKit clipboard failures
(66 preflight passes; the new code-copy case also fails). Independent native
contenteditable controls now lose bold in headless Linux WebKit as well: the
later HTML value is only the plain baseline. Therefore the Windows event-handoff
fix is not claimed to recover absent Linux source markup. Headed Xvfb controls
are a separate pending diagnostic, not a Linux skip or passing editor evidence.

A separate nested-boundary audit finds direction loss when lifting an automatic
list's child across parents or indenting it under an independently fixed item.
Fixed-direction and same-context controls retain direction; all twelve tested
transforms undo exactly. The six observed engine/case failures remain open.
Wrapping the moved child alone or freezing RTL would not preserve the original
group's live first-strong context. These diagnostic cases are not conformance
passes and do not certify native mobile devices.

### Public nested-direction reproduction (2026-10-11, unresolved)

This section records the **pre-integration** failing checkpoint. Its raw
evidence is retained; current progress and remaining limits are reported in
[the integration checkpoint below](#shared-direction-integration-2026-10-11-unreleased).

`pnpm exec playwright test --config playwright.nested-direction-audit.config.ts`
now reproduces that boundary through actual file import, pointer selection,
the public Indent/Lift buttons, downloads and native keyboard typing. It runs
serially on an isolated server and records video/trace. This is a deliberately
red diagnostic outside the release matrix, not an expected-failure test or a
new parity pass: **six failures and six passing controls** across Chromium,
Firefox and WebKit, exit status 1. Twelve representative PNGs were inspected;
recordings were retained but not watched. Evidence:
`artifacts/nested-direction-real-verification-20261011.json`.

Every source initially matches that engine's independent native HTML direction.
The lifted automatic item's English paragraph **and nested suffix** become LTR
instead of their original shared RTL. Indenting under an explicit LTR item
changes the moved paragraph alone. Both losses also appear in downloaded HTML,
so this is not merely the editor's selection decoration or CSS. The fixed-RTL
lift and same-context indent controls retain direction. All twelve journeys
complete exact whole-JSON transform undo/redo, real first-strong prefix typing,
typing undo and zero-page-error assertions. The English prefix happens to make
the broken examples agree again; that later agreement does not cancel their
pre-edit failures. Browser UA alignment differences are not pixel fidelity.

The owning code is `src/core/structure-commands.ts`: `retainListDirection`
deliberately does not freeze `auto`; `indentListItem` moves items under a new
ancestor, and nested `outdentListItem` copies list fragments under different
parents. `src/extensions/nodes/direction-scope.ts` can preserve a **contiguous**
group, but these operations split its eligible members across parents. The
server importer and live view already retain the input's original group.

The required fix is shared automatic **ownership**, not independent `dir=auto`
attributes. Its acceptance requirements remain:

- Preserve the original group's eligible first-strong context across fragments,
  including the unselected suffix, without changing unrelated outer items.
- Keep explicit child directions independently owned and preserve actual list
  nesting, ordered starts, task state, IDs, selection and root metadata.
- Recompute after edits, deletion or reordering of eligible members; do not
  freeze a browser-computed RTL/LTR value or retain a hidden stale source copy.
- Carry the same semantics through JSON/history, collaboration and reader/HTML
  projection, with a DOM-free model contract and explicit unsupported-format
  reporting. No reader-only visual patch or generic move refusal closes parity.
- Make this exact audit pass without skips, expected failures, altered source
  expectations, longer timeouts or a looser direction assertion; then add the
  passing journeys to the regular matrix and test restricted host schemas.

### Portable first-strong foundation (2026-10-11, not integrated)

This is the historical foundation at commit `779aabe`, not a statement that
the current working tree lacks integration. Its certificate binds that source;
do not regenerate it against newer code using historical test logs.

The private `src/core/first-strong-direction.ts` module now classifies Unicode
L/R/AL text without browser globals, normalization or document mutation. A
reproducible generator pins Unicode 17.0.0 `DerivedBidiClass`; the complete
source and Unicode License V3 notice are retained. This follows the
[HTML first-strong direction rule](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute),
not a full bidi layout algorithm. Browser Unicode versions may differ.

The model traversal excludes nested explicit direction contexts, captured raw
HTML text and host-declared isolated subtrees. It reads actual text leaves, not
media alt attributes or generated UI labels. The shared-context fold accepts an
ownership accessor and recomputes from eligible live members in document order,
including members across separate parents. Unresolved direction remains `null`;
it is not serialized as an invented fixed LTR/RTL value. Deep traversal is
iterative. Test-local `testGroup` metadata is **not** a shipped schema contract.

Evidence: 32 focused Node tests, including all 1,114,112 code points against an
independently parsed pinned reference table, streaming and fragmented-group
edit/delete/reorder checks; the stable full suite passes 2,922 tests / 218 files.
Seventeen independent native controls per Chromium/Firefox/WebKit run agree
with the portable classifier (51 bounded comparisons). All three final PNGs
were directly reviewed; videos were recorded, not watched. This is **not**
exhaustive browser Unicode certification or a Fountain editor interaction test.
API, package, headless boundary, size and framework type checks pass.

No engine, schema, transform, importer, view, exporter or Yjs path uses this
module yet. Persistent context ownership, copy/paste identity, incremental
projection and safe reopen/import semantics remain implementation work; the
six public direction failures above are unchanged. Custom renderer isolation
still needs its explicit contract. No public API, parity score, npm release or
production-readiness promotion is implied. Source/evidence inventory:
`artifacts/first-strong-foundation-verification-20261011.json`.

### Shared-direction integration (2026-10-11, Unreleased)

`src/core/shared-direction.ts` now owns the private portable context boundary.
Built-in direction-capable node schemas declare the optional, validated
`directionGroup` attribute. A live member keeps `dir: "auto"` plus its group;
the Unicode first-strong fold reads current eligible members in document order.
There is no retained hidden source subtree and no frozen RTL replacement for
internal moves. Explicitly setting direction detaches that member. A restricted
host with no capable editable carrier rejects the operation atomically rather
than silently losing context.

The wiring is concrete:

- `src/core/structure-commands.ts` stages owner/membership changes in the same
  list or generic-move transaction, preserving the unselected nested suffix.
- `src/view/shared-direction.ts` refreshes mounted projections, including
  genuinely reused member DOM when another member changes. It is private and
  does not add a root/view public export.
- `src/core/exporters/html-exporter.ts` writes resolved reader direction with
  validated group/origin markers; `src/core/text-direction.ts` restores live
  ownership on reopen. `src/html/server.ts` reports unsupported receivers.
- `src/yjs/index.ts` derives a shared owner's identity from Yjs's public
  relative-position API, so concurrent first fragmentation does not create
  different client-local group identities. Cleanup is adapter-lifecycle owned.
- `src/view/input.ts` remaps complete clipboard groups per paste. A partial
  copy cannot refer to omitted context: it preserves appearance with an
  explicit fixed-direction snapshot, reports that detachment on Fountain paste,
  leaves the source untouched, and never inserts invisible anchor content.

The pre-index local focused evidence is **158 tests / ten files**, including
independent exhaustive Unicode classification, exact history, restricted
schemas, reused custom views, full HTML reopen and actual two-peer concurrent
fragmentation. View unit tests use jsdom only to inspect attributes; they are
not browser layout evidence. The compact generated Unicode table retains all
1,123 ranges and the same pinned source/license.

`tests/manual/shared-direction-copy-real.spec.ts` adds trusted keyboard copy
and paste through the public conversion lab and an independent contenteditable
destination. Four Chromium/Firefox journeys pass in
`artifacts/shared-direction-copy-targeted-20261011.log`. Three PNGs from that
run were inspected directly; videos were recorded, not watched. The first
partial-copy fixture accidentally clicked the editor's empty trailing paragraph.
Passive event observations proved an empty selection; the corrected test now
targets the English paragraph and asserts actual selected text before copying.
Original failures are retained, not relabeled as passes.

The first background integration batch had **13 passes / five failures**.
One Chromium case lost its imported workspace after a Vite dependency reload;
three partial-copy cases used the empty fixture target; WebKit complete-copy
delivery also failed. A corrected-target confirmation has **15 passes / three
failures**: cold Chromium reload and both Windows WebKit copy journeys.
Debug optimizer output identifies late `docx-preview`, `fflate` and
`entities/decode` discovery as the reload trigger. Preloading these exact
dependencies now passes all **twelve unchanged nested journeys from a forced
cold start**, without a warm-up, timeout increase or weaker assertions.
`artifacts/shared-direction-nested-cold-confirm-20261011.log` also shows no
optimizer reload. Six final PNGs were directly reviewed; videos were recorded,
not watched. The isolated
test server now disables automatic browser opening; browsers remain headless.
`tests/browser/editor.spec.ts` now imports that unchanged audit, registering its
twelve desktop cases in the normal matrix. A complete current-source Linux run
is still required; registration is not a claim that that full matrix has passed.
The clipboard audit remains isolated and Windows WebKit failures stay visible.
Fresh independent WebKit controls transfer all four native default copies but
lose all eight event-authored copies, for both text and rich destinations.
This is an environment diagnosis, not a passing Fountain or real Safari claim.

At this pre-index checkpoint, remaining boundaries are explicit: Windows WebKit native event-authored
clipboard delivery and real Safari verification; huge-document incremental
group resolution (the current fold scans the model once per new immutable
document); custom renderer isolation; unsupported formats and ancestor-only
context on node-selected descendant copies. The initial full integration run
had one strict metadata-read regression, corrected without relaxing its test;
a fresh full suite now passes **2,963 tests / 220 files**. API verifies 411
declarations without updating its snapshot; headless verifies 103 modules;
packed ESM/CommonJS contracts and TypeScript/Svelte/Angular checks pass.
Aggregate size remains red at **1,613.1 KiB ESM / 1,342.3 KiB CJS** against
unchanged 1,598.75 / 1,330 KiB caps. No cap increase,
parity promotion, npm release or general fidelity certification is implied.
Source/evidence binding is in
`artifacts/shared-direction-integration-verification-20261011.json`;
`node scripts/verify-shared-direction-integration.mjs --check` validates its
recorded pre-index blobs, not later source. It refuses to regenerate an existing
historical certificate. The index follow-up below supersedes its current-state
unit/size counts without overwriting those historical observations.

### Immutable shared-direction index follow-up (2026-10-11, Unreleased)

This checkpoint is source `744ac90`; the subsequent bounded weak-text audit and
reviewed capacity update below supersede its current-state size/open-scope notes.

`src/core/shared-direction-index.ts` now caches scalar subtree summaries and
per-document direction maps in private WeakMaps. Values contain no model nodes,
old document references, DOM, hidden anchor text or mutable external state.
The membership accessor must be stable for immutable node data/schema. Changed
ancestors read cached children; unchanged grouped and unrelated subtrees are
not re-walked. Homogeneous contexts collapse without changing text order;
mixed-group branches retain ordered traversal. There is **no constant-time edit
claim**: wide changed child arrays and mixed-group branches still require work.
The original full fold remains the separate test oracle, not production's new
implementation or somebody else's document schema.

`tests/shared-direction-index.test.ts` passes eight contracts, including two
deterministic regressions that originally re-read 1,000 unchanged nodes, 500
mixed trees with shared/reused subtrees, explicit/inert exclusions, 10,000-level
iterative depth and repeated edits across 100,000 blocks. The four-file focused
set passes 81 tests; fresh full units pass **2,971 / 221 files**. This supplements
the earlier independent exhaustive Unicode classifier evidence.

The test-only public-API fixture in
`tests/browser/fixtures/shared-direction-virtual.ts` mounts 100,000 weak-text
members and an offscreen Hebrew anchor. Its navigation control explicitly
scrolls to the middle member; mounting alone is not treated as visible evidence.
`tests/manual/shared-direction-virtual-real.spec.ts` requires that member to be
in the viewport before and after the host's offscreen update, confirms actual
DOM reuse/direction, performs native typing and exact relevant-text history, and
checks the anchor remains unmounted. It is **not** a production large-file import
test, an IME test, or certification of every large-document interaction.

All three desktop cases and the twelve unchanged public nested journeys pass
from a forced cold start in `shared-direction-index-native-final-20261011.log`.
Twelve final PNGs were directly inspected, including the actually visible middle
fragment; videos were recorded but not watched. The new three cases are imported
into the regular desktop suite. A full current-source Linux matrix is not yet
certified. The first fixture URL failed before mounting; that raw diagnostic is
retained. Earlier screenshots prompted the explicit viewport assertions rather
than accepting a mounted but offscreen middle member as user-visible evidence.
Four complete/partial trusted clipboard journeys also pass on this index source
in Chromium/Firefox (`shared-direction-index-copy-final-20261011.log`), including
independent external and Fountain destinations. They remain isolated; Windows
WebKit's known event-authored delivery failure is not relabeled as a pass.

API remains 411 declarations with unchanged snapshot; headless is 104 modules;
packed ESM/CJS and TypeScript/Svelte/Angular pass. The focused public-export
memory script performs 2,000 edits/projections across 1,000 shared members without
an undo plugin: 0.30 MiB retained live under 8 MiB, 0.52 MiB after 40 destroyed
editors under 16 MiB. It uses existing ceilings and is added to `test:performance`.
The registered command also passes: 0.34 MiB live / 0.49 MiB destroyed on that run.
Retained undo history is legitimate and this is not a general browser heap proof.
The first performance sample failed the 100-block server HTML p95 (39.04/35 ms);
unchanged-code confirmation passes (28.99 ms), with both logs kept. No threshold
was increased and confirmation does not erase the initial failure.

Aggregate runtime size remains **red: 1,614.5 KiB ESM / 1,343.2 KiB CJS**, against
unchanged 1,598.75 / 1,330 KiB caps. Also open: Windows WebKit event-authored
clipboard and real Safari evidence, custom renderer isolation, inherited
no-strong fallback auditing, ancestor-only clipboard context, unsupported formats,
broader latency/heap coverage and the full current-source release matrix.
PROD-04 stays Partial; npm stays `0.4.0-beta.2`. This is not full parity or a
production/release certificate.

New immutable source/evidence binding:
`artifacts/shared-direction-index-verification-20261011.json`, checked by
`node scripts/verify-shared-direction-index.mjs --check` on that recorded source,
not later tests/configuration/docs. The older integration
binding remains historical and is not regenerated against this later source.

### Weak-text and reviewed size envelope (2026-10-11, Unreleased)

The [HTML directionality algorithm](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute)
returns LTR for `dir="auto"` with no strong eligible text; it does not inherit
an RTL parent's direction in that case. The existing fallback is therefore not
changed and no new frozen-direction/provenance attribute is invented.
`tests/manual/shared-direction-weak-real.spec.ts` verifies the public conversion
lab under both LTR/RTL parents: import, lift, exact JSON undo/redo, downloaded
HTML, adding Hebrew, undo/restoration and explicitly replacing the strong text
with weak-only content. Six desktop cases pass. The first run failed an invalid
assumption about RTL Right-arrow selection. Independent contenteditable controls
show the same actual selections as Fountain; the final test compares those
results and asserts a whole-line selection before replacement. Original red logs
remain red, not an engine bug fixed by loosening a direction assertion.
Six final RTL-parent PNGs were inspected; recordings were not watched. This is
direction/retention evidence, not pixel-identical styling or all native input
coverage. The six cases are registered in the regular desktop matrix.

`vite.size-audit.config.ts` captures rendered-module metadata without changing
transforms, chunking or minification, and without emptying the live package's
`dist`. `scripts/audit-shared-direction-size.mjs` verifies current output bytes
and hashes against every emitted package chunk. An archived `f3444cd` build uses
the same diagnostic configuration and installed dependencies, while unchanged
Angular-generated bytes are added separately to both totals. Dependencies and
Angular inputs are asserted unchanged; each private direction module is emitted
once per format. Metadata lengths are **not** an additive final-byte attribution.

Current aggregate package output is **1614.485 KiB ESM / 1343.240 KiB CJS**.
The rebuilt baseline is 1600.692 / 1329.588 KiB, a +13.793 / +13.652 KiB change.
The earlier frozen ESM log recorded 1598.5 KiB; that variation is unexplained and
is retained, not relabeled as an optimization. Only aggregate feature capacity
is reviewed to **1614.75 / 1343.5 KiB**, about 0.26 KiB spare in each. This is a
budget adjustment for shipped functionality, **not a performance improvement**.
No dependency, individual entry, CSS, latency, scaling or heap ceiling increases.
The prior failed size logs and their source-bound checkpoint remain available.

Fresh size, API (411 declarations), TypeScript/Svelte/Angular and performance
checks pass. The production runtime is unchanged from `744ac90`'s 2,971-unit /
221-file checkpoint; this audit adds browser coverage and measurement rather
than pretending a no-op fallback rewrite was required. Full current-source Linux
CI/release coverage, Windows WebKit event-authored clipboard/actual Safari,
custom renderer isolation, ancestor-only clipboard context, other format fidelity
and broader browser timing/heap evidence remain open. PROD-04 stays Partial;
npm stays `0.4.0-beta.2`. No full parity or release certification is implied.

Evidence binding: `artifacts/shared-direction-weak-size-verification-20261011.json`.
Check on its recorded source with
`node scripts/verify-shared-direction-weak-size.mjs --check`; older checkpoints
are not regenerated against later source.

## What it preserves

The `html_container` node has `block*` content and a validated `tag` attribute:
`div`, `section`, `article`, `aside`, `nav`, `main`, `header`, `footer`, or
`address`. Children remain normal editable Fountain blocks, including nested
containers, headings and lists. Empty source wrappers remain empty rather than
becoming fake paragraphs. The optional authoring commands explicitly create a
paragraph when requested; import never manufactures one automatically.

Supported attributes are `id`, `className` (HTML `class`), `title`, `lang` and
`dir`. String values are bounded and control characters are rejected; direction
is empty, `ltr`, `rtl` or `auto`. Imported classes use the host's CSS, so the host
owns the visual meaning of class names and must manage IDs when rendering the
same document multiple times. This is not a CSS/layout preservation module.

The generic rules have priority 10, below normal host-specific rules. For example,
an application's `aside[data-alert]` parser can remain authoritative. Unknown
attributes, including arbitrary styles, data attributes and event handlers,
decline the generic wrapper; the server importer retains supported descendants
and reports the removed wrapper. It does not silently claim those attributes
survived. The browser importer shares the projection but has no server-style
conversion report API.

Rules use the additive optional `HTMLParseElement.getAttributeNames()` API. Both
the DOM-free adapter and browsers provide it. A custom adapter without enumeration
cannot verify the whitelist, so these rules decline it. Attribute enumeration
does not expose DOM nodes, events, selection or layout.

## Authoring without changing the engine

The module registers three commands in `HTMLContainerExtension.commands` and
exports the same functions from the root and `fountainjs-editor/core` entries:

```ts
import { insertHTMLContainer, appendHTMLContainerParagraph,
  unwrapHTMLContainer, setNodeAttributes } from 'fountainjs-editor/core';

insertHTMLContainer(editor, { tag: 'section', title: 'Next steps' });
appendHTMLContainerParagraph(editor, [1]);
setNodeAttributes(editor, [1], { title: 'Follow-up', lang: 'en' });
unwrapHTMLContainer(editor, [1]);
```

Paths above are examples, not stable IDs. Resolve them from the current document
immediately before invoking a command, particularly with concurrent edits.
Insertion happens **after the active top-level block**, even when the caret is
nested, and does not delete the selected content. It creates an initial paragraph
and focuses it. Appending works for empty or populated containers and keeps their
properties. Updating properties uses the existing validated attribute command.

Unwrapping replaces the chosen container with its children, preserving their
rich structure and attributes. The removed wrapper's own properties are removed.
An empty container becomes an editable paragraph. A text range entirely within
the container keeps its offsets; a selected descendant node keeps its selection.
Other selections move to the first resulting text leaf or node. Incompatible
parent schemas are refused. The three commands respect editor read-only state
and rejected host transactions, and accepted changes use ordinary undo/redo.
Read-only UI is not server-side authorization.

The public [authoring workshop](https://eddolo.github.io/fountainjs/demos/node-markdown.html#section-authoring)
provides a section picker, property inputs, insert/append/unwrap controls,
undo/redo and an isolated static reader snapshot. This is a separate draft, not
the conversion result above it. Changing parser options does not reset it. The
reader has no authoring controls or scripts; later edits require a new preview.
Outlines are this demo's CSS, not document data. No universal section toolbar,
automatic click-to-edit policy for empty wrappers, or general wrap-selection
command is implied.

Authoring regressions also found and fixed two retention bugs: both HTML parsers
must try block children before accepting an empty inline interpretation of
`block*` content, and plain-text clipboard serialization must separate a section's
child blocks with newlines. Empty paragraphs, nested empty wrappers and dividers
now survive the block-first import path.

## Export and safety boundaries

HTML export retains supported tags and attributes through the existing safe
schema renderer. Markdown canonical export writes an HTML block and explicitly
reports the need for an HTML-enabled receiving schema. Original-source export
remains a separate exact-string contract, not a sanitizer.

Scripts, iframes, raw CSS and executable attributes are not container types.
Existing unsafe-content handling remains unchanged: readable script source may
remain as inert text with conversion warnings; it is not executed. This module
does not sanitize an entire website, preserve arbitrary HTML, restore comments,
or implement permissions. DOCX/TeX do not acquire a matching container format
contract; existing fallbacks and reports still apply. Use Fountain JSON for exact
typed persistence with the receiving extension installed.

## Try it and verify it

In the [server conversion demo](https://eddolo.github.io/fountainjs/demos/node-markdown.html),
enable **Preserve HTML section containers**. For Markdown, enable the relevant
HTML conversion separately. Compare the JSON before/after enabling the extension,
then add an unsupported wrapper attribute to see the readable fallback report.

`tests/html-containers.test.ts` checks neutral runtime behavior, nesting, supported
attributes, empty wrappers, source/canonical handoff, unsafe input and host rule
priority. `tests/html-containers-browser.test.ts` checks browser/server agreement.
The compiled Node/workerd fixture checks the extension without a fake DOM.

The unchanged CommonMark neutral comparator now separately verifies 13 official
HTML-container examples with LF and CRLF: 26 semantic plus 26 exact-source checks.
Those checks require this optional schema and do not raise the existing default
563/652, identity-preserving 579/652, or source-recovery 580/652 scores. The whole
652-example checks remain active. This is not full CommonMark conformance.

`tests/browser/html-container-journey.ts` exercises the public checkbox and
fallback, then edits a real nested section, creates a paragraph, undoes/redoes,
and verifies reader HTML. The manual counterpart records the journey. The audit
outlines wrappers for inspection; that theme is not imposed by the module.

The follow-up authoring tests add insertion without selection loss, nested
unwrapping, attribute changes, empty-container undo, selected atoms, invalid
paths, read-only/filter rejection and strict parent-schema rejection. The
compiled Node/workerd fixture now also calls the authoring commands. The public
journey uses real keyboard copying and inspects the resulting plain/rich formats;
it is not a claim that every external editor was tested.

Local verification passes 1,714 tests / 132 files, compiled server and headless
checks, public API/package contracts, the complete existing CommonMark profiles,
framework types, performance and size checks. Import/edit and authoring journeys
pass in Chromium, Firefox and WebKit (six checks), as do six existing public
conversion regressions. Two separate journeys are recorded. The authoring video
overview, visible editor and reader screenshots, and narrow-screen property
controls were visually inspected. A full-component screenshot initially showed
an unpainted off-screen iframe; the final journey explicitly scrolls the reader
into view and captures its visible output rather than accepting DOM text alone.
The site build passes with the existing optional math chunk warning. Evidence:
`artifacts/section-authoring-final-check.log`, `section-authoring-final-tests.log`,
`section-authoring-verified-final.log`, `section-authoring-regression.log`,
`section-authoring-recorded-final/` and `section-authoring-site-build.log`.

No runtime dependency was added. The public declaration graph is 389 files.
Aggregate runtime size is 1402.5 KiB ESM / 1165.9 KiB CJS, with reviewed caps of
1403/1166 KiB; individual entry, stylesheet and performance caps are unchanged.
These are source/site changes, not a new npm release over `0.4.0-beta.1`.
