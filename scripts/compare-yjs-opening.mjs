import { seedOpeningRoom } from './fixtures/yjs-opening-seed.mjs';
import { readFileSync } from 'node:fs';
// Run after building the library. No server, provider or external room required.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import * as Y from 'yjs';

const baseline = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11);
const supplied = process.argv.includes('--supplied');
if (supplied && !baseline) throw Error('Use --supplied with --verified and --baseline=path.');
const verified = process.argv.includes('--verified');
const offline = process.argv.includes('--offline');
if (offline && !(supplied && verified)) throw Error('Use --offline with --supplied --verified --baseline=path.');
const formatted = process.argv.includes('--formatted');
const linked = process.argv.includes('--linked');
const alternating = process.argv.includes('--alternating');
if ([formatted, linked, alternating].filter(Boolean).length > 1) throw Error('Choose one formatting mode.');
const mount = process.argv.includes('--mount');
const cache = process.argv.includes('--string-cache');
const trusted = process.argv.includes('--trusted-v1');
const phases = process.argv.includes('--apply-phases');
if (phases && verified) throw Error('Checkpoint verification can apply multiple updates. Use --apply-phases with a single snapshot loader.');
if (trusted && (cache || verified)) throw Error('Use --trusted-v1 separately from checkpoint or decoder comparisons.');
const decoderBaseline = cache && process.env.FOUNTAIN_DECODER_BASELINE;
const stockPair = baseline && !verified;
if (stockPair && (trusted || cache)) throw Error('Use --baseline with default V1 or --verified only.');
if (verified && cache) throw Error('Choose either checkpoint verification or V1 decoder comparison.');
const dist = resolve(process.argv.slice(2).find(arg => !arg.startsWith('--baseline=') && !['--offline', '--alternating', '--linked', '--formatted', '--supplied', '--verified', '--mount', '--string-cache', '--trusted-v1', '--apply-phases'].includes(arg)) ?? 'dist');
const size = 5000;
const load = file => import(pathToFileURL(resolve(dist, file)).href);
const core = await load('index.js');
const extension = await load('yjs.js');
const source = new Y.Doc();
const author = seedOpeningRoom(source, () => {
  const kit = core.composeExtensions([...core.StarterKit.extensions.filter(e => e.name !== 'history'),
    extension.createYjsCollaborationExtension({ document: source, user: { id: 'writer', name: 'writer', color: '#345678' } })]);
  return core.createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
    type: 'doc', content: Array.from({ length: size }, (_, i) => ({
      type: 'paragraph', content: [{ type: 'text', text: 'Paragraph ' + i, ...(linked
        ? { marks: [{ type: 'link', attrs: { href: '/guide', title: 'Source' } }] }
        : (formatted || alternating) && { marks: [{ type: alternating && i % 2 ? 'em' : 'strong' }] }) }],
    })),
  } });
});
if (core.getCollaborationState(author).status !== 'connected') throw Error('Room seed failed');
const formats = { v1: Y.encodeStateAsUpdate, v2: Y.encodeStateAsUpdateV2 };
const snapshots = { v1: formats.v1(source), v2: formats.v2(source) };
if (trusted) snapshots.trusted = snapshots.v1;
if (cache) snapshots.cached = snapshots.v1;
// Fork one saved room. Both readers start from identical offline bytes and
// must reproduce a stock two-writer merge, including the deletion ranges.
if (offline) {
  const local = new Y.Doc();
  local.clientID = 987654321;
  Y.applyUpdate(local, snapshots.v1);
  const kit = core.composeExtensions([...core.StarterKit.extensions.filter(e => e.name !== 'history'),
    extension.createYjsCollaborationExtension({ document: local, user: { id: 'offline', name: 'Offline', color: '#355577' } })]);
  const draft = core.createEditor({ schema: kit.schema, plugins: kit.plugins });
  try {
    draft.dispatch(draft.createTransaction().insertText([0, 0], 0, 'LOCAL '));
    snapshots.local = formats.v1(local);
    const last = size - 1;
    author.dispatch(author.createTransaction().insertText([last, 0], ('Paragraph ' + last).length, ' REMOTE'));
    Y.applyUpdate(local, formats.v1(source));
    snapshots.v1 = formats.v1(local);
  } finally { draft.destroy(); local.destroy(); }
}
const schemaVersion = 'opening-1';
const checkpoint = verified && await (await load('yjs-room.js')).captureRetainedCheckpoint(source, author.state.schema, schemaVersion);
if (verified) snapshots.bound = snapshots.supplied = checkpoint.update;
if (baseline) snapshots.baseline = stockPair ? snapshots.v1 : checkpoint.update;
const series = baseline ? ['baseline', stockPair ? 'v1' : supplied ? 'supplied' : 'bound']
  : trusted ? ['v1', 'trusted'] : cache ? ['v1', 'cached'] : verified ? ['supplied', 'bound'] : ['v1', 'v2'];
