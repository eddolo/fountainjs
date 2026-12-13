import * as Y from 'yjs';
import type { Schema } from '../core/schema';
import { checkpointWire, captureRetainedCheckpoint, captureRetainedCheckpointWithProjection, restoreRetainedCheckpoint, verifyRetainedCheckpoint, type RetainedCheckpoint, type RetainedProjectionCheck } from './retained-checkpoint';
import { retainedStructuredMap } from './retained-structured-map';

export type RetainedRoomErrorCode = 'closed' | 'stale-epoch' | 'frozen' | 'revision-conflict' | 'invalid-ticket' | 'invalid-update' | 'insufficient-savings';
export class RetainedRoomError extends Error {
  constructor(readonly code: RetainedRoomErrorCode, message: string, options?: ErrorOptions) { super(message, options); }
}
export interface RetainedRoomVersion { readonly epoch: string; readonly revision: number }
export interface RetainedRoomSnapshot extends RetainedRoomVersion {
  readonly phase: 'active' | 'frozen';
  readonly checkpoint: RetainedCheckpoint;
}
export interface RetainedRoomFreeze extends RetainedRoomVersion {
  readonly id: string;
  readonly checkpointSha256: string;
}
export interface RetainedRoomResume { readonly id: string; readonly freezeId: string; readonly checkpointSha256: string }
const failure = (code: RetainedRoomErrorCode, message: string): never => { throw new RetainedRoomError(code, message); };
export function assertCompleteRetainedRoom(document: Y.Doc): void {
  if (document.store.pendingStructs || document.store.pendingDs) failure('invalid-update', 'Update has unresolved dependencies; retain it and resend complete shared state.');
}

/** Shared private codec boundary for in-memory and persistent authorities. */
export async function validateRetainedRoomCheckpoint(checkpoint: RetainedCheckpoint, schema: Schema, schemaVersion: string, check?: RetainedProjectionCheck): Promise<RetainedCheckpoint> {
  const restored = await verifyRetainedCheckpoint(checkpoint, schema, schemaVersion);
  try {
    assertCompleteRetainedRoom(restored.document);
    check?.(restored.document, restored.baseDocument, restored.checkpoint.manifest.room);
    return restored.checkpoint;
  } finally { restored.document.destroy(); }
}

// Yjs may merge adjacent runs or split them at a later edit. Compare the
// same clock interval in both histories using V1's own payload encoding.
function writeInterval(out: Y.UpdateEncoderV1, item: Y.Item, start: number, end: number): void {
  const offset = start - item.id.clock;
  const origin = offset ? Y.createID(item.id.client, start - 1) : item.origin;
  const length = end - start;
  let content = item.content;
  if (offset || length !== item.length) {
    if (content instanceof Y.ContentString) content = new Y.ContentString(content.str.slice(offset, offset + length));
    else if (content instanceof Y.ContentAny) content = new Y.ContentAny(content.arr.slice(offset, offset + length));
    else if (content instanceof Y.ContentJSON) content = new Y.ContentJSON(content.arr.slice(offset, offset + length));
    else throw Error('Invalid retained clock range.');
  }
  // The decoder infers map keys from a neighboring ID on integration.
  const key = origin || item.rightOrigin ? null : item.parentSub;
  new Y.Item(item.id, null, origin, null, item.rightOrigin, item.parent, key, content).write(out, 0);
}

function checkWriterOverlap(document: Y.Doc, bytes: Uint8Array): void {
  let saved = new Y.UpdateEncoderV1(), supplied = new Y.UpdateEncoderV1();
  const compare = () => {
    if (!checkpointWire.sameBytes(saved.toUint8Array(), supplied.toUint8Array()))
      throw Error('Conflicting writer history. Keep the local draft for recovery.');
  };
  for (const item of Y.decodeUpdate(bytes).structs) {
    if (!(item instanceof Y.Item) || item.content instanceof Y.ContentDeleted) continue;
    const { client, clock } = item.id;
    const end = Math.min(clock + item.length, Y.getState(document.store, client));
    if (clock >= end) continue;
    const history = document.store.clients.get(client)!;
    let index = Y.findIndexSS(history, clock);
    for (let at = clock; at < end;) {
      const prior = history[index++];
      const next = Math.min(end, prior.id.clock + prior.length);
      if (prior instanceof Y.Item && !(prior.content instanceof Y.ContentDeleted)) {
        writeInterval(saved, prior, at, next);
        writeInterval(supplied, item, at, next);
        // Bound temporary encodings on full-room retries. The encoder doubles
        // its current chunk as it grows, and individual values remain atomic.
        if (saved.restEncoder.cbuf.length >= 65536 || supplied.restEncoder.cbuf.length >= 65536) {
          compare();
          saved = new Y.UpdateEncoderV1();
          supplied = new Y.UpdateEncoderV1();
        }
      }
      at = next;
    }
  }
  compare();
}

