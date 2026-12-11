# Markdown semantics and source fidelity

## Lists immediately after block quotes

List markers at the quote’s parent indentation end the quote, including
numbered lists that start at zero or two and markers for empty items. A line
marked with `>` follows the paragraph interruption rules inside the quote.
Deeper unmarked list syntax and an unquoted `--` stay literal in a running
paragraph. An unquoted `---` can open a thematic break.

These boundaries also apply when quotes and lists are nested. An outdented
`--` can continue the quote inside a list item without splitting the list.
When the outer quote marker is absent, a deeply indented `>`, heading marker,
or dash underline can remain part of the current item’s paragraph. Explicitly
marked quotes and correctly indented headings still create their own blocks.

When a line of `=` or `--` lacks a prefix or indentation required by the open
paragraph, it stays literal. Following lazy continuation text stays in the
same paragraph. A marked, correctly indented underline still creates a Setext
heading in its own container. A short marker can also start a paragraph after
an already completed block.

Sixty-eight LF/CRLF checks compare these cases with the CommonMark reference
and verify exact untouched source. The Conversion Lab journey checks a quote
followed by a list starting at two, plus a quote inside a list item where a
literal `--` is followed by an unindented sentence. It edits another paragraph,
verifies the Markdown download, then opens and reimports the downloaded HTML.
These cases supplement the 652 official examples.

## Link destination and title boundaries

The default Markdown parser keeps malformed bare link and image destinations
literal, including spaces inside parentheses and spaces after a backslash.
Angle-bracket destinations require an escape for a literal opening angle
bracket. Quoted titles can contain unmatched parentheses, and a destination
can begin on the line after the link's opening parenthesis. If malformed
inline syntax follows a valid shortcut reference, the reference still
resolves and its suffix stays visible.

