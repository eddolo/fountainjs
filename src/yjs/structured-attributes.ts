import * as Y from 'yjs';
import { computeAttrs } from '../core/schema/attributes';
import type { Attributes, Node, NodeJSON } from '../core';
import { STABLE_NODE_ID_PATTERN } from '../node-ids';
import { defaultStructuredMapName, retainedStructuredMap, SAFE_MAP_NAME } from './retained-structured-map';
import {
  defineStructuredAttribute,
  validateStructuredAttributeValue,
  type ResolvedStructuredAttributeLimits,
  type StructuredAttributeDefinition,
  type StructuredAttributeValue,
} from '../structured-attributes';

const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAXIMUM_SHARED_ENTRIES = 100_000;
const ATTRIBUTE = 'attribute';
const ENTRY_LIMIT = 'Attribute entry limit exceeded.';
const INCOMPLETE_MAP = 'Structured attribute definitions do not cover the saved room map.';

export interface YjsStructuredAttributesOptions {
  /** Structured node attributes that should merge below their JSON root. */
  readonly definitions: readonly StructuredAttributeDefinition[];
  /** Stable identity attribute used to address nodes. Defaults to `nodeId`. */
  readonly identityAttribute?: string;
  /** Dedicated Y.Map owned by this adapter. Must belong to the same Y.Doc. */
  readonly map?: Y.Map<unknown>;
  /** Top-level Y.Map name. Defaults to `<fragmentName>:structured-attributes`. */
  readonly mapName?: string;
}

export function roomStructuredMapName(room: string, name?: string): string {
  return name ?? defaultStructuredMapName(room);
}

export function projectRetainedRoomAttributes(
  document: Y.Doc,
  base: Node,
  room: string,
  options?: Omit<YjsStructuredAttributesOptions, 'map'>,
): Node {
  const defaultMapName = roomStructuredMapName(room);
  const mapName = roomStructuredMapName(room, options?.mapName);
  const declared = retainedStructuredMap(document, room);
  if (declared !== undefined && (!options || mapName !== declared)
    || (!options || mapName !== defaultMapName) && document.share.has(defaultMapName)) {
    throw new Error('Room admission requires definitions for the saved structured attribute map.');
  }
  if (!options) return base;
  const map = document.share.get(mapName);
  if (!(map instanceof Y.Map)) throw new Error('Room admission requires the declared structured attribute map.');
  const attributes = new YjsStructuredAttributeStore(document, { ...options, map }, defaultMapName);
  return attributes.project(base, true);
}

interface StructuredEntry {
  readonly key: string;
  readonly definition: StructuredAttributeDefinition;
  readonly node: Node;
  readonly value: StructuredAttributeValue;
}

interface DecodeState {
  entries: number;
}

function plainObject(value: unknown): value is Record<string, StructuredAttributeValue> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function equalValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => equalValue(value, right[index]));
  }
  if (!plainObject(left) || !plainObject(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key)
      && equalValue(left[key], right[key]));
}

function safeStructuredKey(key: string, limits: ResolvedStructuredAttributeLimits): boolean {
  return Boolean(key)
    && key.length <= limits.maxKeyLength
    && !/[\u0000-\u001f\u007f]/.test(key)
    && !UNSAFE_KEYS.has(key);
}

function incrementEntries(state: DecodeState, count: number, limits: ResolvedStructuredAttributeLimits): void {
  state.entries += count;
  if (state.entries > limits.maxEntries) {
    throw new Error(ENTRY_LIMIT);
  }
}

