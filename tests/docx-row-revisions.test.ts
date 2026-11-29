// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { type Node, Schema, StarterKit } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { findTrackedSuggestions, resolveTrackedDocument, resolveTrackedSuggestion } from 'fountainjs-editor/tracked-changes';
import { labSchema } from '../examples/react-app/src/conversion-lab';

const source = () => readFileSync(new URL('./fixtures/native-docx/row-review.docx', import.meta.url));
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const author = 'w:id="8" w:author="Reviewer"';
const cell = (text: string, properties = '') => `<w:tc><w:tcPr>${properties}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
const row = (content: string, change = '') => `<w:tr>${change ? `<w:trPr>${change}</w:trPr>` : ''}${content}</w:tr>`;
const tableSource = (...rows: string[]) => zipSync({ 'word/document.xml': strToU8(`<w:document xmlns:w="${word}"><w:body><w:tbl>${rows.join('')}</w:tbl></w:body></w:document>`) });
const getTable = (document: Node) => document.content.find(node => node.type.name === 'table');
const firstColumn = (document: Node) => getTable(document)?.content.map(row => row.content[0]?.textContent);

describe('native Word row review', () => {
  it('preserves independent row and cell-text decisions and both whole-document outcomes', () => {
    const input = importDOCX(source(), labSchema);
    const pending = findTrackedSuggestions(input.document);
    const rows = pending.filter(change => change.type === 'structure');
    expect(pending).toHaveLength(6);
    expect(rows).toMatchObject([
      { user: { name: 'Mina Park' }, deletedNodes: [{ type: 'table_row' }] },
      { user: { name: 'Mina Park' }, insertedNodes: [{ type: 'table_row' }] },
    ]);
    // An independent text revision still exists when its row deletion alone is rejected.
    expect(findTrackedSuggestions(resolveTrackedSuggestion(input.document, rows[0]!.id, 'reject'))).toHaveLength(5);
    const output = exportDOCX(input.document);
    const xml = strFromU8(unzipSync(output.bytes)['word/document.xml']!);
    expect(xml).toMatch(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:del w:id="\d+" w:author="Mina Park"[^>]*\/><\/w:trPr>/u);
    expect(xml).toMatch(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:ins w:id="\d+" w:author="Mina Park"[^>]*\/><\/w:trPr>/u);
    const reopened = importDOCX(output.bytes, labSchema).document;
    expect(findTrackedSuggestions(reopened).map(change => [change.type, change.user.name, change.createdAt])).toEqual(
      pending.map(change => [change.type, change.user.name, change.createdAt]));
    for (const document of [input.document, reopened]) {
      expect(firstColumn(resolveTrackedDocument(document, 'accept'))).toEqual(['Station', 'Main inlet', 'Overflow inlet']);
      expect(firstColumn(resolveTrackedDocument(document, 'reject'))).toEqual(['Station', 'Retired inlet', 'Main inlet']);
    }
  });

  it('does not expose live-looking deleted rows in ordinary imports or vertically merged review tables', () => {
    const deleted = `<w:del ${author}/>`;
    const doc = tableSource(row(cell('Stable')), row(cell('Removed'), deleted));
    const plain = importDOCX(doc, new Schema(StarterKit.schema));
    expect(firstColumn(plain.document)).toEqual(['Stable']);
    expect(plain.report.issues.map(issue => issue.code)).toContain('docx-row-revision-projected');
    const grid = tableSource(row(cell('Merge origin', '<w:vMerge w:val="restart"/>') + cell('A')),
      row(cell('', '<w:vMerge/>') + cell('Removed'), deleted), row(cell('Second') + cell('B')));
    const projected = importDOCX(grid, labSchema);
    expect(findTrackedSuggestions(projected.document)).toEqual([]);
    expect(firstColumn(projected.document)).toEqual(['Merge origin', 'Second']);
    expect(projected.document.textContent).not.toContain('Removed');
    expect(projected.report.issues.map(issue => issue.code)).toContain('docx-row-revision-projected');

    const empty = importDOCX(tableSource(row(cell('Only'), deleted)), labSchema);
    expect(getTable(empty.document)).toBeUndefined();
    expect(empty.document.textContent).toBe('');
  });

  it('retains a Word row decision even when the cells have no separate text revision', () => {
    const pending = importDOCX(tableSource(row(cell('Stable')), row(cell('Removed'), `<w:del ${author}/>`)), labSchema).document;
    const reopened = importDOCX(exportDOCX(pending).bytes, labSchema).document;
    expect(findTrackedSuggestions(reopened)).toHaveLength(1);
    expect(firstColumn(resolveTrackedDocument(reopened, 'accept'))).toEqual(['Stable']);
    expect(firstColumn(resolveTrackedDocument(reopened, 'reject'))).toEqual(['Stable', 'Removed']);
  });
});
