import type { WhiteboardDocumentFrame } from 'fountainjs-editor/whiteboard';
import type { WhiteboardDocumentView } from 'fountainjs-editor/whiteboard/dom';
import { createDocumentFrameControls, mountDocumentFrameEditor } from './whiteboard-documents';
import { openChecklistRoom } from './whiteboard-room-client';

/** The mounted board owns the document sessions. Closing a frame only unmounts its view. */
export function createHostedBoardDocuments(port: number, token: string) {
  type Session = Awaited<ReturnType<typeof openChecklistRoom>>;
  interface Entry {
    session?: Session;
    message: string;
    recovery?: string;
    report?: () => void;
  }

  const cache = new Map<string, Entry>();
  const pending = new Set<AbortController>();

  return {
    mount(frame: WhiteboardDocumentFrame, host: HTMLElement, editable: boolean, close: () => void): WhiteboardDocumentView {
      const controls = createDocumentFrameControls(host, close);
      const status = host.ownerDocument.createElement('p');
      status.className = 'board-document-status';
      status.setAttribute('role', 'status');
      host.append(status);
      const controller = new AbortController();
      const entry: Entry = cache.get(frame.documentId) ?? { message: 'Opening the shared document…' };
      const render = () => {
        const message = entry.recovery ? `${entry.message} ${entry.recovery}` : entry.message;
        if (status.textContent !== message) status.textContent = message;
      };
      let view: WhiteboardDocumentView | undefined;
      entry.report = render;
      render();

      function mountEditor(session: Session) {
        view = mountDocumentFrameEditor(frame, host, session.editor, editable && session.writable, controls);
        const preserved = session.preserved;
        if (preserved) controls.action('Download recovery copy', () => {
          const url = URL.createObjectURL(new Blob([JSON.stringify(preserved)], { type: 'application/json' }));
          const link = host.ownerDocument.createElement('a');
          link.href = url;
          link.download = 'recovered-checklist.fountain.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        if (host.contains(host.ownerDocument.activeElement)) view.focus();
      }

      if (entry.session) mountEditor(entry.session);
      else {
        pending.add(controller);
        void openChecklistRoom(port, token, frame.documentId, controller.signal, message => {
          entry.message = message;
          entry.report?.();
        }, message => {
          entry.recovery = message;
          entry.report?.();
        }).then(session => {
          if (controller.signal.aborted) { session.dispose(); return; }
          entry.session = session;
          cache.set(frame.documentId, entry);
          mountEditor(session);
        }).catch((error: { code?: string; message: string }) => {
          if (controller.signal.aborted) return;
          entry.message = error.code === 'forbidden' || error.code === 'route'
            ? 'You do not have access to this document.' : error.message;
          render();
        }).finally(() => { pending.delete(controller); });
      }

      return {
        focus() { if (view) view.focus(); else controls.done.focus(); },
        destroy() {
          controller.abort();
          if (entry.report === render) entry.report = undefined;
          view?.destroy();
        },
      };
    },
    destroy() {
      for (const controller of pending) controller.abort();
      for (const { session } of cache.values()) session?.dispose();
      cache.clear();
    },
  };
}
