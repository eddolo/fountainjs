import type { CommentThread } from '../comments';
import { mergeNativeReviewThreads } from '../comments/native-review';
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
  const links = paragraphs.map(id => {
    const extra = id ? extras.get(id) : undefined;
    if (!extra?.parent) return extra && { resolved: extra.resolved };
    const parent = owners.get(extra.parent);
    if (parent === undefined) { warn(); return null; }
    return { parent, resolved: extra.resolved };
  });
  return (threads: readonly CommentThread[], anchored: ReadonlySet<number>) =>
    mergeNativeReviewThreads(threads, links, index => anchored.has(index), warn);
}
