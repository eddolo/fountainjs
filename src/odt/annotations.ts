import type { CommentAuthor, CommentContent, CommentThread } from '../comments';
import { mergeNativeReviewThreads, nativeCommentDateMissing, nativeCommentDocument, nativeCommentExportHref, nativeCommentExportMarks, nativeCommentHref,
  nativeCommentLink, nativeCommentParagraphs, nativeCommentParagraphText, nativeCommentText, nativeReviewThread, nativeTextAnchor, reviewDate } from '../comments/native-review';
import type { Mark, Node, Schema } from '../core/schema';
import { positionToTextPoint, textPointToPosition } from '../core/transaction/mapping';
import { xmlEscape } from '../docx/opc';
import type { XMLElement } from '../docx/xml-types';
import { normalizeFontFamily, normalizeFontSize, normalizeTextStyleColor } from '../text-style/values';
import { attr, children, kind } from './package';
import { reviewCarrier } from './review-text';
import { odtEmphasis, type Appearance, type readStyles } from './styles';

type Warn = (code: string, message: string) => void;
const limit = 1000;
const maxCommentText = 100_000;
const maxTotalText = 1_000_000;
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

function reviewParagraphs(node: XMLElement, projected: () => void): XMLElement[] {
  return children(node).flatMap(child => {
    const type = kind(child);
    if (type === 'text:p') return [child];
    if (type === 'text:h') { projected(); return [child]; }
    if (type === 'text:list' || type === 'text:list-item') { projected(); return reviewParagraphs(child, projected); }
    if (type !== 'dc:creator' && type !== 'dc:date' && !child.name.endsWith(':creator-initials')) projected();
    return [];
  });
}

function readCommentBody(annotation: XMLElement, schema: Schema, resolve: ReturnType<typeof readStyles>['resolve'], projected: () => void) {
  const lines: string[] = [];
  let rich = false;
  function readMarks(style: Appearance): Mark[] {
    const { size, color, background, family, align, spaceBefore, spaceAfter } = style;
    if (align || spaceBefore || spaceAfter) projected();
    const marks: Mark[] = [];
    const add = (name: string, attrs?: Record<string, string>) => {
      try { marks.push(schema.mark(name, attrs)); }
      catch { projected(); }
    };
    const typography = (name: string, attribute: string, original: string | undefined, value: string | null) => {
      if (value) add(name, { [attribute]: value });
      else if (original) projected();
    };
    typography('font_family', 'family', family, normalizeFontFamily(family));
    typography('font_size', 'size', size, size?.endsWith('pt') ? normalizeFontSize(size) : null);
    for (const name of odtEmphasis(style)) add(name);
    typography('text_color', 'color', color, normalizeTextStyleColor(color));
    typography('highlight', 'color', background, normalizeTextStyleColor(background));
    return marks;
  }
  const paragraphs = reviewParagraphs(annotation, projected).map(paragraph => {
    const leaves: Node[] = [];
    let line = '';
    const append = (value: string, marks: readonly Mark[]) => {
      if (!value) return;
      line += value;
      if (line.length > maxCommentText) throw new RangeError('A Writer comment exceeds the editable text limit.');
      rich ||= marks.length > 0;
      const last = leaves.at(-1);
      if (last?.isText && last.marks.length === marks.length && marks.every((mark, index) => mark.eq(last.marks[index]!))) {
        leaves[leaves.length - 1] = last.withText(last.text! + value);
      } else leaves.push(schema.text(value, marks));
    };
    function inline(parent: XMLElement, style: Appearance, link?: Mark) {
      const marks = readMarks(style);
      if (link) marks.push(link);
      for (const child of parent.children) {
        if (typeof child === 'string') { append(child, marks); continue; }
        switch (kind(child)) {
          case 'text:span':
            inline(child, { ...style, ...resolve('text', attr(child, 'text', 'style-name'), false) }, link);
            break;
          case 'text:a': {
            const type = attr(child, 'xlink', 'type');
            const href = !link && (!type || type === 'simple') ? nativeCommentHref(attr(child, 'xlink', 'href')) : undefined;
            const destination = nativeCommentLink(schema, href);
            if (!destination) projected();
            inline(child, style, destination);
            break;
          }
          case 'text:s': case 'text:tab':
            append(inlineText(child), marks);
            break;
          case 'text:line-break':
            try {
              leaves.push(schema.node('hard_break'));
              rich = true;
              line += '\n';
            } catch { projected(); append('\n', marks); }
            break;
          default:
            projected();
            append(inlineText(child), marks);
        }
      }
    }
    // Writer's default comment font is reader-specific. Resolve an explicitly
    // named comment paragraph style without applying the body paragraph default.
    inline(paragraph, resolve('paragraph', attr(paragraph, 'text', 'style-name'), false));
    lines.push(line);
    return leaves;
  });
  const text = lines.join('\n');
  if (text.length > maxCommentText) throw new RangeError('A Writer comment exceeds the editable text limit.');
  if (!rich || !text.trim()) return { text, content: text };
  try { return { text, content: nativeCommentDocument(schema, paragraphs, maxCommentText) }; }
  catch { projected(); return { text, content: text }; }
}

