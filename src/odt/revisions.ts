import type { Mark, Node, Schema } from '../core/schema';
import { xmlEscape } from '../docx/opc';
import type { XMLElement } from '../docx/xml-types';
import { TRACKED_CHANGE_MARK, resolveTrackedSuggestion, trackParagraphBoundary, validateTrackedDocument, type TrackedChangeRecord } from '../tracked-changes/model';
import { nativeParagraphRevision, nativeReviewLineBreak, nativeRevisionDateMissing, nativeRevisionIsDeletion, nativeTextRevision, renderNativeRevisionRuns, sameParagraphPresentation } from '../tracked-changes/native-text';
import { attr, children, kind } from './package';
import { reviewCarrier } from './review-text';
import { reviewDate } from '../comments/native-review';

type Warn = (code: string, message: string) => void;
const markers = new Set(['text:change', 'text:change-start', 'text:change-end']);
const limit = 1000;
const textBlock = (node: XMLElement) => kind(node) === 'text:p' || kind(node) === 'text:h';
const inlineContainer = (type: string) => type === 'text:span' || type === 'text:a';
const textContainers = new Set(['text:section', 'text:list', 'text:list-item', 'table:table', 'table:table-header-rows',
  'table:table-rows', 'table:table-row-group', 'table:table-row', 'table:table-cell']);
const exportedContainers = new Set(['ordered_list', 'bullet_list', 'list_item', 'table', 'table_row', 'table_cell', 'table_header']);

function inlineOnly(node: XMLElement, allowLineBreak: boolean): boolean {
  return children(node).every(child => {
    const type = kind(child);
    return type === 'text:s' || type === 'text:tab' || allowLineBreak && type === 'text:line-break' && !child.children.length
      || inlineContainer(type) && inlineOnly(child, allowLineBreak);
  });
}

/** Resolve each Writer change before projecting any deleted text into the draft.
 * Recognize nonoverlapping inline edits and native paragraph boundaries. */
