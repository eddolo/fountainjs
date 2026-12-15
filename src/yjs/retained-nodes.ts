import * as Y from 'yjs';
import type { Attributes, MarkJSON } from '../core/schema';
import { validRetainedId as id } from './retained-identity';
import { retainedMapExceeds } from './retained-map-capacity';

const VERSION = 'fountain-retained-nodes/2';
const ROOT = 'root';
const SEED_TOKEN = 's';
const MAX_NODES = 100_000;
const MAX_REFERENCES = 1_000_000;

function invalidRetainedNode(message: string): never { throw new Error(message); }

/** Compact private node, placement and text IDs without discarding UUID bits. */
export function retainedIdentityAllocator(uuid: string): () => string {
  // 36^24 < 2^128 < 36^25. A fixed 25-digit prefix separates every
  // controller from its variable-width counter, even for leading-zero UUIDs.
  const prefix = BigInt('0x' + uuid.replaceAll('-', '')).toString(36).padStart(25, '0');
  let sequence = 0;
  return () => prefix + (sequence++).toString(36);
}

// The room gate admits one initial tree. Its private IDs occupy a separate
// namespace from all later, independently allocated edits.
export function retainedSeedAllocator(document: Y.Doc): () => string {
  // Encode all 32 writer bits in six characters. The top two bits
  // select A-D, disjoint from both legacy seed and lowercase edit IDs.
  // Keep shorter legacy prefixes and never truncate a wider host ID.
  const client = document.clientID;
  let prefix = 's' + client.toString(36) + '-';
  if (prefix.length > 6 && client === (client >>> 0)) {
    const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    prefix = '';
    for (let shift = 30; shift >= 0; shift -= 6) prefix += digits[(client >>> shift) & 63];
  }
  let sequence = 0;
  return () => prefix + (sequence++).toString(36);
}

interface Placement { readonly parent: string; readonly token: string }
interface Reference { readonly id: string; readonly token: string }
export interface RetainedTextLayout { readonly field: string; readonly empty: boolean }
export interface RetainedNodeValue {
  readonly type: string; readonly attrs?: Attributes; readonly marks?: readonly MarkJSON[];
  /** Private projection state, never stored in application attributes. */
  readonly textLayout?: RetainedTextLayout;
}
export interface RetainedNodeProjection extends RetainedNodeValue {
  readonly id: string;
  readonly content: readonly RetainedNodeProjection[];
  readonly displacedChild?: true;
}
/** Each fresh node's identity also names its initial placement. */
export interface RetainedNodeSeed extends RetainedNodeValue {
  readonly id: string;
  readonly content: readonly RetainedNodeSeed[];
}
export interface RetainedNodeIssue { readonly kind: 'cycle-lifted' | 'duplicate-reference' | 'unattached'; readonly id: string }

function key(value: string): boolean { return typeof value === 'string' && value.length <= 200; }
// Yjs encodes map keys as UTF-8. Encoding the original UTF-16 units first also
// preserves application attribute names containing unpaired surrogates.
export const retainedNameKey = (name: string): string => Array.from({ length: name.length }, (_, index) => name.charCodeAt(index).toString(16).padStart(4, '0')).join('');
export function retainedKeyName(value: string): string {
  if (!/^(?:[a-f0-9]{4}){0,200}$/.test(value)) invalidRetainedNode('Invalid retained attribute encoding.');
  return (value.match(/..../g) ?? []).map(entry => String.fromCharCode(Number.parseInt(entry, 16))).join('');
}
function encode(value: unknown): string {
  let entries = 0;
  const ancestors = new Set<object>();
  const validate = (item: unknown, depth = 0): void => {
    if (++entries > 100_000 || depth > 100) throw new RangeError('Retained node value is too large.');
    if (item === null || typeof item === 'string' || typeof item === 'boolean' || typeof item === 'number' && Number.isFinite(item)) return;
    if (!item || typeof item !== 'object' || ancestors.has(item)
      || !Array.isArray(item) && ![null, Object.prototype].includes(Object.getPrototypeOf(item))) throw new TypeError('Retained metadata must be portable JSON.');
    ancestors.add(item);
    if (Object.getOwnPropertySymbols(item).length) throw new TypeError('Retained metadata cannot contain symbol keys.');
    if (Array.isArray(item)) {
      if (Object.keys(item).length !== item.length) throw new TypeError('Retained metadata cannot contain sparse or extended arrays.');
      for (let index = 0; index < item.length; index++) {
        if (!Object.hasOwn(item, index)) throw new TypeError('Retained metadata cannot contain sparse arrays.');
        validate(item[index], depth + 1);
      }
    }
    else for (const entry of Object.values(item)) {
      validate(entry, depth + 1);
    }
    ancestors.delete(item);
  };
  validate(value);
  const result = JSON.stringify(value);
  if (result.length > 1_000_000) throw new RangeError('Retained node value is too large.');
  return result;
}
export function validateRetainedMetadata(value: unknown): void { encode(value); }
function decode(value: unknown): unknown {
  if (typeof value !== 'string' || value.length > 1_000_000) invalidRetainedNode('Invalid retained metadata encoding.');
  const result: unknown = JSON.parse(value); encode(result); return result;
}

