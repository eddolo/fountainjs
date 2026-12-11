import { TextExporter } from '../core/exporters/text-exporter';
import type { Mark, Node, NodeJSON, Schema } from '../core/schema';
import { isSafeURL } from '../core/url';
import type { CommentAnchor, CommentAuthor, CommentContent, CommentMessage, CommentThread } from './index';

const epoch = '1970-01-01T00:00:00.000Z';

export function reviewDate(raw: string): string | undefined {
  if (!raw || raw.length > 50) return;
  const value = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw : `${raw}Z`);
  if (Number.isFinite(value)) return new Date(value).toISOString();
}

export function nativeCommentDateMissing(message: CommentMessage): boolean {
  return Boolean(message.data?.nativeDateMissing || message.data?.writerDateMissing);
}

export interface NativeReviewBoundary { position: number; flat: number }

export function nativeTextAnchor(text: string, start?: NativeReviewBoundary, end?: NativeReviewBoundary): CommentAnchor | undefined {
  if (!start || !end || start.position > end.position) return;
  return { type: 'inline', status: 'attached', from: start.position, to: end.position,
    quote: text.slice(start.flat, end.flat).slice(0, 10_000),
    prefix: text.slice(Math.max(0, start.flat - 32), start.flat), suffix: text.slice(end.flat, end.flat + 32) };
}

export function nativeReviewThread(id: string, author: CommentAuthor, content: CommentContent, date?: string, anchor?: CommentAnchor): CommentThread {
  const createdAt = date ?? epoch;
  const message: CommentMessage = Object.freeze({ id: `${id}-message`, author, content,
    createdAt, reactions: Object.freeze([]), ...(!date ? { data: Object.freeze({ nativeDateMissing: true }) } : {}) });
  return Object.freeze({ id, anchor: Object.freeze<CommentAnchor>(anchor ?? { type: 'inline', status: 'orphaned', from: 0, to: 0 }),
    author, comments: Object.freeze([message]), resolved: false, archived: false, createdAt, updatedAt: createdAt, revision: 1 });
}

const nativeCommentMarks = new Set(['strong', 'em', 'underline', 'strike', 'subscript', 'superscript', 'font_family', 'font_size', 'text_color', 'highlight']);

export function nativeCommentHref(value: unknown): string | undefined {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) return;
  const href = value.trim();
  if (href.length <= 2048 && /^(?:https?:\/\/|mailto:)/iu.test(href) && isSafeURL(href)) return href;
}

export function nativeCommentLink(schema: Schema, href: string | undefined) {
  if (!href) return;
  try { return schema.marks.link?.create({ href, title: '', target: '_blank' }); }
  catch { return; }
}

/** Inline formatting can split a single citation into multiple text runs. */
export function groupCommentRuns<T>(nodes: readonly T[], destination: (node: T) => string | undefined) {
  const groups: { href?: string; runs: T[] }[] = [];
  for (const node of nodes) {
    const href = destination(node);
    const previous = groups.at(-1);
    if (previous && previous.href === href) previous.runs.push(node);
    else groups.push({ href, runs: [node] });
  }
  return groups;
}

export function writeNativeCommentRuns(
  block: Node, projected: () => void, render: (node: Node, marks: readonly Mark[]) => string, wrapLink: (href: string, content: string) => string,
): string {
  return groupCommentRuns(block.content, node => nativeCommentExportHref(node, projected)).map(({ href, runs }) => {
    const content = runs.map(node => render(node, nativeCommentExportMarks(node, projected))).join('');
    return href ? wrapLink(href, content) : content;
  }).join('');
}

export function nativeCommentExportHref(node: Node, projected: () => void): string | undefined {
  const link = node.marks.find(mark => mark.type.name === 'link');
  if (!link) return;
  const href = node.isText ? nativeCommentHref(link.attrs.href) : undefined;
  if (!href || link.attrs.title) projected();
  return href;
}

