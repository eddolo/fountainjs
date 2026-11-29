// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Schema, StarterKit, createEditor, deleteBackward, selectText, splitBlock } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { findTrackedSuggestions, resolveTrackedDocument, resolveTrackedSuggestion, toggleTrackedChanges } from 'fountainjs-editor/tracked-changes';
import { labKit, labSchema } from '../examples/react-app/src/conversion-lab';

const source = () => readFileSync(new URL('./fixtures/native-docx/sample-revisions.docx', import.meta.url));
const formattingSource = () => readFileSync(new URL('./fixtures/native-docx/format-review.docx', import.meta.url));
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function withBody(content: string) {
  return zipSync({ 'word/document.xml': strToU8(`<w:document xmlns:w="${word}"><w:body>${content}</w:body></w:document>`) });
}

describe('native Word tracked text changes', () => {
  it('reports the separate Word revisions for a grouped Writer deletion and keeps both outcomes', () => {
    const source = readFileSync(new URL('./fixtures/native-odt/mixed-paragraph-deletion.odt', import.meta.url));
    const { document } = importODT(source, labSchema);
    const output = exportDOCX(document);
    expect(output.report.issues.map(issue => issue.code)).toContain('docx-revision-split');
    const reopened = importDOCX(output.bytes, labSchema).document;
    const changes = findTrackedSuggestions(reopened);
    expect(changes.filter(change => change.paragraphBoundary === 'join')).toHaveLength(2);
    expect(changes.filter(change => change.type === 'delete')).toHaveLength(3);
    for (const decision of ['accept', 'reject'] as const) {
      expect(resolveTrackedDocument(reopened, decision).content.map(node => node.textContent))
        .toEqual(resolveTrackedDocument(document, decision).content.map(node => node.textContent));
    }
  });

  it('writes separate native Word revisions for Writer text and paragraph marks and reports the conversion', () => {
    const source = readFileSync(new URL('./fixtures/native-odt/mixed-paragraph-insertion.odt', import.meta.url));
    const { document } = importODT(source, labSchema);
    const output = exportDOCX(document);
    expect(output.report.issues.map(issue => issue.code)).toContain('docx-revision-split');
    const reopened = importDOCX(output.bytes, labSchema).document;
    const changes = findTrackedSuggestions(reopened);
    expect(changes.filter(change => change.paragraphBoundary === 'split')).toHaveLength(2);
    expect(changes).toContainEqual(expect.objectContaining({ type: 'insert', fullText: 'Writer addition.' }));
    for (const decision of ['accept', 'reject'] as const) {
      expect(resolveTrackedDocument(reopened, decision).content.map(node => node.textContent))
        .toEqual(resolveTrackedDocument(document, decision).content.map(node => node.textContent));
    }
  });

  it('reports how a grouped Writer split becomes separate Word marks and keeps both outcomes', () => {
    const source = readFileSync(new URL('./fixtures/native-odt/grouped-paragraph-revisions.odt', import.meta.url));
    const { document } = importODT(source, labSchema);
    const draft = exportDOCX(document);
    expect(draft.report.issues.map(issue => issue.code)).toContain('docx-revision-split');
    const reopened = importDOCX(draft.bytes, labSchema).document;
    expect(findTrackedSuggestions(reopened).map(change => change.paragraphBoundary)).toEqual(['split', 'split', 'join', 'join']);
    for (const decision of ['accept', 'reject'] as const) {
      expect(resolveTrackedDocument(reopened, decision).content.map(node => node.textContent))
        .toEqual(resolveTrackedDocument(document, decision).content.map(node => node.textContent));
    }
  });

  it('exports adjacent keyboard-authored splits and joins as distinct native decisions', () => {
    const lines = ['Alpha Beta', 'Archive the labels. ', 'Keep the log. ', 'Close the record.'];
    const editor = createEditor({ schema: labKit.schema, plugins: labKit.plugins, content: {
      type: 'doc', content: lines.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
    } });
    toggleTrackedChanges(editor, true);
    selectText(editor, [0, 0], 6);
    expect(splitBlock(editor)).toBe(true);
    expect(splitBlock(editor)).toBe(true);
    selectText(editor, [4, 0], 0);
    expect(deleteBackward(editor)).toBe(true);
    selectText(editor, [5, 0], 0);
    expect(deleteBackward(editor)).toBe(true);
    const document = editor.state.doc;
    for (const copy of [document, importDOCX(exportDOCX(document).bytes, labSchema).document,
      importODT(exportODT(document).bytes, labSchema).document]) {
      const boundaries = findTrackedSuggestions(copy);
      expect(boundaries.map(change => change.paragraphBoundary)).toEqual(['split', 'split', 'join', 'join']);
      expect(resolveTrackedDocument(copy, 'accept').content.map(node => node.textContent))
        .toEqual(['Alpha ', '', 'Beta', 'Archive the labels. Keep the log. Close the record.']);
      expect(resolveTrackedDocument(copy, 'reject').content.map(node => node.textContent)).toEqual(lines);
      const partiallyReviewed = resolveTrackedSuggestion(copy, boundaries[2]!.id, 'accept');
      expect(findTrackedSuggestions(partiallyReviewed).map(change => change.paragraphBoundary)).toEqual(['split', 'split', 'join']);
    }
    editor.destroy();
  });

  it.each(['docx', 'odt'] as const)('round trips the two native paragraph boundaries from %s as independent decisions', format => {
    const bytes = readFileSync(new URL(`./fixtures/native-${format}/paragraph-revisions.${format}`, import.meta.url));
    const result = format === 'docx' ? importDOCX(bytes, labSchema) : importODT(bytes, labSchema);
    const issues = 'report' in result ? result.report.issues : result.issues;
    expect(issues.map(issue => issue.code)).not.toContain(format === 'docx' ? 'docx-structural-revisions-not-imported' : 'odt-revision-projected');
    const { document } = result;
    const paged = document.copy([document.child(0), labSchema.node('page_break'), ...document.content.slice(1)]);
    expect(() => exportODT(paged)).toThrow(/paragraph boundary immediately after a page break/);
    const paragraphs = (draft: typeof document) => draft.content.map(node => node.textContent);
    for (const copy of [
      document,
      importDOCX(exportDOCX(document).bytes, labSchema).document,
      importODT(exportODT(document).bytes, labSchema).document,
    ]) {
      const [split, join] = findTrackedSuggestions(copy);
      expect(findTrackedSuggestions(copy)).toHaveLength(2);
      expect(split).toMatchObject({ type: 'structure', paragraphBoundary: 'split', user: { name: 'Mina Park' } });
      expect(join).toMatchObject({ type: 'structure', paragraphBoundary: 'join', user: { name: 'Mina Park' } });
      expect(paragraphs(resolveTrackedDocument(copy, 'accept'))).toEqual(['Dispatch review', 'Inspect labels: ', 'two samples.', 'Archive the labels. Keep the log.']);
      expect(paragraphs(resolveTrackedDocument(copy, 'reject'))).toEqual(['Dispatch review', 'Inspect labels: two samples.', 'Archive the labels. ', 'Keep the log.']);
      const children = [...copy.content];
      children[2] = children[2]!.copy([labSchema.text('three samples.')]);
      const edited = copy.copy(children);
      const rejected = resolveTrackedSuggestion(edited, split!.id, 'reject');
      expect(paragraphs(rejected)).toEqual(['Dispatch review', 'Inspect labels: three samples.', 'Archive the labels. ', 'Keep the log.']);
      expect(findTrackedSuggestions(rejected)).toMatchObject([{ paragraphBoundary: 'join' }]);
      children.splice(2, 0, labSchema.node('paragraph', {}, [labSchema.text('Unrelated paragraph.')]));
      expect(() => resolveTrackedSuggestion(copy.copy(children), split!.id, 'reject')).toThrow(/pair adjacent paragraphs/);
    }
  });

  it('keeps a manual break and adjacent edited text as one decision without promoting page breaks', () => {
    const date = 'w:author="Ada" w:date="2026-11-01T10:10:00Z"';
    const source = withBody(`<w:p><w:r><w:t>Before </w:t></w:r><w:del w:id="1" ${date}><w:r>`
      + '<w:delText>first</w:delText><w:br/><w:delText>second </w:delText></w:r></w:del><w:r><w:t>after.</w:t></w:r></w:p>'
      + `<w:p><w:ins w:id="2" ${date}><w:r><w:br w:type="page"/></w:r></w:ins></w:p>`);
    const { document, report } = importDOCX(source, labSchema);
    expect(report.issues.map(issue => issue.code)).toContain('accepted-insertion');
    const input = document.copy([document.child(0)]);
    for (const copy of [
      input,
      importDOCX(exportDOCX(input).bytes, labSchema).document,
      importODT(exportODT(input).bytes, labSchema).document,
    ]) {
      expect(findTrackedSuggestions(copy)).toMatchObject([{
        replacedText: 'firstsecond ', deletedNodes: [{ type: 'hard_break' }],
      }]);
      expect(resolveTrackedDocument(copy, 'accept').child(0).textContent).toBe('Before after.');
      const rejected = resolveTrackedDocument(copy, 'reject').child(0);
      expect(rejected.textContent).toBe('Before firstsecond after.');
      expect(rejected.content.filter(node => node.type.name === 'hard_break')).toHaveLength(1);
    }
  });

  it('round trips a native formatting decision and restores its complete previous marks on reject', () => {
    const lookup = (document: ReturnType<typeof importDOCX>['document']) => {
      let result: string[] = [];
      document.descendants(node => {
        if (node.isText && node.text?.includes('sterile vials')) result = node.marks.map(mark => mark.type.name);
      });
      return result;
    };
    const { document, report } = importDOCX(formattingSource(), labSchema);
    const [change] = findTrackedSuggestions(document);
    expect(change).toMatchObject({ type: 'markChange', text: 'sterile vials', user: { name: 'Mina Park' } });
    expect(change?.markChanges?.[0]?.before.map(mark => mark.type)).toContain('em');
    expect(change?.markChanges?.[0]?.before.map(mark => mark.type)).not.toContain('strong');
    expect(report.issues.map(issue => issue.code)).not.toContain('docx-format-revision-projected');
    for (const draft of [document, importDOCX(exportDOCX(document).bytes, labSchema).document]) {
      expect(findTrackedSuggestions(draft)).toHaveLength(1);
      const accepted = resolveTrackedDocument(draft, 'accept');
      const rejected = resolveTrackedDocument(draft, 'reject');
      expect(accepted.textContent).toBe(rejected.textContent);
      expect(lookup(accepted)).toEqual(expect.arrayContaining(['em', 'strong']));
      expect(lookup(rejected)).toContain('em');
      expect(lookup(rejected)).not.toContain('strong');
    }
    expect(() => exportODT(document)).toThrow(/Review pending formatting/);
  });

  it('reopens compatible font-family and physical font-size changes in both directions', () => {
    const fonts = (face: string) => `<w:rFonts w:ascii="${face}" w:hAnsi="${face}" w:cs="${face}"/>`;
    const bytes = withBody(`<w:p><w:r><w:rPr>${fonts('Liberation Sans')}<w:sz w:val="28"/><w:szCs w:val="28"/>`
      + `<w:rPrChange w:id="0" w:author="Ada"><w:rPr>${fonts('Liberation Serif')}<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrChange>`
      + '</w:rPr><w:t>Reviewed</w:t></w:r></w:p>');
    const { document } = importDOCX(bytes, labSchema);
    const reopened = importDOCX(exportDOCX(document).bytes, labSchema).document;
    expect(findTrackedSuggestions(reopened)[0]?.markChanges?.[0]).toMatchObject({
      before: expect.arrayContaining([{ type: 'font_size', attrs: { size: '11pt' } }, { type: 'font_family', attrs: { family: 'Liberation Serif' } }]),
      after: expect.arrayContaining([{ type: 'font_size', attrs: { size: '14pt' } }, { type: 'font_family', attrs: { family: 'Liberation Sans' } }]),
    });
  });

  it('reports unsupported Word formatting decisions and requires resolving a pending link change before DOCX export', () => {
    const bytes = withBody('<w:p><w:r><w:rPr><w:u w:val="double"/>'
      + '<w:rPrChange w:id="0" w:author="Ada"><w:rPr><w:u w:val="single"/></w:rPr></w:rPrChange>'
      + '</w:rPr><w:t>Reviewed</w:t></w:r></w:p>');
    const { document, report } = importDOCX(bytes, labSchema);
    expect(findTrackedSuggestions(document)).toEqual([]);
    expect(report.issues.map(issue => issue.code)).toContain('docx-format-revision-projected');
    const link = labSchema.mark('link', { href: 'https://example.test/previous' });
    const mark = labSchema.mark('tracked_change', { changes: [{ id: 'c1', component: 'markChange', user: { id: 'ada', name: 'Ada' },
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', markChange: { before: [link.toJSON()], after: [] } }] });
    const linkDraft = labSchema.node('doc', {}, [labSchema.node('paragraph', {}, [labSchema.text('Link', [mark])])]);
    expect(() => exportDOCX(linkDraft)).toThrow(/Both formatting states must be representable/);
  });

  it('preserves reviewable Word runs through DOCX and ODT with the original outcomes', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const { document } = importDOCX(source(), labSchema);
    const edits = findTrackedSuggestions(document);
    expect(edits).toMatchObject([
      { type: 'insert', text: 'sealed, ', user: { name: 'Mina Park' } },
      { type: 'delete', replacedText: 'old ', user: { name: 'Mina Park' } },
    ]);
    expect(resolveTrackedDocument(document, 'accept').textContent).toContain('Keep the sealed, chilled bottles and the labels.');
    expect(resolveTrackedDocument(document, 'reject').textContent).toContain('Keep the chilled bottles and the old labels.');
    const output = exportDOCX(document);
    const xml = strFromU8(unzipSync(output.bytes)['word/document.xml']!);
    expect(xml).toMatch(/<w:ins[^>]*><w:r><w:rPr>[\s\S]*?<w:b[\s/>][\s\S]*?<w:t xml:space="preserve">sealed, <\/w:t>/u);
    expect(xml).toContain('<w:delText xml:space="preserve">old </w:delText>');
    expect(findTrackedSuggestions(importDOCX(output.bytes, labSchema).document)).toEqual(edits);
    const odt = importODT(exportODT(document).bytes, labSchema);
    expect(findTrackedSuggestions(odt.document).map(change => [change.type, change.text, change.replacedText, change.createdAt])).toEqual(
      edits.map(change => [change.type, change.text, change.replacedText, change.createdAt]));
    const plain = importDOCX(source(), new Schema(StarterKit.schema));
    expect(plain.document.textContent).toContain('Keep the sealed, chilled bottles and the labels.');
    expect(plain.report.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['accepted-insertion', 'omitted-deletion']));
  });

  it('retains an undated edit without adding a Word date and prevents fabrication of the required ODT date', () => {
    const bytes = withBody('<w:p><w:ins w:id="0" w:author="Ada"><w:r><w:t>Undated</w:t></w:r></w:ins></w:p>');
    const { document } = importDOCX(bytes, labSchema);
    expect(findTrackedSuggestions(document)[0]).toMatchObject({ type: 'insert', user: { name: 'Ada', metadata: { nativeRevisionDateMissing: true } } });
    const output = exportDOCX(document);
    expect(strFromU8(unzipSync(output.bytes)['word/document.xml']!)).toContain('<w:ins w:id="0" w:author="Ada">');
    expect(() => exportODT(document)).toThrow(/Writer requires a revision date/);
  });

  it('does not resurrect nested or moved-away text when a revision is outside the editable profile', () => {
    const date = 'w:author="Ada" w:date="2026-11-01T10:10:00Z"';
    const bytes = withBody(`<w:p><w:pPr><w:pPrChange w:id="5" ${date}><w:pPr/></w:pPrChange></w:pPr>`
      + `<w:ins w:id="1" ${date}><w:r><w:t>Visible</w:t></w:r><w:del w:id="2" ${date}><w:r><w:delText> hidden</w:delText></w:r></w:del></w:ins>`
      + `<w:moveFrom w:id="3" ${date}><w:r><w:t> source</w:t></w:r></w:moveFrom><w:moveTo w:id="4" ${date}><w:r><w:t> destination</w:t></w:r></w:moveTo></w:p>`);
    const { document, report } = importDOCX(bytes, labSchema);
    expect(document.textContent).toBe('Visible destination');
    expect(findTrackedSuggestions(document)).toEqual([]);
    expect(report.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['docx-structural-revisions-not-imported', 'omitted-deletion', 'docx-move-revision-projected']));
  });

  it('keeps a Word comment anchored inside a pending insertion and requires review before export if attached to a deletion', () => {
    const sampleComments = readFileSync(new URL('./fixtures/native-docx/field-review.docx', import.meta.url));
    const { document } = importDOCX(source(), labSchema);
    const [insertion, deletion] = findTrackedSuggestions(document);
    const thread = importDOCX(sampleComments, labSchema).comments[0]!;
    const range = (from: number, to: number) => [{ ...thread, anchor: { type: 'inline' as const, status: 'attached' as const, from, to } }];
    const rewritten = exportDOCX(document, { comments: range(insertion!.from + 1, insertion!.to - 2) });
    const reopened = importDOCX(rewritten.bytes, labSchema);
    expect(reopened.comments[0]?.anchor).toMatchObject({ quote: 'ealed', status: 'attached' });
    expect(findTrackedSuggestions(reopened.document)[0]?.text).toBe('sealed, ');
    expect(() => exportDOCX(document, { comments: range(deletion!.from + 1, deletion!.to - 1) })).toThrow(/comment attached to deleted text/);
  });

  it('groups adjacent styled leaves as one native decision in a body table', () => {
    const { document } = importDOCX(withBody('<w:tbl><w:tblGrid><w:gridCol w:w="1440"/></w:tblGrid><w:tr><w:tc><w:p>'
      + '<w:ins w:id="0" w:author="Ada"><w:r><w:rPr><w:b/></w:rPr><w:t>Bold</w:t></w:r>'
      + '<w:r><w:t xml:space="preserve"> normal</w:t></w:r></w:ins></w:p></w:tc></w:tr></w:tbl>'), labSchema);
    const output = exportDOCX(document);
    const xml = strFromU8(unzipSync(output.bytes)['word/document.xml']!);
    expect(xml.match(/<w:ins /gu)).toHaveLength(1);
    const reopened = importDOCX(output.bytes, labSchema).document;
    expect(reopened.content[0]?.type.name).toBe('table');
    expect(findTrackedSuggestions(reopened)).toMatchObject([{ text: 'Bold normal', user: { name: 'Ada' } }]);
  });
});