interface ProjectionFields {
  names: Map<string, string>;
  last?: { key: string; name: string; encoded: string; value: unknown };
}

/** Internal retained node pool used by the public collaboration adapter.
 * Tree placements are references; moving a node never deletes its metadata or
 * descendants. A single placement register picks one owner during concurrent moves. */
export class RetainedNodeStore {
  readonly metadata: Y.Map<unknown>;
  readonly scope: readonly (Y.Map<unknown> | Y.Array<unknown>)[];
  private readonly nodes: Y.Map<unknown>;
  private readonly placements: Y.Map<unknown>;
  private readonly identities: Y.Map<unknown>;
  private readonly root: Y.Map<unknown>;
  private readonly rootChildren: Y.Array<unknown>;
  // A hint for choosing the recovery path, never a cached validation result.
  private lastDeleted?: string;

  constructor(readonly document: Y.Doc, name: string, private readonly createId: () => string, private readonly origin?: unknown) {
    if (!(document instanceof Y.Doc) || !id(name) || typeof createId !== 'function') throw new TypeError('Invalid retained node namespace.');
    this.metadata = document.getMap(`${name}:metadata`);
    if (!this.metadata.size) document.transact(() => this.metadata.set('version', VERSION), origin);
    if (this.metadata.get('version') !== VERSION) invalidRetainedNode('Unsupported retained node representation.');
    this.nodes = document.getMap(`${name}:nodes`); this.placements = document.getMap(`${name}:placements`);
    this.identities = document.getMap(`${name}:identities`); this.root = document.getMap(`${name}:root`);
    this.rootChildren = document.getArray(`${name}:root-children`);
    if (!this.root.has('type')) document.transact(() => this.root.set('type', 'doc'), origin);
    this.scope = Object.freeze([this.nodes, this.placements, this.identities, this.root, this.rootChildren]);
  }

  private valid(): void {
    if (this.metadata.get('version') !== VERSION) invalidRetainedNode('Unsupported retained node representation.');
    if (retainedMapExceeds(this.nodes, MAX_NODES) || retainedMapExceeds(this.identities, MAX_REFERENCES)) throw new RangeError('Retained node pool is too large.');
  }

  /** Conservative transaction reservation, including duplicate physical slots. */
  checkCapacity(nodes: number, references: number): void {
    if (retainedMapExceeds(this.nodes, MAX_NODES - nodes) || retainedMapExceeds(this.identities, MAX_REFERENCES - references)) {
      throw new RangeError('Retained structural pools need compaction before this transaction.');
    }
    let slots = this.rootChildren.length;
    for (const value of this.nodes.values()) if (value instanceof Y.Map) {
      const children = value.get('children'); if (children instanceof Y.Array) slots += children.length;
    }
    if (slots + references > MAX_REFERENCES) throw new RangeError('Retained child references need compaction before this transaction.');
  }

  private readRecord(nodeId: string): Y.Map<unknown> {
    if (nodeId === ROOT) return this.root;
    const value = this.nodes.get(nodeId);
    if (!id(nodeId) || !(value instanceof Y.Map)) invalidRetainedNode('Unknown retained node.');
    return value;
  }

  private record(nodeId: string): Y.Map<unknown> { this.valid(); return this.readRecord(nodeId); }

  private readChildren(nodeId: string): Y.Array<unknown> {
    if (nodeId === ROOT) return this.rootChildren;
    const value = this.readRecord(nodeId).get('children');
    if (!(value instanceof Y.Array)) invalidRetainedNode('Invalid retained children.');
    return value;
  }