/** A private marker carries each XML boundary through the existing HTML
 * projection. Choose a character absent from the parsed source and remove all
 * markers before giving the caller the document or any structural positions. */
export function readAnnotations(roots: readonly XMLElement[], schema: Schema, resolve: ReturnType<typeof readStyles>['resolve'], warn: Warn) {
  type Entry = {
    index: number; name?: string; parentName?: string; resolved?: string;
    author: CommentAuthor; content: CommentContent; date?: string; start?: number; end?: number;
  };
  let nextMarker = 0;
  const entries: Entry[] = [];
  const authors = new Map<string, CommentAuthor>();
  const named = new Map<string, Entry | null>();
  let carrier: string | undefined;
  let total = 0;

  function marker(): { value: string; index?: number } {
    carrier ??= reviewCarrier(roots);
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
    const date = reviewDate(dateNode ? inlineText(dateNode).trim() : '');
    const { text, content } = readCommentBody(node, schema, resolve, () =>
      warn('odt-comment-format-projected', 'Some comment formatting, links or objects remain in the original Writer file. Their readable text is available where supported.'));
    total += text.length;
    if (total > maxTotalText) throw new RangeError('ODT exceeds the supported Writer comment text limit.');
    if (!text.trim()) warn('odt-comment-empty', 'An annotation with no readable body was represented by a label.');
    const boundary = canAnchor ? marker() : { value: '', index: undefined };
    const entry: Entry = {
      index: entries.length, name, parentName: attr(node, 'loext', 'parent-name'),
      resolved: attr(node, 'loext', 'resolved'), author,
      content: text.trim() ? content : '[Empty Writer annotation]', date, start: boundary.index,
    };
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
      const anchor = nativeTextAnchor(text, start, end);
      if (!anchor) warn('odt-comment-unplaced', 'A Writer comment body was kept without attaching it to a different location.');
      return nativeReviewThread(`odt-comment-${entry.index + 1}`, entry.author, entry.content, entry.date, anchor);
    });
    const unbound = () => warn('odt-comment-thread-unbound',
      'Some Writer reply links or resolution state could not be bound to unique comments. The affected comment bodies remain separate.');
    const links = entries.map(({ name, parentName, resolved }) => {
      if (parentName === undefined && resolved === undefined) return;
      const parent = parentName === undefined ? undefined : named.get(parentName)?.index;
      if ((name && named.get(name) === null) || (parentName !== undefined && parent === undefined)
        || (resolved !== undefined && !/^(?:true|false|1|0)$/u.test(resolved))) {
        unbound();
        return null;
      }
      return { parent, resolved: resolved === 'true' || resolved === '1' };
    });
    return { document, comments: mergeNativeReviewThreads(comments, links, () => true, unbound) };
  }
  return { capture, finish };
}

