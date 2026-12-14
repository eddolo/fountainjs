import * as Y from 'yjs';
import { EditorView, createEditor, composeExtensions, StarterKit, getCollaborationState } from '../src/index';
import { defineStructuredAttribute } from '../src/structured-attributes';
import { createYjsCollaborationExtension } from '../src/yjs/index';
window.probe = async (structured = false) => {
  const content = {
    type: 'doc',
    content: Array.from({ length: 5000 }, (_, i) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Paragraph ' + i }],
    })),
  };
  crypto.randomUUID = () => '11111111-1111-4111-8111-111111111111';
  const doc = new Y.Doc(),
    root = document.getElementById('root');
  doc.clientID = 123456789;
  const start = performance.now();
  const kit = composeExtensions([
    ...StarterKit.extensions.filter((e) => e.name !== 'history'),
    createYjsCollaborationExtension({
      document: doc, user: { id: 'test', name: 'Test', color: '#555555' },
      structuredAttributes: structured ? {
        definitions: [defineStructuredAttribute({ nodeType: 'image_super', attribute: 'config', root: 'object' })],
      } : undefined,
    }),
  ]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content });
  const model = performance.now();
  const view = new EditorView(root, editor);
  const mounted = performance.now();
  const nodes = view.dom.querySelectorAll(':scope > p');
  if (
    getCollaborationState(editor).status !== 'connected' ||
    nodes.length !== 5000 ||
    [...nodes].some((n, i) => n.textContent !== 'Paragraph ' + i)
  )
    throw Error('projection mismatch ' + nodes.length);
  const wire = await crypto.subtle.digest('SHA-256', Y.encodeStateAsUpdate(doc));
  const html = Array.from(new Uint8Array(wire)).join(',') + view.dom.innerHTML;
  editor.dispatch(editor.createTransaction().insertText([4999, 0], 14, '!'));
  if (view.dom.lastElementChild.textContent !== 'Paragraph 4999!') throw Error('edit failed');
  return { model: model - start, mount: mounted - model, total: mounted - start, html };
};
