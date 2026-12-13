# Cost of receiving a collaborative text edit

The 5,000-paragraph measurements on the merged runtime `829d8f22` put most of a receiving editor’s synchronous update time in the document model and collaboration adapter. The first and last paragraphs cost about the same. The measured control runs are below. Each cell is the median of 42 timed applications of a one-character edit, pooled from two fresh receivers with opposite run order. Pairs show the results of runs A and B.

| Receiver | Edit in first paragraph (ms) | Edit in last paragraph (ms) |
| --- | ---: | ---: |
| Yjs alone, Fountain room | 0.10 / 0.10 | 0.10 / 0.10 |
| Fountain model and collaboration adapter | 12.90 / 12.70 | 13.15 / 12.85 |
| Fountain model and mounted editor | 19.65 / 19.60 | 20.10 / 20.20 |
| Tiptap 2.27.3 and mounted editor | 1.20 / 1.30 | 0.95 / 0.90 |

The timer begins immediately before `Y.applyUpdate` and stops when it returns. The mounted Fountain receiver also records time between subscribers installed immediately before and after its EditorView. Those trial medians ranged from 6.0 to 6.6 ms in the controls. Browser paint, WebSocket delivery and the writer’s key handling fall outside this timer. The [two-peer live comparison](../README.md) measures the longer path.

At 100 paragraphs, the initial control recorded 0.7–0.8 ms for the Fountain model, 1.2–1.4 ms mounted and 0.3–0.4 ms for mounted Tiptap. The 5,000-paragraph results concern plain paragraphs under the pinned starter kits and their own collaboration formats. Richer documents, other browsers, mobile devices and deployed providers need their own measurements.

## Opening the room

Each 5,000-paragraph Fountain seed occupied about 7.93 MB as a Yjs update. Tiptap’s seed occupied 0.276 MB. Gzip on these specific updates yielded about 682 KB and 39 KB respectively. The median single-character update was 122 bytes in Fountain and 22 bytes in Tiptap. These are payload sizes before any application transport framing.

The Fountain seed decoded to 145,008 Yjs Item records, including 55,000 under the node registry, 45,000 under text streams and 20,000 under node identities. Tiptap’s document fragment held 15,000. Those counts identify where to investigate. Each item can encode a different number of bytes.

In four fresh mounted receivers per engine, applying the full seed to an empty Y.Doc took 167–214 ms for Fountain and 18–22 ms for Tiptap. Constructing the editor and attaching its view then took 154–193 ms for Fountain and 32–36 ms for Tiptap. The payload was already in memory, and browser layout or paint could continue afterward. [Fresh-open observations](fresh-open/report.json).

### Immutable model construction

A local comparison against `b6defc56` on Chromium 151.0.7922.34 alternated
12 measured samples per version after two warmups. It checked identical
serialized output. For a fresh StarterKit schema and 5,000 paragraphs of
plain text, the median time inside `schema.nodeFromJSON` fell from 22.85 ms
to 16.25 ms. The observed heap increase while holding the document fell
from approximately 1.17 MB to 0.78 MB. The probe requested garbage collection
before and after each sample and measured the browser's used JavaScript heap.
This includes the document's schema and other retained allocations.

For the separate collaboration measurement, each sample applied the same
saved update identified below to a fresh Y.Doc before timing `createEditor`.
Medians were 52.55 and 51.30 ms with substantial overlap between samples.
The stronger isolated model result does not establish a comparable speedup
for opening a mounted collaboration room. No wire fields were removed.

### Reading the retained tree directly

On 2026-12-12 the local Chromium 151.0.7922.34 probe compared the reader at
`a1eeba7e` with direct construction of the projected children. Both read the
same 5,000-paragraph update (SHA-256
`abd29685d0403cd33e16b138bde2f976cbb6f6af7dd86fd34bdc0638495a60f1`).
The timer covered only `RetainedNodeStore.project()`. The two readers
produced identical serialized projections with no issues.

| Alternating reads per implementation | Previous median | Direct median |
| --- | ---: | ---: |
| Same decoded room, 30 after four warmups | 10.1 ms | 6.7 ms |
| Freshly decoded room each time, 12 after two warmups | 11.7 ms | 10.95 ms |

Fresh observations varied from 7.4 to 21.7 ms and 5.7 to 36.2 ms respectively.
These measurements leave the full cold-opening gap unresolved. Yjs decoding,
text projection, editor setup and rendering fall outside this timer.
A separate saved room with split history opened in two mounted editors in
Chromium, Firefox and WebKit. The peers synchronized typing, undo and redo.

### Opening a fully connected retained tree

The 2026-12-12 replay compared `8dff8f9b` with the same source plus
`src/yjs/retained-nodes.ts` Git blob `1fb0caa4af9cb6d649ac77579580d6a950489214`.
The reader validates every record and follows active placements from the root.
When that walk reaches every node and there are no deletions, it can skip
building a second graph to resolve disconnected cycles. Rooms with missing
placements, unreachable records or deletions still use the recovery pass.

Chromium 151.0.7922.34, Tiptap 2.27.3 and Yjs 13.6.32. The control ran
Fountain first. The candidate ran Tiptap first using the control's saved
V1 seeds and keystrokes via `FOUNTAIN_REPLAY_INPUT`. Both used `run.mjs`
with 5,000 paragraphs. The runner verified all 24 edits per receiver,
the final JSON and state vector, and live text in the mounted receivers.
The table shows medians over four mounted receivers per editor in each run.
The combined column takes the median of each trial's sum.

| Run | Apply seed (ms) | Construct mounted editor (ms) | Combined (ms) |
| --- | ---: | ---: | ---: |
| Control FountainJS | 180.6 | 159.8 | 364.4 |
| Control Tiptap | 19.4 | 35.9 | 55.3 |
| Candidate FountainJS | 148.9 | 137.1 | 286.1 |
| Candidate Tiptap | 20.5 | 40.0 | 60.5 |

The Fountain model-only portion of mounted construction measured 113.0 ms
in the control and 99.1 ms in the candidate. The change runs after seed
application. Variation in seed time and in the unchanged Tiptap control
means the combined difference cannot be attributed to the reader alone.
The timings exclude network, checkpoint admission and paint.

Control browser bundle SHA-256 `41987a7361726e9c99510b29eed624395165ddb925383222443c80f552482a3e`

- FountainJS combined samples (ms) 416.7, 317.1, 411.7, 305.0

- Tiptap combined samples (ms) 52.6, 58.0, 51.2, 64.5

Candidate browser bundle SHA-256 `11a9e164c57317bd380a71a453ebd765b7296b4c10a977bbf861b7cebcc48b59`

- FountainJS combined samples (ms) 302.6, 279.1, 282.7, 289.6

- Tiptap combined samples (ms) 57.7, 65.7, 63.1, 57.8

### Matched browser comparison on `c641449`

Fountain and Tiptap 2.27.3 each created the same 5,000-paragraph document in
Chromium 151. Each reader used the native seed from its own engine. The
following medians cover four freshly mounted receivers per engine.

| Editor | V1 seed bytes | V1 seed apply | Editor and view construction | Combined |
| --- | ---: | ---: | ---: | ---: |
| Fountain `c641449` | 7,008,219 | 163.0 ms | 165.7 ms | 328.7 ms |
| Tiptap 2.27.3 | 275,589 | 20.3 ms | 35.4 ms | 55.4 ms |

Each of the 20 raw, model and mounted receivers also replayed 24 captured
keyboard edits and matched the writer's final document and state vector.
These timings start with the seed in memory and exclude the checkpoint
authority, transport and paint. [Results and browser fingerprints](current-open-c641449.json).

### Matched browser comparison on `f3a45fe6`

Both editors created the same 5,000 plain paragraphs with their pinned
starter kits. Chromium 151 used each editor's native Yjs V1 seed. The second
run reversed editor order and replayed the same captured bytes. Each table
cell shows the median of four newly mounted receivers per editor and run.

| Order | FountainJS `f3a45fe6` | Tiptap 2.27.3 |
| --- | ---: | ---: |
| FountainJS first | 266.0 ms | 51.9 ms |
| Tiptap first | 254.1 ms | 52.0 ms |

Each timing combines applying the in-memory seed with constructing the
editor and its view. FountainJS spent 131–139 ms applying the seed and
122–127 ms constructing and mounting the editor, using the component medians.
The FountainJS seed measured 6.38 MB (about 512 KB gzip). The corresponding
Tiptap seeds measured 261–276 KB (about 39 KB gzip). The 40 fresh receivers
replayed 24 edits apiece and matched their writer's final document and state
vector. The mounted receivers also checked each visible edit. The timings
exclude fetch, checkpoint admission, transport and paint. Large-room opening
remains a performance gap on this fixture. [Samples, hashes and versions](current-open-f3a45fe6.json).

Use the comparison fixture's pinned [manifest](../package.json) and
[lockfile](../pnpm-lock.yaml). For a local `dist` run, the three development
tarballs can be omitted from the copied manifest and the lockfile's importer
dependencies. The remaining package resolutions can then be installed with
`pnpm install --frozen-lockfile`. Copy `index.html`, `consumer.js`, and
`run.mjs` into that workspace. With `FOUNTAIN_REPLAY_DIST` and
`FOUNTAIN_REPLAY_PACKAGE` set as below, run `node run.mjs fountain-first 5000`.
Then set `FOUNTAIN_REPLAY_INPUT` to `fountain-first/captures` and
`FOUNTAIN_REPLAY_FIRST_ENGINE` to `tiptap` and run
`node run.mjs tiptap-first 5000`.

