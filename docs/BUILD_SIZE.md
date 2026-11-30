# Build size and runtime costs

Code budgets make unexpected growth visible. They are not a feature freeze.
Verified capabilities may need more code; their cost should be reviewed at
feature/release checkpoints with meaningful headroom rather than a succession
of tiny allowances. Numerical ceilings are not updated automatically.

Review three different measurements:

- Aggregate emitted code detects overall growth and duplicated implementations.
- An entry's static import closure estimates what loading that entire entry
  entails. Its facade file alone omits shared implementation chunks.
- Startup, editing, conversion and retained-memory measurements test actual
  runtime behavior. Code size alone cannot establish responsiveness.

Preserve module boundaries so optional converters, providers and interfaces
remain optional. Investigate unexpected dependency/loading changes before
increasing a budget. Justified growth for tested behavior is normal development;
it does not justify weakening correctness, latency or retained-memory checks.

## Cut/move ownership checkpoint, 2026-11-16

The emitted inventory is 1,612.1 KiB ESM / 1,435.4 KiB CommonJS (previously
1,610.5 / 1,433.9 KiB). All existing limits pass without changes. The optional
Pages facade is 13.3 / 12.0 KiB; no dependencies were added. Existing runtime
and retained-memory gates pass. This inventory sums optional entries and does
not measure a consumer download or GUI latency.
[Evidence](../artifacts/footnote-cut-integration-20261116.json).

## Rich cell clipboard checkpoint, 2026-11-15

The emitted inventory is 1,610.5 KiB ESM / 1,433.9 KiB CommonJS, up from
1,605.5 / 1,430.1 KiB. All existing entry, CSS and aggregate limits pass;
CommonJS capacity remains 1,440 KiB. No dependencies or acceptance ceilings
change. This inventory sums optional entries and is not a consumer's download
size. The private GitLab toolbar CSS belongs to the host build.

Existing latency, growth and retained-memory gates pass. A separate pure-Node
grid-growth observation measures median 4.35 / 37.68 / 308.24 ms for
100 / 1,000 / 10,000 cells, with three samples per size. It excludes fixture
creation and post-timing checks; it is neither browser input latency nor a new
acceptance threshold. Full tests pass 6,553 cases with two workers, while a
default-parallel SQLite timeout remains a recorded runner observation.
[Evidence](../artifacts/gitlab-table-clipboard-integration-20261115.json).

## Footnote clipboard checkpoint, 2026-11-15

The complete emitted inventory measures 1,605.5 KiB ESM / 1,430.1 KiB
CommonJS, compared with 1,601.7 / 1,427.0 KiB in the preceding recorded build.
Most of the added implementation belongs to the optional Pages entry
(12.6 KiB ESM / 11.4 KiB CJS facade, previously 9.7 / 9.0 KiB); the remaining
growth adds model clipboard hooks to the DOM input path. No dependency is added.
This inventory is not one application's transfer size or a startup benchmark.

All individual entries, CSS and the ESM aggregate fit their existing ceilings.
The first unchanged CommonJS gate failed by 3.1 KiB. After reviewing the added
dependency-closure and collision handling, its aggregate capacity is 1,440 KiB,
providing roughly 10 KiB of headroom rather than a succession of tiny allowances.
All other ceilings remain unchanged. The full 6,526-case unit suite, framework
types, headless boundary, existing latency/growth and retained-memory gates pass.
The original failed measurement remains in
`artifacts/footnote-clipboard-budget-final-before-review-20261115.log`.

## Measured nested-Markdown checkpoint, 2026-11-04

The diagnostic follows emitted ESM static imports and re-exports, compressing
each chunk independently. It excludes external peers, dynamic imports, CSS,
application code and HTTP overhead, and does not apply a consumer bundler's
tree shaking. These are transfer estimates for complete entry closures, not
final application bundle sizes or startup timings.

