import { withDOCXExportDefaults } from './fixtures/docx-page-defaults';
import { imagePath, makeEPUB } from './fixtures/epub-fixture';
import { unzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { Schema } from '../src/core';
import { exportDOCX, importDOCX } from '../src/docx';
import { ServerHTMLImporter } from '../src/html/server';
import { StarterKit } from '../src/extensions';
import { composeExtensions, createEditor, createMathExtension } from '../src';

const schema = new Schema(StarterKit.schema);
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const ONE_PIXEL_DATA_URL = `data:image/png;base64,${ONE_PIXEL_PNG}`;

it('reads only opted-in, internal Word properties and keeps them separate from the manuscript', () => {
  const properties = { title: 'Sea & sky', creator: 'Office account', description: 'Part 1\n<Notes>' };
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('First page')])]);
  const { bytes } = exportDOCX(doc, properties);
  expect(importDOCX(bytes, schema).coreProperties).toBeUndefined();
  const read = (data: Uint8Array) => importDOCX(data, schema, { includeCoreProperties: true });
  const result = read(bytes);
  expect(result.coreProperties).toEqual(properties);
  expect(JSON.stringify(result.document.toJSON())).not.toContain(properties.creator);
  const parts = unzipSync(bytes);
  const rels = strFromU8(parts['_rels/.rels']!);
  for (const target of ['TargetMode="External" Target="docProps/core.xml"', 'Target="../docProps/core.xml"']) {
    const bad = read(zipSync({ ...parts, '_rels/.rels': strToU8(rels.replace('Target="docProps/core.xml"', target)) }));
    expect(bad.coreProperties).toBeUndefined();
    expect(bad.report.issues.some(issue => issue.code === 'invalid-core-properties')).toBe(true);
    expect(bad.document.toJSON()).toEqual(result.document.toJSON());
  }
});

it('rejects illegal XML in Word text, metadata and drawing descriptions without changing valid Unicode', () => {
  const doc = (text: string) => schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text(text)])]);
  for (const character of ['\u0000', '\u000b', '\u001f', '\ud83d', '\udfff', '\ufffe', '\uffff']) {
    const code = 'U+' + character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
    expect(() => exportDOCX(doc('A' + character + 'B'))).toThrow(code);
    expect(() => exportDOCX(doc('Text'), { creator: 'A' + character + 'B' })).toThrow(code);
  }
  const picture = schema.node('image_super', { src: ONE_PIXEL_DATA_URL, alt: 'Map\u0002legend' });
  expect(() => exportDOCX(schema.node('doc', {}, [picture]))).toThrow('U+0002');
  const valid = 'A\u00a0& <B> \u{1f438}\u200d\u{1f30d} e\u0301';
  expect(importDOCX(exportDOCX(doc(valid)).bytes, schema).document.textContent).toBe(valid);
});

it('keeps directional runs editable and restores isolation around the current Word contents', () => {
  const original = ServerHTMLImporter.parse('<p>Before <bdi dir="rtl">ABC <strong>Badge</strong><br>'
    + '<bdi dir="auto"><a href="https://example.org/">Visit</a></bdi></bdi> after.</p>', schema);
  const exported = exportDOCX(original);
  expect(exported.report.issues.filter(issue => issue.code === 'inline-fallback').map(issue => issue.path))
    .toEqual([[0, 1, 3], [0, 1]]);
  const parts = unzipSync(exported.bytes);
  const xml = strFromU8(parts['word/document.xml']!);
  expect(xml).toContain('<w:hyperlink ');
  expect(xml).toContain('<w:br/>');
  expect(xml).not.toContain('<w:dir ');
  const reopen = (source: string) => importDOCX(zipSync({ ...parts, 'word/document.xml': strToU8(source) }), schema);
  const edited = reopen(xml.replace('Badge', 'Updated'));
  const phrase = edited.document.child(0).child(1);
  expect(phrase.attrs.dir).toBe('rtl');
  expect(phrase.child(1).text).toBe('Updated');
  expect(phrase.child(1).marks.map(mark => mark.type.name)).toContain('strong');
  expect(phrase.child(2).type.name).toBe('hard_break');
  expect(phrase.child(3).attrs.dir).toBe('auto');
  expect(phrase.child(3).child(0).marks.find(mark => mark.type.name === 'link')?.attrs.href).toBe('https://example.org/');
  const unknown = reopen(xml.replaceAll('inline-direction:', 'unknown:'));
  expect(unknown.document.textContent).toBe(original.textContent);
  expect(unknown.report.issues.some(issue => issue.code === 'content-control-unwrapped')).toBe(true);
});

