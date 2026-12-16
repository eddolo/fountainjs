import type { TextPoint } from './mapping';
import type { Node } from '../schema';
import { knownChildOffset } from '../schema/child-offset';

export interface DocumentTextPoint {
  readonly kind: 'text';
  readonly position: number;
  readonly path: readonly number[];
  readonly offset: number;
}

export interface DocumentBoundaryPoint {
  readonly kind: 'boundary';
  readonly position: number;
  readonly parentPath: readonly number[];
  readonly index: number;
}

export type DocumentPoint = DocumentTextPoint | DocumentBoundaryPoint;

// Store one relative offset per visited group of siblings. Nodes are immutable,
// so moved subtrees can reuse offsets without retaining a previous document.
const stride = 64;
const offsets = new WeakMap<Node, number[]>();

/** First child ending at or beyond the target, including equal-offset runs. */
export function childNear(parent: Node, contentStart: number, position: number) {
  let before = contentStart;
  let start = 0;
  let checkpoints: number[] | undefined;
  if (parent.childCount > stride && position > contentStart) {
    checkpoints = offsets.get(parent);
    if (!checkpoints) {
      checkpoints = [0];
      offsets.set(parent, checkpoints);
    }
    // Start strictly before the target. At equal offsets, the preceding
    // child and empty text runs determine which side owns the endpoint.
    let low = 0, high = checkpoints.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (checkpoints[mid] < position - contentStart) low = mid;
      else high = mid;
    }
    start = low * stride;
    before += checkpoints[low];
    // A path-to-position query on the previous snapshot can give us a
    // closer starting point on the very first lookup after a local edit.
    const prefix = low === checkpoints.length - 1 && knownChildOffset(parent);
    if (prefix && prefix.index > start) {
      let index = prefix.index, at = contentStart + prefix.position;
      // A range may start just before the most recent path. Bound reverse
      // work and never start at a tie, even across zero-width text runs.
      const stop = Math.max(start, index - stride);
      while (index > stop && at >= position) at -= parent.content[--index].nodeSize;
      if (at < position) {
        start = index;
        before = at;
      }
    }
  }
  for (let index = start; index < parent.childCount; index += 1) {
    if (checkpoints && index === checkpoints.length * stride) checkpoints.push(before - contentStart);
    const after = before + parent.content[index].nodeSize;
    if (after >= position) return { index, before };
    before = after;
  }
  return { index: parent.childCount, before };
}

/** Resolve a structural position without projecting an atom/gap onto nearby text.
 * Non-root nodes own opening/closing units. Opaque/leaf node interiors are not
 * editable endpoints; their before/after boundaries are valid. */
export function resolveDocumentPoint(doc: Node, position: number, association: -1 | 1 = 1): DocumentPoint {
  if (!Number.isInteger(position) || position < 0 || position > doc.nodeSize - 2) {
    throw new RangeError(`Invalid document position: ${position}.`);
  }
  const text = (path: readonly number[], offset: number): DocumentTextPoint => (
    Object.freeze({ kind: 'text', position, path: Object.freeze([...path]), offset })
  );
  const boundary = (path: readonly number[], index: number): DocumentBoundaryPoint => (
    Object.freeze({ kind: 'boundary', position, parentPath: Object.freeze([...path]), index })
  );
  const visit = (parent: Node, path: readonly number[], contentStart: number): DocumentPoint => {
    if (position === contentStart + parent.nodeSize - 2) {
      const last = parent.content.at(-1);
      return last?.isText ? text([...path, parent.childCount - 1], last.nodeSize) : boundary(path, parent.childCount);
    }
    let { index, before } = childNear(parent, contentStart, position);
    for (; index < parent.childCount; index++) {
      const child = parent.child(index), after = before + child.nodeSize;
      if (position === before) {
        const previous = parent.content[index - 1];
        if (association < 0 && previous?.isText) return text([...path, index - 1], previous.nodeSize);
        if (child.isText) {
          if (association > 0 && !child.nodeSize && parent.content[index + 1]?.isText) { before = after; continue; }
          return text([...path, index], 0);
        }
        return previous?.isText ? text([...path, index - 1], previous.nodeSize) : boundary(path, index);
      }
      if (position < after) {
        if (child.isText) return text([...path, index], position - before);
        if (child.type.spec.atom || !child.type.spec.content) {
          throw new RangeError(`Position ${position} is inside an opaque node.`);
        }
        return visit(child, [...path, index], before + 1);
      }
      if (position === after) {
        const next = parent.content[index + 1];
        if (association > 0 && next?.isText) return text([...path, index + 1], 0);
        if (child.isText) return text([...path, index], child.nodeSize);
        return next?.isText ? text([...path, index + 1], 0) : boundary(path, index + 1);
      }
      before = after;
    }
    return boundary(path, parent.childCount);
  };
  return visit(doc, [], 0);
}

// Seek from the requested position. A bounded search projects only text
// strictly intersecting the range. Carets also admit empty text leaves.
export function seekText(node: Node, path: readonly number[], before: number, target: number,
  reverse: boolean, limit?: number): TextPoint | null {
  if (limit !== undefined && node.type.spec.atom) return null;
  if (node.isText) {
    const end = before + node.nodeSize;
    if (limit !== undefined) {
      if (reverse ? before >= target || end <= limit : end <= target || before >= limit) return null;
    } else if (node.nodeSize ? (reverse ? before >= target : end <= target)
                             : (reverse ? before > target : end < target)) return null;
    return { path, offset: Math.max(0, Math.min(node.nodeSize, target - before)) };
  }
  // For a backward caret, seek past all empty runs at the same offset.
  let { index, before: at } = reverse && target >= before + node.nodeSize - 1
    ? { index: node.childCount, before: before + node.nodeSize - 1 }
    : childNear(node, before + 1, reverse ? target + 1 : target);
  if (reverse && index === node.childCount && index) at -= node.child(--index).nodeSize;
  while (index >= 0 && index < node.childCount) {
    const child = node.child(index);
    if (limit !== undefined && (reverse ? at + child.nodeSize <= limit : at >= limit)) break;
    const found = seekText(child, path.concat(index), at, target, reverse, limit);
    if (found) return found;
    if (reverse) {
      if (--index >= 0) at -= node.child(index).nodeSize;
    } else {
      at += child.nodeSize;
      index++;
    }
  }
  return null;
}
