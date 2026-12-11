import { decodeXML } from 'entities/decode';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { parse, type DefaultTreeAdapterTypes as HTML } from 'parse5';
import { HTMLExporter, isParagraphLayout, type NodeJSON, type ParagraphLayout } from 'fountainjs-editor';
import type { EPUBBookDetail } from './epub-package-metadata';
import { readEPUB } from './import-manuscript';
import { inReadingOrder, isSectionLanguage, maxEPUBBytes, newBook, originalEPUBBytes, schema, type Book } from './project';

const mime = 'application/epub+zip';
const ignored = new Set(['script', 'style', 'template', 'svg', 'math', 'select', 'textarea', 'title']);
const collapse = (text: string) => text.replace(/[\t\n\f\r ]+/gu, ' ');
const invalidXMLText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF]/u;

type EmphasisTag = 'strong' | 'em';
interface SourceRange {
  lookup: string;
  from: number;
  to: number;
}
type SourcePiece = string | readonly [from: number, to: number];
interface StyledRun { tags: readonly EmphasisTag[]; pieces: readonly SourcePiece[] }
type RangeEdit = SourceRange & ({ insert: string } | { tags: readonly EmphasisTag[] } | { runs: readonly StyledRun[] });
interface ParagraphAddition { previous?: string; next?: string; markup: string }
interface BlankRemoval { previous?: string; next?: string; count: number; remove: readonly number[] }
interface ParagraphStyleEdit {
  key: string;
  previous?: string;
  next?: string;
  style: string;
  layout?: ParagraphLayout;
  explicitLeft?: boolean;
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

function canonical(node: NodeJSON): NodeJSON {
  const { content, ...rest } = node;
  if (!content?.length) return rest;
  const children: NodeJSON[] = [];
  for (const raw of content) {
    const child = canonical(raw), previous = children.at(-1);
    if (child.type === 'text' && previous?.type === 'text' && same(child.marks, previous.marks)
      && same(child.attrs, previous.attrs)) {
      children[children.length - 1] = { ...previous, text: previous.text! + child.text! };
    } else children.push(child);
  }
  return { ...rest, content: children };
}

function snapshot(book: Book) {
  const { id: _id, originalEPUB: _source, sections: _sections, printSize: _printSize, customPaper: _customPaper,
    pageNumbering: _pageNumbering, printScope: _printScope,
    title, author, description, language, ...settings } = book;
  return {
    settings, details: { title, creator: author, description, language },
    sections: inReadingOrder(book).map(({ id: _sectionId, body, ...props }) => ({ ...props, body: canonical(body) })),
  };
}

function range(before: string, from: number, to: number): SourceRange {
  const lead = /^[\t\n\f\r ]*/u.exec(before)![0].length;
  const core = before.slice(lead).replace(/[\t\n\f\r ]+$/u, '');
  if (!core) throw Error('A text change needs a readable match in the original XHTML.');
  return from >= lead && to <= lead + core.length
    ? { lookup: core, from: from - lead, to: to - lead }
    : { lookup: before, from, to };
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

function replaceText(before: string, after: string): RangeEdit {
  const { from, to, updatedTo } = textChange(before, after);
  return { ...range(before, from, to), insert: escapeText(after.slice(from, updatedTo)) };
}

function addedEmphasis(before: NodeJSON, after: NodeJSON): EmphasisTag[] | undefined {
  const previous = before.marks ?? [], current = after.marks ?? [];
  const additions = current.slice(previous.length);
  if (!same(before.attrs, after.attrs) || !same(previous, current.slice(0, previous.length))
    || additions.some(mark => mark.attrs !== undefined || mark.type !== 'strong' && mark.type !== 'em')) return;
  return additions.map(mark => mark.type as EmphasisTag);
}

function wrapEmphasis(text: string, tags: readonly EmphasisTag[]) {
  return tags.reduceRight((inner, tag) => `<${tag}>${inner}</${tag}>`, text);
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

function addEdit(edits: RangeEdit[], edit: RangeEdit) {
  if (edits.length >= 64) throw Error('There are too many separate text changes for one original-layout export.');
  edits.push(edit);
}

const runText = (runs: readonly NodeJSON[]) => runs.map(node => node.text).join('');

function compareEmphasis(before: NodeJSON[], after: NodeJSON[], edits: RangeEdit[]): boolean {
  let oldIndex = 0, newIndex = 0, from = 0, newFrom = 0;
  while (oldIndex < before.length && newIndex < after.length) {
    const oldRun = before[oldIndex], newRun = after[newIndex];
    const length = Math.min(oldRun.text!.length - from, newRun.text!.length - newFrom);
    if (length > 0) {
      const tags = addedEmphasis(oldRun, newRun);
      if (!tags) return false;
      if (tags.length) addEdit(edits, { ...range(oldRun.text!, from, from + length), tags });
    }
    from += length;
    newFrom += length;
    if (from === oldRun.text!.length) { oldIndex++; from = 0; }
    if (newFrom === newRun.text!.length) { newIndex++; newFrom = 0; }
  }
  return true;
}

function compareEditedRun(before: NodeJSON, after: NodeJSON[], edits: RangeEdit[]) {
  const original = before.text!, updated = runText(after);
  if (original === updated) return compareEmphasis([before], after, edits);
  const { from, to, updatedTo } = textChange(original, updated);
  const shift = to - updatedTo;
  const runs: StyledRun[] = [];
  let start = 0;
  for (const node of after) {
    const tags = addedEmphasis(before, node);
    if (!tags) return false;
    const end = start + node.text!.length;
    const pieces: SourcePiece[] = [];
    if (start < from) pieces.push([start, Math.min(end, from)]);
    const insertStart = Math.max(start, from), insertEnd = Math.min(end, updatedTo);
    if (insertStart < insertEnd) pieces.push(escapeText(updated.slice(insertStart, insertEnd)));
    if (end > updatedTo) pieces.push([Math.max(start, updatedTo) + shift, end + shift]);
    runs.push({ tags, pieces });
    start = end;
  }
  // Preserve the original spelling of unchanged entities even inside the new markup.
  addEdit(edits, { ...range(original, 0, original.length), runs });
  return true;
}

function compareRuns(before: NodeJSON[], after: NodeJSON[], edits: RangeEdit[]): boolean {
  const original = runText(before), updated = runText(after);
  if (original === updated) return compareEmphasis(before, after, edits);
  if (before.length === after.length && before.every((node, index) => {
    const { text: _before, ...oldProps } = node;
    const { text: _after, ...newProps } = after[index];
    return same(oldProps, newProps);
  })) {
    before.forEach((node, index) => {
      if (node.text !== after[index].text) addEdit(edits, replaceText(node.text!, after[index].text!));
    });
    return true;
  }

  // Preserve the original style boundaries when the change belongs to one
  // source run. At a shared boundary, prefer keeping the existing emphasis.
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
    let index = 0, offset = 0;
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
      return remaining === 0 && compareEditedRun(node, segments, trial);
    });
    if (!matched) return false;
    trial.forEach(edit => addEdit(edits, edit));
    return true;
  });
}

