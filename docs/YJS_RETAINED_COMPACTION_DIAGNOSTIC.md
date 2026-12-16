# Retained collaboration compaction boundary

2026-11-06, local diagnostic using the compiled retained adapter after the
[single-pass binding change](YJS_RETAINED_NORMALIZE_PATHS_AUDIT.md).
No production history policy, GC setting, transport or migration API changes.

## Experiment

`artifacts/retained-compaction-diagnostic-20261106.mjs` drives real core editors
and retained adapters in pure Node with two offline authors. One author inserts
128 or 1,024 characters while another inserts a character into the original
text. Synchronization, complete author-only undo and redo retain exact document
JSON, root metadata, an image and application-assigned node IDs.

The script then inspects the private UndoManager for research purposes, clears
the left and right history separately, reopens the encoded state in another
document, and independently seeds the final JSON into a genuinely fresh room.
It verifies that clearing actually removes undo/redo and leaves document values
unchanged. This private inspection is not a supported application API.

| Local edits | After full redo, V1 bytes | Both histories cleared | Wire reopened | Fresh room from final JSON |
| --- | ---: | ---: | ---: | ---: |
| 128 | 17,108 | 17,108 | 13,167 | 3,342 |
| 1,024 | 118,510 | 118,510 | 85,372 | 4,238 |

Clearing both histories does not reduce the live encoded state in these cases.
Reopening wire state permits some GC, but active insertion provenance remains:
132/1,028 text-delta operations still exist after reopening, versus two in the
freshly seeded document. V2 encoding is also recorded in the JSON evidence;
using V2 alone is not treated as compaction or a transport change.

The fresh room preserves exactly the tested portable document values and
application node IDs, with empty history. It creates new room/CRDT identities.
It does not preserve relative anchors, pending offline operations, historical
undo, or arbitrary auxiliary extension maps. Therefore this experiment does not
prove a lossless migration of a complete collaborative application.

An old-room update is deliberately merged into a sacrificial copy of the new
room. The adapter rejects the conflicting room gate, retains its last editor
snapshot and does not touch the authoritative fresh room. The sacrificial Yjs
document has nevertheless received conflicting data; an error is not a network
writer fence. Old updates must never be sent to the new authoritative room.

## Required design before adoption

- The [internal same-room recovery checkpoint](YJS_RETAINED_CHECKPOINT_AUDIT.md)
  now retains source state, version, identity and integrity digests. A migration
  epoch/destination record and authoritative rollback/handoff policy remain.
- Fence old writers at the provider/server boundary before authoritative
  handoff. Presence counts or the client-side format gate are insufficient.
  The [single-authority reference](YJS_RETAINED_ROOM_FENCING_AUDIT.md) now rejects
  stale/frozen writes before reading bytes and verifies exact-revision same-room
  recovery. Distributed/durable enforcement and fresh-room migration remain open.
  The later [SQLite coordinator](YJS_RETAINED_PERSISTENCE_AUDIT.md) persists these
  barriers and uses cross-process CAS on a local file. Multi-host operations and
  fresh-room candidate/anchor/offline migration are still unfinished.
- Translate or preserve every supported auxiliary map and anchor: comments,
  structured attributes, versions and extension-owned state. Report unsupported
  state explicitly. Application node IDs alone do not preserve all anchors.
  The [isolated candidate builder](YJS_RETAINED_MIGRATION_CANDIDATE_AUDIT.md) now
  translates declared relative selections/references and structured maps, refuses
  unclaimed roots and verifies host-provider continuity on the identical model.
  It does not activate a destination or coordinate external/offline state.
- Reconcile pending offline edits, or obtain an explicit policy for their
  disposal; never silently drop them.
- Make history retention/reset a declared host/user policy. Do not periodically
  clear history merely to satisfy a memory or wire-size test.
- Verify crash/retry/rollback during handoff, stale writers, mixed clients,
  schema differences and concurrent checkpoint attempts before exposing a
  migration or compaction command.

## Guarded live-checkpoint compaction

The local SQLite handoff reference accepts `minimumBytesSaved` on
`RetainedRoomHandoff.migrate`. Set a positive whole-byte threshold alongside the
existing explicit history and offline policies. The authority builds a candidate
from the exact frozen revision, checks the original and replacement checkpoint
sizes, and installs the smaller room atomically with the source archive only
when it meets the threshold. The threshold is part of the durable receipt and
must match when retrying the same operation ID.

`insufficient-savings` leaves the original room frozen and creates no archive.
The host can abort that exact ticket to resume the same room and writer epoch.
The browser reference does this on a confirmed refusal. A lost acknowledgement
still goes through the original receipt replay path.

The live room starts with fresh CRDT identities and empty author undo. An old
writer's edits can be retained in a separate source branch. The same handoff
supports rolling back to that branch or the frozen source while archiving the
replaced room. The byte threshold covers the live checkpoint. The archives
still consume disk space, and the host still needs an archive retention policy.
COLLAB-01 remains Partial.

### Monitoring live checkpoint headroom

`readLiveCheckpointCapacity(roomKey)` reads the saved epoch, revision, phase,
canonical checkpoint bytes and remaining headroom from SQLite metadata alone.
Use it to flag a room for compaction before approaching the checkpoint limit.
The default limit is 64 MiB. Set `maxLiveCheckpointBytesPerRoom` to a lower
positive byte count on each authority process to enforce an earlier ceiling.
Compression affects stored bytes but does not increase canonical headroom.

A growing write or replacement beyond the ceiling returns
`live-checkpoint-capacity`. The host keeps the pending client draft and can
recheck or increase capacity before retrying. An existing oversized room can
still freeze, reopen, or install a smaller checkpoint. A rollback that would
grow the live checkpoint beyond the cap is refused before the archive changes.
The compaction preflight's `destinationBytes` can be compared with the limit
while the room remains writable. The saved revision can change before freeze,
so the authority checks the limit again at the actual write.

151 focused source tests passed. Recorded Chromium, Firefox and WebKit
journeys refused a live edit at the limit, kept the editor draft visible, and
saved it exactly once after a retry with more capacity. The Chromium refusal
and saved captures were visually inspected.

Review of an overlapping-edit experiment found that replacing a whole paragraph
can re-anchor an offline insertion to its start. The retired branch still
contains the text, but its placement can differ from the writer's local copy.
The guarded compaction journey checks exact recovery for independent edits in
different paragraphs.

For overlapping edits, the same-format SQLite reference now lets the writer
save the original checkpoint separately before attempting a merge. The host
passes a stable draft ID to `saveRetiredDraft`. The authority checks the old
room identity, document checksum and complete update, and keeps the supplied
wire bytes. Retrying the same checkpoint and ID returns the saved copy. A
different checkpoint with the same ID is refused. The copy survives a merge
failure and SQLite reopen. The browser offers a read-only choice between that
draft and the merged retired branch. This gives the author the source needed
for manual reconciliation. Automatic placement for overlapping edits and
archive retention policy remain open.

The SQLite host example can also preview an identifiable plain paragraph from
the saved draft alongside its current version and apply an author-written
replacement. It verifies that the handoff destination is still the active
room and uses the same epoch, revision and compare-and-swap checks as other
room writes. Unsaved editor changes prevent applying from the demo. A newer
server revision requires reviewing again, and refreshing the review keeps any
replacement text the author already entered. The draft remains read only and
available for later comparison. Manual typing handles a single unformatted
text run in each version. For formatted paragraphs, the author can preview and
use the saved text runs and marks in one action. The operation keeps the live
paragraph's attributes, position in the tree and identity, even if the live
paragraph has moved into a quote. The previews keep links visible and disable
navigation. The applied paragraph retains its saved link destinations. The
review now also offers a local Fountain editor seeded from either version so
an author can combine wording and formatting. The authority accepts one
paragraph of text runs and schema-validated marks and refuses embedded nodes
and invalid links. A stale review keeps the composition while reloading the
current and archived previews. Host authorization governs who can preview and
apply.

The placement review can restore a saved paragraph move within the document
or into an existing container. It identifies the target parent and immediate
neighbors by their stable node IDs. Missing or duplicate anchors, changed
anchor order or ambiguous gaps refuse the move. The standard move command
relocates the live paragraph, keeping newer text, formatting and retained
identity, and the authority checks the exact reviewed revision. Restoring
inline widgets, rebuilding a deleted container, reconciling multiple blocks
at once, automatic overlapping placement and archive storage policy remain
open.

Placement recovery passed 201 focused source tests and the 24-journey desktop
handoff suite. A focused rerun of the move passed in Chromium, Firefox and
WebKit. The browser verifies that the live update stays bold after moving into
the quote. The source suite also covers a move back to the document root,
stale revisions, missing anchors and native identity on both moves. Captures
and recordings are under `artifacts/retained-placement-review-browser-20261107/`.

Formatted recovery passed 200 focused source cases and 18 recorded browser
journeys across Chromium, Firefox and WebKit. The browser applies bold and
italic with keyboard shortcuts and verifies the formatting on the live
document after recovery. The source suite also checks saved links, live
alignment and retained identity after moving the paragraph into a quote.
Captures and recordings are under
`artifacts/retained-formatted-review-browser-20261107/`.

Combined review passed 200 focused source cases and the 21-journey desktop
browser suite. Chromium, Firefox and WebKit each preserved the local italic
and bold runs after a stale review and applied the edited paragraph after
refreshing. Source tests reject invalid links and embedded nodes without a
room write. Captures and recordings are under
`artifacts/retained-combined-review-browser-20261107/`.

Paragraph review passed 75 focused source cases and the 15-journey desktop
handoff suite. A final focused rerun passed in Chromium, Firefox and WebKit.
The browser records an unsaved-edit refusal, a stale server revision, a fresh
review that preserves the proposed text, and an accepted replacement that
keeps the saved draft available. Captures and recordings are under
`artifacts/retained-reviewed-recovery-final-20261107/`.

The exact-draft change passed 74 focused source tests and 15 recorded desktop
browser journeys, including an injected merge failure in each browser. The
SQLite test reopens the original bytes from a new connection and uses a writer
admitted with a different local Yjs GUID. Browser recordings and captures are
under `artifacts/retained-exact-offline-draft-final-20261107/`.

Verification on 2026-11-07 passed 103 focused source cases and 12 recorded
Chromium, Firefox and WebKit journeys. In the Firefox capture, 25 native
paragraph replacements increased the retained history before compaction took
the live checkpoint from 11,647 to 8,257 bytes. The demo shows the original
room still active after a refusal, the smaller room after an accepted switch,
and the offline draft intact in the retired branch. It also checks that new
edits in the smaller room can be undone. Recordings and screenshots are under
`artifacts/retained-guarded-compaction-verified-20261107/`.

Reproduce after building the audit runtime:

```powershell
node artifacts/retained-compaction-diagnostic-20261106.mjs cursor-overlay-build-20261106 retained-compaction-diagnostic-20261106 128,1024
```

The result is `artifacts/retained-compaction-diagnostic-20261106.json`.

## Cold SQLite archive storage

The Node 24 SQLite reference stores a gzip copy of an archived checkpoint when
the update is at least 1 KiB and compression saves bytes. This applies to
frozen sources, destinations, updated retired branches, and exact saved drafts.
Live rooms and original cross-format edit batches use raw storage by default.
The reader accepts existing
raw rows and bounds decompression by the original manifest length and the
checkpoint size limit.
The handoff verifies the same original checkpoint digest after decoding.

A local probe replaced the first paragraph repeatedly, then restored its
original text before compaction. It inspected SQLite BLOB lengths and reopened
the archive, comparing the recovered checkpoint bytes with the original.

| Replacements | Raw source | Stored source | Raw destination | Stored destination |
| ---: | ---: | ---: | ---: | ---: |
| 128 | 53,087 B | 8,035 B | 3,923 B | 878 B |
| 512 | 204,546 B | 29,184 B | 3,919 B | 880 B |

These are checkpoint payload sizes. SQLite pages, indexes, and WAL files use
additional space. New and older raw rows can coexist. Upgrade all processes
sharing the reference database before enabling archive writes from the updated
repository. Older versions cannot open compressed rows. Hosts still need
retention and backup policies for recovery archives.

Verification covered 120 focused source tests, 16 compiled Node handoff
checks, and 36 recorded Chromium, Firefox, and WebKit handoff journeys.
The browser review included the smaller live room, the read-only recovery
copy, and cross-format rollback preserving the edits from both rooms.

### Measuring room storage

The SQLite reference's `readStorageUsage(roomKey)` returns the saved revision
and the stored bytes for the live checkpoint, recovery archives (including
retired branches), exact offline drafts, and original cross-format edit batches.
A single SQL statement measures the BLOB lengths without restoring or
decompressing checkpoints. A missing live room returns no report. The
loopback demo scopes the read to its existing session.

Open **Room storage** in the handoff demo and select **Check stored bytes**.
In the Firefox compaction and recovery run, the saved live checkpoint used
8,367 bytes. One recovery archive and one saved draft used another 10,592 bytes,
for 18,959 stored payload bytes. This separates the live compaction result from
the storage kept for recovery. The report excludes SQLite file overhead and
does not apply a retention policy.

### Limiting recovery writes per room

Set `maxRecoveryBytesPerRoom` in the SQLite repository options to cap the
combined stored payload size of a room's handoff checkpoints, retired branches,
saved drafts and original cross-format batches. Use the same limit on every
process that writes recovery records to the database. The option accepts a
non-negative byte count and is off by default.

The repository checks the projected size inside the write transaction. A change
that would exceed the limit returns `recovery-capacity` and rolls back the whole
operation, including any attempted live-room switch. Existing data and exact
saved replays remain readable. If an administrator already froze the room, the
freeze remains in effect. The host can retry with available capacity or abort
the freeze. For a refused offline save, the host should keep the unsent draft
available until it can be stored.