export async function applyRetainedRoomUpdate(source: RetainedCheckpoint, schema: Schema, schemaVersion: string, bytes: Uint8Array, check?: RetainedProjectionCheck): Promise<RetainedCheckpoint> {
  const restored = await verifyRetainedCheckpoint(source, schema, schemaVersion);
  const { checkpoint } = restored, { manifest } = checkpoint;
  try {
    assertCompleteRetainedRoom(restored.document);
    // Keep deletion history while assembling the authority's checkpoint.
    // Reopened clients still receive the room's saved GC preference.
    const room = manifest.room;
    const structuredMap = retainedStructuredMap(restored.document, room);
    restored.document.gc = false;
    // A full retry can be the exact V1 history we just verified, including
    // deletions. Compare against our owned snapshot, never a second read of
    // the caller's source. Short deltas skip the comparison.
    const verified = bytes.length === manifest.bytes && checkpoint.update;
    if (verified && checkpointWire.sameBytes(bytes, verified)) {
      if (check) {
        check(restored.document, restored.baseDocument, room);
        checkpointWire.assertUnchanged(restored.document, verified, manifest.roots);
      }
      return checkpoint;
    }
    checkWriterOverlap(restored.document, bytes);
    Y.applyUpdate(restored.document, bytes);
    restored.document.gc = manifest.gc;
    assertCompleteRetainedRoom(restored.document);
    if (retainedStructuredMap(restored.document, room) !== structuredMap) throw new Error('Saved structured attribute map changed.');
    const next = await captureRetainedCheckpointWithProjection(restored.document, schema, schemaVersion, room, check);
    if (next.manifest.roomId !== manifest.roomId) throw new Error('Shared room identity changed.');
    return next;
  } catch (cause) { throw new RetainedRoomError('invalid-update', 'Retained update rejected; authoritative state was not changed.', { cause }); }
  finally { restored.document.destroy(); }
}

/** Experimental single-authority, in-memory provider reference, not a durable
 * server or a client-side access-control check. No live Y.Doc escapes this store.
 * New-room compaction/translation is deliberately not implemented here. */
export class FencedRetainedRoom {
  #checkpoint: RetainedCheckpoint;
  #epoch = globalThis.crypto.randomUUID();
  #revision = 0;
  #generation = 0;
  #closed = false;
  #freeze?: RetainedRoomFreeze;
  #resume?: RetainedRoomResume;

  private constructor(checkpoint: RetainedCheckpoint, private readonly schema: Schema, private readonly schemaVersion: string) {
    this.#checkpoint = checkpoint;
  }

  /** Reopening creates a new writer epoch. The caller must route all writers
   * through this authority; persistence, authentication and distributed CAS are host responsibilities. */
  static async open(checkpoint: RetainedCheckpoint, schema: Schema, schemaVersion: string): Promise<FencedRetainedRoom> {
    const owned = await validateRetainedRoomCheckpoint(checkpoint, schema, schemaVersion);
    return new FencedRetainedRoom(owned, schema, schemaVersion);
  }