### Opening the same shared document with a virtualized view

Both modes opened the same 5,000-paragraph retained Yjs snapshot in the same
650-pixel scroll pane. The medians use four alternating runs per mode in
Chromium 151.0.7922.34.

| View | Paragraphs mounted | View construction | First task after an animation frame |
| --- | ---: | ---: | ---: |
| Full | 5,000 | 35.6 ms | 333.8 ms |
| Virtualized | 56 | 7.8 ms | 274.1 ms |

The frame measurement starts before applying the update, with the original
bytes already in memory. Applying that update and constructing the editor model
still took a combined 256–264 ms in the two modes using the component medians.
This comparison isolates a rendering option within FountainJS. It leaves the
matched Tiptap opening result above open.

The test also exposed a scroll defect. Ctrl+End moved the selection correctly
but estimated space changed as the newly visible blocks mounted, pushing the
last paragraph out of the pane. The repaired view keeps the paragraph visible
after remeasurement. Native typing at that endpoint reached a peer and survived
collaboration undo and redo in Chromium, Firefox, and WebKit.
[Samples and build fingerprints](virtual-opening/evidence.json).

Run from the repository root with the browser binaries already installed.
The first command generates a synthetic retained snapshot with the same
paragraphs. Its Yjs identities can differ from those in the recorded snapshot.

```powershell
pnpm build
$env:FOUNTAIN_SAVE_ADMISSION_FIXTURE = '1'
node artifacts/remote-typing-comparison-20261118/replay/checkpoint-join.mjs dist seed artifacts/virtual-opening-fixtures/generation.json
Remove-Item Env:FOUNTAIN_SAVE_ADMISSION_FIXTURE
node artifacts/remote-typing-comparison-20261118/replay/virtual-opening/run.mjs artifacts/virtual-opening-fixtures/snapshot-5000.bin artifacts/virtual-opening-results chromium
```

Use `firefox` or `webkit` for the corresponding native smoke test.

### Matched mounted opening on `58945482`

Chromium 151.0.7922.34 replayed the archived `6a943a22` V1 rooms and
24 character updates at the first and last paragraphs. FountainJS
`58945482255c702a55af67a87a448ac6601cc48c` and Tiptap 2.27.3 used Yjs
13.6.32. All 40 receivers matched the expected document and state vector.
The 16 mounted receivers also matched the edited paragraph in the DOM
after every character.

| First engine | Receiver | Apply snapshot | Create and mount | Total opening | Remote character |
| --- | --- | ---: | ---: | ---: | ---: |
| Fountain | Fountain | 151.00 ms | 104.50 ms | 256.25 ms | 2.95 ms |
| Fountain | Tiptap | 25.85 ms | 43.95 ms | 67.90 ms | 1.10 ms |
| Tiptap | Fountain | 161.70 ms | 115.90 ms | 277.35 ms | 2.60 ms |
| Tiptap | Tiptap | 22.05 ms | 36.20 ms | 58.25 ms | 1.10 ms |

Each opening column is a separate median over four fresh mounted receivers.
The remote character timing excludes three warm-ups per receiver. The timer
covers synchronous work with input bytes in memory. It excludes transport,
checkpoint verification and paint. Applying the snapshot accounted for the
largest gap in both orders. Each Fountain room contained 90,010 Yjs items
and each Tiptap room contained 15,000. Different machine load between
revisions limits conclusions about changes since the previous run.

[Paired results and fingerprints](opening-58945482.json) and
[raw browser reports](opening-58945482.zip) reuse the
[archived inputs](opening-6a943a22.zip). Check both run orders against the
earlier workload and verify each room independently from this directory.

```sh
python -m zipfile -e opening-58945482.zip saved-5894
python -m zipfile -e opening-6a943a22.zip saved-6a94
node paired-opening.mjs saved-5894/fountain/report.json saved-5894/tiptap/report.json opening-6a943a22.json
node verify-opening-inputs.mjs opening-58945482.json saved-6a94/captures
```

### Matched mounted opening on `6a943a22`

This run used Chromium 151.0.7922.34, FountainJS
`6a943a2203c1cf938f7873925a7a11e056db9e10`, Tiptap 2.27.3 and Yjs 13.6.32.
The first run created separate native V1 rooms for typing at the first
and last paragraphs. The second reversed editor order and used the exact
same snapshots and 24 keyboard updates for each room.

| First engine | Receiver | Apply snapshot | Create and mount editor | Total opening | Remote character |
| --- | --- | ---: | ---: | ---: | ---: |
| Fountain | Fountain | 175.55 ms | 133.80 ms | 316.75 ms | 3.55 ms |
| Fountain | Tiptap | 25.95 ms | 39.50 ms | 64.85 ms | 2.00 ms |
| Tiptap | Fountain | 150.65 ms | 120.70 ms | 271.35 ms | 4.00 ms |
| Tiptap | Tiptap | 26.00 ms | 45.70 ms | 71.70 ms | 1.70 ms |

Each opening column reports its own median across four mounted receivers
per row. Remote character medians exclude three warm-up edits per receiver.
The timers exclude network and paint. All 40 receivers matched the writer's
document and state vector. All 16 mounted receivers also checked each edit
in the DOM. Even after excluding snapshot application, creating and mounting
the editor took longer in FountainJS in both orders.

Each Fountain snapshot had 90,010 Yjs items, including 45,000 in the node
registry and 25,000 in text streams. Each Tiptap snapshot had 15,000.
These counts identify where the records live. They do not measure the
individual cost of each record or show which can safely be removed.

[Paired summary](opening-6a943a22.json) and [inputs and raw reports](opening-6a943a22.zip).
Run the following in this directory. The second command recomputes the
medians and checks the workloads. The third checks the snapshot, update
and document hashes, counts the records and replays the edits through Yjs
to verify each final state vector.

```sh
python -m zipfile -e opening-6a943a22.zip saved-6a94
node paired-opening.mjs saved-6a94/fountain/report.json saved-6a94/tiptap/report.json opening-6a943a22.json
node verify-opening-inputs.mjs opening-6a943a22.json saved-6a94/captures
```

To repeat the browser run, use the isolated workspace procedure below
with `saved-6a94/captures`, the revision above and the matching build
directory. Run both orders against those captures.

### Matched mounted opening on `188e55b3`

Chromium 151.0.7922.34, FountainJS `188e55b35ba6f9b20240cc4b33b905673193bf34`,
Tiptap 2.27.3 and Yjs 13.6.32. The first run created fresh native rooms.
The reversed run replayed the identical V1 updates for each editor. Writers
typed 24 characters at paragraph 0 and paragraph 4,999 in separate rooms.
Each receiver matched its writer's final JSON and Yjs state vector. Mounted
receivers also checked the edited paragraph in the DOM after each character.

| First engine | Receiver | Apply seed | Apply through mount | Remote character |
| --- | --- | ---: | ---: | ---: |
| Fountain | Fountain | 150.75 ms | 261.35 ms | 2.40 ms |
| Fountain | Tiptap | 18.25 ms | 65.15 ms | 1.20 ms |
| Tiptap | Fountain | 174.45 ms | 314.35 ms | 2.60 ms |
| Tiptap | Tiptap | 21.90 ms | 71.95 ms | 1.20 ms |

Opening uses four fresh mounted receivers per row. Remote edit medians
pool the last 21 updates per receiver. These measurements exclude network
and paint. Different seeds and machine load prevent attributing changes
from earlier runs to any individual optimization.

Both Fountain seeds contain 90,010 Yjs records. Of these, 45,000 belong
to the node registry, 25,000 to text streams, 10,000 to placements and
5,000 each to text ownership and style definitions. Each Tiptap seed has
15,000 records. Counts describe this plain-text workload. They do not
establish that any particular record can safely be removed.

[Paired summary](opening-188e55b3.json) and [synthetic inputs and raw reports](opening-188e55b3.zip).
Verify the archived reports from this directory with the following commands.

```sh
python -m zipfile -e opening-188e55b3.zip saved-188
node paired-opening.mjs saved-188/fountain/report.json saved-188/tiptap/report.json opening-188e55b3.json
```

For a fresh replay, use the isolated environment described below, supply
the absolute build directory in `FOUNTAIN_REPLAY_DIST` and the revision in
`FOUNTAIN_REPLAY_PACKAGE`, and extract the archive in the replay workspace.

```powershell
$env:FOUNTAIN_REPLAY_INPUT = 'saved-188/captures'
$env:FOUNTAIN_REPLAY_SEED_CODEC = 'v1'
$env:FOUNTAIN_REPLAY_FIRST_ENGINE = 'fountain'
node run.mjs forward 5000
$env:FOUNTAIN_REPLAY_FIRST_ENGINE = 'tiptap'
node run.mjs reverse 5000
node paired-opening.mjs forward/report.json reverse/report.json opening-188e55b3.json
```

### Matched mounted opening on `f55b9d9e`

