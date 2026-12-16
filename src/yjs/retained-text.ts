import * as Y from 'yjs';
import { reservedRetainedKey, validRetainedId as validId } from './retained-identity';
import { retainedMapExceeds } from './retained-map-capacity';

const VERSION = 'fountain-retained-text/3';
const MARKER = '$fountain:partition';
const PROVENANCE = '$f';
export const LEAF = 'fountain_leaf', ORDER = 'fountain_marks';
const plainPrefix = `{"${LEAF}":"`, plainSuffix = `","${ORDER}":"[]"}`;
const SAFE_ATTRIBUTE = /^[A-Za-z_][\w.:-]{0,2047}$/;
const MAX_TEXT = 10_000_000;
const MAX_PARTITIONS = 100_000;
const MAX_ATTRIBUTES = 1_000;
const MAX_ATTRIBUTE_LENGTH = 1_000_000;
const MAX_PROVENANCE = 2_000_000;

export function checkRetainedFormatCapacity(count: number): void {
  if (count > MAX_ATTRIBUTES) throw new RangeError('Too many retained text attributes. Compact the room or reduce the formatting transaction before retrying.');
}

/** A native undo can delete only redundant provenance resets after another
 * author deletes the associated text. Check the surviving wire attributes. */
export function removesOnlyDuplicateProvenance(transaction: Y.Transaction): boolean {
  const [change] = transaction.changed;
  if (transaction.changed.size !== 1 || !change || !(change[0] instanceof Y.Text)
    || change[1].size !== 1 || !change[1].has(null)) return false;
  for (const [client, clock] of transaction.afterState) {
    if (clock !== (transaction.beforeState.get(client) ?? 0)) return false;
  }
  let deleted = 0;
  for (const ranges of transaction.deleteSet.clients.values()) {
    for (const range of ranges) deleted += range.len;
  }
  if (!deleted || deleted > 32) return false;

  let duplicate = true;
  Y.iterateDeletedStructs(transaction, transaction.deleteSet, item => {
    if (!duplicate) return;
    if (!(item instanceof Y.Item) || item.parent !== change[0]
      || !(item.content instanceof Y.ContentFormat) || item.content.key !== PROVENANCE
      || !Array.isArray(item.content.value) || item.content.value.length !== 3) {
      duplicate = false;
      return;
    }
    const provenance = item.content.value;
    // Deleted markers in the same transaction cannot prove equivalence.
    let previous = item.left;
    for (let hops = 0; previous && hops < 64; hops++, previous = previous.left) {
      const format = previous.content;
      if (previous.deleted || !(format instanceof Y.ContentFormat) || format.key !== PROVENANCE) continue;
      const value: unknown = format.value;
      duplicate = Array.isArray(value) && value.length === 3
        && value.every((part, index) => Number.isSafeInteger(part) && part === provenance[index]);
      return;
    }
    duplicate = false;
  });
  return duplicate;
}

export interface RetainedTextRun {
  readonly text: string;
  /** Opaque serialized mark/attribute values; decoding belongs to the schema adapter. */
  readonly attributes?: Readonly<Record<string, string>>;
}

export interface RetainedTextPartition {
  readonly id: string;
  readonly streamId: string;
  /** Y.Text positions, including private boundary embeds. Never model offsets. */
  readonly from: number;
  readonly to: number;
  readonly runs: readonly RetainedTextRun[];
}
export interface RetainedTextSeed {
  readonly stream: string;
  readonly id: string;
  readonly runs: readonly RetainedTextRun[];
}

const orderedStyle = (value: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
// Reserve the original envelope with the largest possible client and clock.
// Sorting string fields changes their order but never their encoded length.
const envelopeLength = JSON.stringify({ id: '9007199254740991:9007199254740991', attributes: {} }).length - 2;
function checkedEncoding(format: Readonly<Record<string, string>>): string {
  const encoded = JSON.stringify(format);
  if (encoded.length + envelopeLength > MAX_PROVENANCE) throw new RangeError('Retained format provenance is too large.');
  return encoded;
}
const styleEncoding = (value: unknown) => checkedEncoding(orderedStyle(attributes(value) as Record<string, string>));

interface StreamRead {
  readonly text: Y.Text;
  readonly entries: readonly RetainedTextPartition[];
  readonly byId?: ReadonlyMap<string, RetainedTextPartition>;
}
interface TextRead {
  readonly partitions: Map<string, RetainedTextPartition>;
  readonly streams: ReadonlyMap<string, StreamRead>;
}

interface DecodedFormatCache {
  previous?: { client: number; style: number; raw: Record<string, unknown>; value: Readonly<Record<string, string>> };
}

function partitionId(marker: unknown, checkedOwner?: string): string {
  if (!marker || typeof marker !== 'object' || Array.isArray(marker) || Object.keys(marker).length !== 1) throw new Error('Unknown retained text embed.');
  const id = (marker as Record<string, unknown>)[MARKER];
  if (checkedOwner !== undefined && id === checkedOwner) return checkedOwner;
  if (!validId(id)) throw new Error('Unknown retained text embed.');
  return id;
}

function styleReference(value: unknown): asserts value is readonly [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) throw new Error('Invalid retained format provenance.');
  // The client ID and both clocks are required. Array.some skips missing slots.
  for (let index = 0; index < 3; index++) {
    const entry = value[index];
    if (!Number.isSafeInteger(entry) || entry < 0) throw new Error('Invalid retained format provenance.');
  }
}

