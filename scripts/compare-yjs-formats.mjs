// After pnpm build, run node scripts/compare-yjs-formats.mjs [dist].
// Append --sparse for the private plain-paragraph prototype instead of XML.
// Synthetic rooms only. The XML control can lose concurrent edits.
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import * as Y from 'yjs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const dist = resolve(process.argv.slice(2).find((arg) => arg !== '--sparse') ?? 'dist');
const load = (name) => import(pathToFileURL(resolve(dist, name + '.js')).href);
const core = await load('index');
const sparse = process.argv.includes('--sparse');
const control = sparse ? 'sparse' : 'xml';
const formats = {
  retained: await load('yjs'),
  [control]: sparse ? sparseExperiment(core, Y) : await load('yjs-legacy'),
};
const hash = (data) => createHash('sha256').update(data).digest('hex');
const size = 5000;
function open(adapter, document, id, content) {
  const kit = core.composeExtensions([
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    adapter.createYjsCollaborationExtension({ document, user: { id, name: id, color: '#345678' } }),
  ]);
  const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins, content });
  if (core.getCollaborationState(editor).status !== 'connected') throw Error('Connection failed');
  return editor;
}
const paragraphs = (n) => ({
  type: 'doc',
  content: Array.from({ length: n }, (_, i) => ({
    type: 'paragraph',
    content: [{ type: 'text', text: 'Paragraph ' + i }],
  })),
});
function checkMove(adapter, reverse) {
  const a = new Y.Doc(),
    b = new Y.Doc();
  a.clientID = 101;
  b.clientID = 202;
  const send = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
  const sync = () => {
    if (reverse) {
      send(b, a);
      send(a, b);
    } else {
      send(a, b);
      send(b, a);
    }
  };
  const left = open(adapter, a, 'left', paragraphs(4));
  send(a, b);
  const right = open(adapter, b, 'right');
  try {
    assert.ok(core.moveBlock(left, 0, 3));
    right.dispatch(right.createTransaction().insertText([0, 0], 0, 'X'));
    assert.equal(right.state.doc.child(0).textContent, 'XParagraph 0');
    const read = () => {
      sync();
      assert.deepEqual(left.getJSON(), right.getJSON());
      return left.state.doc.content.map((node) => node.textContent);
    };
    const moved = read();
    assert.ok(core.undoCollaboration(left));
    const undone = read();
    assert.ok(core.redoCollaboration(left));
    return { moved, undone, redone: read() };
  } finally {
    left.destroy();
    right.destroy();
    a.destroy();
    b.destroy();
  }
}
const snapshots = {},
  results = {};
