// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createLabContext, labImages, labSchema, detectLabFormat, exportLab, importLab } from '../examples/react-app/src/conversion-lab';
import { exportEPUB, importEPUB, readEPUBContents } from 'fountainjs-editor/epub';
import { chartAlt, pngChunk, crossChapterNotes, firstChapter, imagePath, legacyContentsPath, legacyNCXSource, makeEPUB, makeInheritedTypographyEPUB, makeLegacyEPUB, makeScopedStyleEPUB, nativeMath, nativeNotes, secondChapter } from './fixtures/epub-fixture';

describe('reflowable EPUB import', () => {
  it('packages repeated artwork once and reports the original rejected sources', () => {
    const bytes = unzipSync(makeEPUB())[imagePath]!;
    const source = 'data:image/png;base64,' + Buffer.from(bytes).toString('base64');
    const mismatch = source.replace('image/png', 'image/jpeg');
    const broken = 'data:image/png;base64,A';
    const image = (src: string, alt: string) => ({ type: 'image_super', attrs: { src, alt } });
    const document = labSchema.nodeFromJSON({ type: 'doc', content: [
      image(source, 'First'), image(source, 'Repeat'), image(mismatch, 'Mismatch'), image(broken, 'Broken'),
      { type: 'paragraph', content: [{ type: 'text', text: 'Literal data:,0' }] },
    ] });
    const omitted: string[] = [];
    const saved = exportEPUB(document, { coverImage: source, onOmittedImage: src => omitted.push(src) });
    const files = unzipSync(saved.bytes);
    const html = strFromU8(files['EPUB/book.xhtml']!);
    expect(html).toContain('Literal data:,0');
    expect(html).not.toContain('src="data:');
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(omitted).toEqual(expect.arrayContaining([mismatch, broken]));
    expect(Object.keys(files).filter(path => path.endsWith('.png')).map(path => files[path])).toEqual([bytes]);
    expect(strFromU8(files['EPUB/package.opf']!)).toContain('cover-image');
    expect(labImages(importEPUB(saved.bytes, labSchema).document)).toHaveLength(2);
  });

  it('retains page progression independently of chapter text direction', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const source = importEPUB(makeEPUB(), schema);
    expect(source.metadata.pageProgression).toBeUndefined();
    for (const pageProgression of ['rtl', 'ltr', 'default'] as const) {
      const saved = exportEPUB(source.document, { ...source.metadata, pageProgression });
      const opened = importEPUB(saved.bytes, schema);
      expect(opened.metadata.pageProgression).toBe(pageProgression);
      expect(opened.document.child(0).attrs.direction).toBe(source.document.child(0).attrs.direction);
      const rebuilt = exportEPUB(opened.document, opened.metadata);
      expect(strFromU8(unzipSync(rebuilt.bytes)['EPUB/package.opf']!)).toContain(`<spine page-progression-direction="${pageProgression}">`);
    }
    const unsafe = exportEPUB(source.document, { pageProgression: 'rtl" extra="x' as 'rtl' });
    expect(strFromU8(unzipSync(unsafe.bytes)['EPUB/package.opf']!)).toContain('<spine>');
  });

  it('does not send readers to the first of several identical bookmarks', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const link = (href: string) => schema.text('Read ' + href, [schema.mark('link', { href })]);
    const target = (id: string) => schema.node('paragraph', {}, [schema.node('html_anchor', { id }), schema.text(id)]);
    const doc = schema.node('doc', {}, [
      schema.node('epub_chapter', { title: 'First' }, [schema.node('paragraph', {}, [link('#shared'), link('#unique')]), target('shared')]),
      schema.node('epub_chapter', { title: 'Second' }, [target('unique'), target('shared'), target('shared')]),
    ]);
    const omitted: string[] = [];
    const result = exportEPUB(doc, { onUnresolvedLink: href => omitted.push(href) });
    const xml = strFromU8(unzipSync(result.bytes)['EPUB/chapter-1.xhtml']);
    expect(xml).toContain('Read #shared');
    expect(xml).not.toContain('href="#shared"');
    expect(xml).toContain('href="chapter-2.xhtml#unique"');
    expect(omitted).toEqual(['#shared']);
  });

  it('reads legacy EPUB credit attributes by namespace without treating a contributor as an author', async () => {
    const { readCredits } = await import('../examples/react-app/src/book-studio/epub-credits');
    const bytes = makeEPUB({ layout: '<dc:creator xmlns:p="http://www.idpf.org/2007/opf" p:role="aut" p:file-as="Lee, A.">A. Lee</dc:creator>' +
      '<dc:contributor xmlns:p="http://www.idpf.org/2007/opf" p:role="ill">Pat</dc:contributor>' });
    const credits = readCredits(bytes, []);
    expect(credits.creators).toEqual([{ name: 'A. Lee', details: [
      { property: 'role', value: 'aut', scheme: 'marc:relators' }, { property: 'file-as', value: 'Lee, A.' },
    ] }]);
    expect(credits.contributors).toEqual([{ name: 'Pat', details: [{ property: 'role', value: 'ill', scheme: 'marc:relators' }] }]);
  });

  it('reports all publisher and rights statements in package order', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const { metadata } = importEPUB(makeEPUB({ layout: '<dc:publisher>P &amp; Co</dc:publisher>' +
      '<dc:rights>Text</dc:rights><dc:publisher>Second</dc:publisher><dc:rights>Art</dc:rights>' }), schema);
    expect(metadata.publishers).toEqual(['P & Co', 'Second']);
    expect(metadata.rights).toEqual(['Text', 'Art']);
    expect(Object.isFrozen(metadata.publishers)).toBe(true);
    expect(Object.isFrozen(metadata.rights)).toBe(true);
  });

  it('keeps ordered EPUB creator names alongside the primary creator', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const { metadata } = importEPUB(makeEPUB({ layout: '<dc:creator>Lin, A.</dc:creator>' +
      '<dc:contributor>Layout team</dc:contributor><dc:creator>J &amp; K</dc:creator><dc:creator>李</dc:creator>' }), schema);
    expect(metadata.creator).toBe('Lin, A.');
    expect(metadata.creators).toEqual(['Lin, A.', 'J & K', '李']);
    expect(Object.isFrozen(metadata.creators)).toBe(true);
  });

  it('reports NUL in the affected chapter instead of silently joining adjacent text', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const chapter = (title: string, text: string) => schema.node('epub_chapter', { title }, [
      schema.node('paragraph', {}, [schema.text(text)]),
    ]);
    const doc = schema.node('doc', {}, [chapter('First', 'Real \ufffd'), chapter('Second', 'A\0B\u0001C\0\ud83c\udf31')]);
    const { bytes, issues } = exportEPUB(doc);
    expect(issues.filter(issue => issue.code === 'epub-xml-character-replaced').map(issue => issue.chapterIndexes)).toEqual([[1]]);
    expect(strFromU8(unzipSync(bytes)['EPUB/chapter-2.xhtml']!)).toContain('A\ufffdB\ufffdC\ufffd\ud83c\udf31');
    expect(importEPUB(bytes, schema).document.child(1).textContent).toContain('A\ufffdB\ufffdC\ufffd\ud83c\udf31');
    expect(doc.child(1).textContent).toContain('A\0B');
  });

  it('keeps reader defaults out of list paragraph layout while respecting added publisher styles', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const source = importEPUB(makeEPUB({ extraMarkup: '<ul><li><p>Sample row</p></li></ul>' }), schema);
    const { bytes } = exportEPUB(source.document, source.metadata);
    const row = (data: Uint8Array) => importEPUB(data, schema).document.child(0).content
      .find(node => node.type.name === 'bullet_list' && node.textContent === 'Sample row')!.child(0).child(0);
    expect(row(bytes).attrs.layout).toBeUndefined();
    const { mimetype, ...files } = unzipSync(bytes);
    const css = strFromU8(files['EPUB/book.css']!);
    expect(css).toContain('line-height:1.55');
    files['EPUB/book.css'] = strToU8(css + '\nli p{line-height:1.75}');
    expect(row(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files })).attrs.layout)
      .toMatchObject({ lineHeight: 1.75 });
  });

  it('opens external EPUB notes as editable chapter footnotes and preserves unsupported linked symbols', () => {
    const { schema } = createLabContext({ epubNavigation: true, preserveHTMLStructure: true });
    const source = makeEPUB({ extraMarkup: nativeNotes + '<p><a epub:type="noteref" role="doc-noteref" href="method.xhtml#additional">9</a></p>', extraMethodMarkup:
      '<p><sup data-fountain-footnote-reference="epub-note-1-1">1</sup></p>'
      + '<aside data-fountain-footnote-definition="epub-note-1-1"><p>Keep this existing portable ID.</p></aside>'
      + '<aside epub:type="footnote" role="doc-footnote" id="additional"><p>Note in another chapter.</p></aside>' });
    const imported = importEPUB(source, schema);
    const first = imported.document.child(0);
    const referenceIds: string[] = [];
    const retainedLinks: string[] = [];
    first.descendants(node => {
      if (node.type.name === 'footnote_reference') referenceIds.push(String(node.attrs.id));
      if (node.marks.some(mark => mark.type.name === 'link')) retainedLinks.push(node.textContent);
    });
    expect(referenceIds).toEqual(['epub-note-1-2', 'epub-note-1-2', 'epub-note-2-1']);
    const definition = first.content.find(node => node.type.name === 'footnote_definition');
    expect(definition?.textContent.trim()).toBe('The sensor was calibrated on Monday.');
    expect(retainedLinks).toContain('Calibration details');
    expect(retainedLinks).toContain('†');
    expect(retainedLinks).not.toContain('9');
    expect(first.textContent).toContain('Manual annotation.');
    expect(imported.document.child(1).content.filter(node => node.type.name === 'footnote_definition').map(node => node.attrs.id))
      .toEqual(['epub-note-1-1', 'epub-note-2-1']);
    expect(imported.issues).toContainEqual(expect.objectContaining({
      code: 'epub-footnotes-numbered-by-reference', sourcePart: firstChapter,
    }));
    const exported = exportEPUB(imported.document, imported.metadata);
    const chapter = strFromU8(unzipSync(exported.bytes)['EPUB/chapter-1.xhtml']!);
    expect((chapter.match(/epub:type="noteref"/gu) ?? [])).toHaveLength(3);
    expect((chapter.match(/role="doc-backlink"/gu) ?? [])).toHaveLength(2);
    expect(chapter).toContain('The sensor was calibrated on Monday.');
  });

  it('matches numbered notes and return links across chapter paths while retaining authored links', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const source = importEPUB(makeEPUB({
      ...crossChapterNotes,
      extraMethodMarkup: '<p>Method check <a role="doc-noteref" href="#cross-note">[9]</a></p>'
        + crossChapterNotes.extraMethodMarkup,
    }), schema);
    const notes = source.document.child(1).content.filter(node => node.type.name === 'footnote_definition');
    expect(notes).toHaveLength(1);
    expect(notes[0].content.map(node => node.textContent)).toEqual([
      'The reference gauge was checked before recording.', 'See the original reading for context.',
    ]);
    const references: string[] = [];
    source.document.descendants(node => {
      if (node.type.name === 'footnote_reference') references.push(String(node.attrs.id));
    });
    expect(references).toEqual([notes[0].attrs.id, notes[0].attrs.id, notes[0].attrs.id]);
    const files = unzipSync(exportEPUB(source.document, source.metadata).bytes);
    const first = strFromU8(files['EPUB/chapter-1.xhtml']!);
    const second = strFromU8(files['EPUB/chapter-2.xhtml']!);
    expect((first.match(/epub:type="noteref"/gu) ?? [])).toHaveLength(2);
    expect(first).toContain(`href="chapter-2.xhtml#fountain-footnote-${notes[0].attrs.id}"`);
    expect([...second.matchAll(/role="doc-backlink" href="([^"]+)"/gu)].map(match => match[1])).toEqual([
      'chapter-1.xhtml#footnote-reference-1', 'chapter-1.xhtml#footnote-reference-2', '#footnote-reference-3',
    ]);
    expect(second).toContain('original reading');
  });

  it('keeps ambiguous cross-chapter note targets out of the editable footnote model', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const imported = importEPUB(makeEPUB({
      ...crossChapterNotes,
      extraMethodMarkup: crossChapterNotes.extraMethodMarkup
        + '<aside role="doc-footnote" id="cross-note"><p>A distinct second note.</p></aside>',
    }), schema);
    const first = imported.document.child(0);
    const second = imported.document.child(1);
    expect(first.content.some(node => node.textContent.includes('[9]'))).toBe(true);
    expect(second.textContent).toContain('A distinct second note.');
    imported.document.descendants(node => expect(node.type.name).not.toMatch(/^footnote_/u));
  });

  it('groups repeated EPUB omissions by reading file and leaves book-wide issues unscoped', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const broken = schema.node('paragraph', {}, [schema.text('Missing', [schema.mark('link', { href: '#absent' })])]);
    const chapter = (title: string, content: typeof broken[]) => schema.node('epub_chapter', { title }, content);
    const omitted: [string, number][] = [];
    const { issues } = exportEPUB(schema.node('doc', {}, [
      chapter('First', [broken, broken]), chapter('Middle', [schema.node('paragraph')]), chapter('Last', [broken]),
    ]), { onUnresolvedLink: (href, index) => omitted.push([href, index]) });
    expect(omitted).toEqual([['#absent', 0], ['#absent', 0], ['#absent', 2]]);
    const links = issues.filter(issue => issue.code === 'epub-link-omitted');
    expect(links).toHaveLength(1);
    expect(links[0].chapterIndexes).toEqual([0, 2]);
    expect(Object.isFrozen(links[0].chapterIndexes)).toBe(true);
    expect(issues.find(issue => issue.code === 'epub-reflowable-export')?.chapterIndexes).toBeUndefined();
  });

  it('writes semantic footnote jumps and one return link per reference without retaining export-only paragraphs', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const ref = () => schema.node('footnote_reference', { id: 'station' });
    const chapter = (title: string, content: ReturnType<typeof schema.node>[]) => schema.node('epub_chapter', { title }, content);
    const source = schema.node('doc', {}, [
      chapter('Field observations', [
        schema.node('paragraph', {}, [schema.node('html_anchor', { id: 'footnote-reference-1' }), schema.text('First reading.'), ref()]),
      ]),
      chapter('Calibration', [
        schema.node('paragraph', {}, [schema.text('Second reading.'), ref()]),
        schema.node('footnote_definition', { id: 'station' }, [
          schema.node('paragraph', {}, [schema.text('The sensor is calibrated.')]),
        ]),
      ]),
    ]);
    const { bytes } = exportEPUB(source);
    const files = unzipSync(bytes);
    const first = strFromU8(files['EPUB/chapter-1.xhtml']!);
    const second = strFromU8(files['EPUB/chapter-2.xhtml']!);
    expect(first).toContain('xmlns:epub="http://www.idpf.org/2007/ops"');
    expect(first).toMatch(/<a id="footnote-reference-2"[^>]*href="chapter-2\.xhtml#fountain-footnote-station" epub:type="noteref"/u);
    expect(second).toMatch(/<a id="footnote-reference-3"[^>]*href="#fountain-footnote-station" epub:type="noteref"/u);
    expect(second).toMatch(/<aside id="fountain-footnote-station"[^>]*epub:type="footnote"/u);
    expect(second).toContain('role="doc-backlink" href="chapter-1.xhtml#footnote-reference-2"');
    expect(second).toContain('role="doc-backlink" href="#footnote-reference-3"');
    const reopened = importEPUB(bytes, schema);
    const nodes = (type: string, value: (node: typeof source) => unknown) => {
      const values: unknown[] = [];
      reopened.document.descendants(node => { if (node.type.name === type) values.push(value(node)); });
      return values;
    };
    expect(nodes('footnote_reference', node => node.attrs.id)).toEqual(['station', 'station']);
    expect(nodes('footnote_definition', node => node.textContent)).toEqual(['The sensor is calibrated.']);
    expect(nodes('html_anchor', node => node.attrs.id)).toEqual(['epub-bookmark-1', 'footnote-reference-1', 'epub-bookmark-2']);
    expect(reopened.issues.some(issue => issue.code === 'epub-content-role-omitted')).toBe(false);
  });

  it('upgrades the nested NCX contents of a legacy book to working EPUB 3 links', () => {
    const context = createLabContext({ epubNavigation: true });
    const original = importEPUB(makeLegacyEPUB(), context.schema);
    const contents = readEPUBContents(original.document)!;
    expect(contents.entries).toEqual([
      { label: 'Field observations', target: expect.stringMatching(/^epub-bookmark-/u), children: [
        { label: 'Readings & trend', target: expect.stringMatching(/^epub-bookmark-/u), children: [] },
      ] },
      { label: 'Field procedure', target: expect.stringMatching(/^epub-bookmark-/u), children: [] },
    ]);
    expect(original.issues.map(issue => issue.code)).not.toContain('epub-contents-omitted');
    const exported = exportEPUB(original.document, original.metadata);
    const files = unzipSync(exported.bytes);
    const nav = strFromU8(files['EPUB/nav.xhtml']!);
    expect(nav).toContain('Readings &amp; trend');
    expect(nav).toContain(`chapter-2.xhtml#${contents.entries[1].target}`);
    expect(strFromU8(files['EPUB/chapter-2.xhtml']!)).toContain(`id="${contents.entries[1].target}"`);
    expect(readEPUBContents(importEPUB(exported.bytes, context.schema).document)).toEqual(contents);
  });

  it('prefers the modern navigation document when the package also includes an NCX', () => {
    const context = createLabContext({ epubNavigation: true });
    const result = importEPUB(makeLegacyEPUB({ modern: true, ncx: '<invalid' }), context.schema);
    expect(readEPUBContents(result.document)?.entries.map(entry => entry.label)).toEqual(['Observations', 'Sampling method']);
    expect(result.issues.map(issue => issue.code)).not.toContain('epub-contents-omitted');
  });

  it('reports unresolved destinations and ignores unsupported declarations without losing chapters', () => {
    const context = createLabContext({ epubNavigation: true });
    const missing = importEPUB(makeLegacyEPUB({ ncx: legacyNCXSource.replace('#pr%6Fcedure', '#missing') }), context.schema);
    expect(readEPUBContents(missing.document)?.entries[1]).toEqual({ label: 'Field procedure', children: [] });
    expect(missing.issues).toContainEqual(expect.objectContaining({ code: 'epub-contents-target-omitted', sourcePart: legacyContentsPath }));
    const unsupported = importEPUB(makeLegacyEPUB({ ncx: legacyNCXSource.replace('www.daisy.org', 'example.invalid') }), context.schema);
    expect(readEPUBContents(unsupported.document)).toBeUndefined();
    expect(unsupported.issues).toContainEqual(expect.objectContaining({ code: 'epub-contents-omitted', sourcePart: legacyContentsPath }));
    expect(unsupported.chapters).toEqual([firstChapter, secondChapter]);
  });

  it('fits a heavily formatted manuscript in one reading file without losing paragraph or run formatting', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const layout = { unit: 'pt', spacingBefore: 12, spacingAfter: 12, indentStart: 0, indentEnd: 0,
      lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto' };
    const font = schema.mark('font_family', { family: 'Arial' });
    const size = schema.mark('font_size', { size: '11pt' });
    const text = (value: string, color: string) => schema.text(value, [font, size, schema.mark('text_color', { color })]);
    const paragraphs = Array.from({ length: 1800 }, (_, index) => schema.node('paragraph', { layout }, [
      text('Record ' + index + ' ', '#000000'), text(' important ', '#ff0000'), text(' note.', '#000000'),
    ]));
    paragraphs.push(schema.node('paragraph', { layout: { ...layout, spacingGroup: 'field', contextualSpacing: true } }, [schema.text('Final note')]));
    const chapter = schema.node('epub_chapter', { title: 'Field journal' }, paragraphs);
    const output = exportEPUB(schema.node('doc', {}, [chapter]));
    const files = unzipSync(output.bytes);
    expect(files['EPUB/book.xhtml']!.length).toBeLessThan(1024 * 1024);
    const reopened = importEPUB(output.bytes, schema).document;
    expect(reopened.childCount).toBe(1);
    expect(reopened.child(0).childCount).toBe(paragraphs.length);
    for (const index of [0, 900, 1799, 1800]) {
      const block = reopened.child(0).child(index);
      expect(block.attrs.layout).toEqual(paragraphs[index].attrs.layout);
      const runs = block.toJSON().content!;
      if (!index) expect(runs[0]).toEqual({ type: 'html_anchor', attrs: { id: 'epub-bookmark-1' } });
      expect(runs.slice(index ? 0 : 1)).toEqual(paragraphs[index].toJSON().content);
    }
  });

  it('keeps publisher headings with their text and preserves unsplit paragraphs on re-export', () => {
    const files = unzipSync(makeEPUB({ extraMarkup:
      '<h2 class="lead">Field journal</h2><p style="break-inside:avoid-page">Short verse</p>'
      + '<p class="lead" style="break-after:auto;break-inside:avoid-column">Free flow</p>' }));
    files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
      '<style>.lead{page-break-after:avoid}</style></head>'));
    const imported = importEPUB(zipSync(files, { level: 0 }), labSchema);
    const check = (doc: typeof imported.document) => {
      const layouts = new Map();
      doc.descendants(node => {
        if (node.type.name === 'heading' || node.type.name === 'paragraph') layouts.set(node.textContent, node.attrs.layout);
      });
      expect(layouts.get('Field journal')).toMatchObject({ keepWithNext: true });
      expect(layouts.get('Short verse')).toMatchObject({ keepLinesTogether: true });
      expect(layouts.get('Free flow')?.keepWithNext).toBeUndefined();
      expect(layouts.get('Free flow')?.keepLinesTogether).toBeUndefined();
    };
    check(imported.document);
    const output = exportEPUB(imported.document, imported.metadata);
    const chapter = strFromU8(unzipSync(output.bytes)['EPUB/book.xhtml']!);
    expect(chapter).toContain('page-break-after:avoid');
    expect(chapter).toContain('page-break-inside:avoid');
    check(importEPUB(output.bytes, labSchema).document);
  });

  it('resolves vertical padding shorthand, resets and logical edges in cascade order', () => {
    const files = unzipSync(makeEPUB({ extraMarkup:
      '<p class="verse">One</p><p class="verse" style="padding:2pt 4pt 6pt 8pt">Two</p>'
      + '<p class="verse" style="padding-block:12px 4pt;padding-block-end:5pt!important">Three</p>'
      + '<p style="margin:8pt;padding:0">Four</p><p style="padding:4pt 0 6pt;padding:-1pt">Five</p>' }));
    files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
      '<style>.verse{padding:6pt 0;padding-bottom:8pt!important}</style></head>'));
    const { document } = importEPUB(zipSync(files, { level: 0 }), labSchema);
    const layouts: unknown[] = [];
    document.descendants(node => {
      if (node.type.name === 'paragraph' && /^(One|Two|Three|Four|Five)$/.test(node.textContent)) layouts.push(node.attrs.layout);
    });
    expect(layouts).toMatchObject([
      { spacingBefore: 6, spacingAfter: 8, innerSpacing: 'both' },
      { spacingBefore: 2, spacingAfter: 8, innerSpacing: 'both' },
      { spacingBefore: 9, spacingAfter: 5, innerSpacing: 'both' },
      { spacingBefore: 8, spacingAfter: 8 },
      { spacingBefore: 4, spacingAfter: 6, innerSpacing: 'both' },
    ]);
    expect(layouts[3]).not.toHaveProperty('innerSpacing');
  });

  it('imports publisher margins in cascade order across physical and logical declarations', () => {
    const files = unzipSync(makeEPUB({ extraMarkup:
      '<p class="verse" style="margin-left:1pt;margin-inline-start:16px">Verse</p>'
      + '<div dir="rtl"><p class="verse" style="margin-inline-start:1pt;margin-right:9pt">Translated</p></div>'
      + '<p style="margin:3pt 6pt 9pt 12pt;margin-block:6pt 8pt;margin-inline:5pt">Credit</p>' }));
    files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
      '<style>.verse{margin:2pt 4pt 6pt;margin-inline-end:7pt!important;margin-block-start:8px}</style></head>'));
    const { document } = importEPUB(zipSync(files, { level: 0 }), labSchema);
    const layouts: unknown[] = [];
    document.descendants(node => {
      if (node.type.name === 'paragraph' && /^(Verse|Translated|Credit)$/.test(node.textContent)) layouts.push(node.attrs.layout);
    });
    expect(layouts).toMatchObject([
      { spacingBefore: 6, spacingAfter: 6, indentStart: 12, indentEnd: 7 },
      { spacingBefore: 6, spacingAfter: 6, indentStart: 9, indentEnd: 7 },
      { spacingBefore: 6, spacingAfter: 8, indentStart: 5, indentEnd: 5 },
    ]);
  });

  it('projects scoped quote styles with the original cascade and without styling other passages', () => {
    const { document } = importEPUB(makeScopedStyleEPUB(), labSchema);
    const styles: unknown[] = [];
    document.descendants(node => {
      if (node.type.name !== 'paragraph' || !/^(?:The river leaves|The record belongs|Here the field|Ordinary text)/u.test(node.textContent)) return;
      styles.push([node.attrs.align, (node.attrs.layout as { indentStart?: number } | undefined)?.indentStart,
        node.child(0).marks.some(mark => mark.type.name === 'em')]);
    });
    expect(styles).toEqual([
      ['center', 24, true],
      ['center', 0, true],
      ['justify', undefined, false],
      ['left', undefined, false],
    ]);
  });

  it('preserves spacing inherited from EPUB chapter wrappers and respects paragraph resets', () => {
    const context = createLabContext({ epubNavigation: true });
    const original = importEPUB(makeInheritedTypographyEPUB(), context.schema);
    const selected = (document: typeof original.document) => {
      const layouts: unknown[] = [];
      document.descendants(node => {
        if (node.type.name === 'paragraph' && /^(?:The river leaves|The record belongs|Only this line|Here the field)/u.test(node.textContent)) {
          layouts.push(node.attrs.layout);
          expect(node.child(0).marks.some(mark => mark.type.name === 'line_height')).toBe(false);
        }
      });
      return layouts;
    };
    expect(selected(original.document)).toEqual([
      { unit: 'pt', firstLineIndent: 15, lineHeight: 1.25, lineHeightUnit: 'multiple', lineHeightRule: 'auto' },
      { unit: 'pt', firstLineIndent: 15, lineHeight: 1.25, lineHeightUnit: 'multiple', lineHeightRule: 'auto' },
      { unit: 'pt', firstLineIndent: 0, lineHeightRule: 'normal' },
      { unit: 'pt', firstLineIndent: 15, lineHeight: 22, lineHeightUnit: 'pt', lineHeightRule: 'exact' },
    ]);
    const reopened = importEPUB(exportEPUB(original.document, original.metadata).bytes, context.schema);
    expect(selected(reopened.document)).toEqual(selected(original.document));
  });

  it('preserves the rules inside publisher headings when rebuilding a chapter', () => {
    const file = makeEPUB({ extraMarkup: '<h2><span>First section<br/></span>\n<hr/>\n</h2>'
      + '<h3><span>Final log</span><hr/></h3><p>Last entry.</p>' });
    const { schema } = createLabContext({ epubNavigation: true });
    const first = importEPUB(file, schema).document;
    const expected = ['heading', 'horizontal_rule', 'heading', 'horizontal_rule', 'paragraph'];
    expect(first.child(0).content.slice(-5).map(node => node.type.name)).toEqual(expected);
    const second = importEPUB(exportEPUB(first).bytes, schema).document;
    expect(second.child(0).content.slice(-5).map(node => node.type.name)).toEqual(expected);
  });

  it('retains explicit page boundaries alongside visible thematic rules on import and export', () => {
    const file = makeEPUB({ extraMarkup: `<p>Before the break.</p>
      <hr style="page-break-before:always;display:none;" />
      <p>After the break.</p>
      <hr />
      <h2 style="break-before:page">Next part</h2>
      <p style="page-break-after: always">End of the page.</p>
      <p style="break-before:auto!important;page-break-before:always">No forced break here.</p>` });
    const context = createLabContext({ epubNavigation: true });
    const original = importEPUB(file, context.schema);
    const tail = original.document.child(0).content.slice(-9);
    expect(tail.map(node => node.type.name)).toEqual([
      'paragraph', 'page_break', 'paragraph', 'horizontal_rule',
      'page_break', 'heading', 'paragraph', 'page_break', 'paragraph',
    ]);
    const output = exportEPUB(original.document, original.metadata);
    const chapter = strFromU8(unzipSync(output.bytes)['EPUB/chapter-1.xhtml']!);
    expect(chapter.match(/data-fountain-page-break="true"/g)).toHaveLength(3);
    expect(chapter).toContain('page-break-after:always;break-after:page');
    expect(importEPUB(output.bytes, context.schema).document.child(0).content.slice(-9).map(node => node.type.name))
      .toEqual(tail.map(node => node.type.name));
  });

  it('retains packaged and embedded CSS page breaks with the supported cascade', () => {
    const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: `
      <p>Opening notes</p>
      <hr class="page-marker"/>
      <p>Notes continue</p>
      <h2 class="start" style="break-before:auto">Introduction</h2>
      <p class="start" style="break-before:auto !important">There is no second break.</p>
      <p class="end">Last passage on the page</p>
      <p>Next page</p>
      <hr class="page-marker" style="display:block; break-before:auto"/>
      <p class="print-only">Print-only rule</p>` }));
    const packagePath = 'OEBPS/book.opf';
    files[packagePath] = strToU8(strFromU8(files[packagePath]!).replace('<manifest>',
      '<manifest><item id="chapter-layout" media-type="text/css" href="pages.css"/>'));
    files['OEBPS/pages.css'] = strToU8(`
      hr.page-marker { display:none; page-break-before:always }
      .start { page-break-before:always !important }
      .end { break-after:auto }
      @media print { .print-only { break-before:page } }`);
    files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>', `
      <link rel="stylesheet" href="../pages.css"/>
      <style>
        h2.start { break-before:page !important }
        .end { page-break-after: /* New page */ always }
      </style></head>`));
    const context = createLabContext({ epubNavigation: true });
    const result = importEPUB(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }), context.schema);
    const tail = (book: typeof result.document) => book.child(0).content.slice(-11).map(node => node.textContent.trim() || node.type.name);
    expect(tail(result.document)).toEqual([
      'Opening notes', 'page_break', 'Notes continue', 'page_break', 'Introduction', 'There is no second break.',
      'Last passage on the page', 'page_break', 'Next page', 'horizontal_rule', 'Print-only rule',
    ]);
    const output = exportEPUB(result.document, result.metadata);
    expect(tail(importEPUB(output.bytes, context.schema).document)).toEqual(tail(result.document));
  });

  it('resolves legacy covers against their package and reports a missing image without losing chapters', () => {
    const legacy = makeEPUB({ layout: '<meta name="cover" content="chart"/>' });
    const { mimetype, ...files } = unzipSync(legacy);
    expect(importEPUB(legacy, labSchema).coverImage).toBe('data:image/png;base64,' + Buffer.from(files[imagePath]!).toString('base64'));
    delete files[imagePath];
    const result = importEPUB(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }), labSchema);
    expect(result.coverImage).toBeUndefined();
    expect(result.issues.map(i => i.code)).toContain('epub-cover-omitted');
    expect(result.chapters).toEqual([firstChapter, secondChapter]);
  });
  it('preserves a cover outside the reading order through the Conversion Lab', () => {
    const { mimetype, ...files } = unzipSync(makeEPUB({ layout: '<meta name="cover" content="chart"/>' }));
    files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace(/<figure>[\s\S]*?<\/figure>/u, ''));
    const archive = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
    const context = createLabContext({ epubNavigation: true });
    const imported = importLab(archive, 'epub', context);
    expect(labImages(imported.document)).toHaveLength(0);
    const exported = exportLab(imported.document, 'epub', undefined, context, { epubMetadata: imported.epubMetadata });
    const reopened = importEPUB(exported.bytes, labSchema);
    expect(reopened.coverImage).toBe('data:image/png;base64,' + Buffer.from(files[imagePath]!).toString('base64'));
    expect(labImages(reopened.document)).toHaveLength(0);
    expect(reopened.chapters).toHaveLength(2);
  });
  it('counts repeated image placements against the selected profile', () => {
    const small = unzipSync(makeEPUB())[imagePath]!;
    // A valid, compressible private ancillary chunk keeps the ZIP small.
    const firstImage = Buffer.concat([small.subarray(0, -12), pngChunk('foUn', new Uint8Array(3 * 1024 * 1024)), small.subarray(-12)]);
    const book = (copies: number) => makeEPUB({ firstImage,
      extraMarkup: '<figure><img src="../Images/discharge%20chart.png" alt="Detail"/></figure>'.repeat(copies) });
    const source = book(8);
    const options = { profile: 'illustrated' } as const;
    expect(() => importEPUB(source, labSchema)).toThrow(/24 MiB placed-image limit/);
    const opened = importEPUB(source, labSchema, options);
    expect(labImages(opened.document)).toHaveLength(9);
    expect(() => exportEPUB(opened.document)).toThrow(/export size limit/);
    const saved = exportEPUB(opened.document, options);
    expect(labImages(importEPUB(saved.bytes, labSchema, options).document)).toHaveLength(9);
    expect(() => importEPUB(book(27), labSchema, options)).toThrow(/80 MiB placed-image limit/);
  });

  it('keeps long illustrated chapters intact only when explicitly requested', () => {
    const { schema } = createLabContext({ epubNavigation: true });
    const options = { profile: 'illustrated' } as const;
    const body = 'a'.repeat(550_000);
    const source = makeEPUB({ extraMarkup: '<p>' + body + '</p><p>' + body + '</p>' });
    expect(() => importEPUB(source, schema)).toThrow(/expanded-content limit/);
    const book = importEPUB(source, schema, options);
    expect(() => exportEPUB(book.document)).toThrow(/1 MiB per-part limit/);
    const saved = exportEPUB(book.document, options);
    const reopened = importEPUB(saved.bytes, schema, options);
    expect(reopened.chapters).toHaveLength(2);
    expect(reopened.document.textContent === book.document.textContent).toBe(true);
  });

  it('bounds repeated chapter placements by their total reading size', () => {
    const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: '<p>' + 'a'.repeat(250_000) + '</p>' }));
    const opf = strFromU8(files['OEBPS/book.opf']!);
    files['OEBPS/book.opf'] = strToU8(opf.replace('<itemref idref="observations"/>', '<itemref idref="observations"/>'.repeat(110)));
    const archive = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
    expect(() => importEPUB(archive, labSchema)).toThrow(/expanded reading-order limit/);
    expect(() => importEPUB(archive, labSchema, { profile: 'illustrated' })).toThrow(/expanded reading-order limit/);
  });
  it('reads a complete book in spine order in pure Node and preserves packaged image bytes', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const input = makeEPUB();
    const result = importEPUB(input, labSchema);
    expect(result.metadata).toEqual({ title: 'Creek discharge field report', language: 'en', identifier: 'urn:uuid:287bd87d-bee3-4d7f-9766-f91728d73cca' });
    expect(result.packagePath).toBe('OEBPS/book.opf');
    expect(result.chapters).toEqual([firstChapter, secondChapter]);
    expect(result.document.child(0).textContent).toBe('Creek discharge observations');
    expect(result.document.textContent.indexOf('Creek discharge observations'))
      .toBeLessThan(result.document.textContent.indexOf('Sampling method'));
    expect(result.document.textContent).toContain('Read the sampling method or see the USGS reference.');
    const [image] = labImages(result.document);
    expect(image?.alt).toBe(chartAlt);
    expect(Buffer.from(image!.source.split(',')[1]!, 'base64')).toEqual(Buffer.from(unzipSync(input)[imagePath]!));
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'epub-package-link-omitted', sourcePart: firstChapter }));
    expect(detectLabFormat('field-report.EPUB')).toBe('epub');
    const html = exportLab(result.document, 'html').bytes;
    const reopened = importLab(html, 'html').document;
    expect(reopened.textContent).toBe(result.document.textContent);
    expect(labImages(reopened)).toEqual([image]);
    expect(new TextDecoder().decode(html)).toContain('href="https://www.usgs.gov/"');
    expect(new TextDecoder().decode(html)).not.toContain('method.xhtml');
  });

  it('keeps alternate text and reports missing, remote and mismatched resources without executing them', () => {
    const result = importEPUB(makeEPUB({
      firstImage: new TextEncoder().encode('<svg/>'),
      extraMarkup: '<p><img src="https://example.invalid/image.png" alt="Remote image description"/>'
        + '<img src="../Images/missing.png" alt="Missing image description"/></p>'
        + '<p>Formula: <math xmlns="http://www.w3.org/1998/Math/MathML"><mphantom><mi>v</mi></mphantom><mo>=</mo><mn>4</mn></math></p>'
        + '<pre>Raw   spacing\n  remains.</pre>'
        + '<script>alert(document.domain)</script><p onclick="alert(1)">Text stays.</p>',
    }), labSchema);
    expect(labImages(result.document)).toEqual([]);
    expect(result.document.textContent).toContain(chartAlt);
    expect(result.document.textContent).toContain('Remote image description');
    expect(result.document.textContent).toContain('Missing image description');
    expect(result.document.textContent).toContain('Text stays.');
    expect(result.document.textContent).toContain('Formula: v = 4');
    expect(result.document.textContent).toContain('Raw   spacing\n  remains.');
    expect(result.document.textContent).not.toContain('alert');
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining([
      'epub-image-omitted', 'epub-resource-omitted', 'epub-event-handler-omitted', 'epub-math-omitted',
    ]));
  });

  it('rejects bad containers, unsafe paths, encrypted resources and fixed layouts', () => {
    expect(() => importEPUB(makeEPUB({ mime: 'application/zip' }), labSchema)).toThrow(/mimetype/);
    expect(() => importEPUB(makeEPUB({ encrypted: true }), labSchema)).toThrow(/Encrypted/);
    expect(() => importEPUB(makeEPUB({ layout: '<meta property="rendition:layout"> pre-paginated </meta>' }), labSchema)).toThrow(/Fixed-layout/);
    const { mimetype, ...parts } = unzipSync(makeEPUB());
    const invalid = zipSync({ mimetype: [mimetype!, { level: 0 }], ...parts, '../outside.txt': new Uint8Array([65]) });
    expect(() => importEPUB(invalid, labSchema)).toThrow(/unsafe or duplicate archive path/);
    expect(() => importEPUB(new Uint8Array(8_388_609), labSchema)).toThrow(/8 MiB archive limit/);
  });
});

describe('reflowable EPUB export', () => {
  it('imports native MathML and keeps inline, block, and exact annotated TeX through EPUB and back', () => {
    const annotatedSource = String.raw` \frac{z}{8} `;
    const annotated = `<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mfrac><mi>z</mi><mn>8</mn></mfrac><annotation encoding="application/x-tex">${annotatedSource}</annotation></semantics></math>`;
    const imported = importEPUB(makeEPUB({ extraMarkup: nativeMath + `<p>Threshold ${annotated} is fixed.</p>` }), labSchema);
    const formulas = (doc: typeof imported.document) => {
      const result: { kind: string; latex: unknown; label: unknown; expression: unknown }[] = [];
      doc.descendants(node => {
        if (node.type.name === 'math_block' || node.type.name === 'inline_math') result.push({ kind: node.type.name,
          latex: node.attrs.latex, label: node.attrs.ariaLabel, expression: node.attrs.expression });
      });
      return result;
    };
    expect(formulas(imported.document)).toMatchObject([
      { kind: 'inline_math', latex: String.raw`\sqrt{n}`, expression: { type: 'radical' } },
      { kind: 'math_block', latex: String.raw`\frac{{d}^{2}}{2}`, label: 'Normalized depth formula',
        expression: { type: 'fraction', numerator: { type: 'script' } } },
      { kind: 'inline_math', latex: annotatedSource, expression: { type: 'fraction' } },
    ]);
    const exported = exportEPUB(imported.document, imported.metadata);
    const parts = unzipSync(exported.bytes);
    expect(strFromU8(parts['EPUB/package.opf']!)).toContain('properties="mathml"');
    expect(strFromU8(parts['EPUB/book.xhtml']!)).toContain('<mfrac><msup><mi>d</mi><mn>2</mn></msup><mn>2</mn></mfrac>');
    expect(formulas(importEPUB(exported.bytes, labSchema).document)).toEqual(formulas(imported.document));
    expect(exported.issues.map(issue => issue.code)).not.toContain('epub-math-as-source');
  });

  it('retains usable source and reports unsupported presentation and host compiler failures', () => {
    const book = makeEPUB({ extraMarkup: '<p><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><menclose><mi>x</mi></menclose>'
      + '<annotation encoding="application/x-tex">x</annotation></semantics></math></p>' });
    const imported = importEPUB(book, labSchema);
    expect(imported.issues.map(issue => issue.code)).toContain('epub-math-presentation-omitted');
    const output = exportEPUB(imported.document, { ...imported.metadata, resolveMath() { throw new Error('Unsupported'); } });
    expect(output.issues.map(issue => issue.code)).toContain('epub-math-as-source');
    expect(strFromU8(unzipSync(output.bytes)['EPUB/book.xhtml']!)).toContain('<code>x</code>');
  });

  it('keeps structured limits and rectangular matrices in the native reading copy', () => {
    const book = makeEPUB({ extraMarkup: '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow>'
      + '<munder><mi mathvariant="normal">lim</mi><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder>'
      + '<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mi>x</mi></mtd></mtr>'
      + '<mtr><mtd><mn>0</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable></mrow></math>' });
    const imported = importEPUB(book, labSchema);
    const equation = imported.document.content.find(node => node.type.name === 'math_block');
    expect(equation?.attrs.expression).toMatchObject({ type: 'row', content: [
      { type: 'limit', position: 'lower' },
      { type: 'matrix', rows: [[{ value: '1' }, { value: 'x' }], [{ value: '0' }, { value: '1' }]] },
    ] });
    const result = exportEPUB(imported.document, imported.metadata);
    const xhtml = strFromU8(unzipSync(result.bytes)['EPUB/book.xhtml']!);
    expect(xhtml).toContain('<munder><mi mathvariant="normal">lim</mi>');
    expect(xhtml).toContain('<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mi>x</mi></mtd>');
  });

  it('writes a package with metadata, a linked table of contents and original raster bytes', () => {
    const source = makeEPUB();
    const imported = importLab(source, 'epub');
    const result = exportLab(imported.document, 'epub', undefined, undefined, {
      epubMetadata: { ...imported.epubMetadata, modified: new Date('2026-11-29T23:55:00.000Z') },
    });
    expect(result.mime).toBe('application/epub+zip');
    const opened = importEPUB(result.bytes, labSchema);
    expect(opened.metadata).toEqual(imported.epubMetadata);
    expect(opened.document.textContent).toBe(imported.document.textContent);
    const parts = unzipSync(result.bytes);
    expect(parts['EPUB/images/image-1.png']).toEqual(unzipSync(source)[imagePath]);
    expect(strFromU8(parts['EPUB/package.opf']!)).toContain('2026-11-29T23:55:00Z');
    expect(strFromU8(parts['EPUB/nav.xhtml']!)).toContain('<a href="book.xhtml#heading-2">Sampling method</a>');
    expect(strFromU8(parts['EPUB/book.xhtml']!)).toContain('<h2 id="heading-2">Sampling method</h2>');
  });

  it('keeps reader content and records omissions without external resources or active form controls', () => {
    const { document } = importLab(new TextEncoder().encode(
      '<h1>Résumé &amp; methods</h1><p><img src="https://example.invalid/chart.png" alt="Quarterly chart">'
      + '<a href="/account">Account link</a><br>Check the conditions.</p>'
      + '<pre><code>x &lt; 2\n  return x;</code></pre><ul data-type="task-list"><li data-type="task-item" data-checked="true">'
      + '<input type="checkbox" checked disabled><p>Reviewed</p></li></ul>',
    ), 'html');
    const omitted: [string, number][] = [];
    const result = exportEPUB(document, {
      language: 'fr', identifier: 'urn:example:resume',
      onOmittedImage: (src, index) => omitted.push([src, index]),
    });
    expect(omitted).toEqual([['https://example.invalid/chart.png', 0]]);
    const parts = unzipSync(result.bytes);
    const body = strFromU8(parts['EPUB/book.xhtml']!);
    const includes = ['Résumé &amp; methods', 'Quarterly chart', 'Account link', '<br/>', 'x &lt; 2\n  return x;', '<input ', 'disabled=""'];
    for (const text of includes) expect(body).toContain(text);
    expect(body).not.toMatch(/https:\/\/example\.invalid|href="\/account"/);
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['epub-image-omitted', 'epub-link-omitted']));
    expect(importEPUB(result.bytes, labSchema).document.textContent).toContain('Quarterly chart');
  });
});

describe('EPUB internal navigation with the optional HTML anchor schema', () => {
  const context = createLabContext({ epubNavigation: true });
  const content = (data: Uint8Array) => Object.entries(unzipSync(data))
    .filter(([path]) => /^EPUB\/chapter-\d+\.xhtml$/.test(path)).map(([, bytes]) => strFromU8(bytes)).join('\n');

  it('preserves forward and backward links, percent-encoded fragments, and repeated IDs in separate chapters', () => {
    const book = makeEPUB({
      extraMarkup: '<p id="procedure">Local observation.</p><p><a href="#procedure">Observations detail</a> '
        + '<a href="method.xhtml">Start of method</a> <a href="method.xhtml#fran%C3%A7ais">French notes</a> '
        + '<a href="method.xhtml#old-note">Named bookmark</a></p>',
      extraMethodMarkup: '<p><em id="français">Translated note</em>. <a href="observations.xhtml#procedure">Return to observations</a></p>'
        + '<p><a name="old-note" style="color:black"></a>Archived note.</p>',
    });
    const imported = importEPUB(book, context.schema);
    expect(imported.issues.map(issue => issue.code)).not.toContain('epub-package-link-omitted');
    const exportFrom = (document: typeof imported.document) => exportLab(document, 'epub', undefined, context, { epubMetadata: imported.metadata });
    const exportBytes = exportFrom(imported.document).bytes;
    const chapter = content(exportBytes);
    const destination = (label: string) => new RegExp(`<a[^>]+href="(?:chapter-\\d+\\.xhtml)?#(epub-bookmark-\\d+)"[^>]*>${label}</a>`).exec(chapter)?.[1];
    const method = destination('sampling method');
    const local = destination('Observations detail');
    const start = destination('Start of method');
    const translation = destination('French notes');
    const named = destination('Named bookmark');
    expect(method).toBeDefined();
    expect(local).toBeDefined();
    expect(start).toBeDefined();
    expect(translation).toBeDefined();
    expect(named).toBeDefined();
    expect(new Set([method, local, start, translation, named]).size).toBe(5);
    expect(destination('Return to observations')).toBe(local);
    expect(chapter).toMatch(new RegExp(`<h2[^>]*>(?:<a id="[^"]+"></a>)*<a id="${method}"></a>(?:<a id="[^"]+"></a>)*Sampling method</h2>`));
    expect(chapter).toContain(`<a id="${local}"></a>Local observation.`);
    expect(chapter).toContain(`<a id="${translation}"></a><em>Translated note</em>`);
    expect(chapter).toContain(`<a id="${named}"></a>Archived note.`);
    const reopened = importEPUB(exportBytes, context.schema);
    const after = content(exportFrom(reopened.document).bytes);
    for (const target of [method, local, start, translation, named]) {
      expect(after).toContain(`#${target}"`);
      expect(after).toContain(`id="${target}"`);
    }
  });

  it('makes missing, omitted-media and escaping targets inactive', () => {
    const book = makeEPUB({ extraMarkup: '<p><a href="method.xhtml#missing">Missing</a> <a href="#video">Video</a>'
      + ' <a href="../../../outside.xhtml#foo">Outside</a> <a href="#bad%E0">Malformed</a></p>'
      + '<video id="video" src="movie.mp4"></video>' });
    const imported = importEPUB(book, context.schema);
    expect(imported.issues).toContainEqual(expect.objectContaining({ code: 'epub-package-link-omitted', sourcePart: firstChapter }));
    const xhtml = content(exportEPUB(imported.document, imported.metadata).bytes);
    for (const label of ['Missing', 'Video', 'Outside', 'Malformed']) {
      expect(xhtml).toContain(label);
      expect(xhtml).not.toMatch(new RegExp(`<a[^>]*href=[^>]+>${label}</a>`));
    }
    expect(xhtml).not.toContain('outside.xhtml');
  });

  it('serializes actual chapter boundaries and remaps references when the draft is reordered', () => {
    const imported = importEPUB(makeEPUB({ extraMarkup: nativeMath }), context.schema);
    const restored = context.schema.nodeFromJSON(imported.document.toJSON());
    const [observations, method] = restored.content;
    expect(restored.content.map(node => node.type.name)).toEqual(['epub_chapter', 'epub_chapter']);
    expect(restored.content.map(node => node.attrs.title)).toEqual(['Observations', 'Method']);
    expect(method!.textContent).not.toContain('Creek discharge observations');
    const reordered = restored.copy([method!.withAttrs({ ...method!.attrs, title: 'Revised method', language: 'en-GB', direction: 'ltr' }), observations!]);
    const exported = exportEPUB(reordered, imported.metadata);
    const archive = unzipSync(exported.bytes);
    expect(strFromU8(archive['EPUB/package.opf']!)).toContain('<spine><itemref idref="chapter-1"/><itemref idref="chapter-2"/></spine>');
    expect(strFromU8(archive['EPUB/package.opf']!)).toContain('href="chapter-2.xhtml" media-type="application/xhtml+xml" properties="mathml"');
    const contents = strFromU8(archive['EPUB/nav.xhtml']!);
    expect(contents).toMatch(/href="chapter-1\.xhtml#epub-bookmark-\d+">Sampling method<\/a>/);
    expect(contents.indexOf('>Sampling method</a>')).toBeLessThan(contents.indexOf('>Observations</a>'));
    const first = strFromU8(archive['EPUB/chapter-1.xhtml']!);
    const second = strFromU8(archive['EPUB/chapter-2.xhtml']!);
    expect(first).toContain('lang="en-GB" dir="ltr"');
    expect(first).toContain('<title>Revised method</title>');
    expect(first).toContain('Sampling method</h2>');
    expect(first).not.toContain('Creek discharge observations');
    const bookmark = /href="chapter-1\.xhtml#(epub-bookmark-\d+)">sampling method/.exec(second)?.[1];
    expect(bookmark).toBeDefined();
    expect(first).toContain(`id="${bookmark}"`);
    const reimported = importEPUB(exported.bytes, context.schema);
    expect(reimported.document.content.map(node => node.attrs.title)).toEqual(['Revised method', 'Observations']);
    expect(reimported.document.child(0).attrs.language).toBe('en-GB');
  });

  it('keeps chapter content when an EPUB draft is exported to Word or Markdown', () => {
    const { document } = importLab(makeEPUB(), 'epub', context);
    const word = exportLab(document, 'docx', undefined, context);
    expect(word.issues.map(issue => issue.code)).toContain('epub-chapter-structure-omitted');
    const reopened = importLab(word.bytes, 'docx', context).document;
    expect(reopened.textContent).toContain('Creek discharge observations');
    expect(reopened.textContent).toContain('The readings are ready for review.');
    expect(labImages(reopened)[0]?.alt).toBe(chartAlt);
    const markdown = exportLab(document, 'markdown', undefined, context);
    expect(markdown.issues.map(issue => issue.code)).toContain('epub-chapter-structure-omitted');
    expect(strFromU8(markdown.bytes)).toContain('The readings are ready for review.');
    expect(strFromU8(markdown.bytes)).toContain('**rising discharge**');
  });

  it('retains authored contents and nesting in Fountain JSON and rewrites available destinations on export', () => {
    const source = makeEPUB({ contents: `<nav xmlns:book="http://www.idpf.org/2007/ops" book:type="toc"><h1>Field guide</h1>
      <ol><li><span>Core material</span><ol>
      <li><a href="Text/observations.xhtml"><em>Survey</em> results</a></li>
      <li><a href="Text/method.xhtml#procedure">How to repeat it</a></li>
      </ol></li><li><a href="https://example.invalid/">External supplement</a></li></ol></nav>` });
    const imported = importEPUB(source, context.schema);
    expect(imported.issues.some(issue => issue.code === 'epub-contents-target-omitted')).toBe(true);
    const fromJSON = context.schema.nodeFromJSON(imported.document.toJSON());
    const contents = readEPUBContents(fromJSON);
    expect(contents).toMatchObject({ title: 'Field guide', entries: [
      { label: 'Core material', children: [
        { label: 'Survey results', target: expect.stringMatching(/^epub-bookmark-/) },
        { label: 'How to repeat it', target: expect.stringMatching(/^epub-bookmark-/) },
      ] },
      { label: 'External supplement', children: [] },
    ] });
    const updated = fromJSON.copy([fromJSON.child(0)]);
    const exported = exportEPUB(updated, imported.metadata);
    const nav = strFromU8(unzipSync(exported.bytes)['EPUB/nav.xhtml']!);
    expect(nav).toMatch(/<h1>Field guide<\/h1><ol><li><span>Core material<\/span><ol><li><a href="book\.xhtml#epub-bookmark-\d+">Survey results/);
    expect(nav).not.toContain('How to repeat it');
    expect(nav).not.toContain('example.invalid');
    expect(exported.issues.map(issue => issue.code)).toContain('epub-contents-target-omitted');
    expect(readEPUBContents(importEPUB(exported.bytes, context.schema).document)?.entries).toHaveLength(1);
  });

  it('keeps an authored group and promotes only links split from it by chapter reordering', () => {
    const link = (label: string, id: number) => ({ label, target: `epub-bookmark-${id}`, children: [] });
    const chapter = (label: string, id: number) => ({ type: 'epub_chapter', attrs: { title: label }, content: [
      { type: 'heading', attrs: { level: 1 }, content: [
        { type: 'html_anchor', attrs: { id: `epub-bookmark-${id}` } }, { type: 'text', text: label },
      ] },
    ] });
    const group = { label: 'Core material', children: [link('Observations', 1), link('Method', 2)] };
    const contents = { title: 'Contents', entries: [group, link('Appendix', 3)] };
    const document = context.schema.nodeFromJSON({ type: 'doc', attrs: { epubContents: contents }, content: [
      chapter('Observations', 1), chapter('Method', 2), chapter('Appendix', 3),
    ] });
    expect(exportEPUB(document).issues.map(issue => issue.code)).not.toContain('epub-contents-reordered');
    const reordered = document.copy([document.child(0), document.child(2), document.child(1)]);
    const result = exportEPUB(reordered);
    expect(result.issues.filter(issue => issue.code === 'epub-contents-reordered')).toHaveLength(1);
    const nav = strFromU8(unzipSync(result.bytes)['EPUB/nav.xhtml']!);
    expect(nav).toContain('<li><span>Core material</span><ol><li><a href="chapter-1.xhtml#epub-bookmark-1">Observations</a></li></ol></li>');
    expect([...nav.matchAll(/href="chapter-(\d+)\.xhtml#[^"]+">([^<]+)/gu)].map(match => match.slice(1))).toEqual([
      ['1', 'Observations'], ['2', 'Appendix'], ['3', 'Method'],
    ]);
    expect(readEPUBContents(reordered)).toEqual(contents);
  });

  it('uses generated headings when the source contents exceeds the entry budget', () => {
    const source = makeEPUB({ contents: '<nav epub:type="toc"><ol>' + '<li><a href="Text/observations.xhtml">Extra</a></li>'.repeat(1201) + '</ol></nav>' });
    const imported = importEPUB(source, context.schema);
    expect(imported.document.childCount).toBe(2);
    expect(readEPUBContents(imported.document)).toBeUndefined();
    expect(imported.issues.map(issue => issue.code)).toContain('epub-contents-omitted');
    const nav = strFromU8(unzipSync(exportEPUB(imported.document, imported.metadata).bytes)['EPUB/nav.xhtml']!);
    expect(nav).toContain('href="chapter-2.xhtml#heading-2"');
    expect(nav).not.toContain('>Extra<');
  });
});