The limit counts stored BLOB payloads. Live checkpoints, SQLite file and WAL
overhead, and deletion or archival policies remain separate host concerns.

148 focused checks passed, including competing saves from two SQLite
connections at the exact limit. Three recorded Chromium, Firefox and WebKit
journeys verified a refused offline save and its later retry. The Firefox
captures show the draft in the offline editor before the retry and in the
retired archive afterward, with the active document intact.

### Compressing archived offline operations

Set `compressRecoveryBatches: true` on the SQLite writer to compress original
cross-format edit batches when it saves space. The database records the original
byte length and decompresses within that bound. Exact recovery and retry checks
still use the original bytes and SHA-256. Storage reporting and the per-room
recovery cap count the compressed BLOB.

Opening an existing database adds a nullable metadata column. Old raw rows
stay readable alongside compressed rows. Updated readers can read either kind
even with the write option off. Upgrade all readers before enabling compressed
writes, because older binaries expect raw BLOBs.

152 focused source checks passed, including a previous-schema reopen, mixed
raw and compressed rows, exact retry, and a rejected decompression bound.
In three recorded Chromium, Firefox and WebKit journeys, a 7,718-byte update
with repeated text used 702–703 stored bytes. The archive returned all original
bytes and the active room kept its original content. The Chromium capture
was visually checked. Compression ratios depend on the update contents.

### Smaller private identities

Retained node, text and placement identities use a base-36 representation
of the complete controller UUID and a base-36 counter. Previously stored IDs,
room gate IDs, application node IDs and wire format versions keep their
existing meanings. Fresh migration candidates use the same allocator.

The compiled Node comparison used the same Yjs client ID, controller UUID
and document fixture in both builds. It measured the canonical V1 update
without archive compression.

| Workload | Previous | Compact |
| --- | ---: | ---: |
| Fresh document with 240 paragraphs | 426,112 B | 361,948 B |
| Growth from 128 moves in a six-paragraph document | 63,800 B | 51,832 B |

Both builds kept the same number of private identities and the same portable
document. Mixed-version pairs started from each build, moved a paragraph while
the other author typed offline, exchanged updates, independently undid and
redid the edits, and reopened the resulting checkpoint in the other build.
The comparison passed in ESM and CommonJS. All 390 focused source tests and
nine recorded Chromium, Firefox and WebKit handoff journeys passed. The
declaration snapshot changes reflect two private adapter fields.
These measurements concern structural metadata. Per-keystroke text provenance
and the need for a long-session compaction policy remain.

### Fixed-width controller IDs

New private IDs use 25 base-36 digits for the full 128-bit controller UUID
followed by its base-36 counter. Leading zeros keep the boundary fixed.
Existing IDs, including those beginning with `i-`, stay unchanged.

The December 12 comparison used `a491d489` and the same source with
`retained-nodes.ts` Git blob `9796931546503d5104ef9b6ae4cecf92ad0509bc`.
Both created 5,000 StarterKit paragraphs numbered from `Paragraph 0` through
`Paragraph 4999`, with Yjs client 873142 and controller UUID
`e106afef-2004-49fe-bb3d-5292c0c00b23` held fixed in the local fixture.

| Seed measure | Previous | Fixed width |
| --- | ---: | ---: |
| Yjs V1 bytes | 6,184,425 | 5,899,425 |
| Node gzip bytes | 508,420 | 509,082 |
| Yjs records | 100,009 | 100,009 |

This saves 285,000 uncompressed bytes. Gzip size rose slightly and the
paired seed-application timings overlapped. The room-opening gap remains.
With each build acting as the initial writer, the two readers split opposite
ends offline, exchanged changes, undid and redid both splits independently,
then reopened the combined state and compared document JSON. A mixed pair
also opened the new seed and synchronized a split, undo and redo in
Chromium, Firefox and WebKit.

### Avoiding repeated checks when opening a room

The first pass already checks every node for deletion. When it finds none,
the rooted traversal reads each child record when visiting it, saving a
second lookup per active edge. Recovery still checks children before
skipping displaced references. A seed token identical to a validated child
ID shares that validation. Distinct move tokens still require their own check.

On one saved 5,000-paragraph room, Node 24.24.0 median model construction
went from 131.8 ms at `2401f772` to 127.1 ms across ten alternating pairs
after two warm-up pairs. Each run checked every paragraph, the state vector
and a subsequent edit. Yjs update application alone took about 153 ms in
both builds. The timings overlap and exclude mounting the editor. The
browser opening gap remains open.

### Text size cache and the remaining opening cost

Text now supplies its UTF-16 length directly. Parent nodes still cache
subtree sizes. In four fresh Node 24.24.0 processes with exposed GC,
we built 100,000 CoreSchema paragraphs numbered from `Paragraph 0`
and measured heap growth from just before the first root size read to
just after it, collecting twice at each boundary. Both runs at `34344560`
added 8.49 MB and both with the text shortcut added 4.29 MB. This measures
the additional cache allocation only. All four root sizes were 1,688,892.

The same saved-room replay in Chromium 151.0.7922.34 still took a median
353.8 ms to apply the seed and open a mounted Fountain editor versus
57.1 ms for Tiptap (four mounted trials each, two per edit position).
Applying the seed alone took 193.1 ms versus 20.8 ms. The browser bundle
SHA-256 was `6d7d161f525955f526b53c7b7534b066e139565af7951a7f0ac9b7c79240e81e`.
The memory result does not establish a faster collaboration startup.

### Room-scoped initial identities

A newly authored retained room has a single initial tree. The original room-scoped IDs
started with `s`, the initial Yjs writer ID in base 36, and a hyphen, followed
by a base-36 counter. For example, writer 873142 starts at `sippy-0`.
These keys are scoped to a room. The UUID room gate still separates rooms,
including rooms created with the same Yjs client ID. Both migration paths
use the same scheme for their fresh destination. Subsequent user edits
retain independent UUID-based counters, even for the original writer.
Existing rooms need no conversion.

With the same fixture and writer as the fixed-width comparison above,
the initial snapshot changed as follows relative to `ae9df290`.

| Measure | UUID-based seed | Room-scoped seed |
| --- | ---: | ---: |
| Yjs V1 bytes | 5,899,425 | 4,094,425 |
| Node gzip bytes | 509,082 | 491,909 |
| Yjs records | 100,009 | 100,009 |

The writer ID length affects the exact savings. A mixed pair exchanged
offline splits, undid and redid each author's split, then reopened with
both readers, with each build taking a turn as initial writer. Chromium,
Firefox and WebKit also synchronized a split and its undo and redo from
the shorter snapshot with the previous reader.

For the isolated `Y.applyUpdate` step, Chromium 151.0.7922.34 measured
152 ms versus 147 ms median across 12 alternating pairs after two warm-up
pairs. Each trial used a fresh Y.Doc with the bytes already in memory.
The samples overlap substantially. The measurable benefit is a smaller
snapshot. The work of integrating 100,009 records remains.

### Compact writer prefixes for new rooms

The seed allocator uses six characters for a 32-bit writer whenever the
original prefix would be longer. The high two bits choose A through D.
Five base64url digits encode the remaining 30 bits. The counter still uses
base 36. The uppercase first character distinguishes the new IDs from both
the original seed prefix and later lowercase UUID-based edit identities.
Short prefixes and wider host IDs keep the earlier representation.

The local comparison used the same two writer numbers as the matched
5,000-paragraph replay. It seeded fresh rooms with both the previous
`f55b9d9e` library and the new allocator. All four seeds had 90,010 records.

| Writer | Previous V1 bytes | Compact V1 bytes | Previous gzip | Compact gzip |
| --- | ---: | ---: | ---: | ---: |
| 2063923623 | 3,813,348 | 3,683,348 | 401,019 | 399,110 |
| 4287555668 | 3,878,348 | 3,683,348 | 403,583 | 399,130 |

In each direction, the two versions split opposite ends offline, exchanged
updates, undid and redid both splits and reopened the result with both
readers. The test compared document JSON and Yjs state vectors. Chromium,
Firefox and WebKit also opened the second compact seed and synchronized
typing, undo and redo between two mounted editors.

In Chromium 151.0.7922.34, applying the second writer's seed to an empty
Y.Doc took a median 133.15 ms with the earlier prefix and 135.05 ms with
the compact prefix over 12 alternating samples each after two warmups.
The smaller payload has no demonstrated decoding speed advantage.

### One placement token for the initial tree

A seed contains each node exactly once. The initial references share the
same token, registered once in the identity pool. Earlier writers used
the first node's ID. New writers use the single character `s`. The placement
register and the reference both still identify the individual node. Moves
allocate fresh tokens. Later allocations check both node and token pools
because a seed sibling's ID may no longer have its own token record.
The transaction capacity check still counts physical child slots. Existing
rooms need no rewrite, and readers continue to accept individual tokens.

Compared with `cb7aad2e` on the fixed writer fixture above, this removes
9,999 Yjs records without sharing text leaf IDs or style definitions.
Those IDs distinguish adjacent text when paragraphs join.

| Measure | Individual tokens | Shared initial token |
| --- | ---: | ---: |
| Yjs records | 100,009 | 90,010 |
| Yjs V1 bytes | 4,094,425 | 3,653,348 |
| Node gzip bytes | 491,909 | 398,164 |

Chromium 151.0.7922.34 measured median seed application of 101.9 and
95.8 ms respectively over 12 alternating pairs after two warm-ups.
The samples overlap. Fresh writers in the mounted comparison used varying
Yjs client IDs, so those snapshots differed in byte size from the fixed
fixture. Across four mounted trials per editor, the median time from
starting Yjs application through mounting was 237.4 ms for FountainJS
and 58.1 ms for Tiptap 2.27.3. This measures local opening and excludes
network transport and paint. The results do not isolate a causal change
in total opening time compared with earlier runs.

The replay used `cb7aad2e` with Git blobs `c67314755a2a8a136cf5d16ff3d56e1674ff8416`
for `retained-nodes.ts` and `378fedc2e901db9edd0f094b6b738b44a4927db7`
for `retained-document.ts`. Browser bundle SHA-256
`26a535921d90208ec7a9b970e1b8ce729c47807fbb75321333b03e42a8e3e3d6`.
All 20 receivers matched document JSON and Yjs state vectors. Mixed-version
offline splits, undo, redo and reopening passed in both writer orders.
Chromium, Firefox and WebKit also synchronized a split, undo and redo
with the previous reader. Recovery tests remove two placement registers
at different depths, then move one node independently after recovery.

### Short initial placement token

The fixed 5,000-paragraph fixture contains 10,000 nodes. Each placement
and its child reference repeat the token. Replacing `sippy-0` with `s`
saves six bytes at each of those 20,000 locations and in the identity
pool. It leaves the writer-specific node, stream and leaf IDs intact.

| Measure | Previous writer on b4e10577 | Short token |
| --- | ---: | ---: |
| Raw V1 snapshot | 3,653,348 B | 3,533,342 B |
| Node gzip | 398,164 B | 398,962 B |
| Yjs records | 90,010 | 90,010 |
| Median Chromium apply | 103.2 ms | 99.5 ms |

The smaller raw snapshot costs slightly more under gzip on this fixture.
Chromium 151.0.7922.34 applied both snapshots to fresh documents in 12
alternating pairs after two warm-up pairs. The samples overlap. This
does not establish faster mounted opening.

Each build took a turn seeding the room. The two clients split opposite
ends offline, exchanged updates, undid and redid both authors' edits,
and reopened the saved result with both readers. Their document JSON
and state vectors agreed after synchronization.

### Why styled insertions keep their explicit marks

An experiment removed the explicit mark fields from new insertions and kept
only the insertion marker's reference to the original style. The previous 332
focused tests passed. A differential matrix of 2,160 pairs of offline insert
and format operations then found 270 cases where the projected styles differed.
For example, removing bold from the first character could also strip bold from
an offline insertion immediately after it. The existing explicit mark shields
that insertion in both delivery orders. The regression test fails on the
smaller encoding and passes on the retained encoding.

The retained encoding passed 334 focused source checks and six recorded
Chromium, Firefox and WebKit workflows covering offline bold, native
replacement and deletion, and author-local undo. The Chromium merge was
visually checked.

The trial used 47,567 V1 bytes instead of 85,374 for 512 insertions that
alternated between plain text and a long link style. It saved no bytes for
plain typing and 138 bytes for 1,024 insertions in a single link style. This
records a rejected optimization. The existing live wire is still in use.

Another probe kept the existing marks and compared gzip level 1 on the same
V1 state and on a Yjs V2 transcode. The 512-insertion samples used 9,082 versus
1,919 stored bytes for plain text, 12,091 versus 2,511 for alternating bold,
and 12,767 versus 2,891 for alternating links. Each sample converted back to
the exact original V1 bytes. These are controlled storage measurements. A
production codec would still need bounded decoding and exact-byte verification
before it could preserve the current checkpoint contract.

### Keeping placements for unchanged siblings

Wrapping one paragraph in a 129-paragraph document used to allocate new
placement records for all 128 untouched siblings. The ordering pass now
compares children that will remain under the same parent. The fixed-input
quote test left all 128 existing placements intact. Its uncompressed Yjs V1
update fell from 26,956 bytes to 861 bytes. After 16 wrap and unwrap actions,
checkpoint growth fell from 219,983 bytes to 8,591 bytes. Four regression cases
check the same placement invariant for quote, bullet, numbered, and task lists.

### Optional compression for live checkpoints

