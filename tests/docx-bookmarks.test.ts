import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { composeExtensions, HTMLAnchorExtension, Schema, StarterKit } from '../src';
import { exportDOCX, importDOCX } from '../src/docx';

const schema = new Schema(composeExtensions([...StarterKit.extensions, HTMLAnchorExtension]).schema);

describe('Word body bookmarks', () => {
  it('does not send readers to the first of several identical bookmarks', () => {
    const link = (href: string) => schema.text('Read ' + href, [schema.mark('link', { href })]);
    const target = (id: string) => schema.node('paragraph', {}, [schema.node('html_anchor', { id }), schema.text(id)]);
    const doc = schema.node('doc', {}, [
      schema.node('paragraph', {}, [link('#shared'), link('#unique')]),
      target('shared'), target('unique'), target('shared'), target('shared'),
    ]);
    const result = exportDOCX(doc);
    const xml = strFromU8(unzipSync(result.bytes)['word/document.xml']);
    expect(xml).toContain('Read #shared');
    expect(xml).not.toContain('w:anchor="shared"');
    expect(xml).toContain('w:anchor="unique"');
    expect(result.report.issues.map(issue => issue.code)).toContain('word-bookmark-link-omitted');
  });

  it('writes a local hyperlink and a paired bookmark, retaining unresolved labels and separate external links', () => {
    const linked = (title: string, href: string) => schema.text(title, [schema.mark('link', { href })]);
    const paragraph = schema.node('paragraph', {}, [
      linked('Read the survey', '#Depth%20survey'), schema.text(' then '),
      linked('Read the missing section', '#missing'), schema.text(' or '),
      linked('Visit the reference', 'https://example.com/reference'),
    ]);
    const heading = schema.node('heading', { level: 2 }, [
      schema.node('html_anchor', { id: 'Depth survey' }), schema.text('Depth survey'),
    ]);
    const exported = exportDOCX(schema.node('doc', {}, [paragraph, heading]));
    const parts = unzipSync(exported.bytes);
    const document = strFromU8(parts['word/document.xml']!);
    const relationships = strFromU8(parts['word/_rels/document.xml.rels']!);
    expect(document).toContain('w:anchor="FountainBookmark_1"');
    expect(document).toContain('<w:bookmarkStart w:id="1" w:name="FountainBookmark_1"/><w:bookmarkEnd w:id="1"/>');
    expect(relationships).not.toContain('Depth%20survey');
    expect(relationships).toContain('https://example.com/reference');
    expect(exported.report.issues.map(issue => issue.code)).toContain('word-bookmark-link-omitted');

    const reopened = importDOCX(exported.bytes, schema).document;
    expect(reopened.child(0).child(0).marks.find(mark => mark.type.name === 'link')?.attrs)
      .toMatchObject({ href: '#FountainBookmark_1', target: '_self' });
    expect(reopened.child(0).content.some(inline => inline.textContent.includes('Read the missing section')
      && !inline.marks.some(mark => mark.type.name === 'link'))).toBe(true);
    expect(reopened.child(1).child(0).attrs.id).toBe('FountainBookmark_1');
    expect(reopened.child(1).textContent).toBe('Depth survey');

    // Writer duplicates the start without an end on an empty destination.
    const start = '<w:bookmarkStart w:id="1" w:name="FountainBookmark_1"/>';
    const shadow = '<w:bookmarkStart w:id="9" w:name="FountainBookmark_1"/>';
    for (const between of ['', '<w:r><w:t>Other location</w:t></w:r>', '<w:bookmarkEnd w:id="9"/>']) {
      parts['word/document.xml'] = strToU8(document.replace(start, shadow + between + start));
      const restored = importDOCX(zipSync(parts), schema).document;
      expect(restored.child(0).child(0).marks.some(mark => mark.type.name === 'link')).toBe(between === '');
      expect(restored.child(1).content.filter(node => node.type.name === 'html_anchor')).toHaveLength(between ? 0 : 1);
    }

    parts['word/document.xml'] = strToU8(document.replace('<w:bookmarkEnd w:id="1"/>', ''));
    const dangling = importDOCX(zipSync(parts), schema);
    expect(dangling.document.child(0).child(0).marks.some(mark => mark.type.name === 'link')).toBe(false);
    expect(dangling.document.textContent).toContain('Read the survey');
    expect(dangling.report.issues.map(issue => issue.code)).toContain('word-bookmark-link-omitted');
  });
});
