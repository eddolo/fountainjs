# Performance and memory contract

## Memory after editing a reopened room

Build `f0b9958e` reuses identical node counts, character counts and heights
at the same depth during a validation walk. Each new subtree still goes
through the portability checks. A change to the schema's type names still
invalidates the cached values.

The Chromium 151.0.7922.34 probe on Windows opened 5,000 paragraphs,
inserted two characters and kept the editor and shared room alive during
two garbage collections. Each row compares ten alternating pairs after two
warmups against `ec195f0f`. The probe checked initial snapshot bytes and
compared the edited model, DOM and encoded Yjs state. Values are median
paired differences. Positive times mean the candidate took longer.

| Seed client | Heap saved | Lower heap | Opening through layout | First edit through layout |
| --- | ---: | ---: | ---: | ---: |
| 123456789 | 278,308 bytes | 8/10 | +4.50 ms | +2.15 ms |
| 4294967295 | 279,810 bytes | 10/10 | +0.35 ms | −0.45 ms |

The memory saving depends on repeated paragraph shapes and text lengths.
Opening and first-edit timings showed no consistent speedup. To reproduce
on `f0b9958e`, run the following command once as written and once with
`--wide-client`.

```sh
node scripts/compare-yjs-seed.mjs ec195f0f --reopen --edits --layout --heap
```

## Memory after reopening a shared manuscript

The trusted V1 decoder now allocates each formatting reference as a
three-number array after validating the complete triple. Each Yjs item
still owns a separate array. Other JSON values use the existing fallback.

On Windows with Chromium 151.0.7922.34, build `4ff3a8f9` used the decoder from
`90248557` for the baseline. Each row covers ten alternating pairs after
two warmups. The probe measured live JS heap after two edits and two forced
collections, keeping the editor, view and shared document alive. Heap savings
are median within-pair differences. Times are per-build medians in ms through layout.

| Seed writer ID | Heap saved | Lower heap | Opening before → after | First edit before → after |
| --- | ---: | ---: | ---: | ---: |
| 123456789 | 281,334 bytes | 9/10 | 173.05 → 169.15 | 15.10 → 18.75 |
| 4294967295 | 553,736 bytes | 10/10 | 261.70 → 208.65 | 19.85 → 17.25 |

Both fixtures reached layout sooner in eight pairs. First-edit results
were mixed and absolute timings varied substantially between runs. The
memory result applies to these 5,000-paragraph fixtures. The probe checks
unchanged opening bytes and compares DOM, model and Yjs updates across
both builds. This comparison covers only FountainJS.

```sh
node scripts/compare-yjs-seed.mjs 90248557 --decoder --reopen --heap --edits --layout
node scripts/compare-yjs-seed.mjs 90248557 --decoder --reopen --heap --edits --layout --wide-client
```

## Reopening a room after deleting a paragraph

Run `node scripts/compare-yjs-seed.mjs ecce13a5 --reopen --deleted --edits --layout`.
The baseline creates 5,001 paragraphs and deletes the middle draft with an
editor transaction. Both builds reopen the same trusted snapshot with 5,000
visible paragraphs. The probe checks that opening leaves the bytes unchanged
and compares the model, rendered DOM and shared data after two edits.

Deleted records remain available for undo. When the tree traversal reaches
every live record, the reader can skip rebuilding the parent map and searching
for cycles. Unreachable live records still require recovery, including remote
edits hidden under a deleted ancestor.

In Chromium 151.0.7922.34 the median model time fell from 65.45 to 54.35 ms
and opening through layout from 193.40 to 177.10 ms. The latter improved in
6 of 10 alternating pairs after two warmups. The first edit through layout
took 16.30 versus 17.15 ms. The change targets tree reconstruction and leaves
the Yjs decoder unchanged.

## Creating a collaborative room from 5,000 paragraphs

The retained text store now encodes each initial style once. Capacity checks
and the subsequent Yjs write use the same string. The serialized size limit
still includes the maximum client and clock identifiers.

Chromium 151.0.7922.34 medians in milliseconds over ten alternating pairs
after two warmups, comparing the retained adapter at `e427e2a9` with this change.

| Configuration | Model before → after | Mount before → after | Through layout before → after |
| --- | ---: | ---: | ---: |
| Default | 156.35 → 145.00 | 15.90 → 20.90 | 208.85 → 202.55 |
| Structured attributes enabled | 160.35 → 145.25 | 15.45 → 20.30 | 213.05 → 203.05 |

Mount alone took longer. Creation through layout finished earlier in 7 of 10
default pairs and 8 of 10 structured pairs. The harness checks initial Yjs
bytes and rendered HTML, then compares the update, model and DOM after two
edits. These timings cover fresh rooms only. Saved snapshots bypass seeding.

```sh
node scripts/compare-yjs-seed.mjs e427e2a9 --edits --layout
node scripts/compare-yjs-seed.mjs e427e2a9 --structured --edits --layout
```

## Isolating snapshot replay from editor startup

To investigate where Chromium spends CPU time, run
`node scripts/compare-yjs-seed.mjs --compare-replay --profile --edits --layout`.
The two paths share an unminified bundle and the same 5,000-paragraph snapshot.
The runner samples each path five times at a requested interval of 150 µs.
It checks the opening bytes and DOM and the results of both edits as in the
timed comparison. The output groups self samples by function and generated
line number for replay, model setup, DOM mount and the optional layout flush.
With `--edits`, it also reports the first and second dispatch separately.
Each edit profile includes its layout flush when `--layout` is enabled.
Line zero indicates no generated source location. Use the bundle hash to
identify which generated lines belong together. The counts include garbage
collection and are diagnostic only. Run without `--profile` for timings.

In a local Chromium 151 run on editor source `8978340c`, native decoding
accounted for 555 replay samples on the stock path. On the trusted path the
largest groups were garbage collection (134), Yjs item integration (90) and
string reading (60). The two paths had similar layout flush counts (283 and
281). Check allocation costs separately from decoding before attributing
the remaining opening time to string handling.

For a change to the trusted V1 decoder alone, run
`node scripts/compare-yjs-seed.mjs a42f44eb --decoder --reopen --edits --layout`.
Both bundles use the current application. Only the baseline decoder comes
from the named revision. The default revision comparison substitutes selected
retained editor modules instead. With `--highlights` it substitutes decoration
and view modules. Check `identity.baselineOverrides` for the actual paths and
source hashes before attributing a result to a change. The report also includes
the full revision, current HEAD, whether the source, probe or lockfile had
local changes, hashes for the runner, probe, lockfile and both bundles, and
the Node, platform and Chromium versions.

With application source `ebe67a60` and Chromium 151.0.7922.34 on Windows,
median replay was 79.05 ms with the earlier decoder and 80.50 ms with the
current decoder. The current decoder finished replay earlier in three of ten
pairs. This run did not demonstrate a replay speedup. The two bundles produced
matching opening bytes and DOM, then matching model, DOM and update hashes
after the edits. These results do not measure Tiptap.

Run `node scripts/compare-yjs-seed.mjs --compare-replay --edits --layout`.
Both sides use one current bundle and the same synthetic 5,000-paragraph
snapshot. The baseline applies the update with stock Yjs. The candidate uses
`openTrustedYjsSnapshotV1`, reserved for complete, verified V1 snapshots.
Keep ordinary provider updates on the standard path.

On Chromium 151.0.7922.34 with editor source c728555c, median replay took
130.60 ms with stock Yjs and 71.10 ms with trusted replay. Opening through
layout took 224.45 ms and 168.25 ms respectively. Across ten alternating
pairs after two warmups, trusted replay finished through layout earlier
in all ten. The median within-pair difference was −49.30 ms. The harness
checks unchanged opening bytes and matching HTML, then compares model,
DOM and Yjs update hashes after two edits in the final paragraph.
These numbers compare two existing FountainJS paths on one machine.

For revision comparisons use `node scripts/compare-yjs-seed.mjs 54339cff --stock --edits --layout`
to apply stock Yjs on both sides. The existing `--reopen` option uses trusted
replay on both sides. In the JSON output, `paired` reports candidate minus
baseline within each pair and counts how often the candidate was lower.

## Opening a shared manuscript with 1,000 search highlights

Run `node scripts/compare-yjs-seed.mjs a30f3739 --reopen --highlights --edits --layout`.
In this mode the baseline substitutes the earlier decoration, DOM renderer
and view modules. Both builds use the same collaboration code and trusted
V1 snapshot. The probe highlights “Paragraph” in every fifth paragraph,
mounts all 5,000 paragraphs and types twice in the last one. It checks
identical shared bytes and initial HTML, the model and DOM text after
editing, and all 1,000 highlight locations before and after the edits.

[Chromium 151 timings and bundle hashes](yjs-highlights-a30f3739.json)
cover ten alternating pairs after two warmup pairs. Each median below
includes synchronous layout and excludes paint, network and input delivery.

| Median milliseconds | a30f3739 | Indexed ranges |
| --- | ---: | ---: |
| Open | 1,124.05 | 203.35 |
| First edit | 194.05 | 36.85 |
| Second edit | 189.95 | 27.30 |

All three timings improved in every measured pair. The main gain was in
mounting the decorated DOM. Snapshot loading stayed near 75 ms. This
comparison measures FountainJS against its own previous build. The separate
plain-text comparison with Tiptap remains open.

The [post-edit verification run](yjs-highlights-post-edit-354ff534.json)
uses the same command with editor sources at `354ff534`. The isolated probe
assigns the reopening writer a deterministic client ID distinct from the
seed writer. After the final timed edit it compares SHA-256 hashes of the
full Yjs V1 update, model JSON and editor HTML across both builds and every
trial. These hashes appear under `afterEdit`. Earlier reports checked text
after editing and recorded the wire and HTML digest only for opening.
The fixed IDs are for isolated fixtures only. Live peers need unique IDs.

Each decoration set stores one running maximum end position per range.
Lookup skips ranges ending before the query and stops once sorted starts
pass it. A long enclosing range can still force a linear scan. The view
reuses the index when no overlay widgets need separating.

## Book Studio draft snapshots

The first edit in an active chapter builds a complete JSON snapshot. Subsequent
edits compare immutable top-level blocks at the start and end of the previous
snapshot. Studio rebuilds the middle span and the root metadata. A single
change inside a table still rebuilds that table. The snapshot is local to the
editor subscription and expires when the author switches chapters.

In `tests/book-manuscript-body.test.ts`, a follow-up edit to paragraph 251
of 500 calls paragraph serialization once. The result matches a fresh full
serialization. The browser test matching `successive chapter autosaves`
compares downloaded project sections before and after reload. IndexedDB still
stores the full draft, so this measures a reduction in JSON construction work
only.

## Book Studio live word counts

The active editor reuses word totals for unchanged, immutable top-level blocks
in the same language. It still visits the chapter's block list. A changed
table or list is counted as a whole. Partial selections always count their
edge text, and the detailed statistics dialog computes character counts
separately.

Run the Book Studio browser test matching `recounts only changed blocks`.
It counts distinct paragraph strings passed to the browser's word segmenter
after editing paragraph 251 of 500. Chromium on d3547b5b processed all 500.
With block reuse, Chromium and WebKit processed one. The test also checks
the initial count, edited total and undo. This measures segmentation work
only. It gives no estimate of total typing latency or collaboration startup.

## Opening a shared manuscript with repeated text styles

Each built-in style validator remembers its last accepted string. This
avoids repeated parsing of identical font families, sizes, line heights,
letter spacing, foreground colors and highlights. Every input still goes
through the validator. A literal JSON `null` used to compare equal to the
normalizer's failure result. The six marks now reject it. Omit the field
to request the schema default.

The stock V1 manuscript comparison below used baseline `9bea9016` and
the same 2,089-block EPUB in Chromium 151.0.7922.34. Both builds verified
the full model before and after editing on a second peer.

| Median over ten pairs (ms) | 9bea9016 | With repeated style validation |
| --- | ---: | ---: |
| Construct editor model | 176.10 | 158.75 |
| Open through layout | 635.70 | 603.60 |
| First edit through layout | 109.35 | 108.80 |

Model construction was faster in nine pairs and opening through layout
in seven. First edits were faster in only four. This comparison covers a
style-heavy manuscript after import. It does not measure the plain-text
room comparison against Tiptap.

## Editing a shared manuscript with repeated text styles

The retained adapter can check unchanged built-in font family, font size,
text color and line height rules once per type on unrelated text edits.
Changing a validator, default or mark factory invalidates that shortcut.
Links and custom validators still run against individual inputs.

Using the EPUB procedure below with baseline `8e61baf7` and the same
2,089-block manuscript gave these medians in milliseconds in Chromium
151.0.7922.34. Compare within this run because timings vary between runs.

| Measurement | 8e61baf7 | With style reuse |
| --- | ---: | ---: |
| Open through layout | 667.15 | 650.05 |
| First edit through layout | 138.20 | 107.95 |

The first edit was faster in nine of ten measured pairs. Both builds
produced matching document and rendered text checks. This measures the
collaborative editor after import and excludes Book Studio's file loading.

### Checking the same edit on another peer

The manuscript comparison now opens a second editor during the first
warmup for each build, outside the timing window. Stock Yjs loads the
original snapshot on that peer. The benchmark verifies its entire model,
applies the writer's incremental update and checks the edited model again.
Each successful row records `manuscriptPeerVerified`. Both editors in a
pair use the same build. This checks local sync, without a network provider.

Run the command below with `8e61baf7` as the earlier build and `9bea9016`
as the candidate. Repeat with `--trusted-v1` only for complete verified
snapshots. With that flag both writers must reproduce the original bytes
before editing, and the second editor still uses stock Yjs.

| Replay | Open through layout (earlier → candidate, ms) | First edit through layout (earlier → candidate, ms) |
| --- | ---: | ---: |
| Stock V1 | 802.00 → 825.95 | 157.70 → 131.65 |
| Trusted V1 | 657.70 → 733.50 | 143.05 → 121.35 |

These separate Chromium runs used the same 2,089-block book and ten
measured pairs per row. Both peers passed in each comparison. The edit
improved in nine stock pairs and all ten trusted pairs. Opening medians
increased in both runs, so the evidence supports an edit improvement only.

## Editing prose beside bookmarks and formatted breaks

The retained adapter now checks formatting on inline nodes using the same
rules as text runs. For childless inline nodes such as empty HTML bookmarks
and inline images with scalar attributes, it replays the original attributes
against the current factory before reusing the projection. Changes to link
policy, image validation and bookmark invariants are covered by the peer
tests in `tests/yjs-retained-document.test.ts`.

Build `953f187d` and the candidate separately. Keep both builds under the
same checkout's dependency tree and run the following with a local EPUB.

```sh
node scripts/compare-yjs-formats.mjs dist --baseline=path/to/previous/dist --layout --manuscript=local.epub
```

The candidate importer supplies one spine body to both builds. Each opens
the same retained V1 bytes with stock Yjs and the same candidate stylesheet.
The harness compares the full model with the expected document before and
after inserting one character near the end, and compares rendered text hashes.
It measures the editor after import. Keep reports for private books local.

In Chromium 151.0.7922.34 a 2,089-block sample with 756 hard breaks, 123
bookmarks and two inline images yielded the following medians in milliseconds
over ten alternating pairs after two warmups.

| Measurement | 953f187d | Updated adapter |
| --- | ---: | ---: |
| Open through layout | 636.30 | 650.10 |
| First edit through layout | 174.65 | 129.40 |

The edit was faster in all ten pairs. Opening was slightly slower by median.
These results concern one manuscript and exclude network, paint and image
decoding completion. They do not establish typing latency for every book.

## Editing a shared document containing a blank paragraph

A paragraph with one explicit empty text field used to force a complete
projection on every edit elsewhere. Its placeholder has no sibling that can
suppress it, so the retained adapter can keep the validated projection when
an unrelated text run changes. Filling that blank still rebuilds the projection.
The two-peer test matching `beside a blank paragraph` checks this distinction
and restores the original bold empty field on undo.

Run `node scripts/compare-yjs-seed.mjs 495108a8 --reopen --edits --layout --blank`.
Paragraph 2,501 of 5,000 has an empty text field. The probe opens identical
trusted V1 bytes and inserts two characters into the last paragraph in separate
transactions. It checks the snapshot bytes, initial markup, edited model and
DOM. [Two Chromium 151 runs](yjs-blank-495108a8.json) each used ten alternating
pairs after two warmups. Medians in milliseconds include synchronous layout.

| Run | Open before → after | First edit before → after | Second edit before → after |
| --- | ---: | ---: | ---: |
| 1 | 177.15 → 177.05 | 31.90 → 17.30 | 20.85 → 8.90 |
| 2 | 201.85 → 203.60 | 33.85 → 19.95 | 27.00 → 7.15 |

The first edit was faster in 19 of 20 pairs and the second in all 20.
Opening was faster in nine. The change addresses editing in this document
shape. The benchmark excludes network, paint and input delivery.

## Separating initial layout from collaboration edits

Run `node scripts/compare-yjs-seed.mjs 54339cff --reopen --edits --layout`.
The comparison replaces only retained document, adapter, text and node modules
with the baseline versions. Each fresh page opens the same trusted V1 snapshot,
mounts all 5,000 paragraphs, checks the wire bytes and edits the final paragraph
twice. Both versions must produce identical initial markup and correct text
throughout the model and DOM after editing.

The optional `--layout` flag reads the view height after mounting and after each
command. The `ThroughLayout` fields include that work. Without the flag a native
selection read inside a command can force the browser to finish pending layout.
A Chromium trace showed this happening during the first dispatch in
`SelectionHandler.ownsDOMSelection`. Comparing those dispatch times directly
with edits made after the document has been displayed overstates the cost of
the edit itself. Neither mode measures paint or input delivery.

The updated validator checks each distinct node type name once per walk and
skips key enumeration for the model's two known frozen attribute objects.
It still checks individual text strings and custom attributes.
[Two Chromium 151 runs](yjs-layout-54339cff.json) used ten alternating pairs
each after two warmups. Times are medians in milliseconds, before → after.

| Run | Open through layout | First dispatch | First edit through layout | Second edit through layout |
| --- | ---: | ---: | ---: | ---: |
| 1 | 196.65 → 197.25 | 17.55 → 15.10 | 20.10 → 17.20 | 7.65 → 7.25 |
| 2 | 179.40 → 199.45 | 16.00 → 15.65 | 17.95 → 18.75 | 6.90 → 7.30 |

The first edit through layout was faster in 12 of 20 pairs, the second in
seven. The results establish less repeated validation work but do not show
a consistent improvement in overall editing latency.

## Checking ownership when reopening a shared document

The retained adapter records each visited node's parent during projection.
This replaces separate child sets for parents with multiple children. A
repeated reference from the same parent renders once and produces a diagnostic.
A second owner still fails validation. Recovery starts with a fresh traversal.

Run `node scripts/compare-yjs-seed.mjs 2740475c --reopen --edits`.
[Two Chromium 151 runs](yjs-ownership-2740475c.json) each measured ten
alternating pairs after two warmups, using the same trusted V1 snapshot
of 5,000 paragraphs. Both builds preserved the snapshot bytes and produced
identical initial DOM. The probe checks the model and DOM after two edits
in the last paragraph. Values are medians in milliseconds, before → after.

| Run | Create model and editor | Open through mount | First edit | Second edit |
| --- | ---: | ---: | ---: | ---: |
| 1 | 61.15 → 56.75 | 163.25 → 154.45 | 65.10 → 68.55 | 8.10 → 8.55 |
| 2 | 62.95 → 58.15 | 161.60 → 164.60 | 64.35 → 65.60 | 8.40 → 10.20 |

Model creation was faster in 13 of 20 pairs and opening through mount in
11. Both edit medians rose in each run. These samples do not establish
an overall speedup. They exclude layout, paint, transport and admission.

## Collaboration format trade-offs

For a comparison you plan to publish, run
`node scripts/compare-yjs-formats.mjs --build` from a clean checkout.
This builds the library before importing it and records the full Git revision
in `fountainCommit`. For an existing build that field is `null`, since a
previously compiled directory can differ from the current source.
Both modes fingerprint the sorted names and SHA-256 hashes of the top-level
JavaScript modules in each distribution. The run fails if that fingerprint
changes. The browser bundle, harness and input snapshots have separate hashes.

Run `pnpm build` and then `node scripts/compare-yjs-formats.mjs` with
Playwright Chromium installed. The diagnostic opens separate synthetic
5,000-paragraph V1 rooms, checks every paragraph in the model and DOM and
edits the last paragraph. The Node check moves a paragraph while another
author inserts a character, exchanges updates in both orders and checks
the resulting text through undo and redo. It reports failures in the
legacy XML control and requires the default retained adapter to preserve
the edit.

| FountainJS adapter | Yjs items | V1 bytes | Apply | Create editor | Mount | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Default retained | 90,010 | 3,618,345 | 191 ms | 74.75 ms | 38.75 ms | 304.50 ms |
| Legacy XML | 35,002 | 912,816 | 51.80 ms | 42.60 ms | 35.75 ms | 130.15 ms |

Local library `58945482`, Chromium 151.0.7922.34, Yjs 13.6.32.
Each timing is a separate median over ten alternating pairs of fresh pages
after two warm-up pairs. The timer excludes transport, layout and paint.
Compare within this experiment only. The XML adapter lost the inserted
character after the move in both orders, including after undo and redo.
The retained adapter preserved it throughout. Switching to XML for faster
startup would sacrifice a verified editing guarantee.

