# OpenDocument Text

The optional `fountainjs-editor/odt` entry reads and writes OpenDocument Text
files in a browser or pure Node. The import takes file bytes and a Fountain
schema, then returns an editable document and import issues. The export takes
the current draft and returns a native Writer file and its own report. The
[Conversion Lab](https://eddolo.github.io/fountainjs/conversion-lab.html)
keeps the original available as a separate download.

```ts
import { readFile, writeFile } from 'node:fs/promises';
import { exportODT, importODT } from 'fountainjs-editor/odt';

const { document, issues: importIssues } = importODT(await readFile('report.odt'), editorSchema);
const { bytes, issues: exportIssues } = exportODT(document);
await writeFile('report-edited.odt', bytes);
```

The editable profile covers paragraphs, headings, common inline styling including
subscript and superscript, ordinary bullets and decimal lists, web and email
links, and tables with leading header rows, spans and supported dimensions.
Supported list indents and single-style paper dimensions and margins,
including Writer's mirrored inside and outside margins, travel through the
document model. PNG, JPEG, GIF
and WebP images declared in the package manifest can be embedded in the
editable document with their supported dimensions and text alternatives.
Other embedded object types may supply raster previews. Keep the original file
to edit their underlying data.

## Paragraph indentation

Physical paragraph indents survive ODT import, editing, and ODT or DOCX
export. This includes the start and end edges, positive first-line spacing,
hanging indents, and explicit zeros. Start and end follow the paragraph's
reading direction. Relative and automatic first-line indents receive an
import warning.

In the [indent fixture](../tests/fixtures/odt-numbering.ts), editing the first
line retains the line offsets through both downloads. LibreOffice renders
the same horizontal offsets within 0.06 pt across the source and exports.
[OpenDocument paragraph indent declarations](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part3-schema/OpenDocument-v1.3-os-part3-schema.pdf#page=395).

## Numbered lists

The importer preserves explicit list starts, numbering restarts within a list,
and supported Writer continuations across separated lists. It reads both
same-style continuation and references to earlier lists at the same level.
Missing or ambiguous references appear in the import report. Unnumbered list
headers become editable paragraphs immediately before their lists.
Explicit first-level spacing based on label width also carries onto the header.
[OpenDocument list numbering](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part3-schema/OpenDocument-v1.3-os-part3-schema.pdf#page=572).

Continuation is imported as independent editable list starts. Changes in one
list therefore leave later lists' starting numbers in place. The
[numbering fixture](../tests/fixtures/odt-numbering.ts) opens at 3, continues to
7 through separated lists, restarts at 12, and resumes at 14. The Conversion
Lab edits an item and retains those numbers in its ODT and DOCX downloads.
LibreOffice opens both downloads with the same numbered items as the source.

Writer's label-alignment mode carries editable marker positions, wrapped-line
indents and separate first-line tabs through the document model. The adapter
supports decimal, Roman and alphabetic markers and simple bullets. It reports
tabs that precede the wrapped indent, labels spanning multiple list levels, and older
label-box settings that rely on variable label widths.
[OpenDocument list alignment](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part3-schema/OpenDocument-v1.3-os-part3-schema.html).

The [aligned checklist](../tests/fixtures/native-odt/aligned-checklist.odt)
was saved in LibreOffice 24.2.7.2 from the [authored fixture](../tests/fixtures/odt-numbering.ts).
Chromium, Firefox and WebKit verify an edit to the nested list and the
marker and text positions after reopening both downloads. LibreOffice's ODT
render keeps all measured horizontal positions within 0.02 pt. The DOCX
retains native numbering tabs, marker alignment and the wrapped indent.
LibreOffice 24.2 places the first line 12 pt earlier when opening DOCX.
The same offset occurs in a DOCX saved by LibreOffice from the original ODT.
Microsoft Word rendering remains unverified.

## Equations

Supported Writer formula objects import as editable inline or standalone math
when the receiving schema includes Fountain's math extension. The adapter reads
presentation MathML, derives TeX for native Writer formulas, and preserves
existing TeX annotations when available. The exporter writes native MathML
formula parts and includes the current TeX as an annotation for Fountain reimport.
Writer uses its own formula language when you edit and save there.

Edited TeX can be compiled by the application's `exportODT(document, {
resolveMath })` adapter. The Conversion Lab supplies a local compiler for this
step. Unsupported equations fall back to readable source or a label and appear
in the conversion report.

The [Writer formula fixture](../tests/fixtures/native-odt/sampling-variance.odt)
comes from LibreOffice 24.2. The browser journey changes a standalone fraction
from 3/5 to 7/11 and reopens the exported ODT with the inline root still present.
LibreOffice loaded both native formula objects. A second edit to 13/17 in Writer
survived save and reopen. The original and exported pages were visually compared,
and both packaged formula parts passed the [MathML 2 grammar](https://www.w3.org/Math/DTD/).

## Footnotes

Schemas with Fountain's Pages extension import Writer footnotes as editable
body references linked to note definitions. Multi-paragraph notes retain
supported formatting. A Writer number field can point to the same note from a
second location. On export, the first reference creates the native Writer
footnote and later references use number fields. Writer places the notes at the
bottom of the page and numbers them in document order.

Custom labels and numbering restart rules can be normalized. Endnotes, nested
notes, and notes opened with a schema that omits the Pages extension remain
readable as markers and note text. Page and other unsupported note reference
fields keep their cached text. The conversion report identifies these changes.
Reconnect orphan note definitions before exporting to Writer.

The [footnote fixture](../tests/fixtures/native-odt/water-sampling-notes.odt)
was authored in LibreOffice 24.2. The Conversion Lab browser check edits a
two-paragraph note and reopens the ODT with both references still linked.
LibreOffice reopened the download with two native notes and one cross-reference.
A second edit in Writer survived save and reopen. The source and export were
also compared visually.

## Running headers and footers

One Writer master page can supply editable default, first-page, and even-page
header and footer templates in a Pages-enabled Fountain schema. Writer
renders a default story on odd pages when there is an even-page override.
Fountain's distinct odd template maps to that Writer story on export.
The exporter writes native current-page and total-page fields. Writer
calculates the displayed numbers when it lays out the document. The total-page
field uses its surrounding paragraph style. Fixed-value, offset, and other
unsupported page fields keep their cached text with a report entry.

The model keeps the body margins and running-region distances for the basic
single-master profile. Side-by-side regions become sequential text. Dynamic
region sizing, custom numbering and documents that switch between multiple
masters retain the original ODT as the reference.

The [three-page Writer fixture](../tests/fixtures/native-odt/field-journal.odt)
exercises a first-page header, a separate even-page header, and a running
footer. The browser edits the running header. LibreOffice opens the download,
renders the three headers and the changing page numbers, then edits and saves
the even-page header.

## Review comments

`importODT` returns a `comments` array alongside the document and its issues.
Pass the array to the existing comments adapter to keep anchors mapped through
editing, then pass the latest threads to `exportODT(document, { comments })`.
The Conversion Lab does this with an in-memory store per ODT draft.

Attached text ranges and cursor comments become native Writer annotations.
The adapter retains their readable text, authors and available dates. When an
anchor cannot be determined, the comment remains unplaced in the review
store. Direct replies and the resolved flag use LibreOffice's annotation
extensions. Readers without these extensions can still read each message as a
separate annotation. Ambiguous links and replies with conflicting body anchors
remain separate. Archive state, reactions, and who resolved the thread and when
are outside this profile. Dates without a time zone are interpreted as UTC.
The panel hides unavailable dates. Conversion Lab
DOCX exports also carry supported attached comments and threads. The lab reports
when comments remain with the draft during other exports.

The [Writer review fixture](../tests/fixtures/native-odt/field-review.odt)
contains a range comment and a point comment. The browser inserts text before
the range, checks the highlight and downloads the ODT. Writer reopens the two
native annotations and saves an additional edit to the ranged comment.

The [Writer thread fixture](../tests/fixtures/native-odt/thread-review.odt)
contains a resolved range with a named reply and a separate point annotation.
In the Conversion Lab, edit the document before the range, reopen the
conversation, add a reply and resolve it again. The DOCX and ODT exports reopen
with both replies and the moved anchor. In LibreOffice Writer, reopen the thread
in the exported ODT and save to persist that change.

Comment bodies keep supported paragraphs, line breaks, bold, italic, underline,
strikethrough, subscript and superscript. Explicit styles on annotation
paragraphs and text spans also keep a supported font face, physical size
and RGB text color. Solid RGB text backgrounds become editable highlights and
remain visible when the comment is edited or exported. Unstyled annotations
use the reader's own defaults.
Advanced decoration variants and embedded objects remain outside this profile.
The [formatted Writer fixture](../tests/fixtures/native-odt/rich-review.odt)
was saved in LibreOffice Writer. Both native formats retained the tested
emphasis and range when opened and saved again in Writer. Writer can turn a
comment line break into a paragraph on its own save, keeping the visible break.
The [typography fixture](../tests/fixtures/native-odt/typography-review.odt)
was saved in Writer from the corresponding Word sample.

Absolute web and email links keep their label and destination. A Writer
annotation link field reads plain text. Mixed formatting uses adjacent
links to the same destination, with styles around each link, so Writer can
load the entire label. The Conversion Lab presents those runs as one link.
[Native linked fixture](../tests/fixtures/native-odt/linked-review.odt).

## Tracked text edits

Include `createTrackedChangesExtension({ user, enabled: false })` from
`fountainjs-editor/tracked-changes` in the receiving schema to reopen pending
Writer insertions and deletions. The supported profile covers text within a
single main-story paragraph or heading, including manual line breaks and styled
text runs in lists and table cells. A revision in a repeated Writer row or cell has no unique
editable occurrence. Fountain reports it and opens the current Writer text in
those cells. The author, timestamp and a plain change note remain available for
supported edits. Fountain interprets
dates without a time zone as UTC. Native region IDs are assigned on export and
reconstructed on import.

**Review suggested edits** in the Conversion Lab lets you accept or reject each
change and undo that decision. Recording starts disabled. Export to ODT to keep
supported edits pending in Writer. Use DOCX for supported Word edits or Fountain
JSON to keep their Fountain review data. The lab requires a review decision before
exporting pending edits to other formats. ODT requires a recorded revision date.
Fountain replacement parts and disjoint ranges become separate
Writer decisions. Formatting and unsupported structural, nested, or
overlapping suggestions require review before exporting to ODT. A comment
attached directly to pending deleted text also requires a decision before
native export.

ODF 1.3 records the range and author of a pending format change. The standard
format-change element has no field for the earlier formatting. In a native
Writer check, rejecting a change that added bold after an ODT save also removed
the italics that preceded the change. Keep a DOCX or Fountain JSON copy when
both formatting states are needed for review.

Unsupported native revisions and imports using a schema without the tracked
mark open with the current Writer text and a conversion issue. Their original
review history remains in the source file. The
[Writer tracked-edits fixture](../tests/fixtures/native-odt/sample-revisions.odt)
contains one bold insertion and one deletion made in LibreOffice. The browser
accepts an insertion, undoes that decision, edits the body, and downloads the
document. LibreOffice opens the download with both changes pending and saves
the distinct accepted and rejected versions.
The [list and table fixture](../tests/fixtures/native-odt/nested-revisions.odt)
contains four independent native edits. The Conversion Lab rejects and undoes
a table-cell decision and downloads both office formats. LibreOffice can accept
or reject the four pending changes in either export while keeping the checklist
and cell placement.

The [manual line-break fixture](../tests/fixtures/native-odt/break-revisions.odt)
contains a pending break insertion and a pending break deletion. The panel
identifies both as line breaks. Accepting or rejecting either decision leaves
the surrounding text intact. The DOCX export preserves both decisions.

The [paragraph-boundary fixture](../tests/fixtures/native-odt/paragraph-revisions.odt)
contains a tracked split and a tracked join between ordinary paragraphs of the
same style. They reopen as two independent decisions in Fountain and survive
conversion to DOCX. In LibreOffice, both exported files retained the pending
decisions. Accepting or rejecting them reproduced the paragraph structure of
the original, and text added in the browser survived both outcomes. The profile
covers independent boundaries between ordinary body paragraphs with compatible
layout. Fountain writes a separate revision for each keyboard-authored split
or join. LibreOffice may display consecutive empty splits by the same author
as one insertion, including edits made in Writer itself. The
[grouped fixture](../tests/fixtures/native-odt/grouped-paragraph-revisions.odt)
reopens as one decision covering two breaks and two independent joins.
Accepting or rejecting the grouped decision applies to both breaks. The
[mixed fixture](../tests/fixtures/native-odt/mixed-paragraph-insertion.odt)
also keeps the inserted text and breaks in one decision. This covers adjacent
ordinary body paragraphs with compatible styles and supported text, styling,
and manual line breaks inside the inserted range. Rejecting removes the
original insertion and reconnects the surrounding text. Fountain JSON
preserves the decision, and ODT keeps one native region for a contiguous
insertion. Later typing inside the original insertion stays independent. When
such edits interrupt the native range, ODT export reports separate decisions
so rejecting the original insertion still preserves the new text. Ranges
crossing unsupported content, such as embedded fields, report a projection.

A Writer deletion spanning ordinary body paragraphs with compatible layout
keeps its native review decisions. The [plain fixture](../tests/fixtures/native-odt/mixed-paragraph-deletion.odt)
stores the deleted text and breaks as one region. The [styled fixture](../tests/fixtures/native-odt/styled-paragraph-deletion.odt)
stores three regions, which Fountain presents separately. Rejecting restores
the removed paragraphs and supported text styling. Accepting joins the
surrounding text while retaining words typed later. If later edits interrupt
a deleted range, ODT export reports separate native decisions. Native Writer
may display adjacent deletions by the same author together.

Resolve boundaries with different paragraph layouts or attached page breaks
before exporting to Writer. [OpenDocument 1.3, section 5.5](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part3-schema/OpenDocument-v1.3-os-part3-schema.html).

## Format limits

The adapter checks ZIP paths, archive and expansion sizes, XML structure and
image types. Linked media stays inactive and encrypted files are rejected.
The current export profile writes one page style. Keep the original for
advanced page styles, other embedded objects, native review-thread styling, custom formula
styling, and advanced numbering or fields. The Conversion Lab can also
export to Word.

The [test document](../tests/fixtures/native-odt/creek-monitoring.odt) was
authored and saved with LibreOffice 24.2. The browser test imports it, edits a
paragraph, downloads the untouched original, and reopens both Writer and Word
exports in Chromium, Firefox, and WebKit. The original and generated ODT were
independently opened and visually compared in LibreOffice. The generated
content, styles, and manifest also passed validation against the published ODF
1.3 schemas. The chart kept its original dimensions and horizontal position.
The table and chart remained about 2.3 points higher than in the source after
the first body paragraphs.

The package and document structure follow the relevant parts of the [ODF
package specification](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part2-packages/OpenDocument-v1.3-os-part2-packages.html)
and [ODF schema specification](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part3-schema/OpenDocument-v1.3-os-part3-schema.html).