Chromium 151.0.7922.34 replayed the exact `b4e10577` inputs with the
FountainJS build at `f55b9d9ebae0342423ec9f318346e50a65516887`, Tiptap
2.27.3 and Yjs 13.6.32. Each editor reopened its own native rooms.
Forty fresh receivers checked the final JSON and state vector. All sixteen
mounted trials checked the edited DOM after every character.

| First engine | Receiver | Apply seed | Model setup | View mount | Apply through mount | Remote character |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Fountain | Fountain | 151.30 ms | 79.85 ms | 42.05 ms | 283.80 ms | 2.50 ms |
| Fountain | Tiptap | 23.90 ms | combined | combined | 66.50 ms | 1.30 ms |
| Tiptap | Fountain | 154.35 ms | 72.40 ms | 43.85 ms | 269.40 ms | 2.40 ms |
| Tiptap | Tiptap | 31.30 ms | combined | combined | 72.90 ms | 1.20 ms |

Each column uses its own median. The timer excludes transport and paint.
Fountain's model timing includes extension setup. Tiptap constructs its
model and view together. Both editors had slower opening medians than in
the earlier run. Machine load can vary and these runs cannot isolate the
effect of any single code change. Applying the saved Yjs update still costs
more than Tiptap's complete synchronous opening in this fixture.

[Summary and build fingerprints](opening-f55b9d9e.json) and
[synthetic inputs and raw reports](opening-f55b9d9e.zip). From this directory,
check the reports against the earlier workload without running a browser.

```sh
python -m zipfile -e opening-f55b9d9e.zip saved
node paired-opening.mjs saved/fountain/report.json saved/tiptap/report.json opening-b4e10577.json
```

To measure another build, use the isolated replay environment below.
Set `FOUNTAIN_REPLAY_DIST` to the absolute library build directory and
`FOUNTAIN_REPLAY_PACKAGE` to the source revision that produced it. Keep
the seed codec at V1. Use fresh output directories.

```powershell
$env:FOUNTAIN_REPLAY_INPUT = 'saved/captures'
$env:FOUNTAIN_REPLAY_FIRST_ENGINE = 'fountain'
node run.mjs forward 5000
$env:FOUNTAIN_REPLAY_FIRST_ENGINE = 'tiptap'
node run.mjs reverse 5000
node paired-opening.mjs forward/report.json reverse/report.json opening-f55b9d9e.json
```

### Matched mounted opening on `b4e10577`

Chromium 151.0.7922.34 used Tiptap 2.27.3, Yjs 13.6.32 and FountainJS
`b4e105779b68d8ee485d370510f14a3d74b5ff0d`. The second run reversed editor
order and replayed the first run's captured bytes for each editor. Both
writers typed 24 characters at the first and last paragraphs in separate
5,000-paragraph rooms. Each receiver checked the final JSON and Yjs state
vector against its writer. Mounted receivers also checked every edit in the DOM.

| First engine | Receiver | Apply seed | Apply through mount | Remote character |
| --- | --- | ---: | ---: | ---: |
| Fountain | Fountain | 127.40 ms | 227.35 ms | 2.40 ms |
| Fountain | Tiptap | 18.95 ms | 53.70 ms | 1.10 ms |
| Tiptap | Fountain | 143.05 ms | 272.25 ms | 3.00 ms |
| Tiptap | Tiptap | 19.45 ms | 56.55 ms | 1.30 ms |

Opening medians use four fresh mounted receivers per row. Each total sums
seed application and synchronous editor setup within a trial before taking
the median. Remote edits pool the final 21 updates per receiver. These
timings exclude transport and paint. They measure separate native room
representations. Host load varied between runs.

[Build hash, input hashes and individual startup samples](opening-b4e10577.json).
To regenerate, use the replay environment below with the built library
selected via `FOUNTAIN_REPLAY_DIST` and its revision via `FOUNTAIN_REPLAY_PACKAGE`.
Start with the input and engine order variables unset.

```powershell
node run.mjs forward 5000
$env:FOUNTAIN_REPLAY_INPUT = 'forward/captures'
$env:FOUNTAIN_REPLAY_FIRST_ENGINE = 'tiptap'
node run.mjs reverse 5000
node paired-opening.mjs forward/report.json reverse/report.json
```

### Cold-open profile on `581cb87`

The replay now times Fountain model construction, including extension
composition and room attachment, separately from the EditorView constructor.
In the first four mounted 5,000-paragraph receivers the median times were
207.8 ms to apply the saved update, 151.7 ms to construct the model and
40.3 ms to construct the view. Later controls varied. These timings exclude
the fetch, browser paint and hosted transport.

Two Chromium model-only profiles sampled 150–158 ms inclusive in the
canonical read, including 69–74 ms in retained node projection and
41–43 ms in text projection. An experiment reduced intermediate metadata
collections, reused cycle traversal state and reused validated text styles.
Its median model-only time ranged from 140.6 to 152.3 ms across two runs.
The three exact-build controls ranged from 140.9 to 164.5 ms. Mounted
results also overlapped, so the changes were dropped. [Experiment diff](room-projection-experiment.patch).

The next comparison converted only the saved seeds from Yjs V1 to V2.
Both codecs used the same browser bundle, source documents and 24 original
V1 keystroke updates. Each row shows the median across four mounted
receivers in Chromium 151 with Tiptap 2.27.3 and Yjs 13.6.32.

| Editor | Saved seed bytes, V1 → V2 | Apply saved seed, V1 → V2 | Construct mounted editor, V1 → V2 |
| --- | ---: | ---: | ---: |
| Fountain `581cb87` | 7.92–7.93 MB → 7.09–7.11 MB | 190.1 → 184.3 ms | 189.8 → 208.8 ms |
| Tiptap 2.27.3 | 275,589 → 178,932 | 24.7 → 19.5 ms | 39.3 → 40.7 ms |

All receivers matched the final document and Yjs state vector. Fresh
writers on `581cb87` also produced 7,933,931-byte Fountain seeds in both edit
positions. For these fixtures V2 saves about 10% of Fountain's raw seed
bytes. The decode samples overlap and the underlying number of retained
records remains the same. Fountain still reads and writes its existing
room format. [Samples and exact bundle fingerprints](cold-room-results.json).

To repeat the codec comparison, set `FOUNTAIN_REPLAY_PACKAGE` to the full
`581cb87` commit, set `FOUNTAIN_REPLAY_DIST` to its built package and set
`FOUNTAIN_REPLAY_INPUT` to the extracted `parent-a/captures` directory.
Run each codec in a fresh output directory.

```powershell
$env:FOUNTAIN_REPLAY_SEED_CODEC = 'v1'
node run.mjs seed-v1 5000
$env:FOUNTAIN_REPLAY_SEED_CODEC = 'v2'
node run.mjs seed-v2 5000
```

### Empty mark registers

The retained node writer now skips the optional mark register when its
validated list is empty. Retained readers already treat a missing register
as an empty list. Nonempty marks still use the existing register and older
rooms with explicit empty lists reopen through the same reader.

| Fresh 5,000-paragraph room | Before | With empty mark registers omitted |
| --- | ---: | ---: |
| Uncompressed Yjs V1 seed | 7,933,931 bytes | 7,723,541 bytes |
| Gzip size across the two captures | 681,573–682,230 bytes | 618,580–619,548 bytes |
| Yjs Item records | 145,008 | 135,008 |

Chromium 151 replayed the previous and current editor's native keyboard
updates across versions in both directions. All 24 Fountain receivers
matched the original document and exact Yjs state vector after 576 total
updates. A headless Node check also exercised concurrent typing and marks,
author-local undo/redo and exact reopening with each build as the seeding
peer. [Room and build fingerprints](sparse-mark-results.json).

The uncompressed seed is 2.7% smaller. This is a measured storage change
and leaves startup performance open. In the new seed, re-encoding each Yjs
Item accounts for all but 11 bytes. Placements and reserved identities
account for 2.52 MB across 30,000 Items. Native text formatting accounts
for another 0.99 MB across 30,000 Items. Those figures identify the larger
remaining structures.

### One plain run per fresh stream

A new stream containing one plain text run now writes its validated style
reference alone. That style already contains the run identity and empty mark
order. The ordinary edit path still writes explicit changes, and streams
initialized with marks, text attributes or multiple runs keep their explicit
fields. Both readers resolve the style reference through the existing codec.

| Fresh 5,000-paragraph room | Empty node marks omitted | Plain text seed compacted |
| --- | ---: | ---: |
| Uncompressed Yjs V1 update | 7,723,541 bytes | 7,008,219 bytes |
| Gzip bytes across the two captures | 618,580–619,548 | 532,306–532,342 |
| Yjs Items | 135,008 | 115,008 |
| Yjs text formatting Items | 30,000 | 10,000 |

The four-way Chromium replay used both exact reader builds and both seed
representations. All 48 Fountain receivers matched the final document and
exact Yjs state vector after 24 updates each. The mounted and model readers
also checked each edit as it arrived. Mixed-build Node checks covered
concurrent editing, formatting, splitting, author undo and redo, and exact
reopen. [Captures and build fingerprints](plain-seed-results.json).

In four mounted readers per cell, the current runtime's median in-memory
seed apply was 185.0 ms for the previous representation and 183.4 ms for
the compact one. On the previous runtime it was 194.7 ms and 167.3 ms,
respectively. Decoder samples vary and the current mounted editor still
takes 176.8 ms after applying the compact seed. The storage savings are
reproducible on this fixture. Large-room opening remains a performance gap.

