// Run after building the library. No server, provider or external room required.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import * as Y from 'yjs';

const dist = resolve(process.argv[2] ?? 'dist');
const size = 5000;
const load = file => import(pathToFileURL(resolve(dist, file)).href);
const core = await load('index.js');
const extension = await load('yjs.js');
const source = new Y.Doc();
const kit = core.composeExtensions([...core.StarterKit.extensions.filter(e => e.name !== 'history'),
  extension.createYjsCollaborationExtension({ document: source, user: { id: 'source', name: 'Source', color: '#355577' } })]);
const author = core.createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
  type: 'doc', content: Array.from({ length: size }, (_, i) => ({
    type: 'paragraph', content: [{ type: 'text', text: 'Paragraph ' + i }],
  })),
} });
if (core.getCollaborationState(author).status !== 'connected') throw Error('Room seed failed');
const formats = { v1: Y.encodeStateAsUpdate, v2: Y.encodeStateAsUpdateV2 };
const snapshots = { v1: formats.v1(source), v2: formats.v2(source) };
const order = n => n % 2 ? ['v2', 'v1'] : ['v1', 'v2'];
const pairs = 12;
const encoding = { v1: [], v2: [] };
for (let i = 0; i < pairs; i++) for (const format of order(i)) {
  const start = performance.now();
  const bytes = formats[format](source);
  encoding[format].push(performance.now() - start);
  if (!Buffer.from(bytes).equals(snapshots[format])) throw Error('Seed changed during measurement');
}
author.destroy();
source.destroy();

const entry = resolve(dist, 'opening-probe.mjs');
const bundle = await build({
  configFile: false, logLevel: 'error',
  plugins: [{
    name: 'opening-probe',
    resolveId(id) { if (id === entry) return entry; },
    load(id) {
      if (id === entry) return "export * as Y from 'yjs'; export * as core from './index.js'; export * as extension from './yjs.js';";
    },
  }],
  build: { write: false, lib: { entry, name: 'probe', formats: ['iife'] } },
});
const code = [bundle].flat()[0].output[0].code;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const browser = await chromium.launch();
const runs = { v1: [], v2: [] };
try {
  for (let i = 0; i < pairs; i++) for (const format of order(i)) {
    const page = await browser.newPage();
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname;
      return path === '/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' })
        : route.fulfill({ contentType: 'application/octet-stream', body: Buffer.from(snapshots[path.slice(1)]) });
    });
    await page.goto('https://room.invalid/');
    await page.addScriptTag({ content: code });
    runs[format].push(await page.evaluate(async ({ format, size, checkPeer }) => {
      const { Y, core, extension } = window.probe;
      const open = (document, id) => {
        const kit = core.composeExtensions([...core.StarterKit.extensions.filter(e => e.name !== 'history'),
          extension.createYjsCollaborationExtension({ document, user: { id, name: id, color: '#355577' } })]);
        const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins });
        if (core.getCollaborationState(editor).status !== 'connected') throw Error('Join failed');
        return editor;
      };
      const bytes = async name => new Uint8Array(await (await fetch('/' + name)).arrayBuffer());
      const input = await bytes(format);
      const doc = new Y.Doc();
      const start = performance.now();
      (format === 'v1' ? Y.applyUpdate : Y.applyUpdateV2)(doc, input);
      const applied = performance.now();
      const editor = open(doc, 'reader');
      const ready = performance.now();
      if (editor.state.doc.childCount !== size || !editor.state.doc.content.every((n, i) => n.textContent === 'Paragraph ' + i)) {
        throw Error('Incomplete document');
      }
      const last = size - 1, tail = 'Paragraph ' + last;
      editor.dispatch(editor.createTransaction().insertText([last, 0], tail.length, '!'));
      if (editor.state.doc.child(last).textContent !== tail + '!') throw Error('First edit failed');
      if (checkPeer) {
        const remote = new Y.Doc();
        Y.applyUpdate(remote, await bytes('v1'));
        const peer = open(remote, 'peer');
        const sync = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
        peer.dispatch(peer.createTransaction().insertText([0, 0], 0, 'A'));
        sync(remote, doc);
        sync(doc, remote);
        const verify = suffix => {
          if (editor.state.doc.child(0).textContent !== 'AParagraph 0' || editor.state.doc.child(last).textContent !== tail + suffix
            || JSON.stringify(editor.getJSON()) !== JSON.stringify(peer.getJSON())) throw Error('Peer divergence');
        };
        verify('!');
        if (!core.undoCollaboration(editor)) throw Error('Author undo failed');
        sync(doc, remote);
        verify('');
        peer.destroy();
        remote.destroy();
      }
      editor.destroy();
      doc.destroy();
      return { apply: applied - start, model: ready - applied, total: ready - start };
    }, { format, size, checkPeer: i === 0 }));
    await page.close();
  }
  const median = samples => {
    const sorted = samples.slice(2).sort((a, b) => a - b);
    return (sorted[4] + sorted[5]) / 2;
  };
  const summary = {};
  for (const format of order(0)) {
    summary[format] = { bytes: snapshots[format].length, sha256: hash(snapshots[format]), encodeNodeMs: median(encoding[format]) };
    for (const key of ['apply', 'model', 'total']) summary[format][key + 'Ms'] = median(runs[format].map(run => run[key]));
  }
  console.log(JSON.stringify({ size, chromium: browser.version(), node: process.version, bundle: hash(code), summary, encoding, runs }, null, 2));
} finally { await browser.close(); }
