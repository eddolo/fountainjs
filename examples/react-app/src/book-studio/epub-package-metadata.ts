import type { Credit } from './epub-credits';
import type { EPUBContents, EPUBContentsEntry } from 'fountainjs-editor/epub';
import { epubPreviewAddress } from './epub-preview-document';
import { SaxesParser, type SaxesTagNS } from 'saxes';

const opf = 'http://www.idpf.org/2007/opf';
const dc = 'http://purl.org/dc/elements/1.1/';

export type EPUBBookDetail = 'title' | 'creator' | 'description' | 'language';
interface ElementSpan { tag: SaxesTagNS; start: number; inner: number; end: number; close: number }

function metadataSpans(source: string, inspectCover = false, stylesheets?: string[]) {
  const parser = new SaxesParser({ xmlns: true });
  const stack: Pick<ElementSpan, 'tag' | 'start' | 'inner'>[] = [];
  const fields = new Map<string, ElementSpan>();
  const creators: ElementSpan[] = [], publisher: ElementSpan[] = [], rights: ElementSpan[] = [];
  const contributors: ElementSpan[] = [], refinements: ElementSpan[] = [];
  const duplicateIds = new Set<string>();
  let metadata: ElementSpan | undefined;
  let manifest: ElementSpan | undefined;
  const spines: ElementSpan[] = [];
  const items: ElementSpan[] = [], spine: ElementSpan[] = [];
  const covers: ElementSpan[] = [], legacy: ElementSpan[] = [];
  const ids = new Set<string>(), names = new Set<string>();
  const attributes = new Map<SaxesTagNS, Map<string, { from: number; to: number }>>();
  let positions = new Map<string, { from: number; to: number }>();
  parser.on('attribute', attr => {
    if (attr.name !== 'page-progression-direction' && (!inspectCover || (attr.name !== 'properties' && attr.name !== 'content'))) return;
    const to = parser.position - 1;
    const from = source.lastIndexOf(source[to], to - 1) + 1;
    positions.set(attr.name, { from, to });
  });
  let version = '';
  let start = 0;
  parser.on('opentagstart', () => { start = source.lastIndexOf('<', parser.position - 1); });
  parser.on('opentag', tag => {
    if (!stack.length && tag.uri === opf && tag.local === 'package') version = tag.attributes.version?.value ?? '';
    if (tag.attributes.id) {
      const id = tag.attributes.id.value;
      if (ids.has(id)) duplicateIds.add(id);
      ids.add(id);
    }
    if (positions.size) {
      attributes.set(tag, positions);
      positions = new Map();
    }
    if (inspectCover) {
      if (tag.attributes['xml:base']) throw Error('Use Export EPUB for images with a custom XML base.');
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
    if (stack.length === 1 && tag.uri === opf && tag.local === 'spine') spines.push(span);
    if (stylesheets && stack.length === 2 && stack[1].tag.uri === opf && stack[1].tag.local === 'manifest'
      && tag.uri === opf && tag.local === 'item' && tag.attributes['media-type']?.value === 'text/css'
      && tag.attributes.href) stylesheets.push(tag.attributes.href.value);
    if (inspectCover && tag.uri === opf) {
      if (stack.length === 1 && tag.local === 'manifest') manifest = span;
      if (stack.length === 2 && stack[1].tag.uri === opf) {
        if (stack[1].tag.local === 'spine' && tag.local === 'itemref') spine.push(span);
        if (stack[1].tag.local === 'manifest' && tag.local === 'item') {
          items.push(span);
          if (tag.attributes.properties?.value.split(/\s+/u).includes('cover-image')) covers.push(span);
        }
        if (stack[1].tag.local === 'metadata' && tag.local === 'meta' && tag.attributes.name?.value === 'cover') legacy.push(span);
      }
    }
    if (tag.attributes.refines) refinements.push(span);
    if (metadata) return;
    if (stack.length === 1 && tag.uri === opf && tag.local === 'metadata') metadata = span;
    if (stack.length === 2 && stack[1].tag.uri === opf && stack[1].tag.local === 'metadata'
      && tag.uri === dc) {
      if (tag.local === 'creator') creators.push(span);
      if (tag.local === 'publisher') publisher.push(span);
      if (tag.local === 'rights') rights.push(span);
      if (tag.local === 'contributor') contributors.push(span);
      if (!fields.has(tag.local)) fields.set(tag.local, span);
    }
  });
  parser.write(source).close();
  return { metadata, fields, creators, publisher, rights, contributors, refinements, duplicateIds, version, manifest, covers, legacy, ids, names, attributes, items, spine, spines };
}

export function packageStylesheets(source: string, packagePath: string) {
  const hrefs: string[] = [];
  metadataSpans(source, false, hrefs);
  return new Set(hrefs.map(href => epubPreviewAddress(packagePath, href)?.path));
}

// Patch just the spine attribute. Reserializing the entire OPF would also
// rewrite unrelated namespace declarations, whitespace and entity spelling.
export function replacePageProgression(source: string, direction: string) {
  const { version, spines, attributes } = metadataSpans(source);
  if (!/^3(?:\.|$)/u.test(version) || !['rtl', 'ltr', 'default'].includes(direction)) {
    throw Error('Choose Export EPUB to change the page direction in an EPUB 2 book.');
  }
  if (spines.length !== 1) throw Error('Use Export EPUB for a package without a unique spine.');
  const { tag, inner } = spines[0];
  const key = 'page-progression-direction';
  const value = attributes.get(tag)?.get(key);
  const at = inner - (tag.isSelfClosing ? 2 : 1);
  const { from, to } = value ?? { from: at, to: at };
  const text = value ? direction : ` ${key}="${direction}"`;
  return source.slice(0, from) + text + source.slice(to);
}

export function isEPUB3Package(source: string): boolean {
  return /^3(?:\.|$)/u.test(metadataSpans(source).version);
}

/** Preserve the OPF's namespace prefixes, attributes and unrelated entries.
 * Values supplied by the caller are already XML-escaped. */
export function replaceEPUBBookDetails(source: string, changes: ReadonlyMap<EPUBBookDetail, string>,
  authorEdits: ReadonlyMap<number, string> = new Map(),
  statements: { name: 'publisher' | 'rights'; index: number; value: string }[] = []): string {
  const spans = metadataSpans(source);
  const { metadata, fields, creators } = spans;
  if (!metadata || metadata.tag.isSelfClosing) throw Error('The original EPUB has no editable metadata section.');
  const patches: { from: number; to: number; text: string }[] = [];
  const additions: string[] = [];
  const edits = [
    ...Array.from(changes, ([name, value]) => ({ name, value, field: fields.get(name) })),
    ...Array.from(authorEdits, ([index, value]) => ({ name: 'creator', value, field: creators[index] })),
    ...statements.map(({ name, index, value }) => ({ name, value, field: spans[name][index] })),
  ];
  for (const { name, value, field } of edits) {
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
  let cursor = 0;
  const parts: string[] = [];
  for (const patch of patches.sort((a, b) => a.from - b.from)) {
    parts.push(source.slice(cursor, patch.from), patch.text);
    cursor = patch.to;
  }
  parts.push(source.slice(cursor));
  return parts.join('');
}

// A deleted credit can own role and sorting entries. Refuse to detach
// anything we do not recognize, including refinements on the refinements.
function removableCredits(source: string, spans: ReturnType<typeof metadataSpans>, entries: ElementSpan[]) {
  const { metadata, version, refinements, duplicateIds } = spans;
  const modern = /^3(?:\.|$)/u.test(version);
  const unsupported = () => Error('Use Export EPUB for credits with custom or ambiguous metadata. Original layout cannot safely replace those credits.');
  if (!metadata || metadata.tag.isSelfClosing || (!modern && !/^2(?:\.|$)/u.test(version))) throw unsupported();
  const targets = new Set<string>();
  const remove = [...entries];
  for (const { tag } of entries) {
    const id = tag.attributes.id?.value;
    if (id) {
      if (duplicateIds.has(id)) throw unsupported();
      targets.add('#' + id);
    }
    for (const attr of Object.values(tag.attributes)) {
      if (attr.name === 'id' || attr.prefix === 'xmlns' || attr.name === 'xmlns') continue;
      if (modern || attr.uri !== opf || !['role', 'file-as'].includes(attr.local)) throw unsupported();
    }
  }
  for (const span of refinements) {
    const { tag } = span;
    const attrs = tag.attributes;
    const ref = attrs.refines.value;
    if (!targets.has(ref)) continue;
    if (!modern || tag.uri !== opf || tag.local !== 'meta' || span.start < metadata.inner || span.end > metadata.close ||
        !['role', 'file-as'].includes(attrs.property?.value) ||
        (attrs.scheme && (attrs.scheme.value !== 'marc:relators' || attrs.property.value !== 'role')) ||
        Object.keys(attrs).some(key => !['refines', 'property', 'scheme'].includes(key))) throw unsupported();
    remove.push(span);
  }
  for (const span of remove) {
    if (source.slice(span.inner, span.close).includes('<')) throw unsupported();
  }
  return remove;
}

// Move complete elements, so inline EPUB 2 attributes and EPUB 3 IDs follow
// their owners. Names passed here have already been XML-escaped.
export function replaceCreatorList(source: string, before: string[], after: string[]) {
  const spans = metadataSpans(source);
  const { metadata, creators, duplicateIds, refinements } = spans;
  if (!metadata || metadata.tag.isSelfClosing || before.length !== creators.length ||
      new Set(before).size !== before.length || new Set(after).size !== after.length)
    throw Error('Use Export EPUB for an ambiguous author list. Original layout needs a unique name for each author.');
  const byName = new Map(before.map((name, i) => [name, creators[i]]));
  const positions = new Map(after.map((name, i) => [name, i]));
  const moved = new Set<string>();
  const deleted = creators.filter(({ tag }, i) => {
    const id = tag.attributes.id?.value;
    if (id && duplicateIds.has(id)) throw Error('Use Export EPUB for duplicate creator IDs.');
    const next = positions.get(before[i]);
    if (id && next !== undefined && next !== i) moved.add('#' + id);
    return next === undefined;
  });
  if (deleted.some(({ tag }) => Object.keys(tag.attributes).length) && after.some(name => !byName.has(name)))
    throw Error('Correct author names separately from adding or removing credited authors. Use Export EPUB to review unmatched credits.');
  if (refinements.some(({ tag }) => moved.has(tag.attributes.refines.value) && tag.attributes.property?.value === 'display-seq'))
    throw Error('Use Export EPUB to change an explicit author display order.');
  const extras = removableCredits(source, spans, deleted).slice(deleted.length);
  const replacements = after.map(name => {
    const span = byName.get(name);
    return span ? source.slice(span.start, span.end) : `<dc:creator xmlns:dc="${dc}">${name}</dc:creator>`;
  });
  const patches = creators.map((span, i) => ({ span, text: replacements[i] ?? '' }));
  for (const span of extras) patches.push({ span, text: '' });
  let cursor = 0, output = '';
  for (const { span, text } of patches.sort((a, b) => a.span.start - b.span.start)) {
    if (span.start < cursor) throw Error('Use Export EPUB for overlapping creator metadata.');
    output += source.slice(cursor, span.start) + text;
    cursor = span.end;
  }
  return output + source.slice(cursor, metadata.close) + replacements.slice(creators.length).join('') + source.slice(metadata.close);
}

export function replaceContributors(source: string, credits: Credit[]) {
  const spans = metadataSpans(source);
  const { metadata, version, contributors, ids } = spans;
  const modern = /^3(?:\.|$)/u.test(version);
  const unsupported = () => Error('Use Export EPUB for contributors with custom or ambiguous metadata. Original layout cannot safely replace those credits.');
  if (!metadata) throw unsupported();
  const remove = removableCredits(source, spans, contributors);
  let cursor = 0;
  let output = '';
  for (const span of remove.sort((a, b) => a.start - b.start)) {
    if (span.start < cursor) throw unsupported();
    output += source.slice(cursor, span.start);
    cursor = span.end;
  }
  output += source.slice(cursor, metadata.close);
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  let index = 0;
  for (const { name, details } of credits) {
    let attrs = '', refs = '';
    if (modern && details.length) {
      let id: string;
      do { id = 'studio-credit-' + ++index; } while (ids.has(id));
      attrs = ' id="' + id + '"';
      for (const { property, value, scheme } of details) {
        const kind = scheme ? ' scheme="marc:relators"' : '';
        refs += `<meta xmlns="${opf}" refines="#${id}" property="${property}"${kind}>${escape(value)}</meta>`;
      }
    } else if (!modern && details.length) {
      attrs = ' xmlns:opf="' + opf + '"';
      if (new Set(details.map(detail => detail.property)).size !== details.length) throw unsupported();
      for (const { property, value } of details) {
        if (property === 'role' && !/^[a-z]{3}$/u.test(value)) throw unsupported();
        attrs += ` opf:${property}="${escape(value)}"`;
      }
    }
    output += `<dc:contributor xmlns:dc="${dc}"${attrs}>${escape(name)}</dc:contributor>${refs}`;
  }
  return output + source.slice(metadata.close);
}

function resourceWriter(
  archive: Record<string, Uint8Array>, packagePath: string, ids: Set<string>, names: Set<string>,
) {
  const folder = packagePath.slice(0, packagePath.lastIndexOf('/') + 1);
  const used = new Set(Object.keys(archive).map(path => path.toLowerCase()));
  let index = 0;
  return (image: string, kind: 'image' | 'cover') => {
    const mime = image.slice(5, image.indexOf(';'));
    const extension = mime === 'image/jpeg' ? 'jpg' : mime.slice(6);
    let id: string, href: string;
    do {
      id = 'studio-' + kind + '-' + ++index;
      href = id + '.' + extension;
    } while (ids.has(id) || names.has(href) || used.has((folder + href).toLowerCase()));
    const path = folder + href;
    archive[path] = Uint8Array.from(atob(image.slice(image.indexOf(',') + 1)), ch => ch.charCodeAt(0));
    const item = '<item xmlns="' + opf + '" id="' + id + '" href="' + href + '" media-type="' + mime + '"';
    return { id, path, item };
  };
}

export function addPackageIllustrations(
  source: string, archive: Record<string, Uint8Array>, packagePath: string, images: Map<string, string>,
) {
  const { manifest, ids, names, version } = metadataSpans(source, true);
  if (!manifest || manifest.tag.isSelfClosing) throw Error('Missing EPUB image manifest.');
  const add = resourceWriter(archive, packagePath, ids, names);
  const additions: string[] = [];
  for (const [image, existingPath] of images) {
    if (existingPath) continue;
    if (image.startsWith('data:image/webp;') && !/^3(?:\.|$)/u.test(version)) {
      throw Error('Use JPEG, PNG or GIF for this older EPUB, or choose Export EPUB to rebuild it with WebP.');
    }
    const { path, item } = add(image, 'image');
    images.set(image, path);
    additions.push(item + '/>');
  }
  return source.slice(0, manifest.close) + additions.join('') + source.slice(manifest.close);
}

// A cover can also be an illustration, CSS background or title-page image.
// Redirect the publication's cover declaration without overwriting any resource.
export function changePackageCover(source: string, archive: Record<string, Uint8Array>, packagePath: string, image?: string, preserveCover = false, illustrations?: Map<string, string>) {
  const { metadata, manifest, version, covers, legacy, ids, names, attributes, items } = metadataSpans(source, true);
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
  if (preserveCover && image) {
    if (covers.length || legacy.length) throw unsupported();
    const data = atob(image.slice(image.indexOf(',') + 1));
    const matches = items.filter(({ tag }) => {
      if (tag.attributes['media-type']?.value !== image.slice(5, image.indexOf(';'))) return false;
      const path = epubPreviewAddress(packagePath, tag.attributes.href?.value ?? '')?.path;
      const bytes = path && archive[path];
      return bytes && bytes.length === data.length && bytes.every((byte, i) => byte === data.charCodeAt(i));
    });
    if (matches.length !== 1) throw unsupported();
    const { tag, inner } = matches[0];
    if (modern) {
      const attr = attributes.get(tag)?.get('properties');
      const offset = attr?.to ?? inner - (tag.isSelfClosing ? 2 : 1);
      return source.slice(0, offset) + (attr ? ' cover-image' : ' properties="cover-image"') + source.slice(offset);
    }
    const id = tag.attributes.id.value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    return source.slice(0, metadata.close) + '<meta xmlns="' + opf + '" name="cover" content="' + id + '"/>' + source.slice(metadata.close);
  }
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
    const { id, item, path } = resourceWriter(archive, packagePath, ids, names)(image, 'cover');
    // A cover replacement can update the corresponding illustration in the
    // same edit. Point both at the same resource, even for a large JPEG.
    if (illustrations?.has(image)) illustrations.set(image, path);
    append(manifest, item + (modern ? ' properties="cover-image"' : '') + '/>');
    if (legacy.length) replaceAttribute(legacy[0], 'content', id);
    else if (!modern) append(metadata, '<meta xmlns="' + opf + '" name="cover" content="' + id + '"/>');
  }
  return patches.sort((a, b) => b.from - a.from).reduce((xml, patch) =>
    xml.slice(0, patch.from) + patch.text + xml.slice(patch.to), source);
}

interface ChapterTitleChange { before: string; after: string }

/** Replace title or label text within a single run. Keep the original XML, including
 * namespace prefixes, link destinations, nested navigation and whitespace. */
export function renameEPUBChapters(
  archive: Record<string, Uint8Array>, packagePath: string, titles: ReadonlyMap<string, ChapterTitleChange>,
  labels?: { before: EPUBContents; after: EPUBContents },
) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  const files = new Set(titles.keys());
  const navigation = new Map<string, 'ncx' | 'xhtml'>();
  const mismatch = () => Error('Use Export EPUB because the original navigation labels could not be matched safely.');
  const { items } = metadataSpans(decoder.decode(archive[packagePath]), true);
  for (const { tag } of items) {
    const attrs = tag.attributes;
    const legacy = attrs['media-type']?.value === 'application/x-dtbncx+xml';
    const modern = attrs.properties?.value.split(/\s+/u).includes('nav');
    if (!legacy && !modern) continue;
    const path = epubPreviewAddress(packagePath, attrs.href?.value ?? '')?.path;
    if (path && Object.hasOwn(archive, path)) {
      files.add(path);
      if (labels && (navigation.has(path) || legacy && modern)) throw mismatch();
      navigation.set(path, legacy ? 'ncx' : 'xhtml');
    } else if (labels) throw mismatch();
  }
  // Never infer agreement from label order alone. A secondary index may
  // point to different subsections of the same file.
  if (labels && (!navigation.size || new Set(navigation.values()).size !== navigation.size)) throw mismatch();
  const paired = !!labels && navigation.size === 2;
  let destinations: string[] | undefined;
  const xhtml = 'http://www.w3.org/1999/xhtml';
  const ncx = 'http://www.daisy.org/z3986/2005/ncx/';
  const inline = new Set(['span', 'i', 'b', 'em', 'strong', 'u', 's', 'small', 'sub', 'sup', 'bdi', 'bdo', 'cite', 'code', 'mark']);
  const openings = new Map<string, Set<string>>();
  const writeFiles: (() => void)[] = [];
  for (const path of files) {
    const source = decoder.decode(archive[path]);
    const parser = new SaxesParser({ xmlns: true });
    const patches: { from: number; to: number; text: string }[] = [];
    type Run = { from: number; to: number; start: number; end: number };
    type Frame = {
      tag: SaxesTagNS; from: number; text: string; toc: boolean;
      anchor?: Frame; runs?: Run[]; href?: string; label?: Frame; to?: number;
    };
    const stack: Frame[] = [];
    const explicit = labels && navigation.has(path) ? labels : undefined;
    const rows: { frame: Frame; depth: number; point?: Frame }[] = [];
    let heading: Frame | undefined;
    const patchRun = (from: number, to: number, value: string) => {
      const raw = source.slice(from, to);
      if (raw.includes('<')) throw Error('Use Export EPUB to rename a chapter with a formatted contents label.');
      patches.push({ from: from + raw.length - raw.trimStart().length, to: to - raw.length + raw.trimEnd().length,
        text: value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') });
    };
    const replace = (label: Frame, change?: ChapterTitleChange) => {
      if (!change || label.to === undefined || label.text.trim().replace(/\s+/gu, ' ') !== change.before) return;
      let from = label.from, to = label.to, value = change.after;
      if (label.runs) {
        // A standalone separator can anchor two independently styled parts.
        // Never move words between styles by guessing their relative lengths.
        if (label.runs.length === 3) {
          const [left, middle, right] = label.runs;
          const separator = label.text.slice(middle.start, middle.end);
          if (/^[\u2013\u2014|\u00b7]$/u.test(separator)) {
            const boundary = ' ' + separator + ' ';
            const original = change.before.split(boundary);
            const edited = value.split(boundary);
            const part = (run: Run) => label.text.slice(run.start, run.end).replace(/\s+/gu, ' ');
            if (original.length === 2 && original[0] === part(left) && original[1] === part(right)
              && edited.length === 2 && edited.every(piece => piece.trim())) {
              if (original[0] !== edited[0]) patchRun(left.from, left.to, edited[0]);
              if (original[1] !== edited[1]) patchRun(right.from, right.to, edited[1]);
              return;
            }
          }
        }
        // Otherwise all text outside one run must remain intact.
        const text = label.text.trim();
        const offset = label.text.length - label.text.trimStart().length;
        const candidates = label.runs.filter(run => {
          const prefix = text.slice(0, run.start - offset);
          const suffix = text.slice(run.end - offset);
          return value.length > prefix.length + suffix.length && value.startsWith(prefix) && value.endsWith(suffix);
        });
        if (candidates.length !== 1) throw Error('Use Export EPUB to rename a chapter with a formatted contents label.');
        const run = candidates[0];
        from = run.from;
        to = run.to;
        value = value.slice(run.start - offset, value.length - (text.length + offset - run.end));
      }
      patchRun(from, to, value);
    };
    const links: { label: Frame; path: string; id: string }[] = [];
    const link = (label: Frame, href?: string) => {
      const destination = href && epubPreviewAddress(path, href);
      if (!destination || !titles.has(destination.path)) return;
      let id: string;
      try { id = decodeURIComponent(destination.hash.slice(1)); }
      catch { return; }
      links.push({ label, path: destination.path, id });
    };
    const ids = new Set<string>();
    openings.set(path, ids);
    let opening = false;
    parser.on('opentag', tag => {
      const parent = stack.at(-1);
      if (tag.uri === xhtml && tag.local === 'body') opening = true;
      if (opening && tag.attributes.id) ids.add(tag.attributes.id.value);
      const toc = tag.uri === xhtml && tag.local === 'nav'
        ? Object.values(tag.attributes).some(attr => attr.uri === 'http://www.idpf.org/2007/ops'
          && attr.local === 'type' && attr.value.split(/\s+/u).includes('toc'))
        : parent?.toc ?? false;
      if (explicit && paired && (tag.attributes['xml:base'] || tag.local === 'base' && tag.uri === xhtml)) throw mismatch();
      if (tag.uri === ncx && tag.local === 'content' && parent?.tag.local === 'navPoint') {
        if (explicit && paired && parent.href !== undefined) throw mismatch();
        parent.href = tag.attributes.src?.value;
      }
      const frame: Frame = { tag, from: parser.position, text: '', toc };
      const group = explicit && toc && parent?.tag.local === 'li' && tag.local === 'span';
      const title = explicit && toc && parent?.tag.local === 'nav' && /^h[1-6]$/u.test(tag.local);
      if (toc && tag.uri === xhtml && (tag.local === 'a' || group || title)) frame.runs = [];
      else if (parent?.runs || parent?.anchor) {
        frame.anchor = parent.anchor ?? parent;
        if (tag.uri !== xhtml || !inline.has(tag.local)) {
          frame.anchor.runs = undefined;
          frame.anchor.text = '';
        }
      }
      if (explicit) {
        if (tag.uri === xhtml && frame.runs) {
          if (title) heading = frame;
          else rows.push({ frame, depth: stack.filter(f => f.tag.local === 'li').length });
        } else if (tag.uri === ncx && tag.local === 'text' && parent?.tag.local === 'navLabel') {
          if (stack.at(-2)?.tag.local === 'navMap') heading = frame;
          if (stack.at(-2)?.tag.local === 'navPoint') rows.push({ frame, point: stack.at(-2), depth: stack.filter(f => f.tag.local === 'navPoint').length });
        }
      }
      stack.push(frame);
    });
    parser.on('text', text => {
      if (text.trim()) opening = false;
      const frame = stack.at(-1);
      const anchor = frame?.anchor ?? frame;
      if (anchor?.runs && frame) {
        // Saxes emits the text after consuming the next opening '<'.
        const to = parser.position - 1;
        if (text.trim()) anchor.runs.push({ from: frame.from, to,
          start: anchor.text.length + text.length - text.trimStart().length,
          end: anchor.text.length + text.trimEnd().length });
        anchor.text += text;
      } else if (frame && ['title', 'text'].includes(frame.tag.local)) frame.text += text;
    });
    parser.on('closetag', tag => {
      const frame = stack.pop()!;
      opening = false;
      const parent = stack.at(-1);
      if (parent && frame.anchor) parent.from = parser.position;
      if (tag.isSelfClosing) return;
      frame.to = source.lastIndexOf('</', parser.position - 1);
      if (tag.uri === xhtml && tag.local === 'title' && parent?.tag.local === 'head') replace(frame, titles.get(path));
      if (tag.uri === xhtml && tag.local === 'a' && frame.toc) link(frame, tag.attributes.href?.value);
      if (tag.uri !== ncx) return;
      const point = stack.at(-2);
      if (tag.local === 'text' && parent?.tag.local === 'navLabel' && point?.tag.local === 'navPoint') point.label = frame;
      if (tag.local === 'navPoint' && frame.label) link(frame.label, frame.href);
    });
    parser.write(source).close();
    if (explicit) {
      // Match by structural position, never by label alone. Re-import also
      // checks that all bookmark destinations and child lists are unchanged.
      const patch = (frame: Frame | undefined, before: string, after: string) => {
        if (!frame || frame.text.trim().replace(/\s+/gu, ' ') !== before) throw mismatch();
        if (before !== after) replace(frame, { before, after });
      };
      // NCX may have no navMap heading. Leave that absence intact when
      // the EPUB 3 navigation document supplies the editable heading.
      if (explicit.before.title !== explicit.after.title && (heading || !paired || navigation.get(path) === 'xhtml')) {
        patch(heading, explicit.before.title, explicit.after.title);
      }
      if (paired) {
        const targets = rows.map(({ frame, point }) => {
          if (!!point !== (navigation.get(path) === 'ncx')) throw mismatch();
          const href = point ? point.href : frame.tag.attributes.href?.value;
          if (!href || href.includes('?')) throw mismatch();
          const target = epubPreviewAddress(path, href);
          if (!target || !Object.hasOwn(archive, target.path)) throw mismatch();
          try { return JSON.stringify([target.path, decodeURIComponent(target.hash.slice(1))]); }
          catch { throw mismatch(); }
        });
        const previous = destinations;
        if (previous && (targets.length !== previous.length || targets.some((target, i) => target !== previous[i]))) {
          throw mismatch();
        }
        destinations = targets;
      }
      let index = 0;
      const visit = (before: readonly EPUBContentsEntry[], after: readonly EPUBContentsEntry[], depth: number) => {
        if (before.length !== after.length) throw mismatch();
        before.forEach((entry, i) => {
          const row = rows[index++], next = after[i];
          if (!row || row.depth !== depth || entry.target !== next.target || (paired && !entry.target)) throw mismatch();
          patch(row.frame, entry.label, next.label);
          visit(entry.children, next.children, depth + 1);
        });
      };
      visit(explicit.before.entries, explicit.after.entries, 1);
      if (index !== rows.length) throw mismatch();
      links.length = 0;
    }
    // Navigation can precede its destination in the spine. Wait until all
    // chapter openings are known so a matching subsection keeps its label.
    if (patches.length || links.length) writeFiles.push(() => {
      for (const entry of links) {
        if (!entry.id || openings.get(entry.path)?.has(entry.id)) replace(entry.label, titles.get(entry.path));
      }
      if (!patches.length) return;
      const result = patches.sort((a, b) => b.from - a.from).reduce((xml, patch) =>
        xml.slice(0, patch.from) + patch.text + xml.slice(patch.to), source);
      archive[path] = encoder.encode(result);
    });
  }
  for (const write of writeFiles) write();
}

/** Keep quote style and all other attributes intact. Some EPUB 3 NCX files
 * omit playOrder entirely. Equal values refer to the same reading position. */
function renumberNCX(xml: string) {
  const parser = new SaxesParser({ xmlns: true });
  const ranks = new Map<string, number>();
  const pieces: string[] = [];
  let cursor = 0, points = 0, numbered = 0, from = 0, to = 0;
  parser.on('attribute', attr => {
    if (attr.name !== 'playOrder') return;
    to = parser.position - 1;
    from = xml.lastIndexOf(xml[to], to - 1) + 1;
  });
  parser.on('opentag', tag => {
    if (tag.uri !== 'http://www.daisy.org/z3986/2005/ncx/' || tag.local !== 'navPoint') return;
    points++;
    const order = tag.attributes.playOrder?.value;
    if (order === undefined) return;
    if (!/^[1-9]\d*$/u.test(order)) throw Error('Use Export EPUB for invalid NCX numbering.');
    numbered++;
    if (!ranks.has(order)) ranks.set(order, ranks.size + 1);
    pieces.push(xml.slice(cursor, from), String(ranks.get(order)));
    cursor = to;
  });
  parser.write(xml).close();
  if (numbered && numbered !== points) throw Error('Use Export EPUB for partially numbered NCX contents.');
  return pieces.join('') + xml.slice(cursor);
}

/** Move entire publisher elements, keeping their attributes and inner markup. */
export function reorderEPUBChapters(archive: Record<string, Uint8Array>, packagePath: string, paths: readonly string[], studioStart?: string, studioBack?: string) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  const source = decoder.decode(archive[packagePath]);
  const { version, items, spine } = metadataSpans(source, true);
  const unsupported = () => Error('Use Export EPUB to reorder this book. Original layout requires separate chapter files and contents groups that stay within each file.');
  if (new Set(paths).size !== paths.length) throw unsupported();
  const nav = items.filter(({ tag }) => tag.attributes.properties?.value.split(/\s+/u).includes('nav'));
  const legacy = items.filter(({ tag }) => tag.attributes['media-type']?.value === 'application/x-dtbncx+xml');
  if (version.startsWith('3.') ? nav.length !== 1 || legacy.length > 1
    : !version.startsWith('2.') || nav.length || legacy.length !== 1) throw unsupported();
  const resources = new Map(items.map(({ tag }) => [tag.attributes.id?.value,
    epubPreviewAddress(packagePath, tag.attributes.href?.value ?? '')?.path]));

  type Slot = { start: number; end: number; path?: string };
  function move(xml: string, slots: Slot[], navigation = false) {
    // Spine files occur once. Each index may omit files or list several
    // headings in one file. Keep those links in their original relative order.
    const groups = new Map<string, string[]>();
    for (const { path, start, end } of slots) {
      if (!path) throw unsupported();
      const group = groups.get(path) ?? [];
      if (!navigation && group.length) throw unsupported();
      group.push(xml.slice(start, end));
      groups.set(path, group);
    }
    const ordered = paths.flatMap(path => groups.get(path) ?? []);
    if (!slots.length || ordered.length !== slots.length || (!navigation && slots.length !== paths.length)) throw unsupported();
    let cursor = 0;
    const output = slots.map(({ start, end }, index) => {
      const replacement = ordered[index];
      if (!replacement || start < cursor) throw unsupported();
      const part = xml.slice(cursor, start) + replacement;
      cursor = end;
      return part;
    });
    return output.join('') + xml.slice(cursor);
  }

  // Move a whole subtree only when every link stays inside the same chapter.
  // Both navigation formats must agree, even if the reader prefers just one.
  const seen = new Set([packagePath, ...paths]);
  if (studioStart) seen.delete('EPUB/nav.xhtml');
  for (const item of [...nav, ...legacy]) {
    const file = resources.get(item.tag.attributes.id?.value);
    if (!file || !Object.hasOwn(archive, file) || seen.has(file)) throw unsupported();
    seen.add(file);
    const ncx = legacy.includes(item);
    const xml = decoder.decode(archive[file]);
    const parser = new SaxesParser({ xmlns: true });
    const slots: Slot[] = [];
    let start = 0, depth = 0, toc = 0, list = 0, lists = 0;
    let slot: Slot | undefined;
    parser.on('opentagstart', () => { start = xml.lastIndexOf('<', parser.position - 1); });
    parser.on('opentag', tag => {
      depth++;
      if (tag.attributes['xml:base'] || tag.local === 'base') throw unsupported();
      if (tag.uri !== (ncx ? 'http://www.daisy.org/z3986/2005/ncx/' : 'http://www.w3.org/1999/xhtml')) return;
      if (ncx) {
        // These additional indexes also participate in global playOrder.
        if (tag.local === 'pageList' || tag.local === 'navList') throw unsupported();
        if (tag.local === 'navMap') {
          if (++lists !== 1) throw unsupported();
          list = depth;
        }
      } else {
        if (tag.local === 'nav' && Object.values(tag.attributes).some(attr =>
          attr.uri === 'http://www.idpf.org/2007/ops' && attr.local === 'type' && attr.value.split(/\s+/u).includes('toc'))) toc = depth;
        if (!toc) return;
        if (tag.local === 'ol' && !slot) {
          if (++lists !== 1 || depth !== toc + 1) throw unsupported();
          list = depth;
        }
      }
      if (tag.local === (ncx ? 'navPoint' : 'li') && !slot) {
        if (!list || depth !== list + 1) throw unsupported();
        slot = { start, end: 0 };
      } else if (tag.local === (ncx ? 'content' : 'a')) {
        const href = tag.attributes[ncx ? 'src' : 'href']?.value;
        const path = href && epubPreviewAddress(file, href)?.path;
        if (!slot || !path || (slot.path && path !== slot.path)) throw unsupported();
        slot.path = path;
      }
    });
    parser.on('closetag', () => {
      if (slot && depth === list + 1) {
        slots.push({ ...slot, end: parser.position });
        slot = undefined;
      }
      if (depth === list) list = 0;
      if (depth === toc) toc = 0;
      depth--;
    });
    parser.write(xml).close();
    const moved = move(xml, slots, true);
    archive[file] = encoder.encode(ncx ? renumberNCX(moved) : moved);
  }
  if (studioStart) {
    // generatedFrontMatter already verified the exact Studio landmarks.
    // Patch only the href, preserving the publisher's other markup verbatim.
    const file = 'EPUB/nav.xhtml';
    const xml = decoder.decode(archive[file]);
    const parser = new SaxesParser({ xmlns: true });
    let from = 0, to = 0;
    parser.on('attribute', attr => {
      if (attr.name !== 'href') return;
      to = parser.position - 1;
      from = xml.lastIndexOf(xml[to], to - 1) + 1;
    });
    const updates: { from: number; to: number; href: string }[] = [];
    parser.on('opentag', tag => {
      if (tag.local !== 'a' || !tag.attributes.href) return;
      const role = Object.values(tag.attributes).find(attr =>
        attr.uri === 'http://www.idpf.org/2007/ops' && attr.local === 'type')?.value;
      const path = role === 'bodymatter' ? studioStart : role === 'backmatter' ? studioBack : undefined;
      if (!path) return;
      if (!/^EPUB\/chapter-\d+\.xhtml$/u.test(path)) throw unsupported();
      updates.push({ from, to, href: path.slice('EPUB/'.length) });
    });
    parser.write(xml).close();
    let result = xml;
    for (const update of updates.reverse()) result = result.slice(0, update.from) + update.href + result.slice(update.to);
    archive[file] = encoder.encode(result);
  }
  archive[packagePath] = encoder.encode(move(source, spine.filter(({ tag }) => tag.attributes.linear?.value !== 'no').map(({ start, end, tag }) =>
    ({ start, end, path: resources.get(tag.attributes.idref?.value) }))));
}
