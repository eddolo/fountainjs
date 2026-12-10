import { decodeXML } from 'entities/decode';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { parse, type DefaultTreeAdapterTypes as HTML } from 'parse5';
import type { NodeJSON } from 'fountainjs-editor';
import { readEPUB } from './import-manuscript';
import { inReadingOrder, maxEPUBBytes, newBook, originalEPUBBytes, type Book } from './project';

const mime = 'application/epub+zip';
const ignored = new Set(['script', 'style', 'template', 'svg', 'math', 'select', 'textarea', 'title']);
const collapse = (text: string) => text.replace(/[\t\n\f\r ]+/gu, ' ');

type EmphasisTag = 'strong' | 'em';
interface SourceRange {
  lookup: string;
  from: number;
  to: number;
}
type RangeEdit = SourceRange & ({ insert: string } | { tags: readonly EmphasisTag[] });
interface Patch { path: string; from: number; to: number; insert: string }

function same(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length
    && left.every((value, index) => same(value, right[index]));
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function canonical(node: NodeJSON): NodeJSON {
  const { content, ...rest } = node;
  if (!content?.length) return rest;
  const children: NodeJSON[] = [];
  for (const raw of content) {
    const child = canonical(raw), previous = children.at(-1);
    if (child.type === 'text' && previous?.type === 'text' && same(child.marks, previous.marks)
      && same(child.attrs, previous.attrs)) {
      children[children.length - 1] = { ...previous, text: previous.text! + child.text! };
    } else children.push(child);
  }
  return { ...rest, content: children };
}

function snapshot(book: Book) {
  const { id: _id, originalEPUB: _source, sections: _sections, ...settings } = book;
  return {
    settings,
    sections: inReadingOrder(book).map(({ id: _sectionId, body, ...props }) => ({ ...props, body: canonical(body) })),
  };
}

function range(before: string, from: number, to: number): SourceRange {
  const lead = /^[\t\n\f\r ]*/u.exec(before)![0].length;
  const core = before.slice(lead).replace(/[\t\n\f\r ]+$/u, '');
  if (!core) throw Error('A text change needs a readable match in the original XHTML.');
  return from >= lead && to <= lead + core.length
    ? { lookup: core, from: from - lead, to: to - lead }
    : { lookup: before, from, to };
}

function replaceText(before: string, after: string): RangeEdit {
  const a = Array.from(before), b = Array.from(after);
  let prefix = 0, suffix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  while (suffix < Math.min(a.length, b.length) - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const from = a.slice(0, prefix).join('').length;
  const to = before.length - a.slice(a.length - suffix).join('').length;
  const insert = b.slice(prefix, b.length - suffix).join('');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF]/u.test(insert)) {
    throw Error('A text edit cannot be written to the original XHTML.');
  }
  return { ...range(before, from, to), insert: insert.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') };
}

function childGroups(children: readonly NodeJSON[]) {
  const groups: (NodeJSON | NodeJSON[])[] = [];
  for (const node of children) {
    if (node.type !== 'text') groups.push(node);
    else {
      const previous = groups.at(-1);
      if (Array.isArray(previous)) previous.push(node);
      else groups.push([node]);
    }
  }
  return groups;
}

function addEdit(edits: RangeEdit[], edit: RangeEdit) {
  if (edits.length >= 64) throw Error('There are too many separate text changes for one original-layout export.');
  edits.push(edit);
}

function compareRuns(before: NodeJSON[], after: NodeJSON[], edits: RangeEdit[]): boolean {
  if (before.map(node => node.text).join('') !== after.map(node => node.text).join('')) {
    return before.length === after.length && before.every((oldNode, index) => {
      const { text: oldText, ...oldProps } = oldNode;
      const { text: newText, ...newProps } = after[index];
      if (!same(oldProps, newProps)) return false;
      if (oldText !== newText) addEdit(edits, replaceText(oldText!, newText!));
      return true;
    });
  }
  let oldIndex = 0, newIndex = 0, from = 0, newFrom = 0;
  while (oldIndex < before.length && newIndex < after.length) {
    const oldRun = before[oldIndex], newRun = after[newIndex];
    const length = Math.min(oldRun.text!.length - from, newRun.text!.length - newFrom);
    if (length > 0) {
      const previous = oldRun.marks ?? [], current = newRun.marks ?? [];
      const additions = current.slice(previous.length);
      if (!same(oldRun.attrs, newRun.attrs) || !same(previous, current.slice(0, previous.length))
        || additions.some(mark => mark.attrs !== undefined || mark.type !== 'strong' && mark.type !== 'em')) return false;
      if (additions.length) {
        const tags = additions.map(mark => mark.type as EmphasisTag);
        addEdit(edits, { ...range(oldRun.text!, from, from + length), tags });
      }
    }
    from += length;
    newFrom += length;
    if (from === oldRun.text!.length) { oldIndex++; from = 0; }
    if (newFrom === newRun.text!.length) { newIndex++; newFrom = 0; }
  }
  return true;
}

function collect(before: NodeJSON, after: NodeJSON, edits: RangeEdit[]): boolean {
  const { content: oldChildren = [], ...oldProps } = before;
  const { content: newChildren = [], ...newProps } = after;
  if (!same(oldProps, newProps)) return false;
  const oldGroups = childGroups(oldChildren), newGroups = childGroups(newChildren);
  return oldGroups.length === newGroups.length && oldGroups.every((group, index) => {
    const updated = newGroups[index];
    if (Array.isArray(group)) return Array.isArray(updated) && compareRuns(group, updated, edits);
    return !Array.isArray(updated) && collect(group, updated, edits);
  });
}

// Map the normalized text seen by Fountain back to raw XML boundaries. An
// entity is one source token even if its decoded character spans two units.
function sourceText(raw: string) {
  let text = '';
  const offsets: (number | undefined)[] = [0];
  for (const match of raw.matchAll(/&(?:#\d+|#x[\da-fA-F]+|amp|lt|gt|quot|apos);|[\t\n\f\r ]+|[\s\S]/gu)) {
    const token = match[0];
    const value = collapse(token.startsWith('&') ? decodeXML(token) : token);
    const end = match.index + token.length;
    if (value === ' ' && text.endsWith(' ')) {
      offsets[offsets.length - 1] = end;
      continue;
    }
    text += value;
    while (offsets.length < text.length) offsets.push(undefined);
    offsets.push(end);
  }
  return { text, offsets };
}

function findPatches(chapters: ReadonlyMap<string, string>, edits: readonly RangeEdit[]): Patch[] {
  const found = edits.map(() => [] as Patch[]);
  for (const [path, source] of chapters) {
    const visit = (node: HTML.Node) => {
      if ('tagName' in node && ignored.has(node.tagName)) return;
      if ('value' in node && node.sourceCodeLocation) {
        const text = collapse(node.value);
        const { startOffset, endOffset } = node.sourceCodeLocation;
        for (const [index, edit] of edits.entries()) {
          const start = text.indexOf(edit.lookup);
          if (start < 0 || found[index].length > 1) continue;
          if (text.indexOf(edit.lookup, start + 1) >= 0) throw Error('A text edit occurs more than once in the original XHTML.');
          const raw = sourceText(source.slice(startOffset, endOffset));
          if (raw.text !== text) continue;
          const from = raw.offsets[start + edit.from], to = raw.offsets[start + edit.to];
          if (from === undefined || to === undefined) continue;
          const startXML = startOffset + from, endXML = startOffset + to;
          const existing = source.slice(startXML, endXML);
          const insert = 'tags' in edit
            ? edit.tags.reduceRight((inner, tag) => `<${tag}>${inner}</${tag}>`, existing)
            : edit.insert;
          found[index].push({ path, from: startXML, to: endXML, insert });
        }
      }
      if ('childNodes' in node) node.childNodes.forEach(visit);
    };
    const document = parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: false });
    const root = document.childNodes.find(node => 'tagName' in node && node.tagName === 'html');
    const body = root && 'childNodes' in root && root.childNodes.find(node => 'tagName' in node && node.tagName === 'body');
    if (body) visit(body);
  }
  if (found.some(matches => matches.length !== 1)) throw Error('A text edit could not be matched uniquely to the original XHTML.');
  return found.flat();
}

/** Patch identifiable text and added emphasis in the original archive and reopen it
 * before returning any output. The original source stays attached to the book. */
export async function exportOriginalLayoutEPUB(book: Book): Promise<Uint8Array<ArrayBuffer>> {
  const original = book.originalEPUB;
  if (!original) throw Error('This project has no original EPUB.');
  const read = async (bytes: Uint8Array<ArrayBuffer>) => {
    const copy = newBook();
    copy.title = original.name.replace(/\.epub$/i, '');
    const { chapters } = await readEPUB(new File([bytes], original.name, { type: mime }), copy, false);
    return { state: snapshot(copy), chapters };
  };
  const bytes = originalEPUBBytes(original);
  const source = await read(bytes);
  const current = snapshot(book);
  if (same(source.state, current)) return bytes;
  const edits: RangeEdit[] = [];
  if (!same(source.state.settings, current.settings) || source.state.sections.length !== current.sections.length
    || !source.state.sections.every(({ body, ...section }, index) => {
      const { body: updated, ...props } = current.sections[index];
      return same(section, props) && collect(body, updated, edits);
    })) throw Error('Original-layout export supports text corrections and added bold or italic where the source can be matched. Use Export EPUB for other changes.');

  let expanded = 0;
  const archive = unzipSync(bytes, { filter: file => {
    expanded += file.originalSize;
    if (expanded > 24 * 1024 * 1024) throw Error('The original EPUB is too large to rebuild with its layout intact.');
    return true;
  } });
  if (archive['META-INF/signatures.xml']) throw Error('Editing this EPUB would invalidate its package signature.');
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const chapters = new Map(source.chapters.map(path => [path, decoder.decode(archive[path])]));
  const changes = findPatches(chapters, edits).sort((a, b) => b.from - a.from);
  const limits = new Map<string, number>();
  for (const patch of changes) {
    const limit = limits.get(patch.path);
    if (limit !== undefined && (patch.to > limit || patch.from === limit)) {
      throw Error('Two edits address overlapping text in the original XHTML.');
    }
    limits.set(patch.path, patch.from);
    const text = chapters.get(patch.path)!;
    chapters.set(patch.path, text.slice(0, patch.from) + patch.insert + text.slice(patch.to));
  }
  for (const [path, xhtml] of chapters) {
    if (xhtml !== decoder.decode(archive[path])) archive[path] = strToU8(xhtml);
  }
  const { mimetype, ...entries } = archive;
  const rebuilt = Uint8Array.from(zipSync({ mimetype: [mimetype, { level: 0 }], ...entries }, { level: 6 }));
  if (rebuilt.length > maxEPUBBytes || !same((await read(rebuilt)).state, current)) {
    throw Error('The edited EPUB did not reproduce the current manuscript when reopened.');
  }
  return rebuilt;
}
