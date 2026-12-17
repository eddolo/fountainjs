import type * as Y from 'yjs';
import type { AttributeSpec, Attributes, Mark, MarkJSON, NodeType } from '../core/schema';
import { Schema, MarkType } from '../core/schema/schema';
import { Node } from '../core/schema/node';
import { Mark as ModelMark } from '../core/schema/mark';
import { checkAttrs, computeAttrs, hasStableAttributeRule, isDeeplyImmutable } from '../core/schema/attributes';
import { freezeAttributes } from '../core/schema/node-spec';
import { Mapping } from '../core/transaction/mapping';
import type { Step } from '../core/transaction/step';
import type { Transaction } from '../core/transaction/transaction';
import { ReplaceNodeStep } from '../core/transaction/replace-node-step';
import { ReplaceStep } from '../core/transaction/replace-step';
import { ReplaceTextRangeStep } from '../core/transaction/replace-text-range-step';
import { ReplaceTextStep } from '../core/transaction/replace-text-step';
import { getNodeAtPath, getTextLeaves, replaceNodeAtPath } from '../core/transaction/path';
import { requireStructuralCompaction, RetainedNodeStore, retainedNameKey as nameKey, retainedKeyName as keyName, validateRetainedMetadata, type RetainedNodeProjection, type RetainedNodeSeed } from './retained-nodes';
import { checkRetainedFormatCapacity, LEAF, ORDER, RetainedTextStore, validateRetainedTextFormat, type RetainedTextRun, type RetainedTextPartition } from './retained-text';
import { planRetainedNodeStarts, planRetainedText, type RetainedTextPlan } from './retained-mapping';
import { retainedMapExceeds } from './retained-map-capacity';
import { assertRetainedWireString } from './retained-wire';

const VERSION = 'fountain-retained-document/3';
const MAX_SPLIT_PLACEMENTS = 100_000;
const leafIdentity = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
const EMPTY_ATTRS = freezeAttributes({});
const LEFT_ATTRS = freezeAttributes({ align: 'left' });
const wrapperContent: ReadonlyMap<string, string> = new Map([
  ['blockquote', 'block+'], ['list_item', 'block+'], ['task_item', 'block+'],
  ['bullet_list', 'list_item+'], ['ordered_list', 'list_item+'], ['task_list', 'task_item+'],
]);
const pathKey = (path: readonly number[]) => path.join('.');
// Callers compare validated portable metadata/documents, or missing fields.
// Object-key order is immaterial; avoid sorted copies of entire documents.
const same = (left: unknown, right: unknown): boolean => {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length && left.every((entry, index) => same(entry, right[index]));
  if (Array.isArray(right)) return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>, keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
};
// Reused model values must also retain the factory's deterministic key order.
// Compare data directly rather than invoking host-defined toJSON methods.
const sameOrdered = (left: unknown, right: unknown): boolean => {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
    || Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left)) {
    if (left.length !== (right as unknown[]).length || Object.getPrototypeOf(left) !== Array.prototype || Object.getPrototypeOf(right) !== Array.prototype) return false;
  } else {
    const prototype = Object.getPrototypeOf(right);
    if (prototype !== null && prototype !== Object.prototype) return false;
  }
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>, keys = Object.keys(a), next = Object.keys(b);
  if (keys.length !== next.length) return false;
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index]!;
    if (key !== next[index] || !sameOrdered(a[key], b[key])) return false;
  }
  return true;
};
interface Binding { id: string; from: number; length: number; modelFrom: number; leaf: string }
type TextIndexEdit = { path: readonly number[]; binding: Binding; after: Node } | 'remote';
interface GroupState { parent: string; value: RetainedNodeProjection }
interface Leaf { node: Node; path: number[]; at: number; leaf: string }
interface Group { parent: string; leaves: Leaf[]; ids: string[]; field: string; pieces: Piece[]; empty: boolean; preserved?: boolean }
interface Piece { original: string; from: number; to: number; at: number; group: Group; start?: unknown; end?: unknown; id?: string; leaf: Leaf }
interface Segment { original: string; id: string; from: number; to: number; group: Group }
interface Fragment { node: Node; id?: string; leaf?: string; bindings?: Binding[]; children?: Fragment[] }
interface TextFragment { text: string; attrs: Attributes; marks: readonly Mark[]; leaf: string; bindings: Binding[] }
interface ProjectionFrame {
  readonly projection: ReturnType<RetainedNodeStore['project']>;
  readonly partitions: Map<string, RetainedTextPartition>;
  readonly visibleStreams: ReadonlyMap<string, number>;
  readonly placements: ReadonlyMap<string, SplitPlacement>;
}
interface PriorRemoteFrame { readonly frame: ProjectionFrame; readonly transaction: Y.Transaction }
interface NativeFrameEdit {
  frame: ProjectionFrame;
  partitions: readonly RetainedTextPartition[];
  guard: () => boolean;
  path: readonly number[];
  binding: Binding;
}

function refreshFrame(frame: ProjectionFrame, partitions: readonly RetainedTextPartition[], reuse: boolean): ProjectionFrame {
  const next = reuse ? frame : { ...frame, partitions: new Map(frame.partitions) };
  for (const partition of partitions) if (next.partitions.has(partition.id)) next.partitions.set(partition.id, partition);
  return next;
}
type StaticAttributes = readonly [string, AttributeSpec][];
const factoryFields = ['attrs', 'validate'] as const;

const nativeMarkReader = Schema.prototype.markFromJSON, nativeMark = Schema.prototype.mark;
const nativeCreate = MarkType.prototype.create, nativeFromJSON = ModelMark.fromJSON;

function staticFactory(schema: Schema, type: NodeType | MarkType, kind: 'node' | 'root' | 'mark'): StaticAttributes | undefined {
  if (kind === 'mark' && (schema.markFromJSON !== nativeMarkReader || schema.mark !== nativeMark
    || type.create !== nativeCreate || ModelMark.fromJSON !== nativeFromJSON)) return;
  if (Object.getOwnPropertyDescriptor(kind === 'mark' ? schema.marks : schema.nodes, type.name)?.value !== type) return;
  const spec = Object.getOwnPropertyDescriptor(type, 'spec')?.value as NodeType['spec'] | undefined;
  if (!spec || Object.getPrototypeOf(spec) !== Object.prototype) return;
  for (const key of factoryFields) if (key in spec && !('value' in (Object.getOwnPropertyDescriptor(spec, key) ?? {}))) return;
  if (kind === 'node' && (spec.validate || type.name === 'text' && spec.attrs)) return;
  if (!spec.attrs) return [];
  const attrs: [string, AttributeSpec][] = [];
  for (const name of Object.keys(spec.attrs)) {
    const rule = Object.getOwnPropertyDescriptor(spec.attrs, name)?.value as AttributeSpec | undefined;
    if (!rule || !hasStableAttributeRule(rule)) return;
    attrs.push([name, rule]);
  }
  return attrs;
}

interface TextProjection {
  model: Node;
  factories: ReadonlyMap<NodeType, StaticAttributes>;
  marks: ReadonlyMap<MarkType, { name: string; attrs: StaticAttributes }>;
  checkedMarks: { input: MarkJSON; mark: Mark }[];
  inlineLeaves: { source: RetainedNodeProjection; node: Node }[];
}

function plainFields(fields: Readonly<Record<string, string>>, keys = Object.keys(fields)): boolean {
  return fields[ORDER] === '[]' && keys.length === 2 && keys.includes(LEAF) && keys.includes(ORDER);
}

function plainPartition(partition: RetainedTextPartition, leaf: string): string | undefined {
  const run = partition.runs[0], attrs = run?.attributes;
  if (partition.runs.length === 1 && run.text.length && attrs?.[LEAF] === leaf && plainFields(attrs)) return run.text;
}
interface SplitPlacement { root: string; rootToken: string; token: string; partition: string }
interface JoinedTail { root: string; rootToken: string; anchor: unknown; children: readonly (readonly [string, string])[] }
type JoinStep = Step & { getRetainedJoin?: () => readonly number[] };
interface PartitionEntry { path: readonly number[]; binding: Binding; bindings: Binding[] }
// Most partitions have one text run. Allocate an array only when a
// second run needs the same partition's anchor index.
type PartitionEntries = PartitionEntry | PartitionEntry[];
type PartitionPaths = Map<string, PartitionEntries>;
const partitionEntries = (value?: PartitionEntries) => value && !Array.isArray(value) ? [value] : value;
const singleEntry = (value?: PartitionEntries) => Array.isArray(value) ? undefined : value;

// A partition is projected once, in source order. Use its existing anchor
// index for immutable-node reuse too. Search by offset for multi-style text
// so a paragraph with many runs never needs a linear scan per candidate.
function textCandidate(paths: PartitionPaths, first: Binding): PartitionEntry | undefined {
  const entries = partitionEntries(paths.get(first.id));
  if (!entries) return;
  let low = 0, high = entries.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (entries[mid].binding.from < first.from) low = mid + 1;
    else high = mid;
  }
  const entry = entries[low];
  // A merged leaf may start in another partition. Only its first binding
  // owns the candidate, and an ambiguous offset cannot certify reuse.
  if (entry.binding.from === first.from && entry.bindings[0] === entry.binding
    && entry.binding.leaf === first.leaf && entries[low + 1]?.binding.from !== first.from) return entry;
}
const sameBindings = (left: readonly Binding[], right: readonly Binding[]): boolean => left.length === right.length && left.every((entry, index) => {
  const other = right[index]!;
  return entry.id === other.id && entry.from === other.from && entry.length === other.length && entry.modelFrom === other.modelFrom && entry.leaf === other.leaf;
});

function serializeMarks(value: { readonly marks: readonly Mark[] }): MarkJSON[] {
  return value.marks.map(mark => mark.toJSON());
}

function sameTextStyle(left: Pick<Node, 'attrs' | 'marks'>, right: Pick<Node, 'attrs' | 'marks'>): boolean {
  return same(left.attrs, right.attrs) && same(serializeMarks(left), serializeMarks(right));
}

function hasNonemptyTextAt(node: Node, index: number): boolean {
  if (index >= node.childCount) return false;
  const child = node.child(index);
  return child.isText && child.nodeSize > 0;
}

function format(node: Node, leaf: string): Record<string, string> {
  const result: Record<string, string> = { [LEAF]: leaf }, order: string[] = [], counts = new Map<string, number>();
  for (const [name, value] of Object.entries(node.attrs)) result[`a_${nameKey(name)}`] = JSON.stringify(value);
  for (const mark of node.marks) {
    const ordinal = counts.get(mark.type.name) ?? 0; counts.set(mark.type.name, ordinal + 1);
    const key = `m_${nameKey(mark.type.name)}_${ordinal}`; result[key] = JSON.stringify(mark.attrs); order.push(key);
  }
  result[ORDER] = JSON.stringify(order); return result;
}

interface NativeTextProof {
  readonly path: readonly number[]; readonly from: number; readonly to: number; readonly text: string;
  readonly original: Node; readonly target: Node;
}
interface CapacityChange { before: Node; after: Node; mapping: Mapping; step: Step; native?: NativeTextProof; plan?: RetainedTextPlan }
// A single selection can span differently marked runs. Do not combine
// changes that also remove an inline object or join separate containers.
function textOnlyRange(doc: Node, step: ReplaceTextRangeStep): boolean {
  const parent = step.startPath.slice(0, -1);
  if (pathKey(parent) !== pathKey(step.endPath.slice(0, -1))) return false;
  const children = getNodeAtPath(doc, parent).content;
  for (let i = step.startPath.at(-1)!; i <= step.endPath.at(-1)!; i++) {
    if (!children[i].isText) return false;
  }
  return true;
}

