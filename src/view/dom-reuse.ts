import type { Decoration } from '../core/decoration';
import type { Node } from '../core/schema';
import { createSubtreeMatcher } from '../core/schema/subtree-match';
import type { MountedDocumentNode } from './dom-renderer';

export const hasContextualDOM = createSubtreeMatcher(node => {
  const contextual = node.type.spec.contextualDOM;
  return typeof contextual === 'function' ? contextual(node) : contextual === true;
});

export function isolatedReplacement(content: readonly Node[], previous: readonly MountedDocumentNode[]): number | undefined {
  if (content.length !== previous.length) return undefined;
  let changed = -1;
  for (let index = 0; index < content.length; index++) {
    if (content[index] === previous[index].node) continue;
    if (changed !== -1) return undefined;
    changed = index;
  }
  // A shared or moved identity still needs the full matching rules, even
  // when only one position changed.
  if (changed !== -1 && previous.some(entry => entry.node === content[changed])) return undefined;
  return changed;
}

// Inline paint is local to the blocks it intersects. Walk old and new
// offsets separately because typing before a highlight shifts its position.
export function inlineReplacements(
  doc: Node, previous: readonly MountedDocumentNode[],
  before: readonly Decoration[], after: readonly Decoration[], sameDocument: boolean,
): [number, number][] | undefined {
  if (doc.childCount !== previous.length || before.some(d => d.type !== 'inline')
    || after.some(d => d.type !== 'inline')) return;
  if (sameDocument) {
    const old = before;
    before = before.filter((d, i) => !after[i] || !d.eq(after[i]));
    after = after.filter((d, i) => !old[i] || !d.eq(old[i]));
  }
  const changes: [number, number][] = [];
  let from = 0, was = 0, a = 0, b = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i), prior = previous[i].node;
    const end = from + node.nodeSize, oldEnd = was + prior.nodeSize;
    while (a < before.length && before[a].to <= was) a++;
    while (b < after.length && after[b].to <= from) b++;
    if (node !== prior || before[a]?.from < oldEnd || after[b]?.from < end) changes.push([i, from]);
    was = oldEnd;
    from = end;
  }
  return changes;
}
