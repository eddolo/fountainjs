import type { CommentAuthor, CommentThread } from '../comments';
import { nativeCommentDateMissing, nativeCommentDocument, nativeCommentHref, nativeCommentLink,
  nativeCommentParagraphs, nativeCommentParagraphText, nativeCommentText, nativeReviewThread, nativeTextAnchor, reviewDate,
  writeNativeCommentRuns, type NativeReviewBoundary } from '../comments/native-review';
import type { Mark, Node, Schema } from '../core/schema';
import { positionToTextPoint, textPointToPosition } from '../core/transaction/mapping';
import type { DOCXIssue } from './index';
import { OFFICE_REL_NS, REL_NS, relationshipXML, relationshipsXML, xmlEscape } from './opc';
import { expandedXMLName, qualifiedAttribute, qualifiedWordAttribute as wordAttr } from './xml-names';
import type { XMLElement } from './xml-types';
import { readWordCommentThreads, WORD_COMMENT_PARA_NS, WORD_COMMENT_THREADS_NS, wordCommentParaId } from './comment-threads';
import { wordStyleChild, wordStyleReference } from './style-projection';
import { WORD_FILL_THEME_COLOR_ATTRIBUTES, WORD_HIGHLIGHTS, WORD_RUN_THEME_COLOR_ATTRIBUTES, type WordThemeColorResolver } from './theme-fonts';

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
const directMarks: Readonly<Record<string, string>> = { b: 'strong', i: 'em', u: 'underline', strike: 'strike' };
type ReadCommentMarks = (run: XMLElement, projected: () => void) => readonly Mark[];
type ProjectCommentStyle = (run: XMLElement, paragraphStyle: string | undefined,
  characterStyle: string | undefined, projected: () => void) => XMLElement;

function commentLinks(root: XMLElement | undefined): ReadonlyMap<string, string | undefined> {
  const links = new Map<string, string | undefined>();
  const parts = root ? children(root) : [];
  if (parts.length !== 1 || expandedXMLName(parts[0]!) !== `${REL_NS}|Relationships`) return links;
  for (const relation of children(parts[0]!)) {
    if (expandedXMLName(relation) !== `${REL_NS}|Relationship`) continue;
    const { Id: id, Type, Target, TargetMode } = relation.attrs;
    if (!id) continue;
    const href = !links.has(id) && Type === `${OFFICE_REL_NS}/hyperlink` && TargetMode === 'External'
      ? nativeCommentHref(Target) : undefined;
    links.set(id, href);
  }
  return links;
}

function supportedCommentRun(run: XMLElement, schema: Schema, linked: boolean, projected: () => void,
  retainStyle = false, resolveThemeColor?: WordThemeColorResolver): XMLElement {
  const properties = children(run).filter(part => word(part) === 'rPr');
  if (!properties.length) return run;
  if (properties.length !== 1) throw new Error('Ambiguous Word comment run properties.');
  const supported: XMLElement[] = [];
  for (const part of children(properties[0]!)) {
    const name = word(part);
    const value = wordAttr(part, 'val');
    if (name === 'color' && WORD_RUN_THEME_COLOR_ATTRIBUTES.some(attr => wordAttr(part, attr) !== undefined)) {
      const resolved = resolveThemeColor?.(part);
      if (!resolved || !schema.marks.text_color) projected();
      // An unresolved direct theme color still suppresses inherited RGB.
      supported.push({ name: 'w:color', attrs: { 'w:val': resolved ?? 'auto' }, namespaces: { w: WORD }, children: [] });
      continue;
    }
    // Run shading is handled separately, behind the effective Word highlight.
    if (name === 'shd') continue;
    if (name === 'highlight') {
      if (value === 'none' || value && Object.hasOwn(WORD_HIGHLIGHTS, value) && schema.marks.highlight) supported.push(part);
      else projected();
      continue;
    }
    if (name === 'rStyle') {
      if (retainStyle && value !== 'CommentReference' && !(linked && value === 'Hyperlink')) supported.push(part);
      continue;
    }
    if (name === 'rFonts' || name === 'sz' || name === 'szCs' || name === 'vertAlign' && value === 'baseline'
      || name === 'color' && value === 'auto') { supported.push(part); continue; }
    const key = name === 'vertAlign' ? value : name === 'color' ? 'text_color' : directMarks[name];
    const allowed = name === 'u' ? /^(?:single|none)$/u.test(value ?? 'single')
      : name === 'vertAlign' ? key === 'superscript' || key === 'subscript'
        : name === 'color' ? /^[a-f0-9]{6}$/iu.test(value ?? '')
          : /^(?:0|1|true|false|on|off)$/u.test(value ?? 'true');
    if (key && allowed && schema.marks[key]) supported.push(part);
    else projected();
  }
  if (new Set(supported.map(word)).size !== supported.length) throw new Error('Ambiguous Word comment formatting.');
  return { ...run, children: [{ ...properties[0]!, children: supported }] };
}

