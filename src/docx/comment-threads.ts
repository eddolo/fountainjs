import type { CommentThread } from '../comments';
import type { DOCXIssue } from './index';
import { expandedXMLName, qualifiedAttribute } from './xml-names';
import type { XMLElement } from './xml-types';

export const WORD_COMMENT_THREADS_REL = 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended';
export const WORD_COMMENT_THREADS_NS = 'http://schemas.microsoft.com/office/word/2012/wordml';
export const WORD_COMMENT_PARA_NS = 'http://schemas.microsoft.com/office/word/2010/wordml';

export function wordCommentParaId(value: string | undefined) {
  return value && /^[\da-f]{8}$/iu.test(value) && !/^0{8}$/u.test(value) ? value.toUpperCase() : undefined;
}

type ThreadEntry = { readonly parent?: string; readonly resolved: boolean };
type ExtraPart = { readonly xml: XMLElement; readonly part: string };
const elements = (node: XMLElement) => node.children.filter((child): child is XMLElement => typeof child !== 'string');

/** Word's extra part points to the last paragraph of a comment, not its
 * numerical comment ID. Keep ambiguous entries visible as separate comments. */
export function readWordCommentThreads(source: ExtraPart, paragraphs: readonly (string | undefined)[], counts: ReadonlyMap<string, number>, issues: DOCXIssue[]) {
  const containers = elements(source.xml);
  const extras = new Map<string, ThreadEntry | null>();
  const warn = () => {
    if (!issues.some(issue => issue.code === 'docx-comment-thread-unbound' && issue.sourcePart === source.part)) {
      issues.push({ code: 'docx-comment-thread-unbound', severity: 'warning', sourcePart: source.part,
        message: 'Some Word reply links or resolution state could not be bound to unique comments. The affected comment bodies remain separate.' });
    }
  };
  if (containers.length !== 1 || expandedXMLName(containers[0]!) !== `${WORD_COMMENT_THREADS_NS}|commentsEx`) { warn(); return; }
  const owners = new Map<string, number>();
  for (const [index, id] of paragraphs.entries()) {
    if (id && counts.get(id) === 1) owners.set(id, index);
  }
  for (const node of elements(containers[0]!)) {
    if (expandedXMLName(node) !== `${WORD_COMMENT_THREADS_NS}|commentEx`) { warn(); continue; }
    let id: string | undefined, parentId: string | undefined, done: string | undefined;
    try {
      id = wordCommentParaId(qualifiedAttribute(node, 'paraId', WORD_COMMENT_THREADS_NS));
      parentId = qualifiedAttribute(node, 'paraIdParent', WORD_COMMENT_THREADS_NS);
      done = qualifiedAttribute(node, 'done', WORD_COMMENT_THREADS_NS);
    } catch { warn(); return; }
    if (!id || !owners.has(id)) { warn(); continue; }
    const parent = wordCommentParaId(parentId);
    if (extras.has(id) || (parentId !== undefined && (!parent || parent === id)) || (done !== undefined && !/^(?:0|1|false|true|off|on)$/u.test(done))) {
      extras.set(id, null);
      warn();
    } else extras.set(id, { parent, resolved: done === '1' || done === 'true' || done === 'on' });
  }
  return (threads: readonly CommentThread[], anchored: ReadonlySet<number>): readonly CommentThread[] => {
    const replies = new Map<number, CommentThread[]>();
    const attached = new Set<number>();
    for (const [index, id] of paragraphs.entries()) {
      const link = id && extras.get(id);
      if (!link || !link.parent) continue;
      const parent = owners.get(link.parent);
      const extra = extras.get(link.parent);
      if (parent === undefined || extra === null || extra?.parent) { warn(); continue; }
      const reply = threads[index]!.anchor;
      const root = threads[parent]!.anchor;
      const coincident = reply.status === 'attached' && root.status === 'attached' && reply.to === root.to
        && (reply.from === root.from || reply.from === root.to);
      // A legacy point marker at the root's end keeps replies visible in
      // older readers. A different body range must stay independent.
      if (anchored.has(index) && !coincident) { warn(); continue; }
      let children = replies.get(parent);
      if (!children) replies.set(parent, children = []);
      children.push(threads[index]!);
      attached.add(index);
    }
    return Object.freeze(threads.flatMap((thread, index) => {
      if (attached.has(index)) return [];
      const id = paragraphs[index];
      const extra = id && extras.get(id);
      const children = replies.get(index) ?? [];
      const resolved = Boolean(extra && !extra.parent && extra.resolved);
      if (!resolved && !children.length) return [thread];
      const comments = [thread.comments[0]!, ...children.map(reply => reply.comments[0]!)];
      const updatedAt = comments.reduce((latest, message) => message.createdAt > latest ? message.createdAt : latest, thread.createdAt);
      return [Object.freeze({ ...thread, comments: Object.freeze(comments), resolved, updatedAt })];
    }));
  };
}
