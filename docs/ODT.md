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
Simple first-level list indents and single-style paper dimensions and margins
travel through the document model. PNG, JPEG, GIF
and WebP images declared in the package manifest can be embedded in the
editable document with their supported dimensions and text alternatives.
An embedded object may supply a raster preview. The original object is needed
to edit its underlying data in Writer.

The adapter checks ZIP paths, archive and expansion sizes, XML structure and
image types. Linked media stays inactive and encrypted files are rejected.
The current export profile writes a single page style and preserves equations
as readable TeX, with an issue in the export report. Keep the original for
advanced page styles, embedded objects, comments, note bodies and advanced
numbering or fields. The Conversion Lab can also export to Word.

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
