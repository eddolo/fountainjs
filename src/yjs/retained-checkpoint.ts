import * as Y from 'yjs';
import { CheckpointDecoder } from './checkpoint-decoder';
import type { Node, Schema } from '../core/schema';
import { RetainedDocumentStore } from './retained-document';
import { assertRetainedWireData } from './retained-wire';

const FORMAT = 'fountain-retained-checkpoint/1';
const ROOM_FORMAT = 'fountain-retained-document/3';
const ROOM_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,193}$/;
const ROOM_ID = /^r-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const MAX_BYTES = 64 * 1024 * 1024, MAX_ROOTS = 1_000;
type RootKind = 'map' | 'array' | 'text' | 'xml-fragment' | 'xml-text' | 'unresolved';
interface Root { readonly name: string; readonly kind: RootKind }
export interface RetainedCheckpointManifest {
  readonly format: typeof FORMAT;
  readonly room: string;
  readonly roomId: string;
  readonly schemaVersion: string;
  readonly guid: string;
  readonly gc: boolean;
  readonly roots: readonly Root[];
  readonly bytes: number;
  readonly updateSha256: string;
  readonly documentSha256: string;
  readonly checkpointSha256: string;
}
/** Experimental rollback snapshot, not an online compaction or .fjs format. */
export interface RetainedCheckpoint {
  readonly manifest: RetainedCheckpointManifest;
  /** Capture returns an owned copy on every access. */
  readonly update: Uint8Array;
}

function ownedCheckpoint(manifest: RetainedCheckpointManifest, update: Uint8Array): RetainedCheckpoint {
  return Object.freeze({ manifest, get update() { return update.slice(); } });
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return false;
  }
  return true;
};
function stableJSON(value: unknown): string {
  // Share only escaped property names during this checksum. A document
  // repeats the same few keys across thousands of distinct, mutable values.
  const names = new Map<string, string>();
  function encode(item: unknown): string {
    if (Array.isArray(item)) return '[' + item.map(encode).join(',') + ']';
    if (item && typeof item === 'object') {
      let result = '{';
      for (const key of Object.keys(item).sort()) {
        let name = names.get(key);
        if (name === undefined) {
          name = JSON.stringify(key) + ':';
          if (names.size < 128) names.set(key, name);
        }
        if (result.length > 1) result += ',';
        result += name + encode((item as Record<string, unknown>)[key]);
      }
      return result + '}';
    }
    const encoded = JSON.stringify(item);
    if (encoded === undefined) throw new Error('Checkpoint metadata is not portable JSON.');
    return encoded;
  }
  return encode(value);
}
async function digest(bytes: Uint8Array): Promise<string> {
  // Web Crypto takes its own snapshot. Pass the exact byte range rather than
  // allocating another full archive here. Shared storage still needs a copy.
  const input = bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Uint8Array.from(bytes);
  const result = await globalThis.crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
}
function version(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Checkpoint needs an explicit schema version.');
}
function rootKind(type: Y.AbstractType<any>): RootKind {
  if (type.constructor === Y.Map) return 'map';
  if (type.constructor === Y.Array) return 'array';
  if (type.constructor === Y.Text) return 'text';
  if (type.constructor === Y.XmlFragment) return 'xml-fragment';
  if (type.constructor === Y.XmlText) return 'xml-text';
  if (type.constructor === Y.AbstractType) return 'unresolved';
  throw new Error('Checkpoint cannot preserve this custom top-level shared type.');
}
function roots(document: Y.Doc): readonly Root[] {
  if (document.share.size > MAX_ROOTS) throw new Error('Too many checkpoint shared roots.');
  return Object.freeze([...document.share].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, type]) => {
    if (name.length > 1_000) throw new Error('Invalid checkpoint shared root name.');
    return Object.freeze({ name, kind: rootKind(type) });
  }));
}
function assertIdle(document: Y.Doc): void {
  if (document.isDestroyed || document._transaction) throw new Error('Checkpoint requires a live document outside a shared transaction.');
  if (document.getSubdocs().size) throw new Error('Checkpoint does not include subdocument state.');
}
function gate(document: Y.Doc, room: string): string {
  if (!ROOM_NAME.test(room)) throw new Error('Invalid checkpoint room name.');
  const fragment = document.getXmlFragment(room), entry = fragment.get(0);
  if (fragment.length !== 1 || !(entry instanceof Y.XmlElement) || entry.nodeName !== 'fountain-retained-room'
    || entry.length || Object.keys(entry.getAttributes()).length !== 2 || entry.getAttribute('format') !== ROOM_FORMAT) throw new Error('Checkpoint needs a compatible retained room.');
  const id = entry.getAttribute('room');
  if (typeof id !== 'string' || !ROOM_ID.test(id)) throw new Error('Invalid checkpoint room identity.');
  return id;
}
function declare(document: Y.Doc, entries: readonly Root[]): void {
  for (const entry of entries) {
    if (entry.kind === 'map') document.getMap(entry.name);
    else if (entry.kind === 'array') document.getArray(entry.name);
    else if (entry.kind === 'text') document.getText(entry.name);
    else if (entry.kind === 'xml-fragment') document.getXmlFragment(entry.name);
    else if (entry.kind === 'xml-text') document.get(entry.name, Y.XmlText);
    else document.get(entry.name);
  }
}
function projection(document: Y.Doc, room: string, schema: Schema): { node: Node; roots: readonly Root[] } {
  const reader = new RetainedDocumentStore(document, room, schema, () => { throw new Error('Checkpoint reader cannot allocate identities.'); });
  try {
    const declared = roots(document);
    return { node: reader.readProjection('portable'), roots: declared };
  }
  finally { reader.destroy(); }
}
function load(update: Uint8Array, entries: readonly Root[], guid: string): Y.Doc {
  const document = new Y.Doc({ gc: false, guid });
  try {
    declare(document, entries);
    // Yjs can decode nested ContentAny byte arrays as views of its input.
    // A live value must never alias the archive or the validation baseline.
    const bytes = Uint8Array.from(update);
    // applyUpdateV2 accepts a decoder constructor. Checkpoints stay V1.
    if (bytes.length >= 64 * 1024) Y.applyUpdateV2(document, bytes, null, CheckpointDecoder);
    else Y.applyUpdate(document, bytes);
    assertIdle(document);
    return document;
  }
  catch (error) { document.destroy(); throw error; }
}
function assertUnchanged(document: Y.Doc, update: Uint8Array, entries: readonly Root[]): void {
  assertIdle(document);
  assertRetainedWireData(document);
  if (!sameBytes(Y.encodeStateAsUpdate(document), update) || stableJSON(roots(document)) !== stableJSON(entries)) throw new Error('Checkpoint validation changed shared state.');
}