The SQLite reference can store live checkpoints with the same bounded gzip
codec. Enable it with
`new SQLiteRetainedRoomRepository(path, Date.now, { compressLiveCheckpoints: true })`.
It attempts compression for checkpoints of at least 4 KiB and keeps the raw
bytes if compression gives no saving. Updated readers accept both forms and
restore the canonical update before the authority validates or serves it.
Upgrade every reader before enabling compressed writes on a shared database.

Hosts can also opt into `compressLiveCheckpoints: 'brotli'`. The SQLite row
identifies this storage encoding and bounds decompression by the original
checkpoint length. Updated readers can open raw, gzip, and Brotli rows in
any configuration. The existing `true` option continues to write gzip.
Upgrade all readers before writing Brotli rows.

In a controlled single-paragraph typing probe, Brotli quality 4 reduced the
stored bytes further than gzip level 1. The original checkpoint bytes matched
after decoding. Timings are median compression time only, from 11 runs.

| Edits | Raw | Gzip | Brotli, including header | Gzip / Brotli |
| ---: | ---: | ---: | ---: | ---: |
| 128 | 11,601 B | 2,599 B | 2,081 B | 0.30 / 0.64 ms |
| 512 | 46,908 B | 9,082 B | 7,404 B | 0.35 / 0.61 ms |
| 2,048 | 189,756 B | 34,582 B | 28,826 B | 0.91 / 2.16 ms |

This trades synchronous compression time for disk space. The canonical
checkpoint limit and collaboration wire format are independent of this option.

The 182 focused tests include exact reopen across all three encodings and
refusal of undersized and oversized Brotli payloads. Six recorded Chromium,
Firefox and WebKit journeys cover durable save retries and compaction with
Brotli enabled. The Firefox storage panel was visually checked after the
handoff. It showed 1,422 stored bytes for a 7,346-byte live checkpoint and
the offline draft in the separate retired branch.

The loopback handoff demo enables compression and shows both the canonical
checkpoint size and the stored size. Compaction thresholds still compare
canonical bytes. The Firefox workflow reported 7,340 canonical bytes and
1,658 stored live bytes after switching rooms. A Node probe saved the same
typed checkpoints through two SQLite authorities and verified that their
reopened update bytes and document models matched.

| Single-character edits | Raw live checkpoint | Stored compressed |
| ---: | ---: | ---: |
| 128 | 8,716 B | 2,874 B |
| 256 | 15,756 B | 4,943 B |
| 512 | 30,235 B | 9,112 B |

This measures the stored checkpoint payload. Shared Yjs history still grows
and keeps the same wire format. Compression adds synchronous codec work to
checkpoint reads and writes. The probe does not establish a large-room latency
budget or total database disk savings.

The source checks cover 156 cases, including exact reads across independent
connections and a return to raw storage on the next write. The 36 recorded
Chromium, Firefox and WebKit journeys cover retained and cross-format
migration, rollback, and offline draft recovery with compression enabled.

### Seed metadata for formatted text

Fresh rooms keep nonempty text attributes and marks in the character runs.
An empty text field still needs metadata on its node. Clearing the last
character writes that metadata during reconciliation. Older rooms with
both copies remain readable. The explicit character formatting that
protects concurrent insertions stays in place.

With Yjs client ID 123456789, a StarterKit document of 5,000 left-aligned
paragraphs, each containing a single strong run with the text `Paragraph N`
(zero-based) and attribute `source: "author"`, measured as follows.

| Fresh V1 update | Yjs records | Bytes |
| --- | ---: | ---: |
| Before on `188e55b3` | 140,010 | 6,214,920 |
| Sparse field metadata | 130,010 | 5,779,776 |

The savings depend on the first run in each field. The unformatted
5,000-paragraph fixture already had no such copies and remains unchanged.
This is a storage measurement only.

In local Chromium, Firefox and WebKit, a new writer and the previous
reader agreed after keyboard deletion of the full formatted run, undo
and redo. In Node, both writer orders passed concurrent move and typing,
undo, redo, split, checkpoint reopening and continued editing.

### Why paragraph alignment stays explicit in fresh rooms

Removing the default alignment register from every paragraph would save
5,000 records in the plain fixture. A mixed-client replay exposed a lost
update. With the registers absent, writer 101 centered paragraph one and
writer 202 aligned paragraph two to the right offline. The older writer
also wrote its inferred left alignment to paragraph one. Both clients then
showed left and right. The control with explicit registers kept center and
right. Fresh seeds therefore retain their paragraph alignment.

For rooms already missing a schema default, reconciliation now compares
an absent attribute with the prior model at the retained node's identity.
An unchanged inferred value generates no write. The regression checks
both delivery orders, author-local undo and redo, and explicitly returning
a centered paragraph to left alignment. Chromium, Firefox and WebKit also
verified both editors' computed alignment after sync, undo and redo.
Older clients can still backfill missing defaults when they write.

### Compact text leaves in an isolated format

A [separate writer and reader experiment](../artifacts/remote-typing-comparison-20261118/replay/compact-leaf/README.md)
reduced fresh 5,000-paragraph rooms from 90,010 to 80,010 Yjs items.
Median opening through mount measured 238.9 ms for the control and
229.4 ms for the experiment. The sample ranges overlap. The two formats
reject one another, so existing rooms retain their original representation.

### Stable paragraph IDs with separate move history

A private prototype in [the format comparison](../scripts/compare-yjs-formats.mjs)
keeps one Y.Text per seeded paragraph, addressed by stable ID. A single
Y.Array insertion records initial order. Moves append a pair of IDs naming
the paragraph and its new following sibling, or null for the end. Replaying
the moves in shared order leaves the actual text in place. Author undo
operates on the move and text histories separately.

Run `pnpm build` followed by `node scripts/compare-yjs-formats.mjs --sparse`.
The script uses synthetic data and never connects to a provider. With
FountainJS library `58945482`, Yjs 13.6.32 and Chromium 151.0.7922.34,
ten alternating measured pairs after two warm-ups gave these medians for
5,000 plain paragraphs. Each column has its own median. The prototype
opened faster in all ten pairs. The timer excludes fetching bytes, layout,
paint and the editing checks.

| Adapter | V1 bytes | Items | Apply | Model | Mount | Through mount |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Default retained | 3,618,345 | 90,010 | 161.65 ms | 79.65 ms | 36.05 ms | 281.55 ms |
| Plain paragraph experiment | 255,435 | 10,001 | 23.50 ms | 30.75 ms | 35.20 ms | 91.45 ms |

[Raw samples and snapshot hashes](../artifacts/remote-typing-comparison-20261118/replay/sparse-paragraphs.json).
Each page checked all paragraphs before and after editing the last one.
In the first pair an offline peer moved that paragraph to the beginning.
After exchange the mounted DOM showed the edited paragraph at the top.
Each author's undo and redo preserved the other's work. Both editors
agreed after each exchange and a fresh replica reopened the final document.
A separate Node check exercised both delivery orders on four paragraphs.

The measured revision (`cc5d629e`) handled one initial writer, plain text
steps and single top-level moves in a fixed set of paragraphs. It rebuilds the
projection on remote updates and replays the whole move log. It cannot
replace the retained adapter. Rich formatting, insertion and deletion of
blocks, split and join semantics, relative anchors, long histories and
protocol migration remain unresolved. Existing rooms and published
entry points are unchanged. This comparison does not measure Tiptap.

### Paragraph insertion and deletion in the private experiment

The [experimental adapter](../scripts/sparse-paragraph-experiment.mjs) now
stores newly inserted paragraphs and their positions in a single transaction.
Undo hides an insertion while retaining the text that another author may
have edited offline. Each deletion has its own record, so undoing one
author's deletion leaves a concurrent deletion in effect. Positions resolve
against hidden paragraphs too. An append records its position explicitly
so it follows previous moves to the end during replay.

When separate deletions remove every visible paragraph, each editor projects
one empty paragraph locally. The first edit creates a new shared paragraph.
A reader opening that empty state creates no shared blocks.

After building, run `node scripts/check-sparse-paragraphs.mjs` for both
delivery orders, including independent deletions of the last visible blocks,
concurrent insertions at one position, typing into a deleted paragraph,
reordering and author undo. The checks reopen a fresh replica at every sync.
The Chromium `--sparse` diagnostic also edits a newly inserted paragraph
from a disconnected peer, deletes it, undoes the deletion and insertion,
then redoes the insertion and compares the reopened document.

These whole-paragraph transactions use a single initial writer. Hidden streams and move records still consume space.
The adapter remains outside all published entry points.

### Splitting and joining plain paragraphs

Enter adds a boundary inside the existing Y.Text stream. Backspace links
adjacent fragments without copying their text. A peer editing either side
therefore continues to address the original characters. If a peer undoes an
earlier split, the reader locates the surviving marker's nearest preceding
fragment in the same stream. The first prototype lost the trailing fragment
from view in this case. The reader now also rejects an unplaced fragment.

After building the library, run the following from the repository root.

- `node scripts/check-sparse-paragraphs.mjs` checks both delivery orders,
  simultaneous splits, repeated blank lines, joining separate streams,
  undo of a preceding split, offline typing and reopening after each sync.
- `node scripts/check-sparse-keys.mjs` uses two mounted editors. Chromium
  151.0.7922.34, Firefox 153.0 and WebKit 26.5 passed the nested Enter and
  Backspace scenario with concurrent typing and author undo and redo.
- `node scripts/compare-yjs-formats.mjs --sparse` measured 81.5 ms for the
  prototype and 245.1 ms for the default adapter through mount in the same
  5,000-paragraph Chromium workload above, with library build `58945482`.
  The opening sample uses a fresh seed without split history.

At this stage the experiment handled plain paragraphs only. Arbitrary combinations
of moves, split history and deletion, rich formatting, selection mapping,
long-session performance and migration remain unqualified. These timings
do not describe the published package's default behavior.

### Inline formatting in the private prototype

The prototype now uses independent Y.Text formatting keys per mark type.
A stored rank preserves authored nesting, with name order resolving concurrent
ties. When the last character is deleted, a separate entry keeps formatting
for the empty caret. The reader uses the Yjs 13.6.32 internal formatting
hint to skip delta decoding on plain streams. It reads the delta when the
hint is unavailable.

The Node checks cover overlapping bold and italic, a link across edits,
underline in an inserted paragraph, mark removal, typing before and after
synchronization, empty caret formatting, split and join, undo, redo and
reopening in both exchange orders. The two-editor keyboard check verifies
overlapping bold and italic in the DOM after sync and author undo and redo
on Chromium 151.0.7922.34, Firefox 153.0 and WebKit 26.5.

Run `node scripts/compare-yjs-formats.mjs --sparse --formatted` after building
the library. Every one of 5,000 paragraphs contains one bold run. The probe
checks every paragraph's text and bold formatting in the model and rendered
DOM before and after the last-paragraph edit. With library build `58945482`
and Chromium 151.0.7922.34, ten measured pairs after two warm-ups gave
these medians. The timer ends at view construction and excludes transport,
layout and paint.

| Adapter | V1 bytes | Items | Apply | Model | Mount | Through mount |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Default retained | 5,124,437 | 120,010 | 173.45 ms | 116.55 ms | 38.85 ms | 334.45 ms |
| Paragraph experiment | 589,101 | 20,001 | 33.30 ms | 38.05 ms | 37.30 ms | 112.75 ms |

[Measured samples](../artifacts/remote-typing-comparison-20261118/replay/sparse-formatted.json).
The formatted fixture has uniform styling. Results do not establish speed
for heavily fragmented text or long histories. The prototype still lacks
general nested blocks, repeated marks of the same type, arbitrary multi-step
transactions, full concurrent formatting guarantees and migration support.
It remains isolated from deployed documents.

### Replace All in isolated rooms

The prototype handles the descending, non-overlapping text ranges emitted by
`replaceAllText` inside text paragraphs. It resolves the fragments before
writing, then applies all replacements in one Yjs transaction. This does
not cover arbitrary batches or replacements across paragraph boundaries.

Against core build `58945482`, `scripts/check-sparse-paragraphs.mjs` counted
one update for three matches, including a match across marked fragments.
Deletion, undo and reopening agreed in both delivery orders.
`scripts/check-sparse-keys.mjs` exercised two mounted editors in Chromium
151, Firefox 153 and WebKit 26.5. Replacing text in two paragraphs retained
overlapping bold and italic styling and a peer's concurrent typing through
undo and redo. The published collaboration format remains unchanged.

### Following the local selection during remote edits

Before the repair, typing a hyphen after a peer inserted `deep ` yielded
`dee-p wooters!` instead of `deep woo-ters!`. The prototype now captures
Yjs relative positions before incoming transactions and resolves them
against the updated paragraph order and formatting runs. It uses the
view's selection direction when the model stores ordered endpoints.

With core `58945482`, Chromium 151, Firefox 153 and WebKit 26.5 preserved
the typing position and extended a backward selection from its original
end with Shift+Left after another insertion. The disconnected replica
checks cover moves, prefix insertion, split and undo in both delivery
orders, including two moves whose combined visible text is unchanged.

If the selected stream disappears, the normal editor fallback applies.
These checks do not establish structural selection or remote presence support.

### Identical paragraph moves

The direct swap uncovered a shared core defect. Value equality previously
discarded the move before either adapter saw it. Explicit validated moves
now preserve identity changes even when the JSON is unchanged. Ordinary
equal replacements still use the existing no-op rule.

The retained adapter regression in `tests/yjs-retained-adapter.test.ts`
covers typing before and after sync, both exchange orders and the mover's
undo and redo. Run `node scripts/check-sparse-keys.mjs dist --retained-move`
after building to check the public adapter in Chromium, Firefox and WebKit.
The receiving editor has focus before the move and through delivery.
The regression also verifies that an explicit switch back to the moving
editor places the next typed character at its requested selection.
The isolated adapter checks also cover a direct swap with concurrent typing.

