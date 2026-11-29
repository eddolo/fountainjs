import { reviewDate } from '../comments/native-review';
import type { Mark, Node, Schema } from '../core/schema';
import { normalizeTrackedChangeList, TRACKED_CHANGE_MARK, TRACKED_NODE_ATTRIBUTE, trackParagraphBoundary, validateTrackedDocument, type TrackedChangeBase, type TrackedChangeRecord, type TrackedChangesUser } from '../tracked-changes/model';
import { nativeParagraphRevision, nativeRevisionDateMissing, nativeRevisionIsDeletion, nativeTextRevision, renderNativeRevisionRuns, sameParagraphPresentation } from '../tracked-changes/native-text';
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

export interface WordTextRevision { readonly mark: Mark; readonly record: TrackedChangeRecord; readonly deleted: boolean }
export interface WordFormattingRevision { readonly record: TrackedChangeRecord; readonly xml: (previous: string) => string }
interface WordReviewRow { readonly element: XMLElement; readonly revision?: TrackedChangeRecord }

/** Only text runs and independently anchored comments can participate in a
 * single decision. Preflight the entire range before importing deleted text. */
function isTextRevision(element: XMLElement, deleted: boolean, singleRun = false, allowLineBreak = false): boolean {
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
        if (allowLineBreak && (name === 'br' || name === 'cr') && !part.children.length
          && (wordAttr(part, 'type') ?? 'textWrapping') === 'textWrapping' && (wordAttr(part, 'clear') ?? 'none') === 'none') {
          hasText = true;
          return true;
        }
        return name === 'rPr' || name === 'commentReference';
      });
      default: return false;
    }
  }
  return (singleRun ? supported(element) : children(element).every(supported)) && hasText;
}

const formatChanges = new Set(['pPrChange', 'sectPrChange', 'tblPrChange', 'tblGridChange', 'trPrChange', 'tcPrChange',
  'cellIns', 'cellDel', 'cellMerge', 'numberingChange']);

const paragraphMarkChanges = ['ins', 'del', 'moveFrom', 'moveTo'];

function hasWordStructuralRevisions(element: XMLElement, covered: WeakSet<XMLElement>, parent = '', grandparent = ''): boolean {
  const kind = word(element);
  return formatChanges.has(kind) || parent === 'rPr' && paragraphMarkChanges.includes(kind) && !covered.has(element)
    || kind === 'rPrChange' && grandparent !== 'r'
    || children(element).some(child => hasWordStructuralRevisions(child, covered, kind, parent));
}

function paragraphMarkRevisions(element: XMLElement): XMLElement[] {
  return children(element).filter(property => word(property) === 'pPr').flatMap(children)
    .filter(property => word(property) === 'rPr').flatMap(children)
    .filter(property => paragraphMarkChanges.includes(word(property)));
}

function sourceRowProperties(row: XMLElement): XMLElement[] {
  return children(row).filter(child => word(child) === 'trPr').flatMap(children);
}

/** Dropping a row must leave a nonempty table and a complete common grid. A
 * vertical merge couples decisions across rows and needs a different model. */
function independentWordRows(rows: readonly XMLElement[]): boolean {
  const widths = rows.map(row => {
    if (sourceRowProperties(row).some(property => ['gridBefore', 'gridAfter'].includes(word(property)) && wordAttr(property, 'val') !== '0')) return 0;
    let width = 0;
    for (const cell of children(row).filter(child => word(child) === 'tc')) {
      const properties = children(cell).filter(child => word(child) === 'tcPr').flatMap(children);
      if (properties.some(property => ['vMerge', 'hMerge', 'cellIns', 'cellDel', 'cellMerge'].includes(word(property)))) return 0;
      const span = properties.find(property => word(property) === 'gridSpan');
      const columns = span ? Number(wordAttr(span, 'val')) : 1;
      if (!Number.isSafeInteger(columns) || columns < 1) return 0;
      width += columns;
    }
    return width;
  });
  return !!widths[0] && widths.every(width => width === widths[0]);
}

