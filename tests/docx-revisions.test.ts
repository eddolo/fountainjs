// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Schema, StarterKit } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { findTrackedSuggestions, resolveTrackedDocument } from 'fountainjs-editor/tracked-changes';
import { labSchema } from '../examples/react-app/src/conversion-lab';

const source = () => readFileSync(new URL('./fixtures/native-docx/sample-revisions.docx', import.meta.url));
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function withBody(content: string) {
  return zipSync({ 'word/document.xml': strToU8(`<w:document xmlns:w="${word}"><w:body>${content}</w:body></w:document>`) });
}

describe('native Word tracked text changes', () => {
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