| Entry | Facade raw | Static closure raw | Static closure gzip |
| --- | ---: | ---: | ---: |
| Root | 86.3 KiB | 732.6 KiB | 226.6 KiB |
| Core | 9.4 KiB | 392.0 KiB | 131.8 KiB |
| React | 92.6 KiB | 514.9 KiB | 147.4 KiB |
| DOCX | 210.6 KiB | 241.6 KiB | 71.5 KiB |

Compared with the actual preceding source-boundary tarball, nested Markdown
retention adds about 7.8 KiB raw / 2.1 KiB gzip to the root and core closures.
React and DOCX closures are unchanged. The aggregate raw inventory is 1,702.6
KiB ESM / 1,417.1 KiB CommonJS; it is not a single user's download. The existing
two aggregate ceilings fail by 11.3 / 8.3 KiB. All individual entry and CSS
ceilings pass. No ceilings were changed for this measurement.

The existing local latency, growth-curve and retained-memory gates pass on this
build without changed limits. Source-preserving export does additional semantic
verification: in a throttled Windows five-sample probe, repeated export after
editing one item in a 5,000-item list took a median 142.5 ms versus 66.2 ms for
the preceding canonical-rewrite path. The latter did not retain untouched item
spelling. This is a fidelity/cost tradeoff, not a speed advantage. Applications
should schedule expensive exports deliberately rather than treating every
keystroke as a request to serialize the complete document.

Evidence is recorded in `artifacts/loaded-build-size-review-20261104.json`,
`artifacts/parent-loaded-build-size-review-20261104.json`,
`artifacts/markdown-nested-source-performance-review-20261104.json` and
`artifacts/markdown-nested-source-latency-20261104.json`. These measurements
do not certify full parity or authorize a release.

## Reference-boundary and Enter checkpoint, 2026-11-04

The later reference-scope/Enter repair measures 1,704.2 KiB total ESM and 1,418.4
KiB CommonJS. Relative to the nested checkpoint, the root/core static closures
grow by about 1.6 KiB raw / 0.5 KiB gzip. React's closure grows slightly through
the shared Enter command; DOCX stays unchanged. Individual entries and CSS fit;
the two existing aggregate ceilings fail by 12.9 / 9.6 KiB. No ceilings changed.

A 5,000-reference structural export initially took about 678 ms repeatedly.
Reusing exact-input footer proofs and the original parsed definition context
reduces repeated exports to about 25 ms. The first checked export still takes
about 216 ms, versus about 21 ms for the parent; capture is about 871 / 891 ms
in that same five-sample probe. These are separate cold/warm operations on a
throttled Windows machine, not competitive benchmarks. Earlier uncached results
are retained. The existing editor latency and memory gates pass unchanged.

See `artifacts/reference-loaded-build-size-review-20261104.json` and
`artifacts/markdown-reference-boundaries-performance-review-20261104.json`.

## HTML-adapted source checkpoint, 2026-11-04

The subsequent HTML-policy boundary repair adds about 0.42 KiB raw to the
root/core static closures. React and DOCX closures are unchanged. Root is
734.6 KiB raw / 227.2 KiB gzip; core is 394.0 / 132.4 KiB. Individual entries
and CSS pass existing ceilings. Aggregate emitted ESM / CommonJS still exceed
their unchanged ceilings by about 13.3 / 9.9 KiB. These aggregate inventories
are distribution measurements, not a user's combined download.

Custom HTML policies can have nonlocal effects, so a proposed partial-source
export now reparses its whole body before acceptance. In a throttled Windows
five-sample probe, warm structural export for 100 / 1,000 / 5,000 references
takes about 7 / 65 / 311 ms with an HTML policy, versus 0.85 / 3.4 / 18.2 ms
on the native-only path. The actual preceding native tarball measured
0.85 / 3.3 / 19.0 ms in the same probe. This is explicit serialization cost;
applications should avoid repeatedly exporting large documents on each keypress.
It is not a typing-speed benchmark or proof about arbitrary host adapters.