function attributes(value: unknown, remove = false): Record<string, string | null> {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new TypeError('Invalid retained text attributes.');
  const entries = Object.entries(value);
  if (entries.length > MAX_ATTRIBUTES) throw new RangeError('Too many retained text attributes.');
  for (const [key, entry] of entries) {
    if (!SAFE_ATTRIBUTE.test(key) || reservedRetainedKey(key) || !(typeof entry === 'string' && entry.length <= MAX_ATTRIBUTE_LENGTH || remove && entry === null)) {
      throw new TypeError('Invalid retained text attribute.');
    }
  }
  return Object.fromEntries(entries);
}
export function validateRetainedTextFormat(value: unknown): Record<string, string> {
  const format = attributes(value) as Record<string, string>;
  checkedEncoding(format);
  return format;
}

// Keep removals as explicit shared values. Absence alone cannot distinguish a
// concurrent deletion of a formatting item from an intentional mark removal.
function encodeAttributes(value: Readonly<Record<string, string | null>>): Record<string, string | false> {
  // Logical values are always strings. A boolean is an unambiguous removal
  // value, with no second JSON encoding of potentially large source strings.
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, entry === null ? false : entry]));
}

function decodeFields(raw: Record<string, unknown>): Record<string, string | null> {
  return attributes(Object.fromEntries(Object.entries(raw).filter(([key]) => key !== PROVENANCE).map(([key, entry]) => {
    if (entry !== false && (typeof entry !== 'string' || entry.length > MAX_ATTRIBUTE_LENGTH)) throw new Error('Invalid retained format encoding.');
    return [key, entry === false ? null : entry];
  })), true);
}

function decodeAttributes(value: unknown, lookup: (client: number, clock: number) => Readonly<Record<string, string>>, cache?: DecodedFormatCache): Readonly<Record<string, string>> {
  if (value === undefined) throw new Error('Missing retained format provenance.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid retained text attributes.');
  const raw = value as Record<string, unknown>, provenance = raw[PROVENANCE];
  if (!Object.hasOwn(raw, PROVENANCE)) throw new Error('Missing retained format provenance.');
  styleReference(provenance);
  const previous = cache?.previous, keys = Object.keys(raw);
  if (previous && previous.client === provenance[0] && previous.style === provenance[2] && keys.length === Object.keys(previous.raw).length
    && keys.every(key => key === PROVENANCE || Object.hasOwn(previous.raw, key) && raw[key] === previous.raw[key])) return previous.value;
  const original = lookup(provenance[0], provenance[2]);
  if (keys.length === 1 && keys[0] === PROVENANCE) return original;
  const current = decodeFields(raw);
  const result = { ...original };
  for (const [key, entry] of Object.entries(current)) { if (entry === null) delete result[key]; else result[key] = entry; }
  const decoded = orderedStyle(result);
  if (cache) cache.previous = { client: provenance[0], style: provenance[2], raw, value: decoded };
  return decoded;
}

/** Internal retained storage used by the public collaboration adapter.
 * Character sequences live outside the document tree. Private boundary embeds
 * partition them without copying characters or exposing embeds as document text. */
export class RetainedTextStore {
  readonly metadata: Y.Map<unknown>;
  readonly scope: readonly Y.Map<unknown>[];
  readonly observed: readonly Y.Map<unknown>[];
  private readonly texts: Y.Map<unknown>;
  private readonly owners: Y.Map<unknown>;
  private readonly styles: Y.Map<unknown>;
  private localStyles = new Map<string, number>();
  private readonly singleMarks: { suffix: string; name: string; order: string; payload: string }[] = [];
  private decodedStyles = new Map<string, { encoded: string; value: Readonly<Record<string, string>> }>();
  private destroyed = false;