function independentModelRows(table: Node): boolean {
  if (!table.content.some(row => !(row.attrs[TRACKED_NODE_ATTRIBUTE] as readonly unknown[] | undefined)?.length)) return false;
  const widths = table.content.map(row => row.content.every(cell => Number(cell.attrs.rowspan ?? 1) === 1)
    ? row.content.reduce((width, cell) => width + Number(cell.attrs.colspan ?? 1), 0) : 0);
  return !!widths[0] && widths.every(width => width === widths[0]);
}

function nativeFormattingValue(element: XMLElement): unknown[] {
  const attributes = Object.entries(element.attrs).filter(([name]) => name !== 'xmlns' && !name.startsWith('xmlns:'))
    .map(([name, value]) => [expandedXMLName(element, name, true), value]).sort(([a], [b]) => a!.localeCompare(b!));
  return [attributes, element.children.filter(child => typeof child !== 'string' || child.trim()).map(child =>
    typeof child === 'string' ? child : [expandedXMLName(child), nativeFormattingValue(child)])];
}

const directValue = /^(?:0|1|on|off|true|false)$/u;
const textHighlight = /^(?:black|blue|cyan|green|magenta|red|yellow|white|darkBlue|darkCyan|darkGreen|darkMagenta|darkRed|darkYellow|darkGray|lightGray|none)$/u;

function supportedFormattingProperty(element: XMLElement, schema: Schema): boolean {
  const name = word(element);
  const value = wordAttr(element, 'val');
  if (children(element).length) return false;
  const attrs = Object.keys(element.attrs).filter(name => name !== 'xmlns' && !name.startsWith('xmlns:')).map(name => expandedXMLName(element, name, true));
  if (name === 'rFonts') {
    const slots = ['ascii', 'hAnsi', 'eastAsia', 'cs'];
    const font = wordAttr(element, 'ascii');
    const eastAsia = wordAttr(element, 'eastAsia');
    return Boolean(schema.marks.font_family && font) && attrs.every(attr => slots.some(slot => attr === `${WORD}|${slot}`))
      && wordAttr(element, 'hAnsi') === font && wordAttr(element, 'cs') === font && (!eastAsia || eastAsia === font);
  }
  if (attrs.some(name => name !== `${WORD}|val`)) return false;
  switch (name) {
    case 'b': case 'i': case 'strike':
      return Boolean(schema.marks[name === 'b' ? 'strong' : name === 'i' ? 'em' : 'strike']) && (value === undefined || directValue.test(value));
    case 'u': return Boolean(schema.marks.underline) && (value === 'single' || value === 'none');
    case 'vertAlign': return Boolean(schema.marks.superscript && schema.marks.subscript) && /^(?:baseline|superscript|subscript)$/u.test(value ?? '');
    case 'color': return Boolean(schema.marks.text_color) && /^(?:auto|[\da-f]{6})$/iu.test(value ?? '');
    case 'highlight': return Boolean(schema.marks.highlight) && textHighlight.test(value ?? '');
    case 'sz': return Boolean(schema.marks.font_size) && /^\d{1,3}$/u.test(value ?? '') && Number(value) >= 2 && Number(value) <= 768;
    case 'spacing': return Boolean(schema.marks.letter_spacing) && /^-?\d{1,4}$/u.test(value ?? '') && Math.abs(Number(value)) <= 7680;
    default: return false;
  }
}