  private children(nodeId: string): Y.Array<unknown> { this.valid(); return this.readChildren(nodeId); }

  private fresh(): string {
    this.valid();
    if (retainedMapExceeds(this.identities, MAX_REFERENCES - 1)) throw new RangeError('Too many retained identities.');
    const next = this.createId();
    if (!id(next) || next === ROOT || this.nodes.has(next) || this.identities.has(next)) invalidRetainedNode('ID factory must supply a fresh retained identity.');
    return next;
  }

  private storedPlacement(nodeId: string, parent?: string, token?: string): Placement | undefined {
    const value = this.placements.get(nodeId);
    if (value === undefined) return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalidRetainedNode('Invalid retained placement.');
    const candidate = value as Record<string, unknown>;
    const { parent: owner, token: placement } = candidate;
    // An exact match inherits the validated parent and reference token from
    // this traversal. Stale placements and standalone reads still check both.
    if (Object.keys(candidate).length !== 2) invalidRetainedNode('Invalid retained placement.');
    if (parent !== undefined && token !== undefined && owner === parent && placement === token) return { parent, token };
    if (!id(owner) || !id(placement)) invalidRetainedNode('Invalid retained placement.');
    return { parent: owner, token: placement };
  }

  private recoverPlacements(missing: ReadonlySet<string>): ReadonlyMap<string, Placement> {
    const recovered = new Map<string, Placement & { client: number; clock: number }>();
    if (!missing.size) return recovered;
    let references = 0, structs = 0;
    const scan = (parent: string, children: Y.Array<unknown>) => {
      references += children.length;
      if (references > MAX_REFERENCES) throw new RangeError('Too many retained child references.');
      const values = this.readReferences(children);
      if (!values.some(reference => missing.has(reference.id))) return;
      const items = Y.getTypeChildren(children);
      structs += items.length;
      if (structs > MAX_REFERENCES) throw new RangeError('Too many retained reference structs.');
      let index = 0;
      for (const item of items) {
        if (item.deleted || !item.countable) continue;
        for (let offset = 0; offset < item.length; offset++) {
          const reference = values[index++];
          if (!missing.has(reference.id) || reference.id === parent || this.identities.get(reference.token) !== true) continue;
          const prior = recovered.get(reference.id), { client } = item.id, clock = item.id.clock + offset;
          // Keep the last surviving root slot as a fallback. For competing
          // containers, use Yjs replica precedence instead of random tokens.
          if (!prior || prior.parent === ROOT
            || parent !== ROOT && (client > prior.client || client === prior.client && clock > prior.clock)) {
            recovered.set(reference.id, { parent, token: reference.token, client, clock });
          }
        }
      }
    };
    scan(ROOT, this.rootChildren);
    for (const [parent, record] of this.nodes) {
      if (!(record instanceof Y.Map) || record.get('deleted') === true) continue;
      const children = record.get('children');
      if (children instanceof Y.Array) scan(parent, children);
    }
    return recovered;
  }

  private placement(nodeId: string): Placement | undefined {
    const placement = this.storedPlacement(nodeId);
    if (placement || !this.nodes.has(nodeId) || this.readRecord(nodeId).get('deleted') === true) return placement;
    return this.recoverPlacements(new Set([nodeId])).get(nodeId);
  }

  private references(parent: string): readonly Reference[] {
    return this.readReferences(this.children(parent));
  }

  private readReferences(array: Y.Array<unknown>): readonly Reference[] {
    if (array.length > MAX_REFERENCES) throw new RangeError('Too many retained child references.');
    return array.toArray().map(value => this.readReference(value));
  }

  private readReference(value: unknown): Reference {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalidRetainedNode('Invalid retained child reference.');
    const candidate = value as Record<string, unknown>;
    const { id: child, token } = candidate;
    if (Object.keys(candidate).length !== 2 || !id(child) || (token !== SEED_TOKEN && token !== child && !id(token))) invalidRetainedNode('Invalid retained child reference.');
    return { id: child, token };
  }