## Editing a shared chapter with headings and lists

A built-in heading or list previously forced full document reconstruction on
each text edit. The retained adapter now reuses unchanged branches when the
heading level, list start and list layout rules are unchanged. Changing a rule
still triggers full validation. The two-peer tests in
`tests/yjs-retained-document.test.ts` exercise edits in a heading, a numbered
list starting at zero and a bulleted list.

[Chromium samples](yjs-chapters-c6078648.json) for 5,000 blocks with a centered
heading every 100 blocks and bold every tenth block. Each figure is the median
in milliseconds after dropping the first two of twelve runs, including layout.

| Loader | First edit before | First edit after | Opening before | Opening after |
| --- | ---: | ---: | ---: | ---: |
| Stock V1 | 59.10 | 22.10 | 245.05 | 262.80 |
| Trusted V1 | 38.90 | 22.05 | 202.70 | 205.50 |

Build `a87708fc` and `c6078648` separately with `pnpm build` and run
`node scripts/compare-yjs-formats.mjs dist --trusted-v1 --layout --chapters`.
The snapshots matched across builds. The edit improved while opening took longer
in the second run. This fixture excludes lists, images and custom validators.

## Matched collaboration opening on d7176dab

[Recorded samples and build hashes](yjs-matched-d7176dab.json) cover
5,000 plain paragraphs in Chromium 151.0.7922.34 on Windows with Yjs
13.6.32. Each adapter opened its snapshot without changing the encoded
bytes. In the first warmup, a second mounted editor opened the original
snapshot and received just the missing Yjs update after the first edit.
The benchmark checked every paragraph in the second editor's model and
DOM before and after delivery and compared the two writers' JSON.

| Adapter | Replay | Model and mount | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: | ---: |
| FountainJS stock V1 | 129.25 | 63.65 | 225.40 | 14.20 |
| FountainJS trusted V1 | 73.65 | 68.50 | 173.75 | 14.80 |
| Tiptap 2.27.3 | 18.95 | 34.45 | 78.25 | 10.55 |

Times are independent medians in milliseconds from ten runs after two
warmups. They exclude network, admission, paint and peer verification.
The trusted path still took 2.22 times as long as Tiptap to open. It
requires a complete host-verified snapshot. The first edit appends one
character to the last paragraph. The recorded update size is a single
warmup observation and can vary with writer IDs. The earlier comparison
checked opening bytes only for trusted replay, so its first-edit timings
are not directly comparable.

