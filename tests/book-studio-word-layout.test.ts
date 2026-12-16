import { readChapter } from '../examples/react-app/src/book-studio/WordChapterImport';
import { wordImportReport } from '../examples/react-app/src/book-studio/word-parser';
import { titlePageUpdate } from '../examples/react-app/src/book-studio/title-page';
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it, vi } from 'vitest';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { inspectFootnotes } from 'fountainjs-editor/pages';
import { importManuscript, readEPUB } from '../examples/react-app/src/book-studio/import-manuscript';
import { bookPrintSetup, newBook, readBook, readStoredBook, schema, section, type BookPaper } from '../examples/react-app/src/book-studio/project';
import { bookPrintFlow, publication } from '../examples/react-app/src/book-studio/publication';
import { printedNumber, publicationTemplates, withRunningHeaders } from '../examples/react-app/src/book-studio/page-numbering';
import { paperbackMarginCheck } from '../examples/react-app/src/book-studio/paperback';
import type { NodeJSON } from 'fountainjs-editor';
import { imagePath, makeEPUB } from './fixtures/epub-fixture';

it('collapses repeated Word locations while retaining distinct messages, severities and revision signals', () => {
  const first = { code: 'layout', severity: 'info' as const, message: 'Review the source.', path: [0] };
  const issues = [first, { ...first, path: [1] }, { ...first, code: 'accepted-insertion' },
    { ...first, severity: 'warning' as const }, { ...first, message: 'Another issue' }];
  const report = { format: 'docx' as const, fidelity: 'lossy' as const, issues };
  expect(wordImportReport(report)).toEqual({ ...report, issues: [first, ...issues.slice(2)] });
  expect(report.issues).toHaveLength(5);
});

it('validates the entire stored book across batches before opening it', async () => {
  const book = newBook();
  const chapter = section('chapter', 'Last chapter');
  book.sections.push(chapter);
  const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'A passage' }] };
  book.sections[0].body = { type: 'doc', content: [paragraph, paragraph] };
  chapter.body = { type: 'doc', content: [paragraph, paragraph] };
  let time = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => time += 100);
  try {
    const counts: number[] = [];
    const restored = await readStoredBook(book, ({ checked, total }) => {
      expect(total).toBe(4);
      counts.push(checked);
    });
    expect(counts).toEqual([1, 2, 3]);
    expect(restored).toEqual(readBook(book));
    for (const last of [{ type: 'unknown_block' }, { type: 'text', text: 'Outside a paragraph' }]) {
      chapter.body = { type: 'doc', content: [paragraph, last] };
      expect(() => readBook(book)).toThrow();
      await expect(readStoredBook(book)).rejects.toThrow();
    }
  } finally {
    clock.mockRestore();
  }
});

it('exports plain and rich picture captions in Studio type while retaining author overrides', async () => {
  const chapter = section('chapter', 'Observations');
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const attrs = { src, alt: 'Gauge' };
  chapter.body = { type: 'doc', content: [
    { type: 'image_super', attrs: { ...attrs, caption: 'Plain caption' } },
    { type: 'image_super', attrs, content: [
      { type: 'text', text: 'Rich caption', marks: [{ type: 'em' }] },
      { type: 'text', text: 'Specific run', marks: [
        { type: 'font_family', attrs: { family: 'Verdana' } }, { type: 'font_size', attrs: { size: '9pt' } },
      ] },
    ] },
    { type: 'image_super', attrs: { ...attrs, caption: 'Styled caption',
      captionLayout: { unit: 'pt', fontFamily: 'Cambria', fontSize: 12 } } },
  ] };
  const book = { ...newBook(), title: 'Study', author: 'Team', sections: [chapter] };
  const before = JSON.stringify(book);
  const { blob } = await publication(book, 'docx');
  expect(JSON.stringify(book)).toBe(before);
  const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);
  const runs = xml.match(/<w:r>.*?<\/w:r>/gu)!;
  for (const [text, family, size] of [['Plain caption', 'Georgia', 22], ['Rich caption', 'Georgia', 22],
    ['Specific run', 'Verdana', 18], ['Styled caption', 'Cambria', 24]] as const) {
    const run = runs.find(value => value.includes(text));
    expect(run).toContain('w:ascii="' + family + '"');
    expect(run).toContain('<w:sz w:val="' + size + '"/>');
  }
});

it('uses the EPUB preview line box for uniform Word text without replacing explicit paragraph fonts', async () => {
  const book = newBook();
  const bytes = makeEPUB();
  await readEPUB(new File([Uint8Array.from(bytes)], 'study.epub'), book, false);
  book.author = 'Field team';
  book.originalEPUB = { name: 'study.epub', base64: Buffer.from(bytes).toString('base64') };
  const run = (text: string, size: string) => ({ type: 'text', text, marks: [
    { type: 'font_family', attrs: { family: 'Arial' } }, { type: 'font_size', attrs: { size } },
  ] });
  const layout = { unit: 'pt', lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto' };
  const chapter = section('chapter', 'Results');
  chapter.body = { type: 'doc', content: [
    { type: 'paragraph', attrs: { layout }, content: [run('Uniform', '11pt')] },
    { type: 'paragraph', attrs: { layout }, content: [run('Pixels', '16px')] },
    { type: 'paragraph', attrs: { layout }, content: [run('Mixed', '11pt'), run(' sizes', '14pt')] },
    { type: 'paragraph', attrs: { layout: { ...layout, fontFamily: 'Calibri', fontSize: 15 } }, content: [run('Explicit', '11pt')] },
  ] };
  book.sections.push(chapter);
  const before = JSON.stringify(chapter);
  const { blob } = await publication(book, 'docx');
  const doc = importDOCX(await blob.arrayBuffer(), schema).document;
  const font = (text: string) => doc.content.find(node => node.textContent === text)?.attrs.layout;
  expect(font('Uniform')).toMatchObject({ fontFamily: 'Arial', fontSize: 11 });
  expect(font('Pixels')).toMatchObject({ fontFamily: 'Arial', fontSize: 12 });
  expect(font('Mixed sizes')).toMatchObject({ fontSize: 13 });
  expect(font('Explicit')).toMatchObject({ fontFamily: 'Calibri', fontSize: 15 });
  expect(JSON.stringify(chapter)).toBe(before);
});

it('combines adjacent EPUB padding once in Word, preserving ordinary margins and page boundaries', async () => {
  const paragraph = (text: string, spacingBefore: number, spacingAfter: number, innerSpacing?: string, pageBreakBefore = false): NodeJSON =>
    ({ type: 'paragraph', attrs: { layout: { unit: 'pt', spacingBefore, spacingAfter, innerSpacing, pageBreakBefore } },
      content: [{ type: 'text', text }] });
  const chapter = section('chapter', 'Reading');
  chapter.body = { type: 'doc', content: [
    paragraph('Alpha', 0, 12, 'both'),
    paragraph('Bravo', 12, 9, 'both'),
    paragraph('Charlie', 4, 7),
    paragraph('Delta', 6, 8, 'after'),
    paragraph('Echo', 10, 5, 'both', true),
    { type: 'horizontal_rule' },
    paragraph('Foxtrot', 6, 0, 'both'),
  ] };
  const book = { ...newBook(), title: 'Field log', author: 'Team', sections: [chapter] };
  const before = JSON.stringify(book);
  const expected = [[0, 0], [24, 0], [13, 7], [6, 8], [10, 5], [6, 0]];
  let draft = book;
  for (let pass = 0; pass < 2; pass++) {
    const { blob } = await publication(draft, 'docx');
    const doc = importDOCX(new Uint8Array(await blob.arrayBuffer()), schema).document;
    const paragraphs = doc.content.filter(node => ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'].includes(node.textContent));
    expect(paragraphs.map(node => {
      const layout = node.attrs.layout as { spacingBefore: number; spacingAfter: number };
      return [layout.spacingBefore, layout.spacingAfter];
    })).toEqual(expected);
    draft = { ...book, sections: [{ ...chapter, body: { type: 'doc', content: paragraphs.map(node => node.toJSON()) } }] };
  }
  expect(JSON.stringify(book)).toBe(before);
});

it('exports uniform EPUB line heights as editable Word spacing across styled runs and breaks', async () => {
  const line = { type: 'line_height', attrs: { lineHeight: '1.15' } };
  const chapter = section('chapter', 'Field log');
  chapter.body = { type: 'doc', content: [
    { type: 'ordered_list', content: [{ type: 'list_item', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Gauge', marks: [line, { type: 'strong' }] },
      { type: 'hard_break', marks: [line] },
      { type: 'text', text: 'Depth', marks: [line] },
    ] }] }] },
    ...['125%', '1.5em', '24px'].map(lineHeight => ({ type: 'paragraph', content: [
      { type: 'text', text: 'Height ' + lineHeight, marks: [{ type: 'line_height', attrs: { lineHeight } }] },
    ] })),
  ] };
  const book = { ...newBook(), title: 'Measurements', author: 'Team', sections: [chapter] };
  const before = JSON.stringify(book);
  const { blob, warnings } = await publication(book, 'docx');
  expect(JSON.stringify(book)).toBe(before);
  expect(warnings).toEqual([]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
  const rows = xml.match(/<w:p(?: |>)[\s\S]*?<\/w:p>/gu)!;
  const item = rows.find(row => row.includes('Gauge'))!;
  expect(item).toContain('w:line="276" w:lineRule="auto"');
  expect(item).toContain('<w:b/>');
  expect(item).toContain('<w:br/>');
  for (const [label, value] of [['125%', '300'], ['1.5em', '360'], ['24px', '360']]) {
    const row = rows.find(row => row.includes('Height ' + label));
    expect(row).toContain('w:line="' + value + '" w:lineRule="' + (label === '24px' ? 'exact' : 'auto') + '"');
  }
  let count = 0;
  importDOCX(bytes, schema).document.descendants(node => {
    if (node.type.name === 'paragraph' && node.textContent.includes('Gauge')) {
      expect(node.attrs.layout).toMatchObject({ lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto' });
      count++;
    }
  });
  expect(count).toBe(1);
});

it('keeps mixed line heights visible in Word review and respects explicit paragraph spacing', async () => {
  const chapter = section('chapter', 'Measurements');
  const marked = { type: 'text', text: 'Marked', marks: [{ type: 'line_height', attrs: { lineHeight: '1.5' } }] };
  chapter.body = { type: 'doc', content: [
    { type: 'paragraph', content: [marked, { type: 'text', text: ' plain' }] },
    { type: 'paragraph', attrs: { layout: { unit: 'pt', lineHeight: 2, lineHeightUnit: 'multiple', lineHeightRule: 'auto' } },
      content: [marked] },
  ] };
  const { blob, warnings } = await publication({ ...newBook(), title: 'Study', author: 'Team', sections: [chapter] }, 'docx');
  expect(warnings).toContain('Word export omitted the line_height mark.');
  const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);
  expect(xml).toContain('w:line="480"');
  expect(xml).not.toContain('w:line="360"');
});

it('keeps Studio body and subheading type in Word without overriding author typography', async () => {
  const chapter = section('chapter', 'Measurements');
  chapter.body = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Body sample' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Subheading sample' }] },
    { type: 'paragraph', attrs: { layout: { unit: 'pt', fontFamily: 'Cambria', fontSize: 14 } },
      content: [{ type: 'text', text: 'Custom sample' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Marked sample', marks: [
      { type: 'font_family', attrs: { family: 'Verdana' } }, { type: 'font_size', attrs: { size: '10pt' } },
    ] }] },
  ] };
  const book = { ...newBook(), title: 'Study', author: 'Team', sections: [chapter] };
  const before = JSON.stringify(book);
  const { blob } = await publication(book, 'docx');
  expect(JSON.stringify(book)).toBe(before);
  const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);
  const runs = xml.match(/<w:r>.*?<\/w:r>/gu)!;
  for (const [sample, family, size] of [['Body', 'Georgia', 26], ['Subheading', 'Georgia', 42],
    ['Custom', 'Cambria', 28], ['Marked', 'Verdana', 20]]) {
    const run = runs.find(value => value.includes(sample + ' sample'));
    expect(run).toContain('w:ascii="' + family + '"');
    expect(run).toContain('<w:sz w:val="' + size + '"/>');
  }
});