The first general performance run narrowly missed the 100-block server-HTML
p95 cap (35.86 ms versus 35 ms). A separate repeat passed (30.46 ms); both raw
reports remain, and no latency/heap limits changed. The aggregate headroom
proposal remains separate and unapplied. See
`artifacts/html-source-loaded-build-size-review-20261104.json`,
`artifacts/markdown-html-source-performance-review-20261104.json` and both
`artifacts/markdown-html-source-latency*-20261104.json` reports.

## Nested root-reference source checkpoint, 2026-11-04

Sharing captured root reference scope and owning parser spans for loose lists
adds about 1.44 KiB raw / 0.37 KiB gzip to root/core closures. Root is now
736.1 KiB raw / 227.5 KiB gzip; core is 395.5 / 132.7 KiB. React and DOCX closures
are unchanged. Existing individual entry/CSS caps pass; aggregate raw inventory
exceeds its unchanged ESM / CommonJS ceilings by about 14.8 / 11.1 KiB.

In a throttled Windows five-sample probe, repeated export after one item edit in
a 100 / 1,000 / 5,000-item loose list with the same number of root references
takes about 5.8 / 32 / 181 ms. The actual preceding tarball takes about
1.1 / 7.0 / 34 ms while rewriting the unrelated source. Source capture takes
about 28 / 260 / 1,363 ms versus 18 / 200 / 993 ms. Complete model reopening is
checked for both; exact untouched spelling is gained only by the new path.
This is additional fidelity work, not a speed advantage. Normal editor latency,
growth and retained-memory checks pass without changed limits.

The first closure diagnostic incorrectly used `dist` as its package root and
failed before producing a measurement. The corrected invocation uses `.`; both
logs remain. See `artifacts/nested-reference-loaded-build-size-review-20261104.json`
and `artifacts/markdown-nested-references-performance-review-20261104.json`.

## Container-reference source checkpoint, 2026-11-04

Keeping container-carried definitions and proving complete-result semantics adds
about 1.11 KiB raw / 0.28 KiB gzip to root/core closures. Root is now 737.2 KiB
raw / 227.8 KiB gzip; core is 396.6 / 133.0 KiB. React/DOCX closures stay unchanged.
Existing individual entry/CSS ceilings pass. The two aggregate ceilings remain
unchanged and fail by about 15.9 KiB ESM / 12.0 KiB CommonJS.

For a quote containing 100 / 1,000 / 5,000 paragraphs and the same number of
embedded reference definitions, repeated preserving export takes about
34 / 277 / 1,425 ms versus 1.1 / 6.4 / 31 ms for the actual parent's canonical
rewrite. Capture takes 19 / 188 / 953 ms versus 26 / 160 / 803 ms. These are
five-sample medians on a throttled Windows machine; both paths reopen to the
complete intended model, while only the new path retains untouched source.
Full-result verification is synchronous serialization work and should be kept
off a large document's per-keystroke path. Existing general editor latency and
retained-memory limits pass without changes. No competitive speed claim follows.

See `artifacts/container-reference-loaded-build-size-review-20261104.json` and
`artifacts/markdown-container-references-performance-review-20261104.json`.

## Complete-result proof checkpoint, 2026-11-04

Avoiding redundant fragment checks when complete-result validation succeeds adds
about 1.04 KiB raw / 0.24 KiB gzip to root/core closures. Root is 738.2 / 228.1 KiB
raw/gzip; core is 397.6 / 133.3 KiB. React and DOCX closures stay unchanged. These
static closures exclude external peers/dynamic imports and do not apply consumer
tree shaking. All individual entries and CSS pass. Aggregate ESM is 1,708.2 KiB
and CommonJS 1,421.5 KiB; their unchanged ceilings fail by 16.9 / 12.8 KiB.
The separate capacity proposal remains unapplied.

