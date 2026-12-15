import { Doc } from 'yjs';
import { applyOwnedV1 } from './checkpoint-decoder';
import { createCollaborationExtension } from '../extensions/collaboration';
import type { FountainExtension } from '../extensions/extension';
import { RetainedYjsCollaborationAdapter, type RetainedYjsCollaborationExtensionOptions } from './retained-adapter';

export type { YjsAwareness, YjsProvider } from './types';
export type { YjsStructuredAttributesOptions } from './structured-attributes';

/** Versioned retained-identity collaboration. Existing legacy XML rooms are
 * refused without changing their bytes. Open them explicitly through /yjs/legacy
 * or migrate through the document-room authority before using this adapter. */
export interface YjsCollaborationAdapterOptions extends Omit<RetainedYjsCollaborationExtensionOptions, 'autoConnect'> {
  /** @deprecated Retained rooms always preserve conflicting initial roots.
   * This legacy option is accepted for source compatibility and cannot disable
   * preservation. It still configures the explicit /yjs/legacy adapter. */
  readonly preserveConcurrentRoots?: boolean;
}

export interface YjsCollaborationExtensionOptions extends YjsCollaborationAdapterOptions {
  readonly autoConnect?: RetainedYjsCollaborationExtensionOptions['autoConnect'];
}

export class YjsCollaborationAdapter extends RetainedYjsCollaborationAdapter {
  constructor(options: YjsCollaborationAdapterOptions) {
    if (options?.preserveConcurrentRoots !== undefined && typeof options.preserveConcurrentRoots !== 'boolean') {
      throw new TypeError('Invalid Yjs concurrent root policy.');
    }
    super(options);
  }
}

export function createYjsCollaborationExtension(options: YjsCollaborationExtensionOptions): FountainExtension {
  return createCollaborationExtension({
    autoConnect: options.autoConnect,
    adapter: () => new YjsCollaborationAdapter(options),
  });
}

/**
 * Open a nonempty, trusted Y.encodeStateAsUpdate snapshot in a fresh document.
 * Copies the bytes so embedded binary values cannot alias the caller's buffer.
 * Rejects unresolved dependencies. A self-contained delta can still look like
 * a snapshot. The host must verify origin, revision and completeness first.
 * For short-lived byte comparisons use gc: false to keep deleted items
 * retained by the writer's undo history. Normal readers use Yjs defaults.
 * For admission-controlled rooms use openYjsRoom instead. Destroy after use.
 */
export function openTrustedYjsSnapshotV1(snapshot: Uint8Array, options?: { readonly gc?: boolean }): Doc {
  if (!(snapshot instanceof Uint8Array) || !snapshot.length) throw new TypeError('Expected nonempty V1 bytes.');
  const document = new Doc({ gc: options?.gc });
  try {
    applyOwnedV1(document, Uint8Array.from(snapshot));
    const { clients, pendingStructs, pendingDs } = document.store;
    if (!clients.size || pendingStructs || pendingDs) throw new Error('Empty snapshot or unresolved dependencies.');
    return document;
  } catch (error) {
    document.destroy();
    throw error;
  }
}