it('carries manuscript type into quotes, lists and cells while keeping local type and direction', async () => {
  const paragraph = (value: string) => schema.node('paragraph', {}, [schema.text(value)]);
  const body = schema.node('doc', {}, [
    schema.node('blockquote', {}, [paragraph('Quoted passage')]),
    schema.node('ordered_list', { start: 3 }, [schema.node('list_item', {}, [paragraph('Numbered step')])]),
    schema.node('table', {}, [schema.node('table_row', {}, [
      schema.node('table_cell', {}, [paragraph('First cell')]),
      schema.node('table_cell', {}, [schema.node('paragraph', {
        dir: 'ltr', layout: { unit: 'pt', fontFamily: 'Cambria', indentStart: 6 },
      }, [schema.text('Second cell')])]),
    ])]),
  ]).toJSON();
  const chapter = { ...section('chapter', 'Notes'), body, direction: 'rtl' as const };
  const book = { ...newBook(), title: 'Field guide', author: 'Team', sections: [chapter] };
  const before = JSON.stringify(book);
  const { blob } = await publication(book, 'docx');
  expect(JSON.stringify(book)).toBe(before);
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']);
  const rows = xml.match(/<w:p(?: |>)[\s\S]*?<\/w:p>/gu)!;
  for (const label of ['Quoted passage', 'Numbered step', 'First cell', 'Second cell']) {
    const p = rows.find(item => item.includes(label));
    expect(p).toContain(label === 'Second cell' ? 'w:ascii="Cambria"' : 'w:ascii="Georgia"');
    expect(p).toContain('<w:sz w:val="26"/>');
    expect(p).toContain(label === 'Second cell' ? '<w:bidi w:val="0"/>' : '<w:bidi/>');
  }
  expect(rows.find(item => item.includes('Quoted passage'))).toContain('w:val="Quote"');
  expect(rows.find(item => item.includes('Numbered step'))).toContain('<w:numPr>');
  expect(strFromU8(files['word/numbering.xml'])).toContain('<w:start w:val="3"/>');
});

it('keeps table headings distinct and gives following prose room without replacing explicit overrides', async () => {
  const p = (label: string, attrs = {}) => schema.node('paragraph', attrs, [schema.text(label)]);
  const table = schema.node('table', {}, [schema.node('table_row', {}, [
    schema.node('table_header', {}, [p('Station')]),
    schema.node('table_header', {}, [p('Depth', { emphasis: 'explicit' })]),
    schema.node('table_cell', {}, [p('Temperature')]),
  ])]);
  const body = schema.node('doc', {}, [
    table, p('After table'), table, p('Custom gap', { layout: { unit: 'pt', spacingBefore: 0 } }),
  ]).toJSON();
  const book = { ...newBook(), title: 'Field guide', author: 'Team', sections: [{ ...section('chapter', 'Notes'), body }] };
  const { blob } = await publication(book, 'docx');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const rows = strFromU8(files['word/document.xml']).match(/<w:p(?: |>)[\s\S]*?<\/w:p>/gu)!;
  const row = (label: string) => rows.find(item => item.includes(label));
  expect(row('Station')).toContain('<w:b/>');
  expect(row('Depth')).toContain('<w:b w:val="0"/>');
  expect(row('Temperature')).not.toContain('<w:b/>');
  expect(row('After table')).toContain('w:before="320"');
  expect(row('Custom gap')).toContain('w:before="0"');
  const { document } = importDOCX(await blob.arrayBuffer(), schema);
  const firstRow = document.content.find(node => node.type.name === 'table')!.child(0);
  expect(firstRow.content.map(cell => cell.type.name)).toEqual(['table_header', 'table_header', 'table_cell']);
  expect(firstRow.child(1).child(0).attrs.emphasis).toBe('explicit');
  expect(firstRow.child(1).child(0).textContent).toBe('Depth');
});

it('exports authored equations as editable Word math and reopens them alongside literal currency', async () => {
  const chapter = section('chapter', 'Measurements');
  chapter.body = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Prices $5 and $8. ' }, { type: 'inline_math', attrs: { latex: '\\sqrt{x}' } }] },
    { type: 'math_block', attrs: { latex: '\\frac{a}{b}' } },
  ] };
  const book = { ...newBook(), title: 'Survey', author: 'Team', sections: [chapter] };
  const { blob } = await publication(book, 'docx');
  const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);
  expect(xml).toContain('<m:rad>');
  expect(xml).toContain('<m:f>');
  const reopened = await importManuscript(new File([blob], 'survey.docx'), new AbortController().signal);
  const bodies = reopened.sections.map(s => JSON.stringify(s.body)).join('');
  expect(bodies).toContain('Prices $5 and $8.');
  expect(bodies).toContain('"inline_math"');
  expect(bodies).toContain('"math_block"');
});

