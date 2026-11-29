import { reviewDate } from '../comments/native-review';
import type { Mark, Node, Schema } from '../core/schema';
import { TRACKED_CHANGE_MARK, type TrackedChangeRecord, type TrackedChangesUser } from '../tracked-changes/model';
import { nativeRevisionDateMissing, nativeRevisionIsDeletion, nativeTextRevision, renderNativeRevisionRuns } from '../tracked-changes/native-text';
import type { DOCXIssue } from './index';
import { xmlEscape } from './opc';
import { expandedXMLName, qualifiedWordAttribute as wordAttr } from './xml-names';
import type { XMLElement } from './xml-types';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const maxRevisions = 1000;
const unknownDate = '1970-01-01T00:00:00.000Z';
const children = (element: XMLElement) => element.children.filter((child): child is XMLElement => typeof child !== 'string');
const word = (element: XMLElement) => {
  const expanded = expandedXMLName(element);
  return expanded.startsWith(`${WORD}|`) ? expanded.slice(WORD.length + 1) : '';
};

export interface WordTextRevision { readonly mark: Mark; readonly deleted: boolean }

/** Only text runs and independently anchored comments can participate in a
 * single decision. Preflight the entire range before importing deleted text. */
function isTextRevision(element: XMLElement, deleted: boolean): boolean {
  let hasText = false;
  const textTag = deleted ? 'delText' : 't';
  function supported(node: XMLElement): boolean {
    switch (word(node)) {
      case 'hyperlink': return children(node).every(supported);
      case 'bookmarkStart': case 'bookmarkEnd': case 'commentRangeStart': case 'commentRangeEnd': return true;
      case 'r': return children(node).every(part => {
        const name = word(part);
        if (name === textTag && part.children.every(value => typeof value === 'string')) {
          hasText ||= part.children.some(Boolean);
          return true;
        }
        if (name === 'tab' || name === 'softHyphen' || name === 'noBreakHyphen') { hasText = true; return true; }
        return name === 'rPr' || name === 'commentReference';
      });
      default: return false;
    }
  }
  return children(element).every(supported) && hasText;
}

const formatChanges = new Set(['pPrChange', 'rPrChange', 'sectPrChange', 'tblPrChange', 'tblGridChange', 'trPrChange', 'tcPrChange',
  'cellIns', 'cellDel', 'cellMerge', 'numberingChange']);

export function hasWordStructuralRevisions(element: XMLElement, parent = ''): boolean {
  const kind = word(element);
  return formatChanges.has(kind) || (kind === 'ins' || kind === 'del') && (parent === 'rPr' || parent === 'trPr')
    || children(element).some(child => hasWordStructuralRevisions(child, kind));
}

export function readWordTextRevisions(schema: Schema, issues: DOCXIssue[]) {
  if (!schema.marks[TRACKED_CHANGE_MARK]) return;
  const authors = new Map<string, string>();
  let count = 0;
  return (element: XMLElement, path: readonly number[]): WordTextRevision | undefined => {
    const deleted = word(element) === 'del';
    const id = wordAttr(element, 'id');
    const name = (wordAttr(element, 'author') ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200);
    if (!name || !id || !/^-?\d{1,10}$/u.test(id) || !isTextRevision(element, deleted)) return;
    if (++count > maxRevisions) throw new RangeError('DOCX exceeds the supported Word revision count.');
    const rawDate = wordAttr(element, 'date');
    const date = rawDate && reviewDate(rawDate.trim());
    if (rawDate && !date) issues.push({ code: 'docx-revision-date-unavailable', severity: 'warning', message: 'An invalid Word revision date was omitted. Its review text and author remain.', path, sourcePart: 'word/document.xml' });
    let userId = authors.get(name);
    if (!userId) authors.set(name, userId = `docx-revision-author-${authors.size + 1}`);
    const user: TrackedChangesUser = { id: userId, name, ...(!date ? { metadata: { nativeRevisionDateMissing: true } } : {}) };
    const record: TrackedChangeRecord = { id: `docx-revision-${count}`, component: deleted ? 'delete' : 'insert',
      user, createdAt: date || unknownDate, updatedAt: date || unknownDate };
    return { mark: schema.mark(TRACKED_CHANGE_MARK, { changes: [record] }), deleted };
  };
}

export function writeWordRevisions(document: Node, issues: DOCXIssue[]) {
  if (!document.type.schema.marks[TRACKED_CHANGE_MARK]) return;
  const records = new Map<string, TrackedChangeRecord>();
  const unsupported = (): never => { throw new Error('Review pending formatting, structural or overlapping suggestions before exporting to Word. Only text edits in body paragraphs and headings can remain pending.'); };
  document.descendants((node, path, parent) => {
    const record = nativeTextRevision(node, unsupported);
    if (!record) return;
    if (!node.text || !parent || (parent.type.name !== 'paragraph' && parent.type.name !== 'heading')
      || ['page_header', 'page_footer', 'footnote_definition'].includes(document.content[path[0]!]?.type.name ?? '')) unsupported();
    records.set(path.join('.'), record);
  });
  if (!records.size) return;
  const emittedPaths = new Set<string>();
  const emittedIds = new Set<string>();
  let next = 0;
  const warn = (code: string, message: string) => {
    if (!issues.some(issue => issue.code === code)) issues.push({ code, severity: 'warning', message });
  };
  const escaped = (value: string) => xmlEscape(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd'));
  return {
    paragraph(node: Node, path: readonly number[], render: (inline: Node, index: number, deleted: boolean) => string): string {
      const prefix = path.join('.');
      return renderNativeRevisionRuns(node.content, (_, index) => {
        const key = `${prefix}.${index}`;
        const record = records.get(key);
        if (record) {
          if (emittedPaths.has(key)) unsupported();
          emittedPaths.add(key);
        }
        return record;
      }, render, (record, content) => {
        if (next >= maxRevisions) throw new RangeError('DOCX exceeds the supported Word revision count.');
        const deleted = nativeRevisionIsDeletion(record);
        if (deleted && /<w:comment(?:RangeStart|RangeEnd|Reference)\b/u.test(content)) {
          throw new Error('Review the deletion before exporting a Word comment attached to deleted text.');
        }
        if (emittedIds.has(record.id) || record.component.startsWith('replacement')) warn('docx-revision-split', 'Word export stores replacement parts and disjoint ranges as separate review decisions.');
        if (record.reason || record.commentThreadId) warn('docx-revision-details-omitted', 'Word text revisions retain the author and date. Fountain rationale and discussion links remain in the Fountain draft.');
        emittedIds.add(record.id);
        const date = nativeRevisionDateMissing(record.user) ? undefined : reviewDate(record.createdAt);
        const tag = deleted ? 'del' : 'ins';
        return `<w:${tag} w:id="${next++}" w:author="${escaped(record.user.name)}"${date ? ` w:date="${date}"` : ''}>${content}</w:${tag}>`;
      });
    },
    verify() {
      if (emittedPaths.size !== records.size) unsupported();
    },
  };
}