  snapshot(): RetainedRoomSnapshot {
    this.live();
    return Object.freeze({ epoch: this.#epoch, revision: this.#revision, phase: this.#freeze ? 'frozen' : 'active', checkpoint: this.#checkpoint });
  }

  private live(): void { if (this.#closed) failure('closed', 'Retained room authority is closed.'); }
  private writable(epoch: string): void {
    this.live();
    if (epoch !== this.#epoch) failure('stale-epoch', 'Writer epoch is stale; reconnect and reconcile pending edits.');
    if (this.#freeze) failure('frozen', 'Retained room is frozen; retain pending edits for retry.');
  }
  private ticket(ticket: RetainedRoomFreeze): void {
    this.live();
    if (!this.#freeze || this.#freeze !== ticket) failure('invalid-ticket', 'Freeze ticket is no longer current.');
  }
  private advance(): void {
    if (this.#revision >= Number.MAX_SAFE_INTEGER) failure('revision-conflict', 'Retained room revision capacity exceeded.');
    this.#revision++;
    this.#generation++;
  }

  /** Epoch/phase checks run before reading or decoding update bytes. Validation
   * occurs in isolation; a concurrent commit/freeze/abort invalidates this CAS.
   * On rejection the provider owns retry/reconciliation, never silent disposal. */
  async write(request: { readonly epoch: string; readonly update: Uint8Array }): Promise<RetainedRoomSnapshot> {
    const epoch = request.epoch;
    this.writable(epoch);
    const generation = this.#generation, source = this.#checkpoint;
    const supplied = request.update;
    if (!(supplied instanceof Uint8Array) || !supplied.length || supplied.length > 64 * 1024 * 1024) failure('invalid-update', 'Invalid retained update size.');
    const bytes = Uint8Array.from(supplied);
    const next = await applyRetainedRoomUpdate(source, this.schema, this.schemaVersion, bytes);
    this.writable(epoch);
    if (generation !== this.#generation) failure('revision-conflict', 'Retained room changed during validation; retry against its current state.');
    if (next.manifest.checkpointSha256 === source.manifest.checkpointSha256) return this.snapshot();
    this.advance();
    this.#checkpoint = next;
    return this.snapshot();
  }

  /** Compare-and-swap the exact source revision before beginning handoff. */
  freeze(expected: RetainedRoomVersion): RetainedRoomFreeze {
    const epoch = expected.epoch, revision = expected.revision;
    this.writable(epoch);
    if (revision !== this.#revision) failure('revision-conflict', 'Cannot freeze a stale retained revision.');
    this.#generation++;
    this.#freeze = Object.freeze({ epoch: this.#epoch, revision: this.#revision, id: globalThis.crypto.randomUUID(), checkpointSha256: this.#checkpoint.manifest.checkpointSha256 });
    return this.#freeze;
  }

  /** Verify same-room recovery before committing a new writer epoch. This does
   * not compact history, reseed identity or discard/reconcile offline updates. */
  async prepareResume(ticket: RetainedRoomFreeze): Promise<RetainedRoomResume> {
    this.ticket(ticket);
    const source = this.#checkpoint;
    const restored = await restoreRetainedCheckpoint(source, this.schema, this.schemaVersion);
    try {
      const verified = await captureRetainedCheckpoint(restored.document, this.schema, this.schemaVersion, source.manifest.room);
      this.ticket(ticket);
      if (verified.manifest.checkpointSha256 !== source.manifest.checkpointSha256) failure('invalid-ticket', 'Recovery changed the frozen checkpoint.');
      if (!this.#resume) this.#resume = Object.freeze({ id: globalThis.crypto.randomUUID(), freezeId: ticket.id, checkpointSha256: source.manifest.checkpointSha256 });
      return this.#resume;
    } finally { restored.document.destroy(); }
  }

  commitResume(ticket: RetainedRoomFreeze, prepared: RetainedRoomResume): RetainedRoomSnapshot {
    this.ticket(ticket);
    if (!this.#resume || prepared !== this.#resume) failure('invalid-ticket', 'Recovery preparation is not current.');
    const epoch = globalThis.crypto.randomUUID();
    this.advance();
    this.#epoch = epoch;
    this.#freeze = undefined;
    this.#resume = undefined;
    return this.snapshot();
  }

  abort(ticket: RetainedRoomFreeze): RetainedRoomSnapshot {
    this.ticket(ticket);
    this.#generation++;
    this.#freeze = undefined;
    this.#resume = undefined;
    return this.snapshot();
  }

  close(): void {
    this.#closed = true;
    this.#generation++;
    this.#freeze = undefined;
    this.#resume = undefined;
  }
}