function proveNativeText(before: Node, after: Node, mapping: Mapping, step: Step): NativeTextProof | undefined {
  if (!(step instanceof ReplaceTextStep) || step.apply !== ReplaceTextStep.prototype.apply) return;
  const { from, to, text } = step, path = Object.freeze([...step.path]);
  if (typeof text !== 'string') return;
  const expected = new ReplaceTextStep(path, from, to, text).getMap(before);
  if (mapping.maps.length !== 1 || !same(mapping.maps[0]!.ranges, expected.ranges)) return;
  let original = before, target = after;
  for (let depth = 0; depth <= path.length; depth++) {
    if (original.type !== target.type || !sameOrdered(original.attrs, target.attrs) || original.marks.length !== target.marks.length
      || original.marks.some((mark, index) => mark !== target.marks[index])) return;
    if (depth === path.length) {
      if (original.isText && target.isText && target.text === original.text!.slice(0, from) + text + original.text!.slice(to)) return { path, from, to, text, original, target };
      return;
    }
    if (original.isText || target.isText || original.childCount !== target.childCount) return;
    const index = path[depth]!;
    for (let sibling = 0; sibling < original.childCount; sibling++) if (sibling !== index && original.content[sibling] !== target.content[sibling]) return;
    original = original.child(index); target = target.child(index);
  }
}

export function validateRetainedDocument(document: Node, schema: Schema): void {
  if (document.type.schema !== schema) throw new Error('Retained document belongs to another schema.');
  let nodes = 0, characters = 0;
  const names = new Map<NamedType, string>();
  let reusable = true;
  for (const type of [...Object.values(schema.nodes), ...Object.values(schema.marks)]) {
    const descriptor = Object.getOwnPropertyDescriptor(type, 'name');
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'string') reusable = false;
    else names.set(type, descriptor.value);
  }
  let certified = portableSchemas.get(schema);
  if (!certified || certified.names.size !== names.size || [...names].some(([type, name]) => certified!.names.get(type) !== name)) {
    certified = { names, bounds: new WeakMap() }; portableSchemas.set(schema, certified);
  }
  const standardSerialization = (): boolean => {
    const serializer = Object.getOwnPropertyDescriptor(ModelMark.prototype, 'toJSON');
    return !('toJSON' in Object.prototype) && !('toJSON' in Array.prototype) && !!serializer
      && Object.hasOwn(serializer, 'value') && serializer.value === nativeMarkJSON;
  };
  // An attribute-free text leaf with one native empty mark has the same
  // wire metadata and worst-case format for every occurrence of that type.
  // Keep this proof local to a single walk with stable names and serializers.
  const checkedMarks = new Set<Mark['type']>();
  const checkedNames = new Set<string>();
  // Adjacent paragraphs often have the same shape and text length. Reuse
  // only the numeric summary, after checking each subtree independently.
  const recent: PortableBounds[] = [];
  // During a synchronous walk, summary hits and model defaults
  // run no host serialization. Recheck after any other metadata, and at
  // the start of every call (including reentrant validation).
  let plain = false;
  const visit = (node: Node, depth: number): PortableBounds => {
    const standard = plain || standardSerialization();
    const cached = reusable && standard ? certified.bounds.get(node) : undefined;
    if ((nodes += cached?.nodes ?? 1) > 100_000 || depth + (cached?.height ?? 0) > 100
      || (characters += cached?.characters ?? node.text?.length ?? 0) > 10_000_000) throw new RangeError('Retained document is too large.');
    if (cached) { plain = true; return cached; }
    // Only these exact model-owned frozen defaults have known wire values.
    // Any host serializer or other metadata still takes the live path.
    const known = standard && (node.attrs === EMPTY_ATTRS || node.attrs === LEFT_ATTRS);
    if (!known) validateRetainedMetadata(node.attrs);
    const unmarked = !node.marks.length && (known || standardSerialization());
    const mark = reusable && standard && node.isText && node.attrs === EMPTY_ATTRS && node.marks.length === 1
      ? node.marks[0] : undefined;
    const simple = mark && Object.getPrototypeOf(mark) === ModelMark.prototype && Object.isFrozen(mark)
      && !Object.hasOwn(mark, 'toJSON') && mark.attrs === EMPTY_ATTRS && names.get(mark.type) === mark.type.name
      ? mark.type : undefined;
    const repeated = simple && checkedMarks.has(simple);
    if (!unmarked && !repeated) validateRetainedMetadata(serializeMarks(node));
    // The two frozen defaults have either zero keys or just 'align'.
    // Check names by string value so host changes still receive validation.
    const keys = known ? undefined : Object.keys(node.attrs);
    const name = node.type.name;
    if (name.length > 200 || keys && (keys.length > 1_000 || keys.some(key => key.length > 200))) throw new RangeError('Retained node metadata exceeds the candidate storage bounds.');
    if (!checkedNames.has(name)) {
      assertRetainedWireString(name);
      checkedNames.add(name);
    }
    if (typeof node.text === 'string') assertRetainedWireString(node.text);
    // Plain text produces just a bounded leaf ID and the empty mark order.
    // Host serializers, marks and attributes still require the full encoding.
    const encodeText = node.isText && (!unmarked || (keys ? keys.length > 0 : node.attrs !== EMPTY_ATTRS));
    if (encodeText && !repeated) {
      validateRetainedTextFormat(format(node, 'x'.repeat(200)));
      if (simple) checkedMarks.add(simple);
    }
    let count = 1, text = node.text?.length ?? 0, height = 0;
    reusable &&= (known && unmarked || standardSerialization()) && names.get(node.type) === node.type.name && Object.getPrototypeOf(node) === Node.prototype && Object.isFrozen(node)
      && (node.text === undefined || typeof node.text === 'string')
      && (known || frozenJSON(node.attrs)) && node.marks.every(mark => names.get(mark.type) === mark.type.name
        && Object.getPrototypeOf(mark) === ModelMark.prototype && Object.isFrozen(mark) && frozenJSON(mark.attrs));
    // Host serializers may mutate names or serialization behavior. Once
    // false, reusable stays false for this walk, including all ancestors.
    plain = reusable && known && (unmarked && !encodeText || !!simple);
    for (const child of node.content) {
      const bounds = visit(child, depth + 1); count += bounds.nodes; text += bounds.characters; height = Math.max(height, bounds.height + 1);
    }
    const last = recent[depth];
    const bounds = last?.nodes === count && last.characters === text && last.height === height
      ? last : recent[depth] = { nodes: count, characters: text, height };
    if (reusable) certified.bounds.set(node, bounds);
    return bounds;
  };
  visit(document, 0);
  schema.validate(document);
}

type NamedType = { readonly name: string };
interface PortableBounds {
  readonly nodes: number;
  readonly characters: number;
  readonly height: number;
}
// Weak keys retain no document snapshots. This certifies only immutable data
// portability and aggregate bounds; live schema/factory rules remain separate.
const portableSchemas = new WeakMap<Schema, { names: ReadonlyMap<NamedType, string>; bounds: WeakMap<Node, PortableBounds> }>();
const nativeNodeJSON = Object.getOwnPropertyDescriptor(Node.prototype, 'toJSON')?.value;

// Compare ordinary unmarked nodes directly without allocating two JSON
// trees. Custom serializers and marked subtrees retain the wire comparison.
function sameSeed(left: Node, right: Node): boolean {
  if (left.marks.length || right.marks.length || Object.getPrototypeOf(left) !== Node.prototype
    || Object.getPrototypeOf(right) !== Node.prototype || left.toJSON !== nativeNodeJSON || right.toJSON !== nativeNodeJSON)
    return same(left.toJSON(), right.toJSON());
  if (left.type.name !== right.type.name || left.text !== right.text ||
      left.childCount !== right.childCount || !same(left.attrs, right.attrs)) return false;
  for (let i = 0; i < left.childCount; i++) {
    if (!sameSeed(left.child(i), right.child(i))) return false;
  }
  return true;
}

const nativeMarkJSON = Object.getOwnPropertyDescriptor(ModelMark.prototype, 'toJSON')?.value;
function frozenJSON(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  const prototype = Object.getPrototypeOf(value);
  return Object.isFrozen(value) && (Array.isArray(value) ? prototype === Array.prototype : prototype === null || prototype === Object.prototype)
    && Object.values(value).every(frozenJSON);
}

/** Candidate model/CRDT bridge. Not registered with the public Yjs adapter yet. */
export class RetainedDocumentStore {
  readonly nodes: RetainedNodeStore;
  readonly text: RetainedTextStore;
  readonly scope: readonly (Y.Map<unknown> | Y.Array<unknown>)[];
  readonly observed: readonly (Y.Map<unknown> | Y.Array<unknown>)[];
  private readonly metadata: Y.Map<unknown>;
  private readonly splits: Y.Map<unknown>;
  private model?: Node;
  private frame?: ProjectionFrame;
  private frameCurrent = false;
  private sharedRevision: object = {};
  private frameGuard?: (transaction: Y.Transaction) => boolean;
  private readonly remoteFrameKey = Symbol('retained-remote-frame');

  private soleCleanup(transaction: Y.Transaction): boolean {
    // Yjs queues observer writes before the earlier afterTransaction returns.
    const queue = this.document._transactionCleanups;
    return queue?.length === 1 && queue[0] === transaction;
  }

  private readonly sharedFrameChanged = (transaction: Y.Transaction): void => {
    // Remote formatting can schedule an empty Yjs cleanup transaction.
    if (!transaction.changed.size && !transaction.deleteSet.clients.size
      && transaction.beforeState.size === transaction.afterState.size
      && [...transaction.afterState].every(([client, clock]) => transaction.beforeState.get(client) === clock)) return;
    this.sharedRevision = {};
    if (this.frameCurrent && this.frame && !transaction.local && this.soleCleanup(transaction)) {
      transaction.meta.set(this.remoteFrameKey, this.frame);
    }
    try {
      this.frameCurrent = this.frameGuard?.(transaction) === true;
    } catch { this.frameCurrent = false; }
    this.frameGuard = undefined;
  };

  private clearFrame(): void {
    this.frame = undefined; this.frameCurrent = false;
    this.frameGuard = undefined;
    this.textProjection = undefined;
  }
  // Top-level keys are dense decimal indexes. A prototype-free dictionary
  // also accepts dotted nested paths and the empty root key.
  private nodePaths: Record<string, string | undefined> = Object.create(null);
  private textPaths = new Map<string, Binding[]>();
  private identityPaths = new Map<string, readonly number[]>();
  private partitionPaths = new Map<string, PartitionEntries>();
  private groups?: Map<string, GroupState>;
  private graph?: RetainedNodeProjection;
  private textProjection?: TextProjection;

  constructor(readonly document: Y.Doc, private readonly name: string, readonly schema: Schema, private readonly createId: () => string, private readonly origin?: unknown) {
    this.metadata = document.getMap(`${name}:document`);
    if (!this.metadata.size) document.transact(() => this.metadata.set('version', VERSION), origin);
    if (this.metadata.get('version') !== VERSION) throw new Error('Unsupported retained document version.');
    this.nodes = new RetainedNodeStore(document, `${name}-nodes`, createId, origin);
    this.text = new RetainedTextStore(document, `${name}-text`, origin);
    this.splits = document.getMap(`${name}:splits`);
    this.scope = [...this.nodes.scope, ...this.text.scope, this.splits];
    this.observed = [...new Set([...this.scope, this.metadata, this.nodes.metadata, ...this.text.observed])];
    this.document.on('afterTransaction', this.sharedFrameChanged);
  }

  get initialized(): boolean { return this.metadata.get('seeded') === true; }
  get projectedDocument(): Node | undefined { return this.model; }
  retainUndoAllocation(item: Y.Item, insertions: Y.Transaction['deleteSet']): boolean {
    return this.nodes.retainUndoAllocation(item, insertions) || this.text.retainUndoAllocation(item, insertions);
  }
  identity(path: readonly number[]): string | undefined { return this.nodePaths[pathKey(path)]; }
  path(identity: string): readonly number[] | undefined {
    const path = this.identityPaths.get(identity);
    return path && Object.freeze(path);
  }

  textAnchor(path: readonly number[], offset: number, association: -1 | 1): unknown {
    const entries = this.textPaths.get(pathKey(path));
    const ordered = association < 0 ? entries : entries && [...entries].reverse();
    const binding = ordered?.find(entry => offset >= entry.modelFrom && offset <= entry.modelFrom + entry.length);
    if (!binding) throw new Error('Text selection is outside the retained document.');
    return this.text.relative(binding.id, binding.from + offset - binding.modelFrom, association);
  }

