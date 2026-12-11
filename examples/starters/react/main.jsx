import React, { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StarterKit, setContent } from 'fountainjs-editor';
import { encodeFountainDocument, migrateFountainDocument } from 'fountainjs-editor/migrations';
import { FountainComposer, useFountain } from 'fountainjs-editor/react';
import 'fountainjs-editor/styles.css';

const content = { type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text: 'Edit this paragraph and try the toolbar.' }] },
] };

function App() {
  const [snapshot, setSnapshot] = useState(content);
  const [fileStatus, setFileStatus] = useState('');
  const lastOpen = useRef(0);
  const editor = useFountain({
    schema: StarterKit.schema,
    plugins: StarterKit.plugins,
    content,
    onUpdate: state => setSnapshot(state.doc.toJSON()),
  });

  function downloadDocument() {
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
      setFileStatus('Could not download the document. ' + error.message);
    }
  }

  async function openDocument({ currentTarget: input }) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    const request = ++lastOpen.current;
    const before = editor.state.doc;
    setFileStatus('Opening ' + file.name + '…');
    try {
      const { envelope } = migrateFountainDocument(JSON.parse(await file.text()));
      if (request !== lastOpen.current) return;
      const document = editor.state.schema.nodeFromJSON(envelope.document);
      if (editor.state.doc !== before) throw new Error('The editor changed while reading the file.');
      if (!document.eq(before) && !setContent(editor, document)) throw new Error('The editor rejected this document.');
      setFileStatus('Opened ' + file.name + '.');
    } catch (error) {
      if (request === lastOpen.current) setFileStatus('Could not open the document. ' + error.message);
    }
  }

  return <main>
    <h1>FountainJS with React</h1>
    <div className="document-files">
      <button type="button" onClick={downloadDocument}>Download document</button>
      <label>Open document <input type="file" accept=".json,application/json" onChange={openDocument} /></label>
    </div>
    <p id="file-status" role="status">{fileStatus}</p>
    <FountainComposer editor={editor} ariaLabel="Starter editor" />
    <details>
      <summary>Document JSON</summary>
      <pre>{JSON.stringify(snapshot, null, 2)}</pre>
    </details>
  </main>;
}

createRoot(document.querySelector('#root')).render(<StrictMode><App /></StrictMode>);