/** Yjs may join adjacent array records during replay. Recreate the source
 * boundaries in isolation and require an exact match, including payloads and
 * deletion ranges, before accepting the replay's compact encoding. */
function preservesWire(source: Y.Doc, replay: Y.Doc, original: Uint8Array): boolean {
  if (!sameBytes(Y.encodeStateVector(source), Y.encodeStateVector(replay))) return false;
  let exact = false;
  replay.transact(transaction => {
    for (const [client, structs] of source.store.clients) {
      const loaded = replay.store.clients.get(client)!;
      for (const { id } of structs) {
        const item = loaded[Y.findIndexSS(loaded, id.clock)];
        if (item.id.clock === id.clock) continue;
        if (!(item instanceof Y.Item) || !(item.content instanceof Y.ContentAny)) return;
        Y.getItemCleanStart(transaction, id);
      }
    }
    exact = sameBytes(Y.encodeStateAsUpdate(replay), original);
  });
  return exact;
}

/** Internal synchronous guard for an already verified/captured checkpoint. */
export function assertRetainedCheckpointState(document: Y.Doc, checkpoint: RetainedCheckpoint): void {
  assertIdle(document); assertRetainedWireData(document);
  const entries = checkpoint.manifest.roots;
  if (stableJSON(roots(document)) !== stableJSON(entries)) throw new Error('Checkpoint validation changed shared state.');
  const update = checkpoint.update, current = Y.encodeStateAsUpdate(document);
  if (!sameBytes(current, update)) {
    const copy = load(update, entries, checkpoint.manifest.guid);
    try { if (!preservesWire(document, copy, current)) throw new Error('Checkpoint validation changed shared state.'); }
    finally { copy.destroy(); }
  }
  if (document.guid !== checkpoint.manifest.guid || document.gc !== checkpoint.manifest.gc) throw new Error('Checkpoint document options changed.');
}

/** Capture a stable full-wire rollback point. The source is never repaired. */
export function captureRetainedCheckpoint(document: Y.Doc, schema: Schema, schemaVersion: string, room = 'fountain'): Promise<RetainedCheckpoint> {
  return captureRetainedCheckpointWithProjection(document, schema, schemaVersion, room);
}

export type RetainedProjectionCheck = (document: Y.Doc, base: Node, room: string) => void;

interface ArchiveReplay { schemaVersion: string; check?: RetainedProjectionCheck }
interface MergeReplay { update: Uint8Array; replayed?: Uint8Array; identity: string; project(copy: Y.Doc, base: Node): Node }

