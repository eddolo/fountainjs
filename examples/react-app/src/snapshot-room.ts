import { composeExtensions, CoreExtension, createEditor, EditorView, getCollaborationState, type NodeJSON } from 'fountainjs-editor';
import { createYjsCollaborationExtension, openTrustedYjsSnapshotV1 } from 'fountainjs-editor/yjs';
import * as Y from 'yjs';

function connect(document: Y.Doc, content?: NodeJSON, changed?: () => void) {
  const kit = composeExtensions([CoreExtension, createYjsCollaborationExtension({
    document, user: { id: 'writer', name: 'Writer', color: '#5034bb' },
  })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content,
    onUpdate: (_, transaction) => { if (transaction.docChanged) changed?.(); } });
  if (getCollaborationState(editor)?.status !== 'connected') {
    editor.destroy();
    throw Error('Could not connect to the local room.');
  }
  return editor;
}

export function mountSnapshotRoom(host: HTMLElement, changed: () => void) {
  const writer = new Y.Doc();
  let editor: ReturnType<typeof connect> | undefined;
  try {
    const active = editor = connect(writer, { type: 'doc', content: Array.from({ length: 5000 }, (_, i) => ({
      type: 'paragraph', content: [{ type: 'text', text: 'Paragraph ' + (i + 1) }],
    })) }, changed);
    const view = new EditorView(host, active, { ariaLabel: 'Local shared document' });
    let trustedFirst = false;
    return {
      destroy() { view.destroy(); active.destroy(); writer.destroy(); },
      compare() {
        if (getCollaborationState(active)?.status !== 'connected') throw Error('The writer disconnected.');
        // Only bytes produced here are trusted. Neither reader touches the writer's history.
        const bytes = Y.encodeStateAsUpdate(writer);
        const expected = JSON.stringify(active.getJSON());
        function read(trusted: boolean) {
          const start = performance.now();
          const document = trusted ? openTrustedYjsSnapshotV1(bytes) : new Y.Doc();
          let reader: ReturnType<typeof connect> | undefined;
          try {
            if (!trusted) Y.applyUpdate(document, bytes);
            const elapsed = performance.now() - start;
            reader = connect(document);
            const replay = Y.encodeStateAsUpdate(document);
            if (JSON.stringify(reader.getJSON()) !== expected || replay.length !== bytes.length ||
                !bytes.every((value, i) => replay[i] === value)) {
              throw Error('The reopened document or saved bytes differed. Your editor is still open.');
            }
            return elapsed;
          } finally { reader?.destroy(); document.destroy(); }
        }
        const [trusted, stock] = trustedFirst ? [read(true), read(false)] : [read(false), read(true)];
        trustedFirst = !trustedFirst;
        return { stock, trusted,
          bytes: bytes.length, blocks: active.state.doc.childCount };
      },
    };
  } catch (error) {
    editor?.destroy();
    writer.destroy();
    throw error;
  }
}
