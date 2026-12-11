import { SaxesParser, type SaxesTagNS } from 'saxes';

const opf = 'http://www.idpf.org/2007/opf';
const dc = 'http://purl.org/dc/elements/1.1/';

export type EPUBBookDetail = 'title' | 'creator' | 'description' | 'language';
interface ElementSpan { tag: SaxesTagNS; start: number; inner: number; end: number; close: number }

function metadataSpans(source: string) {
  const parser = new SaxesParser({ xmlns: true });
  const stack: Pick<ElementSpan, 'tag' | 'start' | 'inner'>[] = [];
  const fields = new Map<string, ElementSpan>();
  let metadata: ElementSpan | undefined;
  let version = '';
  let start = 0;
  parser.on('opentagstart', () => { start = source.lastIndexOf('<', parser.position - 1); });
  parser.on('opentag', tag => {
    if (!stack.length && tag.uri === opf && tag.local === 'package') version = tag.attributes.version?.value ?? '';
    stack.push({ tag, start, inner: parser.position });
  });
  parser.on('closetag', tag => {
    const current = stack.pop()!;
    if (metadata || stack[0]?.tag.uri !== opf || stack[0].tag.local !== 'package') return;
    const end = parser.position;
    const close = tag.isSelfClosing ? end - 2 : source.lastIndexOf('</', end - 1);
    const span = { ...current, end, close };
    if (stack.length === 1 && tag.uri === opf && tag.local === 'metadata') metadata = span;
    if (stack.length === 2 && stack[1].tag.uri === opf && stack[1].tag.local === 'metadata'
      && tag.uri === dc && !fields.has(tag.local)) fields.set(tag.local, span);
  });
  parser.write(source).close();
  return { metadata, fields, version };
}

export function epubPackageAllowsLinkTarget(source: string): boolean {
  return /^3(?:\.|$)/u.test(metadataSpans(source).version);
}

/** Preserve the OPF's namespace prefixes, attributes and unrelated entries.
 * Values supplied by the caller are already XML-escaped. */
export function replaceEPUBBookDetails(source: string, changes: ReadonlyMap<EPUBBookDetail, string>): string {
  const { metadata, fields } = metadataSpans(source);
  if (!metadata || metadata.tag.isSelfClosing) throw Error('The original EPUB has no editable metadata section.');
  const patches: { from: number; to: number; text: string }[] = [];
  const additions: string[] = [];
  for (const [name, value] of changes) {
    const field = fields.get(name);
    if (!field) {
      if (value) additions.push(`<dc:${name} xmlns:dc="${dc}">${value}</dc:${name}>`);
      continue;
    }
    const original = source.slice(field.inner, field.close);
    if (original.includes('<')) throw Error('The original EPUB metadata contains markup that requires the rebuilt export.');
    if (!value) {
      if (Object.keys(field.tag.attributes).length) {
        throw Error('Removing a metadata entry with attributes may detach other EPUB information. Use Export EPUB to remove it.');
      }
      patches.push({ from: field.start, to: field.end, text: '' });
    } else if (field.tag.isSelfClosing) {
      patches.push({ from: field.close, to: field.end, text: `>${value}</${field.tag.name}>` });
    } else {
      const leading = /^\s*/u.exec(original)![0].length;
      const trailing = /\s*$/u.exec(original.slice(leading))![0].length;
      patches.push({ from: field.inner + leading, to: field.close - trailing, text: value });
    }
  }
  if (additions.length) patches.push({ from: metadata.close, to: metadata.close, text: additions.join('') });
  return patches.sort((a, b) => b.from - a.from).reduce((xml, patch) =>
    xml.slice(0, patch.from) + patch.text + xml.slice(patch.to), source);
}
