import * as Y from 'yjs';
import { EditorView, StarterKit, composeExtensions, createEditor, getCollaborationState, redoCollaboration, undoCollaboration } from '/dist/index.js';
import { createYjsCollaborationExtension } from '/dist/yjs.js';

const expected = Array.from({ length: 5000 }, (_, index) => 'Paragraph ' + index);
const mount = document.querySelector('main');
const query = new URLSearchParams(location.search);
const virtualization = query.has('virtual');
const response = await fetch('/seed');
if (!response.ok) throw new Error('Could not load the shared document.');
const seed = new Uint8Array(await response.arrayBuffer());
const manifest = query.has('admission') ? await fetch('/manifest').then(response => {
  if (!response.ok) throw new Error('Could not load the checkpoint manifest.');
  return response.json();
}) : undefined;
const doc = new Y.Doc();
const nextFrameTask = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

function openEditor(document, author, roomOptions) {
  const { schema, plugins } = composeExtensions([
    ...StarterKit.extensions.filter(extension => extension.name !== 'history'),
    createYjsCollaborationExtension({ document, user: { id: author, name: author, color: '#5566aa' }, ...roomOptions }),
  ]);
  return createEditor({ schema, plugins });
}

await nextFrameTask();
const start = performance.now();
if (!manifest) Y.applyUpdate(doc, seed);
const applied = performance.now();
let providerStarts = 0;
const editor = openEditor(doc, 'writer', manifest && {
  admission: { schemaVersion: manifest.schemaVersion, load: () => ({ manifest, update: seed }) },
  provider: { connect() { providerStarts++; } },
});
if (manifest) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const state = getCollaborationState(editor);
    if (state?.status === 'error') throw state.error;
    if (state?.status === 'connected') break;
    if (Date.now() >= deadline) throw new Error('Checkpoint admission did not complete.');
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (providerStarts !== 1 || String(Y.encodeStateVector(doc)) !== String(Y.encodeStateVectorFromUpdate(seed))) {
    throw new Error('Checkpoint admission restored a different shared state.');
  }
}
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
    ...(manifest ? { admissionMs: composed - start } : { seedMs: applied - start, modelMs: composed - applied }),
    mountMs: mounted - composed,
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
