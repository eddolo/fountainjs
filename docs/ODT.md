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
Other embedded object types may supply raster previews. Keep the original file
to edit their underlying data.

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

## Format limits

The adapter checks ZIP paths, archive and expansion sizes, XML structure and
image types. Linked media stays inactive and encrypted files are rejected.
The current export profile writes one page style. Keep the original for
advanced page styles, other embedded objects, comments, note bodies, custom
formula styling, and advanced numbering or fields. The Conversion Lab can also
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