To reproduce, use a clean checkout of `d7176dab14f1fc77cd85b47929a496cefb1baa11`
and the [pinned fixture](#matched-collaboration-opening-on-2e6b339a).

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node scripts/compare-yjs-formats.mjs --build --trusted-v1 --layout --tiptap=path/to/fixture
```

## Matched collaboration opening on 1452a668

[Raw runs and build fingerprints](yjs-matched-1452a668.json) for Chromium
151.0.7922.34 on Windows with Yjs 13.6.32. The benchmark mounted all 5,000
plain paragraphs and inserted one character at the end. Each value is the
median in milliseconds over ten runs per adapter after two warmups.
Network, admission and paint are excluded.

| Adapter | Replay | Model and mount | Layout | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: | ---: | ---: |
| FountainJS stock V1 | 129.40 | 63.70 | 32.85 | 227.30 | 14.35 |
| FountainJS trusted V1 | 69.95 | 67.05 | 32.10 | 172.10 | 15.10 |
| Tiptap 2.27.3 | 16.95 | 36.40 | 23.50 | 78.15 | 9.60 |

The trusted loader took 2.20 times as long as Tiptap through layout. The
largest stage difference was replay (53.00 ms), followed by building and
mounting the editor (30.65 ms). Each median is calculated independently.
FountainJS replayed 90,010 structs in 3,618,345 bytes on both paths. Tiptap
replayed 15,000 in 260,589 bytes. Only use trusted replay with complete
snapshots verified by the host. This test does not measure sustained typing.

To reproduce, use a clean checkout of
`1452a668861dd99777a49b5ae4b5295ef47d5823` and the
[pinned Tiptap fixture](#matched-collaboration-opening-on-2e6b339a).

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node scripts/compare-yjs-formats.mjs --build --trusted-v1 --layout --tiptap=path/to/fixture
```

## Matched collaboration opening on 0d9c9f20

[Raw runs and build fingerprints](yjs-matched-0d9c9f20.json) cover the same
5,000 plain paragraphs in fully mounted editors on Chromium 151.0.7922.34
with Yjs 13.6.32. Values are local medians in milliseconds over ten runs
after two warmups per adapter. They exclude network, admission and paint.

| Adapter | Snapshot replay | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: |
| FountainJS stock V1 | 122.00 | 213.00 | 15.15 |
| FountainJS trusted V1 | 67.30 | 162.25 | 14.35 |
| Tiptap 2.27.3 | 18.65 | 75.50 | 10.55 |

Snapshot replay accounts for most of the opening gap. FountainJS replayed
90,010 structs in 3,618,345 bytes and Tiptap replayed 15,000 in 260,589 bytes.
Use trusted V1 only for snapshots verified by the host. This comparison
excludes public `openYjsRoom` admission checks and does not measure sustained typing.

Use a clean checkout of `0d9c9f20984e8eb85a251b6f877183c9c965714b` and
the [separate pinned Tiptap fixture](#matched-collaboration-opening-on-2e6b339a).
Run `pnpm install --frozen-lockfile`, then `pnpm exec playwright install chromium`.
The following command builds the library and records the commit, runtime
fingerprint and harness hash alongside the timings.

```sh
node scripts/compare-yjs-formats.mjs --build --trusted-v1 --layout --tiptap=path/to/fixture
```

## Matched collaboration opening on c9df5fbb

[Raw timings, versions, snapshot hashes and source commit](yjs-matched-c9df5fbb.json)
cover 5,000 plain paragraphs and one character inserted at the end. Chromium
151 mounted all paragraphs. The harness checked the model and DOM before
and after editing. Medians in milliseconds exclude the first two of twelve
runs per adapter. The stages have independent medians, so their sum can
differ from the median total. Network, admission and paint are excluded.

| Adapter | Replay | Build and mount | Layout | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: | ---: | ---: |
| FountainJS stock V1 | 125.50 | 65.95 | 31.50 | 224.30 | 17.05 |
| FountainJS trusted V1 | 69.30 | 70.80 | 32.35 | 169.00 | 14.95 |
| Tiptap 2.27.3 | 17.65 | 35.05 | 24.55 | 76.70 | 9.80 |

The two FountainJS loaders consumed identical snapshots of 3,618,345 bytes
with 90,010 Yjs structs. Tiptap used 260,589 bytes and 15,000 structs.
Replay alone differed by 51.65 ms between trusted V1 and Tiptap, and editor
setup through mount differed by 35.75 ms. Both remain significant. Use
trusted replay only for complete snapshots that the host has verified.
The separate highlighted-document comparison above measures a different
workload against an earlier FountainJS build.

To reproduce, use commit `c9df5fbb3f60a11edf9b233e5aba7d9f842c575d` with
the [same installation steps and comparison command](#matched-collaboration-opening-on-2e6b339a)
as the previous run.

## Matched collaboration opening on 2e6b339a

[Chromium 151 samples and exact commit](yjs-matched-2e6b339a.json) for 5,000 plain
paragraphs. The browser mounted every paragraph and inserted one character at
the end. Each column shows the median in milliseconds over ten runs per adapter
after two warmups. Layout is synchronous. Network, admission and paint are excluded.

| Adapter | Apply snapshot | Open through mount | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: | ---: |
| FountainJS with stock Yjs replay | 142.45 | 209.40 | 242.35 | 16.70 |
| FountainJS with trusted V1 replay | 72.95 | 143.10 | 175.05 | 22.40 |
| Tiptap 2.27.3 | 19.35 | 61.90 | 87.50 | 11.80 |

Both FountainJS paths used the same 3,618,345-byte snapshot. Tiptap represented
the same text in 260,589 bytes. Snapshot replay alone accounts for 53.60 ms of
the gap between trusted FountainJS and Tiptap. The trusted helper requires a
complete, verified snapshot. One first edit does not measure sustained typing.

To reproduce, check out the recorded commit, install dependencies with
`pnpm install --frozen-lockfile`, run `pnpm build` and install Chromium with
`pnpm exec playwright install chromium`. In a separate empty folder install
`@tiptap/core@2.27.3`, `@tiptap/pm@2.27.3`, `@tiptap/starter-kit@2.27.3`,
`@tiptap/extension-collaboration@2.27.3` and `yjs@13.6.32`. From the
FountainJS checkout, run the following with that folder's path.

```sh
node scripts/compare-yjs-formats.mjs dist --trusted-v1 --layout --tiptap=path/to/fixture
```

## Matched collaboration opening on 8f732984

Run `pnpm build` followed by
`node scripts/compare-yjs-formats.mjs dist --trusted-v1 --layout --tiptap=path/to/fixture`.
Use the [pinned comparison dependencies](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md).
[Chromium 151 measurements](yjs-matched-8f732984.json) cover 5,000 plain paragraphs
in the model and DOM, checked again after inserting a character at the end.
Each column is a separate median in milliseconds across ten measured runs.

| Adapter | Apply snapshot | Open through mount | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: | ---: |
| FountainJS with stock Yjs replay | 138.85 | 218.45 | 256.20 | 20.85 |
| FountainJS with trusted V1 replay | 71.00 | 148.80 | 186.70 | 24.50 |
| Tiptap 2.27.3 | 19.75 | 57.20 | 86.55 | 11.90 |

Both FountainJS runs replayed identical bytes. The trusted loader reduced opening
time in this run but requires a trusted snapshot. The remaining replay gap alone
was 51.25 ms even with that loader. Tiptap used its own Yjs representation of
the same content. These local timings exclude network and paint. A single
programmatic edit cannot establish sustained typing performance.

## Reading initial placements in V1 rooms

At the time of this measurement, trusted snapshot and checkpoint replay recognized the exact two-field
seed records for child and parent placements. The decoder reads the ID as
UTF-8 and creates a separate object per placement. Other placements keep
the general decoding path. Provider traffic and wire bytes stay unchanged.

[Two Chromium 151 runs](yjs-seed-placement-bc931936.json) compared the decoder
at `bc931936` with this change on identical 5,000-paragraph snapshots. Each
run used ten alternating pairs after two warmups. Times are medians in milliseconds.

| Run | Previous apply | New apply | Previous through mount | New through mount |
| --- | ---: | ---: | ---: | ---: |
| 1 | 68.90 | 67.15 | 137.35 | 133.70 |
| 2 | 70.00 | 66.95 | 138.35 | 133.30 |

Record reading was faster in 14 of 20 pairs, snapshot application in 10 and
opening through mount in 13. The lower medians are a small signal amid
run-to-run variability. A consistent end-to-end speedup remains unproven.

To reproduce, save the prior decoder beside package.json and set
`FOUNTAIN_DECODER_BASELINE` to its path. After building, run
`node scripts/compare-yjs-opening.mjs dist --string-cache --mount --apply-phases`.
Here `v1` is the previous FountainJS decoder and `cached` is the current one.
This comparison excludes Tiptap, network latency and checkpoint admission.

## Reading paragraph boundaries in large V1 snapshots

The isolated decoder recognizes a single unescaped partition identifier
and creates a fresh marker object. Other JSON uses the existing parser.
This affects trusted V1 replay and checkpoint decoding. Provider delivery
and the stored bytes are unchanged.

[Two Chromium 151 comparisons](yjs-marker-decoder-7a171f68.json) used the
same 5,000-paragraph snapshot in ten alternating pairs after two warmups.
To reproduce, follow the V1 placement instructions below with baseline
`7a171f68` and add `--apply-phases`. Each cell shows the two run medians
in milliseconds. The record reading phase is included in snapshot application.

| Stage | Previous decoder | With marker recognition |
| --- | ---: | ---: |
| Read Yjs records | 39.45 / 39.90 | 36.95 / 36.50 |
| Apply snapshot | 75.50 / 75.75 | 72.55 / 72.45 |
| Open through layout | 189.00 / 181.85 | 179.80 / 173.65 |

Layout timings include work outside the decoder and vary independently.
These measurements compare two FountainJS builds. The developer guide's
edited-room example also passed in Chromium, Firefox and WebKit.

## Replaying references in large V1 snapshots

The isolated V1 decoder reads a client and clock as two unsigned 32-bit
integers when both fit. Wider and incomplete references go to stock Yjs
from the original cursor. This affects trusted snapshot and checkpoint
replay. It leaves the wire format and ordinary provider delivery unchanged.

[Two Chromium 151 runs](yjs-reference-decoder-3ed9e1ed.json) compared the
previous decoder at `3ed9e1ed` with the new decoder inside the same build.
To reproduce, use the V1 placement comparison below with `3ed9e1ed` as the
baseline. Each run used ten alternating pairs after two warmups and identical
5,000-paragraph snapshots. Times are independent medians in milliseconds.

| Run | Prior replay | New replay | Prior through layout | New through layout |
| --- | ---: | ---: | ---: | ---: |
| 1 | 64.45 | 63.15 | 157.45 | 157.35 |
| 2 | 65.20 | 63.45 | 156.90 | 156.60 |

The new decoder applied the update sooner in 15 of 20 pairs. Median time
through layout was effectively unchanged. This comparison excludes the
public loader's snapshot copy and does not measure Tiptap.

## First and second edits after reopening a room

Run `node scripts/compare-yjs-seed.mjs 7d9c9951 --reopen --edits` in this
checkout. In fresh Chromium pages the probe loads identical V1 bytes,
verifies that opening preserved the update, then inserts two characters
at the end of paragraph 5,000 in separate transactions. It checks every
paragraph in both the model and DOM after the edits. Timings cover
synchronous dispatch, including any incidental layout. The probe did not explicitly force layout or measure paint or transport.

A walk over 5,000 plain paragraphs now inspects the mark serializer
descriptor once instead of once per node (10,001 inspections). This
applies to unmarked model defaults and cached immutable subtrees.
Custom metadata still receives live checks. Each call starts fresh.

[Ten alternating pairs in Chromium 151](yjs-edit-7d9c9951.json) measured
median first edits of 60.30 ms before and 59.35 ms after the change.
Second edits measured 9.35 and 9.00 ms respectively. First edits were
faster in six pairs and slower in four. The variation exceeds the median
difference. The reduction in descriptor checks is covered by a unit test,
and the end-to-end performance gap remains open.

## Retained room memory after opening

Run `node scripts/compare-yjs-seed.mjs d51643c6 --reopen --heap` with Playwright
Chromium installed. The harness bundles the current source twice, substituting
the baseline retained document, adapter and text modules in the control.
It checks the same V1 bytes and mounted HTML, edits the last paragraph and
checks all 5,000 paragraphs in the model and DOM. Each fresh page keeps
the editor, view and Yjs document alive during two garbage collections.
The sample measures JavaScript heap in that page after the edit. It excludes
native DOM memory and does not measure peak allocation.

[Ten alternating pairs in Chromium 151](yjs-room-heap-d51643c6.json) after
two warm-up pairs gave median heap readings of 29,873,396 bytes before and
29,655,574 bytes after removing the redundant decoded-style cache entries
for plain leaves. Complex styles still use the cache. Median model creation
was 49.80 and 49.75 ms, and total opening through mount was 131.25 and
133.80 ms respectively. These results show a modest memory saving on this
fixture. They do not establish faster opening or parity with Tiptap.

## Retained stream counts

On reopening 5,000 plain paragraphs the stream-count index now holds zero
entries instead of 5,000. A single split adds one entry. Joining it again
removes that entry. Remote edits must still account for every visible
partition. When the fast path cannot prove that, the full projection checks
the visible document.

Run `node scripts/compare-yjs-seed.mjs 105d918e --reopen` on this revision.
Across [ten matched Chromium pairs](yjs-stream-counts-105d918e.json) the
median model time went from 66.8 to 57.3 ms and median reopen time through
DOM mount went from 172.7 to 152.2 ms. Both builds used the same snapshot
and mounted all 5,000 paragraphs. Timings vary across runs and exclude
layout and paint. The index reduction is deterministic. This comparison
does not measure total heap usage or performance against Tiptap.

## Memory used by the retained node index

The forward index now uses a prototype-free dictionary for root, decimal
and dotted node paths. The reverse index still records one path per unique
node identity. The two indexes are replaced together after structural edits.

Run `node scripts/compare-yjs-seed.mjs 31b3e78e --reopen --edits --heap`.
In [ten alternating Chromium pairs](yjs-path-index-31b3e78e.json), median
JavaScript heap after two edits to paragraph 5,000 and two garbage collections
fell from 29,716,290 to 29,545,724 bytes. This excludes native DOM memory.
Median opening through mount changed from 162.5 to 157.2 ms, but snapshot
loading alone varied by 13.5 ms with unchanged loader code. Model construction
took 55.7 and 60.8 ms respectively. These results do not establish faster opening.

The developer guide's large-room check also passed in Chromium, Firefox and
WebKit. Editing the final paragraph invalidated an in-flight snapshot check.
Both readers then reproduced the revised document and its exact update bytes.

## Text anchors in a reopened room

A partition with a single run now stores its anchor directly. Formatting
can split the run into several entries. At the boundary, the anchor's
association selects the preceding or following run, including after undo
and redo.

Run `node scripts/compare-yjs-seed.mjs 1ccb53ed --reopen --edits --heap`.
Across [ten alternating Chromium pairs](yjs-anchor-index-1ccb53ed.json)
using the same 5,000-paragraph snapshot, median retained JavaScript heap
after two edits and garbage collection fell from 29,551,256 to 29,412,026
bytes. Median time through mount was effectively unchanged at 149.15 and
149.05 ms. This comparison measures two FountainJS builds and excludes
native DOM memory.

## Text ownership during structural edits

Rooms without split placements now collect text ownership during the existing
structural edit traversal. Ordinary typing uses the checked partition bindings.
Rooms with split placements still retain the projected order for reconciliation.

Run `node scripts/compare-yjs-seed.mjs d9f5aa28 --reopen --edits --heap`.
In Chromium 151 the median retained heap after two edits in a 5,000-paragraph
room fell by [210.5 KiB](yjs-owners-d9f5aa28-1.json) and
[211.3 KiB](yjs-owners-d9f5aa28-2.json). Wire and DOM hashes matched.
Median opening through mount moved from 138.9 to 144.5 ms in the first run
and 142.2 to 134.6 ms in the second. This supports a small memory saving.
Opening speed remains inconclusive. The probe excludes layout and does
not measure the cost of structural edits or compare against Tiptap.

## Retained path indexes

The binding walk takes a separate path snapshot for each location. The store
freezes a snapshot when returning an identity or text anchor path to a caller.
On the same normalized 5,000-paragraph tree, building the four lookup maps
took 2.65 ms median on `66162716` and 1.90 ms with this change. This isolated
Chromium 151.0.7922.34 measurement compared the serialized entries of all
four maps and alternated 30 measured pairs after six warm-up pairs.

Run `node scripts/compare-yjs-seed.mjs 66162716 --reopen` on this revision
to measure the full workflow. Ten alternating pairs on the same V1 snapshot
(SHA-256 prefix `50061eede3d2`) measured 275.2 and 246.15 ms median through
DOM mounting. The unchanged decoder alone varied by 20.5 ms between groups.
The overall result is inconclusive. Each page checked the encoded update,
rendered paragraphs, connection and a final-paragraph edit.

## Retrying the same saved room

When a client resends the complete V1 checkpoint byte for byte, the reference
room authority verifies the saved checkpoint once and acknowledges that copy.
It still runs host projection checks and rejects changes to shared state.
Different bytes, even at the same length, require the usual history comparison
and merge. Writers still need a current epoch and a writable room.

A local Node 24.24.0 measurement of `applyRetainedRoomUpdate` compared
`f265f118` with this change on the same 3,618,345-byte checkpoint. It used
5,000 paragraphs named `Paragraph 0` through `Paragraph 4999`, client ID
123456789 and no additional host projection callback. Eight pairs alternated
order. After two warmups the previous implementation took 751, 807, 797, 808,
738 and 810 ms (median 802 ms). Reusing the verified checkpoint took 182,
189, 196, 183, 185 and 178 ms (median 184 ms). Every result matched the
original manifest and update bytes. These timings cover server-side exact
retries only. They exclude network and storage time, initial browser opening
and updates containing new edits.

## Preparing checkpoint checksums

Checkpoint serialization reuses up to 128 escaped property names per call.
It sorts keys and reads values for each object, including repeated objects.
On Chromium 151.0.7922.34, canonical JSON serialization plus UTF-8 encoding
of a loaded 5,000-paragraph projection measured 8.70 ms median on `c210019a`
and 5.05 ms with the change. The new path was faster in 26 of 30 alternating
pairs after four warm-ups. Each sample matched the original 488,916-character
string from the retained seed with SHA-256 prefix `abd29685`. This excludes
Yjs update application, hashing and editor setup.

A separate 5,000-paragraph checkpoint verified and saved again with the same
SHA-256 in Chromium 151.0.7922.34, Firefox 153.0 and WebKit 26.5
(`88ff13d75c9fbdce994734886124742fa21b43815e0038e0902ff490c089f9e9`).

## Reading retained placements

For a matching placement, the tree traversal reuses the parent ID and token
it has already validated. Stale placements still undergo both identity checks.
A separate change skips per-child split lookups when the physical split map
is empty. The reader checks the map again on every traversal, including reads
inside a transaction.

In Chromium 151.0.7922.34, the median time for RetainedNodeStore.project()
fell from 5.95 to 4.95 ms against baseline `96511663`. Both implementations
read the same loaded 5,000-paragraph Y.Doc (seed SHA-256 prefix `abd29685`).
The probe compared the full projected trees, then alternated order across
four warm-up pairs and 30 measured pairs. This timing covers only the
placement change. It excludes split lookups, Yjs update application, editor
setup and rendering. The end-to-end cold-open gap remains open.

## Building retained path indexes

The initial traversal now builds each lookup key from its parent key and
stores a frozen copy of the current path. In Chromium 151.0.7922.34, each
pair constructed a fresh RetainedDocumentStore and called read() against
the same loaded Y.Doc. After timing, the comparison checked the document
JSON and the identity-to-path round trip for every paragraph. The baseline
was `0617bbdd`, with four warm-up pairs and 30 alternating measured pairs
for each 5,000-paragraph fixture described below.

| Seed SHA-256 prefix | Previous median | New median | Faster pairs |
| --- | ---: | ---: | ---: |
| `1c5ba623` | 60.2 ms | 56.7 ms | 19/30 |
| `df145db1` | 61.85 ms | 54.5 ms | 17/30 |

The high pair-to-pair variation limits confidence in the size of the gain.
The measurement excludes applying the update and mounting the editor.

## Discarded default-alignment opening experiment

Using the same stock V1 comparison below with baseline `82c06fb6`, a trial
reused the frozen left-alignment object after validating decoded fields and
skipped attribute enumeration for the two canonical frozen objects. It also
removed a duplicate empty-attribute check when rebuilding styled text.

| Chromium 151 median ms, 5,000 paragraphs | Baseline model | Trial model | Baseline through layout | Trial through layout |
| --- | ---: | ---: | ---: | ---: |
| Run 1 | 61.00 | 56.00 | 262.05 | 267.60 |
| Run 2 | 55.40 | 54.20 | 241.20 | 248.20 |

Each run used ten alternating pairs after two warmup pairs, snapshot SHA-256
prefix `e1841bfb45fe`. The small model-stage difference did not translate
into faster opening. The trial was removed. The retained regression checks
a fresh peer's explicit alignment, direction and extra attributes alongside
default paragraphs. Stock snapshot application alone took 133 to 148 ms
across these medians, making replay a larger target than attribute allocation.

## First edit after opening a saved default room

The retained adapter recognizes the editor's shared frozen empty and
left-alignment attributes by identity during portability checks. It still
checks every occurrence against document bounds. Custom metadata, inherited
JSON serializers and schema validation stay on the existing validation path.

[Chromium 151 paired samples and build hashes](yjs-default-first-edit-9c2da48c.json)
compare the adapter at `9c2da48c` with this change. Each run used stock
Yjs V1 replay, two warmup pairs and ten measured pairs in alternating order.
Both builds opened the same 5,000-paragraph snapshot (SHA-256 prefix
`e1841bfb45fe`). The initial layout was forced before editing.

| Median in ms | Previous first edit | Revised first edit | Previous opening through layout | Revised opening through layout |
| --- | ---: | ---: | ---: | ---: |
| Run 1 | 26.30 | 16.70 | 287.20 | 306.25 |
| Run 2 | 21.00 | 17.70 | 272.35 | 260.55 |

The revised first edit was faster in 15 of 20 pairs. Opening time varied
in both directions. These measurements cover synchronous insertion at the
end of the final paragraph, excluding subsequent layout and paint.

To reproduce, keep a copy of the previous build's dist directory, build
the candidate, then run
`node scripts/compare-yjs-opening.mjs dist --mount --baseline=path/to/previous/dist`.
Omit `--verified` for this comparison. The harness checks the model, rendered
text, exact snapshot bytes, first edit, peer convergence and author undo.

## Reproducing the first edit in a large room

Build the library, then run both commands from the repository root.

```sh
node scripts/compare-yjs-opening.mjs dist --trusted-v1 --mount
node scripts/compare-yjs-formats.mjs dist --trusted-v1
```

The synthetic writer uses fixed IDs only while seeding. On library build
`9e84755e`, both runs reproduced the same 3,618,345-byte V1 snapshot as the
[earlier Tiptap comparison](yjs-opening-ad4dfe1d.json). Compare the full SHA-256
before comparing timings. The [paired samples](yjs-first-edit-9e84755e.json)
cover FountainJS only. The first two pairs are warmups.

| Chromium 151.0.7922.34, median ms | Stock V1 | Trusted V1 |
| --- | ---: | ---: |
| Opening harness through DOM mount | 332.70 | 236.65 |
| Opening harness first edit after forced layout | 30.30 | 38.35 |
| Formats harness through DOM mount | 378.55 | 255.30 |
| Formats harness first edit without prior forced layout | 103.45 | 114.30 |

The opening harness reports `throughMountMs` for each sample's elapsed
time from replay start through view construction. The formats harness calls
this `total`. Both time a separate synchronous insertion of “!” at the end
of the last paragraph after checking the initial document. This measures
command execution, including any synchronous view work. It excludes browser
input delivery and subsequent paint. The opening harness forces layout before
the edit with `--mount`. The formats harness can force layout after mounting
and again after editing with `--layout`. Compare adapters within one run.
The difference between runs cannot be attributed to layout alone.

## Decoding style references in saved V1 rooms

The isolated checkpoint decoder reads JSON triples of short unsigned integers
directly from UTF-8 bytes. Each reference gets a fresh array. Other JSON uses
the existing parser. This affects trusted V1 opening and isolated replay.
It leaves provider updates, stored bytes and the public room format unchanged.

Two Chromium 151.0.7922.34 comparisons against the decoder at `27643b69`
used the same 3,618,345-byte snapshot (SHA-256 prefix `e1841bfb45fe`).
Each cell is the median in milliseconds for ten fresh pages after two
warmups, alternating the order of each pair.

| Run | Previous apply | Revised apply | Previous through layout | Revised through layout |
| --- | ---: | ---: | ---: | ---: |
| 1 | 78.75 | 74.45 | 193.25 | 186.75 |
| 2 | 80.40 | 73.15 | 192.50 | 185.70 |

To reproduce after building, save the baseline decoder beside package.json
and point `FOUNTAIN_DECODER_BASELINE` at that TypeScript file. Run
`node scripts/compare-yjs-opening.mjs --string-cache --mount`. The harness
labels the previous decoder `v1` and the revised decoder `cached`. It checks
all 5,000 paragraphs in the model and DOM, exact re-encoding, the first edit,
peer synchronization and author undo. First-edit timings varied in both
directions. These numbers measure local replay and synchronous layout only.
The default Yjs versus Tiptap comparison below remains a separate workload.

## Editing 5,000 shared bold paragraphs

A text-only edit can reuse the existing projection when each visible text
partition contains one nonempty run and the marks have no attribute rules
or values. The reader checks the incoming fields, including mark order,
and the current schema before reusing a path. A formatting change, split
run or changed factory falls back to full normalization.

Build the library and use the [pinned fixture](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#repeatable-room-snapshots).

```sh
node scripts/compare-yjs-formats.mjs dist --sparse --formatted --layout --tiptap=path/to/fixture
```

[Recorded Chromium runs](yjs-bold-opening.json) use identical snapshot hashes
per adapter across two builds. Each cell gives independent medians in ms for
the earlier and revised runs, each with ten fresh pages after two warmups.
The harness checks bold text in every paragraph in both the model and DOM
before and after appending one character to the last paragraph.

| Adapter | Open through layout, before / after | First edit through layout, before / after |
| --- | ---: | ---: |
| FountainJS default | 274.20 / 292.00 | 51.90 / 32.05 |
| Tiptap 2.27.3 | 94.80 / 97.70 | 10.05 / 9.80 |
| Private compact experiment | 114.60 / 118.30 | 9.15 / 9.25 |

The default adapter's first edit improved in this workload. Opening remained
slower and took longer in the second run for all three adapters. These
synchronous measurements exclude network and paint. They do not establish
sustained typing speed or performance for mixed formatting.

On the first edit, portability checks now validate the worst-case encoding
of each single attribute-free native mark once per walk. Character bounds,
Unicode checks and custom serialization still apply. In a [follow-up run](yjs-bold-singlemark.json)
using the same command, harness and snapshot hashes, the default adapter's
median first edit through layout took 16.75 ms. Opening took 297.05 ms.
Tiptap measured 10.25 ms and 101 ms respectively.

### Storing a single initial style

For a new text stream containing one formatted run, the initial style
definition already holds the marks, order and attributes. The writer now
omits the duplicate inline format records. The same optimization now
applies to multi-run seeds as described below. Later overrides and existing
snapshots keep their original representation.

The [next Chromium run](yjs-bold-onestyle.json) used the same harness
and the same Tiptap and compact inputs. The default adapter went from
120,010 records and 5,124,437 bytes to 90,010 records and 3,958,345 bytes.
Median opening through layout measured 290.65 ms, with 18.95 ms for the
first edit. Tiptap measured 110.2 ms and 11.9 ms. The reduction in storage
is clear. The timing differences between the two most recent FountainJS
runs are too small to establish a further speedup.

To check both directions, build locally and provide a separate project
with npm `fountainjs-editor@0.5.0-beta.9` and `yjs@13.6.32` installed.

```sh
node scripts/verify-retained-room-upgrade.mjs path/to/published . --bold
node scripts/verify-retained-room-upgrade.mjs . path/to/published --bold
```

Both seed directions passed offline edits, duplicate delivery, independent
undo and redo, and reopen. Both packages report the same version. The
published CommonJS Yjs entry SHA-256 was
`9ac5d519e38c7e1e5c59f01d6a3260841fa733bb8c38d3eec5af271ceec6dbb0`
and the local entry was
`d97b4fb4f757dc8760a4f7886e71ed51647375e30b6ad41ee9f5f7374f85c651`.
These checks cover the two-paragraph upgrade fixture.

### Mixed formatting in a new room

The [guide sample](../examples/react-app/src/snapshot-readers.ts) contains
5,000 paragraphs with four runs each. Each run starts with its own immutable
style reference. The writer now reserves explicit formatting fields for
later changes. Existing rooms require no rewrite.

| Local V1 writer | Yjs records | Snapshot bytes |
| --- | ---: | ---: |
| Before, e142a9de | 270,010 | 12,246,866 |
| With one initial style reference per run | 150,010 | 7,330,627 |

These counts use the synthetic writer ID 123456789 and the deterministic
IDs from [the opening fixture](../scripts/fixtures/yjs-opening-seed.mjs).
Both loaders reproduced each snapshot byte for byte. Both models had
the same JSON SHA-256
`9b6c47bd2bbbaa3dd551af9f4a75940e7b9d1fdea580fb71bd57ad2a5690ac87`.
These are storage measurements. Live writer IDs vary in encoded length.

In the developer guide, select **Mixed formatting**, open the sample,
edit a bold word, check the snapshot and undo. Chromium, Firefox and
WebKit passed this workflow at a 390 CSS pixel viewport. The mixed-run
test in `tests/yjs-retained-text.test.ts` also checks concurrent removal
of bold and insertion in neighboring regular text with undo and redo in
both delivery orders. The two-paragraph upgrade check above passed in
both directions with the published beta.9 package and the new local
CommonJS Yjs entry
`e9c50165ada4c6194cd7ba4ef360fe074917aa495e798fbce71aea093d141419`.

### Typing inside mixed-format paragraphs

An edit inside a run can use its existing offset when the stored text and
formatting match. At the boundary between two styles in the same partition,
both sides share a physical offset. The targeted leaf supplies the style. If there is still a one-to-one mapping from
runs to leaves and just one text value changed, both peers can update that
leaf and shift the offsets of subsequent runs in the partition. Changes
to formatting, ambiguous run boundaries and merged leaves retain the
general reconciliation path.

On Node 24.24.0, the mixed sample above was reopened from the same V1
snapshot on both builds (SHA-256
`19dd7f08948cbfa617d4d9f568a9d7491c8088ebf2727e8aee888ffec5b7f0e8`).
In the [sample reader](../examples/react-app/src/snapshot-readers.ts),
use `connect` on the restored document. Measure nine separate synchronous
calls to `editor.dispatch(editor.createTransaction().insertText([2499, 2], 3, 'X'))`.
This inserts into the italic word in paragraph 2,500. Verify the changed
text after each call and reopen the final snapshot with both readers.

| Build | Nine dispatch times in order (ms) | Median (ms) |
| --- | --- | ---: |
| 9484e87b | 529.50, 459.93, 419.85, 408.03, 381.74, 376.52, 390.70, 365.56, 372.18 | 390.70 |
| With run offsets | 26.74, 4.79, 2.15, 2.46, 3.20, 1.77, 1.71, 1.51, 1.85 | 2.15 |

These are two local sequences including the first edit. They exclude
rendering and network delivery. For the keyboard workflow, run the browser
test matching `formatted large room.*Mixed formatting`. It edits the bold
text, checks the snapshot, undoes the edit, types inside the italic run
and checks both readers again.

### Typing elsewhere in a document with links

A single link used to force both peers to rebuild all paragraphs on a
text edit. With scalar mark attributes the retained store can replay the
original mark input through the live schema and compare the result before
reusing the projection. URL validation still runs. Nested attributes keep
the full normalization path. Replay cost grows with the number of
attributed marks.

For a local Node 24.24.0 check, seed 5,000 single-run paragraphs with
text `'Paragraph ' + i` (zero-based), with a link only on paragraph 0
(`href: 'https://example.org/', title: 'Source'`). Repeat the nine dispatches
above at path `[2499, 0]` and offset 3. The identical input snapshot
(SHA-256 `f779042cab610d6786a07722d4fa9835681ba0e60d1e32be738cdfb524d69ca7`)
gave a median of 19.41 ms on 2c9baeaa and 2.87 ms with mark replay.
Both final snapshots matched their editor JSON in both readers. This
measures local typing only. Cold opening needs a separate comparison.

### Continuing to type at a formatting boundary

On the same input and host, insert one character after the last italic
letter and before the following regular text. Use the same nine calls
with offset `13 + i` for `i` from 0 through 8. Both loaders reproduced the
edited JSON and each run's saved snapshot. Local synchronous dispatch
times in milliseconds were as follows.

| Build | Nine dispatch times in order | Median |
| --- | --- | ---: |
| 9c0ff4d3 | 506.71, 460.37, 498.21, 399.34, 396.54, 374.56, 374.21, 373.55, 387.72 | 396.54 |
| With shared boundary offsets | 25.52, 6.21, 2.44, 2.10, 2.12, 1.79, 1.66, 1.58, 1.83 | 2.10 |

The two-author test in `tests/yjs-retained-document.test.ts` inserts at the
same position from opposite sides of a bold/italic boundary. It checks
each character's formatting through independent undo and redo in both
delivery orders. The fragment tests compare the actual update bytes
with general reconciliation and keep ambiguous cross-partition edits on
that path. Browser timing, network and room opening are outside this measurement.

### Paired reconnects with identical drafts

The private V1 comparison encoder reuses its short string path for object
keys, string values and JSON formatting. The reader shares key validation
between initial and subsequent placements. These changes leave persisted
checkpoints and provider messages unchanged.

In a 5,000-paragraph room with edits by both authors, median Chromium
connection time fell from 949.2 to 843.6 ms against `217cc6b0` (10 of 10
pairs faster). Node fell from 971.7 to 941.0 ms (6 of 6). Local-only Node
drafts were essentially unchanged at 790.4 and 789.0 ms (3 of 6 faster).
An earlier paired recheck of `6e51673b` against `217cc6b0` also split 3 of 6
for local-only drafts, so the sequential slowdown below was inconclusive.
These are local FountainJS comparisons. [Raw samples and build hashes](yjs-paired-reconnect.json)
include two warmup pairs per comparison, excluded from the medians.

Save the JavaScript build of `217cc6b0` under `artifacts/previous` and
build the candidate into `dist`. Node alternates two separate processes,
passing the same draft to each and checking the resulting bytes against
an independent Yjs merge. Use a fresh output directory for new fixtures.

```powershell
$env:FOUNTAIN_SAVE_ADMISSION_FIXTURE = '1'
node --expose-gc artifacts/remote-typing-comparison-20261118/replay/checkpoint-join.mjs dist candidate artifacts/paired/result.json artifacts/previous 217cc6b0
Remove-Item Env:FOUNTAIN_SAVE_ADMISSION_FIXTURE
node scripts/compare-yjs-opening.mjs dist --verified --supplied --baseline=artifacts/previous --offline --mount
```

### Reconnecting after both authors edit offline

Retained admission now uses the existing V1 comparison encoder for private
full-history snapshots when the reference is at least 64 KiB. A client with
unresolved records or pending deletion ranges still uses the stock encoder.
The checkpoint writer, provider delta encoding, merge checks and verification
before installation are unchanged.

Build `6e51673b` and keep the built files under `artifacts/previous`. Build
the candidate into `dist`. Run the same harness in both orders.

```sh
node scripts/compare-yjs-opening.mjs dist --verified --supplied --baseline=artifacts/previous --offline --mount
node scripts/compare-yjs-opening.mjs artifacts/previous --verified --supplied --baseline=dist --offline --mount
```

The local editor adds text at the start of a 5,000-paragraph document while
the server independently edits the last paragraph. The timer starts with the
local Y.Doc already populated and the server snapshot in memory. It includes
verified admission and connecting to a local provider stub. Each sample
checks all model and DOM paragraphs, byte equality with an independent Yjs
merge and the first new edit. The first pair checks peer sync and author undo.

[Raw samples, snapshot hashes and build fingerprints](yjs-offline-comparison.json)
include ten measured pairs per Chromium run after two warmups. The second
command labels the candidate as `baseline`. Medians are in milliseconds.

| First build | Connected before → after | Through layout before → after | First edit before → after |
| --- | ---: | ---: | ---: |
| Previous | 969.65 → 924.80 | 1,012.75 → 968.50 | 12.05 → 11.30 |
| Candidate | 971.35 → 930.35 | 1,015.00 → 972.85 | 11.75 → 11.95 |

The candidate connected sooner in 17 of 20 pairs. This measures one Chromium
reconnect workflow. It excludes network and paint. Initial room opening and
typing performance require separate comparisons.

The [Node offline runner](../artifacts/remote-typing-comparison-20261118/replay/README.md#reusing-an-isolated-offline-draft)
used its own shared checkpoint files and ran the two builds sequentially in
both orders. Each scenario has three samples per build per order. The case
with only a local edit was slower in both runs. Both-author results varied.
These observations warrant caution for headless clients.

| First build | Local edit only before → after (ms) | Both edited before → after (ms) |
| --- | ---: | ---: |
| Previous | 666.26 → 756.47 | 864.66 → 944.09 |
| Candidate | 735.76 → 757.35 | 913.24 → 906.93 |

### Opening paragraphs with alternating bold and italic marks

The retained reader keeps two validated formatting suffixes. A single slot
forced a fresh JSON parse for every paragraph when two styles alternated.
Each match still checks the complete suffix and leaf identity and creates
fresh frozen fields. The wire format is unchanged.

Build the library at `e9638f1a` and save its output as `artifacts/previous`.
Build the current library in `dist`, then run both orders.

```sh
node scripts/compare-yjs-opening.mjs dist --baseline=artifacts/previous --alternating --mount
node scripts/compare-yjs-opening.mjs artifacts/previous --baseline=dist --alternating --mount
```

[Chromium measurements and bundle hashes](yjs-alternating-marks.json)
cover the same 3,878,345-byte V1 snapshot of 5,000 paragraphs. The second
command labels the candidate as `baseline`. Each run alternated build order
in fresh pages and discarded two warmup pairs. Times are medians in ms.

| First build | Model before → after | Open through layout before → after | First edit before → after |
| --- | ---: | ---: | ---: |
| Previous | 62.15 → 53.45 | 249.40 → 237.85 | 13.40 → 14.50 |
| Candidate | 58.15 → 49.95 | 231.90 → 224.50 | 14.00 → 13.60 |

Model setup improved in 19 of 20 pairs and opening through synchronous
layout improved in 17. Each sample checked re-encoded bytes and formatting in
the model and DOM before and after editing. The first pair also checked peer
convergence and author undo. First-edit results varied. This compares two
FountainJS builds on alternating styles and excludes network and paint.

### Reading repeated marks from the same saved room

The reader recognizes the exact suffix of a validated single mark with
empty attributes. The original optimization retained one such suffix. Each leaf
keeps its own identity and receives a fresh frozen field object. The model
still calls the mark factory for each run.

Build the library at `c7680560` and at the current revision. Supply the
earlier build directory as the baseline.

```sh
node scripts/compare-yjs-opening.mjs dist --baseline=path/to/earlier/dist --formatted --mount
```

[Paired Chromium results](yjs-bold-projection.json) use identical bytes
for 5,000 bold paragraphs. The harness alternates build order, discards
two warmup pairs and checks the re-encoded snapshot, model and rendered
formatting. The first pair also checks peer synchronization and author undo.
Medians in milliseconds were as follows.

| Stage | Earlier build | With repeated mark recognition |
| --- | ---: | ---: |
| Apply snapshot | 125.40 | 134.05 |
| Create model | 65.60 | 54.60 |
| Open through layout | 261.15 | 254.50 |
| First edit before layout | 15.10 | 14.60 |

The reader change affects model creation. Snapshot application uses
unchanged Yjs code and varied enough to offset much of the gain.
This comparison measures two FountainJS builds and excludes network and paint.

### Opening a room with repeated links

The text store now also recognizes a repeated single mark with serialized
attributes up to 4,096 UTF-16 code units. This limit applies only to reuse.
Longer values still use the general reader. The suffix must match exactly,
including JSON escapes. The model still validates the destination on each
run, and distinct destinations retain their individual cache entries.

Build `e4127a4d` separately and run the following with the new build.

```sh
node scripts/compare-yjs-opening.mjs dist --baseline=path/to/earlier/dist --linked --mount
```

[Chromium results](yjs-linked-projection.json) use the same snapshot in
both builds. All 5,000 paragraphs link to `/guide` with title `Source`.
The harness checks the destination, title and visible text before and
after editing the last paragraph. It also verifies the original snapshot
bytes and exercises peer synchronization and author undo in the first pair.

Independent medians in milliseconds across ten pairs after two warmups.

| Stage | e4127a4d | Repeated link recognition |
| --- | ---: | ---: |
| Apply snapshot | 121.60 | 123.20 |
| Create model | 79.15 | 68.95 |
| Open through layout | 281.75 | 279.75 |
| First edit before layout | 40.50 | 41.65 |

This case measures a repeated destination. The plain-text opening gap
against Tiptap remains open. The change affects model creation and leaves
Yjs snapshot application unchanged.

## Mapping selections through edits

The [mapping regressions](../tests/stream-text-point.test.ts) count reads
of `Node.nodeSize` during `mapSelection`. Both fixtures start with 5,000
four-character paragraphs.

| Mapping operation | bbfaa550 | Indexed lookup |
| --- | ---: | ---: |
| First caret mapping after typing in the last paragraph | 9,999 | 7 |
| Nested media and a text range after inserting a paragraph at the start | 20,027 | 31 |

The first fixture resolves the old caret before copying the document.
The new snapshot reuses only the prefix whose child references are unchanged.
The second fixture warms the new document's indexes before mapping. It
tests repeated lookups after a change that displaced every block.
These counts exclude document copying, validation, collaboration and
browser rendering. They measure lookup work, not total typing latency.

## Structural selections in a long document

After indexing the end of 5,000 four-character paragraphs, select an image
followed by one final paragraph. Place the caret before the image with both
associations, select the image as a range, select the preceding paragraph
backwards and select the whole document. The regression in
[`document-range-selection.test.ts`](../tests/document-range-selection.test.ts)
counts model operations across these six selections.

| Operation | 8f89ed36 | Directional lookup |
| --- | ---: | ---: |
| Child lookups | 25,045 | 50 |
| Descendant visits | 10,005 | 0 |
| Node size reads | 100,081 | 212 |

The lookup starts near the requested position and walks toward the next
eligible text. A sequence of blocks without text can still require a scan.
These counts exclude building position checkpoints, painting the selection,
and loading a collaboration snapshot.

## Opening and editing 5,000 shared paragraphs — 2026-12-14

After building the library, use the separate Tiptap 2.27.3 fixture described in
[the comparison instructions](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md).

```sh
node scripts/compare-yjs-formats.mjs dist --sparse --layout --tiptap=path/to/fixture
```

[Chromium measurements for 874b701d](yjs-layout-874b701d.json), in milliseconds.
Each column is a median of ten fresh pages per adapter after two warmups.
The opening time includes applying the local Yjs snapshot and reading the
mounted document height. The edit time includes a second height read.
The harness checks all paragraphs in the model and DOM outside the timers.

| Adapter | Apply snapshot | Open through layout | First edit through layout |
| --- | ---: | ---: | ---: |
| FountainJS default | 146.85 | 269.15 | 26.05 |
| Tiptap | 23.95 | 120.45 | 10.30 |
| FountainJS compact experiment | 21.85 | 103.60 | 8.25 |

Applying the default snapshot alone took longer than Tiptap's entire opening.
The compact experiment uses a different representation with limited schema
coverage. It cannot open existing default rooms. These results apply to plain
paragraphs and do not establish a general typing or production performance advantage.

## Cold room opening through browser layout — 2026-12-13

After building the library, run `node scripts/compare-yjs-opening.mjs --mount`.
The optional flag mounts an EditorView in a fresh, unstyled Chromium page
and reads its host height to force layout. The existing `totalMs` still ends
at editor readiness. The new `throughLayoutMs` includes view construction
and synchronous layout. Network transfer, paint and application CSS are
excluded. After timing, every run checks the 5,000 rendered paragraphs in
order and the first edit in the final paragraph.

Local medians in milliseconds for build `4349817d`, Chromium 151.0.7922.34,
ten measured pairs after two warm-ups, alternating order per pair.

| Yjs encoding | Apply update | Create editor | Construct view | Force layout | Through layout |
| --- | ---: | ---: | ---: | ---: | ---: |
| V1 | 181.45 | 91.00 | 44.80 | 43.40 | 359.95 |
| V2 | 133.65 | 96.25 | 51.05 | 45.25 | 323.60 |

Each column has its own median. Applying the update was the largest single
stage for both encodings. This compares two FountainJS loading paths on one
build. The [matched opening benchmark](#opening-a-shared-document) ends at mount, before forced layout.

The compact single-run reader now checks each paragraph's owner once
during projection. It reads the owner again on the next projection, even
inside a pending transaction. This avoids 5,000 duplicate map reads in
this fixture. A separate run with probe bundle SHA-256
`99403883e837a8c29d1ab02a6c2ca1dac7bba3463c5b32876c44962c56f09a5d`
used the same browser and sampling procedure. Its first pair also checked
concurrent edits and author-local undo with a V1 peer.

| Yjs encoding | Apply update | Through editor readiness | Through layout |
| --- | ---: | ---: | ---: |
| V1 | 153.40 ms | 235.30 ms | 324.35 ms |
| V2 | 132.15 ms | 213.40 ms | 303.85 ms |

Compare encodings within this run. The two runs used different room
snapshots and machine load varied. They do not establish an end-to-end
speedup from removing the duplicate reads.

### Repeated strings during V1 replay

Run `node scripts/compare-yjs-opening.mjs --mount --string-cache` after building.
Both paths consume identical V1 bytes in fresh Chromium pages. The experimental
decoder keeps 256 slots per update and verifies every byte before reusing a
decoded string. After timing, both paths must reproduce the input byte for byte
and render all 5,000 paragraphs. Every run checks the first edit. The first pair
also checks concurrent peer edits and author-local undo.

On Chromium 151.0.7922.34 the experimental path finished layout sooner in
all ten measured pairs after two warmups. Median times in milliseconds were

| V1 decoder | Apply | Through editor readiness | Through forced layout |
| --- | ---: | ---: | ---: |
| Standard | 117.20 | 166.15 | 211.45 |
| Experimental | 105.95 | 151.90 | 196.20 |

Snapshot SHA-256 was `c8b4c88f6a3886b16a87c5dee1431716185b9aa16a62bf921a095d4b625b7882`.
The 7.2% reduction through layout leaves over 100 ms in update application
alone. This diagnostic depends on Yjs decoder internals and covers one plain
document shape. This run preceded adoption for isolated checkpoint replay. The matched
comparison below stops earlier, at mount.

### Opening a trusted V1 snapshot

Run `pnpm build` and `node scripts/compare-yjs-opening.mjs --mount --trusted-v1`.
The [Chromium samples](yjs-trusted-snapshot.json) compare the public helper
with a fresh Y.Doc and stock Y.applyUpdate on the same 3,683,348 bytes.

| 5,000 paragraphs | Create document and apply | Through editor setup | Through forced layout |
| --- | ---: | ---: | ---: |
| Stock V1 | 126.90 ms | 176.55 ms | 222.35 ms |
| openTrustedYjsSnapshotV1 | 99.00 ms | 147.45 ms | 192.65 ms |

The helper includes a full input copy. It reached layout sooner in all ten
alternating measured pairs after two warmups. Each fresh page checked byte
identity on re-encoding, model and DOM text and a final-paragraph edit.
The first pair checked concurrent edits and author undo. Transport and
admission are excluded. The existing matched Tiptap comparison uses stock
V1 and ends at mount, so these numbers cannot be substituted into that table.

### Reusing V1 string cache slots

In a [paired browser run](yjs-decoder-reuse.json) against `7272fa85`,
build `bcc9a691` reduced median snapshot application from 89.10 to 84.50 ms
and time through layout from 178.75 to 174.55 ms. Eight of ten measured
pairs applied sooner and nine reached layout sooner. The decoder now
distinguishes frequently alternating owner and style map names in its cache,
reuses slot objects and handles the literal JSON null reset directly.
String hits still require a full byte comparison. The isolated run excludes
the public loader's buffer copy. To reproduce, use the string-cache command
below with `7272fa85` as the baseline.

### Repeated V1 layout keys and format values

The trusted loader and isolated checkpoint replay also reuse short strings
in text layout records and JSON-encoded format values. Every embed is parsed
separately so two identical objects retain independent mutable values.
Other object shapes still use the standard decoder.

In a [direct decoder comparison](yjs-layout-decoder.json) against `44e45d48`,
median application time changed from 100.00 to 95.35 ms and median time
through layout from 206.10 to 193.55 ms. Eight of ten measured pairs
reached layout sooner. This is a local 5,000-paragraph Chromium sample,
excluding the public loader's input copy. Reproduce with the command below
using `44e45d48` as the baseline revision. The matched Tiptap results
elsewhere on this page predate this change.

### V1 placement and reference records

The checkpoint decoder reuses its per-update string table for two-field
retained references and placements. Other objects go through the original
Yjs decoder. This change affects isolated replay of large V1 updates.
Existing room bytes, provider input and the default Yjs decoder are unchanged.

In a [paired Chromium run](yjs-placement-decoder.json), 5,000 paragraphs
reached layout sooner in ten of ten measured pairs after two warmups.
Each pair decoded identical bytes in fresh pages, compared the re-encoded
update byte for byte, checked model and DOM text and edited the last
paragraph. The first pair also exercised concurrent edits and author undo.

| Decoder | Apply | Through editor setup | Through forced layout |
| --- | ---: | ---: | ---: |
| Previous checkpoint decoder | 166.00 ms | 249.40 ms | 326.15 ms |
| With placement and reference strings | 147.70 ms | 227.15 ms | 301.95 ms |

These are independent medians. The timer excludes transport and admission.
The separate comparison against Tiptap uses stock Yjs and stops at mount.

To reproduce after building, save the previous decoder inside the checkout
and supply its path to the opening benchmark. The JSON labels the baseline
as `v1` and the current decoder as `cached`.

```sh
git show ae2417f3:src/yjs/checkpoint-decoder.ts > scripts/.original-decoder.ts
FOUNTAIN_DECODER_BASELINE=scripts/.original-decoder.ts node scripts/compare-yjs-opening.mjs --mount --string-cache
```

### Reusing V1 format keys and string values

The private checkpoint decoder also caches formatting keys and top-level
string values. Compound values still use the Yjs decoder. The cache remains
bounded to 256 slots and scoped to one owned buffer.

In Chromium 151.0.7922.34, a local variant of the mounted string-cache
diagnostic compared the decoder at `6764f79a` with this revision. For each
pair, pass the previous and current CheckpointDecoder to Y.applyUpdateV2
on identical updates in separate fresh pages. Each run used 5,000 paragraphs,
two warm-up pairs and ten measured pairs, alternating order. The second
run started with the opposite decoder. Each version reproduced the exact
input bytes, rendered all paragraphs and accepted a first edit. The first
pair of each run also checked concurrent edits and author-local undo.

| Snapshot SHA-256 prefix | Median apply, previous → current | Median through layout, previous → current |
| --- | ---: | ---: |
| b956f1c3a624 | 113.65 → 107.65 ms | 208.65 → 200.80 ms |
| 9a8b2141a7ab | 114.45 → 109.95 ms | 207.65 → 205.20 ms |

Update application was faster in 18 of 20 measured pairs. These timings
isolate the decoder and editor path. They exclude checkpoint verification
and network transfers. Ordinary provider updates still use their own decoder.
The direct Tiptap comparison below remains a separate measurement.

### Verified V1 checkpoint replay

Large retained checkpoints (64 KiB and above) now use the short-string
cache on a private copy of the update. Smaller checkpoints and live provider
updates keep the standard decoder. The stored format, schema validation,
checksums and byte-for-byte replay checks are unchanged.

On December 13, 2026, fresh Chromium 151.0.7922.34 pages opened one
3,683,348-byte checkpoint of 5,000 paragraphs through the bound room API.
Each page verified the checkpoint, connected a local provider stub, mounted
the editor and forced layout. The new build reached layout sooner in nine
of ten alternating pairs after two warmups.

| Median elapsed time | Baseline 07249a73 | With cache |
| --- | ---: | ---: |
| Through connection | 341.10 ms | 324.80 ms |
| Through first layout | 384.30 ms | 368.85 ms |

For reproduction, save the older build's `dist/*.js` files in a separate
directory under the same project before rebuilding. Run
`node scripts/compare-yjs-opening.mjs --verified --mount --baseline=path/to/older-build`.
Both bundles use the same checkpoint. Every sample checks the re-encoded
bytes, the model, the rendered paragraphs and an edit. The first pair also
checks concurrent edits with a standard V1 peer and author undo.
[Raw samples and bundle fingerprints](yjs-checkpoint-opening-07249a73.json).

This measures local verification and rendering. It excludes network time.
The comparison with Tiptap below uses direct update application and has a
different endpoint. Its performance gap remains open.

### Installing a checkpoint into an application-owned document

Applications that already have a Y.Doc can use retained admission to keep
that document and its offline edits. The installer now reuses the bounded
V1 decoder for large private updates during merge preparation and installation.
Ordinary live provider traffic continues through the provider's own decoder.

With Chromium 151.0.7922.34, an empty application-owned document and a
5,000-paragraph checkpoint, the median time through connection went from
431.60 ms on `638d481f` to 423.55 ms. Through forced layout it went from
475.60 ms to 467.75 ms. Eight of ten alternating pairs finished layout earlier.
This small local difference includes polling for provider readiness. It does
not measure an offline merge or predict hosted latency.

Add `--supplied` to the verified baseline command above to compare this path.
Use the same snapshot within each pair. The bound and supplied measurements
above used different runs and should not be compared across tables.
[Raw samples and bundle fingerprints](yjs-admission-opening-638d481f.json).

### Comparing a verified room with its V1 archive

The final byte comparison uses an internal V1 encoder for complete rooms
with snapshots of at least 64 KiB. Short ASCII names and keys fit directly
in the current lib0 buffer. Other strings use the stock implementation.
The archive writer and provider encoding are unchanged. This optimization
depends on the Yjs V1 encoder and lib0 buffer layout.

Chromium 151.0.7922.34 opened 5,000 paragraphs from a verified checkpoint
with a local provider stub. Compare a saved build of `373e727d` in
`artifacts/previous` with the new build in `dist` using
`node scripts/compare-yjs-opening.mjs --mount --verified --baseline=artifacts/previous`.
Reverse the order with
`node scripts/compare-yjs-opening.mjs artifacts/previous --mount --verified --baseline=dist`.
In the second run the script labels the new version as the baseline.
The table consistently lists the previous build first.

| Snapshot SHA-256 prefix | Median to ready (ms) | Median through layout (ms) |
| --- | ---: | ---: |
| bfdf47f90ed7 | 322.70 → 283.45 | 367.80 → 338.80 |
| 5b25c37183a8 | 318.35 → 284.50 | 363.20 → 341.55 |

Both measurements improved in 20 of 20 alternating pairs after two
warm-up pairs per run. Layout itself took about 9 ms longer on the new
build. Every sample checked all paragraphs, stock V1 byte equality and a
first edit. The first pair also checked peer convergence and author undo.
These are local verified joins, separate from the raw update comparison below.

## Creating a fresh shared document

In a fresh 5,000-paragraph room, the retained adapter can reuse the model and
editing indexes verified while seeding. Structured field writes, changed factory
rules, observable writes during setup and unsupported projections still take
the full read path. The wire representation is unchanged.

In Chromium 151.0.7922.34, median creation through DOM mount fell from
193.45 to 169.25 ms (12.5%). All ten measured pairs improved after two
warmups. The timer starts with an empty Y.Doc and prepared paragraph JSON,
includes editor creation and seeding, and ends before layout or paint.
This does not measure a peer opening an existing room.

Run `node scripts/compare-yjs-seed.mjs 24c98be1`. The harness substitutes
the baseline retained adapter and document store into the same source tree,
alternates fresh browser pages, fixes the writer identity and checks all
paragraphs, identical encoded room and DOM hashes, and editing the last
paragraph. [Samples and bundle hashes](yjs-fresh-room-reuse.json).

### Creating a prose document with structured fields enabled

An application can register structured fields for illustrations even when a
manuscript contains only paragraphs. The retained adapter now reuses the
checked model if synchronizing those fields leaves shared data unchanged. The adapter still checks the structured overlay after setup.

Run `node scripts/compare-yjs-seed.mjs 7f5fe966 --structured`. In Chromium
151.0.7922.34, creation through mount took 375.45 ms median before the change
and 311.65 ms afterward (17% less time). Nine of ten alternating pairs were
faster. [Raw timings and hashes](yjs-structured-seed.json) show considerable
variation. Every sample checked all 5,000 paragraphs, matched the encoded
room and DOM digest and edited the last paragraph. This measures fresh
creation only. The saved-room comparison below remains a separate workload.

## Opening a shared document

### Isolating saved-room startup costs

Run `node scripts/compare-yjs-seed.mjs 7f5fe966 --reopen --structured`
to check saved-room behavior across the structured seed change. Omit
`--structured` for plain prose. Only the retained adapter and document
store come from the specified baseline revision. Both builds use the
same decoder. The harness rejects identical bundles.

One baseline page creates a trusted V1 snapshot of 5,000 paragraphs.
Each fresh Chromium page receives those same bytes before timing starts.
The timings separate snapshot loading, editor creation and DOM mounting.
They exclude network transfer, layout and paint. Each run checks the
re-encoded bytes against the input, compares the rendered DOM across
builds, checks every paragraph and edits the last one. Use the affected
phase to judge a change, since unrelated phases can vary between pages.

With `node scripts/compare-yjs-seed.mjs 31218efd --reopen`, avoiding
temporary attribute entry pairs during block reconstruction measured
122.25 ms versus 105.20 ms median for editor creation in Chromium
151.0.7922.34. Only six of ten pairs improved in that phase. The
[samples and bundle hashes](yjs-reopen-attributes.json) show substantial
variation. This run does not establish a repeatable speedup or parity
with another editor.

### Grouped ASCII decoding in isolated V1 replay

For short strings up to 24 bytes, the decoder now processes eight ASCII
bytes together. Any non-ASCII byte sends the entire string back to Yjs.
Two paired Chromium runs on 5,000 plain paragraphs measured these medians
in milliseconds. The grouped decoder applied faster in 16 of 20 pairs.

| Stage | Previous decoder, runs 1 / 2 | Grouped decoder, runs 1 / 2 |
| --- | ---: | ---: |
| Apply | 76.70 / 76.25 | 73.35 / 72.25 |
| Through DOM mount | 141.05 / 140.70 | 137.90 / 136.70 |
| Through forced layout | 169.50 / 169.05 | 165.50 / 165.20 |

Each pair used identical bytes and checked exact re-encoding and a final
paragraph edit. The first pair also checked peer edits and undo. These
[decoder samples](yjs-ascii-groups.json) exclude the public input copy.
To reproduce, follow the short-string procedure below using
`3b96a067:src/yjs/checkpoint-decoder.ts` as the baseline. The separate
Tiptap comparison below predates this change.

### Short ASCII strings in isolated V1 replay

On 5,000 plain paragraphs the retained decoder at `ad4dfe1d` read up to 16 ASCII
bytes directly on a cache miss. For non-ASCII strings Yjs still reads
the entire string from its length prefix. The snapshot format is unchanged.

| Chromium 151.0.7922.34, median ms | Previous decoder | Updated decoder |
| --- | ---: | ---: |
| Apply snapshot, run 1 / run 2 | 85.10 / 86.05 | 75.95 / 77.30 |
| Through DOM mount | 147.75 / 149.30 | 141.60 / 141.35 |
| Through forced layout | 175.60 / 177.00 | 169.35 / 169.90 |

Each run alternated two decoders on identical bytes in fresh pages for ten
measured pairs after two warmups. Mount time uses each sample's total plus view
time. Each page verified every paragraph, exact V1 re-encoding and a final
paragraph edit. The first pair also checked peer synchronization and undo.
This isolates decoding and excludes the public loader's input copy. The
Tiptap comparison below remains a separate measurement.

[Raw samples](yjs-short-ascii.json). To reproduce after building, extract
`67baa5bf:src/yjs/checkpoint-decoder.ts` into a local TypeScript file under
the repository, set `FOUNTAIN_DECODER_BASELINE` to its path and run
`node scripts/compare-yjs-opening.mjs dist --string-cache --mount`.

### Retained record strings up to 64 bytes

On the 5,000-paragraph fixture, partition markers, leaf records and clock
tuples often exceed the previous 24-byte ASCII cutoff. The isolated V1
decoder now checks up to 64 bytes before delegating to Yjs. Non-ASCII input
still goes through Yjs from the original length prefix.

| Chromium 151.0.7922.34, median ms | 24 bytes | 64 bytes |
| --- | ---: | ---: |
| Apply snapshot, run 1 / run 2 | 96.60 / 94.00 | 79.00 / 88.65 |
| Through DOM mount | 182.35 / 182.65 | 162.10 / 187.45 |
| Through forced layout | 219.05 / 226.35 | 194.65 / 223.90 |

[Both runs](yjs-record-ascii.json) used the preceding reproduction steps
with baseline `c82082d5`. The snapshot hash starts with `e1841bfb`.
Both apply medians improved. The second mount median regressed, so these
runs do not establish a consistent end-to-end speedup. A separate in-page
probe recorded the 250,023 V1 string offsets and replayed them in sequence
with fresh decoder tables, checking all results against stock Yjs strings.
After six warmups the new path took 11.5 ms versus 18.6 ms median and won
29 of 30 alternating pairs. That isolates string decoding from integrating
Yjs records, editor construction and rendering.

### Trusted V1 and stock loading on the same build

For a 5,000-paragraph room on library build `ad4dfe1d`, the public
`openTrustedYjsSnapshotV1` path reduced median time through DOM mount by
23.7% against stock loading. It took 2.65 times as long as Tiptap 2.27.3.

| Adapter | V1 bytes | Apply (ms) | Create and mount (ms) | Total (ms) |
| --- | ---: | ---: | ---: | ---: |
| FountainJS retained, stock V1 | 3,618,345 | 115.80 | 63.70 | 178.40 |
| FountainJS retained, trusted V1 | 3,618,345 | 72.15 | 64.60 | 136.10 |
| Tiptap 2.27.3 | 260,589 | 18.50 | 33.15 | 51.40 |

Both FountainJS paths opened the same 90,010 Yjs structures. The helper
includes copying the input and beat stock loading in all ten measured
pairs. Applying the snapshot accounts for about 54 ms of the 85 ms
remaining gap. Each column is a separate median after two warmups in
Chromium 151.0.7922.34 with Yjs 13.6.32. Each adapter opened in a fresh page,
checked every paragraph in the model and DOM and edited the last one.
The timer excludes fetching, admission, forced layout, paint and typing.

Both retained paths also checked concurrent moves, independent undo and
redo and reopening in the first pair. The trusted path re-encoded the
snapshot byte for byte after timing. All three snapshot hashes and the harness hash match the
[previous comparison on `bcc9a691`](yjs-opening-bcc9a691.json). Use the [trusted loader](COLLABORATION.md#opening-a-large-room-from-a-cached-snapshot)
only for complete, trusted snapshots.

[Raw timings and hashes](yjs-opening-ad4dfe1d.json) ·
[Reproduction](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#repeatable-room-snapshots)

For a [second 5,000-block fixture](yjs-opening-b3b9050e-chapters.json) with
centered headings and bold text, the earlier build `b3b9050e` took 164.50 ms with the
trusted loader and 198.90 ms with stock loading. Reproduce with
`node scripts/compare-yjs-formats.mjs dist --trusted-v1 --chapters`.
This checks the model and rendered formatting on both FountainJS paths.
There is no Tiptap measurement for this fixture.

### Where room opening spends time

Run `node scripts/compare-yjs-opening.mjs dist --mount --apply-phases` after
building to compare stock V1 and V2. Each reader must reproduce the exact
V1 history after loading. The first pair also exchanges concurrent V1 edits
and verifies that undo preserves the peer's insertion. This diagnostic uses
fresh pages and already-fetched snapshots. It excludes transport and paint.

[Chromium 151.0.7922.34 samples](yjs-v1-v2-phases.json), 5,000 paragraphs,
instrumented bundle SHA-256 prefix `9ae68e19405f`. Each timing is the median
in milliseconds of ten alternating pairs after two warmup pairs.

| Snapshot | Bytes | Read records | Integrate | Editor creation | Through forced layout |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stock V1 | 3,618,345 | 166.00 | 43.90 | 79.75 | 394.10 |
| Stock V2 | 3,232,973 | 134.40 | 53.35 | 121.50 | 395.90 |

V2 reduced bytes by 10.7% and spent less time reading records here.
That saving did not carry through to layout. The separate medians do
not sum. Compare only within this run. Neither the trusted decoder nor
Tiptap was included.

#### Trusted loader phase breakdown

After building, run `node scripts/compare-yjs-opening.mjs dist --trusted-v1 --mount --apply-phases`.
The probe inserts timestamps into the in-memory benchmark bundle only.
It checks the Yjs read and integration boundaries and rejects an ambiguous trace.
Omit `--apply-phases` for normal end-to-end comparisons.

[Chromium run on 8889f9c0](yjs-apply-8889f9c0.json) with the same 5,000 paragraphs
and 3,618,345 input bytes on each path. Each column reports the median in
milliseconds from ten fresh pages after two warmups. Medians need not add up.

| Loader | Setup | Read records | Integrate records | Finish apply | Editor creation | Mount view |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock V1 | 0.70 | 117.50 | 33.20 | 3.50 | 70.50 | 21.25 |
| Trusted V1 | 1.50 | 58.35 | 36.15 | 4.10 | 70.50 | 19.45 |

Reading includes constructing Yjs objects. Integration includes the small interval
between reading and integrating. Setup includes the trusted input copy where
applicable. Finish includes delete handling and transaction cleanup. The four
phases account for the entire apply interval in every sample. Editor creation
and view mounting follow it. This run isolates costs within FountainJS and
does not measure Tiptap. Compare timings within the same run.

### Earlier comparison including the private format

On December 13, 2026, the public retained adapter in `83847a0f` took
179.10 ms to open 5,000 plain paragraphs through DOM mount, about 3.5 times
Tiptap's 51.40 ms. Applying the retained update alone took 115.95 ms.
The next performance target is the cost of decoding and integrating the
90,010 Yjs structures in that snapshot.

| Adapter | V1 bytes | Apply (ms) | Create and mount (ms) | Total (ms) |
| --- | ---: | ---: | ---: | ---: |
| FountainJS retained | 3,618,345 | 115.95 | 63.75 | 179.10 |
| FountainJS private experiment | 255,503 | 19.90 | 37.15 | 57.15 |
| Tiptap 2.27.3 | 260,589 | 18.35 | 32.95 | 51.40 |

Each column reports an independent median of ten samples after two warmups
in Chromium 151.0.7922.34 with Yjs 13.6.32. Each sample opened a fresh page
and checked paragraph text in the model and DOM. Timing excludes fetching
the snapshot, forced layout and typing. The private format is experimental.
Its timing does not establish compatibility with existing rooms.

[Raw samples and hashes](yjs-opening-83847a0f.json) ·
[Setup and reproduction](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#repeatable-room-snapshots)

### Default alignment in the editor model

In a local Chromium 151.0.7922.34 comparison with `e573a6cb`, 5,000
left-aligned paragraphs retained one frozen alignment object instead of
5,000. Count distinct references with
`new Set(editor.state.doc.content.map(node => node.attrs)).size` on the
plain fixture. Each paragraph keeps its own Yjs alignment register. The
comparison checked every paragraph in the model and DOM, centered the last
paragraph, checked the first and undid the edit.

Using the same V1 snapshot (SHA-256 prefix `c629305c`) and fresh documents
in one browser page, editor construction after applying the update took
35.4 ms median before and 34.1 ms after. The new path was faster in four
of ten alternating pairs after four warm-ups. These results establish a
reduction in retained objects only. They do not establish faster startup
or a reduction in wire size.

## Rendering a loaded collaborative document — 2026-12-13

The view now skips text segmentation and widget lookups when there are no
content decorations. Empty text runs retain the existing caret logic. A local
Chromium 151.0.7922.34 comparison used the same loaded 5,000-paragraph document
and fresh detached containers. It alternated the renderer from `d4cca927` with
the new renderer for four warm-up pairs and 30 measured pairs. Median
`renderDocument` time fell from 31.9 to 24.0 ms, with 28 faster pairs. Every
render produced identical HTML. This measures DOM construction only, excluding
style calculation, layout, paint and loading the collaboration state.

Cold opening remains unresolved. Two runs each used ten measured pairs of
fresh browser pages after two warm-ups, reversing the starting order between
runs. Median total times from Yjs update application through EditorView
construction were 309.35 / 392.5 ms and 326.85 / 337.1 ms (before / after).
Even update application alone, which precedes rendering, varied between builds
(173.55 / 214.05 ms and 183.95 / 194.7 ms). These results do not establish a
cold-opening benefit. The checks compared all paragraphs, HTML, connection
state and a last-paragraph edit using the retained tree diagnostic's V1 seed
`1c5ba623b0f178fa2652c12499e551503844d85450e33b86710989d30816709b`.

## Verified room opening — 2026-12-12

Run `pnpm build` and then `node scripts/compare-yjs-opening.mjs --verified`.
Both paths open the same retained checkpoint in fresh Chromium pages with
5,000 paragraphs. Each path checks the lease before starting a disconnected
provider stub. Timing starts with the bytes in memory and ends when the
editor reports connected. It includes verification and editor setup, excluding
network latency, server work and DOM rendering.

| Fresh client strategy | Median time to connected |
| --- | ---: |
| Supply an empty Y.Doc and install the verified update via admission | 477.4 ms |
| Use the document returned by openYjsRoom directly | 373.1 ms |

The bound path avoided applying the checkpoint to a second document.
It took less time in all ten measured pairs after two warm-up pairs, with
alternating order. The supplied path includes polling for async completion.
Library `298a6954`, Chromium 151.0.7922.34, Node 24.24.0, 3,973,356 bytes.
Every run checked all paragraph texts and edited the last paragraph. The
first pair also checked concurrent edits and author undo against a V1 peer.
This compares two existing FountainJS APIs. The [matched opening benchmark](#opening-a-shared-document) measures a fresh document.

## Initial Yjs update encoding — 2026-12-12

Run `pnpm build` followed by `node scripts/compare-yjs-opening.mjs` with
Playwright Chromium installed. The script creates a single 5,000-paragraph
retained room and encodes the same state twice. It records the browser bundle
and snapshot hashes, browser and Node versions, raw samples and medians.
Each pair alternates which codec goes first. The first two pairs warm up
the run and the remaining ten supply the medians.

| Initial snapshot | Bytes | Node encode | Chromium apply | Apply + editor creation |
| --- | ---: | ---: | ---: | ---: |
| V1 | 4,058,357 | 71.7 ms | 222.3 ms | 377.4 ms |
| V2 | 3,632,983 | 48.7 ms | 188.4 ms | 326.7 ms |

Local results used the library from `79b6f65a`, Chromium 151.0.7922.34 and
Node 24.24.0. Each fresh page checked all paragraph texts and edited the last
one. A separate check in each format's first pair exchanged concurrent edits
with a V1 peer and verified that undo preserved the peer's work. Browser
timings exclude transport, DOM mounting, provider admission and verification.
These samples vary with host load and room history. Compare within the same
run. The previous diagnostic below used a different saved room.

The [two-editor example](../examples/react-app/src/CollaborationDemo.tsx)
uses V2 for its initial in-memory copy only. This measurement does not establish
faster hosted admission or parity with another editor.

## Retained room opening diagnostic — 2026-12-12

In local Chromium, projecting the same loaded 5,000-paragraph retained tree
fell from 17.0 ms to 11.35 ms median against `007b4ae6`. The comparison
alternated the two implementations for 30 measured pairs after four warm-up
pairs and checked that both produced identical serialized projections.
Each projection reuses decoded attribute names only during that read.

Fresh-page opening remains an open performance gap. In ten alternating pairs
after two warm-ups, median Yjs update application measured 147.2 / 154.1 ms
and editor model creation measured 83.9 / 81.9 ms. Combined medians were
230.4 / 234.6 ms before and after. Each sample checked all paragraph texts,
connection status and an edit in the last paragraph. These measurements
exclude DOM mounting and provide no evidence of faster overall opening.

### Single-pass projection of a complete tree

With the same 5,000-paragraph update in Chromium 151.0.7922.34, the
median time to project an already loaded tree went from 10.85 ms on
`4fd4090e` to 9.45 ms with the single-pass traversal. The two projections
serialized identically. After deleting the final paragraph, repeated reads
took 17.0 and 16.5 ms respectively. These are 30 alternating pairs after
four warm-ups. The first encounter with a deletion can require a partial
walk followed by full recovery. Subsequent reads check the deletion again
before choosing a path.

Fresh pages opening the same update measured 128.9 / 128.7 ms for Yjs
application and 66.7 / 63.9 ms for editor creation. Total medians were
194.8 / 194.05 ms across ten alternating pairs after two warm-ups.
Each run checked all paragraph texts, connection and a final-paragraph edit.
This is a local comparison between Fountain builds without DOM or network
time. The overall difference is too small to establish a cold-open improvement.
The V1 update SHA-256 was
`1c5ba623b0f178fa2652c12499e551503844d85450e33b86710989d30816709b`.

### Reusing partition IDs for text lookup

The previous fixture contains 100,009 records. Current writers share an
initial placement token and produce 90,010 records for the same content.
Both encodings remain readable. The current fixture has 3,653,348 bytes
and SHA-256 `df145db139af3e4c38d1c089da5bf62dbcd84f2a139934623d375092f2278abc`.

Each comparison used ten alternating Chromium pairs after two warm-ups,
with the same connection, paragraph and edit checks as above. Each cell
shows independent medians in milliseconds on `eb9def98` and after reusing
the partition ID for runs starting at offset zero.

| Fixture | Apply update | Create editor | Combined |
| --- | ---: | ---: | ---: |
| Earlier | 161.6 / 161.55 | 89 / 88.3 | 258.9 / 250.9 |
| Current | 165.6 / 160.95 | 80.2 / 69.9 | 250.3 / 230.25 |

The change avoids 5,000 composite keys in this document. Editor creation
was faster in seven of ten current pairs and four of ten earlier pairs.
Update application happens before the changed code runs and varies
independently. These results exclude DOM mounting and cannot establish
a speedup relative to Tiptap.

## Native typing in fully mounted documents — 2026-11-18

At 5,000 paragraphs the released build took 20.2–22.4 ms (median) from native keydown to a next-frame task. The path-reuse repair took 15.7–17.8 ms and Tiptap 2.27.3 took 10.9–11.8 ms on the same machine. The samples use local starter kits and exclude collaboration. [Matched inputs, raw results and reproduction](../artifacts/native-typing-comparison-20261118/README.md).

## Retained default adoption — 2026-11-10

The new local `/yjs` default loads the retained implementation. In separate
fresh CommonJS processes, this build loaded 182,133 bytes of Fountain runtime
files for `/yjs`, versus 118,586 bytes for `/yjs/legacy` (27 versus 26 files).
That is 63,547 additional uncompressed bytes in the collaboration import graph.
It is not a network transfer, compressed bundle or timing measurement; Yjs's own
external package is excluded. Collaboration remains an optional separate entry.

The complete emitted runtime measures 1,571.4 KiB ESM and 1,409.3 KiB CommonJS.
The CommonJS ceiling increases from 1,408.75 to 1,409.5 KiB for the verified
identity, undo, provider admission and restructuring repairs. The original
failed size receipt remains at `artifacts/yjs-default-budget-final-20261110.log`.
Individual entry, ESM, CSS, latency and heap limits are unchanged.

The existing performance and retention gates pass. These cover core editing,
generic incremental collaboration, HTML processing and retained model mappings;
they do not certify production retained-Yjs history growth or server throughput.
The new default also passes recorded native editing journeys at 1,000 paragraphs.
See [the adoption audit](YJS_DEFAULT_ADOPTION.md) for the full validation scope.

## Read-only HTML attribute inspection (2026-11-03, Unreleased)

A diagnostic CPU recording around the existing 100-block HTML sample identifies
the parser adapter's attribute-list getter as allocation work. Each call builds
an array of attribute objects. `ServerElement.getAttribute` now reads the same
own record in the same order, with the same case-insensitive comparison and
empty/missing-value distinction. `getAttributeNames` still returns a frozen
names array. Values are not cached; source inspection, limits, namespaces,
selectors, rule priorities and schema validation keep their existing behavior.

Twelve differential contracts compare document/fragment inspection with the
actual parser attribute-list oracle: duplicate spellings, empty values, entities,
prototype-like names, SVG/MathML adjusted names and prefixed attributes. A
separate repeated-inspection contract reduces parser attribute-list allocations
from 2,000 to zero; constructors/tree validation still allocate where needed.
The full suite passes 3,348 tests / 239 files. Five recorded public conversion
journeys pass across desktop/mobile emulation; all seventeen source/editor/
download/external-paste PNGs are byte-identical to the reviewed `00f0ea5` images.

Keep both normal performance runs. The first passes all unchanged limits, with
100-block HTML p95 33.77 ms / 35 ms. The second's small-import p95 is 21.96 ms,
but its 10k p95 is **1,002.95 ms / 900 ms**, so overall local latency certification
remains open. The earlier current/control failures are not discarded. The CPU
profile is diagnostic only and never an acceptance run. No threshold, sample,
initial window, affinity or priority is relaxed. Both independent retention
checks pass; numerical live/released heap limits remain unchanged.

API 415, headless 111, framework types, packed root/core ESM/CommonJS, pure Node,
real workerd, strict v13 corpus, size and website checks pass. Body profiles stay
563/613/631/635, with 1,288/1,304 exact safe-HTML native reopens. The source adds
61 ESM / 54 CJS bytes and fits existing budgets; no CSS, dependency, public API
or schema change. New-source cloud certification and npm release remain pending.
See `artifacts/html-attribute-verification-20261103.json` for bound evidence.

## Immutable-copy validation (2026-11-03, Unreleased)

CPU profiles of 4,000 last-paragraph edits show repeated schema traversal and
content matching dominating wide-document dispatch. Fully validated immutable
wide containers now certify unchanged child identity ranges across `Node.copy`.
All newly changed descendants and the new node's own attributes, marks,
ownership, atom rules and custom invariant still run. Mutable non-portable
attributes anywhere below the source prevent certification. An unvalidated
intermediate copy cannot certify its successor.

Grammar reuse additionally requires unchanged length and ordered node types,
plus the current expression, type names and group declarations. Accessor-based
groups fall back to full matching. Grammar snapshots are captured before child
validators can change declarations. This is not general support for changing
validators on already cached nodes. Private weak-map values contain schema/type
identities and numeric bounds, never earlier nodes or content arrays. Container
copying, prefix/suffix discovery and cold validation remain linear.

An archived `f293269` control has identical schema/node/checkpoint code through
base `5659540`. The same one-child edit requires 1,004 / 10,004 `WeakSet.has`
probes at 1,000 / 10,000 blocks in that control, versus five in both candidate
cases. The diagnostic profiles below are same-host observations, not a portable
benchmark or a comparison with another editor:

| 10,000 blocks, 4,000 edits | Before wall / thread CPU (ms) | After wall / thread CPU (ms) |
| --- | --- | --- |
| Local transactions | 1479 / 1422 | 461 / 437 |
| Incremental remote transactions | 1696 / 1625 | 410 / 406 |

Two consecutive runs of the unchanged latency/scaling/heap script pass, retaining
all initial/cold samples and numerical limits. Local median growth from 1k to
10k is 4.61x / 7.73x; remote is 8.33x / 6.08x, below 15x. The 100-block server
HTML p95 is 31.01 / 27.59 ms, below 35 ms. Earlier failing samples remain in
`artifacts/explicit-focus-*`; these passes do not erase host timing variation.
Both independent retention checks pass. The historical gate now actually
validates all 501 retained snapshots, exercising validation certificates as
well as mapping: 24,047,648 bytes retained / 33,554,432 limit, and 759,696 after
release / 4,194,304 limit. No timing, sampling or heap allowance is relaxed.

Twenty-five new contracts cover invalid/foreign children and marks, mutable
host attributes, ordered grammar, declaration changes, validator side effects,
unvalidated copies, historical branches and nested wide containers. They include
240 deterministic structural edits compared with uncached full-tree validation.
The full run passes 3,262 tests / 236 files; the final focused run passes 40 tests
and includes one additional nested-container contract added after that full run.
Twenty-one recorded browser checks pass across three desktop engines and two
mobile viewports. Ten representative PNGs are visually reviewed; videos are
recorded, not manually watched. Mobile emulation is not physical-device proof.

API 415, 111-module DOM-free boundary, packed ESM/CommonJS, Node/workerd,
framework types, website and existing CommonMark profiles pass. No API/schema,
format, dependency, parity-row or npm version changes. Runtime cost is 2,052
bytes ESM / 1,782 CJS; reviewed aggregate caps become 1647.25 / 1371.25 KiB.
Individual entry/CSS caps stay fixed and the pre-review size failure is retained.
Current-source cloud gates remain required before release. Exact source/evidence
binding: `artifacts/copy-validation-verification-20261103.json`.

## Bounded shared-prefix position mapping (2026-11-03, Unreleased)

`textPointToPosition`, `nodeRangeAtPath` and `topLevelPosition` now reuse a
position checkpoint for wide immutable containers. `Node.copy` identifies the
unchanged leading child references and shares a scalar checkpoint only within
that prefix. This also handles `apply` preceding `getMap`: the old-document
query may populate the new copy's shared prefix after the copy already exists.

Each cell contains only a prefix limit, child index and numeric position. It
contains no nodes, arrays or references to previous snapshots. Weak ownership
lets discarded versions release their entries. A shorter/longer common prefix
gets a separate cell; positions beyond the common region are never written to
a shared cell. Small prefixes below 64 children use direct scans. Copying still
compares child identities; cold lookups and queries beyond the shared prefix
can still be linear. Reverse `positionToTextPoint` traversal is unchanged.
This is not a general constant-time mapping or whole-editor speed claim.

An isolated `ee10663` build and the candidate use the same instrumented Node
transaction stream, two-core affinity and BelowNormal priority. These are
diagnostic means on one machine, not portable benchmarks:

| Blocks | Parent creation / dispatch (ms) | Candidate creation / dispatch (ms) |
| --- | --- | --- |
| 1,000 | 0.038 / 0.044 | 0.056 / 0.044 |
| 10,000 | 0.228 / 0.376 | 0.134 / 0.429 |
| 100,000 | 5.953 / 5.852 | 1.443 / 6.293 |

The largest fixture improves transaction construction substantially; schema
validation remains the dominant dispatch cost. The small-document result is
slightly slower in this run, so do not advertise a universal speedup.

The new retention gate holds 500 historical 5,000-block snapshots and measures
`heapUsed + arrayBuffers` after forced GC. Parent/current retention is
23,299,056 / 23,362,464 bytes; after release it is 643,200 / 665,944 bytes.
The fixed ceilings are 32 MiB retained and 4 MiB after release. Including
ArrayBuffers catches a full typed-array index per historical snapshot too.
`pnpm test:performance` now runs this check after the existing gates.

Ten independent-oracle tests cover nested/mixed content, empty and marked text,
UTF-16 positions, branching copies, changed suffixes, insertion/deletion/reorder,
small/empty copies, mutable caller arrays, history, invalid positions and bounded
node-size reads after a shared-prefix lookup. The full suite passes 3,092 tests
in 228 files. Public API declarations are unchanged. The runtime addition is
about 1.1 KiB ESM / 1.0 KiB CommonJS, with no dependency; only the aggregate
bundle capacity changes, and the initial failed-cap result is retained.

Nine targeted headless browser checks pass across Chromium, Firefox and WebKit:
distant native typing/backward selection/split/merge/undo, immutable snapshots
and JSON reopening, and the existing 100,000-block virtualized journey. Six
final editor screenshots were visually inspected; recorded videos were not
reviewed. These are focused regression checks, not a complete browser audit.

The final performance run passes with local/remote/server median growth of
6.31x / 11.23x / 7.59x against the unchanged 15x ceiling. First-edit and both
p95 phases also pass; the 10,000-block first local edit is 27.64 ms, so this is
not a guarantee that every edit is below one frame. Headless checking covers
107 modules; 415 API declarations, packed ESM/CommonJS imports, type checks,
CommonMark diagnostics and the website build pass. CommonMark scores remain
563/613/629 for the default/safe-optional/source-output profiles respectively.
Evidence and source hashes: [verification record](../artifacts/child-offset-verification-20261103.json).
The npm version remains `0.4.0-beta.2`; this checkpoint is unreleased there.

## Initial edits and sustained typing (2026-11-03, Unreleased)

The short incremental-edit benchmark mixed twelve timed edits with JIT/GC
settling effects. On Windows with Node 24.22.1, BelowNormal priority and two-core
affinity, it reported remote median growth of 16.45x/23.04x for `df093be`'s engine
against the 15x ceiling. An isolated `2f7534d` build also failed at 19.69x. The
original red results remain in the HTML-source checkpoint evidence. Linux CI
for `df093be` passes the original performance job; the failure is not universal.

Profiling a longer real transaction stream found text-position mapping (summing
sibling node sizes) and schema validation dominating time, with no HTML-source
exporter on this path. Path copying also contributes to transaction creation. A
separate sampling probe then recorded the first 100 edits and timed the next
100. Its local/remote median growth was 7.63x/12.26x with the same engine and
limits. This supports a measurement-phase explanation; it is not an engine
optimization or a claim that all latency variation has been diagnosed.

The incremental benchmark now records **every** initial and steady sample:

- The first edit must meet the existing per-size latency ceiling.
- The first 100 edits' p95 must meet that ceiling too.
- The next 100 edits' p95 must meet the same ceiling; their median supplies the
  existing 1,000-to-10,000 growth check, still limited to 15x.
- Initial maxima are reported separately, without treating a p95 ceiling as a
  maximum-latency guarantee. An exploratory maximum gate caught a 25.98 ms pause
  at edit 46 in a 100-block document; its first edit was 0.33 ms and initial p95
  0.06 ms. The raw sample remains in the evidence. It has not been erased or
  described as a startup regression.

Full-document replacement, server HTML parsing, heap checks and every numerical
limit remain unchanged. Eight deterministic sampler tests cover slow first
edits, initial bursts, steady p95 failures, isolated outlier visibility,
quadratic growth signals, rejected edits, invalid clocks and bounded counts.
`--report path.json` writes runtime details and raw latency readings even when
a numerical gate fails; the default command still fails on a gate violation.

The final method passes on both the current engine (local/remote/server growth
7.30x/12.99x/7.50x) and the isolated parent engine (7.59x/13.61x/7.06x). These are
observations on one machine, not portable speed guarantees. The new measurement
method requires its own CI evidence; earlier green runs do not certify it.
Reproduce with `node --expose-gc scripts/check-performance-budgets.mjs --report
artifacts/performance.json`. The sampler ships with the existing Node CLI.
Evidence: `artifacts/edit-sampling-verification-20261103.json`.

Follow-up identified by this profile: mapping summed preceding siblings'
`nodeSize` values when resolving a text position. Any indexing improvement must
preserve mapping/selection/history correctness and avoid retaining a full-size
index per historical snapshot. The profile motivates investigating that path;
it does not justify bypassing schema validation or weakening immutable ownership.

Physical table-column controls (2026-10-08, Unreleased): the private mounted
view/focus/direction boundary adds about 2.3 KiB ESM / 2.0 KiB CJS overall and
0.4 / 0.3 KiB to React relative to `14b3642`. Resolve computed layout once only while the table panel
is open, then re-read at activation; ordinary typing does not query table layout.
Retain the failed former-cap log. Narrow bundle capacities change: React ESM
91.25 → 91.5 KiB / CJS 68.5 → 68.75 KiB; aggregate ESM 1,586.5 → 1,588.75 KiB
/ CJS 1,319.75 → 1,322 KiB. No dependency, CSS, headless-entry, latency, growth
or heap cap is relaxed. New-source complete cloud performance is required.
Final measured aggregates are 1,588.6 / 1,321.6 KiB; the complete build-budget
check passes. Identity-based ownership also keeps custom root CSS classes out
of layout resolution; three final recorded merged-cell journeys reproduce the
six already-inspected captures exactly by SHA-256.

The preceding `14b3642` passes the same complete runtime contract: local,
incremental remote and server-HTML median growth 9.76× / 7.75× / 9.15× versus
15×. That does not erase the earlier 15.11× failure or establish its root cause.
Raw log: `artifacts/ci-14b3642-performance-20261007.log`.

Follow-up result (`a4d3d57`, 2026-10-07): the same unchanged complete performance
contract passes. Local/remote/server-HTML growth is 4.85× / 4.61× / 9.14× versus
15×. At 10,000 blocks, local/remote/JSON-boundary p95 is 1.20 / 0.82 / 113.27 ms;
server HTML p95 is 691.88 ms against 900 ms. Live/destroyed editor heap growth
is 0.00 / 0.06 MiB. Retain the previous growth failure below; the quote-rendering
repair and diagnostic changes do not establish a performance root cause or fix.
Raw evidence: `artifacts/ci-a4d3d57-performance-20261007.log`.

Cloud result for structural direction (`9f56b8b`, 2026-10-07): the unchanged
local-edit growth check fails at 15.11× versus its 15× ceiling. Rounded medians
are 0.05 ms at 1,000 blocks and 0.79 ms at 10,000; the raw ratio uses unrounded
measurements. Other latency, server-HTML growth and retained-heap checks pass.
This is a failed gate, not a certified performance result or justification to
raise the threshold. The follow-up must pass the same complete contract.
Raw evidence: `artifacts/ci-9f56b8b-failure-20261007.log`.

## Structural reading direction (2026-10-07, Unreleased)

Optional structural direction, inheritance boundaries, author controls and RTL
table view handling add measured feature code. Sharing DOCX direction-loss
reporting reduces the first build by about 0.7 KiB ESM / 0.6 KiB CJS; both
initial failed budget logs are retained. Feature capacity changes narrowly:
aggregate ESM 1,581.5 → 1,586.5 KiB; CJS 1,316 → 1,319.75 KiB; React ESM
90 → 91.25 KiB / CJS 68 → 68.5 KiB; DOCX CJS 148.5 → 148.75 KiB; CSS
86.4 → 86.75 KiB. DOCX ESM and all other entry caps are unchanged.
No dependency, latency, scaling or retained-heap limit is relaxed. Full
new-source cloud performance verification is required before production claims.
Preserving cell overrides through table rebuilds measures 1,351,195 CJS bytes,
27 bytes over the intermediate 1,319.5 KiB cap. That failure is retained too;
only a further 0.25 KiB feature-capacity adjustment is made.

## Structural-direction loss diagnostics (2026-10-07, Unreleased)

The opt-in server HTML importer now reports lost direction on structural
containers separately from preserved child paragraph direction. The measured
warning implementation adds roughly 0.4 KiB. The former aggregate CJS cap fails;
retain that log and add only 0.5 KiB feature capacity (1,315.5 → 1,316 KiB).
Aggregate ESM, entry, CSS, latency, growth and heap caps remain unchanged.
This is explicit import-loss reporting, not structural RTL layout support.

## Supported inline alignment follow-up (2026-10-07, Unreleased)

The shared inline inheritance resolver and anonymous wrapper/list projection
add approximately 0.3 KiB ESM. The frozen build measures 1,618,965 bytes,
**21 bytes over** the former 1,581 KiB aggregate limit; failed logs are retained.
Only ESM aggregate feature capacity increases by 0.5 KiB to 1,581.5 KiB.
CommonJS, individual entries, CSS, latency, scaling and heap caps are unchanged.
This is not a relaxation of a failed runtime performance threshold.

The inherited-alignment runtime `cdb98b7` passes full Linux verification:
**2,695 tests / 205 files**, performance and Lean. Server HTML 100/1k/5k/10k
p95 is 9.10/47.25/205.26/428.47ms; server/local/remote median growth is
9.14x/7.21x/11.32x against 15x. Live/destroyed/server retained heap is
0.00/0.06/15.20 MiB against 8/16/48 MiB. The browser job remains live;
performance success alone is not full production certification.

The preceding frozen `7a01046` source passes full Linux verification:
**2,684 tests / 203 files**, framework types, API, package, headless, CommonMark,
DOCX interoperability and website build. Performance/Lean also pass; server
HTML 100/1k/5k/10k p95 is 20.92/90.55/371.44/744.48ms and server/local/remote
growth is 8.10x/5.73x/6.86x against 15x. Both native browser preflights pass;
its complete matrix ends at 686 passes, 16 skips and two failures in the plain
native Linux WebKit code-region clone before Fountain editing. The follow-up
keeps that raw limitation visible and adds a separate native editing control;
it changes test diagnostics, not runtime thresholds or editor code. Nine
recorded Windows workflows pass, with Linux follow-up still required. None of
these results erase retained local failures.

The older `f1c49ed` browser result is 678 passes, 16 skips and four failures:
one code-click focus expectation and the same Quote-default mismatch in all
three engines. The corrected DOCX comparison passes three recorded local
workflows, with all nine captures directly inspected. The independent renderer
still omits header-cell text and differs in appearance; this is retention
evidence, not native Word/PDF fidelity approval.

## Current browser/unit follow-up (2026-10-07, Unreleased)

`14c2ba5` passes functional, performance and Lean jobs, but its full browser
matrix ends at 678 passes, 16 skips and one Linux Firefox list-first-code
text-click root-focus failure. Native RTL preflight passes. `f1c49ed` also
passes performance/Lean and deploys Pages; its full unit suite reports 2,680
passes and one expected-DOCX-defaults mismatch. The native Quote style already
declares physical left; its expected reopened tree must retain `alignExplicit`
instead of discarding that source property. Focused tests retain the full-tree
appearance and run-emphasis assertions. The code click requires independent
native focus/typing diagnosis before an engine change or full-suite claim.

The Windows reproduction shows native Firefox focusing the accessible `pre`
region rather than the outer host. Both native and Fountain clicks type into
the intended code; Fountain undo restores it. The corrected text-click assertion
requires the exact host/region focus policy from an isolated native copy, not
arbitrary focus anywhere. Label-click host-focus assertions stay unchanged.
Nine recorded comparison/centre/label journeys pass without retries; ten
CI-policy regressions and final framework types pass. No engine patch follows
this test-contract correction; Linux native-oracle/full-matrix proof is pending.
Source/capture hashes and retained failures are recorded in
`artifacts/auto-section-code-focus-verification-20261007.json`.

Frozen runtime `f1c49ed` passes unchanged Linux server/local/remote growth at
8.89x/5.27x/8.54x against 15x. Server HTML 100/1k/5k/10k p95 is
18.27/77.76/316.99/639.96ms; heap bounds pass. This does not reclassify retained
local failures or prove their cause. See
`artifacts/ci-f1c49ed-performance-20261007.log`.

The retained automatic-section route needs no runtime change or additional
bundle allowance: 76 focused tests / eight files, framework types and three
recorded one-worker/no-retry desktop workflows pass. Twelve screenshots were
directly inspected; the scope is direction/geometry and reader snapshots, not
pixel-identical typography. Failed setup/selector runs remain available.

## Authored physical-left boundary (Unreleased, 2026-10-07)

The optional authored/default-left distinction adds approximately 1.3 KiB ESM
and 1.2 KiB CJS across runtime entries. The pre-adjustment build fails the old
aggregate caps at 1580.7/1315.2 KiB; that failed log remains retained. Only the
aggregate allowance changes, from 1579.5/1314.5 to 1581/1315.5 KiB. Per-entry,
editor, CSS, latency, scaling, iteration and heap limits remain unchanged. This
is a measured feature-size allowance, not a passing performance claim.

Focused model/import checks pass **68 tests / seven files**; the three recorded
one-worker, retry-free browser journeys pass. All 15 final PNGs match reviewed
captures; nine videos are recorded but not manually watched. Package, API (409
declaration files), headless (98 modules), framework types and unchanged
CommonMark scores pass. Exact source/capture hashes and retained failures are
in `artifacts/explicit-left-verification-20261007.json`.
Current-source Linux/full-suite verification remains
required. The prior `14c2ba5` functional, performance and Lean jobs pass;
its full browser job is still running at this checkpoint. Pages deployed.

## Linux follow-up: performance passes; two verification contracts corrected

For frozen runtime `d0dc2e7`, [CI run 37676375997](https://github.com/eddolo/fountainjs/actions/runs/37676375997)
passes the independent mandatory performance job with unchanged limits:
server HTML 100/1k/5k/10k p95 **14.33/59.58/266.38/514.34ms**;
server/local/remote median growth **8.82x/9.99x/10.16x**, all below 15x.
Live growth is 0 MiB, destroyed editor 0.06 MiB and retained server document
15.19 MiB. Lean passes and Pages deploys. This does not invalidate either
failed local run below or establish the cause of timing variation.

The full unit run is **2,664 passed, one failed / 201 files**: the release-policy
test still looks only inside `verify`, not the new mandatory performance job.
Its follow-up recognizes a separate job only with frozen install → build →
the exact performance command and no skip, ignored-failure or dependency gate.
Seven bypass/unprepared-job regressions plus the original three tests pass.

Linux's native baseline reproduces the RTL expectation failure **without
Fountain**. Home/Left yields offset one; two Shift+Left keys select `א` with
anchor one/focus zero, rather than Windows' `בג` with anchor one/focus three.
Reconstructing native ranges in the Linux probe reverses the first selection
and then collapses it; this is not a causal reproduction of old Fountain code.
The journey now compares every anchor/focus/text endpoint against untouched
native behaviour and verifies exactly the selected source is replaced, plus
unchanged Enter/history/direction/export checks. This corrects a Windows-only
test expectation; it does not claim visual Shift-arrow semantics everywhere.
The corrected native-oracle journey passes once in each Windows desktop
engine, with retries disabled; nine PNGs match the previous reviewed captures.
TypeScript and all ten release-policy tests pass. Full Linux verification of
these test/policy corrections remains required. See
`artifacts/linux-native-selection-policy-verification-20261007.json`.

## Shared-size/equality follow-up (not release approval)

Unreleased, 2026-10-07: CI for `6b925d1` passed package, server runtimes,
headless, API, conformance, math, DOCX and bundle checks, but failed local
1k→10k edit scaling: **19.67x / 15x**. Incremental remote scaling was
14.79x / 15x; absolute latency, server HTML and heap checks passed. The
failure stopped that job before the full unit/type suite. Lean passed and
the full browser job is now terminal: **678 passed, 16 skipped, one failed**.
The remaining failure is Linux Firefox's RTL Shift-arrow selection (all three
attempts selected `א` instead of `בג`); native-control preflight and comment-copy
journeys pass. A separate selection-range repair preserves already-matching
native endpoints instead of discarding browser bidi caret affinity. Linux proof
of that repair is still required.

The repair reuses size calculations keyed weakly by immutable nodes, without
depending on opaque mutable attributes or introducing a strong/global document
index. Equality checks the tail first, then still compares every non-identical
interior child before returning true. No equality-result cache or schema
validation bypass is added. HTML alignment uses the direction already read for
that block, with no cross-element/import cache.

The focused model/import set passes **138 tests / eight files**. The first
unprofiled local performance run after the size/equality changes passes edit
scaling (10.83x local / 9.13x remote), but fails server HTML 1k p95:
**122.24ms / 120ms**. This is not a passing gate; its cause is not established.
The later final local run still fails: local scaling **32.71x / 15x**, and
server HTML 1k/5k/10k p95 **145.82/526.49/1468.90ms** against **120/500/900ms**.
Remote/server median scaling and all heap bounds pass. This is not evidence of
a fixed performance gate; the source of timing variation is not established.
The original CI failure, diagnostic profiles and both failed runs are retained.
Timing checks, iterations, ratios, heap and entry/aggregate caps are unchanged.
CI now runs performance as a separate mandatory job; functional checks continue
independently and any performance failure still fails the workflow.

The final combined model/import/view set passes **154 tests in ten files**.
The native-range repair passes **18 focused view tests** and **six recorded
Windows browser journeys** with one worker and no retries. Twelve screenshots
match the previous reviewed captures byte-for-byte; Firefox desktop/narrow
views are also inspected directly. The unmodified native baseline and original
RTL assertions pass locally. Package/API/headless/framework types and unchanged
bundle caps pass (1579.4 KiB ESM / 1314.0 KiB CJS). CommonMark stays 563/652
default and 613/652 strongest opt-in. None of these checks replaces the failed
performance run or outstanding Linux Firefox/full-suite proof.
Exact scope, frozen-source hashes and retained gate failures are recorded in
`artifacts/shared-size-native-selection-verification-20261007.json`.

## Block-direction work in progress

Unreleased, 2026-10-07: optional block direction/logical alignment and explicit
Word loss reporting add about 2.4 KiB ESM / 2.1 KiB CJS, including the subsequent
small explicit-pointer-focus repair. Only the aggregate runtime ceilings and
the optional DOCX entry ceilings are updated for this new capability; existing
editor/framework/CSS, latency, scaling and heap limits are unchanged. The
pre-adjustment failure is retained in
`artifacts/rtl-direction-budget-before-20261007.log`.

Local verification uses one test worker and sequential check phases following
a CPU-contention incident. The overlapping full unit attempt was stopped after
multiple timing failures; it is not a completed or passing gate. The isolated
direction browser workflow and focused unit checks pass. The final build,
ESM/CJS consumer, API, headless boundary and framework type checks also pass;
aggregate sizes are 1578.9 KiB ESM / 1313.6 KiB CJS. Full current-source
performance/CI certification is pending. The native-colour checkpoint below
describes the earlier frozen source, not this unverified addition.

## Native-colour final local checkpoint

Unreleased, 2026-10-07: the final narrow toolbar guard and explicit colour-key
unit contract pass the complete local gate: **2,636 tests / 197 files**, API,
package/server/headless/conformance, framework types and unchanged resource caps.
Server HTML p95 at 100/1k/5k/10k is **11.20/60.75/252.24/469.35ms** against
35/120/500/900ms. Server/local/remote median growth is **8.60x/7.50x/13.66x**
against 15x. Live-session growth is 0 MiB; destroyed editor 0.06 MiB; retained
server document 14.30 MiB, within existing limits. Aggregate ESM/CJS remains
1576.4/1311.3 KiB against 1576.5/1311.5 KiB.

Earlier failures below are retained, not replaced by this later pass. The
toolbar change is not an importer speedup; the cause of timing variation is
not established. Linux's native-control preflight passes; its full browser
matrix remains pending. Nine recorded Windows workflows and all 69 captures
are verified on the frozen final source. Exact evidence:
`artifacts/native-colour-arrow-verification-20261007.json`.

## Native-control follow-up: failed complete gate retained

Unreleased, 2026-10-07: the focus fix passes the complete default unit suite
(2,635 tests / 197 files), framework types and nine recorded three-engine
Windows workflows. This does **not** make the complete local gate green:
`artifacts/native-control-focus-verified-gate-20261007.log` fails server HTML
p95 at 1k/5k/10k: **195.83/1000.72/1862.55ms** against **120/500/900ms**.
Growth ratios and retained-heap checks pass; no budget or timeout was increased.

A separate six-sample importer-only CPU/GC diagnostic measures
107.54/396.04/783.93ms p95. Its different process history and profiling overhead
mean it cannot replace the failed complete gate. Sampled GC accounts for roughly
13% of its total time; repeated attribute projection and HTML-source processing
remain visible hotspots. The cause of the complete-run slowdown is not yet
established. An artifact-only attribute-lookup experiment passes seven
differential fixtures (including case-sensitive names, empty values, SVG
namespaces and fresh reads after host mutation), but is rejected: alternating
1k/10k medians worsen from 86.31/624.78ms to 95.83/658.18ms; 5k is similar.
No production optimisation is adopted from that experiment.
See `artifacts/native-control-focus-verification-20261007.json`
for frozen-source evidence, retained failures and visual-review scope.

The ID lookup unit test still performs and checks every one of 100,000 lookups
against the same 1.5-second bound, but does not include matcher allocations in
the measured interval. Unsafe-link safety inputs/assertions are unchanged and
split into independent threat families. Neither change is an engine speedup.

## Tree-owned server selector compilation

Unreleased, 2026-10-07: the earlier artifact-only selector experiment is now
implemented after warmed alternating measurements and permanent equivalence
checks. `src/html/server.ts` shares a private compiled-selector map only within
one parsed tree, including descendant/query/parent wrappers. The map clears at
256 entries and disables query-result caching. Nothing is retained on the
importer or schema; separate imports recompile their queries. Relative `:has`
scope closures therefore cannot keep previous trees through a global cache.
There is no new dependency or public API.

Permanent tests compare complex/relative/scoped selectors with the uncached
library in document and fragment modes, check compilation counts across separate
imports, and exercise 270 contributions with an observed 256-entry bound and
unchanged invalid-selector reports. Local performance passes **589.28ms p95 /
900ms** for 10,000 HTML blocks; server/local/remote growth is **8.34x/7.17x/7.55x**
against 15x. Heap and bundle limits also pass: **1576.5 KiB ESM / 1311.4 KiB CJS**.
No limit is increased. These are local observations, not hardware-independent
promises. Initial candidates exceeded ESM by 0.1 KiB; the compact-candidate
failed budget log remains evidence. Making the cache genuinely private keeps the final build
inside the existing cap.

All functional/package/runtime/type checks and **2,626 tests / 197 files** pass
on the frozen source across separate runs. The first aggregate test run, with
simultaneous browser recording, failed the existing ID-lookup timing assertion
at 1550.45ms / 1500ms; all other 2,625 tests passed. The full unchanged unit suite
passes after recording ends, without weakening that assertion. Twelve recorded
retry-free three-engine workflows pass; all 75 captures are visually verified
(30 directly, 45 exact hashes to inspected evidence). See
`artifacts/server-html-selector-verification-20261007.json` for exact logs,
source digest, failed attempts and limitations. Linux native-color focus is
separate and still open; preceding Linux verification/Lean jobs succeeded, but
do not certify this subsequent cache source.

## Shared-subtree edit cost follow-up

Unreleased, 2026-10-07: the GitHub checkpoint's Linux job rejected local edit
growth of 15.83x against the existing 15x limit. Revalidation reproduced the
scaling failure. Profiling identified redundant validation path/result arrays,
single-group token arrays, and deep-equality calls on unchanged siblings.
Validation now skips already validated immutable children before allocating
diagnostic paths, still checks every uncacheable sibling, and revalidates mutable
host attributes. Simple group matching avoids splitting exact single groups;
whitespace/multi-group declarations and live declaration changes retain their
semantics. Equality uses shared-child identity before recursing and still checks
changed attributes, marks, text, and schema ownership.

The unchanged 300-edit diagnostic measured 10,000-block local p50 at 3.6018ms
before and 1.0699ms after these changes on this machine. These ordered diagnostic
observations are not a cross-hardware performance promise. The normal gate then
measured local/remote growth at 7.50x/7.55x against 15x. Heap limits passed and
bundle sizes stay inside the unchanged caps (1576.5 KiB ESM / 1311.3 KiB CJS).
**The complete performance gate remains unproven:** that run rejected server
HTML's 10,000-block p95 of 931.09ms against 900ms. Neither the limits nor sample
counts have been increased, and the failed attempts remain local evidence.
See `artifacts/shared-equality-performance-20261007.log` and
`artifacts/shared-equality-verification-20261007.json`.

The GitHub browser run also found an ambiguous unscoped JSON-tab test selector,
now scoped to the output navigation, and a Linux WebKit native-color focus
failure. Windows did not reproduce the latter; before/after focus diagnostics
are added without removing the assertion or claiming Linux resolution.
The recorded trace attachments confirm Chromium/Firefox use `type="color"`,
whereas Windows WebKit exposes `type="text"`. Its text-fallback focus pass is
not evidence for Linux's native color control. Functional checks pass **2,623
tests / 196 files**; nine serial, retry-free three-engine workflows are recorded.

## Blank-line appearance follow-up

Unreleased, 2026-10-06: the default standalone HTML blank-line rule adds no
dependency or API and stays within all existing caps (**1576.2 KiB ESM /
1311.1 KiB CJS**, caps 1576.5/1311.5). No budget is increased for this follow-up.
`artifacts/html-blank-lines-complete-gate-20261006.log` passes **2,619 tests /
196 files**, packaging/runtime/types and all performance/memory gates.
1,000→10,000 median growth: server HTML 8.79x, local 5.29x, remote 11.67x,
all below 15x. Live growth remains 0.00 MiB / 8 MiB; destroyed editor 0.06 MiB /
16 MiB. These are local benchmark results, not native Word print evidence.

## Childless paragraph retention cost

Unreleased, 2026-10-06: restoring the existing empty-paragraph marker in browser
and server HTML importers and emitting it from HTML export measures **1576.1 KiB
ESM / 1311.1 KiB CJS** overall. Aggregate ceilings rise by **0.5 KiB each** to
1576.5/1311.5; all entry-specific/CSS, latency, scaling and heap limits remain
unchanged. No API or runtime dependency is added. The initial full gate stops
at the previous size cap (0.1 KiB over) in
`artifacts/html-empty-paragraph-complete-gate-20261006.log`; it is not a passing
full gate. This narrow allowance does not waive any remaining parity requirement.

Verified final gate: `artifacts/html-empty-paragraph-complete-gate-verified-20261006.log`
passes **2,618 tests / 196 files**, API/package/runtime/type checks and all budgets.
1,000→10,000 median growth: server HTML **8.29x**, local **7.25x**, remote
**10.48x**, all below 15x. Live 2,000-edit growth is 0.00 MiB / 8 MiB; destroyed
editor retention 0.06 MiB / 16 MiB; retained server document 15.17 MiB / 48 MiB.
The intermediate `html-empty-paragraph-complete-gate-final-20261006.log` is a
failed run: its older DOCX test required the now-fixed empty-leaf mismatch. The
test now checks complete JSON without an exception; it was not weakened.

## Inert block-wrapper cost

Unreleased, 2026-10-06: the shared optional block-wrapper mode, paragraph
authoring command and explicit empty-paragraph flow guard measure
**1575.9 KiB ESM / 1310.9 KiB CJS** overall. Aggregate ceilings rise narrowly
by 1 KiB each to **1576/1311**; isolated `html-inert` entry ceilings rise from
6/5 to **7/6 KiB** (measured about 6.0/5.1). All other entry/CSS limits and all
latency/scaling/heap limits remain unchanged; no new runtime dependency.
Initial size failure is retained in
`artifacts/html-inert-block-budget-initial-20261006.log`.

Final unchanged-source full gate:
`artifacts/html-inert-block-complete-gate-final-20261006.log` passes 2,606 tests /
195 files, API/package/headless/framework checks and performance budgets.
1,000→10,000 median scaling: server HTML **8.83x**, local edits **8.97x**,
incremental remote edits **9.80x**, all under 15x. Live 2,000-edit session heap
growth: 0.00 MiB / 8 MiB; destroyed editor: 0.06 MiB / 16 MiB; retained 10,000-block
server HTML document: 15.20 MiB / 48 MiB. These are local benchmarks, not mobile
device or arbitrary custom-renderer guarantees.

## Link destination integrity cost

Unreleased source-bound navigation follow-up, 2026-10-06: measured totals are
**1574.7 KiB ESM / 1309.9 KiB CJS**, +2.6/+2.2 KiB over the literal-link
checkpoint. Aggregate ceilings gain 2 KiB each to **1575/1310**. Individual
entries, CSS, latency, scaling and heap caps stay fixed; no runtime dependency
is added. Retained initial aggregate failure:
`artifacts/html-link-origin-budget-initial-20261006.log`; checked result:
`artifacts/html-link-origin-budget-checked-20261006.log`. Version-11 CommonMark
requires 563 default / 613 strongest opt-in. Actual browser navigation is tested
separately from model/source retention.

Unchanged-source full gate:
`artifacts/html-link-origin-complete-gate-final-20261006.log` passes 2,585 tests /
194 files, API/package/headless/framework checks and performance budgets. Server
HTML median scaling (1,000→10,000) is 8.91x / 15x; local edits 9.97x / 15x;
incremental remote edits 11.38x / 15x. Retained 10,000-block server HTML document:
15.18 MiB / 48 MiB; destroyed editor: 0.06 MiB / 16 MiB. No performance limit
was raised. The separate aggregate size increment above remains explicit.

Historical literal-link checkpoint: shared literal-control validation, escaped Markdown
destinations and bound native backslash carriers measure about **1572.1 KiB ESM /
1307.7 KiB CJS**, approximately +2.0/+1.9 KiB over the raw-source checkpoint.
Aggregate ceilings are narrowly 1573/1308 KiB. Every existing individual entry,
CSS, latency, scaling and heap ceiling is unchanged; no runtime dependency is
added. Retained pre-allowance failure:
`artifacts/html-link-literal-budget-20261006.log`.

The four repaired Markdown destination cases do not excuse falsely equating raw
URL controls/backslashes with encoded data. Version-10 CommonMark verification
required 563 default / 610 strongest opt-in. Four old false URL matches were
repaired; that checkpoint introduced raw HTML navigation regression 21, now
repaired by source-bound HTML intent. See
[the oracle correction](MARKDOWN_DOCUMENT_FLOW.md#link-destination-integrity-and-oracle-correction).

Historical frozen gate `artifacts/html-link-literal-complete-gate-final-20261006.log`
passes 2,569 tests / 193 files, 409 declarations, packed ESM/CJS and actual
Node/workerd (473 link contracts in each). Retained 10,000-block server HTML
document: 15.18 MiB / 48 MiB; destroyed-editor retained heap: 0.06 MiB / 16 MiB.
Server parse median growth 1,000→10,000 blocks: 9.96× / 15×. No performance cap
was increased for this fix. The 681-file source checksum is recorded separately.

## Literal raw-source and empty-code input cost (2026-10-06, Unreleased)

The shared optional inline/raw-source factory measures 5,204 bytes ESM / 4,389
bytes CJS. Explicit script/style/textarea source, literal Unicode HTML import,
strict badge inspection and empty inline-code input bring total runtime code
to 1,570.1 / 1,305.8 KiB, approximately +2.0 / +1.8 KiB over the prior source
module checkpoint. Optional entry ceilings are 6 / 5 KiB; aggregate ceilings
are 1,571 / 1,306. Keep every pre-existing entry/CSS, latency, scaling and heap
ceiling fixed. The preceding 1,570 ESM ceiling failure is retained in
`artifacts/html-inert-raw-text-complete-gate-20261006.log`, not hidden. This is
an explicitly measured new-feature allowance, not an unchanged-bundle claim.

`artifacts/html-inert-raw-text-complete-gate-checked-20261006.log` passes the
complete gate: 2,551 tests / 191 files plus API/packed/runtime/headless/framework
checks. Local 10k p50/p95 is 2.62/10.34 ms, incremental remote 2.92/11.47 ms;
median scaling is 10.84x / 9.21x against 15x. Server HTML p50/p95 is
450.78/478.15 ms, 8.71x scaling, retained document heap 15.16 MiB / 48 MiB.
No sample/outlier/performance limit was relaxed. These default-importer
performance checks do not certify dense opt-in raw-source/token retention at
every scale. Earlier checkpoints below remain historical evidence.

## Optional inert source preservation cost (2026-10-06, Unreleased)

The separate `html-inert` entry measures 4,462 bytes ESM / 3,729 bytes CJS;
its bounded entry ceilings are 5 / 4 KiB. Opt-in server lexical inspection and
this module bring aggregate runtime code to 1,568.1 / 1,304.0 KiB. Account for
the measured new feature with aggregate ceilings 1,569 / 1,305, retaining every
pre-existing entry/CSS ceiling and all latency, scaling and heap contracts.
The preceding 1,563 / 1,300 aggregate failures are retained in the source-token
and inert-source budget logs. This is an explicit optional-feature cost, not a
claim that the entire distribution is unchanged in size. Core/StarterKit do
not import the optional factory; source inspection is disabled by default.

On unchanged source, `artifacts/html-inert-production-complete-gate-20261006.log`
passes 2,507 tests / 189 files and the full public/packed/runtime/type suite.
Local 10k p50/p95 is 2.65/5.52 ms with 7.92x median scaling (limit 15x);
incremental remote is 2.94/10.79 ms, 9.25x; server HTML 435.15/468.62 ms,
8.88x, with retained heap 15.15 MiB / 48 MiB. No latency, scaling, sample,
outlier, heap or pre-existing entry/CSS ceiling changed. This default-importer
run does not certify dense opt-in token retention at every scale.

## Streaming text-point lookup (2026-10-06, Unreleased)

`src/core/transaction/mapping.ts` now walks to the required text point instead
of allocating a full-document leaf-position table for each selection mapping.
Endpoint association, empty runs, nested blocks, nearest-point behavior and
invalid-position errors are unchanged. Four permanent regressions include an
independent exhaustive oracle and a 10,000-block allocation check. The saved
pre-change resolver agrees in 4,718 prototype comparisons; shipped root/core
ESM/CommonJS agree in 40,588 comparisons per consumer. Complete edited JSON and
selection match for carets at the first and last blocks. The diagnostic removes
30,000 Array iterator creations per 10k edit (40,050 to 10,050), not all editing
allocations. Child-validation and recursive node-size behavior remain unchanged.

The serialized `artifacts/stream-text-point-complete-gate-20261006.log` passes
all 2,457 tests / 186 files, types, 407 API snapshots, packed/runtime/headless
checks and unchanged resource limits. Local 10k p50/p95 is 2.62/9.42 ms with
7.22x median scaling (limit 15x); remote 3.02/10.51 ms, 10.06x; server HTML
434.59/461.60 ms, 9.01x, retained heap 15.15 MiB / 48 MiB. Aggregate sizes are
1,562.7 KiB ESM / 1,563 and 1,299.6 KiB CJS / 1,300. No limit, warmup, sample
count or outlier rule changed. The preceding 16.85x failure below is retained.

Fifty-one recorded desktop cases pass across Chromium/Firefox/WebKit with one
worker and no retries, including typing/history, backward selection, tables,
clipboard, drag feedback, collaboration and 100k virtualization. Source checks
before/after match the same 664-file snapshot in
`artifacts/stream-text-point-source-20261006.json`. This is a selected regression
batch, not a new full matrix or physical mobile/IME certification. Captures also
expose a translucent sticky-header readability issue; functional passes do not
certify that visual detail. Evidence: `stream-text-point-recorded-20261006.log`
and `stream-text-point-compiled-20261006.log` in `artifacts/`.

Previous schema-owned Markdown boundary (2026-10-06, Unreleased): the serialized
`artifacts/markdown-schema-html-complete-gate-20261006.log` fails local median
growth at **16.85x / 15x** (1k 0.55 ms; 10k p50/p95 9.34/26.43 ms). It passes
HTML scaling/latency/heap, build sizes and preceding runtime/format checks,
but is not a complete green gate. Independent types, all 2,453 unit tests and
18 recorded Markdown editing cases pass on its unchanged 663-file source.
Older complete passes below are separate samples, not current failure erasure.

The artifact-only `schema-child-walk-prototype-20261006.mjs` avoids constructing
validation paths for already-cached immutable children and removes the temporary
boolean array, while still visiting every uncacheable sibling. It checks 576
integrity cases per variant, complete actual edited JSON and identical errors
for mutable attributes, later invalid siblings and foreign-schema content.
The 10k edit creates 40,050 versus 30,051 Array iterators under the counter.
Paired unminified 10k medians are baseline/candidate 8.23/6.53 ms and 6.76/6.31 ms;
candidate p95s are worse (13.13/13.12 versus 8.88/9.88 ms). This establishes an
allocation reduction, not reliable tail improvement or a normal gate pass.
The proposal remains unintegrated. Keep both the initial missing-CoreSchemaSpec
diagnostic failure and corrected log:
`artifacts/schema-child-walk-prototype-20261006.log`,
`artifacts/schema-child-walk-prototype-checked-20261006.log`.

FountainJS treats performance as a measured release property, not a claim that
follows from using an immutable tree. The repository contains two enforced
gates:

```sh
pnpm build
pnpm test:budget
pnpm test:performance
pnpm test:browser
```

`test:performance` requires Node's exposed garbage collector and is already
wired through the package script and CI. It measures the built production ESM
entry rather than TypeScript source. The browser suite measures the real input,
state, reconciliation, selection, and next-animation-frame path in Chromium,
Firefox, and WebKit.

The earlier published contract is certified by the public 452-test package gate and
289-pass Chromium/Firefox/WebKit/mobile matrix in [CI run
`8a6264e`](https://github.com/eddolo/fountainjs/actions/runs/33977243766), with
the two non-passing matrix entries being intentional non-Chromium skips for the
Chromium-only PDF-binary assertion.

## Current allocation follow-up (2026-10-06, Unreleased)

Primitive attribute checks no longer allocate an initial ancestry Set. Recursive
objects still receive cycle tracking, cloning/freezing and cacheability checks.
Simple top-level repeated schema names (`block+`, `inline*`, `table_row+`, etc.)
now use direct cardinality/membership checks; the general position matcher is
retained for complex expressions. A 10,000-child simple-rule check previously
allocated 20,004 Sets and now allocates none. An isolated complete local edit
measured 20,013 versus three Sets with identical edited JSON; this is allocation
evidence, not a claim of zero total allocations or logarithmic editing.

The serialized production-package gate passes with all limits, warmups, sample
counts and outliers unchanged. Its current Windows / Node 24.19.0 sample is:

| Blocks | Local p50 / p95 | Incremental remote p50 / p95 | Server HTML p50 / p95 |
| ---: | ---: | ---: | ---: |
| 100 | 0.22 / 1.87 ms | 0.12 / 0.17 ms | 7.18 / 11.20 ms |
| 1,000 | 0.68 / 1.07 ms | 0.54 / 1.39 ms | 50.38 / 54.80 ms |
| 5,000 | 2.38 / 4.78 ms | 3.42 / 4.16 ms | 232.00 / 253.00 ms |
| 10,000 | 4.97 / 9.10 ms | 6.37 / 12.95 ms | 451.68 / 483.90 ms |

Median growth is 7.35x local, 11.70x incremental remote and 8.96x HTML, below
the unchanged 15x ceilings. Retained HTML-document heap is 15.17 MiB / 48 MiB.
The full gate also passes 2,438 unit tests, package/runtime/type checks and size
checks. See `artifacts/content-matcher-complete-gate-20261006.log` and its frozen
662-file source snapshot. Earlier failures remain retained: 556.19 / 500 ms
HTML p95, 40.89 / 35 ms HTML p95, and the first helper-only local curve
15.31x / 15x. This passing sample does not prove the cause of every earlier
outlier, predict all machines or certify physical-device input.

After an explicit browser-fixture readiness assertion, the final serialized
complete gate again passes 2,438 tests and all limits. Its local 10,000-block
p50/p95 is 5.36/12.89 ms (10.16x median growth); HTML is 448.56/527.02 ms
(8.61x), with 14.30 MiB retained heap. All 33 recorded editing plus 18
structural/large-document browser cases pass with unchanged 662-file hashes;
the three new instance-editing captures are inspected. The initial 32-pass/
one-failure browser run and two startup document requests are retained, not
counted as green. See `artifacts/content-matcher-ready-complete-gate-20261006.log`,
`artifacts/content-matcher-ready-browser-20261006.log` and
`artifacts/content-matcher-structure-browser-20261006.log`. This is selected
desktop coverage, not a new full browser/mobile release matrix.

## Recorded baseline

This development baseline was recorded on 2026-09-04 with Node 24.19 on
Windows. It is descriptive; the ceilings in
`scripts/check-performance-budgets.mjs` are the enforced, cross-machine
contract.

| Top-level blocks | Local transaction p50 / p95 | Incremental remote p50 / p95 | Full JSON boundary p50 / p95 |
| ---: | ---: | ---: | ---: |
| 100 | 0.16 / 0.55 ms | 0.11 / 0.38 ms | 1.34 / 1.96 ms |
| 1,000 | 0.87 / 1.55 ms | 0.94 / 1.61 ms | 9.50 / 15.56 ms |
| 5,000 | 3.75 / 6.19 ms | 4.16 / 6.14 ms | 52.82 / 59.36 ms |
| 10,000 | 8.57 / 12.03 ms | 10.42 / 13.83 ms | 94.12 / 98.44 ms |

The isolated DOM-free HTML importer has its own production-build curve. The
fixture contains a paragraph, strong text, ordinary text, and a safe link per
top-level block. The 10,000-block source is about 1.1 MiB/60,000 parsed nodes,
so the benchmark explicitly opts into the public 2 MiB/100,000-node policy
instead of weakening request-oriented defaults.

| HTML blocks | Server import p50 / p95 |
| ---: | ---: |
| 100 | 6.07 / 9.26 ms |
| 1,000 | 35.66 / 41.20 ms |
| 5,000 | 191.40 / 206.31 ms |
| 10,000 | 425.07 / 475.79 ms |

CI caps those p95 values at 35/120/500/900 ms respectively, caps median growth
from 1,000 to 10,000 blocks at 15×, and caps the retained 10,000-block parsed
document at 48 MiB. This sample grew 11.92× and retained 14.21 MiB. Input byte,
node, depth, attribute, and parser-error limits are independently tested; see
[SERVER_HTML.md](SERVER_HTML.md).

The local and incremental-remote medians may grow by at most 15× when the
fixture grows from 1,000 to 10,000 blocks. This allowance absorbs runner noise
but rejects the former quadratic content-expression path, which approaches
100× growth. Absolute p95 ceilings also apply at every size.

The retained-memory gate performs 2,000 edits in one live 1,000-block editor,
then creates, subscribes to, edits, unsubscribes from, and destroys forty more
editors. Garbage collection runs before each comparison. The live session may
grow by at most 8 MiB and destroyed editors may retain at most 16 MiB. The
recorded destroyed-editor sample retained 0.13 MiB.

The build gate currently limits the independently loadable production entries,
including 111/93 KiB raw for the ESM/CommonJS root, 30/25 KiB for the optional
Yjs adapter, 54/45 KiB for the isolated DOM pagination entry, 7/6 KiB for the
DOM-free table-of-contents entry, 13/11 KiB for headless integrity, 6/5 KiB for
its DOM behavior, 12/10 KiB for its optional React inspector, and 270/225 KiB
for the self-contained server HTML entry. Aggregate ceilings are 1,691.25/1,408.75 KiB for all
emitted ESM/CommonJS runtime code excluding the isolated full emoji catalogue.
Gzip sizes are printed by the build but raw sizes are enforced because they are
deterministic. The self-contained server parser and source-aware browser paste
pipeline intentionally affect aggregate code; exact per-entry ceilings remain
independent, so adding a feature cannot hide growth in a consumer-facing package
surface.

### Compact ESM package output

The library uses Terser for ESM output and preserves pure annotations that
consumer bundlers use to drop unused code. The size gate measures the same
files as before. Raw aggregate ESM fell from 1,865.5 to 1,546.0 KiB against
the existing 1,691.25 KiB limit. All 89 CommonJS runtime files matched the
baseline byte for byte, including the independently budgeted emoji entry.
The CommonJS aggregate is 1,547.4 KiB against its 1,408.75 KiB limit.
[Terser output options](https://terser.org/docs/options/#format-options).

The downstream bundle that imports only `setMark` measured 16,077 bytes,
compared with 16,162 before this change. A trial that removed annotations
retained unrelated split-transaction code and measured 118,590 bytes. The
package smoke check now exercises that import and verifies the unrelated
code is absent. Both builds emitted source maps for the same number of ESM
chunks. A thrown `StepMap` error in the compact build mapped back to its
TypeScript line in Node.

The build, declaration, package, headless, Node/workerd, and performance
checks passed. The installed tarball passed 39 recorded collaboration workflows
across Chromium, Firefox and WebKit. The measured library bundling step took
about six seconds locally, compared with about one second for the prior output.

### CommonJS growth and retained room startup

#### Sharing repeated CommonJS property keys

The 2026-11-10 build also shares eligible optional member names while
retaining the optional access token and its short-circuit behavior. On the
same source, aggregate CommonJS size fell from 1,449,714 to 1,445,864 bytes
and passes the existing 1,449,408-byte cap.

The build now shares repeated names in ordinary property accesses and object
definitions. It preserves the actual property keys and receivers, CommonJS
export assignments and direct module member reads, optional accesses, and
prototype and module marker keys.

Against the same source built with the previous transform, the CommonJS
aggregate fell from 1,558,878 to 1,439,094 bytes. It passes the unchanged
1,442,560-byte limit with 3,466 bytes of headroom. The 91 ESM runtime files
were byte-identical. Fresh Node imports loaded 46,805 fewer Fountain bytes
from the root, 25,068 fewer from headless core, 42,897 fewer from React and
11,192 fewer from DOCX. The sum of the individually gzipped CommonJS chunks
increased by 6,858 bytes. These are package-file measurements.

In seven alternating CommonJS process pairs, the median for parsing 300 HTML
paragraphs moved from 10.66 to 11.01 ms. The median for an insert/delete pair
in a 2,000-paragraph document moved from 0.060 to 0.065 ms. These local
measurements cover two workloads.

The packed consumer, public declarations, Node and workerd runtime checks,
and existing performance gates passed. The focused Node 20.19.5 CommonJS
consumer exercised the root, core, HTML, DOCX and collaboration room entries.
The full smoke harness uses a Node 24 loader hook unavailable in Node 20.
A compiled CommonJS browser consumer preserved edits and bold formatting
through DOCX export and reopen in Chromium, Firefox, and WebKit.

#### Sharing repeated CommonJS string values

The library build now shares repeated literal values within individual
CommonJS chunks before minification. It keeps module specifiers, property
names and directives in their original syntax. The gate still measures the
same files and uses the same limits. Raw CommonJS fell from 1,602,177 to
1,581,481 bytes. It remains 135.7 KiB over the aggregate limit. The sum of the
individually gzipped chunks increased by 2,300 bytes. All 91 ESM runtime
files were byte-identical to the comparison build.

Fresh Node processes loaded 5,592 fewer Fountain runtime bytes from the
CommonJS root, 4,988 fewer from DOCX, and 6,045 fewer from React. These are
bytes of loaded package files. An invalid DOCX still maps its exception back
to the TypeScript source. The packed package smoke and API checks passed.
A production browser build consuming the CommonJS root and DOCX entry
retained the typed text and bold formatting through export and reopen in
Chromium, Firefox, and WebKit. The reopened document was visually reviewed.

#### Sharing repeated class property names

The next build also shares repeated names in direct `this` accesses inside
class bodies. Property declarations, optional accesses, and module export
syntax retain their existing form. Raw CommonJS fell by another 23,360 bytes
to 1,558,121 bytes, leaving 112.9 KiB above the existing aggregate limit. The
sum of individually gzipped chunks increased by another 2,422 bytes. All
91 ESM runtime files were byte-identical. Fresh CommonJS root and React
imports loaded 8,486 and 7,567 fewer Fountain bytes respectively.

Five alternating Node process pairs measured a 300-paragraph HTML parse at
10.89 ms before and 10.80 ms after. An insert/delete pair in a 2,000-paragraph
document measured 0.069 ms before and 0.067 ms after. These are medians for
the two local workloads. The browser CommonJS consumer again passed the
recorded edit and DOCX reopen in Chromium, Firefox, and WebKit. The package,
declaration, and performance checks also passed.

#### Sharing public class fields and case labels

The CommonJS build shares repeated public class field names with their
accesses, plus repeated literals in switch labels and concise arrow returns.
The aggregate fell from 1,449,381 to 1,444,717 bytes across the same 93 chunks.
The sum of individually gzipped chunks fell by 106 bytes. All 93 top-level
ESM files were byte-identical. The existing size cap leaves 4,691 bytes of
CommonJS headroom.

Seven alternating Node process pairs measured a 300-paragraph HTML parse
at 13.12 ms before and 13.08 ms after. An insert/delete pair in a
2,000-paragraph document moved from 0.0767 to 0.0783 ms. These medians cover
the two local workloads. A bundled CommonJS browser consumer retained the
edited text and its bold mark through DOCX export and reopen in Chromium,
Firefox, and WebKit. An invalid DOCX still maps to the TypeScript source.

#### Earlier startup work

Rebuilding the approved `f8bff232` checkpoint reproduced its exact CommonJS
aggregate of 1,442,472 bytes. At `34cdd29e` the same gate measured 1,593,764
bytes. The emitted source maps list each mapped source in a single CommonJS
chunk. Approximate attribution by generated source-map spans assigns 97,239
additional bytes to collaboration, 27,380 to core outside Markdown, 19,822 to
the editor view, and 15,472 to Markdown. HTML shrank by 10,586 bytes and other
changes partly offset the growth. Both trial Terser configurations produced
larger CommonJS output than the existing minifier.

The room entry now imports the XML adapter only after a verified legacy
admission. In fresh Node processes, loading the room entry reads 199,819
CommonJS bytes instead of 220,493 and 196,506 ESM bytes instead of 217,650.
These totals cover loaded Fountain chunks only. They exclude Yjs and other
peers and do not measure execution latency. The CommonJS package smoke test
checks that the legacy module remains unloaded after a retained editor mounts.
The full aggregate still counts both implementations. It is 147.7 KiB over
the existing CommonJS limit, with all individual entry checks passing.

The later stable-ID paste checkpoint measures 1,595,307 raw CommonJS bytes
against 1,442,560 allowed. Fresh Node processes also measured the Fountain
files actually loaded by each entry, compared with the approved `f8bff232`
build. The root loads 705,221 bytes instead of 639,501, headless core 384,224
instead of 339,838, and React 507,904 instead of 448,469. DOCX loads 204,235
instead of 204,424. The newer `yjs/room` entry loads 201,359 bytes at import,
with the legacy adapter still deferred. These measurements exclude peers and
describe startup file size. They do not measure editor or import latency.

The compact retained identity encoding adds about 0.1 KiB to the aggregate
CommonJS build, which remains 149.3 KiB over its existing limit. It reduces
saved collaboration data for structural edits.
[Wire size comparison](YJS_RETAINED_COMPACTION_DIAGNOSTIC.md#smaller-private-identities).

The CommonJS root now defers the document-tool, conversation and generated-media
modules until an export from one of those modules is read. Requiring the root in
a fresh Node process loads 669,271 Fountain bytes across 45 files, down from
705,221 bytes across 48 files. Both builds expose the same 451 enumerable
export names. The packed consumer verifies deferred loading, class identity
and Node's named imports from the CommonJS entry. The ESM runtime files are
byte-identical to the baseline.

The aggregate check still counts the deferred modules. The build transform adds
524 bytes overall and the unchanged CommonJS limit is exceeded by 149.8 KiB.
The loaded-byte comparison excludes peer dependencies and measures startup
footprint in Node. All runtime modules remain in the package.

Sharing the legacy XML wire decoder between the live adapter and checkpoint
reader reduces the CommonJS aggregate by 285 bytes, to 1,595,653 bytes. The
aggregate still exceeds its existing limit by 149.5 KiB. The strict checkpoint
reader continues to refuse data that the live editor would omit.

A fresh install of the local tarball passed 15 room and collaboration checks
in each format, including a module-load check after mounting a retained room.
All 153 focused source checks and 54 recorded migration, rollback and recovery
workflows passed across Chromium, Firefox and WebKit. The package API snapshot
was refreshed for a type-only import spelling and a Markdown documentation
comment. Neither changes a public signature.

### Shared HTML import projection

The browser and server HTML importers share projection for images, playback,
attachments, embeds, emoji, and basic mark normalization. Native DOM handling,
the server parser, and the server's loss reporting stay with their respective
importers. The shared code takes element attributes and queries without a
browser DOM dependency. Both importers preserve the same media round trips
and reject the same untrusted embed permissions in the focused suite.

The aggregate decreased from 1,547.4 to 1,544.0 KiB for CommonJS and from
1,546.0 to 1,542.1 KiB for ESM. The CommonJS aggregate remains 135.2 KiB
above its limit.

All 180 focused tests and 15 recorded Chromium, Firefox and WebKit workflows
passed. Browser review included the pasted research note and the reopened
reader after an HTML-to-Markdown handoff. The package, headless, Node/workerd,
Markdown conformance and performance checks also passed.

### Shared figure and table conversion

Browser paste and headless HTML import now share figure recognition, rich
image captions, and table row and cell projection. Each importer still uses
its own parser, and headless import still reports when the schema cannot keep
a figure wrapper, caption association, row order or span. Native cell
direction, widths, marks and zero-rowspan grouping remain covered.

The raw build changed from 1,545.0 to 1,543.0 KiB for CommonJS and from
1,548.8 to 1,546.7 KiB for ESM. The CommonJS aggregate still exceeds its
limit by 134.2 KiB. The limit remains 1,408.75 KiB.

The focused source suite passed 176 cases. Fifteen recorded headless
Chromium, Firefox and WebKit workflows passed, including native rich paste,
caption and figure conversion, and a downloaded table reopened in the reader.
The Firefox reader capture and a frame from the Chromium figure-conversion
recording were reviewed. The build, declaration, package, headless, Node,
workerd, Markdown conformance and performance checks passed.

### Shared inline HTML conversion

Browser and headless HTML import now use the same projection for formatting,
link destination validation, LaTeX, mentions, and emoji. Each importer still
owns its parser and custom rules. The server keeps its diagnostics for
omitted anchors, invalid link metadata, normalized destinations, and
rejected URLs. Markdown's protected inline atoms and fallback marks stay
with the server import path.

The raw aggregate fell from 1,543.0 to 1,540.1 KiB for CommonJS and from
1,546.7 to 1,543.8 KiB for ESM. CommonJS remains 131.3 KiB over its existing
limit. Both core entries and the ESM aggregate meet their existing limits.

### Authority-backed Yjs room entry

The optional `yjs/room` entry adds room verification, adapter selection and
legacy checkpoint support. It measures 13.0 KiB ESM and 12.8 KiB CommonJS
before its shared imports. The aggregate is 1,556.9 KiB ESM and 1,553.4 KiB
CommonJS. The ESM aggregate and the individual entry checks pass. CommonJS
is 144.7 KiB over its existing aggregate limit, up from 131.3 KiB.

### DOCX package assembly

The writer builds each package manifest and relationship list before encoding
it. The document, notes, headers and footers reuse one serialized resource
list and one set of XML namespace declarations. Native page settings, footnotes,
styles, and optional math and paragraph metadata retain their existing part
order and relationship IDs.

With a fixed timestamp, the preceding build and this build generated identical
ZIP bytes, reports and reimported models for three documents in each module
format. The comparisons cover a minimal document, the independent scientific
fixture, and a compound document with all six header/footer variants, linked
footnotes, raster media and both metadata parts.

All 603 focused DOCX tests passed. Chromium, Firefox and WebKit passed the
recorded edit, download and reopen workflow. LibreOffice rendered each actual
download, and all six page images match the earlier audit captures byte for
byte. The edited note is visible in each rendered download. The packed
consumer, API, TypeScript and independent python-docx checks passed.

The DOCX entry shrinks by 3,838 raw ESM bytes and 3,872 raw CommonJS bytes.
The CommonJS entry measures 169.3 KiB against its existing 170.75 KiB limit.
The CommonJS aggregate measures 1,554.5 KiB and exceeds its 1,408.75 KiB limit
by 145.7 KiB. The aggregate ESM check passes.

### Shared HTML import rules

Browser and server imports share rule priority, plain-object attribute
validation, schema validation, and ruby projection. The browser uses native
selectors. The server keeps its selector diagnostics and does not call
browser-only attribute readers. Both try a portable rule object once when
it is registered in both rule lists.

The aggregate fell to 1,555.8 KiB ESM and 1,552.7 KiB CommonJS. CommonJS is
144.0 KiB over its existing limit. A trial second minification pass saved
about 4.7 KiB of CommonJS, which leaves the build well above the limit.
The production build continues to use the existing minifier settings.

All 1,124 focused tests and 12 recorded Chromium, Firefox and WebKit
workflows passed. The recordings cover native rich paste, section authoring,
table edits inside HTML sections and reader reopen. Visual checks included
the pasted research note and the edited section alongside its reader. The
package, headless, Node/workerd, Markdown conformance and runtime performance
checks passed.

The focused source suite passed 286 cases. All 15 recorded Chromium,
Firefox and WebKit workflows passed, covering native paste, safe and
rejected links, edited and reopened HTML, and the headless LaTeX demo.
The Chromium rejection report and reopened links were visually inspected.
Package, public declaration, headless, Node, workerd, CommonMark and
performance checks passed.

## Why small edits stay local

- Schema validation memoizes successfully validated immutable subtrees in a
  `WeakSet`. A text edit revisits the new root, the changed ancestry, and the
  changed leaf; shared subtrees do not rerun attribute or custom invariant
  validation. Failed and foreign-schema nodes are never trusted.
- `Node.eq` immediately accepts shared identity. Transaction and NodeView
  comparison therefore stop at unchanged branches.
- Simple repeated schema names use direct membership/cardinality checks without
  per-child position Sets. Complex expressions retain the general matcher, which
  accumulates accepted positions without copying the complete set for every
  child. Ordinary `block+` and `inline*` validation remains linear.
- The undecorated DOM renderer reconciles by immutable top-level identity. The
  1,000-block browser gate inserts through `beforeinput`, waits for the next
  animation frame, requires 999 unchanged block elements to retain identity,
  caps added/removed DOM nodes at three each, and requires input-to-paint below
  250 ms in every desktop engine. Structural insertion/removal also moves and
  rebases unchanged blocks instead of recreating them. An isolated replacement
  with a new top-level node identity can skip building the move lookup. Existing
  identities at a different position still go through full reconciliation.
- DOM pagination caches geometry by immutable node plus rendered-element
  identity and rebases item, fragment, template, warning, and structural source
  paths when top-level indexes shift. Repeated edits in 1,000 blocks are capped
  at 75 ms p95; alternating edge edits in 5,000 blocks are capped at 250 ms p95
  and two geometry reads; six 5,000-block leading insertion/removal cycles are
  capped at 500 ms p95 and exactly two/one reads while retaining every unchanged
  DOM block.
- Unchanged React NodeViews are carried across that reconciliation without an
  `update` or React render. A fifty-NodeView regression test requires zero
  unrelated rerenders. React state uses `useSyncExternalStore`, and Strict Mode
  lifecycle tests require one owned editor plus exact teardown.
- Provider-neutral adapters can submit a current-state transaction through
  `applyRemoteTransaction`. The Yjs adapter converts text-only `Y.Text` deltas
  directly into Fountain steps, so a remote keystroke does not rebuild or parse
  the document JSON. Structural or untrusted snapshot updates deliberately use
  the fully validated JSON boundary.
- Opt-in top-level virtualization keeps only the viewport, overscan, and
  selection islands mounted. Its renderer-neutral prefix index reuses measured
  heights by immutable node identity and preserves complete model positions for
  selection and decorations. A 100,000-block real-browser gate requires fewer
  than 100 mounted top-level blocks through scrolling, distant IME input, and
  copy restoration in Chromium, Firefox, WebKit, mobile Chromium, and mobile
  WebKit. See [VIRTUALIZATION.md](VIRTUALIZATION.md).

## Interpretation and limits

The three curves measure different contracts. Local and incremental remote
updates start with a trusted immutable Fountain document. The JSON boundary
accepts untrusted portable data, so parsing and complete validation are required
and intentionally remain proportional to document size.

The current array-backed top-level document also makes a leaf update linear in
the number of top-level blocks because the changed ancestry is copied. The gate
proves bounded near-linear behavior; it does not claim logarithmic editing.
Decorated non-virtual documents currently use a complete render pass because an
earlier edit can shift absolute decoration positions. Virtual views limit that
work to mounted windows but still recompute their absolute full-model positions.
Virtualization is top-level only; one enormous mounted node remains the host or
NodeView's responsibility. Physical-device input latency, multi-hour browser
soak tests, and independent production traces remain useful maturity work. These limits are recorded so the
benchmark is evidence, not a claim that FountainJS has already accumulated
ProseMirror's decade of production tuning.