it('round-trips native optional and nonbreaking hyphens as marked Unicode text', () => {
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:foreign="urn:foreign"><w:body>'
    + '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>non</w:t><w:noBreakHyphen/><w:t>breaking</w:t><w:tab/>'
    + '<w:t>op</w:t><w:softHyphen/><w:t>tional</w:t><foreign:noBreakHyphen/><foreign:softHyphen/><w:t xml:space="preserve">-end </w:t></w:r></w:p>'
    + '</w:body></w:document>';
  const original = importDOCX(zipSync({ 'word/document.xml': strToU8(xml) }), schema).document;
  const text = 'non\u2011breaking\top\u00adtional-end ';
  expect(original.child(0).child(0).toJSON()).toMatchObject({ type: 'text', text, marks: [{ type: 'strong' }] });

  const exported = exportDOCX(original);
  const native = strFromU8(unzipSync(exported.bytes)['word/document.xml']!);
  expect(native).toContain('<w:noBreakHyphen/>');
  expect(native).toContain('<w:softHyphen/>');
  expect(native).toContain('<w:t xml:space="preserve">tional-end </w:t>');
  expect(native).not.toMatch(/[\u00ad\u2011]/u);
  const reopened = importDOCX(exported.bytes, schema).document.child(0).child(0);
  expect(reopened.text).toBe(text);
  expect(reopened.marks.map(mark => mark.type.name)).toContain('strong');
});

function documentFixture() {
  const strong = schema.marks.strong.create();
  const em = schema.marks.em.create();
  const link = schema.marks.link.create({ href: 'https://example.com/guide', title: '', target: '_blank' });
  return schema.node('doc', {}, [
    schema.node('heading', { level: 2, align: 'center' }, [schema.text('Release brief', [strong])]),
    schema.node('paragraph', { align: 'left' }, [
      schema.text('Portable '),
      schema.text('Word', [em, link]),
      schema.text(' interchange.'),
    ]),
    schema.node('bullet_list', {}, [
      schema.node('list_item', {}, [schema.node('paragraph', {}, [schema.text('First point')])]),
      schema.node('list_item', {}, [
        schema.node('paragraph', {}, [schema.text('Second point')]),
        schema.node('ordered_list', { start: 1 }, [
          schema.node('list_item', {}, [schema.node('paragraph', {}, [schema.text('Nested point')])]),
        ]),
      ]),
    ]),
    schema.node('blockquote', {}, [schema.node('paragraph', {}, [schema.text('Review this claim.')])]),
    schema.node('table', {}, [
      schema.node('table_row', {}, [
        schema.node('table_header', { colspan: 1, rowspan: 1, colwidth: null, background: '', scope: 'col' }, [schema.node('paragraph', {}, [schema.text('Name')])]),
        schema.node('table_header', { colspan: 1, rowspan: 1, colwidth: null, background: '', scope: 'col' }, [schema.node('paragraph', {}, [schema.text('State')])]),
      ]),
      schema.node('table_row', {}, [
        schema.node('table_cell', { colspan: 1, rowspan: 1, colwidth: null, background: '' }, [schema.node('paragraph', {}, [schema.text('DOCX')])]),
        schema.node('table_cell', { colspan: 1, rowspan: 1, colwidth: null, background: '' }, [schema.node('paragraph', {}, [schema.text('Ready')])]),
      ]),
    ]),
  ]);
}