  constructor(readonly document: Y.Doc, name: string, private readonly origin?: unknown) {
    if (!(document instanceof Y.Doc) || !validId(name)) throw new TypeError('Invalid retained text namespace.');
    // Named shared containers merge even when two peers initialize offline.
    // Assigning fresh nested maps to the same metadata keys would choose one
    // map through LWW conflict resolution and detach the other peer's content.
    this.metadata = document.getMap(`${name}:metadata`);
    if (this.metadata.size === 0) document.transact(() => this.metadata.set('version', VERSION), origin);
    if (this.metadata.get('version') !== VERSION) throw new Error('Unsupported retained text representation.');
    this.texts = document.getMap(`${name}:texts`); this.owners = document.getMap(`${name}:owners`);
    this.styles = document.getMap(`${name}:styles`);
    // Immutable style definitions are metadata. Undoing the insertion that
    // first introduced a style must not strand another insertion's reference.
    this.scope = Object.freeze([this.texts, this.owners]);
    this.observed = Object.freeze([...this.scope, this.metadata, this.styles]);
  }

  private clock(): number { return Y.getState(this.document.store, this.document.clientID); }

  private provenance(encoded: string, seedStyles?: Set<string>): readonly number[] {
    const client = this.document.clientID, key = `${client}:${encoded}`;
    let style = this.localStyles.get(key);
    if (style === undefined) {
      if (seedStyles) {
        if (!seedStyles.delete(encoded)) throw new Error('Retained seed style was not reserved.');
      } else if (retainedMapExceeds(this.styles, MAX_PARTITIONS - 1)) throw new RangeError('Retained style definitions need compaction.');
      style = this.clock(); this.styles.set(`${client}:${style}`, encoded); this.localStyles.set(key, style);
    } else if (this.styles.get(`${client}:${style}`) !== encoded) throw new Error('Retained style definition was changed.');
    return [client, this.clock(), style];
  }

  private readonly style = (client: number, clock: number): Readonly<Record<string, string>> => {
    const key = `${client}:${clock}`, encoded = this.styles.get(key);
    if (typeof encoded !== 'string' || encoded.length > MAX_PROVENANCE) throw new Error('Missing retained format provenance definition.');
    // A plain seed has a distinct leaf per paragraph. Rebuild its two
    // fields directly instead of retaining a second map entry per leaf.
    if (encoded.startsWith(plainPrefix)) {
      if (encoded.endsWith(plainSuffix)) {
        const leaf = encoded.slice(plainPrefix.length, -plainSuffix.length);
        if (validId(leaf)) return Object.freeze({ [LEAF]: leaf, [ORDER]: '[]' });
      }
      // Reuse only the exact canonical suffix of a validated mark.
      // Every paragraph still gets its own wire identity and frozen fields.
      for (const mark of this.singleMarks) if (encoded.endsWith(mark.suffix)) {
        const leaf = encoded.slice(plainPrefix.length, -mark.suffix.length);
        if (validId(leaf)) return Object.freeze({ [LEAF]: leaf, [ORDER]: mark.order, [mark.name]: mark.payload });
      }
    }
    const cached = this.decodedStyles.get(key);
    if (cached?.encoded === encoded) return cached.value;
    const result = Object.freeze(orderedStyle(validateRetainedTextFormat(JSON.parse(encoded))));
    const keys = Object.keys(result), name = keys[2], order = result[ORDER];
    if (keys.length === 3 && keys[0] === LEAF && keys[1] === ORDER && validId(result[LEAF])
      && name.startsWith('m_') && result[name].length <= 4096 && order === '["' + name + '"]') {
      // Attribute keys have already passed SAFE_ATTRIBUTE. Build the expected
      // suffix from validated strings so escaped input cannot alter its shape.
      const payload = result[name];
      const suffix = `","${ORDER}":${JSON.stringify(order)},"${name}":${JSON.stringify(payload)}}`;
      // Keep the per-clock cache for changing destinations. A document
      // full of distinct links should not reparse all of them on every read.
      // Bold and italic runs often alternate. Bound reuse to two validated
      // suffixes without retaining every distinct leaf in the style cache.
      const changed = this.singleMarks.length && this.singleMarks[0].suffix !== suffix;
      this.singleMarks.unshift({ suffix, name, order, payload });
      if (this.singleMarks.length > 2) this.singleMarks.pop();
      if (!changed || payload === '{}') return result;
    }
    this.decodedStyles.set(key, { encoded, value: result }); return result;
  };

  private assertLive(): void {
    if (this.destroyed) throw new Error('Retained text store is destroyed.');
    if (this.metadata.get('version') !== VERSION) throw new Error('Unsupported retained text representation.');
    if (retainedMapExceeds(this.owners, MAX_PARTITIONS) || retainedMapExceeds(this.texts, MAX_PARTITIONS)) throw new RangeError('Retained text pool is too large.');
    if (retainedMapExceeds(this.styles, MAX_PARTITIONS)) throw new RangeError('Too many retained style definitions.');
  }

  // A parent key is only a hint. A different pool or a replaced stream
  // can have the same key, so confirm the current map value by identity.
  private streamId(type: unknown): string | undefined {
    if (!(type instanceof Y.Text) || type.parent !== this.texts) return;
    const id = type._item?.parentSub;
    if (validId(id) && this.texts.get(id) === type) return id;
  }