function collect(
  before: NodeJSON, after: NodeJSON, edits: RangeEdit[], styles: ParagraphStyleEdit[],
  previous?: BlockGroup, next?: BlockGroup,
): boolean {
  const { content: oldChildren = [], ...oldProps } = before;
  const { content: newChildren = [], ...newProps } = after;
  if (!same(oldProps, newProps)) {
    const change = paragraphStyle(before, after, { previous: blockGroupKey(previous), next: blockGroupKey(next) });
    if (!change || styles.length >= 64) return false;
    styles.push(change);
  }
  const oldGroups = childGroups(oldChildren), newGroups = childGroups(newChildren);
  return oldGroups.length === newGroups.length && oldGroups.every((group, index) => {
    const updated = newGroups[index];
    if (Array.isArray(group)) return Array.isArray(updated) && compareRuns(group, updated, edits);
    return !Array.isArray(updated) && collect(group, updated, edits, styles, oldGroups[index - 1], oldGroups[index + 1]);
  });
}

const paragraphTag = /^(?:p|h[1-6])$/u;
const whiteText = /^[\t\n\f\r ]*$/u;
const paragraphContainer = /^(?:body|div|main|article|section|aside)$/u;

function paragraphKey(tag: string, text: string) {
  const visible = collapse(text).replace(/^ | $/gu, '');
  return visible ? tag + '\0' + visible : undefined;
}