### One identity per fresh node and its first placement

A fresh node uses its private ID for its first placement token. A move
allocates a new token as before. Readers already resolve placement tokens
and node IDs through the existing representation.

| Fresh 5,000-paragraph room | Before | Shared initial identity |
| --- | ---: | ---: |
| Raw Yjs V1 seed | 7,008,219 bytes | 6,383,878 bytes |
| Gzip (level 9) | 530,287–530,291 bytes | 509,501 bytes |
| Yjs Items | 115,008 | 105,008 |

Across the two native-capture runs the median combined in-memory opening
time measured 328.7 ms and 304.2 ms in Chromium. Alternating controls
would be needed to attribute the timing difference to the layout of the seed.
The storage measurements are exact for the two native captures per build.

All 24 mixed-build Chromium receivers replayed 24 actual keyboard edits
each and matched the final document and Yjs state vector. A separate
cross-build check exercised concurrent reordering and typing, author undo
and redo, splitting, and continued editing after an exact checkpoint
reopen in both directions. The 1,002 Yjs unit cases, strict TypeScript and
the existing package budgets passed.
[Build fingerprints and raw measurements](initial-placement-results.json).

Run `verify-initial-placement.mjs <previous-dist> <current-dist>` with Node
from the repository. For Chromium, use the existing `run.mjs` with each
build as a writer. Swap their capture directories with
`FOUNTAIN_REPLAY_INPUT` to verify the previous reader with the compact
seed and the current reader with the previous seed.

An independent attempt to skip editing indexes in transient checkpoint
readers recorded 1,051 and 1,097 ms against 1,042 and 1,060 ms in opposite
run orders. That implementation was discarded.

### Nodes created after a room opens

The same initial-placement rule applies when an editor inserts a block,
splits a paragraph or wraps existing content. Each creation and each move
reserves one identity and one child slot before the transaction writes.

A single 500-paragraph insertion into an existing room produced a
688,215-byte update, down from 762,438 bytes. It added 1,000 identity
records, down from 2,000. Each reader used the opposite build and matched
the full document and state vector. In the separate 1,000-paragraph
endurance workload, 24 typing, formatting and structural-edit cycles
added 72 identity records instead of 108. Each run restored three
checkpoints, relayed 1,152 updates and finished with the same model hash.

The 1,002 Yjs unit cases and six recorded browser journeys passed.
Chromium, Firefox and WebKit each verified that offline paragraph splits
and competing wraps preserved peer text and allowed continued editing.
The package build and existing size checks passed.
[Build fingerprints, sizes and verification](edited-placement-results.json).

The existing demo's inline comment becomes orphaned when an offline split
cuts across its annotated text while a peer edits that text. A matched
Chromium screenshot showed the same orphan on both builds. Comment-anchor
recovery is open for this workflow.

To rerun the endurance check on each installed build, use
`node --expose-gc scripts/diagnose-yjs-endurance.mjs --package-root <package> --sizes 1000 --cycles 24 --checkpoint-every 8 --output <result>`.
For the bulk check, append 500 paragraphs to a one-paragraph document in
one transaction. Measure the Yjs update against the starting state vector
and apply it to a peer on the other build.

### Joining through a verified checkpoint

Checkpoint admission used to load the archive in isolation, replay it into
another isolated document, and capture and verify that second copy before
checking the draft. Commit `9018dfe` first reused the verified replay for
clients without local updates or a different shared-root inventory. It still
checked the live schema and structured attributes before checking the draft,
and checked the live Yjs state and document options before installation.

| 5,000-paragraph join in Node 24.22.3 | Time until connected |
| --- | ---: |
| `af813e8`, first run, fresh client median | 2,380.7 ms |
| `af813e8`, repeated, fresh client median | 2,450.6 ms |
| Reuse verified replay, fresh client median | 1,342.5 ms |
| Reuse verified replay, client with an extra empty root | 2,424.6 ms |
| Later paired run, `af813e8` → reuse verified replay, fresh client medians | 2,918.2 → 1,713.6 ms |
| Final build, paired with `af813e8`, fresh client medians | 2,962.8 → 1,356.4 ms |

The measured fresh-client difference is 41–54%. Each median covers three fresh clients
with the same 6,998,219-byte checkpoint. Each run also exercised one client
that declared an extra empty root and took the merge path. The timer includes
headless editor creation, checkpoint validation and connection to a local
provider stub. It excludes hosted transport and the DOM. Each run checked all
paragraphs, the exact checkpoint state vector, root preservation and a
successful first transaction. [Timings and build fingerprints](checkpoint-join-results.json).

Nine browser checks exercised the change against the local SQLite authority
in Chromium, Firefox and WebKit. They covered a freeze during binding, a
newer binding acknowledgement, and preservation of refreshed peer edits
through author undo, redo and a durable save. The final build also
verified the incomplete-checkpoint error code and repeated the reconnect
and save workflow in all three browsers.

To repeat the run, execute [checkpoint-join.mjs](checkpoint-join.mjs) from
the repository with `node --expose-gc`. Pass the built package directory,
the commit ID and the result JSON path. Set
`FOUNTAIN_SAVE_ADMISSION_FIXTURE=1` for the first invocation to generate
the synthetic checkpoint beside the results. Then clear the variable and
write subsequent result files to the same directory so they reuse those bytes.

### Reconnect to a verified checkpoint

A client with an empty application map or the same complete wire state now
reuses the verified replay if the incoming shared-root types match. An older
client still merges with the archive in isolation. If the merge yields the
exact verified bytes, it needs no second checkpoint capture. A divergent
merge still gets the full capture and validation. The full-byte comparison
includes deletions, which a Yjs state vector cannot distinguish.

| 5,000-paragraph join or reconnect | `9018dfe` | `9018dfe`, repeated | Reuse verified checkpoint |
| --- | ---: | ---: | ---: |
| Fresh client with an empty application map | 2,529.5 ms | 2,532.2 ms | 1,383.7 ms |
| Client already holding the acknowledged checkpoint | 2,833.5 ms | 2,980.2 ms | 1,595.6 ms |
| Client one server edit behind | 2,864.5 ms | 2,965.5 ms | 1,999.4 ms |

Each cell is the median of three clients in headless Node 24.22.3. The runs
used two identical checkpoint inputs across all builds. They checked the
resulting document, the Yjs state vector and the first edit after joining.
A separate run in each build preserved an unsynced local edit through the
full merge. The tests also preserve an offline deletion whose state vector
matched the archive. [Timings and build fingerprints](checkpoint-reconnect-results.json).

Use the preceding benchmark commands with `FOUNTAIN_ADMISSION_RECONNECT=1`.
Set it for both the fixture generation and subsequent measurements.

### Reconnect with unsynced local edits

A divergent merge still replays its complete update into a separate Yjs
document. The replay checks the room identity, portable document, shared-root
inventory and wire bytes before admission. The editor can use the checked
projection directly, including the structured attribute overlay. Creating
a durable checkpoint still carries its archive checksums. Both builds
reproduced the exact manifest and update bytes from the same 5,000-paragraph
source.

| 5,000-paragraph reconnect | `a18cd0b` | `a18cd0b`, repeated | Reuse the checked merge projection |
| --- | ---: | ---: | ---: |
| One unsynced local edit | 2,917.0 ms | 3,005.3 ms | 2,409.9 ms |
| One unsynced local edit and a newer server edit | 2,881.4 ms | 2,927.3 ms | 2,355.5 ms |

Each cell is the median of three headless Node 24.22.3 reconnects on the same
two checkpoints. The benchmark checked every paragraph and the first edit
after reconnect. Tests also merged independent changes to structured
attributes in both default and custom shared maps. Use
`FOUNTAIN_ADMISSION_OFFLINE=1` with the checkpoint benchmark to reproduce
these divergent cases. [Samples and build fingerprints](checkpoint-offline-results.json).

### Persisting a verified checkpoint

The checkpoint verifier now compares byte views with a direct loop. Its
guards still check lengths and every byte needed to prove equality.

On Node 24.22.3 with the local SQLite authority, median time from submitting
a single-character update to saving the next verified checkpoint for a
5,000-paragraph room fell from **1,791.8 ms to 1,531.8 ms**. Each build ran
twice in opposite order, with three timed writes and one warm-up per run.
Both builds received the same initial checkpoint and update bytes. They
produced identical checkpoint hashes at every revision, preserved the
revision on a duplicate update, and reopened the final document exactly.
A Chromium check also exercised author undo and redo followed by a SQLite
save. [Timings, input identity and build fingerprints](checkpoint-write-results.json).

To reproduce, build the authority fixture in separate checkouts of the
baseline and candidate with `node artifacts/build-yjs-authority-admission-20261107.mjs`.
Generate the benchmark's `snapshot-5000` checkpoint using the earlier
`checkpoint-join.mjs` commands. Run [authority-write.mjs](authority-write.mjs)
with the baseline build directory and source ID, the candidate build directory
and source ID, the checkpoint file stem and the output JSON path.

