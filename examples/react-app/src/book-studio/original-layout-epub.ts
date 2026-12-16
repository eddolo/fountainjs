import { maxExpandedEPUBBytes } from './epub-limits';
import { mathAttribute, readMathML, writeMathML } from '../../../../src/mathml/presentation';
import { renderChartPicture } from './epub-charts';
import { decodeBase64 } from '../../../../src/core/base64';
import { epubStyleSources, epubStylesheetLimit, visitEPUBStyles } from '../../../../src/epub/styles';
import { indentDeclarations, readerMarginMarker, refreshIndents } from './epub-margins';
import { decodeXML } from 'entities/decode';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { parse, parseFragment, type DefaultTreeAdapterTypes as HTML } from 'parse5';
import { HTMLExporter, isImageSize, isParagraphLayout, isSafeURL, type MarkJSON, type NodeJSON, type ParagraphLayout } from 'fountainjs-editor';
import { scanInvisibleCharacters } from 'fountainjs-editor/integrity';
import type { EPUBBookDetail } from './epub-package-metadata';
import { epubPreviewAddress } from './epub-preview-document';
import { bookContents, validateBookXML, linkedContents, openingBookmarks } from './book-contents';
import { wordingChanges } from './recover-words';
import { illustratedTitleMarker, readEPUB } from './import-manuscript';
import { hasVisibleText, validContributors, additionalAuthors, PublicationSectionError, PublicationFieldError, invalidXMLText, inReadingOrder, isBookCover, isBookIllustration, isSectionDirection, isSectionLanguage, maxEPUBBytes, newBook, originalEPUBBytes, schema, type Book } from './project';

const mime = 'application/epub+zip';
const ignored = new Set(['script', 'style', 'template', 'svg', 'math', 'select', 'textarea', 'title']);
const collapse = (text: string) => text.replace(/[\t\n\f\r ]+/gu, ' ');

const inlineFormatTags = { strong: 'strong', em: 'em', underline: 'u', strike: 's', subscript: 'sub', superscript: 'sup' } as const;
type InlineFormat = keyof typeof inlineFormatTags;
type SourceFormat = InlineFormat | 'link';
const inlineFormats = [...Object.keys(inlineFormatTags) as InlineFormat[], 'link'] as const;
const sourceInlineFormats = new Map<string, InlineFormat>((Object.keys(inlineFormatTags) as InlineFormat[])
  .map(type => [inlineFormatTags[type], type]));
sourceInlineFormats.set('b', 'strong');
sourceInlineFormats.set('i', 'em');
interface ExternalLink { href: string; title: string; target: '_blank' | '_self' }
interface LinkUpdate { previous: ExternalLink; next: ExternalLink }
interface SourceRange {
  lookup: string;
  from: number;
  to: number;
  paragraph?: ParagraphLocation;
  paragraphOffset?: number;
  runOffset?: number;
  requireSingleSpan?: boolean;
  inFootnote?: boolean;
}
type SourcePiece = string | readonly [from: number, to: number];
interface InlineFormatChange { add: (InlineFormat | ExternalLink)[]; remove: SourceFormat[]; link?: LinkUpdate }
interface StyledRun { format: InlineFormatChange; pieces: readonly SourcePiece[] }
type TextChange = { insert: string } | { format: InlineFormatChange };
interface StyledTextChange { runs: readonly StyledRun[] }
type StyledRangeEdit = SourceRange & StyledTextChange & { replaced: readonly [number, number] };
type RangeEdit = StyledRangeEdit | (SourceRange & TextChange);
type LocalTextEdit = Pick<SourceRange, 'from' | 'to'> & (TextChange | StyledTextChange);
interface TextFragment { text: string; format?: InlineFormatChange }
interface TextPatch { from: number; to: number; fragments: TextFragment[] }
interface LocatedTextPatch extends TextPatch { path: string; node: HTML.TextNode }
type SourceLinkPatch = Omit<Patch, 'insert'> & { link: ExternalLink };
interface TextMatch { priority: number; count: number; patches?: LocatedTextPatch[] | SourceLinkPatch }
interface SourceTextSpan { node: HTML.TextNode; from: number; to: number }
interface ParagraphAddition { previous?: string; next?: string; markup: string; figure?: NodeJSON }
interface BlankRemoval { previous?: string; next?: string; count: number; remove: readonly number[] }
interface ParagraphRemoval { previous?: string; next?: string; keys: readonly string[] }
const pageBreakMarkup = '<hr data-fountain-page-break="true" aria-hidden="true" style="display:block;border:0;height:0;margin:0;page-break-after:always;break-after:page"/>';
interface ParagraphSplit {
  text: string;
  at: readonly number[];
  pageBreaks: readonly number[];
  rewrite?: readonly [string, string];
}
type ParagraphBoundary = { previous?: string; next?: string } & (
  ({ split: string } & ParagraphSplit) | { join: readonly string[] }
);
interface ParagraphLocation {
  key: string;
  previous?: string;
  next?: string;
  text?: string;
}
interface ParagraphStyleEdit extends ParagraphLocation {
  tag?: string;
  style: string;
  layout?: ParagraphLayout;
  explicitLeft?: boolean;
  direction?: string;
}
interface Patch { path: string; from: number; to: number; insert: string }
type BlockGroup = NodeJSON | NodeJSON[] | undefined;

