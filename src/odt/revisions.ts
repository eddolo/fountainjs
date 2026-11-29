import type { Mark, Node, Schema } from '../core/schema';
import { xmlEscape } from '../docx/opc';
import type { XMLElement } from '../docx/xml-types';
import { TRACKED_CHANGE_MARK, TRACKED_NODE_ATTRIBUTE, type TrackedChangeRecord } from '../tracked-changes/model';
import { attr, children, kind } from './package';
import { reviewCarrier } from './review-text';
import { reviewDate } from '../comments/native-review';

type Warn = (code: string, message: string) => void;
const markers = new Set(['text:change', 'text:change-start', 'text:change-end']);
const limit = 1000;
const textBlock = (node: XMLElement) => kind(node) === 'text:p' || kind(node) === 'text:h';
const inlineContainer = (type: string) => type === 'text:span' || type === 'text:a';

function inlineOnly(node: XMLElement): boolean {
  return children(node).every(child => {
    const type = kind(child);
    return type === 'text:s' || type === 'text:tab' || inlineContainer(type) && inlineOnly(child);
  });
}

/** Resolve each Writer change before projecting any deleted text into the draft.
 * Only singly bound, nonoverlapping edits inside a main-story text block are reviewable. */
export function readRevisions(roots: readonly XMLElement[], body: XMLElement, schema: Schema, warn: Warn) {
  type Event = { node: XMLElement; type: string; owner?: XMLElement; index: number; barriers: number };
  type Revision = { from: Event; to?: Event; deleted?: XMLElement; mark: Mark; index: number };
  const references = new Map<string, Event[]>();
  let index = 0, barriers = 0, orphanMarker = false;
  function scan(node: XMLElement, owner?: XMLElement) {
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
    if (type === 'text:s' || type === 'text:tab') return;
    if (owner && node !== owner && !inlineContainer(type)) {
      barriers++;
      owner = undefined;
    }
    for (const child of children(node)) scan(child, owner);
  }
  for (const child of children(body)) scan(child, textBlock(child) ? child : undefined);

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
      && deleted.length === 1 && kind(deleted[0]!) === kind(from.owner) && inlineOnly(deleted[0]!);
    const info = change && children(change, 'office:change-info')[0];
    const author = info ? value(children(info, 'dc:creator')[0]).replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 200) : '';
    const date = info && reviewDate(value(children(info, 'dc:date')[0]));
    if (!carrier || !from?.owner || (!insertion && !deletion) || !author || !date) { orphanMarker = true; continue; }
    const number = candidates.length;
    if (!authors.has(author)) authors.set(author, `odt-revision-author-${authors.size + 1}`);
    const reason = children(info!, 'text:p').map(value).join('\n').slice(0, 4000);
    const record: TrackedChangeRecord = { id: `odt-revision-${number + 1}`, component: insertion ? 'insert' : 'delete',
      user: { id: authors.get(author)!, name: author }, createdAt: date, updatedAt: date, ...(reason ? { reason } : {}) };
    const mark = schema.mark(TRACKED_CHANGE_MARK, { changes: [record] });
    candidates.push({ from, to: insertion ? to : undefined, deleted: deleted[0], mark, index: number });
  }
  const ambiguous = new Set<Revision>();
  let furthest: Revision | undefined;
  for (const revision of [...candidates].sort((left, right) => left.from.index - right.from.index)) {
    if (furthest?.to && furthest.to.index > revision.from.index) { ambiguous.add(furthest); ambiguous.add(revision); }
    if (revision.to && (!furthest?.to || revision.to.index > furthest.to.index)) furthest = revision;
  }
  if (orphanMarker || references.size || ambiguous.size) {
    warn('odt-revision-projected', 'Some Writer changes could not be reopened for review. The draft shows their current text and the original retains the pending revisions.');
  }
  const starts = new Map<XMLElement, Revision>();
  const ends = new Set<XMLElement>();
  for (const revision of candidates) {
    if (ambiguous.has(revision)) continue;
    starts.set(revision.from.node, revision);
    if (revision.to) ends.add(revision.to.node);
  }
  let active: Revision | undefined;
  return {
    isMarker: (type: string) => markers.has(type),
    fragment(value: string): string {
      return active && value ? `${carrier}${active.index}${carrier}${value}${carrier}` : value;
    },
    project(node: XMLElement, renderDeleted: (paragraph: XMLElement) => string): string {
      if (ends.has(node)) { active = undefined; return ''; }
      const revision = starts.get(node);
      if (!revision) return '';
      active = revision;
      if (!revision.deleted) return '';
      const rendered = renderDeleted(revision.deleted);
      active = undefined;
      return rendered;
    },
    finish(document: Node): Node {
      if (!starts.size) return document;
      const pattern = new RegExp(`${carrier}(\\d+)${carrier}([^${carrier}]*)${carrier}`, 'gu');
      const emitted = new Set<number>();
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
          return [node.copy(content)];
        }
        const raw = node.text ?? '';
        if (!raw.includes(carrier)) return [node];
        const output: Node[] = [];
        let offset = 0;
        for (const match of raw.matchAll(pattern)) {
          if (match.index > offset) output.push(node.withText(raw.slice(offset, match.index)));
          const id = Number(match[1]);
          if (match[2]) { output.push(node.withText(match[2]).withMarks([...node.marks, candidates[id]!.mark])); emitted.add(id); }
          offset = match.index + match[0].length;
        }
        if (offset < raw.length) output.push(node.withText(raw.slice(offset)));
        if (output.some(child => child.text?.includes(carrier))) throw new Error('ODT could not isolate a Writer revision in the editable text projection.');
        return output;
      }
      const result = rewrite(document)[0]!;
      if (emitted.size !== starts.size) warn('odt-revision-empty', 'A Writer revision contained no editable text and remains in the original file.');
      return result;
    },
  };
}