function readCommentRunMarks(run: XMLElement, schema: Schema, linked: boolean, paragraphStyle: string | undefined,
  readMarks: ReadCommentMarks, projectStyle: ProjectCommentStyle, projected: () => void, resolveThemeColor?: WordThemeColorResolver): readonly Mark[] {
  try {
    const direct = supportedCommentRun(run, schema, linked, projected, true, resolveThemeColor);
    let effective = direct;
    try {
      const characterStyle = wordStyleReference(wordStyleChild(direct, 'rPr'), 'rStyle');
      if (paragraphStyle || characterStyle) effective = projectStyle(direct, paragraphStyle, characterStyle, projected);
    } catch { projected(); }
    // The style ID has served its purpose. Only supported absolute properties
    // become editable comment marks, including when style resolution fails.
    const marks = readMarks(supportedCommentRun(effective, schema, linked, projected), projected);
    const shading = wordStyleChild(wordStyleChild(run, 'rPr'), 'shd');
    if (!shading || marks.some(mark => mark.type.name === 'highlight')) return marks;
    const color = resolveThemeColor?.(shading, 'fill');
    const fill = color ?? wordAttr(shading, 'fill');
    const pattern = wordAttr(shading, 'val') ?? 'clear';
    if (pattern === 'nil') return marks;
    if (!color && WORD_FILL_THEME_COLOR_ATTRIBUTES.some(attr => wordAttr(shading, attr) !== undefined)) projected();
    if (pattern === 'clear' && fill && /^[0-9a-f]{6}$/iu.test(fill) && schema.marks.highlight) {
      return [...marks, schema.mark('highlight', { color: `#${fill.toLowerCase()}` })];
    }
    if (pattern !== 'clear' || fill !== 'auto') projected();
    return marks;
  } catch {
    projected();
    return [];
  }
}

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