function decodeSharedValue(
  value: unknown,
  limits: ResolvedStructuredAttributeLimits,
  depth: number,
  state: DecodeState,
): StructuredAttributeValue {
  if (depth > limits.maxDepth) {
    throw new Error(`An ${ATTRIBUTE} exceeds its depth limit.`);
  }
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${ATTRIBUTE} number must be finite.`);
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > limits.maxStringLength) {
      throw new Error(`An ${ATTRIBUTE} string is too long.`);
    }
    return value;
  }
  if (value instanceof Y.Map) {
    incrementEntries(state, value.size, limits);
    const result: Record<string, StructuredAttributeValue> = Object.create(null) as Record<string, StructuredAttributeValue>;
    value.forEach((item, key) => {
      if (!safeStructuredKey(key, limits)) throw new Error(`Unsafe ${ATTRIBUTE} key: ${key || '(empty)'}.`);
      result[key] = decodeSharedValue(item, limits, depth + 1, state);
    });
    return Object.freeze(result);
  }
  if (value instanceof Y.Array) {
    const items = value.toArray();
    incrementEntries(state, items.length, limits);
    return Object.freeze(items.map((item) => decodeSharedValue(item, limits, depth + 1, state)));
  }
  throw new Error('Expected Y.Map/Y.Array or JSON.');
}

// A NUL prefix cannot be a portable key. Readers without the matching
// configuration reject the storage envelope, even when every group is empty.
const groupKey = (keys: readonly string[]) => '\0' + keys.join(',');

function storageValue(entry: StructuredEntry): StructuredAttributeValue {
  const { value, definition: { atomicGroups } } = entry;
  if (!atomicGroups || !plainObject(value)) return value;
  const result = { ...value };
  for (const keys of atomicGroups) {
    const group: Record<string, StructuredAttributeValue> = Object.create(null);
    for (const key of keys) if (Object.hasOwn(result, key)) {
      group[key] = result[key];
      delete result[key];
    }
    result[groupKey(keys)] = { seed: { clock: 0, fields: group } };
  }
  return result;
}

// Replacing a shared list of concurrent values lets undo recreate another
// client's deleted edits. Keep the seed and one independently undoable
// register per Y.Doc client. A later edit advances the visible clock.
function groupWinner(choices: unknown) {
  if (!(choices instanceof Y.Map) || !choices.has('seed') || choices.size > MAXIMUM_SHARED_ENTRIES)
    throw Error(INCOMPLETE_MAP);
  let clock = -1, author = -1, fields: Y.Map<unknown> | undefined;
  choices.forEach((choice, key) => {
    const client = key === 'seed' ? -1 : Number(key);
    if (key !== 'seed' && (!Number.isSafeInteger(client) || client < 0 || String(client) !== key))
      throw Error(INCOMPLETE_MAP);
    if (!(choice instanceof Y.Map) || choice.size !== 2) throw Error(INCOMPLETE_MAP);
    const time = choice.get('clock'), value = choice.get('fields');
    if (!Number.isSafeInteger(time) || (client < 0 ? time !== 0 : time <= 0) || !(value instanceof Y.Map))
      throw Error(INCOMPLETE_MAP);
    if (time > clock || (time === clock && client > author)) {
      clock = time;
      author = client;
      fields = value;
    }
  });
  if (!fields) throw Error(INCOMPLETE_MAP);
  return { clock, fields };
}

function readStored(shared: unknown, { limits, atomicGroups }: StructuredAttributeDefinition) {
  const state = { entries: 0 };
  if (!atomicGroups) return decodeSharedValue(shared, limits, 0, state);
  if (!(shared instanceof Y.Map)) throw Error(INCOMPLETE_MAP);
  // Count logical fields, not the private envelope, at their original depth.
  const result: Record<string, StructuredAttributeValue> = Object.create(null);
  const reserved = new Set<string>();
  const hidden = { entries: 0 };
  const hiddenLimits = { ...limits, maxEntries: MAXIMUM_SHARED_ENTRIES };
  for (const keys of atomicGroups) {
    const name = groupKey(keys), choices = shared.get(name);
    if (!(choices instanceof Y.Map)) throw Error(INCOMPLETE_MAP);
    const winner = groupWinner(choices);
    reserved.add(name);
    for (const key of keys) reserved.add(key);
    // Validate hidden alternatives too. Undo can make them visible.
    choices.forEach(choice => {
      const group: Y.Map<unknown> = choice.get('fields');
      const visible = group === winner.fields;
      const budget = visible ? state : hidden;
      const bounds = visible ? limits : hiddenLimits;
      incrementEntries(budget, group.size + (visible ? 0 : 1), bounds);
      group.forEach((value, key) => {
        if (!keys.includes(key)) throw Error(INCOMPLETE_MAP);
        const decoded = decodeSharedValue(value, bounds, 1, budget);
        if (visible) result[key] = decoded;
      });
    });
  }
  shared.forEach((value, key) => {
    if (reserved.has(key) && key.startsWith('\0')) return;
    if (reserved.has(key) || !safeStructuredKey(key, limits)) throw Error(INCOMPLETE_MAP);
    incrementEntries(state, 1, limits);
    result[key] = decodeSharedValue(value, limits, 1, state);
  });
  return Object.freeze(result);
}

function sharedValue(value: StructuredAttributeValue): unknown {
  if (Array.isArray(value)) {
    const result = new Y.Array<unknown>();
    if (value.length) result.insert(0, value.map(sharedValue));
    return result;
  }
  if (plainObject(value)) {
    const result = new Y.Map<unknown>();
    Object.entries(value).forEach(([key, item]) => result.set(key, sharedValue(item)));
    return result;
  }
  return value;
}

function replaceArrayValue(array: Y.Array<unknown>, index: number, value: StructuredAttributeValue): void {
  array.delete(index, 1);
  array.insert(index, [sharedValue(value)]);
}

function synchronizeMap(
  map: Y.Map<unknown>,
  desired: Record<string, StructuredAttributeValue>,
  limits: ResolvedStructuredAttributeLimits,
): void {
  [...map.keys()].forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(desired, key)) map.delete(key);
  });
  Object.entries(desired).forEach(([key, value]) => {
    const current = map.get(key);
    if (key.startsWith('\0')) {
      if (!(current instanceof Y.Map) || !current.doc || !plainObject(value) || !plainObject(value.seed))
        throw Error(INCOMPLETE_MAP);
      const { clock, fields } = groupWinner(current);
      if (!equalValue(decodeSharedValue(fields, limits, 0, { entries: 0 }), value.seed.fields)) {
        if (!Number.isSafeInteger(clock + 1)) throw Error(ENTRY_LIMIT);
        current.set(String(current.doc.clientID), sharedValue({ clock: clock + 1, fields: value.seed.fields }));
      }
    } else if (Array.isArray(value)) {
      if (current instanceof Y.Array) synchronizeArray(current, value, limits);
      else map.set(key, sharedValue(value));
    } else if (plainObject(value)) {
      if (current instanceof Y.Map) synchronizeMap(current, value, limits);
      else map.set(key, sharedValue(value));
    } else if (!Object.is(current, value)) map.set(key, value);
  });
}

function synchronizeArray(
  array: Y.Array<unknown>,
  desired: readonly StructuredAttributeValue[],
  limits: ResolvedStructuredAttributeLimits,
): void {
  const current = decodeSharedValue(array, limits, 0, { entries: 0 });
  if (!Array.isArray(current)) throw new Error(`Invalid ${ATTRIBUTE} array.`);

  if (current.length === desired.length) {
    desired.forEach((value, index) => {
      const existing = array.get(index);
      if (Array.isArray(value)) {
        if (existing instanceof Y.Array) synchronizeArray(existing, value, limits);
        else replaceArrayValue(array, index, value);
      } else if (plainObject(value)) {
        if (existing instanceof Y.Map) synchronizeMap(existing, value, limits);
        else replaceArrayValue(array, index, value);
      } else if (!Object.is(existing, value)) replaceArrayValue(array, index, value);
    });
    return;
  }

  let prefix = 0;
  while (prefix < current.length && prefix < desired.length && equalValue(current[prefix], desired[prefix])) prefix++;
  let suffix = 0;
  while (suffix < current.length - prefix
    && suffix < desired.length - prefix
    && equalValue(current[current.length - 1 - suffix], desired[desired.length - 1 - suffix])) suffix++;
  const removed = current.length - prefix - suffix;
  const inserted = desired.slice(prefix, desired.length - suffix);
  if (removed) array.delete(prefix, removed);
  if (inserted.length) array.insert(prefix, inserted.map(sharedValue));
}

function synchronizeRoot(
  current: unknown,
  desired: StructuredAttributeValue,
  limits: ResolvedStructuredAttributeLimits,
): boolean {
  if (Array.isArray(desired)) {
    if (!(current instanceof Y.Array)) return false;
    synchronizeArray(current, desired, limits);
    return true;
  }
  if (!plainObject(desired) || !(current instanceof Y.Map)) return false;
  synchronizeMap(current, desired, limits);
  return true;
}

function normalizedDefinition(definition: StructuredAttributeDefinition): StructuredAttributeDefinition {
  if (!definition || typeof definition !== 'object') {
    throw new TypeError('Use defineStructuredAttribute().');
  }
  return defineStructuredAttribute({
    nodeType: definition.nodeType,
    attribute: definition.attribute,
    root: definition.root,
    atomicGroups: definition.atomicGroups,
    limits: definition.limits,
    ...(definition.validate ? { validate: definition.validate } : {}),
  });
}

function structuredKey(nodeType: string, nodeId: string, attribute: string): string {
  return `v1:${JSON.stringify([nodeType, nodeId, attribute])}`;
}

/** Internal bridge kept separate from the portable structured-attribute package. */
export class YjsStructuredAttributeStore {
  readonly map: Y.Map<unknown>;
  readonly identityAttribute: string;
  readonly definitions: readonly StructuredAttributeDefinition[];
  private readonly byNodeType: ReadonlyMap<string, readonly StructuredAttributeDefinition[]>;

  constructor(
    document: Y.Doc,
    options: YjsStructuredAttributesOptions,
    defaultMapName: string,
  ) {
    if (!options || !Array.isArray(options.definitions) || options.definitions.length === 0) {
      throw new TypeError('At least one structured attribute is required.');
    }
    this.identityAttribute = options.identityAttribute ?? 'nodeId';
    if (!SAFE_NAME.test(this.identityAttribute) || UNSAFE_KEYS.has(this.identityAttribute)) {
      throw new TypeError('Identity must be a safe node attribute name.');
    }
    if (options.map !== undefined && !(options.map instanceof Y.Map)) {
      throw new TypeError('Attribute map must be a compatible Y.Map.');
    }
    if (options.map && options.map.doc !== document) {
      throw new Error('Attribute map uses another Y.Doc.');
    }
    if (options.mapName !== undefined && !SAFE_MAP_NAME.test(options.mapName)) {
      throw new TypeError('Map name must be safe and at most 200 characters.');
    }
    const definitions = options.definitions.map(normalizedDefinition);
    const keys = new Set<string>();
    definitions.forEach((definition) => {
      const key = `${definition.nodeType}:${definition.attribute}`;
      if (keys.has(key)) throw new Error(`Duplicate attribute: ${key}.`);
      keys.add(key);
    });
    const byNodeType = new Map<string, StructuredAttributeDefinition[]>();
    definitions.forEach((definition) => {
      byNodeType.set(definition.nodeType, [...(byNodeType.get(definition.nodeType) ?? []), definition]);
    });
    this.definitions = Object.freeze(definitions);
    this.byNodeType = new Map([...byNodeType].map(([type, values]) => [type, Object.freeze(values)]));
    const mapName = options.mapName ?? defaultMapName;
    if (!SAFE_MAP_NAME.test(mapName)) {
      throw new TypeError('Derived map name is invalid; provide mapName.');
    }
    this.map = options.map ?? document.getMap(mapName);
  }

  initialize(document: Node): void {
    this.synchronizeEntries(this.entries(document), true);
  }

  /** Cheap presence check only. project() still validates every identity and value. */
  needsInitialization(node: Node): boolean {
    const definitions = this.byNodeType.get(node.type.name);
    if (definitions) {
      const id = node.attrs[this.identityAttribute];
      if (typeof id !== 'string' || definitions.some(field =>
        this.map.get(structuredKey(node.type.name, id, field.attribute)) === undefined)) return true;
    }
    for (const child of node.content) if (this.needsInitialization(child)) return true;
    return false;
  }

  validate(document: Node): void {
    this.entries(document);
  }

  synchronize(document: Node): void {
    this.synchronizeEntries(this.entries(document), false);
  }

  prepareUpdate(before: Node, after: Node): () => void {
    const previous = this.entries(before);
    this.readEntries(previous);
    const next = this.entries(after);
    // A mixed-version peer may share the map while owning fewer fields. Only
    // remove entries this editor owned before its document edit.
    return () => this.synchronizeEntries(next, false, previous);
  }

  overlay(document: Node, requireComplete = false): NodeJSON {
    return this.project(document, requireComplete).toJSON();
  }

  project(document: Node, requireComplete = false): Node {
    const changes = new Map<Node, Attributes>();
    this.readEntries(this.entries(document, true), (entry, value) => {
      const { node, definition: { attribute } } = entry;
      if (equalValue(node.attrs[attribute], value)) return;
      const attrs = changes.get(node) ?? { ...node.attrs };
      attrs[attribute] = value;
      // Restore missing optional fields in schema order, before extra
      // metadata such as nodeId, just as the retained projection does.
      changes.set(node, Object.hasOwn(node.attrs, attribute) ? attrs : computeAttrs(node.type.spec.attrs, attrs));
    }, requireComplete);
    if (!changes.size) return document;
    // Entry validation rejects repeated structured identities. Copy each
    // affected ancestor once and retain block identity for remote mappings.
    const visit = (node: Node): Node => {
      let content: Node[] | undefined;
      node.content.forEach((child, index) => {
        const next = visit(child);
        if (next !== child) (content ??= [...node.content])[index] = next;
      });
      const updated = content ? node.copy(content) : node, attrs = changes.get(node);
      return attrs ? updated.withAttrs(attrs) : updated;
    };
    const result = visit(document);
    document.type.schema.validate(result);
    return result;
  }

  private readEntries(entries: readonly StructuredEntry[],
    apply?: (entry: StructuredEntry, value: StructuredAttributeValue) => void, requireComplete = false): void {
    const size = this.map.size;
    if (size > MAXIMUM_SHARED_ENTRIES) {
      throw new Error(ENTRY_LIMIT);
    }
    if (requireComplete && size > entries.length) {
      const expected = new Set(entries.map(entry => entry.key));
      const liveIds = new Set(entries.map(entry => entry.node.attrs[this.identityAttribute]));
      for (const key of this.map.keys()) {
        if (expected.has(key)) continue;
        // A client with fewer definitions can delete a node without owning
        // every field. Keep its inactive entries in storage for recovery.
        const saved = /^v1:\["([\w.:-]{1,128})","([A-Za-z0-9][\w.:-]{0,159})","([\w.:-]{1,128})"\]$/u.exec(key);
        if (!saved || liveIds.has(saved[2]) || !this.byNodeType.get(saved[1])?.some(field => field.attribute === saved[3])) {
          throw new Error(INCOMPLETE_MAP);
        }
      }
    }
    for (const entry of entries) {
      const shared = this.map.get(entry.key);
      if (shared === undefined) {
        if (requireComplete) throw new Error(INCOMPLETE_MAP);
        continue;
      }
      const decoded = readStored(shared, entry.definition);
      const report = validateStructuredAttributeValue(entry.definition, decoded, {
        node: entry.node,
        path: [],
        action: 'synchronize',
      });
      if (!report.valid || report.value === undefined) {
        throw new Error(`Invalid ${ATTRIBUTE} ${entry.definition.nodeType}.${entry.definition.attribute}: ${report.issues.join(' ')}`);
      }
      apply?.(entry, report.value);
    }
  }

  private entries(document: Node, projecting = false): readonly StructuredEntry[] {
    const result: StructuredEntry[] = [];
    const ids = new Map<string, readonly number[]>();
    const path: number[] = [];
    const visit = (node: Node): void => {
      const definitions = this.byNodeType.get(node.type.name);
      if (definitions?.length) {
        const id = node.attrs[this.identityAttribute];
        if (typeof id !== 'string' || !STABLE_NODE_ID_PATTERN.test(id)) {
          throw new Error(`Node ${node.type.name} at ${path.join('.') || '(root)'} needs valid ${this.identityAttribute} for collaboration.`);
        }
        const duplicate = ids.get(id);
        if (duplicate) {
          throw new Error(`Duplicate collaboration node ID ${id} at ${duplicate.join('.')} and ${path.join('.')}.`);
        }
        ids.set(id, [...path]);
        definitions.forEach((definition) => {
          const key = structuredKey(node.type.name, id, definition.attribute);
          // Undo can remove the redundant flat attribute when its previous
          // writer lost a concurrent update. Recover only from an existing
          // grouped value on read. Local writes must still supply valid data.
          let value = node.attrs[definition.attribute];
          if (projecting && value === undefined && definition.atomicGroups && this.map.has(key))
            value = readStored(this.map.get(key), definition);
          const report = validateStructuredAttributeValue(definition, value, {
            node,
            path: [],
            action: 'synchronize',
          });
          if (!report.valid || report.value === undefined) {
            throw new Error(`Invalid structured attribute ${definition.nodeType}.${definition.attribute}: ${report.issues.join(' ')}`);
          }
          result.push(Object.freeze({
            key,
            definition,
            node,
            value: report.value,
          }));
        });
      }
      node.content.forEach((child, index) => {
        path.push(index);
        visit(child);
        path.pop();
      });
    };
    visit(document);
    return Object.freeze(result);
  }

  private synchronizeEntries(entries: readonly StructuredEntry[], onlyMissing: boolean, previous?: readonly StructuredEntry[]): void {
    if (this.map.size > MAXIMUM_SHARED_ENTRIES) {
      throw new Error(ENTRY_LIMIT);
    }
    if (previous) {
      const expected = new Set(entries.map((entry) => entry.key));
      for (const { key } of previous) if (!expected.has(key)) this.map.delete(key);
    }
    entries.forEach((entry) => {
      const current = this.map.get(entry.key);
      if (current === undefined) {
        this.map.set(entry.key, sharedValue(storageValue(entry)));
        return;
      }
      if (onlyMissing) {
        readStored(current, entry.definition);
        return;
      }
      if (!synchronizeRoot(current, storageValue(entry), entry.definition.limits)) {
        this.map.set(entry.key, sharedValue(storageValue(entry)));
      }
    });
  }
}