### Reading repeated paragraph and text metadata

The retained reader can account for every physical key on simple records
using the already checked children array, the node type and either the
last validated scalar attribute or a freshly validated text layout.
Other shapes still use the general reader. This changes no writer,
alignment default, room format or migration policy.

In Chromium 151, two isolated runs on a decoded 5,000-paragraph room gave
median tree projection times of 6.25 → 4.65 ms and 4.65 → 3.75 ms
(30 alternating pairs after six warmups each, identical projected JSON).
The [fresh-page comparison](../artifacts/remote-typing-comparison-20261118/replay/record-reader.json)
used the same 3,618,345-byte V1 snapshot for both builds. Median editor
creation after decoding was 84.95 → 75.10 ms. The unchanged Yjs update
stage itself varied from 229.0 to 217.2 ms between groups, so the total
difference cannot be attributed to the reader. Each sample verified every
paragraph and mounted a view to edit the last one outside the timed region.
This is not a new matched Tiptap result.

### Headings and paragraph formatting in the private experiment

The synthetic adapter uses separate keys per block for heading level,
alignment and reading direction. The alignment key includes explicit left
alignment. Default paragraphs need no new records. No existing room reader
or writer uses this layout.

The two-replica check exercises concurrent heading conversion and centering,
a move concurrent with right-to-left direction, a split into a paragraph,
and a multi-block alignment change with undo. Both exchange orders check
reopening. Chromium, Firefox and WebKit also checked the actual heading tag
and computed alignment after peer typing and the heading author's undo/redo.

Run `node scripts/compare-yjs-formats.mjs dist --sparse --chapters` after
building. The [Chromium samples](../artifacts/remote-typing-comparison-20261118/replay/sparse-chapters.json)
use core build `76bd03a3` with 5,000 synthetic blocks, 50 centered level-two
headings and 500 bold runs including the headings. Each column is a separate
median over ten alternating pairs after two warmups. The timed region starts
after fetching V1 bytes and ends at view construction.

| Format | V1 bytes | Yjs items | Apply | Create editor | Mount | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Retained | 3,770,941 | 93,060 | 190.75 ms | 113.60 ms | 51.05 ms | 354.20 ms |
| Experiment | 292,507 | 11,101 | 31.30 ms | 51.40 ms | 43.05 ms | 122.95 ms |

This compares FountainJS adapters only. The experiment still lacks general nested
content, migration and general transaction support. These numbers cannot be
substituted for the public editor's matched comparison with Tiptap.

### Block quotes in the private experiment

A plain top-level block quote groups adjacent paragraph or heading identities
under one shared wrapper ID. Applying or lifting a quote leaves their text
streams intact. The adapter maps nested editor paths to those identities and
restores a peer's caret in the new structure. When StarterKit adds a final
editable paragraph after a quote, undo keeps that paragraph's stream so a
peer's typing survives.

Against core build `76bd03a3`, the offline replica test checks both exchange
orders and reopening after each sync. It moves a two-paragraph quote while a
peer types, exercises split and join inside it, and checks lifting, formatting,
Replace All, alignment and undo/redo. Chromium, Firefox and WebKit checked
the rendered blockquote around a marked passage, typing from the other
editor and undo/redo of the wrapper.

The initial quote check covers one level of unadorned quotes. The following
experiment supersedes its private wrapper representation.

### Lists and nested containers in the private experiment

Each text block records its chain of containers. Consecutive blocks share
their common ancestors. A separate checkbox value follows a task through
indentation without a structural change overwriting a peer's check. These
experimental snapshots are disposable and incompatible with the earlier
quote-only experiment. Public rooms are unchanged.

Using core build `76bd03a3`, the two-replica checks covered conversion
between bullets, numbering and tasks, indent and outdent concurrent with a
checkbox update, splitting a checked task and joining adjacent items during
peer typing. Both delivery orders and fresh replicas preserved an ordered
list starting at seven inside a quote with a nested checked task.

The mounted Chromium, Firefox and WebKit check clicked the checkbox in one
editor while typing in the other. Enter created an unchecked sibling,
Backspace joined it, and undo and redo kept the checked state. Pressing
Enter twice at the end let the author continue outside the list.

This covers selected list operations. Concurrent structural rewrites,
complex list styles, tables and migration remain outside the verified
behavior.

### Table editing in the private experiment

The prototype follows the original paragraph objects through table commands
so identical empty cells remain distinct. It reuses unchanged row and table
identities and groups cells by row when concurrent insertions share a flat
position. Without that grouping, adding columns at opposite ends could split
one table into several tables or rows.

On library build `76bd03a3`, `check-sparse-paragraphs.mjs` covers a header
row, row and column insertion and removal, a width change, table deletion
and restoration, and a four-cell merge with concurrent typing followed by
undo, redo and split. Both delivery orders check peer JSON and reopening.
A separate case checks opposite-end column additions with edits in the
new cells and independent undo and redo.

With the shipped editor stylesheet, `check-sparse-keys.mjs` clicked the
last body cell, typed as a peer inserted a column and row, and checked the
cell after author undo and redo. Chromium, Firefox and WebKit also verified
that adding columns at opposite ends produced three rows of five cells and
kept the typed value in the fourth column of the last row.

These checks cover top-level tables. The experiment is isolated from production rooms.

### Concurrent row and column insertion

When two disconnected authors insert a row and a column respectively,
neither author creates the intersection. The private adapter now associates
unmerged cells with a column identity. It reconstructs a missing intersection
using the row identity and the full row's column order. Both authors edit
the same named Y.Text at that coordinate, even when their first keystrokes
occur before they exchange updates.

The two delivery orders in `check-sparse-paragraphs.mjs` preserve both
keystrokes, author-local undo, restoring the row and column, and inserting
a column immediately before the intersection. A freshly reopened third
editor types there and undoes its edit while both original edits survive.
The mounted Chromium, Firefox and WebKit check uses the same public core
build as above and grows a 3 × 5 table to 4 × 6. Both views retain the
typed text through undo and redo of the row and one author's character.

This inference is limited to unmerged rectangular tables with a full
reference row. Competing spans, arbitrary cell replacement, retention of
unused intersection streams and production migration remain unqualified.

### Offline document transfer

Run `node scripts/check-sparse-migration.mjs dist` against a local build.
The script creates a synthetic retained room, edits it, restores a serialized
snapshot and seeds an isolated experimental room from the editor JSON. It
checks full model equality on reopen, including root metadata, stable node IDs,
a centered heading, bold text, a link in a quote, a list and a table. Two
replicas edit separate paragraphs and one author undoes and redoes their edit.
The merged model returns to a fresh retained room and survives another edit,
undo, redo and reopen. The original snapshot remains byte-identical. Block
direction scopes, horizontal rules and directional phrases containing marked
text transfer. A hard break nested inside a directional phrase is rejected.

Block images retain their source references, dimensions, alignment, alt text,
IDs and plain or formatted text captions. The two authors change independent
image fields, undo one edit, and recover a disconnected caption edit when
undoing deletion of the figure. The browser check in
`scripts/check-sparse-keys.mjs` loads a local PNG in both views, commits a
caption through the actual textarea, and checks that the peer's alt edit
survives caption undo and redo in Chromium, Firefox and WebKit.
Asset bytes remain external. Arbitrary caption nodes remain unqualified.

This verifies document content only. Each transfer starts a new room and
history. Existing undo stacks, relative anchors, auxiliary shared maps and
pending offline updates remain outside this check. Keep live rooms on the
retained adapter.

#### Editing document metadata

The private compact adapter supports `setNodeAttrs([], fields)` alone or
alongside a supported body edit. It keeps the original seed and stores
subsequent edits in a separate Yjs
map so earlier experimental readers reject snapshots with edits they cannot
read. Different top-level fields merge independently. A nested object is a
single value. Root fields are validated before the body write. The author’s
changes share one Yjs update and one undo item. Existing restrictions on
body operations still apply.

Run `node scripts/check-sparse-keys.mjs dist --metadata` and repeat with
`--sparse`. In Chromium, Firefox and WebKit one author changed the title
and inserted text together while a peer typed and changed the author field.
Undo and redo affected the title and its text together, preserving the peer’s
work. The migration check covers both metadata delivery orders, insertion
of a chapter with metadata, reopening, transfer back to retained storage
and rejection of a non-finite field before updating the destination.

### Concurrent first caption edits

Run `node scripts/check-sparse-keys.mjs dist --captions` for the public
retained adapter and append `--sparse` for the experiment. Two disconnected
authors edit the same initial caption through the image view, click away,
sync, undo one edit and redo it. Before the view preserved block lineage,
the retained adapter produced two figures in Chromium. Both updated adapters
keep a single figure in Chromium, Firefox and WebKit. Each author's text
survives as an independent inline run. Undo removes only that author's run.
The runs render adjacent to each other, so authors may still need to
reconcile the wording. There is no automatic conflict resolution for prose.

### Three-way room opening on FountainJS 2bf58b6e

Two Chromium 151.0.7922.34 runs used the same plain 5,000 paragraphs,
Yjs 13.6.32, V1 updates and full DOM mounting in fresh pages. Each engine
wrote its own room. The clock starts with a new Y.Doc after fetching the
bytes and stops when the editor has mounted. The runner compares all model
and DOM paragraphs before and after editing the last character. The edits,
network, script loading and first paint are outside the timer.