it('retains manual breaks and spacer lines without adding a blank chapter page in print or Word', async () => {
  const first = section('chapter', 'Arrival'), second = section('chapter', 'Departure');
  first.body = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'End of arrival.' }] },
    { type: 'page_break' }, { type: 'page_break' }, { type: 'paragraph' },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '  ' }] },
  ] };
  const book = { ...newBook(), title: 'Journey', author: 'Writer', sections: [first, second] };
  const { flow } = bookPrintFlow(book);
  const start = flow.findIndex(item => item.section === second.id);
  expect(flow.slice(start - 4, start).map(item => item.node.type)).toEqual(['page_break', 'page_break', 'paragraph', 'heading']);
  const { blob } = await publication(book, 'docx');
  const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);
  const opening = xml.match(/<w:p(?: |>)[\s\S]*?<\/w:p>/gu)!.findLast(item => item.includes('Departure'));
  expect(opening).toBeDefined();
  expect(opening).not.toContain('w:pageBreakBefore');
  const populated = { ...first, body: { type: 'doc', content: [...first.body.content!,
    { type: 'paragraph', content: [{ type: 'text', text: 'An extra note.' }] }] } };
  const changed = bookPrintFlow({ ...book, sections: [populated, second] }).flow;
  expect(changed[changed.findIndex(item => item.section === second.id) - 1].node.type).toBe('page_break');
});

it('keeps consecutive imported title lines together only in their original order', () => {
  const line = (title: string, importedSectionIndex: number) => ({
    ...section('chapter', title), importedSectionIndex, titleFromHeading: true,
    body: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: title }] }] },
  });
  const first = { ...line('One', 0), leadsIntoHeading: true }, second = line('A subtitle', 1);
  const other = line('Another chapter', 2);
  const book = { ...newBook(), title: 'Journey', author: 'Writer' };
  const preceding = (next: typeof second) => {
    const { flow } = bookPrintFlow({ ...book, sections: [first, next] });
    return flow[flow.findIndex(item => item.section === next.id) - 1].node.type;
  };
  expect(preceding(second)).toBe('heading');
  expect(preceding(other)).toBe('page_break');
  first.leadsIntoHeading = false;
  expect(preceding(second)).toBe('page_break');
});

it.each<[BookPaper | undefined, number, number]>([
  [undefined, 595.3, 841.9],
  ['a4', 595.3, 841.9],
  ['a5', 419.55, 595.3],
  ['letter', 612, 792],
  ['6x9', 432, 648],
])('exports the saved Word paper size (%s) with the Book Studio print margins', async (printSize, width, height) => {
  const book = { ...newBook(), title: 'Field guide', author: 'Survey team', printSize };
  const { blob, warnings } = await publication(book, 'docx');
  expect(warnings).toEqual([]);
  const { document } = importDOCX(await blob.arrayBuffer(), schema);
  expect(document.attrs.pageSettings).toMatchObject({
    width, height, orientation: 'portrait', marginTop: 62.35, marginRight: 62.35, marginBottom: 62.35, marginLeft: 62.35,
  });
});

it('keeps proofing languages with reordered chapters, nested text and footnotes', async () => {
  const text = (value: string) => schema.node('paragraph', {}, [schema.text(value)]);
  const chapter = { ...section('chapter', 'Recherche'), language: 'fr-ca',
    body: schema.node('doc', {}, [
      schema.node('blockquote', {}, [text('Première citation')]),
      schema.node('paragraph', {}, [schema.text('Note'), schema.node('footnote_reference', { id: '1' })]),
      schema.node('footnote_definition', { id: '1' }, [text('Une source')]),
    ]).toJSON() };
  const other = { ...section('chapter', 'Results'), body: schema.node('doc', {}, [text('Second reading')]).toJSON() };
  for (const sections of [[chapter, other], [other, chapter]]) {
    const book = { ...newBook(), title: 'Survey', author: 'Team', language: 'en-GB', sections };
    const { blob } = await publication(book, 'docx');
    const reopened = await importManuscript(new File([blob], 'survey.docx'), new AbortController().signal);
    expect(reopened.language).toBe('en-GB');
    expect(reopened.sections.find(part => part.title === 'Recherche')?.language).toBe('fr-CA');
    expect(reopened.sections.find(part => part.title === 'Results')?.language).toBeUndefined();
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const body = strFromU8(files['word/document.xml']!);
    const runs = body.match(/<w:r>[\s\S]*?<\/w:r>/gu)!;
    expect(strFromU8(files['word/styles.xml']!)).toContain('<w:lang w:val="en-GB"');
    expect(runs.find(run => run.includes('Première citation'))).toContain('<w:lang w:val="fr-CA"');
    expect(runs.find(run => run.includes('Second reading'))).not.toContain('<w:lang');
    expect(strFromU8(files['word/footnotes.xml']!)).toContain('<w:lang w:val="fr-CA"');
  }
});

it('rebuilds bilingual contents with the same direction after reopening Word', async () => {
  const arabic = { ...section('chapter', 'طريقة القياس'), language: 'ar', direction: 'rtl' as const,
    body: schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('المياه')])]).toJSON() };
  const book = { ...newBook(), title: 'Water survey', author: 'Team', sections: [section('chapter', 'Results'), arabic] };
  const first = await publication(book, 'docx');
  const reopened = await importManuscript(new File([first.blob], 'survey.docx'), new AbortController().signal);
  expect(reopened.sections.find(part => part.title === arabic.title)?.direction).toBe('rtl');
  expect(reopened.sections.find(part => part.title === 'Results')?.direction).toBeUndefined();
  expect(reopened.importReports?.[0].notes.join(' ')).not.toContain('mixed or invalid Word proofing languages');
  const second = await publication(reopened, 'docx');
  const { document } = importDOCX(await second.blob.arrayBuffer(), schema);
  const entry = document.content.find(node => node.type.name === 'paragraph' && node.textContent === arabic.title);
  expect(entry?.attrs.dir).toBe('rtl');
});

it('derives manuscript chapter names from the selected tracked Word headings', async () => {
  const doc = schema.node('doc', {}, [
    schema.node('heading', { level: 1 }, [schema.text('First heading')]),
    schema.node('paragraph', {}, [schema.text('River survey')]),
    schema.node('heading', { level: 1 }, [schema.text('Field notes')]),
    schema.node('paragraph', {}, [schema.text('Site two')]),
  ]);
  const parts = unzipSync(exportDOCX(doc).bytes);
  const path = 'word/document.xml';
  parts[path] = strToU8(strFromU8(parts[path]!).replace(/<w:r>(?:(?!<\/w:r>)[\s\S])*?First heading<\/w:t><\/w:r>/u,
    '<w:del w:id="1" w:author="Sam"><w:r><w:delText>Original name</w:delText></w:r></w:del>' +
    '<w:ins w:id="2" w:author="Sam"><w:r><w:t>Updated name</w:t></w:r></w:ins>'));
  const file = new File([Uint8Array.from(zipSync(parts))], 'survey.docx');
  const proposed = await readChapter(file, true);
  expect(proposed.earlier).toBeDefined();
  for (const [selected, title, discarded] of [[proposed, 'Updated name', 'Original name'],
    [proposed.earlier!.chapter, 'Original name', 'Updated name']] as const) {
    const book = await importManuscript(file, new AbortController().signal, [], selected);
    expect(book.sections.map(section => section.title)).toEqual([title, 'Field notes']);
    expect(JSON.stringify(book)).not.toContain(discarded);
    expect(JSON.stringify(book)).not.toContain('docx-revision-');
  }
});

it('remaps proofing languages after adjacent tracked paragraph joins', async () => {
  const heading = (text: string) => schema.node('heading', { level: 1 }, [schema.text(text)]);
  const paragraph = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
  const doc = schema.node('doc', {}, [heading('Prima'), paragraph('A'), paragraph('B'), paragraph('C'),
    heading('Second'), paragraph('End')]);
  const files = unzipSync(exportDOCX(doc, { blockProofingLanguages: [
    'it-IT', 'it-IT', 'it-IT', 'it-IT', 'en-GB', 'en-GB',
  ] }).bytes);
  let count = 0;
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']!).replace(/<w:p><w:r>/gu, whole =>
    ++count <= 2 ? '<w:p><w:pPr><w:rPr><w:del w:id="' + count + '" w:author="Sam"/></w:rPr></w:pPr><w:r>' : whole));
  const proposal = await readChapter(new File([Uint8Array.from(zipSync(files))], 'two.docx'), true);
  expect(proposal.earlier?.edits).toHaveLength(2);
  for (const [version, texts] of [[proposal, ['Prima', 'ABC']], [proposal.earlier!.chapter, ['Prima', 'A', 'B', 'C']],
    [proposal.earlier!.select(new Set([1])), ['Prima', 'AB', 'C']]] as const) {
    expect(version.byHeading.map(part => part.language)).toEqual(['it-IT', 'en-GB']);
    expect(schema.nodeFromJSON(version.byHeading[0].body).content.map(node => node.textContent)).toEqual(texts);
  }
});