  private readLiveChildren(parent: string): readonly string[] {
    const references = this.readReferences(this.readChildren(parent));
    let missing: Set<string> | undefined;
    const live: string[] = [];
    for (const reference of references) {
      const placement = this.storedPlacement(reference.id);
      if (!placement) {
        const record = this.nodes.get(reference.id);
        if (record instanceof Y.Map && record.get('deleted') !== true) (missing ??= new Set()).add(reference.id);
      } else if (placement.parent === parent && placement.token === reference.token
        && this.readRecord(reference.id).get('deleted') !== true) {
        live.push(reference.id);
      }
    }
    if (!missing) return live;
    const recovered = this.recoverPlacements(missing);
    return references.filter(reference => {
      const placement = this.storedPlacement(reference.id) ?? recovered.get(reference.id);
      return placement?.parent === parent && placement.token === reference.token && this.readRecord(reference.id).get('deleted') !== true;
    }).map(reference => reference.id);
  }

  private liveChildren(parent: string): readonly string[] { this.valid(); return this.readLiveChildren(parent); }

  childrenOf(parent: string): readonly string[] { return this.liveChildren(parent); }
  childrenOfMany(parents: readonly string[]): ReadonlyMap<string, readonly string[]> {
    this.valid();
    if (parents.length > MAX_NODES + 1) throw new RangeError('Too many retained parents.');
    return new Map(parents.map(parent => [parent, this.readLiveChildren(parent)]));
  }
  placementIdentity(nodeId: string): string | undefined { this.valid(); return this.placement(nodeId)?.token; }

  /** Undo visibility, never the physical container a peer may still edit. */
  retainUndoAllocation(item: Y.Item, insertions: Y.Transaction['deleteSet']): boolean {
    if (item.parent === this.identities) return true;
    let record = item.parent === this.nodes && item.content instanceof Y.ContentType ? item.content.type : item.parent;
    while (record instanceof Y.AbstractType && record.parent !== this.nodes) record = record.parent;
    if (!(record instanceof Y.Map)) return false;
    const allocation = Y.createRelativePositionFromTypeIndex(record, 0).type;
    if (!allocation || !Y.isDeleted(insertions, allocation)) return false;
    if (item.parent === this.nodes && record.get('deleted') !== true) record.set('deleted', true);
    return true;
  }

  private placementTarget(nodeId: string, parent: string, index: number): { array: Y.Array<unknown>; index: number } {
    const target = this.record(parent);
    if (target.get('deleted') === true) invalidRetainedNode('Cannot place a retained node inside a deleted parent.');
    const array = this.children(parent), live = this.liveChildren(parent).filter(child => child !== nodeId);
    if (!Number.isSafeInteger(index) || index < 0 || index > live.length) throw new RangeError('Invalid retained child position.');
    const next = live[index];
    const rawIndex = next ? this.references(parent).findIndex(reference => reference.id === next && this.placement(next)?.token === reference.token) : array.length;
    return { array, index: rawIndex };
  }

  private place(nodeId: string, parent: string, token: string, target?: { array: Y.Array<unknown>; index: number }): Reference {
    const reference = { id: nodeId, token };
    // A fresh seed can share one token across all of its references.
    // Register it once, even when a custom node ID equals that token.
    if (!this.identities.has(token)) this.identities.set(token, true);
    target?.array.insert(target.index, [reference]);
    this.placements.set(nodeId, { parent, token });
    return reference;
  }

  private prepare(value: RetainedNodeValue) {
    const type = value.type;
    if (!key(type) || !type.length) throw new TypeError('Invalid retained node type.');
    encode(value.attrs ?? {});
    const attrs = Object.entries(value.attrs ?? {}).map(([name, entry]) => {
      if (!key(name)) throw new TypeError('Invalid retained attribute name.');
      return [`attr:${retainedNameKey(name)}`, encode(entry)] as const;
    });
    if (attrs.length > 1_000 || value.marks !== undefined && !Array.isArray(value.marks)) throw new TypeError('Invalid retained node metadata.');
    const marks = value.marks === undefined ? undefined : encode(value.marks);
    const layout = value.textLayout === undefined ? undefined : this.layout(type, value.textLayout);
    // Absence already projects to an empty mark list. Reserve the register
    // only when there are actual marks, and keep reading older empty records.
    return { type, attrs, marks: marks === '[]' ? undefined : marks, layout };
  }

  private createRecord({ type, attrs, marks, layout }: ReturnType<RetainedNodeStore['prepare']>, children = new Y.Array<unknown>()): Y.Map<unknown> {
    const record = new Y.Map<unknown>();
    record.set('type', type); record.set('children', children);
    attrs.forEach(([name, entry]) => record.set(name, entry));
    if (marks !== undefined) record.set('marks', marks);
    if (layout !== undefined) record.set('textLayout', layout);
    return record;
  }

