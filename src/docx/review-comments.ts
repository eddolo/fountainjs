import type { CommentAuthor, CommentThread } from '../comments';
import { nativeCommentDateMissing, nativeCommentText, nativeReviewThread, nativeTextAnchor, reviewDate, type NativeReviewBoundary } from '../comments/native-review';
import type { Node } from '../core/schema';
import { positionToTextPoint, textPointToPosition } from '../core/transaction/mapping';
import type { DOCXIssue } from './index';
import { xmlEscape } from './opc';
import { expandedXMLName, qualifiedWordAttribute as wordAttr } from './xml-names';
import type { XMLElement } from './xml-types';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const children = (element: XMLElement) => element.children.filter((child): child is XMLElement => typeof child !== 'string');
const directText = (element: XMLElement) => element.children.filter((child): child is string => typeof child === 'string').join('');
const word = (element: XMLElement) => {
  const name = expandedXMLName(element);
  return name.startsWith(`${WORD}|`) ? name.slice(WORD.length + 1) : '';
};
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd');
const escaped = (text: string) => xmlEscape(clean(text));
const maxComments = 1000;
const maxCommentText = 100_000;
const maxTotalText = 1_000_000;

function commentId(raw: string | undefined) {
  return raw && /^-?\d{1,10}$/u.test(raw) && Math.abs(Number(raw)) <= 2_147_483_647 ? String(Number(raw)) : undefined;
}

type Role = 'commentRangeStart' | 'commentRangeEnd' | 'commentReference';
type Marker = { readonly id: string; readonly role: Role };
export interface WordCommentPoint { readonly marker: Marker; readonly index: number; readonly offset?: number }

function readMarker(node: XMLElement): Marker | undefined {
  const role = word(node);
  if (role !== 'commentRangeStart' && role !== 'commentRangeEnd' && role !== 'commentReference') return;
  const id = commentId(wordAttr(node, 'id'));
  return id === undefined ? undefined : { id, role };
}

function readBody(comment: XMLElement, projected: () => void) {
  function inline(node: XMLElement): string {
    switch (word(node)) {
      case 't': return directText(node);
      case 'br': case 'cr': return '\n';
      case 'tab': return '\t';
      case 'r': case 'hyperlink': case 'ins': return children(node).map(inline).join('');
      case 'annotationRef': case 'pPr': return '';
      case 'rPr':
        if (children(node).some(part => word(part) !== 'rStyle' || wordAttr(part, 'val') !== 'CommentReference')) projected();
        return '';
      default: projected(); return '';
    }
  }
  const paragraphs: string[] = [];
  function visit(node: XMLElement) {
    const kind = word(node);
    if (kind === 'p') paragraphs.push(children(node).map(inline).join(''));
    else {
      projected();
      if (kind && kind !== 'del' && kind !== 'moveFrom') children(node).forEach(visit);
    }
  }
  children(comment).forEach(visit);
  return paragraphs.join('\n');
}

/** Word's direct parser has an ordered inline array. Bind each marker to an
 * actual leaf after run merging, then resolve positions after block grouping. */