Twenty-two supplemental LF/CRLF checks compare the parsed meaning with the
development-only CommonMark reference and verify exact untouched source.
The official corpus scores are unchanged. Recorded Chromium, Firefox and
WebKit checks edit a different paragraph in the Conversion Lab and verify
that the actual Markdown download retains both the original valid link and
the literal malformed syntax.
[CommonMark link grammar](https://spec.commonmark.org/0.31.2/#link-destination)

## Consistent Unicode reference matching

Markdown reference labels use the pinned Unicode 17 full case-fold mappings.
This resolves the same link on runtimes with older Unicode tables and
preserves the original spelling in source-aware exports. The generated table
combines ranges with explicit mappings for irregular and multi-character folds.
The generator produces identical output on Node 20 and 24.

Before this change, the built importer left two Unicode 17 references as
literal text on Node 20.19.5. After the change, Node 20.19.5 and 24.22.1
resolve both references to the same target. An exhaustive comparison matched
all 1,114,112 code points against the official CaseFolding data. The default
and complete-file CommonMark body profiles retain their existing scores.

## CommonMark source review in the Conversion Lab

The lab offers a single source-review option for the next Markdown files.
It composes the existing complete-source adapter and the standard inert
anchor, raw-text, and unfinished-source extensions. It uses the safe reader
export with a policy that blocks external resource loads. The original source
panel and Markdown download still let authors inspect and retain raw syntax.
Arbitrary custom HTML tags need a host-defined allowlist. The separate
complete-file corpus profile uses its own explicit tag registrations.
[Conversion Lab workflow](CONVERSION_LAB.md#workflow).

The whole-document HTML adapter can combine blocks or move source into root
metadata. When the editor changes a block that the Markdown parser can still
identify by a unique physical span, the source exporter rewrites that span and
reparses the complete candidate with the original adapter. A successful proof
retains the other source bytes, including declarations and an unfinished tag
at EOF. It may omit an unchanged editor-generated trailing caret paragraph.
Appending blocks keeps the original source when reparsing confirms that the
new blocks remain separate. Earlier edits to independently owned spans can be
saved in the same export. If an unfinished HTML token would absorb the
addition, the exporter uses its reported canonical fallback.
Ambiguous spans, changes to unowned regions, and failed proofs can still fall
back to canonical Markdown, which the lab reports separately.

## Inactive URI autolinks and complete-file body verification (2026-11-07, unreleased)

`retainBlockedAutolinks: true` captures a blocked angle-bracket URI using
`createInertHTMLAnchorExtension()`. The document stores its destination
and editable label in an inactive anchor. The normal HTML exporter renders
a span with a data payload. Approved destinations keep their ordinary link
behavior. The option falls back to literal Markdown when the matching
extension is absent or the address exceeds its bounded input size.

In the conversion lab, select **Preserve supported HTML structure** and
**Preserve blocked Markdown autolinks as inactive data** before uploading.
The settings follow the file through editing and reimport. Exact Markdown
source export keeps the original angle-bracket syntax where the source
proof applies. An edited label can also use the safe HTML carrier in a
canonical Markdown export with the same HTML-aware schema.
[Conversion lab workflow](CONVERSION_LAB.md).

The explicit complete-file profile matches **652/652** CommonMark 0.31.2 body
examples on both LF and CRLF. It combines the complete-file source adapter
and its schema extensions, `frontmatter: 'markdown'`, `autolinkLiterals: false`,
`retainBlockedAutolinks: true` and `omitMarkdownCaretHosts: true` during source
export. This adds examples 596, 598–599 and 601 to the 648/652 profile. The
same neutral semantic comparator checks every case. A separate check verifies
all 1,304 untouched Markdown snapshots exactly.

`exportHTMLSource` reconstructs source data, including original href values,
and returns `sanitized: false`. The corpus compares its parsed body without
executing it. The editor, the conversion lab and `HTMLExporter` use the safe
carrier for viewing and download. The default Markdown and safe-reader
profiles retain their separately measured behavior. These checks cover the
official body corpus and the documented source model, with independent
verification for native model retention and layout.

Three recorded browser journeys compare a standard import and an inactive
import, type into the draft, download Markdown, and open the actual safe
HTML export in the browser. The native reader DOM contains two inactive
carriers and one approved link. Unit checks also cover hostile schemes,
quote-shaped payloads, nested link boundaries, literal code and escapes,
and canonical Markdown after a label edit. The runtime change adds 476 ESM
and 355 CommonJS bytes across the top-level build. The Markdown and HTML
regression suite passes 1,790 tests across 86 files. Build, types, API,
package smoke and headless checks pass. The four size overruns remain open.

## HTML export of empty Markdown containers (2026-11-07, unreleased)

Use `HTMLExporter.export(document, { omitMarkdownCaretHosts: true })` when a
reader should see empty quotes and list items exactly as the Markdown
describes them. The editor still supplies a paragraph for typing. Export
omits that child only when the original parsed container remains intact.
Authored blank paragraphs, edited content, and paragraphs in rebuilt or
JSON-reopened containers stay in the output. The parser tracks the original
container with weak in-memory identity.

In the conversion lab, import Markdown, select **HTML** under **Export and
reopen**, and check **Omit Markdown’s editor-only caret paragraphs in HTML**.
The lab marks earlier export checks as outdated when this setting changes.
Reimport can create a new caret for the editor when needed. Inspect the
downloaded HTML in a browser for its reader structure.

The explicit complete-file source adapter also accepts the option. With
Markdown-body delimiters and literal addresses it reaches **648/652** body
projections on LF and CRLF. The additional matches are examples 207, 218,
239–240, 280–284 and 315. The same neutral comparison checks all 652 examples.
The four remaining examples use disallowed URI schemes. Source capture still
passes 1,304 exact untouched-source checks. Plain Markdown, YAML-aware
capture and the opt-in profile retaining caret children keep their prior
scores. The complete-file source writer returns unsanitized source data.
The conversion lab uses the safe HTML exporter.

Three recorded desktop browser journeys download default HTML, enable the
option, inspect the actual reader DOM, then type into the previously empty
quote and download it again. Screenshots confirm the authored quote and
blank paragraph survive. The focused Markdown and HTML suite passes 1,780
tests across 85 files. Build, types, API, package smoke and headless checks
pass. The change adds 557 ESM and 603 CommonJS bytes to
the top-level runtime build. Four existing size overruns remain open.

## Markdown-body delimiters and literal addresses (2026-11-07, unreleased)

`parseWithSource` recognizes leading YAML frontmatter as metadata by default.
For files where the same delimiters are authored Markdown, select
`frontmatter: 'markdown'`. The source snapshot then covers the entire input
body. Use the existing `autolinkLiterals: false` option to keep bare URLs and
email addresses as text. Explicit links still use the normal safe URL policy.

```ts
const { document, source } = MarkdownImporter.parseWithSource(markdown, schema, {
  frontmatter: 'markdown',
  autolinkLiterals: false,
});
const saved = MarkdownExporter.exportWithSource(document, source);
```

Edited exports validate the proposed source with the same prefix policy.
Parser-owned block spans now support an inline HTML projection when the span
matches the imported document. This allows an unchanged thematic rule and
adjacent Setext heading with inline markup to survive a later paragraph edit.
Whole-document and block HTML projections keep their existing boundaries.

The conversion lab offers **Use CommonMark rules for delimiters and bare
addresses** under **Options for the next files**. Uploading the same file
twice lets you compare the two readings. Editing, export and the round-trip
check use the policy saved with each file. [Conversion lab workflow](CONVERSION_LAB.md).

With the explicit complete-file source adapter, this source-capture profile
matches **638/652** CommonMark 0.31.2 body projections on both LF and CRLF.
The gate separately verifies **1,304 exact untouched-source outputs**. The
new setting recovers examples 96 and 98 compared with YAML-aware source capture.
Disabling bare-address linking adds examples 608, 611 and 612. Default Markdown
still matches 563/652, plain complete-file parsing 635/652 and YAML-aware
complete-file capture 633/652. Ten synthesized caret-host differences and four
URI policy differences remain in this capture profile with caret children. Native HTML model
retention and layout fidelity have separate checks.

The corpus fixture records each expected example. The browser journeys upload
two copies of a CRLF file, edit one paragraph, download the actual Markdown and
reopen it. The download preserves the untouched delimiters, emphasis spelling
and line endings. All three recorded built-site journeys pass in Chromium,
Firefox and WebKit. Screenshots show the thematic rule, heading, literal
address and explicit link in the reopened reader. The Markdown-focused suite
passes 1,096 tests across 46 files. Build, types, API, package smoke and the
headless boundary also pass.
The library change adds 48 raw ESM bytes and 38 raw CommonJS bytes across the
top-level runtime files. The existing four size overruns remain release gates.

## Block-kind boundary repair (2026-11-04, unreleased follow-up)

Changing a captured child block's kind can remove the syntax that separated it
from its neighbour: a heading followed immediately by text becomes two paragraphs
that need a blank line. The affected sequence now runs its existing local
boundary proof/repair before proposing the complete source candidate. Other
sequences keep their original compact spelling. Complete-document equality with
the captured parser policy is still mandatory; failed proposals retain the
existing fallback. Native captures without a complete parser retain their local
validation path. This adds no acceptance cache or parser dependency.

All 3,888 units / 266 files pass. Three new parameterized tests cover nine quote,
nested-quote and code-block kind/line-ending combinations. Public package and
Worker checks also cover six ordered/bulleted list combinations. Types/API/
headless, package/workerd, unchanged conformance and local latency/retention gates
pass. Three recorded desktop journeys use the real Paragraph toolbar in Chromium,
Firefox and WebKit, with nested demotion, undo/redo, native typing, complete-model
checks and actual downloaded-file reopening. Eighteen CRLF exports reopen
correctly; twelve captures and six sampled frames per recording were reviewed.

The 1,000-paragraph kind-change repair probe improves from about 522 to 186 ms
against the actual 979c670 archive, preserving the same source and model. The
ordinary 5,000-paragraph text-edit probe measures about 366 / 364 ms; capture and
small-sample timings vary, with no claimed improvement. These are five-sample
throttled Windows serialization measurements, not keystroke or competitive
benchmarks. This supersedes the earlier heading-to-paragraph repair regression;
it does not remove every possible failed-draft cost.

Root/core import closures add 47 raw bytes and 22/23 gzip bytes; React/DOCX stay
unchanged. Existing individual entry/CSS caps pass; aggregate capacity acceptance
and full current-head CI remain open. The next direct UI audit includes eager
host serialization, such as `IssueEditor.tsx`'s `exportWithSource` memo on document
changes. Export timing alone does not prove input responsiveness. Footnote,
nested HTML-adapter and independent inline source ownership, broader CommonMark
and release certification remain open. Evidence:
`artifacts/markdown-boundary-repair-verification-20261104.json`.

## Complete-result source proof (2026-11-04, unreleased follow-up)

Snapshots with a private complete-document parser first propose source patches
without repeating every fragment and adjacent-block parse. The complete candidate
must still reparse to the exact intended Fountain node using the captured parser
policy. Every different edit is checked; there is no cache accepting an unproven
changed document. Captures without a complete parser keep their existing local
validation path.

If the draft fails, the existing nested-source and separator repair pipeline
still runs. Generated reference definitions and speculative loss reports remain
isolated until a result is accepted. A valid fallback definition footer is still
required when a defining container is replaced. The real editor's automatic
trailing caret paragraph remains part of complete-document equality.

Loss observers are observational: an exception in `onLoss` cannot prevent an
otherwise valid export. This now also holds when deferred reports are delivered
from aligned or structurally mapped source exports. Returned loss reports remain
available, and rejected drafts do not deliver duplicate callbacks.

This changes verification cost rather than supported Markdown syntax. Footnote,
nested HTML-adapter and independent inline source ownership, full CommonMark,
aggregate capacity acceptance and release certification remain separate work.
No public signature, parser dependency, conformance expectation or numerical
acceptance limit changes.

All 3,885 units / 266 files pass, including nine targeted proof/reporting tests.
Types/API/headless, package/workerd, unchanged conformance, local latency and
retained-memory checks pass. Six recorded desktop journeys cover the issue editor
and conversion lab in Chromium, Firefox and WebKit. Thirty-six downloaded CRLF
exports reopen correctly. Twenty-four captures and six sampled frames from each
recording were reviewed. An initial WebKit actionability timeout before clicking
the download button is retained; the separate repeat and all six final journeys
pass without forced clicks or longer timeouts. Its root cause is not established.

Against the actual preceding tarball, repeated preserving export of one edited
paragraph in a 5,000-paragraph quote with 5,000 definitions falls from about
1,568 to 348 ms; distinct edited inputs take 1,573 / 347 ms, and cold export
1,922 / 666 ms. Both builds retain exact unrelated source and reopen completely.
The fallback case remains important: changing a heading into a paragraph in a
1,000-paragraph quote needs blank-line repair and takes about 359 / 492 ms.
Failed drafts add work. These five-sample throttled Windows measurements are
serialization costs, not keystroke or competitive benchmarks.

Root/core static closures grow by about 1.04 KiB raw / 0.24 KiB gzip; React and
DOCX are unchanged. Individual entry/CSS caps pass; the existing aggregate caps
and full current-head CI remain open. Evidence:
`artifacts/markdown-source-export-proof-verification-20261104.json`.

## Container-carried shared definitions (2026-11-04, unreleased follow-up)

Native list/quote source capture can now retain definitions physically written
inside a container, while keeping their document-wide link meaning. The parser's
own definition discovery supplies an unprefixed fallback footer in original
discovery order. This is source data, not a foreign AST or an executable extension.
Unrelated nested text edits and checkbox changes retain their literal source,
including the original embedded definitions.

These snapshots also validate the complete proposed document with the original
parser policy. Checking each fragment against a frozen reference map alone cannot
prove what a real reader sees after containers are reordered. Conflicting first
definitions therefore cannot silently rebind distant links. Removing a defining
container retains the captured definitions when needed for unchanged references;
replacing it with another block can require the same repair even if root block
count stays unchanged. A candidate with an appended footer is accepted only after
complete Fountain-node equality. Otherwise canonical fallback and loss reports
remain. Structural exports may remove container prefixes in the fallback footer;
they do not promise identical spelling of the complete changed file.

Materialized footnotes, nested HTML-adapter ownership, independent inline source
ownership and broader CommonMark remain open. Existing source depth/ownership
bounds remain. Native imports without these nonlocal scopes keep their local
verification path. No schema, public API, runtime parser dependency or acceptance
limit is added.

All 3,876 units / 265 files pass, including 36 new cases and the focused 213-test
set. One older fallback expectation was updated to require exact source retention
while preserving its complete-model equality assertion; the initial failing run
and final full pass are retained. The API review confirms only documentation
changed in two declaration files; signatures are identical and all 419 declaration
hashes are checked. Types/headless, package/workerd, unchanged conformance and
latency/memory checks pass.

Recorded Chromium/Firefox/WebKit journeys edit quote/list text, remove a quote
using the toolbar, undo it, export and upload the actual unwrapped draft, and
operate task checkboxes. Twenty-four actual CRLF exports reopen completely.
Twelve captures and six video samples per engine were inspected. The first browser
attempt exposed an incorrectly indented task sample; its failed records are
retained, and the corrected sample asserts a linked paragraph before interacting.

The complete-result proof costs about 1,425 ms for repeated export of a throttled
5,000-paragraph quote with 5,000 embedded definitions, versus 31 ms for the parent's
canonical rewrite. Capture is about 953 / 803 ms. Root/core closures grow about
1.11 KiB raw / 0.28 KiB gzip; React/DOCX stay unchanged. This additional fidelity
work is not a speed advantage. Schedule expensive serialization deliberately.
The two aggregate size ceilings and full current-head CI remain open; individual
entry/CSS caps pass. No acceptance limits or conformance scores changed. Evidence:
`artifacts/markdown-container-references-verification-20261104.json`.

## Nested root-reference source (2026-11-04, unreleased follow-up)

Native Markdown source capture now carries the original root reference map into
lazy list/quote ownership. Editing one item, quoted paragraph or task checkbox
can retain unrelated reference labels, emphasis delimiters, nonsequential list
markers, quote prefixes and LF/CRLF/CR spelling. Definitions before or after
the container retain their original first-definition precedence and titles.
The original immutable source snapshot remains reusable after repeated edits.

Parser-derived root spans also capture loose lists and adjacent blocks in these
scopes. Root definitions are owned only as trivia outside the captured content
regions. If a loose list consumes blank placeholders left by reference extraction,
the trailing region is released only after reparsing proves the complete same
Fountain node. Boundary/footer checks still validate structural edits and moved
open fences against the original shared scope. A generated definition cannot
claim original separator ownership merely by using a familiar label.

Every proposed nested replacement must reparse to the complete intended node,
including attributes and marks. New reference-style generation, ambiguous source
mapping, unsupported layout or changes to container structure retain canonical
fallback and loss reporting. Containers that themselves carry shared definitions,
footnote materialization, independent inline ownership and nested HTML-adapter
ownership remain open. Source capture retains its existing depth/ownership bounds;
reaching them does not limit ordinary parsing. No foreign AST, new runtime parser
dependency, schema change or public API is introduced.

All 3,840 units / 264 files pass, including the focused 177-test set and 53 new
cases. Recorded Chromium/Firefox/WebKit conversion-lab journeys use native typing,
undo/redo and task checkboxes. Eighteen actual exports retain exact CRLF source
and reopen to the complete intended model; an actual downloaded draft is uploaded
again in each engine. Twelve editor captures and six video samples per engine
were inspected. Types/API/headless, package, real workerd, unchanged conformance,
latency and retained-memory checks pass. The initial bundle-diagnostic invocation
used the wrong directory; its corrected invocation and failed log are retained.

The throttled 5,000-item/reference probe retains the untouched loose-list source
at a repeated-export median of about 181 ms versus 34 ms for the parent's canonical
rewrite. Capture costs about 1,363 versus 993 ms. Root/core static closures grow
about 1.44 KiB raw / 0.37 KiB gzip; React/DOCX closures remain unchanged. These
are serialization/capture measurements, not typing-speed claims. Full current-head
CI and the two aggregate size ceilings remain open; individual entry/CSS ceilings
pass. No acceptance limits or conformance scores changed. See [measured costs](BUILD_SIZE.md).
Verification details: `artifacts/markdown-nested-references-verification-20261104.json`.
This is not full CommonMark conformance or a release claim.

## HTML-adapted source boundaries (2026-11-04, unreleased follow-up)

Registering `parseHTMLBlock`, `parseHTMLInline`, `parseHTMLParagraph` or
`parseHTMLFlow` must not let an unchanged EOF-open fence consume moved blocks
or an appended link-definition footer. Local HTML policies now participate in
the existing parser-owned boundary checks, including captured reference scope.
This fixes the actual issue-editor demo, whose HTML-table adapter is installed
even when a draft contains only ordinary Markdown. Native-only imports retain
their existing path; nested source ownership under HTML policies remains
conservative. Whole-document HTML conversion still disables per-block capture
when invoked.

Pairwise boundary checks cannot establish arbitrary host-adapter semantics.
A flow adapter can change the first block based on a third block. Therefore
HTML-adapted partial-source exports also reparse the complete proposed body
with the original policy and compare the complete Fountain node, including
attributes and marks. A mismatch or exception rejects partial reuse and falls
back to canonical export. Frontmatter remains inert and is excluded from that
body parse. This checks Fountain's own model, not equality with a foreign AST.
Canonical export remains subject to normal schema/format loss reporting; no
arbitrary adapter is promised a lossless Markdown representation.

HTML callbacks must be synchronous, deterministic and safe to call repeatedly
during capture/export verification. Built-in import fallback and TeX issue
callbacks are silenced for speculative checks. Side effects or diagnostics
performed inside a host's adapter remain the host's responsibility. No callback,
runtime parser dependency, public API or semantic-score change is added.

All 3,787 unit tests / 263 files pass, including 68 new cases. Actual packed
ESM/CommonJS root/core imports pass 200 contracts without fake DOM; real workerd
passes 50. The three recorded issue-editor journeys use actual file uploads,
Enter/typing, downloads, reopening, undo/redo and source/reader modes. Twelve
actual exports retain CRLF and reopen to the intended complete model. Twelve
editor/reader captures and six sampled video frames per engine were inspected.
The pre-repair browser failure, original downloaded bytes and an explicitly
labelled reopening of that old download in the current viewer are retained.

Types, API/headless boundaries, package, conformance and direction/mapping
retention checks pass. The first performance run narrowly failed the 100-block
server-HTML p95 cap (35.86 ms / 35 ms); a separate repeat passed unchanged limits
(30.46 ms), and both reports are retained. Custom HTML source export has an
additional whole-body parse cost: the throttled 5,000-reference probe measures
about 311 ms versus 18 ms for native-only repeated structural export. These
are serialization operations, not typing latency. See [measured costs](BUILD_SIZE.md).
The two aggregate size ceilings and full current-head CI remain open. Broader
source ownership, full CommonMark conformance and release certification remain
unproven. Evidence: `artifacts/markdown-html-source-verification-20261104.json`.

## Reference-aware boundary repair (2026-11-04, unreleased follow-up)

Existing top-level source captures with document-wide link definitions now check
new block boundaries against their captured reference context. Moving an EOF-open
fence, adding a paragraph around it, or deleting its heading must not consume
another block. Structural export also checks the final code block against the
definition section it appends; even a last/only open fence must not swallow that
section. Canonical rendering closes an unsafe fence while other proven source
regions can remain literal. The original first-definition precedence, titles,
relative destinations, duplicate definition spelling and physical line endings
remain part of the contract.

The captured definition map is reused rather than prepending every definition
to every block. Only original definition values can qualify as source-owned
trivia. External HTML projections, footnote materialization and nested source
ownership in shared reference scopes retain their conservative rules. No foreign
AST, dependency, public API or CommonMark semantic-score change is introduced.

The real-browser audit also found that Enter after a terminal hyperlink made
the generated empty block inherit that link. A newly split empty block now exits
the hyperlink while retaining other inline formatting. Splitting inside linked
text preserves both existing linked halves. The original linked text and authored
empty content are not removed. Paragraphs, headings, quotes, lists, tasks and table
cells have explicit typing/history checks for this behavior.

Completed footer checks use a private weak cache with at most two exact-input
results per captured block. Parser identity, both source strings and the separator
must agree before reusing a result; changed boundaries are parsed again. The
already-parsed, pure original definition footer contributes no document nodes.
Capture also reuses the existing definition map for a single definition region.
This avoids reparsing large unchanged definition sets for every export.

In the throttled Windows 5,000-reference probe, an uncached implementation took
about 678 ms per repeated structural export. Exact-input reuse reduced that to
about 25 ms; the first checked export still took about 216 ms versus about 21 ms
for the parent. Cold and warm measurements are recorded separately. This is
additional correctness work, not a claim of faster first exports. The earlier
uncached report remains as evidence.

Current evidence: 34 reference-boundary cases and seven link-split cases pass,
along with all 3,719 unit tests / 262 files and the preceding source contracts.
Framework types, 419 declaration files, 122 headless modules, package checks,
real workerd and unchanged conformance profiles pass. Recorded Chromium/Firefox/WebKit
workflows use native Enter, typing, undo/redo and actual Markdown downloads;
edited models reopen completely and nine editor captures were inspected. Existing
latency, growth-curve and retained-memory checks pass without changed limits.
The two aggregate size ceilings still fail by 12.9 KiB ESM / 9.6 KiB CJS;
individual entries and CSS fit. Full CI, aggregate capacity review and broader
scope remain open. This is not full reference-scope source ownership, full
CommonMark conformance or a release certification.

## Nested source edits (2026-11-04, unreleased follow-up)

For reference-free imports using Fountain's own Markdown parser, edits inside
existing lists and quotes can retain the untouched items, paragraphs, fences,
marker spelling, quote prefixes and physical line endings. Task checkbox changes
can update the checkbox character alone. This uses private, lazy source ownership
over Fountain nodes; it does not adopt a foreign AST or change the public API.

Only proven scalar source ranges are patched. Every composed container must parse
back to the complete intended Fountain node, including its attributes and marks.
Changing a quoted heading to a paragraph adds a quoted blank separator when
needed. Unsupported owner attributes, item insertion/deletion, ambiguous tab
projection, reference/footnote scopes and external HTML projections retain
canonical fallback. Individual inline delimiter spans are not independently owned.
Source ownership is bounded by the existing 10,000-region budget and 32 ownership
layers; reaching those bounds falls back without limiting document parsing.

The actual StarterKit editor adds an automatic caret paragraph after a terminal
list. Edited exports keep that paragraph explicitly while preserving the source
of the preceding list. Authored/copied empty paragraphs are also retained. The
existing exact-source exemption applies only to the unchanged document with its
original, still-empty automatic caret repair. No generic empty-block removal is
introduced. Loss callbacks are dispatched once for the accepted export, without
leaking diagnostics from discarded speculative rendering.

All 3,678 unit tests / 260 files pass, including the focused 50-case source suite.
Recorded Chromium/Firefox/WebKit conversion-lab journeys use native typing inside
an item and a quote, checkbox clicks, undo/redo, actual downloaded Markdown and
complete edited-model reopening. Editor captures and six sampled recording
frames per engine were inspected. Framework types, 419 public declaration files,
122 headless modules, package contracts, 48 actual-tarball ESM/CommonJS root/core
checks without fake DOM, and 12 real-workerd nested contracts pass. CommonMark
profiles are unchanged. Local latency and retained-memory gates pass without
changed limits; earlier parent failures remain historical evidence. The two
aggregate code-size ceilings still fail, while individual entries and CSS pass.
[Measured costs and budget approach](BUILD_SIZE.md). Full CI and remaining scope
are still required; this is not a release or full CommonMark claim.

## Parser-owned source boundaries (2026-11-04, unreleased follow-up)

Source capture can now use Fountain's actual parser spans when blank-line
segmentation cannot own an entire region. This retains adjacent heading syntax,
blank-containing fences, indented code, and whole loose lists or quotes while
another top-level block changes. LF, CRLF and CR source slices remain literal;
tab expansion and semantic parsing do not rewrite the retained original text.
The existing 10,000-block provenance bound remains, with whole-source exactness
available beyond that limit while the model is unchanged.

Boundary validation uses the original import policy and Fountain's own schema.
If changing a heading into a paragraph would merge it with the next paragraph,
export adds the required blank separator. Structural changes also check that
retained source regions remain independent. An EOF-open fence moved before new
content is closed through canonical rendering of that region; separate lists
and indented code regions must not silently merge. Other proven source regions
can remain exact. If safe boundaries cannot be established, canonical fallback
remains explicit. Source preservation still does not sanitize authored content.

This extends the existing top-level capture contract. Reference/footnote scopes
and externally projected HTML keep their earlier conservative ownership rules.
The nested follow-up above adds bounded list/quote ownership; individual inline
spans still do not have independent source ownership. No CommonMark
semantic score, public API or native AST representation is changed.

Verification: 3,656 unit tests / 259 files, including 28 new source-boundary cases
and 90 block-order permutations, pass. Three recorded desktop workflows use the
actual conversion lab, native typing, toolbar type changes, undo/redo and six
real Markdown downloads per engine. All 18 files are checked byte-for-byte;
screenshots and sampled recording frames were inspected. Actual tarball
ESM/CommonJS root/core consumers pass 48 contracts without fake DOM globals;
real workerd passes 12. Build, framework types, 419 public declaration checks,
headless boundaries and the unchanged conformance profiles pass.

An initial source-boundary implementation reparsed every structural adjacency:
the 1,000-paragraph probe took about 224 ms. Reusing exact original adjacency
proof reduced that case to a few milliseconds. The initial profile is retained;
this is not a general performance advantage claim. The separate existing latency
gate still has local failures under the throttled Windows run. A paired previous
packed-build control also fails, at different HTML sizes; this does not establish
the cause. Direction/mapping retention gates pass. The unchanged latency limits
remain unchanged. On the parent source-boundary commit, the cloud performance,
Lean integration and native document audit jobs pass; its verification job fails
only at the aggregate size gate. This parent evidence does not certify the newer
nested implementation. The parent adds about 3.6 KiB ESM / 2.6 KiB
CJS beyond the currently approved aggregate allowances; no further limits have
been changed. There is no release or capability-percentage promotion.

## Automatic caret repair and exact source (2026-10-11, Unreleased)

An untouched import ending in a list, table or other non-editable root block
can retain its exact source after StarterKit adds its default empty caret
paragraph. A private, DOM-free weak identity marker identifies that repair;
the entire preceding document and root metadata must still equal the snapshot.
This is not a rule for dropping arbitrary empty paragraphs. Typing, formatting,
moving or copying that node, extra empty blocks, JSON reconstruction, custom
repair attributes/types and nested repairs do not qualify. Exact undo restores
eligibility. Provenance does not retain another full document tree.

The paragraph remains ordinary portable document JSON. Canonical exports still
include it; only unchanged-source export can return the original without the
automatic repair. Source snapshots remain separate from portable document data,
and original unsafe HTML URLs can remain in the returned source: exact source
preservation is **not sanitization**. The live editor/reader still reject them.

Experimental [whole-document HTML conversion](MARKDOWN_DOCUMENT_FLOW.md) now
handles supported raw HTML scopes across paragraphs and lists in one root pass.
Its separate combined-container profile requires 599/652 semantic matches;
existing profiles stay unchanged. Exact untouched source survives. Edits after
a document HTML projection use canonical Markdown; ordinary Markdown retains
independent source blocks even with that option enabled. HTML-repair spacing
differences remain open.

Optional section-wrapper retention is documented in [HTML_CONTAINERS.md](HTML_CONTAINERS.md).
It requires an explicitly installed schema extension and enabled HTML conversion;
the inert default and existing conformance profiles are unchanged.

FountainJS exposes two separate promises because “round-trip Markdown” can mean
two very different things:

1. **Semantic round-trip:** supported headings, marks, lists, tables, links,
   footnotes, math, and other nodes reconstruct the same Fountain document.
2. **Source preservation:** the original JavaScript string—including line
   endings, spacing, delimiter choices, reference ordering, BOM, frontmatter,
   and unknown syntax—comes back unchanged.

The ordinary `parse`/`export` APIs provide the first promise for documented
syntax. The additive source-snapshot APIs provide the second promise while the
complete parsed model remains unchanged. JSON remains the only lossless
structured persistence format.

## Raw and visual workflow

### Source-recovery code endings and corpus coverage

The optional `ServerHTMLImporter.parseTextBlockFlow` adapter now distinguishes
the generated HTML renderer's code terminator from authored code-buffer text.
For example, a fenced `x` inside an HTML `div` remains `x`, not `x\n`; an
authored blank line before the closing fence still yields `x\n`. Raw HTML `pre`
content retains its actual trailing newlines. When generated code is flattened
inside a *different* raw `pre`, its renderer LF remains part of that rendered
stream. The adapter uses import-local provenance, not blanket trimming.
The supplied plain code-view CSS also keeps the last authored empty line visible
without inserting a sentinel character into the document or copied text.

The conformance command now always checks three distinct profiles against the
same CommonMark 0.31.2 reference and unchanged neutral semantic projection:

| Import policy | Required matching examples |
| --- | ---: |
| Default, inert HTML | 563 / 652 |
| Identity-preserving HTML flow plus inline adapter | 579 / 652 |
| Explicit text-block source recovery plus inline adapter | 580 / 652 on both LF and CRLF |

These are not interchangeable capabilities or full conformance claims. The
source-recovery profile includes example 148's already-supported reconstruction
and the corrected code ending in example 191. Its remaining 72 examples include
unsupported HTML semantics and intentional safety/editor/dialect differences;
they must not all be advertised as missing parser rules.

Semantic comparison uses `MarkdownImporter.parse`, the same API as the public
conversion demo. An additional 1,304 checks use `parseWithSource` and exact
untouched-source export independently. Source capture recognizes inert YAML
frontmatter, so comparing its body alone to plain CommonMark would misclassify
examples 96 and 98. Exact source retention does not prove semantic fidelity.

Inspect this profile with
`node scripts/check-markdown-conformance.mjs --source-flow-report --show-mismatches`.
The independently reviewed ranges live in
`tests/fixtures/markdown/commonmark-source-recovery-baseline-v1.json`; regressions
fail the normal gate. New matches require review instead of silently changing
the established default or identity-preserving profile.

### Choosing whether bare addresses become links

Fountain recognizes GFM-style bare web and email addresses by default. Hosts can
disable that syntax extension without removing the schema's link capability:

```ts
const options = { autolinkLiterals: false }
const imported = MarkdownImporter.parseWithSource(rawMarkdown, schema, options)
```

`https://example.com`, `www.example.com`, and `writer@example.com` then remain
plain text, including inside supported marks, lists, quotes and table cells.
Explicit `[label](url)`, reference links, and safe `<https://example.com>` or
`<writer@example.com>` autolinks are unchanged. URL safety checks still apply.
The policy is passed through source capture and HTML-adapter fallback paths.
It does not control interactive typing/paste rules, disable other Markdown
extensions, preserve raw bytes, or claim complete CommonMark conformance.

Keep the same import options when reopening exported Markdown: the syntax policy
belongs to the host, not to the Markdown string or source snapshot. Portable JSON
retains the actual link marks regardless of parser settings. The headless demo's
**Turn bare URLs and email addresses into links** checkbox demonstrates the
choice alongside developer JSON/HTML inspection.

The reference gate checks the disabled policy against all 563 already-matching
CommonMark examples plus literal-address examples 608, 611 and 612. These 566
checks are a separate policy contract; the default conformance score is unchanged.

### Optional raw HTML block conversion

Raw HTML is inert literal text by default. To convert recognized HTML **blocks**
into editable schema nodes, supply the isolated HTML importer explicitly:

```ts
import { MarkdownImporter } from 'fountainjs-editor/core'
import { ServerHTMLImporter } from 'fountainjs-editor/html/server'

// `schema` is the schema already used by your application.
const imported = MarkdownImporter.parseWithSource(rawMarkdown, schema, {
  parseHTMLBlock(html, targetSchema) {
    const result = ServerHTMLImporter.parseFragmentWithReport(html, targetSchema)
    reportHTMLIssues(result.issues)
    return result.nodes
  },
  onHTMLBlockFallback(issue) {
    console.warn(issue.reason, issue.message)
  },
})
```

The adapter must be synchronous and deterministic, return a document or readonly
block-node array from the supplied schema, and own its URL/security and
conversion-loss policies. An empty array means successful conversion with no
visible blocks, for example an HTML comment. Prefer `parseFragmentWithReport`
here: whole-document `parseWithReport` intentionally adds an empty caret paragraph
when no content remains. Explicit empty HTML paragraphs are still preserved.
Fragments use the same parser limits, schema validation and loss reporting;
nonempty adapter arrays must also match the receiving schema's document content
expression. This does not resolve HTML scopes spanning multiple Markdown blocks.
The adapter may return `null` to retain literal source. Exceptions, invalid document structure,
and foreign-schema results also retain literal source and trigger the fallback
callback. A schema check is **not** a general HTML sanitizer. Importer-specific
issues should be handled inside the adapter; `onHTMLBlockFallback` only reports
an entire block that could not be projected. The server importer can flatten or
omit unsupported HTML and does not provide an exhaustive HTML fidelity report.

Lists, quotes, disclosures, and footnote bodies propagate the same option.
Markdown inside an HTML block is not interpreted. Ordinary **inline HTML** is
unchanged; this hook does not resolve the remaining inline-HTML CommonMark work.
Fountain's explicit empty-paragraph and styled-text dialects keep their existing
behavior. Raw block text reaches the adapter with normalized LF line endings and
its enclosing Markdown container prefixes removed.

Source capture may invoke the adapter again to verify independent block
provenance; keep it free of mutations/network calls and make reporting tolerant
of repeated observations. The fallback callback itself is suppressed during
those verification parses. Multi-node HTML fragments still preserve the complete
original source when unchanged, but fail closed for ambiguous per-block mapping.

**Source preservation is not sanitization:** `exportWithSource` may return the
exact original HTML, including content the adapter omitted. Never insert that
Markdown/source string as live HTML. Render the validated model through the
appropriate safe output layer and retain normal application trust boundaries.

Try the **Convert HTML blocks to rich content** checkbox in the
[headless conversion demo](https://eddolo.github.io/fountainjs/demos/node-markdown.html).

### HTML scopes across multiple blocks

A CommonMark blank line can end a raw HTML block without closing its HTML
element. Use the optional flow adapter when a container or table spans several
such blocks; individual `parseHTMLBlock` calls cannot recover that scope:

```ts
const html = new ServerHTMLImporter()
const imported = MarkdownImporter.parseWithSource(rawMarkdown, schema, {
  parseHTMLFlow(segments, targetSchema) {
    const result = html.parseFlowWithReport(segments, targetSchema)
    reportHTMLIssues(result.issues)
    return result.nodes
  },
  onHTMLFlowFallback(issue) { console.warn(issue.reason, issue.message) },
})
```

The immutable stream contains `{ kind: 'html', html }` raw blocks and
`{ kind: 'node', node }` already-parsed Fountain blocks. A flow runs only where
raw HTML exists and takes precedence over `parseHTMLBlock`; nested Markdown
containers resolve separately. The adapter is synchronous/deterministic and may
run again for source provenance (with the fallback reporter suppressed).

The server adapter uses collision-free, source-bound placeholders and verifies
that every original block survives exactly once in order. It never serializes
Fountain blocks as HTML. Added semantic/style/custom marks copy only affected
paths, retaining source, attributes and block identifiers; untouched subtrees
retain object identity. Original inline marks take precedence over inherited
HTML marks; inner HTML scopes override outer scopes of the same mark type.
Formatting uses the same validated mark rules as inline HTML, including safe
links. Block atoms without inline descendants and empty blocks without a text
carrier are not converted into arbitrary CSS-styled objects.
Input and parsed-tree limits still apply. Unsupported raw-text
scopes surrounding protected blocks are rejected with a reason, as are custom
HTML rules that consume them. Failed flows retain their inert raw HTML rather
than partially applying per-block conversion. If inline or nested HTML adapters
already ran, fallback reparses the failed container with all HTML adapters
disabled; otherwise a closing tag such as `</pre>` could disappear before a
surrounding table flow fails. Sibling containers remain independent. Other
Markdown/TeX dialect options remain enabled, without repeating their reporters.
This is not complete HTML/CSS or
CommonMark fidelity; the default 563/72/17 baseline remains separate.

The conformance command also regression-locks **579/652** exact neutral-projection
matches with **both** server HTML adapters enabled, in
`tests/fixtures/markdown/commonmark-html-projection-baseline-v1.json`.
This is separate from the default inert baseline and the 1,304 unchanged-source
checks. Run `pnpm test:markdown-conformance --html-flow-report --show-mismatches`
for source, expected/actual projections, conversion issues and fallback reasons;
add `--example=148` instead of `--show-mismatches` to inspect one case.

The other 73 outputs are **unresolved comparisons**, not 73 proven parser bugs:
they include the existing 17 intentional policy/caret differences, discarded
comments, unsupported wrappers/attributes, specialized raw-text fallback, and
limitations of the current comparator. These need source-aware comparison rules
with independent loss-sensitivity tests, not blanket flattening or removal of
whitespace/attributes.
No missing match has been waived or promoted to full HTML fidelity.

Projection version 9 recognizes attribute-free strong/emphasis/strike wrappers
around paragraphs or headings as equivalent to marks on their inline content.
It retains each block boundary, heading level and mark, and declines unknown or
attributed wrappers, mixed loose content and code/layout scopes. Example 167 now
matches because the runtime was already correct, not because a parser feature
was added. Twenty independent LF/CRLF semantic/source contracts and ten injected
losses cover collapsed, reordered, added and reformatted paragraphs, sibling
scope leaks, attributes, unknown wrappers and code replacement. Earlier code
origin, whitespace, HTML-token and table sensitivity checks remain in force.

This is not permission to lift arbitrary HTML through Markdown's inline parser.
For example, `<strong><em><p>Both</p></em></strong>` on one line is parsed as inline
HTML within a Markdown paragraph; the inline-only adapter still rejects block elements and
keeps the source literal. Two explicit nonconformance contracts retain this
fallback and exact original source. By contrast a standalone `<strong>` opening
line begins an HTML block and can use the separate block-flow adapter.

### Experimental paragraph HTML recovery

`MarkdownImportOptions.parseHTMLParagraph` is a separate, default-off boundary
for HTML that can split an ordinary Markdown paragraph into several blocks:

```ts
MarkdownImporter.parse('Before <h2>Heading</h2> After', schema, {
  parseHTMLParagraph: ServerHTMLImporter.parseParagraph,
  onHTMLParagraphFallback: issue => report(issue.message),
})
```

The callback receives the same frozen HTML-token/original-inline-node segments
as the inline adapter, but must return a same-schema block array (or `null`). It
takes precedence over `parseHTMLInline` in ordinary paragraphs. Headings and
pipe-table cells retain the existing inline-only path. Failures restore inert
HTML for the whole paragraph without partially applying another inline adapter.
If surrounding block flow fails, recovery disables this adapter too when
restoring the original container.

`ServerHTMLImporter.parseParagraph` / `parseParagraphWithReport` use HTML parser
recovery with an implicit paragraph wrapper where required, keeping original Markdown nodes in
protected slots rather than serializing their data. They verify each original
position survives exactly once and in order, including repeated references and
mark-only copies. Unknown wrappers/attributes may be omitted with conversion
reports; unsafe URLs are rejected. Active raw-text and foreign-content scopes
still require specialized parsing and fall back explicitly. Limits apply to the
wrapper and slots as well as source bytes. No browser or fake DOM is required.

The callback's third argument is a frozen `MarkdownHTMLParagraphContext` with
`tightList: boolean`. Forward it when wrapping `parseParagraph` or
`parseParagraphWithReport`; direct method references forward it automatically.
The server adapter omits the implicit `<p>` for direct tight-list paragraphs.
Ordinary paragraphs, paragraphs in quotes and loose lists retain the wrapper.
List tightness comes from sibling source boundaries, not a search for any blank
line: blanks inside nested lists, quotes, fenced code and HTML do not loosen the
parent. Item paragraph/flow conversion waits until sibling boundaries are known;
the parser does not replay host adapters to discover tightness.

Closed, text-only `<pre>` scopes inside a single Markdown paragraph now become
code blocks. The importer supplies `softBreak: true` on space-text segments that
came from a physical Markdown soft break. The adapter restores those LF characters
only within preformatted content; normal paragraphs retain spaces. Nested emphasis
retains its text marks/attributes in JSON. CR/CRLF become HTML newlines, and exactly
one initial LF is removed when it directly follows `<pre>` (not `<pre><code>`
or a newly opened Markdown mark). Empty original text slots do not consume this
rule. A CR entity followed by a physical newline is one LF, even when the parser
protects them as separate nodes. Raw tags/comments and distinct Markdown text
runs interrupt this pairing, as they do in reference-rendered HTML.
Text copies preserve attributes and the original position provenance. The
`preformatted-html-projection` report explicitly explains these transformations
and that code export is plain text, not a reproduction of HTML formatting.
This is not verbatim/integrity mode; untouched Markdown source can still be
exported exactly through the source-retention API.

Paragraph adapters must forward the original segments, including `softBreak`
and `textRun` metadata. The server validates that a tagged soft break is a space
text node and a supplied run ID is a nonnegative safe integer. Run IDs are
import-local provenance, not stable document identities; do not store or
renumber them. Adjacent text segments with equal marks and the same run can share
CRLF normalization. Direct host-created segments with both run IDs absent are
treated as continuous; distinct supplied IDs force a boundary. Text copies,
including empty nodes after consuming an LF, retain positions and attributes.
Inline atoms (including hard-break nodes and media), nested/orphan `<pre>` tags,
unclosed or cross-paragraph preformatted scopes, scripts and foreign content
remain explicit fallbacks. Both an unsupported opening and its orphan closing
tag remain literal; they are not silently consumed. Whole-container raw-text
projection still needs a separate source-aware design.
The [whole-container boundary audit](MARKDOWN_FLOW_PROVENANCE.md) demonstrates
why finished block nodes are insufficient and records the proposed smallest
change, pending reference fixtures and implementation acceptance criteria.

### Inspect paragraph syntax from a flow adapter

The importer now supplies an optional third `MarkdownHTMLFlowContext` argument
to `parseHTMLFlow`. Existing two-argument adapters and direct invocations remain
valid. `context.readParagraphSources()` lazily returns a cached, frozen array:

```ts
MarkdownImporter.parse(markdown, schema, {
  parseHTMLFlow(segments, target, context) {
    const paragraphs = context?.readParagraphSources() ?? []
    const physicalBreaks = paragraphs.reduce((count, paragraph) => count +
      paragraph.segments.filter(part => part.kind === 'node' && part.softBreak).length, 0)
    // Host-owned diagnostics; do not automatically log or transmit document text.
    diagnostics = { paragraphs: paragraphs.length, physicalBreaks }
    return ServerHTMLImporter.parseFlow(segments, target)
  },
})
```

Each entry contains normalized paragraph `source`, current output `blocks`,
pre-conversion inline `segments`, and `tightList`. It distinguishes a physical
LF from a literal space and retains raw closing tokens before HTML adapters
consume them. One paragraph may correspond to several output blocks or none.
`blocks` retain their current object identities. Syntax segment nodes are fresh
inspection nodes, **not positional identities of those output blocks**.

Inspection reuses Fountain's own inline parser with its reference definitions
and literal-address policy; it invokes no host HTML conversion callbacks.
Syntax nodes are allocated only on first inspection. List items establish their
tight/loose context before invoking flow callbacks. Source capture may still
invoke flow adapters separately for provenance probes, as before.

This covers direct ordinary paragraphs of each container only. Nested containers
have their own context; headings, code, raw HTML blocks and generated structural
separators are not a complete rendering stream here. `source` is parser-normalized
input, not a byte-exact file slice; use `parseWithSource` for file retention. The
context is inspection/provenance groundwork: `ServerHTMLImporter.parseFlow`
still declines the unsupported cross-paragraph preformatted cases. It is not
permission to flatten original block IDs, attributes or custom atoms into text.

### Explicit paragraph-source flow recovery

`ServerHTMLImporter.parseParagraphFlow` is a separate, default-off adapter. It
can use that context to recover preformatted HTML spanning blank-line Markdown
boundaries. Its contract differs from the original identity-preserving
`parseFlow`: pristine paragraphs can be regrouped into code blocks.

```ts
const html = new ServerHTMLImporter()
const imported = MarkdownImporter.parseWithSource(markdown, schema, {
  parseHTMLFlow(segments, target, context) {
    const result = html.parseParagraphFlowWithReport(segments, target, context)
    reportIssues(result.issues)
    return result.nodes
  },
  onHTMLFlowFallback: reportFallback,
})
```

The adapter requires one unambiguous paragraph source for each supplied Markdown
block. It compares original parsed content, marks and attributes with the current
blocks before reprojection. Adjacent equal text runs can differ in segmentation,
but whitespace is not trimmed and atoms are never flattened. Assigned IDs,
non-alignment paragraph attributes (including custom schema defaults), changed
paragraph content, ambiguous/multi-block projections and non-paragraph blocks
are refused. Inline text/marks remain protected during the HTML parsing stage.
Active/foreign scopes and input limits retain explicit failure paths. No supplied
block is mutated, serialized through HTML or silently stripped of custom data.

Plain text across paragraph boundaries, CR-entity/physical-LF pairs, an unclosed
pre scope, and the mixed HTML-table/pre example now recover exact code text.
The table/pre fixture matches the strict reference structure as well. The other
three fixtures still lose an outer `div` wrapper: eight LF/CRLF code/source
contracts contain only two full structural matches. These are not an increase
to the default 563/652 or block+inline 579/652 semantic baseline. Code, lists,
headings and hard-break atoms inside these mixed flows need further structural
projection. This is not complete raw-HTML or CommonMark support.

Successful conversion reports `paragraph-flow-projection` and applicable
preformatted/HTML loss reports. Paragraph grouping and HTML layout may change;
exact unchanged-source export does not mean a lossless rendered HTML round trip.
The paragraph-only API retains this narrower contract. The conversion demo now
offers the extended text-block adapter below; neither changes normal editor
editing or clipboard behavior.

### Explicit text-block source flow recovery

Inline nodes no longer cause a blanket refusal on this route. Pristine inline
images (including linked/marked images), optional math/emoji nodes, and marked
or custom-data hard breaks travel through protected inline slots outside
preformatted scopes. Their source-defined attributes and marks are retained;
changed inline-adapter output still fails the pristine-content comparison.
This is not permission to flatten those objects: if an enclosing `pre` would
require their data to become plain text, the complete flow falls back to inert
source. Only the plain hard-break syntax exception below can be reprojected
inside `pre`. Custom block metadata and unsupported block kinds remain refusals.

Plain Markdown hard breaks now have a source-aware projection on this route.
Two trailing spaces or a backslash before a newline generate a `br` and a
separate renderer LF. Outside `pre` the break remains a hard-break node and its
renderer LF contributes no extra editable newline or leading space; inside
`pre` the generated tag contributes no text and the LF provides the actual
newline, matching the reference HTML text stream. Generated tags are tracked
by source offset and checked for count/order, not recognized by user-controlled
attributes. Raw authored `br` tags, marked break nodes and custom break metadata
are not covered by this exception. They still refuse unsafe preformatted
recovery and retain the original source. No normal paste or editing policy is
changed, and the narrower paragraph-only recovery remains unchanged.

`ServerHTMLImporter.parseTextBlockFlow` / `parseTextBlockFlowWithReport` extend
the opt-in source-projection policy to direct ATX/Setext headings and fenced or
indented code, as well as paragraphs. Use the same callback pattern above with
`html.parseTextBlockFlowWithReport(segments, target, context)`.

The new optional `context.readTextBlockSources()` method returns a cached, frozen
array in current direct-block order. Entries share the paragraph source fields
and have a discriminant: `kind: 'paragraph'` with `tightList`, `kind: 'heading'`
with `level`, or `kind: 'code'` with `language` and `finalLineBreak`. Code `source`
is literal parsed code, not Markdown to parse again. The boolean distinguishes
an empty fence from a fence containing an empty line: generated renderer
terminators must not be guessed from a finished code node's text. Headings retain
their inline tokens and physical breaks. Shared paragraph snapshots are reused
across both lazy inspection methods, without replaying host adapters.

The adapter checks pristine node content, marks and supported attributes before
applying syntax-derived wrappers. It does not HTML-export arbitrary original
nodes. Custom block attributes, including schema defaults and assigned IDs,
modified adapter output, ambiguous block correspondence, unsupported container
types and conversions that would flatten inline objects remain refusals with
inert rollback. Original
identity-preserving `parseFlow` and paragraph-only `parseParagraphFlow` are
unchanged. Successful conversion reports `text-block-flow-projection` plus
applicable HTML/preformatted losses; heading/code grouping and identity can
change inside an HTML `pre` scope.

Try **Recover Markdown text across HTML blocks** in the conversion demo. This
replaces its ordinary block-flow option, and stays off by default. The reference
gate checks 58 LF/CRLF exact-code/source contracts, including headings, literal
code, empty/blank fences, nested lists/quotes and generated newlines. The table/pre
case also matches full wrapper structure; omitted outer `div` elements remain
strict mismatches. The 563/652 default and 579/652 block+inline semantic baselines
are unchanged. This is not full CommonMark or lossless HTML support.

Unreleased recursive boundary: optional `context.readBlockSources()` returns a
cached frozen tree of `MarkdownHTMLFlowBlockSource`. Direct text sources reuse
the existing snapshots. `container` entries describe parser-derived `ul`, `ol`,
`li` and `blockquote` boundaries, ordered `start`, current `blocks`, and recursive
`children`. Separate `taskList` and `taskItem` entries retain task structure and
explicit boolean `checked` state; consumers must handle these discriminants or
decline them, not treat them as ordinary lists. `html` retains raw block source; `empty` distinguishes required editor
placeholders from authored empty paragraphs; `unsupported` keeps unhandled
syntax explicit. These are import-local references, not document IDs or a new
document AST. The core imports no HTML parser or DOM runtime.

The adapter uses this tree when supplied, while retaining support for older
direct-text contexts. Tight/loose item paragraphs are finalized from sibling
source boundaries before capture. Container children must still correspond to
the original node references; custom attributes, IDs, modified adapter output,
and conversions that would erase inline objects decline with complete
inert rollback. Node/depth limits
also apply to the recursive projection. No host callback is replayed merely to
inspect the tree. Thirty-eight LF/CRLF contracts additionally compare complete
list/quote reference structure outside `pre`, not just extracted text. Empty
items still require an editable model paragraph, so this is not a promise of
literal CommonMark AST equality. Browser/server HTML import reads a pre's code
language from a direct code child, never an unrelated nested list/component.

Task recovery is a Fountain/GFM-extension contract, not extra CommonMark
conformance. Every resulting task-list subtree must equal its original Fountain
subtree, including checked state, nested blocks, text, marks and inline data.
Task paragraphs keep explicit wrappers; code uses its exact source without
generated inline-code marks or renderer line feeds. HTML repair that alters,
duplicates or flattens tasks (including preformatted/raw-text scopes) causes
complete inert rollback. HTML formatting inside task text that would change the
subtree also declines. Custom task attributes/IDs remain outside this adapter's
contract. Exact original file retention remains separate from HTML fidelity.

### Register HTML wrappers your application owns

The default schema does not represent arbitrary HTML sections or their layout.
An application can define a real container node instead of accepting flattening:

```ts
import { CoreSchemaSpec, MarkdownImporter, Schema } from 'fountainjs-editor'
import { ServerHTMLImporter } from 'fountainjs-editor/html/server'

const schema = new Schema({
  ...CoreSchemaSpec,
  nodes: {
    ...CoreSchemaSpec.nodes,
    section: {
      group: 'block',
      content: 'block+',
      attrs: { label: { default: '', validate: value => typeof value === 'string' && value.length <= 200 } },
      parseHTML: [{
        tag: 'section[data-label]',
        getAttrs: element => ({ label: element.getAttribute('data-label') ?? '' }),
      }],
      toDOM: node => ['section', { 'data-label': node.attrs.label }, 0],
    },
  },
})

const imported = MarkdownImporter.parseWithSource(
  '<section data-label="Release">\n\nInspect logs  \nCheck timestamps\n\n</section>',
  schema,
  { parseHTMLFlow: ServerHTMLImporter.parseTextBlockFlow },
)
```

The section label and nested block structure now belong to the document schema,
and `HTMLExporter` uses the same `toDOM` rule. The editor/reader must use that same
schema to reopen the HTML; a consumer without the extension cannot promise to
retain the wrapper. Only the declared label is retained here, not arbitrary
attributes, CSS, scripts or complete original layout. Original Markdown file
retention still uses `exportWithSource` and its returned source record.

Unreleased regression coverage verifies nested registered wrappers containing
hard breaks, competing rules and rejected content shapes. Evidence from rejected
speculative parses is discarded; a rule that actually drops protected content
still causes whole-flow fallback. This fixes extension composition, not the
default schema's unknown-wrapper fidelity or CommonMark corpus score.

### Opaque code-language labels


The supplied code schema now accepts whitespace-free string labels without the
former 50-character/HTML-punctuation restriction. Labels are document metadata,
not executable markup, tokenizer names that must be registered, or permission to
run code. Quotes, ampersands, angle brackets, Unicode and long names therefore
remain available to application-specific languages. Hosts may still provide a
narrower schema; its validation is respected.
This broader acceptance is in the Unreleased development build. Older package
versions or stricter host schemas may reject documents containing these labels.

Markdown import decodes the full fence info string before taking its first word,
matching the reference renderer. For example, `a&#32;b` selects language `a`;
a decoded leading space selects no named language (Fountain's `text` default).
The remaining info words are not modeled as independent attributes: untouched
file retention keeps them, but canonical regeneration does not promise to retain
arbitrary fence options.

Canonical Markdown encodes label characters that could change meaning on
reimport: entity openers, backslash escapes, fence markers and HTML punctuation.
Thus literal `a&amp;b`, a quoted label and a marker-looking name all retain their
values after save/reopen. HTML export escapes attribute values; DOM rendering
uses attribute setters, never HTML interpolation. Both HTML importers consume
whole language class tokens, not partial prefixes. This is label preservation,
not lossless conversion of arbitrary HTML or binary/invalid-Unicode metadata.

The highlighter uses own-property lookups so names such as `constructor` and
`__proto__` cannot select inherited JavaScript properties. Unknown names do not
execute code or install grammars. Highlighting may display a normalized alias
(`cpp` for `c++`); the document retains its original label. Long visual labels
wrap, and the original spelling is available as hover text. These decorations
do not change document JSON.

The development-only oracle checks 34 LF/CRLF complete reference-semantic,
exact-source and canonical-round-trip contracts for these labels. Existing
563/652 and 579/652 corpus scores are unchanged; the new cases do not establish
full CommonMark support.

**Remaining limits:** those raw-text/cross-paragraph scopes, omitted HTML comments and
unknown wrapper identity are not lossless. The schema still supplies a paragraph
for empty list items, unlike the reference's empty `<li>`. Ordinary/loose paragraph
recovery can legitimately produce empty blocks from HTML's closing-tag recovery;
do not blindly trim them away. Markdown emphasis crossing a recovered block can
also lose a reference-generated empty mark wrapper; this is explicitly checked
as a remaining mismatch. Seventy-six reference/source checks and 1,304
whole-corpus source-retention checks are separate from the unchanged 563 default
and 579 block/inline-adapter baselines. Full CommonMark remains unfinished.

Try **Recover block tags inside paragraphs** in the conversion demo. The recorded
`markdown-paragraph-recovery-journey.ts` exercises conversion, paste, editing/undo,
Markdown download/reopen and desktop/mobile reader layouts.

Projection version 7 corrects reference code provenance: an observer records the
output offsets of `<pre>` tags actually emitted for Markdown code blocks, without
changing any reference HTML. Only those blocks lose the reference's canonical
final terminator during comparison. Raw authored `<pre>` text keeps every LF.
This matters even when raw HTML and fenced Markdown generate byte-identical
HTML. HTML-parser source locations bind the origin, so repeated blocks, fake
attributes and nesting cannot shift it to another block. All 652 oracle HTML
fixtures remain byte-exact. Twenty independent LF/CRLF import/source contracts
cover raw, fenced, indented, repeated and nested blocks; six injected missing
or added newlines are rejected. Example 169 now matches because Fountain was
already correct, not because the runtime was changed or whitespace was ignored.

Projection version 8 compares table groups, rows and cell block content
structurally. It equates only explicit `rowspan="1"` / `colspan="1"` with their
omission and ordinary text with its cell paragraph wrapper. Header/data identity,
all other attributes, non-unit spans, row-group identity, captions, nested tables,
explicit empty paragraphs and content/formatting remain significant. Fourteen
deliberate structural/content corruptions must be rejected. This recognizes
already-working examples 149, 160 and 190, not arbitrary HTML table fidelity.

Successful projection reports `block-html-projection` alongside specific losses.
Exact whole-source export remains available while the document is unchanged;
cross-block source mappings stay unavailable when ambiguous. Unknown wrappers
can be flattened and layout omitted, so the HTML adapter's output is not a
lossless replacement for the imported source. The public conversion demo uses
this flow adapter behind **Convert HTML blocks to rich content**.

### Optional inline HTML formatting

Inline HTML has a separate default-off boundary. Do **not** pass individual
opening/closing tags to the block importer: their scope spans intervening
Markdown nodes. Use the full inline stream instead:

```ts
const html = new ServerHTMLImporter()
const imported = MarkdownImporter.parseWithSource(rawMarkdown, schema, {
  parseHTMLInline(segments, targetSchema) {
    const result = html.parseInlineWithReport(segments, targetSchema)
    reportHTMLIssues(result.issues)
    return result.nodes
  },
  onHTMLInlineFallback(issue) {
    console.warn(issue.reason, issue.message)
  },
})
```

`MarkdownHTMLInlineSegment` is either `{ kind: 'node', node }` (the original
Fountain inline node) or `{ kind: 'html', html, marks }` (one lexically valid raw
HTML token with its local Markdown marks). Segments and the stream array are
immutable. The adapter runs once for each inline container with raw tokens,
after recursive Markdown parsing; headings, paragraphs, table cells, list/quote
content, and disclosure summaries use the same boundary. Code, escaped tags,
autolinks, and Fountain's explicit inline dialect keep their existing handling.
Image descriptions do not invoke the projection adapter.

The server implementation gives original nodes protected, collision-free slots
in a bounded parse5 fragment. It applies enclosing HTML marks to these nodes,
preserving their type, attributes, children, and existing Markdown marks. It
never serializes their content through HTML. Existing Markdown marks take
precedence over a surrounding HTML mark of the same type; repeated Markdown
marks are not removed. HTML-created atoms inherit the Markdown marks present
on their opening token. For example, `*<a href="/safe">one* two</a>` keeps both
words linked but only `one` emphasized; `*<img src="/image.png">*` keeps emphasis
on the image node.

Every protected node must survive exactly once and in its original order.
Consumed, duplicated, moved, or replaced slots cause the entire inline container
to fall back to its normal inert interpretation. Block/raw-text/foreign-content
HTML in an inline container currently requires a specialized adapter and also
falls back. A custom HTML atom cannot silently swallow Markdown children.
Original nodes outside added mark scopes retain object identity; repeated uses
of the same immutable node are distinct protected positions.

The core validates same-schema inline output and catches declined, thrown,
foreign-schema, and invalid results. It does not police a host adapter's content
policy; the protected-slot guarantee belongs to the supplied server adapter.
Fallback notifications are suppressed during source-provenance verification;
normal adapter issue reporting can still run again. Observer exceptions are not
swallowed. `parseInlineWithReport` reports a conservative projection warning:
comments, tag identity, unsupported attributes/styles, and unsafe URLs may be
discarded. Source-preserving export can return those original tokens, so the
sanitization warning above applies unchanged.

Try **Convert inline HTML formatting** independently of block conversion in the
headless demo. Neither option changes the default-policy CommonMark baseline
(563 matching / 72 pending / 17 intentional). Full raw-HTML conformance and
exhaustive loss reporting remain unfinished.

Specific conversion diagnostics now distinguish omitted HTML comments,
unmapped inline elements, and rejected built-in link/image URLs. These appear
alongside—not instead of—the conservative inline-projection warning. Only the
content candidate accepted by the schema contributes content-loss diagnostics;
a discarded speculative interpretation is not evidence of lost data. Unknown
attributes, CSS/layout, specialized elements, and other optional node families
still require broader accounting. No pending CommonMark case is promoted merely
because an optional conversion can discard the mismatching HTML.
The diagnostic increment passed the complete 899-test gate, nine cross-browser
contracts, and fourteen recorded workflows; the warning and edited-result
screenshots were visually inspected. See [the detailed evidence](SERVER_HTML.md#reports).

Verification (2026-09-07): `pnpm check` passed **891 tests in 82 files**, including
34 new inline-adapter cases, plus package, API, pure-Node/server-boundary,
conformance, build, and performance checks. Nine sequential
Chromium/Firefox/WebKit contracts passed in
`artifacts/browser-inline-html-20260907c/results/`. All thirteen recorded
Markdown/HTML workflows passed in
`artifacts/manual-inline-html-20260907c/results/`; screenshots 26 and 27 were
visually inspected. The new workflow uses native rich clipboard paste, replaces
an emphasized word, checks undo/redo, exports Markdown, and re-imports to the
same document JSON (apart from host-generated IDs). The demo consolidates
repeated warning messages without changing importer reports.

The new public API is additive; the API snapshot still covers 376 declaration
files. No dependency was added. Measured runtime totals are about 1319.2 KiB ESM
and 1101.0 KiB CommonJS, under explicitly revised 1320/1102 KiB aggregate caps.
The shared strict HTML lexer is now co-located with the existing entity decoder
by the bundler; its source map was checked and that combined chunk is measured.
All consumer entry ceilings and performance limits remain unchanged.

### Preserving rich tables in exported Markdown

Pipe tables remain the portable default, with loss reports for merged cells,
column widths, multiple/non-paragraph cell blocks, or cell-role changes.
When flattening a merged cell, Fountain writes its content once at the top left
and leaves the covered positions empty. This keeps values in their original
columns on reopen, even when the first row spans multiple columns.
Pipe Markdown always makes the first row column headers and later rows data
cells; it cannot preserve a headerless table or headers in later rows. Choose HTML explicitly
when the receiving Markdown reader supports it:

```ts
const exported = MarkdownExporter.exportWithReport(document, {
  tableFormat: 'html',
})
const restored = MarkdownImporter.parse(exported.markdown, schema, {
  parseHTMLBlock: ServerHTMLImporter.parse,
})
```

The option uses Fountain's existing safe HTML serializer, not arbitrary raw
HTML injection. Supported cell paragraphs, empty paragraphs, headings, lists,
quotes, code, nested tables, spans, widths, and header scope are retained.
Text/attribute newlines use numeric HTML references, keeping the table on one
physical line so a blank line inside code cannot end the Markdown HTML block.
HTML tables work inside supported lists and quotes too.

Use `tableFormat: 'auto'` to choose per table. When the pipe writer reports a
loss, such as a merged cell or a cell with several paragraphs, the exporter
uses the same safe HTML serializer for that table. Tables whose pipe export
reports no loss stay as pipes. The result reports any HTML compatibility
requirements, and unused reference definitions from the pipe attempt are
discarded. The issue-editor workflow lets you try all three table options.

Each HTML table emits a conservative entry in `losses`: a compatible
HTML-enabled reader is required and arbitrary schema metadata is not verified
lossless through HTML. This is a compatibility/projection notice, not a claim
that every cell lost content or an exhaustive HTML loss inventory. JSON remains
the lossless storage format. Without `parseHTMLBlock`, the default importer
keeps the table HTML as editable literal text. `linkStyle` and `emptyParagraphs`
apply to ordinary Markdown rendering; content inside an HTML table follows the
HTML serializer instead. Exact, unchanged source snapshots still take priority
over canonical export options.

The demo data panels expose **Keep table structure with HTML** in the Markdown
tab and show expandable export notes. Re-import that output with **Convert HTML
blocks to rich content** enabled.

The real wrapper/paste audit exposed a one-column pipe-table import defect.
Single-column and header-only tables now remain tables, and the related
[GFM table examples 198–205](https://github.github.com/gfm/#tables-extension-)
have focused tests for short alignment delimiters, escaped pipes inside code
and emphasis, header/delimiter width checks, short/long body rows, and blank-line
or new-block termination. This is targeted table evidence, not full GFM
certification. `tests/markdown-tables-gfm.test.ts` also verifies that an escaped
literal pipe does not turn a Setext heading into a table.

The combined wrapper/table fixes passed the complete 815-test local gate and
all eleven recorded public-demo Markdown/HTML workflows under
`artifacts/manual-html-wrappers-20260907b/results/`. The new recordings cover
unfamiliar original HTML → real clipboard paste → block editing → undo/redo →
export/re-import, plus a one-column pipe table edited in the public editor.
Their conversion-warning and rendered-editor screenshots were visually
inspected. This is in addition to, not a replacement for, the earlier HTML-table
export verification below.

Verification (2026-09-07): the complete local gate passed 792 tests, package and
server-runtime checks, headless-boundary checks, semantic conformance, API,
build, and performance budgets. Three Chromium/Firefox/WebKit runs exercised
the public export choice and re-import. The recorded workflow under
`artifacts/manual-html-table-markdown-20260907b/results/` imports multiline HTML,
shows both pipe-loss notes and the HTML compatibility note, copies the actual
Markdown output, re-imports it with equal JSON, and edits the resulting rich
table. Its export-control and rendered-table screenshots were visually
inspected. Windows clipboard LF→CRLF normalization is allowed for physical
Markdown separators; code newlines encoded inside the table must still restore
exactly. This does not alter the CommonMark baseline or certify arbitrary HTML
metadata fidelity.

All nine recorded Markdown/HTML regressions also passed under
`artifacts/manual-markdown-html-export-regression-20260907a/results/`, and the
existing public headless Markdown/LaTeX/server-HTML journey passed in all three
browser engines (six targeted browser runs including the new table workflow).
The previous table-cell/Unicode increment `8582f38` passed both
[remote CI](https://github.com/eddolo/fountainjs/actions/runs/34080837721) and
[Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34080837727).

### Exact source snapshots

```ts
import {
  MarkdownExporter,
  MarkdownImporter,
  Schema,
} from 'fountainjs-editor/core'
import { CoreSchemaSpec } from 'fountainjs-editor'

const schema = new Schema(CoreSchemaSpec)
const imported = MarkdownImporter.parseWithSource(rawMarkdown, schema)

// Raw view can display exactly what the user supplied.
rawTextarea.value = imported.source.source

// No model change: exact original string.
const unchanged = MarkdownExporter.exportWithSource(
  imported.document,
  imported.source,
)
// unchanged.preservation === 'exact'

// A visual editor can use imported.document. After a model edit, Fountain
// retains exact frontmatter, safely mapped unchanged blocks, and intentionally
// canonicalizes changed blocks or the full body when mapping is ambiguous.
const edited = MarkdownExporter.exportWithSource(editor.state, imported.source)
// edited.preservation === 'blocks', 'mapped-blocks', 'frontmatter', or 'canonical'
```

When the user edits raw Markdown, call `parseWithSource` again. The returned
snapshot now owns that new source. A snapshot is immutable and is intentionally
not stored in the Fountain document or collaboration state.

## Frontmatter contract

Fountain recognizes frontmatter only when:

- the first line, optionally after a BOM, begins with an unindented `---`
  delimiter;
- the delimiter contains only optional trailing spaces/tabs;
- a later unindented delimiter line is `---` or `...` with optional trailing
  spaces/tabs.

The exact prefix and content are retained as strings. FountainJS does not parse,
execute, validate, merge, or expose YAML object properties. This avoids YAML
type/coercion surprises and keeps application metadata under application
control. An unclosed or indented delimiter is ordinary Markdown content.

If the document body changes, the original frontmatter prefix remains exact.
If its closing delimiter had no final line ending and the canonical body is no
longer empty, the detected source line ending is inserted between them.

## Preservation result

`MarkdownExporter.exportWithSource(...)` returns the normal immutable
`markdown` and `losses` fields plus:

| Value | Meaning |
| --- | --- |
| `exact` | The current document equals the snapshot's parsed document, so the original source string is returned exactly. |
| `blocks` | The top-level shape stayed aligned; unchanged conservatively mapped blocks and their separators are exact while changed blocks are canonical. |
| `mapped-blocks` | The top-level shape changed; identity-preserved or uniquely equal blocks keep exact source while unmatched blocks and inter-block separators are canonical. |
| `frontmatter` | The model changed; recognized frontmatter is exact and the body is canonical. |
| `canonical` | The model changed and no recognized frontmatter exists; normal canonical export is returned. |

An exact result can retain syntax Fountain does not understand because it does
not regenerate anything. It does **not** mean that unknown syntax entered the
structured model. After a visual edit, unknown syntax can survive only inside
an unchanged safely mapped block; a changed or canonicalized block retains only
features represented in the model and exporter.

## Safe block-level preservation

`parseWithSource` attempts a deliberately conservative top-level mapping. A
blank-line-delimited content region must independently parse to exactly one node,
and the complete ordered set must equal the full parsed document. Only then are
the block source, leading whitespace, separators, and trailing whitespace
captured. On export, position-aligned equal nodes reuse their exact source and
separators. When insertion, deletion, or movement changes the top-level shape,
`mapBlocks(document)` first uses preserved immutable node identity. This safely
distinguishes semantically equal original blocks through deletion and movement.
When identity is unavailable, it groups structural JSON and retains a block
only when that semantic value occurs exactly once in both documents.
Structural output uses canonical separators so whitespace is never transferred
to a different neighbor. Capture is capped at 10,000 top-level regions; larger
source still gets exact whole-document preservation while unchanged, then
canonical fallback.

Root link/image reference definitions are shared parsing context,
not document nodes. Their exact source stays in `leading` or `separatorAfter`
trivia for aligned edits. `referenceDefinitions` exposes the captured definition
regions in original order; after a structural move/deletion they are appended
once, in that order, with canonical separators. This keeps surviving references
resolvable and preserves first-definition precedence. Unused definitions are not
automatically removed. A single parsed definition map is shared across capture
checks instead of reparsing every definition for every content block. Definitions
may occupy their own region or prefix a paragraph/heading without a blank line.
Capture peels only the prefix accepted by the same reference parser, retaining
its exact physical line endings in the preceding source trivia.

Only accepted root prefixes qualify. Definition-looking text after an open
paragraph is not a prefix. Container definitions, footnotes and ambiguous
boundaries do not receive this guarantee. Rejected unsafe URL definitions remain
visible literal content under the normal importer policy, not hidden trivia.
Source preservation is not a sanitizer; raw unchanged source can contain syntax
that the model does not activate. Newly generated plain text escapes brackets so
retained definitions cannot turn literal text into unintended links.

This preserves useful author choices such as Setext headings, closing ATX
markers, deliberate spacing, and unknown literal directives in untouched
blocks. Equal duplicates retain their own source only while their original node
identity survives; repeated node identities, reconstructed equal nodes, loose
structures spanning blank lines and container reference definitions can
still force canonical output. Changed links are regenerated inline; requesting
new reference-style output falls back if it would collide with source-owned
definitions. Fountain does not use fuzzy matching or
silently attach raw source to the wrong node.

Canonical export writes `<br data-fountain-hard-break>` for Shift+Enter in
headings, pipe-table cells and paragraphs that start or end with a break.
This keeps a break-only paragraph editable and keeps a multiline cell in its
original row. Other Markdown readers need inline HTML enabled to display these
breaks. An ordinary break between two lines of prose uses Markdown's two-space
line ending. Untouched Setext headings retain their original Markdown when
exported with their source snapshot.

## Current semantic baseline

The default Fountain model survives import, canonical export and reopen on all
652 pinned CommonMark fixtures. This round-trip check compares the Fountain
documents before and after export. The reference-rendering comparison below
measures a separate property.

The importer currently covers Fountain's documented Markdown projections plus
an initial standards-oriented set of behaviors:

- one-to-six-level ATX headings with up to three leading spaces and optional
  closing hashes, including hash-only closers and standard trailing-space
  removal;
- level-one/two Setext headings over one or multiple content lines;
- indented code and variable-length backtick or tilde fences;
- variable-delimiter code spans with CommonMark whitespace normalization;
- strict HTML5 named/numeric character references and all ASCII punctuation
  escapes, excluding code spans and blocks;
- safe absolute/relative links with balanced or angle-bracket destinations,
  explicit empty links, strict title closers, bounded/escaped reference labels, and code-aware
  single- or multiline definitions with multiline labels, plus
  malformed-inline/shortcut and
  nested-link precedence with code/autolink/inline-HTML opacity;
- physical-line-aware link validation and CommonMark-exact ASCII whitespace
  separation between destinations and titles;
- locale-neutral Unicode 17 full case folding for reference labels, including
  the expanding and compatibility mappings JavaScript lowercasing omits;
- source-normalized reference matching that keeps escape/entity spelling
  significant until the resolved visible label is parsed, collapses only
  spaces/tabs/line endings, counts its bound by Unicode code point, and honors
  adjacent full/collapsed/shortcut precedence;
- safe HTTP(S), `mailto:`, XMPP, and email autolinks inside angle brackets;
- boundary-safe GFM `www.`, `http://`, and `https://` autolinks with validated
  domains and path punctuation/parenthesis/entity-suffix trimming;
- GFM bare email autolinks with local/domain character validation and
  fail-closed invalid domain tails;
- underscore or star emphasis, strong emphasis, exact one/two-tilde GFM
  strikethrough, code, and highlights;
- Unicode-aware emphasis opening flanking, double-underscore strong, and
  triple-delimiter combined strong emphasis;
- Unicode-aware closing flanking at inline-fragment boundaries, so whitespace
  before a star/underscore run cannot become an invalid emphasis closer;
- unambiguous nested emphasis plus link/code/HTML grouping precedence, with a
  semantic-span fallback for lossless adjacent marked-node boundaries;
- delimiter arithmetic for surplus star/underscore runs, repeated emphasis or
  strong levels, and earlier-span precedence across unlike overlapping marks;
- strike delimiter search that treats code, autolinks, inline HTML, and links
  as opaque while preserving continuous strike around their parsed content;
- spaces or a backslash before a newline as a hard break;
- inline/reference links and images with titles;
- plain-text image descriptions derived from nested emphasis, links, and images;
- links and emphasis around inline image atoms, preserved through canonical
  Markdown plus browser/server HTML, JSON, DOM rendering, and Yjs;
- recursive blockquotes, including up-to-three-space markers and lazy paragraph
  continuation through nested quote depths; tight/loose nested lists; and
  GFM-style tasks;
- tab-stop-aware leading indentation plus marker-relative tab stops for code and
  list containers;
- `-`, `*`, and `+` bullet markers plus both ordered-list delimiters, with a
  marker-style change preserving the boundary between adjacent lists and only
  a `1`-starting ordered list allowed to interrupt an open paragraph; ordered
  markers use one to nine digits, preserve a zero start through Markdown and
  browser/server HTML, keep continuation markers inside that bound, and accept
  empty list items without requiring whitespace after a bare marker; list items
  may begin with any valid block, including nested lists, thematic breaks, and
  indented or fenced code;
- ASCII-space/tab-only list-marker separation, leaving non-breaking spaces as
  literal document content;
- compact or spaced thematic breaks with up to three leading spaces and
  block-level precedence over list markers;
- aligned GFM pipe tables;
- extension-aware footnotes, math, details, ruby, and rich text-style HTML.

The exporter chooses a code fence longer than any matching marker run in its
content, preventing a literal triple-backtick line from closing the block.

### Literal text is not newly authored syntax

Canonical export escapes literal `~`, `=`, and `$` characters as well as ordinary
Markdown delimiters. It also protects bare URL/email triggers in text without a
link mark. For example, an unlinked `writer@example.com` becomes
`writer\@example.com` in Markdown source and still displays as the same unlinked
text when reopened. This prevents an export/re-import from silently adding
strikethrough, highlighting, a math node, or a link.

Actual code, links and math retain their structured serialization. Changed
blocks in source-preserving export receive the same protection; safely mapped
unchanged blocks keep their original source. Backslashes here are format escapes,
not additional visible document characters. Canonical Markdown is not a verbatim
byte format; use the original source snapshot while unchanged or an appropriate
plain-text/structured persistence boundary when that is the requirement.

Fifteen unit cases and the recorded issue workflow cover literal syntax through
visual edits, undo/redo, source inspection, Markdown download/reopen and reader
preview. See `tests/markdown-literal-export.test.ts` and
`tests/browser/markdown-literal-journey.ts`. This does not claim complete Markdown
interchange fidelity for every extension or arbitrary source language.

### Literal text line endings versus Markdown line breaks

Fountain text nodes may contain actual LF (`U+000A`) or CR (`U+000D`) characters.
These are different from `hard_break` nodes and from physical newlines in a
Markdown source file. Canonical export writes literal LF/CR as `&#10;`/`&#13;`,
so a following `#`, list marker, or blank line cannot create new document blocks.
Import collapses ordinary Markdown soft breaks **before** decoding entities,
preserving the referenced characters. This includes `&NewLine;` and hexadecimal
references. It does not change CommonMark's physical-line-ending normalization.

Backtick code spans cannot retain literal newlines: CommonMark normalizes them
and does not decode character references inside code. Multiline code-marked text
therefore uses Fountain's existing inert `data-fountain-text-style` envelope.
Colored/styled text and ruby base text also encode their literal line endings.
Other Markdown consumers may discard the envelope or render whitespace
differently; this is not a universal byte-exact interchange promise.

The regression suite checks literal text, code, styled/link text, nested blocks,
table cells, ruby, source-mapped edits, and distinct soft/hard breaks. Twelve
additional reference-parser comparisons inspect exact text characters rather
than normalizing them through the general semantic projection. The recorded
issue workflow additionally checks actual line geometry, editing, undo/redo,
download/reopen, and desktop/mobile reader display. These checks do not change
the existing 652-example CommonMark classifications.

## Table captions through optional HTML conversion

HTML table captions are no longer silently discarded by the browser/server
importers. Their supported content becomes editable blocks before the table;
rich marks, links, multiple paragraphs and empty paragraphs are preserved.
Nested captions remain within their containing cell. The optional Markdown
HTML-block adapter inherits this behavior, while default inert HTML is unchanged.

The current table schema has no native caption child, so the report explicitly
identifies lost caption association, placement and attributes. In particular,
this does not reproduce bottom-caption CSS or add a native caption command.
Exact-source export can retain the original HTML; canonical export preserves
the projected blocks, not the caption tag. See [the server contract](SERVER_HTML.md#table-caption-content-retention).

The recorded workflow in `artifacts/manual-table-caption-20260907a/` pastes an
actual HTML table through the OS clipboard, edits marked caption text,
undoes/redoes and exports/re-imports Markdown. The conversion warning and edited
caption/table screenshots were visually inspected. The public conversion check
also passed Chromium, Firefox and WebKit in
`artifacts/table-caption-engines-20260907a/`.

The complete local check passed 1,095 tests in 96 files, including ten caption
regression cases plus a pure-Node nested-caption case. Package/API, server and
headless runtimes, conformance and unchanged performance checks passed. Aggregate
runtime size is 1347.9 KiB ESM / 1124.2 KiB CJS; only the CJS aggregate ceiling
increased by 1 KiB. No public API, dependency or table schema changed. CommonMark
remains 563 matching / 72 pending / 17 intentional; caption recovery is not a
claim of complete conversion or native table-caption support.
The production website build also passed, retaining the existing large MathJax
reference-page chunk warning.

## Complex figures through optional HTML conversion

The browser and server HTML importers now preserve supported figure descendants
instead of extracting images and silently discarding adjacent content. A simple
media/plain-caption figure remains one node. Figures containing other paragraphs,
tables, multiple images, nested blocks or rich captions become ordered editable
blocks; `unmapped-block-wrapper` reports the lost figure grouping/attributes.
Rich caption marks and links survive as paragraph content. Unsafe or rejected
media does not consume the remaining caption. Extension-defined figure nodes
still own their subtree when their registered parse rule succeeds.

This also applies to `parseHTMLBlock: ServerHTMLImporter.parse`; hosts needing
diagnostics should use `parseWithReport` in their adapter as the conversion demo
does. Exact-source export can retain the original figure, while canonical
Markdown cannot retain all image layout. In the recorded 320 px image workflow,
HTML re-import retains the full document, but standard Markdown re-import changes
only that width to its default `100%`; the visible image-layout export note is
asserted before conversion. This is not full HTML or CommonMark conformance.

The new regression corpus covers both importers, rich captions, image rejection,
typed video figures, nested content, and source/canonical round trips. An
additional pure-Node test checks the server path without browser globals. The
public conversion contract passes in Chromium, Firefox and WebKit. A recorded
Chrome workflow pastes the original HTML via the OS clipboard, edits prose,
undoes/redoes, and reopens both HTML and Markdown; its artifact directory is
`artifacts/manual-figure-retention-20260907-all/`. All 16 recorded Markdown
workflows passed in this final run. The new figure's conversion, edited content
and explicit Markdown layout-loss screenshots were inspected.

The complete check passed 1,084 tests in 95 files, with API, packed-package,
server/headless runtime, conformance and unchanged performance checks. Figure
retention adds about 1.4 KiB ESM / 1.2 KiB CJS; only aggregate size ceilings
increase (measured totals 1347.4 / 1123.8 KiB). No dependency or public API changed.
The independent CommonMark oracle still reports 563 matching / 72 pending /
17 intentional differences, with all 72 inert-HTML and 144 generated contracts
passing. This improvement does not certify complete CommonMark conversion.
The final three-engine conversion rerun is retained under
`artifacts/figure-retention-engines-20260907-final/`. The website production build
passed with the existing large MathJax reference-page chunk warning unchanged.

## Conformance evidence and limits

[`tests/fixtures/markdown/compatibility-v1.json`](../tests/fixtures/markdown/compatibility-v1.json)
is a versioned, Fountain-authored compatibility corpus. It records the
[CommonMark 0.31.2 specification](https://spec.commonmark.org/0.31.2/) and
[GFM 0.29-gfm specification](https://github.github.com/gfm/) used for the
baseline. The cases are independently worded representative fixtures; they are
not a copy of either complete specification suite.

The development-only standards oracle in the
[repository conformance script](https://github.com/eddolo/fountainjs/blob/master/scripts/check-markdown-conformance.mjs)
scans all 652 CommonMark 0.31.2 examples and compares a neutral semantic projection
(block kind and nesting, text, marks, destinations, list starts, and rendered
meaning), never literal equality between CommonMark's AST and Fountain's
document schema. Fountain keeps its own parser, model, identity, extension,
security, source-preservation, and loss-reporting contracts. Reference parsers
do not enter the shipped runtime. The versioned
[semantic baseline](https://github.com/eddolo/fountainjs/blob/master/tests/fixtures/markdown/commonmark-semantic-baseline-v1.json)
classifies every example: 563 currently match, 72 remain pending, and 17 are
intentional default-policy/GFM/editor-model divergences. A regression, unclassified case, or
newly matching case fails the gate and requires an explicit baseline review.
The 72 pending examples belong to the raw-HTML work group. Every pending example
must belong to exactly one named group with proof requirements. Ten intentional
empty-document/container cases have an additional exact contract: Fountain may
add one empty caret paragraph only to an otherwise empty root, quote, or list
item. All other projected content must agree, and both original-source and
canonical round trips must pass. This closes the eight formerly pending policy
decisions without increasing the 563 semantic matches or erasing authored blanks.

### Independent inert-HTML reference contract

The pinned `commonmark@0.31.2` JavaScript reference implementation is now a
**development-only oracle**, not Fountain's parser. Its normal renderer must
first reproduce all 652 official `commonmark-spec@0.31.2` HTML outputs exactly.
Only after that check does a second reference renderer change two things:
inline raw HTML is emitted as literal text, and raw HTML blocks are emitted as
literal paragraphs with explicit line breaks. Everything else—block boundaries,
emphasis, links, references, list structure, and token recognition—comes from
the unmodified reference parser. No Fountain AST is constructed from that tree,
and the two engines' internal trees are never compared for equality.

The named `literal-html-reference-v1` contract covers all 72 pending raw-HTML
examples. Each must pass:

- neutral rendered-semantic comparison against the inert reference output;
- exact ordered raw-token comparison through Fountain's declining adapter hooks;
- retention of those literal tokens in Fountain's document text (inline LF is
  a soft space; block line boundaries remain explicit);
- unchanged parsing when adapters decline, exact original-source export, and
  canonical Markdown export/re-import into the same Fountain document.

The gate adds 144 generated cases: all seven raw-block classes in plain text,
quotes, lists, and nested list/quote containers, with zero/three-space indentation
and LF/CRLF endings; plus inline quoted attributes, crossing emphasis/link
boundaries, and malformed attribute separators. Eight deliberately wrong
semantic outputs and two whitespace-corrupted literals prove that the comparator
does not erase the losses it is intended to catch. This includes double spaces
and NBSP inside literal attributes, independently of HTML display whitespace.

The reference parser is absent from all 128 emitted runtime source maps; the
gate fails if it enters a browser/server library bundle. The dependency and its
BSD-2-Clause license remain part of the development installation. See the
[official reference implementation](https://github.com/commonmark/commonmark.js)
and [CommonMark 0.31.2 specification](https://spec.commonmark.org/0.31.2/).

Run `pnpm test:markdown-conformance` for enforced checks, or
`node scripts/check-markdown-conformance.mjs --html-policy-report` for detailed
policy failures. These proofs do **not** change the 563 / 72 / 17 default
classification. The remaining work is broader opt-in HTML schema projection,
specialized/raw-text structures, and complete unsupported/unsafe-content loss
policy—not evidence that the 72 current examples all have delimiter bugs.

Verification on 2026-09-07: the complete `pnpm check` passed 899 tests across
83 files and the package, runtime, API, conformance, build, and performance gates.
All 15 recorded Markdown editing workflows passed under
`artifacts/manual-inert-html-oracle-20260907b/results/`. The new nested
list/quote workflow uses real clipboard paste, edits marked text, exercises
undo/redo, and exports/reimports the document. Its before/after screenshots
were visually inspected: literal tags, entity spelling, backslash, line breaks,
and surrounding emphasis remain visible. The host's single trailing caret
paragraph is asserted explicitly, not stripped from comparisons. No runtime
engine, public API, or bundle-budget change was needed for this oracle work.

Caret-policy verification on 2026-09-07: `pnpm check` passed all 792 tests in
79 files and the package, runtime, API, conformance, build, and performance gates.
The final empty-container editing contract includes all ten official examples
and passed in Chromium, Firefox, and WebKit. The separate visible-blank-line
Enter/Backspace contract also passed in all three engines. A fresh recorded
public-demo spacing/export/re-import audit passed under
`artifacts/manual-caret-policy-20260907a/results/`; its before/after screenshots
were visually inspected and retain the blank lines and nested list code block.
No runtime, schema, API, or bundle-budget change was needed for this policy
decision. The preceding HTML-table export commit `52bcfd4` has successful
[CI](https://github.com/eddolo/fountainjs/actions/runs/34081649628) and
[site deployment](https://github.com/eddolo/fountainjs/actions/runs/34081649649).

The harness also materializes the specification's visible tab notation before
either side is parsed, so those cases exercise real tab characters.
Equivalent decoded and percent-encoded link destinations are canonicalized as
URIs so representation spelling is not mistaken for a semantic failure.

Passing this corpus is **not** a claim of complete CommonMark or GFM
conformance. Important remaining work includes:

- all HTML block/inline precedence and safe unknown-HTML policy;
- HTML-comment/list interactions;
- raw-HTML interactions with links, emphasis, escapes, and line breaks;
- full coverage of GFM delimiter combinations outside the targeted reference cases below;
- configurable handling for CommonMark's arbitrary URI schemes without
  weakening Fountain's default safe-URL policy;
- promotion of the remaining explicitly classified oracle cases as their
  semantics become supported;
- deeper-structure source mapping without attaching raw text to the wrong node.

Until those gates exist, documentation should say “supports these Markdown
features,” not “fully CommonMark/GFM compliant.”

The next parser milestone is a coherent raw-HTML contract, not another batch of
unrelated delimiter exceptions. Account for all seven CommonMark HTML block
classes, inline token precedence, unsupported schema elements, and default
inert handling. Any opt-in conversion must pass the same URL/style/schema
safety checks as HTML import and report losses. Script, style, processing
instruction, and arbitrary custom-tag cases must not become executable content
just to make their reference-rendered HTML match. Empty caret hosts retain their
explicit editor-model contract; blanket removal of empty paragraphs would erase
real author-created spacing.

Inline lexical recognition and type-7 complete-tag detection now share the
same DOM-free scanner in `src/core/markdown-html.ts`, following the
[CommonMark 0.31.2 raw-HTML grammar](https://spec.commonmark.org/0.31.2/#raw-html).
Malformed attributes, missing separators, and attributes on closing tags no
longer hide otherwise valid Markdown emphasis or code behind an opaque token.
Valid raw tags remain inert literal content under the default policy. Short
comments and lowercase declarations have their proper token boundaries, and
ASCII HTML whitespace is distinguished from Unicode text inside attribute
values. Type-6 block detection deliberately retains its separate prefix rule.

This lexical foundation now feeds the separate opt-in inline scope adapter
documented above. It does not itself convert HTML, and broader raw-HTML
conformance/loss reporting is still open. The `parseHTMLBlock` callback must not
be applied to isolated inline tags as if each were a complete document: doing
so would lose the scope that determines subsequent content.

The recorded lexical/editing workflow also exposed a core typing defect:
replacing a selected formatted word retained formatting only for the first
character. Range replacement now derives the following caret's marks from the
inserted leaf in both `insertText` and composition commit, while collapsed-caret
input retains explicit stored-mark choices. Tests cover emphasis, strong, code,
mixed-mark replacement, native browser word selection, and synthetic IME commit
followed by ordinary typing. Synthetic composition tests are not a claim of
physical-device IME certification.

Firefox word selection also exposed equivalent-boundary ambiguity: the start
of the selected marked run can be expressed as the preceding text run's end.
`src/core/text-replacement-selection.ts` resolves that boundary to the first
actually selected nonempty text sibling before ordinary/IME replacement. It
does not move collapsed carets, cross blocks or atoms, or move beyond the range
endpoint. A core test verifies that both equivalent range representations
produce identical replacement content and formatting.

Verification (2026-09-07): the final `pnpm check` passed 857 tests in 81 files,
plus package/runtime, API, semantic conformance, build, and performance checks.
Fifteen sequential Chromium/Firefox/WebKit contracts passed under
`artifacts/browser-lexical-mark-replacement-20260907c/results/`. All twelve
recorded Markdown/HTML workflows passed under
`artifacts/manual-html-lexical-20260907b/results/`; the conversion output and
post-edit screenshot were visually inspected, including the entire replacement
word remaining italic after typing and undo/redo. The original recordings and
failing regressions exposed the stored-mark and Firefox boundary problems;
those checks were retained with explicit assertions for the intended formatting.

No public API or dependency changed. Aggregate runtime measured 1314.1 KiB ESM
and 1096.6 KiB CommonJS, approximately 1.4/1.1 KiB above the preceding checkpoint.
Aggregate caps are now 1315/1097 KiB; individual entry and performance limits
remain unchanged. The CommonMark classification remains 563 matches, 72 pending,
and 17 intentional differences. The preceding `8ec99e0` has successful
[CI](https://github.com/eddolo/fountainjs/actions/runs/34083546807) and
[site deployment](https://github.com/eddolo/fountainjs/actions/runs/34083546803).

The optional block adapter is now implemented, including nested-container and
source-snapshot propagation, a default-off public demo control, and a recorded
HTML-block → rich editing → undo/redo → canonical Markdown → re-import workflow.
Local validation passed 768 tests in 78 files plus package, server-runtime,
headless-boundary, API, and performance gates, plus three sequential
Chromium/Firefox/WebKit demo checks. The recording and visually
inspected screenshots are under
`artifacts/manual-markdown-html-projection-20260907a/results/`.
At that block-adapter checkpoint, this did **not** close the larger raw-HTML
milestone: inline HTML token/mark projection and exhaustive
unsupported-element/conversion-loss reporting remained open. The then-current
oracle baseline was 563 matching / 80 pending / nine intentional differences.

The first raw-HTML boundary implementation now supplies all seven lexical
start/end classifiers in `src/core/markdown-html.ts`. Recognized blocks become
editable literal text and hard breaks, not executable HTML or accidentally
interpreted Markdown headings/lists. Top-level reference and footnote
extraction respect these opaque regions; the explicit details dialect stays
separate. The oracle additionally requires exact Fountain-to-Fountain canonical
round trips for all 44 official HTML-block examples, even while their rendered
HTML remains an explicitly pending semantic difference. Canonical export now
protects line-leading block syntax, authored edge whitespace, and consecutive
hard breaks. Nested list discovery now uses the same marker-relative item
collector as block parsing. Reference and footnote discovery recurse through
lists and quotes while preserving opaque HTML/fenced content. Real nested
definitions retain global lookup; definitions are consumed after container
boundaries are established instead of blanking out an item's first lines.
HTML inside lists/quotes cannot acquire outdented lazy paragraph content.
Opt-in block projection is available through the adapter above; full inline
projection and exhaustive HTML conversion-loss reporting remain pending.

The recorded incident-runbook workflow additionally exposed a browser/server
HTML import bug: both inserted a blank paragraph before valid list-first code,
headings, or nested lists. They now supply a paragraph only for an empty item;
explicit author-created blank paragraphs are retained. The recorded regression
imports via the public headless demo, pastes HTML into the Go-service demo,
edits a nested paragraph, undoes/redoes, and exports/reimports Markdown.
`tests/server-html-parity.test.ts` checks both importers directly.

### Empty paragraphs and caret hosts

The HTML-block adapter also preserves block boundaries inside unfamiliar
wrappers (for example, a custom element around two paragraphs and a list).
Previously both browser and server HTML import silently flattened those
descendants into one paragraph. The wrapper itself still has no equivalent
schema node unless registered, so server import reports
`unmapped-block-wrapper`; both public HTML conversion paths display the note.
Unchanged source snapshots still return the original wrapper source exactly,
while canonical Markdown exports the projected document, not the discarded
custom-element identity. That wrapper change alone did not implement inline HTML or change
the 563 matching / 72 pending / 17 intentional CommonMark classification.

Blank Markdown source lines are separators, not an unambiguous count of empty
paragraph blocks. Fountain's canonical export now preserves each empty
paragraph with an inert dialect marker:

```html
<p data-fountain-empty="text"></p>
```

`text` preserves the editor's empty text-caret child; `block` preserves a
childless paragraph. The importer recognizes only these exact standalone
forms (with up to three leading spaces and optional trailing spaces/tabs),
without evaluating HTML. Extra attributes or nonempty content do not qualify.
Inside code or another opaque HTML block the marker remains literal text.
Leading, consecutive, trailing, and nested blanks survive, including an empty
first paragraph followed by code inside a list. Empty pipe-table cells already
have a structural slot and keep ordinary table syntax.

This is a Fountain dialect, not a new CommonMark guarantee. A third-party
Markdown renderer must permit HTML to interpret these as paragraph elements;
its own CSS determines their visible height. Hosts that require marker-free
Markdown can explicitly accept the spacing loss:

```ts
const { markdown, losses } = MarkdownExporter.exportWithReport(doc, {
  emptyParagraphs: 'omit',
});
```

Each omitted paragraph is reported with its document path. Following code or
other blocks remain inside their list. There is no heuristic that deletes a
blank paragraph merely because it might be an automatically generated caret
host: once present in the document, default export preserves it. Existing
source snapshots still return unchanged original source exactly; the option
applies when a block is rendered canonically. Multiple redundant empty text
children are canonicalized with a loss report; arbitrary attributes/marks
remain subject to the existing format loss policy. JSON remains lossless
structured persistence. General safe raw-HTML projection is still pending.

Empty supported formatting runs use the existing inert styled-text envelope
instead of ambiguous delimiter-only strings such as `****` or empty backticks.
The envelope preserves nested/adjacent empty mark runs, including formatted
empty links; browser and server HTML import also retain empty formatting tags.
Typing into the corresponding blank inherits its marks. An explicit
`emptyParagraphs: 'omit'` request reports a styled blank's removal, but an empty
link is retained because its destination carries meaning. Unsupported custom
marks remain subject to the normal loss report.

The empty-formatting batch passed the complete 752-test gate and six targeted
Chromium/Firefox/WebKit contracts. A recorded public-demo conversion → rich
paste → type → undo → Markdown reimport audit passed under
`artifacts/manual-markdown-empty-marks-20260907a/results/`; the screenshot of
new text inheriting the saved bold style was visually inspected. This does
not change the CommonMark baseline or enable general raw-HTML execution.

The browser view gives childless text blocks a view-only placeholder without
changing JSON during render. Pointer or collapsed native-caret selection can
target the empty block, and typing fills it while retaining its node type and
attributes. This applies to paragraph, heading, and code blocks that accept
text; atom NodeViews do not receive invented caret content.

Verification on 2026-09-07: the complete `pnpm check` gate passed 733 tests.
Nine targeted Chromium/Firefox/WebKit contracts passed, including actual
typing, Backspace, Enter, and undo in imported empty containers. All five
recorded public-demo Markdown audits passed under
`artifacts/manual-markdown-empty-20260907b/results/`. The authored-spacing
workflow creates trailing blanks with Enter, preserves blanks before/after a
list's code block, exports/reimports Markdown, and pastes the result into a
fresh editor; its before/after JSON and paragraph counts agree, and the
rendered screenshots were visually inspected. The CommonMark baseline stays
at 563 matching, 80 pending, and nine intentional differences.

Nested-container verification on 2026-09-07: `pnpm check` passed all 717 tests,
package/headless/server-runtime contracts, semantic conformance, and build and
performance budgets. Two targeted browser contracts passed in Chromium,
Firefox, and WebKit (six runs), including typing and undo in a pasted list-first
code block. The recorded public-demo audit passed with video and screenshots
under `artifacts/manual-markdown-containers-20260907c/results/`; its edited
runbook screenshot was visually inspected. This is local evidence, not a claim
of complete CommonMark compliance or an npm release.

The eight formerly pending empty-container examples have exact-source and canonical
round-trip tests plus real Chromium/Firefox/WebKit typing, Backspace, Enter,
and undo coverage. These tests preserve the editable caret hosts; they do not
count those examples as new matches or erase author-created empty paragraphs.

The earlier Markdown baseline, including raw reference-label correctness,
container definitions, link precedence, full Unicode 17 case folding,
opaque-token scanning, nested image descriptions, nested emphasis,
rule-of-three arithmetic, repeated mark levels, unlike-marker overlap
precedence, exact GFM tilde-run boundaries, and unmatched-delimiter
preservation, was certified
by the complete 564-test package gate and green Chromium/Firefox/WebKit/mobile
[CI run for `0a7aef6`](https://github.com/eddolo/fountainjs/actions/runs/34004963074),
plus the corresponding successful
[Pages deployment](https://github.com/eddolo/fountainjs/actions/runs/34004963046).

The current baseline regression-locks 563 examples. List items now
use the actual marker width and tab-stop-aware padding, collect their physical
lines before parsing inline constructs, and retain lazy nested quote/list
continuations. Canonical export indents by the rendered marker width, separates
nested ordered lists starting above one, alternates markers for distinct
adjacent lists, and preserves every blank code line. An EOF line terminator no
longer becomes extra content inside an unclosed fence. The semantic oracle
removes only the reference HTML renderer's code terminator, not Fountain text.

`tests/manual/markdown-list-audit.spec.ts` records a numbered deployment
runbook through the public headless demo, standard rich clipboard paste into
the Go-service editor demo, nested editing, Enter, undo/redo, and Markdown
export/reimport. The check compares content after excluding host-generated
node IDs, which Markdown does not carry. The importer/exporter regression suite
also covers 128 marker-width/indent/padding combinations.

Empty link labels now preserve their link mark, destination, and title through
canonical Markdown export (official examples 484 and 487). Browser and server
HTML import also retain safe empty anchors and group top-level text/inline
markup around structural blocks instead of dropping surrounding text. Missing
and unsafe `href` attributes do not become active link marks.

## Escapes across Markdown layers

GFM table escaping runs before inline parsing: an immediately backslash-escaped
pipe stays in its cell even after another backslash. The table layer removes
only the final protecting backslash. This differs from the usual inline escape
parity rule; a code span must retain the other backslashes verbatim. Escaped
literal tildes likewise must not extend the adjacent strikethrough delimiter run.
`tests/markdown-combination-retention.test.ts` covers 420 text/mark/container
round trips and targeted boundary cases. Ten checked-in GitHub Markdown API
responses provide a GFM semantic reference (`github-escape-interactions-v1.json`),
compared through Fountain's server HTML importer rather than literal foreign-AST
equality. This is a targeted GFM check, not a full GFM/CommonMark certification.


Strikethrough shares the inline delimiter stack with emphasis. Tilde runs
must flank their content, stop at paragraph boundaries, and match in length
to strike text. Unequal runs stay literal. The checked-in
`gfm-strikethrough-v1.json` cases use cmark-gfm as a semantic reference.
The tests also verify exact source retention and canonical reopening for LF
and CRLF. Fountain uses its inline HTML carriers when ordinary tildes cannot
preserve author-applied strike on punctuation, marked line breaks, or inline
objects in surrounding prose.

## GFM checklist text and nested blocks

Block markers in same-line checklist text stay visible. For example,
`- [ ] # Confirm access` opens as a checkbox labeled `# Confirm access`.
When a task starts with an authored block such as a heading, the canonical
writer saves the checkbox marker with a space after it and puts the block on a
separate indented line. Source-aware export can update a single checkbox while
preserving the rest of the authored checklist. [GFM task list rules](https://github.github.com/gfm/#task-list-items-extension-)

## GFM pipe table boundaries

Lists and indented code end a table even when they follow it without a blank
line. Numbered lists keep their starting number. Bare `--` and `=` can stay as
short rows, and text that looks like a link definition stays visible inside its
cell. A single column can omit its pipes when the separator carries an alignment
colon. In a quote or list item, the separator needs that container's prefix or
indentation. A bare dash underline still forms a Setext heading.
[GFM table rules](https://github.github.com/gfm/#tables-extension-)

## GFM contact autolinks

Default Markdown import recognizes bare `mailto:` and `xmpp:` contact links,
including one optional XMPP resource. The scheme remains part of the visible
label, and its original destination passes the same URL validation as explicit
links. Use `autolinkLiterals: false` to keep bare contact addresses as authored
text. Source-aware export can preserve the original spelling through edits to
other blocks. [GFM examples 633–635](https://github.github.com/gfm/#autolinks-extension-)

## Security and collaboration

Raw Markdown and frontmatter are untrusted input. The snapshot does not execute
content. Unknown inline HTML remains readable literal text by default; its
attribute backslashes and entity spelling are not decoded as Markdown.
Character references are decoded before parsed URLs pass Fountain's
protocol policy, and the final model still passes full schema validation.

The separate opt-in inline adapter projects supported HTML scopes into the
model. Exact-source export can still recover omitted original tokens; never
render source-preserving Markdown as unsanitized live HTML.

The snapshot belongs to an import/export session rather than shared document
state. Collaboration synchronizes the structured Fountain document. A product
that collaboratively edits raw Markdown needs its own text-CRDT/source-mode
contract and must reparse deliberately; silently mixing a raw text authority
with Fountain's structured authority would create conflicting sources of truth.
