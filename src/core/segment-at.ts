let segmenter: Intl.Segmenter | undefined;

/** A paint pass may reuse one segmentation for many peers in the same text. */
export function segmentAt(text: string, index: number, cache?: Map<string, Intl.Segments>) {
  let segments = cache?.get(text);
  if (!segments) {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    segments = segmenter.segment(text);
    cache?.set(text, segments);
  }
  // WebKit can include the previous character when probing a leading
  // surrogate. The trailing unit belongs to the same code point.
  return segments.containing(text.codePointAt(index)! > 0xffff ? index + 1 : index);
}
