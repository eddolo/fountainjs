// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { textPointToPosition } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { labSchema } from '../examples/react-app/src/conversion-lab';

const nativeSource = () => readFileSync(new URL('./fixtures/native-docx/field-review.docx', import.meta.url));

describe('native DOCX review comments', () => {
  it('recovers a range, point, author, and multiline text and retains them across DOCX and ODT', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const { document, comments, report } = importDOCX(nativeSource(), labSchema);
    expect(document.textContent).not.toContain('temperature log');
    expect(comments[0]).toMatchObject({ author: { name: 'Mina Park' }, anchor: { status: 'attached', quote: 'stayed cold' },
      comments: [{ createdAt: '2026-09-12T10:30:00.000Z', content: 'Can we cite the temperature log?\nPlease include the trip date.' }] });
    expect(comments[1]).toMatchObject({ author: { name: 'Ada Rivera' }, anchor: { status: 'attached', quote: '' }, comments: [{ data: { nativeDateMissing: true } }] });
    expect(comments[1]?.anchor.from).toBe(comments[1]?.anchor.to);
    expect(report.issues.map(issue => issue.code)).not.toContain('unrepresented-comments-relationship');

    const rewritten = exportDOCX(document, { comments });
    const files = unzipSync(rewritten.bytes);
    expect(strFromU8(files['word/_rels/document.xml.rels']!)).toContain('/comments" Target="comments.xml"');
    expect(strFromU8(files['[Content_Types].xml']!)).toContain('wordprocessingml.comments+xml');
    expect(importDOCX(rewritten.bytes, labSchema).comments).toEqual(comments);
    const odt = importODT(exportODT(document, { comments }).bytes, labSchema);
    expect(odt.comments.map(thread => [thread.author.name, thread.anchor.quote, thread.comments[0]?.content])).toEqual(
      comments.map(thread => [thread.author.name, thread.anchor.quote, thread.comments[0]?.content]));
    expect(odt.comments[1]?.comments[0]?.data?.nativeDateMissing).toBe(true);
  });

  it('reads only the relationship-owned story and keeps ambiguous anchors unplaced', () => {
    const files = unzipSync(nativeSource());
    const rel = 'word/_rels/document.xml.rels';
    const body = 'word/document.xml';
    files[rel] = strToU8(strFromU8(files[rel]!).replace(/Target="comments\.xml"/u, 'Target="review/notes.xml"'));
    files['word/review/notes.xml'] = files['word/comments.xml']!;
    delete files['word/comments.xml'];
    files[body] = strToU8(strFromU8(files[body]!).replace('<w:commentRangeStart w:id="0"/>', '<w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="0"/>'));
    const imported = importDOCX(zipSync(files), labSchema);
    expect(imported.comments.map(thread => thread.anchor.status)).toEqual(['orphaned', 'attached']);
    expect(imported.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-unplaced', sourcePart: 'word/review/notes.xml' }));

    files[rel] = strToU8(strFromU8(files[rel]!).replace('Target="review/notes.xml"', 'Target="https://word-comments.invalid/notes.xml" TargetMode="External"'));
    expect(importDOCX(zipSync(files), labSchema)).toMatchObject({ comments: [], report: { issues: expect.arrayContaining([expect.objectContaining({ code: 'docx-comment-part-unavailable' })]) } });
  });

  it('emits one range across blocks at the selected occurrences of reused text', () => {
    const sampleThread = importDOCX(nativeSource(), labSchema).comments[0]!;
    const leaf = labSchema.text('abc XYZ def');
    const paragraph = labSchema.node('paragraph', {}, [leaf]);
    const body = labSchema.node('doc', {}, [paragraph, paragraph, paragraph]);
    const from = textPointToPosition(body, [1, 0], 4);
    const to = textPointToPosition(body, [2, 0], 3);
    const exported = exportDOCX(body, { comments: [{ ...sampleThread, anchor: { type: 'inline', status: 'attached', from, to } }] });
    const { comments } = importDOCX(exported.bytes, labSchema);
    expect(comments[0]?.anchor).toMatchObject({ from, to, quote: 'XYZ def\nabc' });
    const xml = strFromU8(unzipSync(exported.bytes)['word/document.xml']!);
    expect(xml.match(/<w:commentRangeStart /gu)).toHaveLength(1);
    expect(xml.match(/<w:commentRangeEnd /gu)).toHaveLength(1);
  });
});