const order = n => n % 2 ? [...series].reverse() : series;
const pairs = 12;
const encoding = { v1: [], v2: [] };
if (!stockPair && !verified && !cache && !trusted) for (let i = 0; i < pairs; i++) for (const format of order(i)) {
  const start = performance.now();
  const bytes = formats[format](source);
  encoding[format].push(performance.now() - start);
  if (!Buffer.from(bytes).equals(snapshots[format])) throw Error('Seed changed during measurement');
}
author.destroy();
source.destroy();

async function probe(path) {
  const entry = resolve(path, 'opening-probe.mjs');
  const bundle = await build({
    configFile: false, logLevel: 'error',
    plugins: [{
      name: 'opening-probe',
      // Instrument only the in-memory diagnostic bundle. Both paths must use
      // the same Yjs implementation. Fail closed if its boundaries change.
      transform(code, id) {
        if (!phases || !id.endsWith('/yjs/dist/yjs.mjs')) return;
        const read = 'const ss = readClientsStructRefs(structDecoder, doc);';
        const integrate = 'const restStructs = integrateStructs(transaction, store, ss);';
        if (code.split(read).length !== 2 || code.split(integrate).length !== 2) {
          throw Error('Yjs apply boundaries changed. Review the phase probe.');
        }
        return code.replace(read, 'globalThis.applyTrace.push(performance.now());' + read + 'globalThis.applyTrace.push(performance.now());')
          .replace(integrate, integrate + 'globalThis.applyTrace.push(performance.now());');
      },
      resolveId(id) { if (id === entry) return entry; },
      load(id) {
        if (id === entry) return "export * as Y from 'yjs'; export * as core from './index.js'; export * as extension from './yjs.js';"
          + (decoderBaseline ? 'export { CheckpointDecoder as Original } from ' + JSON.stringify(resolve(decoderBaseline).replaceAll('\\', '/')) + ';' : '')
          + (cache ? 'export { CheckpointDecoder } from ' + JSON.stringify(resolve('src/yjs/checkpoint-decoder.ts').replaceAll('\\', '/')) + ';' : '')
          + (verified ? "export * as room from './yjs-room.js';" : '');
      },
    }],
    build: { write: false, lib: { entry, name: 'probe', formats: ['iife'] } },
  });
  return [bundle].flat()[0].output[0].code;
}
const code = await probe(dist);
const previous = baseline && await probe(resolve(baseline));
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
    await page.addScriptTag({ content: format === 'baseline' ? previous : code });
    runs[format].push(await page.evaluate(async ({ format, size, formatted, linked, alternating, offline, mount, phases, useBound, compareBytes, checkPeer, manifest, schemaVersion }) => {
      const { Y, core, extension } = window.probe;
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
      if (offline) {
        doc = new Y.Doc();
        Y.applyUpdate(doc, await bytes('local'));
      }
      const paragraph = i => (offline && !i ? 'LOCAL ' : '') + 'Paragraph ' + i
        + (offline && i === size - 1 ? ' REMOTE' : '');
      if (phases) globalThis.applyTrace = [];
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
        if (useBound) {
          const bound = await room.openYjsRoom({
            schema: new core.Schema(core.StarterKit.schema), schemaVersion,
            expected: { key: reference.key, protocol: reference.protocol }, open: () => offer, admit: bind,
          });
          doc = bound.document;
          editor = open(doc, user.id, bound.createExtension({ user, provider }));
        } else {
          doc ??= new Y.Doc();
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
        if (format === 'trusted') doc = extension.openTrustedYjsSnapshotV1(input);
        else {
          doc = new Y.Doc();
          if (format === 'cached') Y.applyUpdateV2(doc, input, null, window.probe.CheckpointDecoder);
          else if (window.probe.Original) Y.applyUpdateV2(doc, input, null, window.probe.Original);
          else (['v1', 'baseline'].includes(format) ? Y.applyUpdate : Y.applyUpdateV2)(doc, input);
        }
        applied = performance.now();
        editor = open(doc, 'reader');
      }
      const ready = performance.now();
      const timings = manifest ? { total: ready - start } : { apply: applied - start, model: ready - applied, total: ready - start };
      if (phases) {
        const [before, decoded, integrated] = globalThis.applyTrace;
        if (globalThis.applyTrace.length !== 3 || !(start <= before && before <= decoded && decoded <= integrated && integrated <= applied)) {
          throw Error('Expected one instrumented snapshot apply before editor creation.');
        }
        timings.setup = before - start;
        timings.readStructs = decoded - before;
        timings.integrate = integrated - decoded;
        timings.finish = applied - integrated;
      }
      let view;
      if (mount) {
        const host = document.querySelector('main');
        view = new core.EditorView(host, editor);
        const mounted = performance.now();
        const height = host.offsetHeight;
        const laidOut = performance.now();
        timings.view = mounted - ready;
        timings.throughMount = mounted - start;
        timings.layout = laidOut - mounted;
        timings.throughLayout = laidOut - start;
        const paragraphs = host.querySelectorAll('p');
        if (!height || paragraphs.length !== size || !Array.from(paragraphs).every((p, i) => p.textContent === paragraph(i))) {
          throw Error('Incomplete rendered document');
        }
      }
      if (editor.state.doc.childCount !== size || !editor.state.doc.content.every((n, i) => n.textContent === paragraph(i))) {
        throw Error('Incomplete document');
      }
      function checkMarks() {
        if (!formatted && !linked && !alternating) return;
        const blocks = mount && document.querySelectorAll('main p');
        editor.state.doc.content.forEach((block, i) => {
          const marks = block.child(0).marks;
          const italic = alternating && i % 2;
          const rendered = blocks && blocks[i]?.querySelector(linked ? 'a' : italic ? 'em,i' : 'strong,b');
          if (block.childCount !== 1 || marks.length !== 1 || marks[0].type.name !== (linked ? 'link' : italic ? 'em' : 'strong')
            || (linked && (marks[0].attrs.href !== '/guide' || marks[0].attrs.title !== 'Source'))
            || (blocks && (rendered?.textContent !== block.textContent
              || (linked && (rendered.getAttribute('href') !== '/guide' || rendered.title !== 'Source')))))
            throw Error('Missing or changed mark at paragraph ' + i);
        });
      }
      checkMarks();
      if (compareBytes) {
        // Compare the same underlying Yjs history across both wire formats.
        const expected = offline || format === 'v2' ? await bytes('v1') : input;
        const output = Y.encodeStateAsUpdate(doc);
        if (output.length !== expected.length || !expected.every((byte, i) => output[i] === byte)) throw Error('Room bytes changed');
      }
      const last = size - 1, tail = paragraph(last);
      const editStart = performance.now();
      editor.dispatch(editor.createTransaction().insertText([last, 0], tail.length, '!'));
      timings.firstEdit = performance.now() - editStart;
      if (editor.state.doc.child(last).textContent !== tail + '!') throw Error('First edit failed');
      if (mount && document.querySelectorAll('main p')[last]?.textContent !== tail + '!') throw Error('First edit missing in view');
      checkMarks();
      if (checkPeer) {
        const remote = new Y.Doc();
        Y.applyUpdate(remote, await bytes('v1'));
        const peer = open(remote, 'peer');
        const sync = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
        peer.dispatch(peer.createTransaction().insertText([0, 0], 0, 'A'));
        sync(remote, doc);
        sync(doc, remote);
        const verify = suffix => {
          if (editor.state.doc.child(0).textContent !== 'A' + paragraph(0) || editor.state.doc.child(last).textContent !== tail + suffix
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
    }, { format, size, formatted, linked, alternating, offline, mount, phases, useBound: format === 'bound' || (format === 'baseline' && !supplied), compareBytes: !verified || Boolean(baseline), checkPeer: i === 0, manifest: checkpoint?.manifest, schemaVersion }));
    await page.close();
  }
  const median = samples => {
    const sorted = samples.slice(2).sort((a, b) => a - b);
    return (sorted[4] + sorted[5]) / 2;
  };
  const summary = {};
  for (const format of order(0)) {
    summary[format] = { bytes: snapshots[format].length, sha256: hash(snapshots[format]), encodeNodeMs: stockPair || verified || cache || trusted ? undefined : median(encoding[format]) };
    for (const key of Object.keys(runs[format][0])) summary[format][key + 'Ms'] = median(runs[format].map(run => run[key]));
  }
  console.log(JSON.stringify({ size, formatted, linked, alternating, offline, ...(offline && {
    localSha256: hash(snapshots.local), remoteSha256: hash(checkpoint.update), mergedSha256: hash(snapshots.v1),
  }), ...(phases && { instrumentedApply: true }), ...(decoderBaseline && { v1Decoder: hash(readFileSync(decoderBaseline)) }), chromium: browser.version(), node: process.version, bundle: hash(code), harness: hash(readFileSync(new URL(import.meta.url))), baselineBundle: previous && hash(previous), summary, encoding: stockPair || verified || cache || trusted ? undefined : encoding, runs }, null, 2));
} finally { await browser.close(); }