function readBody(
  comment: XMLElement, schema: Schema, readMarks: ReadCommentMarks,
  links: ReadonlyMap<string, string | undefined>, projected: () => void, recordParagraph: (paragraph: XMLElement) => void,
  projectStyle: ProjectCommentStyle, resolveThemeColor?: WordThemeColorResolver,
) {
  const paragraphs: Node[][] = [];
  const lines: string[] = [];
  let rich = false;
  function visit(node: XMLElement) {
    const kind = word(node);
    if (kind === 'p') {
      recordParagraph(node);
      let paragraphStyle: string | undefined;
      try { paragraphStyle = wordStyleReference(wordStyleChild(node, 'pPr'), 'pStyle'); }
      catch { projected(); }
      const leaves: Node[] = [];
      let text = '';
      const append = (value: string, marks: readonly Mark[]) => {
        if (!value) return;
        text += value;
        rich ||= marks.length > 0;
        const last = leaves.at(-1);
        if (last?.isText && last.marks.length === marks.length && marks.every((mark, index) => mark.eq(last.marks[index]!))) {
          leaves[leaves.length - 1] = last.withText(last.text! + value);
        } else leaves.push(schema.text(value, marks));
      };
      const inline = (element: XMLElement, marks: readonly Mark[] = [], link?: Mark) => {
        switch (word(element)) {
          case 't': append(directText(element), marks); return;
          case 'tab': append('\t', marks); return;
          case 'br': case 'cr':
            try {
              if (wordAttr(element, 'clear') || (wordAttr(element, 'type') ?? 'textWrapping') !== 'textWrapping') projected();
              leaves.push(schema.node('hard_break'));
              rich = true;
              text += '\n';
            } catch {
              projected();
              append('\n', marks);
            }
            return;
          case 'r': {
            const formatting = readCommentRunMarks(element, schema, Boolean(link), paragraphStyle, readMarks, projectStyle, projected, resolveThemeColor);
            children(element).forEach(part => inline(part, link ? [...formatting, link] : formatting, link));
            return;
          }
          case 'hyperlink': {
            let destination: Mark | undefined;
            try {
              const id = qualifiedAttribute(element, 'id', OFFICE_REL_NS);
              // External destinations are relationship-owned. Bookmark-only
              // links and alternate subaddresses remain readable labels.
              if (id && !link && !wordAttr(element, 'anchor') && !wordAttr(element, 'docLocation')) {
                destination = nativeCommentLink(schema, links.get(id));
              }
            } catch { /* An ambiguous reference has no unique destination. */ }
            if (!destination) projected();
            children(element).forEach(part => inline(part, marks, destination));
            return;
          }
          case 'ins': case 'moveTo': projected(); children(element).forEach(part => inline(part, marks, link)); return;
          case 'annotationRef': case 'rPr': return;
          case 'pPr':
            if (children(element).some(part => word(part) !== 'pStyle')) projected();
            return;
          default: projected(); return;
        }
      };
      children(node).forEach(part => inline(part));
      lines.push(text);
      paragraphs.push(leaves);
    }
    else {
      projected();
      if (kind && kind !== 'del' && kind !== 'moveFrom') children(node).forEach(visit);
    }
  }
  children(comment).forEach(visit);
  const text = lines.join('\n');
  if (!rich || !text.trim()) return { text, content: text };
  try { return { text, content: nativeCommentDocument(schema, paragraphs, maxCommentText) }; }
  catch { projected(); return { text, content: text }; }
}

/** Word's direct parser has an ordered inline array. Bind each marker to an
 * actual leaf after run merging, then resolve positions after block grouping. */
