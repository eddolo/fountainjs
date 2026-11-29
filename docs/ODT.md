# OpenDocument Text import

The optional `fountainjs-editor/odt` entry opens OpenDocument Text files in a
browser or pure Node. It takes the file bytes and a Fountain schema, then
returns an editable document and import issues. The original stays available
as a separate download in the [Conversion Lab](https://eddolo.github.io/fountainjs/conversion-lab.html).

```ts
import { readFile } from 'node:fs/promises';
import { importODT } from 'fountainjs-editor/odt';

const { document, issues } = importODT(await readFile('report.odt'), editorSchema);
```

The import profile covers paragraphs, headings, common inline styling including
subscript and superscript, ordinary bullets and decimal lists, web and email
links, and tables with headers, spans and supported dimensions. PNG, JPEG, GIF
and WebP images declared in the package manifest can be embedded in the
editable document with their supported dimensions and text alternatives.
An embedded object may supply a raster preview. The original object is needed
to edit its underlying data in Writer.

Import checks ZIP paths, archive and expansion sizes, XML structure and image
types. Linked media is never fetched. Password-protected files are rejected.
Keep the original for Writer page layout, embedded objects, comments, note
bodies and advanced numbering or fields. The Conversion Lab can open the
editable result in the existing export formats, including Word. Native ODT
export remains open.

The [test document](../tests/fixtures/native-odt/creek-monitoring.odt) was
authored and saved with LibreOffice 24.2. The browser test imports it, edits a
paragraph, downloads the untouched original, and opens the Word export. The
source and exported Word document were independently rendered in LibreOffice.
The chart, table dimensions, numbering and superscript remained visible.
The Word output used different page spacing and added the default table header
tint.

The package and document structure follow the relevant parts of the [ODF
package specification](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part2-packages/OpenDocument-v1.3-os-part2-packages.html)
and [ODF schema specification](https://docs.oasis-open.org/office/OpenDocument/v1.3/os/part3-schema/OpenDocument-v1.3-os-part3-schema.html).