function checkpointReplay(document: Y.Doc, schema: Schema, room: string, plan: ArchiveReplay): Promise<RetainedCheckpoint>;
function checkpointReplay(document: Y.Doc, schema: Schema, room: string, plan: MergeReplay): Promise<Node>;
async function checkpointReplay(document: Y.Doc, schema: Schema, room: string, plan: ArchiveReplay | MergeReplay): Promise<RetainedCheckpoint | Node> {
  const archive = 'schemaVersion' in plan;
  if (archive) version(plan.schemaVersion);
  assertIdle(document);
  assertRetainedWireData(document);
  const inventory = roots(document), original = archive ? Y.encodeStateAsUpdate(document) : plan.update, guid = document.guid, gc = document.gc;
  if (!original.length || original.length > MAX_BYTES || typeof guid !== 'string' || !guid || guid.length > 1_000) throw new Error('Checkpoint exceeds its archive bounds.');
  // Offline-only admission already loaded the full local update in isolation.
  // Require an exact re-encoding, including tombstones, before using that copy.
  // Archive capture and actual merges always need their own fresh replay.
  const isolated = !archive && plan.replayed && sameBytes(plan.replayed, original);
  const copy = isolated ? document : load(original, inventory, guid);
  try {
    const update = isolated ? original : Y.encodeStateAsUpdate(copy);
    if (update.length > MAX_BYTES) throw new Error('Checkpoint exceeds its archive bounds.');
    if (!sameBytes(original, update) && !preservesWire(document, copy, original)) throw new Error('Checkpoint validation changed shared state.');
    const roomId = gate(copy, room), projected = projection(copy, room, schema);
    if (archive) plan.check?.(copy, projected.node, room);
    else if (roomId !== plan.identity) throw new Error('Admission conflicts with the local room identity; both sources preserved.');
    let result: RetainedCheckpoint | Node;
    if (archive) {
      const json = stableJSON(projected.node.toJSON());
      // Check before hashing if host validation received the replay document.
      if (plan.check) assertUnchanged(copy, update, projected.roots);
      const [updateSha256, documentSha256] = await Promise.all([digest(update), digest(new TextEncoder().encode(json))]);
      const body = { format: FORMAT, room, roomId, schemaVersion: plan.schemaVersion, guid, gc, roots: projected.roots, bytes: update.length, updateSha256, documentSha256 } as const;
      const checkpointSha256 = await digest(new TextEncoder().encode(stableJSON(body)));
      result = ownedCheckpoint(Object.freeze({ ...body, checkpointSha256 }), update);
    } else {
      // Admission can use the verified model directly.
      copy.gc = gc;
      result = plan.project(copy, projected.node);
    }
    assertUnchanged(copy, update, projected.roots);
    if (!isolated) assertUnchanged(document, original, inventory);
    if (document.guid !== guid || document.gc !== gc) throw new Error('Checkpoint source options changed during capture.');
    return result;
  } finally { if (!isolated) copy.destroy(); }
}

/** Run authority-owned validation on the isolated capture without reopening it. */
export function captureRetainedCheckpointWithProjection(document: Y.Doc, schema: Schema, schemaVersion: string, room: string, check?: RetainedProjectionCheck): Promise<RetainedCheckpoint> {
  return checkpointReplay(document, schema, room, { schemaVersion, check });
}

