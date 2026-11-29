// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Schema, StarterKit, textPointToPosition } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { labSchema } from '../examples/react-app/src/conversion-lab';

const nativeSource = () => readFileSync(new URL('./fixtures/native-docx/field-review.docx', import.meta.url));
const threadSource = () => readFileSync(new URL('./fixtures/native-docx/thread-review.docx', import.meta.url));
const richSource = () => readFileSync(new URL('./fixtures/native-docx/rich-review.docx', import.meta.url));

describe('native DOCX review comments', () => {
  it('retains common Word comment marks, paragraphs and line breaks on import and export', () => {
    const opened = importDOCX(richSource(), labSchema);
    const [thread] = opened.comments;
    expect(thread?.anchor).toMatchObject({ status: 'attached', quote: 'stayed cold' });
    expect(opened.report.issues).not.toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
    const content = thread?.comments[0]?.content;
    expect(content).toMatchObject({ type: 'doc', content: [
      { type: 'paragraph', content: [
        { text: 'Can we cite ' },
        { text: 'the temperature log', marks: [{ type: 'strong' }, { type: 'underline' }] },
        { text: '?' }, { type: 'hard_break' }, { text: 'Use the field copy.' },
      ] },
      { type: 'paragraph', content: [
        { text: 'Please include the ' }, { text: 'trip date', marks: [{ type: 'em' }] }, { text: '.' },
      ] },
    ] });
    const rewritten = exportDOCX(opened.document, { comments: opened.comments });
    expect(rewritten.report.issues).not.toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
    expect(importDOCX(rewritten.bytes, labSchema).comments).toEqual(opened.comments);

    const writer = exportODT(opened.document, { comments: opened.comments });
    expect(writer.issues).not.toContainEqual(expect.objectContaining({ code: 'odt-comment-format-projected' }));
    const native = strFromU8(unzipSync(writer.bytes)['content.xml']!);
    expect(native).toContain('<text:line-break/>');
    const [converted] = importODT(writer.bytes, labSchema).comments;
    expect(converted).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
  });

  it('retains supported runs and reports unsupported comment formatting and links', () => {
    const files = unzipSync(richSource());
    const name = 'word/comments.xml';
    files[name] = strToU8(strFromU8(files[name]!).replace('<w:u w:val="single"/>', '<w:u w:val="double"/>')
      .replace('<w:r><w:t>Use the field copy.</w:t></w:r>', '<w:hyperlink r:id="external"><w:r><w:t>Use the field copy.</w:t></w:r></w:hyperlink>'));
    const data = zipSync(files);
    const opened = importDOCX(data, labSchema);
    expect(opened.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected', sourcePart: name }));
    const content = opened.comments[0]!.comments[0]!.content;
    expect(JSON.stringify(content)).toContain('Use the field copy.');
    expect(JSON.stringify(content)).toContain('"strong"');
    expect(JSON.stringify(content)).not.toMatch(/underline|external/);

    const schema = new Schema({ ...StarterKit.schema, marks: {} });
    const stripped = importDOCX(data, schema);
    expect(stripped.comments[0]!.comments[0]!.content).toMatchObject({ type: 'doc' });
    expect(JSON.stringify(stripped.comments[0]!.comments[0]!.content)).not.toContain('"strong"');
    expect(stripped.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
  });

  it('retains separate reply authors, dates and resolved state in the native conversation part', () => {
    const opened = importDOCX(threadSource(), labSchema);
    expect(opened.comments).toHaveLength(2);
    const [thread] = opened.comments;
    expect(thread).toMatchObject({ resolved: true, anchor: { status: 'attached', quote: 'stayed cold' }, comments: [
      { author: { name: 'Mina Park' }, content: 'Can we cite the temperature log?\nPlease include the trip date.' },
      { author: { name: 'Nora Chen' }, content: 'Temperature log attached.', createdAt: '2026-09-12T10:45:00.000Z' },
    ] });
    const exported = exportDOCX(opened.document, { comments: opened.comments });
    const entries = unzipSync(exported.bytes);
    expect(strFromU8(entries['word/commentsExtended.xml']!)).toContain('w15:done="1"');
    expect(strFromU8(entries['word/commentsExtended.xml']!)).toContain('w15:paraIdParent="60000000"');
    expect(strFromU8(entries['word/comments.xml']!)).toContain('w:author="Nora Chen"');
    expect(strFromU8(entries['[Content_Types].xml']!)).toContain('wordprocessingml.commentsExtended+xml');
    const reopened = importDOCX(exported.bytes, labSchema);
    expect(reopened.comments.map(item => [item.anchor, item.resolved, item.comments.map(message => [message.author.name, message.content, message.createdAt])]))
      .toEqual(opened.comments.map(item => [item.anchor, item.resolved, item.comments.map(message => [message.author.name, message.content, message.createdAt])]));
  });

  it('reads a reply without a body marker and keeps ambiguous links or external thread metadata separate', () => {
    const files = unzipSync(threadSource());
    const original = strFromU8(files['word/commentsExtended.xml']!);
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']!).replace('<w:r><w:commentReference w:id="1"/></w:r>', ''));
    expect(importDOCX(zipSync(files), labSchema).comments[0]?.comments).toHaveLength(2);

    files['word/commentsExtended.xml'] = strToU8(original.replace('w15:paraIdParent="01000000"', 'w15:paraIdParent="5AF00001"'));
    const broken = importDOCX(zipSync(files), labSchema);
    expect(broken.comments).toHaveLength(3);
    expect(broken.report.issues.map(issue => issue.code)).toContain('docx-comment-thread-unbound');
    expect(broken.comments.find(thread => thread.author.name === 'Nora Chen')?.comments[0]?.content).toBe('Temperature log attached.');

    files['word/commentsExtended.xml'] = strToU8(original.replace('w15:paraId="5AF00001"', 'w15:paraId="5AF00001" xmlns:alias="http://schemas.microsoft.com/office/word/2012/wordml" alias:paraId="5AF00002"'));
    const ambiguous = importDOCX(zipSync(files), labSchema);
    expect(ambiguous.comments).toHaveLength(3);
    expect(ambiguous.report.issues.map(issue => issue.code)).toContain('docx-comment-thread-unbound');

    const relationship = 'word/_rels/document.xml.rels';
    files['word/commentsExtended.xml'] = strToU8(original);
    files[relationship] = strToU8(strFromU8(files[relationship]!).replace('Target="commentsExtended.xml"', 'Target="https://word-comments.invalid/thread.xml" TargetMode="External"'));
    const external = importDOCX(zipSync(files), labSchema);
    expect(external.report.issues.map(issue => issue.code)).toContain('docx-comment-thread-part-unavailable');
    expect(external.comments.map(thread => thread.resolved)).toEqual([false, false, false]);
  });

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