The actual a658e30 archive already retains the same source. In a throttled
Windows five-sample probe, repeated preserving export of a quote with 100 /
1,000 / 5,000 paragraphs and matching embedded definitions falls from about
31 / 303 / 1,568 ms to 11 / 70 / 348 ms. Distinct edited 5,000-paragraph inputs
fall from 1,573 to 347 ms, and cold export from 1,922 to 666 ms. Complete-result
parsing still runs on every proposed edit. Capture is about 1,052 / 1,021 ms
for 5,000 paragraphs; this optimization targets export, not capture.

This is not a universal speedup: a 1,000-paragraph heading-to-paragraph edit
requiring boundary repair rises from about 359 to 492 ms because the rejected
draft adds verification before the original repair path. Both versions retain
the required blank-line repair and complete model. Keep large synchronous
serialization off the per-keystroke path. General editor latency/growth and
retained-memory gates pass without changed limits. Sampled CPU profiles show
the repeated nested and pair-validation work removed from the successful path;
profile samples include initial capture and are not ordinary wall-clock timings.

See `artifacts/markdown-source-export-proof-performance-review-20261104.json`,
`artifacts/source-proof-loaded-build-size-review-20261104.json`, and the before/
after CPU summaries. Earlier pre-observer-fix timings and the failing observer
regression are retained. This measurement does not certify a release or parity.

## Block-kind repair checkpoint, 2026-11-04

Check/repair a changed child block's sequence before the complete draft proof.
This adds 47 raw bytes to root/core static closures, and 22/23 gzip bytes. Root
is 738.3 KiB raw / 228.1 KiB gzip; core is 397.7 / 133.3 KiB. React/DOCX remain
unchanged. Individual entries and CSS pass; aggregate ceilings are unchanged and
fail by about 17.0 KiB ESM / 12.8 KiB CommonJS. No capacity proposal was applied.

Against the actual 979c670 archive, the 1,000-paragraph heading-to-paragraph repair
probe improves from 521.7 to 186.2 ms, keeping exact source outside the necessary
separator repair and complete model equality. A 5,000-paragraph ordinary text edit
measures 366.2 / 364.1 ms; no general capture or small-sample improvement is
claimed. These are five-sample throttled Windows serialization timings. Existing
editor latency/growth and retained-memory gates pass unchanged; no full input-
responsiveness claim follows. Host scheduling of complete export remains a
separate audit, beginning with the issue workflow's eager export memo.

See `artifacts/markdown-boundary-repair-performance-review-20261104.json`,
`artifacts/boundary-repair-loaded-build-size-review-20261104.json` and the sampled
CPU profiles/summaries. Before/after archives retain the same supported source.

## Issue-workflow input checkpoint, 2026-11-04

The host now requests full source export only for a check, source entry or
export download. Raw-source download writes the unapplied buffer directly.
This is scheduling, not a weaker semantic proof or an engine acceptance cache.
Viewport rendering uses the existing 250-block threshold. Keyboard navigation
and pointer focus repairs add 2,003 raw bytes to root/React static import
closures: +479/+480 gzip bytes respectively. Core and DOCX closures are unchanged.
Individual entry and CSS limits pass; unchanged aggregate ceilings fail by
18.9 KiB ESM / 14.5 KiB CommonJS. No capacity proposal was applied.

In the actual Vite development issue host, three native input events in a
5,000-paragraph document previously triggered six full exports and measured
539.8/411.5/360.6 ms from beforeinput to two animation frames. The final Chromium
journey records 37.7/37.7/35.2 ms, Firefox 36/42/42 ms and WebKit 160/88/99 ms,
with zero typing/import exports and 37 initially mounted paragraphs. Eight
explicit exports per engine are positive controls; complete downloads and
expected models are checked. Development React behavior, three samples and two
animation frames are not production INP/paint certification. The separate
production Chromium journey checks normal writing/file handoff, not those large-
document timings. Export itself remains synchronous when explicitly requested.

3,898 tests and twelve desktop browser journeys pass. The final latency queue
failed only 100-block server-HTML p95 (47.34 ms / 35 ms); an isolated rerun of the
unchanged script passes (23.20 ms). Both reports remain available; this is not
proof the earlier failure cannot recur. Heap, growth and retention checks pass.
See `artifacts/issue-input-verification-20261104.json`, the final/recheck logs and
`artifacts/issue-input-final-loaded-build-size-review-20261104.json`. Full fresh
CI and release/capacity review remain required.

