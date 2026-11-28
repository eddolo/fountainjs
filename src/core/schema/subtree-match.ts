import type { Node } from './node';

/** Cache intrinsic facts about immutable subtrees without retaining snapshots. */
export function createSubtreeMatcher(matches: (node: Node) => boolean): (node: Node) => boolean {
  const cache = new WeakMap<Node, boolean>();
  return function visit(node) {
    const known = cache.get(node);
    if (known !== undefined) return known;
    const result = matches(node) || node.content.some(visit);
    cache.set(node, result);
    return result;
  };
}