export function readWordComments(root: XMLElement, body: XMLElement, part: string, issues: DOCXIssue[]) {
  const containers = children(root);
  if (containers.length !== 1 || word(containers[0]!) !== 'comments') throw new Error('Invalid Word comments root.');
  const elements = children(containers[0]!);
  if (elements.some(node => word(node) !== 'comment')) throw new Error('Invalid Word comments part.');
  if (elements.length > maxComments) throw new RangeError('DOCX exceeds the supported comment count.');
  const ids = new Map<string, number>();
  const authors = new Map<string, CommentAuthor>();
  let total = 0;
  let formatted = false;
  const entries = elements.map(node => {
    const id = commentId(wordAttr(node, 'id'));
    if (id !== undefined) ids.set(id, (ids.get(id) ?? 0) + 1);
    const name = (wordAttr(node, 'author') ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200) || 'Word reviewer';
    let author = authors.get(name);
    if (!author) authors.set(name, author = Object.freeze({ id: `docx-reviewer-${authors.size + 1}`, name }));
    const content = readBody(node, () => { formatted = true; });
    total += content.length;
    if (content.length > maxCommentText || total > maxTotalText) throw new RangeError('DOCX exceeds the supported comment text limit.');
    return { id, author, content: content.trim() ? content : '[Empty Word comment]', date: reviewDate(wordAttr(node, 'date') ?? '') };
  });
  if (formatted) issues.push({ code: 'docx-comment-format-projected', severity: 'warning', sourcePart: part, message: 'Word comment bodies were opened as editable plain text. Some comment formatting or objects remain in the original file.' });

  const observed = new Map<string, number>();
  const boundaryKey = (marker: Marker) => `${marker.id}:${marker.role}`;
  function scan(node: XMLElement) {
    const marker = readMarker(node);
    if (marker && ids.has(marker.id)) {
      const key = boundaryKey(marker);
      observed.set(key, (observed.get(key) ?? 0) + 1);
    }
    children(node).forEach(scan);
  }
  if (ids.size) scan(body);
  const bindings = new WeakMap<Node, Array<{ key: string; offset: number }>>();
  const visibleReferences = new Set<string>();
  return {
    marker(element: XMLElement) {
      const marker = readMarker(element);
      return marker && ids.get(marker.id) === 1 ? marker : undefined;
    },
    bind(inline: readonly Node[], points: readonly WordCommentPoint[]) {
      for (const { marker, index, offset } of points) {
        const key = boundaryKey(marker);
        if (observed.get(key) !== 1) continue;
        if (marker.role === 'commentReference') visibleReferences.add(marker.id);
        const leaf = inline[offset === undefined ? index + 1 : index];
        if (!leaf?.isText) continue;
        let list = bindings.get(leaf);
        if (!list) bindings.set(leaf, list = []);
        list.push({ key, offset: offset ?? 0 });
      }
    },
    finish(document: Node): readonly CommentThread[] {
      if (!entries.length) return Object.freeze([]);
      const boundaries = new Map<string, NativeReviewBoundary | null>();
      let text = '', top = -1;
      document.descendants((node, path) => {
        if (node.type.name === 'page_header' || node.type.name === 'page_footer' || node.type.name === 'footnote_definition') return false;
        if (!node.isText) return;
        if (text && top !== path[0]) text += '\n';
        top = path[0]!;
        for (const { key, offset } of bindings.get(node) ?? []) {
          boundaries.set(key, boundaries.has(key) ? null : { position: textPointToPosition(document, path, offset), flat: text.length + offset });
        }
        text += node.text ?? '';
      });
      let unplaced = false;
      const comments = entries.map(({ id, author, content, date }, index) => {
        const reference = boundaries.get(`${id}:commentReference`);
        const start = boundaries.get(`${id}:commentRangeStart`);
        const end = boundaries.get(`${id}:commentRangeEnd`);
        const hasRange = observed.has(`${id}:commentRangeStart`) && observed.has(`${id}:commentRangeEnd`);
        const anchor = id !== undefined && visibleReferences.has(id)
          ? hasRange ? nativeTextAnchor(text, start ?? undefined, end ?? undefined) : nativeTextAnchor(text, reference ?? undefined, reference ?? undefined)
          : undefined;
        if (!anchor) unplaced = true;
        return nativeReviewThread(`docx-comment-${index + 1}`, author, content, date, anchor);
      });
      if (unplaced) issues.push({ code: 'docx-comment-unplaced', severity: 'warning', sourcePart: part, message: 'Some Word comment bodies were kept without attaching them to an ambiguous or unsupported location.' });
      return Object.freeze(comments);
    },
  };
}

type Event = { readonly offset: number; readonly id: number; readonly order: number; readonly xml: string };