export function readRevisions(roots: readonly XMLElement[], body: XMLElement, schema: Schema, warn: Warn,
  ordinaryParagraph: (node: XMLElement) => boolean,
  compatibleParagraphs: (left: XMLElement, right: XMLElement) => boolean,
) {
  type Event = { node: XMLElement; type: string; owner?: XMLElement; index: number; barriers: number };
  type Revision = {
    from: Event; to?: Event; deleted?: XMLElement; boundary?: 'split' | 'join';
    splitParagraphs?: readonly XMLElement[]; deletedParagraphs?: readonly XMLElement[];
    mark: Mark; record: TrackedChangeRecord; index: number;
  };
  const references = new Map<string, Event[]>();
  let index = 0, barriers = 0, orphanMarker = false;
  const allowLineBreak = Boolean(schema.nodes.hard_break);
  function scan(node: XMLElement, eligible: boolean, owner?: XMLElement) {
    const type = kind(node);
    if (type === 'text:tracked-changes') return;
    if (markers.has(type)) {
      const id = attr(node, 'text', 'change-id');
      if (!id) { orphanMarker = true; return; }
      const event = { node, type, owner, index: index++, barriers };
      const prior = references.get(id);
      if (prior) prior.push(event);
      else references.set(id, [event]);
      return;
    }
    if (type === 'text:s' || type === 'text:tab' || allowLineBreak && type === 'text:line-break' && !node.children.length) return;
    if (owner) {
      if (!inlineContainer(type)) {
        barriers++;
        owner = undefined;
        eligible = false;
      }
    } else if (eligible && textBlock(node)) {
      owner = node;
    } else {
      const repeat = type === 'table:table-row' ? attr(node, 'table', 'number-rows-repeated')
        : type === 'table:table-cell' ? attr(node, 'table', 'number-columns-repeated') : undefined;
      // The importer expands repeated cells or rows. A single native marker
      // cannot identify an edit in any one of those projected occurrences.
      eligible = eligible && textContainers.has(type) && (repeat === undefined || repeat === '1');
    }
    for (const child of children(node)) scan(child, eligible, owner);
  }
  const blocks = children(body);
  const positions = new Map(blocks.map((node, index) => [node, index]));
  for (const child of blocks) scan(child, true);

  const definitions = new Map<string, XMLElement | null>();
  for (const registry of children(body, 'text:tracked-changes')) {
    for (const region of children(registry, 'text:changed-region')) {
      const xmlId = region.attrs['xml:id'];
      const textId = attr(region, 'text', 'id');
      const id = xmlId ?? textId;
      if (!id || (xmlId && textId && xmlId !== textId)) { orphanMarker = true; continue; }
      definitions.set(id, definitions.has(id) ? null : region);
      if (definitions.size > limit) throw new RangeError('ODT exceeds the supported Writer revision limit.');
    }
  }
  if (!schema.marks[TRACKED_CHANGE_MARK] && (definitions.size || references.size)) {
    warn('odt-revision-schema', 'This schema has no tracked-changes mark. The draft shows the current Writer text. Pending revisions remain in the original file.');
  }
  const carrier = schema.marks[TRACKED_CHANGE_MARK] && definitions.size ? reviewCarrier(roots, 1) : '';
  const candidates: Revision[] = [];
  const authors = new Map<string, string>();
  const value = (node: XMLElement | undefined) => node?.children.filter(child => typeof child === 'string').join('').trim() ?? '';
  for (const [id, region] of definitions) {
    const events = references.get(id) ?? [];
    references.delete(id);
    const change = region && children(region)[0];
    const type = change && kind(change);
    const [from, to] = events;
    const deleted = type === 'text:deletion' && change
      ? children(change).filter(child => kind(child) !== 'office:change-info') : [];
    const insertion = type === 'text:insertion' && events.length === 2 && from?.type === 'text:change-start' && to?.type === 'text:change-end'
      && from.owner === to.owner && from.barriers === to.barriers;
    const deletion = type === 'text:deletion' && events.length === 1 && from?.type === 'text:change' && from.owner
      && deleted.length === 1 && kind(deleted[0]!) === kind(from.owner) && inlineOnly(deleted[0]!, allowLineBreak);
    let boundary: Revision['boundary'];
    let splitParagraphs: Revision['splitParagraphs'];
    let deletedParagraphs: Revision['deletedParagraphs'];
    if (carrier && from?.owner && kind(from.owner) === 'text:p' && positions.has(from.owner) && ordinaryParagraph(from.owner)) {
      if (type === 'text:insertion' && events.length === 2 && from.type === 'text:change-start' && to?.type === 'text:change-end'
        && to.owner && from.barriers === to.barriers) {
        const start = positions.get(from.owner)!;
        const end = positions.get(to.owner) ?? -1;
        const startMarker = from.owner.children.indexOf(from.node);
        const endMarker = to.owner.children.indexOf(to.node);
        if (end > start && end - start <= limit && startMarker >= 0 && endMarker >= 0) {
          const span = blocks.slice(start, end + 1);
          const style = attr(from.owner, 'text', 'style-name');
          if (span.every((part, index) => {
            const content = index === 0 ? part.children.slice(startMarker + 1)
              : index === span.length - 1 ? part.children.slice(0, endMarker) : part.children;
            return kind(part) === 'text:p' && ordinaryParagraph(part) && attr(part, 'text', 'style-name') === style
              && inlineOnly({ ...part, children: content }, allowLineBreak);
          })) {
            boundary = 'split';
            splitParagraphs = span;
          }
        }
      }
      if (type === 'text:deletion' && events.length === 1 && from.type === 'text:change' && from.owner.children.includes(from.node)
        && deleted.length > 1 && deleted.length <= limit + 1 && deleted.every(part =>
          kind(part) === 'text:p' && ordinaryParagraph(part) && compatibleParagraphs(from.owner!, part) && inlineOnly(part, allowLineBreak))) {
        boundary = 'join';
        deletedParagraphs = deleted;
      }
    }
    const info = change && children(change, 'office:change-info')[0];
    const author = info ? value(children(info, 'dc:creator')[0]).replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200) : '';
    const date = info && reviewDate(value(children(info, 'dc:date')[0]));
    if (!carrier || !from?.owner || (!insertion && !deletion && !boundary) || !author || !date) { orphanMarker = true; continue; }
    const number = candidates.length;
    if (!authors.has(author)) authors.set(author, `odt-revision-author-${authors.size + 1}`);
    const reason = children(info!, 'text:p').map(value).join('\n').slice(0, 4000);
    const record: TrackedChangeRecord = { id: `odt-revision-${number + 1}`, component: insertion || boundary === 'split' ? 'insert' : 'delete',
      user: { id: authors.get(author)!, name: author }, createdAt: date, updatedAt: date, ...(reason ? { reason } : {}) };
    const mark = schema.mark(TRACKED_CHANGE_MARK, { changes: [record] });
    candidates.push({ from, to: insertion || boundary === 'split' ? to : undefined, deleted: deleted[0], boundary,
      splitParagraphs, deletedParagraphs, mark, record, index: number });
  }
  const ambiguous = new Set<Revision>();
  let furthest: Revision | undefined;
  for (const revision of [...candidates].sort((left, right) => left.from.index - right.from.index)) {
    if (furthest?.to && furthest.to.index > revision.from.index) { ambiguous.add(furthest); ambiguous.add(revision); }
    if (revision.to && (!furthest?.to || revision.to.index > furthest.to.index)) furthest = revision;
  }
  const projectedWarning = () => warn('odt-revision-projected', 'Some Writer changes could not be reopened for review. The draft shows their current text and the original retains the pending revisions.');
  if (orphanMarker || references.size || ambiguous.size) projectedWarning();
  const starts = new Map<XMLElement, Revision>();
  const ends = new Set<XMLElement>();
  const paragraphSegments = new Map<XMLElement, readonly XMLElement[]>();
  const paragraphMarkers = new Map<XMLElement, string>();
  const outgoingSplits = new Map<XMLElement, Revision>();
  const incomingSplits = new Map<XMLElement, Revision>();
  const joins = new Map<XMLElement, Map<XMLElement, Revision>>();
  const deletedParts = new Map<XMLElement, { revision: Revision; paragraph: XMLElement }>();
  const expectedBoundaries = new Map<number, number>();
  for (const revision of candidates) {
    if (ambiguous.has(revision)) continue;
    if (revision.boundary) {
      const owner = revision.from.owner!;
      if (revision.splitParagraphs) {
        starts.set(revision.from.node, revision);
        ends.add(revision.to!.node);
        for (let i = 1; i < revision.splitParagraphs.length; i++) {
          outgoingSplits.set(revision.splitParagraphs[i - 1]!, revision);
          incomingSplits.set(revision.splitParagraphs[i]!, revision);
        }
      } else {
        let points = joins.get(owner);
        if (!points) joins.set(owner, points = new Map());
        points.set(revision.from.node, revision);
      }
      expectedBoundaries.set(revision.index, (revision.splitParagraphs ?? revision.deletedParagraphs)!.length - 1);
      continue;
    }
    starts.set(revision.from.node, revision);
    if (revision.to) ends.add(revision.to.node);
  }
  const marker = (revision: Revision | undefined, side: 'L' | 'R') => revision ? `${carrier}P${revision.index}${side}${carrier}` : '';
  const deletedMarker = (revision: Revision, paragraph: XMLElement): XMLElement[] => {
    if (!paragraph.children.length) return [];
    const token = { ...revision.from.node };
    deletedParts.set(token, { revision, paragraph });
    return [token];
  };
  for (const paragraph of blocks) {
    const incoming = incomingSplits.get(paragraph);
    const outgoing = outgoingSplits.get(paragraph);
    const points = joins.get(paragraph);
    if (!points) {
      if (incoming || outgoing) paragraphMarkers.set(paragraph, marker(incoming, 'R') + marker(outgoing, 'L'));
      continue;
    }
    const segments: XMLElement[] = [];
    let from = 0;
    let previous = incoming;
    let prefix: XMLElement[] = [];
    for (const [index, child] of paragraph.children.entries()) {
      const boundary = typeof child === 'string' ? undefined : points.get(child);
      if (!boundary) continue;
      const deleted = boundary.deletedParagraphs!;
      const segment = { ...paragraph, children: [...prefix, ...paragraph.children.slice(from, index), ...deletedMarker(boundary, deleted[0]!)] };
      segments.push(segment);
      paragraphMarkers.set(segment, marker(previous, 'R') + marker(boundary, 'L'));
      for (const interior of deleted.slice(1, -1)) {
        const segment = { ...paragraph, children: deletedMarker(boundary, interior) };
        segments.push(segment);
        paragraphMarkers.set(segment, marker(boundary, 'R') + marker(boundary, 'L'));
      }
      prefix = deletedMarker(boundary, deleted.at(-1)!);
      previous = boundary;
      from = index + 1;
    }
    const last = { ...paragraph, children: [...prefix, ...paragraph.children.slice(from)] };
    segments.push(last);
    paragraphMarkers.set(last, marker(previous, 'R') + marker(outgoing, 'L'));
    paragraphSegments.set(paragraph, segments);
  }
  let active: Revision | undefined;
  return {
    paragraphs: (node: XMLElement): readonly XMLElement[] => paragraphSegments.get(node) ?? [node],
    paragraphMarker: (node: XMLElement): string => paragraphMarkers.get(node) ?? '',
    isMarker: (type: string) => markers.has(type),
    fragment(value: string): string {
      return active && value ? `${carrier}${active.index}${carrier}${value}${carrier}` : value;
    },
    lineBreak(): string {
      // An empty marked region carries a manual break through the HTML parser.
      return active && allowLineBreak ? `${carrier}${active.index}${carrier}${carrier}` : '<br>';
    },
    project(node: XMLElement, renderDeleted: (paragraph: XMLElement, ownStyle: boolean) => string): string {
      if (ends.has(node)) { active = undefined; return ''; }
      const part = deletedParts.get(node);
      const revision = part?.revision ?? starts.get(node);
      if (!revision) return '';
      const previous = active;
      active = revision;
      const deleted = part?.paragraph ?? revision.deleted;
      if (!deleted) return '';
      try { return renderDeleted(deleted, Boolean(part)); }
      finally { active = previous; }
    },
    finish(document: Node): Node {
      if (!starts.size && !paragraphMarkers.size) return document;
      const pattern = new RegExp(`${carrier}(?:(\\d+)${carrier}([^${carrier}]*)|P(\\d+)([LR]))${carrier}`, 'gu');
      const emitted = new Set<number>();
      const boundaries = new Map<Node, { L?: number; R?: number }>();
      function rewrite(node: Node): Node[] {
        if (!node.isText) {
          const rewritten = node.content.flatMap(rewrite);
          if (rewritten.length === node.content.length && rewritten.every((child, i) => child === node.content[i])) return [node];
          const content: Node[] = [];
          for (const child of rewritten) {
            const previous = content.at(-1);
            // A text:s or text:tab can produce a separate projected leaf in
            // the middle of a styled edit. Keep the contiguous marked run.
            if (child.isText && previous?.isText && child.marks.some(mark => mark.type.name === TRACKED_CHANGE_MARK)
              && child.marks.length === previous.marks.length && child.marks.every((mark, i) => mark.eq(previous.marks[i]!))) {
              content[content.length - 1] = previous.withText((previous.text ?? '') + (child.text ?? ''));
            } else content.push(child);
          }
          const rewrittenNode = node.copy(content);
          const marker = node.content[0]?.isText && boundaries.get(node.content[0]);
          if (marker && node.type.name === 'paragraph') boundaries.set(rewrittenNode, marker);
          return [rewrittenNode];
        }
        const raw = node.text ?? '';
        if (!raw.includes(carrier)) return [node];
        const output: Node[] = [];
        let offset = 0;
        for (const match of raw.matchAll(pattern)) {
          if (match.index > offset) output.push(node.withText(raw.slice(offset, match.index)));
          if (match[3]) {
            const sides = boundaries.get(node) ?? {};
            sides[match[4] === 'L' ? 'L' : 'R'] = Number(match[3]);
            boundaries.set(node, sides);
          } else {
            const id = Number(match[1]);
            const revision = candidates[id]!;
            output.push(match[2]
              ? node.withText(match[2]).withMarks([...node.marks, revision.mark])
              : nativeReviewLineBreak(schema.node('hard_break'), revision.record));
            emitted.add(id);
          }
          offset = match.index + match[0].length;
        }
        if (offset < raw.length) output.push(node.withText(raw.slice(offset)));
        if (output.some(child => child.text?.includes(carrier))) throw new Error('ODT could not isolate a Writer revision in the editable text projection.');
        return output;
      }
      let result = rewrite(document)[0]!;
      if ([...starts.values()].some(revision => !revision.splitParagraphs && !emitted.has(revision.index))) {
        warn('odt-revision-empty', 'A Writer revision contained no editable text and remains in the original file.');
      }
      if (paragraphMarkers.size) {
        const content = [...result.content];
        const matched = new Map<number, number[]>();
        for (const [index, original] of result.content.entries()) {
          const edge = boundaries.get(original)?.L;
          const left = content[index]!;
          const right = content[index + 1];
          const nextOriginal = result.content[index + 1];
          if (edge === undefined || !right || !nextOriginal || boundaries.get(nextOriginal)?.R !== edge
            || left.type.name !== 'paragraph' || right.type !== left.type || !sameParagraphPresentation(left, right)) continue;
          const indexes = matched.get(edge);
          if (indexes) indexes.push(index);
          else matched.set(edge, [index]);
        }
        const projected: string[] = [];
        for (const [edge, count] of expectedBoundaries) {
          const indexes = matched.get(edge);
          const revision = candidates[edge]!;
          if (indexes?.length !== count || indexes.some((index, offset) => index !== indexes[0]! + offset)) {
            if (revision.deletedParagraphs && emitted.has(edge)) {
              throw new Error('The receiving schema could not safely map a tracked Writer paragraph deletion.');
            }
            projectedWarning();
            if (revision.splitParagraphs && emitted.has(edge)) projected.push(revision.record.id);
            continue;
          }
          for (const index of indexes) {
            [content[index], content[index + 1]] = trackParagraphBoundary(content[index]!, content[index + 1]!,
              revision.record, revision.boundary === 'join');
          }
        }
        result = result.copy(content);
        for (const id of projected) result = resolveTrackedSuggestion(result, id, 'accept');
      }
      return result;
    },
  };
}