  private readValidatedStream(id: string): Y.Text {
    const text = this.texts.get(id);
    if (!(text instanceof Y.Text)) throw new Error('Unknown retained text stream.');
    if (text.length > MAX_TEXT + MAX_PARTITIONS) throw new RangeError('Retained text stream is too large.');
    return text;
  }

  partitions(streamId: string): readonly RetainedTextPartition[] {
    this.assertLive();
    if (!validId(streamId)) throw new Error('Unknown retained text stream.');
    return this.scan(streamId);
  }

  private singleRun(streamId: string, text: Y.Text, checkedOwner?: string): RetainedTextPartition | undefined {
    const boundary = text._start, style = boundary?.right, run = style?.right, reset = run?.right;
    if (!boundary || boundary.deleted || !(boundary.content instanceof Y.ContentEmbed)
      || !style || style.deleted || !(style.content instanceof Y.ContentFormat) || style.content.key !== PROVENANCE
      || !run || run.deleted || !(run.content instanceof Y.ContentString) || !run.content.str.length
      || !reset || reset.deleted || !(reset.content instanceof Y.ContentFormat) || reset.content.key !== PROVENANCE
      || reset.content.value !== null || reset.right || text.length !== run.content.str.length + 1) return;
    // This complete shape has one unformatted boundary and one string with
    // only a style reference. Validate the same owner, style and size as a delta read.
    const id = partitionId(boundary.content.embed, checkedOwner);
    if (id !== checkedOwner && this.owners.get(id) !== streamId) throw new Error('Invalid retained text partition owner.');
    const reference: unknown = style.content.value;
    styleReference(reference);
    const attributes = this.style(reference[0], reference[2]), value = run.content.str;
    if (value.length > MAX_TEXT) throw new RangeError('Retained text stream is too large.');
    const runs = Object.freeze([Object.freeze({ text: value, ...(Object.keys(attributes).length ? { attributes } : {}) })]);
    return Object.freeze({ id, streamId, from: 1, to: text.length, runs });
  }

  private scan(streamId: string): readonly RetainedTextPartition[] {
    const text = this.readValidatedStream(streamId);
    const single = this.singleRun(streamId, text);
    return single ? Object.freeze([single]) : this.scanDelta(streamId, text);
  }

  private scanDelta(streamId: string, text: Y.Text): readonly RetainedTextPartition[] {
    const entries: RetainedTextPartition[] = [], ids = new Set<string>();
    // The insertion nonce changes every keystroke, but its style and explicit
    // field values commonly do not. Reuse only a validated exact wire match.
    const formats: DecodedFormatCache = {};
    let current: { id: string; streamId: string; from: number; to: number; runs: RetainedTextRun[] } | undefined;
    let position = 0, characters = 0;
    for (const operation of text.toDelta()) {
      if (typeof operation.insert === 'string') {
        if (!current) throw new Error('Retained characters need a partition boundary.');
        const format = decodeAttributes(operation.attributes, this.style, formats);
        const previous = current.runs.at(-1), keys = Object.keys(format);
        const merge = previous && Object.keys(previous.attributes ?? {}).length === keys.length
          && keys.every(key => previous.attributes?.[key] === format[key]);
        current.runs[current.runs.length - (merge ? 1 : 0)] = Object.freeze({
          text: merge ? previous.text + operation.insert : operation.insert,
          ...(keys.length ? { attributes: Object.freeze(format) } : {}),
        });
        position += operation.insert.length; characters += operation.insert.length;
      } else {
        const id = partitionId(operation.insert);
        // A peer can format across a boundary it has not seen yet. Validate its
        // wire fields, but keep the private embed out of visible text/styles.
        if (operation.attributes) {
          if (Object.hasOwn(operation.attributes, PROVENANCE)) decodeAttributes(operation.attributes, this.style);
          else decodeFields(operation.attributes);
        }
        if (ids.has(id) || this.owners.get(id) !== streamId) throw new Error('Invalid retained text partition owner.');
        ids.add(id);
        if (current) { current.to = position; Object.freeze(current.runs); Object.freeze(current); }
        current = { id, streamId, from: position + 1, to: position + 1, runs: [] };
        entries.push(current); position++;
      }
      if (characters > MAX_TEXT || entries.length > MAX_PARTITIONS) throw new RangeError('Retained text stream is too large.');
    }
    if (current) { current.to = position; Object.freeze(current.runs); Object.freeze(current); }
    return Object.freeze(entries);
  }

  private freshId(id: string): void {
    this.assertLive();
    if (!validId(id) || this.owners.has(id)) throw new Error('Invalid or duplicate retained text partition ID.');
    if (retainedMapExceeds(this.owners, MAX_PARTITIONS - 1)) throw new RangeError('Too many retained text partitions.');
  }