export function readWordComments(
  root: XMLElement, body: XMLElement, part: string, issues: DOCXIssue[], schema: Schema,
  readMarks: ReadCommentMarks, projectStyle: ProjectCommentStyle, extended?: { xml: XMLElement; part: string }, relationships?: XMLElement,
  resolveThemeColor?: WordThemeColorResolver,
) {
  const containers = children(root);
  if (containers.length !== 1 || word(containers[0]!) !== 'comments') throw new Error('Invalid Word comments root.');
  const elements = children(containers[0]!);
  if (elements.some(node => word(node) !== 'comment')) throw new Error('Invalid Word comments part.');
  if (elements.length > maxComments) throw new RangeError('DOCX exceeds the supported comment count.');
  const ids = new Map<string, number>();
  const paragraphCounts = new Map<string, number>();
  const authors = new Map<string, CommentAuthor>();
  const links = commentLinks(relationships);
  let total = 0;
  let formatted = false;
  let ambiguousParagraphId = false;
  const entries = elements.map(node => {
    const id = commentId(wordAttr(node, 'id'));
    if (id !== undefined) ids.set(id, (ids.get(id) ?? 0) + 1);
    const name = (wordAttr(node, 'author') ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200) || 'Word reviewer';
    let author = authors.get(name);
    if (!author) authors.set(name, author = Object.freeze({ id: `docx-reviewer-${authors.size + 1}`, name }));
    let paragraphId: string | undefined;
    const { content, text } = readBody(node, schema, readMarks, links, () => { formatted = true; }, paragraph => {
      if (!extended) return;
      try { paragraphId = wordCommentParaId(qualifiedAttribute(paragraph, 'paraId', WORD_COMMENT_PARA_NS)); }
      catch { ambiguousParagraphId = true; paragraphId = undefined; }
      if (paragraphId) paragraphCounts.set(paragraphId, (paragraphCounts.get(paragraphId) ?? 0) + 1);
    }, projectStyle, resolveThemeColor);
    total += text.length;
    if (text.length > maxCommentText || total > maxTotalText) throw new RangeError('DOCX exceeds the supported comment text limit.');
    return { id, paragraphId, author, content: text.trim() ? content : '[Empty Word comment]', date: reviewDate(wordAttr(node, 'date') ?? '') };
  });
  if (ambiguousParagraphId) issues.push({ code: 'docx-comment-thread-unbound', severity: 'warning', sourcePart: part,
    message: 'Conflicting Word comment paragraph identifiers prevented thread binding. Comment bodies remain available.' });
  const threadLinks = extended && !ambiguousParagraphId
    ? readWordCommentThreads(extended, entries.map(entry => entry.id !== undefined && ids.get(entry.id) === 1 ? entry.paragraphId : undefined), paragraphCounts, issues) : undefined;
  if (formatted) issues.push({ code: 'docx-comment-format-projected', severity: 'warning', sourcePart: part,
    message: 'Some comment formatting, links or objects remain in the original Word file. Their readable text is available where supported.' });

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
      const anchored = new Set<number>();
      const comments = entries.map(({ id, author, content, date }, index) => {
        const reference = boundaries.get(`${id}:commentReference`);
        const start = boundaries.get(`${id}:commentRangeStart`);
        const end = boundaries.get(`${id}:commentRangeEnd`);
        const hasRange = observed.has(`${id}:commentRangeStart`) && observed.has(`${id}:commentRangeEnd`);
        const anchor = id !== undefined && visibleReferences.has(id)
          ? hasRange ? nativeTextAnchor(text, start ?? undefined, end ?? undefined) : nativeTextAnchor(text, reference ?? undefined, reference ?? undefined)
          : undefined;
        if (id !== undefined && (hasRange || observed.has(`${id}:commentReference`))) anchored.add(index);
        return nativeReviewThread(`docx-comment-${index + 1}`, author, content, date, anchor);
      });
      const threads = threadLinks?.(comments, anchored) ?? Object.freeze(comments);
      if (threads.some(thread => thread.anchor.status === 'orphaned')) issues.push({ code: 'docx-comment-unplaced', severity: 'warning', sourcePart: part, message: 'Some Word comment bodies were kept without attaching them to an ambiguous or unsupported location.' });
      return threads;
    },
  };
}

type Event = { readonly offset: number; readonly id: number; readonly order: number; readonly xml: string };

