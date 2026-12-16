# Reflowable EPUB import and export

Use the [Conversion Lab](https://eddolo.github.io/fountainjs/conversion-lab.html) when the deployed build lists EPUB in its file picker. Open a book, review the import issues, and edit the chapters. Choose EPUB under **Export and reopen** to produce a new reading copy. Download the untouched original to compare with an EPUB reader.

## Illustrated books

Book Studio in this source build opts into the illustrated profile. For an image-heavy manuscript, pass the same option when opening and saving. An application using the default profile may reject a larger book.

```ts
const options = { profile: 'illustrated' } as const;
const opened = importEPUB(bytes, schema, options);
const saved = exportEPUB(opened.document, { ...opened.metadata, ...options });
```

| Limit | Standard | Illustrated |
| --- | ---: | ---: |
| Compressed archive | 8 MiB | 64 MiB |
| Selected expanded content | 24 MiB | 80 MiB |
| Raster bytes counted per placement on import | 24 MiB | 80 MiB |
| Individual XHTML chapter | 1 MiB | 8 MiB |
| Document nodes on export | 20,000 | 100,000 |

Both profiles limit individual images to 4 MiB and total reading-order XHTML to 24 MiB. Metadata and navigation files still have a 1 MiB limit. Processing happens in memory. A book with many repeated illustrations can exceed a placement limit even when its archive is small.

## Tables on narrow screens

Rebuilt EPUBs retain the authored table width on wider screens and constrain
point and pixel widths to the available reading area using CSS `min()`.
Complete fixed pixel grids render as proportional columns. The XHTML keeps
original cell widths, row height rules, repeated headers and row splitting
preferences for reopening in FountainJS. Other readers may ignore those
preferences or remove them when resaving.

The [Book Studio browser test](../tests/browser/book-studio.spec.ts) opens
the packaged XHTML at 360 and 960 CSS pixels in Chromium, Firefox and WebKit.
Readers without CSS math support can fall back to the original width. Test
the exported book in your target reader, especially for wide tables.

## Using the adapter

Applications can use the optional `fountainjs-editor/epub` entry in Node.js or in the browser. Pass your editor's schema so the imported document uses the same node and mark rules as the rest of your application.

For Kindle, supply the actual publication language, for example `exportEPUB(document, { language: 'en' })` for English. The adapter uses `und` (undetermined) when the language is omitted. A test EPUB with `und` passed EPUBCheck 5.4.0 but Kindle Previewer rejected it with E23006. Check **Book details → Language** in Book Studio before exporting.

When manuscript text contains a character forbidden in XML, including NUL, `exportEPUB` writes U+FFFD at that position and reports `epub-xml-character-replaced` with zero-based `chapterIndexes`. The original document remains unchanged. Check the issues before offering the file for download.

```ts
import { readFile, writeFile } from 'node:fs/promises';
import { exportEPUB, importEPUB } from 'fountainjs-editor/epub';

const { document, metadata, coverImage, issues: importIssues } =
  importEPUB(await readFile('field-report.epub'), editorSchema);

const { bytes, issues: exportIssues } = exportEPUB(document, { ...metadata, coverImage });
await writeFile('field-report-edited.epub', bytes);
```

In the development build, `importEPUB` reads the [EPUB 3 spine page direction](https://www.w3.org/TR/epub-33/#sec-spine-elem) into `metadata.pageProgression`. Pass the metadata back to `exportEPUB` as above, or set `pageProgression` to `'rtl'`, `'ltr'` or `'default'`. The latter leaves the choice to the reading system. Omitting the option leaves the attribute out. Chapter order and individual text directions are independent of this setting.

In the development build, each export issue can include `chapterIndexes`. These are zero-based positions in the exported reading files, before adding any navigation page. A warning repeated in the first and third reading files appears once with `[0, 2]`. When a book has a generated title page, count it as the first reading file. A missing list means the warning has no specific reading file. Use `code` for application logic and `message` for display.

To locate unresolved links in the development build, pass `onUnresolvedLink(href, chapterIndex)` to `exportEPUB`. The callback receives each nonempty destination omitted from a rendered anchor during export. Several anchors can represent one phrase with mixed formatting. Book Studio groups adjacent text runs with the same link mark. Destination strings are document data and should stay private. This check makes no network requests.

For reflowable books, the development build writes the figure width and physical left, center or right placement into the reading file. Captions can have their own alignment. Both settings survive FountainJS reimport. The Book Studio browser test measures all three positions in left-to-right and right-to-left chapters in the editor, reading preview, page layout and exported XHTML. Individual reading apps can override publisher styling.

The development build also accepts `onOmittedImage(src, chapterIndex)`. It runs for each reading-file image that falls back to alternative text, including repeated occurrences. The index uses the same zero-based reading order as link warnings. Cover images are handled separately. The exporter does not fetch missing files. Keep sources private because they can contain embedded data or sensitive URLs.

- The importer assembles supported linear XHTML chapters in their reading order. It exposes the title, language, publication identifier, the archive-relative `packagePath`, and imported chapter paths separately from the editable document. [EPUB 3.3 specification](https://www.w3.org/TR/epub-33/)
- By default, each exported XHTML reading file has a 1 MiB limit. For large chapters the exporter shares adjacent font wrappers and omits redundant top-level paragraph metadata when the inline CSS restores the same layout. It preserves chapter boundaries. If a chapter still exceeds the limit, split it at a suitable heading before export.
- Compose `EPUBChapterExtension` from `fountainjs-editor/epub` into the editor schema to keep chapters as editable blocks. Each chapter carries its XHTML title, language, and direction when available. The Conversion Lab enables the extension for EPUB uploads. Schemas that omit the extension receive a continuous document.
- Referenced PNG, JPEG, GIF and WebP files are embedded when the archive contains them and their signatures match the declared media type. Unavailable image sources fall back to their alternative text where supplied.
- A supported raster cover declared by the EPUB 3 manifest or EPUB 2 metadata is returned as `coverImage`, even when the image is outside the reading order. Passing it to `exportEPUB` packages the original image and marks it as the cover. The Conversion Lab carries this field on EPUB-to-EPUB exports.
- Math-enabled schemas import supported presentation MathML as inline or block equations. Supported structures include fractions, roots, scripts, limits, and rectangular matrices. The importer uses a TeX annotation when present or derives editable TeX for supported structures. Unsupported presentation keeps available TeX or readable text with a report.
- With `HTMLAnchorExtension` and the link mark in the supplied schema, links to supported targets in the imported chapters remain clickable. Fountain gives the bookmarks unique IDs, including when the originals use the same ID in different files. Unresolved destinations keep their readable link labels with an import warning. The Conversion Lab enables this schema for EPUB uploads.
- EPUB 3 contents and EPUB 2 NCX `navMap` headings and nested links are retained as portable data when bookmarks are enabled. When both are present, the EPUB 3 navigation document takes precedence. The Conversion Lab shows the hierarchy in the reopened preview. Missing destinations keep their labels in Fountain JSON, with an import warning. Developers can inspect the model using `readEPUBContents(document)`.
- Schemas with `PagesExtension` import explicit page breaks on supported block boundaries. Forced before and after rules can come from inline styles, embedded CSS, or packaged chapter stylesheets using supported selectors. Hidden separator markers remain editable on import and reimport. Reader settings still determine the page numbers. [Kindle reflowable text guidelines](https://kdp.amazon.com/en_US/help/topic/GH4DRT75GWWAGBTU)
- Chapter styles in embedded or packaged stylesheets can supply alignment, font styling, color, paragraph spacing, and indents. Tag, class, and ID selectors can be combined across up to four ancestor and element groups, such as `#opening > .epigraph p`. Selector specificity, source order, inline declarations, and `!important` determine the resulting editable formatting. Pseudo-classes, sibling and attribute selectors, responsive rules, and unsupported layout remain in the original EPUB. External styles and fonts are never fetched.
- When a publisher places a horizontal rule directly inside a heading, import keeps the rule as a separate block in reading order. Text on either side keeps its heading level and formatting. This applies to schemas supporting horizontal rules.
- Top and bottom padding becomes editable inner paragraph spacing. Import reads `padding` with one to four values, `padding-block`, `padding-block-start`, `padding-block-end`, `padding-top` and `padding-bottom` in horizontal writing. Use points, pixels or zero for every value. For example, `padding:6pt 0 9pt` adds 6 pt before and 9 pt after a paragraph. Horizontal padding stays in the original XHTML or stylesheet. Adjacent padded edges add together. Nonzero padding takes precedence over a margin on the same edge in the editable model. A zero padding reset keeps an explicit margin editable.
- For headings and paragraphs, `break-after:avoid` requests that the following block stay with the current one. `break-inside:avoid` requests that the lines stay together. Both settings survive import and export, including the `avoid-page` value and legacy `page-break-*` aliases. The reading app decides where pages actually break.
- Paragraphs and headings import CSS margins in points, pixels, or unitless zero. The importer expands `margin`, `margin-inline`, and `margin-block` alongside individual edges. In horizontal text, an explicit or inherited `dir="rtl"` puts the start indent on the right. Relative units such as `em`, percentages, and `auto` margins are outside this editable subset.
- Paragraphs and headings inherit supported line heights and first-line indents from their chapter containers. Unitless line heights scale with the paragraph font. Absolute values in points or pixels retain their length. A paragraph can reset to the reader's normal line height or zero indent. These settings round-trip through editable Fountain documents and EPUB export.
- Encrypted and fixed-layout books are rejected. The default profile limits compressed input to 8 MiB and accepts up to 1,200 archive files and 1,200 reading-order entries. Selected expanded content, chapter bytes counted in reading order, and placed raster bytes each have a 24 MiB limit. Referencing the same file several times counts each placement toward its reading budget. The lab accepts EPUB files up to 4 MiB and applies each destination's limits when reopening an export.

The exporter writes EPUB 3 metadata and one reflowable reading file for each top-level chapter. The spine follows the current draft order. Both body links and contents links follow their bookmarks across chapter files after a reorder. The export keeps the authored contents hierarchy where destinations resolve, drops unavailable links with a report, and falls back to chapter headings if no authored destinations remain. A continuous draft exports to one reading file. It packages supported embedded PNG, JPEG, GIF and WebP images and retains their captions. External images and audio/video playback fall back to text or captions and appear in the export report. The lab reuses the imported title, language and publication identifier when available. Exports from other formats use the first heading as the title when present and use `und` for unspecified language.

If a subentry moves before its linked parent or lands after another group, the exporter moves that link to a higher level to follow the chapter order. The `epub-contents-reordered` issue records the nesting change. The document model keeps the authored tree.

Export uses native MathML when a semantic expression is available. Pass `resolveMath(latex, display)` to supply that expression for edited TeX. The Conversion Lab supplies its existing bounded formula compiler. Unsupported equations remain visible as TeX and appear in the export report. The reading copy also retains the original TeX for reimport. [EPUB embedded MathML requirements](https://www.w3.org/TR/epub-33/#sec-xhtml-mathml)

Footnotes from `PagesExtension` export as EPUB footnotes with a return link for each reference, including references in another chapter. On reimport with the extension enabled, the generated links stay out of the editable note. [Kindle footnote guidelines](https://kdp.amazon.com/en_US/help/topic/GH4DRT75GWWAGBTU)

The importer recognizes numbered EPUB 3 references to footnote asides or
sections in the same file or another linear reading file. References in
multiple chapters can share one editable note. Fountain preserves the note
in its source chapter and numbers it by first reference. On export, the note
gets a return link for each reference. Custom symbols and ambiguous destinations
use the existing link fallback. [EPUB note and reference semantics](https://www.w3.org/TR/epub-ssv-11/#references).

In Book Studio, choose a marker to edit its note, then use **Back to reference**
to return to the marker you followed. The writing, preview, and export views
number notes in manuscript order. The whole-note removal command is available
for notes contained in one chapter, where one undo action restores the note
and its references.

The export generates filenames and a new reading layout. Imported NCX contents become EPUB 3 links. The original NCX file, supplementary NCX lists, contents styling, landmarks, page lists, stylesheets, and fixed pagination stay with the source file. Fountain JSON retains the editable chapter blocks and authored contents data. The lab's Word and Markdown exports preserve the chapter content in reading order and report the loss of chapter boundaries.

The [browser check](../tests/browser/epub-conversion.spec.ts) opens the source chapter XHTML, imports and edits the EPUB, then downloads and reopens the generated book. It follows a contents link through the archived XHTML in Chromium, Firefox, and WebKit.

[EPUBCheck 5.3.0](https://github.com/w3c/epubcheck/releases/tag/v5.3.0) reported zero errors and warnings for the generated narrative and native MathML books. The math journey also checked the edited numerator and denominator in the standalone XHTML and the exact source on reimport in Chromium, Firefox, and WebKit.
