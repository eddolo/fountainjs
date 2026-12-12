import { SaxesParser, type SaxesTagNS } from 'saxes';

const opf = 'http://www.idpf.org/2007/opf';
const dc = 'http://purl.org/dc/elements/1.1/';

export type EPUBBookDetail = 'title' | 'creator' | 'description' | 'language';
interface ElementSpan { tag: SaxesTagNS; start: number; inner: number; end: number; close: number }

function metadataSpans(source: string, inspectCover = false) {
  const parser = new SaxesParser({ xmlns: true });
  const stack: Pick<ElementSpan, 'tag' | 'start' | 'inner'>[] = [];
  const fields = new Map<string, ElementSpan>();
  let metadata: ElementSpan | undefined;
  let manifest: ElementSpan | undefined;
  const covers: ElementSpan[] = [], legacy: ElementSpan[] = [];
  const ids = new Set<string>(), names = new Set<string>();
  const attributes = new Map<SaxesTagNS, Map<string, { from: number; to: number }>>();
  let positions = new Map<string, { from: number; to: number }>();
  if (inspectCover) parser.on('attribute', attr => {
    if (attr.name !== 'properties' && attr.name !== 'content') return;
    const to = parser.position - 1;
    const from = source.lastIndexOf(source[to], to - 1) + 1;
    positions.set(attr.name, { from, to });
  });
  let version = '';
  let start = 0;
  parser.on('opentagstart', () => { start = source.lastIndexOf('<', parser.position - 1); });
  parser.on('opentag', tag => {
    if (!stack.length && tag.uri === opf && tag.local === 'package') version = tag.attributes.version?.value ?? '';
    if (inspectCover) {
      if (tag.attributes.id) ids.add(tag.attributes.id.value);
      if (tag.attributes['xml:base']) throw Error('Use Export EPUB for covers with a custom XML base.');
      if (positions.size) {
        attributes.set(tag, positions);
        positions = new Map();
      }
      const href = tag.attributes.href?.value;
      if (href) {
        try { names.add(decodeURIComponent(href.split('/').at(-1)!).toLowerCase()); }
        catch { throw Error('Use Export EPUB to replace a cover with an invalid package path.'); }
      }
    }
    stack.push({ tag, start, inner: parser.position });
  });
  parser.on('closetag', tag => {
    const current = stack.pop()!;
    if (stack[0]?.tag.uri !== opf || stack[0].tag.local !== 'package') return;
    const end = parser.position;
    const close = tag.isSelfClosing ? end - 2 : source.lastIndexOf('</', end - 1);
    const span = { ...current, end, close };
    if (inspectCover && tag.uri === opf) {
      if (stack.length === 1 && tag.local === 'manifest') manifest = span;
      if (stack.length === 2 && stack[1].tag.uri === opf) {
        if (stack[1].tag.local === 'manifest' && tag.local === 'item'
          && tag.attributes.properties?.value.split(/\s+/u).includes('cover-image')) covers.push(span);
        if (stack[1].tag.local === 'metadata' && tag.local === 'meta' && tag.attributes.name?.value === 'cover') legacy.push(span);
      }
    }
    if (metadata) return;
    if (stack.length === 1 && tag.uri === opf && tag.local === 'metadata') metadata = span;
    if (stack.length === 2 && stack[1].tag.uri === opf && stack[1].tag.local === 'metadata'
      && tag.uri === dc && !fields.has(tag.local)) fields.set(tag.local, span);
  });
  parser.write(source).close();
  return { metadata, fields, version, manifest, covers, legacy, ids, names, attributes };
}

export function isEPUB3Package(source: string): boolean {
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

// A cover can also be an illustration, CSS background or title-page image.
// Redirect the publication's cover declaration without overwriting any resource.
export function changePackageCover(source: string, archive: Record<string, Uint8Array>, packagePath: string, image?: string) {
  const { metadata, manifest, version, covers, legacy, ids, names, attributes } = metadataSpans(source, true);
  const modern = /^3(?:\.|$)/u.test(version);
  const unsupported = () => Error('The original cover declaration cannot be changed safely. Use Export EPUB.');
  if (!manifest || !metadata || (!modern && !/^2(?:\.|$)/u.test(version)) ||
    covers.length > 1 || legacy.length > 1 || (!modern && covers.length) ||
    (covers.length && legacy.length && covers[0].tag.attributes.id?.value !== legacy[0].tag.attributes.content?.value)) throw unsupported();
  if (!image && !covers.length && !legacy.length) {
    throw Error('This cover comes from the illustrated title page. Edit the artwork or use Export EPUB to change the cover.');
  }
  const patches: { from: number; to: number; text: string }[] = [];
  const append = (parent: ElementSpan, markup: string) => {
    if (parent.tag.isSelfClosing) throw unsupported();
    patches.push({ from: parent.close, to: parent.close, text: markup });
  };
  const replaceAttribute = ({ tag, start }: ElementSpan, key: string, value: string) => {
    const pos = attributes.get(tag)?.get(key);
    if (!pos || pos.from <= start) throw unsupported();
    if (value) patches.push({ ...pos, text: value });
    else {
      const name = source.lastIndexOf(key, pos.from - 1);
      if (name < start || !/^properties\s*=\s*["']$/u.test(source.slice(name, pos.from))) throw unsupported();
      patches.push({ from: name, to: pos.to + 1, text: '' });
    }
  };
  if (covers.length) {
    const other = covers[0].tag.attributes.properties.value.split(/\s+/u).filter(v => v && v !== 'cover-image');
    replaceAttribute(covers[0], 'properties', other.join(' ').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&apos;').replaceAll('<', '&lt;'));
  }
  if (!image && legacy.length) {
    const item = legacy[0];
    if (Object.values(item.tag.attributes).some(attr => attr.name !== 'name' && attr.name !== 'content' && attr.uri !== 'http://www.w3.org/2000/xmlns/')
      || (!item.tag.isSelfClosing && source.slice(item.inner, item.close).trim())) throw unsupported();
    patches.push({ from: item.start, to: item.end, text: '' });
  }
  if (image) {
    const folder = packagePath.slice(0, packagePath.lastIndexOf('/') + 1);
    const jpeg = image.startsWith('data:image/jpeg;');
    const used = new Set(Object.keys(archive).map(path => path.toLowerCase()));
    let index = 0, id: string, href: string;
    do {
      id = 'studio-cover-' + ++index;
      href = id + (jpeg ? '.jpg' : '.png');
    } while (ids.has(id) || names.has(href) || used.has((folder + href).toLowerCase()));
    append(manifest, '<item xmlns="' + opf + '" id="' + id + '" href="' + href + '" media-type="image/' +
      (jpeg ? 'jpeg' : 'png') + '"' + (modern ? ' properties="cover-image"' : '') + '/>');
    if (legacy.length) replaceAttribute(legacy[0], 'content', id);
    else if (!modern) append(metadata, '<meta xmlns="' + opf + '" name="cover" content="' + id + '"/>');
    archive[folder + href] = Uint8Array.from(atob(image.slice(image.indexOf(',') + 1)), ch => ch.charCodeAt(0));
  }
  return patches.sort((a, b) => b.from - a.from).reduce((xml, patch) =>
    xml.slice(0, patch.from) + patch.text + xml.slice(patch.to), source);
}
