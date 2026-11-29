import type { CommentAnchor, CommentAuthor, CommentMessage, CommentThread } from '../comments';
import { TextExporter } from '../core/exporters/text-exporter';
import type { Node } from '../core/schema';
import { positionToTextPoint, textPointToPosition } from '../core/transaction/mapping';
import { xmlEscape } from '../docx/opc';
import type { XMLElement } from '../docx/xml-types';
import { attr, children, kind } from './package';

type Warn = (code: string, message: string) => void;
const limit = 1000;
const epoch = '1970-01-01T00:00:00.000Z';
const invalidXML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu;

function inlineText(node: XMLElement): string {
  switch (kind(node)) {
    case 'text:s': {
      const count = Number(attr(node, 'text', 'c') ?? 1);
      return ' '.repeat(Number.isSafeInteger(count) && count >= 1 ? Math.min(count, 1000) : 1);
    }
    case 'text:tab': return '\t';
    case 'text:line-break': return '\n';
  }
  return node.children.map(child => typeof child === 'string' ? child : inlineText(child)).join('');
}

function reviewParagraphs(node: XMLElement): string[] {
  return children(node).flatMap(child => {
    const type = kind(child);
    if (type === 'text:p' || type === 'text:h') return [inlineText(child)];
    if (type === 'text:list' || type === 'text:list-item') return reviewParagraphs(child);
    return [];
  });
}

function importDate(raw: string): string | undefined {
  if (!raw || raw.length > 50) return;
  const value = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw : `${raw}Z`);
  if (Number.isFinite(value)) return new Date(value).toISOString();
}

/** A private marker carries each XML boundary through the existing HTML
 * projection. Choose a character absent from the parsed source and remove all
 * markers before giving the caller the document or any structural positions. */
