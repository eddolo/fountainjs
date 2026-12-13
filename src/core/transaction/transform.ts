import { Mark, MarkType, Node, type Attributes } from '../schema';
import { AddMarkStep } from './add-mark-step';
import { AddMarkRangeStep, RemoveMarkRangeStep } from './mark-range-step';
import { InsertTextStep } from './insert-text-step';
import { RemoveMarkStep } from './remove-mark-step';
import { MoveNodeStep, ReplaceStep } from './replace-step';
import { ReplaceDocumentStep } from './replace-document-step';
import { ReplaceNodeStep } from './replace-node-step';
import { ReplaceTextStep } from './replace-text-step';
import { ReplaceTextRangeStep } from './replace-text-range-step';
import { ReplaceRangeStep } from './replace-range-step';
import { SetNodeAttrsStep } from './set-node-attrs-step';
import { Step } from './step';
import { Mapping, type PositionMapper, type StepMap } from './mapping';

export class Transform {
  readonly originalDoc: Node;
  doc: Node;
  readonly steps: Step[] = [];
  readonly mapping = new Mapping();

  constructor(doc: Node) {
    this.originalDoc = doc;
    this.doc = doc;
  }

  get docChanged(): boolean {
    return this.steps.length > 0 && (!this.doc.eq(this.originalDoc) || this.steps.some(step => step instanceof MoveNodeStep));
  }

  step(step: Step): this {
    const before = this.doc;
    const next = step.apply(before);
    if (step instanceof MoveNodeStep || !next.eq(before)) {
      const map = step.getMap(before);
      const maps = step.getMaps?.(before);
      this.doc = next;
      this.steps.push(step);
      if (maps) {
        maps.forEach(part => this.mapping.appendMap(part));
        this.onStepApplied(before, next, map, new Mapping(maps));
      } else {
        this.mapping.appendMap(map);
        this.onStepApplied(before, next, map);
      }
    }
    return this;
  }

  protected onStepApplied(_before: Node, _after: Node, _map: StepMap, _mapping?: PositionMapper): void {}

  replace(from: number, to: number, content: readonly Node[] = []): this {
    return this.step(new ReplaceStep(from, to, content));
  }

  replaceDocument(document: Node): this {
    return this.step(new ReplaceDocumentStep(document));
  }

  replaceRange(from: number, to: number, text = '', boundaryMarks: readonly Mark[] = []): this {
    return this.step(new ReplaceRangeStep(from, to, text, boundaryMarks));
  }

  replaceNode(path: readonly number[], content: readonly Node[] = []): this {
    return this.step(new ReplaceNodeStep(path, content));
  }

  insertText(path: readonly number[], offset: number, text: string): this {
    return this.step(new InsertTextStep(path, offset, text));
  }

  replaceText(path: readonly number[], from: number, to: number, text: string): this {
    return this.step(new ReplaceTextStep(path, from, to, text));
  }

  replaceTextRange(
    startPath: readonly number[],
    from: number,
    endPath: readonly number[],
    to: number,
    text: string,
  ): this {
    return this.step(new ReplaceTextRangeStep(startPath, from, endPath, to, text));
  }

  addMark(path: readonly number[], from: number, to: number, mark: Mark): this {
    return this.step(new AddMarkStep(path, from, to, mark));
  }

  addMarkRange(startPath: readonly number[], from: number, endPath: readonly number[], to: number, mark: Mark): this {
    return this.step(new AddMarkRangeStep(startPath, from, endPath, to, mark));
  }

  removeMark(path: readonly number[], from: number, to: number, markType: MarkType): this {
    return this.step(new RemoveMarkStep(path, from, to, markType));
  }

  removeMarkRange(startPath: readonly number[], from: number, endPath: readonly number[], to: number, markType: MarkType): this {
    return this.step(new RemoveMarkRangeStep(startPath, from, endPath, to, markType));
  }

  setNodeAttrs(path: readonly number[], attrs: Attributes): this {
    return this.step(new SetNodeAttrsStep(path, attrs));
  }
}