interface AnnotationMarker {
  readonly offset: number;
  readonly render: () => string;
  readonly end?: boolean;
}

/** Bind each event to a specific text occurrence before traversing the draft.
 * Nodes may be immutable and shared by two paths. Clone only the marked leaves
 * so export cannot confuse occurrences that reuse the same Node instance. */
export function writeAnnotations(
  document: Node, threads: readonly CommentThread[], warn: Warn, escape: (value: string) => string,
  renderInline: (node: Node, marks: readonly Mark[], href?: string) => string,
) {
  const groups = new Map<string, AnnotationMarker[]>();
  const leaves = new WeakMap<Node, readonly AnnotationMarker[]>();
  const emitted = new Set<AnnotationMarker>();
  if (threads.reduce((count, thread) => count + thread.comments.length, 0) > limit) {
    throw new RangeError('ODT exceeds the supported Writer comment limit.');
  }
  let extended = false;
  let total = 0;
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
    if (thread.archived || thread.resolvedAt || thread.resolvedBy || thread.comments.some(message => message.reactions.length)) {
      warn('odt-comment-thread-projected', 'Archive state, reactions and the identity and time of resolution stay in the review store.');
    }
    extended ||= thread.resolved || thread.comments.length > 1;
    const name = `FountainAnnotation${index + 1}`;
    const [root, ...replies] = thread.comments.map((message, messageIndex) => () => {
      const projected = () => warn('odt-comment-format-projected', 'Unsupported rich comment formatting, links or objects were reduced to readable text.');
      const schema = document.type.schema;
      const paragraphs = nativeCommentParagraphs(message.content, schema, projected);
      const value = paragraphs ? nativeCommentParagraphText(paragraphs) : nativeCommentText(message, schema, projected);
      total += value.length;
      if (value.length > maxCommentText || total > maxTotalText) throw new RangeError('ODT exceeds the supported Writer comment text limit.');
      const content = paragraphs?.map(block => `<text:p>${block.content.map(node =>
        renderInline(node, nativeCommentExportMarks(node, projected), nativeCommentExportHref(node, projected))).join('')}</text:p>`).join('')
        ?? value.replace(/\r\n?/gu, '\n').split('\n').map(paragraph).join('');
      const date = nativeCommentDateMissing(message) ? undefined : reviewDate(message.createdAt);
      const author = xmlEscape(message.author.name.replace(invalidXML, '\ufffd'));
      const identity = messageIndex ? `loext:parent-name="${name}"` : `office:name="${name}"`;
      const resolved = !messageIndex && thread.resolved ? ' loext:resolved="true"' : '';
      return `<office:annotation ${identity}${resolved}><dc:creator>${author}</dc:creator>${date ? `<dc:date>${date}</dc:date>` : ''}${content}</office:annotation>`;
    });
    const add = (point: typeof start, marker: AnnotationMarker) => {
      const key = point.path.join('.');
      let list = groups.get(key);
      if (!list) groups.set(key, list = []);
      list.push(marker);
    };
    // Render only when the anchor's story is emitted so its text styles are
    // registered in that story's content.xml or styles.xml style collection.
    const replyXML = () => replies.map(render => render()).join('');
    add(start, { offset: start.offset, render: to === from ? () => root!() + replyXML() : root! });
    if (to !== from) add(end, { offset: end.offset, render: () => `<office:annotation-end office:name="${name}"/>${replyXML()}`, end: true });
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
    extended,
    document: groups.size ? bind(document, '') : document,
    inline(node: Node, render: (node: Node) => string): string | undefined {
      const found = leaves.get(node);
      if (!found) return;
      let offset = 0;
      const source = node.text ?? '';
      let xml = '';
      for (const event of found) {
        if (event.offset > offset) xml += render(node.withText(source.slice(offset, event.offset)));
        xml += event.render();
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
