# Reflowable EPUB import

Use the [Conversion Lab](https://eddolo.github.io/fountainjs/conversion-lab.html) when the deployed build lists EPUB in its file picker. Open a book, review the import issues, and edit the chapters. Download the untouched original to compare with an EPUB reader. The local development build supports EPUB import and offers HTML, Fountain JSON and the other lab export targets.

Applications can use the optional `fountainjs-editor/epub` entry in Node.js or in the browser. Pass your editor's schema so the imported document uses the same node and mark rules as the rest of your application.

```ts
import { readFile } from 'node:fs/promises';
import { importEPUB } from 'fountainjs-editor/epub';

const { document, metadata, chapters, issues } =
  importEPUB(await readFile('field-report.epub'), editorSchema);
```

- The importer assembles supported linear XHTML chapters in their reading order. It exposes the title, language, and imported chapter paths separately from the editable document. [EPUB 3.3 specification](https://www.w3.org/TR/epub-33/)
- Referenced PNG, JPEG, GIF and WebP files are embedded when the archive contains them and their signatures match the declared media type. Unavailable image sources fall back to their alternative text where supplied.
- The editable projection omits book navigation, stylesheets, scripts and unsupported media. Internal link labels remain as text. MathML retains readable expression text with a loss report. Use a dedicated reader to view the original EPUB.
- Encrypted and fixed-layout books are rejected. The API limits compressed input to 8 MiB, selected expanded content and placed raster bytes to 24 MiB each, and the spine to 128 entries. The lab accepts EPUB files up to 4 MiB and applies each destination's limits when reopening an export.

EPUB export is outside this development profile.

The [browser check](../tests/browser/epub-conversion.spec.ts) opens the source chapter XHTML, imports the EPUB, edits its second chapter, and opens the downloaded HTML on a standalone page. It checks the chart, caption, chapter order, and edit in Chromium, Firefox, and WebKit.
