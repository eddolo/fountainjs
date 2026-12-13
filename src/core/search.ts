import type { Editor } from './editor';
import type { Node } from './schema';
import { Selection } from './selection';
import { comparePaths } from './transaction/path';

export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface TextMatch {
  path: readonly number[];
  from: number;
  endPath: readonly number[];
  to: number;
  text: string;
}

interface InlineSegment {
  path: readonly number[];
  start: number;
  end: number;
}

const wordStart = /^[\p{L}\p{M}\p{N}_]/u;
const wordEnd = /[\p{L}\p{M}\p{N}_]$/u;

export interface SearchWindow {
  /** Zero-based number of matches to skip in reading order. */
  offset?: number;
  /** Maximum number of ranges to return. */
  limit: number;
}

/** Finds model ranges across marked fragments. Omit the window for every match. */
export function findText(document: Node, query: string, options: SearchOptions = {}, window?: SearchWindow): readonly TextMatch[] {
  const offset = window?.offset ?? 0, limit = window ? window.limit : Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 0)
    throw new RangeError('Search offset and limit must be nonnegative safe integers.');
  const matches: TextMatch[] = [];
  if (limit) scanText(document, query, options, match => matches.push(match) === limit, offset);
  return Object.freeze(matches);
}

/** Count matches without retaining their model ranges. */
export function countTextMatches(document: Node, query: string, options: SearchOptions = {}): number {
  return scanText(document, query, options);
}

function scanText(document: Node, query: string, options: SearchOptions,
  onMatch?: (match: TextMatch) => boolean, offset = 0): number {
  if (!query) return 0;
  // Match in the original string so Unicode case folding cannot shift model offsets.
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), options.caseSensitive ? 'gu' : 'giu');
  let count = 0;
  // Visit inline containers between the text on either side. This keeps
  // windows in model order without collecting and sorting the entire result.
  const visit = (node: Node, path: number[]): boolean => {
    if (!node.childCount) return false;
    if (!node.content.some(child => child.isText) || !node.content.every(child => child.type.isInline)) {
      return node.content.some((child, index) => child.childCount > 0 && visit(child, [...path, index]));
    }
    let value = '';
    let segments: InlineSegment[] = [];
    const collectMatches = () => {
      pattern.lastIndex = 0;
      let startIndex = 0;
      for (let match = pattern.exec(value); match; match = pattern.exec(value)) {
        const start = match.index;
        const end = start + match[0].length;
        if (options.wholeWord && (wordEnd.test(value.slice(Math.max(0, start - 2), start))
          || wordStart.test(value.slice(end, end + 2)))) {
          pattern.lastIndex = start + (value.codePointAt(start)! > 0xffff ? 2 : 1);
          continue;
        }
        while (startIndex < segments.length && segments[startIndex]!.end <= start) startIndex++;
        const startSegment = segments[startIndex];
        if (!startSegment || startSegment.start > start) continue;
        let endIndex = startIndex;
        while (endIndex < segments.length && segments[endIndex]!.end < end) endIndex++;
        const endSegment = segments[endIndex];
        if (!endSegment || endSegment.start >= end) continue;
        if (count++ < offset || !onMatch) continue;
        if (onMatch({ path: startSegment.path, from: start - startSegment.start,
          endPath: endSegment.path, to: end - endSegment.start, text: match[0] })) return true;
      }
      return false;
    };
    for (let index = 0; index < node.childCount; index++) {
      const child = node.child(index);
      if (!child.isText && child.type.name !== 'hard_break') {
        if (collectMatches() || (child.childCount && visit(child, [...path, index]))) return true;
        value = '';
        segments = [];
        continue;
      }
      const start = value.length;
      value += child.isText ? child.text ?? '' : '\n';
      if (child.isText) segments.push({ path: Object.freeze([...path, index]), start, end: value.length });
    }
    return collectMatches();
  };
  visit(document, []);
  return count;
}

/** Selects the next match after the current range and wraps at the end. */
export function selectNextMatch(editor: Editor, query: string, options: SearchOptions = {}): boolean {
  const selection = editor.state.selection;
  let next: TextMatch | undefined;
  scanText(editor.state.doc, query, options, match => {
    next ??= match; // Wrap to the first occurrence if none follows the selection.
    const order = comparePaths(match.path, selection.endPath);
    if (order < 0 || (!order && match.from < selection.to)) return false;
    next = match;
    return true;
  });
  if (!next) return false;
  return editor.dispatch(editor.state.createTransaction().setSelection(Selection.range(next.path, next.from, next.endPath, next.to)));
}

/** Replaces all matches in one transaction so the entire operation is one undo step. */
export function replaceAllText(editor: Editor, query: string, replacement: string, options: SearchOptions = {}): number {
  if (!editor.editable) return 0;
  const matches = findText(editor.state.doc, query, options).filter(match => match.text !== replacement);
  if (!matches.length) return 0;
  const transaction = editor.state.createTransaction();
  [...matches].reverse().forEach((match) => {
    transaction.replaceTextRange(match.path, match.from, match.endPath, match.to, replacement);
  });
  const first = matches[0] as TextMatch;
  transaction.setSelection(Selection.cursor(first.path, first.from + replacement.length));
  return editor.dispatch(transaction) ? matches.length : 0;
}
