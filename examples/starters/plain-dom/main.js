import {
  EditorView, StarterKit, composeExtensions, createEditor, defineExtension, insertNode, redo, setContent, undo,
} from 'fountainjs-editor';
import { encodeFountainDocument, migrateFountainDocument } from 'fountainjs-editor/migrations';
import 'fountainjs-editor/styles.css';

const callout = defineExtension({
  name: 'starter-callout',
  nodes: {
    callout: {
      group: 'block',
      content: 'inline*',
      parseDOM: [{ tag: 'aside[data-callout]' }],
      toDOM: () => ['aside', { 'data-callout': '' }, 0],
    },
  },
});

const kit = composeExtensions([...StarterKit.extensions, callout]);
const content = { type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text: 'Edit this paragraph, then add a callout.' }] },
] };
const output = document.querySelector('#document-json');
const showDocument = doc => { output.textContent = JSON.stringify(doc.toJSON(), null, 2); };
const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content, onUpdate: state => showDocument(state.doc) });
const view = new EditorView(document.querySelector('#editor'), editor, { ariaLabel: 'Starter editor' });
showDocument(editor.state.doc);

document.querySelector('#callout').addEventListener('click', () => {
  const { schema } = editor.state;
  if (insertNode(editor, schema.node('callout', {}, [schema.text('Write your callout here.')]))) view.focus();
});
document.querySelector('#undo').addEventListener('click', () => { if (undo(editor)) view.focus(); });
document.querySelector('#redo').addEventListener('click', () => { if (redo(editor)) view.focus(); });

const fileStatus = document.querySelector('#file-status');
document.querySelector('#download').addEventListener('click', () => {
  try {
    const envelope = encodeFountainDocument(editor.getJSON());
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'fountain-document.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  } catch (error) {
    fileStatus.textContent = 'Could not download the document. ' + error.message;
  }
});

let lastOpen = 0;
document.querySelector('#open').addEventListener('change', async ({ currentTarget: input }) => {
  const file = input.files[0];
  if (!file) return;
  input.value = '';
  const request = ++lastOpen;
  const before = editor.state.doc;
  fileStatus.textContent = 'Opening ' + file.name + '…';
  try {
    const { envelope } = migrateFountainDocument(JSON.parse(await file.text()));
    if (request !== lastOpen) return;
    const document = editor.state.schema.nodeFromJSON(envelope.document);
    if (editor.state.doc !== before) throw new Error('The editor changed while reading the file.');
    if (!document.eq(before) && !setContent(editor, document)) throw new Error('The editor rejected this document.');
    fileStatus.textContent = 'Opened ' + file.name + '.';
  } catch (error) {
    if (request === lastOpen) fileStatus.textContent = 'Could not open the document. ' + error.message;
  }
});

if (import.meta.hot) import.meta.hot.dispose(() => {
  view.destroy();
  editor.destroy();
});