  private prepareRuns(runs: readonly RetainedTextRun[]) {
    if (!Array.isArray(runs) || Object.keys(runs).length !== runs.length || Object.getOwnPropertySymbols(runs).length) throw new TypeError('Invalid retained text runs.');
    let length = 0;
    return Array.from(runs, run => {
      const text = run.text, encoded = styleEncoding(run.attributes);
      if (typeof text !== 'string' || (length += text.length) > MAX_TEXT) throw new RangeError('Invalid retained text length.');
      return { text, encoded };
    });
  }

  private initialize(stream: string, id: string, runs: ReturnType<RetainedTextStore['prepareRuns']>, styles?: Set<string>): void {
    const text = new Y.Text();
    this.texts.set(stream, text); this.owners.set(id, stream);
    text.insertEmbed(0, { [MARKER]: id }, {});
    for (const run of runs) if (run.text) {
      // Every run in a fresh stream starts with its own immutable style.
      // Explicit formatting fields are reserved for subsequent overrides.
      text.insert(text.length, run.text, { [PROVENANCE]: this.provenance(run.encoded, styles) });
    }
  }

  /** Fresh-pool initialization with capacity reserved before any shared write. */
  seed(entries: readonly RetainedTextSeed[]): void {
    const empty = () => {
      this.assertLive();
      if (this.texts.size || this.owners.size || this.styles.size || this.localStyles.size || this.decodedStyles.size) throw new Error('Retained text seed requires fresh pools.');
    };
    empty();
    if (!Array.isArray(entries) || entries.length > MAX_PARTITIONS || Object.keys(entries).length !== entries.length || Object.getOwnPropertySymbols(entries).length) throw new RangeError('Invalid retained text seed.');
    const streams = new Set<string>(), partitions = new Set<string>(), styles = new Set<string>();
    const prepared = Array.from(entries, entry => {
      const stream = entry.stream, id = entry.id;
      if (!validId(stream) || !validId(id) || streams.has(stream) || partitions.has(id)) throw new Error('Invalid or duplicate retained seed identity.');
      streams.add(stream); partitions.add(id);
      const runs = this.prepareRuns(entry.runs);
      for (const run of runs) if (run.text) styles.add(run.encoded);
      if (styles.size > MAX_PARTITIONS) throw new RangeError('Too many retained seed style definitions.');
      return { stream, id, runs };
    });
    // Getters may write into the pools during preflight. Preserve those writes.
    empty();
    this.document.transact(() => {
      for (const entry of prepared) this.initialize(entry.stream, entry.id, entry.runs, styles);
    }, this.origin);
  }

  create(streamId: string, id: string, runs: readonly RetainedTextRun[]): void {
    this.freshId(id);
    if (!validId(streamId) || this.texts.has(streamId)) throw new Error('Invalid or duplicate retained text stream ID.');
    const safeRuns = this.prepareRuns(runs);
    this.document.transact(() => this.initialize(streamId, id, safeRuns), this.origin);
  }

  project(id: string): RetainedTextPartition {
    return this.projectMany([id]).get(id)!;
  }

  /** Internal proof for one native edit in an otherwise untouched transaction.
   * New format definitions may be added, but old definitions, ownership and
   * other streams must not change. The complete edited stream is read again. */
  prepareNativeProjection(id: string, transaction: Y.Transaction): {
    partition: RetainedTextPartition;
    unchangedOutside: () => boolean;
    partitions: () => readonly RetainedTextPartition[] | undefined;
  } {
    if (transaction.doc !== this.document || transaction.changed.size) throw new Error('Native projection needs a clean owning transaction.');
    const frame = this.readFrame([id]), partition = frame.partitions.get(id)!, stream = frame.streams.get(partition.streamId)!;
    const nextStyle = `${this.document.clientID}:${this.clock()}`, unusedStyle = !this.styles.has(nextStyle);
    const unchangedOutside = (): boolean => [...transaction.changed].every(([type, keys]) =>
      Object.is(type, stream.text) && keys.size === 1 && keys.has(null)
      || Object.is(type, this.styles) && unusedStyle && keys.size === 1 && keys.has(nextStyle));
    return { partition, unchangedOutside, partitions: () => {
      if (!unchangedOutside()) return;
      const current = this.partitions(partition.streamId);
      if (current.length !== stream.entries.length || current.some((entry, index) => entry.id !== stream.entries[index]!.id)) return;
      return current;
    } };
  }