The default capture now checks the isolated replay once after hashing. Host
validation callbacks still trigger a check both before and after hashing,
and capture always checks the live source before returning. In a follow-up
test on Node 24.24.0, the median local SQLite write went from 895 to 824 ms
with the same 5,000-paragraph checkpoint and identical output checkpoint
hashes. The ranges overlapped (811–978 ms and 795–964 ms). Chromium, Firefox
and WebKit each verified reopening, subsequent sync and undo, concurrent
write rejection, and damaged archive rejection. [Follow-up results and
build fingerprints](checkpoint-capture-pass-results.json).

### Checking the isolated replay once

Checkpoint restore verifies the manifest, original update and projected
document digests. It checks the complete replayed wire and shared-root
inventory after hashing the projection, immediately before returning the
isolated document.

On Node 24.22.3, the median time until a fresh client was ready fell from
1,121.9 to 1,036.8 ms and from 1,160.5 to 1,054.9 ms in opposite run orders.
Each median uses three fresh 5,000-paragraph joins. The runs share the same
7,008,219-byte checkpoint. A separate baseline-then-candidate run measured
acknowledged reconnect at 1,270.5 versus 1,209.1 ms and a one-edit-behind
reconnect at 1,558.7 versus 1,509.3 ms. Each reconnect median uses three runs.
One offline-draft trial per build kept the pending draft and accepted the
first new edit.

The provider stub and checkpoint bytes are already in memory. The runner
validates the complete document, the state vector when the client added no
local edits, and the first real transaction before discarding each run.
These timings cover admission in Node. [Build fingerprints, fixture digests
and raw timings](checkpoint-restore-results.json). Use the same
`checkpoint-join.mjs` reproduction above, alternating the builds for fresh
joins and enabling `FOUNTAIN_ADMISSION_RECONNECT=1` for reconnect scenarios.

The focused collaboration suites passed 166 cases. Twelve local SQLite-backed
journeys across Chromium, Firefox and WebKit verified freeze during binding,
catch-up, undo and redo with remote edits, and recovery from a retired epoch.
The expanded draft archive exceeded the ad hoc 1,100-pixel fixture height on
both builds. The recovery journey passed at the canonical harness's existing
1,200-pixel height. Type checking and the existing package size checks passed.

### Avoiding editing indexes in temporary checkpoint projections

The checkpoint reader normalizes and validates the same document without
building the node, text, and selection indexes used by a live editor. The
live editor still constructs its own indexes when it mounts. Both builds
reopened the 5,000-paragraph checkpoint through the public room API and
recaptured its exact manifest and Yjs bytes.

With the same checkpoint already in memory, Node 24.22.3 produced these
median times. Fresh joins use three clients per run. Direct room opens use
four runs per build with alternating order.

| 5,000-paragraph workflow | Baseline `cb9267aa` | Candidate |
| --- | ---: | ---: |
| Fresh join, candidate run first | 1,273.3 ms | 1,168.2 ms |
| Fresh join, baseline run first | 1,234.7 ms | 1,123.4 ms |
| Open the verified room directly | 458.3 ms | 440.2 ms |

Reconnect results varied and do not establish a performance gain. These
samples exclude DOM mounting and network delivery. [Raw timings, input digests
and build fingerprints](checkpoint-projection-results.json). For fresh joins
and reconnects, use the earlier `checkpoint-join.mjs` commands with builds
from both revisions and generate the inputs once against the baseline.

Nine SQLite-backed browser checks in Chromium, Firefox, and WebKit exercised
a freeze during admission, catch-up before connection, and author undo and
redo after a peer edit. The five focused retained collaboration suites
passed 232 cases.

### Reusing the verified document model for admission

The admission path can use the checkpoint reader's validated document when its
root types and complete update bytes also describe the staged client. The
update comparison includes deletions. Structured attributes are still applied
against the staged inventory, including empty roots declared by the host.
Divergent clients continue through complete isolated merge validation.

The same 5,000-paragraph update was already in memory for every Node run.
Each fresh-join median uses three observations, and includes adapter admission
through connected status. The runner checks all paragraph contents, the state
vector for clients without pending edits, and the first edit after connecting.

| Build order | `73c5ccf2` | Reused model | Reduction |
| --- | ---: | ---: | ---: |
| Baseline, then candidate | 957.5 ms | 805.2 ms | 15.9% |
| Candidate, then baseline | 862.1 ms | 784.5 ms | 9.0% |

Use `checkpoint-join.mjs` with the same snapshots and both build directories.
The candidate also passed the acknowledged, one-edit-behind, empty-host-root,
and offline draft variants with `FOUNTAIN_ADMISSION_RECONNECT=1`. [Raw timings,
checkpoint digest and package fingerprints](checkpoint-model-reuse-results.json).

The focused suites passed 216 tests. Nine SQLite-backed browser runs across
Chromium, Firefox, and WebKit verified the freeze between load and bind, catch-up
during binding, and preservation of peer text during local undo and redo.

### Avoiding a second wire check on an untouched checkpoint

A profile of the 5,000-paragraph join on `60bbb817` sampled substantial time
in Yjs encoding and decoding, including a second full wire scan and encoding
of the isolated checkpoint. Checksum verification and the first full wire
check still precede admission. A read-only stage can retain that result when
it uses the verified copy without additional roots or a host overlay. Stages
with extra roots, merged updates, or a structured attribute overlay retain
their full post-projection check. The live client still receives a complete
wire and root comparison immediately before installation.

The same checkpoint and checks as the preceding benchmark produced these
headless Node medians. Each fresh median uses three observations.

| Build order | `60bbb817` | Candidate | Reduction |
| --- | ---: | ---: | ---: |
| Baseline, then candidate | 746.2 ms | 730.9 ms | 2.0% |
| Candidate, then baseline | 779.9 ms | 690.4 ms | 11.5% |

The small sample and spread limit the precision of the speedup. The run
with an extra empty host root checked retention and continued editing.
[Raw timings and package fingerprints](checkpoint-wire-cost-results.json).

### Applying missing operations on cached reconnect

After verifying the checkpoint, admission derives a native Yjs update from a
cached client's state vector when root types match and the client has no
unresolved dependencies. The update includes deletion ranges. The staged
merge and the live installation both apply those bytes. Admission compares
complete wire state before reusing the verified model and verifies the live
client's state again before installation.

The same two 5,000-paragraph checkpoints were used in both build orders. Each
median uses three local Node runs, with the checkpoint already in memory.

| Cached client | `ab1e2dc2`, baseline first | Candidate | `ab1e2dc2`, candidate first | Candidate |
| --- | ---: | ---: | ---: | ---: |
| Current with the saved checkpoint | 1,018.5 ms | 715.9 ms | 836.7 ms | 722.6 ms |
| One server edit behind | 1,361.1 ms | 952.3 ms | 1,162.4 ms | 957.1 ms |

The cached client applied a 2-byte empty update or a 384-byte catch-up update
after receiving and verifying the full 6.38 MB checkpoint.

The runner checks every paragraph, the state vector, and the first local edit
after connecting. It also exercises an offline draft and preservation of an
empty host root. A separate regression verifies that a deletion-only update
catches up a client with the same state vector and that an already-current
client still receives the remote transaction callback. [Raw timings, package
fingerprints and update sizes](checkpoint-reconnect-delta-results.json).

All 217 focused tests and nine SQLite-backed Chromium, Firefox, and WebKit
checks passed. The browser checks covered a freeze during binding, catch-up
before connecting, and peer edits surviving an author's undo and redo.

### Serializing the model only when writing a checkpoint

When a local draft diverges from the saved checkpoint, the validated replay
supplies a document model directly. Only checkpoint creation needs to
serialize that model for its digest. The merge still checks the room identity,
root types, and complete wire state.

With the same 6.38 MB checkpoint in memory, three Node 24.22.3 runs per
scenario gave a median of 1.82 seconds for an offline draft and 1.68 seconds
with both local and remote edits on `b374bd12`. The candidate runs before
and after that control took 1.90 and 1.80 seconds for the offline draft,
and 2.15 and 1.73 seconds for the combined edits. The speedup remains
unverified. An earlier experiment
that also changed how wire fields were enumerated gave variable results and
was discarded. Reproduce with `checkpoint-join.mjs` and
`FOUNTAIN_ADMISSION_OFFLINE=1`, using the same two checkpoint inputs for
both builds. The separate mounted opening comparison remains open.

In Chromium, Firefox, and WebKit, the SQLite-backed workflow preserved
both authors' edits through reconnect, author undo and redo, and saving.

### Sorting only application attributes during room opening

Retained node projection now visits live metadata once to collect application
attribute names. It sorts those names for deterministic serialization and
uses the existing bounded count for maps with deleted attributes. Fresh and
previously saved rooms use the same format and validation rules.

The [checkpoint admission runner](checkpoint-join.mjs) used the same
6,383,878-byte, 5,000-paragraph checkpoint in memory with Node 24.24.0.
Each median covers three fresh joins. The runner also checked a fresh join
with an extra application root in each run, all paragraph values, the Yjs
state vector and the first local edit.

| Build order | `b28d54f5` | Changed reader |
| --- | ---: | ---: |
| Baseline, then changed reader | 840.7 ms | 729.5 ms |
| Changed reader, then baseline | 812.9 ms | 719.8 ms |

