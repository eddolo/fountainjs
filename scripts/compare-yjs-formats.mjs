// Use --build on a clean checkout to attribute the runtime to a Git commit.
// Existing builds are identified by content only, never by the checkout's HEAD.
// Append --sparse for the private paragraph prototype instead of XML.
// --chapters adds a centered heading every 100 blocks and bold every tenth block.
// --formatted seeds every paragraph with bold text.
// --trusted-v1 compares stock V1 with the public trusted loader using identical bytes.
// --sparse --tiptap=<fixture directory> adds the pinned Tiptap control for plain or --formatted rooms.
// --layout also measures through synchronous browser layout before and after the edit.
// Synthetic rooms only. The XML control can lose concurrent edits.
// --sparse --layout --manuscript=local.epub compares the imported spine bodies.
// --baseline=earlier/dist --layout compares two retained builds on identical V1 bytes.
// Synthetic rooms also exchange edits between builds. Add --manuscript=local.epub for a book.
// Add --trusted-v1 to use each build's trusted loader on identical V1 bytes.
import { sparseExperiment, sparseSource } from './sparse-paragraph-experiment.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { seedOpeningRoom } from './fixtures/yjs-opening-seed.mjs';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import * as Y from 'yjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const dist = resolve(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'dist');
const repo = fileURLToPath(new URL('../', import.meta.url));
const hash = (data) => createHash('sha256').update(data).digest('hex');
function cleanRevision() {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  if (git('status', '--porcelain')) throw Error('--build requires a clean checkout.');
  return git('rev-parse', 'HEAD');
}
function runtimeHash(directory) {
  const modules = readdirSync(directory).filter(name => name.endsWith('.js')).sort();
  return hash(JSON.stringify(modules.map(name => [name, hash(readFileSync(resolve(directory, name)))])));
}
let fountainCommit = null;
if (process.argv.includes('--build')) {
  if (dist !== resolve(repo, 'dist')) throw Error('--build requires this checkout’s dist directory.');
  fountainCommit = cleanRevision();
  // Keep stdout reserved for the machine-readable comparison.
  execSync('pnpm build', { cwd: repo, stdio: ['ignore', 2, 2] });
  assert.equal(cleanRevision(), fountainCommit, 'Source changed during build');
}
const fountainRuntime = runtimeHash(dist);
const load = (name) => import(pathToFileURL(resolve(dist, name + '.js')).href);
const core = await load('index');
// Encode before opening a fresh page so neither decoder gets a warm-up.
const v2 = process.argv.includes('--v2');
const layout = process.argv.includes('--layout');
const snapshot = (data) => {
  if (!v2) return data;
  const encoded = Y.convertUpdateFormatV1ToV2(data);
  assert.deepEqual(Y.convertUpdateFormatV2ToV1(encoded), data);
  return encoded;
};
const decode = v2 ? Y.decodeUpdateV2 : Y.decodeUpdate;
const sparse = process.argv.includes('--sparse');
const trusted = process.argv.includes('--trusted-v1');
if (trusted && (sparse || v2)) throw Error('Use --trusted-v1 with retained V1 rooms only');
const chapters = process.argv.includes('--chapters');
const formatted = process.argv.includes('--formatted');
const fixture = process.argv.find((arg) => arg.startsWith('--tiptap='))?.slice('--tiptap='.length);
if (fixture && (!(sparse || trusted) || chapters))
  throw Error('Three-way comparison requires --sparse or --trusted-v1 with plain or bold paragraphs');
const tipEntry = fixture && resolve(fixture, 'tiptap-probe.mjs');
const baseline = process.argv.find(arg => arg.startsWith('--baseline='))?.slice('--baseline='.length);
const baselineRuntime = baseline && runtimeHash(baseline);
if (baseline && (sparse || fixture || v2))
  throw Error('Use --baseline only for a retained V1 comparison.');