  /** Validate a complete fresh tree before writing; never reuse a live-tree cache. */
  seed(content: readonly RetainedNodeSeed[], shareToken = false): void {
    const empty = () => {
      this.valid();
      if (this.nodes.size || this.placements.size || this.identities.size || this.rootChildren.length) invalidRetainedNode('Retained node seed requires empty pools.');
    };
    empty();
    const identities = new Set<string>(); let count = 0;
    type Prepared = ReturnType<RetainedNodeStore['prepare']> & { id: string; content: Prepared[] };
    const prepare = (values: readonly RetainedNodeSeed[], depth: number): Prepared[] => {
      if (!Array.isArray(values) || depth > 100 || values.length > MAX_NODES - count) throw new RangeError('Retained node seed is too large.');
      if (Object.keys(values).length !== values.length || Object.getOwnPropertySymbols(values).length) throw new TypeError('Invalid retained seed children.');
      return Array.from(values, value => {
        if (++count > MAX_NODES) throw new RangeError('Retained node seed is too large.');
        const nodeId = value.id;
        if (!id(nodeId) || nodeId === ROOT || identities.has(nodeId)) invalidRetainedNode('Retained seed identities must be distinct and fresh.');
        identities.add(nodeId);
        const prepared = this.prepare(value);
        return { ...prepared, id: nodeId, content: prepare(value.content, depth + 1) };
      });
    };
    const prepared = prepare(content, 0);
    // Placement validity is scoped to (node ID, token). Every seed node
    // starts with exactly one reference, including across nested parents.
    const initial = shareToken ? SEED_TOKEN : undefined;
    // Input getters can run during preflight; refuse intervening pool writes.
    empty();
    this.document.transact(() => {
      const visit = (values: readonly Prepared[], parent: string, array: Y.Array<unknown>) => {
        if (!values.length) return;
        const references = values.map(value => {
          const children = new Y.Array<unknown>();
          this.nodes.set(value.id, this.createRecord(value, children));
          const reference = this.place(value.id, parent, initial ?? value.id);
          visit(value.content, value.id, children);
          return reference;
        });
        // One seed write per sibling list lets Yjs store adjacent references
        // together, with the same order and placement tokens.
        array.push(references);
      };
      visit(prepared, ROOT, this.rootChildren);
    }, this.origin);
  }

  create(value: RetainedNodeValue, parent = ROOT, index = this.liveChildren(parent).length): string {
    const nodeId = this.fresh();
    if (retainedMapExceeds(this.nodes, MAX_NODES - 1) || retainedMapExceeds(this.identities, MAX_REFERENCES - 1)) throw new RangeError('Retained node pool is too large.');
    const prepared = this.prepare(value);
    const target = this.placementTarget(nodeId, parent, index);
    this.document.transact(() => {
      this.nodes.set(nodeId, this.createRecord(prepared)); this.place(nodeId, parent, nodeId, target);
    }, this.origin);
    return nodeId;
  }

  createSiblings(values: readonly RetainedNodeValue[], parent: string, before?: string): readonly string[] {
    const prepared = values.map(value => this.prepare(value));
    const ids = prepared.map(() => this.fresh());
    if (new Set(ids).size !== ids.length || ids.some(id => this.identities.has(id))) invalidRetainedNode('ID factory must supply fresh retained identities.');
    if (retainedMapExceeds(this.nodes, MAX_NODES - ids.length) || retainedMapExceeds(this.identities, MAX_REFERENCES - ids.length)) {
      throw new RangeError('Retained structural pools need compaction before this transaction.');
    }
    const siblings = this.liveChildren(parent), index = before ? siblings.indexOf(before) : -1;
    const target = this.placementTarget('', parent, index < 0 ? siblings.length : index);
    if (target.array.length + ids.length > MAX_REFERENCES) throw new RangeError('Too many retained child references.');
    this.document.transact(() => {
      const references = ids.map((id, index) => {
        this.nodes.set(id, this.createRecord(prepared[index]));
        return this.place(id, parent, id);
      });
      target.array.insert(target.index, references);
    }, this.origin);
    return ids;
  }

  setAttribute(nodeId: string, name: string, value: unknown): void {
    const record = this.record(nodeId);
    if (!key(name)) throw new TypeError('Invalid retained attribute name.');
    const field = `attr:${retainedNameKey(name)}`;
    if (value !== undefined && !record.has(field) && [...record.keys()].filter(entry => entry.startsWith('attr:')).length >= 1_000) {
      throw new RangeError('Too many retained node attributes.');
    }
    const encoded = value === undefined ? undefined : encode(value);
    if (record.get(field) === encoded) return;
    this.document.transact(() => { if (encoded === undefined) record.delete(field); else record.set(field, encoded); }, this.origin);
  }