function fields<T extends object>(raw: T, keys: string): T {
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || Object.getOwnPropertySymbols(raw).length) throw new Error('Invalid checkpoint manifest fields.');
  const descriptors = Object.getOwnPropertyDescriptors(raw);
  if (Object.keys(descriptors).sort().join(',') !== keys || Object.values(descriptors).some(entry => !entry.enumerable || !('value' in entry))) throw new Error('Invalid checkpoint manifest fields.');
  return Object.fromEntries(Object.entries(descriptors).map(([key, entry]) => [key, entry.value])) as T;
}
function copyRoots(raw: readonly Root[]): readonly Root[] {
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype || raw.length > MAX_ROOTS
    || Object.getOwnPropertySymbols(raw).length || Object.keys(raw).length !== raw.length
    || Object.keys(raw).some((key, index) => key !== String(index))) throw new Error('Invalid checkpoint shared-root inventory.');
  const seen = new Set<string>();
  const inventory = Array.from({ length: raw.length }, (_, index) => {
    const descriptor = Object.getOwnPropertyDescriptor(raw, String(index));
    if (!descriptor || !('value' in descriptor)) throw new Error('Invalid checkpoint shared-root inventory.');
    const entry: Root = fields(descriptor.value, 'kind,name');
    if (typeof entry.name !== 'string' || entry.name.length > 1_000 || seen.has(entry.name)
      || !['map', 'array', 'text', 'xml-fragment', 'xml-text', 'unresolved'].includes(entry.kind)) throw new Error('Invalid checkpoint shared-root inventory.');
    seen.add(entry.name); return Object.freeze({ name: entry.name, kind: entry.kind });
  });
  inventory.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return Object.freeze(inventory);
}
function manifestCopy(raw: RetainedCheckpointManifest, expected: string): RetainedCheckpointManifest {
  version(expected);
  raw = fields(raw, 'bytes,checkpointSha256,documentSha256,format,gc,guid,room,roomId,roots,schemaVersion,updateSha256');
  if (raw.format !== FORMAT || raw.schemaVersion !== expected || typeof raw.gc !== 'boolean'
    || typeof raw.guid !== 'string' || !raw.guid || raw.guid.length > 1_000
    || typeof raw.room !== 'string' || !ROOM_NAME.test(raw.room)
    || typeof raw.roomId !== 'string' || !ROOM_ID.test(raw.roomId)
    || !Number.isSafeInteger(raw.bytes) || raw.bytes < 1 || raw.bytes > MAX_BYTES
    || ![raw.updateSha256, raw.documentSha256, raw.checkpointSha256].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))
    || !Array.isArray(raw.roots) || Object.getPrototypeOf(raw.roots) !== Array.prototype || raw.roots.length > MAX_ROOTS
    || Object.getOwnPropertySymbols(raw.roots).length || Object.keys(raw.roots).length !== raw.roots.length
    || Object.keys(raw.roots).some((key, index) => key !== String(index))) throw new Error('Invalid or incompatible checkpoint manifest.');
  return Object.freeze({ ...raw, roots: copyRoots(raw.roots) });
}

/** Private wire primitives shared with the legacy migration reader. These do
 * not connect an adapter, normalize content, or make a legacy room retained. */
export const checkpointWire: Readonly<{ roots: typeof roots; copyRoots: typeof copyRoots; declare: typeof declare; load: typeof load; assertIdle: typeof assertIdle; replay: typeof checkpointReplay;
  assertUnchanged: typeof assertUnchanged; sameBytes: typeof sameBytes; stableJSON: typeof stableJSON; digest: typeof digest; version: typeof version; fields: typeof fields }>
  = Object.freeze({ roots, copyRoots, declare, load, assertIdle, replay: checkpointReplay, assertUnchanged, sameBytes, stableJSON, digest, version, fields });
export type CheckpointRoot = Root;

/** Restore into an isolated document only. Never merges into a live room. */
export async function restoreRetainedCheckpoint(checkpoint: RetainedCheckpoint, schema: Schema, schemaVersion: string): Promise<{ document: Y.Doc; baseDocument: Node; manifest: RetainedCheckpointManifest }> {
  const restored = await verifyRetainedCheckpoint(checkpoint, schema, schemaVersion);
  return { document: restored.document, baseDocument: restored.baseDocument, manifest: restored.checkpoint.manifest };
}

/** Verify the archive and keep an owned copy for the authority to serve. */
export async function verifyRetainedCheckpoint(checkpoint: RetainedCheckpoint, schema: Schema, schemaVersion: string): Promise<{ document: Y.Doc; baseDocument: Node; checkpoint: RetainedCheckpoint }> {
  const manifest = manifestCopy(checkpoint.manifest, schemaVersion), supplied = checkpoint.update;
  if (!(supplied instanceof Uint8Array) || supplied.length !== manifest.bytes) throw new Error('Invalid checkpoint update length.');
  const update = Uint8Array.from(supplied);
  const { checkpointSha256, ...body } = manifest;
  if (await digest(new TextEncoder().encode(stableJSON(body))) !== checkpointSha256) throw new Error('Checkpoint manifest checksum mismatch.');
  if (await digest(update) !== manifest.updateSha256) throw new Error('Checkpoint update checksum mismatch.');
  const document = load(update, manifest.roots, manifest.guid);
  try {
    if (gate(document, manifest.room) !== manifest.roomId) throw new Error('Checkpoint room identity mismatch.');
    const baseDocument = projection(document, manifest.room, schema).node;
    const encoded = new TextEncoder().encode(stableJSON(baseDocument.toJSON()));
    const projectedSha256 = await digest(encoded);
    // The replay is isolated until it is returned. Check the entire wire
    // after the final await, including any writes during model projection.
    assertUnchanged(document, update, manifest.roots);
    if (projectedSha256 !== manifest.documentSha256) throw new Error('Checkpoint document projection mismatch.');
    document.gc = manifest.gc;
    return { document, baseDocument, checkpoint: ownedCheckpoint(manifest, update) };
  } catch (error) { document.destroy(); throw error; }
}