  resolveTextAnchor(value: unknown): { path: readonly number[]; offset: number } | undefined {
    const point = this.text.resolve(value);
    if (!point) return undefined;
    const entries = partitionEntries(this.partitionPaths.get(point.id));
    const contains = ({ binding }: PartitionEntry) => point.offset >= binding.from && point.offset <= binding.from + binding.length;
    const match = point.association < 0 ? entries?.find(contains) : entries?.findLast(contains);
    return match ? { path: Object.freeze(match.path), offset: match.binding.modelFrom + point.offset - match.binding.from } : undefined;
  }

  private splitPlacement(id: string): SplitPlacement | undefined {
    const raw = this.splits.get(id);
    if (raw === undefined) return undefined;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 4) throw new Error('Invalid retained split placement.');
    const value = raw as SplitPlacement;
    if (![value.root, value.rootToken, value.token, value.partition].every(entry => typeof entry === 'string' && leafIdentity.test(entry))) throw new Error('Invalid retained split identity.');
    return value.token === this.nodes.placementIdentity(id) && value.rootToken === this.nodes.placementIdentity(value.root) ? value : undefined;
  }

  private orderedChildren(raw: RetainedNodeProjection, partitions: ReadonlyMap<string, RetainedTextPartition>, placements: ReadonlyMap<string, SplitPlacement>): readonly RetainedNodeProjection[] {
    if (!placements.size || !raw.content.some(child => placements.has(child.id))) return raw.content;
    const result = [...raw.content], indexes = new Map(result.map((node, index) => [node.id, index]));
    const families = new Map<string, { index: number; node: RetainedNodeProjection; rank: number; stream: string }[]>();
    for (let index = 0; index < result.length; index++) {
      const node = result[index], placement = placements.get(node.id);
      if (!placement || !indexes.has(placement.root)) continue;
      const partition = partitions.get(placement.partition)!, entries = families.get(placement.root) ?? [];
      entries.push({ index, node, rank: partition.from, stream: partition.streamId }); families.set(placement.root, entries);
    }
    for (const [root, entries] of families) {
      if (new Set(entries.map(entry => entry.stream)).size !== 1) throw new Error('Retained split family crosses text streams.');
      // A root that also participates in another family may have moved.
      const rootIndex = placements.has(root) ? result.findIndex(child => child.id === root) : indexes.get(root)!;
      const slots = [rootIndex, ...entries.map(entry => entry.index)].sort((a, b) => a - b);
      const nodes = [result[rootIndex], ...entries.sort((a, b) => a.rank - b.rank || (a.node.id < b.node.id ? -1 : 1)).map(entry => entry.node)];
      slots.forEach((slot, index) => { result[slot] = nodes[index]; });
    }
    return result;
  }

  private placeJoinedTails(tree: RetainedNodeProjection, placements: ReadonlyMap<string, SplitPlacement>): RetainedNodeProjection {
    if (!placements.size) return tree;
    const splitRoots = new Set([...placements.values()].map(split => split.root));
    type ChildPlace = { node: RetainedNodeProjection; parent: RetainedNodeProjection; index: number };
    const locations = new Map<string, ChildPlace>();
    const tails = new Map<string, ChildPlace[]>();
    const moving = new Set<string>();
    const visit = (node: RetainedNodeProjection) => {
      node.content.forEach((child, index) => {
        locations.set(child.id, { node: child, parent: node, index });
        visit(child);
      });
    };
    for (const [key, raw] of this.splits) {
      if (!key.startsWith('joined:')) continue;
      const tail = raw as JoinedTail;
      if (!tail || typeof tail.root !== 'string' || !leafIdentity.test(tail.root)
        || typeof tail.rootToken !== 'string' || !leafIdentity.test(tail.rootToken)
        || !Array.isArray(tail.children) || tail.children.length > 100_000) throw new Error('Invalid retained join placement.');
      if (!splitRoots.has(tail.root) || tail.rootToken !== this.nodes.placementIdentity(tail.root)) continue;
      if (!locations.size) visit(tree);
      const anchor = this.text.resolve(tail.anchor);
      const target = anchor && locations.get(anchor.id)?.parent;
      if (!target || placements.get(target.id)?.root !== tail.root
        || locations.get(target.id)?.parent !== locations.get(tail.root)?.parent) continue;
      for (const entry of tail.children) {
        if (!Array.isArray(entry) || entry.length !== 2 || entry.some(id => typeof id !== 'string' || !leafIdentity.test(id))) {
          throw new Error('Invalid retained join child.');
        }
        const [id, token] = entry;
        const source = locations.get(id);
        if (!source || source.parent.id !== tail.root || this.nodes.placementIdentity(id) !== token || moving.has(id)
          || !this.schema.nodes[source.node.type]?.isInline) continue;
        const appended = tails.get(target.id) ?? [];
        appended.push(source); tails.set(target.id, appended); moving.add(id);
      }
    }
    const place = (node: RetainedNodeProjection): RetainedNodeProjection => {
      const appended = tails.get(node.id)?.sort((a, b) => a.index - b.index).map(entry => entry.node) ?? [];
      const content = [...node.content.filter(child => !moving.has(child.id)).map(place), ...appended];
      return content.length === node.content.length && content.every((child, index) => child === node.content[index]) ? node : { ...node, content };
    };
    return moving.size ? place(tree) : tree;
  }

  private validate(document: Node): void {
    validateRetainedDocument(document, this.schema);
  }

  private metadataFor(id: string, before: { type: string; attrs?: Attributes; marks?: readonly MarkJSON[] } | undefined, after: Node, priorDoc?: Node): void {
    if (!before || before.type !== after.type.name) this.nodes.setType(id, after.type.name);
    const previous = before?.attrs ?? {};
    for (const name of new Set([...Object.keys(previous), ...Object.keys(after.attrs)])) {
      if (same(previous[name], after.attrs[name])) continue;
      // The schema may have supplied a default absent from this room. Writing it
      // during an unrelated edit can win against a peer's explicit change.
      if (priorDoc && before?.type === after.type.name && !Object.hasOwn(previous, name)) {
        const path = this.identityPaths.get(id);
        if (path && same(getNodeAtPath(priorDoc, path).attrs[name], after.attrs[name])) continue;
      }
      this.nodes.setAttribute(id, name, after.attrs[name]);
    }
    const marks = serializeMarks(after);
    if (!same(before?.marks ?? [], marks)) this.nodes.setMarks(id, marks.length ? marks : undefined);
  }

  seed(source: Node, allocate = this.createId): Node {
    this.validate(source);
    const root = this.nodes.project().root;
    if (this.metadata.get('seeded') === true || root.content.length) throw new Error('Retained document is already initialized.');
    const texts: { stream: string; id: string; runs: RetainedTextRun[] }[] = [];
    const visit = (node: Node): RetainedNodeSeed[] => {
        const result: RetainedNodeSeed[] = [];
        for (let index = 0; index < node.childCount;) {
          const child = node.child(index);
          const id = allocate();
          if (!child.isText) {
            result.push({ id, type: child.type.name, attrs: { ...child.attrs }, marks: serializeMarks(child), content: visit(child) });
            index++; continue;
          }
          const content: Node[] = [child]; index++;
          if (child.nodeSize) while (hasNonemptyTextAt(node, index)) content.push(node.child(index++));
          // Nonempty runs carry their own metadata. Reconciliation writes the
          // field's fallback attributes and marks when it becomes empty.
          const empty = child.nodeSize === 0;
          result.push({ id, type: 'text', textLayout: { field: id, empty }, content: [],
            ...(empty ? { attrs: { ...child.attrs }, marks: serializeMarks(child) } : {}) });
          texts.push({ stream: allocate(), id, runs: content.filter(text => text.nodeSize).map(text => ({ text: text.text!, attributes: format(text, allocate()) })) });
        }
        return result;
    };
    const content = visit(source);
    this.document.transact(() => {
      this.metadataFor('root', root, source); this.nodes.seed(content, true);
      this.text.seed(texts);
      this.metadata.set('seeded', true);
    }, this.origin);
    // Validators may write inside the outer transaction before its observers run.
    const pending = this.document._transaction;
    const stamp = pending && this.text.writeVersion(pending);
    const projected = this.read();
    if (!sameSeed(projected, source)) throw new Error('Retained seed changed source content.');
    if (this.textProjection && projected.eq(source)) this.textProjection.model = source;
    if (pending && this.text.writeVersion(pending) !== stamp) this.frameCurrent = false;
    this.model = source; return projected;
  }

  /** Called as the last operation of a fresh adapter transaction. The seed
   * already built the editing indexes and verified the projected document.
   * Reuse it only after cleanup, with no other writes or live rule changes. */
  guardSeed(transaction: Y.Transaction): (() => Node | undefined) | undefined {
    const proof = this.textProjection;
    if (!proof || proof.model !== this.model || !this.frameCurrent || !this.soleCleanup(transaction)) return;
    const stamp = this.text.writeVersion(transaction);
    this.frameCurrent = false;
    this.frameGuard = completed => completed === transaction && this.soleCleanup(completed)
      && this.text.writeVersion(completed) === stamp;
    return () => {
      if (!this.frameCurrent || this.textProjection !== proof || this.model !== proof.model ||
          !this.sameFactories(proof)) return;
      const spec = proof.model.type.spec;
      if (spec.validate && !spec.validate(proof.model)) throw new Error('Invalid retained root.');
      this.schema.validate(proof.model);
      if (this.frameCurrent && this.textProjection === proof && this.model === proof.model) return proof.model;
    };
  }

  private sameFactories({ factories, model, marks, checkedMarks, inlineLeaves }: TextProjection): boolean {
    const root = model.type;
    // Replay the wire input, including omitted defaults, against live rules.
    // A link must still satisfy the current URL policy after an unrelated edit.
    for (const { input, mark } of checkedMarks) {
      const next = this.schema.markFromJSON(input);
      if (next.type !== mark.type || !sameOrdered(next.attrs, mark.attrs)) return false;
    }
    // A childless inline has no text that the edit can change. Replay
    // its original input so defaults, image policy and node invariants
    // are still checked even when editing a different paragraph.
    for (const { source, node } of inlineLeaves) {
      if (node.type.name !== source.type || Object.getOwnPropertyDescriptor(this.schema.nodes, source.type)?.value !== node.type) return false;
      const next = node.type.create(source.attrs, [], undefined, node.marks);
      if (!sameOrdered(node.attrs, next.attrs)) return false;
    }
    const matches = (current: StaticAttributes | undefined, attrs: StaticAttributes) =>
      current && current.length === attrs.length && current.every(([key, rule], i) => key === attrs[i][0] && rule === attrs[i][1]);
    for (const [type, { name, attrs }] of marks) {
      if (type.name !== name || !matches(staticFactory(this.schema, type, 'mark'), attrs)) return false;
    }
    for (const [type, attrs] of factories) {
      if (!matches(staticFactory(this.schema, type, type === root ? 'root' : 'node'), attrs)) return false;
    }
    return true;
  }

  private projectionNode(type: NodeType, attrs: Attributes, content: readonly Node[], text: string | undefined, marks: readonly Mark[], used: Set<Node>, previous?: Node): Node {
    const reuse = previous?.type === type && previous.text === text && previous.content.length === content.length
      && !used.has(previous)
      && previous.content.every((child, index) => child === content[index]) && previous.marks.length === marks.length
      && isDeeplyImmutable(previous.attrs) && previous.marks.every(mark => isDeeplyImmutable(mark.attrs))
      && sameOrdered(previous.attrs, attrs) && previous.marks.every((mark, index) => mark.type === marks[index]!.type && sameOrdered(mark.attrs, marks[index]!.attrs));
    const node = reuse ? previous! : new Node(type, attrs, content, text, marks);
    if (reuse) used.add(node);
    // Match NodeType.create: fresh attribute and whole-node rules still run.
    if (type.spec.validate && !type.spec.validate(node)) throw new Error(`Invalid node invariant: ${type.name}`);
    return node;
  }

  private decode(run: RetainedTextRun, checked: Map<string, [encoded: string, type: string]>): { leaf: string; attrs: Attributes; marks: MarkJSON[] } {
    const fields = run.attributes ?? {}, keys = Object.keys(fields);
    const leaf = fields[LEAF];
    if (typeof leaf !== 'string' || !leafIdentity.test(leaf)) throw new Error(`Retained characters need a leaf identity (${keys.join(',')}).`);
    if (plainFields(fields, keys)) {
      return { leaf, attrs: EMPTY_ATTRS, marks: [] };
    }
    // An exact empty mark can reuse its checked type. Give the host's
    // mark factory a fresh attribute object on every run.
    if (keys.length === 3 && keys[0] === LEAF && keys[1] === ORDER && fields[keys[2]] === '{}' && fields[ORDER] === '["' + keys[2] + '"]') {
      const prior = checked.get(keys[2]);
      if (prior?.[0] === '{}') return { leaf, attrs: EMPTY_ATTRS, marks: [{ type: prior[1], attrs: {} }] };
    }
    const attrs: Attributes = Object.create(null), marks = new Map<string, MarkJSON>();
    const order: unknown = JSON.parse(fields[ORDER] ?? '[]');
    if (!Array.isArray(order) || order.some(key => typeof key !== 'string')) throw new Error('Invalid retained mark order.');
    for (const key of keys.sort()) {
      if (key === LEAF || key === ORDER) continue;
      // Repeated marks share only a wire validation result for this projection.
      // Parse fresh attributes for every run and still invoke every host factory.
      const encoded = fields[key]!, parsed: unknown = JSON.parse(encoded);
      let prior = checked.get(key);
      if (!prior || prior[0] !== encoded) {
        validateRetainedMetadata(parsed);
        if (key.startsWith('a_')) {
          attrs[keyName(key.slice(2))] = parsed;
          continue;
        }
        if (!/^m_[a-f0-9]*_\d+$/.test(key) || !parsed || typeof parsed !== 'object' || Array.isArray(parsed))
          throw new Error('Unknown retained text format.');
        prior = [encoded, keyName(key.slice(2, key.lastIndexOf('_')))];
        checked.set(key, prior);
      }
      marks.set(key, { type: prior[1], attrs: parsed as Attributes });
    }
    return { leaf, attrs, marks: [...new Set([...order as string[], ...marks.keys()])].filter(key => marks.has(key)).map(key => marks.get(key)!) };
  }

  private acquireFrame(keepIndexes: boolean, prior?: PriorRemoteFrame): ProjectionFrame {
    if (this.metadata.get('version') !== VERSION || this.metadata.get('seeded') !== true) throw new Error('Retained document is not initialized.');
    // Y.Map.size scans its live entries. Check the shared pool once before
    // looking up individual split placements during this synchronous read.
    if (retainedMapExceeds(this.splits, MAX_SPLIT_PLACEMENTS)) throw new RangeError('Too many retained split placements.');
    const projection = this.nodes.project();
    if (projection.issues.some(issue => issue.kind === 'unattached')) throw new Error('Retained document has unattached records.');
    // Projection already guarantees unique node IDs. Only split placements
    // can introduce another reference to the same partition.
    const splitFields = this.splits._map.size ? new Set<string>() : undefined;
    const fields: string[] = [], placements = new Map<string, SplitPlacement>();
    const collect = (node: RetainedNodeProjection): RetainedNodeProjection | undefined => {
      if (node.type === 'text') {
        if (!node.textLayout) throw new Error(`Missing retained text layout for ${node.id}.`);
        if (splitFields) splitFields.add(node.id);
        else fields.push(node.id);
      }
      let children: RetainedNodeProjection[] | undefined;
      for (let index = 0; index < node.content.length; index++) {
        const child = node.content[index], placement = splitFields ? this.splitPlacement(child.id) : undefined;
        if (placement) splitFields!.add(placement.partition);
        const visible = collect(child);
        if (visible !== child) children ??= node.content.slice(0, index);
        if (!visible) continue;
        children?.push(visible);
        if (placement) placements.set(child.id, placement);
      }
      const expression = wrapperContent.get(node.type);
      const spec = expression ? this.schema.nodes[node.type]?.spec : undefined;
      // Only suppress a required wrapper emptied by displaced children or by
      // suppressing its emptied child wrappers. Keep its native history intact.
      if (node.id !== 'root' && !(children ?? node.content).length && (node.displacedChild || node.content.length)
        && spec && (spec.content === expression || spec.content === 'listItem+'
          && ['bullet_list', 'ordered_list', 'task_list'].includes(node.type)) && !spec.validate) {
        computeAttrs(spec.attrs, node.attrs ?? {});
        node.marks?.forEach(mark => this.schema.markFromJSON(mark));
        return undefined;
      }
      return children ? { ...node, content: children } : node;
    };
    const root = this.placeJoinedTails(collect(projection.root)!, placements);
    const ids = splitFields ? [...splitFields] : fields;
    const partitions = prior && this.soleCleanup(prior.transaction)
      ? this.text.projectAfterRemoteStructure(ids, prior.transaction, prior.frame.partitions) : this.text.projectMany(ids);
    const visibleStreams = new Map<string, number>();
    // The first boundary is at zero. Each later boundary advances even
    // after an empty run. Count only the extra visible partitions, assuming
    // the first is visible too. A hidden first can only overestimate the
    // count, forcing a full projection instead of unsafe incremental reuse.
    if (keepIndexes) for (const { streamId, from } of partitions.values()) {
      if (from > 1) visibleStreams.set(streamId, (visibleStreams.get(streamId) ?? 1) + 1);
    }
    return { projection: { ...projection, root }, partitions, placements, visibleStreams };
  }

  /** Normalize and validate an isolated snapshot without building editing indexes. */
  readProjection(validation: 'schema' | 'portable' = 'schema'): Node {
    const node = this.normalizeFrame(this.acquireFrame(false), false, 'projection');
    // Portable validation includes the full schema walk after checking storage bounds.
    if (validation === 'portable') this.validate(node);
    else this.schema.validate(node);
    return node;
  }

  read(validate = true, prior?: PriorRemoteFrame): Node {
    this.clearFrame();
    const revision = this.sharedRevision;
    const frame = this.acquireFrame(true, prior), result = this.normalizeFrame(frame, validate);
    this.frame = frame; this.frameCurrent = revision === this.sharedRevision;
    return result;
  }

  readAfterRemote(transaction: Y.Transaction): Node {
    const previous = this.frame;
    const eligible = transaction.meta.get(this.remoteFrameKey) === previous;
    transaction.meta.delete(this.remoteFrameKey);
    if (!previous || !eligible || !this.soleCleanup(transaction)) return this.read();
    const refreshed = this.text.refreshRemotePartitions(transaction, previous.partitions, previous.visibleStreams);
    if (!this.soleCleanup(transaction)) return this.read();
    if (!refreshed) {
      const result = this.read(true, { frame: previous, transaction });
      return this.soleCleanup(transaction) ? result : this.read();
    }
    let result = refreshed.length === 1
      ? this.projectTextEdit(previous, refreshed[0], () => this.soleCleanup(transaction)) : undefined;
    if (this.frame !== previous || !this.soleCleanup(transaction)) return this.read();
    // Only the proven edit can publish directly to this private frame. The
    // full normalizer can call host validators while the old frame is live.
    const frame = refreshFrame(previous, refreshed, !!result);
    result ??= this.normalizeFrame(frame, true, 'remote');
    if (!this.soleCleanup(transaction)) return this.read();
    this.frame = frame;
    this.frameCurrent = true;
    return result;
  }

  private projectTextEdit(frame: ProjectionFrame, partition: RetainedTextPartition, current: () => boolean, local?: Node): Node | undefined {
    const model = this.model, root = frame.projection.root, entries = partitionEntries(this.partitionPaths.get(partition.id));
    const proof = this.textProjection;
    if (!model || proof?.model !== model || this.graph !== root || !entries) return;
    // Every run must still own one leaf in the same order. A formatting
    // change, a merge or a second changed leaf requires full normalization.
    const previous = frame.partitions.get(partition.id)!.runs;
    if (previous.length !== entries.length || partition.runs.length !== entries.length) return;
    let changed = -1, offset = 0;
    for (let i = 0; i < entries.length; i++) {
      const { binding, bindings } = entries[i], prior = previous[i], run = partition.runs[i];
      if (bindings.length !== 1 || binding.modelFrom || binding.from !== offset || binding.length !== prior.text.length
        || !run.text || prior.attributes?.[LEAF] !== binding.leaf || !same(prior.attributes, run.attributes)) return;
      if (prior.text !== run.text) {
        if (changed >= 0) return;
        changed = i;
      }
      offset += binding.length;
    }
    const index = changed < 0 ? 0 : changed;
    const { path, binding } = entries[index], prior = previous[index], next = partition.runs[index].text;
    // Recheck the live factory rules. Mutable host defaults, accessors and
    // extension validators continue through the complete normalizer.
    if (!this.sameFactories(proof)) return;
    const leaf = getNodeAtPath(model, path);
    if (leaf.nodeSize !== binding.length || leaf.text !== prior.text) return;
    const rootType = model.type;
    if (rootType.name !== root.type) return;
    const replacement = next === leaf.text ? model : replaceNodeAtPath(model, path, leaf.withText(next));
    if (local && !replacement.eq(local)) return;
    if (rootType.spec.validate && !rootType.spec.validate(replacement)) throw new Error(`Invalid node invariant: ${root.type}`);
    if (!local) this.schema.validate(replacement);
    if (this.frame !== frame || this.model !== model || !current()) return;
    const delta = next.length - binding.length;
    if (delta) {
      this.updateBinding(entries[index], [{ ...binding, length: next.length }]);
      for (let i = index + 1; i < entries.length; i++) {
        const later = entries[i].binding;
        this.updateBinding(entries[i], [{ ...later, from: later.from + delta }]);
      }
    }
    this.model = local ?? replacement;
    proof.model = this.model;
    return replacement;
  }

  private updateBinding(entry: PartitionEntry, bindings: Binding[]): void {
    // Private index entries never escape. Replace the binding and its list
    // together only after the model, path and edit have been validated.
    entry.binding = bindings[0];
    entry.bindings = bindings;
    this.textPaths.set(pathKey(entry.path), bindings);
  }

  private reuseTextIndexes(result: Fragment, edit: TextIndexEdit,
    previous: { model?: Node; identities: Map<string, readonly number[]>; paths: Map<string, Binding[]>;
      partitions: PartitionPaths }): boolean {
    // Both identity indexes are replaced together. The reverse map also
    // provides the exact count of unique non-text nodes including the root.
    if (this.model !== previous.model || this.identityPaths !== previous.identities
      || this.textPaths !== previous.paths || this.partitionPaths !== previous.partitions) return false;
    let changed: { entry: PartitionEntry; bindings: Binding[] } | undefined;
    let visited = 0;
    const childPath = (path: readonly number[] | undefined, parent: readonly number[] | undefined, index: number): boolean => {
      if (!path) return false;
      if (!parent) return path.length === 0;
      if (path.length !== parent.length + 1 || path.at(-1) !== index) return false;
      for (let part = 0; part < parent.length; part++) if (path[part] !== parent[part]) return false;
      return true;
    };
    // Validation is complete. Certify topology/bindings without constructing
    // new coordinates or a second complete set of lookup maps.
    const visit = (fragment: Fragment, parent?: readonly number[], index = 0): boolean => {
      visited++;
      if (fragment.id) {
        const path = previous.identities.get(fragment.id);
        if (!childPath(path, parent, index)) return false;
        for (let child = 0; child < (fragment.children?.length ?? 0); child++) {
          if (!visit(fragment.children![child], path, child)) return false;
        }
        return true;
      }
      if (!fragment.bindings) return false;
      if (edit === 'remote' && fragment.bindings.length === 1) {
        // A sole entry proves this reused binding has exactly one old path.
        const binding = fragment.bindings[0], entries = singleEntry(previous.partitions.get(binding.id));
        if (entries?.binding === binding) return childPath(entries.path, parent, index);
      }
      const old = textCandidate(previous.partitions, fragment.bindings[0]);
      if (!old || !childPath(old.path, parent, index)) return false;
      if (sameBindings(old.bindings, fragment.bindings)) return true;
      const before = old.bindings[0], next = fragment.bindings[0];
      if (changed || old.bindings.length !== 1 || fragment.bindings.length !== 1
        || before.id !== next.id || before.from !== next.from || before.modelFrom !== next.modelFrom || before.leaf !== next.leaf
        || next.length !== fragment.node.nodeSize) return false;
      if (edit !== 'remote' && (before !== edit.binding || old.path.length !== edit.path.length
        || old.path.some((part, at) => part !== edit.path[at]) || next.length !== getNodeAtPath(edit.after, edit.path).nodeSize)) return false;
      changed = { entry: old, bindings: fragment.bindings };
      return true;
    };
    // Every visited identity/binding has its unique former coordinate. Equal
    // counts also exclude dropped trailing nodes or text runs on remote edits.
    if (!visit(result) || visited !== previous.identities.size + previous.paths.size) return false;
    if (changed) {
      const { entry, bindings } = changed;
      if (previous.paths.get(pathKey(entry.path)) !== entry.bindings) return false;
      this.updateBinding(entry, bindings);
    }
    return true;
  }

  private normalizeFrame({ projection, partitions, placements }: ProjectionFrame, validate: boolean,
    indexEdit?: TextIndexEdit | 'projection'): Node {
    // Candidates come only from this store's existing model/bindings. Shared
    // data was checked by acquisition or the guarded native-write proof.
    const previousModel = this.model, previousIdentities = this.identityPaths;
    const previousBindings = this.partitionPaths;
    const indexes = indexEdit && indexEdit !== 'projection' ? { model: previousModel, identities: previousIdentities,
      paths: this.textPaths, partitions: previousBindings } : undefined;
    const used = new Set<Node>();
    // Only split ordering can differ from graph traversal. Preserve that
    // order here, otherwise collect ownership during structural edits.
    const newGroups = placements.size && indexEdit !== 'projection' ? new Map<string, GroupState>() : undefined;
    const previousPartitions = indexEdit === 'remote' ? this.frame?.partitions : undefined;
    // Record the factory rules while building a one-to-one text projection.
    // A custom rule or a changed leaf shape requires the full normalizer.
    const markTypes = new Map<MarkType, { name: string; attrs: StaticAttributes }>();
    const liveMarks = new Set<MarkType>();
    const checkedMarks: TextProjection['checkedMarks'] = [];
    const inlineLeaves: TextProjection['inlineLeaves'] = [];
    let factories = !placements.size && projection.root.type === this.schema.topNodeType.name
      ? new Map<NodeType, StaticAttributes>() : undefined;
    const recordFactory = (type: NodeType, root = false): void => {
      if (!factories) return;
      if (!root && type === this.schema.topNodeType) { factories = undefined; return; }
      if (factories.has(type)) return;
      const attrs = staticFactory(this.schema, type, root ? 'root' : 'node');
      if (attrs) factories.set(type, attrs);
      else factories = undefined;
    };
    // Formatting can belong to inline nodes such as a hard break. Replay
    // their scalar mark rules on the same terms as adjacent text.
    const scalarAttrs = (attrs?: Attributes) => !attrs || !Object.values(attrs).some(value => value !== null && typeof value === 'object');
    const recordMarks = (markJSON: readonly MarkJSON[], marks: readonly Mark[]) => {
      if (!factories) return;
      for (let i = 0; i < marks.length; i++) {
        const mark = marks[i];
        const input = markJSON[i];
        // A custom validator could mutate nested values during replay.
        if (!scalarAttrs(input.attrs) || !scalarAttrs(mark.attrs)) {
          factories = undefined;
          break;
        }
        // Only native factories with unchanged input-only rules may be
        // checked once per type. Host policies such as links remain live.
        if (markTypes.get(mark.type)?.name === input.type) continue;
        if (!liveMarks.has(mark.type)) {
          const attrs = staticFactory(this.schema, mark.type, 'mark');
          if (attrs && mark.type.name === input.type) {
            markTypes.set(mark.type, { name: input.type, attrs });
            continue;
          }
          liveMarks.add(mark.type);
        }
        checkedMarks.push({ input, mark });
      }
    };
    const checked = new Map<string, [encoded: string, type: string]>();
    const projectChildren = (raw: RetainedNodeProjection, ordered: readonly RetainedNodeProjection[]): Fragment[] => {
      const only = ordered.length === 1 ? ordered[0] : undefined;
      if ((factories || previousPartitions) && only?.type === 'text') {
        const partition = partitions.get(only.id)!;
        const leaf = partition.runs[0]?.attributes?.[LEAF];
        const text = typeof leaf === 'string' && leafIdentity.test(leaf) ? plainPartition(partition, leaf) : undefined;
        const type = Object.getOwnPropertyDescriptor(this.schema.nodes, 'text')?.value as NodeType | undefined;
        if (type && text) {
          const entry = singleEntry(previousBindings.get(only.id));
          const old = entry?.binding;
          const sameBinding = old && old.leaf === leaf && !old.from && !old.modelFrom && old.length === text.length;
          recordFactory(type);
          if (factories || (partition === previousPartitions?.get(only.id) && sameBinding && !type.spec.attrs && !type.spec.validate)) {
            const binding = sameBinding ? old : { id: only.id, from: 0, length: text.length, modelFrom: 0, leaf: leaf! };
            const candidate = previousModel && sameBinding ? getNodeAtPath(previousModel, entry!.path) : undefined;
            const node = this.projectionNode(type, EMPTY_ATTRS, [], text, [], used, candidate);
            newGroups?.set(only.id, { parent: raw.id, value: only });
            return [{ node, leaf: binding.leaf, bindings: [binding] }];
          }
        }
      }
      let occupiedFields: Set<string> | undefined;
      const children: (Fragment | TextFragment)[] = [];
      const append = (next: Fragment | TextFragment) => {
        const previous = children.at(-1);
        if (previous && 'text' in previous && 'text' in next && previous.leaf === next.leaf
          && sameTextStyle(previous, next)) {
          const length = previous.text.length;
          previous.text += next.text;
          previous.bindings.push(...next.bindings.map(binding => ({ ...binding, modelFrom: binding.modelFrom + length })));
        } else if (previous && 'node' in previous && 'node' in next && previous.leaf && previous.leaf === next.leaf
          && previous.node.isText && next.node.isText && sameTextStyle(previous.node, next.node)) {
          const length = previous.node.nodeSize;
          previous.node = previous.node.withText(previous.node.text! + next.node.text!);
          previous.bindings!.push(...next.bindings!.map(binding => ({ ...binding, modelFrom: binding.modelFrom + length })));
        } else children.push(next);
      };
      const appendText = (text: string, attrs: Attributes, markJSON: readonly MarkJSON[], leaf: string, bindings: Binding[]) => {
        const type = this.schema.nodes.text, marks = markJSON.map(mark => this.schema.markFromJSON(mark));
        recordFactory(type);
        if (factories) {
          if (Object.keys(attrs).length) factories = undefined;
          recordMarks(markJSON, marks);
        }
        // Preserve factory validation on every source run before merging when
        // a custom text invariant exists, rather than checking only the result.
        if (type.spec.validate) { append({ node: type.create(attrs, [], text, marks), leaf, bindings }); return; }
        const specs = type.spec.attrs;
        const prepared = specs === undefined && !Object.keys(attrs).length ? EMPTY_ATTRS : computeAttrs(specs, attrs);
        append({ text, attrs: Object.keys(prepared).length ? freezeAttributes(prepared) : EMPTY_ATTRS, marks, leaf, bindings });
      };
      for (const child of ordered) {
        if (child.type !== 'text') { append(visit(child)); continue; }
        newGroups?.set(child.id, { parent: raw.id, value: child });
        const partition = partitions.get(child.id)!;
        // A sole explicit blank has no sibling that could suppress its
        // placeholder. Edits elsewhere leave that binding intact. Filling
        // it changes the run count and still requires full normalization.
        if (!partition.runs.length && (child !== only || !child.textLayout!.empty)) factories = undefined;
        let offset = 0;
        for (const run of partition.runs) {
          if (!run.text) factories = undefined;
          const decoded = this.decode(run, checked);
          appendText(run.text, decoded.attrs, decoded.marks, decoded.leaf,
            [{ id: child.id, from: offset, length: run.text.length, modelFrom: 0, leaf: decoded.leaf }]);
          offset += run.text.length;
        }
        const layout = child.textLayout!;
        if (!offset && layout.empty) {
          if (!occupiedFields) {
            occupiedFields = new Set<string>();
            for (const sibling of ordered) if (sibling.type === 'text') {
              if (partitions.get(sibling.id)!.runs.some(run => run.text.length)) occupiedFields.add(sibling.textLayout!.field);
            }
          }
          if (!occupiedFields.has(layout.field)) {
            occupiedFields.add(layout.field);
            appendText('', child.attrs ?? {}, child.marks ?? [], child.id,
              [{ id: child.id, from: 0, length: 0, modelFrom: 0, leaf: child.id }]);
          }
        }
      }
      return children.map(child => {
        if ('node' in child) return child;
        const previous = textCandidate(previousBindings, child.bindings[0]);
        const candidate = previousModel && previous && sameBindings(previous.bindings, child.bindings)
          ? getNodeAtPath(previousModel, previous.path) : undefined;
        return { node: this.projectionNode(this.schema.nodes.text, child.attrs, [], child.text, child.marks, used, candidate), leaf: child.leaf, bindings: child.bindings };
      });
    };
    const visit = (raw: RetainedNodeProjection): Fragment => {
      if (!Object.hasOwn(this.schema.nodes, raw.type)) throw new Error(`Unknown retained node type: ${raw.type}`);
      const ordered = this.orderedChildren(raw, partitions, placements);
      const fragments = projectChildren(raw, ordered);
      const type = this.schema.nodes[raw.type], marks = (raw.marks ?? []).map(mark => this.schema.markFromJSON(mark));
      // A single text partition may expand to several differently styled
      // leaves. A merged leaf cannot be addressed by one run.
      if (raw.type !== type.name || fragments.length < ordered.length ||
          (factories && fragments.some(child => child.bindings && child.bindings.length !== 1))) factories = undefined;
      const leaf = factories && type.isInline && type !== this.schema.topNodeType && !raw.content.length
        && !factories.has(type) && !staticFactory(this.schema, type, 'node');
      if (!leaf) recordFactory(type, raw === projection.root);
      if (marks.length) recordMarks(raw.marks!, marks);
      const specs = type.spec.attrs;
      // Decoded attributes are own data fields on an inert bag. Keep factory
      // order and undeclared fields without allocating entry pairs per block.
      const attrs: Attributes = Object.create(null);
      checkAttrs(specs, raw.attrs ?? EMPTY_ATTRS, attrs);
      if (raw.attrs) for (const name of Object.keys(raw.attrs)) {
        if (!specs || !Object.hasOwn(specs, name)) attrs[name] = raw.attrs[name];
      }
      const path = previousIdentities.get(raw.id);
      const candidate = previousModel && path ? getNodeAtPath(previousModel, path) : undefined;
      const node = this.projectionNode(type, attrs, fragments.map(child => child.node), undefined, marks, used, candidate);
      if (leaf && factories) {
        if (!scalarAttrs(raw.attrs) || !scalarAttrs(node.attrs)) factories = undefined;
        else inlineLeaves.push({ source: raw, node });
      }
      return { node, id: raw.id, children: fragments };
    };
    const result = visit(projection.root);
    if (validate) this.schema.validate(result.node);
    if (indexEdit === 'projection') return result.node;
    this.textProjection = factories ? { model: result.node, factories, marks: markTypes, checkedMarks, inlineLeaves } : undefined;
    if (indexes && indexEdit && (indexEdit === 'remote' || result.node.eq(indexEdit.after))
      && this.reuseTextIndexes(result, indexEdit, indexes)) {
      this.groups = newGroups; this.graph = projection.root; this.model = result.node;
      return result.node;
    }
    const nodePaths: Record<string, string | undefined> = Object.create(null), textPaths = new Map<string, Binding[]>();
    const identityPaths = new Map<string, readonly number[]>();
    const partitionPaths = new Map<string, PartitionEntries>();
    // Index paths are private, read-only snapshots. Freeze only when a path
    // escapes through path() or resolveTextAnchor(), never the traversal stack.
    const path: number[] = [];
    const bind = (fragment: Fragment, key: string) => {
      const snapshot = path.slice();
      if (fragment.id) { nodePaths[key] = fragment.id; identityPaths.set(fragment.id, snapshot); }
      if (fragment.bindings) {
        textPaths.set(key, fragment.bindings);
        for (const binding of fragment.bindings) {
          const entries = partitionPaths.get(binding.id);
          const entry = { path: snapshot, binding, bindings: fragment.bindings };
          if (Array.isArray(entries)) entries.push(entry);
          else partitionPaths.set(binding.id, entries ? [entries, entry] : entry);
        }
      }
      if (fragment.children) for (let i = 0; i < fragment.children.length; i++) {
        path.push(i);
        bind(fragment.children[i], key ? key + '.' + i : String(i));
        path.pop();
      }
    };
    bind(result, ''); this.nodePaths = nodePaths; this.textPaths = textPaths;
    this.identityPaths = identityPaths; this.partitionPaths = partitionPaths;
    this.groups = newGroups; this.graph = projection.root; this.model = result.node;
    return result.node;
  }

  apply(transaction: Transaction): Node {
    if (!this.model || !this.model.eq(transaction.originalDoc) && !same(this.model.toJSON(), transaction.originalDoc.toJSON())) throw new Error('Retained transaction uses a stale source.');
    this.validate(transaction.doc);
    let before = transaction.originalDoc;
    // Validate every step's provenance before writing any shared state. A later
    // invalid custom step must not leave an earlier valid step half-applied.
    const changes = transaction.steps.map(step => {
      const after = step.apply(before), mapping = new Mapping(step.getMaps?.(before) ?? [step.getMap(before)]);
      this.validate(after);
      const native = transaction.steps.length === 1 ? proveNativeText(before, after, mapping, step) : undefined;
      const checked = native ? undefined : planRetainedText(before, after, mapping, step instanceof ReplaceStep);
      // A native single-step proof needs no whole-tree plan. All other steps
      // are preflighted in full; retain a plan only for a single fallback.
      const change = { before, after, mapping, step, native, plan: transaction.steps.length === 1 ? checked : undefined }; before = after; return change;
    });
    // Rich paste deletes a selection and then splices marked runs at the
    // same position. Preserve that original anchor across both validated maps.
    let richPaste = false;
    const [erase, paste] = changes;
    if (changes.length === 2 && (erase.step instanceof ReplaceTextStep ||
        (erase.step instanceof ReplaceTextRangeStep && textOnlyRange(erase.before, erase.step))) && !erase.step.text &&
        paste.step instanceof ReplaceNodeStep && paste.step.content.every(node => node.isText) &&
        pathKey(erase.step instanceof ReplaceTextStep ? erase.step.path : erase.step.startPath) === pathKey(paste.step.path)) {
      const maps = [...erase.mapping.maps, ...paste.mapping.maps];
      const [a, b] = maps;
      if (maps.length === 2 && a.ranges.length === 3 && b.ranges.length === 3 &&
          a.ranges[0] === b.ranges[0] && a.ranges[1] && !a.ranges[2] && !b.ranges[1] && b.ranges[2]) {
        const mapping = new Mapping(maps);
        const plan = planRetainedText(erase.before, paste.after, mapping);
        richPaste = true;
        changes.splice(0, 2, { ...erase, after: paste.after, mapping, plan });
      }
    }
    let writer: Y.Transaction | undefined, changedAfterProjection = false;
    const observed = (event: Y.Transaction): void => {
      if (event === writer) return;
      const changed = new Set<unknown>(event.changedParentTypes.keys());
      if (this.observed.some(type => changed.has(type))) changedAfterProjection = true;
    };
    this.document.on('afterTransaction', observed);
    try {
      const projected = this.document.transact(event => {
        writer = event;
        const native = changes.length === 1 && changes[0].native ? this.prepareChangeText(changes[0].native, event) : undefined;
        this.reserveCapacity(changes, native);
        let result: Node | undefined;
        for (const change of changes) result = (change.native && native ? this.changeText(change.after, change.native, event, native) : undefined)
          ?? this.change(change.before, change.after, change.mapping, change.step, change.plan, event, richPaste);
        return result;
      }, this.origin);
      // Reuse only this call's checked projection. Observer/cleanup writes can
      // share our origin, so freshness follows transaction identity, not origin.
      if (!projected || changedAfterProjection) return this.read();
      this.schema.validate(projected);
      return projected;
    } finally { this.document.off('afterTransaction', observed); }
  }

  private reserveCapacity(changes: readonly CapacityChange[], native: ReturnType<RetainedDocumentStore['prepareChangeText']>): void {
    if (native && changes[0].native) {
      const { from, to, text } = changes[0].native;
      this.text.checkCapacity(0, 0, 0, text ? [native.desired] : [], new Map(),
        new Map([[native.binding.id, Math.max(0, text.length - (to - from))]]));
      return;
    }
    let nodes = 0, placements = 0, partitions = 0, streams = 0, styles = 0, cuts = 0;
    const formatKeys = new Map<string, Set<string>>(), growth = new Map<string, number>();
    type Origin = string | symbol;
    let origins = new Map<string, Set<Origin>>([...this.textPaths].map(([path, bindings]) => [path, new Set(bindings.map(binding => binding.id))]));
    const partitionBounds = new Map<Origin, number>();
    for (const values of origins.values()) for (const id of values) partitionBounds.set(id, 1);
    const provisional = new Map<symbol, { keys: Set<string>; characters: number }>();
    const currentPartitions = this.document.getMap(`${this.name}-text:owners`).size;
    const reserveFormat = (id: Origin, keys: readonly string[]) => {
      const target = typeof id === 'string' ? formatKeys.get(id) ?? new Set<string>() : provisional.get(id)!.keys;
      for (const key of keys) target.add(key);
      checkRetainedFormatCapacity(target.size);
      if (typeof id === 'string') formatKeys.set(id, target);
    };
    const addGrowth = (id: Origin, amount: number) => {
      if (typeof id === 'string') growth.set(id, (growth.get(id) ?? 0) + amount);
      else if ((provisional.get(id)!.characters += amount) > 10_000_000) throw new RangeError('Retained text stream needs compaction before this transaction.');
    };
    for (const change of changes) {
      const plan = change.plan ?? planRetainedText(change.before, change.after, change.mapping, change.step instanceof ReplaceStep);
      const retainedNodes = planRetainedNodeStarts(change.before, change.after, change.mapping);
      const parents = new Map(retainedNodes.map(entry => [pathKey(entry.after), pathKey(entry.before)])); parents.set('', '');
      const nextOrigins = new Map<string, Set<Origin>>(), groupKeys = new Map<string, string>();
      const ownership: { origins: ReadonlySet<Origin>; source: string; target: string; bound: number }[] = [];
      const fallbackGroups: Set<Origin>[] = [];
      const sourceGroups = new Map<string, string>();
      const sourceLayout = (node: Node, path: number[]): void => {
        for (let index = 0; index < node.childCount;) {
          if (!node.child(index).isText) { sourceLayout(node.child(index), [...path, index++]); continue; }
          const group = pathKey([...path, index]), empty = !node.child(index).nodeSize;
          do { sourceGroups.set(pathKey([...path, index++]), group); }
          while (!empty && hasNonemptyTextAt(node, index));
        }
      };
      sourceLayout(change.before, []);
      let pieces = 0, structural = 0, groups = 0;
      for (const retained of plan.retained) {
        const source = pathKey(retained.before.path), target = pathKey(retained.after.path), sources = origins.get(source) ?? new Set<Origin>();
        ownership.push({ origins: sources, source, target, bound: [...sources].reduce((sum, id) => sum + (partitionBounds.get(id) ?? 1), 0) });
        const set = nextOrigins.get(target) ?? new Set<Origin>();
        for (const id of origins.get(source) ?? []) set.add(id);
        nextOrigins.set(target, set);
        const before = getNodeAtPath(change.before, retained.before.path), after = getNodeAtPath(change.after, retained.after.path);
        if (!sameTextStyle(before, after)) {
          for (const id of set) reserveFormat(id, Object.keys(format(after, 'preflight')));
        }
      }
      const insertedPaths = new Set<string>();
      for (const inserted of plan.inserted) {
        insertedPaths.add(pathKey(inserted.path));
      }
      const visit = (node: Node, path: number[]): void => {
        if (node.isText) return;
        const parent = pathKey(path);
        if (path.length && !parents.has(parent)) structural++;
        for (let index = 0; index < node.childCount;) {
          if (!node.child(index).isText) { visit(node.child(index), [...path, index++]); continue; }
          const paths: string[] = [], sourceIds = new Set<Origin>(), groupKey = pathKey([...path, index]); let retained = false;
          const empty = node.child(index).nodeSize === 0;
          do {
            const key = pathKey([...path, index++]); paths.push(key); groupKeys.set(key, groupKey);
            retained ||= !!nextOrigins.get(key)?.size;
            for (const id of nextOrigins.get(key) ?? (parents.get(parent) === parent ? origins.get(key) : undefined) ?? []) sourceIds.add(id);
          } while (!empty && hasNonemptyTextAt(node, index));
          // A group with no retained source may allocate a new physical stream.
          // Carry a provisional origin through subsequent steps and splits so
          // earlier insertions and removed wire fields cannot escape bounds.
          if (!sourceIds.size) {
            const origin = Symbol(); provisional.set(origin, { keys: new Set(), characters: 0 }); sourceIds.add(origin);
            partitionBounds.set(origin, 1); groups++;
          } else if (!retained) fallbackGroups.push(sourceIds);
          for (const key of paths) nextOrigins.set(key, sourceIds);
        }
      };
      visit(change.after, []);
      const targets = new Map<Origin, { groups: Set<string>; bound: number }>();
      for (const entry of ownership) for (const id of entry.origins) {
        const value = targets.get(id) ?? { groups: new Set<string>(), bound: 0 };
        value.groups.add(groupKeys.get(entry.target)!); value.bound += entry.bound; targets.set(id, value);
      }
      // Retained pieces claim their partitions before empty/replaced groups
      // try to reuse a same-path binding. Two groups cannot both claim it.
      const assigned = new Set(targets.keys());
      for (const sources of fallbackGroups) {
        if ([...sources].some(id => assigned.has(id))) {
          const origin = Symbol(); provisional.set(origin, { keys: new Set(), characters: 0 }); sources.add(origin);
          partitionBounds.set(origin, 1); groups++;
        }
        for (const id of sources) assigned.add(id);
      }
      for (const [id, value] of targets) if (value.groups.size > 1) {
        pieces += value.bound; partitionBounds.set(id, (partitionBounds.get(id) ?? 1) + value.bound);
      }
      for (const inserted of plan.inserted) for (const id of nextOrigins.get(pathKey(inserted.path)) ?? []) {
        addGrowth(id, inserted.to - inserted.from);
        reserveFormat(id, Object.keys(format(getNodeAtPath(change.after, inserted.path), 'preflight')));
      }
      const split = typeof (change.step as Step & { getRetainedSplit?: unknown }).getRetainedSplit === 'function';
      // Each source binding can contribute one piece per retained slice. A
      // boundary split adds at most two empty pieces. Every piece is an upper
      // bound for one new partition; unchanged groups may use none of them.
      pieces += split ? 2 : 0; cuts += split ? 1 : 0;
      if ((change.step as JoinStep).getRetainedJoin) cuts++;
      if (split) for (const id of targets.keys()) partitionBounds.set(id, (partitionBounds.get(id) ?? 1) + 2);
      const created = structural + groups + pieces;
      const moved = created || retainedNodes.some(entry => pathKey(entry.before) !== pathKey(entry.after))
        || ownership.some(entry => sourceGroups.get(entry.source) !== groupKeys.get(entry.target));
      // Each creation and each relocation reserves one ID and one child slot.
      nodes += created; placements += created + (moved ? parents.size + currentPartitions + partitions + groups + pieces : 0);
      partitions += groups + pieces; streams += groups; styles += insertedPaths.size;
      origins = nextOrigins;
    }
    this.nodes.checkCapacity(nodes, placements);
    if (retainedMapExceeds(this.splits, MAX_SPLIT_PLACEMENTS - cuts)) requireStructuralCompaction();
    this.text.checkCapacity(partitions, streams, styles, [], formatKeys, growth);
  }

  private prepareChangeText({ path, from, to, original, target }: NativeTextProof, shared: Y.Transaction) {
    // The native text step changes one existing leaf without structural or
    // formatting intent. Custom apply implementations use the general path.
    if (shared.changed.size) return;
    if (!original.isText || !target.isText || !original.nodeSize || !target.nodeSize || to - from === original.nodeSize) return;
    const bindings = this.textPaths.get(pathKey(path)), binding = bindings?.length === 1 ? bindings[0] : undefined;
    // Every binding comes from a checked text partition with a layout.
    if (!binding || binding.modelFrom || binding.length !== original.nodeSize) return;
    const frame = this.frameCurrent ? this.frame : undefined;
    if (!frame && binding.from) return;
    const proof = frame ? this.text.prepareNativeProjection(binding.id, shared) : undefined;
    const desired = format(original, binding.leaf), partition = proof?.partition ?? this.text.project(binding.id);
    // Match the live run's offset, text and formatting before writing.
    if (frame && partition.runs.length > 1) {
      // The step chose a specific leaf. At a style boundary inside this
      // partition both neighbors refer to the same physical offset. At a
      // partition edge another sibling can own a different insertion anchor.
      if (!from && !binding.from && path.at(-1) !== 0) return;
      if (to === original.nodeSize && binding.from + to === partition.to - partition.from &&
        getNodeAtPath(this.model!, path.slice(0, -1)).childCount - 1 !== path.at(-1)) return;
      let offset = 0, index = 0;
      while (offset < binding.from && index < partition.runs.length) offset += partition.runs[index++].text.length;
      const run = partition.runs[index];
      if (offset !== binding.from || !run || run.text !== original.text || !same(run.attributes ?? {}, desired)) return;
    } else if (binding.from || partition.runs.map(run => run.text).join('') !== original.text
      || partition.runs.some(run => !same(run.attributes ?? {}, desired))) return;
    return { binding, frame, proof, desired, from: binding.from + from, to: binding.from + to };
  }

  private changeText(after: Node, { text, path }: NativeTextProof, shared: Y.Transaction,
    { binding, frame, proof, desired, from, to }: NonNullable<ReturnType<RetainedDocumentStore['prepareChangeText']>>): Node {
    if (to === from) this.text.insert(binding.id, from, text, desired);
    else if (text) this.text.replace(binding.id, from, to, text, desired);
    else this.text.delete(binding.id, from, to);
    const partitions = proof?.partitions();
    return this.finishChange(after, shared, frame && proof && partitions
      ? { frame, partitions, guard: proof.unchangedOutside, path, binding } : undefined);
  }

  private finishChange(after: Node, shared?: Y.Transaction, native?: NativeFrameEdit): Node {
    const stamp = shared ? this.text.writeVersion(shared) : undefined;
    const guard = native?.guard;
    const current = () => stamp === this.text.writeVersion(shared!) && guard?.() !== false;
    let projected: Node | undefined;
    if (native && shared) {
      const { frame, partitions, path, binding } = native;
      if (partitions.length === 1) {
        projected = this.projectTextEdit(frame, partitions[0], current, after);
      }
      if (projected || current()) {
        const next = refreshFrame(frame, partitions, !!projected);
        if (!projected) {
          this.clearFrame();
          projected = this.normalizeFrame(next, false, { path, binding, after });
        }
        if (current()) this.frame = next;
        else projected = undefined;
      }
    }
    projected ??= this.read(false);
    // Fresh projection has already checked shared values and factory rules.
    // Equal immutable branches need not allocate two complete JSON trees;
    // retain portable equality for equivalent, differently ordered metadata.
    const equal = projected.eq(after);
    if (!equal && !same(projected.toJSON(), after.toJSON())) throw new Error('Retained transaction changed the native document shape.');
    if (equal && this.textProjection?.model === projected) this.textProjection.model = after;
    if (shared && this.frame && current()) {
      this.frameCurrent = false;
      this.frameGuard = transaction => transaction === shared && current();
    }
    this.model = after;
    return projected;
  }

  private change(before: Node, after: Node, mapping: Mapping, step: Step, checked?: RetainedTextPlan, shared?: Y.Transaction, richPaste = false): Node {
    const plan = checked ?? planRetainedText(before, after, mapping, step instanceof ReplaceStep), oldNodes = this.nodePaths, oldBindings = this.textPaths;
    const join = (step as JoinStep).getRetainedJoin?.();
    const right = join && oldNodes[pathKey([...join.slice(0, -1), join.at(-1)! + 1])];
    const last = join && getTextLeaves(getNodeAtPath(before, join)).findLast(({ node }) => node.nodeSize > 0);
    const edge = last && oldBindings.get(pathKey([...join!, ...last.path]))?.at(-1);
    const joinAnchor = edge && this.text.relative(edge.id, edge.from + edge.length, -1);
    const intent = (step as Step & { getRetainedSplit?: () => { textPath: readonly number[]; rightTextPath: readonly number[]; offset: number } }).getRetainedSplit?.();
    const splitTargets = intent ? new Set([pathKey(intent.textPath), pathKey(intent.rightTextPath)]) : undefined;
    const nextNodes = new Map<string, string>([['', 'root']]), values = new Map<string, RetainedNodeProjection>();
    const owners = this.groups ?? new Map<string, GroupState>();
    const collect = (raw: RetainedNodeProjection) => {
      values.set(raw.id, raw);
      for (const child of raw.content) {
        if (!this.groups && child.type === 'text') owners.set(child.id, { parent: raw.id, value: child });
        collect(child);
      }
    };
    collect(this.graph!);
    for (const retained of planRetainedNodeStarts(before, after, mapping)) {
      const id = oldNodes[pathKey(retained.before)]; if (id) nextNodes.set(pathKey(retained.after), id);
    }
    const objects = new Map<Node, string | null>();
    const oldVisit = (node: Node, path: number[]) => {
      const id = oldNodes[pathKey(path)];
      if (id) objects.set(node, objects.has(node) ? null : id);
      node.content.forEach((child, index) => oldVisit(child, [...path, index]));
    };
    oldVisit(before, []);
    const usedNodes = new Set(nextNodes.values()), expected = new Map<string, (string | Group)[]>(), groups: Group[] = [];
    const leaves = new Map<string, Leaf>(), usedLeaves = new Set<string>();
    const candidates = new Map<string, string[]>();
    const provenance = new Map<string, typeof plan.retained[number][]>();
    for (const retained of plan.retained) {
      const key = pathKey(retained.after.path), ids = candidates.get(key) ?? [];
      const slices = provenance.get(key) ?? []; slices.push(retained); provenance.set(key, slices);
      for (const binding of oldBindings.get(pathKey(retained.before.path)) ?? []) {
        if (binding.modelFrom < retained.before.to && binding.modelFrom + binding.length > retained.before.from) ids.push(binding.leaf);
      }
      candidates.set(key, ids);
    }
    const nodeValue = (node: Node) => ({ type: node.type.name, attrs: { ...node.attrs }, marks: serializeMarks(node) });
    const isFreshNode = (node: Node, path: readonly number[], index: number): boolean => {
      const child = node.content[index];
      return !!child && !child.isText && !nextNodes.has(pathKey([...path, index])) && !objects.get(child);
    };
    const visit = (node: Node, path: number[], parent: string, created?: string): void => {
      const key = pathKey(path);
      let id = created ?? nextNodes.get(key);
      const identity = objects.get(node);
      if (!id && identity && !usedNodes.has(identity)) { id = identity; nextNodes.set(key, id); usedNodes.add(id); }
      if (created || !id) {
        id = created ?? this.nodes.create(nodeValue(node), parent);
        nextNodes.set(key, id); usedNodes.add(id);
      } else this.metadataFor(id, values.get(id), node, before);
      const children: (string | Group)[] = []; expected.set(id, children);
      for (let index = 0; index < node.childCount;) {
        const child = node.child(index);
        if (!child.isText && isFreshNode(node, path, index) && isFreshNode(node, path, index + 1)) {
          // Insert the run before the next retained sibling when it still
          // belongs to this parent. General reconciliation handles moves.
          let end = index + 2;
          while (isFreshNode(node, path, end)) end++;
          const ids = this.nodes.createSiblings(node.content.slice(index, end).map(nodeValue), id, nextNodes.get(pathKey([...path, end])));
          for (const childId of ids) {
            visit(node.child(index), [...path, index++], id, childId);
            children.push(childId);
          }
          continue;
        }
        if (!child.isText) { visit(child, [...path, index], id); children.push(nextNodes.get(pathKey([...path, index]))!); index++; continue; }
        const group: Group = { parent: id, leaves: [], ids: [], field: '', pieces: [], empty: child.nodeSize === 0 };
        let at = 0;
        do {
          const text = node.child(index), textPath = [...path, index], textKey = pathKey(textPath);
          const previous = candidates.get(textKey)?.find(value => !usedLeaves.has(value));
          const leaf = previous ?? this.createId(); usedLeaves.add(leaf);
          const entry = { node: text, path: textPath, at, leaf }; leaves.set(textKey, entry); group.leaves.push(entry);
          at += text.nodeSize; index++;
        } while (!group.empty && hasNonemptyTextAt(node, index));
        // Reused parent identity alone is insufficient: an explicit replacement
        // can reuse objects while deleting/reinserting their characters. Require
        // full, offset-preserving provenance for every original text leaf too.
        const oldParent = identity === id ? this.identityPaths.get(id) : undefined;
        // Only the two split groups need boundary markers. Unchanged sibling
        // groups can retain their streams when the same provenance proof holds.
        if (oldParent && !group.leaves.some(leaf => splitTargets?.has(pathKey(leaf.path))) && group.leaves.every(leaf => {
          const oldKey = pathKey([...oldParent, leaf.path.at(-1)!]), bindings = oldBindings.get(oldKey);
          return bindings?.length && bindings.every(binding => owners.get(binding.id)?.parent === id)
            // Empty leaves have no character spans to prove. The unchanged
            // immutable parent/leaf and its zero-length binding identify the
            // original stream even when an earlier edit shifts its path.
            && (group.empty ? getNodeAtPath(before, [...oldParent, leaf.path.at(-1)!]) === leaf.node
              && bindings.every(binding => binding.length === 0)
              : (provenance.get(pathKey(leaf.path)) ?? []).filter(slice => pathKey(slice.before.path) === oldKey
              && slice.before.from === slice.after.from && slice.before.to === slice.after.to)
              .reduce((length, slice) => length + slice.after.to - slice.after.from, 0) === leaf.node.nodeSize);
        })) {
          group.ids = [...new Set(group.leaves.flatMap(leaf => oldBindings.get(pathKey([...oldParent, leaf.path.at(-1)!]))!.map(binding => binding.id)))];
          group.preserved = true;
        }
        groups.push(group); children.push(group);
      }
    };
    visit(after, [], 'root');
    const groupFor = new Map<Leaf, Group>(); groups.forEach(group => group.leaves.forEach(leaf => groupFor.set(leaf, group)));
    for (const retained of plan.retained) {
      const leaf = leaves.get(pathKey(retained.after.path))!, group = groupFor.get(leaf)!;
      if (group.preserved) continue;
      for (const binding of oldBindings.get(pathKey(retained.before.path)) ?? []) {
        const from = Math.max(binding.modelFrom, retained.before.from), to = Math.min(binding.modelFrom + binding.length, retained.before.to);
        if (from < to) group.pieces.push({ original: binding.id, from: binding.from + from - binding.modelFrom,
          to: binding.from + to - binding.modelFrom, at: leaf.at + retained.after.from + from - retained.before.from, group, leaf });
      }
    }
    // Splitting an empty block, or at either edge, still needs a shared marker:
    // there may be no retained character on one side to imply the boundary.
    if (intent) {
      const bindings = oldBindings.get(pathKey(intent.textPath)) ?? [];
      const binding = bindings.find(entry => entry.modelFrom <= intent.offset && entry.modelFrom + entry.length >= intent.offset);
      const left = leaves.get(pathKey(intent.textPath)), right = leaves.get(pathKey(intent.rightTextPath));
      if (!binding || !left || !right) throw new Error('Retained split has no source or target text boundary.');
      const offset = binding.from + intent.offset - binding.modelFrom;
      for (const leaf of [left, right]) {
        const group = groupFor.get(leaf)!;
        if (!group.pieces.some(piece => piece.original === binding.id && (piece.from === offset || piece.to === offset))) {
          group.pieces.push({ original: binding.id, from: offset, to: offset, at: leaf.at + (leaf === left ? leaf.node.nodeSize : 0), group, leaf });
        }
      }
    }
    const byOriginal = new Map<string, Piece[]>();
    for (const group of groups) for (const piece of group.pieces) {
      const entries = byOriginal.get(piece.original) ?? []; entries.push(piece); byOriginal.set(piece.original, entries);
    }
    const segments = new Map<string, Segment[]>();
    for (const [original, pieces] of byOriginal) {
      pieces.sort((a, b) => a.from - b.from || a.to - b.to || groups.indexOf(a.group) - groups.indexOf(b.group));
      const length = this.text.project(original).runs.reduce((sum, run) => sum + run.text.length, 0);
      const result: Segment[] = []; let current: Segment = { original, id: original, from: 0, to: length, group: pieces[0].group };
      for (const piece of pieces) {
        if (piece.group !== current.group) {
          const cut = piece.from, empty = piece.group.empty ? piece.leaf.node : undefined;
          const id = this.nodes.create({ ...values.get(original)!, textLayout: undefined,
            ...(empty ? { attrs: { ...empty.attrs }, marks: serializeMarks(empty) } : {}) }, piece.group.parent);
          this.text.split(current.id, id, cut - current.from); current.to = cut; result.push(current);
          current = { original, id, from: cut, to: length, group: piece.group };
        }
        piece.id = current.id;
        piece.start = this.text.relative(current.id, piece.from - current.from, 1);
        piece.end = this.text.relative(current.id, piece.to - current.from, -1);
      }
      result.push(current); segments.set(original, result);
      for (const segment of result) if (!segment.group.ids.includes(segment.id)) segment.group.ids.push(segment.id);
    }
    const assigned = new Set(groups.flatMap(group => group.ids));
    // A full replacement, including the first character typed in an empty
    // leaf, reuses its existing stream rather than allocating a competing one.
    for (const group of groups) if (!group.ids.length) {
      const binding = group.leaves.flatMap(leaf => oldBindings.get(pathKey(leaf.path)) ?? [])
        .find(entry => !assigned.has(entry.id) && owners.get(entry.id)?.parent === group.parent);
      if (binding) {
        group.ids.push(binding.id); assigned.add(binding.id);
        segments.set(binding.id, [{ original: binding.id, id: binding.id, from: 0,
          to: this.text.project(binding.id).runs.reduce((sum, run) => sum + run.text.length, 0), group }]);
      } else {
        const first = group.leaves[0].node;
        const id = this.nodes.create({ type: 'text', attrs: { ...first.attrs }, marks: serializeMarks(first) }, group.parent);
        this.text.create(this.createId(), id, []); group.ids.push(id); assigned.add(id);
      }
    }
    const deletions = new Map<string, { from: number; to: number }[]>();
    for (const removed of plan.removed) for (const binding of oldBindings.get(pathKey(removed.path)) ?? []) {
      const from = Math.max(removed.from, binding.modelFrom), to = Math.min(removed.to, binding.modelFrom + binding.length);
      if (from >= to) continue;
      const start = binding.from + from - binding.modelFrom, end = binding.from + to - binding.modelFrom;
      for (const segment of segments.get(binding.id) ?? []) {
        const a = Math.max(start, segment.from), b = Math.min(end, segment.to);
        if (a < b) { const entries = deletions.get(segment.id) ?? []; entries.push({ from: a - segment.from, to: b - segment.from }); deletions.set(segment.id, entries); }
      }
    }
    // For a single replacement within one partition the old interval is
    // also the insertion anchor. Structural changes still resolve both sides.
    let replacement: { id: string; offset: number } | undefined;
    if ((step instanceof ReplaceTextRangeStep || step instanceof ReplaceTextStep)
      && plan.inserted.length && plan.removed.length && deletions.size === 1
      && (plan.removed.length === 1 || (step instanceof ReplaceTextRangeStep && textOnlyRange(before, step)))
      && (richPaste || (plan.inserted.length === 1 && pathKey(plan.removed[0].path) === pathKey(plan.inserted[0].path)
        && plan.removed[0].from === plan.inserted[0].from))) {
      const group = groupFor.get(leaves.get(pathKey(plan.inserted[0].path))!)!;
      const id = group.ids[0], ranges = deletions.get(id);
      // Only contiguous offsets in the same physical stream are a single
      // replacement. Disjoint ranges must keep their intervening characters.
      if (group.ids.length === 1 && ranges?.length &&
          ranges.every((range, i) => !i || ranges[i - 1].to === range.from) &&
          plan.inserted.every(part => groupFor.get(leaves.get(pathKey(part.path))!) === group)) {
        replacement = { id, offset: ranges[0].from };
        const runs = plan.inserted.map(part => {
          const leaf = leaves.get(pathKey(part.path))!;
          return { text: leaf.node.text!.slice(part.from, part.to), attributes: format(leaf.node, leaf.leaf) };
        });
        const to = ranges.at(-1)!.to;
        if (runs.length === 1 && ranges.length === 1) this.text.replace(id, replacement.offset, to, runs[0].text, runs[0].attributes);
        else this.text.replaceRuns(id, replacement.offset, to, runs);
        deletions.clear();
      }
    }
    for (const [id, ranges] of deletions) for (const range of ranges.sort((a, b) => b.from - a.from)) this.text.delete(id, range.from, range.to);
    for (const inserted of plan.inserted) {
      const leaf = leaves.get(pathKey(inserted.path))!, group = groupFor.get(leaf)!, at = leaf.at + inserted.from;
      let resolved: ReturnType<RetainedTextStore['resolve']>;
      // A batch replacement already has consecutive offsets. Searching the
      // growing list of earlier runs here would be quadratic on rich paste.
      if (!replacement) {
        const right = group.pieces.filter(piece => piece.at >= at).sort((a, b) => a.at - b.at)[0];
        const left = group.pieces.filter(piece => piece.at + piece.to - piece.from <= at).sort((a, b) => b.at + b.to - b.from - a.at - a.to + a.from)[0];
        const anchor = right?.start ?? left?.end;
        if (anchor) resolved = this.text.resolve(anchor);
      }
      const id = replacement?.id ?? resolved?.id ?? group.ids[0], offset = replacement?.offset ?? resolved?.offset ?? 0;
      const value = leaf.node.text!.slice(inserted.from, inserted.to);
      if (replacement) replacement.offset += value.length;
      else this.text.insert(id, offset, value, format(leaf.node, leaf.leaf));
      group.pieces.push({ original: id, id, from: 0, to: value.length, at, group, leaf,
        start: this.text.relative(id, offset, 1), end: this.text.relative(id, offset + value.length, -1) });
    }
    for (const group of groups) {
      group.field = owners.get(group.ids[0])?.value.textLayout?.field ?? group.ids[0];
      if (group.preserved) continue;
      group.pieces.sort((a, b) => a.at - b.at);
      group.ids = [...new Set([...group.pieces.map(piece => piece.id!), ...group.ids])];
      for (const id of group.ids) {
        // Empty runs have no character data to carry their formatting.
        const previous = group.empty ? values.get(id) : undefined;
        if (previous) this.metadataFor(id, previous, group.leaves[0].node);
        // An empty caret is a fallback when the field has no characters.
        // Keep it dormant while typing. Concurrent writes to the same Y.Map
        // key could otherwise erase the layout when one author undoes.
        const fallback = owners.get(id)?.value.textLayout;
        const empty = group.empty || (fallback?.field === group.field && fallback.empty);
        this.nodes.setTextLayout(id, { field: group.field, empty });
      }
      for (const piece of group.pieces) {
        if (piece.from === piece.to) continue;
        const start = this.text.resolve(piece.start), end = this.text.resolve(piece.end);
        if (!start || !end || start.id !== end.id) throw new Error('Retained formatting crossed a shared boundary.');
        const desired = format(piece.leaf.node, piece.leaf.leaf); let offset = 0;
        for (const run of this.text.project(start.id).runs) {
          const from = Math.max(offset, start.offset), to = Math.min(offset + run.text.length, end.offset); offset += run.text.length;
          if (from >= to) continue;
          const patch: Record<string, string | null> = {};
          for (const key of new Set([...Object.keys(run.attributes ?? {}), ...Object.keys(desired)])) {
            if (run.attributes?.[key] !== desired[key]) patch[key] = desired[key] ?? null;
          }
          if (Object.keys(patch).length) this.text.format(start.id, from, to, patch);
        }
      }
    }
    // Keep an emptied stream reachable when its parent survives. Concurrent
    // unseen typing must remain visible instead of becoming detached text.
    for (const [id, state] of owners) if (!assigned.has(id) && usedNodes.has(state.parent)) {
      const group = groups.find(entry => entry.parent === state.parent);
      if (group) { group.ids.push(id); this.nodes.setTextLayout(id, { field: group.field, empty: false }); }
      else {
        expected.get(state.parent)!.push(id);
        this.nodes.setTextLayout(id, { field: state.value.textLayout!.field, empty: false });
      }
      assigned.add(id);
      // No retained target text still means the locally deleted characters
      // should be removed; remote insertions were never in this source range.
      const length = this.text.project(id).runs.reduce((sum, run) => sum + run.text.length, 0);
      if (length) this.text.delete(id, 0, length);
    }
    for (const [id] of values) if (id !== 'root' && !usedNodes.has(id) && !assigned.has(id)) this.nodes.remove(id);
    const orders = this.nodes.childrenOfMany([...expected.keys()]);
    let reordered = false;
    for (const [parent, children] of expected) {
      const ids = children.flatMap(child => typeof child === 'string' ? [child] : child.ids);
      let current = reordered ? this.nodes.childrenOf(parent) : orders.get(parent)!;
      if (current.length === ids.length && current.every((id, index) => id === ids[index])) continue;
      // Children moving to another parent, and displaced wrappers hidden by
      // projection, must not force new placements for the siblings that stay.
      const targets = new Set(ids);
      let visible = current.filter(id => targets.has(id));
      for (let index = 0; index < ids.length; index++) if (visible[index] !== ids[index]) {
        const next = visible[index];
        const rawIndex = next === undefined ? current.length : current.indexOf(next);
        this.nodes.move(ids[index], parent, rawIndex);
        reordered = true;
        current = this.nodes.childrenOf(parent);
        visible = current.filter(id => targets.has(id));
      }
    }
    if (intent) {
      let divergence = 0;
      while (intent.textPath[divergence] === intent.rightTextPath[divergence]) divergence++;
      const leftId = nextNodes.get(pathKey(intent.textPath.slice(0, divergence + 1)))!;
      const rightId = nextNodes.get(pathKey(intent.rightTextPath.slice(0, divergence + 1)))!;
      const leaf = leaves.get(pathKey(intent.rightTextPath))!, group = groupFor.get(leaf)!;
      // A joined paragraph can contain several physical streams. Split
      // offsets are comparable only within the stream of the prior cut.
      const previous = this.splitPlacement(leftId);
      let root = leftId;
      if (previous) {
        const cuts = this.text.projectMany([previous.partition, group.ids[0]]);
        if (cuts.get(previous.partition)!.streamId === cuts.get(group.ids[0])!.streamId) root = previous.root;
      }
      this.splits.set(rightId, { root, rootToken: this.nodes.placementIdentity(root)!, token: this.nodes.placementIdentity(rightId)!, partition: group.ids[0] } satisfies SplitPlacement);
    }
    if (join && right && joinAnchor) {
      const root = nextNodes.get(pathKey(join))!;
      const children = values.get(right)!.content.flatMap(({ id }) => {
        const token = this.nodes.placementIdentity(id);
        return token && (assigned.has(id) || usedNodes.has(id)) ? [[id, token] as const] : [];
      });
      if (children.length) this.splits.set(`joined:${right}`, {
        root, rootToken: this.nodes.placementIdentity(root)!, anchor: joinAnchor, children,
      } satisfies JoinedTail);
    }
    return this.finishChange(after, shared);
  }

  destroy(): void { this.document.off('afterTransaction', this.sharedFrameChanged); this.clearFrame(); this.text.destroy(); this.model = undefined; this.graph = undefined; this.groups = undefined; this.textPaths.clear(); this.nodePaths = Object.create(null); this.identityPaths.clear(); this.partitionPaths.clear(); }
}