export function readAnnotations(roots: readonly XMLElement[], warn: Warn) {
  type Entry = { id: string; author: CommentAuthor; content: string; date?: string; start?: number; end?: number };
  let nextMarker = 0;
  const entries: Entry[] = [];
  const authors = new Map<string, CommentAuthor>();
  const named = new Map<string, Entry | null>();
  let carrier: string | undefined;

  function marker(): { value: string; index?: number } {
    if (carrier === undefined) {
      const used = new Set<string>();
      const pending = [...roots];
      for (let node = pending.pop(); node; node = pending.pop()) {
        for (const value of Object.values(node.attrs)) for (const match of value.matchAll(/[\ue000-\uf8ff]/gu)) used.add(match[0]);
        for (const child of node.children) {
          if (typeof child === 'string') {
            for (const match of child.matchAll(/[\ue000-\uf8ff]/gu)) used.add(match[0]);
          } else pending.push(child);
        }
      }
      carrier = '';
      for (let point = 0xe000; point <= 0xf8ff; point++) {
        const candidate = String.fromCharCode(point);
        if (!used.has(candidate)) { carrier = candidate; break; }
      }
    }
    if (!carrier) return { value: '' };
    const index = nextMarker++;
    return { index, value: `${carrier}${index}${carrier}` };
  }

  function capture(node: XMLElement, canAnchor: boolean): string {
    const name = attr(node, 'office', 'name');
    if (kind(node) === 'office:annotation-end') {
      const match = name && named.get(name);
      if (!match || match.end !== undefined) {
        warn('odt-comment-end-unmatched', 'A Writer comment end marker had no unique starting annotation.');
        return '';
      }
      const boundary = canAnchor ? marker() : { value: '', index: undefined };
      match.end = boundary.index ?? -1;
      return boundary.value;
    }
    if (entries.length >= limit) throw new RangeError('ODT exceeds the supported Writer comment limit.');
    const nameText = children(node, 'dc:creator')[0];
    const authorName = (nameText ? inlineText(nameText) : '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200) || 'Writer reviewer';
    let author = authors.get(authorName);
    if (!author) {
      author = Object.freeze({ id: `odt-reviewer-${authors.size + 1}`, name: authorName });
      authors.set(authorName, author);
    }
    const dateNode = children(node, 'dc:date')[0];
    const date = importDate(dateNode ? inlineText(dateNode).trim() : '');
    const text = reviewParagraphs(node).join('\n');
    if (!text.trim()) warn('odt-comment-empty', 'An annotation with no readable body was represented by a label.');
    if (text.length > 100_000) throw new RangeError('A Writer comment exceeds the editable text limit.');
    const boundary = canAnchor ? marker() : { value: '', index: undefined };
    const entry: Entry = { id: `odt-comment-${entries.length + 1}`, author, content: text.trim() ? text : '[Empty Writer annotation]', date, start: boundary.index };
    entries.push(entry);
    if (name) {
      if (named.has(name)) {
        // A duplicate office:name does not identify which range owns an end.
        const earlier = named.get(name);
        if (earlier) earlier.end = -1;
        entry.end = -1;
        named.set(name, null);
        warn('odt-comment-id-ambiguous', 'Duplicate Writer comment names could not be attached reliably.');
      } else named.set(name, entry);
    }
    return boundary.value;
  }

  function finish(projected: Node): { document: Node; comments: readonly CommentThread[] } {
    if (!entries.length) return { document: projected, comments: Object.freeze([]) };
    const boundaries = new Map<number, { position: number; flat: number }>();
    const positions = new Map<number, { path: readonly number[]; offset: number; flat: number } | null>();
    const pattern = new RegExp(`${carrier ?? ''}(\\d+)${carrier ?? ''}`, 'gu');
    let text = '';
    let previousTop = -1;
    function clean(node: Node, path: readonly number[] = []): Node {
      if (node.isText) {
        const top = path[0] ?? 0;
        if (text && previousTop !== top) text += '\n';
        previousTop = top;
        const raw = node.text ?? '';
        let removed = 0;
        const value = carrier ? raw.replace(pattern, (match: string, index: string, offset: number) => {
          const id = Number(index);
          positions.set(id, positions.has(id) ? null : { path, offset: offset - removed, flat: text.length + offset - removed });
          removed += match.length;
          return '';
        }) : raw;
        text += value;
        return value === raw ? node : node.withText(value);
      }
      const content = node.content.map((child, index) => clean(child, [...path, index]));
      return content.every((child, index) => child === node.content[index]) ? node : node.copy(content);
    }
    const document = clean(projected);
    for (const [id, point] of positions) {
      if (point) boundaries.set(id, { position: textPointToPosition(document, point.path, point.offset), flat: point.flat });
    }
    const comments = entries.map(entry => {
      const start = entry.start === undefined ? undefined : boundaries.get(entry.start);
      const end = entry.end === undefined ? start : boundaries.get(entry.end);
      let anchor: CommentAnchor;
      if (start && end && start.position <= end.position) {
        anchor = { type: 'inline', status: 'attached', from: start.position, to: end.position,
          quote: text.slice(start.flat, end.flat).slice(0, 10_000),
          prefix: text.slice(Math.max(0, start.flat - 32), start.flat), suffix: text.slice(end.flat, end.flat + 32) };
      } else {
        anchor = { type: 'inline', status: 'orphaned', from: 0, to: 0 };
        warn('odt-comment-unplaced', 'A Writer comment body was kept without attaching it to a different location.');
      }
      const createdAt = entry.date ?? epoch;
      const message: CommentMessage = Object.freeze({ id: `${entry.id}-message`, author: entry.author, content: entry.content,
        createdAt, reactions: Object.freeze([]), ...(!entry.date ? { data: Object.freeze({ writerDateMissing: true }) } : {}) });
      return Object.freeze({ id: entry.id, anchor: Object.freeze(anchor), author: entry.author, comments: Object.freeze([message]),
        resolved: false, archived: false, createdAt, updatedAt: createdAt, revision: 1 });
    });
    return { document, comments: Object.freeze(comments) };
  }
  return { capture, finish };
}

interface AnnotationMarker {
  readonly offset: number;
  readonly xml: string;
  readonly end?: boolean;
}

/** Bind each event to a specific text occurrence before traversing the draft.
 * Nodes may be immutable and shared by two paths. Clone only the marked leaves
 * so export cannot confuse occurrences that reuse the same Node instance. */
export function writeAnnotations(document: Node, threads: readonly CommentThread[], warn: Warn, escape: (value: string) => string) {
  const groups = new Map<string, AnnotationMarker[]>();
  const leaves = new WeakMap<Node, readonly AnnotationMarker[]>();
  const emitted = new Set<AnnotationMarker>();
  if (threads.length > limit) throw new RangeError('ODT exceeds the supported Writer comment limit.');
  const paragraph = (value: string) => `<text:p>${escape(value.replace(invalidXML, '\ufffd'))}</text:p>`;
  for (const [index, thread] of threads.entries()) {
    const { anchor } = thread;
    const from = anchor.from;
    const to = anchor.to;
    if (anchor.type !== 'inline' || anchor.status !== 'attached' || from === undefined || to === undefined || from > to || !thread.comments.length) {
      warn('odt-comment-not-exported', 'A comment without a supported attached text range remains in the review store.');
      continue;
    }
    let start: ReturnType<typeof positionToTextPoint>, end: ReturnType<typeof positionToTextPoint>;
    try {
      start = positionToTextPoint(document, from, 1);
      end = to === from ? start : positionToTextPoint(document, to, -1);
      if (textPointToPosition(document, start.path, start.offset) !== from || textPointToPosition(document, end.path, end.offset) !== to) throw new Error('Anchor is outside editable text.');
    } catch {
      warn('odt-comment-not-exported', 'A comment without a supported attached text range remains in the review store.');
      continue;
    }
    if (thread.resolved || thread.archived || thread.comments.length > 1 || thread.comments.some(message => message.reactions.length)) {
      warn('odt-comment-thread-projected', 'Writer export stores the discussion as one plain annotation. Replies retain their text and authors. Thread status and reactions stay in the review store.');
    }
    const name = `FountainAnnotation${index + 1}`;
    const first = thread.comments[0]!;
    const plain = (message: CommentMessage) => {
      if (typeof message.content === 'string') return message.content;
      warn('odt-comment-format-projected', 'Rich comment formatting was converted to readable text.');
      try { return TextExporter.export(document.type.schema.nodeFromJSON(message.content)); } catch { return '[Unsupported rich comment]'; }
    };
    const date = first.data?.writerDateMissing ? undefined : importDate(first.createdAt);
    const content = thread.comments.map((message, messageIndex) => {
      const value = plain(message);
      const prefix = messageIndex ? `${message.author.name}: ` : '';
      return (prefix + value).replace(/\r\n?/gu, '\n').split('\n').map(paragraph).join('');
    }).join('');
    const add = (point: typeof start, marker: AnnotationMarker) => {
      const key = point.path.join('.');
      let list = groups.get(key);
      if (!list) groups.set(key, list = []);
      list.push(marker);
    };
    add(start, { offset: start.offset, xml: `<office:annotation office:name="${name}"><dc:creator>${xmlEscape(first.author.name.replace(invalidXML, '\ufffd'))}</dc:creator>${date ? `<dc:date>${date}</dc:date>` : ''}${content}</office:annotation>` });
    if (to !== from) add(end, { offset: end.offset, xml: `<office:annotation-end office:name="${name}"/>`, end: true });
  }
  function bind(node: Node, path: string): Node {
    if (node.isText) {
      const events = groups.get(path);
      if (!events) return node;
      const copy = node.withText(node.text ?? '');
      leaves.set(copy, events.sort((a, b) => a.offset - b.offset || Number(b.end ?? false) - Number(a.end ?? false)));
      return copy;
    }
    const content = node.content.map((child, index) => bind(child, path ? `${path}.${index}` : String(index)));
    return content.every((child, index) => child === node.content[index]) ? node : node.copy(content);
  }
  return {
    document: groups.size ? bind(document, '') : document,
    inline(node: Node, render: (node: Node) => string): string | undefined {
      const found = leaves.get(node);
      if (!found) return;
      let offset = 0;
      const source = node.text ?? '';
      let xml = '';
      for (const event of found) {
        if (event.offset > offset) xml += render(node.withText(source.slice(offset, event.offset)));
        xml += event.xml;
        emitted.add(event);
        offset = event.offset;
      }
      return xml + (offset < source.length ? render(node.withText(source.slice(offset))) : '');
    },
    verify() {
      if ([...groups.values()].some(list => list.some(event => !emitted.has(event)))) {
        throw new Error('ODT could not write a comment boundary in an unsupported block.');
      }
    },
  };
}