export function nativeCommentExportMarks(node: Node, projected: () => void): readonly Mark[] {
  const marks = node.marks.filter(mark => nativeCommentMarks.has(mark.type.name));
  if (node.marks.some(mark => mark.type.name !== 'link' && !nativeCommentMarks.has(mark.type.name))) projected();
  return marks;
}

export function nativeCommentParagraphs(content: CommentContent, schema: Schema, reportProjection: () => void): readonly Node[] | undefined {
  if (typeof content === 'string') return;
  try {
    const root = schema.nodeFromJSON(content);
    if (root.type !== schema.topNodeType || !root.childCount || !root.content.every(block => block.type.name === 'paragraph'
      && block.content.every(inline => inline.isText || inline.type.name === 'hard_break'))) return;
    const defaults = schema.node('paragraph').attrs;
    if (root.content.some(block => Object.keys(block.attrs).some(key => block.attrs[key] !== defaults[key]))) reportProjection();
    return root.content;
  } catch { /* A comment may use a different host schema. */ }
}

export function nativeCommentParagraphText(paragraphs: readonly Node[]): string {
  return paragraphs.map(block => block.content.map(inline => inline.isText ? inline.text : '\n').join('')).join('\n');
}

export function nativeCommentDocument(schema: Schema, paragraphs: readonly Node[][], maxLength: number): NodeJSON {
  const body = schema.node(schema.topNodeType, {}, paragraphs.map(content => schema.node('paragraph', {}, content)));
  schema.validate(body);
  const json = JSON.stringify(body.toJSON());
  if (json.length > maxLength) throw new RangeError('A rich comment exceeds the supported content limit.');
  return freezeCommentJSON(JSON.parse(json) as NodeJSON);
}

function freezeCommentJSON<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeCommentJSON);
    Object.freeze(value);
  }
  return value;
}

export interface NativeThreadLink {
  readonly parent?: number;
  readonly resolved: boolean;
}

/** Native Word and Writer files store direct replies as separate annotations.
 * A reply with a conflicting body anchor keeps its own conversation. */
export function mergeNativeReviewThreads(
  threads: readonly CommentThread[],
  links: readonly (NativeThreadLink | null | undefined)[],
  isAnchored: (index: number) => boolean,
  warn: () => void,
): readonly CommentThread[] {
  const replies = new Map<number, CommentThread[]>();
  const attached = new Set<number>();
  for (const [index, link] of links.entries()) {
    const parent = link?.parent;
    if (parent === undefined) continue;
    if (parent === index || !threads[parent] || links[parent] === null || links[parent]?.parent !== undefined) {
      warn();
      continue;
    }
    const reply = threads[index]!.anchor;
    const root = threads[parent]!.anchor;
    const coincident = reply.status === 'attached' && root.status === 'attached' && reply.to === root.to
      && (reply.from === root.from || reply.from === root.to);
    if (isAnchored(index) && !coincident) {
      warn();
      continue;
    }
    let children = replies.get(parent);
    if (!children) replies.set(parent, children = []);
    children.push(threads[index]!);
    attached.add(index);
  }
  return Object.freeze(threads.flatMap((thread, index) => {
    if (attached.has(index)) return [];
    const link = links[index];
    const children = replies.get(index) ?? [];
    const resolved = link?.parent === undefined && link?.resolved === true;
    if (!resolved && !children.length) return [thread];
    const comments = [thread.comments[0]!, ...children.map(reply => reply.comments[0]!)];
    const updatedAt = comments.reduce((latest, message) => message.createdAt > latest ? message.createdAt : latest, thread.createdAt);
    return [Object.freeze({ ...thread, comments: Object.freeze(comments), resolved, updatedAt })];
  }));
}

export function nativeCommentText(message: CommentMessage, schema: Schema, reportProjection: () => void): string {
  if (typeof message.content === 'string') return message.content;
  reportProjection();
  try { return TextExporter.export(schema.nodeFromJSON(message.content)); }
  catch { return '[Unsupported rich comment]'; }
}
