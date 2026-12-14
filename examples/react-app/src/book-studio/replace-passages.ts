import type { Node, TextMatch } from 'fountainjs-editor';

// The preview receives a reading-order subset of findText results from this
// exact snapshot. Work in original coordinates, copying each ancestor once.
// Live editor transactions and history are still staged by replaceSections.
export function replacePassages(doc: Node, hits: readonly TextMatch[], valueFor: string | ((hit: TextMatch) => string),
  positions?: Map<TextMatch, TextMatch>): Node {
  if (!hits.length) return doc;
  const invalid = () => { throw Error('The manuscript changed. Review the matches again.'); };
  const visit = (parent: Node, path: readonly number[], first: number, last: number): Node => {
    const depth = path.length;
    const content: Node[] = [];
    let written = 0;
    let child = 0, offset = 0;
    let pieces: string[] = [];
    let continuation = false;
    const emit = (node: Node) => {
      const value = pieces.join('');
      // A previous cross-run edit drops an empty suffix, including one
      // emptied by another deletion in the same review.
      if (value || !continuation) content.push(node.withText(value));
      pieces = [];
      written = 0;
    };
    const flush = () => {
      const node = parent.child(child);
      const tail = node.text?.slice(offset);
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
        content.push(visit(parent.child(start), [...path, content.length], i, next));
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
  return visit(doc, [], 0, hits.length);
}
