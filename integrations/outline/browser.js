import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { EditorState, Plugin, createEditor } from '../../src/core';
import { EditorView } from '../../src/view';
import styles from '../../src/styles.css?inline';
import { outlineSchema } from './document';
import { prepareOutlineTextTransaction, readOutlineRoom } from './room';
import { outlineEditorVersion } from './pin.mjs';

export const buildId = __FOUNTAIN_OUTLINE_BUILD__;

function connect(provider) {
  return new Promise((resolve, reject) => {
    function finish(error) {
      clearTimeout(timer);
      provider.off('synced', synced);
      provider.off('authenticationFailed', rejected);
      if (error) reject(error);
      else resolve();
    }
    const synced = ({ state }) => { if (state) finish(); };
    const rejected = () => finish(new Error('Outline rejected the collaboration session'));
    const timer = setTimeout(() => finish(new Error('The Outline collaboration room did not sync')), 15_000);
    provider.on('synced', synced);
    provider.on('authenticationFailed', rejected);
    provider.connect().catch(finish);
  });
}

export async function mountOutlineEditor(host, { documentId, token, url, editable = false, nonce }) {
  const room = new Y.Doc();
  const origin = Symbol('fountain-outline');
  const provider = new HocuspocusProvider({
    connect: false, url, name: 'document.' + documentId, token, document: room,
    parameters: { editorVersion: outlineEditorVersion },
  });
  let editor, view, style;
  const status = host.ownerDocument.createElement('output');
  status.setAttribute('aria-live', 'polite');
  const surface = host.ownerDocument.createElement('div');
  const ready = () => { status.textContent = editable ? 'Connected to Outline' : 'Connected to Outline in read-only mode'; };
  const fragment = room.getXmlFragment('default');
  function project() {
    try {
      const doc = readOutlineRoom(room);
      if (!doc.eq(editor.state.doc)) editor.dispatch(editor.createTransaction().replaceDocument(doc)
        .setMeta('outlineRemote', true).setMeta('addToHistory', false));
      return true;
    } catch {
      editor.setEditable(false);
      status.textContent = 'This Outline document contains content this editor cannot preserve.';
      return false;
    }
  }
  const receive = (_events, transaction) => { if (transaction.origin !== origin) project(); };
  function destroy() {
    fragment.unobserveDeep(receive);
    view?.destroy();
    editor?.destroy();
    provider.destroy();
    room.destroy();
    style?.remove();
    host.replaceChildren();
    delete host.dataset.fountainOutlineBuild;
  }
  try {
    await connect(provider);
    const doc = readOutlineRoom(room);
    const prepared = new WeakMap();
    const authorize = new Plugin({
      filterTransaction(transaction) {
        if (!transaction.docChanged || transaction.getMeta('outlineRemote')) return true;
        if (!editor.editable) return false;
        try {
          prepared.set(transaction, prepareOutlineTextTransaction(room, transaction));
          return true;
        } catch {
          status.textContent = 'This edit could not be applied to the Outline room.';
          return false;
        }
      },
    });
    editor = createEditor({ schema: outlineSchema.spec, editable,
      state: EditorState.create({ schema: outlineSchema, doc, plugins: [authorize] }),
      onUpdate(_state, transaction) {
        const apply = prepared.get(transaction);
        if (!apply) return;
        prepared.delete(transaction);
        apply(origin);
        ready();
      },
    });
    style = host.ownerDocument.createElement('style');
    if (nonce) style.nonce = nonce;
    style.textContent = styles + `
      [data-fountain-outline-build] .fountain-editor :is(h1, h2, h3, h4, h5, h6)::before {
        /* Outline's document wrapper adds badges with more specific selectors. */
        content: none !important;
      }
    `;
    host.ownerDocument.head.append(style);
    host.replaceChildren(status, surface);
    view = new EditorView(surface, editor);
    view.dom.setAttribute('aria-label', 'Fountain document body');
    fragment.observeDeep(receive);
    provider.on('status', ({ status: connection }) => {
      if (connection === 'connected') return;
      editor.setEditable(false);
      status.textContent = 'Waiting for the Outline connection.';
    });
    provider.on('synced', ({ state }) => {
      if (!state || !project()) return;
      editor.setEditable(editable);
      ready();
    });
    ready();
    host.dataset.fountainOutlineBuild = buildId;
    return { destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
