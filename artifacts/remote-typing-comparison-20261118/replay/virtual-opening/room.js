import * as Y from 'yjs';
import { EditorView, StarterKit, composeExtensions, createEditor, redoCollaboration, undoCollaboration } from '/dist/index.js';
import { createYjsCollaborationExtension } from '/dist/yjs.js';

const expected = Array.from({ length: 5000 }, (_, index) => 'Paragraph ' + index);
const mount = document.querySelector('main');
const virtualization = location.search === '?virtual';
const response = await fetch('/seed');
if (!response.ok) throw new Error('Could not load the shared document.');
const seed = new Uint8Array(await response.arrayBuffer());
const doc = new Y.Doc();
const nextFrameTask = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

function openEditor(document, author) {
  const { schema, plugins } = composeExtensions([
    ...StarterKit.extensions.filter(extension => extension.name !== 'history'),
    createYjsCollaborationExtension({ document, user: { id: author, name: author, color: '#5566aa' } }),
  ]);
  return createEditor({ schema, plugins });
}

await nextFrameTask();
const start = performance.now();
Y.applyUpdate(doc, seed);
const applied = performance.now();
const editor = openEditor(doc, 'writer');
const composed = performance.now();
const view = new EditorView(mount, editor, {
  virtualization: virtualization && { scrollContainer: mount },
  ariaLabel: 'Shared document',
});
const mounted = performance.now();
await nextFrameTask();
const frame = performance.now();
const paragraphs = view.dom.querySelectorAll(':scope > p');
if (editor.state.doc.childCount !== expected.length || paragraphs[0]?.textContent !== expected[0] ||
  expected.some((value, index) => editor.state.doc.child(index).textContent !== value)) {
  throw new Error('The shared document did not open correctly.');
}

window.audit = {
  sample: {
    seedMs: applied - start, modelMs: composed - applied, mountMs: mounted - composed,
    frameTaskMs: frame - start, paragraphs: paragraphs.length,
    vector: Array.from(Y.encodeStateVector(doc)),
  },
  connectPeer() {
    const peerDoc = new Y.Doc();
    Y.applyUpdate(peerDoc, seed);
    const peer = openEditor(peerDoc, 'reader');
    doc.on('update', update => Y.applyUpdate(peerDoc, update));
    const readLast = target => target.state.doc.child(expected.length - 1).textContent;
    this.readLast = () => [readLast(editor), readLast(peer)];
  },
  undo: () => undoCollaboration(editor),
  redo: () => redoCollaboration(editor),
};