## Optional site-font loading, 2026-11-04

Remove the blocking Google Fonts CSS import and explicitly call the browser-only
site loader from the eight existing site entry modules. The library runtime is
byte-identical to the issue-input checkpoint. No package side-effect declaration,
API snapshot, individual/aggregate ceiling, CSS budget or performance gate changes.
The earlier 10-second cold production render appears at about 0.25–0.28 seconds
in three local Chromium follow-up samples with actual external fonts enabled;
this is limited observational evidence, not a general latency guarantee. A
three-engine production test proves native typing while a deliberately held
font response is still pending. Source/file/reader journeys still pass.
See `artifacts/site-font-verification-20261104.json` for samples and retained
failure/diagnostic controls. Full current-head CI and prior capacity review stay
open; this website fix does not make the library's aggregate size gate pass.

## Nested selection repair, 2026-11-04

Generalizing sibling text-block replacement into nested parents adds 286 raw /
98 gzip bytes to the platform-neutral core's static ESM closure. Together with
the same-cell Shift-click repair, root and React closures add 389 raw / 124 gzip
bytes. DOCX's closure is unchanged. These are sums of independently compressed
emitted chunks, excluding dynamic imports, peers, CSS and application code;
they are not startup or typing timings and do not apply consumer tree shaking.

The current aggregate gates remain red by 19.3 KiB ESM / 14.8 KiB CommonJS;
individual limits and CSS pass. No ceiling or performance expectation changes.
The full local latency, heap and retention checks pass. Native nested editing
passes in all three desktop engines, while separate download, Firefox label
input and structural selection failures remain explicit release work.
See `artifacts/nested-sibling-verification-20261104.json` for the archive and
loaded-size evidence, including the failed browser attempts. This is a bounded
repair with measured growth, not a general production certification.

## Code-label pointer repair, started 2026-11-04

Move the existing label handler from click to an additive pointer-down hook so
native focus cannot first restore an unrelated heading caret. Root/React static
closures add 370 raw bytes (root gzip +39; React gzip +33). Core and DOCX closures
are unchanged. The optional event type changes two plugin declaration hashes;
the public declaration graph still contains 419 files and its no-DOM boundary
still contains 122 modules. No acceptance ceiling changes.

All 3,918 units, package/workerd and five recorded mouse/touch/source/reader
workflows pass. Local latency is unresolved: the first run fails 5,000-block
server HTML p95 (713.02 ms / 500 ms), and an unchanged isolated recheck fails
1,000-block p95 (138.50 ms / 120 ms). Both reports remain evidence; unchanged core
byte counts do not establish a cause or waive either failure. Retention checks
pass. Aggregate budgets remain red by 19.7 KiB ESM / 15.1 KiB CommonJS; individual
limits and CSS pass. See `artifacts/code-label-verification-20261104.json`.
Fresh complete CI, performance diagnosis and broader production work remain open.

## Bundle literal compaction checkpoint

Build source `9e578e4` shares repeated ESM string literals and improves the existing CommonJS alias cost estimate. The ESM transform skips hoisted function declarations to preserve cyclic imports and keeps directives and tree-shaking annotations attached to their code. Source maps still reach the original TypeScript.

| Aggregate runtime code | Before | After | Limit |
| --- | ---: | ---: | ---: |
| ESM | 1,733,488 B | 1,724,439 B | 1,731,840 B |
| CommonJS | 1,515,426 B | 1,506,176 B | 1,513,472 B |

The existing aggregate, individual entry and CSS checks pass. The package smoke test passes in ESM and CommonJS, including consumer tree shaking. The Node declarations-only boundary check, local workerd smoke test and eight compactor tests also pass. The table measures emitted bytes.

## Optional publishing adapters in a browser application

