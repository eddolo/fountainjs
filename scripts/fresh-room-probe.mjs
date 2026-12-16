import * as Y from 'yjs';
import { EditorView, createEditor, composeExtensions, StarterKit, getCollaborationState } from '../src/index';
import { defineStructuredAttribute } from '../src/structured-attributes';
import { createYjsCollaborationExtension, openTrustedYjsSnapshotV1 } from '../src/yjs/index';
window.probe = async (structured = false, mode = 'fresh', retain = false, edits = false, layout = false, blank = false) => {
  const paragraph = i => blank && i === 2500 ? '' : 'Paragraph ' + i;
  const bytes = mode === 'reopen'
    ? new Uint8Array(await (await fetch('/snapshot')).arrayBuffer()) : undefined;
  const content = bytes ? undefined : {
    type: 'doc',
    content: Array.from({ length: 5000 }, (_, i) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: paragraph(i) }],
    })),
  };
  crypto.randomUUID = () => '11111111-1111-4111-8111-111111111111';
  const root = document.getElementById('root');
  const fresh = bytes ? undefined : new Y.Doc();
  if (fresh) fresh.clientID = 123456789;
  const start = performance.now();
  const doc = bytes ? openTrustedYjsSnapshotV1(bytes) : fresh;
  const loaded = bytes ? performance.now() : start;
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
  if (mode === 'seed') {
    const update = Y.encodeStateAsUpdate(doc);
    let binary = '';
    for (let i = 0; i < update.length; i += 32768)
      binary += String.fromCharCode(...update.subarray(i, i + 32768));
    return btoa(binary);
  }
  const view = new EditorView(root, editor);
  const mounted = performance.now();
  // Keep dispatch time distinct from pending layout. Reading the native
  // selection during a command can otherwise flush the initial mount.
  const timings = {};
  const flush = (phase, since) => {
    if (!layout) return;
    if (!(view.dom.offsetHeight > 0)) throw Error('Missing rendered document');
    timings[phase + 'ThroughLayout'] = performance.now() - since;
  };
  flush('open', start);
  const nodes = view.dom.querySelectorAll(':scope > p');
  if (
    getCollaborationState(editor).status !== 'connected' ||
    nodes.length !== 5000 ||
    [...nodes].some((n, i) => n.textContent !== paragraph(i))
  )
    throw Error('projection mismatch ' + nodes.length);
  const update = Y.encodeStateAsUpdate(doc);
  if (bytes && (bytes.length !== update.length || bytes.some((b, i) => b !== update[i])))
    throw Error('Opening changed the shared document');
  const wire = await crypto.subtle.digest('SHA-256', update);
  const html = Array.from(new Uint8Array(wire)).join(',') + view.dom.innerHTML;
  const editStart = performance.now();
  editor.dispatch(editor.createTransaction().insertText([4999, 0], 14, '!'));
  const firstEdit = performance.now() - editStart;
  flush('firstEdit', editStart);
  let secondEdit;
  if (edits) {
    const secondStart = performance.now();
    editor.dispatch(editor.createTransaction().insertText([4999, 0], 15, '?'));
    secondEdit = performance.now() - secondStart;
    flush('secondEdit', secondStart);
  }
  const edited = view.dom.querySelectorAll(':scope > p');
  if (editor.state.doc.childCount !== 5000 || edited.length !== 5000 ||
      getCollaborationState(editor).status !== 'connected' || [...edited].some((node, i) => {
        const expected = paragraph(i) + (i === 4999 ? edits ? '!?' : '!' : '');
        return node.textContent !== expected || editor.state.doc.child(i).textContent !== expected;
      })) throw Error('edit failed');
  if (retain) window.retainedProbe = { editor, view, doc };
  return { ...(bytes && { load: loaded - start }), model: model - loaded, mount: mounted - model, total: mounted - start, ...(edits && { firstEdit, secondEdit }), ...timings, html };
};
