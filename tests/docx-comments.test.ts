// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Schema, StarterKit, textPointToPosition } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { labSchema } from '../examples/react-app/src/conversion-lab';
import { makeCharacterStyledWordComment, makeHighlightedWordComment, makeThemeColoredWordComment, wordCommentThemeSamples } from './fixtures/docx-comment-style';

const nativeSource = () => readFileSync(new URL('./fixtures/native-docx/field-review.docx', import.meta.url));
const threadSource = () => readFileSync(new URL('./fixtures/native-docx/thread-review.docx', import.meta.url));
const richSource = () => readFileSync(new URL('./fixtures/native-docx/rich-review.docx', import.meta.url));
const linkedSource = () => readFileSync(new URL('./fixtures/native-docx/linked-review.docx', import.meta.url));
const styledSource = () => readFileSync(new URL('./fixtures/native-docx/comment-paragraph-style.docx', import.meta.url));
const citationsPart = 'word/_rels/comments.xml.rels';
const citationURL = 'https://example.com/field-log?day=12&view=review#temperature';

describe('native DOCX review comments', () => {
  it('retains native and custom comment highlights when converting from Word to Writer and back', () => {
    const source = importDOCX(makeHighlightedWordComment(), labSchema);
    const thread = source.comments[0]!;
    const content = thread.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected a rich comment.');
    const highlights = content.content!.flatMap(p => p.content!).filter(run => run.type === 'text').map(run => [
      run.text, run.marks?.find(mark => mark.type === 'highlight')?.attrs?.color,
    ]);
    expect(highlights).toEqual(expect.arrayContaining([
      ['Can we cite ', '#ffff00'], ['the temperature log', undefined], ['Use the field copy.', '#b8e3d4'], ['trip date', '#00ffff'],
    ]));
    const commentWarnings = (imported: typeof source) => imported.report.issues.filter(issue => issue.code === 'docx-comment-format-projected');
    expect(commentWarnings(source)).toEqual(commentWarnings(importDOCX(styledSource(), labSchema)));

    const writer = exportODT(source.document, { comments: source.comments });
    expect(writer.issues.map(issue => issue.code)).not.toContain('odt-comment-format-projected');
    const odt = importODT(writer.bytes, labSchema);
    expect(odt.comments[0]).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
    const word = exportDOCX(odt.document, { comments: odt.comments });
    expect(word.report.issues.map(issue => issue.code)).not.toContain('docx-comment-format-projected');
    const commentXML = strFromU8(unzipSync(word.bytes)['word/comments.xml']!);
    expect(commentXML).toMatch(/<w:highlight w:val="yellow"\/>/u);
    expect(commentXML).toMatch(/<w:shd w:val="clear" w:color="auto" w:fill="b8e3d4"\/>/iu);
    expect(importDOCX(word.bytes, labSchema).comments[0]).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
  });

  it('materializes a named comment paragraph style and keeps direct run overrides across both formats', () => {
    const imported = importDOCX(styledSource(), labSchema);
    const [thread] = imported.comments;
    expect(thread?.anchor).toMatchObject({ status: 'attached', quote: 'stayed cold' });
    const content = thread!.comments[0]!.content;
    expect(content).toMatchObject({ type: 'doc', content: [
      { type: 'paragraph', content: [
        { text: 'Can we cite ', marks: [
          { type: 'font_family', attrs: { family: 'Liberation Mono' } },
          { type: 'font_size', attrs: { size: '13.5pt' } },
          { type: 'text_color', attrs: { color: '#395a42' } },
        ] },
        { text: 'the temperature log', marks: [
          { type: 'font_family', attrs: { family: 'Liberation Serif' } },
          { type: 'font_size', attrs: { size: '16.5pt' } },
          { type: 'strong' }, { type: 'underline' },
          { type: 'text_color', attrs: { color: '#32536a' } },
        ] },
        { text: '?' }, { type: 'hard_break' }, { text: 'Use the field copy.' },
      ] },
      { type: 'paragraph', content: [{ text: 'Please include the ' }, { text: 'trip date' }, { text: '.' }] },
    ] });
    const unstyledSource = readFileSync(new URL('./fixtures/native-docx/typography-review.docx', import.meta.url));
    expect(imported.document.toJSON()).toEqual(importDOCX(unstyledSource, labSchema).document.toJSON());
    for (const reopened of [
      importDOCX(exportDOCX(imported.document, { comments: imported.comments }).bytes, labSchema),
      importODT(exportODT(imported.document, { comments: imported.comments }).bytes, labSchema),
    ]) {
      expect(reopened.comments[0]).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
    }
  });

  it.each([true, false])('retains an inherited character style and direct size in a comment (paragraph style %s)', withParagraphStyle => {
    const imported = importDOCX(makeCharacterStyledWordComment(withParagraphStyle), labSchema);
    const thread = imported.comments[0]!;
    const content = thread.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected comment marks.');
    expect(content.content?.[0]?.content?.[1]).toEqual({ text: 'the temperature log', type: 'text', marks: [
      { type: 'font_family', attrs: { family: 'Liberation Serif' } },
      { type: 'font_size', attrs: { size: '16.5pt' } },
      { type: 'strong' }, { type: 'underline' },
      { type: 'text_color', attrs: { color: '#32536a' } },
    ] });
    expect(thread.anchor).toMatchObject({ status: 'attached', quote: 'stayed cold' });
    for (const reopened of [
      importDOCX(exportDOCX(imported.document, { comments: imported.comments }).bytes, labSchema),
      importODT(exportODT(imported.document, { comments: imported.comments }).bytes, labSchema),
    ]) expect(reopened.comments[0]).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
  });

  it('keeps supported direct formatting when a comment character style is missing', () => {
    const files = unzipSync(makeCharacterStyledWordComment());
    const part = 'word/comments.xml';
    files[part] = strToU8(strFromU8(files[part]!).replace('w:val="ReviewCitation"', 'w:val="MissingReviewCitation"'));
    const imported = importDOCX(zipSync(files), labSchema);
    const content = imported.comments[0]!.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected comment marks.');
    expect(content.content?.[0]?.content?.[1]).toEqual({ text: 'the temperature log', type: 'text', marks: [
      { type: 'font_family', attrs: { family: 'Liberation Mono' } },
      { type: 'font_size', attrs: { size: '16.5pt' } },
      { type: 'text_color', attrs: { color: '#395a42' } },
    ] });
    expect(imported.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected', sourcePart: part }));
  });

  it.each([true, false])('retains theme tint, shade and mapped color in comments (paragraph style %s)', withParagraphStyle => {
    const imported = importDOCX(makeThemeColoredWordComment(withParagraphStyle), labSchema);
    const thread = imported.comments[0]!;
    const content = thread.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected comment marks.');
    for (const [text, color] of wordCommentThemeSamples) {
      const run = content.content?.[0]?.content?.find(node => node.text?.trim() === text);
      expect(run?.marks?.find(mark => mark.type === 'text_color')?.attrs?.color).toBe(color);
    }
    const citation = content.content?.[0]?.content?.find(node => node.text === 'the temperature log');
    expect(citation?.marks).toEqual(expect.arrayContaining([
      { type: 'font_size', attrs: { size: '16.5pt' } }, { type: 'strong' }, { type: 'underline' },
    ]));
    expect(imported.report.issues).toContainEqual(expect.objectContaining({ code: 'theme-color-materialized', severity: 'info' }));
    for (const reopened of [
      importDOCX(exportDOCX(imported.document, { comments: imported.comments }).bytes, labSchema),
      importODT(exportODT(imported.document, { comments: imported.comments }).bytes, labSchema),
    ]) expect(reopened.comments[0]).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
  });

  it('reports unavailable comment colors from an external theme and retains the other formatting', () => {
    const archive = unzipSync(makeThemeColoredWordComment());
    const relationships = 'word/_rels/document.xml.rels';
    archive[relationships] = strToU8(strFromU8(archive[relationships]!).replace(
      'Target="theme/theme1.xml"', 'Target="https://example.invalid/theme.xml" TargetMode="External"'));
    const imported = importDOCX(zipSync(archive), labSchema);
    const content = imported.comments[0]!.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected comment formatting to survive.');
    for (const [text] of wordCommentThemeSamples) {
      const run = content.content?.[0]?.content?.find(node => node.text?.trim() === text);
      expect(run?.marks?.some(mark => mark.type === 'text_color')).toBe(false);
      expect(run?.marks?.some(mark => mark.type === 'font_size')).toBe(true);
    }
    expect(imported.report.issues.map(issue => issue.code)).toEqual(expect.arrayContaining([
      'external-theme-not-imported', 'docx-comment-format-projected',
    ]));
  });

  it('honors direct automatic color and reports unknown comment paragraph styles without losing other formatting', () => {
    const files = unzipSync(styledSource());
    const part = 'word/comments.xml';
    const original = strFromU8(files[part]!);
    for (const color of ['w:val="auto"', 'w:val="993366" w:themeColor="unknownAccent"']) {
      files[part] = strToU8(original.replace('<w:r><w:t xml:space="preserve">Can we cite ',
        `<w:r><w:rPr><w:color ${color}/></w:rPr><w:t xml:space="preserve">Can we cite `));
      const opened = importDOCX(zipSync(files), labSchema);
      const content = opened.comments[0]!.comments[0]!.content;
      if (typeof content === 'string') throw new Error('Expected styled comment paragraphs.');
      expect(content.content?.[0]?.content?.[0]).toEqual({ type: 'text', text: 'Can we cite ', marks: [
        { type: 'font_family', attrs: { family: 'Liberation Mono' } }, { type: 'font_size', attrs: { size: '13.5pt' } },
      ] });
    }

    files[part] = strToU8(original.replaceAll('w:val="CommentText"', 'w:val="UnknownReviewStyle"'));
    const missing = importDOCX(zipSync(files), labSchema);
    expect(missing.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected', sourcePart: part }));
    const projected = missing.comments[0]!.comments[0]!.content;
    if (typeof projected === 'string') throw new Error('Expected the direct formatting to survive.');
    expect(projected.content?.[0]?.content?.[0]).toEqual({ type: 'text', text: 'Can we cite ' });
    expect(JSON.stringify(projected)).toContain('Liberation Serif');
    expect(JSON.stringify(projected)).not.toContain('Liberation Mono');
  });

  it.each(['docx', 'odt'] as const)('preserves explicit %s comment typography through both office formats', format => {
    const source = readFileSync(new URL(`./fixtures/native-${format}/typography-review.${format}`, import.meta.url));
    const opened = format === 'docx' ? importDOCX(source, labSchema) : importODT(source, labSchema);
    const [thread] = opened.comments;
    const content = thread!.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected styled comment paragraphs.');
    const marks = content.content?.[0]?.content?.find(node => node.text === 'the temperature log')?.marks;
    expect(marks).toEqual(expect.arrayContaining([
      { type: 'font_family', attrs: { family: 'Liberation Serif' } },
      { type: 'font_size', attrs: { size: '16.5pt' } },
      { type: 'text_color', attrs: { color: '#32536a' } },
      { type: 'strong' }, { type: 'underline' },
    ]));
    expect(content.content?.[0]?.content?.[0]).toEqual({ type: 'text', text: 'Can we cite ' });
    expect(thread?.anchor).toMatchObject({ status: 'attached', quote: 'stayed cold' });

    const word = exportDOCX(opened.document, { comments: opened.comments });
    const writer = exportODT(opened.document, { comments: opened.comments });
    expect(word.report.issues.some(issue => issue.code === 'docx-comment-format-projected')).toBe(false);
    expect(writer.issues.some(issue => issue.code === 'odt-comment-format-projected')).toBe(false);
    for (const result of [importDOCX(word.bytes, labSchema), importODT(writer.bytes, labSchema)]) {
      expect(result.comments[0]).toMatchObject({ anchor: { quote: 'stayed cold' }, comments: [{ content }] });
      expect(('report' in result ? result.report.issues : result.issues).some(issue => issue.code.endsWith('comment-format-projected'))).toBe(false);
    }
  });

  it('reports unavailable typography on import and unrepresentable sizes on export', () => {
    const source = readFileSync(new URL('./fixtures/native-docx/typography-review.docx', import.meta.url));
    const opened = importDOCX(source, labSchema);
    const limited = new Schema({ ...StarterKit.schema, marks: { strong: StarterKit.schema.marks!.strong! } });
    const stripped = importDOCX(source, limited);
    expect(stripped.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
    expect(JSON.stringify(stripped.comments)).toContain('the temperature log');
    expect(JSON.stringify(stripped.comments)).not.toContain('font_family');

    const files = unzipSync(source);
    const part = 'word/comments.xml';
    files[part] = strToU8(strFromU8(files[part]!).replace('w:val="32536A"', 'w:val="32536A" w:themeColor="unknownAccent"'));
    const themed = importDOCX(zipSync(files), labSchema);
    expect(themed.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
    expect(JSON.stringify(themed.comments)).not.toContain('text_color');

    const comments = opened.comments.map(thread => ({
      ...thread, comments: thread.comments.map(message => ({
        ...message, content: JSON.parse(JSON.stringify(message.content).replace('"16.5pt"', '"1.5em"')),
      })),
    }));
    expect(exportDOCX(opened.document, { comments }).report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
    expect(exportODT(opened.document, { comments }).issues).toContainEqual(expect.objectContaining({ code: 'odt-mark-omitted' }));
  });

  it('keeps a comment-local citation spanning multiple styled runs in Word and Writer', () => {
    const imported = importDOCX(linkedSource(), labSchema);
    const content = imported.comments[0]!.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected a structured comment.');
    expect(content.content?.at(-1)?.content).toMatchObject([
      { text: 'Source: ' },
      { text: 'field ', marks: [{ type: 'link', attrs: { href: citationURL } }] },
      { text: 'temperature log', marks: [{ type: 'strong' }, { type: 'link', attrs: { href: citationURL } }] },
    ]);
    const word = exportDOCX(imported.document, { comments: imported.comments });
    const files = unzipSync(word.bytes);
    expect(strFromU8(files[citationsPart]!)).toContain('Target="https://example.com/field-log?day=12&amp;view=review#temperature" TargetMode="External"');
    expect(strFromU8(files['word/comments.xml']!).match(/<w:hyperlink /gu)).toHaveLength(1);
    expect(strFromU8(files['word/_rels/document.xml.rels']!)).not.toContain('field-log');
    expect(importDOCX(word.bytes, labSchema).comments).toEqual(imported.comments);
    const writer = exportODT(imported.document, { comments: imported.comments });
    const annotations = strFromU8(unzipSync(writer.bytes)['content.xml']!);
    expect(annotations).toMatch(/>field <\/text:a><text:span [^>]+><text:a [^>]+>temperature log<\/text:a><\/text:span>/u);
    expect(importODT(writer.bytes, labSchema).comments[0]?.comments[0]?.content).toEqual(content);
    const unsupported = {
      ...content, content: content.content?.map(block => ({ ...block, content: block.content?.map(node => ({
        ...node, marks: node.marks?.map(mark => mark.type === 'link' ? { ...mark, attrs: { ...mark.attrs, href: '#local' } } : mark),
      })) })),
    };
    const comments = imported.comments.map(thread => ({ ...thread, comments: [{ ...thread.comments[0]!, content: unsupported }] }));
    const blocked = exportDOCX(imported.document, { comments });
    expect(unzipSync(blocked.bytes)[citationsPart]).toBeUndefined();
    expect(blocked.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
    expect(JSON.stringify(importDOCX(blocked.bytes, labSchema).comments)).toContain('temperature log');
  });

  it('keeps labels for unavailable, ambiguous and disallowed comment-local relationships', () => {
    const files = unzipSync(linkedSource());
    const original = strFromU8(files[citationsPart]!);
    const relationship = /<Relationship .*?\/>/u.exec(original)?.[0];
    expect(relationship).toBeTruthy();
    for (const changed of [
      undefined,
      original.replace(/Target="[^"]+"/u, 'Target="file:///opt/review.txt"'),
      original.replace(' TargetMode="External"', ''),
      original.replace('</Relationships>', `${relationship}</Relationships>`),
    ]) {
      if (changed === undefined) delete files[citationsPart];
      else files[citationsPart] = strToU8(changed);
      const imported = importDOCX(zipSync(files), labSchema);
      expect(imported.report.issues).toContainEqual(expect.objectContaining({ code: 'docx-comment-format-projected' }));
      const content = JSON.stringify(imported.comments[0]?.comments[0]?.content);
      expect(content).toContain('temperature log');
      expect(content).not.toContain('"link"');
    }
    files[citationsPart] = strToU8(original.replace(/Target="[^"]+"/u, 'Target="mailto:lab@example.com"'));
    const mail = importDOCX(zipSync(files), labSchema);
    expect(JSON.stringify(mail.comments[0]?.comments[0]?.content)).toContain('mailto:lab@example.com');

    const docRelationships = 'word/_rels/document.xml.rels';
    files[docRelationships] = strToU8(strFromU8(files[docRelationships]!).replace('Target="comments.xml"', 'Target="review/notes.xml"'));
    files['word/review/notes.xml'] = files['word/comments.xml']!;
    files['word/review/_rels/notes.xml.rels'] = strToU8(original);
    delete files['word/comments.xml'];
    delete files[citationsPart];
    const moved = importDOCX(zipSync(files), labSchema);
    expect(JSON.stringify(moved.comments[0]?.comments[0]?.content)).toContain(citationURL);
  });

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