  setType(nodeId: string, type: string): void {
    const record = this.record(nodeId);
    if (!key(type) || !type.length) throw new TypeError('Invalid retained node type.');
    if (record.get('type') === type) return;
    this.document.transact(() => record.set('type', type), this.origin);
  }

  setMarks(nodeId: string, marks: readonly MarkJSON[] | undefined): void {
    const record = this.record(nodeId);
    if (marks !== undefined && !Array.isArray(marks)) throw new TypeError('Invalid retained node marks.');
    const value = marks === undefined ? undefined : encode(marks);
    if (record.get('marks') === value) return;
    this.document.transact(() => { if (value === undefined) record.delete('marks'); else record.set('marks', value); }, this.origin);
  }

  private layout(type: unknown, value: unknown): RetainedTextLayout {
    if (type !== 'text' || !value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid retained text layout.');
    const candidate = value as Record<string, unknown>;
    if (Object.keys(candidate).length !== 2 || !id(candidate.field) || typeof candidate.empty !== 'boolean') throw new TypeError('Invalid retained text layout.');
    return { field: candidate.field, empty: candidate.empty };
  }

  setTextLayout(nodeId: string, value: RetainedTextLayout): void {
    const record = this.record(nodeId), layout = this.layout(record.get('type'), value);
    const previous = record.get('textLayout') as RetainedTextLayout | undefined;
    if (previous?.field === layout.field && previous.empty === layout.empty) return;
    this.document.transact(() => record.set('textLayout', layout), this.origin);
  }

  move(nodeId: string, parent: string, index: number): void {
    if (nodeId === ROOT || this.record(nodeId).get('deleted') === true) invalidRetainedNode('Cannot move the root or a deleted retained node.');
    // Refuse a locally visible cycle. Concurrent cycles are projected below
    // without destructive repair writes or duplicate node ownership.
    let current: string | undefined = parent;
    const seen = new Set<string>();
    while (current && current !== ROOT) {
      if (current === nodeId || seen.has(current)) invalidRetainedNode('Retained move would create a cycle.');
      seen.add(current); current = this.placement(current)?.parent;
    }
    const target = this.placementTarget(nodeId, parent, index), token = this.fresh();
    this.document.transact(() => this.place(nodeId, parent, token, target), this.origin);
  }

  remove(nodeId: string): void {
    if (nodeId === ROOT) invalidRetainedNode('Cannot delete the retained root.');
    const record = this.record(nodeId);
    this.document.transact(() => record.set('deleted', true), this.origin);
  }

  private projectRecord(nodeId: string, record: Y.Map<unknown>, fields: ProjectionFields, content: RetainedNodeProjection[]): RetainedNodeProjection {
    // visit already verified the live children array for non-root records.
    // The physical key count includes tombstones, so these live keys must
    // exhaust the map before we can skip enumerating arbitrary metadata.
    if (nodeId !== ROOT && record._map.size <= 3) {
      const kind = record.get('type');
      if (kind === 'paragraph') {
        if (record._map.size === 2) return { id: nodeId, type: kind, content };
        const last = fields.last;
        if (last && record.get(last.key) === last.encoded) {
          const attrs = Object.create(null) as Attributes;
          attrs[last.name] = last.value;
          return { id: nodeId, type: kind, attrs, content };
        }
      } else if (kind === 'text') {
        const value = record.get('textLayout');
        if (value !== undefined) return { id: nodeId, type: kind, textLayout: this.layout(kind, value), content };
      }
    }
    if (retainedMapExceeds(record, 1_005)) invalidRetainedNode('Invalid retained node metadata.');
    let type: unknown, marks: unknown, layout: unknown, hasLayout = false;
    let attributeNames: string[] | undefined;
    let firstName: string | undefined, firstAttribute: unknown;
    record.forEach((value, name) => {
      if (name === 'type') { type = value; return; }
      if (name === 'children') return;
      if (name === 'deleted') {
        if (typeof value !== 'boolean') invalidRetainedNode('Invalid retained node metadata.');
        return;
      }
      if (name === 'marks') { marks = value; return; }
      if (name === 'textLayout') { layout = value; hasLayout = true; return; }
      if (!name.startsWith('attr:')) invalidRetainedNode('Unknown retained node metadata.');
      if (firstName === undefined) { firstName = name; firstAttribute = value; }
      else (attributeNames ??= [firstName]).push(name);
    });
    if (typeof type !== 'string' || !type.length || !key(type)) invalidRetainedNode('Invalid retained node metadata.');
    // Y.Map key iteration can reflect each peer's arrival order. Metadata
    // projection needs one portable order for equality/fingerprint consumers.
    let attrs: Attributes | undefined;
    if (firstName !== undefined) {
      attrs = Object.create(null) as Attributes;
      const { names, last } = fields;
      if (!attributeNames && last && last.key === firstName && last.encoded === firstAttribute) {
        attrs[last.name] = last.value;
      } else for (const name of attributeNames ? attributeNames.sort() : [firstName]) {
        let field = names.get(name);
        if (field === undefined) {
          field = retainedKeyName(name.slice(5));
          if (names.size < 256) names.set(name, field);
        }
        const value = decode(attributeNames ? record.get(name) : firstAttribute);
        attrs[field] = value;
        // Adjacent blocks often have just the same alignment. Only scalar
        // values may be shared, never mutable metadata or the attrs object.
        if (!attributeNames && typeof firstAttribute === 'string' && typeof value !== 'object') {
          fields.last = { key: name, name: field, encoded: firstAttribute, value };
        }
      }
    }
    const decodedMarks = marks === undefined ? undefined : decode(marks);
    if (decodedMarks !== undefined && !Array.isArray(decodedMarks)) invalidRetainedNode('Invalid retained node marks.');
    if (!attrs && decodedMarks === undefined) {
      return hasLayout ? { id: nodeId, type, textLayout: this.layout(type, layout), content } : { id: nodeId, type, content };
    }
    return { id: nodeId, type, ...(attrs ? { attrs } : {}),
      ...(decodedMarks === undefined ? {} : { marks: decodedMarks as unknown as readonly MarkJSON[] }),
      ...(hasLayout ? { textLayout: this.layout(type, layout) } : {}), content };
  }

  project(): { readonly root: RetainedNodeProjection; readonly issues: readonly RetainedNodeIssue[] } {
    this.valid();
    const issues: RetainedNodeIssue[] = [], parents = new Map<string, string>(), lifted = new Set<string>();
    const fields: ProjectionFields = { names: new Map() };
    let recovered: ReadonlyMap<string, Placement> | undefined;
    const visited = new Set<string>();
    const needsRecovery = Symbol();
    const visit = (nodeId: string, depth = 0): RetainedNodeProjection => {
      // Child references and lifted IDs have already passed identity validation.
      const record = nodeId === ROOT ? this.root : this.nodes.get(nodeId);
      if (!(record instanceof Y.Map)) invalidRetainedNode('Unknown retained node.');
      if (!recovered && nodeId !== ROOT && record.get('deleted') === true) throw needsRecovery;
      if (depth > 100 || visited.has(nodeId)) invalidRetainedNode('Invalid retained node depth or duplicate ownership.');
      visited.add(nodeId);
      const array = nodeId === ROOT ? this.rootChildren : record.get('children');
      if (!(array instanceof Y.Array)) invalidRetainedNode('Invalid retained children.');
      const content: RetainedNodeProjection[] = [];
      const projection = this.projectRecord(nodeId, record, fields, content);
      const seen = array.length > 1 || nodeId === ROOT ? new Set<string>() : undefined;
      // Projection is a synchronous read. Pool bounds were checked at entry;
      // validate every reference/record without rescanning global map sizes.
      let displacedChild = false;
      // Most paragraphs own a single text field. Avoid materializing the
      // reference and ID arrays, but never index a long Y.Array repeatedly.
      if (array.length > MAX_REFERENCES) throw new RangeError('Too many retained child references.');
      const values = array.length > 1 ? array.toArray() : undefined;
      for (let i = 0; i < array.length; i++) {
        const reference = this.readReference(values ? values[i] : array.get(0));
        const child = reference.id, placement = recovered?.get(child) ?? this.storedPlacement(child, nodeId, reference.token);
        const parent = recovered ? parents.get(child) : placement?.parent;
        if (parent !== undefined && parent !== nodeId && this.nodes.has(child)) displacedChild = true;
        // Only recovery can encounter deletions or skip a claimed child whose record
        // is missing. On the clean path visit reads and validates each child below.
        if (placement?.parent !== nodeId || placement.token !== reference.token
          || (recovered && this.readRecord(child).get('deleted') === true) || parent !== nodeId) continue;
        if (seen?.has(child)) issues.push({ kind: 'duplicate-reference', id: child });
        else { content.push(visit(child, depth + 1)); seen?.add(child); }
      }
      if (nodeId === ROOT) for (const child of [...lifted].sort()) if (!seen!.has(child)) content.push(visit(child, depth + 1));
      return displacedChild ? { ...projection, displacedChild: true } : projection;
    };
    // Every non-root visit validates a unique child ID and reads a live
    // record from the pool. Matching its physical upper bound proves there
    // are no hidden records, tombstones or disconnected cycles.
    const prior = this.lastDeleted && this.nodes.get(this.lastDeleted);
    if (!(prior instanceof Y.Map && prior.get('deleted') === true)) {
      this.lastDeleted = undefined;
      try {
        const root = visit(ROOT);
        if (visited.size === this.nodes._map.size + 1) return { root, issues };
      } catch (error) {
        if (error !== needsRecovery) throw error;
      }
      visited.clear();
      issues.length = 0;
    }
    const alive: string[] = [];
    this.nodes.forEach((record, nodeId) => {
      if (!id(nodeId) || nodeId === ROOT) invalidRetainedNode('Invalid retained node identity.');
      if (!(record instanceof Y.Map)) invalidRetainedNode('Unknown retained node.');
      if (record.get('deleted') === true) this.lastDeleted = nodeId;
      else alive.push(nodeId);
    });
    const missing = new Set<string>();
    for (const nodeId of alive) {
      const placement = this.storedPlacement(nodeId);
      if (placement) parents.set(nodeId, placement.parent);
      else missing.add(nodeId);
    }
    alive.sort();
    recovered = this.recoverPlacements(missing);
    for (const [nodeId, placement] of recovered) parents.set(nodeId, placement.parent);
    const completed = new Set<string>();
    for (const nodeId of alive) {
      const path: string[] = [], local = new Map<string, number>();
      let current: string | undefined = nodeId;
      while (current && current !== ROOT && !completed.has(current)) {
        const repeated = local.get(current);
        if (repeated !== undefined) {
          const chosen = path.slice(repeated).sort().at(-1)!;
          parents.set(chosen, ROOT); lifted.add(chosen); issues.push({ kind: 'cycle-lifted', id: chosen }); break;
        }
        local.set(current, path.length); path.push(current); current = parents.get(current);
      }
      path.forEach(entry => completed.add(entry));
    }
    const root = visit(ROOT);
    // A peer can create a child while another author deletes its ancestor.
    // That child remains owned by the deleted subtree, not an orphan. Keep its
    // native record and placement intact so undo can reveal the peer's work.
    // Prove every hidden edge against an actual child reference; a placement
    // pointing at a deleted record alone must not conceal corrupt ownership.
    const hidden = new Map<string, boolean>(), references = new Map<string, ReadonlySet<string>>();
    const beneathDeletion = (nodeId: string): boolean => {
      const path: string[] = [], seen = new Set<string>(); let current = nodeId, result = false;
      while (current !== ROOT && !visited.has(current) && !seen.has(current)) {
        const known = hidden.get(current);
        if (known !== undefined) { result = known; break; }
        const record = this.nodes.get(current);
        if (!(record instanceof Y.Map)) break;
        if (record.get('deleted') === true) { result = true; break; }
        path.push(current); seen.add(current);
        const placement = recovered?.get(current) ?? this.storedPlacement(current);
        if (!placement || placement.parent !== ROOT && !this.nodes.has(placement.parent)) break;
        let entries = references.get(placement.parent);
        if (!entries) {
          const children = this.readChildren(placement.parent);
          entries = new Set(this.readReferences(children).map(reference => `${reference.id}\0${reference.token}`));
          references.set(placement.parent, entries);
        }
        if (!entries.has(`${current}\0${placement.token}`)) break;
        current = placement.parent;
      }
      for (const entry of path) hidden.set(entry, result);
      return result;
    };
    for (const nodeId of alive) if (!visited.has(nodeId) && !beneathDeletion(nodeId)) issues.push({ kind: 'unattached', id: nodeId });
    return { root, issues };
  }
}