| Adapter | Update bytes | Yjs records | Apply (ms) | Create and mount (ms) | Total (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| FountainJS retained | 3,618,345 | 90,010 | 154.30 | 102.90 | 258.50 |
| FountainJS private experiment | 255,435 | 10,001 | 23.90 | 64.15 | 88.15 |
| Tiptap 2.27.3 | 260,589 | 15,000 | 22.10 | 40.70 | 61.90 |

[Raw timings, bundle and update hashes](yjs-opening-2bf58b6e.json).
The order rotates over 12 rounds. Each column uses the median of the last
10 samples. Create and mount is total minus apply **per sample**. Individual
medians need not sum to the total. The extra movement and peer checks in
the report cover Fountain adapters only. A repeat with the same browser
bundle measured 256.80 ms retained, 89.55 ms experimental and 61.05 ms
Tiptap. [Repeat measurements](yjs-opening-2bf58b6e-repeat.json).

After building FountainJS, use a separate fixture directory with
`@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit` and
`@tiptap/extension-collaboration` at 2.27.3 and `yjs` at 13.6.32 installed
in its node_modules. From the FountainJS repository run

```sh
# Compare stock retained, the public trusted V1 loader and Tiptap
node scripts/compare-yjs-formats.mjs dist --trusted-v1 --tiptap=path/to/fixture

# Compare stock retained, the private experiment and Tiptap
node scripts/compare-yjs-formats.mjs dist --sparse --tiptap=path/to/fixture
```

The current adapter still spends most of this interval applying the Yjs
update. With the experimental representation, most of the remaining gap
is in creating and mounting the editor. This comparison covers one local
workload and gives no assurance of production compatibility for the experiment.

### Mounting plain paragraphs without temporary style maps

The shared view now writes model paths directly as data attributes. Plain
blocks with no owned margins skip the style maps and still remove stale
projection markers. Reused elements with owned margins retain the restoration
path. No collaboration records or saved document fields changed.

In two alternating Chromium comparisons against `5c0e91f4`, rendering
the same 5,000-paragraph model produced identical HTML. The median time
inside `renderDocument` fell from 23.05 to 13.55 ms and from 24.20 to
13.90 ms (20 measured renders per build after four warmups).

The [three-way run after the view change](yjs-opening-dom.json) used the
command above with Chromium 151.0.7922.34. Median mount time for the public
adapter was 21.95 ms, down from 35.40 and 34.50 ms in the earlier runs.
Total opening measured 233.70 ms retained, 71.55 ms experimental and 60.35 ms
Tiptap. Only the rendering work changed. Variation in Yjs decoding and
model creation also affects these totals.

### Inline images in the private adapter

The experiment stores a portable inline image as a single Y.Text embed.
Separate per-field changes follow its identity across text edits and splits.
A trailing empty caret retains its marks without inserting a character in
the manuscript. This stores image references, not copies of external files.

Run these checks against the same local build as the opening comparison.

- `node scripts/check-sparse-paragraphs.mjs dist` tests both synchronization
  orders and fresh readers. It covers typing while a peer inserts an image,
  concurrent alt and width changes, Backspace, a paragraph split during a
  peer edit, undo, redo and typing after an image at the end of a paragraph.
- `node scripts/check-sparse-migration.mjs dist` takes a linked inline image
  with a stable ID inside a quote through both adapters and back.
- `node scripts/check-sparse-keys.mjs dist --inline-images` mounts two editors
  in Chromium, Firefox and WebKit. Both decode the fixture PNG. The second
  author types, navigates back to the image and presses Backspace. The check
  verifies surrounding text and image presence through undo and redo.

The field overlay currently accepts changes to existing keys. Adding or
removing optional keys, arbitrary multi-node paste and collection of orphaned
field changes remain outside this experiment. Live rooms stay on the retained
adapter.

### Preserving peer positions around rich inline paste

The earlier view build `283a0642` reproduced a public adapter defect in
Chromium. One author copied a bold word and plain text between two Fountain
editors, pasting into the middle of `ABCD`. The other inserted `!` after
`C` before syncing. Both saw `!ABrich textCD` instead of `ABrich textC!D`.
Replacing the whole text run in the position map discarded both original
anchors. The command now maps only the actual inline insertion or selected
image replacement. The surrounding characters keep their identity.

After building the library, run `node scripts/check-sparse-keys.mjs dist --paste`
for the default adapter and append `--sparse` for the private experiment.
Both checks exercise independent undo and redo and verify the visible bold
range. Chromium and Firefox use native copy and paste. Windows Playwright
WebKit transfers the copy handler's DataTransfer to the paste handler
because its native clipboard dropped the payload. Native Safari remains
unverified. The replica check also pastes a marked fragment with an inline
image and repeated text, then reopens the result in both delivery orders.
This check covers a single paragraph of rich inline content. A paste that
splits the destination into multiple blocks takes a different path.

### Multi-block paste into an existing paragraph

On `867bf77d`, a Chromium user copying two paragraphs into the middle of
`ABCD` could lose a peer's concurrent insertion between C and D. The command
now records a split at the caret, with the right half following the pasted
blocks. The original text remains mapped on both sides. Retained room
tests exercise offsets 0, 2 and 4 in both delivery orders, including
independent undo, redo and a fresh reader from the saved update.

Use `node scripts/check-sparse-keys.mjs dist --block-paste` after building.
Append `--sparse` for the private adapter. Both checks verify two paragraphs,
a bold run and peer typing through undo and redo. Chromium and Firefox
use the native clipboard. Windows WebKit uses transferred events as above.
The private replica test also pastes a heading, quote and bold paragraph,
then checks that an edit inside the paste survives undo and redo of the
paste.

Use `node scripts/check-sparse-keys.mjs dist --empty-paste` for a blank
destination, again with optional `--sparse`. Both adapters retain the
original paragraph's text stream when the first pasted paragraph fills it.
The test permits either concurrent character order, then requires the
same result after each author's undo and redo. The same Windows WebKit
clipboard limitation applies. The private replica check also exercises a
heading, a peer edit to a new bold paragraph, two undo/redo cycles and
reopening in both sync orders.

The default adapter keeps the empty caret fallback dormant while the
field contains text. Concurrent first writes previously replaced the
same layout key, so undo could remove the key and disconnect the room.
Adapter tests also cover simultaneous typing followed by undoing both
authors' edits and a paste across a partial text selection. The selected-text checks below extend this coverage.

### Pasting over selected text

Run `node scripts/check-sparse-keys.mjs dist --selection-paste` with and
without `--sparse`. The browser selects two characters with Shift+Right
and replaces them with two copied paragraphs while a peer types into
the suffix. Each editor must retain the other author's changes through
independent undo and redo. Chromium and Firefox exercised native clipboard
shortcuts. Windows WebKit used transferred clipboard events.

Run `node scripts/check-sparse-paragraphs.mjs dist` and repeat with
`--retained-paste` for the default adapter's paste cases. These checks
cover inline and multi-block replacements, selecting all the text of
one paragraph, and a selection ending inside italic text. Both delivery
orders compare replicas and reopen after syncing. The private adapter
prepares the deletion and writes it alongside the insertion in one Yjs
transaction. The editor keeps a surviving text run at the start of the
suffix paragraph so the next keystroke there inherits its formatting.

### Replacing text across paragraphs

Use `node scripts/check-sparse-keys.mjs dist --cross-paste` with and
without `--sparse`. The browser extends a selection across three paragraphs,
checks the selected text, then pastes two paragraphs while the other author
types into the surviving suffix. Both editors must retain the suffix edit
through paste undo and redo, then retain the paste through typing undo
and redo. Chromium and Firefox used native clipboard shortcuts. Windows
WebKit used transferred clipboard events.

The replica commands above also check inline and two-block replacements
in both delivery orders. They cover partial endpoints and selections from
one paragraph start to another. An edit to the fully selected middle
paragraph stays hidden until the paste is undone. Undo must restore that
edit, even on a second cycle. The checks reopen the room after each sync.

The private adapter keeps both endpoint streams for partial selections.
A start-to-start selection keeps the final block intact and targets its
stream.

### Images and nested selections

Use the same browser command with `--image-paste` or `--quote-paste`
instead of `--cross-paste`. Each runs against the default adapter or,
with `--sparse`, the private experiment. Chromium and Firefox used native
clipboard shortcuts. Windows WebKit used transferred clipboard events.

* The image check selects text on both sides of an inline image. A peer
  changes its alt text and types in the surviving suffix. Undo must restore
  a decodable image with the revised alt text in both editors. Redo must
  remove it again while preserving the suffix edit.
* The quote check replaces text spanning three paragraphs. Both editors
  must show exactly one quote around the expected paragraphs after each
  change. The following paragraph must remain outside it.

The replica commands also cover a standalone image between the selected
endpoints and sibling paragraphs within one list item. They exercise both
inline and multi-block replacements in both delivery orders and reopen
after sync. The private adapter treats an inline image as one shared unit
and retains its field overrides. The following checks extend coverage across containers.

### Text selections spanning list items and table cells

Use `--list-paste` or `--cell-paste` with the same browser command.
The test sets a native DOM text selection across three items or cells,
then pastes two paragraphs while another editor types in the suffix.
It checks the paragraphs inside each rendered list item or cell in both
editors through independent undo and redo. Chromium and Firefox use the
native clipboard and Windows WebKit uses transferred events. Selection
setup uses the DOM API, so this does not verify pointer dragging.

The list joins the two cut edges. Any unselected continuation paragraph
must follow the suffix inside the merged item and return to the original
item on undo. The table keeps its cells separate, including a cleared
middle cell. Replica checks cover a two-row grid, inline and multi-block
paste, both update orders and reopening. The browser case uses one row.

This covers text selections in ordinary bullet lists and table cells.
Rectangular cell selections, merged cells, incompatible wrappers and
clipboard fragments beginning with an atomic block are outside this check.

### Cached V2 snapshots

FountainJS `0c87a6ba`, Chromium 151.0.7922.34, Yjs 13.6.32, Tiptap 2.27.3.
Use the three-way command above once as written and once with `--v2`.
The runner converts each engine's snapshot before the timed page opens
and checks exact V1 recovery. The browser bundle is identical across runs.
Each entry is the median in milliseconds of ten fresh pages after two
warmups. The timer includes update application, editor creation and full
mount. It excludes encoding, transport, first paint and later edits.

| Snapshot | Retained apply | Retained total | Private experiment total | Tiptap total |
| --- | ---: | ---: | ---: | ---: |
| [V1](yjs-opening-cold-v1.json) | 130.35 | 209.45 | 64.50 | 55.70 |
| [V2](yjs-opening-cold-v2.json) | 110.65 | 192.80 | 68.30 | 54.00 |
| [V2 with a V1 peer](yjs-opening-mixed-v2.json) | 105.55 | 199.75 | 64.35 | 52.45 |

The first V2 run loaded both peers from V2. The current runner and
the second V2 run load the checking peer from V1 and compare its V2
encoding byte for byte. Both Fountain adapters exchanged V1 deltas after
concurrent typing and a block move, undid and redid each change, and
reopened from V1. Those checks run outside the timed interval.

V2 reduced the retained snapshot from 3,618,345 to 3,232,973 bytes.
All 90,010 records remain. The experiment still uses 10,001 records,
and Tiptap uses 15,000. Encoding alone leaves a substantial opening gap.
These are separate local runs with ordinary timing variation. The results
support an optional host cache for this workload. Checkpoint formats,
admission checks and default live updates are unchanged.

### Experimental room identity and draft recovery

New private seeds add one shared array entry containing a versioned random
room identity. The historical opening measurements above predate this
entry. Earlier unversioned **experimental** snapshots are rejected. Keep
their sources and use the matching older reader for offline extraction.
The public retained format is unchanged.

Run `node scripts/check-sparse-migration.mjs dist`. Two independently
created documents with identical paragraph IDs and content must have
distinct room identities. A caller can bind an expected identity before
opening. The synthetic relay compares both rooms before sending a delta,
then applies the delta to an isolated copy and reopens it against the
expected identity. A foreign room and a same-room update with malformed
root JSON both leave the destination bytes and editor draft untouched.

Bypassing that relay can still contaminate the recipient Y.Doc. A
conflicting, missing or replaced identity stops projection, shared writes
and history on the affected adapter. Restoring a single identity does
not clear the error. Preserve the draft and replace the session. The
client check cannot establish authorization or protect a server that
already accepted the bytes. The synthetic relay runs synchronously against
trusted local documents. It does not provide durable fencing, distributed
concurrency control or an authenticated transport.

Use `node scripts/check-sparse-keys.mjs dist --rejoin` and repeat with
`--sparse`. Chromium, Firefox and WebKit disconnect one editor, type on
both sides, deliver the remote update and try reconnecting. Both adapters
keep the separate visible drafts and allow continued local typing without
changing shared bytes. The private replica check also verifies that a
clean reconnect retains author undo.

The compact adapter also checks for unresolved Yjs insertions and deletions
before joining or rejoining. A partial update can leave the client pool
empty even though the original room is still arriving. Previously, a direct
connection could seed a second room over that update. The migration check
bypasses the file loader and exercises missing dependencies with and without
a prior snapshot. It verifies that a rejected session preserves the local
draft and shared bytes, and that a new session reads the completed room.
A connected peer still accepts the same updates out of order. The compact
`--rejoin` journey also types into the draft before the initial snapshot
arrives and checks the displayed text and shared bytes in all three browsers.

### Durable compact-room handoff trial

On Node 24 run `node scripts/check-sparse-migration.mjs dist --sqlite`.
The [private journal](../scripts/sparse-room-journal.mjs) uses a temporary
local SQLite file with WAL and full synchronous writes. The public SQLite
repository and its checkpoint formats are unchanged.

Each revision stores the complete Yjs snapshot, format, room identity,
generation and a SHA-256 checksum covering the bytes and metadata.
A stale generation is rejected before reading the incoming delta. The
trial applies valid deltas on isolated copies, rejects pending dependencies,
reopens the candidate and checks the room identity. A single conditional
insert commits only if the observed generation is still current. Earlier
revisions stay available for inspection. The checksum detects accidental
corruption and does not authenticate the sender.

The test starts with an edited retained document, transfers it to a compact
room and checks that a separate Node process can reopen the database.
Two connections compete for the same revision. One loses the conditional
insert, then retries its unchanged delta against the new revision. Both
edits survive. A malformed update leaves the stored snapshot untouched.
Transfer back seeds a fresh retained room from the latest edited model.
A second reader process verifies recovery and the test continues editing.
The original retained bytes and last compact snapshot remain readable.
Empty seed data, an unclaimed auxiliary map, stale writers from both prior
rooms and a deliberately corrupted latest row are rejected.

The trial also stores host-registered relative text ranges under the same
checksum. Ordinary edits retain their tokens. A format change resolves each
range in the source room, captures a new token in the destination and checks
the document and every endpoint before committing. The test covers four
ranges including a marked heading and a link spanning an inline image.
Deleting the heading detaches its range and prevents transfer. Undo restores
the range and allows transfer. Duplicate IDs, foreign tokens and corruption
of the anchor list are rejected.

The journal accepts explicitly registered inline comment threads from
the FountainJS comments plugin. A reply or resolution uses the same
generation check as a document edit and must advance the thread revision
by one. The two-author test creates a discussion, transfers it, edits
the document, replies and resolves it, then rolls back and reopens the
discussion. Fresh reader processes compare authors, messages, metadata,
resolution and revision and select the original phrase in the editor.

Run `node scripts/check-sparse-keys.mjs dist --discussion` and repeat with
`--sparse`. Chromium, Firefox and WebKit select a word suffix with the
keyboard and check both editors' rendered highlights and reply counts
through peer edits, undo and redo. The browsers share an in-memory
comments store. SQLite recovery is a separate Node check.

#### Offline editing during a format change

In the same SQLite trial, the host calls `beginOffline(lease, ticket)`
before allowing offline edits and keeps the unique ticket with the returned
snapshot. A database trigger refuses format changes while any ticket is
open, including one registered during preparation of the destination.
Authors can continue to write in the current format.

After stopping edits on that offline copy, the host calls
`finishOffline(ticket, snapshot)` with its full Yjs state. The journal checks
room identity and coverage of the registered starting state, including
deletions. It merges with the latest revision before changing formats.
The merged revision and receipt commit together. Keep the original bytes
until acknowledgement. A retry with identical bytes returns the original
receipt even after transfer. Different bytes require separate recovery.

The journal also replays the offline snapshot and latest revision in both
orders before acknowledging a merge. Two copies of the same Yjs writer can
assign different edits the same client ID and clock. In the regression,
offline-first replay silently replaced the saved title. This also happened
when the offline state appeared to cover every clock in the registered base.
If the two complete V1 encodings differ, the journal now refuses the merge,
keeps the accepted revision and leaves the ticket open. The journal archives
each distinct order-dependent conflict under its ticket before reporting a
recovery hash. Repeating the same submission rechecks the stored copy.
Keep the local file until recovery is confirmed. Invalid snapshots, missing
dependencies and failed storage writes have no recovery guarantee.

Use `listConflicts(ticket)` to find recovery hashes. With the original ticket
and hash, `recoverConflict(ticket, hash)` checks the draft against the ticket
and original room generation. It returns the original bytes, model, format,
identity and starting revision even after a format switch. Recovery does
not acknowledge a ticket or apply edits. Review differences and apply chosen
changes as ordinary editor transactions against a clean copy. Use the normal
offline submission process to close an outstanding ticket with a valid
snapshot. The journal retains full conflict copies indefinitely. Hosts must
restrict archive access and plan storage before considering deployment.

Run `node scripts/check-sparse-migration.mjs dist --sqlite` to exercise both
formats. This conservative check costs a second isolated replay per offline
submission and can reject equivalent content with different wire encodings.
It applies only to the private SQLite trial.

The two-connection check exercises both transfer directions, two offline
authors, a concurrent online title edit, reopening the journal, stale and
foreign snapshots, a forced receipt failure, retry and comment positions.
A ticket never expires automatically. A lost offline copy therefore blocks
the switch. The host must track the tickets and protect the local drafts.
Unregistered devices and offline operations in external comment stores
are outside this mechanism.

The host supplies trusted writer bindings, accepted comment operations
and the initial range list. The trial does not discover external stores,
migrate block or document discussions, or translate arbitrary shared maps.
Format changes reset CRDT identities and undo history. The trial does not
rebase offline writes across formats, manage archival retention or
establish distributed deployment safety.
Each revision costs a full snapshot. Keep application rooms on the public
retained adapter.

### Hard line breaks and dividers

Run `node scripts/check-sparse-keys.mjs dist --breaks` for the retained
adapter and append `--sparse` for the compact trial. Chromium, Firefox and
WebKit check repeated Shift+Enter, rendered line breaks, typing, Backspace,
divider insertion, deletion by the peer, undo, redo and typing after a
terminal break. The compact adapter inserts the break into the existing
Y.Text so edits to surrounding characters keep their original identities.

The SQLite trial above now includes both block dividers and hard breaks.
The replica test in `check-sparse-migration.mjs` also edits both sides of
a concurrent break in both delivery orders, undoes and redoes the break
and reopens the merged snapshot.

### Collaborative code blocks

Run `node scripts/check-sparse-keys.mjs dist --code` for the retained
adapter and append `--sparse` for the compact trial. Chromium, Firefox and
WebKit check code insertion, Enter and indentation, concurrent typing
and language/line-number changes, paragraph conversion, Lean source
replacement and independent undo/redo. The paste check dispatches a
synthetic clipboard event with competing HTML and plain source. It
checks exact tabs, trailing spaces, newlines and literal markup in both
editors. It does not exercise the operating system clipboard.

Compact rooms store code in Y.Text with independent attribute fields.
The SQLite transfer fixture includes an indented Python function and
an empty Lean block. The replica check changes an emoji using the Lean
source command while a peer inserts a comment and disables line numbers.
Both delivery orders preserve the proof's final text anchor, peer edits,
undo, redo, snapshot recovery and transfer back to the retained adapter.
Whole-source replacement keeps the shared prefix and suffix. It replaces
the intervening span as one edit, so character identities inside that
span may change. This path covers plain single-leaf source. It does
not run a proof checker or execute code.

### Inline and display equations

Run `node scripts/check-sparse-keys.mjs dist --math` and append `--sparse`
for the compact adapter. Both use MathExtension's default source display.
Chromium, Firefox and WebKit select text by keyboard, replace it with an
inline equation, insert display math and edit both through the second
author's source textarea. The checks compare visible output, stored TeX
and accessible labels, then exercise deletion and each author's history.
They do not qualify a separate typesetting renderer.

In the compact trial, TeX, structured expression and spoken description
share one Yjs value. Concurrent edits to one equation select one complete
version. They do not merge the individual TeX characters. The Node
migration check tests both delivery orders, restores a structured
expression on undo, checks that revised source clears it and reopens
the merged room. Replacing the entire document with a display equation
and undoing restores a concurrent peer edit. Both equation forms are
included in the SQLite transfer and rollback fixture.

### Opening after the identity and editing changes

[Raw samples and hashes](yjs-opening-0172584b.json) for commit
`0172584b246e92cf96eabc7dd16f00151f5327c8` use the three-way command
above, V1 updates and Chromium 151.0.7922.34. The runner rotates order,
discards the first two runs per editor and takes ten measured samples.
These are independent medians in milliseconds for 5,000 plain paragraphs.

| Adapter | Snapshot bytes | Apply | Model and mount | Total |
| --- | ---: | ---: | ---: | ---: |
| FountainJS retained | 3,618,345 | 146.80 | 90.50 | 239.05 |
| FountainJS compact experiment | 255,503 | 21.00 | 48.90 | 69.90 |
| Tiptap 2.27.3 | 260,589 | 19.45 | 37.60 | 58.30 |

Timing begins after fetching the local snapshot and ends at editor mount.
The runner checks the mounted content and an edit after timing. These
figures precede the optional awareness changes below. The compact format
remains private. The retained adapter still spends more time applying
the update alone than Tiptap spends on the whole measured operation.

### Peer cursors and selected text

Use the three-way comparison fixture above with y-protocols 1.0.7.
Run `node scripts/check-sparse-keys.mjs dist --awareness=path/to/fixture`
and repeat with `--sparse`. The two editor views exchange encoded Yjs
awareness messages in the browser. No server is involved.

Chromium, Firefox and WebKit check forward and backward keyboard selection,
a visible named caret, the highlighted phrase after typing and undo,
unchanged document bytes during selection, disconnect cleanup and a
collapsed caret after reconnect. The compact adapter also filters a
message with the wrong room identity. The identity check does not
authenticate senders.

The same browser check compares remote coordinates for Select All, a gap
before a table, a selected table and a backward selection across cells.
Typing above the table shifts both remote cell endpoints without a new
awareness packet. The compact trial identifies blocks and wrappers by
room-local IDs. Missing targets drop the selection instead of displaying
the old numeric position on unrelated content.

Append `--burst` to each awareness command for the controlled-clock check.
Both adapters coalesce six rapid moves into one update at 32 ms, suppress
a pending move when the caret returns to its published position, cancel
pending work on disconnect and publish immediately on reconnect. Typing
before an unchanged suffix moves the peer caret through document updates
alone. At the end of the paragraph the compact adapter publishes the new
last character once per burst. The retained adapter keeps its end anchor.
These tests use local protocol messages. Production network delivery and
performance with many simultaneous peers remain unverified.

### Twelve active selections in a 5,000-paragraph editor

Append `--peers` to the awareness commands above. The Chromium test mounts
one receiving editor and creates twelve independent headless editors from
the same snapshot. Each sends a three-character selection at a different
paragraph. After processing the twelve encoded awareness updates the
receiver inserts one character at the top. Each round checks all twelve
ranges before and after the edit and the rendered highlight count and
lengths. The first four rounds warm up the editor. Values are medians
of the following ten rounds, in milliseconds on Chromium 151.0.7922.34.

| Adapter | Twelve packets before | Twelve packets after | Local edit before | Local edit after |
| --- | ---: | ---: | ---: | ---: |
| Retained | 726.80 | 89.40 | 121.45 | 29.20 |
| Compact trial | 947.90 | 53.20 | 149.45 | 20.75 |

The baseline used the adapter and view at `3e201be5` with the new probe.
The shared view had rebuilt every block when inline ranges changed. It now
checks both old and new positions and can keep unaffected DOM nodes.
Widgets inside the content, NodeViews, contextual rendering, dirty DOM and
virtualization retain their separate rendering paths. The compact trial also
indexes stream locations for remote text ranges per document revision.

These are local synchronous processing times. They exclude the network,
the next browser paint and sender-side work. This measures an already
open document, separately from the cold-opening results above. Each
adapter ran on the same machine and results can vary with system load.

### Default adapter peer selection reuse

Back-to-back runs of the same 12-author test in Chromium 151.0.7922.34
with 5,000 paragraphs gave these medians in milliseconds.

| Build | Deliver 12 updates | Local edit |
| --- | ---: | ---: |
| 78d19cc0 | 70.05 | 23.30 |
| Default adapter with peer range reuse | 50.45 | 23.45 |

The adapter reuses resolved positions for unchanged peers between edits.
Document changes, store updates and awareness notifications without a
client delta invalidate the cached positions. Equivalent normalized peer
lists no longer dispatch another editor transaction. The measured gain
applies to cursor updates in an open room. Cold opening remains separate.

### Resolving stored peer ranges after editing

The default adapter now verifies a text stream's parent key against the live
Yjs map entry. This avoids walking unrelated streams for each endpoint.
Foreign streams with matching keys and replaced streams cannot claim an anchor.
The stored room format and existing alignment registers are unchanged.

Run `node scripts/check-sparse-keys.mjs dist --awareness=path/to/fixture --peers --ranges`
with the fixture above. To measure the baseline, supply the build directory
from `43830571` to the updated script. After the twelve-author check, a
writer captures 200 three-character ranges spread across 5,000 paragraphs.
The receiver resolves them after fourteen insertions at the start of the
document. Each round checks both endpoints against their expected shift.

[Chromium 151 samples](yjs-peer-ranges-43830571.json) show the medians in
milliseconds over ten rounds per run after four warmups. The runs alternate
which build goes first.

| Build | Resolve 200 ranges | Deliver 12 selections | Local edit |
| --- | ---: | ---: | ---: |
| 43830571 | 25.55 | 38.45 | 20.00 |
| Direct lookup | 13.55 | 39.50 | 20.20 |
| Direct lookup | 13.05 | 37.95 | 19.30 |
| 43830571 | 25.45 | 39.35 | 19.85 |

The improvement applies to resolving batches of saved ranges. Delivery and
local typing showed no consistent change. This test excludes room opening.

### Reusing resolved text endpoints

The next measurement uses the same command and fixture with `44de9c90`
as the baseline. Both builds already use direct Yjs stream lookup.
Previously, creating a range searched from both ends of the document
even after locating both text endpoints. The new projection reuses each
overlapping text leaf. Structural boundaries and adjacent runs outside
the selected interval still use the tree search.

[Chromium 151 samples](yjs-peer-ranges-44de9c90.json) give these medians
in milliseconds, in run order, with the same warmup policy.

| Build | Resolve 200 ranges | Deliver 12 selections | Local edit |
| --- | ---: | ---: | ---: |
| 44de9c90 | 15.65 | 49.55 | 23.30 |
| Direct projection | 1.80 | 41.05 | 20.90 |
| Direct projection | 1.85 | 41.05 | 20.20 |
| 44de9c90 | 15.30 | 45.90 | 20.70 |

The roughly eightfold improvement measures repeated range resolution on
an open document. It does not establish faster cold startup or typing.

### Editing across the range projection change

In Chromium 151, the previous build (`44de9c90`) and updated build
(`8f89ed36`) opened identical retained V1 snapshots of 5,000 paragraphs.
The writer appended a character to the final paragraph while the peer
moved that paragraph to the top. Each side undid and redid its own edit.
After each exchange the harness checked the rendered paragraph, both
document trees and the position of a saved three-character range. The
peer reopened the writer's saved room and checked the tree and range again.
Both builds passed in both roles on [plain text with the trusted loader](yjs-mixed-8f89ed36.json)
and [bold text with the default loader](yjs-mixed-bold-8f89ed36.json).

To reproduce, save the earlier build's `dist/*.js` under
`artifacts/peer-range-44de9c90`, build the candidate and run

```sh
node scripts/compare-yjs-formats.mjs dist --baseline=artifacts/peer-range-44de9c90 --trusted-v1 --layout
node scripts/compare-yjs-formats.mjs dist --baseline=artifacts/peer-range-44de9c90 --formatted --layout
```

The first warmup checks same-build peers. The second loads the opposite
bundle in a separate frame and exchanges serialized Yjs updates. Each
result records the other bundle's SHA-256 as `verifiedPeerBundle` after
successful recovery. The ten timed pairs exclude both warmups.
Median opening through layout was 151.95 → 154.85 ms for plain text and
221.35 → 223.80 ms for bold text. These runs establish interoperability
for these two builds and fixtures. They show no startup improvement.

### Paragraph layout in the private experiment

The compact trial previously rejected paragraphs and headings with layout
attributes. It now stores only populated groups in a separate Y.Map. Line
height, its unit and rule travel together. First-line and hanging indents
share a register. Concurrent changes within a group choose a single winner.
Plain paragraphs add no layout records.

Starting with `compact-v2`, each edge stores its spacing and
inner-padding flag together, so one author's explicit zero before a paragraph
survives another author's spacing after it. The spacing group and contextual
rule stay together. A group takes precedence over inner padding. Removing
the group clears hidden padding flags without rewriting unchanged outer
lengths. Two changes to the same edge still compete.

New experimental rooms use `compact-v3`. The previous shared register
could discard a losing indent edit. Pressing Undo then removed the author's
earlier 12 pt spacing instead. V3 keeps the original seed and the latest
change per Yjs client and layout group. An edit advances the group's logical
clock. Concurrent edits at the same clock resolve by client ID. Clearing a
setting records an explicit reset. Undo restores that client's prior entry
and leaves the peer's entry available. This applies to paragraph layout only.

The sparse index rebuilds after a layout change. Plain paragraphs need no
additional records. Storage for edited fields can grow with the number of
distinct client IDs, including reconnects with a new ID. Reopening a snapshot
restores the chosen layout. Undo history belongs to the live editor session.

The prototype can reopen and edit `compact-v1` and `compact-v2` rooms using
their original spacing registers. Both retain the older undo limitation.
Older readers reject the new identity. Use matching builds in isolated test
rooms. These are experiment identifiers, independent of Yjs update encoding
and the public retained adapter.

Run `node scripts/check-sparse-paragraphs.mjs dist` for both delivery orders,
multi-paragraph edits, reset, peer typing, undo, redo, conflicts and reopen.
`node scripts/check-sparse-migration.mjs dist --sqlite` includes a heading
with spacing, keep-with-next and a forced page break in the handoff fixture.

With the same seeded paragraph, `node scripts/check-sparse-keys.mjs dist --layout --sparse`
and the [public structured-attribute configuration](COLLABORATION.md#sharing-paragraph-settings)
both preserved 6 pt before and 12 pt after, keep-lines-together and peer text
while undoing competing first-line and hanging indents in Chromium 151, Firefox 153 and WebKit 26.5. The public
default kept only one layout edit. These are correctness checks. The earlier
opening timings predate this change.

### Opening with the single-run paragraph renderer

The [matched run on 2d0161e5](yjs-opening-2d0161e5.json) used the three-way
command above, Chromium 151.0.7922.34, Yjs 13.6.32 and 5,000 plain
paragraphs. Times are independent medians in milliseconds after two warmups
and ten measured runs per editor. Timing starts after fetching the V1 bytes
and stops at full editor mount, before layout and paint.

| Adapter | Yjs records | Apply | Model and mount | Total |
| --- | ---: | ---: | ---: | ---: |
| FountainJS retained | 90,010 | 134.75 | 70.75 | 209.15 |
| FountainJS compact experiment | 10,002 | 19.85 | 41.75 | 61.30 |
| Tiptap 2.27.3 | 15,000 | 20.35 | 35.65 | 56.65 |

A separate paired Chromium check isolated the renderer change against
`691174de` using identical retained bytes. Median mount time fell from
19.50 to 16.10 ms. The new renderer mounted faster in nine of ten pairs,
produced identical HTML and accepted an edit in the last paragraph. Total
opening medians were 201.40 and 200.95 ms in that check. Applying the Yjs
update still dominates the public adapter's opening cost. The compact
experiment remains private.

### Shared reading direction

Run `node scripts/check-sparse-keys.mjs dist --direction` with the public
adapter and append `--sparse` for the private experiment. In Chromium 151,
Firefox 153 and WebKit 26.5 a block containing digits followed by Hebrew
text shared automatic direction with a following paragraph. Typing a
Latin letter at the start changed both blocks from right-to-left to
left-to-right on both peers. A second author could detach the container
by choosing an explicit direction. Undo restored shared resolution.

The compact adapter stores the direction and group together. A container
and its first paragraph share a text stream index but have distinct settings.
`node scripts/check-sparse-paragraphs.mjs dist` changes both and the following
paragraph in one transaction while a peer types. Both step orders and both
sync orders retain the text through undo, redo and reopen.
`node scripts/check-sparse-migration.mjs dist --sqlite` checks the block
scope, its stable ID and group through transfer and rollback. These checks
cover existing groups. They do not establish support for every structural
transformation that creates or splits a group.

### Inline reading direction

The same `--direction` browser journey also edits a Hebrew phrase inside
an English paragraph. One author types punctuation while the other makes
part of the phrase bold. Both peers kept the `<bdi dir="rtl">` boundary,
the surrounding English text and the peer edit through independent undo
in Chromium 151, Firefox 153 and WebKit 26.5 with both adapters.

The private adapter uses one outer position for the phrase and a nested
Y.Text for its text runs. Relative positions inside the phrase refer to that
text. The two-order Node check covers concurrent insertions, cursor movement,
direction changes, partial formatting, clearing and retyping the phrase,
undo, redo and reopen inside a quote. The SQLite transfer fixture includes
marked and unmarked runs in the same phrase.

The same browser journey now uses a transferred HTML clipboard event to
replace a selection spanning bold and unmarked Hebrew with italic text.
Both adapters preserved the unselected bold prefix, plain suffix, direction
and surrounding prose through undo and redo in all three engines. The
two-order Node check pastes marked text inside a quote while another peer
types at the end of the phrase. The peer edit survives paste undo and redo.

Enter inside an isolate now splits the enclosing paragraph. Both adapters
passed the same Chromium, Firefox and WebKit journey through Enter, Backspace,
typing between the two surviving isolates and undo. The check compares both
editors and inspects both RTL spans after typing to detect a misplaced caret.

The private adapter stores the break in the inner Y.Text. Each projected
paragraph uses its own range in that stream. The Node test runs in both
delivery orders and reopens a snapshot after every sync. It checks two
concurrent splits at different offsets, typing on the far side of a split,
peer edits during split and join, and undo and redo without losing peer text.
Each new fragment inherits the effective direction at the time of the split.
Subsequent direction changes use the fragment's own boundary ID. The Node
test changes both halves concurrently, undoes each author's change and
splits the second half again. Both browser adapters also passed a computed
direction check on both peers after changing and undoing the second half.

The SQLite test splits marked Hebrew text in a compact session, changes
the second half to LTR, commits it alongside another writer's edit, and
checks both halves after restart and rollback to the retained adapter.
The restored editor can continue typing in the unmarked suffix.

Search visits the text inside an isolate before the prose that follows it.
The browser journey replaces text between rejoined isolates and inside an
isolate, then undoes each replacement. Both adapters passed in Chromium
151, Firefox 153 and WebKit 26.5.

Run `node scripts/check-sparse-paragraphs.mjs dist` with and without
`--retained-paste` to check both adapters. One writer replaces four
occurrences of ID with ISBN, including one across a bold boundary. A peer
adds an exclamation mark immediately after the last ID inside the RTL span.
Both delivery orders preserved the trailing punctuation, emphasis and
direction through undo, redo and reopen. For single-partition replacements
the retained writer inserts before removing the old characters so the
replacement remains anchored ahead of the peer's punctuation.

Enter at the plain caret between rejoined isolates now preserves both
editable sides. The compact trial uses a distinct gap break in the inner
stream so the following phrase retains its direction key. Earlier trial
readers reject the new marker. Use matching experimental builds only.

Both adapters passed the two-author Node checks above with an empty gap
and with a split before, inside and after XY. The other author typed in
the following RTL phrase. Both delivery orders retained the edit through
undo, redo, snapshot reopen, rejoining and typing. Run
`node scripts/check-sparse-keys.mjs dist --direction` with and without
`--sparse` for the browser journey. Chromium 151, Firefox 153 and WebKit
26.5 passed repeated Enter and Backspace, outside typing and undo on both
adapters. The test inspects the text of each RTL span on both peers.

### Pasting over a complete directional phrase

The same two browser commands above also exercise a rich paste over all
four characters of a single RTL run while another writer appends an
exclamation mark. With client IDs 202 and 101, both adapters previously
merged the text as `!ABC`. They now insert at the original selection start
before deleting the old characters. Both editors show italic `ABC` followed
by an unformatted `!` inside the RTL phrase. Undo restores the original
text with the peer's punctuation, and redo restores the paste. Chromium,
Firefox and WebKit passed on both adapters. The public adapter also checks
a two-run paste inside a plain paragraph with both delivery orders.

The browser journey also selects through a bold-to-plain boundary in the
same phrase. It checks the resulting text and the exact italic span, then
undo, redo and a return to the original phrase. In the retained adapter,
a continuous selection in one partition now inserts all replacement runs
before removing the old interval. This keeps an unseen suffix after the
entire paste and prevents it from inheriting the replacement's bold mark.
The Node tests also check reopening the Yjs snapshot and typing over the
same selection. Structural selections keep the existing mapping path.

### Undoing formatting after another author restores the phrase

Run `node scripts/check-sparse-keys.mjs dist --direction --peer-format`
and repeat with `--sparse`. Writer B bolds the prefix. Writer A replaces
the entire phrase, then undoes, redoes and undoes the paste. B undoes
their punctuation and types a question mark. After A removes it, B's next
Undo must remove the original bold. Both adapters passed in
Chromium 151, Firefox 153 and WebKit 26.5. Previously the bold remained
and Undo could skip to an earlier insertion. The retained adapter's Node
tests also check both delivery orders, redo, a preceding insertion and
an identical phrase pasted again as new content.

Yjs restores formatting with new item IDs. Its local redo pointers do
not travel with a remote update. Before undo, FountainJS can match a
restored marker through its chain of right origins back to a deleted
original. Every marker must match exactly once in the original text
stream with the original key and value, including a run or leaf ID.
The history entry then targets only those formatting items. No extra
shared data is written.

This recovery covers an isolated addition of up to 64 formatting markers
with no deletions. Yjs can pop multiple history entries in one Undo.
The lookup can pass newer insertion-only entries when every inserted
record has been deleted and none has a local redo link. A live record or
an entry with deletions stops this lookahead. The entire search shares
a budget of 8,192 history entry, item and origin visits.
Mixed history entries, missing or ambiguous ancestry and larger searches
keep native Yjs history behavior, which can still skip deleted operations.
Text equality and screen position alone never transfer undo ownership.

### Pasting between rejoined directional fragments

After Enter inside a right-to-left phrase and Backspace at the start of
the second half, the caret sits outside both halves. The compact adapter
previously failed to share formatted paste at this caret. It now writes
text and marks into the same inner Y.Text as ordinary typing, preserving
the marker that keeps those characters outside both directional spans.

`node scripts/check-sparse-paragraphs.mjs dist` covers insertion at an
empty caret and replacement inside existing text, with concurrent typing
in the second half, undo, redo and reopening in both delivery orders.
`node scripts/check-sparse-keys.mjs dist --direction` with and without
`--sparse` passed in Chromium 151, Firefox 153 and WebKit 26.5. A synthetic
HTML paste replaced XY with italic Hebrew text. Both editors rendered
the two original RTL spans separately and undo restored XY.

### Replacing all text inside one half of a split RTL phrase

Both adapters support replacing the text inside either half after Enter.
The wrapper stays in place. With the caret range inside the second half,
one author pasted italic Hebrew text while another appended punctuation.
Both editors showed two RTL spans. Undo restored the original letters
and redo restored the italic text. The other author's punctuation stayed
outside the italic run throughout.

Run `node scripts/check-sparse-keys.mjs dist --direction` with and without
`--sparse`. Both runs passed on Chromium 151, Firefox 153 and WebKit 26.5
using a synthetic clipboard event. Run `node scripts/check-sparse-paragraphs.mjs dist`
with and without `--retained-paste` for both halves, both delivery orders
and reopening. Those checks also cover formatted paste between rejoined
fragments on both adapters.

Replacing the wrapper itself, selecting across an isolation boundary and
nesting inline objects inside an isolate remain unsupported in the private
experiment. These checks do not qualify migration of live room history,
relative anchors or pending updates.

### Punctuation at the end of a pasted selection

In the private compact adapter, writer 202 pasted bold **new** over
**old** while writer 101 typed an exclamation mark immediately after the
selection. Both delivery orders yielded `!new`. The public retained adapter
already produced `new!`. The compact adapter now inserts the replacement
while the old characters still anchor its position, then removes the
selected spans in the same transaction. Only spans in the modified text
stream shift by the inserted length.

After building, run `node scripts/check-sparse-paragraphs.mjs` and
`node scripts/check-sparse-paragraphs.mjs dist --retained-paste`.
Both adapters passed both writer assignments and delivery orders, including
selections spanning an italic run, separate author undo and redo, and
reopening after each exchange.

Run `node scripts/check-sparse-keys.mjs dist --suffix-paste` and repeat
with `--sparse`. Both adapters rendered `ABrich text!CD` after replacing
`xx` in `ABxxCD`. Undo restored `ABxx!CD`, and the peer could independently
undo and redo the punctuation. Chromium 151 and Firefox 153 used native
clipboard operations. Windows WebKit 26.5 used transferred clipboard events.
The compact format remains a private experiment.

### Concurrent edits at both ends of a replacement

A peer surrounded the selected text with brackets while the author
replaced it. Anchoring at the first selected character kept a suffix in
place, but a competing insertion at the start could sort after the entire
replacement. Four of eight retained typing and rich-paste cases displayed
`Anew label[]D` before the repair.

In a contiguous retained text partition the writer now anchors just after
the first selected Unicode code point when another selected character
follows. It deletes the old text on both sides within the same transaction.
This keeps both endpoints distinct without cutting a surrogate pair.
A single code point has no interior boundary, so an insertion at its start
can still tie with the replacement and follow Yjs client ordering. This
does not specify ordering for overlapping edits or cross-block selections.

The compact trial uses the same approach for inline paste and single-run
replacements. Both Node checks above cover both author assignments,
delivery orders, bracket edits around rich paste, typing and Replace All
over an emoji followed by a letter, undo, redo and reopening.
Run the browser commands above with `--prefix-paste` and `--suffix-paste`
separately. Both adapters passed all twelve cases in Chromium 151,
Firefox 153 and WebKit 26.5 with the clipboard methods described above.
No existing room needs conversion.

### Replacing a word across formatting boundaries

When only the first letter of a selected word was bold, the compact
adapter treated that letter as the entire insertion anchor. A peer's
opening bracket could land after the replacement. The compact writer
now groups contiguous pieces of one selection within the same Y.Text.
Separate Replace All matches retain independent anchors, including when
they touch. The public adapter already handled the case.

The Node checks above verify that replacing both occurrences in
`AoldoldZ` while a peer types brackets and a separator produces
`A[new|new]Z`. They check bold and italic ranges, undo, redo and reopening
in both delivery orders. For the keyboard case, run
`node scripts/check-sparse-keys.mjs dist --marked-replace` and repeat
with `--sparse`. Chromium 151, Firefox 153 and WebKit 26.5 selected
across the bold boundary, replaced the word and preserved both brackets
and the expected bold range through independent undo and redo.

### Retained identity checks on room opening

The public adapter checks the ID length before scanning the alphabet.
When reading a single run, an exact match with the validated owner reuses
that check. Different markers still require validation and an ownership
lookup. The initial placement token is a known constant. The wire format,
reserved names and 200-character limit are unchanged.

Two comparisons against `a47512ed` used the same saved 5,000-paragraph
V1 update in Chromium 151.0.7922.34. Each alternated builds in fresh pages
for 12 pairs, discarding the first two pairs. Every page checked all
paragraphs, matched the mounted HTML hash and edited the last paragraph.

| Median milliseconds | Baseline 1 | Updated 1 | Baseline 2 | Updated 2 |
| --- | ---: | ---: | ---: | ---: |
| Apply Yjs update | 127.15 | 127.25 | 127.30 | 127.60 |
| Create editor and model | 54.60 | 52.10 | 54.60 | 50.40 |
| Total through mount | 199.20 | 195.85 | 199.05 | 194.00 |

[Timings and hashes](yjs-opening-identity.json). The measured gain is
limited to model creation. Yjs update application remains the largest
cost. These runs did not include Tiptap or the private adapter.

### Creating a fresh retained room

Seed verification compares ordinary unmarked nodes directly. Marked and
custom-serialized subtrees keep the JSON comparison. The original editing
indexes remain necessary. An experiment that omitted them broke five pending
image replacement cases when a peer edited surrounding content, so that
change was discarded.

Two alternating Chromium 151.0.7922.34 comparisons against `ae9ef5cc`
created 5,000 plain paragraphs in a new room using a fixed writer ID and
room UUID. Each build ran in 12 fresh pages per comparison, with two warmups.
The encoded V1 and mounted HTML hashes matched, and typing at the end worked.
Median editor creation measured 227.10 versus 205.25 ms, then 201.65 versus
198.35 ms. The total through mount in the second comparison was nearly
unchanged at 219.35 versus 219.00 ms. This avoids temporary allocations
during initial creation. It does not reduce the records decoded on reopen.

### Pasting across a quote boundary

The compact experiment previously disconnected with `Paste does not match
selected text` after a local paste crossed from a quote to a paragraph or
back. The default adapter already handled this case. The experiment now
checks the paragraph and wrapper retained by the core before joining the
two text streams.

Run `node scripts/check-sparse-paragraphs.mjs dist` and repeat with
`--retained-paste`. Both directions cover bold inline and multi-paragraph
paste, a concurrent edit in the suffix, author undo and redo, peer undo,
and reopening after synchronization in both orders.

Run `node scripts/check-sparse-keys.mjs dist --leave-quote-paste` and repeat
with `--sparse`. Chromium 151, Firefox 153 and WebKit 26.5 passed the
two-editor case leaving a quote with a multi-paragraph selection. These
checks use the editor's copy and paste handlers with a shared DataTransfer
and verify the rendered paragraphs, quote boundaries, formatting and peer
typing through independent history. They do not exercise the OS clipboard.
This repair changes only the private experiment and its diagnostics.

### Shift+Enter over selected text

Replacing selected text with a hard break now takes one undo in the core.
If a plugin rejects the break, the selection and text remain intact.
The compact reader also needs the exact insertion offset when deletion
joins two paragraphs. The core now supplies that mapping for a break
that preserves surrounding text.

Run `node scripts/check-sparse-paragraphs.mjs dist` with and without
`--retained-paste` after building. Both adapters preserved a concurrent
insertion in the suffix through author undo, redo, peer undo and reopening
in both synchronization orders, within one paragraph and across two.
Run `node scripts/check-sparse-keys.mjs dist --breaks` with and without
`--sparse` for the backward keyboard selection within one paragraph.
Chromium 151, Firefox 153 and WebKit 26.5 verified the rendered line
break and both editors' text through undo and redo.

### Enter and typing across paragraphs

The same `--breaks` checks select text backwards across two paragraphs,
replace it using Enter or a typed character, then undo and redo on both
adapters in Chromium, Firefox and WebKit. The compact experiment now
recognizes a deletion followed by a structural split and preserves the
endpoint streams for typing across top-level paragraphs. Its shared
representation omits the temporary empty text caret before the surviving
suffix. The checks compare the reopened paragraph structure as well as text.

The Node checks above cover both synchronization orders with concurrent
typing in the suffix. Both adapters also exercise direct multiline
`insertPlainText` calls in the following checks.

### Plain-text paste with blank lines across independent paragraphs

A selection can join two paragraphs that started in separate Y.Text
streams. Pasting a newline, a word and a final newline used to disconnect
the default adapter when the second cut belonged to the other stream.
The writer now starts a separate split family at that cut. Within a
family, the reader still requires all offsets to belong to one stream.

The compact experiment plans the text edits and paragraph boundaries
before writing them in one Yjs transaction. This covers plain top-level
paragraphs. Mixed containers and arbitrary command batches remain outside
this experiment's evidence.

Run `node scripts/check-sparse-keys.mjs dist --multiline` with and without
`--sparse`. Chromium 151, Firefox 153 and WebKit 26.5 exercised the paste
handler with a synthetic plain-text clipboard event on a backward selection
and verified both views through undo and redo. Run
`node scripts/check-sparse-paragraphs.mjs dist` with and without
`--retained-paste` to include concurrent suffix edits, both delivery orders
and reopening. The cases include leading, middle and trailing blank lines.

### Copying a formatted phrase between writers

Run the same interaction on both adapters with a local library build.

```sh
node scripts/check-sparse-keys.mjs dist --phrase-paste
node scripts/check-sparse-keys.mjs dist --phrase-paste --sparse
```

Select `-chicken stock` backward inside bold, centered prose. Copy it from
writer A and paste after `concentrated` in writer B. The check requires
`Tare is the concentrated-chicken stock seasoning` in a single paragraph.
Typing immediately after the paste must put the character before the space.
After undoing that character, the other writer adds punctuation offline.
Both documents must agree on the text, emphasis and alignment through
independent undo and redo of the paste and punctuation. Cut the original
phrase and verify that the clipboard HTML has no paragraph or division
wrapper. Undo the cut and check both writers again.

Chromium 151 and Firefox 153 on Windows and WebKit 26.5 on Linux also
pasted the exact phrase into a standalone textarea and kept it bold in
a separate rich-text field. Windows WebKit used transferred clipboard
events. To exercise the native Linux WebKit clipboard, run each command
above under `xvfb-run -a env GDK_BACKEND=x11 FOUNTAIN_CLIPBOARD_HEADED=1 FOUNTAIN_CLIPBOARD_ENGINE=webkit`.

A separate Linux WebKit to LibreOffice Writer 24.2.7.2 check found that
wrapping a partial selection in a paragraph inserted an extra line break.
The cut marker also caused a line break until moved to an inline span.
For both copy and cut, pasting between `concentrated` and ` seasoning`
and reopening the saved ODT kept the exact sentence in one paragraph. Writer
assigned Strong Emphasis to the phrase. Its font metrics differed from
the browser's.

### Multiline plain-text paste across a quote boundary

The public adapter stayed connected when pasting from a quote into the
next paragraph. The compact adapter treated that replacement as a search
operation and disconnected. In the opposite direction it rejected the
batch of splits because the manuscript contained a wrapper.

The compact adapter now maps the original selection into the flat stream
index and checks the resulting container structure before editing. It
follows the core command's existing distinction. A selection starting
inside the quote keeps literal newlines in its paragraph. Starting in a
top-level paragraph creates separate paragraphs, including blank ones.

Run these checks against a local build, then repeat the two browser
commands with `--sparse` to exercise the private adapter.

```sh
node scripts/check-sparse-paragraphs.mjs dist
node scripts/check-sparse-paragraphs.mjs dist --retained-paste
node scripts/check-sparse-keys.mjs dist --multiline-into-quote
node scripts/check-sparse-keys.mjs dist --multiline-out-of-quote
```

Both delivery orders retained a concurrent suffix edit through undo,
redo and reopening. Chromium 151, Firefox 153 and WebKit 26.5 passed
both directions with a backward selection, synthetic clipboard events,
selection restoration and typing after redo. This covers a single quote
boundary. It does not establish arbitrary nested container support.

### Restoring the caret after Redo

In the compact experiment, redoing a multiline paste could put the next
character in the first paragraph even though both editors displayed the
right pasted text. Each local history entry now keeps relative text
positions from before and after the edit. Undo and Redo carry these
positions to the inverse entry. They stay local to the session. When
a position cannot be resolved, the adapter falls back to the current
selection mapping.

The `--multiline` browser checks above type immediately after both paste
and Redo, move the caret before Undo, and verify the restored selection
endpoints. Both adapters passed in Chromium 151, Firefox 153 and WebKit
26.5. The Node checks also insert a peer character before the selection,
verify the shifted endpoints in both delivery orders, and undo the peer
edit without losing text typed after Redo. These checks cover text
selections. They do not establish structural selection history parity.

### Image deletion and structural selection history

The compact experiment now uses the same stable references for structural
history and peer cursors. Deleting a selected top-level image hides its
stream until undo, preserving its identity and captions. Previously that
deletion disconnected the compact writer.

Run `node scripts/check-sparse-keys.mjs dist --captions` with and without
`--sparse`. In Chromium 151, Firefox 153 and WebKit 26.5 two authors edited
one caption. Clicking the image and pressing Delete removed the figure on
both sides. After moving the caret, Undo restored both captions and the
visible node selection. A second Delete removed only the selected figure.
The compact `--awareness` checks also passed in all three engines.

Run `node scripts/check-sparse-paragraphs.mjs dist` with and without
`--retained-paste`. Both adapters restored a selected image at its new
position after a peer inserted an earlier paragraph. They also restored
gap and whole-document selections, and the original cell anchor and head
after undoing a merge with concurrent typing in the last cell. These are
local history checks. Reopening verifies document content only.

### Manuscript transfer

Run `node scripts/check-sparse-migration.mjs dist` after building. The manuscript
case keeps a page break distinct from a horizontal rule, edits a heading beside
an HTML anchor while a peer edits another paragraph, then checks undo, redo,
reopening and transfer back to the standard adapter. Staged updates must use
the receiving editor's schema extensions. Both peers need the same adapter
revision and the page and anchor extensions for this case.

A private local EPUB check also compared the entire imported chapter body
(2,089 top-level blocks, 40 page breaks, 123 anchors) before and after a text
edit, undo, redo, compact reopen and transfer back. The initial Yjs snapshots
were 11,664,649 bytes standard and 4,744,415 bytes compact. These are sample
sizes for one manuscript. The check starts after EPUB import and excludes
package metadata, visual layout, opening latency and live room migration.

### Word heading and quote emphasis in compact rooms

The private adapter now stores explicit paragraph and heading emphasis separately
from inline marks and spacing. Without this field it rejected a document
imported from Word with a normal-weight heading and upright quote. Both
compact peers must use the revised adapter. Older prototypes can ignore the
field. This change does not modify the public retained format.

After building, run the following checks.

```sh
node scripts/check-sparse-migration.mjs dist
node scripts/check-sparse-keys.mjs dist --sparse --layout
node scripts/check-sparse-keys.mjs dist --structured-layout
```

The first check creates and imports a DOCX with normal, bold and italic
heading runs and an upright quotation. It transfers the document through the
public and compact adapters, changes heading emphasis while a peer types,
checks undo and redo, reopens the compact snapshot and returns to the public
adapter. It compares both blocks after another DOCX export and import.

The two browser checks passed in Chromium 151, Firefox 153 and WebKit 26.5.
Both peers retained computed weight 400 when converting a paragraph to a
heading, undoing and redoing the conversion. These checks cover browser
rendering and FountainJS document semantics. They do not measure opening speed
or verify rendering in Microsoft Word.

### Opening a formatted manuscript

Run `node scripts/compare-yjs-formats.mjs dist --sparse --layout --manuscript=local.epub`.
Use a trusted local EPUB with supported blocks. The harness flattens spine
bodies into a single editor with the package stylesheet. It checks both full
models against the imported body before and after a direct insertion near the
end, checks the visible text length change and compares rendered text hashes.
The report contains hashes and counts. Keep it local for private manuscripts.

Chromium 151.0.7922.34 on the same 2,089-block sample, milliseconds, medians
of ten alternating pairs after two discarded pairs per run. Deterministic seed
IDs differ from the transfer check above. Each adapter's snapshot hash matched
across both runs.

| Run | Adapter | Apply update | Build model | Open through layout | First insert through layout |
| --- | --- | ---: | ---: | ---: | ---: |
| Before | Standard | 179.25 | 238.70 | 694.05 | 196.80 |
| Before | Compact | 96.50 | 566.90 | 1023.05 | 16.20 |
| After | Standard | 154.15 | 207.95 | 619.75 | 181.60 |
| After | Compact | 80.65 | 110.35 | 464.35 | 15.60 |

The compact projection scanned the layout map once per paragraph. Counting
once per projection removed that repeated work. The standard control also
varied between runs. In the final run compact opened faster in all ten
measured pairs. Timing covers synchronous layout and excludes import, network,
paint and image decoding completion. This measures one document in the editor
harness. Book Studio startup, Tiptap performance on this book and production
migration safety remain separate questions.

### Repeatable room snapshots

For the [matched opening benchmark](PERFORMANCE.md#opening-a-shared-document),
build FountainJS with `pnpm build`. Install `@tiptap/core`, `@tiptap/pm`,
`@tiptap/starter-kit` and `@tiptap/extension-collaboration` at 2.27.3 and
`yjs` at 13.6.32 in a separate fixture directory. Run

```sh
# Compare stock retained, the public trusted V1 loader and Tiptap
node scripts/compare-yjs-formats.mjs dist --trusted-v1 --tiptap=path/to/fixture

# Compare stock retained, the private experiment and Tiptap
node scripts/compare-yjs-formats.mjs dist --sparse --tiptap=path/to/fixture
```

Add `--layout` to record opening and editing through synchronous layout.
See [the matched Chromium run](PERFORMANCE.md#opening-and-editing-5000-shared-paragraphs--2026-12-14).

The Node writer uses deterministic UUIDs only while creating the synthetic
fixture. The harness restores the real generator before opening peers.
Compare the SHA-256 snapshot hash for each adapter across builds before
attributing a timing difference to code. The bundle and harness hashes
identify the browser code and the measurement script separately.

A trial that skipped a redundant set for unsplit text reproduced all three
snapshot hashes. Retained model creation measured 48.50 ms both ways.
The trial was discarded. The [recorded run](yjs-opening-83847a0f.json)
uses the unchanged library at `83847a0f39f4b445c849bff2a0aed310f73deb1d`.
