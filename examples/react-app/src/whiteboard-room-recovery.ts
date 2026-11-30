import type { Editor, NodeJSON, Schema } from 'fountainjs-editor/core';
import { captureRetainedCheckpoint, type BoundYjsRoom, type DocumentRoomSnapshot } from 'fountainjs-editor/yjs/room';
import { exportWhiteboardJSON } from 'fountainjs-editor/whiteboard';
import type * as Y from 'yjs';
import { isSameDraftSession, openBrowserDrafts, scheduleBrowserDraftAutosave } from '../../backends/retained-browser-drafts';
import { boardSchemaVersion } from '../../backends/whiteboard-room-sample';

const tabKey = 'fountain-whiteboard-recovery-tab';

export async function openBoardRecovery(options: {
  room: BoundYjsRoom;
  schema: Schema;
  admitted: DocumentRoomSnapshot;
  authority: string;
  author: string;
  onStatus: (message: string) => void;
}) {
  const { room, schema, admitted, authority, author, onStatus } = options;
  const { lease, document } = room;
  if (lease.protocol !== 'retained') throw new Error('Board recovery requires a retained room.');
  const sourceLease = { ...lease, protocol: 'retained' } as const;
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  // A normal navigation gets its own slot even if the browser copied opener storage.
  const tab = (navigation?.type === 'reload' && sessionStorage.getItem(tabKey)) || crypto.randomUUID();
  sessionStorage.setItem(tabKey, tab);
  const storage = await openBrowserDrafts('fountain-whiteboard-recovery', JSON.stringify([authority, lease.key, author, tab]));
  const slot = JSON.stringify([lease.epoch, lease.identity]);
  const autosave = storage.createAutosaveSlot(slot);

  try {
    const copies = await storage.list();
    const current = copies.find(copy => copy.id === slot);
    let retained = false;
    let preserved: NodeJSON | undefined = copies.find(copy => copy.id !== slot)?.model;
    if (current) {
      if (!isSameDraftSession(current, admitted)) {
        preserved = current.model;
      } else {
        try {
          await room.mergeRetainedCheckpoint(current.source!.checkpoint);
          retained = true;
        } catch {
          preserved = current.model;
        }
      }
      if (!retained) {
        // Preserve the rejected copy before letting this room reuse its rolling slot.
        await storage.save({ schemaVersion: current.schemaVersion, model: current.model, source: current.source });
        await storage.remove(slot);
      }
    }

    function attach(editor: Editor) {
      let pending = retained;
      let hasCopy = retained;
      let durable = true;
      const save = scheduleBrowserDraftAutosave(async () => {
        if (!pending) {
          if (hasCopy) await storage.remove(slot);
          hasCopy = false;
          return;
        }
        const model = exportWhiteboardJSON(editor.state.doc);
        const checkpoint = await captureRetainedCheckpoint(document, schema, boardSchemaVersion, lease.room);
        await autosave({ schemaVersion: boardSchemaVersion, model, source: { lease: sourceLease, checkpoint } });
        hasCopy = true;
      }, state => {
        if (state === 'pending') {
          if (!durable) onStatus('Saving a recovery copy in this browser…');
        } else if (state === 'saved') {
          durable = true;
          onStatus(pending ? 'Pending board changes saved in this browser.' : 'Board changes saved to the room.');
        } else if (!durable) {
          onStatus('This browser could not save a recovery copy. Keep the tab open until the room saves your changes.');
        }
      }, 150);

      function updated(_bytes: Uint8Array, _origin: unknown, _doc: Y.Doc, transaction: Y.Transaction) {
        if (!transaction.local) return;
        pending = true;
        durable = false;
        save.changed();
      }
      function warn(event: BeforeUnloadEvent) {
        if (!durable) event.preventDefault();
      }
      function flushHidden() {
        if (window.document.visibilityState === 'hidden' && !durable) void save.flush().catch(() => undefined);
      }
      if (retained) onStatus('Recovered pending board changes from this browser.');
      document.on('update', updated);
      window.addEventListener('beforeunload', warn);
      window.document.addEventListener('visibilitychange', flushHidden);

      return {
        acknowledge() {
          if (!pending) return;
          pending = false;
          durable = true;
          onStatus('Board changes saved to the room.');
          save.changed();
        },
        close() {
          document.off('update', updated);
          window.removeEventListener('beforeunload', warn);
          window.document.removeEventListener('visibilitychange', flushHidden);
          save.stop();
          storage.close();
        },
      };
    }

    return { attach, preserved, close: () => storage.close() };
  } catch (error) {
    storage.close();
    throw error;
  }
}
