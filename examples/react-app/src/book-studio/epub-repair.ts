import { strToU8, zipSync } from 'fflate';
import { SaxesParser } from 'saxes';
import { MAX_CHAPTER_BYTES, MAX_ARCHIVE_BYTES, OPF } from '../../../../src/epub/profile';
import { epubPreviewAddress } from './epub-preview-document';

const xhtml = 'http://www.w3.org/1999/xhtml';
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
type Counts = { rules: number; imports: number; titles: number };
type Frame = { name: string; inner: number; rule?: { start: number; end: number }; title?: boolean };

// Keep the publisher's tags, whitespace and entities. Only move a final,
// self-closing rule when its parent can be followed by another flow block.
function repairPage(xml: string, navigation: boolean, counts: Counts) {
  const parser = new SaxesParser({ xmlns: true });
  const stack: Frame[] = [];
  const patches: { from: number; to: number; text: string }[] = [];
  let start = 0;
  parser.on('opentagstart', () => { start = xml.lastIndexOf('<', parser.position - 1); });
  parser.on('opentag', tag => {
    const parent = stack.at(-1);
    const name = tag.uri === xhtml && !tag.prefix ? tag.local : '';
    if (parent) {
      if (name === 'title') parent.title = true;
      parent.rule = name === 'hr' && tag.isSelfClosing ? { start, end: parser.position } : undefined;
    }
    stack.push({ name, inner: parser.position });
  });
  parser.on('closetag', tag => {
    const frame = stack.pop()!;
    if (tag.isSelfClosing) return;
    const parent = stack.at(-1);
    const close = xml.lastIndexOf('</', parser.position - 1);
    if (navigation && frame.name === 'head' && parent?.name === 'html' && !frame.title) {
      patches.push({ from: close, to: close, text: '<title>Contents</title>' });
      counts.titles++;
    }
    if (frame.name === 'style' && parent?.name === 'head') {
      // Only a leading, complete remote import. Never fetch or inline the URL.
      const css = xml.slice(frame.inner, close);
      const match = /^\s*@import\s+url\(\s*(?:"https?:\/\/[^"<>]+"|'https?:\/\/[^'<>]+'|https?:\/\/[^\s"'()<>]+)\s*\)\s*;/iu.exec(css);
      if (match) {
        patches.push({ from: frame.inner, to: frame.inner + match[0].length, text: '' });
        counts.imports++;
      }
    }
    if (frame.rule === undefined || !/^(p|h[1-6])$/u.test(frame.name) ||
        !/^(body|div|section|article|blockquote)$/u.test(parent?.name ?? '')) return;
    if (/[^ \t\r\n]/u.test(xml.slice(frame.rule.end, close))) return;
    const rule = xml.slice(frame.rule.start, close);
    // HTML readers close a paragraph at <hr> and create a blank paragraph
    // at the unmatched </p>. Keep that line explicit in valid XHTML.
    patches.push({ from: frame.rule.start, to: parser.position, text: xml.slice(close, parser.position) +
      rule + (frame.name === 'p' ? '<p></p>' : '') });
    counts.rules++;
  });
  parser.write(xml).close();
  let result = '', offset = 0;
  for (const patch of patches) {
    if (patch.from < offset) throw Error('Overlapping EPUB repairs. Choose Rebuilt EPUB.');
    result += xml.slice(offset, patch.from) + patch.text;
    offset = patch.to;
  }
  return result + xml.slice(offset);
}

export function repairLayout(archive: Record<string, Uint8Array>, packagePath: string, chapters: readonly string[]) {
  if (archive['META-INF/signatures.xml']) throw Error('Repair would invalidate the EPUB signature.');
  const paths = new Set(chapters);
  const navigation = new Set<string>();
  const parser = new SaxesParser({ xmlns: true });
  parser.on('opentag', tag => {
    if (tag.uri !== OPF || tag.local !== 'item' || tag.attributes['media-type']?.value !== 'application/xhtml+xml'
      || !tag.attributes.properties?.value.split(/\s+/u).includes('nav')) return;
    const path = epubPreviewAddress(packagePath, tag.attributes.href?.value ?? '')?.path;
    if (path) { navigation.add(path); paths.add(path); }
  });
  parser.write(decoder.decode(archive[packagePath])).close();
  const counts = { rules: 0, imports: 0, titles: 0 };
  for (const path of paths) {
    if (!archive[path] || archive[path].length > MAX_CHAPTER_BYTES) throw Error('Cannot inspect the EPUB reading file.');
    const xml = decoder.decode(archive[path]);
    const fixed = repairPage(xml, navigation.has(path), counts);
    if (fixed !== xml) archive[path] = strToU8(fixed);
  }
  const notes: string[] = [];
  if (counts.rules) notes.push('Moved misplaced dividers outside text blocks (' + counts.rules + ').');
  if (counts.titles) notes.push('Added a missing navigation document title.');
  if (counts.imports) notes.push('Removed remote stylesheet imports (' + counts.imports + '). Check fonts and spacing.');
  if (!notes.length) return;
  const { mimetype, ...entries } = archive;
  const bytes = Uint8Array.from(zipSync({ mimetype: [mimetype, { level: 0 }], ...entries }, { level: 6 }));
  if (bytes.length > MAX_ARCHIVE_BYTES) throw Error('The repaired EPUB exceeds the size limit.');
  return { bytes, notes };
}
