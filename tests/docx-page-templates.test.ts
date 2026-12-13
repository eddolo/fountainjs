import { withDOCXExportDefaults } from './fixtures/docx-page-defaults';
import { wordBodyWithFields } from './fixtures/docx-body-fields';
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate';
import { Schema } from '../src/core';
import { StarterKit, composeExtensions } from '../src/extensions';
import { PagesExtension, inspectPageTemplates } from '../src/pages';
import { importDOCX, exportDOCX } from '../src/docx';

const schema = new Schema(composeExtensions([...StarterKit.extensions, PagesExtension]).schema);
const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const marker = (type: string, attrs = '') => `<w:fldChar w:fldCharType="${type}"${attrs}/>`;
const run = (content: string) => `<w:r>${content}</w:r>`;
const instruction = (text: string) => `<w:instrText xml:space="preserve">${text}</w:instrText>`;
const complexField = (code: string, cache: string, attrs = '') =>
  run(marker('begin', attrs) + instruction(code)) + run(marker('separate')) + cache + run(marker('end'));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
function input({ section = '<w:headerReference w:type="default" r:id="head"/><w:footerReference w:type="default" r:id="foot"/>',
  header = p('Header'), footer = '<w:p><w:r><w:t>Page </w:t></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>9</w:t></w:r></w:fldSimple></w:p>',
  body = p('Body'), parts = {}, relationships = '' }:
  { section?: string; header?: string; footer?: string; body?: string; parts?: Record<string, Uint8Array>; relationships?: string } = {}) {
  return zipSync({
    'word/document.xml': strToU8(`<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${body}<w:sectPr>${section}</w:sectPr></w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="${rel}"><Relationship Id="head" Type="${r}/header" Target="stories/header%20one.xml"/><Relationship Id="foot" Type="${r}/footer" Target="footer1.xml"/>${relationships}</Relationships>`),
    'word/stories/header one.xml': strToU8(`<w:hdr xmlns:w="${w}" xmlns:r="${r}">${header}</w:hdr>`),
    'word/footer1.xml': strToU8(`<w:ftr xmlns:w="${w}">${footer}</w:ftr>`),
    ...parts,
  });
}
const read = (bytes: Uint8Array) => importDOCX(bytes, schema);