  refreshRemotePartitions(transaction: Y.Transaction, previous: ReadonlyMap<string, RetainedTextPartition>,
    visible: ReadonlyMap<string, number>): RetainedTextPartition[] | undefined {
    const streams: string[] = [];
    for (const [type, keys] of transaction.changed) {
      // The first edit by a peer can define a style along with the text.
      // New definitions cannot change the meaning of an existing run.
      if (Object.is(type, this.styles) && this.onlyAddsEntries(type, keys, transaction)) continue;
      const id = this.streamId(type);
      if (!id || keys.size !== 1 || !keys.has(null)) return;
      streams.push(id);
    }
    if (!streams.length) return;
    // Capacity can require a full live count on tombstone-heavy maps.
    // Check it once outside the per-stream fallback, just as in projectMany.
    this.assertLive();
    const refreshed: RetainedTextPartition[] = [];
    for (const id of streams) {
      // Without a count, exactly one previous ID must match this stream.
      // A hidden stream matches none, so it still forces a full read.
      let remaining = visible.get(id) ?? 1;
      // A damaged stream could be hidden. Let the authoritative projection
      // decide which streams must be valid before publishing any changes.
      let entries;
      try { entries = this.scan(id); } catch { return; }
      for (const entry of entries) {
        const old = previous.get(entry.id);
        if (!old) continue;
        if (old.streamId !== id) return;
        refreshed.push(entry);
        remaining--;
      }
      // Each validated marker is unique. All previously visible IDs must
      // still be present in this physical stream.
      if (remaining) return;
    }
    return refreshed;
  }

  /** Insert clocks alone miss deletions. Compare both public transaction facts. */
  writeVersion(transaction: Y.Transaction): string {
    let deleted = 0;
    for (const ranges of transaction.deleteSet.clients.values()) for (const range of ranges) deleted += range.len;
    // This stamp is compared only within one document. The live clocks catch
    // nested writes that are not yet reflected in the transaction's afterState.
    const store = this.document.store;
    let clocks = '';
    for (const client of store.clients.keys()) clocks += `${client}:${Y.getState(store, client)},`;
    return `${clocks}/${deleted}`;
  }

  /** One synchronous read, not a cache that can outlive pending Yjs edits. */
  projectMany(ids: readonly string[]): Map<string, RetainedTextPartition> {
    return this.readFrame(ids, true).partitions;
  }

  private onlyAddsEntries(type: Pick<Y.Map<unknown>, '_map'>, keys: ReadonlySet<string | null>, transaction: Y.Transaction): boolean {
    // A newly allocated map entry has no previous Yjs item for that key.
    for (const key of keys) {
      const item = key === null ? undefined : type._map.get(key);
      if (!item || item.deleted || item.left || item.id.clock < (transaction.beforeState.get(item.id.client) ?? 0)) return false;
    }
    return true;
  }

  /** Reuse validated partitions from the immediately preceding remote frame. */
  projectAfterRemoteStructure(ids: readonly string[], transaction: Y.Transaction,
    previous: ReadonlyMap<string, RetainedTextPartition>): Map<string, RetainedTextPartition> {
    const changedStreams = new Set<string>();
    for (const [changed, keys] of transaction.changed) {
      const type: unknown = changed;
      if (type === this.metadata) return this.projectMany(ids);
      if (type === this.texts || type === this.owners || type === this.styles) {
        if (!this.onlyAddsEntries(changed, keys, transaction)) return this.projectMany(ids);
      } else if (type instanceof Y.Text) {
        const stream = this.streamId(type);
        if (!stream) return this.projectMany(ids);
        changedStreams.add(stream);
      }
    }
    return this.readFrame(ids, true, { previous, changedStreams }).partitions;
  }

  private readFrame(ids: readonly string[], projectOnly = false, reuse?: { previous: ReadonlyMap<string, RetainedTextPartition>; changedStreams: ReadonlySet<string> }): TextRead {
    this.assertLive();
    if (ids.length > MAX_PARTITIONS) throw new RangeError('Too many retained text partitions.');
    const streams = new Map<string, StreamRead>(), result = new Map<string, RetainedTextPartition>();
    for (const id of ids) {
      if (result.has(id)) continue;
      const streamId = this.owners.get(id);
      if (!validId(id) || !validId(streamId)) throw new Error('Unknown retained text partition.');
      const previous = reuse?.previous.get(id);
      if (previous?.streamId === streamId && !reuse!.changedStreams.has(streamId)) {
        result.set(id, previous);
        continue;
      }
      let stream = streams.get(streamId);
      if (!stream) {
        const text = this.readValidatedStream(streamId), single = this.singleRun(streamId, text, id);
        // A verified single run has no other partitions to look up. Only
        // editing needs its physical stream and boundary array after this read.
        if (projectOnly && single?.id === id) {
          result.set(id, single);
          continue;
        }
        const entries = single ? Object.freeze([single]) : this.scanDelta(streamId, text);
        stream = { text, entries, byId: entries.length > 1 ? new Map(entries.map(entry => [entry.id, entry])) : undefined };
        streams.set(streamId, stream);
      }
      const entry = stream.byId ? stream.byId.get(id) : stream.entries[0];
      if (entry?.id !== id) throw new Error('Retained text partition boundary is missing.');
      result.set(id, entry);
    }
    return { partitions: result, streams };
  }