it('applies Word paragraph break decisions before opening and republishing the manuscript', async () => {
  const source = readFileSync('tests/fixtures/native-docx/paragraph-revisions.docx');
  const file = new File([Uint8Array.from(source)], 'dispatch.docx');
  const result = await readChapter(file, true);
  const review = result.earlier!;
  expect(review.edits).toEqual([expect.stringContaining('Inserted paragraph break'), expect.stringContaining('Deleted paragraph break')]);
  for (const rejectSplit of [true, false]) for (const rejectJoin of [true, false]) {
    const rejected = new Set<number>();
    if (rejectSplit) rejected.add(0);
    if (rejectJoin) rejected.add(1);
    const selected = review.select(rejected);
    const expected = [
      ...(rejectSplit ? ['Inspect labels: two samples.'] : ['Inspect labels: ', 'two samples.']),
      ...(rejectJoin ? ['Archive the labels. ', 'Keep the log.'] : ['Archive the labels. Keep the log.']),
    ];
    expect(schema.nodeFromJSON(selected.chapter.body).content.slice(1).map(node => node.textContent)).toEqual(expected);
    const book = await importManuscript(file, new AbortController().signal, [], selected);
    book.author = 'Team';
    const { blob } = await publication(book, 'docx');
    const copy = importDOCX(new Uint8Array(await blob.arrayBuffer()), schema).document;
    expect(copy.content.slice(-expected.length).map(node => node.textContent)).toEqual(expected);
    expect(JSON.stringify(book)).not.toMatch(/Mina Park|docx-revision-/u);
  }
});

it('preserves reviewed Word rows and independent cell edits through DOCX publication', async () => {
  const bytes = readFileSync('tests/fixtures/native-docx/row-review.docx');
  const file = new File([Uint8Array.from(bytes)], 'schedule.docx');
  const proposal = await readChapter(file, true);
  const review = proposal.earlier!;
  expect(review.rows).toMatchObject([
    { index: 0, deleted: true, matching: [1, 2] },
    { index: 3, deleted: false, matching: [4, 5] },
  ]);
  for (const [decisions, rows] of [
    [[], ['Station', 'Main inlet', 'Overflow inlet']],
    [[0, 1, 2, 3, 4, 5], ['Station', 'Retired inlet', 'Main inlet']],
    [[0, 1, 2], ['Station', 'Retired inlet', 'Main inlet', 'Overflow inlet']],
    [[3, 4, 5], ['Station', 'Main inlet']],
    [[0, 1], ['Station', 'Retired inlet', 'Main inlet', 'Overflow inlet']],
  ] as const) {
    const selected = review.select(new Set(decisions));
    const book = await importManuscript(file, new AbortController().signal, [], selected);
    book.author = 'Survey team';
    expect(JSON.stringify(book)).not.toMatch(/Mina Park|docx-revision-/u);
    const { blob } = await publication(book, 'docx');
    const doc = importDOCX(new Uint8Array(await blob.arrayBuffer()), schema).document;
    const table = doc.content.find(block => block.type.name === 'table')!;
    expect(table.content.map(row => row.child(0).textContent)).toEqual(rows);
    if (rows.some(name => name === 'Retired inlet')) {
      expect(table.child(1).child(1).textContent).toBe(new Set<number>(decisions).has(2) ? '09:00' : '');
    }
  }
});

it('publishes only selected Word edits in DOCX after switching individual decisions', async () => {
  const source = readFileSync('tests/fixtures/native-docx/sample-revisions.docx');
  const file = new File([Uint8Array.from(source)], 'survey.docx');
  const proposal = await readChapter(file, true);
  const review = proposal.earlier!;
  const keepBoth = review.select(new Set([1]));
  const omitBoth = review.select(new Set([0]));
  for (const selected of [keepBoth, omitBoth]) {
    const book = await importManuscript(file, new AbortController().signal, [], selected);
    book.author = 'Survey team';
    const { blob } = await publication(book, 'docx');
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const xml = strFromU8(entries['word/document.xml']!);
    expect(xml).not.toMatch(/Mina Park|docx-revision-|<w:(?:del|ins)\b/u);
    const text = xml.replace(/<[^>]*>/gu, '');
    if (selected === keepBoth) expect(text).toContain('Keep the sealed, chilled bottles and the old labels.');
    else {
      expect(text).toContain('Keep the chilled bottles and the labels.');
      expect(text).not.toMatch(/sealed, |old labels/u);
    }
  }
});

it('restores the earlier Word formatting without changing the proposed chapter', async () => {
  const source = readFileSync('tests/fixtures/native-docx/format-review.docx');
  const result = await readChapter(new File([Uint8Array.from(source)], 'vials.docx'));
  expect(result.earlier?.edits).toEqual([expect.stringContaining('Changed formatting by Mina Park')]);
  const styles = (body: NodeJSON) => {
    const marks: string[] = [];
    schema.nodeFromJSON(body).descendants(node => {
      if (node.text === 'sterile vials') marks.push(...node.marks.map(mark => mark.type.name));
    });
    return marks;
  };
  expect(styles(result.chapter.body)).toEqual(expect.arrayContaining(['em', 'strong']));
  const earlier = styles(result.earlier!.chapter.chapter.body);
  expect(earlier).toContain('em');
  expect(earlier).not.toContain('strong');
});

it('opens Word manuscripts above 25 MiB and rejects oversized files before reading them', async () => {
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('Illustrated guide')])]);
  const parts = unzipSync(exportDOCX(doc).bytes);
  // A stored, unreferenced part exercises both archive checks without decoding a huge image.
  parts['word/media/unused.bin'] = new Uint8Array(25 * 1024 * 1024);
  const file = new File([Uint8Array.from(zipSync(parts, { level: 0 }))], 'guide.docx');
  const { chapter } = await readChapter(file, true);
  expect(schema.nodeFromJSON(chapter.body).textContent).toContain('Illustrated guide');
  const oversized = Object.defineProperty(file, 'size', { value: 64 * 1024 * 1024 + 1 });
  await expect(readChapter(oversized)).rejects.toThrow('64 MiB or smaller');
});

it('keeps split and whole-document Word direction choices independent', async () => {
  const doc = schema.node('doc', {}, [
    schema.node('heading', { level: 1, dir: 'rtl' }, [schema.text('المياه')]),
    schema.node('blockquote', {}, [schema.node('paragraph', { dir: 'rtl' }, [schema.text('المياه')])]),
    schema.node('heading', { level: 1, dir: 'ltr' }, [schema.text('Survey')]),
  ]);
  const file = new File([Uint8Array.from(exportDOCX(doc).bytes)], 'survey.docx');
  const { chapter, byHeading } = await readChapter(file);
  expect(chapter.direction).toBeUndefined();
  expect(chapter.body.content?.[1].content?.[0].attrs?.dir).toBe('rtl');
  expect(chapter.body.content?.[2].attrs?.dir).toBe('ltr');
  expect(byHeading.map(part => part.direction)).toEqual(['rtl', 'ltr']);
  expect(byHeading[0].body.content?.[1].content?.[0].attrs?.dir).toBeUndefined();
  expect(byHeading[1].body.content?.[0].attrs?.dir).toBeUndefined();
});

it.each(['ltr', undefined])('keeps paragraph direction local in a mixed Word chapter (%s)', async dir => {
  const doc = schema.node('doc', {}, [
    schema.node('heading', { level: 1, dir: 'rtl' }, [schema.text('المياه')]),
    schema.node('blockquote', {}, [schema.node('paragraph', { dir }, [schema.text('Station A')])]),
  ]);
  const file = new File([Uint8Array.from(exportDOCX(doc).bytes)], 'mixed.docx');
  const book = await importManuscript(file, new AbortController().signal);
  expect(book.sections[0].direction).toBeUndefined();
  expect(book.sections[0].body.content?.[0].attrs?.dir).toBe('rtl');
});

it('resolves inherited Word language without extending it to an untagged paragraph', async () => {
  const text = schema.node('paragraph', {}, [schema.text('First')]);
  const doc = schema.node('doc', {}, [text, schema.node('paragraph', {}, [schema.text('Second')])]);
  const files = unzipSync(exportDOCX(doc).bytes);
  files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']!).replace('</w:styles>',
    '<w:style w:type="character" w:styleId="Italian"><w:rPr><w:lang w:val="it-IT"/></w:rPr></w:style></w:styles>'));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']!).replace('<w:r><w:t>First',
    '<w:r><w:rPr><w:rStyle w:val="Italian"/></w:rPr><w:t>First'));
  const bytes = zipSync(files);
  expect(importDOCX(bytes, schema).blockProofingLanguages).toEqual(['it-IT', undefined]);
  const book = await importManuscript(new File([Uint8Array.from(bytes)], 'partial.docx'), new AbortController().signal);
  expect(book.sections[0].language).toBeUndefined();
  expect(book.importReports?.[0].notes.join(' ')).toContain('mixed or invalid Word proofing languages');
});