function supportsFormattingDelta(before: XMLElement, current: XMLElement, schema: Schema): boolean {
  const read = (properties: XMLElement) => {
    const entries = new Map<string, XMLElement>();
    for (const property of children(properties)) {
      if (word(property) === 'rPrChange') continue;
      const key = expandedXMLName(property);
      if (entries.has(key)) return;
      entries.set(key, property);
    }
    return entries;
  };
  const previous = read(before), after = read(current);
  if (!previous || !after || children(before).some(child => word(child) === 'rPrChange')) return false;
  for (const name of new Set([...previous.keys(), ...after.keys()])) {
    const left = previous.get(name), right = after.get(name);
    if (left && right && JSON.stringify(nativeFormattingValue(left)) === JSON.stringify(nativeFormattingValue(right))) continue;
    if (name === `${WORD}|szCs`) {
      const sameAsSize = (property: XMLElement | undefined, properties: ReadonlyMap<string, XMLElement>) => {
        const size = properties.get(`${WORD}|sz`);
        return !property || Boolean(size && wordAttr(size, 'val') === wordAttr(property, 'val'));
      };
      if (sameAsSize(left, previous) && sameAsSize(right, after)) continue;
    }
    if (left && !supportedFormattingProperty(left, schema) || right && !supportedFormattingProperty(right, schema)) return false;
  }
  return true;
}

export function readWordTextRevisions(schema: Schema, issues: DOCXIssue[]) {
  const authors = new Map<string, string>();
  const covered = new WeakSet<XMLElement>();
  let count = 0;
  const base = (element: XMLElement, path: readonly number[]): TrackedChangeBase | undefined => {
    const id = wordAttr(element, 'id');
    const name = (wordAttr(element, 'author') ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200);
    if (!name || !id || !/^-?\d{1,10}$/u.test(id)) return;
    if (++count > maxRevisions) throw new RangeError('DOCX exceeds the supported Word revision count.');
    const rawDate = wordAttr(element, 'date');
    const date = rawDate && reviewDate(rawDate.trim());
    if (rawDate && !date) issues.push({ code: 'docx-revision-date-unavailable', severity: 'warning', message: 'An invalid Word revision date was omitted. Its review text and author remain.', path, sourcePart: 'word/document.xml' });
    let userId = authors.get(name);
    if (!userId) authors.set(name, userId = `docx-revision-author-${authors.size + 1}`);
    const user: TrackedChangesUser = { id: userId, name, ...(!date ? { metadata: { nativeRevisionDateMissing: true } } : {}) };
    return { id: `docx-revision-${count}`, user, createdAt: date || unknownDate, updatedAt: date || unknownDate };
  };
  return {
    hasUnsupportedStructure(body: XMLElement) { return hasWordStructuralRevisions(body, covered); },
    boundary(previous: XMLElement, next: XMLElement, left: Node, right: Node, path: readonly number[]): readonly [Node, Node] | undefined {
      if (!schema.marks[TRACKED_CHANGE_MARK] || word(previous) !== 'p' || word(next) !== 'p' || left.type.name !== 'paragraph'
        || left.type !== right.type || right.attrs[TRACKED_NODE_ATTRIBUTE]) return;
      const [marker, extra] = paragraphMarkRevisions(previous);
      if (!marker || extra || !['ins', 'del'].includes(word(marker)) || children(marker).length
        || [previous, next].some(paragraph => children(paragraph).some(properties => word(properties) === 'pPr'
          && children(properties).some(property => ['sectPr', 'pPrChange', 'numPr'].includes(word(property)))))) return;
      const metadata = base(marker, path);
      if (!metadata) return;
      covered.add(marker);
      return trackParagraphBoundary(left, right, metadata, word(marker) === 'del');
    },
    rows(rows: readonly XMLElement[], path: readonly number[], sourcePart?: string): WordReviewRow[] {
      const markers = rows.map(row => sourceRowProperties(row).filter(property => word(property) === 'ins' || word(property) === 'del'));
      const canReview = !sourcePart && schema.marks[TRACKED_CHANGE_MARK] && markers.some(mark => mark.length)
        && markers.some(mark => !mark.length) && independentWordRows(rows);
      return rows.flatMap((element, index) => {
        const changes = markers[index]!;
        if (!changes.length) return [{ element }];
        const deleted = changes.some(change => word(change) === 'del');
        const rowPath = [...path, index];
        const metadata = canReview && changes.length === 1 ? base(changes[0]!, rowPath) : undefined;
        if (metadata) return [{ element, revision: { ...metadata, component: deleted ? 'nodeDeletion' : 'nodeInsertion' } }];
        issues.push({ code: 'docx-row-revision-projected', severity: 'warning', path: rowPath, sourcePart: sourcePart ?? 'word/document.xml',
          message: 'A row revision outside the editable review profile was projected to the current table. Its original review decision remains in the source file.' });
        return deleted ? [] : [{ element }];
      });
    },
    text(element: XMLElement, path: readonly number[]): WordTextRevision | undefined {
      const deleted = word(element) === 'del';
      if (!schema.marks[TRACKED_CHANGE_MARK] || !isTextRevision(element, deleted, false, Boolean(schema.nodes.hard_break))) return;
      const metadata = base(element, path);
      if (!metadata) return;
      const record: TrackedChangeRecord = { ...metadata, component: deleted ? 'delete' : 'insert' };
      return { mark: schema.mark(TRACKED_CHANGE_MARK, { changes: [record] }), record, deleted };
    },
    formatting(run: XMLElement, path: readonly number[], current: readonly Mark[], beforeMarks: (run: XMLElement) => readonly Mark[], blocked: boolean): Mark | undefined {
      const properties = children(run).filter(child => word(child) === 'rPr');
      const revisions = properties.flatMap(property => children(property).filter(child => word(child) === 'rPrChange'));
      if (!revisions.length) return;
      const changes = children(revisions[0]!);
      const previous = changes[0];
      if (!blocked && schema.marks[TRACKED_CHANGE_MARK] && properties.length === 1 && revisions.length === 1
        && changes.length === 1 && previous && word(previous) === 'rPr' && isTextRevision(run, false, true)
        && supportsFormattingDelta(previous, properties[0]!, schema)) {
        const earlier = beforeMarks({ ...run, children: [previous] });
        if (earlier.length !== current.length || !earlier.every((mark, index) => mark.eq(current[index]!))) {
          const metadata = base(revisions[0]!, path);
          if (metadata) return schema.mark(TRACKED_CHANGE_MARK, { changes: [{ ...metadata, component: 'markChange',
            markChange: { before: earlier.map(mark => mark.toJSON()), after: current.map(mark => mark.toJSON()) } }] });
        }
      }
      issues.push({ code: 'docx-format-revision-projected', severity: 'warning', path, message: 'A Word formatting revision outside the supported text-run profile was opened with its current formatting. The original retains the review decision.' });
    },
  };
}