const control = baseline ? 'baseline' : trusted ? 'trusted' : sparse ? 'sparse' : 'xml';
const formats = {
  retained: await load('yjs'),
  ...(!trusted && !baseline && { [control]: sparse ? sparseExperiment(core, Y) : await load('yjs-legacy') }),
};
const manuscript = process.argv.find(arg => arg.startsWith('--manuscript='))?.slice('--manuscript='.length);
let body, proof, extensions = [];
function canonical(model) {
  return JSON.stringify(model, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}
if (manuscript) {
  if (!(sparse || baseline) || !layout || fixture || chapters || formatted) throw Error('Use --sparse or --baseline with --layout and a manuscript');
  const { EPUBChapterExtension, importEPUB } = await load('epub');
  extensions = [core.HTMLAnchorExtension, (await load('pages')).PagesExtension];
  const kit = core.composeExtensions([...core.StarterKit.extensions, ...extensions, EPUBChapterExtension]);
  const result = importEPUB(readFileSync(manuscript), new core.Schema(kit.schema));
  body = { type: 'doc', content: result.document.content.flatMap(chapter => chapter.toJSON().content) };
  // Choose a real prose leaf near the end. Keep both expected models outside the timed work.
  const edited = structuredClone(body);
  const index = edited.content.findLastIndex(n => n.type === 'paragraph' && n.content?.some(c => c.text));
  if (index < 0) throw Error('No manuscript paragraph for the edit');
  const leaf = edited.content[index].content.findLastIndex(c => c.text);
  const target = edited.content[index].content[leaf];
  const offset = target.text.length;
  target.text += '!';
  proof = { index, leaf, offset, issues: result.issues.length, before: hash(canonical(body)), after: hash(canonical(edited)) };
}
const size = body?.content.length ?? 5000;
function open(adapter, document, id, content, extra = []) {
  const kit = core.composeExtensions([
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    ...extra,
    adapter.createYjsCollaborationExtension({ document, user: { id, name: id, color: '#345678' } }),
  ]);
  const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins, content });
  if (core.getCollaborationState(editor).status !== 'connected') throw Error('Connection failed');
  return editor;
}
const paragraphs = (n, strong = 'strong') => ({
  type: 'doc',
  content: Array.from({ length: n }, (_, i) => ({
    ...(chapters && i % 100 === 0
      ? { type: 'heading', attrs: { level: 2, align: 'center' } }
      : { type: 'paragraph' }),
    content: [
      {
        type: 'text',
        text: 'Paragraph ' + i,
        ...(formatted || (chapters && i % 10 === 0) ? { marks: [{ type: strong }] } : {}),
      },
    ],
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
  const writer = seedOpeningRoom(source, () => open(adapter, source, 'writer', body ?? paragraphs(size), extensions));
  const data = (snapshots[name] = snapshot(Y.encodeStateAsUpdate(source)));
  results[name] = {
    bytes: data.length,
    items: decode(data).structs.length,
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
if (trusted || baseline) {
  snapshots[control] = snapshots.retained;
  const { bytes, items, hash } = results.retained;
  results[control] = { bytes, items, hash, runs: [] };
}
async function bundleEditor(directory) {
  const entry = resolve(directory, 'compare-formats.mjs');
  const bundle = await build({
    configFile: false,
    ...(fixture && { resolve: { dedupe: ['yjs'] } }),
    logLevel: 'error',
    plugins: [
      {
        name: 'compare-formats',
        resolveId(id) {
          if (id === entry) return entry;
          if (fixture && id === 'virtual:tip') return tipEntry;
        },
        load(id) {
          if (fixture && id === tipEntry)
            return `
            import { Editor } from '@tiptap/core';
            import TipKit from '@tiptap/starter-kit';
            import Collaboration from '@tiptap/extension-collaboration';
            export function tip(element,document){
              return new Editor({element,extensions:[TipKit.configure({history:false}),Collaboration.configure({document})]});
            }`;
          if (id === entry)
            return (
              (fixture ? "export {tip} from 'virtual:tip';" : '') +
              "import * as core from './index.js'; export {core}; export * as Y from 'yjs'; export * as retained from './yjs.js'; export * as xml from './yjs-legacy.js'; export " +
              open.toString() +
              (manuscript ? "; import {PagesExtension} from './pages.js'; export const extra = [core.HTMLAnchorExtension, PagesExtension]; export " + canonical.toString() : '') +
              (sparse
                ? ";import * as Y from 'yjs'; export const sparse = " + sparseSource() + ';'
                : '')
            );
        },
      },
    ],
    build: { write: false, lib: { entry, name: 'probe', formats: ['iife'] } },
  });
  return [bundle].flat()[0].output[0].code;
}
const code = await bundleEditor(dist);
const previous = baseline && await bundleEditor(baseline);
if (previous === code) throw Error('Expected distinct editor builds');
const browser = await chromium.launch();
try {
  if (fixture) {
    assert.equal(createRequire(import.meta.url)('yjs/package.json').version, '13.6.32');
    const versions = Object.fromEntries(
      ['@tiptap/core', '@tiptap/extension-collaboration', '@tiptap/starter-kit', '@tiptap/pm', 'yjs'].map(
        (name) => [
          name,
          JSON.parse(readFileSync(resolve(fixture, 'node_modules', name, 'package.json'), 'utf8')).version,
        ]
      )
    );
    for (const [name, version] of Object.entries(versions))
      assert.equal(version, name === 'yjs' ? '13.6.32' : '2.27.3');
    const page = await browser.newPage();
    await page.addScriptTag({ content: code });
    const data = (snapshots.tiptap = snapshot(Uint8Array.from(
      await page.evaluate((content) => {
        const { Y, tip } = window.probe;
        const doc = new Y.Doc();
        doc.clientID = 123456789;
        const editor = tip(document.body.appendChild(document.createElement('main')), doc);
        if (!editor.commands.setContent(content)) throw Error('Tiptap seed failed');
        const data = Array.from(Y.encodeStateAsUpdate(doc));
        editor.destroy();
        doc.destroy();
        return data;
      }, paragraphs(size, 'bold'))
    )));
    await page.close();
    results.tiptap = {
      versions,
      bytes: data.length,
      items: decode(data).structs.length,
      hash: hash(data),
      runs: [],
    };
  }
  const order = (pair) => {
    const base = pair % 2 ? [control, 'retained'] : ['retained', control];
    if (fixture) base.splice(pair % 3, 0, 'tiptap');
    return base;
  };
  for (let pair = 0; pair < 12; pair++)
    for (const name of order(pair)) {
      const page = await browser.newPage();
      const timer = setTimeout(() => void browser.close(), 60_000).unref();
      await page.route('**/*', (route) =>
        route.request().url() === 'https://room.invalid/data'
          ? route.fulfill({ body: Buffer.from(snapshots[name]), contentType: 'application/octet-stream' })
          : route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      );
      await page.goto('https://room.invalid/');
      await page.addScriptTag({ content: name === 'baseline' ? previous : code });
      // Isolate both Yjs runtimes. Only serialized bytes may cross the frame
      // boundary. Keep the first warmup's existing same-build verification.
      const mixed = !!baseline && !manuscript && pair === 1;
      if (mixed) {
        await page.evaluate(() => {
          document.body.appendChild(document.createElement('iframe')).hidden = true;
        });
        await page.mainFrame().childFrames()[0].addScriptTag({ content: name === 'baseline' ? code : previous });
      }
      if (manuscript) await page.addStyleTag({ path: resolve(dist, 'styles.css') });
      const timing = await page.evaluate(
        async ({ name, size, formatted, chapters, v2, layout, proof, checkSync, trustedOpen, mixed }) => {
          const { Y, core, open } = window.probe;
          const data = new Uint8Array(await (await fetch('/data')).arrayBuffer());
          const host = document.body.appendChild(document.createElement('main'));
          const adapter = window.probe[name === 'trusted' || name === 'baseline' ? 'retained' : name];
          const rendering = {};
          const measureLayout = (since, mounted, phase) => {
            if (!layout) return;
            if (!(host.offsetHeight > 0)) throw Error('Missing rendered document');
            const end = performance.now();
            rendering[phase + 'Layout'] = end - mounted;
            rendering[phase + 'ThroughLayout'] = end - since;
          };
          const verifyOpening = () => {
            if (!trustedOpen && !window.probe.tip) return;
            const encoded = v2 ? Y.encodeStateAsUpdateV2(doc) : Y.encodeStateAsUpdate(doc);
            if (encoded.length !== data.length || !encoded.every((byte, i) => byte === data[i]))
              throw Error(name + ' changed snapshot contents on open');
          };
          // In the first warmup, verify the measured edit against a second
          // mounted editor before any adapter-specific structural checks.
          const verifyPeer = (writer, check) => {
            if (!checkSync || !window.probe.tip) return;
            const remote = new Y.Doc();
            Y.applyUpdate(remote, v2 ? Y.convertUpdateFormatV2ToV1(data) : data);
            const container = document.body.appendChild(document.createElement('main'));
            const tip = name === 'tiptap';
            const peer = tip ? window.probe.tip(container, remote) : open(adapter, remote, 'peer');
            const view = tip ? undefined : new core.EditorView(container, peer);
            try {
              check('', peer, container);
              const delta = Y.encodeStateAsUpdate(doc, Y.encodeStateVector(remote));
              Y.applyUpdate(remote, delta);
              check('!', peer, container);
              if ((!tip && core.getCollaborationState(peer).status !== 'connected') ||
                  JSON.stringify(peer.getJSON()) !== JSON.stringify(writer.getJSON()))
                throw Error(name + ' peer did not receive the first edit');
              rendering.firstEditPeerBytes = delta.length;
            } finally {
              view?.destroy();
              peer.destroy();
              remote.destroy();
              container.remove();
            }
          };
          const start = performance.now();
          let doc;
          if (trustedOpen) doc = adapter.openTrustedYjsSnapshotV1(data);
          else {
            doc = new Y.Doc();
            const applySnapshot = v2 ? Y.applyUpdateV2 : Y.applyUpdate;
            applySnapshot(doc, data);
          }
          const applied = performance.now();
          if (name === 'tiptap') {
            const editor = window.probe.tip(host, doc);
            const end = performance.now();
            measureLayout(start, end, 'open');
            verifyOpening();
            const check = (suffix, reader = editor, container = host) => {
              const list = container.querySelectorAll('p'),
                model = reader.state.doc;
              if (list.length !== size || model.childCount !== size) throw Error('Incomplete Tiptap page');
              for (let i = 0; i < size; i++) {
                const wanted = 'Paragraph ' + i + (i === size - 1 ? suffix : '');
                if (list[i].textContent !== wanted || model.child(i).textContent !== wanted)
                  throw Error('Tiptap mismatch at ' + i);
                const paragraph = model.child(i);
                if (paragraph.type.name !== 'paragraph' || paragraph.childCount !== 1 ||
                    paragraph.firstChild.marks.length !== (formatted ? 1 : 0) ||
                    (formatted && (paragraph.firstChild.marks[0].type.name !== 'bold' ||
                      list[i].querySelector('strong,b')?.textContent !== wanted)))
                  throw Error('Tiptap formatting mismatch at ' + i);
              }
            };
            check('');
            const editStart = performance.now();
            if (!editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!'))
              throw Error('Tiptap edit failed');
            const edited = performance.now();
            measureLayout(editStart, edited, 'edit');
            const firstEdit = edited - editStart;
            check('!');
            verifyPeer(editor, check);
            editor.destroy();
            doc.destroy();
            return { apply: applied - start, modelAndMount: end - applied, total: end - start, firstEdit, ...rendering };
          }
          const editor = open(adapter, doc, 'reader', undefined, window.probe.extra);
          const ready = performance.now();
          const view = new core.EditorView(host, editor);
          const end = performance.now();
          measureLayout(start, end, 'open');
          verifyOpening();
          if (proof) {
            const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest(
              'SHA-256', new TextEncoder().encode(value)
            )), n => n.toString(16).padStart(2, '0')).join('');
            const verify = async (expected, reader = editor) => {
              if (core.getCollaborationState(reader).status !== 'connected' ||
                  await digest(window.probe.canonical(reader.getJSON())) !== expected)
                throw Error('Manuscript model mismatch or disconnected editor');
            };
            await verify(proof.before);
            const text = host.textContent;
            if (!text || editor.state.doc.childCount !== size) throw Error('Missing manuscript');
            const editStart = performance.now();
            editor.dispatch(editor.createTransaction().insertText([proof.index, proof.leaf], proof.offset, '!'));
            const edited = performance.now();
            measureLayout(editStart, edited, 'edit');
            await verify(proof.after);
            if (host.textContent.length !== text.length + 1) throw Error('Manuscript edit missing from view');
            const rendered = await digest(host.textContent);
            let peerVerified = false;
            if (checkSync) {
              // Outside the timings, check a stock peer with the original
              // snapshot and only the missing structs from the edited book.
              const remote = new Y.Doc();
              if (v2) Y.applyUpdateV2(remote, data);
              else Y.applyUpdate(remote, data);
              const peer = open(adapter, remote, 'peer', undefined, window.probe.extra);
              await verify(proof.before, peer);
              Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc, Y.encodeStateVector(remote)));
              await verify(proof.after, peer);
              peerVerified = true;
              peer.destroy();
              remote.destroy();
            }
            view.destroy();
            editor.destroy();
            doc.destroy();
            return { apply: applied - start, model: ready - applied, mount: end - ready, total: end - start,
              firstEdit: edited - editStart, ...rendering, rendered, peerVerified };
          }
          const check = (suffix, reader = editor, container = host) => {
            const list = container.querySelectorAll('p,h2');
            if (list.length !== size || reader.state.doc.childCount !== size) throw Error('Incomplete page');
            for (let i = 0; i < size; i++) {
              const wanted = 'Paragraph ' + i + (i === size - 1 ? suffix : '');
              if (list[i].textContent !== wanted || reader.state.doc.child(i).textContent !== wanted)
                throw Error('Mismatch at ' + i);
              const node = reader.state.doc.child(i);
              const title = chapters && i % 100 === 0;
              if (window.probe.tip && (node.childCount !== 1 || node.child(0).marks.length !== (formatted ? 1 : 0)))
                throw Error('Unexpected inline content at ' + i);
              if (
                list[i].localName !== (title ? 'h2' : 'p') ||
                node.type.name !== (title ? 'heading' : 'paragraph') ||
                (title &&
                  (node.attrs.level !== 2 ||
                    node.attrs.align !== 'center' ||
                    getComputedStyle(list[i]).textAlign !== 'center'))
              )
                throw Error('Block presentation lost at ' + i);
              if (
                (formatted || (chapters && i % 10 === 0)) &&
                (list[i].querySelector('strong,b')?.textContent !== wanted ||
                  node.child(0).marks[0]?.type.name !== 'strong')
              )
                throw Error('Formatting lost at ' + i);
            }
          };
          check('');
          const editStart = performance.now();
          editor.dispatch(
            editor.createTransaction().insertText([size - 1, 0], ('Paragraph ' + (size - 1)).length, '!')
          );
          const edited = performance.now();
          measureLayout(editStart, edited, 'edit');
          const firstEdit = edited - editStart;
          check('!');
          verifyPeer(editor, check);
          if (core.getCollaborationState(editor).status !== 'connected') throw Error('Writer disconnected');
          if (checkSync) {
            const other = mixed ? window.frames[0] : window;
            const { Y: remoteY, core: remoteCore, open: remoteOpen } = other.probe;
            const remoteAdapter = mixed ? other.probe.retained : adapter;
            const remote = new remoteY.Doc();
            // Keep the peer and live deltas on V1 even when bootstrapping
            // the first client from a cached V2 snapshot.
            const canonical = v2 ? Y.convertUpdateFormatV2ToV1(data) : data;
            remoteY.applyUpdate(remote, mixed ? other.Uint8Array.from(canonical) : canonical);
            if (v2) {
              const roundTrip = Y.encodeStateAsUpdateV2(remote);
              if (roundTrip.length !== data.length || !roundTrip.every((byte, i) => byte === data[i]))
                throw Error('V2 snapshot differs from the peer encoding');
            }
            const peer = remoteOpen(remoteAdapter, remote, 'peer');
            // Anchor three characters inside the last paragraph before the
            // peer moves it. A fresh reader must recover the same passage.
            let anchor;
            if (mixed) {
              const model = editor.state.doc;
              const start = core.textPointToPosition(model, [size - 1, 0], 2);
              anchor = core.getCollaborationAdapter(editor).captureRelativeRange(model, start, start + 3);
              if (!anchor) throw Error('Writer could not anchor the edited paragraph');
            }
            const checkAnchor = (reader, index) => {
              if (!mixed) return;
              const model = reader.state.doc;
              const start = remoteCore.textPointToPosition(model, [index, 0], 2);
              const range = remoteCore.getCollaborationAdapter(reader).resolveRelativeRange(model, anchor);
              if (range?.from !== start || range.to !== start + 3) throw Error('Cross-build range drift');
            };
            const exchange = (from, to) => {
              const sender = from === remote ? other : window, receiver = to === remote ? other : window;
              const target = receiver.probe.Y;
              const vector = target.encodeStateVector(to);
              const delta = sender.probe.Y.encodeStateAsUpdate(from, mixed ? sender.Uint8Array.from(vector) : vector);
              target.applyUpdate(to, mixed ? receiver.Uint8Array.from(delta) : delta);
            };
            if (!remoteCore.moveBlock(peer, size - 1, 0)) throw Error('Peer move failed');
            const verify = (index, suffix) => {
              exchange(remote, doc);
              exchange(doc, remote);
              const expected = 'Paragraph ' + (size - 1) + suffix;
              if (
                host.querySelectorAll('p,h2')[index]?.textContent !== expected ||
                peer.state.doc.child(index).textContent !== expected ||
                JSON.stringify(editor.getJSON()) !== JSON.stringify(peer.getJSON())
              )
                throw Error('Diverged after concurrent move or undo');
              checkAnchor(peer, index);
            };
            verify(0, '!');
            if (!remoteCore.undoCollaboration(peer)) throw Error('Move undo failed');
            verify(size - 1, '!');
            if (!remoteCore.redoCollaboration(peer)) throw Error('Move redo failed');
            verify(0, '!');
            if (!core.undoCollaboration(editor)) throw Error('Text undo failed');
            verify(0, '');
            if (!core.redoCollaboration(editor)) throw Error('Text redo failed');
            verify(0, '!');
            if (name === 'sparse') {
              const paragraph = editor.state.schema.nodeFromJSON({
                type: 'paragraph',
                content: [{ type: 'text', text: 'Inserted' }],
              });
              editor.dispatch(editor.createTransaction().replace(1, 1, [paragraph]));
              const compare = (expected) => {
                exchange(doc, remote);
                exchange(remote, doc);
                if (
                  host.querySelectorAll('p,h2')[1]?.textContent !== expected ||
                  JSON.stringify(editor.getJSON()) !== JSON.stringify(peer.getJSON())
                )
                  throw Error('Diverged after insertion, deletion or restoration');
              };
              compare('Inserted');
              peer.dispatch(peer.createTransaction().insertText([1, 0], 8, '!'));
              editor.dispatch(editor.createTransaction().replace(1, 2, []));
              compare('Paragraph 0');
              if (!core.undoCollaboration(editor)) throw Error('Delete undo failed');
              compare('Inserted!');
              if (!core.undoCollaboration(editor)) throw Error('Insert undo failed');
              compare('Paragraph 0');
              if (!core.redoCollaboration(editor)) throw Error('Insert redo failed');
              compare('Inserted!');
            }
            const restored = new remoteY.Doc();
            const saved = Y.encodeStateAsUpdate(doc);
            remoteY.applyUpdate(restored, mixed ? other.Uint8Array.from(saved) : saved);
            const reopened = remoteOpen(remoteAdapter, restored, 'reopened');
            if (JSON.stringify(reopened.getJSON()) !== JSON.stringify(editor.getJSON()))
              throw Error('Saved room mismatch');
            checkAnchor(reopened, 0);
            reopened.destroy();
            restored.destroy();
            if (mixed) rendering.mixedPeerVerified = true;
            peer.destroy();
            remote.destroy();
          }
          view.destroy();
          editor.destroy();
          doc.destroy();
          return { apply: applied - start, model: ready - applied, mount: end - ready, total: end - start, firstEdit, ...rendering };
        },
        { name, size, formatted, chapters, v2, layout, proof, mixed, checkSync: mixed || ((sparse || trusted || !!baseline) && pair === 0),
          trustedOpen: name === 'trusted' || (!!baseline && trusted) }
      );
      if (mixed) {
        assert.equal(timing.mixedPeerVerified, true, name + ' skipped cross-build sync');
        results[name].verifiedPeerBundle = hash(name === 'baseline' ? code : previous);
        delete timing.mixedPeerVerified;
      }
      if (proof) {
        if (pair === 0) {
          assert.equal(timing.peerVerified, true, name + ' skipped manuscript sync');
          results[name].manuscriptPeerVerified = timing.peerVerified;
        }
        delete timing.peerVerified;
        results.retained.rendered ??= timing.rendered;
        assert.equal(timing.rendered, results.retained.rendered);
        delete timing.rendered;
      }
      if (fixture && pair === 0) {
        assert.ok(timing.firstEditPeerBytes > 0, name + ' skipped first edit peer verification');
        results[name].firstEditPeerBytes = timing.firstEditPeerBytes;
        delete timing.firstEditPeerBytes;
      }
      results[name].runs.push(timing);
      clearTimeout(timer);
      await page.close();
    }
  for (const row of Object.values(results)) {
    if (fixture) for (const run of row.runs) run.modelAndMount = run.total - run.apply;
    row.median = {};
    for (const key of Object.keys(row.runs[0])) {
      const values = row.runs
        .slice(2)
        .map((run) => run[key])
        .sort((a, b) => a - b);
      row.median[key] = +((values[4] + values[5]) / 2).toFixed(2);
    }
  }
  assert.equal(runtimeHash(dist), fountainRuntime, 'FountainJS runtime changed during comparison');
  if (baseline) assert.equal(runtimeHash(baseline), baselineRuntime, 'Baseline changed during comparison');
  if (fountainCommit) assert.equal(cleanRevision(), fountainCommit, 'Source changed during comparison');
  console.log(
    JSON.stringify(
      { fountainCommit, fountainRuntime, baselineRuntime, size, formatted, chapters, layout, proof, encoding: v2 ? 'V2' : 'V1',
        ...((proof || baseline) && { trustedOpen: trusted }),
        chromium: browser.version(), bundle: hash(code), baselineBundle: previous && hash(previous), harness: hash(readFileSync(new URL(import.meta.url))), results },
      null,
      2
    )
  );
} finally {
  await browser.close();
}
