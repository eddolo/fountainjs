let segmenter: Intl.Segmenter | undefined;

/** Inspect an index in UTF-16 coordinates. Older runtimes still delete whole code points. */
export function characterRange(text: string, index: number): [number, number] {
  if (typeof Intl.Segmenter === 'function') {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    // WebKit can include the previous character when probing a leading
    // surrogate. The trailing unit belongs to the same code point.
    const probe = text.codePointAt(index)! > 0xffff ? index + 1 : index;
    const { index: start, segment } = segmenter.segment(text).containing(probe)!;
    return [start, start + segment.length];
  }
  const low = text.charCodeAt(index), high = text.charCodeAt(index - 1);
  const start = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? index - 1 : index;
  return [start, start + (text.codePointAt(start)! > 0xffff ? 2 : 1)];
}

type Runs = readonly { isText: boolean; text?: string | null }[];

export function textRun(siblings: Runs, leaf: number, offset: number) {
  // Formatting can split one visible character into several model text runs.
  let first = leaf, last = leaf;
  while (siblings[first - 1]?.isText) first--;
  while (siblings[last + 1]?.isText) last++;
  let cursor = offset;
  for (let i = first; i < leaf; i++) cursor += siblings[i].text!.length;
  const text = siblings.slice(first, last + 1).map(node => node.text).join('');
  return { first, last, text, cursor };
}

export function isGraphemeBoundary(siblings: Runs, leaf: number, offset: number): boolean {
  const current = siblings[leaf].text ?? '';
  if (offset && /^[ -~]{2}$/.test(current.slice(offset - 1, offset + 1))) return true;
  const { text, cursor } = textRun(siblings, leaf, offset);
  return cursor === 0 || cursor === text.length || characterRange(text, cursor)[0] === cursor;
}
