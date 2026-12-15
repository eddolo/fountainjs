import type { Node, TextMatch } from 'fountainjs-editor';

import type { WritingPlace } from './library';

export type PassageCursor = { original: WritingPlace; mapped?: WritingPlace };

// The preview receives a reading-order subset of findText results from this
// exact snapshot. Work in original coordinates, copying each ancestor once.
// Live editor transactions and history are still staged by replaceSections.
export function replacePassages(doc: Node, hits: readonly TextMatch[], valueFor: string | ((hit: TextMatch) => string),
  positions?: Map<TextMatch, TextMatch>, cursor?: PassageCursor): Node {
  if (!hits.length) return doc;
  const invalid = () => { throw Error('The manuscript changed. Review the matches again.'); };
  const visit = (parent: Node, path: readonly number[], first: number, last: number, track?: PassageCursor): Node => {
    const depth = path.length;
    const content: Node[] = [];
    const target = track?.original.path[depth];
    // The input index follows the original tree. The output path follows
    // surviving runs, including any ancestors shifted by earlier edits.
    const remember = (at: number) => {
      if (!track || track.mapped) return;
      track.mapped = { section: track.original.section, offset: at,
        path: [...path, content.length, ...track.original.path.slice(depth + 1)] };
    };
    let written = 0;
    let child = 0, offset = 0;
    let pieces: string[] = [];
    let continuation = false;
    const emit = (node: Node) => {
      const value = pieces.join('');
      // A previous cross-run edit drops an empty suffix, including one
      // emptied by another deletion in the same review.
      if (value || !continuation) content.push(node.withText(value));
      else if (track?.mapped?.path[depth] === content.length && content.at(-1)?.isText) {
        // Two adjacent deletions can remove this continuation entirely.
        // Its former start is now the end of the previous surviving text.
        track.mapped = { section: track.original.section, path: [...path, content.length - 1],
          offset: content.at(-1)!.nodeSize };
      }
      pieces = [];
      written = 0;
    };
    const flush = () => {
      const node = parent.child(child);
      const tail = node.text?.slice(offset);
      if (track && child === target) remember(written + track.original.offset - offset);
      // A cross-run edit consumes its ending run when there is no suffix.
      if (pieces.length) {
        pieces.push(tail ?? '');
        emit(node);
      } else if (!offset) content.push(node);
      else if (tail) content.push(node.withText(tail));
      child++;
      offset = 0;
      continuation = false;
    };
    for (let i = first; i < last;) {
      const hit = hits[i], start = hit.path[depth], end = hit.endPath[depth];
      if (start < child || end < start || end >= parent.childCount || hit.path.length !== hit.endPath.length) invalid();
      while (child < start) flush();
      if (depth + 1 < hit.path.length) {
        if (start !== end || offset || pieces.length) invalid();
        let next = i + 1;
        while (next < last && hits[next].path[depth] === start) next++;
        content.push(visit(parent.child(start), [...path, content.length], i, next, target === start ? track : undefined));
        child++;
        i = next;
        continue;
      }
      const text = parent.child(start).text, suffix = parent.child(end).text;
      if (text === undefined || suffix === undefined || hit.from < offset || hit.from >= text.length
        || hit.to > suffix.length || hit.to <= (start === end ? hit.from : 0)) return invalid();
      // Record the output coordinate while copying. Earlier replacements can
      // change both the offset and the number of surviving formatted runs.
      const from = written + hit.from - offset;
      const replacement = typeof valueFor === 'string' ? valueFor : valueFor(hit);
      written = from + replacement.length;
      if (track && target !== undefined && start <= target && target <= end) {
        const at = track.original.offset;
        if (target === start && at <= hit.from) remember(from + at - hit.from);
        else if (target < end || at <= hit.to) remember(written);
      }
      if (positions) {
        const target = [...path, content.length];
        positions.set(hit, { path: target, endPath: target, from, to: written, text: replacement });
      }
      pieces.push(text.slice(offset, hit.from), replacement);
      if (start !== end) {
        emit(parent.child(start));
        continuation = true;
        child = end;
      }
      offset = hit.to;
      i++;
    }
    while (child < parent.childCount) flush();
    return parent.copy(content);
  };
  return visit(doc, [], 0, hits.length, cursor);
}