The package smoke check builds a browser application with `StarterKit` and
`EditorView` twice. It checks that DOCX, ODT, EPUB and template fields stay
outside the entry and its static dependencies. It then verifies that they
appear in emitted chunks when the host registers dynamic imports. Run
`pnpm build` followed by `pnpm test:package` to measure the initial JavaScript.

A separate Vite measurement with the same toolchain, ES2022 target and CSS
import compared published beta.5 to source `f7923d2038fd`.

| Measurement | Published beta.5 | Local candidate | Change |
| --- | ---: | ---: | ---: |
| Editor-only initial JavaScript, gzip | 172,209 B | 176,260 B | +2.35% |
| Installed ESM runtime code | 1,728,749 B | 1,904,957 B | +10.19% |

The candidate with all three adapters configured for on-demand loading measured
178,277 B gzip of initial JavaScript, including the loader and shared chunks.
The format-specific code loaded only through the dynamic imports. The candidate
passed individual, aggregate and CSS size budgets with the existing limits.

Adding the separate template fields entry increased installed runtime code by
2,606 B ESM and 2,617 B CommonJS. The aggregate allowances increased by 2.625
KiB each. In the package smoke test, the editor without optional entries
measured 176,231 B of initial JavaScript gzip, the same as its preceding build.

Editable block slots add 2,201 B ESM and 2,067 B CommonJS to the optional
entry. Repairing rejected native composition adds 530 B ESM and 345 B CommonJS
to the shared view build. The default editor's initial JavaScript measures
176,325 B gzip, up 94 B. The package check verifies that the block slot code
stays out of that initial load.

Bound slot synchronization and validation add 2,690 B ESM and 2,370 B
CommonJS to the optional entry. The editor without optional entries still
measures 176,325 B initial JavaScript gzip.

Replaying exact text, mark, and split edits in bound peers adds 1,235 B ESM and
1,173 B CommonJS to the optional template entry. The retained Yjs repair for
formatted empty runs adds 151 B ESM and 131 B CommonJS. Both additions are
covered by the aggregate size budgets. The editor without optional entries
still measures 176,325 B initial JavaScript gzip. The smoke consumer that
configures all four optional entries for on-demand loading measured 182,300 B
initial JavaScript gzip, up 3,756 B from the preceding build of that consumer.

The new-comment keyboard focus repair adds about 0.3 KiB per build of the
React comments entry. Its measured sizes are 14,055 B ESM and 12,281 B
CommonJS. The comments entry limits are now 14 and 12.25 KiB, and the
aggregate limits each increase by 0.5 KiB. The editor-only startup bundle
still measures 176,325 B gzip, and the consumer that enables all four
optional entries on demand still measures 182,300 B gzip.

Across the publishing and review work to this point, installed ESM runtime
code grew 10.75% over the recorded beta.5 baseline, to 1,914,647 B.
The editor-only startup measurement grew 2.39% over that baseline. The
package check still verifies that none of the four optional publishing
entries is in the editor's static dependency graph.

## Optional whiteboard

The whiteboard adds 10,103 B ESM and 9,637 B CommonJS to the emitted runtime
inventory. Its optional stylesheet is 1,673 B. The aggregate limits increase
by 10 and 9.5 KiB, respectively. The CommonJS core facade has a 64 B allowance
for changed shared chunk aliases. Board model, DOM and stylesheet budgets
are tracked individually.

A fresh consumer build measures 176,333 B gzip of initial JavaScript for the
editor alone, up 8 B. With publishing, template fields, and both board entries
registered as dynamic imports, it measures 180,728 B gzip of initial
JavaScript. Each listed optional entry is verified outside the static import
graph, including the board model and DOM view.

Formatted notes and document cards add 5,007 B ESM and 5,215 B CommonJS to
the emitted inventory. The optional stylesheet adds 611 B. The aggregate
limits rise by 5 and 5.25 KiB, with measured increases to the board DOM and
stylesheet limits. The editor-only startup build measures 176,362 B gzip
(29 B more), with the board still excluded from the static import graph.
With all six optional entries registered dynamically, startup measures
180,773 B gzip.