function modelParagraphKey(node: NodeJSON | undefined) {
  if (!node || node.type !== 'paragraph' && node.type !== 'heading') return;
  const tag = node.type === 'paragraph' ? 'p' : 'h' + node.attrs?.level;
  if (!paragraphTag.test(tag)) return;
  const children = node.content ?? [];
  if (children.some(child => !['text', 'hard_break', 'html_anchor'].includes(child.type))) return;
  return paragraphKey(tag, children.map(child => child.type === 'hard_break' ? ' ' : child.text ?? '').join(''));
}

const blockGroupKey = (group: BlockGroup) => Array.isArray(group) ? undefined : modelParagraphKey(group);

function paragraphSpacingStyles(previous: unknown, layout: unknown): string[] | undefined {
  if (same(previous, layout)) return [];
  if (!isParagraphLayout(layout) || previous !== undefined && !isParagraphLayout(previous)) return;
  const split = (value: ParagraphLayout | undefined) => {
    const { spacingBefore, spacingAfter, lineHeight, lineHeightUnit, lineHeightRule, ...untouched } = value ?? { unit: 'pt' };
    return { spacingBefore, spacingAfter, line: [lineHeight, lineHeightUnit, lineHeightRule] as const, untouched };
  };
  const old = split(previous), next = split(layout);
  if (!same(old.untouched, next.untouched)) return;
  const styles: string[] = [];
  for (const [field, property] of [['spacingBefore', 'padding-top'], ['spacingAfter', 'padding-bottom']] as const) {
    if (old[field] === next[field]) continue;
    if (next[field] === undefined) return;
    styles.push(`${property}:${next[field]}pt!important`);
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
  const { layout: previous, align: oldAlignment, alignExplicit: wasExplicit, ...oldAttrs } = before.attrs ?? {};
  const { layout, align, alignExplicit, ...newAttrs } = after.attrs ?? {};
  if (!key || before.type !== after.type || !same(before.marks, after.marks) || !same(oldAttrs, newAttrs)) return;
  const styles = paragraphSpacingStyles(previous, layout);
  if (!styles) return;
  let explicitLeft: boolean | undefined;
  if (oldAlignment !== align || wasExplicit !== alignExplicit) {
    if (typeof align !== 'string' || !/^(?:left|right|center|justify|start|end)$/u.test(align)
      || (align === 'left') !== (alignExplicit === true)) return;
    styles.push(`text-align:${align}!important`);
    explicitLeft = align === 'left';
  }
  if (styles.length) return {
    key, ...neighbors, style: styles.join(';'), explicitLeft,
    layout: !same(previous, layout) && isParagraphLayout(layout) ? layout : undefined,
  };
}

function paragraphAddition(nodes: NodeJSON[], previous: NodeJSON | undefined, next: NodeJSON | undefined) {
  const left = modelParagraphKey(previous), right = modelParagraphKey(next);
  if ((!left && !right) || (previous && !left) || (next && !right)) return;
  if (nodes.some(node => node.type !== 'paragraph'
    || node.content?.some(child => child.type !== 'text' && child.type !== 'hard_break'))) return;
  // Use the same formatting as a normal export, and keep the fragment XML-compatible.
  const markup = HTMLExporter.export(schema.nodeFromJSON({ type: 'doc', content: nodes }), { document: false })
    .trim().replaceAll('<br>', '<br/>');
  if (invalidXMLText.test(markup)) throw Error('An added paragraph cannot be written to the original XHTML.');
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

function collectSection(before: NodeJSON, after: NodeJSON, edits: RangeEdit[], additions: ParagraphAddition[], styles: ParagraphStyleEdit[]) {
  const old = before.content ?? [], updated = after.content ?? [];
  let remaining = updated.length - old.length;
  if (remaining <= 0) return collect(before, after, edits, styles);
  if (remaining > 64) throw Error('There are too many added paragraphs for one original-layout export.');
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
      } else if (!updated[cursor] || !collect(original, updated[cursor], edits, styles, old[index - 1], old[index + 1])) return false;
    }
    cursor++;
  }
  return cursor === updated.length || add(cursor, updated.length, old.at(-1), undefined);
}

