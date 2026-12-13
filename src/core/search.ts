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

/** Finds model ranges across adjacent marked fragments within every text block. */
export function findText(document: Node, query: string, options: SearchOptions = {}): readonly TextMatch[] {
  if (!query) return [];
  // Match in the original string so Unicode case folding cannot shift model offsets.
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), options.caseSensitive ? 'gu' : 'giu');
  const matches: TextMatch[] = [];
  let nested = false;
  document.descendants((node, path) => {
    if (node.isText || !node.content.some((child) => child.isText) || !node.content.every((child) => child.type.isInline)) return;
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
        matches.push({ path: startSegment.path, from: start - startSegment.start,
          endPath: endSegment.path, to: end - endSegment.start, text: match[0] });
      }
    };
    node.content.forEach((child, index) => {
      if (!child.isText && child.type.name !== 'hard_break') {
        if (child.childCount) nested = true;
        // An opaque inline node breaks the searched run and must survive replacement.
        collectMatches();
        value = '';
        segments = [];
        return;
      }
      const start = value.length;
      value += child.isText ? child.text ?? '' : '\n';
      if (child.isText) segments.push({ path: Object.freeze([...path, index]), start, end: value.length });
    });
    collectMatches();
  });
  // The parent visits its trailing text before descendants visit inline
  // containers. Restore reading order for navigation and reverse edits.
  if (nested) matches.sort((a, b) => comparePaths(a.path, b.path) || a.from - b.from);
  return Object.freeze(matches);
}

/** Selects the next match after the current range and wraps at the end. */
export function selectNextMatch(editor: Editor, query: string, options: SearchOptions = {}): boolean {
  const matches = findText(editor.state.doc, query, options);
  if (!matches.length) return false;
  const selection = editor.state.selection;
  const next = matches.find((match) => comparePaths(match.path, selection.endPath) > 0
    || (comparePaths(match.path, selection.endPath) === 0 && match.from >= selection.to)) ?? matches[0];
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