for (const [name, adapter] of Object.entries(formats)) {
  const source = new Y.Doc();
  source.clientID = 123456789;
  const writer = open(adapter, source, 'writer', paragraphs(size));
  const data = (snapshots[name] = Y.encodeStateAsUpdate(source));
  results[name] = {
    bytes: data.length,
    items: Y.decodeUpdate(data).structs.length,
    hash: hash(data),
    movements: [false, true].map((reverse) => checkMove(adapter, reverse)),
    runs: [],
  };
  writer.destroy();
  source.destroy();
  const moved = ['Paragraph 1', 'Paragraph 2', 'Paragraph 3', 'XParagraph 0'];
  const undone = ['XParagraph 0', 'Paragraph 1', 'Paragraph 2', 'Paragraph 3'];
  for (const trial of results[name].movements) {
    const expected = { moved, undone, redone: moved };
    if (name === 'retained' || sparse) assert.deepEqual(trial, expected);
    if (JSON.stringify(trial) !== JSON.stringify(expected))
      console.error(name, 'failed concurrent move preservation', trial);
  }
}
const entry = resolve(dist, 'compare-formats.mjs');
const bundle = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'compare-formats',
      resolveId(id) {
        if (id === entry) return entry;
      },
      load(id) {
        if (id === entry)
          return (
            "import * as core from './index.js'; export {core}; export * as Y from 'yjs'; export * as retained from './yjs.js'; export * as xml from './yjs-legacy.js'; export " +
            open.toString() +
            (sparse
              ? ";import * as Y from 'yjs'; export const sparse = (" + sparseExperiment.toString() + ')(core,Y);'
              : '')
          );
      },
    },
  ],
  build: { write: false, lib: { entry, name: 'probe', formats: ['iife'] } },
});
const code = [bundle].flat()[0].output[0].code;
const browser = await chromium.launch();
try {
  for (let pair = 0; pair < 12; pair++)
    for (const name of pair % 2 ? [control, 'retained'] : ['retained', control]) {
      const page = await browser.newPage();
      const timer = setTimeout(() => void browser.close(), 60_000).unref();
      await page.route('**/*', (route) =>
        route.request().url().endsWith('/data')
          ? route.fulfill({ body: Buffer.from(snapshots[name]), contentType: 'application/octet-stream' })
          : route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      );
      await page.goto('https://room.invalid/');
      await page.addScriptTag({ content: code });
      const timing = await page.evaluate(
        async ({ name, size, checkSync }) => {
          const { Y, core, open } = window.probe;
          const data = new Uint8Array(await (await fetch('/data')).arrayBuffer());
          const host = document.body.appendChild(document.createElement('main'));
          const start = performance.now(),
            doc = new Y.Doc();
          Y.applyUpdate(doc, data);
          const applied = performance.now();
          const editor = open(window.probe[name], doc, 'reader');
          const ready = performance.now();
          const view = new core.EditorView(host, editor);
          const end = performance.now();
          const check = (suffix) => {
            const list = host.querySelectorAll('p');
            if (list.length !== size || editor.state.doc.childCount !== size) throw Error('Incomplete page');
            for (let i = 0; i < size; i++) {
              const wanted = 'Paragraph ' + i + (i === size - 1 ? suffix : '');
              if (list[i].textContent !== wanted || editor.state.doc.child(i).textContent !== wanted)
                throw Error('Mismatch at ' + i);
            }
          };
          check('');
          editor.dispatch(
            editor.createTransaction().insertText([size - 1, 0], ('Paragraph ' + (size - 1)).length, '!')
          );
          check('!');
          if (core.getCollaborationState(editor).status !== 'connected') throw Error('Writer disconnected');
          if (checkSync) {
            const remote = new Y.Doc();
            Y.applyUpdate(remote, data);
            const peer = open(window.probe[name], remote, 'peer');
            const exchange = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
            if (!core.moveBlock(peer, size - 1, 0)) throw Error('Peer move failed');
            const verify = (index, suffix) => {
              exchange(remote, doc);
              exchange(doc, remote);
              const expected = 'Paragraph ' + (size - 1) + suffix;
              if (
                host.querySelectorAll('p')[index]?.textContent !== expected ||
                peer.state.doc.child(index).textContent !== expected ||
                JSON.stringify(editor.getJSON()) !== JSON.stringify(peer.getJSON())
              )
                throw Error('Diverged after concurrent move or undo');
            };
            verify(0, '!');
            if (!core.undoCollaboration(peer)) throw Error('Move undo failed');
            verify(size - 1, '!');
            if (!core.redoCollaboration(peer)) throw Error('Move redo failed');
            verify(0, '!');
            if (!core.undoCollaboration(editor)) throw Error('Text undo failed');
            verify(0, '');
            if (!core.redoCollaboration(editor)) throw Error('Text redo failed');
            verify(0, '!');
            const restored = new Y.Doc();
            Y.applyUpdate(restored, Y.encodeStateAsUpdate(doc));
            const reopened = open(window.probe[name], restored, 'reopened');
            if (JSON.stringify(reopened.getJSON()) !== JSON.stringify(editor.getJSON()))
              throw Error('Saved room mismatch');
            reopened.destroy();
            restored.destroy();
            peer.destroy();
            remote.destroy();
          }
          view.destroy();
          editor.destroy();
          doc.destroy();
          return { apply: applied - start, model: ready - applied, mount: end - ready, total: end - start };
        },
        { name, size, checkSync: sparse && pair === 0 }
      );
      results[name].runs.push(timing);
      clearTimeout(timer);
      await page.close();
    }
  for (const row of Object.values(results)) {
    row.median = {};
    for (const key of Object.keys(row.runs[0])) {
      const values = row.runs
        .slice(2)
        .map((run) => run[key])
        .sort((a, b) => a - b);
      row.median[key] = +((values[4] + values[5]) / 2).toFixed(2);
    }
  }
  console.log(JSON.stringify({ size, chromium: browser.version(), bundle: hash(code), results }, null, 2));
} finally {
  await browser.close();
}