The runner recorded checkpoint hash
`88ff13d75c9fbdce994734886124742fa21b43815e0038e0902ff490c089f9e9`.
The baseline and changed reader build fingerprints were
`8f618a889e6cd183c5a5bdb23e7b45d7eb72df3bb1c34f317efee50414ad5138` and
`0eb7fe204b064f8f647ae4fec140abb6514adc21daff26140e65f3bc335783a4`.

The [mounted opening workflow](virtual-opening/run.mjs) separately checked
the changed reader in Chromium 151, Firefox 153, and WebKit 26.5. In each
browser, fully mounted and virtualized views could navigate to the last
paragraph, type, sync to another model, undo and redo. The virtualized views
mounted 56 paragraphs. This build's mounted package fingerprint was
`1293f39d248531c302f001cf70d6f04f8cd7bebaf55f73bb3aee664e6bb87384`.
These are local admission and mounted behavior checks. See the separate
[matched Chromium comparison](#matched-browser-comparison-on-f3a45fe6) for
the same FountainJS build against Tiptap.

### Reusing validated styles during text projection

A run containing only a retained style reference now uses its validated,
sorted style directly. A one-partition stream uses its sole boundary directly.
Explicit formatting changes and multi-partition streams still use their full
projection paths. The reader continues to reject missing boundaries and
malformed styles, and an earlier projected value stays immutable.

With the same 5,000-paragraph checkpoint, Node.js 24.24.0 measured median
fresh admission of 757.7 → 636.3 ms in baseline-first order and
652.9 → 648.0 ms with the baseline run last. The compared Node build hashes
were `0eb7fe204b064f8f647ae4fec140abb6514adc21daff26140e65f3bc335783a4`
and `da39a3d677fef6739239e7967f131c6cb199f1ee4b158aa6c17569fdaabca69f`.

Across the same captured Chromium inputs and both orders, full opening
medians were 253.1 and 254.6 ms for the baseline, and 249.1 and 255.5 ms for
the changed reader. The [prior matched inputs](current-open-f3a45fe6.json)
were byte-identical before replay in all four runs. The candidate browser
bundle SHA-256 was
`32749c9eeafce32124041b7383ae9ea46c9b7dc69a917390c5127bccd4f3cff8`.
This removes per-stream allocations without a demonstrated mounted speedup.
The mixed-build check passed in both directions for concurrent editing and
moving, undo and redo, splitting, and checkpoint reopening.

The first-paragraph seed in that comparison held 105,008 Yjs Items in
FountainJS and 15,000 in Tiptap. FountainJS's node registry held 45,000 of
those Items and its text streams held 25,000. These are counts of stored
records, independent of compression or projection work.

### Reading compact text streams when opening a saved room

The retained reader projects the common four-record Yjs stream directly.
It still validates the partition owner, style and text length. Streams with
edits in their history or other layouts use the standard delta reader.

With the same 5,000-paragraph update in Node 24.24.0, median model creation
after `Y.applyUpdate` went from 201.4 to 186.6 ms across eight alternating
runs per build. Each run checked all paragraphs, the state vector and an
edit to the last paragraph. The seed SHA-256 was
`c629305c0fbe39fddbba1563da640158e2b2552001edddc7920bc9f220f7868d`.
The baseline `3b5fdec3` and candidate ESM package fingerprints were
`f257664b8ec738248f923e2dd4ebfa82903e4420c90a9caa16782d71a36bada8` and
`e7c5a2a0a9efb0d6759c09a024ab2117403966ba747b1c46d5040c14627e931c`.

The separate [checkpoint admission runner](checkpoint-join.mjs) measured
fresh-join medians of 988 and 899 ms in baseline-first order, and 745 and
1,005 ms with the baseline last. The complete opening timings varied by run
order. The checkpoint's SHA-256 was
`88ff13d75c9fbdce994734886124742fa21b43815e0038e0902ff490c089f9e9`.

The [mounted opening workflow](virtual-opening/run.mjs) verified all 5,000
paragraphs, keyboard navigation to the end, typing, peer sync, undo and redo
in both full and virtualized views on Chromium 151, Firefox 153 and WebKit
26.5. The package fingerprint for the mounted checks was
`4fe7dabcac2959b17cec48acc04ea641be0d26c561d73f3ee13d4f2d6a1c7da5`.

### Validating saved checkpoint fields in one pass

The checkpoint validator walks each value's own keys and descriptors directly.
It still checks Unicode wire encoding, array density, field enumerability and
the portable value types. Getter-backed, hidden and symbol fields are rejected.

In Node 24.24.0, validation of the same decoded 5,000-paragraph room took
26.0 ms on `0564b9af` and 16.0 ms with the changed validator. Each median
covers 16 alternating samples, each averaging three validations. The
[checkpoint admission runner](checkpoint-join.mjs) measured 633 → 630 ms and
623 → 626 ms for the whole fresh join in opposite build orders. Full join time
overlapped. CPU samples placed the largest cost in decoding, integrating and
allocating Yjs records.
The checkpoint SHA-256 was
`88ff13d75c9fbdce994734886124742fa21b43815e0038e0902ff490c089f9e9`.
The join runner's baseline and candidate build fingerprints were
`5b99060e22231b1d3d28b52118be5fa6905017da19f84c2e4aeef804d7fbc3de` and
`176cbc673587322a7502956f4ab3d3ae388b564253f5e864254068e4ec79c6f1`.

Chromium 151, Firefox 153 and WebKit 26.5 admitted the saved checkpoint and
checked all 5,000 paragraphs and the exact state vector. Both view modes
supported keyboard navigation to the last paragraph, typing, peer sync, undo
and redo. The mounted package fingerprint was
`c3799633fbc72bd17acf93a3e14cc90dcc2b17b749a0a3167bf4b8ccbecb83e9`.
To reproduce, pass the generated `snapshot-5000.json` as the fourth argument
to [the mounted opening runner](virtual-opening/run.mjs), after the update,
output directory and browser name from the earlier command.

### Writing sibling references together when seeding a room

Seeding a retained room now appends each parent's full list of child
references in one Yjs operation. Each reference still has its own placement
token and can be moved independently after opening the room.

The same 5,000 plain paragraphs were seeded with fixed client and room
identities. Both saved checkpoints projected to the same document hash.

| Saved V1 update | `c2439c8b` | Grouped sibling references |
| --- | ---: | ---: |
| Root child-reference Items | 5,000 | 1 |
| All Yjs Items | 105,008 | 100,009 |
| Uncompressed bytes | 6,383,878 | 6,334,431 |
| Gzip bytes | 505,266 | 502,062 |

The update hashes were
`a007bab6571a96c95f51af682d396a4a15e551996113cc9c8b31ee2474be1053` and
`40184b8b98f55641da3192273c37de56185d5801f485a35928782965ccc98d51`.
Each build opened the other's full checkpoint, checked all 5,000 paragraphs
and edited the last one. The [mixed-build journey](verify-initial-placement.mjs)
also checked concurrent moves and text edits, author undo and redo, splitting,
and checkpoint reopening. Chromium 151 also opened the candidate update in
full and virtualized views and verified keyboard navigation, typing, peer sync,
undo and redo. The mounted package fingerprint was
`a28cba84bdd539d85f5cb72c84eb8658da640c92eb967aaeb1958294aeaaa386`.
These figures measure saved state size. The
[opening comparison against Tiptap](#matched-browser-comparison-on-f3a45fe6)
has separate timing evidence.

### Inserting sibling blocks into an open room

When reconciliation finds consecutive new siblings, it places them in a
single operation before the next retained sibling in the same parent. Each
new node keeps a separate identity. A general reorder still handles existing
nodes that move between parents.

The Node.js 24.24.0 benchmark pasted 500 paragraphs halfway through a paragraph
in the same 1,000-paragraph room. Four runs per build alternated which build
went first. The timer covered local `insertDocument` and its collaboration
transaction. The peer used the opposite build and verified the full resulting
document and Yjs state vector. In each direction an additional peer edit
survived the author's undo and redo.

| Build | Median insertion | Median Yjs update bytes |
| --- | ---: | ---: |
| `7b28eb29` | 1,693.6 ms | 796,357 |
| Batched insertion | 149.6 ms | 691,922 |

The identical input seed hash was
`bbae689ced12e9bacacfb3c7b6fc4549518cd13ff2eb57861cd7cea67c5880ca`.
The baseline and candidate ESM package fingerprints were
`423bb66467da068ef0691222b536d49574cf69ae2cc7f97c9d5aa1d4db7a3057`
and `0abb27bb29a4c02b2e8ec2445f8d6a3b99f2b55f2261556199078258228296c2`.

Chromium, Firefox and WebKit passed the public two-editor demo's 30-paragraph
paste while sync was paused, a peer edit, reconnect, and author undo and redo.
Chromium used the native clipboard. Firefox and WebKit supplied the paste
event directly. [Browser journey](../../../tests/browser/collaboration-demo.spec.ts).

### Applying a large paste on the receiver

The [receive benchmark](paste-receiver.mjs) captures a 500-paragraph paste in
a 5,000-paragraph room and applies the same Yjs update to both builds. It
alternates build order in one Node process and verifies the entire document,
Yjs state vector and the receiver's caret in the last paragraph on every
sample. The timer covers applying the already available update to a headless
editor.

```sh
node --expose-gc artifacts/remote-typing-comparison-20261118/replay/paste-receiver.mjs <baseline-dist> <candidate-dist> <result.json>
```

The profile on `6b26bd89` attributed most of the receiver time to reconstructing
the retained tree and its text and selection indexes. A trial that consolidated
node bookkeeping and skipped a second ownership traversal for fully reachable
trees measured medians of 133.0 ms against 130.8 ms on the baseline, with 14
samples per build. Separate-process trials varied with run order. The runtime
experiment was discarded. The paired comparison used seed SHA-256
`ce31640550f67cefafea693423132563ea3844a5832f4de5c9dfbd4dc7ebe087` and update
SHA-256 `b9c6bab1de8e50340620a29477d4f930c686a86aa98d13e293221c76b0783939`.
The checked-in runner also passed all 28 verifications with two copies of the
restored baseline package. Their medians were 127.5 and 125.9 ms.

The subsequent text partition change reuses text verified in the immediately
preceding remote frame when the update leaves its stream untouched. Each
changed stream and newly visible partition is read again. Replacements and
deletions in the owner, stream or style maps trigger a full text read.
Document structure and selection coordinates still go through the full
projection. A regression test verifies that an untouched paragraph's Y.Text
is not decoded again during a peer's paste. The style and split test checks
that a changed stream and a replaced style definition are read again.

| Paired Node.js 24.24.0 replay | `34f246e3` | Unchanged partition reuse |
| --- | ---: | ---: |
| Newly captured paste | 143.6 ms | 127.9 ms |
| Replay of the earlier captured paste | 134.7 ms | 121.1 ms |

Each pair used an identical update across both builds and 14 samples per
build. The earlier capture uses the hashes above. The new capture's seed and
update SHA-256 digests were
`5804cb7ae9d8d080f6bf0cad05de6145d01cf5e1a14e6c14e586e1b55c746899` and
`66fc3eed5b92d0917d5f023910a72c566890fe3b5e122910425d546895231498`.
The baseline and candidate ESM package fingerprints were
`0abb27bb29a4c02b2e8ec2445f8d6a3b99f2b55f2261556199078258228296c2` and
`96de76ed50ab24017b5b8ea7a06e6ba220d5a404ae6a9551e7ccc9dbd6541796`.
Chromium, Firefox and WebKit also passed the public demo's multi-block
paste and competing offline wraps, including continued editing after the
merge. [Browser journey](../../../tests/browser/collaboration-demo.spec.ts).

### Preserving blocks between offline edits

Two offline inserts on opposite sides of an image previously turned the
entire region into one replacement range when they synchronized together.
The position map now keeps unique shared blocks in order and maps the
changed ranges around them. A pending image replacement completes after
the two inserts without touching a duplicate or deleted target. Chromium,
Firefox and WebKit verified the replacement and both inserts in mounted
editors from the built package.

The headless 500-paragraph paste replay recorded 137.4 ms on `c3d39894`
and 136.5 ms with the mapping fix, with 14 identical applications per build.
Every sample checked the receiver's target position, full document and
state vector. The build digests were
`ff670101a25c9beaef4af086642d24d048228df98f3c5e4f0856798dde19c975`
and `62dc8e0c7f257d70c574ec56460cd6a53c78bda5c63f2eea8877da2998cf0a59`.
The seed and captured update digests were
`0141a84f509149a6429d06e95ce72f87a87b08a4bee9993cef6d0c08cf5f0a9a`
and `0b6002dbb9b8297e3016abdd4dd19a83097d250c25481ccb15ff4934bb62a374`.

### Applying a structured widget update

The structured attribute reader now applies changes to the existing model.
It still checks the widget values and validates the projected document.
Unchanged blocks retain their identities for position mapping and rendering.
Chromium, Firefox and WebKit verified a pending image replacement while a
peer inserted paragraphs around it and updated a review widget offline.

Each Node.js 24.24.0 receiver joined from the same checkpoint containing
5,000 paragraphs and one widget. It then received the same widget update.
Every sample checked the full document JSON and Yjs state vector. The final
package kept the same object for an unchanged paragraph in every sample.

| Median, ms | Baseline first | Candidate first |
| --- | --- | --- |
| Fresh admission to connected editor | 801.6 to 719.6 | 685.7 to 723.1 |
| Applying the widget update | 98.7 to 60.9 | 84.6 to 56.0 |

Each column uses four measured pairs after one warmup pair in that order.
The timings exclude transport and rendering. The baseline was `546f37bb`.
Its ESM package digest was `62dc8e0c7f257d70c574ec56460cd6a53c78bda5c63f2eea8877da2998cf0a59`,
and the changed package digest was `883cb3dce96e5ae6b18d0f99aa7f0ef510eb8fa5f7e502991f1a3e6067fbdbf4`.
The shared checkpoint and widget update digests were
`746401c769cef0adc84d588fe26665fda75287b533903a94d4339724c022f729`
and `4d26f2b14e3d47d49dd9ca045b15be4b67dd997696731dd36b00b7e612694671`.

### Receiving the first edit from a newly joined author

An author editing a room they did not seed can add a format definition along
with their first character. The receiver can now use its incremental text read
when the transaction only touches existing text streams and adds fresh style
keys. Modified or deleted definitions still trigger full validation.

In the 5,000-paragraph Node.js 24.24.0 fixture, the seeded room and newly
joined writer were separate Y.Docs. The writer's first character generated
one new style and a 387-byte update. Across 14 identical applications per
build in alternating order, median receive time fell from 91.7 ms on
`1798feb7` to 4.8 ms with the change. Every sample checked the full document,
Yjs state vector and receiver caret. The package fingerprints were
`96de76ed50ab24017b5b8ea7a06e6ba220d5a404ae6a9551e7ccc9dbd6541796` and
`f257664b8ec738248f923e2dd4ebfa82903e4420c90a9caa16782d71a36bada8`.
The shared input update hash was
`724f5d24ecc61f07ca0757333a6e41faecc1b899b852566c8aac3f551070e6fd`.

Append `first-author` to the [receive benchmark](paste-receiver.mjs) command
above to reproduce this workload. A second capture using that command measured
88.6 ms and 4.6 ms on the same builds. Desktop Chromium, Firefox and WebKit also
passed the public demo's shared typing, author-local undo and caret retention
during composition events. The timings cover the headless receiver after
the update has arrived.

### Opening a room with split history

The retained reader checks the split-placement pool once before walking the
document. It still validates each applicable placement and its owning tokens
as it projects the tree. The same capacity applies during local edit preflight.

The baseline was `c8a7a3512453728f86f62f58d6a84008422e7597`. A writer used
`splitBlock` on 250 paragraphs and a single structured paste to produce a
5,000-paragraph room with 250 split placements. The two packages reopened
the same 6,916,129-byte Yjs update, checked the complete JSON and state vector,
and edited a reopened paragraph. The update SHA-256 was
`a30626495522a366f705f1f690e7357a0dab07565830a6e548b9763626f47693`.

| Isolated Node 24.24.0 opening, median ms | Baseline first | Candidate first |
| --- | --- | --- |
| Model construction with split history | 244.3 to 180.2 | 242.5 to 180.4 |
| Applying saved bytes and constructing the model | 431.2 to 361.6 | 425.7 to 362.6 |
| Applying saved bytes and constructing a plain control model | 328.2 to 342.9 | 331.6 to 311.4 |

Each column uses five measured pairs after one warmup pair in that order.
The plain control's total opening timings were mixed. Both builds used the
same Yjs update for each fixture. These figures exclude transport, browser
view creation and paint. The earlier matched Tiptap comparison used a
plain document and remains a separate result. The tested package digests were
`e6ae1a006cbeca3684283f1b4f85cc5f5a2b7495eace565b1496b3468e0fce57`
and `ff670101a25c9beaef4af086642d24d048228df98f3c5e4f0856798dde19c975`.

Chromium, Firefox and WebKit opened the edited fixture in two mounted
package-backed editors. A typed edit synchronized, and undo and redo
reproduced the expected document and converged state vectors. The local
collaboration suite passed 792 tests and the package met its size limits.

## Verification and experiment decision

A native Chromium writer typed 24 characters into the first or last paragraph. Each engine generated its own seed and incremental updates. Within an engine, every receiver in the four ordered comparisons consumed byte-identical inputs. The first three updates in each receiver warmed it up. The runner checks every mounted DOM edit, every live editor model edit, complete final JSON equality and exact Yjs state-vector equality. It attaches a full editor to the raw Yjs receiver after timing to verify that the resulting state can be opened.

The six runs contain 3,360 applications of captured updates across 140 fresh receiver contexts. Many observations replay the same keystrokes. The runtime experiment shared fragment-building functions across a normalization pass and skipped redundant work on known empty attribute bags. In its first trial the mounted result improved slightly. In the second trial the first/last-paragraph medians reached 21.4/21.3 ms, above both controls. The runtime change was discarded. [Raw-data summary](verified-results.json) · [Experimental diff](fragment-builders.patch).

The [incremental text projection follow-up](#incremental-text-projection) measures reconstruction of a changed text partition and its ancestors. The independent seed results warrant a storage-format study before changing any persisted data.

## Reproducing the measurements

### Isolated replacement follow-up

The renderer can skip its move lookup when a document has the same top-level
length and only one position receives a new node identity. Both builds used
the same adapter and browser source apart from the renderer change. The local
Chromium run used the first and last paragraph captures in this archive, in
baseline/candidate and candidate/baseline order. Every fresh receiver checked
all 24 live document and DOM updates, the 4,999 unaffected elements, final
JSON and the exact Yjs state vector. The first three updates were warm-ups.

| Edit position | View subscriber baseline → candidate, ms | Whole receive baseline → candidate, ms |
| --- | --- | --- |
| First paragraph | 7.7 → 7.0 / 9.5 → 6.9 | 22.8 → 20.9 / 26.9 → 21.4 |
| Last paragraph | 7.2 → 6.8 / 7.8 → 7.1 | 21.1 → 22.0 / 22.2 → 20.9 |

The entries are per-receiver medians in opposite run orders in Chromium. The view cost
improved in both orders. Whole receive time improved at the first paragraph
and had mixed results at the last paragraph. The measurements cover mounted
desktop rendering and exclude transport and paint.

### Retained text index follow-up

Compared with `9d5c8bf` using the same 24 captured updates per receiver and
opposite run orders. The candidate updates a single binding across the three
existing private indexes after factory validation and topology checks. It also
reuses text ownership when the retained graph and iteration order are unchanged.

| Edit position | Whole receive baseline to candidate, ms |
| --- | --- |
| First paragraph | 18.1 to 15.2 / 17.8 to 15.8 |
| Last paragraph | 18.7 to 15.8 / 18.3 to 15.5 |

Each value is the median of 21 timed applications in one mounted Chromium
receiver. Both builds matched the captured model text on every update,
retained 4,999 DOM blocks, and matched the final document and Yjs state vector.
The adapter still normalizes the whole document. These measurements cover
plain paragraphs and synchronous receive time.

### Incremental text projection

Compared with `58790b2` using the same captured updates and opposite run
orders. The receiver rebuilds one plain text leaf and its ancestors when the
retained graph, binding and factory rules prove the untouched projection is
still valid. Split families and documents with custom off-path factory
validators use full normalization. The receiver still checks the edited
stream’s wire data and validates the resulting document.

| Edit position | Whole receive baseline to candidate, ms |
| --- | --- |
| First paragraph | 17.6 to 10.3 / 19.0 to 10.3 |
| Last paragraph | 21.5 to 8.7 / 20.4 to 8.9 |

Each value is the median of 21 timed applications in one mounted Chromium
receiver. Both builds matched every captured edit in the live model and the
DOM, retained 4,999 unaffected DOM blocks, and matched the final JSON and
Yjs state vector. Tests also compare edits inside a quote with a fresh full
projection and verify that changed text and paragraph validators run on
untouched branches. The older Tiptap timings above use a separate run. Browser
rendering accounts for most of the remaining synchronous cost in this replay.

### Matched Tiptap replay after isolated DOM updates

The installed-build comparison uses Chromium `151.0.7922.34`, pinned Tiptap
`2.27.3`, and Yjs `13.6.32` for both editors. All four input triples of seed,
update sequence and expected document hashes matched between the Fountain
`b2bd83b` control and the DOM update candidate. Each number below is the
median of 21 timed edits in one fresh receiver.

| Mounted receive time, ms | First paragraph | Last paragraph |
| --- | --- | --- |
| Fountain `b2bd83b` | 9.8 / 9.1 | 8.4 / 7.8 |
| Fountain with isolated DOM updates | 7.2 / 6.7 | 6.4 / 5.4 |
| Tiptap paired with the candidate | 1.2 / 1.2 | 1.1 / 1.0 |

The candidate’s headless model medians were 2.0 ms at both positions. Its
mounted view subscriber medians were 3.3–4.6 ms. The replay covers plain
paragraphs and synchronous receive time. It leaves the broader application,
transport and paint comparisons open.

The runner records a SHA-256 for each browser bundle, alongside the build
label and input hashes. The candidate bundle digest was
`1e4a1fa59b2d4b18e108e0368e62d9878556f006a45f040a3b31b445ed821610`.
To reproduce with a local package build, set `FOUNTAIN_REPLAY_DIST` to the
built `dist` directory and `FOUNTAIN_REPLAY_PACKAGE` to the commit ID. The
installed-package alias also remains available. Reuse the archived captures
by setting `FOUNTAIN_REPLAY_INPUT` as below.

### Decoration collection and connection status

Instrumentation on `e526810` found 1.4–2.5 ms per update in decoration
collection across the four mounted Fountain receivers. The two DOM selector
scans for paragraph spacing and shared direction had median times below the
timer’s resolution. The default syntax highlighter was walking every
paragraph, and the adapter reported an unchanged healthy connection after
each update.

| Mounted receive time, ms | First paragraph | Last paragraph |
| --- | --- | --- |
| Fountain `e526810` | 7.2 / 6.7 | 6.4 / 5.4 |
| Fountain with decoration and status changes | 2.7 / 2.6 | 2.5 / 2.5 |
| Tiptap 2.27.3 paired with the candidate | 1.7 / 1.1 | 0.9 / 0.9 |

The uninstrumented replay used Chromium `151.0.7922.34`, identical recorded
inputs, and 21 timed updates per receiver. It checked every live text edit,
the final JSON and the exact Yjs state vector. The candidate recorded one view
notification per update, down from two, and 0.6 ms median time in the view
subscriber at both edit positions. Its model-only medians were 1.9–2.1 ms.
The browser bundle SHA-256 was
`9e3b4faaed2d9557c4f5052342a3a1d9e79149819ba522870ed67b1989453be0`.
The workload still leaves a receive-time gap with Tiptap.

### Changed-stream refresh

The retained reader records how many active partitions belong to each stream
when it opens a projection. An eligible remote edit validates the changed
stream and updates the existing partition map after the model accepts it.
If a previously visible boundary is missing, the reader falls back to a full
read. A focused test covers two partitions in the same stream and confirms
that removing one boundary is detected.

| Mounted receive time, ms | First paragraph | Last paragraph |
| --- | --- | --- |
| Fountain `0218819` | 2.7 / 2.6 | 2.5 / 2.5 |
| Fountain with changed-stream refresh | 2.4 / 2.4 | 2.2 / 2.2 |
| Tiptap 2.27.3 paired with the candidate | 1.2 / 1.1 | 0.9 / 1.0 |

The Chromium `151.0.7922.34` replay matched the input hashes from the prior
run and checked every live edit, the final JSON and the Yjs state vector.
The candidate browser bundle SHA-256 was
`4c77c9b9e6c2e637abe4ad9caab33e849945dea03526709ec1c90e01eeaf2e88`.

### Original replay and verification

Use the [comparison fixture’s pinned dependencies](../package.json) and its isolated workspace setup. The `fountain-remote-candidate` alias must resolve to the package built from commit `829d8f22`. Run the commands from the directory containing this README with an installed Playwright Chromium. The archive contains synthetic paragraph documents, their original Yjs seeds, captured keyboard updates and the expected documents.

```sh
python -m zipfile -e native-captures.zip .
node verify-results.mjs
```

The verifier checks the seed, update and document fingerprints in the four ordered comparisons and the fresh-open run. It counts Yjs items in the saved seeds and recomputes the timing summaries. To repeat a control on exactly those inputs in PowerShell:

```powershell
$env:FOUNTAIN_REPLAY_INPUT = 'parent-a/captures'
node run.mjs my-control 5000
python summarize.py my-control/report.json
```

Choose a fresh output directory for each run. With the input variable unset, the runner creates new captures through an actual writer. To repeat the discarded experiment, apply the supplied diff to its parent in a separate checkout, build the package and set `FOUNTAIN_REPLAY_PACKAGE` to its installed alias. Repeating the same bytes controls document content and Yjs identities. Timing still varies with the machine and browser.

### Reusing an isolated offline draft

When a local draft is ahead of the server, admission loads the draft into
an isolated Y.Doc. If the incoming V1 delta is empty and the isolated copy
re-encodes to exactly the original bytes, that copy can serve as the replay.
The room identity, portable schema, structured fields and final wire checks
still run. A server edit, deletion range, pending dependency or nonidentical
re-encoding retains the regular merge or replay path.

[Node samples and build hashes](offline-local-replay.json) compare the
baseline followed by the candidate on the same two 5,000-paragraph
checkpoints. The median time to connected with a local edit went from
1,671 to 1,485 ms. The control with edits on both sides also varied from
2,082 to 1,437 ms, despite using the original merge path. The sequential
Node timings alone cannot isolate the improvement. Both builds checked
every paragraph and continued editing after reconnect.

To repeat with two built package directories, run from the repository root.
Use the same output directory for both runs so the second reads the first
run's saved checkpoints.

```powershell
$runner = 'artifacts/remote-typing-comparison-20261118/replay/checkpoint-join.mjs'
$env:FOUNTAIN_ADMISSION_OFFLINE = '1'
$env:FOUNTAIN_SAVE_ADMISSION_FIXTURE = '1'
node --expose-gc $runner $baseline before artifacts/reconnect-local/before.json
Remove-Item Env:FOUNTAIN_SAVE_ADMISSION_FIXTURE
node --expose-gc $runner $candidate after artifacts/reconnect-local/after.json
Remove-Item Env:FOUNTAIN_ADMISSION_OFFLINE
```