/** Write open text edits to separate native regions, keeping run formatting.
 * Unsupported suggestions must be reviewed before export to avoid exposing deleted text. */
export function writeRevisions(document: Node, body: readonly Node[], warn: Warn) {
  const permitted = new Set(body.filter(node => node.type.name === 'paragraph' || node.type.name === 'heading'));
  const found = new Map<Node, TrackedChangeRecord>();
  document.descendants((node, path, parent) => {
    const mark = node.marks.find(mark => mark.type.name === TRACKED_CHANGE_MARK);
    const changes = (mark?.attrs.changes ?? []) as readonly TrackedChangeRecord[];
    if ((node.attrs[TRACKED_NODE_ATTRIBUTE] as readonly unknown[] | undefined)?.length || changes.length > 1
      || changes.length && (!node.isText || path.length !== 2 || !parent || !permitted.has(parent)
        || !['insert', 'delete', 'replacementInsertion', 'replacementDeletion'].includes(changes[0]!.component))) {
      throw new Error('Review pending formatting, structural, nested or overlapping suggestions before exporting to Writer. Fountain JSON retains them.');
    }
    if (changes[0]) found.set(node, changes[0]);
  });
  const definitions: string[] = [];
  const emitted = new Set<string>();
  const escape = (value: string) => xmlEscape(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '\ufffd'));
  return {
    paragraph(node: Node, render: (inline: Node) => string, wrapDeleted: (content: string) => string): string {
      let result = '';
      let active: TrackedChangeRecord | undefined;
      let content = '';
      const flush = () => {
        if (!active) { result += content; return; }
        if (definitions.length >= limit) throw new RangeError('ODT exceeds the supported Writer revision limit.');
        const id = `FountainRevision${definitions.length + 1}`;
        const deletion = active.component === 'delete' || active.component === 'replacementDeletion';
        if (deletion && /<office:annotation(?:-end)?[\s/]/u.test(content)) {
          throw new Error('Review the deletion before exporting a Writer comment attached to deleted text.');
        }
        const tag = deletion ? 'deletion' : 'insertion';
        const reason = active.reason ? active.reason.split(/\r\n?|\n/u).map(line => `<text:p>${escape(line)}</text:p>`).join('') : '';
        definitions.push(`<text:changed-region xml:id="${id}" text:id="${id}"><text:${tag}><office:change-info><dc:creator>${escape(active.user.name)}</dc:creator><dc:date>${escape(active.createdAt)}</dc:date>${reason}</office:change-info>${deletion ? wrapDeleted(content) : ''}</text:${tag}></text:changed-region>`);
        result += deletion ? `<text:change text:change-id="${id}"/>` : `<text:change-start text:change-id="${id}"/>${content}<text:change-end text:change-id="${id}"/>`;
        if (emitted.has(active.id) || active.component.startsWith('replacement')) warn('odt-revision-split', 'Writer stores replacement parts and disjoint edited ranges as separate review decisions.');
        if (active.commentThreadId) warn('odt-revision-discussion-link-omitted', 'A suggestion’s link to a comment is retained only in Fountain JSON.');
        emitted.add(active.id);
      };
      for (const inline of node.content) {
        const record = found.get(inline);
        if (record?.id !== active?.id || record?.component !== active?.component) {
          flush();
          content = '';
          active = record;
        }
        content += render(inline);
      }
      flush();
      return result;
    },
    registry() {
      return definitions.length ? `<text:tracked-changes text:track-changes="false">${definitions.join('')}</text:tracked-changes>` : '';
    },
  };
}
