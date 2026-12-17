# FountainJS → ProseMirror + Tiptap capability programme

In a [5,000-paragraph paired reconnect comparison](PERFORMANCE.md#paired-reconnects-with-identical-drafts),
Chromium and Node connected faster after two authors edited offline than
FountainJS build `217cc6b0`. Local-only Node drafts showed no consistent change.
This comparison covers two FountainJS builds.

The retained Yjs reader now reuses two validated mark definitions when
opening [alternating bold and italic paragraphs](PERFORMANCE.md#opening-paragraphs-with-alternating-bold-and-italic-marks).
On a 5,000-paragraph snapshot, model setup fell by about 14% in both
Chromium run orders versus `e9638f1a`. The broader opening gap with Tiptap
remains open.

The development React toolbar accepts host translations for command and group
names, configuration panels, upload feedback and clipboard history. The optional
`fountainjs-editor/locales/he` entry supplies the Hebrew catalog and right-to-left
toolbar direction. The developer guide switches the toolbar between English and
Hebrew while keeping the live document in English. The React comments and
tracked changes panels also accept host translations and an optional Hebrew
catalog. An optional DOM binding applies the same locale to comment anchors,
point buttons and tracked-change labels in a mounted view. Version history
can localize its controls and generated comparison labels through the same
catalog. The React outline and live counts also support English and Hebrew.
Changing locale preserves heading targets, navigation, and editor history.
[Book Studio](BOOK_STUDIO.md) now lets authors name the generated contents page. The development build restores that name from recognized Studio EPUB and DOCX lists. The browser check covers an Arabic title with leading digits, a byline, a chapter heading and contents. It checks direction in preview and print layout, inspects the EPUB and DOCX markup, renames the original-layout EPUB contents and reopens both formats in Studio.

The development EPUB adapter and Book Studio retain [page progression](EPUB.md) separately from section language and paragraph direction. The browser tests inspect exported package data. Chromium, Firefox and WebKit at 390 CSS pixels verify that the preview’s arrow keys follow the selected edition and that focus stays on an available button at each end. Actual page-turn gestures in device readers remain unverified.

The development [text integrity inspector](TEXT_INTEGRITY.md) accepts host
translations. The developer guide exercises Select All, in-progress cleanup
review, switching to Hebrew, applying the change and undoing it in English.
Additional catalogs and localization of other supplied panels remain
open under PROD-04.
[Localized toolbar and review panels](TOOLBAR.md#translate-the-supplied-toolbar).

Local Chromium, Firefox, and WebKit journeys verify forward selection in a
same-origin iframe and backward selection in a shadow root. Alt+F10 opens the
contextual controls, Escape returns to the document, and leaving the editor
host dismisses the menu. [Embedded editor controls](CONTEXTUAL_MENUS.md#react-surfaces).

New inline threads in retained Yjs rooms keep a shared range independent
of each editor's numeric positions. The public collaboration demo opens
an older saved thread and upgrades its exact anchor before checking
concurrent offline typing and a paragraph split. Both editors keep the
same highlight through undo, redo and a room switch.
[Shared comment anchors](COMMENTS.md#anchors-and-document-changes).

Writer import preserves the visible numbers for supported list continuations
and mid-list restarts. Local browser journeys edit and reopen the converted
document, and LibreOffice confirms the same numbered items in both native
downloads. [Writer numbering profile](ODT.md#numbered-lists).

Writer import and the two office exports retain supported paragraph and
list-header indentation. Three desktop browsers verify editing and reopening.
LibreOffice measures the same left- and right-to-left line offsets within
0.06 pt in the checked files. [Writer indentation profile](ODT.md#paragraph-indentation).

The Writer list bridge now retains native tab-aligned and nested list geometry
with Roman, alphabetic and decimal markers. The independent rendering check
records LibreOffice's separate DOCX tab behavior.
[Numbered list evidence](ODT.md#numbered-lists).

Book Studio can apply typography across several XHTML spans and correct text
inside one identifiable source span in the same edit. Chromium, Firefox and
WebKit verify editing, undo and redo, original-layout download, and reopen.
The rendered download keeps the passage's alignment and letter spacing. The
archive checks verify the requested text and emphasis changes with the source
wrappers and entity spelling intact. In the supplied production EPUB, a
centered epigraph retained its alignment and explicit line breaks after
editing across styled spans and intervening whitespace. Only the epigraph's
reading file changed in the archive.

Book Studio can also export a single web or email link across whole styled
XHTML spans. The Book Studio browser journey selects text with the keyboard,
adds a destination, undoes and redoes the edit, and opens the exported book.
Chromium, Firefox and WebKit verified one anchor with the existing emphasis
and span markup. All other files in the archive retained identical bytes.
[Original-layout EPUB workflow](BOOK_STUDIO.md#manuscripts-and-backups).

Book Studio returns keyboard focus to the active manuscript after closing a
tab or encountering an unavailable saved tab. A close waiting on a stored
neighbor keeps the active draft open if an edit develops a save conflict.
The browser regression opens a second local instance, creates a newer revision,
and verifies that the author's unsaved edit remains available to save as a copy.
[Book Studio draft recovery](BOOK_STUDIO.md#manuscripts-and-backups).
[Book Studio EPUB workflow](BOOK_STUDIO.md#manuscripts-and-backups).

Book Studio's development build now supports [table charts](BOOK_STUDIO.md#turn-a-table-into-a-chart) and [individual Word review decisions](BOOK_STUDIO.md#choose-a-version-of-a-reviewed-word-manuscript-or-chapter). The [browser checks](../tests/browser/book-studio.spec.ts) edit a source cell, inspect the exported EPUB image and table, and reopen the generated native DOCX chart in Studio. Chromium also prints the page layout. This covers one chart workflow within DOC-20 and FORMAT-05. The same browser checks reopen the standard EPUB, edit the reconstructed graph and verify that a changed source table stays separate from the stale picture. Chart recovery depends on the PNG settings surviving conversion. Neither capability row changes status.

## Current programme status — 2026-12-10

The [74 capability rows](#baseline) record **61 Delivered, 11 Partial, 2 Host boundary and 0 Missing**.
The eleven partial rows include charts and diagrams, template fields and the
whiteboard. Their individual entries describe which workflows still need work.
The ledger tracks the source tree, including development work.
Version 0.5.0-beta.9 was published from `fe4a99701655`.
[Release notes](RELEASE_0_5_0_BETA_9.md) · [Qualification run](https://github.com/eddolo/fountainjs/actions/runs/46501800079).
The developer-guide starters now pin that release. All seven install from the
integrity-checked npm archive. Chromium verifies every download and browser
starter, and the separate Node.js workflow verifies headless conversion.
The plain JavaScript and React starters now reopen their versioned downloads
with the custom callout or formatting intact. Chromium, Firefox, and WebKit
verify reload, undo, redo, and rejection of an unsupported document version.
[Starter verification](../examples/starters/README.md).

Removing quote formatting now preserves a shared automatic reading direction.
Lifting list items also keeps independently directed nested lists intact.
The [Conversion Lab audit](../tests/manual/nested-direction-real.spec.ts)
checks the toolbar, native typing, undo and redo, JSON, and exported HTML.
[Direction model and format boundaries](HTML_CONTAINERS.md#format-only-list-and-quote-changes).

### Touch editing and draft recovery (2026-12-16)

The [phone workflows](../tests/browser/mobile.spec.ts) cover tapping each
image handle, editing its caption, and moving a table divider without changing
the table width. A two-pixel finger movement leaves the document unchanged.
Undo after a deliberate drag restores the original column values. Chromium
uses emulated touch input for the drag. WebKit uses dispatched pointer events
for the drag and browser taps for the controls. Both engines also exercise
collapsing Book Studio panels and returning to the manuscript.

The [Book Studio tests](../tests/browser/book-studio.spec.ts) combine two
drafts in Chromium, Firefox and WebKit. They check partial paragraph and
section selections, keyboard focus after clearing a choice, and saved wording
and formatting after reopening. These checks leave physical devices, screen
reader output and broader mobile input coverage open.

### Table resize accessibility (2026-12-16)

In the development editor, the outside handle on a fitted table reports
the width of the whole table. Right-aligned tables resize from the left
and left-aligned tables resize from the right. With no explicit placement
or indent, the containing block determines the pinned edge even when the
table reads in the opposite direction. Internal dividers report the displayed column
width in CSS pixels. Stored grid proportions can differ from those measurements.
The [desktop browser tests](../tests/browser/editor.spec.ts) check accessible
names and values during keyboard and pointer resizing, cancellation and history.
These checks cover DOM attributes. Screen reader speech still needs manual review.

### Book Studio outline and Quick guide checks (2026-12-15)

The [browser contrast test](../tests/browser/site-copy-contrast.spec.ts)
checks the outline, enabled toolbar SVG labels and Quick guide at 1280
and 390 CSS pixels. In Chromium, Firefox and WebKit the lowest computed
contrast among those targets was 5.22:1. The test checks the Text styles
button's accessible name and the Title page label. It also verifies that
both Add buttons fit inside the starter outline and that keyboard activation
creates a preface and an appendix at phone width.

These focused checks follow up on the inconclusive scan below. They cover
the default colors and selected controls. Screen reader and physical
device verification remain open.

### Book Studio accessibility checks — 2026-12-13

Write, Quick guide, Library and Find in book passed 24 local checks at
1280 and 390 CSS pixels across Chromium, Firefox and WebKit. Keyboard
opening moved focus into each panel. Escape closed it and returned focus
to its trigger. Search found both occurrences of “tide” and kept Previous,
Next and Close together within the viewport after the narrow layout fix.

Axe-core 4.14.0 reported no violations under the selected rules. Contrast
and visible label checks still have inconclusive results. These checks
cover the main document only. Physical devices and screen reader use
remain unverified. PROD-03 stays partial.

To repeat with a local site running, pass the HTTP origin, an output
directory, the pinned axe.min.js path and `chromium,firefox,webkit` to
each script. Use `/book-studio.html` as the last argument to
[the initial scan](../scripts/check-browser-accessibility.mjs) and
`studio-guide,studio-library,studio-search` for
[the interactive scan](../scripts/check-browser-interactive-accessibility.mjs).
Use separate output directories for their summaries.

### Local development qualification — 2026-12-12

On Windows with Node 24.24.0, clean source
`d691b524066390379b69b7f91db35ea050f2296f` passed all 7,925 tests in
453 files in a single unit run. The package, 516 public declarations,
Node and workerd interchange, headless boundary, Markdown, math reference,
DOCX interoperability, bundle limits and framework type checks passed.

The first `pnpm check` on this source stopped at server HTML parsing.
The 1,000- and 10,000-block p95 values were 120.69 and 1,047.08 ms
against 120 and 900 ms limits. An isolated `pnpm test:performance` on
the same build passed at 89.33 and 550.63 ms, including the retention
checks. We then ran `pnpm typecheck` and `pnpm test` separately.
Timing variability remains a qualification risk. No limits changed.

All 24 local production checks passed across Chromium, Firefox and WebKit.
They identified this build on 27 pages, checked print visibility, framework
descriptions and the Hebrew outline, and kept parallel Writer and Markdown
drafts independent. Book Studio checks covered authoring bilingual sections,
correcting language in original-layout EPUBs and replacing omitted images
in Word and EPUB downloads. Hosted CI, physical devices and Kindle rendering
of these changes remain unverified. The published beta is unchanged.

To repeat the website checks after building the package, run
`pnpm exec playwright test --config playwright.qualification.config.ts`.
The configuration selects the same eight journeys per engine as the local
audit. It uses the local production build under `/fountainjs/`.

### Local development qualification — 2026-12-11

The clean source commit `90965033020fc2459f7b3abc7a1b5387053c9236`
passed `pnpm check` on Windows with Node 24.24.0. All 7,901 tests in
453 files passed, along with the package and public API checks, Node and
workerd interchange, native DOCX interoperability, framework type checks,
bundle budgets, performance and retained heap.

The local production build at `/fountainjs/` identified that source commit
on all 27 public pages before JavaScript ran. Twelve checks passed across
Chromium, Firefox and WebKit. They covered build identity and print visibility,
framework descriptions, a Hebrew outline with English document content, and
a mixed Conversion Lab session. That session edited a real LibreOffice ODT,
exported a separate draft to Markdown with both a plain table and a merged-cell
HTML table, and verified the Writer edit and nested list numbering when
switching back. Hosted CI and physical-device qualification remain open for
this candidate.

The default CommonMark semantic projection matched 563 of 652 examples. The
explicit complete-source body profile with inactive URI capture matched all
652 on LF and CRLF and passed 1,304 separate exact-source checks.

#### Earlier local qualification

The clean source commit `0f9455c9ee8d1c70464663dd789d190e085b4206`
passed `pnpm check` on Windows with Node 24.22.3. The check includes
7,836 tests in 453 files, shipped ESM and CommonJS, the public API snapshot,
Node and workerd interchange, native DOCX reopening, framework types,
package size, performance and retained heap.

A local build served at `/fountainjs/` identified the same source commit
on all 27 public pages before JavaScript ran. Twenty-one production-build
browser checks passed across Chromium, Firefox and WebKit, covering the
build label and framework descriptions, downloadable starters, Hebrew
slash commands, illustrated EPUB title pages, original-layout EPUB
preview and download, and mixed-manuscript import. Lean 4.30.0 accepted a
valid proof and reported an invalid one on a serial rerun following an
initial Windows timeout while browser checks were running. Hosted CI and
physical-device qualification remain open for this commit.

The default CommonMark semantic projection matched 563 of 652 examples.
The explicit complete-source body profile with inactive URI capture
matched 652 of 652 on LF and CRLF and passed 1,304 separate exact-source
checks.

[Local typing](https://github.com/eddolo/fountainjs/pull/27) and
[remote update processing](https://github.com/eddolo/fountainjs/pull/28) have
separate post-tag measurements against Tiptap. Each shows an improvement over
the preceding Fountain revision and a remaining large-document latency gap.

**Large-room opening remains slower.** On development build `d7176dab`,
5,000 plain paragraphs opened through browser layout in 173.75 ms with
the optional trusted V1 loader, 225.40 ms with stock V1 and 78.25 ms
with Tiptap 2.27.3. The first edit through layout took 14.80, 14.20 and
10.55 ms respectively. All three passed the first-edit peer check. These
local Chromium medians exclude network, peer verification, admission and
paint. [Matched timings, scope and reproduction](PERFORMANCE.md#matched-collaboration-opening-on-d7176dab).

Local collaborative typing follow-up (2026-11-28). A 5,000-paragraph
loopback benchmark records a 16.2 ms median from keydown to the receiving
editor’s next-frame task, down from 40.4 ms on the previous Fountain build.
Tiptap 2.27.3 records 15.0 ms in the same comparison. The corresponding p95
is 47.0 ms for Fountain and 25.7 ms for Tiptap. A separate first-key
comparison records 34.0 ms for Fountain after two baselines at 43.1 and
44.4 ms. Fresh-room opening and production collaboration checks stay open.
[Live comparison and build fingerprints](../artifacts/remote-typing-comparison-20261118/README.md#incremental-projection-on-the-writer).

The 5,000-paragraph room-opening profile isolates the work of restoring the
saved Yjs update, building the Fountain model and mounting the view. The
retained projection experiment produced overlapping control timings. An
isolated V2 encoding trial reduced the saved update by about 10% while
leaving the large decode and opening gap unresolved. [Cold-open profile, replay
commands and room fingerprints](../artifacts/remote-typing-comparison-20261118/replay/README.md#cold-open-profile-on-581cb87).

Fresh 5,000-paragraph Fountain rooms now write 10,000 fewer Yjs Items by
omitting empty mark registers. Chromium replay verified old writers with new
readers and new writers with old readers. [Storage inventory and mixed-build
measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#empty-mark-registers).

A fresh stream with one plain run now takes its original format from the
existing style reference. That removes another 20,000 Yjs Items and
715,322 bytes in the 5,000-paragraph fixture. Both reader versions replayed
both representations. [Plain text seed comparison](../artifacts/remote-typing-comparison-20261118/replay/README.md#one-plain-run-per-fresh-stream).

An earlier change shared each node's private identity with its first placement. This
removes another 10,000 Yjs Items and 624,341 bytes in the 5,000-paragraph
fixture. Chromium verified all 24 mixed-build replays, and a separate
check covered cross-build moves, undo, splits and checkpoint reopening.
[Mixed-build and seed-size evidence](../artifacts/remote-typing-comparison-20261118/replay/README.md#one-identity-per-fresh-node-and-its-first-placement).

That rule still applies to nodes created during editing. A
500-paragraph insertion into an existing room sent 9.7% fewer bytes, and
24 editing cycles in a separate 1,000-paragraph room added 72 identity
records instead of 108. Both builds reopened their checkpoints and
finished with the same document.
[Edited-room measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#nodes-created-after-a-room-opens).

On the immediately preceding build `c641449`, fresh mounted opening of
that fixture measured 328.7 ms for Fountain and 55.4 ms for Tiptap 2.27.3
in Chromium. Each editor applied its own in-memory seed. This remains a
large-room opening gap.
[Matched browser comparison](../artifacts/remote-typing-comparison-20261118/replay/README.md#matched-browser-comparison-on-c641449).

The same 5,000-paragraph Fountain room mounted 56 paragraphs with
virtualization enabled. In Chromium the median view construction time fell from
35.6 to 7.8 ms and the first task after an animation frame moved from 333.8 to
274.1 ms. The benchmark exposed a Ctrl+End scroll regression in nested panes,
which now passes in Chromium, Firefox, and WebKit. Initial update application
and model construction still process the whole room. [Virtualized opening
evidence](../artifacts/remote-typing-comparison-20261118/replay/README.md#opening-the-same-shared-document-with-a-virtualized-view).

A [three-way Chromium comparison](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#three-way-room-opening-on-fountainjs-2bf58b6e)
on build `2bf58b6e` measured 258.5 ms for FountainJS and 61.9 ms for Tiptap
2.27.3 through mounting 5,000 plain paragraphs. A private experimental room
format measured 88.15 ms. A [subsequent view optimization](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#mounting-plain-paragraphs-without-temporary-style-maps)
reduced public adapter mount time from 35.40 to 21.95 ms. Total opening still
took 233.70 ms against Tiptap’s 60.35 ms in that run.

Checkpoint admission now reuses the isolated verified replay for eligible
fresh clients and reconnects. The 5,000-paragraph checkpoint benchmark
reduced acknowledged reconnect from 2.83–2.98 seconds to 1.60 seconds.
A client one server edit behind joined in 2.00 seconds. Divergent local
updates still receive full merge validation. [Checkpoint join measurements
and reproduction](../artifacts/remote-typing-comparison-20261118/replay/README.md#reconnect-to-a-verified-checkpoint).

Reconnects with divergent local edits now use the model from the verified
merge replay. When the client and server had each edited since the cached
checkpoint, the local median fell from 2.88–2.93 seconds to 2.36 seconds
across the same 5,000-paragraph inputs. [Offline reconnect measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#reconnect-with-unsynced-local-edits).

Checkpoint restore now checks the isolated Yjs replay once at the return
boundary. In opposite run orders, median fresh admission for the saved
5,000-paragraph room improved from 1,122 to 1,037 ms and from 1,161 to
1,055 ms. The benchmark checks every paragraph, the state vector and the
first local edit. This is a local admission measurement.
[Checkpoint restore evidence](../artifacts/remote-typing-comparison-20261118/replay/README.md#checking-the-isolated-replay-once).

Temporary checkpoint projections now skip indexes used for editor selections
and subsequent transactions. In headless Node, two matched runs with the same
5,000-paragraph checkpoint measured fresh joins at 1,273 to 1,168 ms and
1,235 to 1,123 ms. The candidate and baseline produced identical checkpoint
bytes. Reconnect timings varied between runs. [Checkpoint projection
measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#avoiding-editing-indexes-in-temporary-checkpoint-projections).

Fresh joins now reuse the verified checkpoint model when the staged wire state
and checkpoint root types agree. Local Node runs with the same 5,000-paragraph
checkpoint measured 958 to 805 ms and 862 to 785 ms in opposite build orders.
The timings cover admission with the checkpoint already in memory.
[Measurements and reproduction](../artifacts/remote-typing-comparison-20261118/replay/README.md#reusing-the-verified-document-model-for-admission).

When a verified checkpoint stays untouched during admission, Fountain skips the
second full wire scan and encoding of that copy. On the same fixture, opposite
build orders measured 746 to 731 ms and 780 to 690 ms. The checkpoint contents
and the live client's pre-installation state still receive full checks.
[Wire-check measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#avoiding-a-second-wire-check-on-an-untouched-checkpoint).

A cached collaboration client now applies the missing operations after full
checkpoint verification. In two headless 5,000-paragraph comparisons, a client
one server edit behind connected in 952–957 ms, down from 1,162–1,361 ms.
A deletion-only regression verifies catch-up with equal state vectors.
[Reconnect measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#applying-missing-operations-on-cached-reconnect).

Offline draft merges now skip a whole-document serialization used only when
writing a checkpoint. Three browser engines verified that both authors' edits
survive reconnect, undo, redo, and saving. The local timings did not confirm
a speedup. [Offline merge measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#serializing-the-model-only-when-writing-a-checkpoint).

When only the offline client edited the room, an empty server delta and
a byte-exact local replay now let admission reuse the isolated draft.
The 5,000-paragraph check retained the draft and allowed further editing.
Remote changes still take the full merge path. Cold opening remains open.
[Offline reconnect evidence](../artifacts/remote-typing-comparison-20261118/replay/README.md#reusing-an-isolated-offline-draft).

Direct byte comparison reduced the median verified SQLite checkpoint write
from 1.79 seconds to 1.53 seconds in the 5,000-paragraph fixture. The two
builds produced the same checkpoint hash at every revision and restored
the exact final document from the saved archive. [Authority write
comparison](../artifacts/remote-typing-comparison-20261118/replay/README.md#persisting-a-verified-checkpoint).

Default checkpoint capture skips a duplicate replay check before hashing.
It still checks the complete replay and live source before accepting the
archive. The follow-up SQLite comparison produced identical checkpoints at
every revision. Median write time fell from 895 to 824 ms, with overlapping
sample ranges. [Follow-up comparison](../artifacts/remote-typing-comparison-20261118/replay/checkpoint-capture-pass-results.json).

Sorting only application attributes during retained node projection reduced
5,000-paragraph fresh admission from 841 to 729 ms and from 813 to 720 ms in
opposite build orders. Chromium, Firefox, and WebKit verified mounted editing,
sync, undo and redo after opening the same saved room. The headless admission
timings compare two Fountain builds. [Fixture and build fingerprints](../artifacts/remote-typing-comparison-20261118/replay/README.md#sorting-only-application-attributes-during-room-opening).

On `58945482`, replaying the archived 5,000-paragraph rooms in both Chromium
run orders took 256-277 ms through editor mount in FountainJS and 58-68 ms
in Tiptap 2.27.3. Applying the native Yjs snapshot alone took 151-162 ms
versus 22-26 ms. Receiving a remote character took 2.60-2.95 ms versus
1.10 ms. These timings exclude network, checkpoint verification and paint.
All receivers matched the expected final document and state vector.
[Matched results and reproduction](../artifacts/remote-typing-comparison-20261118/replay/README.md#matched-mounted-opening-on-58945482).

On `6a943a22`, opening a 5,000-paragraph collaborative room through
mount took 271–317 ms in FountainJS and 65–72 ms in Tiptap 2.27.3 across
two Chromium run orders. Applying the snapshot alone took 151–176 ms
versus 26 ms. Editor construction and mounting also remain slower.
The [matched comparison](../artifacts/remote-typing-comparison-20261118/replay/README.md#matched-mounted-opening-on-6a943a22)
includes both native snapshots, the received edits and verification commands.

On `f55b9d9e`, reopening the same saved 5,000-paragraph rooms used for
`b4e10577` took 269-284 ms in FountainJS and 67-73 ms in Tiptap 2.27.3
across two Chromium run orders. In FountainJS, applying the initial Yjs
update took 151-154 ms, model setup 72-80 ms and mounting 42-44 ms.
Single remote character updates took 2.4-2.5 ms versus 1.2-1.3 ms.
These synchronous medians exclude network and paint. The startup gap remains open.
[Paired results, archived inputs and reproduction](../artifacts/remote-typing-comparison-20261118/replay/README.md#matched-mounted-opening-on-f55b9d9e).

On `188e55b3`, fresh 5,000-paragraph rooms opened in 261-314 ms in
FountainJS and 65-72 ms in Tiptap 2.27.3 across both Chromium run orders.
Applying Fountain's initial Yjs update alone took 151-174 ms. The two
formats held 90,010 and 15,000 records respectively. Large-room opening
remains a performance gap. [Reproducible inputs and results](../artifacts/remote-typing-comparison-20261118/replay/README.md#matched-mounted-opening-on-188e55b3).

New 5,000-paragraph rooms now need 90,010 Yjs records, down from
100,009 after sharing the initial placement token. In a fresh Chromium
comparison, median opening took 237.4 ms for FountainJS and 58.1 ms for
Tiptap 2.27.3. The gap remains substantial. [Snapshot sizes, timing boundaries
and mixed-version checks](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#one-placement-token-for-the-initial-tree).

An earlier 2026-12-12 matched replay measured 286.1 ms to open 5,000 paragraphs
in FountainJS and 60.5 ms in Tiptap 2.27.3. The retained reader now skips
cycle resolution when it proves the entire tree is connected without
deletions. Mounted model construction measured 99.1 ms versus 113.0 ms
on the same inputs before the change. Seed application still dominates
opening time, and these measurements do not establish a typing-speed gap.
[Opening samples and build identities](../artifacts/remote-typing-comparison-20261118/replay/README.md#opening-a-fully-connected-retained-tree).

The earlier Chromium replay on `f3a45fe6` measured 254–266 ms to open the
same 5,000-paragraph room in FountainJS and about 52 ms in Tiptap 2.27.3.
Both runs used the same captured inputs in opposite editor orders. Applying
FountainJS's native Yjs seed accounted for about half of its opening time.
This remains an open performance gap for the measured workload. [Matched
opening results](../artifacts/remote-typing-comparison-20261118/replay/README.md#matched-browser-comparison-on-f3a45fe6).

A 5,000-paragraph room with 250 retained splits now checks its split pool once
per read. The same saved update opened from bytes in 362–363 ms, down from
426–431 ms in paired Node runs. Both builds produced the exact same document
and state vector. The plain-room control had mixed total opening timings.
[Split-history measurements](../artifacts/remote-typing-comparison-20261118/replay/README.md#opening-a-room-with-split-history).

Fresh retained rooms now append sibling references together. A 5,000-paragraph
room stores 4,999 fewer Yjs records and 49,447 fewer uncompressed bytes.
Both builds reopened each other's checkpoint and verified the full document.
[Saved-room results](../artifacts/remote-typing-comparison-20261118/replay/README.md#writing-sibling-references-together-when-seeding-a-room).

Direct reads of compact saved text streams reduced isolated model creation
from 201 to 187 ms in a 5,000-paragraph room. Full checkpoint timings varied
by run order. The same build passed mounted opening and continued editing in
all three desktop browser engines. [Saved-text results](../artifacts/remote-typing-comparison-20261118/replay/README.md#reading-compact-text-streams-when-opening-a-saved-room).

The saved-room validator now checks each field once. Isolated validation went
from 26 to 16 ms on the same 5,000-paragraph room. Full admission timings
overlapped. Chromium, Firefox and WebKit verified checkpoint admission,
editing, peer sync and history. [Admission results](../artifacts/remote-typing-comparison-20261118/replay/README.md#validating-saved-checkpoint-fields-in-one-pass).

Batch placement in an open retained room reduced the median local transaction
for a 500-paragraph paste from 1,694 to 150 ms. Both FountainJS builds applied
each other's updates and preserved a peer edit through author undo and redo.
The public collaboration demo also passed a 30-paragraph paste in the three
desktop browser engines. [Paste comparison and browser scope](../artifacts/remote-typing-comparison-20261118/replay/README.md#inserting-sibling-blocks-into-an-open-room).

Two paired headless replays of a 500-paragraph paste in a 5,000-paragraph
room measured 10–11% lower median receive time by reusing validated text from
untouched streams. Both builds matched the writer's document, state vector
and mapped receiver selection. [Receive benchmark](../artifacts/remote-typing-comparison-20261118/replay/README.md#applying-a-large-paste-on-the-receiver).

Remote updates now retain the positions of unique, unchanged blocks between
separate edits. Chromium, Firefox and WebKit verified that a pending image
replacement completes on the original image after a peer inserts two blocks
around it offline and syncs them together. The retained adapter still refuses
a replacement when the peer actually deleted its target. The existing large
paste replay recorded similar receive times after this mapping fix.
[Mapped update evidence](../artifacts/remote-typing-comparison-20261118/replay/README.md#preserving-blocks-between-offline-edits).

Applying shared widget values now keeps unaffected blocks intact. Chromium,
Firefox and WebKit verified that a pending image replacement completes after
an offline peer edits the surrounding blocks and a review widget in the same
sync. In paired Node runs on a 5,000-paragraph room, median application time
for a widget update fell from 84.6–98.7 ms to 56.0–60.9 ms. Full checkpoint
opening results were mixed.
[Structured room evidence](../artifacts/remote-typing-comparison-20261118/replay/README.md#applying-a-structured-widget-update).

A newly joined author's first character with a fresh style definition now
uses the incremental receive path. Its headless median fell from 91.7 to
4.8 ms on 5,000 plain paragraphs. [First-author benchmark](../artifacts/remote-typing-comparison-20261118/replay/README.md#receiving-the-first-edit-from-a-newly-joined-author).

Native mode retention (2026-11-17): the real GitLab integration keeps the same
owned model/history across unchanged source mode, with hidden view/listener/menu
cleanup and context/host-option revalidation. The recorded matched pair passes
all 64 requirements: 52 parity/12 improvement/zero regression or shared failures.
This closes the earlier nonempty rich-return failure in these two workflows,
without relaxing backend access. 1,573 integration tests / 61 files, strict types,
429 upstream cases, nine recorded bridge journeys and 32-file source rollback
pass. Larger/native-browser/mobile/modal matrices and full release proof remain
open. Capability counts, public APIs, budgets, version and publication are unchanged.
[Mode-retention evidence](../integrations/gitlab/COMPATIBILITY_MODE_RETENTION_RESULTS.md).

Guarded native index refresh (2026-11-17): preserve complete normalization and
factory checks, then reuse proven unchanged binding/position indexes. Reversed
5,000-paragraph/twelve-cycle runs improve eleven-character burst medians by 8–9%;
split/wrap medians are 9–28 ms slower and the 100-paragraph probe is slightly
slower. This is a measured tradeoff, not universal performance parity. 1,036
affected tests, 33 recorded desktop journeys and unchanged package/size/performance/
retention gates pass. Full normalization and overall collaboration acceptance
remain open; no capability status changes.
[Measured scope](YJS_ENDURANCE_DIAGNOSTIC.md#guarded-native-binding-index-refresh--2026-11-17).

Stable-ID index repair (2026-11-17): collision groups no longer repeatedly copy
their growing arrays. At 10,000 colliding IDs, installed-package construction
medians improve from 126–130 ms to 6.5–7.2 ms in reversed run orders. This is index
construction, not paste-to-paint or overall collaborative typing. Complete frozen
collision groups and later snapshots are covered; 1,034 focused model/Yjs tests,
22 recorded desktop journeys, types, package/API, headless and unchanged bundle
limits pass. The installed 5,000-paragraph endurance diagnostic passes; expensive
full-document normalization remains open. Capability counts/statuses are unchanged.
[Repair evidence](NODE_IDS.md#collision-group-construction-repair--2026-11-17).

Revoked-save repair (2026-11-17): the actual non-admin workflow now keeps the
pending draft and shows a clear failure when returned update authority is false;
restored access, reload, Save and reopen retain exact source. A false conflict
exposed by the retained form is also repaired. The fresh matched pair verifies
24 parity/seven improvement checks, with a separate passing feedback gate and
native-only genuine-conflict controls. 1,531 integration tests / 60 files, strict
types and 187 upstream component tests pass. Older red/partial results remain
retained. Broader roles, offline/racing cases and full application acceptance
remain open.
[Repair evidence](../integrations/gitlab/COMPATIBILITY_ACCESS_REPAIR_RESULTS.md).

Matched non-author access audit (2026-11-17): Guest description access and
anonymous private-record refusal pass. A real Developer-to-Guest downgrade while
editing exposes shared draft loss: UI Save closes without an error, persisted
source stays unchanged, and restoring access/reloading does not recover the draft.
The pair records 24 parity and seven correlated shared-failure checks / 31;
**feature acceptance remains red**. 1,510 integration tests / 58 files and strict
types pass. The next repair belongs at the host Save acknowledgement/draft-clearing
boundary. No production repair or capability promotion is claimed.
[Access findings](../integrations/gitlab/COMPATIBILITY_ACCESS_RESULTS.md).

Matched competing-edit audit (2026-11-17): two independent browser sessions
using the same root account verify 37 parity checks for local-draft retention,
actual conflict/current-version disclosure, explicit discard/overwrite and normal
fresh-session Save/reopen. 1,504 integration tests / 58 files and strict types pass.
No production repair was needed. This is UI conflict
recovery, not CRDT/atomic locking or a multi-role/offline/racing-submit matrix.
[Conflict evidence](../integrations/gitlab/COMPATIBILITY_CONFLICT_RESULTS.md).

Quoted/container child conversion (2026-11-17): four actual workflows verify
63 parity and 41 improvement checks / 104 correlated requirements, with zero
regressions or incomplete outcomes. Child titles/source, code indentation and
remaining parent quote/list ownership survive creation, Save and reopen. Two
nesting improvements predate this repair. 1,500 integration tests / 58 files,
strict types, 26 upstream tests and lint pass. A separate native visual follow-up
shows all four complete code prefills; it adds no matched score. Tabbed/custom
prefixes, other roles/platforms and broader application acceptance remain open.
[Container evidence](../integrations/gitlab/COMPATIBILITY_TASK_CONTAINER_RESULTS.md).

Matched child-conversion repair (2026-11-17): plain/scoped/ordered/nested real
workflows verify 66 parity and 14 improvement checks, with zero regressions or
incomplete outcomes. Code indentation and ordered child titles survive conversion;
the native extra paragraph is repaired without dropping authored blanks or table/
list exits. Reopened parents can be edited, saved and reloaded. 1,485 integration
cases / 58 files, strict types, 26 upstream helper tests and lint pass. Premature
loading snapshots are excluded. Quoted/custom-prefix fidelity, other roles and
broader application/UI acceptance remain open.
[Repair evidence](../integrations/gitlab/COMPATIBILITY_TASK_CONVERSION_REPAIR_RESULTS.md).

Matched child-task conversion audit (2026-11-17): actual parent/child records,
remaining checklist items, marks and links survive, but both implementations lose
Python indentation in GitLab's shared extraction helper. Across two profiles:
25 parity, one strict UI-structure regression (a native empty paragraph requiring
caret-provenance qualification), and six correlated shared-limitation checks.
**Acceptance remains red.** 1,462 integration cases / 57 files and strict types
pass; neither production behavior nor requirements were changed to pass the audit.
[Conversion findings](../integrations/gitlab/COMPATIBILITY_TASK_CONVERSION_RESULTS.md).

Matched reader-menu follow-up (2026-11-17): plain/scoped documents verify 54
parity checks for disable, rich-edit retention, restore and deletion of the nested
item among duplicate labels. Authored strike remains distinct from generated
inactive styling; exact menu source deltas and persisted task totals pass. Earlier
heading/prose observer mistakes are retained and contribute no improvement claim.
1,452 integration cases / 57 files and strict types pass. Other roles, parent/child
operations and broader platform/layout acceptance remain open.
[Reader-menu evidence](../integrations/gitlab/COMPATIBILITY_TASK_MENU_RESULTS.md).

Matched task recovery follow-up (2026-11-17): real populated leaf-item deletion,
two-step undo/redo, reopened editor checkboxes and reader checkbox persistence
pass. Two command-intent profiles yield 48 parity/eight improvement checks; the
improvements concern one literal-container boundary, with an actual root-command
positive control. 1,437 integration tests / 56 files and strict types pass. Terminal
startup failures are retained separately; the runner now detects confirmed exits
promptly without changing backend requirements. Wider role/platform/application
coverage remains open. [Recovery evidence](../integrations/gitlab/COMPATIBILITY_TASK_RECOVERY_RESULTS.md).

Matched task follow-up (2026-11-17): the actual original/Fountain lifecycle
verifies 22 parity and four improvement checks across 26 invariants. The improved
checks concern one empty-task Enter/list-exit behavior. A native conversion error
blocking Save after list exit is repaired with an explicit GitLab direction
container; real Save/reopen and backend task counts pass. Earlier collector,
expectation and startup failures remain retained separately. 1,426 integration
tests / 55 files and strict types pass. Wider task/platform/application acceptance
remains open. [Task evidence](../integrations/gitlab/COMPATIBILITY_TASK_RESULTS.md).

Matched table follow-up (2026-11-17): two forward/backward real GitLab cell-grid
workflows verify 42 parity checks. Initial semantic success missed a visible
third-column selection-paint regression; it is repaired with CSS and fresh
matched evidence. The unchanged pixel regression passes Chromium, Firefox and
WebKit. Full local check passes all 6,861 tests / 400 files and existing package,
runtime, conformance, size/performance and type gates. No budget increase or
broad superiority claim. Wider tables/platforms and full product acceptance
remain open. [Table evidence](../integrations/gitlab/COMPATIBILITY_GRID_RESULTS.md).

Matched cross-paragraph follow-up (2026-11-17): four caret-ready keyboard/mouse
forward/backward workflows verify 188 parity and 16 improvement outcomes across
204 checks. The improved checks concern one plain-text boundary-loss issue in
the pinned original GitLab editor. A reproduced native link popup blocking Save
is repaired and checked through normal Save/reopen. Earlier inadequate profiles
and the timing anomaly remain retained. 1404 integration cases / 54 files,
40 comparison-policy tests and strict types pass. Wider selections/platforms,
rapid input and full product acceptance remain open. The earlier blank-frame
assessment was a review error: unchanged PNG pixels confirm rendered content.
Selected visual checks are complete; no paint improvement is claimed.
[Cross-paragraph evidence](../integrations/gitlab/COMPATIBILITY_CROSSBLOCK_RESULTS.md).

Matched directed-selection follow-up (2026-11-17): four keyboard/pointer
forward/backward workflows verify 188 parity checks for rich partial copy/cut,
external/internal paste, history and save/reopen. Document readiness is required;
empty caret formatting is distinguished from marked content. Earlier unpaced
failures and premature snapshots remain retained and unapproved as wins. 1393
integration tests / 54 files and strict types pass. Rapid input, cross-block/Unicode
and wider platform behavior remain open. [Selection evidence](../integrations/gitlab/COMPATIBILITY_PARTIAL_RESULTS.md).

Matched clipboard follow-up (2026-11-17): one actual original/Fountain rich
workflow verifies 84 parity outcomes across internal/external transfer, paste
history, cut/paste and save/reopen, including actual caret/clipboard readiness.
No superiority claim is made. Earlier inadequate screenshots and an intermittent
baseline append anomaly are retained; the latter remains open for stress/selection
investigation. 1387 integration tests / 54 files and strict types pass.
[Clipboard evidence and limits](../integrations/gitlab/COMPATIBILITY_CLIPBOARD_RESULTS.md).

Matched posted-review follow-up (2026-11-17): actual original/Fountain editing
verifies 21 parity outcomes across posted source changes, range expansion,
undo/redo, exact save/reopen and a real apply commit. No regressions or additional
improvement claim in this case. 1383 integration tests / 54 files and strict types
pass. Shared Applied-history retention and wider range/role/browser/persistence
requirements remain open. [Review evidence and reproduction](../integrations/gitlab/COMPATIBILITY_REVIEW_RESULTS.md).

Matched deletion follow-up (2026-11-16): two additional real original/Fountain
workflows verify 26 parity and four improvement outcomes across 30 checks, with
zero regression. Native explicit deletion explanations, whitespace-intent gating
and newline retention on rich reopen are now compared against the actual original
UI. Stock whitespace deletion and the prior Applied-history failure remain open
requirements; this is not overall product acceptance. 1381 integration tests /
54 files and strict types pass. [Deletion results and reproduction](../integrations/gitlab/COMPATIBILITY_DELETION_RESULTS.md).

First paired GitLab compatibility run completed (2026-11-16): matching stock
backend/browser/fixtures/instruments verify 20 parity, 12 improvement, zero
regression and four shared-limitation outcomes across 36 checks in four scenarios.
The improvements concern rapid source handoff and lossy diff-source prefill;
multiple checks exercise the same underlying issues. Both actual editors lose
Applied history on prose-only note editing, so absolute feature acceptance remains
false. 1377 scoped integration tests / 54 files and strict types pass. The previous
555 upstream tests remain the unchanged runtime baseline. No global parity,
latest-Tiptap, browser/mobile or release promotion is claimed.
[Matched results and reproduction](../integrations/gitlab/COMPATIBILITY_RESULTS.md).
[Wider suite plan](../integrations/gitlab/COMPATIBILITY_SUITE_PLAN.md).

Deletion-effect and posted-review follow-up (2026-11-16): actual application
proved that stock GitLab treats nonempty whitespace-only suggestion source as
deletion. Fountain now labels deletion blocks, uses an explicit Apply deletion
action, and requires intent confirmation for nonempty whitespace source in the
source dialog. Changing the draft resets confirmation; the command itself also
enforces it. Original source remains exact. The rule matches every Unicode scalar
against the actual pinned embedded Ruby whitespace predicate; zero-width source
and BOM are not blindly classified with JavaScript trim().

Three real native posted-note workflows verify replacement, empty deletion and
explicitly confirmed whitespace deletion, caption updates, one-step undo/redo,
exact save/reopen/application and unchanged source commits during prose-only
comment edits. Cold restart retains source, comments and commits. 1364 scoped
integration tests / 53 files, strict types and 555 selected upstream tests / 23
suites pass (one inherited skip); frontend build, 19 ordered test patches and
28-file guarded source rollback/reinstall pass.

Overall review acceptance deliberately remains FAILED: prose-only edits clear
GitLab's persisted Applied metadata. A direct stock REST control reproduces the
record replacement without Fountain editing. Its computed eligibility can also
change after restart and is recorded separately from persisted fields. The original
intended-blank-line application failure is retained; the new UI makes its deletion
effect explicit and does not claim meaningful blank-line application support.
No public API/capacity limit/version/publication or overall parity row changes.
At that earlier checkpoint, paired UI classifications were still pending; the
subsequent matched results supersede that status for their scoped workflows.

[Deletion-effect evidence](../artifacts/suggestion-effects-integration-20261116.json).

Previous raw-source integrity follow-up (2026-11-16): native suggestion insertion now fetches
and validates raw repository lines before prefilling. Six real Rapid Diffs
contexts include literal backslash-n, genuine U+E000, their mixture, invisible
characters/trailing spaces, a blank line and an actual two-line drag selection.
The displayed transport collision is verified; Fountain preserves raw characters
rather than reversing or stripping the marker. The existing asynchronous queue
owns the captured comment target, maps unrelated edits, refuses overlap, cancels
on replacement/disposal, and blocks duplicate insertion and old-source handoff.

The actual selected-multiline UI journey inserts both distinct source values,
edits source/range, undoes/redoes, posts exact Markdown and applies a real GitLab
commit. Repository APIs verify the intended file and untouched remaining lines;
cold restart retains the note, source commit and visible Applied state. Physical
review covers the source/range modal, native draft and posted/restarted readers.
1351 integration tests / 52 files, strict TypeScript, 552 selected upstream tests /
23 suites (one inherited skip), frontend build, 19 ordered source patches and
28-file guarded source rollback/reinstall pass. No public API, capacity limit,
package version, publication or overall parity row changes. Actual context-line/
legacy variants, posted/applied-note editing, deletion/blank UI, review batches,
roles/concurrency and broader native browser/mobile/hosted acceptance remain open.
The previously retained resolved-gutter issue remains open.

[Source-integrity evidence](../artifacts/suggestion-transport-integration-20261116.json).

Earlier native GitLab suggestion checkpoint (2026-11-16): the explicit native
candidate now inserts proposals from real diff context and exposes source/range
controls in its existing code menu. Applying source and range is one undoable
transaction. The real UI posts exact Markdown, GitLab applies it through its
normal action, and repository APIs verify the resulting file, new commit and
source-branch head. A cold container restart retains the note, file/commit and
visible Applied state in the MR overview reader.

Physical review caught and fixed unreadable replacement text under GitLab's
inline-code CSS and an unwanted empty paragraph on insertion. Ctrl+Enter exits
code without submitting the host form. Ten real contextual previews already fit
the source-aware codec. Read-only Git objects explain the different preview head
as a merge-result commit; the host's actual revision metadata is retained.

1323 GitLab integration cases / 51 files, TypeScript and 546 selected upstream
cases / 23 suites pass (one inherited skip). Nineteen test patches reconstruct
the tested source; guarded 28-file source rollback/reinstall passes. [Native suggestion evidence](../artifacts/suggestion-native-integration-20261116.json).

This verifies a single live authoring/application/restart workflow, not full
GitLab or overall parity. Posted/applied-note editing, multiline/transport edge
cases, review batches, roles/concurrency and broader native browser/mobile
acceptance remain open. The resolved Rapid Diffs gutter did not reopen in the
probe; MR overview Applied display works and that gutter issue remains recorded.
That immediate raw-source transport finding is resolved by the follow-up above;
the earlier evidence remains a historical single-anchor checkpoint.
Default guard callers still refuse active configuration; the known native
component explicitly opts into its adapter. Public API/size/performance limits,
package version and publication are unchanged. Hosted CI/full-root release checks
were not claimed for this checkpoint.

Previous live GitLab suggestion context check (2026-11-16): the default Rapid
Diffs UI supplies extra file/commit preview metadata. Three actual form contexts
(Unicode zero-width character, empty line, trailing spaces) match the raw
repository response. The service now validates/freezes that known metadata and
rejects pending edits if the revision context changes. The production host guard
remains closed; the captured real forms visibly show its error state.

1307 GitLab integration cases / 50 files and TypeScript pass for this checkpoint.
This is not MR posting/application acceptance or a new full-root/hosted CI result.
The capture records differing MR-reported and preview SHA values separately;
their revision relationship still needs verification. Multiline/transport edge
cases, expanded preview rendering, production controls, posting/applying/batching
and native frontend/upstream/restart acceptance remain open. [Live context evidence](../artifacts/suggestion-context-integration-20261116.json).

Previous suggestion-editing service checkpoint (2026-11-16): the native content
service now owns proposal insertion and captured source/range edit sessions.
Sessions follow unrelated edits but refuse an edited/removed/replaced target,
changed host context, revoked permission and late or superseded raw-file loads.
Range expansion checks the selected original lines and rechecks the exact file
snapshot, including line endings, before committing. Changing a range keeps the
author's replacement source intact. Conversion/filter refusals roll back content
and history. Disposal cancels the owned session and request.

A recorded browser journey found no prose paragraph after a suggestion-only
document. Ctrl/Cmd+Enter now leaves GitLab code through the existing parent-aware
gap command; ordinary Enter stays literal source. Root, quote and list cases
retain their source and structure, with exit and later typing separately undoable.

All 1290 GitLab integration unit cases / 50 files pass, including 43 new service
cases; TypeScript passes. Two recorded Chromium/Firefox journeys exercise source,
range, undo, insertion, permission refusal and keyboard exit. Screenshots and
sampled video frames were inspected. [Suggestion-editing evidence](../artifacts/suggestion-editing-integration-20261116.json).

This is local service/control evidence using captured GitLab previews and a
fixed raw-file fixture. The actual native host still rejects active suggestions.
Live inline context capture, production controls, MR posting/applying/batching
and the new candidate's native runtime/frontend/upstream/restart acceptance remain
open. No public API/size/performance limit changes, version bump or publication.
The earlier full-root-suite results below belong to their own checkpoints.

Previous suggestion-node checkpoint (2026-11-16): source and range metadata now
live in editable typed nodes. JSON/HTML clipboard and canonical Markdown retain
empty/blank-only replacements and nested quote/list structure. A host-owned block
serializer hook reuses the native container writer. Physical tests exposed and
fixed custom-code HTML flattening, leading-LF loss, stale code-region focus and
an automatic caret becoming an authored blank after raw JSON persistence. JSON
export now has an explicit option to omit only that proven view repair.

All 6695 unit cases / 395 files pass. Six recorded Chromium/Firefox
journeys use native typing, Enter/Tab, external-text and same-editor clipboard,
and local JSON save/reopen. Types, API/package, Node/Worker/headless, existing
size/performance limits and the Markdown conformance gate pass. Screenshots and
sampled frames were inspected. [Suggestion-node evidence](../artifacts/suggestion-node-integration-20261116.json).

Active inline suggestion context remains guarded. Insertion/range controls,
actual MR posting/applying and batching, and this candidate's native runtime/
frontend/upstream/restart acceptance remain open. The last installed GitLab
runtime is still the separately verified task-state checkpoint. No publication,
version increase or overall parity-row promotion.

Previous GitLab task-state checkpoint (2026-11-16): pending, completed and
not-applicable tasks now remain distinct through author controls, Markdown,
HTML and clipboard. Native buttons support Enter/Space; checking an N/A task
completes it, and splitting creates a pending task. Concurrent peer typing and
author undo/redo retain state and text in both tested update orders.

All 6645 unit cases / 391 files pass, alongside framework types,
540 selected upstream cases (one inherited skip), package/API/Node/Worker and
headless checks. The recorded real GitLab profile passes 20 checks,
including N/A keyboard changes, actual external-text and same-editor clipboard,
six MR/wiki rich/source cycles and Save/reopen/restart. Screenshot review caught
and repaired displaced numbered text; geometry and 24px control targets are now
asserted. Source patch reconstruction and rollback pass. [Task-state evidence](../artifacts/task-states-integration-20261116.json).

The third state belongs to the explicit GitLab schema; the default public task
schema remains boolean-only. Generic third-state Markdown ingestion, native DOCX
checkbox retention, inline review/suggestions and broader product acceptance
remain open. Limits, package version and publication are unchanged.

Previous mixed-list checkpoint (2026-11-16): ordinary bullets and checkboxes now
share one list, including numbered tasks. Markdown, browser/server HTML and
clipboard retain item kinds and state; indent/lift, split/join and selected-item
conversion preserve neighbouring content and concurrent peer typing.

All 6,623 unit cases / 388 files pass. Recorded Chromium and Firefox clipboard
journeys pass; the actual GitLab MR/wiki profile passes 20 checks, including six
rich/source cycles, Save/reopen and application restart. Screenshots and sampled
recording frames were reviewed. The 18-patch reconstruction and 28-file source
rollback pass. [Mixed-list evidence](../artifacts/mixed-lists-integration-20261116.json).

Inapplicable `[~]` tasks still refuse editing with exact source retained; inline
review/suggestions and broader product acceptance remain open. DOCX reports lost
checkbox state explicitly; native task fidelity is still unfinished. CSS grows
336 bytes with a measured 320-byte ceiling increase; JavaScript and performance
limits remain unchanged. No package version, publication or parity-row promotion.

Previous task conversion checkpoint (2026-11-16): GitLab-generated checkbox spaces
and newlines before nested blocks no longer become authored text on export. The
adapter consults source positions to retain intentional newline entities and
preserves additional spaces, tabs, NBSP and escaped entity text. Seventeen actual
renderer samples cover these distinctions. All 1,167 GitLab unit cases / 43 files,
540 selected upstream cases (one inherited skip), types and frontend build pass.
The recorded application profile passes 20 checks, including checkbox undo/redo
and six rich/source cycles across MR/wiki editors with unrelated prose edits.
Task lines stay unchanged through Save/reopen/restart. The 18-patch reconstruction
and 28-file source rollback pass. [Task conversion evidence](../artifacts/task-whitespace-integration-20261116.json).

This resolves the spacing drift observed in the preceding discussion checkpoint.
Mixed task/bullet lists, inapplicable tasks, inline review/suggestions and broader
role/reconnect/mobile/product acceptance remain open. Public engine/API/package
and acceptance limits are unchanged; no publication or parity-row promotion.

Previous discussion checkpoint (2026-11-16): general MR threads now have recorded
real-service coverage for creation, immediate rich editing, replies and whole-thread
resolution, with exact saved bodies and state checked after reopen and restart.
GitLab's NoteForm supplies null suggestion metadata even for ordinary edits/replies;
the native adapter now accepts those inactive fields while still refusing active
or unknown suggestion configurations. The profile passes 19 service checks;
42 focused root cases, 540 selected upstream cases (one inherited skip), types,
frontend build, 18-patch reconstruction and 28-file source rollback pass.
Engine/API/limits are unchanged. [Discussion evidence](../artifacts/review-integration-20261116.json).

Inline suggestions, review batching, roles/concurrency and full product acceptance
remain open. The recorded MR/wiki cycles also expose growing encoded task-leading
spaces; investigate that conversion drift separately from saved-body persistence.
No publication or parity-row promotion is implied.

Previous workflow checkpoint (2026-11-16): existing merge-request descriptions
and wiki pages now have recorded real-service coverage for rich/source switching,
immediate rich-mode saving, reopening and an actual application restart. The
wiki journey includes its commit-message dialog. Saved Markdown remains exact
across restart; reader checks retain tables, math, decoded images and bold edits.
Direct editor entry exposed missing KaTeX styles; the editor now loads its own
stylesheet instead of depending on a prior reader visit. The profile passes
16 checks and 540 selected upstream tests (one inherited skip); frontend build,
18-patch reconstruction and 28-file source rollback pass. Engine/API/limits are
unchanged. [Workflow evidence](../artifacts/workflows-integration-20261116.json).

Records are seeded through real authenticated APIs; this does not prove UI
creation, MR inline review/suggestions, wiki history/templates, multiple roles,
concurrency or full product acceptance. Those remain open. No publication or
parity-row promotion is implied.

Previous UI checkpoint (2026-11-16): the contextual Note button now stays with
Document tools. Note actions use full-width rows, with removal below a divider;
mobile controls dock without horizontal overflow. The actual GitLab audit passes
29 checks through Save/reopen/restart, keyboard cancellation/focus at 1440/1100/
360px, and nine scoped accessibility scans. Reviewed screenshots and sampled
recording frames confirm the layout. Selected upstream tests pass 540 cases
(one inherited skip), the frontend builds, and 18-patch/28-file source rollback
passes. The engine/API/package are unchanged; this is not full product acceptance
or publication. [Control-layout evidence](../artifacts/note-controls-integration-20261116.json).

Previous engine checkpoint (2026-11-16): successful same-editor cuts now reuse unchanged
owned footnotes on the first paste. Ordinary/repeated copies stay independent;
changed dependency graphs retain both versions. Destination selections cannot
silently remove owned definitions, and cut/paste undo separately. GitLab keeps
the original labels for reused notes.

Validation: 6,572 root cases / 384 files with two workers; recorded Chromium and
Firefox whole-line cut/paste/undo/redo; 28 actual GitLab checks through
Save/reopen/restart with four definitions, six references and their backlinks;
six scoped accessibility scans and no browser errors. Framework types,
package/Node/workerd, the 144-module headless boundary, unchanged size/runtime
limits, 18-patch reconstruction and 28-file source rollback pass. The API adds
optional move/preparation context and remains at 452 declaration files.
No version, publication or parity-row promotion changes.

Open: physical Safari and installed WebKit clipboard transport, broader
selection/role/collaboration matrices and complete GitLab product acceptance.
The separate Footnote actions row is resolved by the control-layout checkpoint above.
[Cut/move evidence](../artifacts/footnote-cut-integration-20261116.json).

### Previous cell-clipboard checkpoint — 2026-11-15

The latest bounded delivery covers rich cell-grid clipboard ownership and
placement, including merged spans, growth, custom cell/widget data, atomic
history and deferred-HTML/TSV fallback. A recorded 20-check actual GitLab profile
retains three tables and three linked notes through Save/reopen/restart.
Toolbar control groups, media actions, keyboard access and mobile cancellation
are checked at three widths; six automated accessibility scans pass after
repairing footnote role hosts. Root tests pass 6,553 cases with two workers;
540 selected upstream cases pass with one inherited skip. A default-parallel
SQLite timeout remains recorded. Cut/move identity reuse, physical Safari,
WebKit OS clipboard transport and full host acceptance remain open; no parity
row is promoted. [Evidence](../artifacts/gitlab-table-clipboard-integration-20261115.json).

The preceding bounded clipboard delivery preserves footnote dependency graphs,
renames colliding identities/source labels and keeps paste atomic. Live GitLab
testing also found and fixed a host reader handler overwriting Fountain's copy
formats. Four definitions, six references, shared bodies and bold marks agree
through Save/reopen/restart and all reader/backlink clicks. Root tests pass
6,526 cases; 540 selected upstream cases pass with one inherited skip; the
recorded service profile passes 27 checks. Chromium/Firefox OS copy/paste,
framework types, package/Node/workerd, size and unchanged runtime gates pass.
Installed WebKit OS-format failures remain recorded, alongside cell-grid and
cut/move identity matrices and broader product acceptance. No parity row is
promoted. [Evidence](../artifacts/gitlab-footnote-clipboard-integration-20261115.json).

Previous source/typing checkpoint:

The private GitLab footnote round-trip corpus now has 53 accepted input/edit
combinations that retain the full native graph through two actual-host export/
reopen cycles, plus 12 explicit source-retaining refusals. The capture records
208 authenticated renderer responses. Note-body, empty/shared/unused-note,
Unicode, literal-marker, frontmatter, table, link and math cases are included;
this does not certify the full grammar or every edit/context combination.

The audit found automatic prose being offered after an endnote section even
though GitLab renders notes last. The private adapter now suppresses only that
automatic root repair when the terminal note body is editable. Authored content
and the shared engine's normal repairs remain. The recorded UI profile passes
26 checks through Enter/typing, Save, reopen and restart, with six scoped
accessibility scans and no browser errors. Models pass 1,133 tests in 41 suites;
536 selected upstream tests pass with one inherited skip. Types, frontend,
18-patch reconstruction and 28-file source rollback pass. Broader source,
clipboard, authored placement, workflow/role/browser and deployment matrices
remain open. No capability row or public release claim is promoted.
[Current evidence](../artifacts/gitlab-footnote-roundtrip-integration-20261115.json).

Previous label and reader-navigation checkpoint:

The private GitLab issue editor adds verified label renaming with stable native
identities, shared-reference updates, atomic history, collision refusal and
retained failure drafts. Actual host renderings before and after a rename must
agree on the rest of the document. Unused labels have their own wrapping line;
long labels no longer overlap the body at desktop or 360px.

The stronger reader test found an original GitLab repeated-reference defect.
A separate pinned server overlay repairs forward/backlink destinations and is
reported explicitly, rather than presented as a stock-backend result. Refreshing
only the previously broken test issue's derived HTML repairs its cached reader
without editing source or record metadata. Production cache rollout is still
required. The recorded browser profile passes 25 checks through save/reopen/
restart; six scoped accessibility scans and browser-error checks pass. Models
pass 1,057 cases in 39 suites, selected upstream tests pass 536 with one inherited
skip, and the backend has 24 Ruby contracts plus 45 real Rails renderings.
Types, frontend build, source rollback and patch reconstruction pass. This is
still partial GitLab integration: full canonical/clipboard/workflow/role/browser
matrices, large-document validation costs and compiled rollback remain open.
No capability row or public release claim is promoted.
[Current evidence](../artifacts/gitlab-footnote-renaming-integration-20261115.json).

Earlier authoring checkpoint:

Verified native footnote import/export and basic issue authoring are now wired
into the private GitLab integration. A recorded 19-check real-service journey
covers insertion, direct body editing, shared reuse, reference/whole-note removal,
history, keyboard access, mobile draft layout, source/rich switching, Save,
reopen and restart. Four scoped accessibility checks pass. Current toolbar
screenshots and bounds keep media, attachment and paste controls on one desktop
row, with destructive media actions separated below the common actions.

The review caught two real defects: End at a trailing inline atom could redirect
insertion to another paragraph, and later definitions could export an intervening
automatic caret paragraph. Both have regression evidence; the caret endpoint is
tested with footnotes and math in Chromium, Firefox and WebKit. Current GitLab
models pass 1,005 cases; selected upstream tests pass 536 with one inherited skip.
Types, package/API, existing size limits, frontend and source rollback checks pass.

Untouched source is exact; edited host documents export canonically. Unverified
entity/escape bodies, duplicates, ambiguous raw HTML and BOM/CR cases still retain
source. Rename, full canonical/clipboard/public-Pages/workflow/role/browser
matrices and deployment rollback remain open. No capability row or full GitLab
replacement claim is promoted.
[Evidence](../artifacts/gitlab-footnote-authoring-integration-20261115.json).

The preceding private native-footnote checkpoint mapped the captured host positions to exact
source labels across all 23 renderer fixtures, with 47 source-position cases and
839 total GitLab model cases passing. TypeScript passed. It was an unwired
source-boundary foundation at that stage; the newer scoped implementation above
replaces that status. Unrepresented definitions still require source protection.
[Position evidence](../artifacts/gitlab-footnote-positions-integration-20261114.json).

The open reader-image failure now has request-correlated Rails evidence and a
repeatable diagnostic harness. Twenty-five uncached loads across two application
restarts match successful authentication and HTTP 200, with decoded screenshots
reviewed. Temporary instrumentation was removed and the ordinary stopped
deployment restored. The original authenticated 403 did not reproduce; its exact
cause and repair remain unproven. This does not close a reliability row or enable
a publication claim.
[Diagnostic evidence](../artifacts/gitlab-upload-restart-integration-20261114.json).

The earlier private GitLab footnote audit exposed and blocked an omitted-source loss path.
Twenty-three actual renderer cases and a parent-codec counterexample distinguish
source retention from HTML rendering. Unused definitions could previously vanish
after an unrelated edit; that guard refused the conversion with source kept.
All 792 GitLab model cases, 536 upstream cases (one inherited skip) and the final
13-check service profile passed at that stage. That checkpoint did not enable
native GitLab footnotes or certify the full label grammar. An intermittent post-restart upload-image 403 is
retained as an open finding despite the later passing run. No parity row changes.
[Scoped evidence](../artifacts/gitlab-footnote-source-integration-20261114.json).

Native GitLab reference/argument completion now has a recorded 21-check
real-service journey. Actual labels, issues, users, merge requests and milestones
are accepted through host providers and rendering, then retained through UI
Save, reopen and restart. A declared HTTP failure exercises query retention and
Retry. Desktop and 360px keyboard/ARIA/accessibility checks pass. Retry focus and
the host's delayed responsive-sidebar focus theft are repaired with regressions.
This does not certify all kinds, commands, contexts, roles or browsers. Wiki/emoji
completion, touch-first narrow-screen interaction and full product acceptance
remain open, alongside compiled rollback, hosted CI and the other two products.
Public engine APIs and size limits do not change. No capability row is promoted.
[Scoped autocomplete evidence](../artifacts/gitlab-autocomplete-integration-20261114.json).

The caret visibility finding from suggestion recording review is repaired.
The stronger public-demo journey checks native caret geometry after toolbar
edits, acceptance and history. Eighteen desktop-engine checks pass, including
nested scrollers, long lines and host-focus/background-update probes. The latter
use controlled embedding fixtures, not a new real-service collaboration matrix.
Full mobile/IME and GitLab acceptance remain separate. No parity row is promoted.
The 6,078-case unit set, types/API, headless and package checks pass. A further
twelve browser executions cover both-axis embedding guards and the existing
100,000-block/page-gap fixtures, including six repeated embedding cases.
[Caret repair evidence](../artifacts/caret-visibility-integration-20261114.json).

The preceding foundation made suggestion matching span formatted text leaves. Mention
insertion uses precise replacement maps; slash acceptance removes the whole
formatted query. Three recorded browser journeys passed, with the offscreen
caret finding subsequently resolved above. Authenticated GitLab autocomplete
fixtures establish actual provider shapes; argument/reference UI integration
remains open. No parity row is promoted.
[Foundation evidence and limits](../artifacts/suggestion-ranges-integration-20261114.json).

Quick-action command-name suggestions, insertion and server effect previews now
use the real GitLab endpoint and renderer. An undoable switch keeps a command
literal when requested. The seventeen-check recorded service profile includes
toolbar/keyboard use, a 360px dock, bounded popup/list scrolling, UI save, reopen
and restart. The selected upstream set passes 462 tests in 21 suites with one
original skip, and the full Node set passes 6,059 cases in 364 files. Docked
Alt+F10 focus now follows the same shared surface contract as floating menus.
A native suggestion cancellation repair also prevents stale
transport failures from reopening dismissed or destroyed UI. The private source
installer now owns 27 files; compiled deployment rollback remains separate.
Argument/reference autocomplete, all command/context/role/browser matrices,
remaining host surfaces and full product acceptance are still open. No capability
row is promoted from this workflow.
[Controls evidence and current scope](../artifacts/gitlab-quick-action-controls-integration-20261114.json).

The preceding quick-action source handling and normal submission were verified in the
real GitLab application. The label action changes server state only on Save;
an escaped `/close` stays literal after editing, reopen and restart. Literal
command arguments and following reference links survive conversion. Ambiguous
or renderer-truncated command source is refused with the original retained.
The same journey found a stale conflict flag in GitLab's next edit session and
inaccessible reference-link styling; both are repaired. Sixteen real checks,
136 final focused Node cases and 440 selected upstream cases pass (one original
skip). The 6,023-case broad run preceded the last targeted refinements.
Its insertion/preview gap is superseded by the follow-up above. Argument/reference
autocomplete, remaining host surfaces and full product acceptance remain open.
[Evidence and current scope](../artifacts/gitlab-quick-actions-integration-20261114.json).

The November 13 UI follow-up removes the full-width contextual-trigger break in the
GitLab toolbar, groups attachment/paste controls and gives the media panel a
clear primary/secondary/destructive hierarchy. It adds measured desktop layout
checks to the real-service profile. This does not change a capability row or
the native document model.
[Presentation evidence and scope](../artifacts/gitlab-context-ui-integration-20261113.json).

Fountain's real GitLab integration now mounts native contextual code/media
controls through the original component entry points. Captured ownership,
equal-content replacement conflicts, source-session transfer, keyboard focus,
Escape isolation from the owning GitLab edit form, narrow docking and popup
accessibility are verified. The selected nineteen-suite upstream set is
**439 passed / zero failed / one unchanged upstream skip / 440 total**. All
**5,949 root tests/361 files**, current TypeScript/API, existing size checks and
upstream lint pass. Eight isolated component states have no full-body axe
violations and exercise actual clipboard and audio/video preview playback.
The recorded real-service journey passes **21 checks** through UI save/reopen
and application restart. Source rollback verifies twenty-five files; fourteen
ordered patches reproduce the tested specs/fixtures.

This closes the two outstanding original menu-entry requirements in that test
set. It does not certify the complete GitLab suite or product. Partial-edit
source fidelity, quick actions, suggestions, GLQL, complete snippet/footnote/table
workflows, all product surfaces/roles/browsers, compiled deployment rollback and
hosted CI remain open, as do the other two complete professional products.
No parity row, superiority claim or publication is promoted.
[Current evidence and retained failures](../artifacts/gitlab-context-integration-20261113.json).
The following checkpoints are historical.

## Earlier upload checkpoint — 2026-11-12

Fountain mounts in real GitLab issue/discussion editors. Native picker/image
clipboard uploads now use actual authenticated GitLab storage and rendering APIs,
with queued insertion, cancellation/retry and failed-file save recovery. Whole-batch
capacity refusal is now visible and happens before any of those files upload.
The final real journey passes **18 checks**, including saved asset source, downloaded file
bytes, reader/reopen, anonymous refusal and service restart. It also exposed and
repaired image-paste caret placement and local-history typing-format restoration.
The three upstream suites are **176 passed / 5 failed / 181 total**; the five
remaining failures require alert/link/media/code/reference contextual menus.
The unchanged public engine retains the prior **5,530 root tests/342 files**,
types/API, package/headless/runtime, performance/retention and size passes.
Current private changes pass 38 focused cases and root TypeScript. Nine event-authored native
file-input boundary cases pass across three desktop engines; full GitLab upload
acceptance is Chromium-only. Full product/release acceptance and the other two
professional products remain open. No row or superiority claim is promoted.
Following checkpoints are historical.
[Current native evidence](../artifacts/gitlab-native-upload-capacity-integration-20261112.json).

The full matching GitLab frontend now builds and serves the prepared host patch;
the recorded real rich/source/rich save/restart journey passes on its final run.
Earlier post-restart image failures remain unresolved. A native Fountain service
independently imports the actual GraphQL-discovered GitLab renderer output,
edits and saves through real APIs, reimports and visibly retains the test content.
Full units pass **5,483/339 files**, with 26 focused cases and root types passing.
Fountain's browser component/toolbar is still not deployed. There is no parity-row
promotion or whole-product/superiority claim.
[Native service scope](RELEASES.md#native-gitlab-service-and-rebuilt-host-deployment--2026-11-12).

The original GitLab product now has a recorded real-service baseline at a matched
image/source pin: authenticated rich editing/save/reopen, actual image upload,
anonymous denial and persistence after container restart pass in Linux Chromium.
The original upstream suites pass 160 cases; the prepared release-pin host patch
passes 168 in those same three suites. Full Fountain units remain 5,472/338 files.
Fountain is not deployed into that application's frontend yet. This establishes
the environment and baseline for the full replacement; it is not product parity
or superiority evidence. Capability-row counts are unchanged.
[Product baseline](RELEASES.md#real-gitlab-baseline-and-upstream-source-suites--2026-11-12).

The current GitLab host patch also guards current-document submission through
native forms, the fresh-value facade and the actual legacy asynchronous handler.
It synchronously publishes fields and refuses invalid/changed content or
duplicate pending submissions while retaining safe drafts. All **5,472 unit
tests/338 files**, 35 focused cases and root types pass. The selected Windows
profile passes 33 journeys; all 12 Linux WebKit component journeys pass. Native
navigation initiation is not server acceptance, and arbitrary custom AJAX paths
still need adoption. Upstream Jest suites and real authenticated application
workflows remain unfinished. A separately pinned original GitLab environment is
prepared for those tests. No capability row is promoted.
[Submission scope](RELEASES.md#gitlab-current-document-submission--2026-11-12).

The latest integration checkpoint prepares an actual GitLab host patch to read
current Markdown before a rich editor is removed, retain the document on refused
handoff, and guard restored-mode preferences. Fountain's native Vue surface
implements the matching reader/composition protocol. All **5,452 unit tests in
336 files** and root types pass; current recorded handoff cases pass in every
desktop engine and all nine Linux WebKit component journeys pass. The upstream
Jest additions are parsed but not run, and actual application save/storage/
permissions still need verification. No overall parity claim or row promotion.
[Handoff scope](RELEASES.md#gitlab-rich-to-markdown-handoff--2026-11-12).

The preceding private GitLab integration checkpoint adds native editable math
without changing Fountain's shipped runtime. The complete unit suite passes
**5,437 tests in 335 files**, with 91 focused integration cases and root types
passing. Current recorded math edits/history pass in all three desktop engines;
all six Linux WebKit component journeys pass. Supported source forms and
explicit conversion gaps are documented. The full application and service
workflows remain unfinished; capability-row counts remain unchanged.
[Math scope](RELEASES.md#gitlab-source-backed-math-integration--2026-11-12).

The latest local full `pnpm check` checkpoint passes **5,389 tests in 332 files**, including
external Markdown source binding and native inline-atom End/typing repairs.
Package/API, runtime/headless, format, type, size, performance and retention gates
pass. Native reference edits/delete/undo pass in Chromium, Firefox and WebKit;
the expanded host profile still has one Windows WebKit native-copy failure.
Linux WebKit/Xvfb passes all four host journeys. The private GitLab codec remains
partial, and no full application, authenticated-service or superiority claim is
made. Fresh packed consumers and combined hosted CI remain required; older
archive byte-identity statements below are historical. Capability-row counts
are unchanged by this integration work.
[Current source/caret evidence](RELEASES.md#external-source-capture-gitlab-codec-and-native-atom-caret--2026-11-11).

The subsequent GitLab component recovery work prevents an export error from
interrupting later view updates and prevents ordinary reference clicks from
leaving an editable draft. Conversion errors have no Markdown value; Undo or
explicit reload restores valid output. There are 54 focused passes, root types,
nine Windows and five Linux WebKit native passes. The full 5,393-test unit run
precedes seven added interaction cases; this does not replace the complete
package gate above or certify actual GitLab saving, services or full readiness.
[Recovery scope](RELEASES.md#gitlab-export-error-and-reference-navigation-recovery--2026-11-11).

The earlier full local source-check checkpoint is `1e86e5e0`: all 5,271 source tests in
323 files pass, alongside build, package, type, headless, performance, retention,
format and size gates. Fresh packed ESM/CommonJS consumers and both type
analyses pass outside the repository without browser globals or optional
peers. Publint retains its existing DOCX warning. The candidate remains
`0.5.0-beta.1`, unpublished.

At that earlier checkpoint, library output is byte-identical to `024ff8fe`. The demo
repairs rich image-caption previews and the recorded UI audit entry point.
Eight recorded journeys, three desktop caption checks and three built-site
checks pass. Eight full-resolution states and sampled timelines are reviewed;
current bundled PDFium/Poppler render both exported pages with full headers.
Continuous playback, known DOCX viewer omissions, older-rasterizer differences
and fresh combined hosted CI remain open boundaries. The broad matrix below
predates this demo change.
[Recorded journey evidence](RELEASES.md#recorded-release-journeys--2026-11-11).

The required `recorded-ui` CI job now protects the eight recorded journeys
and six built-site starter/caption checks on an independent runner. Local
CI-mode journeys (eight), production checks (six), policy checks (14), and
root/configuration types pass. Hosted CI is unverified; these executions do
not add capability rows or certify continuous playback or physical devices.

This includes the reproduced virtual-layout lost-click repair: a measurement
frame moved a host button during its press. The guard passes 15 recorded
three-engine release/cancel/blur/open-Shadow-DOM checks and a preceding 33-case
broader regression. [Repair evidence](RELEASES.md#verified-virtual-host-control-repair--2026-11-11).

The complete local editor/mobile matrix finishes with 1,063 passes, 19 existing
skips and two Firefox lazy-loading timeouts. Both failed cases then pass
serially with unchanged assertions/timeouts. Original traces show unusually
slow browser/page setup; contention is a hypothesis, not an established root
cause. Chromium, WebKit and both mobile-emulation projects have no failures.
The complete Firefox project then passes serially: 333 passes, nine existing
skips and zero failures, with unchanged assertions/timeouts and no retries.
All five projects have failure-free runs at the same runtime revision across
the original matrix and Firefox follow-up. The original parallel failures
remain retained. Linux display clipboard checks, fresh combined hosted CI,
final release archive and publication remain pending.
[Current checkpoint](RELEASES.md#repaired-runtime-integration-checkpoint--2026-11-11).

Fresh `b03ad598` checks verify default Yjs (48), startup (24), migration
recovery (21), compiled presence/retained documents (108), real Lean, Bun,
Deno and three production starter-download journeys. Forty-eight retained
executions overlap. All 1,008 distribution files match the tested tarball.
Earlier `ERR_NO_BUFFER_SPACE` and Windows WebKit clipboard failures remain
recorded; these passes and independent controls do not waive hosted gates.
[Supplementary evidence](RELEASES.md#supplementary-release-validation--2026-11-11).

A November 11 review of upstream documentation adds three Missing outcomes:
editable charts/diagrams, authorable template slots, and a whiteboard surface.
The expanded ledger therefore has **61 Delivered, eight Partial, two Host
boundary and three Missing rows (74 total)**. Earlier 71-row counts describe
the previous comparison scope. General widgets or embedded images do not
establish these first-party capabilities. See the catalogue audit below.
These additions are post-beta work; the current release scope stays fixed.

## Historical programme status — 2026-11-10

The six original default-adapter concurrency regressions now pass through the
ordinary `/yjs` entry. It uses retained character/node identities; the former
XML implementation is explicitly available at `/yjs/legacy`. Existing rooms
are never silently reinterpreted. This is a local, unreleased beta compatibility
change, with Yjs 13.6.32 as the supported minimum.
[Adoption and migration](YJS_DEFAULT_ADOPTION.md).

Additional confirmed failures repaired in this checkpoint include offline
splits under deleted ancestors, undo of a parent insertion while another author
edits it, and concurrent indentation losing list ownership and automatic RTL
direction. Empty provider-backed startup now refuses to seed before room
admission. Recovery receipts preserve reviewed drafts through lost replies,
reload and retries. [Deletion/undo](YJS_RETAINED_DELETION_AUDIT.md),
[draft review](YJS_CROSS_FORMAT_HANDOFF_AUDIT.md).

The latest local release preflight passes 5,163 source tests with zero
failures or skips. The package and packed types checks pass. The current
candidate still needs its own hosted matrix.
[Local release preflight](RELEASES.md#local-release-preflight-2026-11-10).

The clipboard-history picker now restores keyboard focus on close and paste.
Native keyboard journeys in Chromium, Firefox and WebKit verify Escape from
search, focus return to the toolbar, shortcut reopening, and Enter pasting one
matching result at the preserved editor caret. An unmatched query leaves
search focused. The Chromium baseline reproduced lost focus after Escape.
The next keyboard pass reproduces lost focus after Remove and checks that
both Remove and Clear all return focus to search. The picker preserves the
filter while removing an entry and exposes result counts and empty messages
as a live status. Chromium, Firefox and WebKit pass the updated journey,
including a check that the status stays readable over the picker background.
Follow-up repairs prevent partially shared capacity failures, bind provider
sessions to their original documents, and preserve native selection through
metadata updates. The preceding public browser run passes 57 cases with two existing
clipboard skips; one Chromium fixture module fails to load with
`ERR_NO_BUFFER_SPACE`, then its unchanged isolated journey passes. That is not
a clean first-run matrix. [Selection audit](SELECTION_METADATA_AUDIT.md).

Actual retained-Yjs endurance is now measured independently of the generic
performance gate. Matched installed-package runs preserve offline edits,
author undo and checkpoint continuation at 100/1,000 paragraphs. The repair
reduces the 1,000-paragraph median split from 1,611.5 to 115.9 ms and wrapping
from 340.4 to 99.5 ms. An existing empty-sibling undo failure is also repaired;
all 48 current default-adapter browser journeys pass across three desktop engines.
The checked trailing-run append reduces a median eleven-character typing burst
from 714.9 to 136.0 ms in a back-to-back run at 1,000 paragraphs. Split and
wrap medians rise about 7% in that pair. Projection index reuse improves a
short 5,000-paragraph comparison. A separate 12-cycle run passes collaboration
and recovery checks at that size. A later matched 12-cycle pair measures
523 ms before the plain text projection change and 468 ms after it, with
the same final document digest. Large document latency and release validation
remain open.
[Endurance diagnostic](YJS_ENDURANCE_DIAGNOSTIC.md).

The preceding adoption checkpoint passed 45 recorded default-adapter desktop
journeys, package/type/headless/server checks and existing performance limits.
The migration matrix has 17 first-run
passes and one Firefox startup timeout, which repeats once and later passes
unchanged in isolation. Preserve that reliability limitation; these changes
do not establish production parity or a new release.
The ledger remains 61 Delivered, eight Partial and two Host boundary rows;
COLLAB-01 stays Partial. Production rollout, sustained storage/performance,
document interchange/layout fidelity, broader framework/device coverage,
accessibility and RTL/localization remain unfinished.

## Historical programme status — 2026-11-08

The capability ledger has 61 Delivered rows, eight Partial rows and two Host
boundary rows. These count bounded capability contracts, not percentage
completion, general production readiness, or full ProseMirror + Tiptap parity.
Earlier checkpoints below are historical evidence; their passing gates apply to
those revisions and scopes.

The active priority is COLLAB-01. Six ordinary default-adapter tests still fail
for offline typing versus concurrent quote/list wrapping, partial marks and
paragraph splitting. The retained replacement is available as an experimental
entry in the unreleased local package. Safe production adoption remains open.
Retained checkpoints now reopen a redone quote with another author's offline
text and keep the room eligible to receive later peer updates.
[Checkpoint recovery](YJS_RETAINED_CHECKPOINT_AUDIT.md#capture-after-undo-and-redo).
Both adapters refuse to initialize an empty shared fragment with unresolved
Yjs updates. Recovery leaves the draft available when the complete room opens
in a separate session. [Startup recovery](YJS_RETAINED_PREVIEW.md#initialize-once-then-join).
Checkpoint-based retained admission also verifies the saved structured fields
before installing the checkpoint or starting the provider.
The cross-format reference can review a saved legacy paragraph and apply an
explicit replacement to the matching paragraph in the live retained room.
[Migration draft review](YJS_CROSS_FORMAT_HANDOFF_AUDIT.md#review-a-legacy-paragraph-after-migration).

Other unfinished areas are native document interchange/layout fidelity,
Vue/Svelte/Angular integration coverage, desktop and physical mobile/IME
confidence, accessibility, RTL/localization, and practical onboarding. The
default Markdown semantic profile matches 563/652. The explicit complete-file
source-data profile matches all 652 CommonMark body examples, with separate
exact-source checks. Safe HTML keeps blocked destinations inactive. DOCX/PDF
have bounded supported workflows. Reflowable EPUB has a local import and export
profile with editable chapter boundaries, reading-order XHTML, packaged raster
images, authored EPUB 3 contents hierarchy, supported links between chapter
files, and editable MathML with native export. Supported paragraph and quote
styles project from scoped EPUB selectors into editable formatting. Book Studio
tests editing an imported quote and reopening the exported EPUB. Its A5 preview
preserves inherited line heights and first-line indents. Authors can set spacing
for several paragraphs in one undoable edit and export those changes to the
original EPUB when the source paragraphs can be identified. Chromium, Firefox,
and WebKit verify the editing and reopening workflow. The original-layout
preview follows in-book links, including notes and their return links, within
and between reading files. Full stylesheet projection
and fixed layout remain open. [EPUB](EPUB.md).
Book Studio retries linked print illustrations and keeps chapter navigation
inside the page preview. Chromium PDF checks cover A5 and Letter page counts,
the last chapter, embedded images, and destinations for contents links.
Editable Word export carries the selected paper size and preview margins.
LibreOffice rendered the A5 test book on four pages, including the manual chapter
break and table-first chapter, with contents links to both destinations.
Supported single-section Word files retain their original paper size, orientation,
and margins through Book Studio's page preview, saved projects, and Word export.
[Book Studio](BOOK_STUDIO.md).
Local ODT import and export preserve
supported body content, basic paper geometry, running page templates, embedded
raster assets, native footnotes, anchored Writer comments, and supported editable Writer formulas.
Writer range and point annotations retain authors and anchors through native save and reopen. Direct replies, the resolved flag, supported comment emphasis and web citations survive DOCX/ODT conversion and a native Writer reopen and save. Differently styled citation runs keep their full label in Writer and combine into one keyboard stop in the browser. Supported pending text insertions and deletions remain reviewable in Fountain and LibreOffice, including manual line breaks and independent list-item and table-cell paragraphs through DOCX and ODT conversion. Native splits and joins between compatible ordinary body paragraphs also remain reviewable, with later text edits preserved after either decision. Advanced layout, other structural revisions, comment typography and embedded objects, reactions and broader formula fidelity remain open. [ODT](ODT.md).

Enter and boundary deletion can author these decisions in Fountain. The browser workflow verifies adjacent decisions, continued typing, independent review, undo and both document downloads. LibreOffice confirms both review outcomes after saving and reopening the downloads. Writer insertions spanning ordinary paragraphs open as one decision for their supported text and breaks. ODT retains a contiguous group, and DOCX reports separate native decisions for its runs and paragraph marks. Typing inside imported text preserves the new words if the original insertion is rejected. ODT reports separate regions when the new text interrupts the group. [Word review](DOCX.md#tracked-text-edits) · [Writer review](ODT.md#tracked-text-edits).

Writer deletions across ordinary body paragraphs retain the decisions stored in ODT. Rejecting restores the removed paragraphs and supported styling. Accepting preserves independently typed text. Browser checks cover review and undo in Chromium, Firefox and WebKit. LibreOffice confirms both outcomes after saving and reopening the ODT and DOCX downloads. [Writer review](ODT.md#tracked-text-edits).

Explicit comment font faces, physical sizes and RGB text colors now survive supported DOCX and ODT conversions. The Conversion Lab shows them in the imported comment and both reopened exports. Native readers supply their own implicit defaults. [Word comments](DOCX.md#review-comments) · [Writer comments](ODT.md#review-comments).

Word comments with a defined paragraph style now retain supported font properties from its inheritance chain. Direct run formatting still takes precedence and LibreOffice verified the materialized formatting after saving both Fountain downloads. Implicit defaults remain reader-dependent. [Word comments](DOCX.md#review-comments).

The React review panel can edit formatted paragraphs, using an independent undo history. It keeps supported formatting and citations when the author updates a comment, and keeps unsaved typing when a pending save completes or fails. The Conversion Lab demonstrates editing an imported comment and verifies it in both office downloads. [Comment editing](COMMENTS.md#react-panel).

Reviewers can also compose formatted threads and replies. Delayed provider checks verify that saved messages keep their submitted formatting and that newer draft edits remain available. The Conversion Lab verifies a new formatted range comment and its reply in both native office formats. [Comment composition](COMMENTS.md#react-panel).
[Markdown source policy](MARKDOWN_SOURCE.md).

The local `2e10151a` release check passes all 5,226 source tests in 322 files,
along with build, API, package, server/workerd, headless, Markdown, math, DOCX,
performance/retention and framework type checks. Every existing size limit
passes, with aggregate CommonJS at 1,415.1 KiB against a 1,415.4 KiB cap.
The current mobile-emulation matrix passes all 58 checks. The full hosted
release matrix and physical-device evidence remain open.
[Current release evidence](RELEASES.md#local-integration-preflight-at-2e10151a).
In the earlier size repair's matched builds,
the CommonJS root loaded about 46 KiB less in a fresh Node process, while the
separately gzipped chunks grew by 6.7 KiB in total.
[Package size evidence](PERFORMANCE.md#commonjs-growth-and-retained-room-startup).
The release workflow now requires the tagged commit to pass the shared CI
before npm staging, including the browser room-recovery checks. A fresh
release CI run, retained history/storage growth and compaction, and safe
adapter adoption remain open. The migration reference can select an embedded legacy fragment
and reopen its original identity through rollback. The retained handoff can
require measured live-checkpoint savings before activating a smaller room.
The SQLite reference compresses recovery checkpoints, can compress live
checkpoints on opt-in, and reports stored payload sizes in the handoff demo.
[Room storage report](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#measuring-room-storage).
Recent retained-adapter work is local, with no GitHub/npm/site publication.
The latest preview reuses checked structure during ordinary remote typing.
The 5,000-paragraph benchmark fell from 123.17 ms to 31.49 ms median receive
time and the installed preview passed 39 recorded desktop browser workflows.
[Installed package audit](YJS_RETAINED_PACKAGE_AUDIT.md#receiving-remote-text-edits).
Native UI renderers, transcription, full forms and notebook/terminal/workspace
products remain future work. [Roadmap](ROADMAP.md).

First-room provisioning reference (2026-11-07, local). Two concurrent requests
can prepare independent checkpoints and load the same durable room selected by
the atomic insert. Retrying after a lost acknowledgement loads the saved
revision. Frozen, legacy and mismatched rooms are refused. Eight focused
provisioning tests and six recorded Chromium, Firefox and WebKit journeys pass.
All 178 top-level runtime and CSS files match the package preview build.
Hosted rollout and default-adapter adoption remain open.
[Provisioning audit](YJS_RETAINED_PROVISIONING_AUDIT.md).

Retained collaboration package preview (2026-11-07, local). The opt-in
`fountainjs-editor/experimental/yjs-retained` entry ships in a local tarball with
ESM and CommonJS. Its isolated consumer passes 28 Node checks, both NodeNext
type examples and 39 recorded browser journeys against the installed package.
The full source suite reproduces the same six default failures. Existing API
declarations retain their hashes. The preview adds about 94 KiB
ESM and 76 KiB CommonJS to aggregate raw runtime size. The default adapter's
six concurrency failures and production adoption work remain open.
[Installed package audit](YJS_RETAINED_PACKAGE_AUDIT.md).

Authority-bound admission (2026-11-07, local): validate active snapshot metadata
before byte access, bind an immutable key/epoch/revision/native-identity lease
before provider start, and recheck the local draft after asynchronous binding.
Reconnect refuses an epoch change even when native room identity is unchanged.
A read-only server fence verifies the current generation after checkpoint
validation. Refreshed checkpoints now use an untracked origin, so author undo
preserves remote edits. All 29 new / 189 focused cases, 12 compiled Node checks
and 15 recorded three-engine HTTP/SQLite journeys pass, including catch-up to a
newer binding acknowledgement. Complete source has 4,802 passes and the same six
failures across 301 files, no skips. Types/build/API/headless pass; all 173 public
runtime/CSS files stay identical and the same three size overruns remain.
Deployed live transport, first-room provisioning, durable draft reconciliation,
multi-host admission, production costs and safe public adoption remain open.
No default switch, public export, publication or COLLAB-01 promotion.
[Audit](YJS_AUTHORITY_ADMISSION_AUDIT.md).

Retained client admission (2026-11-07, local): an opt-in private checkpoint
loader validates an authoritative existing room before provider connection or
client seeding. Stage the full same-room offline merge in isolation; refuse
independent room identities and changed source state. Preserve a draft typed
while joining across errors/retry, requiring explicit resolution; cancellation
and retired requests cannot revive or overwrite a newer session. All 26 new /
92 focused cases, 12 compiled ESM/CommonJS Node checks and nine recorded
three-engine HTTP/SQLite journeys pass. Complete source has 4,773 passes and the
same six failures across 300 files, no skips. Types/build/API/headless pass; all
173 public runtime/CSS files stay identical and the same three size overruns
remain. First-room provisioning, epoch-bound live transport, frozen-room access,
durable draft reconciliation, production costs and safe adoption remain open.
No default switch, public export, publication or COLLAB-01 promotion.
[Audit](YJS_RETAINED_ADMISSION_AUDIT.md).

Explicit legacy namespace mapping (2026-11-07, local): preserve the exact named
XML source, including Unicode/spaces or an explicitly selected empty root, while
the host chooses a compatible retained destination. Native references and
structured state translate without changing the source; durable replay binds to
the destination, rollback restores the original namespace, and older same-name
archives remain readable. All 28 new / 264 focused cases, 18 compiled process
checks and 12 recorded three-engine journeys pass. Complete source has 4,747
passes and the same six failures across 299 files, no skips. Types/build/API/
headless pass; all 173 public runtime/CSS files remain identical. Three size
overruns remain with limits unchanged. Nested fragment handles, provider admission,
production storage costs and safe adoption remain open. No default switch,
publication or COLLAB-01 promotion. [Audit](YJS_NAMESPACE_MIGRATION_AUDIT.md).

Default Yjs history policy (2026-11-07, local): the public XML adapter now honors
history-neutral transactions through its existing repair origin. Eight failing
cases for neutral metadata/text, remote ID maintenance and grouped typing are
fixed. All 20 new cases / 99 focused cases, 14 built-public-entry Node checks and
18 recorded three-engine journeys pass. Complete source has 4,719 passes and the
same six concurrency failures across 298 files, no skips. Types/build/API/headless
pass. The Yjs ESM/CJS entries grow 94/79 raw bytes; the other 171 public runtime/CSS
files stay identical. Three size overruns remain, with limits unchanged. No wire
format change, retained-adapter adoption, publication or COLLAB-01 promotion.
[Audit](YJS_HISTORY_POLICY_AUDIT.md).

Repair/adoption follow-up (2026-11-07, local): the unchanged public suites expose
a retained stable-ID repair that was not replicated. The shared lifecycle now
rebroadcasts only appended steps from the accepted remote base, and composed
notifications preserve authored history intent. The private retained adapter
keeps independent repairs out of author undo. All 11 new / 130 focused cases,
14 compiled Node checks and 12 recorded three-engine journeys pass. Complete
source has 4,699 passes and the same six default failures across 297 files, no
skips. The test-only replacement diagnostic improves 35/43 to 36/43; seven wire,
initialization or diagnostic differences remain visible. Types/build/API/headless
pass after a runtime-identical declaration repair. Public runtime grows about
1.3 KiB ESM / 1.1 KiB CJS; three size overruns remain, with limits unchanged.
Provider admission, legacy history-neutral behavior, general fragment mapping,
production costs and safe adoption remain open. No default switch, publication
or COLLAB-01 promotion. [Audit](COLLABORATION_APPENDED_REPAIR_AUDIT.md).

Atomic legacy/retained handoff (2026-11-07, local): one persistent live row now
supports compatible XML-room migration and explicit rollback, archiving both
source and replacement edits. Epoch/protocol and generation checks fence old
writers; durable operation replay cannot reinstall historical destinations.
Late batches stay in their source codec, with exact checksummed bytes and branch
updates committed together. Recorded clients retain pending edits before view
replacement after lost acknowledgements and preserve unsaved same-epoch drafts.
All 40 new / 236 focused cases, 18 compiled Node/process checks and nine recorded
three-engine journeys pass. Complete source has 4,688 passes and the same six
default failures across 296 files, no skips. Public runtime/CSS remains identical;
three size overruns remain. General fragment mapping, semantic reconciliation,
production archive/compaction costs and safe adoption remain open. No public
adapter switch, limits change, publication or COLLAB-01 promotion.
[Audit](YJS_CROSS_FORMAT_HANDOFF_AUDIT.md).

Existing XML-room conversion (2026-11-06, local): a strict read-only decoder
archives full old-format wire/root state without connecting or repairing the
public adapter. A separate retained candidate preserves the projected document,
application IDs and explicit auxiliary state, translating native text/node
references and actual legacy selections. All 48 new cases / 196 focused cases,
16 compiled ESM/CommonJS Node checks and nine recorded three-engine conversion
journeys pass. Complete source has 4,648 passes and the same six default failures
across 295 files, no skips. A declaration-only repair retains identical private
runtime bytes. Compatible named XML rooms are covered; cross-format authority,
pending old-format batches, general fragment mapping, large-room/storage costs
and safe default-adapter adoption remain unfinished. No limits change,
publication or COLLAB-01 promotion. [Audit](YJS_LEGACY_MIGRATION_AUDIT.md).

Atomic retained-room handoff (2026-11-06, local): install a verified fresh room
and archive the frozen source in one SQLite transaction. Retain late old-room
updates in a separately validated branch; rollback archives accepted new-room
edits before restoring the selected original/branch. Durable operation replay
survives lost acknowledgements and cannot reinstall superseded destinations.
All 31 new cases / 148 focused cases, 16 compiled ESM/CommonJS process checks and
nine recorded Chromium/Firefox/WebKit HTTP/editor journeys pass. Complete source
has 4,600 passes and the same six default failures across 294 files, with no skips.
All 171 public runtime/CSS files remain byte-identical. This is an internal local
backend reference, not automatic cross-room reconciliation, production
compaction or default-adapter adoption. History reset/external coordination remain
host responsibilities. Three size overruns and fresh complete release CI remain
open. COLLAB-01 stays Partial; no publication.
[Audit](YJS_RETAINED_HANDOFF_AUDIT.md).

Fresh retained-room candidates (2026-11-06, local): preserve the complete source
checkpoint and exact current document/application IDs while reseeding internal
room/CRDT identities. Require explicit root ownership and history/offline/external
policies; translate text/node references and all stored selection variants,
preserve granular structured attributes, and enforce read-only semantic verifiers.
All 30 new cases / 117 focused cases, 18 compiled Node checks and nine recorded
three-engine preview journeys pass. Complete source has 4,569 passes and the same
six default failures across 293 files, without skips. A plain Chromium control
reproduces a full-page-capture resize; the final audit uses complete fixed-viewport
captures with strict layout measurements. Authoritative activation, external and
offline coordination, rollback/legacy adoption and production compaction remain
unfinished. COLLAB-01 stays Partial; no publication.
[Audit](YJS_RETAINED_MIGRATION_CANDIDATE_AUDIT.md).

Persistent retained-room coordination (2026-11-06, local): a private platform-
neutral repository contract and Node/SQLite example atomically persist full
checkpoints with epoch/revision/generation, freeze and preparation barriers and
latest completion receipts. Separate processes compete at the same CAS boundary;
exactly one commits, explicit retry preserves both editor changes, and process
termination/reopen exercises rollback and recovery without silently unfreezing.
Latest handoff replay does not rotate twice or overwrite later accepted edits.
All 26 new source cases / 87 focused cases pass; complete source has 4,539 passes
and the same six default failures across 292 files, without skips. Same-machine
persistent coordination is not multi-host deployment or fresh-room compaction.
Auxiliary/anchor translation, offline/history migration policy, large-room costs,
legacy adoption and release gates remain open. No public adapter switch or
publication. [Audit](YJS_RETAINED_PERSISTENCE_AUDIT.md).

Single-authority retained writer fencing (2026-11-06, local): a private in-memory
reference owns validated checkpoints, checks epochs/phase before reading update
bytes, stages writes in isolation and commits with revision/generation CAS.
Exact-revision freeze, verified same-room resume, abort, close/reopen and explicit
offline retry preserve the frozen state and reject stale work. All 26 new Node
cases and nine recorded Chromium/Firefox/WebKit journeys pass; complete source
has 4,513 passes and the same six default failures across 291 files, without
skips. This is not a deployed provider or fresh-room compaction. Durable and
distributed fencing, auxiliary-anchor translation, legacy migration, adoption
and production batch costs remain open. COLLAB-01 stays Partial; no publication.
[Audit](YJS_RETAINED_ROOM_FENCING_AUDIT.md).

Internal retained recovery checkpoints (2026-11-06, local): preserve full Yjs
wire state, empty/shared roots, GUID and original room/CRDT identity with explicit
schema version and update/model/manifest SHA-256 checks. Capture refuses source
changes and active transactions; restore is isolated and owns input bytes.
A fidelity probe exposed UTF-8 replacement of unpaired UTF-16. New wire/document
preflight rejects unrepresentable text before writes or capture, preserves
escaped metadata and standard relative-position IDs, and does no cleanup.
All 35 checkpoint / 341 retained-candidate cases pass; full source has 4,487
passes and six unchanged default failures across 290 files without skips.
The refreshed 108 recorded browser and 16 compiled Node checks pass. Public
runtime/CSS bytes and API stay unchanged. Local history, awareness, external
providers/assets and a self-contained file format are outside this checkpoint.
Migration epochs, writer fencing, compaction, legacy adoption, three size overruns
and fresh release CI remain open; no default switch or publication.
[Audit](YJS_RETAINED_CHECKPOINT_AUDIT.md).

Single-pass retained projection bindings (2026-11-06, local): build numeric
identity/text/partition paths in one traversal, retain frozen text coordinates,
and avoid per-leaf JSON tuple encoding. Keep all specified defaults and factory
validators live. All 306 candidate cases pass; full source has 4,452 passes and
six unchanged default failures across 289 files without skips. All 99 recorded
browser, 36 compiled Node and 28 compatibility journeys pass; 171 public
runtime/CSS files remain identical. The 5k work probe removes 15,000 path splits
and reduces JSON serializations 10,043 to 43. Three-trial edit medians change
7.19/36.29/75.71 to 7.73/33.70/71.58 ms at 1k/5k/10k: modest larger gains, a small
1k regression and mixed initialization/receiver timings. Projection, storage
history, compaction, migration, three size overruns and fresh release CI remain
open. COLLAB-01 stays Partial; no default switch or publication.
[Audit](YJS_RETAINED_NORMALIZE_PATHS_AUDIT.md).

The accompanying [compaction study](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md)
confirms that clearing undo does not shrink live wire state. Fresh-room seeding
preserves the tested document JSON/application node IDs but resets internal
identities/history and rejects old-room merging. Checkpoint/migration policy and
writer fencing remain required; no automatic history loss is introduced.

Native retained provenance preflight (2026-11-06, local): prove a single native
text replacement from its actual map, ancestor metadata/marks, untouched sibling
identities and exact resulting text. Snapshot the operation before transaction
hooks; keep full preflight for custom/multi-step cases and generic fallback
before shared writes. All 298 candidate cases pass; full source has 4,444 passes
and six unchanged default failures across 289 files without skips. All 99
recorded browser, 36 compiled Node and 28 compatibility journeys pass; 171 public
runtime/CSS files stay identical. Three-trial local edit medians change from
8.39/50.02/96.76 to 7.99/38.60/78.40 ms at 1k/5k/10k paragraphs with matching
model/shared hashes; a separate 5k edit reduces string-slice calls 10,006 to 6.
Initialization and receiver timings are mixed. Normalization, storage/history
growth, compaction, migration, three size overruns and fresh complete release CI
remain open. COLLAB-01 stays Partial; no default switch or publication.
[Audit](YJS_RETAINED_NATIVE_PLAN_AUDIT.md).

Local portability-bound follow-up, 2026-11-06: reuse weakly owned immutable
metadata/bounds facts while retaining current schema delegation, type-name
inventory checks and live handling of host serializers/mutable values. Reused
subtrees count at every occurrence and their actual new depth. All 290 candidate
cases pass; refreshed full source has 4,436 passes and the same six required
default failures across 289 files without skips. All 99 recorded browser,
36 compiled Node and 28 compatibility journeys pass; public runtime/CSS stays
byte-identical. Controlled local medians improve from 9.79/51.65/106.44 to
7.38/43.70/89.49 ms at 1k/5k/10k paragraphs, with identical document/shared hashes.
JSON serializations fall 40,037→10,043 in a separate 5k edit; receiver timings
are unchanged and the paired memory diagnostic adds about 0.25 MiB.
Model normalization/planning,
remote acquisition, storage/history growth, compaction, migration, size acceptance
and complete fresh release CI remain open. COLLAB-01 stays Partial; no default
switch, publication or overall parity claim.
[Audit](YJS_RETAINED_PORTABLE_BOUNDS_AUDIT.md).

Local checked-frame follow-up, 2026-11-06: reuse previously checked shared
records only for a clean eligible native text transaction, with a fresh complete
edited-stream read, unchanged-outside proof, fresh model rules, deletion-aware
write stamps and lifetime invalidation/cleanup. Explicit reads and uncertain
cases retain full acquisition. All 277 candidate cases pass; complete source has
4,423 passes and six unchanged default failures across 289 files without skips.
All 99 recorded browser, 36 compiled Node and 28 compatibility journeys pass.
Controlled local editing medians improve from 31.68/130.88/270.91 to
10.39/51.49/108.69 ms at 1k/5k/10k paragraphs; full shared/model hashes agree.
Initialization/receiver results are mixed. The live cache adds about 0.68 MiB
for the tested pair while preserving snapshot retention. All 171 public
runtime/CSS files remain byte-identical; limits and default adapter stay fixed.
Normalization/preflight, remote projection, history/storage growth, compaction,
migration, size acceptance and complete fresh release CI remain unfinished.
COLLAB-01 stays Partial; no default switch, release or overall parity claim.
[Audit](YJS_RETAINED_CHECKED_PROJECTION_AUDIT.md).

Local shape-check follow-up, 2026-11-06: use model equality on the complete fresh
validated projection, retaining portable JSON comparison when necessary.
All 265 candidate source cases pass; six required default failures remain.
All 99 recorded browser, 36 compiled Node and 28 compatibility journeys pass;
171 public runtime/CSS files remain byte-identical.
The 10,000-paragraph allocation probe falls from 40,002 model-to-JSON calls to
zero with exact document/shared-state hashes, but timing changes are mixed.
The parent full-source result is 4,409 passes/six failures; this follow-up does
not claim a new complete source run. Full projection, history growth, migration,
size acceptance and complete fresh release CI remain open. COLLAB-01 stays
Partial; no default switch, release or overall parity claim.
[Audit](YJS_RETAINED_SHAPE_EQUALITY_AUDIT.md).

Local immutable-model follow-up, 2026-11-06: retain unchanged privately owned
model nodes only after fresh shared decoding and validation, exact normalized
value/child/binding checks and per-read ownership checks. All 263 candidate cases
and 99 recorded browser journeys pass; the complete source suite has 4,409 passes
and six unchanged default-adapter failures. Three snapshot trials retain 2,193
nodes / 0.54 MiB extra versus 130,065 / 24.44 MiB for 65 exact saved versions;
this does not certify bounded live-editor memory or a general typing speedup.
All 36 compiled Node and 28 interoperability journeys pass. Public runtime grows
53 raw bytes; API, CSS and limits stay unchanged. Full projection, history growth,
compaction, migration, three size overruns and complete fresh release CI remain
open. COLLAB-01 stays Partial; no default switch, parity promotion or publication.
[Audit](YJS_RETAINED_MODEL_REUSE_AUDIT.md).

Local direct-text follow-up, 2026-11-06: eligible native text steps write their
existing partition after full preflight, retaining general reconciliation for
pending shared writes and complex edits. All 253 candidate cases, 36 compiled
Node journeys, 28 compatibility journeys and 99 recorded browser journeys pass,
including native marked replacement/deletion and both authors' keyboard history.
The fresh complete source run has 4,399 passes and six unchanged default failures
across 289 files. Controlled 10,000-paragraph editing improves from 375.76 to
264.57 ms with identical shared state, still too expensive for adoption.
Full projection, history growth, compaction, migration, three size overruns and
complete fresh CI remain open. COLLAB-01 stays Partial; no release/parity claim.
[Audit](YJS_RETAINED_DIRECT_TEXT_AUDIT.md).

Local node-read follow-up, 2026-11-06: operation-local records/placements avoid
duplicate reads without retaining a cache between projections. All 239 candidate
cases, 36 compiled Node journeys, 28 compatibility journeys and 96 recorded
browser journeys pass. The fresh complete source suite has 4,385 passes and
the same six default-adapter failures across 289 files, with no skips. Controlled
editing timings are mixed; full projection, history growth, compaction, migration,
three size overruns and complete fresh CI remain open. COLLAB-01 stays Partial;
no adoption, release or overall parity claim. [Audit](YJS_RETAINED_NODE_READ_AUDIT.md).

Local comparison/planning follow-up, 2026-11-06: portable equality avoids sorted
document copies and a single-step edit reuses its preflight plan. All 230
candidate cases, 36 compiled Node journeys, 28 compatibility/history journeys
and 96 recorded browser journeys pass; the focused run retains six default
failures. Controlled 10,000-paragraph median editing improves from 497.49 to
433.87 ms, with exact document/shared-state hashes; initialization is mixed.
Full projection, history growth, compaction, migration, three size overruns
and fresh full source/complete CI remain open. COLLAB-01 stays Partial; no
adoption or release claim. [Audit](YJS_RETAINED_COMPARISON_AUDIT.md).

Local text-initialization follow-up, 2026-11-06: fresh text/style capacity is
reserved before writing, with unchanged insertion provenance and public adapter.
All 225 candidate cases, 36 compiled Node journeys, 28 old/new compatibility
journeys and 96 recorded browser journeys pass, including actual native edits
and both authors' history on 1,000 paragraphs in each engine. The focused run
has 241 passes and six unchanged default failures. Controlled 10,000-paragraph
initialization improves from 8,462.07 to 1,321.48 ms with exact shared-state and
document hashes; about 520 ms editing, history growth, compaction, migration,
three size overruns and fresh full source/complete CI remain open. COLLAB-01
stays Partial; no adoption or release claim. [Current audit](YJS_RETAINED_TEXT_SEED_AUDIT.md).

Local initialization follow-up, 2026-11-06: bulk fresh-tree seeding passes 205
candidate cases, 36 compiled Node journeys, 28 old/new interoperability/history
journeys and 93 recorded browser journeys. The full source suite reports 4,351
passes / six required default failures / zero skips across all 289 discovered
source files. Controlled 1,000-paragraph initialization improves from 2,298.88
to 267.62 ms, with mixed typing timings. Encoded bytes change with seed write
order; representation versions and public adapter stay unchanged. History
growth, larger scaling, compaction, migration, three size overruns and fresh
complete CI remain open. COLLAB-01 remains Partial; no overall parity or release
promotion. [Current audit](YJS_RETAINED_SEED_AUDIT.md).

Local text/session follow-up, 2026-11-06: operation-local retained text reads
pass 191 candidate cases, 36 compiled Node journeys and 93 recorded browser
journeys. Three paired 1,024-edit sessions per build preserve exact documents
and shared bytes through offline typing, author undo/redo and reopen. History
growth remains measurable and timing changes are mixed across document sizes.
The six default-adapter failures remain; COLLAB-01 stays Partial. No general
speed, bounded-memory, adoption, release or overall parity claim follows.
[Current session audit](YJS_RETAINED_TEXT_SESSION_AUDIT.md).

Local follow-up, 2026-11-06: observer-checked projection reuse passes 191 focused
candidate cases, 36 compiled Node journeys and 93 distinct recorded browser
journeys. The combined retention run still has six default failures. Controlled
1,000-paragraph editing improves from 78.84 to 55.73 ms with identical shared
bytes; public runtime/API/limits/default adapter stay unchanged. This scoped
checkpoint does not claim a fresh full source run, complete CI, adoption or
publication. [Current follow-up](YJS_RETAINED_PROJECTION_AUDIT.md).

Full-source checkpoint, 2026-11-06 (`33ae43bb`): feature breadth is substantial,
but overall parity and production readiness remain incomplete. Deeper structural
audits reopened COLLAB-01: the default adapter still fails six required offline
typing versus wrapping/mark/split cases. The experimental retained adapter has
182 passing focused cases, 32 compiled Node journeys and 87 recorded browser
journeys, but performance at larger sizes, long-session growth, compaction,
migration and safe adoption remain open. Its controlled 500-paragraph diagnostic
improves from 1,370.19 to 42.84 ms median per edit with identical shared bytes;
this is not a general performance or production-parity claim. Full source tests
have 4,328 passes and those six failures. Three existing size overruns, fresh
complete CI and the other partial capability/readiness rows remain open.
The later repairs are local and unpublished. Historical checkpoint results and
"Delivered" entries below describe bounded capabilities, not certification of
every later combination or of the complete current stack.
[Current audit](YJS_RETAINED_READ_PERFORMANCE_AUDIT.md).

Structural formatting follow-up (2026-11-05, unreleased): directed text/media
ranges, whole-document selections and cell rectangles can convert text blocks
without losing IDs, unchanged positions or concurrent Yjs text. Native toolbar
return focus now lands typing in newly inserted table cells. All 4,045 units,
three-engine formatting/table/focus journeys and actual packed Node consumers
pass. Size acceptance, fresh complete CI, broader command coverage and physical
mobile remain open; no parity-percentage or release promotion.
[Contract and evidence](STRUCTURAL_FORMATTING_AUDIT.md).

Reference-boundary follow-up (2026-11-04, unreleased): existing root captures
reuse their original link-definition scope to prevent open fences consuming
other blocks or the definition footer. Native Enter now exits a terminal
hyperlink without removing emphasis or changing existing linked text. All 3,719
units, three recorded browser workflows, package/workerd, types/API/headless,
unchanged conformance and local latency/retention gates pass. Two aggregate size
ceilings and full CI remain open. No conformance-score or parity-percentage promotion.
[Contract](MARKDOWN_SOURCE.md#reference-aware-boundary-repair-2026-11-04-unreleased-follow-up).

Nested-source follow-up (2026-11-04, unreleased): list/quote edits and task-checkbox
changes can retain untouched nested source, with complete Fountain-node reparse
before accepting a patch. All 3,678 units, recorded three-engine editor journeys,
actual tarball/workerd, API/types/headless, unchanged conformance and local
latency/retention checks pass. Aggregate size acceptance and full CI remain open.
Structural edits, inline ownership and shared reference
scopes retain documented limits. No capability-percentage increase.
[Contract](MARKDOWN_SOURCE.md#nested-source-edits-2026-11-04-unreleased-follow-up).

Markdown source retention (2026-11-04, unreleased follow-up): parser-owned regions
extend partial export beyond blank-line segmentation. Real pre-repair controls
show moved-fence and adjacent-list/code content loss; the repair preserves full
reopened models and avoids rewriting other proven regions. Unit contracts,
recorded desktop downloads, actual packed consumers and real workerd pass.
Cloud performance, Lean and native document audit pass on the source-boundary
parent; its verification job fails at the aggregate size gate. The newer nested
follow-up has its own evidence. The 563 default / 635 explicit-body profiles are unchanged.
No row or percentage promotion. [Evidence and limits](MARKDOWN_SOURCE.md#parser-owned-source-boundaries-2026-11-04-unreleased-follow-up).

Capacity follow-up (2026-11-04, unmerged): the user approved the reviewed
seven-limit layout allowance. The exact patch is applied and the authoritative
build-size gate passes. Other limits and semantic/reference/performance checks
are unchanged. This supersedes the size-blocker status in the earlier checkpoints
below; refreshed full CI and the remaining capability/fidelity work are still
required. No capability row or completion percentage is promoted.

Table/release checkpoint (2026-11-04, unmerged): fractional column geometry and
stationary-resize history are repaired, with 3,628 unit cases, three recorded
desktop workflows, packed ESM/CJS, workerd and independent native width evidence.
Native table placement remains 0.3 pt off; no full-page certification is claimed.
Schema package resolution is repaired and automatic validation covers all 40
applicable public entries, plus Angular separately. Package/type-resolution,
publint and website checks pass. Refreshed broad browser CI and seven existing
size failures remain open. No capability-row or percentage promotion.
[Detailed scope](DOCX_COLUMN_PRECISION.md).

Marker-audit correction (2026-11-04): focused paint checks and byte-identical
original marker patches show that the empty item's `2.` was already visible.
The earlier defect report was a review error. Three recorded journeys also
compare the entire JSON document before/after Enter/Backspace exactly. No
production fix or parity promotion is claimed. [Evidence](DOCX_LIST_LAYOUT.md).

Word-import follow-up (2026-11-04, unmerged): default/exact style identities and
explicit off overrides now feed portable contextual spacing. Real-paper editor
and standalone-HTML list gaps resolve to zero in three desktop engines. Actual
DOCX export/reopen still exposes the reported 7 pt rule loss. The initial
missing-marker finding is superseded by the correction above. Native fidelity,
size and timing acceptance remain open; no parity row/percentage is promoted.
[Scope and evidence](DOCX_LIST_LAYOUT.md).

Portable paragraph-flow work (2026-11-04, unmerged): opaque spacing groups now
drive DOM-free gap resolution and live editor/full-HTML projections without
rewriting source declarations. Three recorded desktop journeys verify 2/0/12 pt
gaps through structural editing, JSON download and HTML reader/reopen. A real
Chromium marker-font discrepancy was reproduced and repaired. Native Word group
mapping, size acceptance and server-HTML timing acceptance remain unfinished; FB-04/FORMAT-05 and parity
percentages are not promoted. [Contracts and evidence](DOCX_LIST_LAYOUT.md).

Workflow usability follow-up (2026-11-03): task deletion now has recovery that
retains edits, metadata and independent editor history. Empty state, focus and
20-task limits are exercised. Workflow pages expose clickable breadcrumbs and
parent arrows. Five new journeys plus three existing workflow regressions pass;
seventeen captures were inspected, and types/site/size pass. This is demo UX
completion with no runtime-library or parity-percentage promotion.
[Details](WORKFLOW_DEMOS.md).

DOCX theme-language repair (2026-11-03, Unreleased): the scientific document
now retains the correct embedded title/heading font through real import,
editing/history, download and reopen in all three desktop engines. Full units
pass 3,413 / 241 files; package/types/API/headless/interop/site and real workerd
checks pass. Independent native source/export PDFs now agree on title/heading
faces and sizes, and all four pages were inspected. Source PNGs remain identical.
Shared XML readers keep all existing code limits intact; layout gaps and
FORMAT-05 remain partial, with no npm or parity-percentage promotion. [Evidence](DOCX_NATIVE_AUDIT.md).

Browser assertion follow-up (2026-11-03, Unreleased): the broad formatting run
had 839 passes, 16 skips and three identical stale serialized-HTML assertions.
The strengthened journey checks exact parsed text/newlines and code-mark scope;
all three desktop engines now pass locally. Ten captures were inspected and
framework types pass. No runtime, reference oracle or numerical limits changed;
the fresh broad cloud gate passed on `e8953e9` (842 passed / 16 skipped in
the remaining matrix; all clipboard/focus preflights also passed). Later source
commits require their own gate. [Details](SERVER_HTML.md#browser-assertion-follow-up-2026-11-03-unreleased).

Independent native DOCX follow-up (2026-11-03, Unreleased): isolated CI now
renders the unchanged scientific source and actual browser-downloaded export
with LibreOffice/Poppler. Both have two Letter pages; all four native page
images were inspected. The import crash on repeated identical shading is
repaired, with full units 3,388 / 240 files and existing limits intact.
Native font selection, list geometry/spacing and header placement still differ;
source footnote rendering needs adjudication. FORMAT-05 remains partial, with
no pixel or Microsoft Word certification. [Evidence and next gaps](DOCX_NATIVE_AUDIT.md).

Unreleased supported preformatted formatting (2026-11-03): retain schema text
marks and typed font/layout context across browser/server HTML import and safe
HTML export. Keep code literal and disclose ordinary Markdown-fence losses.
Five recorded public browser journeys pass; 22 final captures were inspected.
Full units pass 3,377 / 240 files; package/runtime/types/API/headless, unchanged
CommonMark, performance/retention and site checks pass. Safe-HTML native reopens
improve to 1,298/1,304, independently of unchanged body-semantic scores.
The user explicitly approved the measured aggregate code-capacity adjustment;
the size gate now passes. CSS remains within its existing limit;
five final browser journeys pass with 22 byte-identical reviewed captures.
No feature-row or npm promotion; this does not certify
arbitrary HTML styling, all leaf segmentation, physical devices or pixel parity.
[Scope and evidence](SERVER_HTML.md#supported-preformatted-text-formatting-2026-11-03-unreleased).

Unreleased attribute-inspection follow-up (2026-11-03): eliminate repeated
parser attribute-object arrays while preserving source inspection semantics.
Thirteen new contracts, full units 3,348 / 239 files, package/runtime/type/
API/headless/corpus/size/retention/site checks pass. Five public browser journeys
pass; seventeen captures are byte-identical to reviewed baseline images. Both
normal runs pass small imports, but the second fails 10k p95; timing certification
stays open under unchanged limits. No new parity row or npm release.
[Evidence and limits](PERFORMANCE.md#read-only-html-attribute-inspection-2026-11-03-unreleased).

Unreleased physical-break/native-code follow-up (2026-11-03): explicit HTML
breaks survive preformatted projection; unsupported formatting/attributes are
reported. Real native controls expose and verify separate caret-affinity and
WebKit touch-widget repairs. Line numbers now use a CSS gutter with no editable
text objects or accessible number content. Twenty final browser cases and twelve
additional focus/RTL/large-document checks pass, with seventeen final PNGs
reviewed and real external clipboard delivery in Chromium/Firefox. The stronger
v13 oracle keeps fixture ranges and existing CommonMark profile counts. Rich
preformatted formatting, complete CommonMark conformance and physical devices
remain unclaimed. No parity row or npm version is promoted.
The full unit suite passes 3,335 tests / 238 files, with forty new contracts.
Package/runtime/types/headless/API/corpus/size/retention/site checks pass, but
small-import p95 fails on both current source and a rebuilt previous commit.
Latency certification stays open under unchanged limits; keep npm unchanged.
[Scope and evidence](SERVER_HTML.md#physical-preformatted-breaks-and-native-caret-affinity-2026-11-03-unreleased).

Unreleased empty-heading retention (2026-11-03): safe HTML preserves a heading's
empty text position through both importers. Full units pass 3,295 / 237 files;
five recorded download/native-reader/reopen/typing/history journeys pass across
desktop/mobile emulation, with all fifteen final PNGs reviewed. Packed root/core
and server-runtime contracts pass. Exact native safe-HTML reopens improve to
1,288/1,304; CommonMark body scores and the semantic comparator are unchanged.
The current Markdown boundary table distinguishes seventeen declared body
policies from eight native-model cases. No parity row or npm version is promoted;
new-source cloud certification remains pending. [Contract and evidence](SERVER_HTML.md#empty-heading-text-retention-2026-11-03-unreleased).

Unreleased validation performance follow-up (2026-11-03): immutable wide copies
reuse validated unchanged ranges while checking changed descendants and current
grammar. A 10k-block one-child validation falls from 10,004 cache probes to five;
two unchanged latency/scaling/heap runs pass. Twenty-five new contracts include
240 differential structural edits. Full units pass 3,262 / 236 files; the final
40-test focused run includes one additional nested contract. Twenty-one recorded
desktop/mobile-emulation browser checks pass, with ten representative PNGs
reviewed. Historical retention now validates every snapshot under unchanged
limits. API/schema and CommonMark profiles stay unchanged; no new parity row,
universal speed, physical-device or npm claim. Current-source cloud certification
is pending. [Scope and costs](PERFORMANCE.md#immutable-copy-validation-2026-11-03-unreleased)
and `artifacts/copy-validation-verification-20261103.json`.

Unreleased explicit-focus follow-up (2026-11-03): start/end view focus includes
valid childless text sources without adding model content. The form workshop
clears and explicitly focuses its paragraph, so typing immediately after native
validation fills that same block. A mobile visual audit also finds and fixes
three pixels of touch-handle overlap by reserving the complete gutter. Thirteen
new unit contracts and 26 recorded desktop/mobile-emulation browser checks pass;
the full suite passes 3,238 / 235 files. These do not certify physical devices.
Local performance checks remain unresolved: failures occur on different metrics
and a rebuilt previous-commit control also fails. Keep the unchanged numerical
limits and every result; no clean performance, new parity row or npm claim.
Acceptance at this checkpoint is detailed in [the engineering history](ROADMAP_HISTORY.md) and
`artifacts/explicit-focus-verification-20261103.json`. Dated checkpoint entries
below are historical evidence, not certification of later HEAD changes.

Unreleased clipboard inheritance correction (2026-11-02): whole-node child
copies retain the omitted ancestor's direction without copying hidden text.
Automatic ownership outside the selection becomes a reported fixed snapshot;
explicit child direction and physical alignment remain independent. Native
copy/cut journeys use a visible public-API host and an independent destination;
the final fixture consumes the built package. Linux display-backed clipboard
registration is expanded, but its results must be observed before certification.
This is not universal clipboard parity, a delivered-row promotion or an npm
release. [Contract and limits](HTML_CONTAINERS.md#whole-node-clipboard-inheritance-2026-11-02-unreleased).

Unreleased weak-text verification and reviewed size envelope (2026-10-11): six
additional desktop public journeys pass with independent native controls and
six final screenshots reviewed. The LTR no-strong fallback needs no new engine
or provenance attribute. Register the cases in the normal matrix. Byte-identical
diagnostic output confirms a dependency-neutral feature cost, not duplicated
private modules. Only aggregate capacity changes to measured footprint plus
~0.26 KiB headroom per format; individual/CSS/performance/heap ceilings stay put.
Fresh API/types/performance/size pass. This is not a size optimization, full Linux
certification, an npm release, or a parity-row promotion. PROD-04 stays Partial.
[Evidence and boundaries](HTML_CONTAINERS.md#weak-text-and-reviewed-size-envelope-2026-10-11-unreleased).

Earlier immutable shared-direction indexing (2026-10-11, source `744ac90`): the focused set
passes **81 / four files**, including zero repeated child reads of unchanged
blocks at 1k/100k, mixed-group semantic comparisons and deep nesting. Full units
pass **2,971 / 221**. Fifteen recorded desktop journeys pass: twelve unchanged
public nested audits plus three 100k virtual-view integrations with explicit
viewport checks, offscreen updates and native typing/history. Twelve final PNGs
reviewed. API 411/headless 104/package/types pass; bounded indexed retention stays
within existing limits and is registered in the normal performance command.
An initial server timing failure is retained alongside passing confirmation.
Aggregate size still fails unchanged caps; full Linux and real Safari evidence
are incomplete. PROD-04 and npm remain unchanged, not a delivered-row promotion.
[Detailed boundaries](HTML_CONTAINERS.md#immutable-shared-direction-index-follow-up-2026-10-11-unreleased).

Earlier shared-direction integration (2026-10-11, before the index): live group ownership now
survives fragmented list/move transforms and is projected by the view/exporter;
Yjs supplies stable ownership identity for concurrent first fragmentation.
Focused regression passes **158 tests / ten files**. Four recorded full/partial
clipboard journeys pass in Chromium/Firefox, with independent native targets
and complete undo/redo. Current full units pass **2,963 / 220 files**;
API/headless/package/types pass. The original browser confirmation has 15 passes
/ three failures; trace-guided dependency preloading then passes all twelve
unchanged nested journeys from a forced cold start. Six final PNGs reviewed;
these cases now register in the normal desktop matrix. Windows WebKit clipboard,
incremental huge-document projection and aggregate size
remain open. PROD-04 and npm are unchanged. This is not a new delivered row or
production certification. [Scope and evidence](HTML_CONTAINERS.md#shared-direction-integration-2026-10-11-unreleased).
Historical binding: `artifacts/shared-direction-integration-verification-20261011.json`;
checking it against later index source is not expected to pass.

Historical private shared-direction foundation (2026-10-11, commit `779aabe`): 32 focused Node tests,
exhaustive pinned Unicode classification and 51 bounded native browser checks
pass; all three final PNGs reviewed. Stable full suite passes 2,922 / 218,
plus API/package/headless/size/types. The helper is not wired into the editor or
public API. Six public direction failures remain open, PROD-04 remains Partial,
and npm/ledger are unchanged. See [scope and remaining integration](HTML_CONTAINERS.md#portable-first-strong-foundation-2026-10-11-not-integrated)
and `artifacts/first-strong-foundation-verification-20261011.json`.

Historical live shared-auto audit (2026-10-11, before integration): six failing public toolbar/export
journeys and six passing controls across Chromium, Firefox and WebKit confirm
the nested ownership gap. All twelve complete exact JSON history and native
typing assertions. Twelve representative screenshots reviewed; recordings not
watched. This deliberately red isolated audit adds no passing parity coverage
and PROD-04 stays Partial. See [the acceptance contract](HTML_CONTAINERS.md#public-nested-direction-reproduction-2026-10-11-unresolved)
and `artifacts/nested-direction-real-verification-20261011.json`.
The earlier diagnostics source `3d858ec` now has completed Linux evidence:
2,874 units / 216 files, 760 clean unique browser passes / 16 skips, all jobs
and Pages successful, actual media-event artifact retention verified.
`artifacts/ci-3d858ec-verification-20261011.json` separates repeated preflights
and unproven failed-attempt retention from that coverage. The later runtime
`f457ec3` now completes all jobs and Pages: 2,890 units / 217 files, 763 clean
unique browser passes / 16 skips, plus 67 repeated preflights, no reported retry.
Raw logs and performance evidence: `artifacts/ci-f457ec3-verification-20261011.json`.
Uploaded artifact contents for this run are not inspected. npm and ledger stay
unchanged; this does not resolve the shared-auto failures.

Unreleased source-in-editor improvement (2026-10-11): the known default root
caret repair no longer invalidates untouched Markdown source. Full preceding
content/root metadata must match; authored/custom/copied/serialized blank
blocks remain data, and URL policy is unchanged. The public cross-block sample
passes actual editing, exact undo/redo, source export and safe reader checks in
all three desktop engines. Nine final PNGs plus the initial failure capture
are reviewed, not the videos. The final suite passes **2,890 tests / 217 files**;
packed ESM/CJS root/core, headless, Node/workerd, corpus and framework types pass.
Unchanged performance/heap gates pass at 7.30x / 6.52x / 14.53x against 15x.
Evidence: `artifacts/markdown-caret-verification-20261011.json`. This is a
source-integration fix, not another official CommonMark match or parity row.
New-source Linux certification is still required; npm/ledger remain unchanged.

Current certified runtime checkpoint (verified 2026-10-11): [`e06c6d8` CI](https://github.com/eddolo/fountainjs/actions/runs/37728688811)
passes every Linux job and Pages: **2,872 units / 215 files**, **760 clean unique
browser passes / sixteen skips**, with no reported retries. The 776 unique
cases partition into 748 headless passes / sixteen skips and twelve display
clipboard passes; 67 repeated preflights are counted separately. Evidence:
`artifacts/ci-e06c6d8-verification-20261011.json`.

Unreleased diagnostics now retain failed-attempt browser evidence on retry-pass
jobs and preserve distinct preflight output folders. Three final Windows
recorded Angular journeys pass with selected-media controls present; the earlier
six repeats also pass. Nine PNGs are directly reviewed, not the recorded videos.
The historical `0928289` Firefox retry remains unexplained: Windows successes
and one later clean Linux run are not a root-cause fix. Types, 26 focused units
and two CI retention contracts pass. Evidence:
`artifacts/media-selection-verification-20261011.json`. Full CommonMark,
nested-auto, physical devices and wider parity remain open; npm/ledger unchanged.

Current local runtime follow-up (2026-10-08, Unreleased): omitted HTML
bookmark/anchor identity is now explicitly reported without echoing private
source values. Empty linked/formatted model runs keep their metadata and
wrappers, including widget boundaries; empty links remain non-actionable in
the live view. Three serial recorded desktop conversion-lab journeys verify
file import, typing, undo/redo, JSON reopening and actual JSON/HTML downloads.
The complete local suite passes **2,872 tests / 215 files** and framework types
pass. Current CommonMark scores are unchanged. The performance gate's unchanged
remote ratio fails once at 17.11x, then passes at 10.58x against 15x; both logs
remain evidence, not a hidden retry or relaxed threshold. Source/visual/gate
details: `artifacts/anchor-view-verification-20261008.json`. This is loss
reporting and rendering reliability, not bookmark support or parity completion.

Newer historical Linux checkpoint: [`0928289` CI](https://github.com/eddolo/fountainjs/actions/runs/37725304063)
completes every job and Pages: **2,855 units / 214 files**, **756 clean unique
browser passes + one retry-pass + sixteen skips**. The 773-case partition is
744 clean headless passes + one Firefox Angular retry-pass + sixteen skips,
plus twelve strict display clipboard passes. Sixty-seven repeated preflights
are separate executions. Keep the selected-media-controls retry as a reliability
follow-up; do not describe this as a completely clean matrix or as certifying
later runtime edits. Evidence: `artifacts/ci-0928289-verification-20261008.json`.

Previous clean broad runtime checkpoint (2026-10-08): [`1e90cde` CI](https://github.com/eddolo/fountainjs/actions/runs/37723568273)
passes all jobs, **2,831 tests / 213 files**, and **757 unique browser passes /
16 skips**. The exact 773-case partition executes 745 passes / 16 skips headless
and twelve strict serial display-backed clipboard passes. Sixty-seven additional
preflight executions repeat subsets; they are not extra unique coverage. Package,
types, headless, CommonMark, server runtimes, performance, Lean and Pages pass.
Nine Linux native-source/control/Fountain paste captures are directly reviewed;
source structure and readable code survive, while themes/layout differ. Evidence:
`artifacts/ci-1e90cde-verification-20261008.json`. The skips, six nested-auto
diagnostic gaps, physical-device proof and wider parity remain open. Newer
development-oracle and anchor-report changes require their own verification;
this historical commit's CI must not certify later edits. No npm/row promotion.

Latest verified checkpoint (2026-10-08, Unreleased): `b614858` completes all
Linux CI jobs successfully: **2,753 tests / 209 files**, **721 browser passes /
16 skips**, package/types/headless/Markdown, performance and Lean. Pages also
deploys. The browser skips remain skips, not proof of coverage. Passive Linux
WebKit evidence and directly inspected source-only/Fountain captures confirm
the corrected independent editing reference; the previous raw widget failures
are retained, not silently discarded. Raw logs are in
`artifacts/ci-b614858-{verify,browser,performance}-20261008.log`.

Verified runtime improvement: physical left/right table-column insertion uses
the mounted table's computed direction, not the cell's text override. It handles
LTR, RTL, auto and host CSS, including merged/row-spanning cells. A private
view-owned boundary supports separate toolbar mounting and multiple views;
ambiguous/unmounted layouts are disabled with an explanation. Logical core
`addTableColumn(editor, 'before' | 'after')` remains DOM-free and unchanged.
35 focused tests and **15 recorded Windows desktop journeys** pass; all 30
result captures are visually checked. Splitting five workflows into independent
tests retains the original 60-second limit and every assertion after the
two-core grouped audit timed out. Keep those failures as evidence.
Final ownership uses registered element identity, not CSS class names. Repeat
35 focused tests with custom-class/nested-view cases and three recorded
merged-cell journeys; their six result captures exactly match reviewed images.

The complete new-source Linux matrix certifies those table-side workflows.
Current list work preserves known fixed model LTR/RTL when indenting/lifting
changes the inheritance boundary, including quote and table-cell parents,
remaining nested tails, explicit child direction/alignment and same-type item
identity. Schema/host-filter rejection is atomic. Conversion Lab now exposes
the existing list/quote/alignment controls rather than hiding them. 64 focused
tests, build/package/headless/API/types checks and **12 recorded Windows desktop
journeys** pass; 24 editor and 12 downloaded-reader captures are visually checked.
Public declarations are unchanged. Pure-Node packed ESM/CJS root/core consumers
verify list lift, exact undo/redo and server-HTML round trips without a fake DOM.
The list source now passes its own complete Linux matrix, including 36 structural
preflight journeys. This does not certify subsequent reordering source.
Native mixed-direction list alignment differs by engine (Chromium logical
start, Firefox/WebKit inherited physical left). Compare to each independent
native source; RTL is not an instruction to force physical-right alignment.
Keep the native probe and failed reference/selector recordings.
Current generic moves retain fixed inherited model direction and exact
identity/history. Whole-container keyboard/button moves keep their handle target;
focused/grabbed controls take precedence over stationary hover. Controls and
drop-rule beads follow editor direction, even in an oppositely directed mount.
The dedicated bilingual runbook demo and guide expose whole-block choice through
stable IDs, separate reader preview, JSON/HTML download and explicit export
theme/view-setting limits. 52 focused tests, nine recorded Chromium/Firefox/WebKit
desktop journeys and 57 visually inspected captures pass; package/headless/API/
types and website build pass. Only measured ESM code capacity increases by
0.25 KiB; CJS/entry/CSS/runtime/heap thresholds are unchanged. Keep all red and
cancelled recordings. Complete new-source Linux CI remains required. Evidence:
`artifacts/block-direction-verification-20261008.json`.

PROD-04 remains Partial: shared-auto boundaries removed/reparented by transforms,
host CSS and direction-incapable custom/code blocks, broader RTL reordering,
broader bidi, native mobile/assistive technology and locales remain open.
Native Word direction fidelity and the remaining CommonMark differences are
not certified. npm remains `0.4.0-beta.2`; no ledger promotion or rename.

Native code-reference diagnosis (`a4d3d57`, 2026-10-07, Unreleased): complete
Linux verification passes **2,724 tests / 207 files**, package/types/headless/
Markdown gates, Lean and the unchanged performance limits. Local/remote median
growth is 4.85× / 4.61× versus 15×; retain the preceding 15.11× failure rather
than claiming a runtime performance repair. Browser preflight is still red,
but passive evidence now proves that all three actual Fountain WebKit attempts
type `literal edited`, preserve host focus/editable text caret and undo without
an extra paragraph. Raw/native-Tab-stop-only clones instead place both caret
endpoints inside `contenteditable=false` line-number widgets; eight keydowns
arrive, but no beforeinput/input occurs. Removing tabindex cannot cure that
widget endpoint. This is not missing keyboard dispatch or a Fountain input bug
in this tested workflow; broader code/input reliability remains a separate goal.

Correct the reference with a third, source-only native surface without editor handlers:
same source markup/styles, no PRE Tab stop and no editor-generated line-number
widgets. Real click/End/typing must succeed with an editable caret before its
focus can be used as the editing reference. Keep raw and Tab-stop-only snapshots
and strictly validate the known Linux widget failure; arbitrary native failures
still fail. Actual Fountain text/undo/caret/focus/no-stray-paragraph assertions
remain unchanged. Nine single-worker Windows Chromium/Firefox/WebKit journeys
pass; new source-only controls and changed images are directly inspected.
Full Linux follow-up remains required; no runtime, release or ledger promotion.

Cloud follow-up for `9f56b8b` (2026-10-07, Unreleased): all nine independent
Linux structural-direction/alignment/shared-auto preflights pass; Pages deploys.
The complete unit run is **2,723 passed / one failed**: an ordinary quote gained
an empty DOM attributes object. Restore its existing `['blockquote', 0]`
contract rather than changing the assertion; 39 focused follow-up tests pass.
Performance fails the unchanged local 1,000→10,000 growth cap at **15.11× / 15×**
(0.05 ms / 0.79 ms rounded medians); do not certify it or relax the cap. Lean
passes. WebKit still fails native code insertion before Fountain typing.
New passive key/input/caret diagnostics retain that failing assertion while
allowing actual Fountain typing/undo evidence to be collected. This is not an
editing-oracle replacement or runtime input fix. The older `cdb98b7` full matrix
is now terminal: **689 passed, 16 skipped, two WebKit code-input failures**.
The quote repair and diagnostic follow-up still need complete cloud checks.

Current structural-direction implementation (2026-10-07, Unreleased): optional
validated LTR/RTL/auto attributes now retain list/item, quote, table/row/cell and
definition-list context in both HTML importers, JSON, Yjs and HTML readers.
Children inherit rather than freezing their parent's direction. Whole-node
commands and the table panel change that context with undo. Logical decorations,
physical RTL cell selection and pointer/keyboard resizing work in recorded
Chromium/Firefox/WebKit conversion-lab journeys against independent native
surfaces, including mixed-direction merged/row-spanning cells and actual HTML
downloads. The expanded journey found and fixed cell-direction loss on resize.
196 focused tests / 17 files and all nine Windows browser journeys pass without
retries; ten new/changed screenshots are directly reviewed and 35 are hash-
identical to reviewed predecessors. Videos/traces are retained, not watched.
Build, budgets, types, 409 public declarations, the 98-module headless boundary
and existing CommonMark baselines pass. See the retained verification report:
`artifacts/structural-rtl-retention-verification-20261007.json`.

PROD-04 remains Partial: physical-left/right column insertion and reordering,
list outdent inheritance, inline bidi isolation, unsupported shared-auto wrapper
flattening, arbitrary CSS cascades, native mobile/assistive-technology evidence
and translated locales remain open. Ordinary Markdown/native DOCX report
direction loss; this is not Word bidi fidelity. `4f3a795` passes complete Linux
verification (2,705 tests / 206 files), performance and Lean, but its browser
preflight fails before Fountain typing: removing the native PRE Tab stop also
does not make that separate Linux WebKit control accept input. `411be29` has the
same 4-pass/1-failure preflight outcome; `cdb98b7`'s full browser matrix remains
live as last inspected. The new structural checks have their own cloud preflight
and artifact directory so unrelated input failures cannot erase their evidence.
Complete new-source cloud checks remain required. npm and parity scores are
unchanged.

Current follow-up (2026-10-07, Unreleased): supported inline HTML alignment is
materialized across ancestor wrappers in both importers, including anonymous
wrapper/list/cell text, nearest overrides and explicit inheritance/reset values.
The conversion lab is checked against a separate native surface, with real
typing, Enter, history and actual downloaded HTML reopening. This is not an
arbitrary stylesheet cascade or automatic-direction flattening guarantee.
`cdb98b7` passes complete Linux verification (**2,695 tests / 205 files**),
performance and Lean; its browser job remains live. The preceding `7a01046`
complete browser matrix finishes at **686 passed, 16 skipped, two failed**.
Both failures occur in the untouched native Linux WebKit code-region clone,
before Fountain editing: a focusable PRE owns focus/caret but typing inserts
no text. Keep that observation separate from a second native source-editing
control with only PRE's Tab stop removed. Fountain must still support real
typing, exact caret/focus policy, no stray paragraph and undo. Nine recorded
Windows workflows pass without retries; all nine diagnostic captures are
directly inspected. Linux verification of the new two-control journey remains
required; WebKit now runs it in preflight as well as the full matrix.
The earlier `f1c49ed` browser result is **678 passed, 16 skipped, four failed**:
the code-focus expectation and three-engine Quote-default mismatches, not four
new engine failures. The corrected DOCX comparison passes in all three desktop
engines; all nine captures are directly inspected, with the independent viewer's
known header omission still visible. Full current-source CI is required before
release claims; ledger/CommonMark scores and npm remain unchanged.

Latest follow-up (2026-10-07, Unreleased): the existing optional section module
retains shared `dir="auto"` without guessing a direction for each paragraph.
Recorded Chromium/Firefox/WebKit author/edit/history/reader journeys pass;
76 focused tests / eight files and framework types pass. This is a supported
retained-wrapper route, not certification of flattened automatic contexts.
The completed `14c2ba5` browser matrix reports **678 passed, 16 skipped, one
failed**: Linux Firefox's list-first code text-click fails the editor-root focus
assertion; native RTL preflight passes. `f1c49ed` passes performance/Lean and
deploys Pages, but full units report **2,680 passed, one failed**. Its expected
DOCX Quote defaults now retain the generated native style's explicit physical
left declaration rather than erasing it; full-tree and emphasis assertions
remain. Code-click native-focus diagnosis and complete follow-up CI are still
required. A Windows native baseline now reproduces Firefox's accessible-code
region focus; typing and Fountain undo work. Text-click assertions follow that
isolated native host/region policy while label-click host focus and all
typing/stray-paragraph/undo checks remain. Nine recorded code journeys and ten
CI-policy regressions pass. Linux proof remains required; PROD-04 and
ledger/CommonMark counts stay unchanged, with no npm release.

Latest authored-left checkpoint (2026-10-07, Unreleased): first-party text blocks
distinguish ordinary legacy/default left from an explicit physical-left command
with optional `alignExplicit: true`. The override survives history, Enter,
heading conversion, JSON/Yjs, browser/server HTML and supported DOCX paragraph
projection; Markdown reports its loss. Recorded desktop Chromium/Firefox/WebKit
journeys verify actual text geometry under RTL hosts, inherited-auto HTML readers
and a Fountain reader reopened from exported DOCX bytes. This is not native Word
or native mobile keyboard certification. PROD-04 remains Partial: inherited-auto
flattening, general CSS inheritance, inline isolation, mirrored structure,
broader bidi navigation and translated locales remain. Ledger counts and
CommonMark scores are unchanged; no npm release follows narrow local evidence.

Latest Linux checkpoint (2026-10-07, Unreleased): `d0dc2e7` passes unchanged
performance/heap limits and real Lean integration. The full unit suite reports
**2,664 passes, one release-policy failure** caused by the new independent
mandatory performance job; the corrected guard also rejects seven bypass or
unprepared-job variants. The Linux Firefox baseline selects `א` without
Fountain, proving the previous `בג` assertion was Windows-specific. RTL checks
now require identical native anchor/focus/text endpoints and replacement of the
actual selection, without imposing one platform's Shift-arrow policy. New full
CI is required; PROD-04, CommonMark scores and ledger coverage remain unchanged.

Latest reliability follow-up (2026-10-07, Unreleased): `6b925d1` Linux CI
finishes with **678 browser passes, 16 skips and one Firefox RTL selection
failure**; the previous three comment-copy failures are resolved. Verify fails
local edit scaling before reaching the full unit/type suite; Lean passes.
Weakly owned immutable sizes, tail-first complete equality and single-read HTML
direction are under verification. A native-range guard avoids redundant DOM
selection reconstruction. The local performance gate remains failed, with no
limits loosened. Performance now has an independent mandatory CI job so this
cannot suppress functional evidence. PROD-04 and the ledger remain unchanged;
neither this checkpoint nor narrow local passes authorize an npm release.

Latest direction/focus checkpoint (2026-10-07, Unreleased): optional
paragraph/heading direction and logical alignment work in Node and browser
views. The focused set passes **117 tests / eight files**; recorded RTL,
comment-copy and native-colour journeys pass in all three desktop engines
without retries. The previous `421a329` Linux browser job is now terminal:
**673 passed, 16 skipped, three failed**, all comment-copy after external
checkbox focus. New atom/cell pointer-focus regressions and the explicit-focus
repair address that cause without letting background formatting steal native
field focus. Full current-source Linux CI remains required. PROD-04 remains
Partial; the later authored-left contract is described in
[TOOLBAR.md](TOOLBAR.md). No CommonMark, ledger or npm release promotion.

Latest native-colour checkpoint (2026-10-07, Unreleased): Linux WebKit's plain
page baseline reproduces arrow-induced focus loss without Fountain. A narrow
toolbar guard fixes the native default; Linux preflight passes on `88c541a`.
Other field navigation and unhandled activation/Tab defaults are retained;
native OS picker interaction remains outside headless certification. Complete
local verification passes **2,636 tests / 197 files**, unchanged bundle and
performance limits, plus nine retry-free serial three-engine recordings. All
69 captures are visually verified by exact hashes (68) or direct comparison (one).
The original
all-defaults-unhandled colour unit assertion is deliberately updated to match
the demonstrated workaround, not dropped. Complete browser CI remains pending.
See `artifacts/native-colour-arrow-verification-20261007.json`.
No ledger, CommonMark-score, percentage or npm promotion.

Latest focus checkpoint (2026-10-07, Unreleased): preserve native form-control
focus through formatting and ignore stale external selection-change events,
while keeping explicit logical-selection restoration. The default unit suite
passes **2,635 tests / 197 files**, including four new focus regressions;
framework type checks pass. Threat-family splitting adds five reported tests,
not five new capabilities, and retains all safety cases. Nine recorded Windows
three-engine workflows pass without retries, with 69 visually verified captures
(direct inspection or exact hashes to inspected evidence). Linux native-color
formatting/undo passes, but arrow-focus still fails all retries on Linux;
the full browser matrix did not run. Linux verification (including performance)
and Lean pass on `802f9a5`. See
`artifacts/native-control-focus-verification-20261007.json`. The latest complete local gate
fails server HTML p95 (195.83/1000.72/1862.55ms against 120/500/900ms at
1k/5k/10k); no limits were raised. No ledger or CommonMark-score promotion and
no npm release approval.

Latest import-performance checkpoint (2026-10-07, Unreleased): private,
tree-owned selector compilation preserves complex query/rule behavior while
avoiding recompilation for every element. Bound 256 entries, no result caching,
no global/importer/schema ownership, no dependency/API/budget increase. All
required local checks pass across separate frozen-source runs, including
**2,626 tests / 197 files**, 589.28ms server HTML p95 / 900ms, and twelve recorded
Windows three-engine workflows. All 75 captures are visually verified directly
or by exact hashes; the reader remains a fallback, not original layout.
Initial concurrent timing failure and exact scope are retained in
`artifacts/server-html-selector-verification-20261007.json`. Linux native-color
focus remains open. No ledger, CommonMark-score or npm release promotion.

Latest CI follow-up (2026-10-07, Unreleased): shared-subtree validation, group
matching and equality avoid redundant work without bypassing mutable attribute
validation or schema ownership. **2,623 tests / 196 files** and nine serial,
retry-free Windows three-engine workflows pass. Local/remote scaling is
7.50x/7.55x against unchanged 15x limits, but the complete performance run still
fails server HTML p95 (931.09ms / 900ms). The ambiguous headless JSON-tab selector
is repaired. Linux WebKit color-focus remains open: trace diagnostics show
Windows WebKit uses a text fallback, unlike Chromium/Firefox's native color
input. See `artifacts/shared-equality-verification-20261007.json` for the source
digest and exact visual-review scope. No ledger, CommonMark or release promotion.

Latest blank-line checkpoint (2026-10-06, Unreleased): recorded saved-file use
found and fixed empty paragraphs visually collapsing outside the editor.
Default standalone HTML and the workshop reader preserve a paragraph's own line
height, including empty marks and nested quote/table blanks, without fake text
or model changes. The actual downloaded file is opened in each desktop engine.
**2,619 tests / 196 files** and nine serial three-engine workflows pass. See
`artifacts/html-blank-lines-visual-verification-20261006.json` for measured
geometry and inspected/hash-verified images. This is not native print, identical
themes or physical-device certification; no parity-row or release promotion.

Latest childless-paragraph checkpoint (2026-10-06, Unreleased): exact empty shape
now survives supported HTML and nested Markdown HTML carriers; forged markers
cannot hide source children. The previous DOCX-to-HTML empty-leaf exception is
removed in favor of complete JSON equality. **2,618 tests / 196 files** pass,
with six recorded three-engine input workflows and hash-verified visual evidence
(six new captures directly inspected, 24 block-regression captures previously
inspected). See `artifacts/html-empty-paragraph-visual-verification-20261006.json`.
Blank-line print geometry and arbitrary adjacent-leaf retention remain separate
requirements. No delivered-row, CommonMark-score or release promotion.

Previous block-preservation checkpoint (2026-10-06, Unreleased): registered
unknown block wrappers can retain editable heading/list/table/media/nested
children through the optional `html/inert` adapter. Empty wrapper authoring is
explicit and undoable. Fix canonical saved empty paragraphs triggering an
unsupported-source fallback during document-wide HTML recovery, using existing
protected block slots. Original HTML behavior/CSS remains inert; native JSON
is the complete backup and adjacent text-leaf shape changes remain documented.
The empty-paragraph follow-up preserves childless shape through HTML and nested
Markdown HTML carriers, while refusing forged markers with source children.

Unchanged-source final gate: **2,606 tests / 195 files**, 409 declarations,
packed ESM/CJS, Node/workerd and existing performance limits. Twelve recorded
three-engine workflows pass, no retries. All 24 block captures and 18 raw-source
captures are visually verified directly or by exact hashes to inspected evidence;
the other 39 regression captures are not claimed re-inspected this checkpoint.
See `artifacts/html-inert-block-visual-verification-20261006.json` and
[the contract/public workshop](HTML_INERT_SOURCE.md#registered-block-wrappers).
This advances a partial fidelity area, not the delivered-row count. CommonMark
stays **563 default / 613 strongest opt-in**; no percentage or release promotion.

Previous source-bound URL checkpoint (2026-10-06, Unreleased): preserve HTML
navigation separately from literal Markdown data using optional bounded link
source metadata, with native/canonical reopening and tampered-carrier refusal.
Version-11 semantic verification retains **563 default** and requires **613
strongest opt-in** matches. Raw HTML example 21 is repaired; whole-document
control cases 642/643 now retain navigation, not just bytes. The oracle still
rejects encoded/raw URL aliases. All parity rows/percentages remain unchanged.
Historical evidence below belongs to its own source checkpoint. See
[the complete boundary and evidence](MARKDOWN_DOCUMENT_FLOW.md#link-destination-integrity-and-oracle-correction).

Previous URL frozen complete gate: **2,585 tests / 194 files**, 409 declarations,
packed ESM/CJS and actual Node/workerd (**486 link contracts each**), framework
types and existing performance limits. Evidence:
`artifacts/html-link-origin-complete-gate-final-20261006.log`, with unchanged
682-file source manifest `artifacts/html-link-origin-production-source-final-20261006.json`.
This improves a partial fidelity area, not the delivered-row count.

Final unchanged-source recording: **42 passed** desktop workflows, no retries;
36 fresh link captures directly inspected and 18 raw-source captures verified
against inspected evidence or re-inspected when changed. Videos/traces remain
local. Exact scope: `artifacts/html-link-origin-visual-verification-20261006.json`.
This is not exhaustive editor, physical-device or native Word layout parity.

Previous version-10 frozen complete gate: **2,569 tests / 193 files**, 409 declarations,
packed ESM/CJS, actual Node/workerd (473 link contracts each), framework types
and unchanged performance ceilings. This improves reliability evidence without
promoting a capability row or claiming completed CommonMark/layout parity.

Previous version-10 serial browser recording passes **42** input workflows on Chromium,
Firefox and WebKit, with no retries. The 24 link and 18 raw-source captures are
visually verified (changed images directly; unchanged images by SHA256 against
inspected evidence). This is selected desktop-engine testing, not real-device
IME certification. Videos/traces and failures remain retained locally.

Literal raw-source follow-up (2026-10-06, Unreleased): opt-in script/style/
textarea capture now uses safe editable code carriers, not active HTML.
Literal Unicode and user-applied display formatting survive native/canonical
reopening. Empty inline-code typing preserves identity; recorded Chromium
pointer redirection is fixed. Complete gate: **2,551 tests / 191 files**, 409
declarations, packed ESM/CJS, pure Node/workerd, framework types and existing
performance limits. Nine recorded three-engine public workflows pass; all 18
new raw captures are inspected. Explicit size allowances and retained failures
are documented in [performance](PERFORMANCE.md) and
[the preservation contract](HTML_INERT_SOURCE.md).
HTML parsing/normalization, direct head/body placement and physical mobile/IME
remain distinct boundaries. No CommonMark score, parity row or percentage is
promoted; this source adapter is not original HTML behavior or layout parity.

The final unchanged-source recording additionally passes 36 selected desktop
workflows across three engines, including reverse selections, empty lines,
code keyboard entry, inline deletion, quote exit and history. Fresh raw captures
match the inspected images byte-for-byte; see the roadmap for the recorded log
and visual-verification manifest. This is selected regression evidence, not a
claim that every interaction or physical device has been certified.

Raw-source reliability follow-up (2026-10-06, Unreleased): incomplete HTML tags
could consume all editable Markdown content during optional flow conversion.
Both flow profiles now refuse that projection and retain literal source with
a diagnostic, independently of the report budget. The public workshop exposes
the fallback and the different direct-HTML repair outcome. Complete gate:
2,524 tests / 190 files, packed ESM/CJS and pure Node/workerd, with unchanged
performance limits. Six recorded three-engine public workflows pass; all 15
new source/reader/mobile/diagnostic captures are inspected. The complete gate
precedes only a browser-test first-line click correction; a fresh type check
and the final recording cover it. Evidence and remaining scope are in
[the engineering history](ROADMAP_HISTORY.md) and [the contract](MARKDOWN_DOCUMENT_FLOW.md#unfinished-tag-retention-guard-2026-10-06-unreleased).
No CommonMark count, parity row or completion percentage is promoted.

Production preservation follow-up (2026-10-06, Unreleased): optional server
source tokens and the separate `html/inert` factory retain explicitly registered
unknown inline data without reproducing its behavior. Permanent tests reproduce
and fix a modified-carrier visible-text loss. The Node/Markdown workshop exposes
real editing, token inspection, Markdown/HTML/JSON reopening and a safe reader.
Full gate: 2,507 tests / 189 files, 409 declarations, packed ESM/CJS, pure Node/
workerd, headless types and existing performance/memory limits. Nine recorded
three-engine workflows pass; all 24 new inline captures are inspected. Optional
module size is separately budgeted. See [the contract](HTML_INERT_SOURCE.md).
CommonMark remains 563/652 default and 611/652 strongest existing opt-in. No
parity row or percentage is promoted; physical-device/native export-layout
evidence remains unfinished. Historical prototype notes below are superseded
by the linked production contract, not erased.

Visual verification follow-up (2026-10-06, Unreleased): recorded captures reveal
sticky-header text bleed-through despite passing editor assertions. Shared demo
navigation is now opaque; retain the pre-fix failure and six post-fix three-engine
reader/selection passes. Eighteen inert-inline prototype cases also pass on the
current unchanged source; all prototype captures and six key header captures
are inspected. A 145-assertion private lexical-source experiment distinguishes
parser-input tokens from original Markdown file coordinates. No source API,
universal importer, CommonMark-score or parity-row promotion is made. See
[the remaining boundary](MARKDOWN_DOCUMENT_FLOW.md#lexical-token-boundary-experiment-2026-10-06).

Streaming selection follow-up (2026-10-06, Unreleased): complete gate passes
2,457 tests / 186 files, public/packed/runtime/type checks and unchanged resource
limits after replacing the per-selection full-document leaf table. Four compiled
consumers agree with the previous resolver in 40,588 comparisons each. Fifty-one
recorded desktop regressions pass against identical source hashes. This clears
the current scaling failure, not the entire parity programme; source semantics,
CommonMark scores and roadmap rows remain unchanged. Visual inspection finds a
sticky-header readability issue despite functional passes. See
[scope and retained failures](PERFORMANCE.md#streaming-text-point-lookup-2026-10-06-unreleased).

Schema-owned Markdown follow-up (2026-10-06, Unreleased): opted-in custom nodes
can export through sanitized HTML with explicit reader/metadata diagnostics.
Types, 2,453 tests / 185 files and 18 recorded three-engine real Markdown
edit/export/reopen cases pass on unchanged source; all new captures are inspected.
The three-tag preservation lab is still a prototype. Existing reference-semantic
scores and parity rows are not promoted. The latest serialized complete gate
fails local scaling at 16.85x / 15x after passing format/runtime/size checks;
separate functional passes do not erase it. See
[the scoped result](MARKDOWN_DOCUMENT_FLOW.md#schema-owned-markdown-html-boundary-2026-10-06).

Validator allocation follow-up (2026-10-06, Unreleased): native-model integrity
fixes are retained while primitive ancestry checks and simple repeated-name
content validation avoid redundant Sets. Independent membership/cardinality,
cycle and live-group regressions pass. The serialized complete package gate
passes 2,438 tests / 184 files, packed/runtime/headless/type checks and unchanged
size/latency/scaling/heap limits. This closes the current source's gate failure,
not every historical performance outlier or the wider parity programme. See
[the measured scope and retained failures](PERFORMANCE.md#current-allocation-follow-up-2026-10-06-unreleased).
No row, percentage, CommonMark score or release promotion is made.
The final gate again passes after the browser startup fixture is made explicit;
33 recorded editing plus 18 structural/large-document Chromium/Firefox/WebKit
cases pass with unchanged source hashes and the new editor captures inspected.
The retained initial startup failure is not counted as a pass. Four remaining
unknown-inline HTML examples still lose unsupported identity in edited
canonical output; exact original-source retention is not conformance or
end-to-end fidelity. See [the next preservation boundary](MARKDOWN_DOCUMENT_FLOW.md#unknown-inline-html-after-a-visual-edit-2026-10-06).

Native Markdown follow-up (2026-10-06, Unreleased): surplus and nearest-delimiter
resolution now passes 6,674 generated independent-meaning/source/full-native
reopen checks. A separate caller-schema regression fixes unsupported mark runs
moving supported formatting onto the wrong text. The full package gate passes
2,401 tests / 182 files, including 140 compiled full/partial-schema checks per
ESM/CommonJS/Node/workerd consumer, and unchanged API/size/performance/heap limits.
Six recorded edit/history/download/reopen journeys pass before the schema
follow-up; the final-source repeated batch passes all 18 cases with unchanged
658-file hashes and all 15 first-repeat captures inspected. The later final-source
gate fails the unchanged 5,000-block HTML p95 ceiling (556.19 ms / 500 ms).
A passing standalone GC-traced diagnostic does not explain/close that outlier.
The independent broad desktop matrix finishes with 601 pass / 17 skip / zero
failures and unchanged 658-file hashes. It cannot substitute for the failed
resource gate and predates the subsequent native-model integrity correction.
The earlier 592-pass broad
matrix predates these parser changes. CommonMark scores stay 563 default / 611
opt-in, and all parity-row statuses remain unchanged. See [the scoped evidence](MARKDOWN_DOCUMENT_FLOW.md#partial-schema-delimiter-scope-2026-10-06).

Scrolling/flow-retention follow-up (2026-10-06, Unreleased): the named-status
batch passes eight cases and reproduces WebKit's missed output activation.
Immediate native scrolling replaces the global smooth-scroll rule; 24 repeated
three-engine format/glossary/wrapper/DOCX cases and six original paragraph
journeys pass. A separate 24-case Markdown diagnosis identifies and fixes a
canonical-flow trailing-newline loss, without claiming unsupported wrappers or
changing reference semantics. Seventy-four focused unit and nine recorded flow
journeys pass. Twelve new captures are inspected with camera-induced header
overlap findings retained. The complete package gate passes 2,383 tests / 181
files plus runtime/type/format/resource checks at unchanged limits. The full
cold desktop matrix finishes with 592 passes, 17 explicit skips and zero failures;
all 654 recorded source hashes match. It predates the separate delimiter source
follow-up and does not prove that new change. No row or percentage promotion; CommonMark stays 563 default / 611
opt-in. See [the browser evidence](DOCX_FIDELITY_CHECKPOINT.md#native-control-scrolling-follow-up-2026-10-06)
and [the canonical retention evidence](MARKDOWN_DOCUMENT_FLOW.md#adapter-diagnosis-and-literal-flow-newline-retention-2026-10-06).

Announcement follow-up (2026-10-06, Unreleased): the replacement matrix exposed
an ambiguous glossary-test selector matching import and export announcements.
The retained run was interrupted with unchanged source hashes. Named status
regions and an explicit readiness assertion pass nine UI plus 13 conversion
cases; subsequent browser results and the new complete gate are recorded above. No row or
percentage promotion. See [the evidence](DOCX_FIDELITY_CHECKPOINT.md#separate-import-and-export-announcements-2026-10-06).

Cold-cache recovery follow-up (2026-10-06, Unreleased): the wrapper reload is
reproduced with a private new Vite cache, then the original three-engine journey
passes after pre-optimizing its lazy parser dependencies. Six editor images are
inspected, and the new cold-audit configuration passes 12 recorded journeys,
including complete-document format-selection and DOCX handoff checks. Eighteen
additional scoped UI images are inspected with visual findings retained. The
literal cold-import command also passes all three projects. The complete serial package gate
passes 2,373 tests / 181 files plus runtime/type/format/resource checks without
limit increases; the original WebKit output-selection failure remains open.
The original broad matrix remains failed, and row coverage is unchanged. See
[the evidence](DOCX_FIDELITY_CHECKPOINT.md#cold-cache-html-recovery-follow-up-2026-10-06).

The replacement full cold-cache desktop matrix was interrupted after the
selector failure above, with all 653 source hashes unchanged. A new full matrix
remains required.
No broad browser/parity claim is promoted while that run is incomplete.

Headless-file readiness follow-up (2026-10-06, Unreleased): the unchanged broad
desktop matrix has 583 passes, 17 skips and three failures. The demo now exposes
real file-import readiness and rejects stale asynchronous results/errors; eight
UI ownership cases plus 13 conversion cases pass. The recorded three-engine
handoff follow-up passes, not a whole-browser pass. The newer complete package
gate and scoped reload fix are documented above. WebKit scrolling and visual
findings remain open. No row or percentage
promotion. See [the evidence](DOCX_FIDELITY_CHECKPOINT.md#headless-file-readiness-follow-up-2026-10-06).

Read-only task follow-up (2026-11-10, Unreleased). Issue and task previews expose
read-only textbox semantics. Saved checkboxes retain their checked state and
leave the tab order. When a plugin refuses a task edit, the browser checkbox
returns to the committed value. Six recorded editor/reader journeys and 12
automated accessibility states pass across Chromium, Firefox and WebKit.
Axe leaves workflow navigation contrast for manual review. Screen-reader
and physical-device verification are still open.

Configuration-control follow-up (2026-10-06, Unreleased): named non-modal forms,
instance-local trigger ownership, native field key behavior and mutation-safe
external focus now have recorded keyboard/source-retention evidence. Visual
review found and fixed low-contrast hover labels and clipped desktop Link/Find
controls. The 33-case pre-layout batch and six-case final layout/focus/hover
batch pass. The final 72 interactive states pass automated behavior/rule checks:
66 axe states and six empty-sandbox DOM-only readers, with manual findings in
66 states. All 72 final panel/reader images have now been inspected, retaining
Firefox sticky-header overlap, faint WebKit placeholders and narrow checkbox
spacing as follow-ups rather than issuing a blanket visual pass. The
complete serial package gate passes 2,365 tests / 180 files with compiled,
headless, framework, type and resource checks. The new 603-case desktop matrix
is separate and subsequently finished with three failures, as above.
Keep 58 Delivered, seven Partial and two Host
boundary rows (67 total); no row, percentage or release promotion. See
[the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#configuration-panels-and-external-focus-follow-up-2026-10-06).

Keyboard/source-safe accessibility follow-up (2026-10-05, Unreleased): contiguous
linked text keeps one view anchor without changing source/export; code regions
support keyboard browsing and deliberate source entry/paste without editing an
old paragraph range. Recorded native paste also exposed and fixed automatic
linking inside code. The frozen focused batch passes 25 checks / two explicit
non-Chromium clipboard skips. Initial main-document accessibility passes 36
states, all retaining incomplete/manual checks; menus, readers, screen readers
and physical devices remain open. The complete serial package gate passes
2,345 tests / 178 files plus runtime/type/resource checks. The retained earlier
performance failure was not hidden or given a higher limit; the full recheck
passes server HTML p95 at 64.98 ms against 120 ms. The current catalogue has 58 Delivered,
seven Partial and two Host boundary rows (67 total), not a measure of effort
remaining. No row, release or whole-matrix status is promoted. See
[the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#keyboard-and-source-safe-accessibility-follow-up-2026-10-05).

Accessibility follow-up (2026-10-05, Unreleased): the initial 12 Chromium page
states all fail automated checks. Table resize values now exist before use and
follow preview/cancel/history. Actual keyboard/pointer use found focus theft and
stale queued selection synchronization; the bounded fixes pass six recorded
three-engine table cases and 65 focused table/view/toolbar units. All six final
table captures were inspected. Contrast, target sizes and accessible names are
being checked in the public routes, with no rules disabled. This is not WCAG or
screen-reader certification, and PROD-03 stays Partial. The earlier 2,325-test
gate below predates this accessibility work. See
[the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#accessibility-and-table-control-follow-up-2026-10-05).

### Homepage suggestions and live output — 2026-11-29

The homepage keeps the multiline textbox focused while mention, emoji and
slash-command options are available. Its active descendant refers to the
selected option. A search with no matches exposes a status message and
Escape leaves the typed query intact. The live document output is keyboard
focusable and handles scrolling inside the panel, including Page Down,
Page Up, Home, and End in WebKit. The same audit also corrected contrast,
review list semantics, comparison links and visible control names.
[WAI-ARIA textbox and active descendant rules](https://www.w3.org/TR/wai-aria-1.2/#textbox).

All 24 homepage states on one build returned zero axe-core violations and
passed their behavior checks. The matrix covers Chromium, Firefox, and
WebKit at 1,280 and 390 CSS pixels. Each engine also verified that Tab
leaves the focused output panel. The report retains incomplete contrast
and label-content checks for manual review. Screen readers and physical
devices still need their own checks. [Results and build fingerprints](../artifacts/suggestion-accessibility-20261129/summary.json).

The public playground now lets keyboard users enter the visible contextual
toolbar with Alt+F10. In Chromium, Firefox, and WebKit, a selected heading
received formatting through the keyboard, navigation skipped a hidden
control, and Escape returned focus with the text selection intact. The
same shortcut opened the empty-block toolbar. Escape events carrying the
browser composition flag passed through.
[Contextual toolbar keys](TOOLBAR.md#contextual-toolbar-keyboard-behavior).

The shared React suggestion picker now disappears when focus moves to
another field. The public playground regression checks that the other field
keeps focus, the editor clears its active option and retains the query, and
typing in the editor again can reopen results and apply a command.
[Suggestion menu keyboard behavior](TOOLBAR.md#suggestion-menu-keyboard-behavior).

To reproduce on a locally served site build, run
`scripts/check-browser-interactive-accessibility.mjs` with its HTTP origin,
output directory and pinned axe-core bundle. Pass
`chromium,firefox,webkit` and
`suggestion-mention,suggestion-emoji,suggestion-slash,suggestion-empty`
as the final two arguments. [Oracle setup](../scripts/prepare-accessibility-oracle.mjs).

### Comment keyboard and touch controls — 2026-11-29

The Conversion Lab audit reproduced missing form names, focus loss after
Cancel, and touch targets under 44 CSS pixels. New-comment and edit forms now
close with Escape and return focus to their buttons. Reopening a new comment
keeps its draft. Formatted replies start with a caret inside the empty
paragraph, so the first typed text uses the selected mark.

All 18 comment states passed the scoped axe-core and interaction checks in
Chromium, Firefox and WebKit at 1,280 pixels and at 390 pixels with a coarse
pointer. Axe marked emoji reaction labels for manual review. Their accessible
names contain the visible glyphs. Screen-reader and physical-device checks
remain open. [Results and build fingerprints](../artifacts/comment-accessibility-20261129/summary.json).

To reproduce, run `scripts/check-browser-interactive-accessibility.mjs` from
the repository root with a local Vite origin, an output directory, the pinned
axe-core bundle, `chromium,firefox,webkit` and
`comment-new,comment-reply,comment-edit`. The audit opens the existing Word
typography fixture through the Conversion Lab.

A follow-up on source `f7923d2038fd` passed all 18 comment states again. The
same source passed 12 browser workflows for creating, editing and replying to
formatted Word and Writer comments before export and reopen. A shared
Conversion Lab session also preserved the three drafts and their undo histories,
the Word comment anchor, Writer's pending deletions and the EPUB chapter and
chart content. Run the [mixed-format browser test](../tests/browser/conversion-mixed-formats.spec.ts)
on Chromium, Firefox and WebKit to reproduce the joint workflow. The scoped
browser evidence leaves physical devices, screen readers and full release
qualification open.

The November 30 review build also repairs focus when a new comment is
submitted with the keyboard. The draft keeps focus while it posts. When
the composer closes, focus returns to **New comment** if the author stayed
in the form. The delayed-provider check exercises moving focus elsewhere
before the response arrives. The 18 comment accessibility scenarios passed
again, including separate Escape and Cancel checks, and the mixed Word,
Writer and EPUB session passed in each desktop engine.
[Delayed provider](../tests/browser/comment-provider.spec.ts) ·
[Keyboard posting and native exports](../tests/browser/docx-research-workflow.spec.ts) ·
[Build size](BUILD_SIZE.md#optional-publishing-adapters-in-a-browser-application)

The frozen `12bd48b2f6c5` package and production-bundled site passed 100
Playwright cases in Chromium, Firefox and WebKit. The run includes 18 scoped
axe and interaction states for comment creation, formatted replies, and
editing at desktop and touch-emulated widths. The mixed-format journey
preserved independent editing history and reopened exports for DOCX, ODT
and EPUB in each engine. The package checks also verified adapter isolation
and independent DOCX interoperability. The unit sweep passed 7,642 of 7,643
cases on its first run. The retained collaboration epoch check timed out
waiting for its state transition, then passed with all 35 cases in its file
on a separate run. Screen-reader and physical-device results remain open.
[Mixed-format journey](../tests/browser/conversion-mixed-formats.spec.ts) ·
[Cumulative build measurements](BUILD_SIZE.md#optional-whiteboard)

After the shared editor changed how it maps text inserted with a new mark,
all 18 comment states passed again in the local development build based on
`342a26f66a4b`. This follow-up specifically rechecked typing in an empty
formatted reply, Escape and Cancel, focus restoration, live-region markup,
and touch target size. The 100-case publishing result belongs to `12bd48b2f6c5`.

The local `80737138a891` build passed all 18 comment states again with no
automated violations. The 390-pixel screenshots show a visible focus ring
and italic text on the first typed reply. Emoji reaction labels still require
manual assistive-technology verification. The same build passed the mixed
DOCX, ODT and EPUB journey in all three engines. Each draft kept its undo
history, and reopening the exports verified the Word comment anchor, Writer
deletions, and EPUB chapters and chart. [Cumulative package size](BUILD_SIZE.md#cumulative-package-size-at-80737138a891).

### Whiteboard keyboard and touch controls — 2026-11-30

The launch board returns focus to the rich-card dialog opener after Escape
and Cancel. The inline document editor shows its own keyboard focus ring,
and its toolbar compensates for canvas zoom on coarse pointers. Opening an
approval control brings it to a usable zoom and Escape restores the overview
and its opener. Tapping the focused approval button in WebKit keeps the
zoomed view until the user leaves the control.

All 18 states passed in Chromium, Firefox, and WebKit. The audit reported
zero automated violations and retained manual contrast flags for layered
canvas elements. Actual screen-reader announcements and physical-device
interaction remain open.

Run the [interactive accessibility audit](../scripts/check-browser-interactive-accessibility.mjs)
against the local demo with the pinned axe-core bundle and select
`board-rich-card,board-custom-control,board-document`. The audit checks both
1,280 CSS pixels and a 390 CSS pixel touch-emulated viewport.

Current audit status: the recorded 585-case desktop matrix finished with 568
passes, 15 explicit capability skips and two failures: Firefox's comment-reader
capture and WebKit's initial JSON-pane read before editor initialization (not
demonstrated export loss). Bounded snapshot ownership and actual-document
readiness changes have 33 focused unit passes and 18 recorded follow-up passes
(three repeats per desktop engine), with 12 representative captures inspected.
The new complete serial local gate passes 2,325 tests / 176 files, including the
compiled runtimes, type and resource gates. It is not an updated broad browser
pass; no production, release or parity status is promoted. See
[the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#source-owned-quote-appearance-and-desktop-audit-2026-10-05).

Desktop/DOCX audit (2026-10-05, Unreleased): source-owned quote borders and
indentation no longer acquire a second container decoration; borderless native
quotes stay borderless. Complete caption/history/re-export contracts pass. The
serial local gate passes 2,322 tests / 175 files, with compiled no-DOM quote
oracles. All nine final three-engine quote/caption images were inspected. The
195-pass broad Chromium run predates this final quote change; focused six- and
three-pass batches cover that change, not the full production matrix. Broader
current-tree verification is assessed separately. Preview header omissions,
native Word layout, full CommonMark and physical-device evidence remain open.
No delivered-row or percentage promotion. See
[the evidence and bounded size cost](DOCX_FIDELITY_CHECKPOINT.md#source-owned-quote-appearance-and-desktop-audit-2026-10-05).

Mixed-table source follow-up (2026-10-05, Unreleased): pristine pipe tables now
survive optional document-wide HTML source conversion, preserving original
subtrees, reference marks, alignment and complete defaults with refusal guards.
The local gate passes 2,315 tests / 174 files and compiled no-DOM contracts. Six
paired desktop journeys pass, with 21 table images plus six reader checkpoints
inspected. Reader spacing differs from the static reference; physical-device,
full CommonMark and general format/layout evidence remain open. Profiles stay
563 default / 611 opt-in; no row/% or release promotion. See
[the contract](MARKDOWN_DOCUMENT_FLOW.md#protected-markdown-tables-2026-10-05).

Markdown block-atom follow-up (2026-10-05, Unreleased): protected standalone
images/dividers now work in the supported optional whole-document HTML source
route. Browser use also exposed and fixed ambiguous workshop Save/Reopen
selectors. The full local gate passes 2,298 tests / 173 files and compiled
ESM/CommonJS/workerd contracts. CommonMark stays 563 default / 611 opt-in; full
conformance and general raw-HTML/format layout remain unfinished. No delivered
row, percentage or release promotion. Three recorded desktop-engine workflows
pass with all 18 final images inspected; responsive fit is not physical-device
certification and reference/native image alignment still differs. See
[the contract](MARKDOWN_DOCUMENT_FLOW.md#protected-markdown-block-atoms-2026-10-05).

Table-text follow-up (2026-10-05, Unreleased): supported base/conditional text
now uses the existing native cascade with Word absolute table toggles and nested
context isolation. Normal/default precedence is explicitly unverified. The full
local gate passes 2,283 tests / 172 files, with 407 declarations and 88 headless
modules. Six recorded workflows pass and all 30 new images were inspected. Native
Word appearance and FORMAT-05 remain open; no row or percentage promotion. See
[the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#table-owned-text-formatting-2026-10-05).

Table-style follow-up (2026-10-05, Unreleased): supported inherited/conditional
cell appearance now survives actual editing/history/export/reopening as direct
declarations. Six recorded desktop workflows pass and all 30 images were checked;
2,267 behavioral tests pass. One full-check performance attempt failed at 16.89x
remote growth; the isolated rerun passed at 9.39x against the unchanged 15x limit.
Native rendering remains unavailable; independent previews miss conditional
source rules and do not certify Word appearance. Table text, row/RTL/native
layout and FORMAT-05 remain open. No row, percentage or release promotion. See
[the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#inherited-and-conditional-table-appearance-2026-10-05).

Row-repeat follow-up (2026-10-05, Unreleased): supported Word repetition now
survives independently of cell roles, with a separate author control and no
invented header fill/emphasis. Real browser use also exposed and fixed explicit
empty text/run-mark loss on native DOCX reopening. The final full gate passes
2,235 tests / 169 files; 18 targeted recorded desktop checks pass, and all 27 new
captures were inspected. Native Word rendering, third-party save retention,
broader styles/layout and FORMAT-05 remain open. No row or percentage promotion.
See [the checkpoint](DOCX_FIDELITY_CHECKPOINT.md#row-repetition-and-empty-run-retention-2026-10-05).

Cleared inline-flow follow-up (2026-10-05, Unreleased): a failing save/reopen
regression exposed loss of the empty unmarked caret leaf. The canonical carrier
now retains it without changing childless flows or normal paragraphs. The serial
complete gate passes 2,206 tests / 167 files; Node/workerd check both empty shapes.
The public workshop supports actual reopening and continued editing. Independent
Windows WebKit event-authored clipboard failure remains a production-evidence
limitation, not a passed Safari integration. No delivered row or percentage is
promoted. See [the flow contract](MARKDOWN_DOCUMENT_FLOW.md#optional-anonymous-inline-flow-2026-10-05-unreleased).
The final recorded combined run passes 14 journeys with one explicit Windows
WebKit clipboard exclusion, and all 22 new retention/clipboard/reader/control
images were inspected. This does not resolve physical-device or Safari evidence.

Anonymous HTML flow follow-up (2026-10-05, Unreleased): the explicit
`HTMLFlowExtension` retains anonymous inline content without inventing a
paragraph. The linked-whitespace sample now has two editor/reader paragraphs,
matching strict reference geometry at desktop and narrow widths in recorded
Chromium/Firefox/WebKit editing/Enter/delete/undo journeys. Native and canonical
reopening pass in Node/workerd; the opt-in reference score remains 611/652.
No row or completion percentage is promoted, and this does not certify wider
HTML, native Word, page or mobile/IME fidelity. See
[the contract](MARKDOWN_DOCUMENT_FLOW.md#optional-anonymous-inline-flow-2026-10-05-unreleased).

Web Component forms (2026-09-08, Unreleased): opt-in native FormData submission,
reset, state-restoration handling and fieldset disabling now have a public
workshop and cross-browser journey. Whole-document value updates also retain
root metadata correctly. Required/custom validity, label activation and actual
autofill/session-restoration certification remain open; see
[WEB_COMPONENT_FORMS.md](WEB_COMPONENT_FORMS.md).

Whole-document HTML scopes (2026-09-08, Unreleased): optional root conversion
removes the paragraph-local scope limitation while retaining Fountain's model
and safety defaults. A separate 599/652 combined-container reference profile is
required alongside the unchanged older profiles. This is semantic evidence,
not full CommonMark or pixel-layout parity: repaired whitespace paragraphs
remain a documented visual gap. See [MARKDOWN_DOCUMENT_FLOW.md](MARKDOWN_DOCUMENT_FLOW.md).

Optional HTML-container retention (2026-09-08, Unreleased): the modular schema can
preserve safe section wrappers and supported attributes instead of flattening
their structure. It adds 26 separate reference-semantic and 26 source checks,
not a reclassification of default CommonMark results. Public opt-in, actual
editing and reader evidence are described in [HTML_CONTAINERS.md](HTML_CONTAINERS.md).
The follow-up adds explicit section authoring, property controls and a reader
snapshot, plus fixes for block-only import children and plain-text clipboard
line breaks. This does not establish complete HTML, CSS, authoring UI or product
parity; automatic empty-wrapper interaction and general wrapping remain open.

Typed glossary DOCX handoff (2026-09-08, Unreleased): terms and descriptions now
export as versioned Word controls and reopen from validated visible content.
Nested definitions, supported rich blocks and external edits retain their roles;
unknown controls and incompatible host schemas have explicit readable fallbacks.
See [evidence and remaining limits](DOCX_GLOSSARIES.md). Native Word page layout,
complete third-party save retention and full form support are still open.

Word content-control correction (2026-09-08, Unreleased): supported visible
content inside Word controls now imports instead of disappearing, including
nested controls inside table cells. Control semantics remain explicit losses,
and the public conversion page shows those messages. Independent producer and
browser evidence are documented in the [control audit](DOCX_CONTENT_CONTROLS.md);
native Word page fidelity and complete form/glossary round trips remain open.

Source-recovery audit (2026-09-08, Unreleased): fixed synthetic code terminators
leaking into code buffers. The optional structural adapter now has an independent
580/652 CommonMark semantic regression profile checked with LF and CRLF, plus
separate exact-source retention. Existing 563/579 profiles and the neutral
comparator remain unchanged. This is a correctness/coverage improvement, not
completed CommonMark or product parity.

Definition-list structure (2026-09-08, Unreleased): native terms/descriptions now
retain distinct editable blocks through HTML and opt-in Markdown handoff. Shared
server/browser projection, pair insertion, contextual removal, undo and explicit
format warnings replace the earlier paragraph-flattening fallback for supported
lists. See [contracts and verification](DEFINITION_LISTS.md). This does not change
the CommonMark score or establish complete format fidelity or product parity.

HTML loss visibility (2026-09-08, Unreleased): standard wrappers removed by schema
fallback now report that loss; registered containers are not falsely flagged.
Public conversion output stays fully accessible in a keyboard-scrollable panel.
This improves reporting/UX, not structural fidelity or the CommonMark score.
That audit's definition-list gap is addressed by the subsequent work above.

Registered-wrapper correction (2026-09-08, Unreleased): custom HTML container
rules no longer falsely reject generated hard breaks after trying an incompatible
content shape. Only accepted parse attempts contribute preservation evidence.
Nested section editing and HTML reopening pass across three engines. This repairs
the modular import path; it does not establish full HTML fidelity or parity.

Task-source recovery (2026-09-08, Unreleased): optional HTML/Markdown source
projection now verifies complete task-list subtrees and checked state. Nested
tasks remain structured; raw-text flattening or changed task content rolls back
to inert source. This is Fountain/GFM-extension retention, not CommonMark
conformance or completed parity. See the source-boundary audit for evidence.

Inline-object recovery (2026-09-08, Unreleased): the explicit source adapter now
preserves supported inline objects and their data through editable block
structures, while retaining inert rollback if preformatted projection would
flatten them. Full-structure/source reference contracts increase from 24 to 38;
the 563/579 corpus scores remain unchanged. This is interoperability progress,
not full HTML fidelity or completed parity.

Plain hard-break recovery (2026-09-08, Unreleased): parser-generated break tags
and renderer line feeds now remain distinct through explicit source projection,
including nested lists/quotes and preformatted scopes. Reference checks increase
to 58 preformatted and 24 full-structure/source contracts. This is not an increase
to the 563/579 corpus scores or a claim of completed Markdown/editor parity.

Recursive source recovery (2026-09-08, Unreleased): the optional Markdown/HTML
adapter now uses parser-derived list/quote events, including ordered starts and
tight/loose item boundaries. Reference checks cover both exact preformatted
content and complete nested structure outside pre. Custom attributes, modified
projections and unsupported atoms remain explicit refusals. This is progress on
the remaining HTML/Markdown boundary, not full conformance or completed parity.

Opaque code labels (2026-09-08, Unreleased): previously rejected long/quoted
labels now remain safely serialized string metadata. Fence decoding order and
canonical escape retention are corrected, and prototype-like labels no longer
crash the highlighter. Thirty-four new complete reference/source/canonical
contracts pass without changing the 563/579 corpus baselines. Long visual labels
wrap and expose their original spelling; no full parity claim follows from this.

Code-language fidelity (2026-09-08, Unreleased): browser/server HTML import now
preserves full supported labels such as `c++`, `c#` and `my.dsl` instead of
truncating them. Full check passes 1,515 tests / 119 files. Unsupported CommonMark
fence info and broader structural conversion remain open; no parity score bump.
The three-engine public conversion/source/reader journey and separate recorded
run passed, with the C++ reader and recording overview visually inspected.

Text-block source recovery (2026-09-08, Unreleased): opt-in mixed Markdown/HTML
projection now covers direct ATX/Setext headings and fenced/indented code, with
syntax-derived wrappers and code terminators. Twenty-four LF/CRLF reference-code
and source contracts pass; outer-div mismatches and nested lists/atoms remain
open. Full check passes 1,503 tests / 118 files, including compiled Node/workerd.
This does not change the 563/579 corpus baselines or establish complete parity.
The expanded conversion/edit/undo/file/reader journey passed Chromium, Firefox
and WebKit; a separate recording and desktop/mobile layouts were inspected.

Paragraph-source recovery (2026-09-08, Unreleased): four cross-paragraph HTML/pre
fixture kinds now retain exact code text via a separate explicit adapter and demo
option. Eight LF/CRLF checks include two complete reference-structure matches;
outer-div mismatches, structural nodes and atoms remain open. Full check passes
1,484 tests / 117 files. Existing 563/579 corpus semantic baselines are unchanged.
The expanded editing/undo/file-reopen/reader journey passed in three desktop
engines; recorded conversion/editor/mobile-reader layouts were inspected.

Paragraph provenance implementation (2026-09-08, Unreleased): an optional lazy
flow context exposes direct paragraph syntax, raw tags and physical line breaks
without host callback replay. This advances the source-aware adapter boundary;
it does not increase the 563/579 semantic baselines or complete CommonMark.
Full check: 1,466 tests / 116 files; three-engine editing/reopen regression and
recorded visual inspection passed. No new end-user conversion is claimed.

Whole-container Markdown boundary audit (2026-09-08): eight pending fixtures and
48 fallback/source checks now protect the unsupported preformatted flow cases.
An executable collision proof establishes that earlier parser provenance is
required. No runtime change, new semantic match or parity percentage increase.
[Boundary evidence and implementation plan](MARKDOWN_FLOW_PROVENANCE.md).

Firefox audit follow-through (2026-09-08): the apparent selection failure was
an invalidated interaction across a page reload, established from the original
trace. Stable-document guards now detect that condition without hiding editor
failures. Nine isolated three-engine repetitions and a separate recorded Firefox
journey passed; editor and reader layouts were visually checked. Full sequential
check: 1,451 tests / 115 files. No selection
engine change or new parity claim is justified by this result.
[Evidence and limitations](BROWSER_AUDIT_RELOADS.md).

Preformatted newline correction (2026-09-08, Unreleased): streaming CRLF and
initial-LF rules now respect protected text positions, empty slots and Markdown
formatting boundaries. Full clean check: 1,447 tests / 114 files; 76 paragraph
reference/source contracts, with default 563 / block+inline 579 unchanged.
The recorded journey and visually inspected editor/reader/mobile layouts retain
the exact three lines and indentation. Chromium/WebKit passed; Firefox had one
partial-selection/paste failure under load before three isolated passes. That
failure was subsequently traced to a page reload, as documented above. See the
[historical evidence and remaining limits](ROADMAP_HISTORY.md).

Preformatted paragraph follow-through (2026-09-08, Unreleased): source-tagged soft
breaks now survive closed text-only pre scopes as code line breaks. HTML newline
handling and plain-text code exports are reported; text attributes/marks remain
in JSON. Cross-paragraph scopes, atoms and active/foreign raw text retain explicit
fallbacks. Full local check passes 1,429 tests / 114 files, including compiled
Node/workerd and package/API/headless/performance gates. Sixty-two reference/source
cases and 1,304 corpus source checks accompany the three-engine editor/file/reader
journey. Baselines remain 563 default / 579 block+inline; no claim of full conformance.
The recording test passed and editor/reopened-reader/narrow-screen frames were
visually inspected. This does not certify physical-device input or arbitrary HTML.

Tight-list recovery follow-through (2026-09-08, Unreleased): direct list paragraphs
now receive source-derived tightness context instead of always adding an HTML p
wrapper. Nested containers and opaque blocks retain their own scope. Full local
check passes 1,409 tests / 113 files, compiled Node/workerd, API/headless and
performance gates. Thirty-eight reference/source cases and 1,304 source-retention
checks accompany three-engine editing/file/reader journeys. Empty-item/comment
identity differences and raw-text recovery remain open. No conformance inflation:
the established default 563 / block+inline 579 semantic baselines are unchanged.
The extended recorded journey passed; editor/reopened reader and narrow-screen
views were visually inspected. This is not physical-device input certification.

Paragraph HTML implementation (2026-09-08, Unreleased): an additive, default-off
block-returning paragraph adapter now recovers embedded paragraph/heading/quote
tags without forcing block nodes into inline content. Seventeen unit cases,
eight reference/source contracts and 1,304 unchanged-source cases cover the new
path; the editor/file/reader journey passes Chromium, Firefox and WebKit.
The tight-list wrapper issue is addressed above; experimental demo/documentation
retain raw-text limitations. Existing 563 default / 579 block+inline semantic baselines
are unchanged. This is concrete boundary work, not completion of the programme.
Full local check: 1,391 tests / 113 files, with compiled Node/workerd recovery,
headless/API and performance gates passing. Recorded editor/reopened reader and
narrow-screen views were visually inspected; the recording test passed.

CommonMark evidence audit (2026-09-08, Unreleased): projection version 9 corrects
the comparison of paragraph/heading formatting scopes, recognizing example 167
which the engine already imports correctly. Opt-in HTML now locks 579/652;
default remains 563/652. Twenty semantic/source contracts and ten injected losses
guard the normalization. Two inline-block HTML cases remain explicit literal
fallbacks, not new conformance. No runtime feature or package API changed.

Latest follow-through (2026-09-08, Unreleased): the issue workflow exposes the
existing HTML-table preservation route and imports supported table structure
when reopening Markdown. Six new pure-Node host-policy checks; full local check
passes 1,374 tests / 112 files. Headerless/mixed cells, spans, paragraphs and bold
rendering survive source/file/reader handoff in Chromium, Firefox and WebKit,
including undo/redo of file replacement. No new engine API, bundle ceiling or
CommonMark conformance promotion. Pipe-format losses remain explicit.

Latest follow-through (2026-09-08, Unreleased): browser paste and pure-Node HTML
import retain supported inline formatting across block wrappers, lists and table
groups/rows/cells, including nearer color overrides. Twenty-four added cases
bring full `pnpm check` to 1,368 tests / 111 files. Three desktop browser journeys
verify server import, pasted rendering, editing/undo and Markdown file handoff;
recorded original/editor/reader/mobile views were inspected. Public API and bundle
ceilings are unchanged (ESM 1369.8/1370 KiB; CJS 1138.8/1139 KiB).
The CommonMark baselines remain 563 default / 578 opt-in HTML matches out of 652.
Arbitrary CSS cascades/resets and headerless-table pipe-Markdown fidelity remain
open, explicitly documented boundaries—not new conformance matches.

Latest follow-through (2026-09-08, Unreleased): a real-world workflow hub now
surfaces the issue editor directly from the demo gallery and adds a Todoist-style
task workspace. Independent task documents/history, host metadata, reader preview
and local Markdown handoff are exercised, not whole-product replacement claims.
Markdown table escapes and strikethrough boundaries now preserve literal text
across 420 text/mark/container combinations and ten captured GitHub fixtures.
Full local verification: 1,344 tests / 110 files; six Chromium/Firefox/WebKit
journeys passed, plus separately recorded and visually inspected issue/task
journeys and narrow-screen captures. Public API and bundle budgets are unchanged.
CommonMark remains 563/652 default matches (72 pending, 17 intentional); neither
this demonstration work nor the targeted GFM fixes close the parity programme.
These changes are on the development website, not the immutable beta.1 tarball.

Latest follow-through (2026-09-07, Unreleased): literal text LF/CR survives
Markdown save/reopen without becoming spaces or structural blocks, including
multiline code marks. Full local verification passes 1,303 tests / 109 files;
twelve exact-character oracle checks supplement the unchanged CommonMark
classification. The three desktop engines exercise edits/history/file handoff
and actual line geometry; recorded desktop/mobile reader captures were inspected.
This closes a concrete retention bug, not full Markdown or export parity.

Latest repair (2026-09-07, Unreleased): canonical Markdown now protects literal
delimiter/address text from becoming formatting, math atoms or new links on
reopen. Full local verification passes 1,284 tests / 108 files; Chromium,
Firefox and WebKit exercise visual edits, history, file handoff and reader
retention, with an inspected Chromium recording. This repairs an actual
interchange loss without promoting any CommonMark baseline classifications.

Current follow-through (2026-09-07, Unreleased): bare-address autolinking is now
an explicit import choice rather than mandatory syntax. The opt-out passes 566
reference comparisons while default scores stay unchanged. The headless demo
and Chromium/Firefox/WebKit DOCX handoff checks, plus a recorded Chromium journey,
exercise plain-address and explicit-link retention. This is a Markdown compatibility increment, not
full CommonMark certification; see [the engineering history](ROADMAP_HISTORY.md).

Latest verified increment (2026-09-07, Unreleased): root Markdown reference
definitions (standalone or immediately before content) retain source and lookup precedence through unrelated edits and
block movement/deletion. The issue workflow demonstrates visual editing,
undo/redo, raw-source fidelity, read-only preview and local download/reopen.
Evidence: 1,253 unit tests / 106 files in `pnpm check`, nine Chromium/Firefox/
WebKit workflow checks, and a recorded journey with inspected source/reader/
mobile screenshots under `artifacts/reference-prefix-20260907-recorded-v2/`.
This does not close CommonMark conformance or ambiguous/container provenance,
and is not included in the published 0.4.0-beta.1 package.

This document is the release gate for the work required to make FountainJS a
credible independent alternative to the combined ProseMirror + Tiptap stack. It
compares user outcomes rather than copying either implementation or API. The
comparison covers ProseMirror's engine responsibilities, Tiptap's open-source
developer/product layer, and the hosted or paid capabilities a product team can
add to Tiptap.

Every capability counted here must ship in FountainJS's public MIT-licensed npm
package. Optional entry points and peer dependencies are allowed so consumers
only load what they use; private registries, paid extension tiers, subscriptions,
and mandatory Fountain-hosted services are not. Hosted infrastructure may be
offered only behind replaceable provider contracts with a usable self-hosted
reference.

The 2026-09-07 human-use alignment audit fixes selected-range, nested/empty block,
container, whole-document and table-cell formatting. It also fixes native
paragraph-element DOM endpoints that previously left a stale model caret during
backward keyboard selection. Recorded toolbar/history/HTML-reader evidence and
cross-browser checks cover this repair; it does not close explicit RTL direction
or localization. Full-page HTML body extraction now fixes the title/stylesheet
leak with explicit document-shell loss reports; complete source/layout retention
is not claimed. Full CI then exposed inline-atom selection loss, repaired by
preserving its exact native node range. The new issue-editor workflow provides
recorded visual/source/draft/reader evidence, not full GitLab compatibility.
See [the engineering history](ROADMAP_HISTORY.md) and [the workflow guide](ISSUE_EDITOR_DEMO.md).

Current Markdown follow-through (2026-09-07): optional raw-HTML block conversion
and inline HTML scope projection connect the isolated server importer to
Markdown, including nested containers and source snapshots. Inline projection
protects already-parsed Fountain nodes instead of serializing them through HTML;
unprovable content preservation falls back to readable source. The public
headless demo exposes separate default-off choices. Block-fragment conversion
now omits comment-only results without inserting an empty-document caret
paragraph, while retaining explicitly authored blank blocks.
The optional HTML flow adapter now carries raw blocks and protected Fountain
blocks through a shared HTML scope, reconstructing tables split at blank lines
without serializing extension data through HTML. Surrounding semantic/style/custom
marks now copy only affected paths, retaining source, attributes and node IDs;
specialized raw-text scopes over those blocks still fall back explicitly.
The 1,304 LF/CRLF flow source-retention checks do not change semantic scores.
Combined block/inline conversion now has a separate 579/652 exact projection
regression baseline. Source-bound reference code provenance corrects the raw
`<pre>` newline comparison; structural table comparison recognizes equivalent
unit spans and cell wrappers while rejecting fourteen real losses. Attribute-free
paragraph/heading formatting scopes are normalized with independent loss checks.
Its 73 unresolved comparisons include policy/schema and
comparator differences, not just parser bugs. This broader audit exposed a real
fallback loss: inline conversion could consume a closing tag before block flow
failed. Recovery now restores the failed container's inert interpretation,
including nested HTML, without changing successful sibling containers.
Exhaustive HTML precedence, specialized/raw-text inline structures, and conversion-loss accounting remain
unfinished. This does not change the 563-match / 72-pending / 17-intentional-difference
CommonMark baseline or qualify the overall programme for publication. See the
[Markdown contract and evidence](MARKDOWN_SOURCE.md).

HTML table import now resolves zero spans within source row groups and places
headers, body rows and footers in native structural order in browser and server
paths. Independent physical-layout checks pass in all three desktop engines;
a recorded real-clipboard edit/history/export/reopen journey confirms row order.
Section identity, repeated print headers/footers and arbitrary CSS remain outside
that contract. Protected Markdown blocks still trigger explicit fallback if
conversion would reorder them; no semantic score is promoted by these repairs.

The list audit also fixes zero-start renumbering during partial conversion and
lifting, and HTML integer-prefix parsing (including oversized-input failure).
Three-engine keyboard/history/export checks cover the repair. Native reversed,
negative, non-decimal and per-item override numbering still require a richer
end-to-end contract; server import now reports those losses, not parity.

DOCX additionally preserves supported custom starts and separate list instances,
including nested restarts and table-cell lists. Independent OOXML import tests
and recorded browser-renderer comparisons cover the new contract. Visual review
found ignored overrides in that viewer; explicit base definitions corrected
the displayed counters. Native Word/LibreOffice certification and arbitrary
Word restart/continuation rules remain open. See [DOCX.md](DOCX.md).

The independent `literal-html-reference-v1` gate now proves the declared inert
policy for all 72 raw-HTML examples, plus 144 generated boundary/round-trip
cases. The development-only reference parser must first reproduce all 652
official outputs; it is not bundled into Fountain's runtime. This is separate
from full opt-in conversion conformance and does not promote pending cases.

Academic document parity is additionally subject to the open
[real-document reproduction benchmark](REFERENCE_DOCUMENT_AUDIT.md). Delivered
math/Lean primitives do not claim full TeX-paper layout, bibliography, or native
Lean IDE parity. The first real-paper preflight fails display-equation and
LaTeX-table import; whole-document visual/export reproduction remains unverified.

Primary comparison references:

- [Tiptap editor overview](https://tiptap.dev/docs/editor/getting-started/overview)
- [Tiptap extension system](https://tiptap.dev/docs/editor/core-concepts/extensions)
- [Tiptap collaboration](https://tiptap.dev/docs/collaboration/getting-started/overview)
- [Tiptap AI Toolkit](https://tiptap.dev/docs/ai/ai-toolkit/overview)
- [Tiptap conversion](https://tiptap.dev/docs/conversion/getting-started/overview)
- [ProseMirror guide](https://prosemirror.net/docs/guide/)
- [ProseMirror reference manual](https://prosemirror.net/docs/ref/)

The public Tiptap catalogue was last re-audited on **2026-09-04**. Catalogue
labels such as Open Source, Start, Team, and Add-on are availability boundaries,
not quality scores; a paid/cloud outcome still counts as a product capability
that FountainJS must either deliver or identify as a deliberate host boundary.

## Why the target is ProseMirror + Tiptap

ProseMirror is the low-level editor engine beneath Tiptap. Tiptap wraps its
document, state, transaction, plugin, and view APIs with a higher-level extension
and product layer. FountainJS independently implements both responsibilities and
ships first-party modules around its own engine. The primary one-to-one target is
therefore the complete ProseMirror + Tiptap stack. ProseMirror alone is still the
lower-level benchmark for engine correctness, browser behavior, transforms,
rebasing, and performance. See the [full-stack comparison](PROSEMIRROR_COMPARISON.md).

## Status language

- **Delivered**: public API, automated behavioural coverage, documentation, and
  a working example exist in the current release.
- **Partial**: a useful implementation exists, but an important behaviour,
  validation layer, or release gate is absent.
- **Missing**: FountainJS does not provide the outcome today. Being theoretically
  possible through a custom extension does not count as delivered.
- **Host boundary**: the editor exposes an integration point, while the host
  deliberately owns storage, authentication, transport, or another product
  concern.

## Definition of done

A row may move to **Delivered** only when all applicable gates pass:

1. The public API and behaviour are implemented without depending on React.
2. Unit tests cover success, failure, boundary, undo, and selection behaviour.
3. Playwright exercises the feature in Chromium, Firefox, and WebKit.
4. Keyboard-only and screen-reader semantics are documented and checked.
5. The feature has a real demo using the published package boundary.
6. API and architecture documentation explain extension and persistence rules.
7. ESM, CommonJS, React, and Web Component package smoke tests remain green.
8. Performance and memory baselines do not regress beyond the recorded budget.
9. Product-style workflows are complete end to end: developer integration,
   author configuration, end-user interaction, permission and read-only states,
   persistence or submission boundaries, failure/retry behavior, and the paired
   developer guide are demonstrated honestly. A toolbar, editable mockup, or
   client-only role toggle does not by itself qualify as a finished product.

## Baseline

### Editing engine

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| CORE-01 | Typed tree document with schema validation | Delivered | Continue compatibility and malformed-input coverage. |
| CORE-02 | Immutable state and explicit transactions | Delivered | Preserve as the collaboration layer is introduced. |
| CORE-03 | Positions survive multi-step document changes | Delivered | Step maps, mapping composition/inversion, automatic transaction-selection mapping, path/position conversion, and recoverable mapped selection bookmarks are implemented and tested. |
| CORE-04 | Text, node, gap, all-document, and table-cell selections | Delivered | Immutable selection variants map through steps and history; semantic typing/deletion/formatting, atomic pointer and arrow navigation, Ctrl/Cmd+A, exact block gaps, rectangular Shift-pointer and Alt+Shift+Arrow cell selection, DOM markers, public demos, and cross-browser contracts are included. |
| CORE-05 | Chained, dry-run-capable commands | Delivered | Typed immediate, atomic chained, and non-mutating `can()` surfaces compose every extension command with rollback, one-step history, reserved-name fallback, and a view-aware focus command covered in real browsers. |
| CORE-06 | Configurable input and paste rules | Delivered | Ordered input and paste rule plugins expose custom transaction handlers, immediate input undo, text/mark/wrapping helpers, repeated-match processing, and real-browser coverage. |
| CORE-07 | View-only inline, node, and widget decorations | Delivered | Immutable inline/node/widget sets, transaction mapping, plugin delivery, safe DOM rendering, overlapping-range segmentation, and browser contracts are implemented. |
| CORE-08 | Custom interactive node views | Delivered | Framework-neutral NodeViews have mapped reuse, live paths, update/recreate and cleanup contracts, contentDOM refresh, semantic selection hooks, event isolation, mutation recovery, reversible decorations, a separate React adapter, a live public demo, and unit/real-browser coverage. |
| CORE-09 | Predictable keyboard, IME, clipboard, and drag input | Delivered | Controlled input covers alternate composition commits without duplication, replacement/mobile input, rich structured paste that takes precedence over plain-text rules, multi-block insertion inside nested containers, visible repeated empty paragraphs and deletion, forward/backward pointer and keyboard selections, logical bidi and nested positions, selected-block native drag-move, semantic keyboard behavior, and an optional bounded clipboard-history picker. The complete 581-test package gate and 335-pass Chromium/Firefox/WebKit/mobile [CI run for `f69bb40`](https://github.com/eddolo/fountainjs/actions/runs/34027117935) certify the current basics regression set. |
| CORE-10 | Configurable undo/redo | Delivered | Configurable local history plus Yjs local-origin undo/redo, remote-change preservation, explicit capture boundaries, and relative selection restoration are covered by 244 behavioral tests, the complete 150-test Chromium/Firefox/WebKit/mobile [CI run for `f98a1b5`](https://github.com/eddolo/fountainjs/actions/runs/33891892320), the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33891892227), and live two-editor author-local undo verification. |
| CORE-11 | First-class portable interactive widgets | Delivered | The DOM-free definition/controller, validated one-step state updates, protected identity, explicit focus/key exits, host-safe read-only behavior, bounded fail-explicit interchange, generic history/Yjs behavior, separate DOM and React renderers, and two public demo routes are certified by the complete 414-test package suite and 281-pass Chromium/Firefox/WebKit/mobile [CI run for `cced9e2`](https://github.com/eddolo/fountainjs/actions/runs/33969832708), plus the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33969832692). |
| CORE-12 | Granular structured node attributes | Delivered | DOM-free bounded definitions and typed path commands, whole-root and schema validation, stable-ID-addressed nested Yjs maps/arrays, non-overlapping field and concurrent-insertion convergence, canonical JSON repair, preflighted local writes, local-only undo, fail-closed remote validation, isolated ESM/CommonJS/types packaging, documentation, and a public two-editor control surface are delivered. The complete 425-test package suite and 284-pass Chromium/Firefox/WebKit/mobile matrix (with two intentional non-Chromium PDF skips) passed in [CI run `0a33c87`](https://github.com/eddolo/fountainjs/actions/runs/33972148767), and the corresponding [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33972148765) succeeded. |

### Document capabilities

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| DOC-01 | Paragraphs, headings, quotes, breaks, dividers, and common marks | Delivered | Paragraph/heading conversion applies to every compatible block in a cross-block selection, and the supplied quote action wraps selected blocks or unwraps the containing quote without moving the logical selection. Those workflows are covered by the complete package and all-engine [CI run for `f69bb40`](https://github.com/eddolo/fountainjs/actions/runs/34027117935). Expand interoperability as new external formats are added. |
| DOC-02 | Links with safe editing UI | Delivered | Safe normalization and host validation hooks, typed web/email autolinking, selection/caret link-on-paste, whole-link edit/remove, host-owned activation, React add/preview/title/target UI, and unit plus real-browser coverage are delivered. |
| DOC-03 | Bullet, ordered, nested, and task lists | Delivered | Multi-block wrapping, range-only conversion, mixed nesting, multi-item indent/lift, ordered-start preservation, task state, hierarchy-preserving boundary joins, nested HTML/Markdown round trips, keyboard behavior, React controls, and real-browser coverage are delivered. |
| DOC-04 | Code blocks with language-aware highlighting | Delivered | `StarterKit` adds live, non-persisted token and line-number decorations, normalized language metadata, safe host-tokenizer injection, editable React language/line-number controls, fenced Markdown and HTML interchange, and unit plus cross-browser editing coverage. |
| DOC-05 | Production table editing | Delivered | Span-aware geometry and repair, explicit insertion dimensions, above/below and left/right transforms, complete-table deletion, merge/split, scoped header toggles, whole-row/column selection, pointer and keyboard column resizing, `colwidth` round trips, and TSV/HTML clipboard handling are delivered. The supplied React toolbar now exposes one labelled contextual menu while `tableControls="expanded"` preserves the complete action row for specialist hosts; both modes and the public demos are covered by [CI run `f69bb40`](https://github.com/eddolo/fountainjs/actions/runs/34027117935). |
| DOC-06 | Images with upload, paste, drop, captions, and dimensions | Delivered | Typed block and inline images, mapped progress/cancel/retry uploads, fail-closed replacement, editable captions, safe metadata, alignment, responsive sources, load recovery, pointer/touch/keyboard resizing, React and Web Component workflows, interchange, and unit plus cross-browser coverage are delivered. |
| DOC-07 | Video, audio, files, and configurable embeds | Delivered | `MediaExtension` provides typed native playback with tracks, file cards, provider-scoped canonical embeds, mapped host-owned uploads, safe JSON/HTML/text/Markdown boundaries, accessible NodeViews and React controls, undo/selection/failure coverage, lifecycle cleanup, and enforced release-size budgets. Image-type downloadable attachments now show a safe preview plus a separate download action; editable NodeViews expose explicit selection so host controls can edit metadata or delete the object. Package-backed browser coverage and the deployed [Playground run for `f69bb40`](https://github.com/eddolo/fountainjs/actions/runs/34027118101) verify the public workflow. |
| DOC-08 | Mentions, emoji, typography, and character count | Delivered | Independent framework-neutral extensions, cancellable/stale-safe multi-trigger suggestions, safe mention/emoji atoms and interchange, curated plus isolated complete RGI emoji catalogues, configurable RTL-aware typography with literal undo, enforced custom counting/limits, accessible React UI, package-backed demos, unit coverage, and green Chromium/Firefox/WebKit plus mobile browser contracts are live. |
| DOC-09 | Native inline and display mathematics from LaTeX | Delivered | Opt-in framework-neutral math nodes store editable TeX and labels; direct selected-node source editing plus inspect/update commands; neutral plain, tinted, or outlined presentation; isolated input/paste rules with literal undo; safe source fallback; caller-owned DOM renderers; a trust-disabled KaTeX adapter; JSON/HTML/Markdown/text round trips; unit tests; and the public headless/live editor demos are delivered. |
| DOC-10 | Lean 4 source and interactive proof workflows | Delivered | Portable blocks, Unicode entry/highlighting, source-only operation, validated local/remote/managed/one-shot provider contracts, mapped transient diagnostics, exact-range selection, and a framework-neutral InfoView are delivered. The packaged one-shot bridge binds only to loopback, requires an exact Origin plus per-session secret, exposes no request-controlled command/path, bounds source/output/time/concurrency, and removes temporary source. The complete 624-test package gate, live Lean 4.30.0 acceptance/rejection proof, and 359-pass Chromium/Firefox/WebKit/mobile matrix are certified by [CI run `2e99656`](https://github.com/eddolo/fountainjs/actions/runs/34045486830), with the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34045486832). Goals/hover/completion remain optional host-provider capabilities rather than a forced Fountain service. |
| DOC-11 | Collapsible details/summary content | Delivered | The isolated public `details` entry provides schema-valid details/summary nodes, arbitrary and nested body blocks, public insert/wrap/unwrap/open commands, native accessible disclosure rendering, persisted open state, summary/body keyboard transitions, undo, JSON/HTML/Markdown/text interchange, Yjs synchronization, a live playground route, and dedicated unit/mobile coverage. The complete 171-test Chromium/Firefox/WebKit/mobile [CI run for `12ca04c`](https://github.com/eddolo/fountainjs/actions/runs/33908273099) and successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33908273179) are green. |
| DOC-12 | Ruby annotations | Delivered | The isolated framework-neutral module provides marked editable base text, validated readings, public set/update/unset/toggle commands, semantic native rendering, replaceable accessible IME-safe annotation UI, JSON/HTML/Markdown/text interchange, generic Yjs synchronization, packaging, documentation, and a live playground workflow. The complete 289-test package suite and 176-test Chromium/Firefox/WebKit/mobile [CI run for `340bdda`](https://github.com/eddolo/fountainjs/actions/runs/33912934939) and successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33912934954) are green. |
| DOC-13 | Text style suite: foreground/background colour, font family, font size, and line height | Delivered | Five validated marks, public commands and mixed-selection inspection, safe HTML and lossless browser/headless Markdown interchange, generic Yjs synchronization, an isolated package entry, and responsive React controls are delivered. The complete 300-test package suite and 181-test Chromium/Firefox/WebKit/mobile [CI run for `26c3787`](https://github.com/eddolo/fountainjs/actions/runs/33917430739) and successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33917430659) are green. |
| DOC-14 | Page layout, margins, page breaks, headers, and footers | Delivered | The isolated neutral foundation, DOM measurement/controller, read-only preview, and guarded editable surface cover A4/Letter/custom geometry; legal fragment flow; portable breaks, stable-ID/derived-number footnotes with standard Markdown and semantic HTML interchange, templates, and fields; real line/blockquote-child/list/table and long-footnote measurement; exact source projection; bounded incremental reflow; canonical whole-block/paragraph/list/rowspan-safe table and measured footnote continuation; read-only/print continuation of multi-block blockquotes; safe merged multi-row header copies; unique editable page-intent rails; responsive fallback; explicit oversized row/atomic/footnote-fragment overflow; retained selection, IME, history, review, comments, movement, custom NodeViews, and Yjs; plus strictly validated host-declared custom-block bands and a sanitized host-owned print projection that leave the model/live widget unchanged. Blockquote and custom splits deliberately fail closed to continuous live editing until a host supplies a safe contract. Chromium, Firefox, and WebKit verify physical A4/Letter sheet geometry, stable named-page assignment, headers/page numbers, page-local footnotes, forced print breaks, accessibility isolation, removal of transient editor state, and exact editable/print long-footnote clips without duplicate or dropped fragments. A styled semantic-HTML fixture additionally proves multi-page direct-child quote continuation, marks/alignment, ruby, math, nested quote/list structure, merged tables, and imported manual breaks in all three engines; Chromium verifies emitted PDF page count, MediaBoxes, and exact once-only content. The bounded capability is certified by the 387-test package suite and complete 278-pass browser matrix in [CI run `38e3aa8`](https://github.com/eddolo/fountainjs/actions/runs/33965195752), plus the corresponding successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33965195758). Further document families extend this contract; they do not make the tested feature provisional. See [PAGINATION.md](PAGINATION.md). |
| DOC-15 | Live table of contents | Delivered | The isolated DOM-free implementation provides stable identity-backed anchors, immutable flat/tree indexes, normalized hierarchy, selection-driven active state, framework-neutral navigation, stable view-only heading decorations, and an accessible React Navigator with complete-title hover text. The complete 605-test package suite and 350-pass Chromium/Firefox/WebKit/mobile [CI run for `128c533`](https://github.com/eddolo/fountainjs/actions/runs/34037255518), successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34037255559), and live interaction verification certify the public package and rendered workflow. |
| DOC-16 | Invisible-character integrity tools | Delivered | The isolated implementation includes a DOM-free scanner/raw inspector for whitespace, hard breaks, line endings, zero-width/BOM/bidi controls, invalid surrogates, code points, UTF-8, and normalization; bounded view-only markers; eligible literal-input interception; explicit preview-first per-category sanitization with stale-selection refusal; package entries; a replaceable React inspector; and a live browser workflow. Nothing cleans text automatically, and byte-for-byte fidelity remains an explicit original-byte import/hash responsibility. The complete 612-test package gate and 353-pass Chromium/Firefox/WebKit/mobile [CI run for `734f151`](https://github.com/eddolo/fountainjs/actions/runs/34039546987), successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34039547002), and live rendered inspection certify the public package and workflow. |
| DOC-17 | Stable unique node identifiers | Delivered | The isolated DOM-free module provides configurable `nodeId` policy, deterministic/injected generation, O(1) lookup, fail-closed diagnostics, lookup/update/select commands, one-step history-neutral repair, JSON normalization, schema filtering, and mixed-client Yjs repair convergence. Identity survives ordinary edits and moves, duplicate paste remains one undo action, and the public Go demo proves IDs through a real rendered workflow. The complete 400-test package suite and 278-pass Chromium/Firefox/WebKit/mobile [CI run for `8fca57c`](https://github.com/eddolo/fountainjs/actions/runs/33967296032), plus the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33967296119), are green. |
| DOC-18 | Guaranteed trailing editable block | Delivered | `StarterKit` now appends one schema-valid direct text block after terminal tables, media, dividers, widgets, quotes, lists, and other non-text blocks while leaving editable paragraphs/headings/code blocks unchanged. The independently configurable, DOM-free extension is idempotent, history-neutral, nested-root aware, and provider-independently rebroadcast after remote repair; unit, Yjs-convergence, and real-browser typing/table-control coverage protect the invariant. The complete [CI run for `530c47f`](https://github.com/eddolo/fountainjs/actions/runs/34029708945) and corresponding [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34029708931) are green. See [TRAILING_EDITABLE_BLOCK.md](TRAILING_EDITABLE_BLOCK.md). |
| DOC-19 | Office and external-app paste normalization | Delivered | Source-aware configurable cleanup covers independent/nested Word lists with numeric starts, footnotes/endnotes and revisions; Google Docs structure and metadata; Excel tables, spans, and supported cell styling; annotated MathML, ruby, semantic footnotes, unsafe content, external-comment loss, and safe fallback. Fountain-to-Fountain copy writes schema-validated versioned JSON for exact compatible content plus clean semantic HTML and readable text for external destinations; missing extensions fall back without breaking paste. Chromium clipboard journeys prove exact complex-document round trips and rich/text-only external destinations, while synthetic native paste events prove representative Word/Docs/Excel ingestion in Chromium, Firefox, and WebKit. The complete 620-test package gate and 359-pass all-engine browser matrix are certified by [CI run `849a96a`](https://github.com/eddolo/fountainjs/actions/runs/34044186483), with the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34044186485). Unknown proprietary properties, formulas, and external comment threads remain explicit losses rather than false fidelity claims. |
| DOC-20 | Editable charts and source-backed diagrams | Partial | The optional `fountainjs-editor/charts` entry supports bar, column, line and pie views of one editable table. Chart-type changes, cell edits and undo update the plot. Independent Yjs documents merge concurrent edits to different cells. HTML retains the plot and reopens the table. DOCX export writes a native chart with its own embedded workbook alongside the formatted table. Reimport restores grouped bars, columns and lines with one or more aligned series, and single-series pies from the saved chart data and retains separately edited tables. Plain-text spreadsheet paste from a chart cell and undo are verified in Chromium, Firefox and WebKit. Copying the selected grid to an external text field passes in Chromium and Firefox. Windows Playwright WebKit delivers empty text for event-authored copies, including an independent textarea control. The independent browser Word preview displays the column headings and data rows. The Conversion Lab can download the original embedded XLSX even when its data differs from the plot. A LibreOffice rendering of the exported column chart places positive and negative orders on opposite sides of zero. Selected charts can be downloaded as SVG, PNG, JPEG and browser-supported WebP; SVG generation also works in Node. CSV and JSON files and linked URL sources support multiple series, quoted fields and undo. The playground can poll one explicitly selected feed at an author-set interval while the author writes elsewhere. Requests run sequentially. Failed reads retain the snapshot and retry. Changing the watched chart stops automatic refresh and discards a pending result. Authors can detach a CSV or JSON feed and edit its saved snapshot. Reconnecting replaces the data and restores the link in one undoable edit. Failed reads preserve the detached draft. JSON and HTML retain the source address. Word receives a snapshot. Authors can label category and value axes. Titles follow the data when switching between horizontal bars and columns, appear in downloaded images, and round-trip as editable native Word axis titles. Numeric value-axis minimum and maximum controls support automatic or fixed bounds. The editor and image exports clip bars and line segments to the visible range and retain the data in full. Native Word charts preserve explicit bounds and major tick intervals. The editor and image renders skip intermediate marks when the interval would crowd the plot. Authors can add one labeled target to bars, columns and lines. Column and line targets export as native, editable Word series. Horizontal Word bars project visible targets into a fixed plot fill, with labels in the title and editable bar series. Authors can preview pasted spreadsheet cells or delimited text, correct individual values before insertion, and undo the whole chart. Text input supports a leading chart type, headerless data, one value per line and explicit decimal commas. The same parser runs in Node. Selected charts reopen as canonical CSV with a chart-type line. Authors can preview and apply a bulk edit in one transaction. Matched cell formatting, chart settings and linked feeds survive. Stale drafts require reopening, and independent value edits on two Yjs replicas converge in the tested workflow. Original input delimiter spelling is not tracked. The optional inline quick-input trigger opens a chart-data code block. Authors can draw valid chart rows in place and undo to recover their draft. The development playground renders editable Mermaid code blocks with an on-demand local renderer. The [diagram browser journey](../tests/manual/mermaid-workbench.spec.ts) exercises a flowchart edit, invalid source, undo and fenced Markdown reopening in the Conversion Lab. A separate reader journey reopens a sequence diagram and a flowchart together and checks their labels and accessible titles. The playground also accepts a typed Mermaid fence followed by a space. In Chromium, Firefox and WebKit, pasting formatted multiline source over selected code keeps the diagram in one block and supports undo and redo. Copying selected diagram source to a plain-text field and back into the same editor passes in Chromium and Firefox. The Windows WebKit clipboard limitation above also affects diagram source. Diagram previews offer standalone SVG, PNG, JPEG and browser-supported WebP downloads. The SVG embeds the rendered drawing in image context. The same `:::` draft now confirms common Mermaid declarations with Ctrl/Cmd+Enter or the chart/diagram button. Authors can explicitly choose Mermaid for other source. The recorded chart and flowchart journeys verify both outcomes and undo in Chromium, Firefox and WebKit. Authors can save up to six additional labeled reference lines or shaded value ranges in one undoable edit. Automatic axes include them and fixed axes clip or flag them. JSON, HTML, and image exports preserve the annotations, and pie charts retain them for switching back to a chart with axes. Chromium, Firefox, and WebKit pass the editor-to-DOCX-reopen workflow. Columns and lines use separate editable native Word series. LibreOffice renders both dashed lines in the signed weekly-orders chart. Shaded ranges use a native plot fill behind editable Word bars, columns and lines, and restore numeric endpoints using Fountain chart metadata. A document-property copy recovers those ranges after a LibreOffice Writer 24.2 DOCX save, including after changing a plotted value. Fountain keeps the edited chart values and the independent Word table. Reported limits include fixed exported scales for automatic bounds and external axis edits. Horizontal-bar reference lines use the same fixed plot fill and retain their source values for reimport. An unreleased linked-chart workflow uses a separate document table as the source for one or more charts. Editing a source cell updates its plots and supports undo and redo. JSON and HTML retain the source ID. Missing and duplicate source IDs leave the plot unavailable. Word export saves the current data in an editable chart workbook and reports that the live link is projected to a snapshot. The playground and Conversion Lab workflow passes on desktop Chromium, Firefox, and WebKit. Data-bound shaded series in Word, push-based sources, and draw.io diagrams remain open. The BPMN adapter previews a UTF-8 `.bpmn` file with the host-supplied bpmn-js viewer. Authors edit XML, undo changes and download the process with its diagram coordinates. The editor and reader let users switch between diagrams in a file while retaining the entire XML source. The optional bpmn-js modeler supports graphical task moves and connector reattachment. A guarded Apply writes one undoable edit back to the source block. Cancel and unchanged Apply keep the original bytes. Modeler import warnings or discarded XML metadata direct the author to source editing. Broader BPMN modeling coverage remains open. The playground and Conversion Lab use the optional `fountainjs-editor/diagrams` adapter. Hosts configure their Mermaid browser script URL. Node can compose the extension and insert source blocks without a DOM. Book Studio and Conversion Lab [flag conflicting literal values](../examples/react-app/src/chart-workbook-review.ts) for direct numeric ranges in supported embedded Word chart workbooks, including series on different sheets. Book Studio offers per-chart choices during manuscript and chapter import when no tracked revisions are present. Conversion Lab can [apply reviewed literal values](CONVERSION_LAB.md#word-chart-worksheets) to unchanged body charts in one undoable edit. Chromium, Firefox and WebKit verified that two visually identical charts stayed independent through DOCX export and reimport. Stacked or mixed Office plots, formula evaluation and more complex workbook edits remain open. [Upstream diagram capabilities](https://tiptap.dev/docs/diagrams/getting-started/overview). [Browser journey](../tests/manual/bar-chart-workbench.spec.ts) · [Format and collaboration tests](../tests/charts.test.ts). |
| DOC-21 | Authorable template slots and document fields | Partial | The [template workspace](../examples/starters/templates/README.md) ships an author form, protected instructions, text and rich-text slots, repeated answers, immutable invitation snapshots, private SQLite drafts and a completed Fountain document. A clean template file can open as a new independent copy. Authors can name and revoke individual links. The local HTTP host enforces access on reads, draft saves and submissions. A reusable inline field extension works in the starter's instructions and in a nested host-defined caption schema. It resolves answers to ordinary marked text and supports undo, redo and position mapping. The optional host account adapter enforces assignments and supports sign-in, logout, private drafts and author review. Authors can allow edits at repeated block placements. All editable placements use one saved answer, and rich-text placements share formatting and undo history. Previously issued invitations retain their editing option. Authors can compare two single-line answers for exact equality, difference or calendar ordering. The server enforces the invitation’s saved rules on submission and permits incomplete drafts. A host can register asynchronous application checks and let authors attach one to each field. The server returns field errors without changing drafts, and reopens submitted documents when registrations become unavailable. Authors can compose computed text from literals, single-line answers and other computed values. The browser previews changes inline and in read-only blocks. The server checks dependencies and derives the same text for saved submissions and exported documents. Authors can also select a host-registered text resolver. The local workspace authorizes explicit respondent previews, resolves chained values before submission and saves the completed document atomically in SQLite. Reopening an existing submission does not require its resolver. The standalone starter passed nine model and HTTP tests and recorded Chromium, Firefox and WebKit workflows. The optional [template-fields entry](TEMPLATE_FIELDS.md) exposes undoable inline placeholders and schema-validated projection to plain or formatted text, with JSON and supported HTML round trips. The plain DOM demo shows the resolved incident handoff in Chromium, Firefox and WebKit and keeps authoring and reader views separate. The standalone workspace also offers native number, date and Yes/No fields. Typed values survive draft save and reopening, drive computed text and repeated answers, and are checked on the server. Numeric comparison and false/zero handling are covered by the recorded lab-reading flow. The same optional package now exposes editable block slots, atomic replacement and validation against an issued snapshot. The incident handoff verifies author, respondent and reader behavior in Chromium, Firefox and WebKit, including a Firefox native composition rejected by the model and removed from the rendered view. Editable slots can also share a portable binding. A local edit mirrors the value and formatting across the group as one undoable transaction. The optional extension preserves per-occurrence stable IDs and refuses conflicting or unauthorized writes. The issued-template validator also rejects divergent responses. The handoff exercises editable peers and their reader output across the three desktop engines. With retained Yjs, replay of exact text, formatting, and split steps preserves tested concurrent edits in separate occurrences of the same binding. The Planning demo exercises offline merge and author undo and redo in all three desktop browser engines. Other adapters and concurrent arbitrary structural replacements remain open. [Upstream bindings](https://tiptap.dev/docs/composable-docs/variables/guides/bind-slots) and [validator registration](https://tiptap.dev/docs/composable-docs/slots/api-reference/extension). |

### Product UI

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| UI-01 | Usable toolbar and starter editor | Delivered | Stable action/group composition, dependency-free icons, label/icon/render overrides, selection-safe mouse/pen/touch activation, RTL keyboard traversal, responsive scrolling, and package-backed desktop/mobile demos are delivered. Highlight colour has an explicit apply/remove panel; quote controls describe their reversible action; table tools appear contextually with named groups; custom widgets and attachments expose their edit affordances; and the React demo no longer stacks duplicate toolbars. The complete 581-test package gate, 335-pass all-engine [CI run for `f69bb40`](https://github.com/eddolo/fountainjs/actions/runs/34027117935), successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34027118101), and installed-Chrome public-site smoke test certify the current surface. |
| UI-02 | Bubble and floating menus | Delivered | Framework-neutral named controllers, semantic default/custom visibility, reusable selection geometry, collision-aware placement, accessible React renderers, and package-backed desktop/mobile demos are covered by the complete release gate, all-engine CI, and deployed-site verification. |
| UI-03 | Slash-command menu | Delivered | A framework-neutral live registry, eleven schema-aware defaults, stable grouped filtering, cancellable async sources, atomic execution/rollback, keyboard/touch control, accessible React UI, and package-backed desktop/mobile demos are covered by the complete release gate, all-engine CI, and deployed-site verification. |
| UI-04 | Drag handles and block reordering | Delivered | Path-based schema-valid nested/cross-parent moves, full-block hover/focus targeting, stronger grabbed state, a visually independent drop-position indicator, Space/Enter grab with Arrow movement and Escape release, touch controls, host candidate/label policy, one-step undo, and framework-neutral/React/Web Component surfaces are implemented. Real-browser coverage exercises multi-line paragraphs, headings, lists, tables, images, audio, and extension atoms; the complete Chromium/Firefox/WebKit/mobile [CI run for `e5926a1`](https://github.com/eddolo/fountainjs/actions/runs/34041864432) and successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34041864377) certify both the movement contract and its structural feedback. |
| UI-05 | Search and replace | Delivered | Add regex/whole-word options only if justified by product evidence. |
| UI-06 | General drop cursor | Delivered | A default-on, framework-neutral DOM manager distinguishes inline caret and atomic/block boundary targets for native drags carrying data; yields to schema-valid block reordering; exposes host CSS/class/colour replacement; forwards through React and Custom Elements; and never changes state or selection. Unit and real-browser coverage is certified by the complete Chromium/Firefox/WebKit/mobile [CI run for `e5926a1`](https://github.com/eddolo/fountainjs/actions/runs/34041864432) and successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34041864377). |
| UI-07 | Placeholder, focus, and blurred-selection persistence | Delivered | The DOM/React/Web Component surfaces expose placeholders, programmatic focus, selection state, and mapped restoration; keep them in browser and accessibility gates. |

### Collaboration and review

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| COLLAB-01 | Concurrent conflict-free document editing | Partial | The retained adapter passes all six original offline typing versus wrapping, partial marks and paragraph-splitting cases, plus deletion and undo recovery, adjacent paragraph joins with offline typing on either side, three-author join and split convergence with subsequent editing, and recorded desktop workflows. When a peer removes a selected paragraph, Chromium, Firefox, and WebKit verify that the next keystroke or IME commit inserts at the deletion point and preserves neighboring text through author-local undo and redo. Existing XML rooms require the explicit legacy entry or verified migration. Release validation, storage/history growth, production adoption and broader operational evidence remain open. Legacy XML retains the documented structural limitations. See [default adoption](YJS_DEFAULT_ADOPTION.md), [composition during shared editing](COLLABORATION.md#composition-during-shared-editing), [deletion/undo recovery](YJS_RETAINED_DELETION_AUDIT.md), and [provider session isolation](YJS_PROVIDER_LIFECYCLE_AUDIT.md). |
| COLLAB-02 | Provider-independent synchronization | Delivered | Framework-neutral lifecycle/status/reconnect contracts keep WebSocket, WebRTC, managed, custom, and offline providers optional while authentication, authorization, persistence, and retention stay host-owned. Adapter teardown, failure containment, package boundaries, documentation, the complete [CI gate](https://github.com/eddolo/fountainjs/actions/runs/33891892320), and the deployed provider-boundary demo verify the contract. |
| COLLAB-03 | Presence and remote selections | Delivered | Awareness-relative text selections, normalized immutable users, overlapping-safe accessible range/caret decorations, departure cleanup, and the two-editor demo are covered by unit and all-engine browser tests in the complete [CI run](https://github.com/eddolo/fountainjs/actions/runs/33891892320), the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33891892227), and live deployed peer/caret verification. |
| COLLAB-04 | Threaded inline and document comments | Delivered | Provider-neutral thread records and lifecycle; inline/cross-block, point, block, and document anchors; overlapping decorations; mapped movement, deterministic recovery/orphan reattachment; replies, rich bodies, editing, reactions, resolve/archive/delete; permission hooks; authoritative storage operations plus an in-memory reference; accessible React UI; isolated ESM/CommonJS/types entries; and production/security guidance are covered by 252 behavioral tests, the complete 153-test Chromium/Firefox/WebKit/mobile [CI run for `75ae25f`](https://github.com/eddolo/fountainjs/actions/runs/33895703954), the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33895703856), and live deployed verification of shared annotations, reply, reaction, resolution, and document-thread creation. |
| COLLAB-05 | General tracked changes and suggestion mode | Delivered | Provider-neutral insertion/deletion/exact replacement, mark, attribute, atom/table, and structural proposals; bounded portable author/time/reason/comment metadata; same-author grouping and nested records; individual/range/author/filtered batch accept/reject; enable/user/selection/hover/events; undo; Yjs no-retrack propagation; isolated ESM/CommonJS/types; and an accessible full-text React panel are covered by 265 behavioral tests, packed-tarball package/type validation, the complete 161-test Chromium/Firefox/WebKit/mobile [CI run for `4665b50`](https://github.com/eddolo/fountainjs/actions/runs/33900282765), the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33900282688), and live deployed acceptance/rejection plus complete-text verification. |
| COLLAB-06 | Named versions, comparison, and restoration | Delivered | Public MIT package entries include bounded provider contracts, monotonic revisions, optimistic heads, exact idempotency, manual/debounced automatic versions, stable content identity, exact text/mark/attribute/structure comparison, non-destructive preview, permission hooks, backup-first one-transaction restore, tracked-change bypass, full-content accessible React UI, package gates, and production/security guidance. They are covered by 276 behavioral tests, the complete 166-test Chromium/Firefox/WebKit/mobile [CI run for `ff48dc7`](https://github.com/eddolo/fountainjs/actions/runs/33905590167), the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33905590132), and live deployed verification of exact comparison, complete preview, guarded restore, backup creation, and a clean browser console. |
| COLLAB-07 | Lifecycle-safe document/provider replacement and bounded presence traffic | Delivered | Generation-scoped contexts, live adapter/`Y.Doc`/provider replacement, stale-session isolation, one-time adapter retirement, default deduplicated/throttled Yjs awareness, twenty-cycle reconnect/listener gates, twenty-cycle React Strict Mode construction/cleanup gates, and multi-editor DOM-selection ownership are covered by 306 behavioral tests, package/type/bundle gates, the complete 184-test Chromium/Firefox/WebKit/mobile [CI run for `eb9120a`](https://github.com/eddolo/fountainjs/actions/runs/33921214852), and the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33921214818). |

### AI

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| AI-01 | Inspectable, provider-independent text proposals | Delivered | Preserve local ownership and explicit disclosure. |
| AI-02 | Human accept/reject with stale-result protection | Delivered | Rebase proposals once mapped positions exist. |
| AI-03 | Streaming generation | **Delivered** | Abortable provider-neutral async streams, bounded append-only deltas, immutable live proposal snapshots, fail-closed cancellation/errors, completed-only human acceptance, one-step undo, an accessible React state/stop/review surface, and a deterministic public demo passed the 630-test local package gate and the complete package/Lean/browser matrix in [CI run `34046846091`](https://github.com/eddolo/fountainjs/actions/runs/34046846091); the matching [public playground deployment](https://github.com/eddolo/fountainjs/actions/runs/34046846054) also passed. |
| AI-04 | Schema-aware document tools for agents | **Delivered** | The isolated DOM-free `fountainjs-editor/ai/document-tools` entry provides bounded path/schema reads, portable JSON-Schema descriptors for read/insert/replace/format/structure calls, non-mutating immutable proposals, atomic multi-operation previews, proposal-scoped reads, tool allowlists, declared-attribute and active-schema validation, total resource bounds, stale refusal, explicit reject, and one-transaction accept/undo. The 640-test package gate, packed Node 10/16 ESM/CommonJS/bundler checks, no-DOM source/declaration checks, real Lean 4.30 validation, 368-pass/14-skip all-engine browser matrix, and four recorded and visually inspected human journeys certify the implementation in [CI run `34052102441`](https://github.com/eddolo/fountainjs/actions/runs/34052102441); the matching [public playground deployment](https://github.com/eddolo/fountainjs/actions/runs/34052102443) passed and its preview/accept/undo flow was verified on the deployed site. |
| AI-05 | Multi-turn AI conversation and reusable prompts | **Delivered** | The isolated DOM-free `fountainjs-editor/ai/conversation` entry provides host-owned conversation and prompt stores; bounded, inspectable context; cancellable transient streaming; exact idempotent saves and optimistic conflict refusal; immutable normalized records; strict reusable-prompt rendering; and an optional accessible React surface with visible history, newest-turn scrolling, prompt selection, stopping, last-request disclosure, and guarded clearing. The full package/API/type/headless/runtime/budget/performance gate, real Lean 4.30 integration, complete Chromium/Firefox/WebKit/mobile browser matrix, and four recorded and visually inspected human journeys passed in [CI run `34054229441`](https://github.com/eddolo/fountainjs/actions/runs/34054229441); the matching [public playground deployment](https://github.com/eddolo/fountainjs/actions/runs/34054229459) passed and its prompt/first-turn/follow-up/context/clear lifecycle was verified on the deployed site. |
| AI-06 | Generated media workflows | **Delivered** | The isolated DOM-free `fountainjs-editor/ai/generated-media` entry provides private-by-default inspectable requests, provider-neutral generation, bounded copied byte candidates, separate generation/upload progress, cancellation, provenance, immutable review state, explicit accept/reject, and single-accept protection for images, audio, video, and files. The browser bridge converts an accepted candidate into a normal `File` and routes it through the existing host-owned mapped image/asset upload boundary, preserving validation, failure behavior, progress, insertion, and one-step undo; the optional React surface supplies local previews, exact-request disclosure, and accessible decisions. The exact package passed 659 behavioral tests, packed Node 10/16 ESM/CommonJS/bundler checks, DOM-free source/runtime gates, the real Lean 4.30 integration, a 374-pass/14-skip Chromium/Firefox/WebKit/mobile matrix, and four recorded and visually inspected human journeys in [CI run `34057805832`](https://github.com/eddolo/fountainjs/actions/runs/34057805832). The matching [public playground deployment](https://github.com/eddolo/fountainjs/actions/runs/34057805818) passed, and its request disclosure → preview → host upload → insert → undo flow was exercised directly on the deployed site. Generator, moderation, billing, credentials, permanent storage, and public URLs remain replaceable host responsibilities rather than a Fountain service. |

### Interoperability and surfaces

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| FORMAT-01 | Lossless, validated JSON | Delivered | Lossless schema-validated `NodeJSON` now has an independently versioned `fountainjs` envelope, deterministic sequential application-owned migrations, historical bare-v1 compatibility, future-version rejection, and a published structural JSON Schema through a DOM-independent entry. Public release-gate evidence is tracked with PROD-07. |
| FORMAT-02 | Safe HTML import/export | Delivered | Schema-owned custom node/mark rules, wrapped content, priority and failure fallback, custom-mark output, common CSS/link semantics, generic executable-output hardening, and complete-tree validation are delivered in browsers. The isolated server entry adds bounded DOM-free parsing, portable `parseHTML` extension rules, explicit browser-only-rule reports, exact browser/server fixtures, and emitted-bundle execution in Node ESM/CommonJS, Bun, Deno, and Cloudflare `workerd`. The complete 439-test package suite, 284-pass Chromium/Firefox/WebKit/mobile [CI run for `ebc3194`](https://github.com/eddolo/fountainjs/actions/runs/33974721733), and successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33974721742) certify the combined boundary. |
| FORMAT-03 | Markdown import/export | Delivered | Titled inline plus full/collapsed/shortcut reference links and images, deterministic deduplicated reference export, recursive quotes, loose multi-block lists, aligned tables, complete-tree validation, and immutable path-based loss reports remain the semantic baseline. The additive source snapshot returns an unchanged JavaScript source string exactly, retains recognized inert YAML frontmatter exactly after visual edits, and reports preservation without pretending unknown changed syntax survived. Aligned top-level blocks retain exact source and separators around changed blocks; uniquely equal blocks also retain exact source through insertion, deletion, and movement while structural separators become canonical. Duplicate, ambiguous, or reference-owning blocks fail closed rather than being guessed. A versioned Fountain-authored CommonMark 0.31.2/GFM 0.29-oriented subset adds ATX headings with exact closer/trailing-space handling, single/multiline Setext headings, indented and variable fenced code, collision-safe variable-delimiter code spans with standard whitespace normalization, strict HTML5 character references and all ASCII punctuation escapes, safe URI/email autolinks, star/underscore emphasis, both hard-break forms, compact/spaced thematic breaks, all bullet/ordered marker styles, up-to-three-space list markers, lazy nested blockquotes, opaque code-language labels, marker-relative tab stops, and first-child nested lists/thematic breaks/code blocks. Entity-obfuscated URLs are decoded before validation and canonical export protects literal entity-shaped text. Safe path/query-relative and explicit empty destinations, balanced and angle-bracket destinations, strict title closers, bounded and escaped single/multiline reference labels, code/paragraph-aware single/multiline definitions, global definitions nested in blockquotes, pinned Unicode 17 full label case folding, exact whitespace/code-point bounds, adjacent-reference precedence, opaque code/autolink/inline-HTML label scanning, raw-source identifier normalization, empty reference destinations, and whitespace-guarded titles further harden link interchange. Nested image descriptions project to plain alt text; inline-node marks preserve links and emphasis around image atoms through Markdown, browser/server HTML, DOM rendering, JSON, and Yjs; nested emphasis, Unicode-aware closing-flanking enforcement, rule-of-three arithmetic, ASCII-only list separation, marker-style list boundaries, thematic-break/list precedence, link/inline-token precedence, unmatched delimiter preservation, outer-to-inner semantic HTML mark projection, continuous mixed-format links, and lazy-blockquote Setext precedence cover the current emphasis/list subset. A development-only neutral semantic oracle materializes real tabs, canonicalizes equivalent URI spellings, and regression-locks 563 of 652 official CommonMark examples while classifying 72 pending and 17 intentional policy/GFM/editor-model differences (ten caret-host cases additionally require exact permitted-difference and source/canonical round-trip proofs); it never compares native ASTs or ships a reference parser. Marker-relative list collection and export additionally preserve multi-digit indentation, lazy nested containers, and exact code whitespace; a recorded public-demo runbook covers rich paste, nested editing, Enter, undo/redo, and export/reimport. The earlier baseline was certified by the complete 564-test package gate and green Chromium/Firefox/WebKit/mobile [CI run for `0a7aef6`](https://github.com/eddolo/fountainjs/actions/runs/34004963074), plus the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34004963046). Full CommonMark/GFM conformance and deeper-structure source mapping are explicitly not claimed. |
| FORMAT-04 | Plain-text projection | Delivered | Preserve as a deliberately lossy boundary. |
| FORMAT-05 | DOCX, PDF, ODT, and EPUB workflows | Partial | The isolated DOM-free `fountainjs-editor/docx` entry imports/exports a bounded Word subset with archive/XML/media limits, caller-schema validation, immutable fidelity reports, verified embedded PNG/JPEG/GIF/WebP relationships, safe default data URLs, explicit host-owned URL-to-bytes resolution, block/inline images, text alternatives, dimensions, captions, and external/unsupported-media fallback. Pure-Node ESM/CommonJS, independent `python-docx`, recorded browser download/re-import, and side-by-side independent visual-render coverage remain permanent gates. The visual comparison has already corrected heading scale, paragraph spacing, image alignment, quote styling, table borders, and font fallback. The media batch passed 669 behavioral tests, 382 browser checks with 14 deliberate capability skips, and seven recorded human-use/export audits in [CI run `69091cf`](https://github.com/eddolo/fountainjs/actions/runs/34067541278); its [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34067541261) also passed. Existing page entries provide measured print-quality PDF projection, Chromium byte/text verification, and a recorded real-PDF/Poppler page-image audit. The browser PDF Workspace fills existing PDF form fields and adds text, highlights and drawn signatures on the original pages. The Conversion Lab can pass a selected PDF to that workspace while preserving its open conversion drafts. The workflow downloads the annotated PDF as a separate copy. Word body range and point comments pass DOCX and ODT round trips with browser editing and native LibreOffice reopening. Pending Word text insertions and deletions remain reviewable across DOCX and ODT, with browser history and native accept/reject verified. Supported Word run-formatting revisions also retain both property sets and accept or reject in LibreOffice. Independent body table rows also retain pending insertions and deletions, with browser undo and native accepted and rejected tables verified. DOCX direct replies and resolved flags survive native reopening and a second save. Supported Word comment emphasis, paragraphs and line breaks stay visible in the browser review panel and survive a native second save. Explicit Word comment character styles retain their effective fonts, sizes, RGB colors and supported emphasis across DOCX and ODT. Chromium, Firefox, WebKit and a native LibreOffice save verified the exports. Embedded theme colors in Word comments retain mapped colors, tints and shades through DOCX and ODT. Unresolved direct colors generate a warning. Supported comment highlights and solid text backgrounds survive review-panel edits and conversion between DOCX and ODT. Three desktop browsers and a native LibreOffice save verified the workflow. Implicit reader defaults remain open. Supported embedded Word theme text colors resolve into editable RGB through defaults, paragraph, character and table styles, and direct formatting. Three browser engines verified the edited and reopened DOCX. Paragraph and table-cell fills now use the same palette, including tint and shade, direct and inherited formatting, and explicit clearing. LibreOffice verified the five rendered fill colors against a cached-color source. See [theme color evidence](DOCX.md#editable-theme-colors-and-backgrounds). Modern comment identities and reactions, deeper Word layout and other structural or unsupported formatting revisions remain open. The optional DOM-free ODT entry and Conversion Lab read and write editable Writer text, supported lists and tables, basic paper geometry and packaged raster assets. Native ODT was reopened in LibreOffice and validated with OASIS 1.3 schemas. A three-page fixture preserved its running first/even/default headers and live current and total page fields. Supported MathML formula objects and multi-paragraph footnotes with repeated number references were edited, saved and reopened in Writer. Formula parts passed MathML 2 grammar validation. Writer range and point annotations retain authors and anchors through native save and reopen. Direct replies, the resolved flag, supported comment emphasis and web citations survive DOCX/ODT conversion and a native Writer reopen and save. Differently styled citation runs keep their full label in Writer and combine into one keyboard stop in the browser. Supported pending text insertions and deletions remain reviewable in Fountain and LibreOffice, including manual line breaks and independent list-item and table-cell paragraphs through DOCX and ODT conversion. Advanced layout, revisions, comment typography and embedded objects, reactions and broader formula fidelity remain open. The optional DOM-free EPUB entry and Conversion Lab locally import editable linear chapters and packaged raster images and export a reflowable book with chapter files, working cross-chapter links and retained EPUB 3 contents hierarchy. Supported chapter stylesheets now project alignment, typography and paragraph indents without fetching external resources. Book Studio retains the exact EPUB and verifies the illustrated title page, cover, authored contents links and styling through export and reopen. Newly added sections join the matching contents group in reading order across Book Studio preview, EPUB and Word. Moving a linked child ahead of its parent keeps both bookmarks in spine order and reports the changed nesting. The EPUBCheck reading-order warning and its repair were reproduced through Book Studio. A rebuilt real manuscript passed EPUBCheck 5.4.0 with its original cover bytes and all 124 contents links in spine order. Original-layout export patches identifiable text corrections, bold, italic, underline, strikethrough, subscript, superscript and external web or email links in the reading XHTML. It also removes uniquely identifiable ordinary prose paragraphs, including paragraphs inside quotations. Keyboard deletion, paragraph splitting and joining, undo, redo, native XHTML rendering and Book Studio reopening were verified in Chromium, Firefox and WebKit. A split inside a centered quotation was also exported and visually checked on a real imported book. Untouched package parts stay byte-identical. EPUB and Word import notes keep their source filenames in local drafts and saved Book Studio projects. The scrolling preview labels explicit page breaks. Numbered EPUB footnotes resolve across linear chapters. Book Studio opens the editable note and returns to the exact marker the author followed. Chromium, Firefox, and WebKit verified the editing workflows, and EPUBCheck reported no errors or warnings for the Book Studio and Conversion Lab exports. Fixed-layout editing and broader source-aware formatting and structural edits remain open. See [DOCX.md](DOCX.md), [PAGINATION.md](PAGINATION.md), [EPUB.md](EPUB.md), and [ODT.md](ODT.md). |
| SURFACE-01 | Plain DOM integration | Delivered | Add lifecycle stress and multi-editor tests. |
| SURFACE-02 | React integration | Delivered | Add server-rendering guidance and concurrent React coverage. |
| SURFACE-03 | Standards-based Web Component | Delivered | Public value/event/lifecycle and configurable schema/plugins remain available. Unreleased source adds opt-in native JSON FormData, required-content/custom-error validity, associated-label focus/naming, reset, fieldset disabling and state restoration. Real native ElementInternals and recorded public-workshop checks cover the bounded contract; full native-input, autofill and assistive-technology parity remain unclaimed. See [WEB_COMPONENT_FORMS.md](WEB_COMPONENT_FORMS.md). |
| SURFACE-04 | Native Vue, Svelte, and Angular bindings | Partial | Optional `/vue` composables/component, `/svelte` lifecycle/store/action and `/angular` signals/partial-Ivy directive; real compiled framework demos with ownership, SSR and browser editing checks. [Vue](VUE.md), [Svelte](SVELTE.md), [Angular](ANGULAR.md) guides. All three base adapters ship in [0.4.0-beta.2](https://github.com/eddolo/fountainjs/releases/tag/v0.4.0-beta.2). The Angular Forms and Vue fields ship portable JSON values and external resets. The development Angular field supports read-only submission and changes interaction modes without replacing the view. The development Svelte field tracks blur, supports read-only and disabled interaction, and preserves local history through reflected values. Its native form demo verifies rich marks and ordinary fields in FormData, disabled-value omission and reset in Chromium, Firefox and WebKit. All three development forms now demonstrate field-specific Bold, Undo and Redo. Recorded Chromium, Firefox and WebKit journeys verify backward selection, keyboard redo, submitted marks, mode restrictions and reset. Equivalent optional framework UI suites, broader framework-version and form coverage, and further production evidence remain open. |
| SURFACE-05 | Headless/server document processing | Delivered | `fountainjs-editor/core` exposes the model/schema, logical selections, transactions, editor state, commands, history, portable extension composition, generic collaboration, formats, migrations, stable IDs, and structured attributes behind a 50-module import gate. A real package consumer compiles with only `ES2023`, no ambient types, and `skipLibCheck: false`; packed ESM/CommonJS execute generic and Yjs collaboration with `document` and `window` absent; `html/server` supplies bounded HTML parsing. The complete 455-test package gate and 289-pass Chromium/Firefox/WebKit/mobile matrix are certified in [CI run `2c7ff4c`](https://github.com/eddolo/fountainjs/actions/runs/33979389234), with the corresponding [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33979389243). Native UI renderers remain explicitly outside this delivered server outcome. |
| SURFACE-06 | Structured whiteboard editing surface | Partial | The optional model and plain-DOM [whiteboard surface](WHITEBOARD.md) provide editable cards, ID-linked arrows, camera navigation, keyboard and touch selection, group movement and one transaction per drag. The launch plan downloads and reopens versioned JSON, validates endpoints and geometry, and supports read-only mode. Formatted notes and document cards use Fountain drafts with supported headings, lists and marks. Pen strokes preserve point geometry, color and width. Users can draw with the pointer or keyboard, move strokes with cards, and erase strokes in undoable gestures. Embedded PNG/JPEG/WebP images retain original bytes, descriptions, geometry and connectors through save/open. SVG and PNG downloads capture committed objects beyond the viewport. An author or reader can export only the current selection, cropped to its bounds with connectors between selected endpoints. Chromium, Firefox and WebKit cover formatted paste, drawing, image import and graphics export. A Chromium touch-emulation drag checks multi-point sampling. The shared-board demo uses retained Yjs to merge movement, independent text edits, formatting alongside a peer’s typing, and one paragraph split or join alongside a peer’s typing, with author-local undo in the same three engines. A single card draft save also carries typing, formatting and a paragraph split as one undoable edit. A loopback HTTP/SQLite reference verifies two independent author sessions and a reader, retaining pending edits across a room-server restart with author-local undo and server-enforced read-only access. A same-tab reload after reconnection recovers committed board changes from IndexedDB, merges with a peer, and acknowledges the durable save. A replaced room keeps the previous copy available as a board file. Host-owned document frames mount an independent Fountain editor directly on the canvas. The launch demo qualifies table editing, separate board and document undo, read-only opening, export with attached documents, and copy isolation on reimport. SVG and PNG exports can include host-authorized document artwork. The launch board preserves the edited checklist text and table in both image formats. An unavailable attachment still exports its frame title. The loopback board also mounts a checklist in a separate retained room with its own permissions, revision, and author undo. Two authors merge table-cell edits through a document-only outage, SQLite restart, and browser reload. Board edits continue syncing while only the document connection is interrupted. An automatic height mode grows and shrinks mounted frames after local or remote edits, caps the active view and scrolls, and respects the authored fixed mode. Measurements stay local to the canvas and add no board history or room revisions. The closed tile and graphics exports use the latest measurement in that view. Portable custom shapes store bounded JSON and an accessible fallback label. The launch demo mounts an approval component that supports native controls, pointer and keyboard movement, resize, connectors, undo, read-only access, and reopen. An unregistered shape preserves its data and displays its label. An optional host artwork renderer projects custom shapes as bounded SVG drawings, text, and local raster images. Chromium, Firefox, and WebKit verify the approval badge and connector in SVG and PNG, including its sampled output color and label fallback when reopened without a renderer. Retained Yjs merges a move with a concurrent data edit. Board selection clipboard transfer keeps internal connectors and clones authorized attached documents under fresh IDs. One undo reverses the paste. Chromium and Firefox pass the native cross-tab transfer, including a plain-text destination. WebKit on Windows passes the captured HTML event path. The launch demo also passes keyboard focus restoration, visible inline editing focus, and touch target checks at desktop and narrow widths. Native Safari clipboard, hosted deployment, and assistive-technology evidence remain open. |

### Production readiness and ecosystem

| ID | User outcome | Status | Work required for parity |
| --- | --- | --- | --- |
| PROD-01 | Cross-browser desktop confidence | Partial | A Chromium/Firefox/WebKit Playwright lane now covers core input, cross-block and semantic selections, mapped decorations, input-rule undo, and the React playground; expand it across every editing capability. |
| PROD-02 | Mobile and IME confidence | Partial | Cross-engine composition order, replacement input, deletion, history, and responsive-layout contracts run in Pixel/Chromium and iPhone/WebKit emulation. The public collaboration demo checks the mapped caret after a peer edit in Chromium, Firefox, and WebKit. Chromium also checks native candidate updates, commit, and cancel while a peer undoes text. Scrolling a virtual draft retains its active composition and shows the previous document until a concurrent change can be rendered. Independent retained clients verify a peer deletion during this workflow, with native Chromium commit and cancellation and composition events in three desktop engines. [Virtualization evidence](VIRTUALIZATION.md#scope-and-limits). Physical iOS and Android keyboards and autocorrect still need verification. See [composition during shared editing](COLLABORATION.md#composition-during-shared-editing). |
| PROD-03 | Accessibility conformance | Partial | Pinned axe-core checks cover seven initial main-page routes at desktop/narrow widths across Chromium, Firefox and WebKit (42 states), three Book Studio panels (18 states), plus nine supplied configuration forms and issue/task readers (66 axe states). Six saved-comment reader states receive DOM metadata/ARIA checks only; their empty sandbox remains intact. The strengthened 72-state interactive batch passes reported rules, focus retention and horizontal containment with incomplete/manual findings retained. Recorded keyboard/pointer regressions cover panel ownership, external focus during mutation repair, native field keys, settled hover contrast, table controls, code regions, linked text and block feedback. The [homepage suggestion and live-output audit](#homepage-suggestions-and-live-output--2026-11-29) passes 24 more states. The [whiteboard audit](#whiteboard-keyboard-and-touch-controls--2026-11-30) adds 18 keyboard and touch-emulated states across three browsers. Book Studio Library keyboard navigation passes six desktop and narrow-viewport Chromium, Firefox and WebKit journeys covering focus on open, Escape and Close, new manuscript activation and return to the saved draft. In Book Studio Page layout, [keyboard review of typed contents](../tests/browser/book-studio.spec.ts) passes in desktop Chromium, Firefox and WebKit. After applying or undoing page numbers and title links, focus returns to the refreshed review summary. A Chromium check at widths of 1280 and 390 CSS pixels found no axe violations in the expanded review panel. At a 320 CSS pixel viewport, the same three desktop engines verify keyboard dismissal and focus return for page numbers and running headers, and field-specific validation and recovery in custom paper settings. Chromium axe checks on these dialogs at 1280 and 320 pixels reported no violations. Narrow-screen note and alert contrast required manual review. The declared colors give 5.56:1 for notes and 7.12:1 for alerts against the dialog background. Other menu and custom-renderer states, assistive technology, and physical-device evidence remain open. |
| PROD-04 | RTL and localization | Partial | Optional paragraph/heading LTR/RTL/auto direction, selection-wide transactions, logical start/end alignment, browser/server HTML retention, Yjs and plain-Node tests are implemented. Recorded desktop Chromium/Firefox/WebKit use verifies native keyboard selection against a platform-specific untouched control, replacement, Enter/undo, explicit/auto direction and HTML reader direction; screenshots include a narrow viewport, not native mobile keyboard certification. Optional authored physical-left state works under RTL hosts and retained inherited-auto readers, survives supported JSON/Yjs/HTML/DOCX projection and reports Markdown loss. Fixed reading direction on paragraphs, headings and code blocks round-trips through DOCX. A Conversion Lab edit and download preserves the declared 12 pt heading gap, all four baselines and aligned horizontal edges within 0.4 pt in LibreOffice. The native reader's implicit built-in heading defaults remain reader-specific. Structural list/item, quote, table/row/cell and glossary direction now survives browser/server import, JSON/Yjs and HTML; children inherit parent changes. Undoable author controls, logical decorations, physical RTL table selection and resize pass nine recorded Windows desktop journeys including rowspan/colspan and mixed-direction merged cells. Ordinary Markdown reports direction loss. DOCX reports unsupported automatic, structural and inline-isolation direction. Physical table-side operations and fixed list/generic-move direction retention are implemented; the latter and whole-container/RTL-handle feedback have new local evidence. Editable HTML `<bdi>` isolation survives nested formatted runs, JSON and HTML reopening without contributing its text to the surrounding automatic direction. The React toolbar and DOM-free commands author, change and remove isolates while mapping the selected text positions. Clipped isolates paste inline without importing the source paragraph's direction and preserve line breaks in plain text. Native transfer to independent browser targets and Fountain passes in Chromium and Firefox. Shared-auto flattening/reparenting, native Word isolation, general host CSS, direction-incapable nodes, broader bidi/reordering and native mobile/assistive-technology input remain open. The supplied React toolbar and clipboard picker now accept hosted translations, with live English/Hebrew locale switching and undo verified in Chromium, Firefox and WebKit. Optional Hebrew catalogs cover the toolbar, clipboard picker and both review panels. A recorded bilingual review keeps draft replies, filters and open suggestions while switching locales. An optional DOM binding localizes marker names and tooltips on the existing view. Version history translates generated endpoint names, previews and restore controls while retaining saved names and document data. The developer guide also exercises the right-to-left slash menu within a left-to-right document. Localized built-ins match Hebrew and retain English search terms. See [slash menu localization](SLASH_COMMANDS.md#translate-the-menu). Additional catalogs and translation of other supplied surfaces remain open. The list checkpoint b614858 passes complete Linux CI; subsequent reordering code still requires its own matrix. |
| PROD-05 | Performance and memory budgets | Delivered | Reproducible production-build curves cover local, incremental-remote, and untrusted full-JSON updates through 10,000 blocks; heap gates cover a 2,000-edit live session and forty destroyed editors; raw startup-size ceilings remain enforced; immutable subtree validation, top-level DOM reconciliation, zero-churn React NodeViews, direct remote transactions, and text-only Yjs deltas prevent avoidable whole-document work. The 1,000-block input gate retains 999 block elements and caps input-to-paint in every desktop engine. Opt-in top-level virtualization now keeps fewer than 100 DOM blocks mounted in a real 100,000-block editor while preserving distant selection/editing, Japanese IME, rich copy, decorations, NodeViews, collaboration, scroll anchors, print, and mobile behavior. This is covered by 452 behavioral tests, the complete 289-pass Chromium/Firefox/WebKit/mobile [CI run for `8a6264e`](https://github.com/eddolo/fountainjs/actions/runs/33977243766), and the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33977243779). Measurements and explicit limits are in [the performance contract](PERFORMANCE.md) and [virtualization contract](VIRTUALIZATION.md). ProseMirror + Tiptap still has much deeper production evidence. |
| PROD-06 | Extension authoring and compatibility tooling | Delivered | Versioned SemVer manifests, exact extension-API compatibility, ordered requirements, hard duplicate/contribution conflicts, a non-destructive TypeScript package scaffold, a framework-neutral checked example, headless document/command/teardown conformance, and installation-wide `fountainjs-editor doctor` diagnostics ship in the public source and package. The generated package was packed, installed, built, tested, and diagnosed in an isolated consumer; the full gate passed with 319 behavioral tests; all 190 Chromium/Firefox/WebKit/mobile checks passed in the [CI run for `b11eb75`](https://github.com/eddolo/fountainjs/actions/runs/33926458877); the [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33926458876) succeeded; and the deployed developer guide was verified with the manifest, scaffold, conformance, doctor, and source links visible. The authoring contract and trust boundaries are documented in [EXTENSIONS.md](EXTENSIONS.md). This delivers tooling, not ecosystem-size parity: ProseMirror + Tiptap still has far more third-party extensions and maintainers. |
| PROD-07 | Stable releases and migrations | Delivered | Explicit API stability, deprecation, security-support, release, and rollback rules now accompany a DOM-free versioned document envelope; historical bare-v1 reads; deterministic sequential application-owned migrations; hostile-input bounds; host schema validation; and a published structural JSON Schema. A reviewed 344-file public-declaration snapshot detects accidental API changes, while exact version/tag/changelog checks, packed ESM/CommonJS/schema smoke tests, all-entry publint/Are the Types Wrong checks (including `./core`), intended-file inspection, budgets, OIDC provenance, and maintainer 2FA define the release route. This is covered by 326 behavioral tests and the complete 190-test Chromium/Firefox/WebKit/mobile [CI run for `ba7853e`](https://github.com/eddolo/fountainjs/actions/runs/33930475572), the successful [Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/33930475596), and live desktop/390px verification of the migration, portability, and release guidance with no console errors or page overflow. The expanded package boundary is rechecked by [CI run `2c7ff4c`](https://github.com/eddolo/fountainjs/actions/runs/33979389234). The contracts are documented in [MIGRATIONS.md](MIGRATIONS.md), [RELEASES.md](RELEASES.md), and [PORTABILITY_AUDIT.md](PORTABILITY_AUDIT.md). |
| PROD-08 | Operable collaboration/document backend | Host boundary | FountainJS deliberately accepts offline, WebSocket, WebRTC, managed, and custom providers instead of requiring one cloud. Ship a hardened self-host reference stack and deployment tests so teams are not forced to design the operational layer from scratch. |
| PROD-09 | Comment/document APIs, webhooks, and notifications | Host boundary | The [HTTP and SQLite comments reference](COMMENTS.md#local-http-and-sqlite-reference) serves scoped snapshots and atomic operations. Its browser adapter verifies independent reviewers, response-loss retry, forged-author rejection, read-only access and reopening persisted discussions. The [review outbox and signed webhook example](COMMENTS.md#deliver-review-notifications-and-webhooks) retain committed events and verify retry across worker restart. The [document API](MIGRATIONS.md#save-a-draft-against-its-current-revision) validates versioned snapshots, enforces independent save permissions, and preserves a conflicting draft in the browser. Two local HTTP hosts sharing SQLite verify conditional writes. Deployment, identity, retention and recipient policy remain with the host. |
| PROD-10 | Practical onboarding and one-layer customization | Partial | The developer guide and package-backed demos link to downloadable plain DOM, React, Vue, Svelte, Angular and Node.js starters for the published beta. The Vue project binds rich text through v-model and restores a locally saved review. The Svelte project uses the released action and state store to submit document JSON through native FormData and reopen a handoff with its marks and paragraph structure. The Vue and Svelte starter projects expose Bold, Undo and Redo. Independent installs against beta.9 verified button and keyboard history, saved formatting and fresh history after reload in Chromium, Firefox and WebKit. The Angular CLI starter compiles against the published beta outside the repository. Chromium, Firefox and WebKit verify rich-text form validation, formatting, undo/redo, save and reopen, disabled-control omission and reset. Clean package installs and browser journeys cover editing, undo/redo, JSON and the first custom block. The Node.js ZIP installs outside the repository and runs Markdown and HTML conversion with validated JSON, reported HTML losses, and exact unchanged Markdown. Broader task recipes and independent onboarding comparisons remain open. |

Ideas collected from current editor-community discussions are triaged in the
[opportunity record](ROADMAP_HISTORY.md). It distinguishes already delivered outcomes
from genuine gaps and treats upstream demand claims as research leads until the
original sources and present status are verified.

### Catalogue coverage notes

### Catalogue review — 2026-11-11

The previous assertion that every current upstream outcome was mapped was too
broad. This review checks the official
[Tiptap extension catalogue](https://tiptap.dev/docs/editor/extensions/overview)
and the feature pages below. It adds three explicit Missing outcomes rather
than treating a possible custom extension as delivered functionality.

- [Diagrams](https://tiptap.dev/docs/diagrams/getting-started/overview) documents
  editable chart data and source-backed flow diagrams. At the time of this review, DOC-20 was missing. The current DOC-20 row above tracks the first-party charts module and remaining diagram work.
- [Slots](https://tiptap.dev/docs/composable-docs/slots/getting-started/overview)
  documents validated document fields with Content Protection and variable
  bindings. The November 11 review recorded DOC-21 as Missing. The current
  DOC-21 row covers the [template workspace](../examples/starters/templates/README.md) and its remaining gaps.
- [Whiteboard](https://tiptap.dev/docs/editor/whiteboard/getting-started/overview)
  documents a board with editable shapes, camera navigation and optional
  collaboration. The catalogue audit recorded SURFACE-06 as Missing. The
  optional [whiteboard surface](WHITEBOARD.md) now covers core card workflows.

All three upstream pages label these features alpha/pilot at the review date.
Their presence is a coverage gap to track, not evidence of upstream production
quality or a reason to destabilize the fixed beta candidate. This is a dated
comparison, not a guarantee that a changing catalogue stays exhaustive.

Bundle extensions such as StarterKit, ListKit, TableKit, and TextStyleKit do not
receive duplicate rows because their underlying outcomes are already listed.
YouTube and Twitch map to DOC-07's provider-gated embeds; Audio maps to native
media; FileHandler maps to DOC-06/DOC-07 uploads; Gapcursor and Selection map to
CORE-04; Focus and Placeholder map to UI-07; Color and Background Color map to
DOC-13; and Snapshot, Compare, Comments, Collaboration, Tracked Changes, AI, and
Conversion map to their named rows above. A theoretically possible custom
extension is never counted as a delivered first-party capability.

## Delivery order

The programme follows dependency order rather than visible-feature order:

1. **Mapped editing foundation** — CORE-03 through CORE-10.
2. **Professional single-user editing** — DOC and UI rows.
3. **Collaboration and review** — COLLAB rows, built on mappings and decorations.
4. **Agent-grade editing** — AI rows, built on safe mapped transactions.
5. **Interoperability and first-party surfaces** — FORMAT and SURFACE rows.
6. **Production proof and ecosystem** — PROD rows.

No website, README, or npm description may claim Tiptap parity while any required
row remains Partial or Missing. Individual capabilities may be advertised only
with links to their release evidence.