function sourceParagraphKey(node: HTML.Element, requireEndTag = true) {
  if (!paragraphTag.test(node.tagName) || !node.sourceCodeLocation?.startTag
    || requireEndTag && !node.sourceCodeLocation.endTag) return;
  const content = (child: HTML.Node): string => {
    if ('value' in child) return child.value;
    if ('tagName' in child && child.tagName === 'br') return ' ';
    if ('tagName' in child && !ignored.has(child.tagName)) return child.childNodes.map(content).join('');
    return '';
  };
  return paragraphKey(node.tagName, content(node));
}

function sourceNeighborKey(node: HTML.Element, direction: -1 | 1) {
  const siblings = node.parentNode?.childNodes;
  if (!siblings) return;
  for (let index = siblings.indexOf(node) + direction; index >= 0 && index < siblings.length; index += direction) {
    const sibling = siblings[index];
    // XHTML can nest a rule inside a paragraph, which the HTML parser closes
    // implicitly. The readable neighbor is safe as context for a different tag.
    if ('tagName' in sibling) return sourceParagraphKey(sibling, false);
    if ('value' in sibling && !whiteText.test(sibling.value)) return;
  }
}

function paragraphStylePatches(path: string, source: string, node: HTML.Element, edit: ParagraphStyleEdit): Patch[] | undefined {
  const tag = node.sourceCodeLocation?.startTag;
  if (!tag || source[tag.endOffset - 2] === '/') return;
  const attrs = node.sourceCodeLocation?.attrs;
  const style = attrs?.style;
  const isQuoted = (end: number) => source[end - 1] === '"' || source[end - 1] === "'";
  if (style && !isQuoted(style.endOffset)) return;
  const patches: Patch[] = [];
  let newAttributes = style ? '' : ` style="${edit.style}"`;
  if (style) patches.push({ path, from: style.endOffset - 1, to: style.endOffset - 1, insert: ';' + edit.style });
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
  if (newAttributes) patches.push({ path, from: tag.endOffset - 1, to: tag.endOffset - 1, insert: newAttributes });
  const carrier = attrs?.['data-fountain-paragraph-layout'];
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
function sourceText(raw: string) {
  let text = '';
  const offsets: (number | undefined)[] = [0];
  for (const match of raw.matchAll(/&(?:#\d+|#x[\da-fA-F]+|amp|lt|gt|quot|apos);|[\t\n\f\r ]+|[\s\S]/gu)) {
    const token = match[0];
    const value = collapse(token.startsWith('&') ? decodeXML(token) : token);
    const end = match.index + token.length;
    if (value === ' ' && text.endsWith(' ')) {
      offsets[offsets.length - 1] = end;
      continue;
    }
    text += value;
    while (offsets.length < text.length) offsets.push(undefined);
    offsets.push(end);
  }
  return { text, offsets };
}

function findPatches(
  chapters: ReadonlyMap<string, string>, edits: readonly RangeEdit[],
  additions: readonly ParagraphAddition[], removals: readonly BlankRemoval[], styles: readonly ParagraphStyleEdit[],
): Patch[] {
  const found = edits.map(() => [] as Patch[]);
  const added = additions.map(() => [] as Patch[]);
  const removed = removals.map(() => [] as (Patch[] | null)[]);
  const styled = styles.map(() => [] as { context: boolean; patches?: Patch[] }[]);
  for (const [path, source] of chapters) {
    const visit = (node: HTML.Node) => {
      if ('tagName' in node && ignored.has(node.tagName)) return;
      if (styles.length && 'tagName' in node && paragraphTag.test(node.tagName)) {
        const key = sourceParagraphKey(node);
        styles.forEach((edit, index) => {
          if (edit.key !== key) return;
          const context = !!(edit.previous || edit.next)
            && (!edit.previous || sourceNeighborKey(node, -1) === edit.previous)
            && (!edit.next || sourceNeighborKey(node, 1) === edit.next);
          styled[index].push({ context, patches: paragraphStylePatches(path, source, node, edit) });
        });
      }
      if ((additions.length || removals.length) && 'tagName' in node && paragraphContainer.test(node.tagName)) {
        const siblings = node.childNodes.filter(child => 'tagName' in child || 'value' in child && child.value.trim());
        const keys = siblings.map(child => 'tagName' in child ? sourceParagraphKey(child) : undefined);
        if (additions.length) locateAdditions(siblings, keys, path, source, additions, added);
        if (removals.length) locateBlankRemovals(siblings, keys, path, removals, removed);
      }
      if ('value' in node && node.sourceCodeLocation) {
        const text = collapse(node.value);
        const { startOffset, endOffset } = node.sourceCodeLocation;
        let raw: ReturnType<typeof sourceText> | undefined;
        for (const [index, edit] of edits.entries()) {
          const start = text.indexOf(edit.lookup);
          if (start < 0 || found[index].length > 1) continue;
          if (text.indexOf(edit.lookup, start + 1) >= 0) throw Error('A text edit occurs more than once in the original XHTML.');
          const { text: normalized, offsets } = (raw ??= sourceText(source.slice(startOffset, endOffset)));
          if (normalized !== text) continue;
          const from = offsets[start + edit.from], to = offsets[start + edit.to];
          if (from === undefined || to === undefined) continue;
          const startXML = startOffset + from, endXML = startOffset + to;
          let insert: string;
          if ('runs' in edit) {
            const groups = edit.runs.map(run => {
              const pieces = run.pieces.map(piece => {
                if (typeof piece === 'string') return piece;
                const first = offsets[start + edit.from + piece[0]];
                const last = offsets[start + edit.from + piece[1]];
                if (first !== undefined && last !== undefined) {
                  return source.slice(startOffset + first, startOffset + last);
                }
              });
              if (!pieces.includes(undefined)) return wrapEmphasis(pieces.join(''), run.tags);
            });
            if (groups.includes(undefined)) continue;
            insert = groups.join('');
          } else {
            insert = 'tags' in edit ? wrapEmphasis(source.slice(startXML, endXML), edit.tags) : edit.insert;
          }
          found[index].push({ path, from: startXML, to: endXML, insert });
        }
      }
      if ('childNodes' in node) node.childNodes.forEach(visit);
    };
    const document = parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: false });
    const root = document.childNodes.find(node => 'tagName' in node && node.tagName === 'html');
    const body = root && 'childNodes' in root && root.childNodes.find(node => 'tagName' in node && node.tagName === 'body');
    if (body) visit(body);
  }
  if (found.some(matches => matches.length !== 1)) throw Error('A text edit could not be matched uniquely to the original XHTML.');
  if (added.some(matches => matches.length !== 1)) throw Error('An added paragraph could not be placed uniquely in the original XHTML.');
  if (removed.some(matches => matches.length !== 1 || !matches[0])) throw Error('A blank paragraph could not be removed uniquely from the original XHTML.');
  const formatted = styled.flatMap((matches, index) => {
    const candidates = matches.length === 1 ? matches : matches.filter(match => match.context);
    if (candidates.length !== 1 || !candidates[0].patches) {
      const type = styles[index].explicitLeft === undefined ? 'spacing' : 'alignment';
      throw Error(`A paragraph ${type} edit could not be matched uniquely to the original XHTML.`);
    }
    return candidates[0].patches;
  });
  return [...found.flat(), ...added.flat(), ...removed.flatMap(matches => matches[0] ?? []), ...formatted];
}

/** Patch identifiable text and added emphasis in the original archive and reopen it
 * before returning any output. The original source stays attached to the book. */
export async function exportOriginalLayoutEPUB(book: Book): Promise<Uint8Array<ArrayBuffer>> {
  const original = book.originalEPUB;
  if (!original) throw Error('This project has no original EPUB.');
  const read = async (bytes: Uint8Array<ArrayBuffer>) => {
    const copy = newBook();
    copy.title = original.name.replace(/\.epub$/i, '');
    const { chapters, packagePath } = await readEPUB(new File([bytes], original.name, { type: mime }), copy, false);
    return { state: snapshot(copy), chapters, packagePath };
  };
  const bytes = originalEPUBBytes(original);
  const source = await read(bytes);
  const current = snapshot(book);
  if (same(source.state, current)) return bytes;
  const detailEdits = new Map<EPUBBookDetail, string>();
  for (const name of Object.keys(current.details) as EPUBBookDetail[]) {
    const value = current.details[name];
    if (source.state.details[name] === value) continue;
    if (value !== value.trim() || name === 'title' && !value || name === 'language' && !isSectionLanguage(value)) {
      throw Error('Use a nonempty title, a valid publication language, and book details without surrounding whitespace.');
    }
    detailEdits.set(name, escapeText(value));
  }
  const edits: RangeEdit[] = [];
  const additions: ParagraphAddition[] = [];
  const removals: BlankRemoval[] = [];
  const styles: ParagraphStyleEdit[] = [];
  if (!same(source.state.settings, current.settings) || source.state.sections.length !== current.sections.length
    || !source.state.sections.every(({ body, ...section }, index) => {
      const { body: updated, ...props } = current.sections[index];
      return same(section, props) && collectSection(planBlankRemovals(body, updated, removals), updated, edits, additions, styles);
    })) throw Error('Original-layout export supports text corrections and added bold or italic, paragraph additions and blank-line removals at uniquely matched locations, paragraph alignment and spacing, and book details. Use Export EPUB for other changes.');

  let expanded = 0;
  const archive = unzipSync(bytes, { filter: file => {
    expanded += file.originalSize;
    if (expanded > 24 * 1024 * 1024) throw Error('The original EPUB is too large to rebuild with its layout intact.');
    return true;
  } });
  if (archive['META-INF/signatures.xml']) throw Error('Editing this EPUB would invalidate its package signature.');
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  if (detailEdits.size) {
    const { replaceEPUBBookDetails } = await import('./epub-package-metadata');
    const opf = decoder.decode(archive[source.packagePath]);
    archive[source.packagePath] = strToU8(replaceEPUBBookDetails(opf, detailEdits));
  }
  const chapters = new Map(edits.length || additions.length || removals.length || styles.length ? source.chapters.map(path => [path, decoder.decode(archive[path])]) : []);
  const changes = findPatches(chapters, edits, additions, removals, styles).sort((a, b) => b.from - a.from);
  const limits = new Map<string, number>();
  for (const patch of changes) {
    const limit = limits.get(patch.path);
    if (limit !== undefined && (patch.to > limit || patch.from === limit)) {
      throw Error('Two edits address overlapping text in the original XHTML.');
    }
    limits.set(patch.path, patch.from);
    const text = chapters.get(patch.path)!;
    chapters.set(patch.path, text.slice(0, patch.from) + patch.insert + text.slice(patch.to));
  }
  for (const [path, xhtml] of chapters) {
    if (xhtml !== decoder.decode(archive[path])) archive[path] = strToU8(xhtml);
  }
  const { mimetype, ...entries } = archive;
  const rebuilt = Uint8Array.from(zipSync({ mimetype: [mimetype, { level: 0 }], ...entries }, { level: 6 }));
  if (rebuilt.length > maxEPUBBytes || !same((await read(rebuilt)).state, current)) {
    throw Error('The edited EPUB did not reproduce the current manuscript when reopened.');
  }
  return rebuilt;
}