Drawing and erasing add 4,734 B ESM and 4,046 B CommonJS to the emitted
inventory, plus 992 B to the board stylesheet. The board DOM, stylesheet,
and aggregate limits rise to cover the measured additions. The editor-only
startup measurement stays at 176,362 B gzip. The setup with all six optional
entries registered dynamically still measures 180,773 B gzip, and the
package check verifies the board stays outside the initial import graph.

Embedded whiteboard images add 3,953 B ESM and 3,891 B CommonJS to the
emitted inventory. The board stylesheet adds 222 B. The aggregate limits
each rise by 4 KiB, and the board DOM and stylesheet limits cover their
measured additions. The editor-only startup stays at 176,362 B gzip.
With all six optional entries registered dynamically, startup measures
180,840 B gzip. The test still excludes all six from the standard
editor's initial import graph.

SVG and PNG export add 6,012 B ESM and 5,396 B CommonJS to the emitted
inventory. The board DOM and aggregate limits rise to cover that optional
code. The editor-only startup measurement stays at 176,362 B gzip.
With all six optional entries registered dynamically, startup measures
180,845 B gzip.

The frozen build at `12bd48b2f6c5` reproduced those startup numbers in the
package smoke test. A separate comparison using the same Vite fixture with a
CSS import on published beta.5 and the frozen build measured 172,209 B and
176,390 B of initial JavaScript gzip (+2.43%). Installed ESM runtime code grew
from 1,728,749 B to 1,944,456 B (+12.48%) under the aggregate budget's counting
rules. DOCX, ODT, EPUB, template fields, and both whiteboard entries stay
outside the standard editor's static dependency graph. Existing aggregate
limits passed with 1,016 B of ESM headroom and 1,087 B of CommonJS headroom.
The main stylesheet had 133 B of headroom.

Optional whiteboard collaboration adds 1,895 B ESM and 1,663 B CommonJS to
the aggregate build. The aggregate allowances increase by 1 KiB and
0.6875 KiB. The package smoke test still measures 176,362 B gzip for the
standard editor. With all six optional entries registered on demand, its
initial JavaScript measures 183,152 B gzip.

Granular formatting for shared whiteboard cards adds 1,053 B ESM and 977 B
CommonJS to the aggregate build. The aggregate allowances increase by
1 KiB and 0.9375 KiB. Standard editor startup remains 176,362 B gzip, and
the setup with all six optional entries registered on demand measures
183,155 B gzip.

Paragraph splits on shared whiteboards add 766 B ESM and 637 B CommonJS
to the aggregate build. The aggregate allowances increase by 0.75 KiB and
0.625 KiB. Standard editor startup remains 176,362 B gzip. With all six
optional entries registered on demand, startup measures 183,139 B gzip.

Identity-preserving paragraph joins in the core editor and whiteboard add
1,521 B ESM and 1,355 B CommonJS to the aggregate build. The aggregate
allowances increase by 1.5 KiB and 1.3125 KiB. Standard editor startup
measures 176,532 B gzip, up 170 B. With all six optional entries registered
on demand, startup measures 182,522 B gzip.

Exact shared card draft saves, marked insertions, and retained join routing
add 4,169 B ESM and 3,536 B CommonJS to the aggregate build. The aggregate
allowances increase by 4.125 KiB and 3.5 KiB. Standard editor startup measures
176,607 B gzip, up 75 B. With all six optional entries registered on demand,
startup measures 183,475 B gzip.

Admitted board sessions and scoped retained-checkpoint merges add 696 B ESM
and 655 B CommonJS to the aggregate build. Both aggregate limits rise by
0.75 KiB. The standard editor still measures 176,607 B of initial JavaScript
gzip. The consumer loading six optional entries on demand measures 183,476 B
gzip, up 1 B. All six entries still stay outside its static import graph.