export function writeWordRevisions(document: Node, issues: DOCXIssue[]) {
  validateTrackedDocument(document);
  const records = new Map<string, TrackedChangeRecord>();
  const rowRecords = new Map<string, TrackedChangeRecord>();
  const paragraphRecords = new Map<number, TrackedChangeRecord>();
  const tables = new WeakMap<Node, boolean>();
  const unsupported = (): never => { throw new Error('Review unsupported structural or overlapping suggestions before exporting to Word. Native review covers supported body text edits, paragraph boundaries and independent table rows.'); };
  document.descendants((node, path, parent) => {
    const inBody = !['page_header', 'page_footer', 'footnote_definition'].includes(document.content[path[0]!]?.type.name ?? '');
    const boundary = nativeParagraphRevision(node);
    if (boundary) {
      if (path.length !== 1) unsupported();
      if (boundary.component !== 'paragraphBoundaryEnd') {
        if (boundary.retainLeftParagraph && !sameParagraphPresentation(node, document.child(path[0]! + 1))) {
          throw new Error('Review a paragraph boundary with different paragraph styles or an attached page break before exporting to Word.');
        }
        paragraphRecords.set(path[0]!, boundary);
      }
      return;
    }
    const rowChanges = node.type.name === 'table_row' ? node.attrs[TRACKED_NODE_ATTRIBUTE] : undefined;
    if (rowChanges !== undefined) {
      const [record, extra] = normalizeTrackedChangeList(rowChanges);
      if (!record) return;
      if (extra || !inBody || parent?.type.name !== 'table' || (record.component !== 'nodeInsertion' && record.component !== 'nodeDeletion')) return unsupported();
      if (!tables.has(parent)) tables.set(parent, independentModelRows(parent));
      if (!tables.get(parent)) unsupported();
      rowRecords.set(path.join('.'), record);
      return;
    }
    const record = nativeTextRevision(node, unsupported, true);
    if (!record) return;
    if ((!node.text && node.type.name !== 'hard_break') || !parent || (parent.type.name !== 'paragraph' && parent.type.name !== 'heading') || !inBody) unsupported();
    records.set(path.join('.'), record);
  });
  if (!records.size && !rowRecords.size && !paragraphRecords.size) return;
  const emittedPaths = new Set<string>();
  const emittedRows = new Set<string>();
  const emittedParagraphs = new Set<number>();
  const emittedIds = new Set<string>();
  let next = 0;
  const warn = (code: string, message: string) => {
    if (!issues.some(issue => issue.code === code)) issues.push({ code, severity: 'warning', message });
  };
  const escaped = (value: string) => xmlEscape(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd'));
  const revisionAttrs = (record: TrackedChangeRecord) => {
    if (next >= maxRevisions) throw new RangeError('DOCX exceeds the supported Word revision count.');
    if (emittedIds.has(record.id) || record.component.startsWith('replacement')) warn('docx-revision-split', 'Word export stores replacement parts, grouped splits and joins, disjoint ranges and separate formatting runs as separate review decisions.');
    if (record.reason || record.commentThreadId) warn('docx-revision-details-omitted', 'Word revisions retain the author and date. Fountain rationale and discussion links remain in the Fountain draft.');
    emittedIds.add(record.id);
    const date = nativeRevisionDateMissing(record.user) ? undefined : reviewDate(record.createdAt);
    return ` w:id="${next++}" w:author="${escaped(record.user.name)}"${date ? ` w:date="${date}"` : ''}`;
  };
  return {
    paragraphMark(path: readonly number[]) {
      const index = path[0]!;
      const record = path.length === 1 ? paragraphRecords.get(index) : undefined;
      if (!record) return '';
      if (emittedParagraphs.has(index)) unsupported();
      emittedParagraphs.add(index);
      return `<w:${record.component === 'paragraphJoin' ? 'del' : 'ins'}${revisionAttrs(record)}/>`;
    },
    row(path: readonly number[]) {
      const key = path.join('.');
      const record = rowRecords.get(key);
      if (!record) return '';
      if (emittedRows.has(key)) unsupported();
      emittedRows.add(key);
      return `<w:${record.component === 'nodeDeletion' ? 'del' : 'ins'}${revisionAttrs(record)}/>`;
    },
    paragraph(node: Node, path: readonly number[], render: (inline: Node, index: number, deleted: boolean, formatting?: WordFormattingRevision) => string): string {
      const prefix = path.join('.');
      return renderNativeRevisionRuns(node.content, (_, index) => {
        const key = `${prefix}.${index}`;
        const record = records.get(key);
        if (record) {
          if (emittedPaths.has(key)) unsupported();
          emittedPaths.add(key);
        }
        return record;
      }, (inline, index, deleted, record) => render(inline, index, deleted, record?.component === 'markChange'
        ? { record, xml: previous => `<w:rPrChange${revisionAttrs(record)}>${previous || '<w:rPr/>'}</w:rPrChange>` } : undefined), (record, content) => {
        if (record.component === 'markChange') return content;
        const deleted = nativeRevisionIsDeletion(record);
        if (deleted && /<w:comment(?:RangeStart|RangeEnd|Reference)\b/u.test(content)) {
          throw new Error('Review the deletion before exporting a Word comment attached to deleted text.');
        }
        const tag = deleted ? 'del' : 'ins';
        return `<w:${tag}${revisionAttrs(record)}>${content}</w:${tag}>`;
      });
    },
    verify() {
      if (emittedPaths.size !== records.size || emittedRows.size !== rowRecords.size || emittedParagraphs.size !== paragraphRecords.size) unsupported();
    },
  };
}
