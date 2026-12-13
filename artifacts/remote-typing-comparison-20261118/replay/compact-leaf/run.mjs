import { build } from 'vite';
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const dirs = process.argv.slice(2);
assert.equal(dirs.length, 2, 'Supply stock and experimental build directories');
const sha = value => createHash('sha256').update(value).digest('hex');
const bundles = [];
for (const dir of dirs) {
  const entry = resolve(dir, 'probe.mjs');
  const result = await build({ configFile:false, logLevel:'error', plugins:[{
    name:'probe', resolveId(id) { if (id === entry) return id; },
    load(id) {
      if (id === entry) return "export * as Y from 'yjs'; export * as core from './index.js'; export * as ext from './yjs.js';";
    },
  }], build:{ write:false, lib:{ entry, name:'probe', formats:['iife'] } } });
  bundles.push([result].flat()[0].output[0].code);
}
assert.notEqual(sha(bundles[0]), sha(bundles[1]));
const browser = await chromium.launch();
const seeds = [], rows = [];
async function fresh(i) {
  const page = await browser.newPage();
  await page.route('https://sample.invalid/**', route => route.fulfill({ contentType:'text/html', body:'<!doctype html><main></main>' }));
  await page.goto('https://sample.invalid/');
  await page.addScriptTag({content:bundles[i]});
  await page.evaluate(() => {
    const {core,ext,Y} = window.probe;
    window.makeEditor = (doc,id,content) => {
      const kit = core.composeExtensions([...core.StarterKit.extensions.filter(e => e.name !== 'history'),
        ext.createYjsCollaborationExtension({document:doc,user:{id,name:id,color:'#5566aa'}})]);
      return core.createEditor({schema:kit.schema,plugins:kit.plugins,...(content ? {content} : {})});
    };
    window.loadRoom = data => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, Uint8Array.from(atob(data), c => c.charCodeAt(0)));
      return doc;
    };
  });
  return page;
}
try {
  for (const i of [0,1]) {
    const page = await fresh(i);
    const meta = await page.evaluate(() => {
      const {Y,core} = window.probe;
      const doc = new Y.Doc();
      doc.clientID = 2063923623;
      const editor = window.makeEditor(doc,'seed',{type:'doc',content:Array.from({length:5000},(_,i) =>
        ({type:'paragraph',content:[{type:'text',text:'Paragraph '+i}]}))});
      if(core.getCollaborationState(editor).status !== 'connected') throw Error('seed failed');
      const items = [...doc.store.clients.values()].flat().length;
      const bytes = Y.encodeStateAsUpdate(doc);
      const format = doc.getMap('fountain-nodes:metadata').get('version');
      editor.destroy(); doc.destroy();
      return {items, format, seed:bytes.toBase64()};
    });
    const {seed,...info} = meta;
    seeds.push(seed);
    const bytes = Buffer.from(seed,'base64');
    rows.push({...info,bundle:sha(bundles[i]),sha256:sha(bytes),bytes:bytes.length,gzip:gzipSync(bytes).length,samples:[]});
    await page.close();
  }
  assert.deepEqual(rows.map(row=>row.items),[90010,80010]);
  for (const i of [0,1]) {
    const page = await fresh(i);
    await page.evaluate(seed => {
      const {Y,core} = window.probe;
      const doc = window.loadRoom(seed);
      const before = Y.encodeStateAsUpdate(doc).toBase64();
      const editor = window.makeEditor(doc,'other');
      if(core.getCollaborationState(editor).status !== 'error' || before !== Y.encodeStateAsUpdate(doc).toBase64()) throw Error('format guard failed');
      editor.destroy(); doc.destroy();
    },seeds[1-i]);
    await page.close();
  }
  for (let r=0;r<12;r++) for (const i of r%2 ? [1,0] : [0,1]) {
    const page = await fresh(i);
    const sample = await page.evaluate(({seed,check}) => {
      const {Y,core} = window.probe;
      const doc = new Y.Doc(), data = Uint8Array.from(atob(seed), c => c.charCodeAt(0));
      const start = performance.now();
      Y.applyUpdate(doc,data);
      const loaded = performance.now();
      const editor = window.makeEditor(doc,'left');
      const ready = performance.now();
      const view = new core.EditorView(document.querySelector('main'),editor);
      const mounted = performance.now();
      const nodes = view.dom.querySelectorAll(':scope > p');
      if(core.getCollaborationState(editor).status !== 'connected' || nodes.length!==5000 ||
        [...nodes].some((node,j)=>node.textContent!=='Paragraph '+j)) throw Error('projection failed');
      if (check) {
        const remote = window.loadRoom(seed), peer = window.makeEditor(remote,'right');
        const send = (a,b) => Y.applyUpdate(b,Y.encodeStateAsUpdate(a,Y.encodeStateVector(b)));
        const verify = index => {
          if(check===1) send(doc,remote);
          send(remote,doc); send(doc,remote); send(remote,doc);
          if(JSON.stringify(peer.getJSON())!==JSON.stringify(editor.getJSON()) ||
            editor.state.doc.child(index).textContent !== 'Paragraph 0!' ||
            view.dom.children[index].textContent !== 'Paragraph 0!') throw Error('peer divergence');
        };
        if(!core.moveBlock(editor,0,3)) throw Error('move failed');
        peer.dispatch(peer.createTransaction().insertText([0,0],11,'!'));
        verify(3);
        if(!core.undoCollaboration(editor)) throw Error('undo failed');
        verify(0);
        if(!core.redoCollaboration(editor)) throw Error('redo failed');
        verify(3);
        peer.destroy(); remote.destroy();
      }
      editor.dispatch(editor.createTransaction().insertText([4999,0],14,'!'));
      if(view.dom.lastElementChild.textContent!=='Paragraph 4999!')throw Error('edit failed');
      view.destroy(); editor.destroy(); doc.destroy();
      return {apply:loaded-start,model:ready-loaded,mount:mounted-ready,total:mounted-start};
    },{seed:seeds[i],check:r<2?r+1:0});
    if(r>=2) rows[i].samples.push(sample);
    await page.close();
  }
  for(const row of rows) row.medians = Object.fromEntries(Object.keys(row.samples[0]).map(key=>{
    const sorted = row.samples.map(sample=>sample[key]).sort((a,b)=>a-b);
    return [key,+((sorted[4]+sorted[5])/2).toFixed(2)];
  }));
  console.log(JSON.stringify({browser:browser.version(),rows},null,2));
} finally { await browser.close(); }