// Private synthetic experiment. Only a single seed, plain paragraphs,
// text steps and single top-level moves. Never attach to an application room.
function sparseExperiment(core, Y) {
  function adapter(doc) {
    if (
      [...doc.share.keys()].some(
        (key) => !['experiment:order', 'experiment:text', 'experiment:moves'].includes(key)
      )
    )
      throw Error('Expected an isolated experimental room');
    const initial = doc.getArray('experiment:order');
    const texts = doc.getMap('experiment:text');
    const moves = doc.getArray('experiment:moves');
    const origin = {};
    let ids, history, ctx;

    function order() {
      const result = initial.toArray();
      if (new Set(result).size !== result.length || result.length !== texts.size) throw Error('Invalid seed');
      for (const [id, anchor] of moves.toArray()) {
        const from = result.indexOf(id);
        if (from < 0) throw Error('Missing paragraph');
        result.splice(from, 1);
        const to = anchor === null ? result.length : result.indexOf(anchor);
        if (to < 0) throw Error('Missing destination');
        result.splice(to, 0, id);
      }
      return result;
    }

    function read(transaction) {
      if (transaction?.origin === origin) return;
      ids = order();
      const content = ids.map((id) => {
        const value = texts.get(id);
        if (!(value instanceof Y.Text)) throw Error('Invalid text');
        return { type: 'paragraph', content: [{ type: 'text', text: value.toString() }] };
      });
      const next = ctx.editor.state.schema.nodeFromJSON({ type: 'doc', content });
      if (!next.eq(ctx.editor.state.doc) && !ctx.applyRemoteDocument(next)) throw Error('Projection rejected');
    }

    return {
      connect(context) {
        ctx = context;
        if (!initial.length) {
          const blocks = ctx.editor.state.doc.content;
          if (
            doc.store.clients.size ||
            !blocks.every(
              (node) =>
                node.type.name === 'paragraph' &&
                node.childCount === 1 &&
                node.child(0).isText &&
                !node.child(0).marks.length &&
                node.attrs.align === 'left'
            )
          )
            throw Error('Expected a fresh synthetic document');
          ids = blocks.map((_, i) => i.toString(36));
          doc.transact(() => {
            initial.push(ids);
            blocks.forEach((node, i) => texts.set(ids[i], new Y.Text(node.textContent)));
          });
        } else read();
        history = new Y.UndoManager([texts, moves], { trackedOrigins: new Set([origin]), captureTimeout: 0 });
        doc.on('afterTransaction', read);
        ctx.setStatus('connected');
      },
      onLocalUpdate({ before, document, transaction }) {
        const [step] = transaction.steps;
        if (transaction.steps.length !== 1) throw Error('Expected one operation');
        if (step instanceof core.ReplaceTextStep) {
          const text = texts.get(ids[step.path[0]]);
          doc.transact(() => {
            if (step.to > step.from) text.delete(step.from, step.to - step.from);
            if (step.text) text.insert(step.from, step.text);
          }, origin);
          return;
        }
        const to = transaction.selection.path[0];
        const from = before.content.indexOf(document.child(to));
        if (from < 0 || from === to) throw Error('Expected a move');
        const expected = [...before.content];
        expected.splice(to, 0, ...expected.splice(from, 1));
        if (expected.length !== document.childCount || expected.some((node, i) => node !== document.child(i)))
          throw Error('Unsupported structure');
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        doc.transact(() => moves.push([[moved, ids[to + 1] ?? null]]), origin);
      },
      undo: () => !!history.undo(),
      redo: () => !!history.redo(),
      canUndo: () => history.canUndo(),
      canRedo: () => history.canRedo(),
      destroy() {
        doc.off('afterTransaction', read);
        history?.destroy();
      },
    };
  }
  return {
    createYjsCollaborationExtension: ({ document }) =>
      core.createCollaborationExtension({ adapter: () => adapter(document) }),
  };
}