  has(id: string): boolean { this.assertLive(); return validId(id) && this.owners.has(id); }

  /** Reserve a whole model transaction before its first shared mutation. */
  checkCapacity(partitions: number, streams: number, unknownStyles: number, formats: readonly Readonly<Record<string, string>>[],
    formatKeys: ReadonlyMap<string, ReadonlySet<string>>, growth: ReadonlyMap<string, number>): void {
    this.assertLive();
    if (partitions && retainedMapExceeds(this.owners, MAX_PARTITIONS - partitions) || streams && retainedMapExceeds(this.texts, MAX_PARTITIONS - streams)) {
      throw new RangeError('Retained text pools need compaction before this transaction.');
    }
    const fresh = new Set<string>();
    for (const value of formats) {
      const encoded = styleEncoding(value), key = `${this.document.clientID}:${encoded}`;
      const cached = this.localStyles.get(key);
      if (cached === undefined) fresh.add(key);
      else if (this.styles.get(`${this.document.clientID}:${cached}`) !== encoded) throw new Error('Retained style definition was changed.');
    }
    if ((unknownStyles || fresh.size) && retainedMapExceeds(this.styles, MAX_PARTITIONS - unknownStyles - fresh.size)) throw new RangeError('Retained style definitions need compaction before this transaction.');
    const byStream = new Map<string, { keys: Set<string>; growth: number }>();
    for (const id of new Set([...formatKeys.keys(), ...growth.keys()])) {
      const stream = this.owners.get(id);
      if (!validId(stream)) throw new Error('Unknown retained text partition.');
      const entry = byStream.get(stream) ?? { keys: new Set<string>(), growth: 0 };
      for (const key of formatKeys.get(id) ?? []) entry.keys.add(key);
      entry.growth += growth.get(id) ?? 0; byStream.set(stream, entry);
    }
    for (const [id, reservation] of byStream) {
      let characters = 0;
      for (const operation of this.readValidatedStream(id).toDelta()) {
        if (typeof operation.insert === 'string') characters += operation.insert.length;
        if (!reservation.keys.size || typeof operation.insert !== 'string') continue;
        const raw = operation.attributes ?? {}, keys = new Set(Object.keys(raw).filter(key => key !== PROVENANCE));
        for (const key of Object.keys(decodeAttributes(raw, this.style))) keys.add(key);
        for (const key of reservation.keys) keys.add(key);
        checkRetainedFormatCapacity(keys.size);
      }
      if (characters + reservation.growth > MAX_TEXT) throw new RangeError('Retained text stream needs compaction before this transaction.');
    }
  }

  /** A stream and its initial boundaries outlive undo of their authoring. */
  retainUndoAllocation(item: Y.Item, insertions: Y.Transaction['deleteSet']): boolean {
    if (item.parent === this.texts && item.content instanceof Y.ContentType && item.content.type instanceof Y.Text) return true;
    const created = (stream: unknown): boolean => {
      if (!(stream instanceof Y.Text) || stream.parent !== this.texts) return false;
      const allocation = Y.createRelativePositionFromTypeIndex(stream, 0).type;
      return !!allocation && Y.isDeleted(insertions, allocation);
    };
    if (item.parent === this.owners) {
      const stream = this.texts.get(item.content.getContent()[0]);
      return created(stream);
    }
    return item.content instanceof Y.ContentEmbed && created(item.parent);
  }