function same(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length
    && left.every((value, index) => same(value, right[index]));
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function canonical(node: NodeJSON, sourceLinks: readonly ExternalLink[] = []): NodeJSON {
  if (sourceLinks.length && node.type === 'text' && node.marks?.length) {
    const index = node.marks.findIndex(mark => mark.type === 'link');
    // An anchor outside the original tags can enclose one label even when
    // the toolbar stored the link after the label's typography marks.
    if (index > 0 && sourceLinks.some(link => same(link, externalLink(node.marks![index])))) {
      node = { ...node, marks: [node.marks[index], ...node.marks.slice(0, index), ...node.marks.slice(index + 1)] };
    }
  }
  const { content, ...rest } = node;
  if (!content?.length) return rest;
  const children: NodeJSON[] = [];
  for (const raw of content) {
    const child = canonical(raw, sourceLinks), previous = children.at(-1);
    if (child.type === 'text' && previous?.type === 'text' && same(child.marks, previous.marks)
      && same(child.attrs, previous.attrs)) {
      children[children.length - 1] = { ...previous, text: previous.text! + child.text! };
    } else children.push(child);
  }
  return { ...rest, content: children };
}

function textBoundary(node?: NodeJSON) {
  return node?.type === 'text' || node?.type === 'html_anchor' || node?.type === 'inline_direction';
}

function withoutEmptyCaret(node: NodeJSON): NodeJSON {
  const children = node.content;
  if (!children) return node;
  let changed: NodeJSON[] | undefined;
  for (const [i, child] of children.entries()) {
    const skip = child.type === 'text' && child.text === '' && !child.marks && !child.attrs
      && textBoundary(children[i - 1]) && textBoundary(children[i + 1]);
    const next = skip ? undefined : withoutEmptyCaret(child);
    if (child !== next) changed ??= children.slice(0, i);
    if (next) changed?.push(next);
  }
  return changed ? canonical({ ...node, content: changed }) : node;
}

function snapshot(book: Book, sourceLinks?: readonly ExternalLink[]) {
  const { id: _id, originalEPUB: _source, sections: _sections, printSize: _printSize, customPaper: _customPaper,
    pageNumbering: _pageNumbering, runningHeaders: _runningHeaders, printScope: _printScope, omitPrintContents: _omitPrintContents,
    hideEbookPageNumbers: _hideEbookPageNumbers, pageProgression, contentsHeading,
    importReports: _importReports, chapterLinks: _chapterLinks, coverImage, title, author, additionalAuthors: _authors, epubContributors: _credits, publishers, rights, description, language, ...settings } = book;
  return {
    settings, contentsHeading: contentsHeading?.trim() || 'Contents', pageProgression: pageProgression ?? 'default', coverImage, authors: additionalAuthors(book),
    publishers: (publishers ?? []).map(value => value.trim()).filter(Boolean),
    rights: (rights ?? []).map(value => value.trim()).filter(Boolean), details: { title, creator: author, description, language },
    sections: inReadingOrder(book).map(({ id: _sectionId, importedTitle: _importedTitle, importedSectionIndex: _index, leadsIntoHeading: _lead, body, ...props }) => {
      // Hidden labels are draft settings saved only in the project file.
      // Compare the public contents, leaving the manuscript itself intact.
      if (props.omitFromContents) delete props.contentsLabel;
      // Earlier projects projected a heading in rebuilt books without recording
      // any choice. Their original XHTML should still export unchanged.
      if (!props.titlePage && !props.titleFromHeading) props.omitTitle ??= true;
      return { ...props, body: canonical(body, sourceLinks) };
    }),
  };
}

function range(before: string, from: number, to: number, runOffset: number): SourceRange {
  const lead = /^[\t\n\f\r ]*/u.exec(before)![0].length;
  const core = before.slice(lead).replace(/[\t\n\f\r ]+$/u, '');
  if (!core) throw Error('A text change needs a readable match in the original XHTML.');
  return from >= lead && to <= lead + core.length
    ? { lookup: core, from: from - lead, to: to - lead, runOffset: runOffset + lead }
    : { lookup: before, from, to, runOffset };
}

function textChange(before: string, after: string) {
  const a = Array.from(before), b = Array.from(after);
  let prefix = 0, suffix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  while (suffix < Math.min(a.length, b.length) - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const from = a.slice(0, prefix).join('').length;
  const tail = a.slice(a.length - suffix).join('').length;
  return { from, to: before.length - tail, updatedTo: after.length - tail };
}

function escapeText(text: string) {
  if (invalidXMLText.test(text)) {
    throw Error('A text edit cannot be written to the original XHTML.');
  }
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const escapeAttribute = (value: string) => escapeText(value).replaceAll('"', '&quot;');

function externalLinkURL(value: unknown): value is string {
  return typeof value === 'string' && value === value.trim() && !value.includes('\\')
    && /^(?:https?:\/\/|mailto:)/iu.test(value) && isSafeURL(value);
}

function externalLink(mark?: MarkJSON): ExternalLink | undefined {
  if (mark?.type !== 'link' || !mark.attrs) return;
  const { href, title = '', target = '_blank', ...rest } = mark.attrs;
  if (externalLinkURL(href) && typeof title === 'string' && (target === '_blank' || target === '_self')
    && !Object.keys(rest).length) return { href, title, target };
}

function editableFormat(mark: MarkJSON) {
  if (mark.attrs === undefined && Object.hasOwn(inlineFormatTags, mark.type)) return mark.type as InlineFormat;
  return externalLink(mark);
}

function replaceText(before: string, after: string, offset: number): RangeEdit {
  const { from, to, updatedTo } = textChange(before, after);
  const insert = escapeText(after.slice(from, updatedTo));
  if (before && whiteText.test(before)) {
    // Publisher indentation can become a separate unstyled run. Only patch
    // it at its exact position in a fully matched paragraph. Keep adjacent
    // spaces in separate text nodes so reimport does not collapse them.
    const separate = (from > 0 && /^ /u.test(insert)) || (to < before.length && / $/u.test(insert));
    return { lookup: before, paragraphOffset: offset, from, to, insert: separate ? `<span>${insert}</span>` : insert };
  }
  return { ...range(before, from, to, offset), insert };
}

function inlineFormatChange(before: NodeJSON, after: NodeJSON): InlineFormatChange | undefined {
  if (!same(before.attrs, after.attrs)) return;
  let previous = before.marks ?? [];
  const current = after.marks ?? [];
  const change: InlineFormatChange = { add: [], remove: [] };
  const oldLink = previous.find(mark => mark.type === 'link'), newLink = current.find(mark => mark.type === 'link');
  if (oldLink && newLink && !same(oldLink, newLink)) {
    const oldDestination = externalLink(oldLink), newDestination = externalLink(newLink);
    if (!oldDestination || !newDestination) return;
    change.link = { previous: oldDestination, next: newDestination };
    previous = previous.map(mark => mark === oldLink ? newLink : mark);
  }
  let cursor = 0;
  for (let index = 0; index < current.length; index++) {
    const mark = current[index];
    const next = previous.findIndex((candidate, position) => position >= cursor && same(candidate, mark));
    if (next < 0) {
      for (const added of current.slice(index)) {
        const format = editableFormat(added);
        if (!format) return;
        change.add.push(format);
      }
      break;
    }
    for (; cursor < next; cursor++) {
      const removed = previous[cursor];
      const format = editableFormat(removed);
      if (!format) return;
      change.remove.push(typeof format === 'string' ? format : 'link');
    }
    cursor++;
  }
  for (const removed of previous.slice(cursor)) {
    const format = editableFormat(removed);
    if (!format) return;
    change.remove.push(typeof format === 'string' ? format : 'link');
  }
  if (change.link && (change.remove.includes('link') || change.add.some(format => typeof format !== 'string'))) return;
  return change;
}

function wrapInlineFormats(text: string, formats: InlineFormatChange['add'], targetAllowed: boolean) {
  return formats.reduceRight((inner, type) => {
    if (typeof type === 'string') {
      const tag = inlineFormatTags[type];
      return inlineTag(tag) + inner + inlineTag(tag, true);
    }
    const href = escapeAttribute(type.href);
    const title = type.title ? ` title="${escapeAttribute(type.title)}"` : '';
    const target = linkTargetAttribute(type.target, targetAllowed);
    return `<a href="${href}"${title}${target}>${inner}</a>`;
  }, text);
}

function linkTargetAttribute(target: ExternalLink['target'], allowed: boolean) {
  if (!allowed) {
    if (target === '_self') throw Error('This EPUB package does not support changing the link opening mode.');
    return '';
  }
  return target === '_blank' ? ' target="_blank" rel="noopener noreferrer"' : ' target="_self"';
}

function inlineTag(tag: typeof inlineFormatTags[InlineFormat], closing = false) {
  // CSS on a span works in both EPUB 2 XHTML and EPUB 3, including where
  // the original document's XHTML profile does not allow u or s.
  if (tag === 'u' || tag === 's') {
    return closing ? '</span>' : `<span style="text-decoration:${tag === 'u' ? 'underline' : 'line-through'}">`;
  }
  return closing ? `</${tag}>` : `<${tag}>`;
}

function childGroups(children: readonly NodeJSON[]) {
  const groups: (NodeJSON | NodeJSON[])[] = [];
  for (const node of children) {
    if (node.type !== 'text') groups.push(node);
    else {
      const previous = groups.at(-1);
      if (Array.isArray(previous)) previous.push(node);
      else groups.push([node]);
    }
  }
  return groups;
}

const maxSearchCandidates = 64;
function addEdit(edits: RangeEdit[], edit: RangeEdit) {
  if (edits.length >= maxSearchCandidates) throw Error('Too many changes in one text run. Use Export EPUB instead.');
  edits.push(edit);
}

const runText = (runs: readonly NodeJSON[]) => runs.map(node => node.text).join('');

function addedLinkOnly({ add, remove, link }: InlineFormatChange): ExternalLink | undefined {
  const [addition] = add;
  if (!link && !remove.length && add.length === 1 && typeof addition !== 'string') return addition;
}

function compareInlineFormats(before: NodeJSON[], after: NodeJSON[], offset: number, edits: RangeEdit[], joinLinks = false): boolean {
  const groupOffset = offset;
  let linked: { index: number; from: number; to: number; link: ExternalLink } | undefined;
  let oldIndex = 0, newIndex = 0, from = 0, newFrom = 0;
  while (oldIndex < before.length && newIndex < after.length) {
    const oldRun = before[oldIndex], newRun = after[newIndex];
    const length = Math.min(oldRun.text!.length - from, newRun.text!.length - newFrom);
    if (length > 0) {
      const format = inlineFormatChange(oldRun, newRun);
      if (!format) return false;
      if (format.add.length || format.remove.length || format.link) {
        const link = joinLinks ? addedLinkOnly(format) : undefined;
        const start = offset + from, end = start + length;
        if (link && linked?.to === start && same(link, linked.link)) {
          linked.to = end;
          edits[linked.index] = { lookup: runText(before), paragraphOffset: groupOffset,
            from: linked.from - groupOffset, to: end - groupOffset, format };
        } else {
          const lookup = oldRun.text!;
          const location = whiteText.test(lookup)
            ? { lookup, from, to: from + length, paragraphOffset: offset }
            : range(lookup, from, from + length, offset);
          linked = link ? { index: edits.length, from: start, to: end, link } : undefined;
          addEdit(edits, { ...location, format });
        }
      }
    }
    from += length;
    newFrom += length;
    if (from === oldRun.text!.length) {
      offset += from;
      oldIndex++;
      from = 0;
    }
    if (newFrom === newRun.text!.length) { newIndex++; newFrom = 0; }
  }
  return true;
}

function compareEditedRun(before: NodeJSON, after: NodeJSON[], offset: number, edits: RangeEdit[]) {
  const original = before.text!, updated = runText(after);
  if (original === updated) return compareInlineFormats([before], after, offset, edits);
  const { from, to, updatedTo } = textChange(original, updated);
  const shift = to - updatedTo;
  const runs: StyledRun[] = [];
  let start = 0;
  for (const node of after) {
    const format = inlineFormatChange(before, node);
    if (!format) return false;
    const end = start + node.text!.length;
    const pieces: SourcePiece[] = [];
    if (start < from) pieces.push([start, Math.min(end, from)]);
    const insertStart = Math.max(start, from), insertEnd = Math.min(end, updatedTo);
    if (insertStart < insertEnd) pieces.push(escapeText(updated.slice(insertStart, insertEnd)));
    if (end > updatedTo) pieces.push([Math.max(start, updatedTo) + shift, end + shift]);
    runs.push({ format, pieces });
    start = end;
  }
  // Preserve the original spelling of unchanged entities even inside the new markup.
  addEdit(edits, { ...range(original, 0, original.length, offset), runs, replaced: [from, to] });
  return true;
}

// A cleanup can touch several publisher spans inside one merged model run.
// Keep each changed character at its original offset so all intervening XML
// (including entity spellings, comments and differently styled text) survives.
function cleanupEdits(before: string, after: string, offset: number): RangeEdit[] | undefined {
  const removed = before.length - after.length;
  if (removed < 0 || removed > maxSearchCandidates) return;
  const positions: number[] = [];
  const spaces = new Set<number>();
  let next = 0, lastConverted = -1, ambiguous = false;
  for (let i = 0; i < before.length; i++) {
    if (before[i] === after[next]) { next++; continue; }
    if (positions.length === maxSearchCandidates) return;
    if (before[i] === '\u00a0' && after[next] === ' ') {
      spaces.add(i);
      lastConverted = next++;
    } else if (removed) {
      const [finding] = scanInvisibleCharacters(before[i], { spaces: false, tabs: false, lineEndings: false });
      if (!finding || finding.kind === 'unpaired-surrogate') return;
      // The same deleted character could have supplied the last match.
      // Don't choose between two differently styled source locations.
      if (before[i] === after[next - 1] || (before[i] === '\u00a0' && next && lastConverted === next - 1)) ambiguous = true;
    } else return;
    positions.push(i);
  }
  if (next !== after.length || (!ambiguous && positions.length < 2)) return;
  const location = range(before, positions[0], positions.at(-1)! + 1, offset);
  const lead = location.runOffset! - offset;
  return positions.map(index => ({
    ...location, from: index - lead, to: index - lead + 1,
    insert: spaces.has(index) ? ' ' : '', requireSingleSpan: ambiguous,
  }));
}

function compareRuns(before: NodeJSON[], after: NodeJSON[], groupOffset: number, edits: RangeEdit[], joinLinks: boolean): boolean {
  const original = runText(before), updated = runText(after);
  if (original === updated) return compareInlineFormats(before, after, groupOffset, edits, joinLinks);
  // Double-clicking the final word can include a separate indentation
  // run after a styled span. Remove it only at an exact paragraph offset.
  const last = before.at(-1);
  const trimEnd = before.length === after.length + 1 && !!last?.text && whiteText.test(last.text) && joinLinks;
  const paired = trimEnd ? before.slice(0, -1) : before;
  if (paired.length === after.length && paired.every((node, index) => {
    const { text: _before, ...oldProps } = node;
    const { text: _after, ...newProps } = after[index];
    return same(oldProps, newProps);
  })) {
    let offset = groupOffset;
    paired.forEach((node, index) => {
      const updated = after[index].text!;
      if (node.text !== updated) {
        const cleanup = cleanupEdits(node.text!, updated, offset);
        if (cleanup) cleanup.forEach(change => addEdit(edits, change));
        else addEdit(edits, replaceText(node.text!, updated, offset));
      }
      offset += node.text!.length;
    });
    if (trimEnd) addEdit(edits, replaceText(last.text!, '', offset));
    return true;
  }

  // Preserve the original style boundaries when the change belongs to one
  // source run. At a shared boundary, prefer keeping the existing formatting.
  const { from, to } = textChange(original, updated);
  let start = 0;
  const candidates = before.flatMap((node, index) => {
    const end = start + node.text!.length;
    const contains = from >= start && to <= end;
    start = end;
    return contains ? [{ index, marks: node.marks?.length ?? 0 }] : [];
  });
  candidates.sort((left, right) => right.marks - left.marks);
  return candidates.some(({ index: changedIndex }) => {
    const trial: RangeEdit[] = [];
    let index = 0, offset = 0, originalOffset = groupOffset;
    const matched = before.every((node, oldIndex) => {
      let remaining = node.text!.length + (oldIndex === changedIndex ? updated.length - original.length : 0);
      const segments: NodeJSON[] = [];
      while (remaining > 0 && index < after.length) {
        const current = after[index], text = current.text!;
        const count = Math.min(remaining, text.length - offset);
        if (count) segments.push({ ...current, text: text.slice(offset, offset + count) });
        offset += count;
        remaining -= count;
        if (offset === text.length) { index++; offset = 0; }
      }
      const matches = remaining === 0 && compareEditedRun(node, segments, originalOffset, trial);
      originalOffset += node.text!.length;
      return matches;
    });
    if (!matched) return false;
    trial.forEach(edit => addEdit(edits, edit));
    return true;
  });
}

function collect(
  before: NodeJSON, after: NodeJSON, edits: RangeEdit[], styles: ParagraphStyleEdit[],
  removals: ParagraphRemoval[], boundaries: ParagraphBoundary[], previous?: BlockGroup, next?: BlockGroup,
  paragraphStart = 0,
): boolean {
  const quote = before.type === 'blockquote' && after.type === 'blockquote';
  const planned = quote ? planParagraphBoundaries(before, after, boundaries, edits) : before;
  const original = before.type === after.type && (before.type === 'doc' || quote)
    ? planParagraphRemovals(planned, after, removals) : planned;
  const { content: oldChildren = [], ...oldProps } = original;
  const { content: newChildren = [], ...newProps } = after;
  if (!same(oldProps, newProps)) {
    const change = paragraphStyle(before, after, { previous: blockGroupKey(previous), next: blockGroupKey(next) });
    if (!change) return false;
    styles.push(change);
  }
  const oldGroups = childGroups(oldChildren), newGroups = childGroups(newChildren);
  const passage = modelParagraph(before, true);
  const firstEdit = edits.length;
  let textOffset = paragraphStart;
  const matched = oldGroups.length === newGroups.length && oldGroups.every((group, index) => {
    const updated = newGroups[index];
    if (Array.isArray(group)) {
      const start = textOffset;
      textOffset += runText(group).length;
      const changes: RangeEdit[] = [];
      if (!Array.isArray(updated) || !compareRuns(group, updated, start, changes, Boolean(passage))) return false;
      edits.push(...changes);
      return true;
    }
    const wrapper = group.type === 'inline_direction' || group.type === 'html_anchor';
    const start = wrapper ? textOffset : 0;
    if (group.type === 'hard_break') textOffset++;
    if (wrapper) textOffset += inlineText(group, true)?.length ?? 0;
    return !Array.isArray(updated) && collect(group, updated, edits, styles, removals, boundaries,
      oldGroups[index - 1], oldGroups[index + 1], start);
  });
  if (matched && before.type === 'footnote_definition') {
    for (const edit of edits.slice(firstEdit)) edit.inFootnote = true;
  }
  if (matched && passage && edits.length > firstEdit) {
    const paragraph = { ...passage, previous: textNeighborKey(previous), next: textNeighborKey(next) };
    for (const edit of edits.slice(firstEdit)) {
      edit.paragraph = paragraph;
      // Identical marked runs have the same lookup text. Only use their
      // offsets when the source paragraph reproduces the full model text.
      if (edit.runOffset !== undefined && passage.text.indexOf(edit.lookup) !== passage.text.lastIndexOf(edit.lookup)) {
        edit.paragraphOffset = edit.runOffset;
      }
    }
  }
  return matched;
}

const paragraphTag = /^(?:p|h[1-6])$/u;
const whiteText = /^[\t\n\f\r ]*$/u;
const paragraphContainer = /^(?:body|div|main|article|section|aside)$/u;

function paragraphKey(tag: string, text: string) {
  const visible = collapse(text).replace(/^ | $/gu, '');
  return visible ? tag + '\0' + visible : undefined;
}

// Source offsets include text inside bookmarks and direction spans. Only
// text edits can use this projection. Structural edits retain stricter rules.
function inlineText(node: NodeJSON, includeWrappers: boolean): string | undefined {
  let text = '';
  for (const child of node.content ?? []) {
    if (child.type === 'text') text += child.text ?? '';
    else if (child.type === 'hard_break') text += ' ';
    else if (includeWrappers && (child.type === 'inline_direction' || child.type === 'html_anchor')) {
      const nested = inlineText(child, true);
      if (nested === undefined) return;
      text += nested;
    } else if (child.type !== 'html_anchor' || child.content?.length) return;
  }
  return text;
}

function modelParagraph(node: NodeJSON | undefined, includeWrappers = false) {
  if (!node || node.type !== 'paragraph' && node.type !== 'heading') return;
  const tag = node.type === 'paragraph' ? 'p' : 'h' + node.attrs?.level;
  if (!paragraphTag.test(tag)) return;
  const text = inlineText(node, includeWrappers);
  if (text === undefined) return;
  const key = paragraphKey(tag, text);
  if (key) return { key, text };
}

const modelParagraphKey = (node?: NodeJSON) => modelParagraph(node)?.key;

// Keep paragraph boundaries in a quote. Two epigraphs can have identical
// closing credits or the same words divided across different lines.
function quotationKey(keys: (string | undefined)[]) {
  if (keys.length && keys.every(Boolean)) return 'blockquote\0' + JSON.stringify(keys);
}

function blockGroupKey(group: BlockGroup) {
  if (Array.isArray(group)) return;
  if (group?.type === 'blockquote') return quotationKey((group.content ?? []).map(node => modelParagraph(node, true)?.key));
  return modelParagraphKey(group);
}

// A numbered contents entry may precede a synopsis repeated in the chapter.
// Use plain list text as context only, never as a replacement target.
function textNeighborKey(group: BlockGroup) {
  if (!group || Array.isArray(group) || !['ordered_list', 'bullet_list'].includes(group.type)) return blockGroupKey(group);
  const items: string[] = [];
  for (const item of group.content ?? []) {
    if (item.type !== 'list_item' || item.content?.length !== 1) return;
    const value = modelParagraph(item.content[0])?.text;
    if (!value) return;
    items.push(value.trim());
  }
  return paragraphKey(group.type === 'ordered_list' ? 'ol' : 'ul', items.join(' '));
}


function boundaryText(node: NodeJSON | undefined): string | undefined {
  if (node?.type !== 'paragraph' || node.content?.some(child => child.type !== 'text' && child.type !== 'hard_break')) return;
  const text = node.content?.map(child => child.type === 'hard_break' ? ' ' : child.text!).join('');
  if (text && !whiteText.test(text)) return text;
}

function adjoiningParagraphs(whole: NodeJSON, sequence: readonly NodeJSON[], index: number) {
  const target = boundaryText(whole);
  if (!target) return;
  const { content: _content, ...props } = whole;
  const parts: NodeJSON[] = [], ends: number[] = [], pageBreaks: number[] = [];
  let length = 0;
  for (const paragraph of sequence.slice(index, index + 65)) {
    // Ctrl+Enter splits one source paragraph. Keep the marker between its
    // two styled halves without counting it as a source text character.
    if (paragraph.type === 'page_break' && parts.at(-1)?.type === 'paragraph') {
      pageBreaks.push(length);
      parts.push(paragraph);
      continue;
    }
    const text = boundaryText(paragraph);
    const { content: _part, ...partProps } = paragraph;
    if (!text || !same(props, partProps) || target.slice(length, length + text.length) !== text) return;
    parts.push(paragraph);
    length += text.length;
    if (length === target.length) {
      if (parts.length < 2 || !same(whole, canonical({ ...whole, content: parts.flatMap(part => part.content ?? []) }))) return;
      return { parts, at: ends, text: target, pageBreaks };
    }
    ends.push(length);
  }
}

// A revision on one side of Ctrl+Enter still leaves an exact source
// boundary on the other. Compare the reunited runs against the original
// paragraph so text changes and the break share the same XHTML offsets.
function revisedPageSplit(original: readonly NodeJSON[], index: number, updated: readonly NodeJSON[], offset: number, edits: RangeEdit[]) {
  if (updated[offset + 1]?.type !== 'page_break' || updated.length - offset < original.length - index + 2) return;
  const whole = original[index], left = updated[offset], right = updated[offset + 2];
  const text = boundaryText(whole), first = boundaryText(left), last = boundaryText(right);
  if (!text || !first || !last || first + last === text) return;
  const prefix = text.startsWith(first), suffix = text.endsWith(last);
  const props = (node: NodeJSON) => ({ ...node, content: undefined });
  if (!same(props(whole), props(left)) || !same(props(whole), props(right))) return;
  if (!prefix && !suffix) {
    // When both halves changed, require a single replaced paragraph between
    // unchanged neighbors. No old character offset is needed for one style.
    if (updated.length - offset !== original.length - index + 2
      || !same(original[index - 1], updated[offset - 1]) || !same(original[index + 1], updated[offset + 3])
      || whole.content?.length !== 1 || whole.content[0].type !== 'text') return;
    const run = whole.content[0];
    if (!same(left.content, [{ ...run, text: first }]) || !same(right.content, [{ ...run, text: last }])) return;
    return { parts: updated.slice(offset, offset + 3), at: [], pageBreaks: [], text, rewrite: [first, last] as const };
  }
  if (prefix && suffix) return;
  const cut = prefix ? first.length : text.length - last.length;
  if (cut <= 0 || cut >= text.length || whiteText.test(text.slice(0, cut)) || whiteText.test(text.slice(cut))) return;
  const reunited = canonical({ ...whole, content: [...left.content!, ...right.content!] });
  const changes: RangeEdit[] = [];
  if (!collect(whole, reunited, changes, [], [], [], original[index - 1], original[index + 1])) return;
  edits.push(...changes);
  return { parts: updated.slice(offset, offset + 3), at: [cut], pageBreaks: [cut], text };
}

/** Match Enter and Backspace by their exact model result before considering
 * separately added or removed paragraphs. The source patch is still checked
 * by the full EPUB reimport before it can be downloaded.
 */
function planParagraphBoundaries(before: NodeJSON, after: NodeJSON, changes: ParagraphBoundary[], edits: RangeEdit[]): NodeJSON {
  const original = before.content ?? [], updated = after.content ?? [];
  const result: NodeJSON[] = [];
  let offset = 0;
  const initialChangeCount = changes.length;
  for (let index = 0; index < original.length; index++) {
    const node = original[index], next = updated[offset];
    if (next && !same(node, next) && boundaryText(node) && boundaryText(next)) {
      const split: (ParagraphSplit & { parts: NodeJSON[] }) | undefined = adjoiningParagraphs(node, updated, offset)
        ?? revisedPageSplit(original, index, updated, offset, edits);
      const join = split ? undefined : adjoiningParagraphs(next, original, index);
      if (split || join) {
        const previous = modelParagraphKey(original[index - 1]);
        if (split) {
          changes.push({ split: modelParagraphKey(node)!, text: split.text, at: split.at, pageBreaks: split.pageBreaks,
            rewrite: split.rewrite,
            previous, next: modelParagraphKey(original[index + 1]) });
          result.push(...split.parts);
          offset += split.parts.length;
        } else if (join) {
          index += join.parts.length - 1;
          changes.push({ join: join.parts.map(part => part.type === 'page_break' ? breakKey : modelParagraphKey(part)!), previous, next: modelParagraphKey(original[index + 1]) });
          result.push(next);
          offset++;
        }
        if (changes.length > 64) throw Error('There are too many paragraph splits or joins for one original-layout export.');
        continue;
      }
    }
    result.push(node);
    offset++;
  }
  return changes.length === initialChangeCount ? before : { ...before, content: result };
}

function paragraphSpacingStyles(previous: unknown, layout: unknown): string[] | undefined {
  if (same(previous, layout)) return [];
  if (!isParagraphLayout(layout) || previous !== undefined && !isParagraphLayout(previous)) return;
  const split = (value: ParagraphLayout | undefined) => {
    const { spacingBefore, spacingAfter, indentStart, indentEnd, firstLineIndent, hangingIndent, lineHeight, lineHeightUnit, lineHeightRule, keepWithNext, keepLinesTogether, ...untouched } = value ?? { unit: 'pt' };
    return { spacingBefore, spacingAfter, indentStart, indentEnd, firstLineIndent, hangingIndent, keepWithNext, keepLinesTogether, line: [lineHeight, lineHeightUnit, lineHeightRule] as const, untouched };
  };
  const old = split(previous), next = split(layout);
  if (!same(old.untouched, next.untouched)) return;
  const styles: string[] = [];
  for (const [field, edge] of [['keepWithNext', 'after'], ['keepLinesTogether', 'inside']] as const) {
    if (old[field] === next[field]) continue;
    if (next[field] === undefined) return;
    const rule = 'break-' + edge + ':' + (next[field] ? 'avoid' : 'auto') + '!important';
    styles.push('page-' + rule, rule);
  }
  for (const [field, property] of [['spacingBefore', 'padding-top'], ['spacingAfter', 'padding-bottom'],
    ['indentStart', 'margin-inline-start'], ['indentEnd', 'margin-inline-end']] as const) {
    if (old[field] === next[field]) continue;
    if (next[field] === undefined) return;
    styles.push(`${property}:${next[field]}pt!important`);
  }
  if (old.firstLineIndent !== next.firstLineIndent || old.hangingIndent !== next.hangingIndent) {
    const indent = next.hangingIndent === undefined ? next.firstLineIndent : -next.hangingIndent;
    if (indent === undefined) return;
    styles.push('text-indent:' + indent + 'pt!important');
  }
  if (!same(old.line, next.line)) {
    const [height, unit, rule] = next.line;
    if (rule === 'normal') styles.push('line-height:normal!important');
    else if (height !== undefined && (rule === 'auto' || rule === 'exact')) {
      styles.push(`line-height:${height}${unit === 'pt' ? 'pt' : ''}!important`);
    } else return;
  }
  return styles;
}

function paragraphStyle(before: NodeJSON, after: NodeJSON, neighbors: { previous?: string; next?: string }): ParagraphStyleEdit | undefined {
  const key = modelParagraphKey(before);
  const { level: oldLevel, dir: oldDir, layout: previous, align: oldAlignment, alignExplicit: wasExplicit, ...oldAttrs } = before.attrs ?? {};
  const { level, dir, layout, align, alignExplicit, ...newAttrs } = after.attrs ?? {};
  if (!key || !same(before.marks, after.marks) || !same(oldAttrs, newAttrs)) return;
  const tag = before.type !== after.type || oldLevel !== level
    ? after.type === 'heading' ? 'h' + level : after.type === 'paragraph' ? 'p' : ''
    : undefined;
  if (tag !== undefined && !paragraphTag.test(tag)) return;
  const styles = paragraphSpacingStyles(previous, layout);
  if (!styles) return;
  let explicitLeft = dir && !oldDir && alignExplicit === true ? true : undefined;
  // XHTML defaults to logical start with dir and implicit left without it.
  // Keep logical start explicit when removing the direction override.
  const implicitStart = dir && !oldDir && oldAlignment === 'left' && !wasExplicit && align === 'start';
  if ((!implicitStart && oldAlignment !== align) || wasExplicit !== alignExplicit || (oldDir && !dir && align === 'start')) {
    if (typeof align !== 'string' || !/^(?:left|right|center|justify|start|end)$/u.test(align)
      || (align === 'left') !== (alignExplicit === true)) return;
    styles.push(`text-align:${align}!important`);
    explicitLeft = align === 'left';
  }
  if (dir !== undefined && !isSectionDirection(dir)) return;
  const direction = oldDir === dir ? undefined : dir ?? '';
  if (styles.length || tag || direction !== undefined) return {
    direction,
    key, ...neighbors, tag, style: styles.join(';'), explicitLeft,
    layout: !same(previous, layout) && isParagraphLayout(layout) ? layout : undefined,
  };
}

function inlineXHTML(html: string) {
  return html.replaceAll('<br>', '<br/>')
    .replace(/<(\/?)(u|s)>/gu, (_, slash: string, tag: 'u' | 's') => inlineTag(tag, Boolean(slash)));
}

function paragraphAddition(nodes: NodeJSON[], previous: NodeJSON | undefined, next: NodeJSON | undefined) {
  const left = modelParagraphKey(previous), right = modelParagraphKey(next);
  if ((!left && !right) || (previous && !left) || (next && !right)) return;
  if (nodes.some(node => node.type !== 'page_break' && (node.type !== 'paragraph' && node.type !== 'heading'
    || node.content?.some(child => child.type !== 'text' && child.type !== 'hard_break')))) return;
  // Use the same formatting as a normal export, and keep the fragment XML-compatible.
  const markup = inlineXHTML(HTMLExporter.export(schema.nodeFromJSON({ type: 'doc', content: nodes }), { document: false }).trim())
    // Only page breaks can emit an hr in the allowed blocks above. Match
    // the EPUB exporter's invisible rule and support older reading engines.
    .replace(/<hr\b[^>]*>/gu, pageBreakMarkup);
  if (invalidXMLText.test(markup)) throw Error('An added block cannot be written to the original XHTML.');
  return { previous: left, next: right, markup };
}

const isBlankParagraph = (node?: NodeJSON): boolean => node?.type === 'paragraph'
  && (node.content ?? []).every(child => child.type === 'text' && whiteText.test(child.text ?? ''));

function planBlankRemovals(before: NodeJSON, after: NodeJSON, removals: BlankRemoval[]): NodeJSON {
  const original = before.content ?? [], updated = after.content ?? [];
  const byKey = new Map<string, number[]>();
  updated.forEach((node, index) => {
    const key = modelParagraphKey(node);
    if (!key) return;
    const indices = byKey.get(key) ?? [];
    indices.push(index);
    byKey.set(key, indices);
  });
  const removed = new Set<number>();
  let start = 0;
  while (start < original.length) {
    if (!isBlankParagraph(original[start])) { start++; continue; }
    let end = start + 1;
    while (isBlankParagraph(original[end])) end++;
    const previous = modelParagraphKey(original[start - 1]);
    const next = modelParagraphKey(original[end]);
    const candidates = ((next ? byKey.get(next) : previous && byKey.get(previous)) || []).flatMap(index => {
      let from = next ? index : index + 1;
      let to = from;
      if (next) while (isBlankParagraph(updated[from - 1])) from--;
      else while (isBlankParagraph(updated[to])) to++;
      if (previous && modelParagraphKey(updated[from - 1]) !== previous) return [];
      return [{ from, to }];
    });
    if (candidates.length === 1) {
      const { from, to } = candidates[0];
      if (to - from < end - start) {
        const remove: number[] = [];
        let retained = from;
        for (let i = start; i < end; i++) {
          if (retained < to && same(original[i], updated[retained])) retained++;
          else remove.push(i - start);
        }
        if (retained === to) {
          removals.push({ previous, next, count: end - start, remove });
          for (const ordinal of remove) removed.add(start + ordinal);
          if (removed.size > 64) throw Error('There are too many removed paragraphs for one original-layout export.');
        }
      }
    }
    start = end;
  }
  return removed.size ? { ...before, content: original.filter((_, index) => !removed.has(index)) } : before;
}

function planParagraphRemovals(before: NodeJSON, after: NodeJSON, removals: ParagraphRemoval[]): NodeJSON {
  const original = before.content ?? [], updated = after.content ?? [];
  let left = original.length - updated.length;
  if (left <= 0) return before;
  if (left > 64) throw Error('There are too many removed paragraphs for one original-layout export.');
  const kept: NodeJSON[] = [], planned: ParagraphRemoval[] = [];
  const keys = original.map(modelParagraphKey);
  const remove = (from: number, to: number) => {
    const previous = keys[from - 1], next = keys[to];
    const removed = keys.slice(from, to);
    if (!removed.every((key): key is string => key !== undefined)
      || original.slice(from, to).some(node => node.type !== 'paragraph')) return false;
    if (removed.at(-1) === previous || removed[0] === next) {
      throw Error('The deleted paragraph is indistinguishable from an adjacent paragraph in the original XHTML.');
    }
    planned.push({ previous, next, keys: removed });
    left -= to - from;
    return true;
  };
  let cursor = 0;
  for (const node of updated) {
    const key = modelParagraphKey(node);
    if (left && !same(original[cursor], node) && (!key || key !== keys[cursor])) {
      // An exact surviving block anchors the skipped range. A changed block
      // without this proof is compared by the ordinary edit planner below.
      const end = Math.min(cursor + left, original.length - 1);
      for (let index = cursor + 1; index <= end; index++) {
        if (same(original[index], node) && remove(cursor, index)) { cursor = index; break; }
      }
    }
    kept.push(original[cursor++]);
  }
  if (left && !remove(cursor, original.length)) return before;
  if (removals.reduce((count, removal) => count + removal.keys.length, 0)
    + planned.reduce((count, removal) => count + removal.keys.length, 0) > 64) {
    throw Error('There are too many removed paragraphs for one original-layout export.');
  }
  removals.push(...planned);
  return { ...before, content: kept };
}

// Match breaks by the boundary between content blocks, so a move becomes
// one removal and one ordinary insertion. A source marker is still required.
const breakKey = 'hr';
function planBreakRemovals(before: NodeJSON, after: NodeJSON, removals: ParagraphRemoval[]) {
  const original = before.content ?? [], updated = after.content ?? [];
  if (!original.some(node => node.type === 'page_break')) return before;
  const positions = (blocks: readonly NodeJSON[]) => {
    const breaks = new Set<number>();
    let position = 0;
    for (const node of blocks) {
      if (node.type !== 'page_break') position++;
      else if (breaks.has(position)) return; // Adjacent breaks share an anchor.
      else breaks.add(position);
    }
    return breaks;
  };
  const old = positions(original), current = positions(updated);
  if (!old || !current || original.length - old.size !== updated.length - current.size) return before;
  let position = 0;
  const content = original.filter((node, index) => {
    if (node.type !== 'page_break') { position++; return true; }
    if (current.has(position)) return true;
    const previous = modelParagraphKey(original[index - 1]), next = modelParagraphKey(original[index + 1]);
    if (!previous && !next) return true;
    if (removals.length >= 64) throw Error('Too many removed blocks for one original-layout export.');
    removals.push({ previous, next, keys: [breakKey] });
    return false;
  });
  return content.length === original.length ? before : { ...before, content };
}

function collectSection(
  before: NodeJSON, after: NodeJSON, edits: RangeEdit[], additions: ParagraphAddition[], styles: ParagraphStyleEdit[],
  removals: ParagraphRemoval[], boundaries: ParagraphBoundary[],
) {
  before = planBreakRemovals(before, after, removals);
  before = planParagraphBoundaries(before, after, boundaries, edits);
  const old = before.content ?? [], updated = after.content ?? [];
  let remaining = updated.length - old.length;
  if (remaining <= 0) return collect(before, after, edits, styles, removals, boundaries);
  if (remaining > 64) throw Error('There are too many added paragraphs or page breaks for one original-layout export.');
  const { content: _before, ...oldProps } = before;
  const { content: _after, ...newProps } = after;
  if (!same(oldProps, newProps)) return false;
  let cursor = 0;
  const add = (from: number, to: number, previous: NodeJSON | undefined, next: NodeJSON | undefined) => {
    const insertion = paragraphAddition(updated.slice(from, to), previous, next);
    if (!insertion || additions.length >= 64) return false;
    additions.push(insertion);
    remaining -= to - from;
    return true;
  };
  for (const [index, original] of old.entries()) {
    if (!same(original, updated[cursor])) {
      const offset = updated.slice(cursor + 1, cursor + remaining + 1).findIndex(block => same(original, block));
      if (offset >= 0) {
        const match = cursor + offset + 1;
        if (!add(cursor, match, old[index - 1], original)) return false;
        cursor = match;
      } else {
        // The next paragraph may have been edited too. A new break cannot
        // stand for a paragraph, so anchor it before comparing the revision.
        if (remaining && updated[cursor]?.type === 'page_break' && modelParagraphKey(original)) {
          if (!add(cursor, cursor + 1, old[index - 1], original)) return false;
          cursor++;
        }
        if (!updated[cursor] || !collect(original, updated[cursor], edits, styles, removals, boundaries, old[index - 1], old[index + 1])) return false;
      }
    }
    cursor++;
  }
  return cursor === updated.length || add(cursor, updated.length, old.at(-1), undefined);
}

function sourceParagraphKey(node: HTML.Element, requireEndTag = true) {
  if (!paragraphTag.test(node.tagName) || !node.sourceCodeLocation?.startTag
    || requireEndTag && !node.sourceCodeLocation.endTag) return;
  return paragraphKey(node.tagName, sourceVisibleText(node));
}

function sourceVisibleText(node: HTML.Node, normalizeRuns = false): string {
  if ('value' in node) return normalizeRuns ? collapse(node.value) : node.value;
  if ('tagName' in node) {
    if (node.tagName === 'br') return ' ';
    if (!ignored.has(node.tagName)) return node.childNodes.map(child => sourceVisibleText(child, normalizeRuns)).join('');
  }
  return '';
}

function sourceNeighborKey(node: HTML.Element, direction: -1 | 1, position?: number) {
  const siblings = node.parentNode?.childNodes;
  if (!siblings) return;
  for (let index = (position ?? siblings.indexOf(node)) + direction; index >= 0 && index < siblings.length; index += direction) {
    const sibling = siblings[index];
    // XHTML can nest a rule inside a paragraph, which the HTML parser closes
    // implicitly. The readable neighbor is safe as context for a different tag.
    if ('tagName' in sibling) {
      if (sibling.tagName === 'blockquote') {
        const keys = [];
        for (const child of sibling.childNodes) {
          if ('tagName' in child) keys.push(sourceParagraphKey(child));
          else if ('value' in child && !whiteText.test(child.value)) return;
        }
        return quotationKey(keys);
      }
      if (sibling.tagName === 'ol' || sibling.tagName === 'ul') {
        const items = sibling.childNodes.filter(child => 'tagName' in child && child.tagName === 'li');
        return paragraphKey(sibling.tagName, items.map(item => sourceVisibleText(item).trim()).join(' '));
      }
      return sourceParagraphKey(sibling, false);
    }
    if ('value' in sibling && !whiteText.test(sibling.value)) return;
  }
}

function matchesParagraphNeighbors(node: HTML.Element, { previous, next }: ParagraphLocation) {
  return !!(previous || next)
    && (!previous || sourceNeighborKey(node, -1) === previous)
    && (!next || sourceNeighborKey(node, 1) === next);
}

// Index only requested paragraphs in this reading file. Repeated passages
// need an unambiguous neighbor match, even when every occurrence is edited.
function styleTargets(styles: readonly ParagraphStyleEdit[]) {
  type Target = { node: HTML.Element; position: number };
  // Undefined means unseen, a target means unique, and null means repeated.
  const passages = new Map<string, Target | null | undefined>();
  for (const edit of styles) passages.set(edit.key, undefined);
  const contexts = new Map<string, HTML.Element | null>();
  const record = (key: string, target: Target) => {
    const previous = sourceNeighborKey(target.node, -1, target.position);
    const next = sourceNeighborKey(target.node, 1, target.position);
    const add = (left?: string, right?: string) => {
      const context = JSON.stringify([key, left, right]);
      contexts.set(context, contexts.has(context) ? null : target.node);
    };
    if (previous) add(previous);
    if (next) add(undefined, next);
    if (previous && next) add(previous, next);
  };
  return {
    visit(key: string, node: HTML.Element, position: number) {
      if (!passages.has(key) || !node.sourceCodeLocation?.endTag) return;
      const prior = passages.get(key);
      if (prior === undefined) { passages.set(key, { node, position }); return; }
      if (prior) {
        record(key, prior);
        passages.set(key, null);
      }
      record(key, { node, position });
    },
    resolve({ key, previous, next }: ParagraphLocation) {
      const target = passages.get(key);
      return target === null ? contexts.get(JSON.stringify([key, previous, next])) : target?.node;
    },
  };
}

// Older readers can ignore logical margins. Only supply a physical pair
// when both edges are known, so a direction change cannot leave a stray
// margin on an edge that belongs to the publisher's stylesheet.
function paragraphCSS(node: HTML.Element, edit: ParagraphStyleEdit, sectionDirection?: string) {
  const { indentStart, indentEnd } = edit.layout ?? {};
  let direction = sectionDirection;
  for (let ancestor: HTML.ParentNode | null = node; ancestor && 'tagName' in ancestor; ancestor = ancestor.parentNode) {
    if (ancestor.tagName === 'body' || ancestor.tagName === 'html') break;
    const local = ancestor === node && edit.direction !== undefined ? edit.direction
      : ancestor.attrs.find(attr => attr.name === 'dir')?.value.toLowerCase();
    if (local) { direction = local; break; }
  }
  if (indentStart === undefined || indentEnd === undefined || !edit.style.includes('margin-inline-')) {
    return { css: edit.style, direction };
  }
  const other = edit.style.split(';').filter(rule => !rule.startsWith('margin-inline-'));
  return { css: [indentDeclarations(indentStart + 'pt', indentEnd + 'pt', direction), ...other].join(';'), direction };
}

function paragraphStylePatches(path: string, source: string, node: HTML.Element, edit: ParagraphStyleEdit, margins: ReadonlySet<string> | undefined, sectionDirection?: string): Patch[] | undefined {
  const tag = node.sourceCodeLocation?.startTag;
  if (!tag || source[tag.endOffset - 2] === '/') return;
  const attrs = node.sourceCodeLocation?.attrs;
  const style = attrs?.style;
  const isQuoted = (end: number) => source[end - 1] === '"' || source[end - 1] === "'";
  if (style && !isQuoted(style.endOffset)) return;
  const patches: Patch[] = [];
  if (edit.tag) {
    const end = node.sourceCodeLocation?.endTag;
    if (!end) return;
    for (const from of [tag.startOffset + 1, end.startOffset + 2]) {
      const to = from + node.tagName.length;
      if (source.slice(from, to).toLowerCase() !== node.tagName) return;
      patches.push({ path, from, to, insert: edit.tag });
    }
  }
  let { css, direction } = paragraphCSS(node, edit, sectionDirection);
  let newAttributes = '';
  if (edit.direction !== undefined) {
    const dir = attrs?.dir;
    const insert = edit.direction ? 'dir="' + edit.direction + '"' : '';
    if (dir) {
      if (!isQuoted(dir.endOffset)) return;
      patches.push({ path, from: dir.startOffset, to: dir.endOffset, insert });
    } else if (insert) newAttributes += ' ' + insert;
    else return;
  }
  // Studio writes space as margins. Adding padding to a reopened paragraph
  // would leave its previous margin in place and count that space twice.
  if (css.includes('padding-')) {
    let root: HTML.Element = node;
    while (root.parentNode && 'tagName' in root.parentNode) root = root.parentNode;
    const studioRoot = root.attrs.some(attr => attr.name === readerMarginMarker && attr.value === 'true');
    // Inserted Studio paragraphs carry their own logical margins even if
    // the surrounding publisher document has no Studio stylesheet.
    const inline = attrs?.['data-fountain-paragraph-layout']
      ? node.attrs.find(attr => attr.name === 'style')?.value ?? '' : '';
    css = css.replace(/padding-(top|bottom):([^;]+)/g, (rule, edge, value) => {
      const inner = edit.layout?.innerSpacing;
      if (inner === 'both' || inner === (edge === 'top' ? 'before' : 'after')) return rule;
      const logical = edge === 'top' ? 'margin-block-start' : 'margin-block-end';
      if (!studioRoot && !margins?.has(edge) && !inline.includes(logical + ':')) return rule;
      const reset = inline.includes('padding-' + edge + ':') ? 'padding-' + edge + ':0!important;' : '';
      return reset + 'margin-' + edge + ':' + value + ';' + logical + ':' + value;
    });
  }
  if (style) {
    const raw = source.slice(style.startOffset, style.endOffset);
    const updated = edit.direction === undefined ? raw : refreshIndents(raw, direction);
    if (updated !== raw || css) patches.push({ path, from: style.startOffset, to: style.endOffset,
      insert: css ? updated.slice(0, -1) + ';' + css + updated.slice(-1) : updated });
  } else if (css) newAttributes += ' style="' + css + '"';
  const explicitName = 'data-fountain-align-explicit';
  const explicit = attrs?.[explicitName];
  if (edit.explicitLeft !== undefined) {
    const marker = explicitName + '="true"';
    if (explicit) {
      if (!edit.explicitLeft || node.attrs.find(attr => attr.name === explicitName)?.value !== 'true') {
        patches.push({ path, from: explicit.startOffset, to: explicit.endOffset, insert: edit.explicitLeft ? marker : '' });
      }
    } else if (edit.explicitLeft) newAttributes += ' ' + marker;
  }
  const carrier = attrs?.['data-fountain-paragraph-layout'];
  // Preserve logical margins when reopening, including in RTL sections.
  if (!carrier && edit.layout && /margin-inline-|break-(after|inside):/.test(edit.style)) {
    newAttributes += ' data-fountain-paragraph-layout="' + escapeText(JSON.stringify(edit.layout)).replaceAll('"', '&quot;') + '"';
  }
  if (newAttributes) patches.push({ path, from: tag.endOffset - 1, to: tag.endOffset - 1, insert: newAttributes });
  if (carrier && edit.layout) {
    if (!isQuoted(carrier.endOffset)) return;
    const attribute = JSON.stringify(edit.layout);
    patches.push({ path, from: carrier.startOffset, to: carrier.endOffset,
      insert: `data-fountain-paragraph-layout="${escapeText(attribute).replaceAll('"', '&quot;')}"` });
  }
  return patches;
}

function sourceBlank(node: HTML.Node | undefined): node is HTML.Element {
  if (!node || !('tagName' in node) || node.tagName !== 'p') return false;
  const blank = (child: HTML.ChildNode): boolean => 'value' in child ? whiteText.test(child.value)
    : 'tagName' in child && /^(?:span|b|strong|i|em|u|s|strike|sub|sup)$/u.test(child.tagName)
      && child.childNodes.every(blank);
  return node.childNodes.every(blank);
}

function removableBlank(node: HTML.Element): boolean {
  // IDs, links, annotations, and other host data can be significant even if
  // the paragraph has no visible text in the imported manuscript.
  return node.attrs.every(attr => /^(?:class|style|lang|dir|data-fountain-(?:empty|paragraph-layout))$/u.test(attr.name))
    && node.childNodes.every(child => !('tagName' in child) || removableBlank(child));
}

function locateBlankRemovals(
  siblings: HTML.ChildNode[], keys: (string | undefined)[], path: string,
  removals: readonly BlankRemoval[], found: (Patch[] | null)[][],
) {
  for (const [index, { previous, next, count, remove }] of removals.entries()) {
    if (found[index].length > 1) continue;
    keys.forEach((key, position) => {
      if (key !== (next ?? previous)) return;
      let from = next ? position : position + 1;
      let to = from;
      if (next) while (sourceBlank(siblings[from - 1])) from--;
      else while (sourceBlank(siblings[to])) to++;
      if (to - from !== count || (previous && keys[from - 1] !== previous)) return;
      const patches: Patch[] = [];
      for (const ordinal of remove) {
        const node = siblings[from + ordinal];
        const location = sourceBlank(node) && removableBlank(node) ? node.sourceCodeLocation : undefined;
        if (!location?.startTag || !location.endTag) {
          found[index].push(null);
          return;
        }
        patches.push({ path, from: location.startOffset, to: location.endOffset, insert: '' });
      }
      found[index].push(patches);
    });
  }
}

function removableParagraph(node: HTML.Element): boolean {
  const { tagName, attrs } = node;
  const link = tagName === 'a';
  if (link && !externalLinkURL(attrs.find(attr => attr.name === 'href')?.value)) return false;
  return attrs.every(({ name }) => /^(?:class|style|lang|dir|data-fountain-(?:align-explicit|paragraph-layout))$/u.test(name)
    || link && /^(?:href|title|target|rel)$/u.test(name))
    && node.childNodes.every(child => 'value' in child || 'tagName' in child
      && /^(?:span|b|strong|i|em|u|s|strike|sub|sup|br|a)$/u.test(child.tagName) && removableParagraph(child));
}

function removableBreak(node: HTML.Element) {
  return node.attrs.every(attr => /^(?:class|style|aria-hidden|data-fountain-page-break)$/u.test(attr.name))
    && node.attrs.some(attr => attr.name === 'data-fountain-page-break' && attr.value === 'true'
      || attr.name === 'class' || attr.name === 'style');
}

function locateParagraphRemovals(
  siblings: HTML.ChildNode[], keys: (string | undefined)[], path: string, source: string,
  removals: readonly ParagraphRemoval[], found: (Patch[] | null)[][],
) {
  for (const [index, { previous, next, keys: target }] of removals.entries()) {
    if (found[index].length > 1) continue;
    if (target[0] === breakKey) {
      siblings.forEach((node, position) => {
        if (!('tagName' in node) || node.tagName !== 'hr') return;
        // A final <hr/> inside an XHTML paragraph implicitly closes the
        // paragraph in HTML. Its actual </p> then creates a sourceless p.
        // Use the quote as context only. Never patch its inferred end tag.
        const left = siblings[position - 1], right = siblings[position + 1];
        const nested = left && 'tagName' in left && left.tagName === 'p' && !left.sourceCodeLocation?.endTag
          && right && 'tagName' in right && right.tagName === 'p' && !right.sourceCodeLocation && !right.childNodes.length;
        if (previous && (nested ? sourceParagraphKey(left, false) : keys[position - 1]) !== previous
          || next && keys[position + (nested ? 2 : 1)] !== next) return;
        // Never remove anchors, extension data or unrelated rules. CSS-only
        // breaks on a heading have no standalone marker and require a rebuild.
        const safe = removableBreak(node);
        const tag = node.sourceCodeLocation?.startTag;
        // The imported manuscript includes that empty paragraph. Keep it
        // explicit when deleting the break, including for saved projects.
        if (!safe || !tag) { found[index].push(null); return; }
        const patches = [{ path, from: tag.startOffset, to: tag.endOffset, insert: '' }];
        if (nested) {
          const close = /^[\t\n\r ]*<\/p\s*>/u.exec(source.slice(tag.endOffset));
          if (!close) { found[index].push(null); return; }
          const at = tag.endOffset + close[0].length;
          patches.push({ path, from: at, to: at, insert: '<p></p>' });
        }
        found[index].push(patches);
      });
      continue;
    }
    keys.forEach((key, position) => {
      if (key !== target[0] || previous && keys[position - 1] !== previous || next && keys[position + target.length] !== next
        || !target.every((entry, offset) => entry === keys[position + offset])) return;
      const patches: Patch[] = [];
      for (const node of siblings.slice(position, position + target.length)) {
        const location = 'tagName' in node && removableParagraph(node) ? node.sourceCodeLocation : undefined;
        if (!location?.startTag || !location.endTag) { found[index].push(null); return; }
        patches.push({ path, from: location.startOffset, to: location.endOffset, insert: '' });
      }
      found[index].push(patches);
    });
  }
}

function paragraphBoundaryPatches(path: string, source: string, nodes: HTML.ChildNode[], change: ParagraphBoundary): Patch[] | undefined {
  const paragraphs = nodes.filter((node): node is HTML.Element => 'tagName' in node && node.tagName === 'p' && removableParagraph(node));
  const markers = nodes.filter((node): node is HTML.Element => 'tagName' in node && node.tagName === 'hr');
  if (paragraphs.length + markers.length !== nodes.length || markers.some(node => !removableBreak(node))) return;
  const locations = paragraphs.map(paragraph => paragraph.sourceCodeLocation);
  if (!locations.every(location => location?.startTag && location.endTag)) return;
  if ('join' in change) {
    const [first, ...rest] = paragraphs;
    const attributes = (paragraph: HTML.Element) => Object.fromEntries(paragraph.attrs.map(({ name, value }) => [name, value]));
    const firstAttributes = attributes(first);
    if (rest.some(paragraph => !same(attributes(paragraph), firstAttributes))) return;
    const patches: Patch[] = [];
    for (let index = 1; index < locations.length; index++) {
      const left = locations[index - 1]!.endTag!, right = locations[index]!.startTag!;
      // A join may also remove an explicit page marker. Check the raw
      // gaps on both sides so comments never disappear with the marker.
      const marker = markers.find(node => {
        const tag = node.sourceCodeLocation?.startTag;
        return tag && tag.startOffset >= left.endOffset && tag.endOffset <= right.startOffset;
      })?.sourceCodeLocation?.startTag;
      if (left.endOffset > right.startOffset
        || !whiteText.test(source.slice(left.endOffset, marker?.startOffset ?? right.startOffset))
        || marker && !whiteText.test(source.slice(marker.endOffset, right.startOffset))) return;
      patches.push({ path, from: left.startOffset, to: right.endOffset, insert: '' });
    }
    return patches;
  }
  const [element] = paragraphs;
  const start = locations[0]!.startTag!, end = locations[0]!.endTag!;
  if (change.rewrite) {
    // The model can merge identically marked runs whose publisher spans
    // differ. Only duplicate a single, unambiguous chain of source tags.
    let leaf: HTML.ChildNode = element;
    while ('tagName' in leaf && leaf.childNodes.length === 1) leaf = leaf.childNodes[0];
    if (!('value' in leaf) || !leaf.sourceCodeLocation) return;
    const { startOffset: from, endOffset: to } = leaf.sourceCodeLocation;
    if (sourceText(source.slice(from, to)).text !== change.text) return;
    const [left, right] = change.rewrite;
    const revised = preserveTextSpelling(source, from, to, escapeText(left + right));
    const raw = sourceText(revised);
    const cut = raw.offsets[left.length];
    if (cut === undefined || raw.text !== left + right) return;
    return [{ path, from, to, insert: revised.slice(0, cut) + source.slice(to, end.endOffset)
      + pageBreakMarkup + source.slice(start.startOffset, from) + revised.slice(cut) }];
  }
  // Use decoded text to locate the cut and raw source offsets to leave
  // character references, whitespace, and the original markup intact.
  function splitAt(parent: HTML.Element, remaining: number): { offset: number; close: string; open: string } | undefined {
    for (const child of parent.childNodes) {
      const location = child.sourceCodeLocation;
      if (!location) return;
      if (remaining === 0) return { offset: location.startOffset, close: '', open: '' };
      const length = sourceVisibleText(child, true).length;
      if (remaining < length) {
        if ('value' in child) {
          const raw = sourceText(source.slice(location.startOffset, location.endOffset));
          const offset = raw.offsets[remaining];
          if (offset !== undefined && raw.text === collapse(child.value)) {
            return { offset: location.startOffset + offset, close: '', open: '' };
          }
        } else if ('tagName' in child && child.sourceCodeLocation?.startTag && child.sourceCodeLocation.endTag) {
          const { startTag, endTag } = child.sourceCodeLocation;
          const split = splitAt(child, remaining);
          if (split) return { offset: split.offset, close: split.close + source.slice(endTag.startOffset, endTag.endOffset),
            open: source.slice(startTag.startOffset, startTag.endOffset) + split.open };
        }
        return;
      }
      remaining -= length;
    }
  }
  const visible = sourceVisibleText(element, true);
  const prefix = visible.indexOf(change.text);
  if (prefix < 0 || !whiteText.test(visible.slice(0, prefix)) || !whiteText.test(visible.slice(prefix + change.text.length))) return;
  const patches: Patch[] = [];
  for (const offset of change.at) {
    const split = splitAt(element, prefix + offset);
    if (!split) return;
    patches.push({ path, from: split.offset, to: split.offset, insert: split.close + source.slice(end.startOffset, end.endOffset)
      + (change.pageBreaks.includes(offset) ? pageBreakMarkup : '')
      + source.slice(start.startOffset, start.endOffset) + split.open });
  }
  return patches;
}

function locateAdditions(
  siblings: HTML.ChildNode[], keys: (string | undefined)[], path: string, source: string,
  additions: readonly ParagraphAddition[], found: Patch[][],
) {
  for (const [index, { previous, next, markup }] of additions.entries()) {
    if (found[index].length > 1) continue;
    keys.forEach((key, position) => {
      if (!(next ? key === next && (!previous || keys[position - 1] === previous) : key === previous)) return;
      const location = siblings[position].sourceCodeLocation!;
      // Match the local indentation around the inserted block without changing
      // punctuation, comments or any existing source whitespace.
      const offset = next ? location.startOffset : location.endOffset;
      const line = source.lastIndexOf('\n', location.startOffset - 1);
      const indent = source.slice(line + 1, location.startOffset);
      const gap = line >= 0 && /^[\t ]*$/u.test(indent) ? (source[line - 1] === '\r' ? '\r\n' : '\n') + indent : '';
      found[index].push({ path, from: offset, to: offset, insert: next ? markup + gap : gap + markup });
    });
  }
}

// Map the normalized text seen by Fountain back to raw XML boundaries. An
// entity is one source token even if its decoded character spans two units.
function sourceText(raw: string, normalize = true) {
  let text = '';
  const offsets: (number | undefined)[] = [0];
  for (const match of raw.matchAll(/&(?:#\d+|#x[\da-fA-F]+|amp|lt|gt|quot|apos);|[\t\n\f\r ]+|[\s\S]/gu)) {
    const token = match[0];
    const decoded = token.startsWith('&') ? decodeXML(token) : token;
    const value = normalize ? collapse(decoded) : decoded;
    const end = match.index + token.length;
    if (normalize && value === ' ' && text.endsWith(' ')) {
      offsets[offsets.length - 1] = end;
      continue;
    }
    text += value;
    for (let i = 1; i < value.length; i++) {
      offsets.push(!normalize && token === value ? match.index + i : undefined);
    }
    offsets.push(end);
  }
  return { text, offsets };
}

// A single model replacement can span independent corrections. Copy the
// intervening XHTML from the source so entities and spacing keep their spelling.
function preserveTextSpelling(source: string, start: number, end: number, insert: string) {
  const raw = source.slice(start, end);
  if (insert.includes('<') || !/[&\t\r\n]| {2}/u.test(raw)) return insert;
  const { text, offsets } = sourceText(raw);
  const changes = wordingChanges(text, decodeXML(insert));
  if (changes.length < 2) return insert;
  let cursor = 0, result = '';
  for (const change of changes) {
    const from = offsets[change.from], to = offsets[change.to];
    if (from === undefined || to === undefined) return insert;
    result += raw.slice(cursor, from) + escapeText(change.saved);
    cursor = to;
  }
  result += raw.slice(cursor);
  return result.includes(']]>') ? insert : result;
}

function locateTextPatch(
  path: string, source: string, node: HTML.TextNode, lookupStart: number, edit: LocalTextEdit,
  raw?: ReturnType<typeof sourceText>,
): LocatedTextPatch | undefined {
  const { startOffset, endOffset } = node.sourceCodeLocation!;
  const { text, offsets } = raw ?? sourceText(source.slice(startOffset, endOffset));
  if (text !== collapse(node.value)) return;
  const from = offsets[lookupStart + edit.from], to = offsets[lookupStart + edit.to];
  if (from === undefined || to === undefined) return;
  const startXML = startOffset + from, endXML = startOffset + to;
  const fragments: TextFragment[] = [];
  if ('runs' in edit) {
    for (const { pieces, format } of edit.runs) {
      let text = '';
      for (const piece of pieces) {
        if (typeof piece === 'string') text += piece;
        else {
          const first = offsets[lookupStart + edit.from + piece[0]];
          const last = offsets[lookupStart + edit.from + piece[1]];
          if (first === undefined || last === undefined) return;
          text += source.slice(startOffset + first, startOffset + last);
        }
      }
      fragments.push({ text, format });
    }
  } else {
    fragments.push('format' in edit ? { text: source.slice(startXML, endXML), format: edit.format } : { text: preserveTextSpelling(source, startXML, endXML, edit.insert) });
  }
  return { path, node, from: startXML, to: endXML, fragments };
}

function sourceFootnote(node: HTML.Element): boolean {
  if (node.tagName !== 'aside' && node.tagName !== 'section') return false;
  if (anchorAttribute(node, 'data-fountain-footnote-definition')
    || anchorAttribute(node, 'role')?.split(/\s+/u).includes('doc-footnote')) return true;
  for (const attr of node.attrs) {
    const prefix = /^([^:]+):type$/u.exec(attr.name)?.[1];
    if (!prefix || !attr.value.split(/\s+/u).includes('footnote')) continue;
    for (let parent: HTML.ParentNode | null = node; parent && 'tagName' in parent; parent = parent.parentNode) {
      const namespace = anchorAttribute(parent, 'xmlns:' + prefix);
      if (namespace !== undefined) return namespace === 'http://www.idpf.org/2007/ops';
    }
  }
  return false;
}

// A publisher's return link can change the source paragraph key. Give
// the correct text context precedence over even a full paragraph match.
// Non-numbered notes may still be imported as ordinary manuscript prose.
function matchPriority(edit: RangeEdit, inFootnote: boolean, paragraph?: HTML.Element) {
  const context = Boolean(edit.inFootnote) === inFootnote ? 3 : 0;
  return context + (paragraph && edit.paragraph ? matchesParagraphNeighbors(paragraph, edit.paragraph) ? 2 : 1 : 0);
}

function recordTextMatch(found: TextMatch[], index: number, priority: number, count: number): TextMatch | undefined {
  const previous = found[index];
  if (priority < previous.priority || priority === previous.priority && previous.count > 1) return;
  const match = { priority, count: (priority === previous.priority ? previous.count : 0) + count };
  found[index] = match;
  if (match.count === 1) return match;
}

function changesLink({ add, remove, link }: InlineFormatChange) {
  return !!link || remove.includes('link') || add.some(mark => typeof mark !== 'string');
}

// Some producers split a single editable word across equivalent spans. Keep
// the wrappers and comments in place, and put the replacement in the first
// affected span. Never cross an anchor, identity, embed or style boundary.
function matchingSpans(parts: readonly SourceTextSpan[]) {
  if (parts.length < 2) return false;
  const first = parts[0].node.parentNode;
  if (!first || !('tagName' in first) || first.tagName !== 'span' || !first.parentNode ||
      first.attrs.some(attr => attr.namespace || !['class', 'style'].includes(attr.name))) return false;
  const siblings = first.parentNode.childNodes;
  let index = siblings.indexOf(first);
  for (const { node } of parts) {
    while (siblings[index]?.nodeName === '#comment') index++;
    const span = siblings[index++];
    if (!span || !('tagName' in span) || span.tagName !== 'span' || span.childNodes.length !== 1
      || span.childNodes[0] !== node || !same(span.attrs, first.attrs)) return false;
  }
  return true;
}

function splitStyledRuns(parts: readonly SourceTextSpan[], start: number, edit: StyledRangeEdit) {
  const from = start + edit.from;
  const [left, right] = edit.replaced;
  const replacedFrom = from + left, replacedTo = from + right;
  const destinations = parts.filter(part => replacedFrom === replacedTo
    ? part.from <= replacedFrom && part.to >= replacedTo
    : part.from < replacedTo && part.to > replacedFrom);
  if (destinations.length !== 1 && !matchingSpans(destinations)) return;
  const destination = parts.indexOf(destinations[0]);
  const result = parts.map(() => [] as { format: InlineFormatChange; pieces: SourcePiece[] }[]);
  const add = (index: number, format: InlineFormatChange, piece: SourcePiece) => {
    const last = result[index].at(-1);
    if (last?.format === format) last.pieces.push(piece);
    else result[index].push({ format, pieces: [piece] });
  };
  let index = 0;
  for (const { format, pieces } of edit.runs) {
    if (changesLink(format)) return;
    for (const piece of pieces) {
      if (typeof piece === 'string') {
        add(destination, format, piece);
        continue;
      }
      const first = from + piece[0], last = from + piece[1];
      while (index < parts.length && parts[index].to <= first) index++;
      while (index < parts.length && parts[index].from < last) {
        const { from: offset, to } = parts[index];
        add(index, format, [Math.max(first, offset) - offset, Math.min(last, to) - offset]);
        if (last <= to) break;
        index++;
      }
    }
  }
  return result;
}

// A book-wide correction can expand the same word in several publisher
// spans. Infer the replacement length from the total change, then require
// the entire run to agree, including all intervening text and punctuation.
function repeatedWordPatches(path: string, source: string, spans: readonly SourceTextSpan[],
  start: number, original: string, updated: string, from: number) {
  const words = /[\p{L}\p{M}\p{N}_]+/gu;
  let word: string | undefined;
  const positions: number[] = [];
  for (const match of original.matchAll(words)) {
    if (!word && match.index <= from && from <= match.index + match[0].length) word = match[0];
    if (match[0] === word) {
      if (positions.length >= 64) return;
      positions.push(match.index);
    }
  }
  if (!word || positions.length < 2) return;
  const width = word.length + (updated.length - original.length) / positions.length;
  if (!Number.isInteger(width) || width <= 0) return;
  const replacement = updated.slice(positions[0], positions[0] + width);
  if (replacement.trim() !== replacement || !replacement) return;
  let left = 0, right = 0, index = 0;
  const patches: LocatedTextPatch[] = [];
  const change = replaceText(word, replacement, 0);
  for (const position of positions) {
    const gap = original.slice(left, position);
    if (!updated.startsWith(gap, right) || !updated.startsWith(replacement, right + gap.length)) return;
    left = position + word.length;
    right += gap.length + width;
    while (index < spans.length && spans[index].to <= start + position) index++;
    const span = spans[index];
    if (!span || span.from > start + position || span.to < start + left) return;
    const patch = locateTextPatch(path, source, span.node, start + position - span.from, change);
    if (!patch) return;
    patches.push(patch);
  }
  if (original.slice(left) === updated.slice(right)) return patches;
}

// Adjacent runs can merge in the model when their styling lives only in
// publisher CSS. Match tokens and typographic variants in order. Each change
// must belong to one source span and all intervening text must stay intact.
function proofreadSpans(path: string, source: string, spans: readonly SourceTextSpan[], start: number,
  edit: SourceRange & { insert: string }) {
  const original = edit.lookup;
  const updated = original.slice(0, edit.from) + decodeXML(edit.insert) + original.slice(edit.to);
  if (updated.length !== original.length) {
    const repeated = repeatedWordPatches(path, source, spans, start, original, updated, edit.from);
    if (repeated) return repeated;
    // "Rose and Rose" → "Rose Hill and Rose Hill" shares the space
    // after the first name too. Check the preceding word in that case.
    const trimmed = original.slice(0, edit.from).trimEnd().length;
    if (trimmed < edit.from) {
      const expanded = repeatedWordPatches(path, source, spans, start, original, updated, trimmed);
      if (expanded) return expanded;
    }
  }
  const tokens = /([\p{L}\p{M}\p{N}]+)|(["\u201c\u201d])|(['\u2018\u2019])|(--?|\u2013|\u2014)|(\.{3}|\u2026)/gu;
  const kind = (match: RegExpMatchArray) => match.findIndex((value, i) => i > 0 && value !== undefined);
  const replacements = updated.matchAll(tokens);
  const patches: LocatedTextPatch[] = [];
  let left = 0, right = 0, index = 0;
  for (const token of original.matchAll(tokens)) {
    const next = replacements.next().value;
    if (!next || kind(token) !== kind(next) || original.slice(left, token.index) !== updated.slice(right, next.index)) return;
    left = token.index + token[0].length;
    right = next.index + next[0].length;
    if (token[0] === next[0]) continue;
    while (index < spans.length && spans[index].to <= start + token.index) index++;
    const span = spans[index];
    if (!span || span.from > start + token.index || span.to < start + left || patches.length >= 64) return;
    const change = replaceText(token[0], next[0], 0);
    const patch = locateTextPatch(path, source, span.node, start + token.index - span.from, change);
    if (!patch) return;
    patches.push(patch);
  }
  if (patches.length > 1 && replacements.next().done && original.slice(left) === updated.slice(right)) return patches;
}

function patchTextSpans(
  path: string, source: string, spans: readonly SourceTextSpan[], start: number, edit: RangeEdit,
): TextMatch['patches'] {
  if (edit.requireSingleSpan) return;
  const from = start + edit.from, to = start + edit.to;
  const targets = spans.filter(span => span.from <= from && span.to >= to);
  if (targets.length === 1) {
    const { node, from: offset } = targets[0];
    const patch = locateTextPatch(path, source, node, start - offset, edit);
    return patch && [patch];
  }

  const link = 'format' in edit ? addedLinkOnly(edit.format) : undefined;
  if (from === to) {
    if (!('insert' in edit) || !matchingSpans(targets)) return;
    const patch = locateTextPatch(path, source, targets[0].node, start - targets[0].from, edit);
    return patch && [patch];
  }
  if ('format' in edit && changesLink(edit.format) && !link) return;
  const parts: (SourceTextSpan & { offset: number })[] = [];
  let covered = from;
  for (const span of spans) {
    const first = Math.max(span.from, from), last = Math.min(span.to, to);
    if (first >= last) continue;
    if (first !== covered) return;
    parts.push({ node: span.node, offset: span.from, from: first, to: last });
    covered = last;
  }
  if (covered !== to) return;
  if ('insert' in edit) {
    const corrections = proofreadSpans(path, source, spans, start, edit);
    if (corrections) return corrections;
    if (!matchingSpans(parts)) return;
  }
  if (link) {
    const first = parts[0], last = parts.at(-1)!;
    const opening = locateTextPatch(path, source, first.node, 0, { from: first.from - first.offset, to: first.to - first.offset, insert: '' });
    const closing = locateTextPatch(path, source, last.node, 0, { from: last.from - last.offset, to: last.to - last.offset, insert: '' });
    if (opening && closing) return sourceLinkRange(opening, closing, link);
    return;
  }
  const runs = 'runs' in edit ? splitStyledRuns(parts, start, edit) : undefined;
  if ('runs' in edit && !runs) return;
  const patches: LocatedTextPatch[] = [];
  for (const [index, { node, from, to, offset }] of parts.entries()) {
    const change = runs ? { runs: runs[index] } : 'insert' in edit && index > 0 ? { insert: '' } : edit;
    const patch = locateTextPatch(path, source, node, 0, { ...change, from: from - offset, to: to - offset });
    if (!patch) return;
    patches.push(patch);
  }
  return patches;
}

function locateTextAcrossSpans(
  path: string, source: string, paragraph: HTML.Element, inFootnote: boolean,
  candidates: readonly { edit: RangeEdit; index: number }[], found: TextMatch[],
) {
  const spans: SourceTextSpan[] = [];
  const chunks: string[] = [];
  let length = 0;
  const visit = (node: HTML.Node) => {
    if ('value' in node) {
      const value = collapse(node.value);
      if (node.sourceCodeLocation && value) spans.push({ node, from: length, to: length + value.length });
      chunks.push(value);
      length += value.length;
    } else if ('tagName' in node && !ignored.has(node.tagName)) {
      if (node.tagName === 'br') { chunks.push(' '); length++; }
      else node.childNodes.forEach(visit);
    }
  };
  paragraph.childNodes.forEach(visit);
  if (!spans.length) return;
  const text = chunks.join('');
  for (const { edit, index } of candidates) {
    if (edit.inFootnote && !inFootnote) continue;
    const priority = matchPriority(edit, inFootnote, paragraph);
    if (edit.paragraphOffset !== undefined) {
      const start = edit.paragraphOffset;
      // A collapsed paragraph key alone cannot identify an exact position.
      if (text !== edit.paragraph?.text || text.slice(start, start + edit.lookup.length) !== edit.lookup) continue;
      const match = recordTextMatch(found, index, priority, 1);
      if (match) {
        // At a run boundary the lookup identifies which side owns an insertion.
        const span = spans.find(part => part.from <= start && part.to >= start + edit.lookup.length);
        if (span) {
          const patch = locateTextPatch(path, source, span.node, start - span.from, edit);
          if (patch) match.patches = [patch];
        } else match.patches = patchTextSpans(path, source, spans, start, edit);
      }
      continue;
    }
    if (spans.length < 2) continue;
    let spanIndex = 0;
    for (let start = text.indexOf(edit.lookup); start >= 0; start = text.indexOf(edit.lookup, start + 1)) {
      while (spanIndex < spans.length && spans[spanIndex].to <= start) spanIndex++;
      const span = spans[spanIndex];
      // The ordinary text lookup already sees matches contained in a single span.
      if (span && span.from <= start && span.to >= start + edit.lookup.length) continue;
      const match = recordTextMatch(found, index, priority, 1);
      if (!match) break;
      match.patches = patchTextSpans(path, source, spans, start, edit);
    }
  }
}

interface InlineFormatWrapper {
  type: SourceFormat;
  opening: string;
  closing: string;
  start: { startOffset: number; endOffset: number };
  end: { startOffset: number; endOffset: number };
}

function anchorAttribute(element: HTML.Element, name: string) {
  return element.attrs.find(attr => !attr.namespace && attr.name === name)?.value;
}

function sourceExternalLink(element: HTML.Element): ExternalLink | undefined {
  const href = anchorAttribute(element, 'href');
  if (externalLinkURL(href) && !element.attrs.some(attr => attr.name.startsWith('data-fountain-') && attr.name.endsWith('-href'))) {
    return { href, title: anchorAttribute(element, 'title') ?? '', target: anchorAttribute(element, 'target') === '_self' ? '_self' : '_blank' };
  }
}

function sourceInlineFormat(element: HTML.Element): SourceFormat | undefined {
  if (element.tagName === 'a' && sourceExternalLink(element) && element.attrs.every(attr => !attr.namespace
    && ['href', 'title', 'target', 'rel'].includes(attr.name))) return 'link';
  if (!element.attrs.length) return sourceInlineFormats.get(element.tagName);
  const [style] = element.attrs;
  if (element.tagName !== 'span' || element.attrs.length !== 1 || style.name !== 'style' || style.namespace) return;
  // Split only a single-purpose decoration wrapper. Classes, IDs and other
  // declarations may carry book-specific meaning or apply independent styling.
  const match = /^\s*text-decoration\s*:\s*(underline|line-through)\s*(?:!\s*important\s*)?;?\s*$/iu.exec(style.value);
  if (match) return match[1].toLowerCase() === 'underline' ? 'underline' : 'strike';
}

function enclosingInlineFormats(node: HTML.TextNode, source: string, fragments: readonly TextFragment[]) {
  const required = new Map<SourceFormat, number>();
  for (const { format } of fragments) {
    for (const type of inlineFormats) {
      const count = format?.remove.filter(mark => mark === type).length ?? 0;
      if (count > (required.get(type) ?? 0)) required.set(type, count);
    }
  }
  const wrappers: InlineFormatWrapper[] = [];
  for (let parent = node.parentNode; required.size; parent = parent.parentNode) {
    if (!parent || !('tagName' in parent) || parent.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
    const type = sourceInlineFormat(parent);
    const start = parent.sourceCodeLocation?.startTag, end = parent.sourceCodeLocation?.endTag;
    if (!type || !start || !end) return;
    wrappers.unshift({ type, start, end,
      opening: source.slice(start.startOffset, start.endOffset), closing: source.slice(end.startOffset, end.endOffset) });
    const remaining = required.get(type);
    if (remaining === 1) required.delete(type);
    else if (remaining) required.set(type, remaining - 1);
  }
  return wrappers;
}

function patchInlineFormats(source: string, matches: readonly LocatedTextPatch[], targetAllowed: boolean): Patch {
  const { node, path } = matches[0];
  const location = node.sourceCodeLocation!;
  const fragments: TextFragment[] = [];
  let cursor = location.startOffset;
  for (const { from, to, fragments: replacement } of [...matches].sort((a, b) => a.from - b.from)) {
    if (from < cursor) throw Error('Two edits address overlapping text in the original XHTML.');
    fragments.push({ text: source.slice(cursor, from) }, ...replacement);
    cursor = to;
  }
  fragments.push({ text: source.slice(cursor, location.endOffset) });
  const wrappers = enclosingInlineFormats(node, source, fragments);
  if (!wrappers) {
    throw Error('The formatting to remove is not in identifiable, plain formatting tags in the original XHTML.');
  }

  // Consume adjacent source tags at the start or end when the text reaches
  // their boundary. This avoids leaving empty formatting elements after removal.
  let from = location.startOffset, to = location.endOffset;
  let startDepth = wrappers.length, endDepth = wrappers.length;
  while (startDepth && wrappers[startDepth - 1].start.endOffset === from) from = wrappers[--startDepth].start.startOffset;
  while (endDepth && wrappers[endDepth - 1].end.startOffset === to) to = wrappers[--endDepth].end.endOffset;

  const output: string[] = [];
  let open = wrappers.slice(0, startDepth);
  const transition = (next: InlineFormatWrapper[]) => {
    let shared = 0;
    while (shared < Math.min(open.length, next.length) && open[shared] === next[shared]) shared++;
    for (let index = open.length - 1; index >= shared; index--) output.push(open[index].closing);
    for (let index = shared; index < next.length; index++) output.push(next[index].opening);
    open = next;
  };
  for (const { text, format } of fragments) {
    if (!text) continue;
    const removed = [...(format?.remove ?? [])];
    const retained = wrappers.slice().reverse().filter(wrapper => {
      const index = removed.indexOf(wrapper.type);
      if (index < 0) return true;
      removed.splice(index, 1);
      return false;
    }).reverse();
    transition(retained);
    output.push(wrapInlineFormats(text, format?.add ?? [], targetAllowed));
  }
  transition(wrappers.slice(0, endDepth));
  return { path, from, to, insert: output.join('') };
}

function enclosingAnchor(node: HTML.TextNode) {
  for (let parent = node.parentNode; parent && 'tagName' in parent; parent = parent.parentNode) {
    if (parent.tagName === 'a') return parent;
  }
}

const sourceLinkInline = /^(?:span|b|strong|i|em|u|s|sub|sup|code|small)$/u;

/** Extend each edge out through complete inline wrappers. The resulting
 * range must be balanced within a single parent and contain no anchors or
 * embeds. This avoids duplicating tags or moving their attributes. */
function sourceLinkRange(first: LocatedTextPatch, last: LocatedTextPatch, link: ExternalLink): SourceLinkPatch | undefined {
  if (enclosingAnchor(first.node) || enclosingAnchor(last.node)) return;
  const parents = new Set<HTML.Element>();
  for (let node = first.node.parentNode; node && 'tagName' in node; node = node.parentNode) parents.add(node);
  let parent = last.node.parentNode;
  while (parent && 'tagName' in parent && !parents.has(parent)) parent = parent.parentNode;
  if (!parent || !('tagName' in parent)) return;
  const edge = (node: HTML.TextNode, offset: number, side: 'from' | 'to') => {
    for (let owner = node.parentNode; owner !== parent; owner = owner.parentNode) {
      if (!owner || !('tagName' in owner)) return;
      const start = owner.sourceCodeLocation?.startTag, end = owner.sourceCodeLocation?.endTag;
      if (!start || !end || offset !== (side === 'from' ? start.endOffset : end.startOffset)) return;
      offset = side === 'from' ? start.startOffset : end.endOffset;
    }
    return offset;
  };
  const from = edge(first.node, first.from, 'from'), to = edge(last.node, last.to, 'to');
  if (from === undefined || to === undefined) return;
  const allowed = (node: HTML.ChildNode): boolean => {
    if (!('tagName' in node)) return true;
    const location = node.sourceCodeLocation;
    if (!location) return false;
    if (location.endOffset <= from || location.startOffset >= to) return true;
    return node.namespaceURI === 'http://www.w3.org/1999/xhtml' && sourceLinkInline.test(node.tagName)
      && !!location.startTag && !!location.endTag && location.startOffset >= from && location.endOffset <= to
      && !node.attrs.some(({ name }) => name === 'tabindex' || name === 'contenteditable')
      && node.childNodes.every(allowed);
  };
  if (parent.childNodes.every(allowed)) return { path: first.path, from, to, link };
}

/** Changing a destination should keep the authored anchor and all its children.
 * Only the whole visible label can redirect an existing XHTML anchor. */
function patchLinkDestinations(
  source: string, located: readonly LocatedTextPatch[], targetAllowed: boolean,
): Patch[] {
  const groups = new Map<HTML.Element, { path: string; update: LinkUpdate; matches: LocatedTextPatch[] }>();
  for (const match of located) {
    const addedLink = match.fragments.some(({ format }) => format?.add.some(addition => typeof addition !== 'string'));
    const update = match.fragments.find(({ format }) => format?.link)?.format?.link;
    if (!addedLink && !update) continue;
    const anchor = enclosingAnchor(match.node);
    if (addedLink && anchor) throw Error('The new link overlaps an existing source anchor.');
    if (!update) continue;
    if (!anchor || !same(sourceExternalLink(anchor), update.previous)) throw Error('The original external link could not be identified.');
    if (match.fragments.some(({ format }) => !same(format?.link, update))) {
      throw Error('Select the whole external link to change its destination in the original layout.');
    }
    const existing = groups.get(anchor);
    if (!existing) groups.set(anchor, { path: match.path, update, matches: [match] });
    else {
      if (!same(existing.update, update)) throw Error('Choose one destination for the original external link.');
      existing.matches.push(match);
    }
  }

  const patches: Patch[] = [];
  for (const [anchor, { path, update, matches }] of groups) {
    const start = anchor.sourceCodeLocation?.startTag;
    if (!start || !anchor.sourceCodeLocation?.endTag) throw Error('The original external link has no complete XHTML tags.');
    const ranges = new Map<HTML.TextNode, LocatedTextPatch[]>();
    for (const match of matches) {
      const pieces = ranges.get(match.node);
      if (pieces) pieces.push(match);
      else ranges.set(match.node, [match]);
    }
    const covered = (node: HTML.ChildNode): boolean => {
      if ('tagName' in node) {
        return sourceLinkInline.test(node.tagName) && node.childNodes.every(covered);
      }
      if (!('value' in node)) return true;
      const location = node.sourceCodeLocation;
      if (!location) return whiteText.test(node.value);
      let cursor = location.startOffset;
      for (const { from, to } of (ranges.get(node) ?? []).sort((a, b) => a.from - b.from)) {
        if (!whiteText.test(source.slice(cursor, from))) return false;
        cursor = to;
      }
      return whiteText.test(source.slice(cursor, location.endOffset));
    };
    if (!anchor.childNodes.every(covered)) throw Error('Select the whole external link to change its destination in the original layout.');

    let additions = '';
    const replaceAttribute = (name: string, value: string) => {
      const attr = anchor.sourceCodeLocation?.attrs?.[name];
      const markup = `${name}="${escapeAttribute(value)}"`;
      if (attr) patches.push({ path, from: attr.startOffset, to: attr.endOffset, insert: markup });
      else additions += ' ' + markup;
    };
    const { previous, next } = update;
    if (previous.href !== next.href) replaceAttribute('href', next.href);
    if (previous.title !== next.title) replaceAttribute('title', next.title);
    if (previous.target !== next.target) {
      linkTargetAttribute(next.target, targetAllowed);
      if (targetAllowed) {
        replaceAttribute('target', next.target);
        if (next.target === '_blank') {
          const rel = (anchorAttribute(anchor, 'rel') ?? '').split(/\s+/u).filter(Boolean);
          for (const token of ['noopener', 'noreferrer']) if (!rel.includes(token)) rel.push(token);
          replaceAttribute('rel', rel.join(' '));
        }
      } else if (anchor.sourceCodeLocation?.attrs?.target) {
        const attr = anchor.sourceCodeLocation.attrs.target;
        patches.push({ path, from: attr.startOffset, to: attr.endOffset, insert: '' });
      }
    }
    if (additions) patches.push({ path, from: start.endOffset - 1, to: start.endOffset - 1, insert: additions });
  }
  return patches;
}

// Put verified chart blocks back into the same order as the XHTML so the
// regular table, image and text checks can run against the original markup.
async function chartLayout(before: NodeJSON, after: NodeJSON, pictures: NodeJSON[], replacements: Set<NodeJSON>) {
  const charts = (body: NodeJSON) => body.content?.filter(block => block.type === 'bar_chart') ?? [];
  const originals = charts(before), updated = charts(after);
  if (originals.length !== pictures.length || updated.length !== pictures.length)
    throw Error('Use Export EPUB to add or remove charts.');
  const images = pictures.slice();
  let root: ReturnType<typeof schema.nodeFromJSON> | undefined;
  for (const [index, chart] of updated.entries()) {
    if (same(originals[index], chart)) continue;
    const warnings: string[] = [];
    const image = await renderChartPicture(schema.nodeFromJSON(chart), root ??= schema.nodeFromJSON(after), warnings);
    if (warnings.length) throw Error(warnings.join(' ') + ' Use Export EPUB.');
    images[index] = image.toJSON();
    replacements.add(images[index]);
  }
  function expand(body: NodeJSON, items: NodeJSON[]) {
    let index = 0;
    return { ...body, content: body.content?.flatMap(block => block.type === 'bar_chart'
      ? [...(block.content ?? []), items[index++]] : [block]) };
  }
  return { before: expand(before, pictures), after: expand(after, images) };
}

interface IllustrationEdit {
  chart?: string;
  original: string;
  image?: string;
  alt?: string;
  title?: string;
  caption?: { before: string; after: string; direct: boolean; runs?: readonly NodeJSON[] };
  width?: string;
  height?: string;
  align?: 'left' | 'center' | 'right';
  independentCaption?: boolean;
}

interface IllustrationPlan {
  count: number;
  edits: Map<number, IllustrationEdit>;
}

// A single reading file can supply several Studio sections. Count every image
// in file order, including unedited uses of the same underlying resource.
function illustrationHref(path: string, resource: string) {
  const base = path.split('/').slice(0, -1), target = resource.split('/');
  let common = 0;
  while (common < base.length && base[common] === target[common]) common++;
  return '../'.repeat(base.length - common) + target.slice(common).map(encodeURIComponent).join('/');
}

// Match existing figures by source before the positional replacement pass.
// Never interpret a replacement or a repeated source as a new illustration.
function basicCaptionRun(child: NodeJSON) {
  return (child.type === 'text' || child.type === 'hard_break')
    && !child.marks?.some(mark => !editableFormat(mark));
}

function addedFigures(before: NodeJSON, after: NodeJSON, additions: ParagraphAddition[], resources: Map<string, string>) {
  const originals = before.content?.filter(node => node.type === 'image_super') ?? [];
  const blocks = after.content ?? [];
  if (blocks.filter(node => node.type === 'image_super').length <= originals.length) return after;
  const sources = new Set(originals.map(node => node.attrs?.src));
  let index = 0;
  const content = blocks.filter((figure, position) => {
    if (figure.type !== 'image_super') return true;
    const src = figure.attrs?.src;
    if (sources.has(src)) {
      if (originals[index++]?.attrs?.src !== src) throw Error('Use Export EPUB for reordered or repeated illustrations.');
      return true;
    }
    const previous = modelParagraphKey(blocks[position - 1]), next = modelParagraphKey(blocks[position + 1]);
    if (!previous || !next || additions.length >= 64 || !isBookIllustration(src) || figure.attrs?.srcset || figure.attrs?.sizes
      || figure.content?.some(child => !basicCaptionRun(child))) {
      throw Error('Use Export EPUB or insert a local illustration with basic caption formatting between two paragraphs.');
    }
    resources.set(src, '');
    additions.push({ previous, next, markup: '', figure });
    return false;
  });
  if (index !== originals.length) throw Error('Use Export EPUB when replacing and adding illustrations together.');
  return { ...after, content };
}

function figureMarkup(figure: NodeJSON, src: string) {
  const node = schema.nodeFromJSON({ ...figure, attrs: { ...figure.attrs, src } });
  const html = inlineXHTML(HTMLExporter.export(schema.node('doc', {}, [node]), { document: false }).trim())
    .replace(/<img\b[^>]*>/u, tag => tag.replace(/ (?:loading|decoding)="[^"]*"/gu, '').slice(0, -1) + '/>');
  if (invalidXMLText.test(html)) throw Error('An illustration cannot be written to the original XHTML.');
  return html;
}

function planIllustrations(before: NodeJSON, after: NodeJSON, plan: IllustrationPlan, resources: Map<string, string>,
  replacements: Set<NodeJSON>, shared: Set<unknown>) {
  const images: NodeJSON[] = [];
  const isImage = (node: NodeJSON) => node.type === 'image_super' || node.type === 'inline_image';
  const scan = (node: NodeJSON) => {
    if (isImage(node)) images.push(node);
    node.content?.forEach(scan);
  };
  scan(after);
  let index = 0;
  const visit = (node: NodeJSON): NodeJSON => {
    if (isImage(node)) {
      const position = plan.count++, next = images[index++];
      if (!next || node.type !== next.type || !node.attrs || !next.attrs) return node;
      const { src, alt, title, caption } = node.attrs;
      const { src: image, alt: label, title: tooltip, caption: description } = next.attrs;
      const { width, height, align } = next.attrs;
      const resized = width !== node.attrs.width || height !== node.attrs.height || align !== node.attrs.align;
      // Editing the textarea beneath an image promotes a plain caption into
      // an editable text child. Preserve that representation when reopening.
      const direct = node.type === 'image_super' && !node.content?.length && !!next.content?.length
        && next.content.every(basicCaptionRun) && description === '';
      if (typeof src !== 'string' || (!resized && !direct && src === image && alt === label && title === tooltip && caption === description)) return node;
      const edit: IllustrationEdit = { original: src };
      if (resized) {
        if (!isImageSize(width) || !isImageSize(height)) throw Error('Invalid image size for EPUB export.');
        if (align !== 'left' && align !== 'right' && align !== 'center') throw Error('Invalid image alignment.');
        if (height !== node.attrs.height) edit.height = String(height);
        if (width !== node.attrs.width || align !== node.attrs.align) {
          edit.width = String(width);
          if (node.type === 'image_super') {
            edit.align = align;
            edit.independentCaption = node.attrs.captionLayout !== undefined;
          } else if (align !== node.attrs.align) throw Error('Inline images follow their paragraph alignment.');
        }
      }
      if (src !== image) {
        if (!isBookIllustration(image)) throw Error('Choose a JPEG, PNG, GIF or WebP up to 4 MiB for original-layout image replacement.');
        if (replacements.has(next) && !shared.has(src)) edit.chart = image;
        else {
          edit.image = image;
          resources.set(image, '');
        }
      }
      if (alt !== label) {
        if (typeof label !== 'string' || /[\r\n\t]/u.test(label)) throw Error('Enter single-line alternative text for original-layout export.');
        edit.alt = label;
      }
      if (title !== tooltip) {
        if (typeof tooltip !== 'string' || /[\r\n\t]/u.test(tooltip)) throw Error('Enter a single-line image title for original-layout export.');
        edit.title = tooltip;
      }
      if (direct || caption !== description) {
        if (node.content?.length || typeof caption !== 'string' || typeof description !== 'string') {
          throw Error('Edit the formatted caption directly beneath the image.');
        }
        const runs = direct ? next.content : undefined;
        edit.caption = { before: caption, after: runs ? runs.map(run => run.text).join('') : description, direct, runs };
      }
      plan.edits.set(position, edit);
      return { ...node, ...(direct && { content: next.content }), attrs: {
        ...node.attrs, src: image, alt: label, title: tooltip, ...(resized && { width, height, align }),
        ...(edit.caption && { caption: description }),
      } };
    }
    if (!node.content) return node;
    const content = node.content.map(visit);
    return content.some((child, i) => child !== node.content![i]) ? { ...node, content } : node;
  };
  const result = visit(before);
  if (index !== images.length) throw Error('Use Export EPUB when adding or removing illustrations.');
  return result;
}

function captionMarkup(xml: string, targetAllowed: boolean, runs?: readonly NodeJSON[]) {
  if (!runs || (runs.length === 1 && runs[0].type === 'text' && !runs[0].marks?.length)) return xml;
  // Resolve mark boundaries after the text edit so unchanged entities keep their original spelling.
  const { offsets } = sourceText(xml, false);
  let position = 0;
  return runs.map(run => {
    if (run.type === 'hard_break') return '<br/>';
    const from = offsets[position];
    position += run.text!.length;
    const to = offsets[position];
    if (from === undefined || to === undefined) throw Error('Use Export EPUB for this caption formatting.');
    return wrapInlineFormats(xml.slice(from, to), (run.marks ?? []).map(mark => editableFormat(mark)!), targetAllowed);
  }).join('');
}

function captionPatch(
  path: string, source: string, image: HTML.Element, { before, after, runs }: NonNullable<IllustrationEdit['caption']>, targetAllowed: boolean,
): Patch {
  const figure = image.parentNode;
  const unsupported = () => Error('Use Export EPUB for a caption without a single editable XHTML figure.');
  if (!figure || !('tagName' in figure) || figure.tagName !== 'figure' || !figure.sourceCodeLocation?.endTag) throw unsupported();
  const captions = figure.childNodes.filter((child): child is HTML.Element => 'tagName' in child && child.tagName === 'figcaption');
  if (!captions.length && !before) {
    const end = figure.sourceCodeLocation.endTag.startOffset;
    return { path, from: end, to: end, insert: '<figcaption>' + captionMarkup(escapeText(after), targetAllowed, runs) + '</figcaption>' };
  }
  const caption = captions[0];
  const tag = caption?.sourceCodeLocation;
  if (captions.length !== 1 || !tag?.startTag || !tag.endTag || caption.childNodes.length > 1
    || caption.childNodes.some(child => !('value' in child))) throw unsupported();
  // Patch only the changed characters. The caption can be a link target and
  // unchanged XML entities can carry spelling worth retaining.
  const start = tag.startTag.endOffset;
  const raw = sourceText(source.slice(start, tag.endTag.startOffset), false);
  if (before !== raw.text) throw unsupported();
  const { from, to, updatedTo } = textChange(before, after);
  const left = raw.offsets[from], right = raw.offsets[to];
  if (left === undefined || right === undefined) throw unsupported();
  const insert = escapeText(after.slice(from, updatedTo));
  if (!runs) return { path, from: start + left, to: start + right, insert };
  const xml = source.slice(start, start + left) + insert + source.slice(start + right, tag.endTag.startOffset);
  return { path, from: start, to: tag.endTag.startOffset, insert: captionMarkup(xml, targetAllowed, runs) };
}

function illustrationPatches(
  path: string, source: string, elements: HTML.Element[], plan: IllustrationPlan,
  resources: Map<string, string>, archive: Record<string, Uint8Array>, targetAllowed: boolean,
): Patch[] {
  const mismatch = () => Error('An illustration could not be matched safely to the original XHTML. Use Export EPUB.');
  if (elements.length !== plan.count) throw mismatch();
  const patches: Patch[] = [];
  for (const [index, edit] of plan.edits) {
    const element = elements[index], tag = element.sourceCodeLocation?.startTag;
    const src = element.attrs.find(attr => attr.name === 'src')?.value;
    const key = src && epubPreviewAddress(path, src)?.path;
    const bytes = key && archive[key];
    if (!tag || !bytes || !edit.original.startsWith('data:image/')) throw mismatch();
    const original = atob(edit.original.slice(edit.original.indexOf(',') + 1));
    if (bytes.length !== original.length || !bytes.every((byte, i) => byte === original.charCodeAt(i))) throw mismatch();
    const additions = new Map<HTML.Element, string>();
    const write = (target: HTML.Element, name: string, value: string) => {
      const attr = target.sourceCodeLocation?.attrs?.[name];
      if (!attr) {
        if (name === 'src') throw mismatch();
        additions.set(target, (additions.get(target) ?? '') + ' ' + name + '="' + escapeAttribute(value) + '"');
        return;
      }
      const quote = source[attr.endOffset - 1];
      if (quote !== '"' && quote !== "'") throw mismatch();
      const start = source.indexOf(quote, attr.startOffset);
      if (start >= attr.endOffset - 1) throw mismatch();
      const insert = escapeAttribute(value).replaceAll("'", '&apos;');
      if (name === 'style') {
        patches.push({ path, from: attr.endOffset - 1, to: attr.endOffset - 1, insert: ';' + insert });
      } else {
        patches.push({ path, from: start + 1, to: attr.endOffset - 1, insert });
      }
    };
    if (edit.chart) {
      const png = decodeBase64(edit.chart.slice(edit.chart.indexOf(',') + 1));
      if (!key || !png || !/\.png$/iu.test(key)) throw mismatch();
      archive[key] = png;
    }
    if (edit.image) {
      if (element.attrs.some(attr => attr.name === 'srcset') ||
        (element.parentNode && 'tagName' in element.parentNode && element.parentNode.tagName === 'picture')) {
        throw Error('Use Export EPUB to replace a responsive picture with alternate image sources.');
      }
      write(element, 'src', illustrationHref(path, resources.get(edit.image)!));
    }
    if (edit.alt !== undefined) write(element, 'alt', edit.alt);
    if (edit.title !== undefined) write(element, 'title', edit.title);
    const styles: string[] = [];
    if (edit.align || edit.caption?.direct) {
      const figure = element.parentNode;
      if (!figure || !('tagName' in figure) || figure.tagName !== 'figure') {
        throw Error('Use Export EPUB for an image without an original figure wrapper.');
      }
      if (edit.caption?.direct) write(figure, 'data-fountain-rich-caption', 'true');
      if (edit.align) {
        const left = edit.align === 'left' ? '0' : 'auto', right = edit.align === 'right' ? '0' : 'auto';
        const placement = 'width:' + edit.width + ';max-width:100%;margin-left:' + left + ';margin-right:' + right;
        write(figure, 'data-align', edit.align);
        if (edit.independentCaption) styles.push('display:block', placement);
        else {
          write(figure, 'style', placement);
          styles.push('width:100%');
        }
      }
    } else if (edit.width) styles.push('width:' + edit.width);
    if (edit.height) styles.push('height:' + edit.height);
    if (styles.length) write(element, 'style', styles.join(';'));
    for (const [target, insert] of additions) {
      const start = target.sourceCodeLocation?.startTag;
      if (!start) throw mismatch();
      const end = start.endOffset - (source[start.endOffset - 2] === '/' ? 2 : 1);
      patches.push({ path, from: end, to: end, insert });
    }
    if (edit.caption) patches.push(captionPatch(path, source, element, edit.caption, targetAllowed));
  }
  return patches;
}

// One reading file can be split across several Studio sections. Count
// occurrences in original reading order, including unchanged sections.
interface EquationGroup {
  total: number;
  seen: number;
  edits: Map<number, EquationEdit>;
}

const equationKey = (latex: unknown, label: unknown) => JSON.stringify([latex, label]);

interface EquationEdit {
  before: NodeJSON;
  after: NodeJSON;
  section: number;
  ordinal: number;
  group: EquationGroup;
  match?: HTML.Element;
  expression?: ReturnType<typeof readMathML>['expression'];
}

function equations(body: NodeJSON) {
  const result: NodeJSON[] = [];
  function visit(node: NodeJSON) {
    if (node.type === 'inline_math' || node.type === 'math_block') result.push(node);
    else node.content?.forEach(visit);
  }
  visit(body);
  return result;
}

// Leave placement, marks and paragraph layout to the ordinary structural diff.
function planEquations(body: NodeJSON, updated: NodeJSON, section: number, edits: EquationEdit[], groups: Map<string, EquationGroup>) {
  const originals = equations(body);
  if (!originals.length) return body;
  const revised = equations(updated);
  if (originals.length !== revised.length) return body;
  const changes = new Map<NodeJSON, NodeJSON>();
  originals.forEach((before, ordinal) => {
    const key = equationKey(before.attrs?.latex, before.attrs?.ariaLabel);
    const group = groups.get(key) ?? { total: 0, seen: 0, edits: new Map<number, EquationEdit>() };
    groups.set(key, group);
    const occurrence = group.total++;
    const after = revised[ordinal];
    if (before.type !== after.type || same(before, after)) return;
    const { latex, ariaLabel, expression, ...rest } = after.attrs ?? {};
    const { latex: previous, ariaLabel: _label, expression: old, ...others } = before.attrs ?? {};
    if (!same(rest, others) || !same(before.marks, after.marks)
      || (latex === previous ? !same(expression, old) : expression !== undefined)) return;
    if (edits.length >= 128) throw Error('Too many equation edits in one reading file. Use Export EPUB instead.');
    const edit = { before, after, section, ordinal, group };
    group.edits.set(occurrence, edit);
    edits.push(edit);
    changes.set(before, after);
  });
  const project = (node: NodeJSON): NodeJSON => changes.get(node)
    ?? (node.content ? { ...node, content: node.content.map(project) } : node);
  return changes.size ? project(body) : body;
}

function equationWrapper(node: HTML.Element) {
  const parent = node.parentNode;
  return parent && 'tagName' in parent && mathAttribute(parent, 'data-fountain-math') ? parent : undefined;
}

async function equationPatches(path: string, edits: EquationEdit[]): Promise<Patch[]> {
  const changes: Patch[] = [];
  const unsafe = () => Error('This equation cannot be updated safely in the original XHTML. Use Export EPUB instead.');
  let characters = 0;
  for (const edit of edits) {
    const node = edit.match;
    const location = node?.sourceCodeLocation;
    if (!node || edit.group.seen !== edit.group.total || !location?.startTag || !location.endTag) throw unsafe();
    const wrapper = equationWrapper(node);
    const { latex, ariaLabel } = edit.after.attrs!;
    if (typeof latex !== 'string' || typeof ariaLabel !== 'string') throw unsafe();
    const update = (element: HTML.Element, name: string, value: string) => {
      if (mathAttribute(element, name) === value) return;
      const attr = element.sourceCodeLocation?.attrs?.[name];
      if (!attr) throw unsafe();
      changes.push({ path, from: attr.startOffset, to: attr.endOffset, insert: name + '="' + escapeAttribute(value) + '"' });
    };
    if (wrapper) {
      // Studio reads the wrapper, while EPUB readers use the child MathML.
      // Only rewrite a pair whose current source and labels agree.
      const previous = edit.before.attrs!;
      const kind = edit.before.type === 'inline_math' ? 'inline' : 'block';
      if (mathAttribute(wrapper, 'data-fountain-math') !== kind || mathAttribute(node, 'display') !== kind
        || wrapper.childNodes.length !== 1 || mathAttribute(wrapper, 'data-latex') !== previous.latex
        || mathAttribute(wrapper, 'aria-label') !== (previous.ariaLabel || 'Math expression: ' + previous.latex)
        || mathAttribute(node, 'alttext') !== (previous.ariaLabel || previous.latex)) throw unsafe();
      update(wrapper, 'data-latex', latex);
      update(wrapper, 'data-math-aria-label', ariaLabel);
      update(wrapper, 'aria-label', ariaLabel || 'Math expression: ' + latex);
      update(node, 'alttext', ariaLabel || latex);
    } else if (ariaLabel !== edit.before.attrs?.ariaLabel) {
      const names = ['alttext', 'aria-label'].filter(name => mathAttribute(node, name) !== undefined);
      if (names.length === 2 && mathAttribute(node, 'alttext') !== mathAttribute(node, 'aria-label')) throw unsafe();
      if (!names.length) {
        const from = location.startTag.endOffset - 1;
        changes.push({ path, from, to: from, insert: ' alttext="' + escapeAttribute(ariaLabel) + '"' });
      }
      for (const name of names) update(node, name, ariaLabel);
    }
    if (latex === edit.before.attrs?.latex) continue;
    // A source correction replaces the presentation subtree. Never discard
    // foreign annotations, comments or unsupported styling as a side effect.
    let annotations = 0;
    const replaceable = (child: HTML.ChildNode): boolean => {
      if (!('tagName' in child)) return child.nodeName === '#text';
      if (child.tagName === 'annotation-xml') return false;
      if (child.tagName === 'annotation' && (++annotations > 1 || child.attrs.length !== 1 ||
        !/^(application|text)\/x-tex$/iu.test(mathAttribute(child, 'encoding') ?? ''))) return false;
      return child.childNodes.every(replaceable);
    };
    characters += latex.length;
    if (characters > 128_000 || readMathML(node).presentationLost || !node.childNodes.every(replaceable)) throw unsafe();
    const display = mathAttribute(node, 'display') === 'block';
    const { compileTeXForDOCX } = await import('../mathjax-docx');
    try {
      const expression = compileTeXForDOCX(latex, display);
      const markup = writeMathML(expression, latex, ariaLabel, display, escapeAttribute);
      const insert = markup.slice(markup.indexOf('>') + 1, markup.lastIndexOf('</math>'));
      changes.push({ path, from: location.startTag.endOffset, to: location.endTag.startOffset, insert });
      // MathML collapses single-child rows emitted by the TeX compiler.
      const math = parseFragment(markup).childNodes[0];
      if (!math || !('tagName' in math)) throw unsafe();
      const projected = readMathML(math);
      if (projected.latex !== latex || !projected.expression) throw unsafe();
      if (wrapper) {
        const json = JSON.stringify(expression);
        if (json.length > 65_536) throw unsafe();
        update(wrapper, 'data-fountain-math-expression', json);
      }
      edit.expression = wrapper ? expression : projected.expression;
    } catch { throw unsafe(); }
  }
  return changes;
}

function chapterEdits() {
  return {
    equationEdits: [] as EquationEdit[], edits: [] as RangeEdit[], additions: [] as ParagraphAddition[], blankRemovals: [] as BlankRemoval[],
    removals: [] as ParagraphRemoval[], styles: [] as ParagraphStyleEdit[], boundaries: [] as ParagraphBoundary[],
  };
}

function findPatches(
  path: string, source: string, { equationEdits, edits, additions, blankRemovals, removals, styles, boundaries }: ReturnType<typeof chapterEdits>,
  targetAllowed: boolean, plan: IllustrationPlan, resources: Map<string, string>, archive: Record<string, Uint8Array>,
  stylesheets: ReadonlySet<string | undefined> | undefined, legacySpacing: boolean, sectionDirection?: string, printedTitle?: string,
): { changes: Patch[]; sourceLinks: ExternalLink[] } {
  const found = edits.map((): TextMatch => ({ priority: 0, count: 0 }));
  const paragraphEdits = new Map<string, { edit: RangeEdit; index: number }[]>();
  edits.forEach((edit, index) => {
    if (!edit.paragraph) return;
    const matches = paragraphEdits.get(edit.paragraph.key);
    if (matches && matches.length >= maxSearchCandidates) {
      throw Error('Too many changes share the same paragraph text. Use Export EPUB instead.');
    }
    if (matches) matches.push({ edit, index });
    else paragraphEdits.set(edit.paragraph.key, [{ edit, index }]);
  });
  const sourceNeedsParagraphs = paragraphEdits.size > 0 || styles.length > 0;
  const added = additions.map(() => [] as Patch[]);
  const blanks = blankRemovals.map(() => [] as (Patch[] | null)[]);
  const removed = removals.map(() => [] as (Patch[] | null)[]);
  const styled = styleTargets(styles);
  const structural = boundaries.map(() => [] as { context: boolean; patches?: Patch[] }[]);
  const images: HTML.Element[] = [];
  type Passage = { node: HTML.Element; key: string };
  type SourceText = { node: HTML.TextNode; paragraph?: Passage; inFootnote: boolean };
  const textNodes: SourceText[] = [];
  const matchText = ({ node, paragraph, inFootnote }: SourceText,
    candidates: readonly { edit: RangeEdit; index: number }[], fallback = false) => {
    const text = collapse(node.value);
    const { startOffset, endOffset } = node.sourceCodeLocation!;
    let raw: ReturnType<typeof sourceText> | undefined;
    for (const { index, edit } of candidates) {
      if (fallback && paragraph && paragraph.key === edit.paragraph?.key) continue;
      if (edit.paragraphOffset !== undefined || edit.inFootnote && !inFootnote) continue;
      const start = text.indexOf(edit.lookup);
      if (start < 0) continue;
      // Prefer the full original paragraph and use readable neighbors to
      // distinguish repeated paragraphs. A tie at the best match is unsafe.
      const priority = matchPriority(edit, inFootnote, paragraph?.key === edit.paragraph?.key ? paragraph?.node : undefined);
      const match = recordTextMatch(found, index, priority, text.indexOf(edit.lookup, start + 1) >= 0 ? 2 : 1);
      if (match) {
        const patch = locateTextPatch(path, source, node, start, edit,
          raw ??= sourceText(source.slice(startOffset, endOffset)));
        if (patch) match.patches = [patch];
      }
    }
  };
  const changedGroups = new Map(equationEdits.map(({ before, group }) =>
    [equationKey(before.attrs?.latex, before.attrs?.ariaLabel), group]));
  const visit = (node: HTML.Node, paragraph?: Passage, inFootnote = false, position = 0) => {
    if (equationEdits.length && 'tagName' in node && node.tagName === 'math') {
      const info = readMathML(node);
      const wrapper = equationWrapper(node);
      const label = wrapper ? mathAttribute(wrapper, 'data-math-aria-label') : info.label;
      const group = changedGroups.get(equationKey(info.latex, label));
      if (group) {
        const edit = group.edits.get(group.seen++);
        if (edit) edit.match = node;
      }
    }
    if ('tagName' in node && ignored.has(node.tagName)) return;
    if (!inFootnote && 'tagName' in node && sourceFootnote(node)) inFootnote = true;
    if (plan.edits.size && 'tagName' in node && node.tagName === 'img') images.push(node);
    // Inline list contents become a paragraph on import. A repeated run
    // (often indentation after a break) needs the full item for exact offsets.
    // Wrapped paragraphs are already handled below. Never patch list structure.
    if (paragraphEdits.size && 'tagName' in node && node.tagName === 'li'
      && node.childNodes.every(child => !('tagName' in child) || /^(?:span|a|em|strong|b|i|u|s|br|sub|sup|code|bdi)$/u.test(child.tagName))) {
      const key = paragraphKey('p', sourceVisibleText(node));
      const candidates = key ? paragraphEdits.get(key)?.filter(({ edit }) => edit.paragraphOffset !== undefined) : undefined;
      if (candidates?.length) locateTextAcrossSpans(path, source, node, inFootnote, candidates, found);
    }
    if (sourceNeedsParagraphs && 'tagName' in node && paragraphTag.test(node.tagName)) {
      const originalKey = sourceParagraphKey(node, false);
      // Import promotes the centered opening paragraph to a heading. Match
      // its full text before looking for loose runs in later captions.
      const key = printedTitle && originalKey === paragraphKey('p', printedTitle)
        ? paragraphKey('h1', printedTitle) : originalKey;
      if (originalKey) printedTitle = undefined;
      paragraph = key ? { node, key } : undefined;
      const candidates = key && paragraphEdits.get(key);
      if (candidates) locateTextAcrossSpans(path, source, node, inFootnote, candidates, found);
      if (key) styled.visit(key, node, position);
    }
    if ('tagName' in node && ((paragraphContainer.test(node.tagName) || node.tagName === 'blockquote')
      && (additions.length || blankRemovals.length || removals.length || boundaries.length))) {
      const siblings = node.childNodes.filter(child => 'tagName' in child || 'value' in child && child.value.trim());
      const keys = siblings.map(child => 'tagName' in child ? sourceParagraphKey(child) : undefined);
      if (node.tagName !== 'blockquote') {
        if (additions.length) locateAdditions(siblings, keys, path, source, additions, added);
        if (blankRemovals.length) locateBlankRemovals(siblings, keys, path, blankRemovals, blanks);
      }
      if (removals.length) locateParagraphRemovals(siblings, keys, path, source, removals, removed);
      boundaries.forEach((change, index) => {
        const target = 'split' in change ? [change.split] : change.join;
        keys.forEach((key, position) => {
          if (key !== target[0] || !target.every((entry, offset) => {
            if (entry !== breakKey) return keys[position + offset] === entry;
            const child = siblings[position + offset];
            return child && 'tagName' in child && child.tagName === 'hr'
              && child.attrs.some(attr => attr.name === 'data-fountain-page-break' && attr.value === 'true');
          })) return;
          const end = position + target.length;
          const context = Boolean(change.previous || change.next)
            && (!change.previous || change.previous === keys[position - 1]) && (!change.next || change.next === keys[end]);
          structural[index].push({ context, patches: paragraphBoundaryPatches(path, source, siblings.slice(position, end), change) });
        });
      });
    }
    if (edits.length && 'value' in node && node.sourceCodeLocation) {
      const entry = { node, paragraph, inFootnote };
      const candidates = paragraph && paragraphEdits.get(paragraph.key);
      if (candidates) matchText(entry, candidates);
      textNodes.push(entry);
    }
    if ('childNodes' in node) node.childNodes.forEach((child, index) => visit(child, paragraph, inFootnote, index));
  };
  const document = parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: false });
  const root = document.childNodes.find(node => 'tagName' in node && node.tagName === 'html');
  const body = root && 'childNodes' in root && root.childNodes.find(node => 'tagName' in node && node.tagName === 'body');
  if (body) visit(body);
  // Same-context paragraph matches outrank every loose text hit. Only
  // unmatched edits need a bounded second pass over the whole reading file.
  const fallback = edits.flatMap((edit, index) =>
    edit.paragraphOffset === undefined && found[index].priority <= 3 ? [{ edit, index }] : []);
  if (fallback.length > maxSearchCandidates) {
    throw Error('Too many edits lack matching source paragraphs. Use Export EPUB instead.');
  }
  if (fallback.length) for (const entry of textNodes) matchText(entry, fallback, true);
  const imageChanges = plan.edits.size ? illustrationPatches(path, source, images, plan, resources, archive, targetAllowed) : [];
  const spanLinks: Patch[] = [], sourceLinks: ExternalLink[] = [];
  const located = found.flatMap(({ patches, count }, index) => {
    const edit = edits[index];
    if (!patches && count === 1 && 'format' in edit && addedLinkOnly(edit.format)) {
      throw Error('The new link would cross an XHTML tag that must stay intact. Select complete styled spans or use Export EPUB.');
    }
    if (!patches || count !== 1) throw Error('A text edit could not be matched uniquely to the original XHTML.');
    if (Array.isArray(patches)) return patches;
    const { path, from, to, link } = patches;
    sourceLinks.push(link);
    spanLinks.push({ path, from, to, insert: wrapInlineFormats(source.slice(from, to), [link], targetAllowed) });
    return [];
  });
  if (added.some((matches, index) => additions[index].figure && matches.length !== 1))
    throw Error('An added illustration could not be placed uniquely in the original XHTML. Use Export EPUB instead.');
  if (added.some(matches => matches.length !== 1)) throw Error('An added paragraph, heading or page break could not be placed uniquely in the original XHTML. Use Export EPUB instead.');
  if (blanks.some(matches => matches.length !== 1 || !matches[0])) throw Error('A blank paragraph could not be removed uniquely from the original XHTML.');
  if (removed.some((matches, i) => removals[i].keys[0] === breakKey && (matches.length !== 1 || !matches[0]))) {
    throw Error('A page break could not be removed safely from the original XHTML. Use Export EPUB instead.');
  }
  if (removed.some(matches => matches.length !== 1 || !matches[0])) {
    throw Error('A deleted paragraph could not be removed safely from the original XHTML. It may repeat or contain a bookmark, internal link, comment, or specialized markup.');
  }
  // Match each edited edge to the property that supplied its imported
  // spacing. A single paragraph can use a top margin and bottom padding.
  const margins = new Map<HTML.Element, Set<string>>();
  const spacingTargets = new Set(styles.filter(edit => edit.style.includes('padding-')).map(edit => styled.resolve(edit)));
  if (spacingTargets.size && stylesheets && body && 'tagName' in body && root && 'childNodes' in root) {
    const head = root.childNodes.find((node): node is HTML.Element => 'tagName' in node && node.tagName === 'head');
    const sources = epubStyleSources(head, href => {
      const key = epubPreviewAddress(path, href)?.path;
      const file = key && stylesheets.has(key) && archive[key];
      if (!file || file.length > epubStylesheetLimit) return;
      try { return new TextDecoder('utf-8', { fatal: true }).decode(file); }
      catch { return undefined; } // Ignore unreadable stylesheets as on import.
    });
    visitEPUBStyles(body, sources, (element, rules) => {
      if (!spacingTargets.has(element)) return;
      const edges = ['top', 'bottom'].filter(edge => {
        const padding = rules.get('padding-' + edge);
        // A zero padding reset must leave the publisher's active margin editable.
        return padding ? rules.has(edge) && Number.parseFloat(padding.value) === 0 : !legacySpacing || rules.has(edge);
      });
      if (edges.length) margins.set(element, new Set(edges));
    });
  }
  const formatted = styles.flatMap(edit => {
    const node = styled.resolve(edit);
    const patches = node && paragraphStylePatches(path, source, node, edit, margins.get(node), sectionDirection);
    if (!patches) {
      const type = edit.direction !== undefined ? 'direction' : edit.tag ? 'or heading' : edit.explicitLeft === undefined ? 'spacing' : 'alignment';
      throw Error(`A paragraph ${type} edit could not be matched uniquely to the original XHTML.`);
    }
    return patches;
  });
  const boundariesPatched = structural.flatMap(matches => {
    const candidates = matches.length === 1 ? matches : matches.filter(match => match.context);
    if (candidates.length !== 1 || !candidates[0].patches) {
      throw Error('A paragraph split or join could not be matched safely to the original XHTML. Use Export EPUB for this edit.');
    }
    return candidates[0].patches;
  });
  const byText = new Map<HTML.TextNode, LocatedTextPatch[]>();
  for (const match of located) {
    const group = byText.get(match.node);
    if (group) group.push(match);
    else byText.set(match.node, [match]);
  }
  const textPatches = [...byText.values()].flatMap(matches => matches.some(match =>
    match.fragments.some(fragment => fragment.format?.remove.length))
    ? [patchInlineFormats(source, matches, targetAllowed)]
    : matches.map(({ path, from, to, fragments }) => ({
      path, from, to, insert: fragments.map(({ text, format }) => wrapInlineFormats(text, format?.add ?? [], targetAllowed)).join(''),
    })));
  // Replacing the first word on the new page can start at the exact
  // insertion point. Emit the paragraph boundary before the replacement.
  const separate: Patch[] = [];
  const splits = new Map(boundariesPatched.filter(patch => patch.from === patch.to).map(patch => [patch.from, patch]));
  for (const patch of textPatches) {
    const split = splits.get(patch.from);
    if (split && split.insert.includes(pageBreakMarkup)) {
      split.insert += patch.insert;
      split.to = patch.to;
      splits.delete(patch.from);
    } else separate.push(patch);
  }
  const links = patchLinkDestinations(source, located, targetAllowed);
  return {
    sourceLinks,
    changes: [...imageChanges, ...links, ...spanLinks, ...separate, ...added.flat(), ...blanks.flatMap(matches => matches[0] ?? []),
      ...removed.flatMap(matches => matches[0] ?? []), ...formatted, ...boundariesPatched],
  };
}

export function unpackOriginalEPUB(bytes: Uint8Array) {
  let expanded = 0;
  return unzipSync(bytes, { filter: file => {
    expanded += file.originalSize;
    if (expanded > maxExpandedEPUBBytes) throw Error('The original EPUB is too large to open with its layout intact.');
    return true;
  } });
}

type SectionSettings = { language?: string; direction?: string; illustratedTitle?: boolean };

// Edit only the effective XHTML declarations. Leave inner language switches,
// whitespace, namespace prefixes and unrelated attributes in the source.
function applySectionSettings(source: string, edits: SectionSettings, modern: boolean) {
  const doc = parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: false });
  const root = doc.childNodes.find((node): node is HTML.Element => 'tagName' in node && node.tagName === 'html');
  const body = root?.childNodes.find((node): node is HTML.Element => 'tagName' in node && node.tagName === 'body');
  const htmlTag = root?.sourceCodeLocation;
  const bodyTag = body?.sourceCodeLocation;
  if (!htmlTag?.startTag || !bodyTag?.startTag) throw Error('Missing XHTML section tags. Use Export EPUB for this section.');
  const patches: Omit<Patch, 'path'>[] = [];
  // Reopening a book and changing only its direction produces no paragraph
  // edits. Refresh only our paired declarations in passages inheriting dir.
  if (edits.direction !== undefined && body) {
    const pending = [...body.childNodes];
    while (pending.length) {
      const node = pending.pop()!;
      if (!('tagName' in node) || node.attrs.some(attr => attr.name === 'dir' && attr.value)) continue;
      for (const child of node.childNodes) pending.push(child);
      const attrs = node.sourceCodeLocation?.attrs;
      if (!attrs?.style || !(attrs['data-fountain-paragraph-layout'] || htmlTag.attrs?.[readerMarginMarker])) continue;
      const { startOffset: from, endOffset: to } = attrs.style;
      const raw = source.slice(from, to);
      const insert = refreshIndents(raw, edits.direction);
      if (insert !== raw) patches.push({ from, to, insert });
    }
  }
  for (const tag of [htmlTag, bodyTag]) {
    let append = '';
    const update = (names: string[], value: string, defaults: string[]) => {
      const declared = names.filter(name => tag.attrs?.[name]);
      const owner = names.some(name => bodyTag?.attrs?.[name]) ? bodyTag : htmlTag;
      if (value && owner !== tag) return;
      for (const name of declared) {
        const attr = tag.attrs![name];
        const raw = source.slice(attr.startOffset, attr.endOffset);
        const parts = /^([^=]+=\s*)(["'])([\s\S]*)\2$/u.exec(raw);
        if (!parts || !raw.startsWith(name)) throw Error('Unsupported XHTML attribute. Use Export EPUB for this section.');
        patches.push({ from: attr.startOffset, to: attr.endOffset,
          insert: value ? parts[1] + parts[2] + escapeAttribute(value) + parts[2] : '' });
      }
      if (value && !declared.length) for (const name of defaults) append += ` ${name}="${escapeAttribute(value)}"`;
    };
    if (edits.language !== undefined) update(['lang', 'xml:lang'], edits.language, modern ? ['lang', 'xml:lang'] : ['xml:lang']);
    if (edits.direction !== undefined) update(['dir'], edits.direction, ['dir']);
    if (tag === bodyTag && edits.illustratedTitle && !tag.attrs?.[illustratedTitleMarker])
      append += ' ' + illustratedTitleMarker + '="true"';
    if (append) patches.push({ from: tag.startTag!.endOffset - 1, to: tag.startTag!.endOffset - 1, insert: append });
  }
  for (const patch of patches.sort((a, b) => b.from - a.from)) {
    source = source.slice(0, patch.from) + patch.insert + source.slice(patch.to);
  }
  return source;
}

// Generated bookmark numbers follow the spine. Compare actual anchor locations
// and the destinations of links and contents entries after moving chapters.
function byDestination(state: ReturnType<typeof snapshot>) {
  const result = structuredClone(state);
  const anchors = new Map<string, string>();
  const links: NodeJSON[] = [];
  function visit(node: NodeJSON) {
    const id = node.attrs?.id;
    if (node.type === 'html_anchor' && typeof id === 'string' && id.startsWith('epub-bookmark-')) {
      if (anchors.has(id)) throw Error('Duplicate chapter bookmark. Use Export EPUB.');
      const key = 'anchor-' + anchors.size;
      anchors.set(id, key);
      node.attrs = { ...node.attrs, id: key };
    }
    if (node.marks?.length) links.push(node);
    node.content?.forEach(visit);
  }
  result.sections.forEach(section => visit(section.body));
  function destination(id: string) {
    const key = anchors.get(id);
    if (!key) throw Error('Missing chapter bookmark. Use Export EPUB.');
    return key;
  }
  for (const node of links) for (const mark of node.marks!) {
    const href = mark.attrs?.href;
    if (mark.type === 'link' && typeof href === 'string' && href.startsWith('#epub-bookmark-')) {
      mark.attrs = { ...mark.attrs, href: '#' + destination(href.slice(1)) };
    }
  }
  const contents = result.settings.contents;
  type Entries = NonNullable<typeof contents>['entries'];
  function resolve(entries: Entries): Entries {
    return entries.map(entry => {
      const children = resolve(entry.children);
      return entry.target ? { ...entry, children, target: destination(entry.target) } : { ...entry, children };
    });
  }
  if (contents) result.settings.contents = { ...contents, entries: resolve(contents.entries) };
  return result;
}

/** Patch and reopen the original EPUB before offering it as an edited edition. */
export async function prepareOriginalLayoutEPUB(book: Book, edition: 'edited' | 'imported' | 'repaired' | 'kindle-layout' = 'edited', skippedIllustration?: string) {
  const original = book.originalEPUB;
  if (!original) throw Error('This project has no original EPUB.');
  // Earlier Studio projects recorded the numbers without distinguishing
  // inner space. Compare those projects using their original representation.
  const hasInner = (node: NodeJSON): boolean => !!(node.attrs?.layout as ParagraphLayout | undefined)?.innerSpacing
    || !!node.content?.some(hasInner);
  const legacySpacing = !book.sections.some(section => hasInner(section.body));
  function projectLegacySpacing(node: NodeJSON) {
    const layout = node.attrs?.layout as ParagraphLayout | undefined;
    if (layout?.innerSpacing) {
      const { innerSpacing, ...previous } = layout;
      node.attrs = { ...node.attrs, layout: previous };
    }
    node.content?.forEach(projectLegacySpacing);
  }
  const read = async (bytes: Uint8Array<ArrayBuffer>, sourceLinks?: readonly ExternalLink[]) => {
    const copy = newBook();
    copy.title = original.name.replace(/\.epub$/i, '');
    const { chapters, packagePath, sectionPaths, chartPictures, inferredCover, generatedContents } = await readEPUB(new File([bytes], original.name, { type: mime }), copy, false);
    if (legacySpacing) copy.sections.forEach(section => projectLegacySpacing(section.body));
    return { state: snapshot(copy, sourceLinks), chapters, packagePath, sectionPaths, chartPictures, inferredCover, generatedContents,
      contents: copy.contents, openings: inReadingOrder(copy).map(openingBookmarks) };
  };
  const bytes = originalEPUBBytes(original);
  const source = await read(bytes);
  const { chapters: readingOrder, packagePath } = source;
  // Generated files have no writer, and several sections may share one XHTML file.
  // For shared files, use the opening bookmarks from the retained source.
  const sectionByFile = new Map<string, string>();
  const sectionByBookmark = new Map<string, string>();
  const mapSection = (id: string, index?: number) => {
    const path = index === undefined ? undefined : source.sectionPaths[index];
    if (!path || index === undefined) return;
    if (source.sectionPaths.indexOf(path) === source.sectionPaths.lastIndexOf(path)) sectionByFile.set(path, id);
    else for (const bookmark of source.openings[index]) sectionByBookmark.set(bookmark, id);
  };
  if (edition === 'imported') {
    for (const section of book.sections) mapSection(section.id, section.importedSectionIndex);
    return { bytes, chapters: readingOrder, packagePath, sectionByFile, sectionByBookmark, boundContents: source.contents };
  }
  const finish = async (bytes: Uint8Array<ArrayBuffer>, baseline: typeof source, links?: readonly ExternalLink[]) => {
    const result = { bytes, chapters: baseline.chapters, packagePath, sectionByFile, sectionByBookmark, boundContents: baseline.contents };
    if (edition !== 'repaired' && edition !== 'kindle-layout') return result;
    let expected = baseline.state;
    let cover: { artwork: string; inferred: boolean } | undefined;
    if (edition === 'kindle-layout') {
      const opening = expected.sections[0];
      const { matchingArtwork, kindleTitleBody } = await import('./BookCover');
      const artwork = skippedIllustration ?? expected.coverImage;
      const image = opening?.titlePage && artwork ? matchingArtwork(opening.body, artwork) : undefined;
      const body = image && kindleTitleBody(opening.body, image);
      if (!expected.coverImage || !artwork || !body?.content?.length || (baseline.inferredCover && artwork !== expected.coverImage))
        throw Error('Choose the rebuilt Kindle edition for this title page.');
      expected = { ...expected, sections: [{ ...opening, body }, ...expected.sections.slice(1)] };
      cover = { artwork, inferred: baseline.inferredCover };
    }
    const { repairLayout } = await import('./epub-repair');
    const fixed = repairLayout(unpackOriginalEPUB(bytes), packagePath, baseline.chapters, cover);
    if (!fixed) return { ...result, repairs: [] as string[] };
    const checked = await read(fixed.bytes, links);
    if (!same(checked.state, expected) || !same(checked.chapters, baseline.chapters) ||
        !same(checked.sectionPaths, baseline.sectionPaths) || !same(checked.openings, baseline.openings))
      throw Error('These repairs would change the reopened manuscript. Choose Edited EPUB or Rebuilt EPUB.');
    return { ...result, bytes: fixed.bytes, repairs: fixed.notes };
  };
  const credits = book.epubContributors;
  if (credits !== undefined && !validContributors(credits)) throw Error('Invalid EPUB contributor credits.');
  validateBookXML(book, 'original-layout', book, source.contents);
  const sections = inReadingOrder(book);
  const current = snapshot(book);
  const legacy = sections.every(section => section.importedSectionIndex === undefined);
  const owners = new Map<string, number>();
  if (legacy) source.openings.forEach((ids, index) => {
    for (const id of ids) owners.set(id, owners.has(id) ? -1 : index);
  });
  const order = sections.map((section, index) => {
    if (!legacy) return section.importedSectionIndex;
    // Older projects have no import index. Recover moves only from unambiguous
    // original bookmarks, never from the editable title or paragraph text.
    const ids = openingBookmarks(section);
    const owner = owners.get(ids[0]);
    if (owner !== undefined && owner >= 0 && ids.every(id => owners.get(id) === owner)) return owner;
    if (section.importedTitle && section.importedTitle !== source.state.sections[index]?.title) {
      throw Error('Use Export EPUB because the original chapter order could not be recovered.');
    }
    return index;
  });
  if (sections.length > source.state.sections.length) {
    const added = !legacy && sections.find(section => section.importedSectionIndex === undefined);
    const reason = 'Use Export EPUB to include new sections. Original-layout export edits the existing reading files.';
    if (added) throw new PublicationSectionError(added.id, added.title, reason);
    throw Error(reason);
  }
  if (sections.length < source.state.sections.length) throw Error('Use Export EPUB to remove sections from the original book.');
  const moved = order.some((position, index) => position !== index);
  sections.forEach((section, index) => mapSection(section.id, order[index]));
  const sectionFiles = order.map(index => index === undefined ? '' : source.sectionPaths[index]);
  const editable = new Set(source.sectionPaths);
  const { generatedContents } = source;
  if (moved && (sectionFiles.length !== source.sectionPaths.length || sectionFiles.some(path => !path)
    || new Set(sectionFiles).size !== sectionFiles.length || (!book.contents && !generatedContents))) {
    throw Error('Use Export EPUB to reorder shared files or change the chapter list.');
  }
  // Studio-generated title and contents pages can be absent from the outline.
  // Keep their spine slots fixed while permuting the editable files around them.
  let nextFile = 0;
  const paths = moved ? readingOrder.map(path => editable.has(path) ? sectionFiles[nextFile++] : path) : readingOrder;
  const originalOrder = current.sections.slice();
  const originalSections = sections.slice();
  if (moved) order.forEach((position, index) => {
    originalSections[position!] = sections[index];
    originalOrder[position!] = current.sections[index];
  });
  const failure = (index: number, reason: string) => {
    const section = originalSections[index];
    return new PublicationSectionError(section.id, section.title, reason);
  };
  if (credits === undefined && !moved && same(source.state, current)) return finish(bytes, source);
  const statements: { name: 'publisher' | 'rights'; index: number; value: string }[] = [];
  for (const key of ['publishers', 'rights'] as const) {
    const prior = source.state[key], entries = book[key] ?? [];
    for (let index = 0; index < Math.max(prior.length, entries.length); index++) {
      const value = entries[index]?.trim() ?? '';
      if (value !== (prior[index] ?? ''))
        statements.push({ name: key === 'rights' ? key : 'publisher', index, value: escapeText(value) });
    }
  }
  const authorEdits = new Map<number, string>();
  const priorNames = [source.state.details.creator, ...source.state.authors].filter(Boolean);
  const nextNames = [current.details.creator, ...current.authors].filter(Boolean);
  const knownNames = new Set(priorNames);
  const listChanged = priorNames.length !== nextNames.length ||
    nextNames.some((name, i) => name !== priorNames[i] && knownNames.has(name));
  if (current.authors.length && !current.details.creator)
    throw new PublicationFieldError('author', 'Move the first author into the Author field before exporting.');
  if (current.authors.some((name, i) => name !== source.state.authors[i] && !hasVisibleText(name)))
    throw new PublicationFieldError('additionalAuthors', 'Enter a visible name on each author line or clear the line.');
  if (!listChanged) current.authors.forEach((name, index) => {
    if (name !== source.state.authors[index]) authorEdits.set(index + 1, escapeText(name));
  });
  const detailEdits = new Map<EPUBBookDetail, string>();
  for (const name of Object.keys(current.details) as EPUBBookDetail[]) {
    const value = current.details[name];
    if (source.state.details[name] === value) continue;
    if (name === 'title' && !hasVisibleText(value))
      throw new PublicationFieldError('title', 'Enter a book title with visible text before exporting.');
    if (name === 'creator' && value && !hasVisibleText(value))
      throw new PublicationFieldError('author', 'Enter a visible author name or clear the field.');
    if (value !== value.trim() || name === 'language' && !isSectionLanguage(value)) {
      const field = name === 'creator' ? 'author' : name;
      throw new PublicationFieldError(field, value !== value.trim()
        ? 'Remove leading or trailing spaces from the ' + field + ' before exporting the original layout.'
        : 'Enter a valid publication language, such as en or it.');
    }
    if (name !== 'creator' || !listChanged) detailEdits.set(name, escapeText(value));
  }
  // Keep structural change limits book-wide, but resolve each edit only in its
  // original reading file. Several Studio sections may share one file.
  const all = chapterEdits();
  const { edits, additions, blankRemovals, removals, styles, boundaries } = all;
  const byPath = new Map<string, typeof all>();
  const equationGroups = new Map<string, Map<string, EquationGroup>>();
  const illustrations = new Map<string, IllustrationPlan>();
  const resources = new Map<string, string>();
  const titles = new Map<string, { before: string; after: string }>();
  const sectionChanges = new Map<string, SectionSettings>();
  const desired = new Map<string, SectionSettings>();
  let updateGeneratedList = current.contentsHeading !== source.state.contentsHeading;
  if (updateGeneratedList && !book.contents && !hasVisibleText(current.contentsHeading))
    throw new PublicationFieldError('contentsHeading', 'Enter a visible contents heading or clear it to use the default.');
  if (updateGeneratedList && (!generatedContents || book.contents)) {
    throw Error('Choose Export EPUB to add a generated contents heading to this book.');
  }
  const listed = sections.some(section => section.listHeadings);
  const previousContents = source.state.settings.contents;
  let labels = previousContents && book.contents && !same(previousContents, book.contents)
    ? { before: previousContents, after: linkedContents(book)! } : undefined;
  const settings = labels ? { ...current.settings, contents: previousContents } : current.settings;
  const layouts = new Map<number, Awaited<ReturnType<typeof chartLayout>>>();
  const replacements = new Set<NodeJSON>();
  const sharedPictures = new Set<unknown>(), seen = new Set<unknown>([source.state.coverImage]);
  function countPictures(node: NodeJSON) {
    const src = node.attrs?.src;
    if (typeof src === 'string') {
      if (seen.has(src)) sharedPictures.add(src);
      seen.add(src);
    }
    node.content?.forEach(countPictures);
  }
  if (source.chartPictures.some(items => items.length))
    for (const section of source.state.sections) countPictures(section.body);
  for (const [index, pictures] of source.chartPictures.entries()) {
    if (!pictures.length || !originalOrder[index]) continue;
    pictures.forEach(countPictures);
    layouts.set(index, await chartLayout(source.state.sections[index].body, originalOrder[index].body, pictures, replacements));
  }
  if (!same(source.state.settings, settings) || source.state.sections.length !== current.sections.length
    || !source.state.sections.every(({ body, language, direction, ...section }, index) => {
      const { body: updated, language: nextLanguage, direction: nextDirection, ...props } = originalOrder[index];
      const path = source.sectionPaths[index];
      const { contentsLabel, omitFromContents, ...rest } = section;
      const { contentsLabel: nextLabel, omitFromContents: nextOmit, ...next } = props;
      if (section.kind !== props.kind) throw Error('Use Export EPUB to change which sections are front matter, chapters or back matter.');
      if (section.omitTitle !== props.omitTitle) throw Error('Use Export EPUB to show or hide a section title above its text.');
      if (contentsLabel !== nextLabel || omitFromContents !== nextOmit) {
        if (!book.contents && nextLabel?.trim() && !hasVisibleText(nextLabel))
          throw new PublicationFieldError('contentsLabel', 'Enter a visible contents label or clear it to use the section title.', originalSections[index].id);
        if (!generatedContents || previousContents || section.titlePage) {
          throw Error('Use Export EPUB to change contents labels or include different front matter in the contents list.');
        }
        updateGeneratedList = true;
      }
      if (section.listHeadings !== props.listHeadings) {
        throw Error('Use Export EPUB to change which chapters list subheadings.');
      }
      if (section.listHeadings && !same(body, updated)) updateGeneratedList = true;
      if (!same(rest, { ...next, title: section.title })) return false;
      if (section.title !== props.title) {
        if (!path) throw failure(index, 'Use Export EPUB to rename a section without a source file.');
        const sharedHeading = source.sectionPaths.indexOf(path) !== source.sectionPaths.lastIndexOf(path);
        if (!hasVisibleText(props.title))
          throw new PublicationFieldError('section', 'Enter a section title with visible text for the table of contents.', originalSections[index].id);
        if (props.title.length > 512 || props.title.trim() !== props.title
          || /[\r\n\t]/u.test(props.title) || (!sharedHeading && /\s{2}/u.test(props.title))) {
          throw Error('Use a chapter title up to 512 characters with single spaces for original-layout export.');
        }
        if (sharedHeading) {
          // Split chapters get their names from the opening heading, not the
          // shared XHTML title. The body patch handles the heading itself.
          if ((section.kind !== 'chapter' && !section.titlePage) || !section.titleFromHeading || same(body, updated))
            throw failure(index, 'Use Export EPUB to rename a section without its own chapter heading.');
          if (!labels && previousContents && book.contents) {
            const after = linkedContents(book)!;
            if (!same(previousContents, after)) labels = { before: previousContents, after };
          }
        } else titles.set(path, { before: section.title, after: props.title });
      }
      const shared = desired.get(path);
      if (shared && (shared.language !== nextLanguage || shared.direction !== nextDirection)) {
        throw Error('These sections share one XHTML file. Use matching language and direction settings or choose Export EPUB.');
      }
      desired.set(path, { language: nextLanguage, direction: nextDirection });
      if (language !== nextLanguage || direction !== nextDirection) {
        if (generatedContents && !previousContents && !section.titlePage) updateGeneratedList = true;
        if (!path || (nextLanguage !== undefined && !isSectionLanguage(nextLanguage))
          || (nextDirection !== undefined && !isSectionDirection(nextDirection))) return false;
        sectionChanges.set(path, {
          language: language === nextLanguage ? undefined : nextLanguage ?? '',
          direction: direction === nextDirection ? undefined : nextDirection ?? '',
        });
      }
      const plan = illustrations.get(path) ?? { count: 0, edits: new Map() };
      illustrations.set(path, plan);
      const { before, after: revised } = layouts.get(index) ?? { before: body, after: updated };
      const local = byPath.get(path) ?? chapterEdits();
      const capture = <T>(global: T[], chapter: T[]) => {
        const start = global.length;
        return () => chapter.push(...global.slice(start));
      };
      const collectChanges = [
        capture(edits, local.edits), capture(additions, local.additions), capture(blankRemovals, local.blankRemovals),
        capture(removals, local.removals), capture(styles, local.styles), capture(boundaries, local.boundaries),
      ];
      const after = addedFigures(before, revised, additions, resources);
      const original = planIllustrations(before, after, plan, resources, replacements, sharedPictures);
      const groups = equationGroups.get(path) ?? new Map<string, EquationGroup>();
      equationGroups.set(path, groups);
      const corrected = planEquations(original, after, moved ? order.indexOf(index) : index, local.equationEdits, groups);
      const withoutBlanks = planBlankRemovals(corrected, after, blankRemovals);
      if (!collectSection(withoutBlanks, after, edits, additions, styles, removals, boundaries))
        throw failure(index, 'These edits cannot be applied safely to the original layout. Use Export EPUB to rebuild the book from your draft.');
      for (const captureChanges of collectChanges) captureChanges();
      if (plan.edits.size || Object.values(local).some(items => items.length)) byPath.set(path, local);
      return true;
    })) throw Error('Use Export EPUB to include these changes to the book structure or settings.');

  const archive = unpackOriginalEPUB(bytes);
  if (archive['META-INF/signatures.xml']) throw Error('Editing this EPUB would invalidate its package signature.');
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const writesLinks = edits.some(edit => {
    const formats = 'format' in edit ? [edit.format] : 'runs' in edit ? edit.runs.map(run => run.format) : [];
    return formats.some(format => format.link || format.add.some(addition => typeof addition !== 'string'));
  }) || additions.some(addition => addition.markup.includes('<a '))
    || [...illustrations.values()].some(plan => [...plan.edits.values()].some(edit =>
      edit.caption?.runs?.some(run => run.marks?.some(mark => mark.type === 'link'))));
  let targetAllowed = true;
  const stylesheets = styles.some(edit => edit.style.includes('padding-'))
    ? (await import('./epub-package-metadata')).packageStylesheets(decoder.decode(archive[packagePath]), packagePath)
    : undefined;
  let modern = false;
  // If the old artwork was also the implicit library cover, make that
  // choice explicit before pointing the title page at a different file.
  const preserveCover = source.inferredCover && current.coverImage === source.state.coverImage &&
    [...(illustrations.get(source.sectionPaths[0])?.edits.values() ?? [])].some(edit => edit.image && edit.original === current.coverImage);
  const coverChanged = preserveCover || current.coverImage !== source.state.coverImage;
  if (coverChanged && current.coverImage !== undefined && !isBookCover(current.coverImage)) throw Error('Invalid embedded book cover.');
  const turnsChanged = current.pageProgression !== source.state.pageProgression;
  const packageChanged = turnsChanged || statements.length || listChanged || credits !== undefined || resources.size || coverChanged || authorEdits.size || detailEdits.size;
  const automaticParagraph = styles.some(edit => edit.direction === 'auto');
  const opening = source.state.sections[0];
  const printedTitle = originalOrder[0]?.title;
  const markOpening = opening?.titlePage && !generatedContents && printedTitle &&
    (detailEdits.has('title') || printedTitle !== opening.title) &&
    (printedTitle.length < 5 || !current.details.title.toLowerCase().startsWith(printedTitle.toLowerCase()));
  if (packageChanged || writesLinks || sectionChanges.size || automaticParagraph || markOpening) {
    const { replacePageProgression, replaceCreatorList, replaceContributors, replaceEPUBBookDetails, isEPUB3Package, changePackageCover, addPackageIllustrations } = await import('./epub-package-metadata');
    let opf = decoder.decode(archive[source.packagePath]);
    modern = isEPUB3Package(opf);
    if (!modern && automaticParagraph) throw Error('Choose a fixed direction for EPUB 2 or use Export EPUB.');
    if (turnsChanged) opf = replacePageProgression(opf, current.pageProgression);
    if (writesLinks) targetAllowed = modern;
    if (statements.length || authorEdits.size || detailEdits.size) opf = replaceEPUBBookDetails(opf, detailEdits, authorEdits, statements);
    if (listChanged) opf = replaceCreatorList(opf, priorNames.map(escapeText), nextNames.map(escapeText));
    if (credits !== undefined) opf = replaceContributors(opf, credits);
    if (coverChanged) opf = changePackageCover(opf, archive, packagePath, current.coverImage, preserveCover, resources);
    if (resources.size) opf = addPackageIllustrations(opf, archive, packagePath, resources);
    if (packageChanged) archive[packagePath] = strToU8(opf);
    if (!targetAllowed) {
      for (const addition of additions) addition.markup = addition.markup.replace(/<a [^>]*>/gu, opening => {
        if (opening.includes(' target="_self"')) throw Error('This EPUB package does not support changing the link opening mode.');
        return opening.replace(' target="_blank"', '');
      });
    }
  }
  const sourceLinks: ExternalLink[] = [];
  for (const [path, local] of byPath) {
    const xhtml = decoder.decode(archive[path]);
    for (const addition of local.additions) {
      if (!addition.figure) continue;
      if (!modern) throw Error('Use Export EPUB to add a figure to an EPUB 2 book.');
      const resource = resources.get(String(addition.figure.attrs?.src));
      if (!resource) throw Error('Missing illustration resource.');
      addition.markup = figureMarkup(addition.figure, illustrationHref(path, resource));
    }
    let result: ReturnType<typeof findPatches>;
    try {
      result = findPatches(path, xhtml, local, targetAllowed, illustrations.get(path)!, resources, archive, stylesheets, legacySpacing,
        desired.get(path)?.direction, opening?.titlePage && path === source.sectionPaths[0] && !generatedContents ? opening.title : undefined);
      if (local.equationEdits.length) result.changes.push(...await equationPatches(path, local.equationEdits));
    } catch (error) {
      // A single XHTML file can span multiple outline entries. Never guess
      // which one contains an ambiguous match.
      const index = source.sectionPaths.indexOf(path);
      if (!(error instanceof Error) || index < 0 || index !== source.sectionPaths.lastIndexOf(path)) throw error;
      throw failure(index, error.message + (error.message.includes('Export EPUB') ? '' : ' Use Export EPUB to rebuild the book from your draft.'));
    }
    sourceLinks.push(...result.sourceLinks);
    const pieces: string[] = [];
    let limit = Infinity;
    for (const patch of result.changes.sort((a, b) => b.from - a.from)) {
      if (patch.to > limit || patch.from === limit) throw Error('Two edits address overlapping text in the original XHTML.');
      pieces.push(xhtml.slice(patch.to, limit), patch.insert);
      limit = patch.from;
    }
    if (pieces.length) archive[path] = strToU8(xhtml.slice(0, limit) + pieces.reverse().join(''));
  }
  if (modern && markOpening) {
    const path = source.sectionPaths[0];
    sectionChanges.set(path, { ...sectionChanges.get(path), illustratedTitle: true });
  }
  for (const [path, settings] of sectionChanges) {
    if (!modern && settings.direction === 'auto') throw Error('Choose a fixed direction for EPUB 2 or use Export EPUB.');
    archive[path] = strToU8(applySectionSettings(decoder.decode(archive[path]), settings, modern));
  }
  if (titles.size || labels) {
    const { renameEPUBChapters } = await import('./epub-package-metadata');
    renameEPUBChapters(archive, packagePath, titles, labels);
  }
  if (moved) {
    const { reorderEPUBChapters } = await import('./epub-package-metadata');
    reorderEPUBChapters(archive, packagePath, paths, generatedContents
      ? sectionFiles[sections.findIndex(section => section.kind === 'chapter')] : undefined,
      generatedContents ? sectionFiles[sections.findIndex(section => section.kind === 'back')] : undefined);
  }
  if (generatedContents && !book.contents && current.contentsHeading !== 'Contents'
    && detailEdits.has('title')) updateGeneratedList = true;
  if (updateGeneratedList) {
    // Import verified the generated page structure. Keep its landmarks and
    // use the actual spine filenames, which may have moved since creation.
    const parser = new DOMParser();
    const opf = parser.parseFromString(decoder.decode(archive[packagePath]), 'application/xml');
    if (opf.querySelector('item[media-type="application/x-dtbncx+xml"]')
      || sectionFiles.some(path => !/^EPUB\/chapter-\d+\.xhtml$/u.test(path))) {
      throw Error('Use Export EPUB to regenerate the contents for this edition.');
    }
    const file = 'EPUB/nav.xhtml';
    const nav = parser.parseFromString(decoder.decode(archive[file]), 'application/xhtml+xml');
    const { writeGeneratedContents, outlinedSections, setGeneratedHeading } = await import('./publication');
    const outlines = listed ? outlinedSections(book, 'original') : undefined;
    const rows = sections.map((section, i) => ({
      title: section.titlePage ? 'Title page' : section.title,
      language: section.language, direction: section.direction,
      contentsLabel: section.contentsLabel, omitFromContents: section.omitFromContents,
      subheadings: outlines?.[i].subheadings,
      href: sectionFiles[i].slice('EPUB/'.length),
    }));
    if (!sections[0].titlePage) rows.unshift({
      title: 'Title page', href: 'chapter-1.xhtml', subheadings: undefined, language: undefined, direction: undefined, contentsLabel: undefined, omitFromContents: undefined,
    });
    writeGeneratedContents(nav.querySelector('nav#toc > ol')!, rows, rows.map(row => row.href));
    setGeneratedHeading(nav, book.contentsHeading, book.title);
    archive[file] = strToU8(new XMLSerializer().serializeToString(nav));
  }
  const { mimetype, ...entries } = archive;
  const rebuilt = Uint8Array.from(zipSync({ mimetype: [mimetype, { level: 0 }], ...entries }, { level: 6 }));
  const ordered = moved && bookContents(book);
  const expected = ordered ? snapshot({ ...book, contents: { title: ordered.title, entries: ordered.entries } }, sourceLinks)
    : (titles.size || labels) && book.contents ? snapshot({ ...book, contents: linkedContents(book) }, sourceLinks)
    : sourceLinks.length ? snapshot(book, sourceLinks) : current;
  // Reimport supplies a presentation tree for newly compiled TeX. Compare
  // that exact tree on the detached snapshot without touching the draft.
  const expectedEquations = new Map<number, NodeJSON[]>();
  for (const { equationEdits } of byPath.values()) for (const edit of equationEdits) {
    if (!edit.expression) continue;
    const nodes = expectedEquations.get(edit.section) ?? equations(expected.sections[edit.section].body);
    expectedEquations.set(edit.section, nodes);
    const target = nodes[edit.ordinal];
    target.attrs = { ...target.attrs, expression: edit.expression };
  }
  if (rebuilt.length > maxEPUBBytes) throw Error('The edited EPUB exceeds the size limit.');
  if (credits !== undefined) {
    const { readCredits } = await import('./epub-credits');
    const actual = readCredits(rebuilt, []).contributors;
    const comparable = (entries: typeof credits) => entries.map(({ name, details }) => [
      name.trim(), ...(['role', 'file-as'] as const).map(key =>
        details.filter(item => item.property === key).map(item => [item.value.trim(), item.scheme])),
    ]);
    if (!same(comparable(actual), comparable(credits)))
      throw Error('The contributor credits changed on reopening. Use Export EPUB instead.');
  }
  const reopened = await read(rebuilt, sourceLinks);
  // Bookmark normalization below affects comparison copies only. The repair
  // check needs the actual reopened state before that normalization.
  const baseline = (edition === 'repaired' || edition === 'kindle-layout') && (updateGeneratedList || moved)
    ? { ...reopened, state: { ...reopened.state, sections: reopened.state.sections.map(section => ({ ...section })) } }
    : reopened;
  const previousBack = source.state.sections.findIndex(section => section.kind === 'back');
  const nextBack = sections.findIndex(section => section.kind === 'back');
  if (updateGeneratedList || (moved && generatedContents && previousBack >= 0)) {
    // Both a contents link and the back-matter landmark create an opening
    // bookmark on import, even when that first back page is unlisted.
    // Remove only that single extra anchor from the comparison copy. Any
    // manuscript link depending on it will still fail byDestination below.
    for (const [i, section] of expected.sections.entries()) {
      const before = source.state.sections[order[i]!];
      const wasLinked = !before.omitFromContents || order[i] === previousBack;
      const nowLinked = !section.omitFromContents || i === nextBack;
      if (wasLinked === nowLinked) continue;
      const after = reopened.state.sections[i];
      if (!after) continue;
      const [listed, hidden] = nowLinked ? [after, section] : [section, after];
      const runs = listed.body.content?.[0]?.content;
      const count = (content?: readonly NodeJSON[]) => content?.filter(node => node.type === 'html_anchor').length ?? 0;
      if (runs?.[0]?.type === 'html_anchor' && String(runs[0].attrs?.id).startsWith('epub-bookmark-')
        && count(runs) === count(hidden.body.content?.[0]?.content) + 1) {
        const [opening, ...rest] = listed.body.content!;
        listed.body = canonical({ ...listed.body, content: [{ ...opening, content: runs.slice(1) }, ...rest] });
      }
    }
  }
  // An edit can leave a caret in an empty plain text run between formatted
  // runs, bookmarks or direction spans. XML has no zero-length text node to read back. Ignore only
  // that caret in the comparison, after patching the original source.
  for (const section of expected.sections) section.body = withoutEmptyCaret(section.body);
  if (moved || updateGeneratedList
    ? !same(paths, reopened.chapters) || !same(byDestination(reopened.state), byDestination(expected))
    : !same(reopened.state, expected)) {
    if (source.inferredCover && source.state.details.title !== current.details.title && !reopened.state.sections[0]?.titlePage) {
      throw Error('The new book title no longer identifies the illustrated title page. Start the book title with the first line on that page or choose Export EPUB to rebuild the book.');
    }
    throw Error('The edited EPUB did not reproduce the current manuscript when reopened.');
  }
  return finish(rebuilt, baseline, sourceLinks);
}

export async function exportOriginalLayoutEPUB(book: Book): Promise<Uint8Array<ArrayBuffer>> {
  return (await prepareOriginalLayoutEPUB(book)).bytes;
}