export function writeWordComments(document: Node, comments: readonly CommentThread[], issues: DOCXIssue[]) {
  if (comments.length > maxComments) throw new RangeError('DOCX exceeds the supported comment count.');
  const points = new Map<string, { leaf: Node; events: Event[] }>();
  const emitted = new Set<Event>();
  const definitions: string[] = [];
  let total = 0;
  const warn = (code: string, message: string) => {
    if (!issues.some(issue => issue.code === code)) issues.push({ code, severity: 'warning', message });
  };
  for (const thread of comments) {
    const { anchor, comments: messages } = thread;
    const { from, to } = anchor;
    if (anchor.type !== 'inline' || anchor.status !== 'attached' || from === undefined || to === undefined || from > to || !messages.length) {
      warn('docx-comment-not-exported', 'Only attached inline comments were written to Word. Other comments remain in the review store.');
      continue;
    }
    const bodyPoint = (position: number, bias: -1 | 1) => {
      try {
        const point = positionToTextPoint(document, position, bias);
        let node = document;
        for (const index of point.path) {
          node = node.child(index);
          if (['page_header', 'page_footer', 'footnote_definition'].includes(node.type.name)) return;
        }
        const value = node.text ?? '';
        if (node.isText && textPointToPosition(document, point.path, point.offset) === position
          && !(/[\ud800-\udbff]/u.test(value[point.offset - 1] ?? '') && /[\udc00-\udfff]/u.test(value[point.offset] ?? ''))) return { ...point, leaf: node };
      } catch {
        return;
      }
    };
    const start = bodyPoint(from, 1);
    const end = to === from ? start : bodyPoint(to, -1);
    if (!start || !end) {
      warn('docx-comment-not-exported', 'Only comments anchored to supported body text were written to Word. Other comments remain in the review store.');
      continue;
    }
    const id = definitions.length;
    const ref = `<w:r><w:commentReference w:id="${id}"/></w:r>`;
    const add = (point: NonNullable<typeof start>, order: number, xml: string) => {
      const key = point.path.join('.');
      let list = points.get(key);
      if (!list) points.set(key, list = { leaf: point.leaf, events: [] });
      list.events.push({ offset: point.offset, id, order, xml });
    };
    if (from === to) add(start, 1, ref);
    else {
      add(start, 2, `<w:commentRangeStart w:id="${id}"/>`);
      add(end, 0, `<w:commentRangeEnd w:id="${id}"/>${ref}`);
    }
    if (messages.length > 1 || thread.resolved || thread.archived || messages.some(message => message.reactions.length)) {
      warn('docx-comment-thread-projected', 'Word export combines replies into one plain comment. Resolution status and reactions remain in the review store.');
    }
    const first = messages[0]!;
    const date = nativeCommentDateMissing(first) ? undefined : reviewDate(first.createdAt);
    const body = messages.map((message, index) => {
      const text = nativeCommentText(message, document.type.schema, () =>
        warn('docx-comment-format-projected', 'Rich comment formatting was converted to readable text.'));
      const value = (index ? `${message.author.name}: ` : '') + text;
      total += value.length;
      if (value.length > maxCommentText || total > maxTotalText) throw new RangeError('DOCX exceeds the supported comment text limit.');
      return value.split(/\r\n?|\n/u).map(line => `<w:p><w:r>${line.split('\t').map(segment =>
        `<w:t xml:space="preserve">${escaped(segment)}</w:t>`).join('<w:tab/>')}</w:r></w:p>`).join('');
    }).join('');
    definitions.push(`<w:comment w:id="${id}" w:author="${escaped(first.author.name)}"${date ? ` w:date="${date}"` : ''}>${body}</w:comment>`);
  }
  return {
    inline(node: Node, path: readonly number[], render: (node: Node) => string): string {
      const found = node.isText && points.get(path.join('.'));
      if (!found || found.leaf !== node) return render(node);
      const source = node.text ?? '';
      let value = '', offset = 0;
      for (const event of found.events.sort((left, right) => left.offset - right.offset || left.order - right.order || left.id - right.id)) {
        if (event.offset > offset) value += render(node.withText(source.slice(offset, event.offset)));
        value += event.xml;
        emitted.add(event);
        offset = event.offset;
      }
      return value + (offset < source.length ? render(node.withText(source.slice(offset))) : '');
    },
    finish(): string | undefined {
      if ([...points.values()].some(list => list.events.some(event => !emitted.has(event)))) {
        throw new Error('A Word comment targets editable content outside the native text-run profile. Reattach it to body text before exporting.');
      }
      return definitions.length ? `<w:comments xmlns:w="${WORD}">${definitions.join('')}</w:comments>` : undefined;
    },
  };
}
