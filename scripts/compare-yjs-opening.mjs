// Run after building the library. No server, provider or external room required.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import * as Y from 'yjs';

const verified = process.argv.includes('--verified');
const mount = process.argv.includes('--mount');
const cache = process.argv.includes('--string-cache');
if (verified && cache) throw Error('Choose either checkpoint verification or V1 decoder comparison.');
const dist = resolve(process.argv.slice(2).find(arg => !['--verified', '--mount', '--string-cache'].includes(arg)) ?? 'dist');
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
if (cache) snapshots.cached = snapshots.v1;
const schemaVersion = 'opening-1';
const checkpoint = verified && await (await load('yjs-room.js')).captureRetainedCheckpoint(source, author.state.schema, schemaVersion);
if (verified) snapshots.bound = snapshots.supplied = checkpoint.update;
const order = n => cache ? (n % 2 ? ['cached', 'v1'] : ['v1', 'cached']) : verified ? (n % 2 ? ['bound', 'supplied'] : ['supplied', 'bound']) : n % 2 ? ['v2', 'v1'] : ['v1', 'v2'];
const pairs = 12;
const encoding = { v1: [], v2: [] };
if (!verified && !cache) for (let i = 0; i < pairs; i++) for (const format of order(i)) {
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
      if (id === entry) return "export * as Y from 'yjs'; export * as core from './index.js'; export * as extension from './yjs.js';"
        + (verified ? "export * as room from './yjs-room.js';" : '');
    },
  }],
  build: { write: false, lib: { entry, name: 'probe', formats: ['iife'] } },
});
const code = [bundle].flat()[0].output[0].code;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const browser = await chromium.launch();
const runs = Object.fromEntries(order(0).map(key => [key, []]));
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
    runs[format].push(await page.evaluate(async ({ format, size, mount, compareBytes, checkPeer, manifest, schemaVersion }) => {
      const { Y, core, extension } = window.probe;
      // Diagnostic only. Each decoder owns its slots and the snapshot is immutable.
      // A slot collision must compare all bytes before skipping a V1 string.
      class CachedDecoder extends Y.UpdateDecoderV1 {
        slots = new Array(256);
        readString() {
          const decoder = this.restDecoder, bytes = decoder.arr, start = decoder.pos, length = bytes[start];
          // Delegate multi-byte lengths, empty strings and malformed input to Yjs.
          if (!(length > 0 && length < 128 && start + length < bytes.length)) return super.readString();
          const offset = start + 1;
          const slot = (length * 31 ^ bytes[offset] ^ bytes[start + length] * 7 ^ bytes[offset + (length >> 1)]) & 255;
          const previous = this.slots[slot];
          if (previous?.length === length) {
            let i = 0;
            while (i < length && bytes[offset + i] === bytes[previous.offset + i]) i++;
            if (i === length) {
              decoder.pos = offset + length;
              return previous.value;
            }
          }
          const value = super.readString();
          this.slots[slot] = { length, offset, value };
          return value;
        }
      }
      const open = (document, id, custom) => {
        const kit = core.composeExtensions([...core.StarterKit.extensions.filter(e => e.name !== 'history'),
          custom ?? extension.createYjsCollaborationExtension({ document, user: { id, name: id, color: '#355577' } })]);
        const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins });
        if (!custom && core.getCollaborationState(editor).status !== 'connected') throw Error('Join failed');
        return editor;
      };
      const bytes = async name => new Uint8Array(await (await fetch('/' + name)).arrayBuffer());
      const input = await bytes(format);
      let doc, editor, applied;
      const start = performance.now();
      if (manifest) {
        const { room } = window.probe;
        const reference = { key: 'probe', epoch: '00000000-0000-4000-8000-000000000001', protocol: 'retained', revision: 1 };
        const offer = { ...reference, room: manifest.room, identity: manifest.roomId };
        const snapshot = { ...reference, phase: 'active', checkpoint: { manifest, update: input } };
        let accepted = false, connected = 0;
        const bind = lease => {
          if (Object.keys(offer).some(key => lease[key] !== offer[key])) throw Error('Wrong lease');
          accepted = true;
          return snapshot;
        };
        const user = { id: 'reader', name: 'reader', color: '#355577' };
        const provider = { connect() { if (!accepted) throw Error('Early transport'); connected++; } };
        if (format === 'bound') {
          const bound = await room.openYjsRoom({
            schema: new core.Schema(core.StarterKit.schema), schemaVersion,
            expected: { key: reference.key, protocol: reference.protocol }, open: () => offer, admit: bind,
          });
          doc = bound.document;
          editor = open(doc, user.id, bound.createExtension({ user, provider }));
        } else {
          doc = new Y.Doc();
          editor = open(doc, user.id, extension.createYjsCollaborationExtension({
            document: doc, user, provider,
            admission: { schemaVersion, load: () => snapshot, authority: { key: reference.key, bind } },
          }));
        }
        while (core.getCollaborationState(editor).status !== 'connected') {
          const state = core.getCollaborationState(editor);
          if (state.status === 'error') throw state.error;
          if (performance.now() - start > 30000) throw Error('Join timeout');
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (connected !== 1) throw Error('Expected one provider connection');
      } else {
        doc = new Y.Doc();
        if (format === 'cached') Y.applyUpdateV2(doc, input, null, CachedDecoder);
        else (format === 'v1' ? Y.applyUpdate : Y.applyUpdateV2)(doc, input);
        applied = performance.now();
        editor = open(doc, 'reader');
      }
      const ready = performance.now();
      const timings = manifest ? { total: ready - start } : { apply: applied - start, model: ready - applied, total: ready - start };
      let view;
      if (mount) {
        const host = document.querySelector('main');
        view = new core.EditorView(host, editor);
        const mounted = performance.now();
        const height = host.offsetHeight;
        const laidOut = performance.now();
        timings.view = mounted - ready;
        timings.layout = laidOut - mounted;
        timings.throughLayout = laidOut - start;
        const paragraphs = host.querySelectorAll('p');
        if (!height || paragraphs.length !== size || !Array.from(paragraphs).every((p, i) => p.textContent === 'Paragraph ' + i)) {
          throw Error('Incomplete rendered document');
        }
      }
      if (editor.state.doc.childCount !== size || !editor.state.doc.content.every((n, i) => n.textContent === 'Paragraph ' + i)) {
        throw Error('Incomplete document');
      }
      if (compareBytes) {
        const output = Y.encodeStateAsUpdate(doc);
        if (output.length !== input.length || !input.every((byte, i) => output[i] === byte)) throw Error('Room bytes changed');
      }
      const last = size - 1, tail = 'Paragraph ' + last;
      editor.dispatch(editor.createTransaction().insertText([last, 0], tail.length, '!'));
      if (editor.state.doc.child(last).textContent !== tail + '!') throw Error('First edit failed');
      if (mount && document.querySelectorAll('main p')[last]?.textContent !== tail + '!') throw Error('First edit missing in view');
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
      view?.destroy();
      editor.destroy();
      doc.destroy();
      return timings;
    }, { format, size, mount, compareBytes: cache, checkPeer: i === 0, manifest: checkpoint?.manifest, schemaVersion }));
    await page.close();
  }
  const median = samples => {
    const sorted = samples.slice(2).sort((a, b) => a - b);
    return (sorted[4] + sorted[5]) / 2;
  };
  const summary = {};
  for (const format of order(0)) {
    summary[format] = { bytes: snapshots[format].length, sha256: hash(snapshots[format]), encodeNodeMs: verified || cache ? undefined : median(encoding[format]) };
    for (const key of Object.keys(runs[format][0])) summary[format][key + 'Ms'] = median(runs[format].map(run => run[key]));
  }
  console.log(JSON.stringify({ size, chromium: browser.version(), node: process.version, bundle: hash(code), summary, encoding: verified || cache ? undefined : encoding, runs }, null, 2));
} finally { await browser.close(); }
