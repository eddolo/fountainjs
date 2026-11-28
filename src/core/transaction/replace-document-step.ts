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
    let position = topLevelPosition(before, start);
    const ranges: number[] = [];
    const append = (lastOld: number, lastNew: number): void => {
      if (start === lastOld && start === lastNew) return;
      let oldSize = 0, newSize = 0;
      for (let index = start; index < lastOld; index++) oldSize += original[index].nodeSize;
      for (let index = start; index < lastNew; index++) newSize += replacement[index].nodeSize;
      ranges.push(position, oldSize, newSize);
      position += oldSize;
    };
    if (oldEnd === newEnd) {
      // Preserve the existing empty map for equivalent documents, including
      // root-metadata-only updates and values reopened from identical JSON.
      let differs = start;
      while (differs < oldEnd && original[differs].eq(replacement[differs])) differs++;
      if (differs === oldEnd) return StepMap.empty;
      for (let index = start + 1; index < oldEnd; index++) {
        if (original[index] !== replacement[index]) continue;
        append(index, index);
        position += original[index].nodeSize;
        start = index + 1;
      }
    }
    append(oldEnd, newEnd);
    return new StepMap(ranges);
  }
}