Document frames add 2,672 B ESM and 2,156 B CommonJS to the aggregate build.
The aggregate limits rise by 2.75 and 2.25 KiB. The whiteboard DOM entry and
its optional stylesheet also receive measured capacity increases. Standard
editor startup still measures 176,607 B gzip. The consumer loading six
optional entries on demand measures 183,471 B gzip, with those entries
outside the initial import graph.

Automatic document-frame sizing adds 1,392 B ESM and 1,172 B CommonJS to the
aggregate build. The DOM entry limits rise to 20 KiB ESM and 17.5 KiB CommonJS.
The aggregate limits increase by 1.25 and 1 KiB, respectively, and the optional
stylesheet fits its allowance. Editor-only startup remains 176,607 B gzip.
The consumer registering all six optional entries on demand measures
183,479 B gzip, with those entries outside the static import graph.

Custom whiteboard shapes add 2,876 B ESM and 2,360 B CommonJS to the aggregate
build. The aggregate limits rise by 3 and 2.5 KiB. The optional board DOM
entry limits rise to 21.5 and 18.75 KiB and its stylesheet limit to 4.5 KiB.
Standard editor startup remains 176,607 B gzip. The consumer registering
the six optional entries on demand measures 183,477 B gzip, and those
entries stay outside its static import graph.

Whiteboard clipboard transfer adds 4,094 B ESM and 3,615 B CommonJS to the
aggregate build. The whiteboard DOM limits are 22.5 KiB ESM and 19.5 KiB
CommonJS. Aggregate limits are 1,920 and 1,685.5 KiB, respectively. The
standard editor still measures 176,607 B gzip at startup. The consumer
registering the six optional entries on demand still measures 183,477 B gzip.

The custom artwork renderer adds 3,115 B ESM and 2,834 B CommonJS to the
optional whiteboard DOM entry and the aggregate build. Its entry limits are
25.5 KiB ESM and 22.25 KiB CommonJS. Aggregate limits are 1,923 and
1,688.25 KiB, respectively. The standard editor still measures 176,607 B
gzip at startup, or 183,478 B when the six optional entries are registered
for on-demand loading.

Whiteboard keyboard and touch focus add 1,311 B ESM and 1,058 B CommonJS
to the optional whiteboard DOM entry and the aggregate build. Its entry
limits are 26.75 and 23.375 KiB. Aggregate limits are 1,924.25 and
1,689.25 KiB. The standard editor still measures 176,607 B gzip at
startup. Registering the six optional entries on demand measures
183,485 B gzip.

Chart annotations and their Word export add 5,204 B ESM and 4,989 B
CommonJS to the aggregate build. The DOCX CommonJS entry measures
182,050 B with a 178 KiB limit. Aggregate limits are 1,929.25 and 1,694
KiB. The standard editor still measures 176,607 B gzip at startup, with
the charts and DOCX entries outside the static graph. The consumer with
six optional entries registered for on-demand loading measures 183,476 B gzip.

## Cumulative package size at `80737138a891`

The comparison uses the published `0.5.0-beta.5` package and the local build.
Installed JavaScript follows the aggregate budget's counting rules and excludes
the full emoji data entry. Both startup measurements use the same minified
Vite build of `StarterKit` and `EditorView` with the main stylesheet.

| Measurement | Published beta.5 | `80737138a891` | Growth |
| --- | ---: | ---: | ---: |
| Installed ESM runtime | 1,728,749 B | 1,975,220 B | 14.26% |
| Installed CommonJS runtime | 1,510,936 B | 1,734,400 B | 14.79% |
| Initial editor JavaScript, gzip | 172,209 B | 176,635 B | 2.57% |

The existing budgets passed. The package smoke test verifies that DOCX, ODT,
EPUB, template fields, charts and both whiteboard entries stay outside the
standard editor's static import graph. A separate build that registers DOCX,
ODT and EPUB as lazy imports starts at 178,637 B gzip and emits all three
adapters in chunks loaded on demand. [Package smoke test](../scripts/smoke-package.mjs).