it('reports conflicting proofing declarations even when equally styled runs coalesce', async () => {
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('Hello')])]);
  const files = unzipSync(exportDOCX(doc, { proofingLanguage: 'en-GB' }).bytes);
  const body = strFromU8(files['word/document.xml']!);
  for (const lang of ['w:val="fr" w:bidi="fr" w:eastAsia="fr"', 'w:bidi="ar"', 'w:val="invalid_tag"']) {
    files['word/document.xml'] = strToU8(body.replace('Hello</w:t></w:r>',
      'Hello</w:t></w:r><w:r><w:rPr><w:lang ' + lang + '/></w:rPr><w:t>bonjour</w:t></w:r>'));
    const bytes = zipSync(files);
    const result = importDOCX(bytes, schema);
    expect(result.document.textContent).toBe('Hellobonjour');
    expect(result.blockProofingLanguages).toEqual([null]);
    const book = await importManuscript(new File([Uint8Array.from(bytes)], 'mixed.docx'), new AbortController().signal);
    expect(book.sections[0].language).toBeUndefined();
    expect(book.importReports?.[0].notes.join(' ')).toContain('mixed or invalid Word proofing languages');
  }
});

it('omits unrequested Word proofing metadata and refuses invalid language tags', () => {
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('Hello')])]);
  const files = unzipSync(exportDOCX(doc).bytes);
  for (const part of ['word/styles.xml', 'word/document.xml']) expect(strFromU8(files[part]!)).not.toContain('<w:lang');
  expect(() => exportDOCX(doc, { proofingLanguage: 'en_US' })).toThrow(RangeError);
  expect(() => exportDOCX(doc, { blockProofingLanguages: ['en"/>'] })).toThrow(RangeError);
  const japanese = unzipSync(exportDOCX(doc, { blockProofingLanguages: ['ja-JP'] }).bytes);
  expect(strFromU8(japanese['word/document.xml']!)).toContain('w:eastAsia="ja-JP"');
});

it('locates a repeated Word export warning in each affected section, including after reordering', async () => {
  const table: NodeJSON = { type: 'table', content: [{ type: 'table_row', content: [
    { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Depth' }] }] },
  ] }] };
  const chapter = (title: string) => ({
    ...section('chapter', title), body: { type: 'doc', content: [table, table] },
  });
  const first = chapter('Morning');
  const second = chapter('Evening');
  const book = { ...newBook(), title: 'Tides', author: 'Field team', sections: [second, section('chapter', 'Notes'), first] };
  const { warnings, locations } = await publication(book, 'docx');
  const message = warnings.find(text => text.includes('100% page-text-width DOCX preference'));
  expect(message).toBeDefined();
  expect([...(locations?.get(message!) ?? [])]).toEqual([second.id, first.id]);
});

it('distinguishes reopening a Studio book from explicitly splitting the same file at Heading 1', async () => {
  const book = newBook();
  book.title = 'Coastal observations';
  book.author = 'Survey team';
  const opening = section('front', 'Dedication');
  opening.omitTitle = true;
  opening.body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'To the crew' }] }] };
  const chapter = section('chapter', 'The estuary');
  chapter.titleFromHeading = true;
  chapter.body = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: chapter.title }] },
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Field notes' }] },
  ] };
  book.sections = [opening, chapter];
  const { blob } = await publication(book, 'docx');
  const file = new File([blob], 'survey.docx');
  const imported = await readChapter(file);
  expect(imported.byHeading.map(item => item.title)).toEqual([book.title, 'Contents', 'Field notes']);
  const restored = await importManuscript(file, new AbortController().signal);
  expect(restored.sections.map(item => item.title)).toEqual([book.title, 'Dedication', 'The estuary']);
  expect(restored.sections[1]).toMatchObject({ kind: 'front', omitTitle: true });
  expect(restored.sections[2].body.content).toHaveLength(2);
});

it('reopens authored Word outlines independently of heading levels and keeps edited contents visible', async () => {
  const book = newBook();
  book.title = 'River survey';
  book.author = 'Field team';
  const opening = section('front', 'Opening pages');
  opening.omitTitle = true;
  opening.body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'For the team' }] }] };
  const chapter = section('chapter', 'Findings');
  chapter.titleFromHeading = true;
  const heading = (level: number, id: number, text: string) => ({
    type: 'heading', attrs: { level }, content: [
      { type: 'html_anchor', attrs: { id: 'epub-bookmark-' + id } }, { type: 'text', text },
    ],
  });
  chapter.body = { type: 'doc', content: [heading(2, 1, 'Findings'), heading(1, 2, 'Depths')] };
  book.sections = [opening, chapter];
  book.contents = { title: 'Navigation', entries: [{ label: 'Results', target: 'epub-bookmark-1',
    children: [{ label: 'Water depth', target: 'epub-bookmark-2', children: [] }] }] };
  const reopen = (blob: Blob) => importManuscript(new File([blob], 'renamed.docx'), new AbortController().signal);
  const { blob } = await publication(book, 'docx');
  const first = await reopen(blob);
  // Writer reverses consecutive zero-width bookmarks at one destination.
  const writer = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const source = strFromU8(writer['word/document.xml']);
  const reordered = source.replace(/(<w:bookmarkStart [^>]+w:name="FountainTocChapter_\d+"\/><w:bookmarkEnd [^>]+\/>)(<w:bookmarkStart [^>]+\/><w:bookmarkEnd [^>]+\/>)/, '$2$1');
  expect(reordered).not.toBe(source);
  writer['word/document.xml'] = strToU8(reordered);
  for (const draft of [first, await reopen((await publication(first, 'docx')).blob),
    await reopen(new Blob([Uint8Array.from(zipSync(writer))]))]) {
    readBook(JSON.parse(JSON.stringify(draft)));
    expect(draft).toMatchObject({ title: book.title, author: book.author });
    expect(draft.sections.map(s => s.kind)).toEqual(['front', 'front', 'chapter']);
    expect(draft.sections[1]).toMatchObject({ omitTitle: true, title: 'Opening pages' });
    expect(draft.sections[2].body.content?.filter(n => n.type === 'heading')).toHaveLength(2);
    expect(draft.contents?.entries.find(item => item.label === 'Results')?.children[0].label).toBe('Water depth');
  }
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('</w:hyperlink>',
    '</w:hyperlink><w:r><w:t>Personal note</w:t></w:r>'));
  const changed = await reopen(new Blob([Uint8Array.from(zipSync(files))]));
  expect(changed.contents).toBeUndefined();
  expect(schema.nodeFromJSON(changed.sections[1].body).textContent).toContain('Personal note');
});

it('keeps Word contents in reading order when a section is added or moved out of its group', async () => {
  const source = makeEPUB({ layout: '<dc:creator>Field team</dc:creator>', contents: `<nav epub:type="toc"><h1>Contents</h1><ol>
    <li><a href="Text/observations.xhtml">Field observations</a><ol>
      <li><a href="Text/method.xhtml#procedure">Field procedure</a></li>
    </ol></li></ol></nav>` });
  const file = new File([Uint8Array.from(source)], 'field.epub', { type: 'application/epub+zip' });
  const book = newBook();
  await readEPUB(file, book, false);
  book.sections.splice(1, 0, section('chapter', 'Interlude'));
  const { blob } = await publication(book, 'docx');
  const { document } = importDOCX(await blob.arrayBuffer(), schema);
  const heading = document.content.findIndex(node => node.type.name === 'heading' && node.textContent === 'Contents');
  const rows = document.content.slice(heading + 1, heading + 4).filter(node => node.type.name === 'paragraph');
  expect(rows.map(node => node.textContent)).toEqual(['Field observations', 'Interlude', 'Field procedure']);
  expect(rows.map(node => (node.attrs.layout as { indentStart?: number } | undefined)?.indentStart ?? 0)).toEqual([0, 14, 14]);
  const link = rows[1].content.find(node => node.marks.some(mark => mark.type.name === 'link'));
  const bookmark = document.content.find(node => node.type.name === 'heading' && node.textContent === 'Interlude')
    ?.content.find(node => node.type.name === 'html_anchor');
  expect(bookmark?.attrs.id).toBeTruthy();
  expect(link?.marks.find(mark => mark.type.name === 'link')?.attrs.href).toBe('#' + bookmark?.attrs.id);

  book.sections.reverse();
  const reordered = await publication(book, 'docx');
  expect(reordered.warnings).toEqual(expect.arrayContaining([expect.stringContaining('Some nested contents entries moved to a higher level')]));
  const reloaded = importDOCX(await reordered.blob.arrayBuffer(), schema).document;
  const contents = reloaded.content.findIndex(node => node.type.name === 'heading' && node.textContent === 'Contents');
  const entries = reloaded.content.slice(contents + 1, contents + 4);
  expect(entries.map(node => node.textContent)).toEqual(['Field procedure', 'Interlude', 'Field observations']);
  expect(entries.map(node => (node.attrs.layout as { indentStart?: number } | undefined)?.indentStart ?? 0)).toEqual([0, 0, 0]);
});