export function writeWordComments(
  document: Node, comments: readonly CommentThread[], issues: DOCXIssue[],
  writeMarks: (marks: readonly Mark[], projected: () => void) => string,
) {
  if (comments.length > maxComments) throw new RangeError('DOCX exceeds the supported comment count.');
  const points = new Map<string, { leaf: Node; events: Event[] }>();
  const emitted = new Set<Event>();
  const definitions: string[] = [];
  const extensions: string[] = [];
  const links = new Map<string, string>();
  const paraId = (id: number) => (0x60000000 + id).toString(16).toUpperCase();
  let total = 0;
  const warn = (code: string, message: string) => {
    if (!issues.some(issue => issue.code === code)) issues.push({ code, severity: 'warning', message });
  };
  const textContent = (value: string) => value.split(/(\t|\r\n?|\n)/u).map(segment => {
    if (segment === '\t') return '<w:tab/>';
    if (segment === '\n' || segment.startsWith('\r')) return '<w:br/>';
    return `<w:t xml:space="preserve">${escaped(segment)}</w:t>`;
  }).join('');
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
    if (definitions.length + messages.length > maxComments) throw new RangeError('DOCX exceeds the supported comment count.');
    const id = definitions.length;
    const ref = messages.map((_, index) => `<w:r><w:commentReference w:id="${id + index}"/></w:r>`).join('');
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
    if (thread.archived || thread.resolvedBy || thread.resolvedAt || messages.some(message => message.reactions.length)) {
      warn('docx-comment-thread-projected', 'Archive state, reactions and resolution author or time remain in the review store. Word retains whether the thread is resolved.');
    }
    const threaded = thread.resolved || messages.length > 1;
    for (const [index, message] of messages.entries()) {
      const messageId = id + index;
      const projected = () => warn('docx-comment-format-projected', 'Unsupported rich comment formatting, links or objects were reduced to readable text.');
      const schema = document.type.schema;
      const paragraphs = nativeCommentParagraphs(message.content, schema, projected);
      const text = paragraphs ? nativeCommentParagraphText(paragraphs) : nativeCommentText(message, schema, projected);
      total += text.length;
      if (text.length > maxCommentText || total > maxTotalText) throw new RangeError('DOCX exceeds the supported comment text limit.');
      const lines = paragraphs?.map(block => writeNativeCommentRuns(block, projected,
        (inline, marks) => `<w:r>${writeMarks(marks, projected)}${inline.isText ? textContent(inline.text ?? '') : '<w:br/>'}</w:r>`,
        (href, content) => {
          const id = links.get(href) ?? `rId${links.size + 1}`;
          links.set(href, id);
          return `<w:hyperlink r:id="${id}">${content}</w:hyperlink>`;
        })) ?? text.split(/\r\n?|\n/u).map(line => `<w:r>${textContent(line)}</w:r>`);
      const paragraph = threaded ? paraId(messageId) : undefined;
      const date = nativeCommentDateMissing(message) ? undefined : reviewDate(message.createdAt);
      const body = lines.map((line, i) => `<w:p${paragraph && i === lines.length - 1 ? ` w14:paraId="${paragraph}"` : ''}>${line}</w:p>`).join('');
      definitions.push(`<w:comment w:id="${messageId}" w:author="${escaped(message.author.name)}"${date ? ` w:date="${date}"` : ''}>${body}</w:comment>`);
      if (paragraph) extensions.push(`<w15:commentEx w15:paraId="${paragraph}"${index ? ` w15:paraIdParent="${paraId(id)}"` : ` w15:done="${thread.resolved ? '1' : '0'}"`}/>`);
    }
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
    finish(): { comments: string; extended?: string; relationships?: string } | undefined {
      if ([...points.values()].some(list => list.events.some(event => !emitted.has(event)))) {
        throw new Error('A Word comment targets editable content outside the native text-run profile. Reattach it to body text before exporting.');
      }
      if (!definitions.length) return;
      const namespaces = extensions.length ? ` xmlns:w14="${WORD_COMMENT_PARA_NS}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="w14"` : '';
      const hrefNamespace = links.size ? ` xmlns:r="${OFFICE_REL_NS}"` : '';
      return { comments: `<w:comments xmlns:w="${WORD}"${namespaces}${hrefNamespace}>${definitions.join('')}</w:comments>`,
        extended: extensions.length ? `<w15:commentsEx xmlns:w15="${WORD_COMMENT_THREADS_NS}">${extensions.join('')}</w15:commentsEx>` : undefined,
        relationships: links.size ? relationshipsXML([...links].map(([href, id]) => relationshipXML(id, `${OFFICE_REL_NS}/hyperlink`, href, true)).join('')) : undefined,
      };
    },
  };
}
