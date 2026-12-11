import { Node } from '../schema';
import { StepMap, topLevelPosition } from './mapping';
import { Step } from './step';

/** Replaces the complete document, including root attributes, in one step. */
export class ReplaceDocumentStep extends Step {
  constructor(public readonly document: Node) { super(); }

  apply(before: Node): Node {
    if (this.document.type !== before.type || before.type !== before.type.schema.topNodeType) {
      throw new TypeError('Document replacement requires the same schema and root node type.');
    }
    before.type.schema.validate(this.document);
    return this.document;
  }

  override getMap(before: Node): StepMap {
    const original = before.content, replacement = this.document.content;
    let start = 0, oldEnd = original.length, newEnd = replacement.length;
    // Native snapshots may share actual blocks across the replacement. Their
    // positions can be mapped without guessing an identity from equal text.
    while (start < oldEnd && start < newEnd && original[start] === replacement[start]) start++;
    while (oldEnd > start && newEnd > start && original[oldEnd - 1] === replacement[newEnd - 1]) {
      oldEnd--; newEnd--;
    }
    if (start === oldEnd && start === newEnd) return StepMap.empty;
    if (oldEnd === newEnd) {
      let differs = start;
      while (differs < oldEnd && original[differs].eq(replacement[differs])) differs++;
      if (differs === oldEnd) return StepMap.empty;
    }
    let newStart = start;
    let position = topLevelPosition(before, start);
    const ranges: number[] = [];
    const append = (lastOld: number, lastNew: number): void => {
      if (start === lastOld && newStart === lastNew) return;
      let oldSize = 0, newSize = 0;
      for (let index = start; index < lastOld; index++) oldSize += original[index].nodeSize;
      for (let index = newStart; index < lastNew; index++) newSize += replacement[index].nodeSize;
      ranges.push(position, oldSize, newSize);
      position += oldSize;
    };
    if (start < oldEnd && start < newEnd) {
      const positions = new Map<Node, [number, number]>();
      for (let index = start; index < oldEnd; index++) {
        const node = original[index], pair = positions.get(node);
        if (pair) pair[0] = -1;
        else positions.set(node, [index, -1]);
      }
      for (let index = start; index < newEnd; index++) {
        const pair = positions.get(replacement[index]);
        if (pair) {
          if (pair[1] === -1) pair[1] = index;
          else pair[0] = -1;
        }
      }
      // Only unique shared blocks that keep their relative order with every
      // other candidate can separate changed ranges. A move stays a replacement.
      const anchors = [...positions.values()].filter(([old, next]) => old >= 0 && next >= 0);
      let following = newEnd;
      for (let index = anchors.length - 1; index >= 0; index--) {
        const pair = anchors[index];
        if (pair[1] >= following) pair[0] = -1;
        else following = pair[1];
      }
      let preceding = start - 1;
      for (const [old, next] of anchors) {
        if (next <= preceding) continue;
        preceding = next;
        if (old < 0) continue;
        append(old, next);
        position += original[old].nodeSize;
        start = old + 1;
        newStart = next + 1;
      }
    }
    append(oldEnd, newEnd);
    return new StepMap(ranges);
  }
}
