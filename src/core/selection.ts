import type { Node } from './schema';
import { TableMap } from './table-map';
import { comparePaths, getNodeAtPath } from './transaction/path';
import { childOffset } from './schema/child-offset';
import { childNear, resolveDocumentPoint } from './transaction/document-point';

export type SelectionKind = 'text' | 'node' | 'gap' | 'all' | 'cell' | 'range';
export type SelectionAssociation = -1 | 1;

interface TextPoint {
  readonly path: readonly number[];
  readonly offset: number;
}

function validatePath(path: readonly number[]): void {
  if (!path.every((part) => Number.isInteger(part) && part >= 0)) {
    throw new RangeError('Invalid selection path.');
  }
}

function validateOffset(offset: number): void {
  if (!Number.isInteger(offset) || offset < 0) throw new RangeError('Invalid selection range.');
}

// Seek from the requested position. A bounded search projects only text
// strictly intersecting the range. Carets also admit empty text leaves.
function seekText(node: Node, path: readonly number[], before: number, target: number,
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
    const found = seekText(child, [...path, index], at, target, reverse, limit);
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

function nearestTextPoint(doc: Node, position: number, association: SelectionAssociation = 1): TextPoint {
  const reverse = association < 0;
  return seekText(doc, [], -1, position, reverse)
    ?? seekText(doc, [], -1, reverse ? -Infinity : Infinity, !reverse)
    ?? { path: [], offset: 0 };
}

function structuralRangeAtPath(doc: Node, path: readonly number[]): { from: number; to: number } {
  validatePath(path);
  if (!path.length) return { from: 0, to: Math.max(0, doc.nodeSize - 2) };
  let node = doc;
  let position = 0;
  for (let depth = 0; depth < path.length; depth += 1) {
    const index = path[depth] as number;
    position += childOffset(node, index);
    node = node.child(index);
    if (depth < path.length - 1) position += 1;
  }
  return { from: position, to: position + node.nodeSize };
}

function structuralGapAtPosition(doc: Node, target: number): { parentPath: readonly number[]; index: number } | null {
  const point = resolveDocumentPoint(doc, target);
  if (point.kind !== 'boundary') return null;
  const parent = getNodeAtPath(doc, point.parentPath);
  const before = parent.content[point.index - 1], after = parent.content[point.index];
  return (!before && !after) || before?.type.isInline || after?.type.isInline ? null : point;
}

function projectionForNode(doc: Node, nodePath: readonly number[]): { start: TextPoint; end: TextPoint } {
  const node = getNodeAtPath(doc, nodePath);
  const start = seekText(node, nodePath, -1, -Infinity, false);
  if (start) return { start, end: seekText(node, nodePath, -1, Infinity, true)! };
  const point = nearestTextPoint(doc, structuralRangeAtPath(doc, nodePath).from);
  return { start: point, end: point };
}

/** Common immutable selection state. `path`/offset fields are a text projection. */
export abstract class BaseSelection {
  abstract readonly kind: SelectionKind;
  readonly path: readonly number[];
  readonly endPath: readonly number[];
  readonly from: number;
  readonly to: number;

  protected constructor(path: readonly number[], from: number, to: number, endPath: readonly number[]) {
    validatePath(path);
    validatePath(endPath);
    validateOffset(from);
    validateOffset(to);
    const order = comparePaths(path, endPath);
    if (order > 0 || (order === 0 && to < from)) {
      throw new RangeError('Selection range is reversed.');
    }
    this.path = Object.freeze([...path]);
    this.endPath = Object.freeze([...endPath]);
    this.from = from;
    this.to = to;
  }

  get isSingleText(): boolean { return false; }
  get isCollapsed(): boolean { return false; }

  protected projectionEq(other: BaseSelection): boolean {
    return this.from === other.from && this.to === other.to
      && comparePaths(this.path, other.path) === 0
      && comparePaths(this.endPath, other.endPath) === 0;
  }

  abstract eq(other: BaseSelection): boolean;
}

/** A caret or ordered range inside editable text. Kept as `Selection` for API compatibility. */
export class Selection extends BaseSelection {
  readonly kind = 'text' as const;

  constructor(path: readonly number[], from: number, to: number = from, endPath: readonly number[] = path) {
    super(path, from, to, endPath);
  }

  static cursor(path: readonly number[], offset: number): Selection {
    return new Selection(path, offset, offset);
  }

  static createCursor(path: readonly number[], offset: number): Selection {
    return Selection.cursor(path, offset);
  }

  static range(startPath: readonly number[], from: number, endPath: readonly number[], to: number): Selection {
    return new Selection(startPath, from, to, endPath);
  }

  override get isSingleText(): boolean { return comparePaths(this.path, this.endPath) === 0; }
  override get isCollapsed(): boolean { return this.isSingleText && this.from === this.to; }

  eq(other: BaseSelection): boolean {
    return other.kind === 'text' && this.projectionEq(other);
  }
}

/** A directed document range with text or structural endpoints.
 * `path`/offset fields remain a legacy projection. `textSelection` is null when
 * the range contains no editable text; it must not format neighboring text. */
export class RangeSelection extends BaseSelection {
  readonly kind = 'range' as const;
  readonly structuralFrom: number;
  readonly structuralTo: number;
  readonly textSelection: Selection | null;

  constructor(doc: Node, public readonly anchor: number, public readonly head: number) {
    const from = Math.min(anchor, head), to = Math.max(anchor, head);
    const endpoint = (position: number, reverse: boolean): TextPoint | null => {
      const point = resolveDocumentPoint(doc, position, reverse ? -1 : 1);
      if (from === to) return point.kind === 'text' ? point : null;
      if (point.kind === 'text' && !doc.type.spec.atom) {
        const leaf = getNodeAtPath(doc, point.path);
        if (!leaf.type.spec.atom && (reverse ? point.offset > 0 : point.offset < leaf.nodeSize)) return point;
      }
      return seekText(doc, [], -1, position, reverse, reverse ? from : to);
    };
    const first = endpoint(from, false), last = from === to ? first : endpoint(to, true);
    const projection = first && last ? Selection.range(first.path, first.offset, last.path, last.offset) : null;
    const point = projection ? null : nearestTextPoint(doc, from);
    super(projection?.path ?? point!.path, projection?.from ?? point!.offset,
      projection?.to ?? point!.offset, projection?.endPath ?? point!.path);
    this.structuralFrom = from;
    this.structuralTo = to;
    this.textSelection = projection;
    if (projection) Object.freeze(projection);
    Object.freeze(this);
  }

  get backward(): boolean { return this.anchor > this.head; }
  override get isCollapsed(): boolean { return this.anchor === this.head; }

  eq(other: BaseSelection): boolean {
    return other instanceof RangeSelection && this.anchor === other.anchor && this.head === other.head;
  }
}

/** Selects one complete non-root document node while retaining a text projection. */
export class NodeSelection extends BaseSelection {
  readonly kind = 'node' as const;
  readonly nodePath: readonly number[];
  readonly nodeType: string;
  readonly structuralFrom: number;
  readonly structuralTo: number;

  constructor(doc: Node, nodePath: readonly number[]) {
    if (!nodePath.length) throw new RangeError('Use AllSelection for root.');
    const node = getNodeAtPath(doc, nodePath);
    if (node.isText) throw new Error('NodeSelection cannot target text.');
    const projection = projectionForNode(doc, nodePath);
    super(projection.start.path, projection.start.offset, projection.end.offset, projection.end.path);
    const range = structuralRangeAtPath(doc, nodePath);
    this.nodePath = Object.freeze([...nodePath]);
    this.nodeType = node.type.name;
    this.structuralFrom = range.from;
    this.structuralTo = range.to;
  }

  eq(other: BaseSelection): boolean {
    return other instanceof NodeSelection
      && comparePaths(this.nodePath, other.nodePath) === 0
      && this.nodeType === other.nodeType;
  }
}

/** Selects a structural insertion point between document nodes. */
export class GapSelection extends BaseSelection {
  readonly kind = 'gap' as const;
  readonly parentPath: readonly number[];
  readonly index: number;

  constructor(
    doc: Node,
    public readonly position: number,
    public readonly association: SelectionAssociation = 1,
  ) {
    const maximum = Math.max(0, doc.nodeSize - 2);
    if (!Number.isInteger(position) || position < 0 || position > maximum) {
      throw new RangeError(`Invalid gap selection position: ${position}.`);
    }
    const point = nearestTextPoint(doc, position, association);
    super(point.path, point.offset, point.offset, point.path);
    const gap = structuralGapAtPosition(doc, position);
    if (!gap) throw new Error(`Position ${position} is not a structural gap.`);
    this.parentPath = gap.parentPath;
    this.index = gap.index;
  }

  override get isCollapsed(): boolean { return true; }

  eq(other: BaseSelection): boolean {
    return other instanceof GapSelection
      && this.position === other.position
      && this.association === other.association;
  }
}

/** Selects the complete document. */
export class AllSelection extends BaseSelection {
  readonly kind = 'all' as const;

  constructor(doc: Node) {
    const { start, end } = projectionForNode(doc, []);
    super(start.path, start.offset, end.offset, end.path);
  }

  eq(other: BaseSelection): boolean { return other instanceof AllSelection; }
}

interface CellSelectionData {
  readonly paths: readonly (readonly number[])[];
  readonly start: TextPoint;
  readonly end: TextPoint;
  readonly rowFrom: number;
  readonly rowTo: number;
  readonly columnFrom: number;
  readonly columnTo: number;
}

function cellSelectionData(doc: Node, anchorPath: readonly number[], headPath: readonly number[]): CellSelectionData {
  const anchor = getNodeAtPath(doc, anchorPath);
  const head = getNodeAtPath(doc, headPath);
  const cellNames = new Set(['table_cell', 'table_header']);
  if (!cellNames.has(anchor.type.name) || !cellNames.has(head.type.name)) {
    throw new Error('CellSelection requires table_cell paths.');
  }
  if (anchorPath.length < 3 || headPath.length !== anchorPath.length) {
    throw new Error('CellSelection requires one table.');
  }
  const tablePath = anchorPath.slice(0, -2);
  if (comparePaths(tablePath, headPath.slice(0, -2)) !== 0) {
    throw new Error('CellSelection cannot cross tables.');
  }
  const table = getNodeAtPath(doc, tablePath);
  if (table.type.name !== 'table') throw new Error('CellSelection requires a table.');
  const map = TableMap.create(table, tablePath);
  const rect = map.rectangleBetween(anchorPath, headPath);
  const paths = map.cellsInRect(rect).map((cell) => cell.path);
  if (!paths.length) throw new Error('CellSelection is empty.');
  const firstProjection = projectionForNode(doc, paths[0] as readonly number[]);
  const lastProjection = projectionForNode(doc, paths.at(-1) as readonly number[]);
  return {
    paths: Object.freeze(paths.map((path) => Object.freeze(path))),
    start: firstProjection.start,
    end: lastProjection.end,
    ...rect,
  };
}

/** Selects a rectangular group of cells in one table. */
export class CellSelection extends BaseSelection {
  readonly kind = 'cell' as const;
  readonly anchorCellPath: readonly number[];
  readonly headCellPath: readonly number[];
  readonly cellPaths: readonly (readonly number[])[];
  readonly rowFrom: number;
  readonly rowTo: number;
  readonly columnFrom: number;
  readonly columnTo: number;

  constructor(doc: Node, anchorCellPath: readonly number[], headCellPath: readonly number[] = anchorCellPath) {
    const data = cellSelectionData(doc, anchorCellPath, headCellPath);
    super(data.start.path, data.start.offset, data.end.offset, data.end.path);
    this.anchorCellPath = Object.freeze([...anchorCellPath]);
    this.headCellPath = Object.freeze([...headCellPath]);
    this.cellPaths = data.paths;
    this.rowFrom = data.rowFrom;
    this.rowTo = data.rowTo;
    this.columnFrom = data.columnFrom;
    this.columnTo = data.columnTo;
  }

  eq(other: BaseSelection): boolean {
    return other instanceof CellSelection
      && comparePaths(this.anchorCellPath, other.anchorCellPath) === 0
      && comparePaths(this.headCellPath, other.headCellPath) === 0;
  }
}

export type AnySelection = Selection | NodeSelection | GapSelection | AllSelection | CellSelection | RangeSelection;

/** Prefer the established text/gap caret types; retain an exact structural
 * caret when neither can represent an inline or empty-content boundary. */
export function selectionAtPosition(doc: Node, position: number, association: SelectionAssociation = 1): AnySelection {
  const point = resolveDocumentPoint(doc, position, association);
  if (point.kind === 'text') return Selection.cursor(point.path, point.offset);
  try { return new GapSelection(doc, position, association); }
  catch { return new RangeSelection(doc, position, position); }
}

export function isTextSelection(selection: BaseSelection): selection is Selection {
  return selection.kind === 'text';
}
