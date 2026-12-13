import * as Y from 'yjs';
import { applyOwnedV1 } from '../../src/yjs/checkpoint-decoder';
import type { DocumentRoomSnapshot } from '../../src/yjs/document-room';
import type { RetainedAdmissionLease } from '../../src/yjs/retained-admission';
import type { RetainedCheckpoint } from '../../src/yjs/retained-checkpoint';

export interface RetainedDeltaBasis {
  readonly updateSha256: string;
  readonly vector: Uint8Array;
}

export const maxRetainedDeltaVectorBytes = 16_384;

interface DeltaReceipt {
  readonly baseUpdateSha256: string;
  readonly snapshot: Omit<DocumentRoomSnapshot, 'checkpoint'>;
  readonly manifest: RetainedCheckpoint['manifest'];
  readonly delta: Uint8Array;
}

export type RetainedHttpReceipt = DocumentRoomSnapshot | DeltaReceipt;

export type RetainedHttpSnapshotJSON = Omit<DocumentRoomSnapshot, 'checkpoint'> & {
  checkpoint: { manifest: DocumentRoomSnapshot['checkpoint']['manifest']; update: string };
};

export type RetainedHttpReceiptJSON = RetainedHttpSnapshotJSON | (Omit<DeltaReceipt, 'delta'> & { delta: string });

interface BindBasis {
  readonly revision: number;
  readonly checkpointSha256: string;
}

type BindReceipt = { readonly snapshot: DocumentRoomSnapshot } | { readonly confirmed: BindBasis };

/** The host calls this only after verifying the current authority snapshot. */
export function retainedHttpBindReceipt(snapshot: DocumentRoomSnapshot, basis?: BindBasis): BindReceipt {
  if (snapshot.protocol === 'retained' && basis?.revision === snapshot.revision
    && basis.checkpointSha256 === snapshot.checkpoint.manifest.checkpointSha256) {
    return { confirmed: { revision: snapshot.revision, checkpointSha256: basis.checkpointSha256 } };
  }
  return { snapshot };
}

/** A confirmation can reuse only the checkpoint just verified for this lease. */
export function restoreRetainedHttpBindReceipt(
  receipt: BindReceipt,
  loaded: DocumentRoomSnapshot,
  lease: RetainedAdmissionLease,
): DocumentRoomSnapshot {
  if ('snapshot' in receipt) return receipt.snapshot;
  const manifest = loaded.checkpoint.manifest;
  if (loaded.key !== lease.key || loaded.epoch !== lease.epoch || loaded.revision !== lease.revision
    || loaded.protocol !== 'retained' || loaded.phase !== 'active' || manifest.format !== 'fountain-retained-checkpoint/1'
    || manifest.room !== lease.room || manifest.roomId !== lease.identity
    || receipt.confirmed?.revision !== loaded.revision || receipt.confirmed.checkpointSha256 !== manifest.checkpointSha256) {
    throw new Error('Authority confirmation does not match the admitted checkpoint.');
  }
  return loaded;
}

/** A vector only selects bytes to omit. The server's admitted snapshot still
 * supplies all metadata and checksums. Use the full receipt when a delta does
 * not save enough to pay for the extra envelope fields. */
export function retainedHttpReceipt(snapshot: DocumentRoomSnapshot, basis?: RetainedDeltaBasis): RetainedHttpReceipt {
  if (snapshot.protocol !== 'retained' || !basis || !(basis.vector instanceof Uint8Array)
    || basis.vector.length === 0 || basis.vector.length > maxRetainedDeltaVectorBytes
    || typeof basis.updateSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(basis.updateSha256)) return snapshot;

  const { checkpoint, ...metadata } = snapshot;
  const update = checkpoint.update;
  let delta: Uint8Array;
  try { delta = Y.diffUpdate(update, basis.vector); }
  catch { return snapshot; }
  if (delta.length + 128 >= update.length) return snapshot;
  return { baseUpdateSha256: basis.updateSha256, snapshot: metadata,
    manifest: (checkpoint as RetainedCheckpoint).manifest, delta };
}

/** Rebuild only from the last accepted server bytes. A live editor can hold
 * unacknowledged updates and must never be used as the delta base. */
export async function restoreRetainedHttpReceipt(receipt: RetainedHttpReceipt, base: RetainedCheckpoint): Promise<DocumentRoomSnapshot> {
  if (!('baseUpdateSha256' in receipt)) return receipt;
  const { manifest, snapshot, delta } = receipt;
  if (receipt.baseUpdateSha256 !== base.manifest.updateSha256 || !(delta instanceof Uint8Array)
    || delta.length < 1 || delta.length >= manifest.bytes || manifest.bytes > 64 * 1024 * 1024) {
    throw new Error('The retained delta does not match the accepted checkpoint.');
  }
  const staged = new Y.Doc({ gc: false });
  try {
    // Match checkpoint construction at the authority. The manifest's GC
    // preference applies when the verified checkpoint is opened for editing.
    // Only the accepted checkpoint is eligible for isolated replay. Keep
    // unverified transport bytes on the normal provider path.
    applyOwnedV1(staged, Uint8Array.from(base.update));
    Y.applyUpdate(staged, delta);
    const update = Y.encodeStateAsUpdate(staged);
    if (staged.store.pendingStructs || staged.store.pendingDs || update.length !== manifest.bytes) {
      throw new Error('The retained delta did not reconstruct the complete checkpoint.');
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(update).buffer));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash !== manifest.updateSha256) throw new Error('The retained delta failed its checkpoint checksum.');
    return { ...snapshot, checkpoint: { manifest, update } };
  } finally { staged.destroy(); }
}
