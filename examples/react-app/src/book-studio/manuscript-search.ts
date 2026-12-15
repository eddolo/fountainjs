import { countTextMatches, findText, type Node, type SearchOptions, type TextMatch } from 'fountainjs-editor';

type Window = Parameters<typeof findText>[3];
type Path = readonly number[];
export type Passage = TextMatch & { pieces?: TextMatch[] };

// Search the same contiguous words the author sees. Only flatten inline
// wrappers in the temporary search tree. Keep real paths for every leaf.
function searchable(doc: Node) {
  const paths = new Map<string, Path[]>();
  function visit(node: Node, path: Path): Node {
    if (!node.childCount) return node;
    const wrapper = (n: Node) => n.type.name === 'html_anchor' || n.type.name === 'inline_direction';
    if (node.content.some(wrapper)) {
      const leaves: Node[] = [], originals: Path[] = [];
      function collect(parent: Node, prefix: Path) {
        parent.content.forEach((child, index) => {
          const next = [...prefix, index];
          if (wrapper(child)) collect(child, next);
          else {
            originals.push(next);
            leaves.push(child);
          }
        });
      }
      collect(node, path);
      paths.set(path.join('.'), originals);
      return node.copy(leaves);
    }
    let content: Node[] | undefined;
    node.content.forEach((child, index) => {
      if (!child.childCount) return;
      const next = visit(child, [...path, index]);
      if (next !== child) (content ??= [...node.content])[index] = next;
    });
    return content ? node.copy(content) : node;
  }
  return { doc: visit(doc, []), paths };
}

export function countPassages(doc: Node, query: string, options: SearchOptions) {
  return countTextMatches(searchable(doc).doc, query, options);
}

export function findPassages(doc: Node, query: string, options: SearchOptions, window?: Window): Passage[] {
  const tree = searchable(doc);
  return findText(tree.doc, query, options, window).map(hit => {
    const parent = hit.path.slice(0, -1);
    const paths = tree.paths.get(parent.join('.'));
    if (!paths) return hit;
    const first = hit.path.at(-1)!, last = hit.endPath.at(-1)!;
    const path = paths[first], endPath = paths[last];
    const match: Passage = { ...hit, path, endPath };
    // A contiguous run in one parent can use ordinary marked replacement.
    // Never let a range replacement swallow a bookmark or direction wrapper.
    if (first === last || paths.slice(first, last + 1).every((p, i) =>
      p.length === path.length && p.at(-1) === path.at(-1)! + i &&
      p.every((value, level) => level === p.length - 1 || value === path[level]))) return match;
    const pieces: TextMatch[] = [];
    for (let i = first; i <= last; i++) {
      const at = paths[i], node = at.reduce((n, index) => n.child(index), doc);
      if (!node.isText) throw Error('Search across a non-text boundary is unavailable.');
      const from = i === first ? hit.from : 0, to = i === last ? hit.to : node.text!.length;
      if (to > from) pieces.push({ path: at, endPath: at, from, to, text: node.text!.slice(from, to) });
    }
    match.pieces = pieces;
    return match;
  });
}