it('validates custom project paper in the preview and Word units', () => {
  const book = newBook();
  const customPaper = { unit: 'mm' as const, width: 140, height: 210, marginTop: 10, marginRight: 16, marginBottom: 20, marginLeft: 24 };
  const saved = readBook({ ...book, printSize: 'custom', customPaper });
  expect(bookPrintSetup(saved)).toMatchObject({
    size: { width: 140, height: 210 }, margins: { top: 10, right: 16, bottom: 20, left: 24 },
    word: { width: 396.85, height: 595.3, marginTop: 28.35, marginRight: 45.35, marginBottom: 56.7, marginLeft: 68.05 },
  });
  expect(() => readBook({ ...book, printSize: 'custom' })).toThrow('Invalid custom paper setup');
  expect(() => readBook({ ...saved, customPaper: { ...customPaper, width: 40.001 } })).toThrow('Invalid custom paper setup');
  expect(() => readBook({ ...saved, customPaper: { ...customPaper, height: 559 } })).toThrow('Invalid custom paper setup');
});

it.each(['number', 'page-of-total'] as const)('reopens continuous %s Word numbering and keeps custom contents', async format => {
  let book = newBook();
  book.title = 'The river';
  book.author = 'J. Moss';
  book.pageNumbering = { format, position: 'outside', firstPage: false };
  book.sections = [
    { ...section('front', 'Dedication'), omitFromContents: true },
    { ...section('front', 'Introduction'), contentsLabel: 'Before the journey' },
    section('chapter', 'Headwaters'),
  ];
  for (let pass = 0; pass < 2; pass++) {
    const { blob } = await publication(book, 'docx');
    book = await importManuscript(new File([blob], 'download.docx'), new AbortController().signal);
    expect(book.sections.map(part => part.title)).toEqual(['The river', 'Dedication', 'Introduction', 'Headwaters']);
    expect(book.title).toBe('The river');
    expect(book.author).toBe('J. Moss');
    expect(book.sections.map(part => part.kind)).toEqual(['front', 'front', 'front', 'chapter']);
    expect(book.sections[0].titlePage).toBe(true);
    expect(book.sections[1].omitFromContents).toBe(true);
    expect(book.sections[2].contentsLabel).toBe('Before the journey');
    expect(book.pageNumbering).toEqual({ format, position: 'outside', firstPage: false });
    readBook(JSON.parse(JSON.stringify(book)));
  }
});

it('keeps author additions to Word contents instead of rebuilding over them', async () => {
  const book = { ...newBook(), title: 'Guide', author: 'Survey team' };
  const { blob } = await publication(book, 'docx');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']);
  files['word/document.xml'] = strToU8(xml.replace('</w:hyperlink>', '</w:hyperlink><w:r><w:t>See also the appendix.</w:t></w:r>'));
  const reopened = await importManuscript(new File([Uint8Array.from(zipSync(files))], 'edited.docx'), new AbortController().signal);
  const contents = reopened.sections.find(part => part.title === 'Contents')!;
  expect(schema.nodeFromJSON(contents.body).textContent).toContain('See also the appendix.');
  expect(reopened.importReports?.[0].notes.join(' ')).toContain('duplicate title or contents');
});

it('retains a title-page cover through Word without guessing from alt text or duplicating the image', async () => {
  const book = newBook();
  book.title = 'River survey';
  book.author = 'Field team';
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]).toString('base64');
  book.coverImage = src;
  const title = section('front', book.title);
  title.titlePage = title.titleFromHeading = true;
  title.body = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: book.title }] },
    { type: 'paragraph', content: [{ type: 'inline_image', attrs: { src, alt: 'River at dusk' } }] },
  ] };
  book.sections.unshift(title);
  const reopen = (blob: Blob) => importManuscript(new File([blob], 'book.docx'), new AbortController().signal);
  const { blob } = await publication(book, 'docx');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  expect(Object.keys(files).filter(path => path.startsWith('word/media/'))).toHaveLength(1);
  const restored = await reopen(blob);
  expect(restored.coverImage).toBe(src);
  expect(JSON.stringify(restored.sections[0])).toContain('River at dusk');
  delete restored.coverImage;
  expect((await reopen((await publication(restored, 'docx')).blob)).coverImage).toBeUndefined();
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/FountainCover_[0-9a-f]{24}/, 'FountainCover_' + '0'.repeat(24)));
  const changed = await reopen(new Blob([Uint8Array.from(zipSync(files))]));
  expect(changed.coverImage).toBeUndefined();
  expect(changed.importReports?.[0].notes.join(' ')).toContain('Choose a cover');
});

it('recovers a separate Word cover without adding a chapter or re-encoding the artwork', async () => {
  const book = newBook();
  book.title = 'Light on the water';
  book.author = 'J. Moss';
  book.coverImage = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]).toString('base64');
  const { blob } = await publication(book, 'docx');
  const reopened = await importManuscript(new File([blob], 'download.docx'), new AbortController().signal);
  expect(reopened.coverImage).toBe(book.coverImage);
  expect(reopened.sections.map(part => part.title)).toEqual([book.title, 'Chapter 1']);
  expect(reopened.sections[0].titlePage).toBe(true);
  expect(reopened.pageNumbering).toBeUndefined();
});

// LibreOffice Writer 24.2.7.2 opened the Studio exports, appended a sentence
// to the last chapter via UNO and saved each as Office Open XML Text.
it.each(['field-guide', 'roman-walks'])('reopens Writer-edited %s without duplicated opening pages', async sample => {
  const bytes = readFileSync('tests/fixtures/native-docx/writer-' + sample + '.docx');
  const book = await importManuscript(new File([Uint8Array.from(bytes)], 'edited.docx'), new AbortController().signal);
  const roman = sample === 'roman-walks';
  expect(book.title).toBe(roman ? 'Harbour walks' : 'A field guide to the coast');
  expect(book.author).toBe(roman ? 'S. Walker' : 'Survey team');
  expect(book.sections.map(part => part.kind)).toEqual(roman ?
    ['front', 'front', 'front', 'chapter', 'chapter'] : ['front', 'chapter']);
  expect(book.sections[0].titlePage).toBe(true);
  expect(book.wordPaper?.width).toBe(roman ? 419.55 : 595.3);
  expect(book.pageNumbering).toEqual({ format: roman ? 'roman-front' : 'page-of-total',
    firstPage: false, position: roman ? 'center' : 'outside' });
  expect(schema.nodeFromJSON(book.sections.at(-1)!.body).textContent).toContain('Check the tide before leaving.');
  readBook(JSON.parse(JSON.stringify(book)));
});

it.each(['different text', 'locked field', 'other field'])('keeps distinct Writer footers separate for %s', change => {
  const files = unzipSync(readFileSync('tests/fixtures/native-docx/writer-roman-walks.docx'));
  for (const path of ['word/footer2.xml', 'word/footer5.xml']) {
    const source = strFromU8(files[path]);
    const changed = change === 'different text' ? source.replace('<w:t>2</w:t>', '<w:t>2</w:t><w:t>Draft</w:t>')
      : change === 'locked field' ? source.replace('w:fldCharType="begin"', 'w:fldCharType="begin" w:fldLock="1"')
      : source.replace(' PAGE ', ' MERGEFIELD number ');
    files[path] = strToU8(changed);
  }
  const result = importDOCX(zipSync(files), schema);
  expect(result.romanFrontMatterBlocks).toBeUndefined();
  expect(result.report.issues.some(issue => issue.code === 'section-templates-not-imported')).toBe(true);
});

