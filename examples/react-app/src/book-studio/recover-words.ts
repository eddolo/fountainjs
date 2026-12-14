import type { NodeJSON } from 'fountainjs-editor';

export interface WordEdit {
  run: number;
  from: number;
  to: number;
  saved: string;
  current: string;
}

// Keep the boundaries of marks, links, inline objects and directional runs.
// Where these differ, the author can still restore the complete block.
export function wordEdits(saved: NodeJSON, current: NodeJSON): WordEdit[] {
  if (typeof Intl.Segmenter !== 'function' || saved.type !== current.type ||
      !['paragraph', 'heading'].includes(current.type)) return [];
  return compareRuns(saved.content ?? [], current.content ?? []);
}

export function wordingChanges(original: string, updated: string) {
  if (typeof Intl.Segmenter !== 'function') return [];
  return compareRuns([{ type: 'text', text: updated }], [{ type: 'text', text: original }]);
}

function compareRuns(before: readonly NodeJSON[], after: readonly NodeJSON[]): WordEdit[] {
  if (before.length !== after.length) return [];
  const edits: WordEdit[] = [];
  let budget = 250_000;
  const words = new Intl.Segmenter(undefined, { granularity: 'word' });
  const tokens = (value: string) => Array.from(words.segment(value), part => part.segment);
  for (let run = 0; run < before.length; run++) {
    const a = before[run], b = after[run];
    if (a.type !== 'text' || b.type !== 'text') {
      if (JSON.stringify(a) !== JSON.stringify(b)) return [];
      continue;
    }
    if (JSON.stringify(a.marks) !== JSON.stringify(b.marks) || JSON.stringify(a.attrs) !== JSON.stringify(b.attrs)) return [];
    if (a.text === b.text) continue;
    if (!a.text || !b.text || a.text.length + b.text.length > 32_768) return [];
    const left = tokens(a.text), right = tokens(b.text);
    let i = 0, j = 0, offset = 0;
    let endA = left.length, endB = right.length;
    while (i < endA && j < endB && left[i] === right[j]) {
      offset += right[j++].length;
      i++;
    }
    while (endA > i && endB > j && left[endA - 1] === right[endB - 1]) {
      endA--;
      endB--;
    }
    // Bound the alignment cost across the entire paragraph. Only shared
    // non-space tokens separate edits, so a replacement can span a phrase.
    const width = endB - j + 1, cells = (endA - i + 1) * width;
    budget -= cells;
    if (budget < 0) return [];
    const lengths = new Uint16Array(cells);
    const at = (x: number, y: number) => (endA - x) * width + endB - y;
    const match = (x: number, y: number) => left[x] === right[y] && !!left[x].trim();
    for (let x = endA - 1; x >= i; x--)
      for (let y = endB - 1; y >= j; y--)
        lengths[at(x, y)] = match(x, y) ? lengths[at(x + 1, y + 1)] + 1
          : Math.max(lengths[at(x + 1, y)], lengths[at(x, y + 1)]);
    while (i < endA || j < endB) {
      let x = i, y = j;
      while (i < endA || j < endB) {
        if (i < endA && j < endB && match(i, j)) break;
        if (j === endB || (i < endA && lengths[at(i + 1, j)] >= lengths[at(i, j + 1)])) i++;
        else j++;
      }
      let u = i, v = j;
      while (x < u && y < v && left[x] === right[y]) {
        offset += right[y++].length;
        x++;
      }
      while (u > x && v > y && left[u - 1] === right[v - 1]) { u--; v--; }
      const old = left.slice(x, u).join(''), now = right.slice(y, v).join('');
      if (old !== now) edits.push({ run, from: offset, to: offset + now.length, saved: old, current: now });
      if (edits.length > 100) return [];
      offset += right.slice(y, j).join('').length;
      if (i < endA && j < endB) {
        offset += right[j++].length;
        i++;
      }
    }
  }
  return edits;
}

export function applyWords(current: NodeJSON, edits: WordEdit[], selected: ReadonlySet<number>): NodeJSON {
  const content = [...(current.content ?? [])];
  if (!selected.size || [...selected].some(index => !Number.isInteger(index) || !edits[index]))
    throw Error('Review the wording again before combining.');
  for (let index = edits.length - 1; index >= 0; index--) {
    if (!selected.has(index)) continue;
    const { run, from, to, saved } = edits[index];
    const node = content[run], text = node.text!;
    content[run] = { ...node, text: text.slice(0, from) + saved + text.slice(to) };
  }
  return { ...current, content: content.filter(node => node.type !== 'text' || node.text) };
}
