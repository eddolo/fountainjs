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