// Book Studio's Expedition report from the browser subheadings test, opened
// and resaved as Office Open XML Text by LibreOffice Writer 24.2.7.2.
it('keeps distinct destinations for repeated headings through a Writer save', async () => {
  const source = new Uint8Array(readFileSync('tests/fixtures/native-docx/writer-expedition.docx'));
  const open = (blob: Blob) => importManuscript(new File([blob], 'expedition.docx'), new AbortController().signal);
  const book = await open(new Blob([source]));
  expect(book.sections).toMatchObject([
    { title: 'Expedition report', titlePage: true },
    { title: 'Field work', contentsLabel: 'Field', listHeadings: true },
  ]);
  const { blob } = await publication(book, 'docx');
  const reopened = await open(blob);
  expect(reopened.sections).toHaveLength(2);
  expect(reopened.sections[1]).toMatchObject({ listHeadings: true, contentsLabel: 'Field' });
  const headings = reopened.sections[1].body.content!.filter(n => n.type === 'heading');
  expect(headings.map(n => schema.nodeFromJSON(n).textContent)).toEqual(['Field work', 'Readings', 'Water & air', 'Readings']);
  const targets = headings.map(n => n.content![0].attrs?.id);
  expect(new Set(targets).size).toBe(4);

  // Exchanging the two identically labelled links changes their meaning.
  // The contents must remain editable rather than silently regenerating them.
  const files = unzipSync(source);
  const xml = strFromU8(files['word/document.xml']);
  const swapped = xml.replace(/w:anchor="FountainBookmark_([13])"/gu,
    (_, id) => 'w:anchor="FountainBookmark_' + (id === '1' ? '3' : '1') + '"');
  expect(swapped).not.toBe(xml);
  files['word/document.xml'] = strToU8(swapped);
  const custom = await open(new Blob([new Uint8Array(zipSync(files))]));
  expect(custom.sections.map(s => s.title)).toEqual(['Expedition report', 'Contents', 'Field work']);
});

it('keeps EPUB title bookmarks while updating a shared byline without guessing author boundaries', () => {
  const book = newBook();
  book.title = 'Updated title';
  book.author = 'Lee, Robin';
  book.additionalAuthors = 'Mira Day';
  const bookmark = { type: 'html_anchor', attrs: { id: 'opening' } };
  const page = section('front', 'Old title');
  page.titlePage = page.titleFromHeading = true;
  page.body = { type: 'doc', content: [
    { type: 'heading', content: [bookmark, { type: 'text', text: 'Old title' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Robin' }] },
  ] };
  book.sections.unshift(page);
  expect(titlePageUpdate(book, 'from-page')).toBeUndefined();
  const { changes } = titlePageUpdate(book)!.plan();
  expect(changes).toHaveLength(1);
  const blocks = changes[0].after.body.content!;
  expect(blocks[0].content).toEqual([bookmark, { type: 'text', text: book.title }]);
  expect(blocks[1].content![0].text).toBe('Lee, Robin, Mira Day');
  expect(page.body.content![0].content![1].text).toBe('Old title');
});

it('retains Word title styling and custom headers when applying revised book details', async () => {
  const open = (blob: Blob) => importManuscript(new File([blob], 'guide.docx'), new AbortController().signal);
  const book = await open(new Blob([new Uint8Array(readFileSync('tests/fixtures/native-docx/writer-field-guide.docx'))]));
  expect(titlePageUpdate(book)).toBeUndefined();
  book.title = 'Coastal paths';
  book.author = 'Shore team';
  const header = (nodes: NodeJSON[]) => nodes.find(n => n.type === 'page_header' && n.attrs?.variant === 'even')!;
  const even = header(book.sections.flatMap(s => s.body.content ?? []));
  even.content![0].content![0].text = 'Private copy';
  const update = titlePageUpdate(book)!.plan();
  expect(update.headers).toBe(1);
  const original = book.sections[0].body.content![0];
  book.sections = book.sections.map(part => update.changes.find(change => change.before === part)?.after ?? part);
  expect(original.content![0].text).toBe('A field guide to the coast');
  expect(book.sections[0].body.content![0].content![0].marks).toEqual(original.content![0].marks);
  expect(titlePageUpdate(book)).toBeUndefined();
  const reopened = await open((await publication(book, 'docx')).blob);
  expect(reopened.title).toBe(book.title);
  expect(reopened.author).toBe(book.author);
  expect(header(reopened.sections.flatMap(s => s.body.content ?? [])).content![0].content![0].text).toBe('Private copy');
  book.author = 'Next author';
  book.sections[0].body.content![1].content![0].marks = [{ type: 'link', attrs: { href: 'https://example.org' } }];
  expect(titlePageUpdate(book)).toBeUndefined();
});

it('takes the manuscript title from Word without promoting the file creator or renaming an inserted chapter', async () => {
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('A shoreline')])]);
  const properties = { title: 'Sea & sky', creator: 'Office account', description: 'Travel notes' };
  const file = new File([Uint8Array.from(exportDOCX(doc, properties).bytes)], 'draft-3.docx');
  const book = await importManuscript(file, new AbortController().signal);
  expect(book).toMatchObject({ title: properties.title, author: '', description: properties.description });
  expect(JSON.stringify(book)).not.toContain(properties.creator);
  const chapter = await readChapter(file);
  expect(chapter.properties).toBeUndefined();
  expect(chapter.chapter.title).toBe('draft-3');
});

it('keeps separate Word publishing details through reopening without rewriting the printed page', async () => {
  const bytes = new Uint8Array(readFileSync('tests/fixtures/native-docx/writer-field-guide.docx'));
  const open = (blob: Blob) => importManuscript(new File([blob], 'guide.docx'), new AbortController().signal);
  const book = await open(new Blob([bytes]));
  book.title = 'Coasts & islands';
  book.author = 'Field research group';
  book.language = 'en-GB';
  book.description = 'Wind & water.\nA <coastal> guide.';
  const { blob } = await publication(book, 'docx');
  const reopened = await open(blob);
  expect(reopened).toMatchObject({ title: book.title, author: book.author, description: book.description, language: book.language });
  expect(reopened.sections[0].title).toBe('A field guide to the coast');
  expect(reopened.importReports?.[0].notes.join(' ')).toContain('Word properties differ');
  expect(titlePageUpdate(reopened)?.author).toBe('Survey team');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const rels = strFromU8(files['_rels/.rels']);
  files['_rels/.rels'] = strToU8(rels.replace('/package/2006/relationships/metadata/core-properties',
    '/officedocument/2006/relationships/metadata/core-properties'));
  expect(await open(new Blob([Uint8Array.from(zipSync(files))]))).toMatchObject({ title: book.title, author: book.author });
  files['_rels/.rels'] = strToU8(rels);
  const xml = strFromU8(files['docProps/core.xml']);
  for (const bad of [xml.replace('</dc:title>', '</dc:title><dc:title>Other</dc:title>'), 'x'.repeat(1024 * 1024 + 1)]) {
    files['docProps/core.xml'] = strToU8(bad);
    const fallback = await open(new Blob([Uint8Array.from(zipSync(files))]));
    expect(fallback.title).toBe('A field guide to the coast');
    expect(fallback.author).toBe('Survey team');
    expect(fallback.importReports?.[0].notes.join(' ')).toContain('properties could not be read');
  }
});

it('publishes the edited title page in Word metadata after adopting it', async () => {
  const bytes = new Uint8Array(readFileSync('tests/fixtures/native-docx/writer-field-guide.docx'));
  const book = await importManuscript(new File([bytes], 'guide.docx'), new AbortController().signal);
  const page = book.sections[0];
  page.title = page.body.content![0].content![0].text = 'North coast';
  page.body.content![1].content![0].text = 'Shore team';
  const update = titlePageUpdate(book, 'from-page')!;
  const { changes, headers } = update.plan();
  expect(headers).toBe(2);
  const revised = { ...book, title: update.title, author: update.author,
    sections: book.sections.map(part => changes.find(change => change.before === part)?.after ?? part) };
  expect(revised.sections[0]).toBe(page);
  const { blob } = await publication(revised, 'docx');
  const archive = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const metadata = strFromU8(archive['docProps/core.xml']);
  expect(metadata).toContain('North coast');
  expect(metadata).toContain('Shore team');
  expect(metadata).not.toContain('Survey team');
  expect(metadata).not.toContain('A field guide to the coast');
});

