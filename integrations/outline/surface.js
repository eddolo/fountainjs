import { EditorState, Plugin, ReplaceTextStep, createEditor } from '../../src/core';
import { COLLABORATION_REMOTE_META, createCoreCollaborationExtension } from '../../src/extensions/collaboration-core';
import { EditorView } from '../../src/view';
import styles from '../../src/styles.css?inline';
import { outlineSchema } from './document';
import { createOutlineUndoManager, prepareOutlineTransaction, readOutlineRoom } from './room';

export const buildId = __FOUNTAIN_OUTLINE_BUILD__;

/** Mount Fountain over an existing Outline document. The caller owns the room and connection. */
export function mountOutlineRoom(host, { room, editable = false, connected = true, nonce }) {
  const doc = readOutlineRoom(room);
  const origin = Symbol('fountain-outline');
  const untrackedOrigin = Symbol('fountain-outline-untracked');
  const history = createOutlineUndoManager(room, origin);
  const fragment = room.getXmlFragment('default');
  const owner = host.ownerDocument;
  const status = owner.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const surface = owner.createElement('div');
  const style = owner.createElement('style');
  const prepared = new WeakMap();
  let compatible = true, context, view;
  const authorize = new Plugin({
    filterTransaction(transaction) {
      if (!transaction.docChanged || transaction.getMeta(COLLABORATION_REMOTE_META)) return true;
      if (!editor.editable) return false;
      try {
        prepared.set(transaction, prepareOutlineTransaction(room, transaction));
        return true;
      } catch {
        status.textContent = 'This edit could not be applied to the Outline room.';
        return false;
      }
    },
  });
  const collaboration = createCoreCollaborationExtension({
    adapter: activeEditor => ({
      connect(next) {
        context = next;
        fragment.observeDeep(receive);
      },
      disconnect() {
        fragment.unobserveDeep(receive);
        context = undefined;
      },
      onLocalUpdate({ transaction }) {
        const apply = prepared.get(transaction);
        if (!apply) return;
        prepared.delete(transaction);
        const tracked = transaction.getMeta('addToHistory') !== false;
        const standalone = !tracked || transaction.steps.some(step => !(step instanceof ReplaceTextStep));
        if (standalone) history.stopCapturing();
        apply(tracked ? origin : untrackedOrigin);
        if (standalone) history.stopCapturing();
        updateAccess();
      },
      destroy: () => history.destroy(),
      canUndo: () => activeEditor.editable && history.canUndo(),
      canRedo: () => activeEditor.editable && history.canRedo(),
      undo: () => activeEditor.editable && history.undo() !== null,
      redo: () => activeEditor.editable && history.redo() !== null,
      stopCapturing: () => history.stopCapturing(),
    }),
  });
  const editor = createEditor({ schema: outlineSchema.spec, editable: connected && editable,
    state: EditorState.create({ schema: outlineSchema, doc, plugins: [authorize, ...collaboration.plugins] }),
  });
  function updateAccess() {
    editor.setEditable(compatible && connected && editable);
    status.textContent = !compatible ? 'This Outline document contains content this editor cannot preserve.'
      : !connected ? 'Waiting for the Outline connection.'
        : editable ? 'Connected to Outline' : 'Connected to Outline in read-only mode';
  }
  function receive(_events, transaction) {
    if (transaction.origin === origin || transaction.origin === untrackedOrigin) return;
    try {
      const latest = readOutlineRoom(room);
      context?.applyRemoteDocument(latest, { origin: transaction.origin });
      compatible = true;
    } catch {
      compatible = false;
    }
    updateAccess();
  }
  function destroy() {
    view?.destroy();
    editor.destroy();
    style.remove();
    host.replaceChildren();
    delete host.dataset.fountainOutlineBuild;
  }
  try {
    if (nonce) style.nonce = nonce;
    style.textContent = styles + `
      [data-fountain-outline-build] .fountain-editor :is(h1, h2, h3, h4, h5, h6)::before {
        /* Outline's document wrapper adds badges with more specific selectors. */
        content: none !important;
      }
    `;
    owner.head.append(style);
    host.replaceChildren(status, surface);
    view = new EditorView(surface, editor);
    view.dom.setAttribute('aria-label', 'Fountain document body');
    updateAccess();
    host.dataset.fountainOutlineBuild = buildId;
    return {
      destroy,
      setAccess(next) {
        editable = next.editable;
        connected = next.connected;
        updateAccess();
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