  private position(partition: RetainedTextPartition, offset: number): number {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > partition.to - partition.from) throw new RangeError('Invalid retained text offset.');
    return partition.from + offset;
  }

  private point(id: string, offset: number): { partition: RetainedTextPartition; text: Y.Text; position: number; characters: number } {
    const frame = this.readFrame([id]), partition = frame.partitions.get(id)!, stream = frame.streams.get(partition.streamId)!;
    return { partition, text: stream.text, position: this.position(partition, offset), characters: stream.text.length - stream.entries.length };
  }

  private wireFormatAt(text: Y.Text, index: number): Record<string, unknown> {
    let position = 0, previous: Record<string, unknown> = {};
    for (const operation of text.toDelta()) {
      const length = typeof operation.insert === 'string' ? operation.insert.length : 1;
      const current = operation.attributes ?? {};
      if (index < position + length) return { ...current };
      previous = current; position += length;
    }
    return { ...previous };
  }

  split(id: string, newId: string, offset: number): void {
    this.freshId(newId);
    const { partition, text, position } = this.point(id, offset);
    const format = this.wireFormatAt(text, position);
    this.document.transact(() => {
      this.owners.set(newId, partition.streamId);
      // A hidden boundary must not introduce a formatting reset through a
      // visible run. That reset could outlive concurrent replacement markers.
      text.insertEmbed(position, { [MARKER]: newId }, format);
    }, this.origin);
  }

  insert(id: string, offset: number, value: string, format?: Readonly<Record<string, string>>): void {
    this.replace(id, offset, offset, value, format);
  }

  // Anchor between two selected characters when possible. Using either
  // endpoint would tie with peer typing at that edge and sort by writer ID.
  private replacementInset(partition: RetainedTextPartition, from: number, count: number): number {
    if (count < 2) return 0;
    for (const run of partition.runs) {
      if (from < run.text.length) {
        const width = run.text.codePointAt(from)! > 0xffff ? 2 : 1;
        return width < count ? width : 0;
      }
      from -= run.text.length;
    }
    return 0;
  }

  replace(id: string, from: number, to: number, value: string, format?: Readonly<Record<string, string>>): void {
    const safeFormat = attributes(format), { text, position, characters, partition } = this.point(id, from);
    const count = this.position(partition, to) - position;
    if (count < 0) throw new RangeError('Invalid retained text range.');
    if (typeof value !== 'string' || characters - count + value.length > MAX_TEXT) throw new RangeError('Invalid retained text insertion.');
    const encoded = checkedEncoding(orderedStyle(safeFormat as Record<string, string>));
    this.document.transact(() => {
      const inset = value ? this.replacementInset(partition, from, count) : 0;
      if (value) text.insert(position + inset, value, { ...encodeAttributes(safeFormat), [PROVENANCE]: this.provenance(encoded) });
      if (count) text.delete(position + inset + value.length, count - inset);
      if (inset) text.delete(position, inset);
    }, this.origin);
  }

  replaceRuns(id: string, from: number, to: number, runs: readonly RetainedTextRun[]): void {
    const prepared = this.prepareRuns(runs);
    const { text, position, characters, partition } = this.point(id, from);
    const count = this.position(partition, to) - position;
    const length = prepared.reduce((sum, run) => sum + run.text.length, 0);
    if (count <= 0 || characters - count + length > MAX_TEXT) throw new RangeError('Invalid retained text replacement.');
    this.document.transact(() => {
      // The immutable style already records marks. Explicit formatting
      // here could extend across a concurrent suffix on deletion.
      const inset = length ? this.replacementInset(partition, from, count) : 0;
      let at = position + inset;
      for (const run of prepared) if (run.text) {
        text.insert(at, run.text, { [PROVENANCE]: this.provenance(run.encoded) });
        at += run.text.length;
      }
      text.delete(at, count - inset);
      if (inset) text.delete(position, inset);
    }, this.origin);
  }

  delete(id: string, from: number, to: number): void {
    const start = this.point(id, from), end = this.position(start.partition, to);
    if (to < from) throw new RangeError('Retained text deletion must be ordered.');
    this.document.transact(() => { start.text.delete(start.position, end - start.position); }, this.origin);
  }

  format(id: string, from: number, to: number, value: Readonly<Record<string, string | null>>): void {
    const safeFormat = attributes(value, true), start = this.point(id, from), end = this.position(start.partition, to);
    if (to < from) throw new RangeError('Retained text formatting must be ordered.');
    this.document.transact(() => {
      // Keep the insertion-owned provenance immutable. Replacing that marker
      // for an observed range can detach unseen splits from their source.
      start.text.format(start.position, end - start.position, encodeAttributes(safeFormat));
    }, this.origin);
  }

  /** Merge adjacent partitions in one stream without deleting any characters. */
  join(leftId: string, rightId: string): void {
    const frame = this.readFrame([leftId, rightId]), left = frame.partitions.get(leftId)!, right = frame.partitions.get(rightId)!, stream = frame.streams.get(left.streamId)!, entries = stream.entries;
    if (left.streamId !== right.streamId || entries[entries.findIndex(entry => entry.id === leftId) + 1]?.id !== rightId) throw new Error('Only adjacent retained partitions can join.');
    this.document.transact(() => { stream.text.delete(right.from - 1, 1); this.owners.delete(rightId); }, this.origin);
  }

  relative(id: string, offset: number, association: -1 | 1 = 1): unknown {
    if (association !== -1 && association !== 1) throw new RangeError('Invalid retained text association.');
    const { text, position } = this.point(id, offset);
    return Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, position, association));
  }

  resolve(value: unknown): { readonly id: string; readonly offset: number; readonly association: -1 | 1 } | undefined {
    this.assertLive();
    try {
      if (!value || typeof value !== 'object') return undefined;
      const point = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(value), this.document);
      if (!point) return;
      const streamId = this.streamId(point.type);
      if (!streamId) return;
      const entry = this.scan(streamId).find(partition => point.index >= partition.from && point.index <= partition.to);
      if (entry) return { id: entry.id, offset: point.index - entry.from, association: point.assoc < 0 ? -1 : 1 };
    } catch { return undefined; }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.singleMarks.length = 0; this.localStyles.clear(); this.decodedStyles.clear(); this.destroyed = true;
  }
}