describe('DOCX interchange', () => {
  it('optionally omits only the live editor’s untouched trailing typing paragraph', () => {
    const editor = createEditor({ schema: StarterKit.schema, plugins: StarterKit.plugins, content: documentFixture().toJSON() });
    try {
      const mounted = editor.state.doc;
      const last = mounted.childCount - 1;
      expect(mounted.child(last - 1).type.name).toBe('table');
      expect(mounted.child(last).type.name).toBe('paragraph');
      const reopen = (doc: typeof mounted, omitTrailingCaret = true) =>
        importDOCX(exportDOCX(doc, { omitTrailingCaret }).bytes, schema).document;
      const output = exportDOCX(mounted, { omitTrailingCaret: true });
      expect(output.report.issues).toContainEqual(expect.objectContaining({
        code: 'automatic-trailing-paragraph-omitted', severity: 'info', path: [last],
      }));
      expect(reopen(mounted).content.at(-1)?.type.name).toBe('table');
      expect(reopen(mounted, false).content.at(-1)?.type.name).toBe('paragraph');
      expect(reopen(schema.nodeFromJSON(mounted.toJSON())).content.at(-1)?.type.name).toBe('paragraph');
      expect(editor.state.doc).toBe(mounted);
      editor.dispatch(editor.state.createTransaction().insertText([last, 0], 0, 'Typed after the table.'));
      expect(reopen(editor.state.doc).content.at(-1)?.textContent).toBe('Typed after the table.');
    } finally { editor.destroy(); }
  });

  it('reads independently authored numbering overrides with instance isolation and override precedence', () => {
    const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const numbering = `<w:numbering xmlns:w="${ns}"><w:abstractNum w:abstractNumId="8"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="77"><w:abstractNumId w:val="8"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="7"/></w:lvlOverride></w:num><w:num w:numId="88"><w:abstractNumId w:val="8"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="0"/><w:lvl w:ilvl="0"><w:start w:val="4"/></w:lvl></w:lvlOverride></w:num></w:numbering>`;
    const body = [['77', 'Release'], ['77', 'Verify'], ['88', 'Prepare']].map(([id, text]) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`).join('');
    const result = importDOCX(zipSync({ 'word/numbering.xml': strToU8(numbering),
      'word/document.xml': strToU8(`<w:document xmlns:w="${ns}"><w:body>${body}</w:body></w:document>`),
    }), schema).document;
    expect(result.content.map(node => ({ start: node.attrs.start, text: node.textContent }))).toEqual([
      { start: 7, text: 'ReleaseVerify' }, { start: 0, text: 'Prepare' },
    ]);
  });

  it('allocates independent numbering inside separate table cells', () => {
    const p = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const original = schema.node('doc', {}, [schema.node('table', {}, [schema.node('table_row', {}, [0, 5].map(start =>
      schema.node('table_cell', { background: '' }, [schema.node('ordered_list', { start }, [schema.node('list_item', {}, [p('Check')])])]),
    ))])]);
    expect(importDOCX(exportDOCX(original).bytes, schema).document.toJSON()).toEqual(withDOCXExportDefaults(original.toJSON()));
  });

  it('retains independent list starts, adjacent lists and nested restarts', () => {
    const p = (text: string) => schema.node('paragraph', {}, [schema.text(text)]);
    const li = (text: string) => schema.node('list_item', {}, [p(text)]);
    const ol = (start: number, text: string) => schema.node('ordered_list', { start }, [li(text), li(`${text} next`)]);
    const original = schema.node('doc', {}, [ol(0, 'Preparation'), ol(7, 'Release'), p('Separate checks'), ol(1, 'Restart'),
      schema.node('bullet_list', {}, [schema.node('list_item', {}, [p('Parent'), ol(4, 'Nested'), ol(9, 'Other nested')])]),
    ]);
    const exported = exportDOCX(original);
    expect(exported.report.issues.some(issue => issue.code === 'ordered-list-start-normalized')).toBe(false);
    expect(importDOCX(exported.bytes, schema).document.toJSON()).toEqual(withDOCXExportDefaults(original.toJSON()));
    const parts = unzipSync(exported.bytes);
    const body = strFromU8(parts['word/document.xml']);
    const ids = [...body.matchAll(/<w:numId w:val="(\d+)"/g)].map(match => match[1]);
    expect(new Set(ids).size).toBe(6);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).not.toBe(ids[2]);
    expect(strFromU8(parts['word/numbering.xml'])).toContain('<w:startOverride w:val="0"/>');
  });

  it('reports math as lossy TeX fallback rather than native editable Word equations', () => {
    const mathSchema = new Schema(composeExtensions([...StarterKit.extensions, createMathExtension()]).schema);
    const inlineSource = String.raw`\eqref{eq:energy}`;
    const blockSource = String.raw`\begin{equation}\label{eq:energy}E=mc^2\end{equation}`;
    const original = mathSchema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Compare ' }, { type: 'inline_math', attrs: { latex: inlineSource } }] },
      { type: 'math_block', attrs: { latex: blockSource } },
    ] });
    const result = exportDOCX(original);
    expect(result.report.fidelity).toBe('lossy');
    expect(result.report.issues.map(issue => ({ code: issue.code, path: issue.path }))).toEqual([
      { code: 'inline-fallback', path: [0, 1] }, { code: 'block-fallback', path: [1] }, { code: 'page-settings-defaulted', path: undefined },
    ]);
    const xml = strFromU8(unzipSync(result.bytes)['word/document.xml']);
    expect(xml).toContain(inlineSource);
    expect(xml).toContain(blockSource);
    expect(xml).not.toContain('oMath');
    const reopened = importDOCX(result.bytes, mathSchema).document;
    expect(reopened.textContent).toContain(blockSource);
    expect(reopened.child(1).type.name).toBe('paragraph');
  });

  it('exports a valid bounded OOXML package and imports its structure in pure JavaScript', () => {
    const original = documentFixture();
    const exported = exportDOCX(original, { title: 'Fountain release', creator: 'Test host', page: 'a4' });
    expect(exported.bytes.slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
    expect(exported.report).toEqual({ format: 'docx', fidelity: 'bounded', issues: [
      expect.objectContaining({ code: 'table-header-role-extension', severity: 'info', path: [4, 0, 0] }),
      expect.objectContaining({ code: 'table-header-role-extension', severity: 'info', path: [4, 0, 1] }),
      expect.objectContaining({ code: 'table-row-repeat-defaulted', severity: 'info', path: [4, 0] }),
      expect.objectContaining({ code: 'table-row-repeat-defaulted', severity: 'info', path: [4, 1] }),
      expect.objectContaining({ code: 'table-width-defaulted', severity: 'info', path: [4] }),
      expect.objectContaining({ code: 'page-settings-defaulted', severity: 'info' }),
    ] });

    const archive = unzipSync(exported.bytes);
    expect(Object.keys(archive).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'docProps/app.xml', 'docProps/core.xml',
      'word/_rels/document.xml.rels', 'word/document.xml', 'word/numbering.xml', 'word/settings.xml', 'word/styles.xml',
    ]);
    const xml = strFromU8(archive['word/document.xml']!);
    expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('<w:tblGrid><w:gridCol');
    expect(xml).toContain('<w:hyperlink r:id="rId1"');
    expect(strFromU8(archive['docProps/core.xml']!)).toContain('Fountain release');

    const imported = importDOCX(exported.bytes, schema);
    expect(imported.document.textContent).toBe(original.textContent);
    expect(imported.document.content.map((node) => node.type.name)).toEqual([
      'heading', 'paragraph', 'bullet_list', 'blockquote', 'table',
    ]);
    expect(imported.document.content[0]?.attrs).toMatchObject({ level: 2, align: 'center' });
    expect(imported.document.content[1]?.content[1]?.marks.map((item) => item.type.name)).toEqual(['font_family', 'font_size', 'em', 'link']);
    expect(imported.document.content[2]?.content[1]?.content[1]?.type.name).toBe('ordered_list');
    expect(imported.document.content[4]?.content[0]?.content[0]?.type.name).toBe('table_header');
  });

  it('handles tracked changes explicitly instead of silently mixing revisions', () => {
    const documentXML = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Keep </w:t></w:r><w:ins><w:r><w:t>inserted</w:t></w:r></w:ins><w:del><w:r><w:delText> deleted</w:delText></w:r></w:del></w:p><w:sectPr/></w:body></w:document>`;
    const bytes = zipSync({ 'word/document.xml': strToU8(documentXML) });
    const imported = importDOCX(bytes, schema);
    expect(imported.document.textContent).toBe('Keep inserted');
    expect(imported.report.fidelity).toBe('lossy');
    expect(imported.report.issues.map((issue) => issue.code)).toEqual(['accepted-insertion', 'omitted-deletion']);
  });

  it('preserves hyperlink text but reports and drops an unsafe external target', () => {
    const documentXML = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="rId9"><w:r><w:t>Readable label</w:t></w:r></w:hyperlink></w:p></w:body></w:document>`;
    const relationships = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)" TargetMode="External"/></Relationships>`;
    const imported = importDOCX(zipSync({
      'word/document.xml': strToU8(documentXML),
      'word/_rels/document.xml.rels': strToU8(relationships),
    }), schema);
    expect(imported.document.textContent).toBe('Readable label');
    expect(imported.document.content[0]?.content[0]?.marks).toEqual([]);
    expect(imported.report).toMatchObject({
      fidelity: 'lossy',
      issues: [{ code: 'unsafe-hyperlink-omitted', path: [0] }],
    });
  });

  it('recognizes the built-in Word list styles used by independent producers', () => {
    const documentXML = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>First</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>Second</w:t></w:r></w:p></w:body></w:document>`;
    const imported = importDOCX(zipSync({ 'word/document.xml': strToU8(documentXML) }), schema);
    expect(imported.document.content).toHaveLength(1);
    expect(imported.document.content[0]?.type.name).toBe('bullet_list');
    expect(imported.document.content[0]?.content.map((item) => item.textContent)).toEqual(['First', 'Second']);
  });

  it('rejects missing documents and bounded archive expansion', () => {
    expect(() => importDOCX(zipSync({ 'other.xml': strToU8('<x/>') }), schema)).toThrow(/document\.xml is missing/);
    const bytes = zipSync({ 'word/document.xml': strToU8(`<w:document><w:body><w:p><w:r><w:t>${'x'.repeat(200)}</w:t></w:r></w:p></w:body></w:document>`) });
    expect(() => importDOCX(bytes, schema, { maxDocumentXmlBytes: 64 })).toThrow(/exceeds 64 bytes/);
  });

  it('reports unsupported Fountain blocks instead of claiming lossless DOCX output', () => {
    const image = schema.node('image_super', { src: 'https://example.com/image.png', alt: 'Diagram', title: '', width: '100%', height: 'auto', align: 'center', loading: 'lazy', decoding: 'async', srcset: '', sizes: '', caption: 'Architecture' });
    const result = exportDOCX(schema.node('doc', {}, [image]));
    expect(result.report.fidelity).toBe('lossy');
    expect(result.report.issues[0]).toMatchObject({ code: 'image-source-unavailable', path: [0] });
    expect(importDOCX(result.bytes, schema).document.textContent).toContain('Diagram');
  });

  it('embeds verified raster images and round-trips block and inline image semantics', () => {
    const block = schema.node('image_super', {
      src: ONE_PIXEL_DATA_URL, alt: 'Architecture diagram', title: 'System map', width: '320px', height: '180px',
      align: 'center', loading: 'lazy', decoding: 'async', srcset: '', sizes: '', caption: 'Portable architecture',
    });
    const inline = schema.node('inline_image', {
      src: ONE_PIXEL_DATA_URL, alt: 'Status', title: '', width: '24px', height: '24px',
      align: 'center', loading: 'lazy', decoding: 'async', srcset: '', sizes: '',
    });
    const original = schema.node('doc', {}, [
      block,
      schema.node('paragraph', {}, [schema.text('State '), inline, schema.text(' ready')]),
    ]);

    const exported = exportDOCX(original);
    expect(exported.report).toEqual({ format: 'docx', fidelity: 'bounded', issues: [expect.objectContaining({ code: 'page-settings-defaulted', severity: 'info' })] });
    const archive = unzipSync(exported.bytes);
    expect(archive['word/media/image1.png']).toEqual(new Uint8Array(Buffer.from(ONE_PIXEL_PNG, 'base64')));
    expect(strFromU8(archive['[Content_Types].xml']!)).toContain('Extension="png" ContentType="image/png"');
    expect(strFromU8(archive['word/_rels/document.xml.rels']!)).toContain('Id="rIdImage1"');
    const xml = strFromU8(archive['word/document.xml']!);
    expect(xml.match(/r:embed="rIdImage1"/g)).toHaveLength(2);
    expect(xml).toContain('descr="Architecture diagram"');
    expect(xml).toContain('<w:pStyle w:val="Caption"/>');

    const imported = importDOCX(exported.bytes, schema);
    expect(imported.report.fidelity).toBe('bounded');
    expect(imported.report.issues).toEqual([]);
    expect(imported.document.content.map((node) => node.type.name)).toEqual(['image_super', 'paragraph']);
    expect(imported.document.child(0).attrs).toMatchObject({
      src: ONE_PIXEL_DATA_URL, alt: 'Architecture diagram', title: 'System map', width: '320px', height: '180px',
      caption: '',
    });
    expect(imported.document.child(0).content.map(node => node.textContent).join('')).toBe('Portable architecture');
    expect(imported.document.child(0).content.flatMap(node => node.marks.map(mark => mark.type.name))).not.toContain('em');
    expect(imported.document.child(1).content.map((node) => node.type.name)).toEqual(['text', 'inline_image', 'text']);
    expect(imported.document.child(1).content[1]?.attrs).toMatchObject({ src: ONE_PIXEL_DATA_URL, alt: 'Status', width: '24px', height: '24px' });
  });

  it('fits responsive top-level images to the Word body and preserves their raster proportions', () => {
    const raster = unzipSync(makeEPUB())[imagePath]!;
    const src = 'data:image/png;base64,' + Buffer.from(raster).toString('base64');
    const pageSettings = { unit: 'pt', width: 432, height: 648, marginLeft: 36, marginRight: 48, gutter: 12 };
    const image = (attrs: Record<string, unknown>) => schema.node('image_super', { src, ...attrs });
    const document = schema.node('doc', { pageSettings }, [
      image({}),
      image({ width: '50%', imageLayout: { unit: 'pt', indentStart: 12, indentEnd: 12 } }),
      image({ width: 'auto' }),
      image({ width: '320px', height: '180px' }),
    ]);
    const { bytes } = exportDOCX(document);
    const reopened = importDOCX(bytes, schema).document;
    expect(reopened.content.map(node => [node.attrs.width, node.attrs.height])).toEqual([
      ['448px', '168px'], ['208px', '78px'], ['320px', '120px'], ['320px', '180px'],
    ]);
    expect(unzipSync(bytes)['word/media/image1.png']).toEqual(raster);
    const letter = importDOCX(exportDOCX(document, { page: 'letter' }).bytes, schema).document;
    expect(letter.child(0).attrs).toMatchObject({ width: '688px', height: '258px' });
    const shortPage = schema.node('doc', { pageSettings: { ...pageSettings, height: 202 } }, [image({})]);
    const shortFigure = importDOCX(exportDOCX(shortPage).bytes, schema).document.child(0);
    expect(shortFigure.attrs).toMatchObject({ width: '170.666667px', height: '64px' });
  });

  it('sizes inline images from the paragraph em and intrinsic proportions in Word', () => {
    const raster = unzipSync(makeEPUB())[imagePath]!;
    const src = 'data:image/png;base64,' + Buffer.from(raster).toString('base64');
    const picture = (width: string, height: string) => schema.node('inline_image', { src, width, height });
    const document = schema.node('doc', {}, [
      schema.node('paragraph', { layout: { unit: 'pt', fontSize: 12 } }, [
        schema.text('See '), picture('auto', '1.5em'), picture('80px', 'auto'), picture('2em', '18px'),
      ]),
      schema.node('paragraph', {}, [schema.text('Default '), picture('auto', '1em')]),
    ]);
    const { bytes } = exportDOCX(document);
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']!);
    const extents = Array.from(xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g), m => [+m[1], +m[2]]);
    expect(extents).toEqual([[64 * 9525, 24 * 9525], [80 * 9525, 30 * 9525], [32 * 9525, 18 * 9525], [372533, 139700]]);
  });

  it('retains Word run hyperlinks on line breaks and pictures, including image-only paragraphs', () => {
    const href = 'https://example.com/evidence';
    const link = schema.mark('link', { href, title: '', target: '_blank' });
    const picture = schema.node('inline_image', { src: ONE_PIXEL_DATA_URL, alt: 'Evidence', width: '24px', height: '24px' }, [], undefined, [link]);
    const original = schema.node('doc', {}, [
      schema.node('paragraph', {}, [schema.text('First line', [link]), schema.node('hard_break', {}, [], undefined, [link]), schema.text('Second line', [link])]),
      schema.node('paragraph', {}, [picture]),
    ]);
    const exported = exportDOCX(original);
    const archive = unzipSync(exported.bytes);
    const xml = strFromU8(archive['word/document.xml']!);
    expect(xml).toMatch(/<w:hyperlink r:id="rId1"[^>]*><w:r>(?:<w:rPr>[^]*?<\/w:rPr>)?<w:br\/><\/w:r><\/w:hyperlink>/u);
    expect(xml).toMatch(/<wp:docPr [^>]*><a:hlinkClick r:id="rId1"\/><\/wp:docPr>/u);
    const rels = 'word/_rels/document.xml.rels';
    expect(strFromU8(archive[rels]!).match(/https:\/\/example\.com\/evidence/gu)).toHaveLength(1);
    const reopened = importDOCX(exported.bytes, schema).document;
    expect(reopened.child(0).child(1).marks.find(mark => mark.type.name === 'link')?.attrs.href).toBe(href);
    const image = reopened.child(1).child(0);
    expect(image.type.name).toBe('inline_image');
    expect(image.attrs.src).toBe(ONE_PIXEL_DATA_URL);
    expect(image.marks.map(mark => mark.toJSON())).toEqual([link.toJSON()]);

    archive['word/document.xml'] = strToU8(xml
      .replace(/><a:hlinkClick[^>]*\/><\/wp:docPr>/u, '/>')
      .replace(/<w:r><w:drawing>[\s\S]*?<\/w:drawing><\/w:r>/u, '<w:hyperlink r:id="rId1">$&</w:hyperlink>'));
    const wrapped = importDOCX(zipSync(archive), schema).document.child(1).child(0);
    expect(wrapped.marks.map(mark => mark.toJSON())).toEqual([link.toJSON()]);

    archive['word/document.xml'] = strToU8(xml);
    archive[rels] = strToU8(strFromU8(archive[rels]!).replace(href, 'javascript:alert(1)'));
    const unsafe = importDOCX(zipSync(archive), schema);
    expect(unsafe.document.child(1).type.name).toBe('image_super');
    expect(unsafe.document.child(1).attrs.src).toBe(ONE_PIXEL_DATA_URL);
    expect(unsafe.report.issues).toContainEqual(expect.objectContaining({ code: 'unsafe-hyperlink-omitted', path: [1] }));
  });

  it('round-trips rich image captions as editable marked content with hyperlinks', () => {
    const strong = schema.marks.strong.create();
    const link = schema.marks.link.create({ href: 'https://example.com/evidence', title: '', target: '_blank' });
    const image = schema.node('image_super', {
      src: ONE_PIXEL_DATA_URL, alt: 'Evidence plot', width: '320px', height: '180px', caption: '',
      captionAlign: 'right', captionLayout: { unit: 'pt', fontFamily: 'Georgia', fontSize: 14, spacingAfter: 7, indentStart: 3 },
    }, [schema.text('Measured ', [strong]), schema.text('evidence', [link])]);
    const exported = exportDOCX(schema.node('doc', {}, [image]));
    const archive = unzipSync(exported.bytes);
    const xml = strFromU8(archive['word/document.xml']!);
    expect(xml).toContain('<w:pStyle w:val="Caption"/>');
    expect(xml).toContain('<w:b/>');
    expect(xml).toContain('<w:hyperlink r:id="rId1"');
    expect(strFromU8(archive['word/_rels/document.xml.rels']!)).toContain('Target="https://example.com/evidence"');

    const reopened = importDOCX(exported.bytes, schema).document.child(0);
    expect(reopened.attrs.caption).toBe('');
    expect(reopened.attrs.captionAlign).toBe('right');
    expect(reopened.attrs.captionLayout).toMatchObject({ unit: 'pt', fontFamily: 'Georgia', fontSize: 14, spacingAfter: 7, indentStart: 3 });
    for (const run of reopened.content) {
      expect(run.marks.find(mark => mark.type.name === 'font_family')?.attrs.family).toBe('Georgia');
      expect(run.marks.find(mark => mark.type.name === 'font_size')?.attrs.size).toBe('14pt');
    }
    expect(reopened.content.flatMap(node => node.marks.map(mark => mark.type.name))).not.toContain('em');
    expect(reopened.content.map(node => node.textContent).join('')).toBe('Measured evidence');
    expect(reopened.content[0]?.marks.map(mark => mark.type.name)).toContain('strong');
    expect(reopened.content[1]?.marks.find(mark => mark.type.name === 'link')?.attrs.href).toBe('https://example.com/evidence');
  });

  it('materializes a legacy caption into a complete editable Word-styled image without losing its source or pixels', () => {
    const image = schema.node('image_super', { src: ONE_PIXEL_DATA_URL, alt: 'Retained caption fixture',
      width: '320px', height: '180px', caption: 'Embedded image with a portable caption.' });
    const original = image.toJSON();
    const exported = exportDOCX(schema.node('doc', {}, [image]));
    const archive = unzipSync(exported.bytes);
    const xml = strFromU8(archive['word/document.xml']!);
    expect(xml).toContain('<w:pStyle w:val="Caption"/>');
    expect(xml).toContain('<w:jc w:val="center"/>');
    expect(xml).toContain('<w:t>Embedded image with a portable caption.</w:t>');
    expect(archive['word/media/image1.png']).toEqual(Uint8Array.from(Buffer.from(ONE_PIXEL_PNG, 'base64')));
    const reopened = importDOCX(exported.bytes, schema).document.child(0);
    expect(reopened.toJSON()).toEqual({ ...original, attrs: { ...original.attrs,
      imageLayout: {
        unit: 'pt', fontFamily: 'Arial', fontSize: 11, spacingBefore: 6, spacingAfter: 4,
        lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto',
        keepWithNext: false, keepLinesTogether: false, pageBreakBefore: false,
      },
      caption: '', captionAlign: 'center', captionLayout: {
        unit: 'pt', fontFamily: 'Arial', fontSize: 11, spacingBefore: 0, spacingAfter: 8,
        lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto',
        keepWithNext: false, keepLinesTogether: false, pageBreakBefore: false,
      },
    }, content: [{ type: 'text', text: 'Embedded image with a portable caption.', marks: [
      { type: 'font_family', attrs: { family: 'Arial' } }, { type: 'font_size', attrs: { size: '11pt' } },
    ] }] });
    expect(image.toJSON()).toEqual(original);
    const secondExport = exportDOCX(schema.node('doc', {}, [reopened]));
    expect(importDOCX(secondExport.bytes, schema).document.child(0).toJSON()).toEqual(reopened.toJSON());
  });

  it('exports the paragraph font context of a plain image caption on its actual text run', () => {
    const image = schema.node('image_super', { src: ONE_PIXEL_DATA_URL, caption: 'Plain evidence',
      captionLayout: { unit: 'pt', fontFamily: 'Courier New', fontSize: 16 } });
    const exported = exportDOCX(schema.node('doc', {}, [image]));
    const xml = strFromU8(unzipSync(exported.bytes)['word/document.xml']!);
    expect(xml).toContain('<w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr><w:t>Plain evidence</w:t>');
    const reopened = importDOCX(exported.bytes, schema).document.child(0);
    expect(reopened.attrs.captionLayout).toMatchObject({ fontFamily: 'Courier New', fontSize: 16 });
    expect(reopened.child(0).marks.find(mark => mark.type.name === 'font_size')?.attrs.size).toBe('16pt');
  });

  it('requires explicit host resolution for non-data images and validates the returned bytes', () => {
    const remote = schema.node('image_super', {
      src: 'https://cdn.example.com/diagram.png', alt: 'Remote diagram', title: '', width: '100px', height: '80px',
      align: 'center', loading: 'lazy', decoding: 'async', srcset: '', sizes: '', caption: '',
    });
    const document = schema.node('doc', {}, [remote]);
    const exported = exportDOCX(document, {
      resolveImage: (source) => source.includes('diagram')
        ? { bytes: new Uint8Array(Buffer.from(ONE_PIXEL_PNG, 'base64')), contentType: 'image/png' }
        : undefined,
    });
    expect(exported.report.fidelity).toBe('bounded');
    expect(unzipSync(exported.bytes)['word/media/image1.png']).toBeDefined();

    const mismatched = exportDOCX(document, {
      resolveImage: () => ({ bytes: new Uint8Array(Buffer.from(ONE_PIXEL_PNG, 'base64')), contentType: 'image/jpeg' }),
    });
    expect(mismatched.report).toMatchObject({ fidelity: 'lossy', issues: [{ code: 'image-type-mismatch', path: [0] }, { code: 'page-settings-defaulted', severity: 'info' }] });
    expect(unzipSync(mismatched.bytes)['word/media/image1.png']).toBeUndefined();
  });

  it('does not fetch linked Word images and enforces media resource limits', () => {
    const documentXML = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body><w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:docPr id="1" descr="External diagram"/><a:graphic><a:graphicData><a:blip r:embed="rId9"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`;
    const relationships = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.com/image.png" TargetMode="External"/></Relationships>`;
    const linked = importDOCX(zipSync({
      'word/document.xml': strToU8(documentXML),
      'word/_rels/document.xml.rels': strToU8(relationships),
    }), schema);
    expect(linked.document.textContent).toContain('External diagram');
    expect(linked.report.issues[0]).toMatchObject({ code: 'external-image-omitted', path: [0] });

    const withMedia = zipSync({
      'word/document.xml': strToU8('<w:document><w:body><w:p/></w:body></w:document>'),
      'word/media/image1.png': new Uint8Array(Buffer.from(ONE_PIXEL_PNG, 'base64')),
    });
    expect(() => importDOCX(withMedia, schema, { maxMediaBytes: 16 })).toThrow(/media exceeds 16/);
    const image = schema.node('image_super', { src: ONE_PIXEL_DATA_URL, alt: '', title: '', width: '10px', height: '10px', align: 'center', loading: 'lazy', decoding: 'async', srcset: '', sizes: '', caption: '' });
    expect(() => exportDOCX(schema.node('doc', {}, [image]), { maxMediaBytes: 16 })).toThrow(/media exceeds 16/);
  });

  it('lets hosts map copied embedded bytes without trusting unsafe or escaping targets', () => {
    const documentXML = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body><w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="95250" cy="190500"/><wp:docPr id="1" descr="Mapped image" title="Trusted upload"/><a:graphic><a:graphicData><a:blip r:embed="rIdImage"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`;
    const relationships = (target: string) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/></Relationships>`;
    const packageWith = (target: string) => zipSync({
      'word/document.xml': strToU8(documentXML),
      'word/_rels/document.xml.rels': strToU8(relationships(target)),
      'word/media/pixel.png': new Uint8Array(Buffer.from(ONE_PIXEL_PNG, 'base64')),
    });
    let receivedBytes = 0;
    const mapped = importDOCX(packageWith('media/pixel.png'), schema, {
      createImageSource: (image) => {
        receivedBytes = image.bytes.byteLength;
        expect(image).toMatchObject({ contentType: 'image/png', fileName: 'pixel.png', alt: 'Mapped image', title: 'Trusted upload', width: '10px', height: '20px' });
        return '/authorized/media/pixel.png';
      },
    });
    expect(receivedBytes).toBeGreaterThan(8);
    expect(mapped.document.child(0).attrs.src).toBe('/authorized/media/pixel.png');

    const unsafe = importDOCX(packageWith('media/pixel.png'), schema, { createImageSource: () => 'javascript:alert(1)' });
    expect(unsafe.document.textContent).toContain('Mapped image');
    expect(unsafe.report.issues[0]?.code).toBe('unsafe-image-source');

    const escaping = importDOCX(packageWith('../../word/media/pixel.png'), schema);
    expect(escaping.document.textContent).toContain('Mapped image');
    expect(escaping.report.issues[0]?.code).toBe('missing-image-part');
  });
});