it('keeps the decimal restart at chapter one after a tracked join in the preface', async () => {
  const book = newBook();
  book.title = 'The estuary';
  book.author = 'Field team';
  book.pageNumbering = { format: 'roman-front', position: 'outside', firstPage: false };
  const preface = section('front', 'Preface');
  preface.body = { type: 'doc', content: ['Join this ', 'sentence.', 'Afterwards.'].map(text =>
    ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
  book.sections = [preface, section('chapter', 'The tidal basin')];
  const { blob } = await publication(book, 'docx');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']!);
  const start = xml.lastIndexOf('<w:p>', xml.indexOf('Join this '));
  expect(start).toBeGreaterThan(0);
  const marker = '<w:pPr><w:rPr><w:del w:id="5" w:author="Sam"/></w:rPr></w:pPr>';
  files['word/document.xml'] = strToU8(xml.slice(0, start) +
    xml.slice(start).replace(/^<w:p>(?:<w:pPr>.*?<\/w:pPr>)?/u, '<w:p>' + marker));
  const file = new File([Uint8Array.from(zipSync(files))], 'estuary.docx');
  const proposal = await readChapter(file, true);
  expect(proposal.earlier?.edits).toHaveLength(1);
  for (const selected of [proposal, proposal.earlier!.chapter]) {
    const reopened = await importManuscript(file, new AbortController().signal, [], selected);
    expect(reopened.pageNumbering).toEqual(book.pageNumbering);
    expect(reopened.sections.map(part => part.kind)).toEqual(['front', 'front', 'chapter']);
    expect(reopened.sections[2].title).toBe('The tidal basin');
    const paragraphs = schema.nodeFromJSON(reopened.sections[1].body).content.map(node => node.textContent);
    expect(paragraphs.includes('Join this sentence.')).toBe(selected === proposal);
  }
});

it('reopens a Roman Word manuscript twice without multiplying its title or contents', async () => {
  let book = newBook();
  book.title = 'The estuary';
  book.author = 'Field team';
  book.pageNumbering = { format: 'roman-front', position: 'outside', firstPage: false };
  book.runningHeaders = { even: 'author', odd: 'title', firstPage: false };
  book.sections = [section('front', 'Preface'), section('chapter', 'The tidal basin')];
  for (let pass = 0; pass < 2; pass++) {
    const { blob } = await publication(book, 'docx');
    book = await importManuscript(new File([blob], 'water.docx'), new AbortController().signal);
    expect(book.title).toBe('The estuary');
    expect(book.author).toBe('Field team');
    expect(book.sections.map(part => part.kind)).toEqual(['front', 'front', 'chapter']);
    expect(book.sections[0].titlePage).toBe(true);
    expect(book.sections[2].title).toBe('The tidal basin');
    expect(book.sections[2].body.content?.[0].content?.filter(node => node.type === 'html_anchor')).toHaveLength(1);
    expect(book.pageNumbering).toEqual({ format: 'roman-front', position: 'outside', firstPage: false });
    expect(book.sections.flatMap(part => part.body.content ?? []).filter(node => node.type === 'page_header')).toHaveLength(3);
    readBook(JSON.parse(JSON.stringify(book)));
  }
});

it('uses subtractive Roman numerals up to the first chapter and restarts there', () => {
  expect([1, 4, 9, 14, 39, 44, 49, 99, 100, 101, 110].map(sheet => printedNumber(sheet, 100)))
    .toEqual(['i', 'iv', 'ix', 'xiv', 'xxxix', 'xliv', 'xlix', 'xcix', '1', '2', '11']);
});

it('resolves running headers from current book details and respects existing headers', () => {
  const settings = { even: 'none', odd: 'title', firstPage: true } as const;
  const book = readBook({ ...newBook(), title: 'Coastal notes', runningHeaders: settings });
  const original = withRunningHeaders([], book);
  expect(original.map(node => [node.attrs?.variant, node.content?.[0].content?.[0].text]))
    .toEqual([['default', 'Coastal notes'], ['even', undefined]]);
  const edited = { ...book, title: 'Revised notes' };
  expect(withRunningHeaders([], edited)[0].content?.[0].content?.[0].text).toBe('Revised notes');
  expect(withRunningHeaders(original, edited)).toBe(original);
  expect(() => readBook({ ...book, runningHeaders: { ...settings, odd: 'missing' } })).toThrow('Invalid running header');
});

it('adds book page numbers without changing the original running text or duplicating imported numbers', () => {
  const footer = (variant: string, text: string): NodeJSON => ({ type: 'page_footer', attrs: { variant },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const originals = [footer('default', 'Standard footer'), footer('first', 'Publication credit'), footer('even', 'Even-page footer')];
  const options = { position: 'outside', firstPage: false, format: 'page-of-total' } as const;
  const output = publicationTemplates(originals, options);
  expect(output.map(node => node.content?.[0].content?.[0].text))
    .toEqual(['Standard footer', 'Publication credit', 'Even-page footer']);
  expect(output.map(node => node.content?.at(-1)?.attrs?.align)).toEqual(['right', undefined, 'left']);
  expect(originals.every(node => node.content?.length === 1)).toBe(true);
  expect(publicationTemplates(output, options)).toBe(output);
  expect(() => readBook({ ...newBook(), pageNumbering: { ...options, position: 'near' } })).toThrow('Invalid page numbering settings');
});

it.each([[23, 24, .375], [150, 150, .375], [151, 152, .5], [301, 302, .625], [501, 502, .75], [701, 702, .875]])(
  'checks the paperback inside margin for %i physical sheets', (sheets, pages, inside) => {
    const margins = { top: 24, bottom: 24, left: inside * 96, right: 24 };
    expect(paperbackMarginCheck(sheets, margins, true)).toEqual({ pages, issues: [] });
    expect(paperbackMarginCheck(sheets, margins)).toEqual({ pages, issues: [`Inside margin must be at least ${inside} in.`] });
  },
);

it('reports invalid paperback page counts and edges independently of the inside margin', () => {
  const margins = { top: 24, bottom: 23, left: 84, right: 23 };
  expect(paperbackMarginCheck(24, margins, true).issues).toEqual([
    'Outside margin must be at least 0.25 in.', 'Bottom margin must be at least 0.25 in.',
  ]);
  expect(paperbackMarginCheck(22, margins, true).issues[0]).toMatch(/at least 24 pages/);
  expect(paperbackMarginCheck(829, margins, true)).toMatchObject({ pages: 830, issues: [expect.stringContaining('828 pages')] });
  expect(() => readBook({ ...newBook(), printScope: 'unknown' })).toThrow('Invalid print contents.');
});

it('reports when imported Word geometry cannot be used for the book preview', async () => {
  const pageSettings = { unit: 'pt', width: 720, height: 504,
    marginTop: 36, marginRight: 54, marginBottom: 48, marginLeft: 72, gutter: 18 };
  const source = schema.nodeFromJSON({ type: 'doc', attrs: { pageSettings }, content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'The original Word file has a binding gutter.' }] },
  ] });
  const { bytes } = exportDOCX(source);
  const file = new File([Uint8Array.from(bytes)], 'binding.docx');
  const book = await importManuscript(file, new AbortController().signal);
  expect(book.wordPaper).toBeUndefined();
  expect(book.sections[0].body.attrs?.pageSettings).toMatchObject(pageSettings);
  expect(book.importReports).toEqual([{ filename: 'binding.docx', notes: expect.arrayContaining([
    expect.stringContaining('incomplete or unsupported page dimensions or margins'),
  ]) }]);
});

it('accepts older project files and rejects malformed saved import notes', () => {
  const legacy = newBook();
  expect(readBook(legacy).importReports).toBeUndefined();
  expect(() => readBook({ ...legacy, importReports: [{ filename: 'source.epub', notes: [42] }] }))
    .toThrow('Invalid manuscript import notes.');
});

it('keeps headings connected by a shared Word footnote in one editable section', async () => {
  const heading = (text: string) => schema.node('heading', { level: 1 }, [schema.text(text)]);
  const reference = (id: string) => schema.node('paragraph', {}, [schema.text('Reading'), schema.node('footnote_reference', { id })]);
  const definition = (id: string, text: string) => schema.node('footnote_definition', { id }, [schema.node('paragraph', {}, [schema.text(text)])]);
  const source = schema.node('doc', {}, [
    heading('Harbour'), reference('1'), heading('East bank'), reference('1'),
    heading('Offshore'), reference('2'), definition('1', 'Shared harbour note.'), definition('2', 'Offshore note.'),
  ]);
  const file = new File([Uint8Array.from(exportDOCX(source).bytes)], 'survey.docx');
  const book = await importManuscript(file, new AbortController().signal);
  expect(book.sections.map(section => section.title)).toEqual(['Harbour', 'Offshore']);
  expect(book.importReports).toEqual([{ filename: 'survey.docx', notes: expect.arrayContaining([
    expect.stringContaining('Headings connected by a shared footnote'),
  ]) }]);
  const [harbour, offshore] = book.sections.map(section => schema.nodeFromJSON(section.body));
  expect(harbour.textContent).toContain('East bank');
  const footnotes = inspectFootnotes(harbour);
  expect(footnotes.issues).toEqual([]);
  expect(footnotes.references.map(note => note.id)).toEqual(['1', '1']);
  expect(footnotes.definitions.map(note => note.id)).toEqual(['1']);
  expect(inspectFootnotes(offshore).issues).toEqual([]);
  expect(offshore.content.at(-1)?.textContent).toBe('Offshore note.');
});