/** Write open text edits to separate native regions, keeping run formatting.
 * Unsupported suggestions must be reviewed before export to avoid exposing deleted text. */
export function writeRevisions(document: Node, warn: Warn) {
  validateTrackedDocument(document);
  const found = new Map<Node, TrackedChangeRecord>();
  const boundaries = new Map<Node, TrackedChangeRecord>();
  let expected = 0;
  const unsupported = (): never => { throw new Error('Review pending formatting, structural, nested or overlapping suggestions before exporting to Writer. Fountain JSON retains them.'); };
  document.descendants((node, path) => {
    const boundary = nativeParagraphRevision(node);
    if (boundary) {
      if (path.length !== 1) unsupported();
      if (boundary.component !== 'paragraphBoundaryEnd') {
        const next = document.child(path[0]! + 1);
        if (!sameParagraphPresentation(node, next)) throw new Error('Review a paragraph boundary with different paragraph styles or an attached page break before exporting to Writer.');
        if (nativeRevisionDateMissing(boundary.user)) throw new Error('Writer requires a revision date. Review the undated suggestion before exporting to ODT.');
        boundaries.set(node, boundary);
      }
      return;
    }
    const record = nativeTextRevision(node, unsupported);
    if (!record) return;
    let block = document;
    for (const index of path.slice(0, -2)) {
      block = block.child(index);
      if (!exportedContainers.has(block.type.name)) unsupported();
    }
    const paragraph = path.length > 1 ? block.child(path[path.length - 2]!) : undefined;
    if (paragraph?.type.name !== 'paragraph' && paragraph?.type.name !== 'heading') unsupported();
    if (nativeRevisionDateMissing(record.user)) throw new Error('Writer requires a revision date. Review the undated suggestion before exporting to ODT.');
    found.set(node, record);
    expected++;
  });
  const definitions: string[] = [];
  const emitted = new Set<string>();
  const emittedBoundaries = new Set<Node>();
  let written = 0;
  const escape = (value: string) => xmlEscape(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd'));
  const define = (record: TrackedChangeRecord, deleted?: string) => {
    if (definitions.length >= limit) throw new RangeError('ODT exceeds the supported Writer revision limit.');
    const id = `FountainRevision${definitions.length + 1}`;
    const tag = deleted === undefined ? 'insertion' : 'deletion';
    const reason = record.reason ? record.reason.split(/\r\n?|\n/u).map(line => `<text:p>${escape(line)}</text:p>`).join('') : '';
    definitions.push(`<text:changed-region xml:id="${id}" text:id="${id}"><text:${tag}><office:change-info><dc:creator>${escape(record.user.name)}</dc:creator><dc:date>${escape(record.createdAt)}</dc:date>${reason}</office:change-info>${deleted ?? ''}</text:${tag}></text:changed-region>`);
    if (emitted.has(record.id) || record.component.startsWith('replacement')) warn('odt-revision-split', 'Writer stores replacement parts and disjoint review content as separate decisions to preserve intervening edits.');
    if (record.commentThreadId) warn('odt-revision-discussion-link-omitted', 'A suggestion’s link to a comment is retained only in Fountain JSON.');
    emitted.add(record.id);
    return id;
  };
  function paragraphRuns(inlines: readonly Node[], render: (inline: Node) => string, wrapDeleted: (content: string) => string): string {
    if (!expected) return inlines.map(render).join('');
    return renderNativeRevisionRuns(inlines, inline => {
      const record = found.get(inline);
      if (record) written++;
      return record;
    }, render, (record, content) => {
      const deletion = nativeRevisionIsDeletion(record);
      if (deletion && /<office:annotation(?:-end)?[\s/]/u.test(content)) {
        throw new Error('Review the deletion before exporting a Writer comment attached to deleted text.');
      }
      const id = define(record, deletion ? wrapDeleted(content) : undefined);
      return deletion ? `<text:change text:change-id="${id}"/>` : `<text:change-start text:change-id="${id}"/>${content}<text:change-end text:change-id="${id}"/>`;
    });
  }
  return {
    paragraph(node: Node, render: (inline: Node) => string, wrapDeleted: (content: string) => string): string {
      return paragraphRuns(node.content, render, wrapDeleted);
    },
    boundary(nodes: readonly Node[], index: number, pageBreak: boolean, render: (inline: Node) => string, wrap: (content: string, node: Node) => string) {
      let left = nodes[index]!;
      let record = boundaries.get(left);
      if (!record) return;
      if (pageBreak) throw new Error('Review a paragraph boundary immediately after a page break before exporting to Writer.');
      const rendered = new Map<Node, string>();
      const inlineXML = (node: Node) => {
        const prior = rendered.get(node);
        if (prior !== undefined) return prior;
        const value = render(node);
        rendered.set(node, value);
        return value;
      };
      const reviewedXML = (nodes: readonly Node[]) => nodes.map(node => {
        if (found.has(node)) written++;
        return inlineXML(node);
      }).join('');
      function reviewSpan(id: string, first: number, last: number, used: number) {
        const opening = nodes[first]!.content;
        const closing = nodes[last]!.content;
        const belongs = (node: Node) => found.get(node)?.id === id;
        const canEnclose = (node: Node) => belongs(node)
          ? !/<office:annotation(?:-end)?[\s/]/u.test(inlineXML(node))
          : !found.has(node) && node.isText && !node.text && inlineXML(node) === '';
        let start = opening.length;
        let end = 0;
        while (start > used && canEnclose(opening[start - 1]!)) start--;
        while (end < closing.length && canEnclose(closing[end]!)) end++;
        if (opening.slice(used, start).some(belongs) || closing.slice(end).some(belongs)
          || !nodes.slice(first + 1, last).every(node => node.content.every(canEnclose))) return;
        return { start, end };
      }
      let xml = '';
      let line = '';
      let used = 0;
      let separateThrough = index;
      for (; record; record = boundaries.get(left)) {
        let end = index + 1;
        let span: ReturnType<typeof reviewSpan>;
        if (index >= separateThrough) {
          let groupEnd = end;
          while (nodes[groupEnd] && boundaries.get(nodes[groupEnd]!)?.id === record.id) groupEnd++;
          if (!nodes[groupEnd]) return unsupported();
          // Independent edits cannot be included in a native deletion or
          // insertion region. Preserve them by emitting separate decisions.
          span = reviewSpan(record.id, index, groupEnd, used);
          if (span) end = groupEnd;
          else separateThrough = groupEnd;
        }
        const right = nodes[end];
        if (!right) return unsupported();
        for (const node of nodes.slice(index, end)) {
          if (emittedBoundaries.has(node)) return unsupported();
          emittedBoundaries.add(node);
        }
        line += paragraphRuns(left.content.slice(used, span?.start), inlineXML, content => wrap(content, left));
        const opening = span ? reviewedXML(left.content.slice(span.start)) : '';
        const interior = nodes.slice(index + 1, end).map(node => wrap(reviewedXML(node.content), node)).join('');
        used = span?.end ?? 0;
        const closing = reviewedXML(right.content.slice(0, used));
        if (record.component === 'paragraphJoin') {
          const id = define(record, wrap(opening, left) + interior + wrap(closing, right));
          line += `<text:change text:change-id="${id}"/>`;
        } else {
          const id = define(record);
          xml += wrap(`${line}<text:change-start text:change-id="${id}"/>${opening}`, left);
          xml += interior;
          line = `${closing}<text:change-end text:change-id="${id}"/>`;
        }
        index = end;
        left = right;
      }
      return { xml: xml + wrap(line + paragraphRuns(left.content.slice(used), inlineXML, content => wrap(content, left)), left), through: index };
    },
    registry() {
      if (written !== expected || emittedBoundaries.size !== boundaries.size) throw new Error('A Writer revision has no unique place in the exported story. Review it before exporting to ODT.');
      return definitions.length ? `<text:tracked-changes text:track-changes="false">${definitions.join('')}</text:tracked-changes>` : '';
    },
  };
}
