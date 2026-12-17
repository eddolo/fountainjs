import * as Y from 'yjs';
import { Decoration, Plugin, EditorView, createEditor, composeExtensions, StarterKit, getCollaborationState } from '../src/index';
import { defineStructuredAttribute } from '../src/structured-attributes';
import { createYjsCollaborationExtension, openTrustedYjsSnapshotV1 } from '../src/yjs/index';
window.probe = async (structured = false, mode = 'fresh', retain = false, edits = false, layout = false, blank = false, highlights = false, deleted = false, wideClient = false) => {
  const paragraph = i => blank && i === 2500 ? '' : 'Paragraph ' + i;
  const bytes = mode === 'trusted' || mode === 'stock'
    ? new Uint8Array(await (await fetch('/snapshot')).arrayBuffer()) : undefined;
  const content = bytes ? undefined : {
    type: 'doc',
    content: Array.from({ length: 5000 }, (_, i) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: paragraph(i) }],
    })),
  };
  if (deleted) content.content.splice(2500, 0, { type: 'paragraph', content: [{ type: 'text', text: 'Remove this draft' }] });
  crypto.randomUUID = () => '11111111-1111-4111-8111-111111111111';
  const root = document.getElementById('root');
  const fresh = bytes ? undefined : new Y.Doc();
  if (fresh) fresh.clientID = wideClient ? 4294967295 : 123456789;
  const profile = window.roomProfile && mode !== 'seed';
  if (profile) console.profile('replay');
  const start = performance.now();
  const doc = mode === 'stock' ? new Y.Doc() : bytes ? openTrustedYjsSnapshotV1(bytes) : fresh;
  if (mode === 'stock') Y.applyUpdate(doc, bytes);
  const loaded = bytes ? performance.now() : start;
  if (profile) { console.profileEnd('replay'); console.profile('model'); }
  // Isolated benchmark only. Give the reopening writer a stable identity
  // distinct from the seed so equivalent edits have comparable Yjs bytes.
  if (bytes) doc.clientID = 987654321;
  const kit = composeExtensions([
    ...StarterKit.extensions.filter((e) => e.name !== 'history'),
    createYjsCollaborationExtension({
      document: doc, user: { id: 'test', name: 'Test', color: '#555555' },
      structuredAttributes: structured ? {
        definitions: [defineStructuredAttribute({ nodeType: 'image_super', attribute: 'config', root: 'object' })],
      } : undefined,
    }),
  ]);
  const plugins = [...kit.plugins];
  if (highlights) plugins.push(new Plugin({ props: { decorations(state) {
    let start = 1;
    const ranges = [];
    state.doc.content.forEach((node, i) => {
      if (i % 5 === 4) ranges.push(Decoration.inline(start, start + 9, { class: 'search-match' }));
      start += node.nodeSize;
    });
    return ranges;
  } } }));
  const editor = createEditor({ schema: kit.schema, plugins, content });
  const model = performance.now();
  if (profile) { console.profileEnd('model'); console.profile('mount'); }
  if (mode === 'seed') {
    if (deleted) {
      editor.dispatch(editor.createTransaction().replaceNode([2500]));
      if (editor.state.doc.childCount !== 5000 || getCollaborationState(editor).status !== 'connected')
        throw Error('Seed deletion failed');
    }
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
  if (profile) console.profileEnd('mount');
  if (profile && layout) console.profile('layout');
  flush('open', start);
  if (profile && layout) console.profileEnd('layout');
  const nodes = view.dom.querySelectorAll(':scope > p');
  const verifyHighlights = () => {
    if (!highlights) return;
    const marks = view.dom.querySelectorAll('.search-match');
    if (marks.length !== 1000 || [...marks].some((mark, i) =>
      mark.textContent !== 'Paragraph' || mark.closest('p')?.dataset.fountainPath !== String(i * 5 + 4)))
      throw Error('Incorrect search highlights');
  };
  verifyHighlights();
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
  if (profile && edits) console.profile('firstEdit');
  const editStart = performance.now();
  editor.dispatch(editor.createTransaction().insertText([4999, 0], 14, '!'));
  const firstEdit = performance.now() - editStart;
  flush('firstEdit', editStart);
  let secondEdit;
  if (edits) {
    if (profile) {
      console.profileEnd('firstEdit');
      console.profile('secondEdit');
    }
    const secondStart = performance.now();
    editor.dispatch(editor.createTransaction().insertText([4999, 0], 15, '?'));
    secondEdit = performance.now() - secondStart;
    flush('secondEdit', secondStart);
    if (profile) console.profileEnd('secondEdit');
  }
  const edited = view.dom.querySelectorAll(':scope > p');
  verifyHighlights();
  if (editor.state.doc.childCount !== 5000 || edited.length !== 5000 ||
      getCollaborationState(editor).status !== 'connected' || [...edited].some((node, i) => {
        const expected = paragraph(i) + (i === 4999 ? edits ? '!?' : '!' : '');
        return node.textContent !== expected || editor.state.doc.child(i).textContent !== expected;
      })) throw Error('edit failed');
  if (retain) window.retainedProbe = { editor, view, doc };
  // Hash after all timed edits. Text equality alone misses style, identity
  // and retained history differences, even with identical rendered paragraphs.
  const hash = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const encoder = new TextEncoder();
  const afterEdit = {
    wire: await hash(Y.encodeStateAsUpdate(doc)),
    model: await hash(encoder.encode(JSON.stringify(editor.state.doc.toJSON()))),
    dom: await hash(encoder.encode(view.dom.innerHTML)),
  };
  return { ...(bytes && { load: loaded - start }), model: model - loaded, mount: mounted - model, total: mounted - start, ...(edits && { firstEdit, secondEdit }), ...timings, html, afterEdit };
};