describe('native DOCX page templates', () => {
  it('restarts decimal page fields after a Roman section without duplicating the first-page rule', () => {
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', attrs: { align: 'center', alignExplicit: true }, content: [{ type: 'text', text: 'Preface' }] },
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Opening' }] },
      { type: 'page_footer', attrs: { variant: 'first' }, content: [{ type: 'paragraph' }] },
      { type: 'page_footer', content: [{ type: 'paragraph', content: [{ type: 'page_field' }] }] },
    ] });
    const result = exportDOCX(doc, { romanFrontMatterBlocks: 1 });
    const xml = strFromU8(unzipSync(result.bytes)['word/document.xml']);
    expect(xml).toMatch(/<w:jc w:val="center"\/>.*<w:sectPr>.*lowerRoman.*<w:titlePg\/><\/w:sectPr><\/w:pPr>.*Preface.*Opening.*decimal/);
    expect(xml.match(/<w:titlePg\/>/g)).toHaveLength(1);
    expect(result.report.issues.some(issue => issue.code === 'word-section-restart')).toBe(true);
    const reopened = read(result.bytes);
    expect(reopened.romanFrontMatterBlocks).toBe(1);
    expect(reopened.document.content.slice(0, 2).map(node => node.textContent)).toEqual(['Preface', 'Opening']);
    expect(inspectPageTemplates(reopened.document).fields.map(field => field.kind)).toEqual(['page-number']);
    expect(reopened.document.attrs.pageSettings).toBeDefined();
    expect(reopened.report.issues.some(issue => issue.code === 'section-templates-not-imported')).toBe(false);
    const files = unzipSync(result.bytes);
    for (const changed of [xml.replace('<w:pgMar ', '<w:pgMar w:custom="different" '),
      xml.replace('w:start="1"', 'w:start="2"'), xml.replace('rIdPageTemplate1', 'other'),
      xml.replaceAll('<w:pgSz ', '<w:type w:val="continuous"/><w:pgSz '),
      xml.replace('w:fmt="lowerRoman"', 'w:fmt="lowerRoman" w:chapStyle="1"')]) {
      const different = read(zipSync({ ...files, 'word/document.xml': strToU8(changed) }));
      expect(different.romanFrontMatterBlocks).toBeUndefined();
      expect(different.report.issues.some(issue => issue.code === 'section-templates-not-imported')).toBe(true);
    }
    for (const count of [0, 1.5, 2, 10]) {
      expect(() => exportDOCX(doc, { romanFrontMatterBlocks: count })).toThrow('Invalid Word section boundary');
    }
  });

  it('imports independent header/footer parts and page fields without a DOM', () => {
    expect(typeof document).toBe('undefined');
    const result = read(input());
    expect(result.document.content.map(node => node.type.name)).toEqual(['paragraph', 'page_header', 'page_footer']);
    expect(result.document.child(1).textContent).toBe('Header');
    expect(result.document.child(2).child(0).child(1).toJSON()).toEqual({ type: 'page_field', attrs: { kind: 'page-number' } });
    expect(inspectPageTemplates(result.document).valid).toBe(true);
    expect(result.report.issues).toEqual([]);
    expect(result.packageParts.find(part => part.path === 'word/stories/header one.xml')?.handling).toBe('adapter-input');
  });

  it('writes native parts, reference relationships and fields and reimports linked content', () => {
    const doc = read(input()).document;
    const result = exportDOCX(doc);
    const parts = unzipSync(result.bytes);
    expect(strFromU8(parts['word/document.xml']!)).toContain('headerReference');
    expect(strFromU8(parts['word/document.xml']!)).not.toContain('Header</w:t>');
    expect(strFromU8(parts['word/header1.xml']!)).toContain('Header');
    expect(strFromU8(parts['word/footer2.xml']!)).toContain('w:instr="PAGE"');
    expect(strFromU8(parts['[Content_Types].xml']!)).toContain('wordprocessingml.header+xml');
    expect(read(result.bytes).document.toJSON()).toEqual(withDOCXExportDefaults(doc.toJSON()));
    expect(result.report.issues.some(issue => issue.code === 'page-field-recalculation-required')).toBe(true);
  });

  it('keeps supported complex page fields dynamic and uses cached-result formatting', () => {
    const footer = '<w:p>' + run('<w:t xml:space="preserve">Page </w:t>' + marker('begin') + instruction(' PA'))
      + run(instruction('GE \\* MERGEFORMAT ') + marker('separate'))
      + run('<w:rPr><w:b/></w:rPr><w:t>9</w:t>' + marker('end') + '<w:t xml:space="preserve"> of </w:t>')
      + complexField(' NUMPAGES ', run('<w:t>42</w:t>')) + run('<w:t>.</w:t>') + '</w:p>';
    const result = read(input({ footer }));
    const children = result.document.child(2).child(0).content;
    expect(children.map(node => node.type.name)).toEqual(['text', 'page_field', 'text', 'page_field', 'text']);
    expect(children.filter(node => node.type.name === 'page_field').map(node => node.attrs.kind)).toEqual(['page-number', 'page-count']);
    expect(children[1].marks.map(mark => mark.type.name)).toEqual(['strong']);
    expect(children[3].marks).toHaveLength(0);
    expect(result.document.child(2).textContent).toBe('Page {page} of {pages}.');
    expect(result.report.issues).toEqual([]);
    const exported = exportDOCX(result.document);
    const nativeFooter = strFromU8(unzipSync(exported.bytes)['word/footer2.xml']!);
    expect(nativeFooter).toContain('w:instr="PAGE"');
    expect(nativeFooter).toContain('w:instr="NUMPAGES"');
    expect(read(exported.bytes).document.toJSON()).toEqual(withDOCXExportDefaults(result.document.toJSON()));
  });

  it('keeps cached text for locked fields, unsupported switches, nested fields, and body fields', () => {
    const text = (value: string) => run(`<w:t>${value}</w:t>`);
    const page = complexField(' PAGE ', text('8'));
    const footer = '<w:p>'
      + complexField(' PAGE ', text('7'), ' w:fldLock="true"')
      + complexField(' PAGE \\* ROMAN ', text('IX'))
      + complexField(' IF 1 = 1 ', page)
      + complexField(' PAGE ', text('one') + text('two'))
      + complexField(' PAGE ', text('4'), ' w:fldLock="false"')
      + run(marker('begin') + instruction(' NUMPAGES ') + marker('end'))
      + '</w:p>';
    const result = read(input({ body: '<w:p>' + page + '</w:p>', footer }));
    expect(result.document.child(0).textContent).toBe('8');
    expect(result.document.child(2).textContent).toBe('7IX8onetwo{page}{pages}');
    expect(result.document.child(2).child(0).content.filter(node => node.type.name === 'page_field').map(node => node.attrs.kind))
      .toEqual(['page-number', 'page-count']);
    expect(result.report.issues.map(issue => [issue.code, issue.sourcePart])).toEqual([
      ['unsupported-complex-word-field', 'word/document.xml'],
      ['unsupported-complex-word-field', 'word/footer1.xml'],
    ]);
  });

  it('reports custom section numbering and preserves cached text instead of substituting default numbering', () => {
    const section = '<w:headerReference w:type="default" r:id="head"/><w:footerReference w:type="default" r:id="foot"/><w:pgNumType w:start="8"/>';
    const footer = '<w:p><w:fldSimple w:instr="PAGE">' + run('<w:t>8</w:t>') + '</w:fldSimple>'
      + complexField(' PAGE ', run('<w:t>8</w:t>')) + '</w:p>';
    const result = read(input({ section, footer }));
    expect(result.document.child(2).textContent).toBe('88');
    expect(result.report.issues.map(issue => issue.code)).toEqual([
      'section-page-numbering-not-imported', 'unsupported-word-field', 'unsupported-complex-word-field',
    ]);
  });

  it.each([['../media/logo.png', 'word/media/logo.png'], ['../../assets/logo.png', 'assets/logo.png']])('extracts a header image through %s and retains the bytes', (target, part) => {
    const result = read(input({ header: `<w:p><w:hyperlink r:id="link"><w:r><w:t>Lab</w:t></w:r></w:hyperlink><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="1143000" cy="238125"/><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" r:embed="logo"/></wp:inline></w:drawing></w:r></w:p>`, parts: {
      'word/stories/_rels/header one.xml.rels': strToU8(`<Relationships xmlns="${rel}"><Relationship Id="logo" Type="${r}/image" Target="${target}"/><Relationship Id="link" Type="${r}/hyperlink" Target="https://example.test/lab" TargetMode="External"/></Relationships>`),
      [part]: Uint8Array.from(Buffer.from(png, 'base64')),
    } }));
    const paragraph = result.document.child(1).child(0);
    expect(paragraph.child(0).marks[0].attrs.href).toBe('https://example.test/lab');
    expect(paragraph.child(1).attrs.src).toBe(`data:image/png;base64,${png}`);
    expect(result.packageParts.find(entry => entry.path === part)?.handling).toBe('imported-image');
    expect(read(exportDOCX(result.document).bytes).document.toJSON()).toEqual(withDOCXExportDefaults(result.document.toJSON()));
  });

  it('preserves enabled first/even variants and blank fallbacks rather than substituting defaults', () => {
    const result = read(input({ section: '<w:headerReference w:type="default" r:id="head"/><w:titlePg/>', parts: {
      'word/settings.xml': strToU8(`<w:settings xmlns:w="${w}"><w:evenAndOddHeaders/></w:settings>`),
    } }));
    const templates = inspectPageTemplates(result.document).templates;
    expect(templates.map(item => `${item.kind}:${item.variant}`)).toEqual(['header:default', 'header:first', 'header:even', 'footer:first', 'footer:even']);
    expect(result.document.child(2).textContent).toBe('');
    const exported = exportDOCX(result.document);
    const zip = unzipSync(exported.bytes);
    expect(strFromU8(zip['word/settings.xml']!)).toContain('evenAndOddHeaders');
    expect(strFromU8(zip['word/document.xml']!)).toContain('titlePg');
    expect(inspectPageTemplates(read(exported.bytes).document).valid).toBe(true);
  });

  it('does not activate disabled templates, flatten multiple sections, or parse schema-opted-out stories', () => {
    const inactive = read(input({ section: '<w:headerReference w:type="first" r:id="head"/>' }));
    expect(inactive.document.textContent).toBe('Body');
    expect(inactive.report.issues.some(issue => issue.code === 'inactive-page-template-not-imported')).toBe(true);
    const multiple = read(input({ body: '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>' }));
    expect(multiple.report.issues.some(issue => issue.code === 'section-templates-not-imported')).toBe(true);
    expect(inspectPageTemplates(multiple.document).templates).toHaveLength(0);
    const absent = importDOCX(input({ parts: { 'word/footer1.xml': strToU8('invalid XML') } }), new Schema(StarterKit.schema));
    expect(absent.document.textContent).toBe('Body');
  });

  it('keeps unsupported fields as cached text and never executes their instructions', () => {
    const result = read(input({ footer: '<w:p><w:fldSimple w:instr="INCLUDETEXT secret.txt"><w:r><w:t>Cached</w:t></w:r></w:fldSimple></w:p>' }));
    expect(result.document.child(2).textContent).toBe('Cached');
    expect(result.report.issues).toContainEqual(expect.objectContaining({ code: 'unsupported-word-field', sourcePart: 'word/footer1.xml' }));
  });

  it('imports body fields as cached text and reports the omitted instructions', () => {
    const result = read(input({ body: wordBodyWithFields }));
    expect(result.document.content.slice(0, 2).map(node => node.textContent)).toEqual(['Figure 4', 'May 1']);
    expect(result.report.issues.map(({ code, path, sourcePart }) => ({ code, path, sourcePart }))).toEqual([
      { code: 'unsupported-complex-word-field', path: [0], sourcePart: 'word/document.xml' },
      { code: 'unsupported-word-field', path: [1], sourcePart: 'word/document.xml' },
    ]);
    const exported = exportDOCX(result.document);
    const body = strFromU8(unzipSync(exported.bytes)['word/document.xml']!);
    expect(body).not.toMatch(/instrText|fldChar|fldSimple|figure1/);
    expect(read(exported.bytes).document.content.slice(0, 2).map(node => node.textContent)).toEqual(['Figure 4', 'May 1']);
  });

  it('keeps nested cached values only inside the visible part of their enclosing field', () => {
    const marker = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const run = (value: string) => `<w:r><w:t>${value}</w:t></w:r>`;
    const code = '<w:r><w:instrText> FIELD </w:instrText></w:r>';
    const cached = (value: string) => marker('begin') + code + marker('separate') + run(value) + marker('end');
    const body = '<w:p>' + run('Before') + marker('begin') + code + cached('Hidden argument')
      + '<w:fldSimple w:instr="DATE">' + run('Hidden simple field') + '</w:fldSimple>'
      + '</w:p><w:p>' + marker('separate') + run('Result') + cached(' Visible nested result')
      + marker('end') + run(' After') + '</w:p>'
      + '<w:p>' + marker('begin') + code + run('Hidden field without a result') + marker('end') + run('Visible') + '</w:p>'
      + '<w:p>' + marker('begin') + code + run('Literal text in an unclosed field') + '</w:p>';
    const footer = '<w:p>' + marker('end') + run('Independent story') + marker('begin') + code
      + cached('Hidden footer argument') + marker('separate') + run(' footer result') + marker('end') + '</w:p>';
    const result = read(input({ body, footer }));
    expect(result.document.content.slice(0, 4).map(node => node.textContent)).toEqual([
      'Before', 'Result Visible nested result After', 'Visible', 'Literal text in an unclosed field',
    ]);
    expect(result.document.child(5).textContent).toBe('Independent story footer result');
    expect(result.report.issues.filter(issue => issue.code === 'unsupported-complex-word-field').map(issue => issue.sourcePart))
      .toEqual([...Array(4).fill('word/document.xml'), 'word/footer1.xml']);
  });

  it('rejects duplicate variants, missing/ambiguous relationships, wrong roots and oversized stories', () => {
    expect(() => read(input({ section: '<w:headerReference w:type="default" r:id="head"/><w:headerReference w:type="default" r:id="head"/>' }))).toThrow('duplicate');
    expect(() => read(input({ relationships: `<Relationship Id="head" Type="${r}/header" Target="footer1.xml"/>` }))).toThrow('invalid relationship');
    expect(() => read(input({ parts: { 'word/footer1.xml': strToU8(`<w:hdr xmlns:w="${w}"/>`) } }))).toThrow('header/footer root');
    expect(() => importDOCX(input({ header: p('x'.repeat(3000)) }), schema, { maxDocumentXmlBytes: 1200 })).toThrow('expanded byte limit');
  });

  it('rejects malformed model ownership and duplicate template identities before export', () => {
    const doc = read(input()).document;
    expect(() => exportDOCX(schema.node('doc', {}, [...doc.content, doc.child(1)]))).toThrow('unique top-level');
    expect(() => exportDOCX(schema.node('doc', {}, [schema.node('blockquote', {}, [doc.child(1)])]))).toThrow('unique top-level');
    expect(() => exportDOCX(schema.node('doc', {}, [doc.child(2).child(0)]))).toThrow('require a header/footer');
  });
});
