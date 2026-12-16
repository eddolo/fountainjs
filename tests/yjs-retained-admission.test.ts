// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import * as Y from 'yjs';
import {CoreExtension,composeExtensions,createEditor,defineExtension,disconnectCollaboration,getCollaborationState,reconnectCollaboration,replaceCollaborationAdapter,undoCollaboration,type Editor,type NodeJSON} from '../src';
import {createRetainedYjsCollaborationExtension,RetainedYjsCollaborationAdapter} from '../src/yjs/retained-adapter';
import {captureRetainedCheckpoint,type RetainedCheckpoint} from '../src/yjs/retained-checkpoint';
import {createYjsCollaborationExtension,type YjsProvider} from '../src/yjs/legacy';
import {prepareRetainedAdmission} from '../src/yjs/retained-admission';
import {defineStructuredAttribute, setStructuredAttribute} from '../src/structured-attributes';

const cleanup:Array<()=>void>=[];afterEach(()=>{while(cleanup.length)cleanup.pop()!();});
const version='admission-1',content=(text:string):NodeJSON=>({type:'doc',content:[{type:'paragraph',attrs:{nodeId:'intro'},content:[{type:'text',text}]}]});
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
function make(document:Y.Doc,text='Local template',extra:Record<string,unknown>={}){const kit=composeExtensions([CoreExtension,createRetainedYjsCollaborationExtension({document,user:{id:'author',name:'Author',color:'#7048e8'},captureTimeout:0,...extra})]),editor=createEditor({schema:kit.schema,plugins:kit.plugins,content:content(text)});cleanup.push(()=>editor.destroy());return editor;}
function doc(){const document=new Y.Doc();cleanup.push(()=>document.destroy());return document;}
async function source(){const document=doc(),editor=make(document,'Authoritative paper');return {document,editor,checkpoint:await captureRetainedCheckpoint(document,editor.state.schema,version)};}
const status=(editor:Editor)=>getCollaborationState(editor)?.status;
const settled=async(editor:Editor,target='connected')=>vi.waitFor(()=>expect(status(editor)).toBe(target));
const admission=(load:(signal:AbortSignal)=>RetainedCheckpoint|Promise<RetainedCheckpoint>,schemaVersion=version)=>({admission:{schemaVersion,load}});

it('admits grouped paragraph settings only with the same field boundaries', async () => {
  const definition = { nodeType: 'paragraph', attribute: 'layout', root: 'object' } as const;
  const grouped = { definitions: [defineStructuredAttribute({
    ...definition, atomicGroups: [['firstLineIndent', 'hangingIndent']],
  })] };
  const server = doc(), client = doc();
  const kit = composeExtensions([CoreExtension, createRetainedYjsCollaborationExtension({
    document: server, user: { id: 'author', name: 'Author', color: '#7048e8' }, structuredAttributes: grouped,
  })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: {
    type: 'doc', content: [{ type: 'paragraph', attrs: { nodeId: 'intro', layout: { unit: 'pt', hangingIndent: 6 } },
      content: [{ type: 'text', text: 'Opening' }] }],
  } });
  cleanup.push(() => editor.destroy());
  expect(status(editor)).toBe('connected');
  const checkpoint = await captureRetainedCheckpoint(server, editor.state.schema, version);
  const args = [client, checkpoint, editor.state.schema, version, 'fountain'] as const;
  const before = Y.encodeStateAsUpdate(client);
  await expect(prepareRetainedAdmission(...args, { definitions: [defineStructuredAttribute(definition)] })).rejects.toThrow();
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  const staged = await prepareRetainedAdmission(...args, grouped);
  expect(staged.document.toJSON()).toEqual(editor.getJSON());
  staged.install('admit');
  expect(Y.encodeStateVector(client)).toEqual(Y.encodeStateVector(server));
});

it.each([undefined, 'research-settings'])('validates every field of a saved structured map before binding (%s)', async mapName => {
  const settings = defineExtension({ name: 'test-settings', nodes: { settings: { group: 'block', atom: true } } });
  const config = defineStructuredAttribute({ nodeType: 'settings', attribute: 'config', root: 'object' });
  const display = defineStructuredAttribute({ nodeType: 'settings', attribute: 'display', root: 'object' });
  const data: NodeJSON = { type: 'doc', content: [{ type: 'settings', attrs: {
    nodeId: 'settings-1', config: { columns: 2 }, display: { compact: false },
  } }] };
  const open = (document: Y.Doc, initial: NodeJSON, options: Parameters<typeof createRetainedYjsCollaborationExtension>[0]['structuredAttributes'],
    extra: Partial<Parameters<typeof createRetainedYjsCollaborationExtension>[0]> = {}) => {
    const kit = composeExtensions([CoreExtension, settings, createRetainedYjsCollaborationExtension({
      document, user: { id: 'author', name: 'Author', color: '#7048e8' }, structuredAttributes: options, ...extra,
    })]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: initial });
    cleanup.push(() => editor.destroy());
    return editor;
  };
  const server = doc(), structured = { definitions: [config, display], mapName };
  const author = open(server, data, structured);
  expect(setStructuredAttribute(author, [0], display, ['compact'], true)).toBe(true);
  const checkpoint = await captureRetainedCheckpoint(server, author.state.schema, version);
  const bind = vi.fn(), provider = { connect: vi.fn() };
  const extra = { provider, admission: {
    schemaVersion: version, authority: { key: 'paper', bind },
    load: () => ({ checkpoint, key: 'paper', epoch: '00000000-0000-0000-0000-000000000001',
      revision: 1, phase: 'active' as const, protocol: 'retained' as const }),
  } };
  for (const options of [undefined, { definitions: [config], mapName }, { definitions: [config, display], mapName: 'wrong-map' }]) {
    const client = doc(), before = Y.encodeStateAsUpdate(client);
    const refused = open(client, content('Keep this draft'), options, extra);
    await settled(refused, 'error');
    expect(getCollaborationState(refused)?.error?.message).toMatch(/structured.*map/i);
    expect(refused.getText()).toBe('Keep this draft');
    expect(Y.encodeStateAsUpdate(client)).toEqual(before);
    expect(bind).not.toHaveBeenCalled();
    expect(provider.connect).not.toHaveBeenCalled();
  }
  const conflicting = doc();
  Y.applyUpdate(conflicting, checkpoint.update);
  conflicting.getMap('rogue-map').set('draft', true);
  conflicting.getMap('fountain:document').set('structuredMap', 'rogue-map');
  const before = Y.encodeStateAsUpdate(conflicting);
  const refused = open(conflicting, content('Keep this draft'), { ...structured, mapName: 'rogue-map' }, extra);
  await settled(refused, 'error');
  expect(getCollaborationState(refused)?.error?.message).toContain('changed the saved structured attribute map');
  expect(Y.encodeStateAsUpdate(conflicting)).toEqual(before);
  expect(bind).not.toHaveBeenCalled();
  expect(provider.connect).not.toHaveBeenCalled();

  const admitted = open(doc(), data, structured, extra);
  await settled(admitted);
  expect(admitted.getJSON()).toEqual(author.getJSON());
  expect(admitted.state.doc.child(0).attrs.display).toEqual({ compact: true });
  expect(bind).toHaveBeenCalledOnce();
  expect(provider.connect).toHaveBeenCalledOnce();

  const local = doc();
  Y.applyUpdate(local, checkpoint.update);
  const offline = open(local, data, structured);
  expect(setStructuredAttribute(offline, [0], config, ['columns'], 3)).toBe(true);
  offline.destroy();
  expect(setStructuredAttribute(author, [0], display, ['theme'], 'dark')).toBe(true);
  const advanced = await captureRetainedCheckpoint(server, author.state.schema, version);
  const unsynced = Y.encodeStateAsUpdate(local);
  const merged = await prepareRetainedAdmission(local, advanced, author.state.schema, version, 'fountain', structured);
  expect(merged.document.child(0).attrs).toMatchObject({ config: { columns: 3 }, display: { compact: true, theme: 'dark' } });
  expect(Y.encodeStateAsUpdate(local)).toEqual(unsynced);
  merged.install('admission');
  expect(open(local, data, structured).getJSON()).toEqual(merged.document.toJSON());
});

it('keeps an empty client unseeded and the provider disconnected until validated admission',async()=>{
 const server=await source(),client=doc(),pending=deferred<RetainedCheckpoint>(),before=Y.encodeStateAsUpdate(client),provider={connect:vi.fn(()=>{expect(client.getXmlFragment('fountain').length).toBe(1);}),disconnect:vi.fn()},editor=make(client,'Local template',{provider,...admission(()=>pending.promise)});
 expect(status(editor)).toBe('connecting');expect(client.getXmlFragment('fountain').length).toBe(0);expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(provider.connect).not.toHaveBeenCalled();
 pending.resolve(server.checkpoint);await settled(editor);expect(editor.getJSON()).toEqual(server.editor.getJSON());expect(client.getXmlFragment('fountain').length).toBe(1);expect(provider.connect).toHaveBeenCalledTimes(1);expect(undoCollaboration(editor)).toBe(false);
});

it('admits two independently empty clients to one room without competing initial roots',async()=>{
 const server=await source(),leftDoc=doc(),rightDoc=doc(),left=make(leftDoc,'Left template',admission(()=>server.checkpoint)),right=make(rightDoc,'Right template',admission(()=>server.checkpoint));await Promise.all([settled(left),settled(right)]);
 expect(left.getJSON()).toEqual(server.editor.getJSON());expect(right.getJSON()).toEqual(left.getJSON());expect(leftDoc.getXmlFragment('fountain').toString()).toBe(rightDoc.getXmlFragment('fountain').toString());
 left.dispatch(left.createTransaction().insertText([0,0],0,'LEFT '));right.dispatch(right.createTransaction().insertText([0,0],right.state.doc.child(0).textContent.length,' RIGHT'));const a=Y.encodeStateAsUpdate(leftDoc),b=Y.encodeStateAsUpdate(rightDoc);Y.applyUpdate(leftDoc,b);Y.applyUpdate(rightDoc,a);
 expect(left.getJSON()).toEqual(right.getJSON());expect(left.getText()).toBe('LEFT Authoritative paper RIGHT');expect(status(left)).toBe('connected');expect(status(right)).toBe('connected');expect(leftDoc.getXmlFragment('fountain').length).toBe(1);expect(rightDoc.getXmlFragment('fountain').length).toBe(1);
});

it('preserves typing during admission and refuses silent draft replacement even on retry',async()=>{
 const server=await source(),client=doc(),pending=deferred<RetainedCheckpoint>(),editor=make(client,'Local template',admission(()=>pending.promise)),before=Y.encodeStateAsUpdate(client);
 editor.dispatch(editor.createTransaction().insertText([0,0],0,'DRAFT '));const draft=editor.getJSON();expect(undoCollaboration(editor)).toBe(false);pending.resolve(server.checkpoint);await settled(editor,'error');
 expect(getCollaborationState(editor)?.error?.message).toContain('local draft');expect(editor.getJSON()).toEqual(draft);expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(reconnectCollaboration(editor)).toBe(true);await settled(editor,'error');expect(editor.getJSON()).toEqual(draft);expect(Y.encodeStateAsUpdate(client)).toEqual(before);
 // Choosing the shared document is an explicit host transaction, never automatic cleaning.
 editor.dispatch(editor.createTransaction().replaceDocument(editor.state.schema.nodeFromJSON(server.editor.getJSON())));expect(reconnectCollaboration(editor)).toBe(true);await settled(editor);expect(editor.getJSON()).toEqual(server.editor.getJSON());
});

it('allows a draft that was explicitly undone back to its pre-join state',async()=>{
 const server=await source(),client=doc(),pending=deferred<RetainedCheckpoint>(),editor=make(client,'Local template',admission(()=>pending.promise)),original=editor.state.doc;
 editor.dispatch(editor.createTransaction().insertText([0,0],0,'TEMP '));editor.dispatch(editor.createTransaction().replaceDocument(original));pending.resolve(server.checkpoint);await settled(editor);expect(editor.getJSON()).toEqual(server.editor.getJSON());
});

it('preserves edits made between an admitted connection and its next checkpoint', async () => {
  const server = await source(), client = doc();
  const provider = { connect: vi.fn(), disconnect: vi.fn() };
  let checkpoint = server.checkpoint;
  const editor = make(client, 'Local template', { provider, ...admission(() => checkpoint) });
  await settled(editor);
  const baseline = editor.state.doc;
  expect(disconnectCollaboration(editor)).toBe(true);
  editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'PRIVATE '));
  const draft = editor.getJSON(), before = Y.encodeStateAsUpdate(client);
  server.editor.dispatch(server.editor.createTransaction().insertText([0, 0], 0, 'REMOTE '));
  checkpoint = await captureRetainedCheckpoint(server.document, server.editor.state.schema, version);

  for (let attempt = 0; attempt < 2; attempt++) {
    expect(reconnectCollaboration(editor)).toBe(true);
    await settled(editor, 'error');
    expect(getCollaborationState(editor)?.error?.message).toContain('local draft');
    expect(editor.getJSON()).toEqual(draft);
    expect(Y.encodeStateAsUpdate(client)).toEqual(before);
    expect(provider.connect).toHaveBeenCalledOnce();
  }

  editor.dispatch(editor.createTransaction().replaceDocument(baseline));
  expect(reconnectCollaboration(editor)).toBe(true);
  await settled(editor);
  expect(editor.getJSON()).toEqual(server.editor.getJSON());
  expect(provider.connect).toHaveBeenCalledTimes(2);
});

it.each(['installation', 'room setup'] as const)('preserves a draft edited by a host observer during %s', async phase => {
  const server = await source();
  const client = doc();
  const pending = deferred<RetainedCheckpoint>();
  const provider = { connect: vi.fn(), disconnect: vi.fn() };
  const editor = make(client, 'Local template', { provider, ...admission(() => pending.promise) });
  const fragment = client.getXmlFragment('fountain');
  let installed = false;
  const recordDraft = (transaction: Y.Transaction) => {
    const installing = [...transaction.changed.keys()].some(type => Object.is(type, fragment));
    if (installing) installed = true;
    if (!installed || installing !== (phase === 'installation')) return;
    client.off('afterTransaction', recordDraft);
    editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'OBSERVER DRAFT '));
  };
  client.on('afterTransaction', recordDraft);
  pending.resolve(server.checkpoint);
  await settled(editor, 'error');
  expect(editor.getText()).toBe('OBSERVER DRAFT Local template');
  expect(getCollaborationState(editor)?.error?.message).toContain('local draft');
  expect(provider.connect).not.toHaveBeenCalled();
  expect(provider.disconnect).not.toHaveBeenCalled();

  expect(reconnectCollaboration(editor)).toBe(true);
  await settled(editor, 'error');
  expect(editor.getText()).toBe('OBSERVER DRAFT Local template');
  expect(provider.connect).not.toHaveBeenCalled();

  editor.dispatch(editor.createTransaction().replaceDocument(editor.state.schema.nodeFromJSON(server.editor.getJSON())));
  expect(reconnectCollaboration(editor)).toBe(true);
  await settled(editor);
  expect(editor.getText()).toBe('Authoritative paper');
  expect(provider.connect).toHaveBeenCalledOnce();
});

it.each(['throw','reject'] as const)('contains a %s from admission without starting transport or mutating source',async kind=>{
 const client=doc(),before=Y.encodeStateAsUpdate(client),provider={connect:vi.fn(),disconnect:vi.fn()},load=()=>{if(kind==='throw')throw new Error('Admission unavailable');return Promise.reject(new Error('Admission unavailable'));},editor=make(client,'Local template',{provider,...admission(load)});await settled(editor,'error');expect(editor.getText()).toBe('Local template');expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(provider.connect).not.toHaveBeenCalled();expect(provider.disconnect).not.toHaveBeenCalled();
});

it('aborts a pending admission on disconnect and ignores a late successful response',async()=>{
 const server=await source(),client=doc(),before=Y.encodeStateAsUpdate(client),pending=deferred<RetainedCheckpoint>();let signal!:AbortSignal;const provider={connect:vi.fn(),disconnect:vi.fn()},editor=make(client,'Local template',{provider,...admission(value=>{signal=value;return pending.promise;})});
 expect(disconnectCollaboration(editor)).toBe(true);expect(signal.aborted).toBe(true);pending.resolve(server.checkpoint);await new Promise(done=>setTimeout(done,20));expect(status(editor)).toBe('disconnected');expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(provider.connect).not.toHaveBeenCalled();expect(provider.disconnect).not.toHaveBeenCalled();
});

it('stops room setup when an editor subscriber disconnects during initial sync', async () => {
  const server = await source();
  const client = doc();
  const pending = deferred<RetainedCheckpoint>();
  const provider = { connect: vi.fn(), disconnect: vi.fn(), on: vi.fn(), off: vi.fn() };
  const editor = make(client, 'Local template', { provider, ...admission(() => pending.promise) });
  const unsubscribe = editor.subscribe(state => {
    if (state.doc.child(0).textContent !== 'Authoritative paper') return;
    unsubscribe();
    expect(disconnectCollaboration(editor)).toBe(true);
  });
  pending.resolve(server.checkpoint);
  await settled(editor, 'disconnected');
  expect(editor.getText()).toBe('Authoritative paper');
  expect(provider.on).not.toHaveBeenCalled();
  expect(provider.connect).not.toHaveBeenCalled();
});

it('keeps a replacement join pending when a Yjs observer restarts room setup', async () => {
  const server = await source();
  const client = doc();
  const retry = deferred<RetainedCheckpoint>();
  const provider = { connect: vi.fn(), disconnect: vi.fn() };
  const load = vi.fn().mockResolvedValueOnce(server.checkpoint).mockImplementationOnce(() => retry.promise);
  const editor = make(client, 'Local template', { provider, ...admission(load) });
  const fragment = client.getXmlFragment('fountain');
  let installed = false;
  const restart = (transaction: Y.Transaction) => {
    if ([...transaction.changed.keys()].some(type => Object.is(type, fragment))) { installed = true; return; }
    if (!installed) return;
    client.off('afterTransaction', restart);
    expect(reconnectCollaboration(editor)).toBe(true);
  };
  client.on('afterTransaction', restart);
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  expect(status(editor)).toBe('reconnecting');
  expect(editor.getText()).toBe('Local template');
  expect(provider.connect).not.toHaveBeenCalled();
  expect(provider.disconnect).not.toHaveBeenCalled();

  retry.resolve(server.checkpoint);
  await settled(editor);
  expect(editor.getText()).toBe('Authoritative paper');
  expect(provider.connect).toHaveBeenCalledOnce();
});

it('keeps a newer reconnect intact when the retired admission subsequently fails',async()=>{
 const server=await source(),client=doc(),first=deferred<RetainedCheckpoint>(),second=deferred<RetainedCheckpoint>(),load=vi.fn().mockImplementationOnce(()=>first.promise).mockImplementationOnce(()=>second.promise),provider={connect:vi.fn(),disconnect:vi.fn()},editor=make(client,'Local template',{provider,...admission(load)});
 expect(reconnectCollaboration(editor)).toBe(true);second.resolve(server.checkpoint);await settled(editor);first.reject(new Error('Retired admission failure'));await new Promise(done=>setTimeout(done,20));expect(status(editor)).toBe('connected');expect(provider.connect).toHaveBeenCalledTimes(1);expect(provider.disconnect).not.toHaveBeenCalled();expect(editor.getJSON()).toEqual(server.editor.getJSON());
});

it('does not seed or reconnect after destruction during admission',async()=>{
 const server=await source(),client=doc(),before=Y.encodeStateAsUpdate(client),pending=deferred<RetainedCheckpoint>();let signal!:AbortSignal;const provider={connect:vi.fn()},editor=make(client,'Local template',{provider,...admission(value=>{signal=value;return pending.promise;})});editor.destroy();expect(signal.aborted).toBe(true);pending.resolve(server.checkpoint);await new Promise(done=>setTimeout(done,20));expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(provider.connect).not.toHaveBeenCalled();
});

it('retires pending admission before an adapter replacement can change the visible document',async()=>{
 const server=await source(),oldDoc=doc(),newDoc=doc(),pending=deferred<RetainedCheckpoint>(),editor=make(oldDoc,'Local template',admission(()=>pending.promise));expect(replaceCollaborationAdapter(editor,new RetainedYjsCollaborationAdapter({document:newDoc,user:{id:'new',name:'New',color:'#7048e8'}}))).toBe(true);const replacement=editor.getJSON(),oldBytes=Y.encodeStateAsUpdate(oldDoc);pending.resolve(server.checkpoint);await new Promise(done=>setTimeout(done,20));expect(status(editor)).toBe('connected');expect(editor.getJSON()).toEqual(replacement);expect(Y.encodeStateAsUpdate(oldDoc)).toEqual(oldBytes);
});

it.each(['checksum','schema','namespace','legacy'] as const)('refuses an invalid %s admission before changing the client',async kind=>{
 const server=await source(),client=doc(),before=Y.encodeStateAsUpdate(client);let checkpoint:RetainedCheckpoint=server.checkpoint;
 if(kind==='checksum'){const update=checkpoint.update;update[update.length-1]^=1;checkpoint={manifest:checkpoint.manifest,update};}
 if(kind==='namespace'){const other=doc(),editor=make(other,'Other',{fragmentName:'other'});checkpoint=await captureRetainedCheckpoint(other,editor.state.schema,version,'other');}
 if(kind==='legacy')checkpoint={manifest:{...checkpoint.manifest,format:'fountain-legacy-checkpoint/1'} as any,update:checkpoint.update};
 const editor=make(client,'Local template',admission(()=>checkpoint,kind==='schema'?'wrong-schema':version));await settled(editor,'error');expect(editor.getText()).toBe('Local template');expect(Y.encodeStateAsUpdate(client)).toEqual(before);
});

it('refuses an independently initialized local room instead of merging or dropping either source',async()=>{
 const server=await source(),client=doc(),original=make(client,'Offline draft');original.destroy();const before=Y.encodeStateAsUpdate(client),editor=make(client,'Offline draft',admission(()=>server.checkpoint));await settled(editor,'error');expect(editor.getText()).toBe('Offline draft');expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(server.editor.getText()).toBe('Authoritative paper');
});

it('merges same-room offline operations with the admitted snapshot before exposing the document',async()=>{
 const server=await source(),client=doc();Y.applyUpdate(client,server.checkpoint.update);const offline=make(client,'Ignored');offline.dispatch(offline.createTransaction().insertText([0,0],0,'OFFLINE '));offline.destroy();server.editor.dispatch(server.editor.createTransaction().insertText([0,0],server.editor.state.doc.child(0).textContent.length,' SERVER'));const checkpoint=await captureRetainedCheckpoint(server.document,server.editor.state.schema,version),editor=make(client,'OFFLINE Authoritative paper',admission(()=>checkpoint));await settled(editor);expect(editor.getText()).toBe('OFFLINE Authoritative paper SERVER');Y.applyUpdate(server.document,Y.encodeStateAsUpdate(client));expect(server.editor.getJSON()).toEqual(editor.getJSON());
});

it('keeps a declared empty structured root in the staged inventory and applies its admission policy', async () => {
  const server = await source(), client = doc();
  const localMap = client.getMap('fountain:structured-attributes');
  const before = Y.encodeStateAsUpdate(client);
  expect(before).toEqual(Uint8Array.of(0, 0));
  await expect(prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain'))
    .rejects.toThrow('requires definitions for the saved structured attribute map');
  expect(client.share.get('fountain:structured-attributes')).toBe(localMap);
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
});

it('admits a fresh client with an empty host map without replacing that map', async () => {
  const server = await source(), client = doc();
  const map = client.getMap('host-metadata'), before = Y.encodeStateAsUpdate(client);
  const candidate = await prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain');
  expect(candidate.document.toJSON()).toEqual(server.editor.getJSON());
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  candidate.install('admission');
  expect(client.share.get('host-metadata')).toBe(map);
  expect(map.size).toBe(0);
  expect(Y.encodeStateVector(client)).toEqual(Y.encodeStateVector(server.document));
});

it('keeps offline-only edits isolated through admission and refuses a stale installation', async () => {
  const server = await source(), client = doc();
  Y.applyUpdate(client, server.checkpoint.update);
  const offline = make(client);
  offline.dispatch(offline.createTransaction().insertText([0, 0], 0, 'Offline '));
  const draft = offline.getJSON(), before = Y.encodeStateAsUpdate(client);
  expect(Y.encodeStateAsUpdate(server.document, Y.encodeStateVector(client))).toEqual(Uint8Array.of(0, 0));
  const prepare = () => prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain');
  const candidate = await prepare();
  expect(candidate.document.toJSON()).toEqual(draft);
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  offline.dispatch(offline.createTransaction().insertText([0, 0], 0, 'New '));
  expect(() => candidate.install('stale')).toThrow('changed shared state');
  const ready = await prepare(), latest = Y.encodeStateAsUpdate(client);
  ready.install('offline');
  expect(Y.encodeStateAsUpdate(client)).toEqual(latest);
  expect(ready.document.toJSON()).toEqual(offline.getJSON());
  expect(offline.getText()).toBe('New Offline Authoritative paper');
  expect(server.editor.getText()).toBe('Authoritative paper');
});

it('merges large mixed-script histories and detects a deletion after staging even with equal clocks', async () => {
  const server = doc(), client = doc();
  const text = '東京 🐸 שלום A\u0301 '.repeat(3000);
  const author = make(server, text);
  Y.applyUpdate(client, Y.encodeStateAsUpdate(server));
  const offline = make(client);
  offline.dispatch(offline.createTransaction().insertText([0, 0], 0, 'Left '));
  author.dispatch(author.createTransaction().insertText([0, 0], text.length, ' Right'));
  const schema = author.state.schema;
  const checkpoint = await captureRetainedCheckpoint(server, schema, version);
  expect(checkpoint.update.byteLength).toBeGreaterThan(64 * 1024);
  const prepare = () => prepareRetainedAdmission(client, checkpoint, schema, version, 'fountain');
  const before = Y.encodeStateAsUpdate(client);
  const stale = await prepare();
  expect(stale.document.textContent).toBe('Left ' + text + ' Right');
  expect(Buffer.compare(Y.encodeStateAsUpdate(client), before)).toBe(0);
  const vector = Y.encodeStateVector(client);
  offline.dispatch(offline.createTransaction().replaceText([0, 0], 0, 1, ''));
  expect(Y.encodeStateVector(client)).toEqual(vector);
  expect(() => stale.install('late')).toThrow('changed shared state');
  expect(offline.getText()).toBe('eft ' + text);
  const replay = doc();
  // Match the active editor's undo history, which retains the deleted letter.
  replay.gc = false;
  Y.applyUpdate(replay, Y.encodeStateAsUpdate(client));
  Y.applyUpdate(replay, checkpoint.update);
  const ready = await prepare();
  ready.install('accepted');
  expect(offline.getText()).toBe('eft ' + text + ' Right');
  expect(Buffer.compare(Y.encodeStateAsUpdate(client), Y.encodeStateAsUpdate(replay))).toBe(0);
});

it('checks the room gate even when only the offline client has additional records', async () => {
  const server = await source(), client = doc();
  Y.applyUpdate(client, server.checkpoint.update);
  client.getXmlFragment('fountain').insert(1, [new Y.XmlElement('extra')]);
  const before = Y.encodeStateAsUpdate(client);
  await expect(prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain'))
    .rejects.toThrow('compatible retained room');
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
});

it('rejects colliding writer clocks before connecting or changing either document', async () => {
  const server = await source(), client = doc();
  Y.applyUpdate(client, server.checkpoint.update);
  const offline = make(client);
  // A restored copy accidentally resumed the original writer's identity.
  server.document.clientID = client.clientID;
  offline.dispatch(offline.createTransaction().insertText([0, 0], 0, 'Draft '));
  server.editor.dispatch(server.editor.createTransaction().insertText([0, 0], 0, 'Final '));
  const checkpoint = await captureRetainedCheckpoint(server.document, server.editor.state.schema, version);
  const before = Y.encodeStateAsUpdate(client);
  expect(Y.encodeStateVector(client)).toEqual(Y.encodeStateVector(server.document));
  expect(before).not.toEqual(checkpoint.update);
  await expect(prepareRetainedAdmission(client, checkpoint, server.editor.state.schema, version, 'fountain'))
    .rejects.toThrow(/conflicting writer/i);
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  expect(offline.getText()).toBe('Draft Authoritative paper');
  expect(server.editor.getText()).toBe('Final Authoritative paper');
});

it('keeps a conflicting offline draft disconnected even when the saved writer clock is ahead', async () => {
  const server = await source(), client = doc();
  Y.applyUpdate(client, server.checkpoint.update);
  server.document.clientID = client.clientID;
  client.getMap('review').set('label', 'Local note');
  const remote = server.document.getMap('review');
  remote.set('label', 'Shared note');
  remote.set('extra', 'Later edit');
  const checkpoint = await captureRetainedCheckpoint(server.document, server.editor.state.schema, version);
  const before = Y.encodeStateAsUpdate(client);
  const provider = { connect: vi.fn(), disconnect: vi.fn() };
  const editor = make(client, 'Unsaved draft', { provider, ...admission(() => checkpoint) });
  await settled(editor, 'error');
  expect(getCollaborationState(editor)?.error?.message).toMatch(/conflicting writer/i);
  expect(provider.connect).not.toHaveBeenCalled();
  expect(editor.getText()).toBe('Unsaved draft');
  expect(client.getMap('review').toJSON()).toEqual({ label: 'Local note' });
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  expect(remote.toJSON()).toEqual({ label: 'Shared note', extra: 'Later edit' });
});

it('includes an offline deletion even when the client and checkpoint state vectors match', async () => {
  const server = await source(), client = doc();
  Y.applyUpdate(client, server.checkpoint.update);
  const text = [...client.getMap<Y.Text>('fountain-text:texts').values()][0];
  text.delete(1, 1);
  expect(Y.encodeStateVector(client)).toEqual(Y.encodeStateVector(server.document));
  const before = Y.encodeStateAsUpdate(client);
  expect(before).not.toEqual(server.checkpoint.update);
  const candidate = await prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain');
  expect(candidate.document.textContent).toBe('uthoritative paper');
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  candidate.install('admission');
  expect(make(client).getText()).toBe('uthoritative paper');
});

it('preserves the remote transaction on a current client and receives deletion-only catch-up', async () => {
  const server = await source(), client = doc();
  Y.applyUpdate(client, server.checkpoint.update);
  const before = Y.encodeStateAsUpdate(client);
  const transactions = vi.fn<(transaction: Y.Transaction) => void>(), updates = vi.fn();
  client.on('afterTransaction', transactions);
  client.on('update', updates);

  const current = await prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain');
  expect(current.document.toJSON()).toEqual(server.editor.getJSON());
  current.install('unchanged checkpoint');
  const admissionTransactions = transactions.mock.calls.filter(([transaction]) => transaction.origin === 'unchanged checkpoint');
  expect(admissionTransactions).toHaveLength(1);
  expect(admissionTransactions[0]?.[0].local).toBe(false);
  expect(updates).not.toHaveBeenCalled();
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);

  const text = [...server.document.getMap<Y.Text>('fountain-text:texts').values()][0]!;
  text.delete(1, 1);
  const deleted = await captureRetainedCheckpoint(server.document, server.editor.state.schema, version);
  expect(Y.encodeStateVector(client)).toEqual(Y.encodeStateVector(server.document));
  expect(deleted.update).not.toEqual(before);
  const catchUp = await prepareRetainedAdmission(client, deleted, server.editor.state.schema, version, 'fountain');
  expect(catchUp.document.textContent).toBe('uthoritative paper');
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  catchUp.install('deletion catch-up');
  expect(updates).toHaveBeenCalledOnce();
  expect(Y.encodeStateAsUpdate(client)).toEqual(deleted.update);
  // A second reconnect has the same deletion history on both sides.
  transactions.mockClear();
  updates.mockClear();
  const matched = await prepareRetainedAdmission(client, deleted, server.editor.state.schema, version, 'fountain');
  expect(matched.document.textContent).toBe('uthoritative paper');
  matched.install('matched deletion history');
  const replay = transactions.mock.calls.filter(([tx]) => tx.origin === 'matched deletion history');
  expect(replay).toHaveLength(1);
  expect(replay[0]![0].local).toBe(false);
  expect(replay[0]![0].changed.size).toBe(0);
  expect(updates).not.toHaveBeenCalled();
  expect(Y.encodeStateAsUpdate(client)).toEqual(deleted.update);
  expect(make(client).getText()).toBe('uthoritative paper');
});

it('stages a pending local delta together with its missing checkpoint dependencies', async () => {
  const server = await source(), client = doc(), base = Y.encodeStateVector(server.document);
  server.editor.dispatch(server.editor.createTransaction().insertText([0, 0], 0, 'PENDING '));
  Y.applyUpdate(client, Y.encodeStateAsUpdate(server.document, base));
  expect(client.store.pendingStructs).not.toBeNull();
  const before = Y.encodeStateAsUpdate(client);
  const candidate = await prepareRetainedAdmission(client, server.checkpoint, server.editor.state.schema, version, 'fountain');
  expect(candidate.document.toJSON()).toEqual(server.editor.getJSON());
  expect(Y.encodeStateAsUpdate(client)).toEqual(before);
  candidate.install('admission');
  expect(client.store.pendingStructs).toBeNull();
  expect(Y.encodeStateVector(client)).toEqual(Y.encodeStateVector(server.document));
});

it('retains the invalid-update error for a checkpoint with unresolved dependencies', async () => {
  const server = await source(), remote = doc(), client = doc();
  const external = remote.getText('external');
  external.insert(0, 'First');
  const baseline = Y.encodeStateVector(remote);
  external.insert(5, ' pending');
  Y.applyUpdate(server.document, Y.encodeStateAsUpdate(remote, baseline));
  expect(server.document.store.pendingStructs).not.toBeNull();
  const checkpoint = await captureRetainedCheckpoint(server.document, server.editor.state.schema, version);
  await expect(prepareRetainedAdmission(client, checkpoint, server.editor.state.schema, version, 'fountain'))
    .rejects.toMatchObject({ code: 'invalid-update' });
  expect(Y.encodeStateAsUpdate(client)).toEqual(Uint8Array.of(0, 0));
});

it('does not publish presence or call provider status listeners while admission is pending',async()=>{
 const server=await source(),client=doc(),pending=deferred<RetainedCheckpoint>(),listeners=new Set<Function>(),write=vi.fn(),awareness={getLocalState:()=>null,getStates:()=>new Map(),setLocalStateField:write,on:vi.fn(),off:vi.fn()},provider:YjsProvider={awareness,connect:vi.fn(),on:vi.fn((_event,listener)=>{listeners.add(listener);}),off:vi.fn((_event,listener)=>{listeners.delete(listener);})},editor=make(client,'Local template',{provider,...admission(()=>pending.promise)});
 expect(write).not.toHaveBeenCalled();expect(listeners.size).toBe(0);pending.resolve(server.checkpoint);await settled(editor);expect(write).toHaveBeenCalled();expect(listeners.size).toBe(1);editor.destroy();expect(listeners.size).toBe(0);
});

it('does not add admission to the public legacy adapter or change its synchronous behavior',()=>{
 const document=doc(),kit=composeExtensions([CoreExtension,createYjsCollaborationExtension({document,user:{id:'legacy',name:'Legacy',color:'#7048e8'}})]),editor=createEditor({schema:kit.schema,plugins:kit.plugins,content:content('Legacy source')});cleanup.push(()=>editor.destroy());expect(status(editor)).toBe('connected');expect(document.getXmlFragment('fountain').get(0)?.toString()).toContain('Legacy source');
});

it.each([{schemaVersion:version,load:null},{schemaVersion:'',load:()=>{}},{schemaVersion:'bad\nversion',load:()=>{}}])('rejects invalid admission options before constructing a session (%j)',contract=>{
 const document=doc(),before=Y.encodeStateAsUpdate(document);expect(()=>new RetainedYjsCollaborationAdapter({document,user:{id:'author',name:'Author',color:'#7048e8'},admission:contract as any})).toThrow('admission contract');expect(Y.encodeStateAsUpdate(document)).toEqual(before);
});

it('cleans up an asynchronous transport failure after admission and can retry the valid room',async()=>{
 const server=await source(),client=doc(),provider={connect:vi.fn().mockRejectedValueOnce(new Error('Transport refused')).mockResolvedValue(undefined),disconnect:vi.fn()},editor=make(client,'Local template',{provider,...admission(()=>server.checkpoint)});await settled(editor,'error');expect(provider.disconnect).toHaveBeenCalledTimes(1);expect(editor.getJSON()).toEqual(server.editor.getJSON());expect(reconnectCollaboration(editor)).toBe(true);await settled(editor);expect(provider.connect).toHaveBeenCalledTimes(2);expect(client.getXmlFragment('fountain').length).toBe(1);
});

it('refuses a staged admission if the client wire changes before installation',async()=>{
 const server=await source(),client=doc(),candidate=await prepareRetainedAdmission(client,server.checkpoint,server.editor.state.schema,version,'fountain');client.getMap('external').set('draft','KEEP');const before=Y.encodeStateAsUpdate(client);expect(()=>candidate.install('admission')).toThrow('changed shared state');expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(client.getXmlFragment('fountain').length).toBe(0);
});

it('refuses conflicting auxiliary root types before importing any authoritative bytes',async()=>{
 const server=await source(),client=doc();client.getText('fountain:document').insert(0,'KEEP');const before=Y.encodeStateAsUpdate(client);await expect(prepareRetainedAdmission(client,server.checkpoint,server.editor.state.schema,version,'fountain')).rejects.toThrow('root types conflict');expect(Y.encodeStateAsUpdate(client)).toEqual(before);
});

it('owns the admission schema version and loader before an asynchronous response',async()=>{
 const server=await source(),client=doc(),pending=deferred<RetainedCheckpoint>(),contract={schemaVersion:version,load:()=>pending.promise},editor=make(client,'Local template',{admission:contract});contract.schemaVersion='replaced';contract.load=()=>Promise.reject(new Error('Replaced loader'));pending.resolve(server.checkpoint);await settled(editor);expect(editor.getJSON()).toEqual(server.editor.getJSON());
});

it('preserves an actual legacy client document instead of overwriting it during admission',async()=>{
 const server=await source(),client=doc(),kit=composeExtensions([CoreExtension,createYjsCollaborationExtension({document:client,user:{id:'old',name:'Old',color:'#7048e8'}})]),old=createEditor({schema:kit.schema,plugins:kit.plugins,content:content('Legacy draft')});old.destroy();const before=Y.encodeStateAsUpdate(client),editor=make(client,'Legacy draft',admission(()=>server.checkpoint));await settled(editor,'error');expect(Y.encodeStateAsUpdate(client)).toEqual(before);expect(editor.getText()).toBe('Legacy draft');
});

it.each([false, true])('installs a private large V1 update with the original transaction origin (offline edits %s)', async offline => {
  const server = await source(), client = doc(), control = doc();
  if (offline) {
    Y.applyUpdate(client, server.checkpoint.update);
    const local = make(client);
    local.dispatch(local.createTransaction().insertText([0, 0], 0, 'Offline '));
    Y.applyUpdate(control, Y.encodeStateAsUpdate(client));
  }
  const tail = '🌊 abcde axcde '.repeat(5000);
  server.editor.dispatch(server.editor.createTransaction().insertText([0, 0], 'Authoritative paper'.length, tail));
  const checkpoint = await captureRetainedCheckpoint(server.document, server.editor.state.schema, version);
  const bytes = checkpoint.update;
  expect(Y.encodeStateAsUpdate(server.document, Y.encodeStateVector(client)).length).toBeGreaterThan(65536);
  Y.applyUpdate(control, bytes);
  const before = Y.encodeStateAsUpdate(client);
  const candidate = await prepareRetainedAdmission(client, { manifest: checkpoint.manifest, update: bytes },
    server.editor.state.schema, version, 'fountain');
  expect(candidate.document.textContent).toBe((offline ? 'Offline ' : '') + 'Authoritative paper' + tail);
  expect(Buffer.compare(Y.encodeStateAsUpdate(client), before)).toBe(0);
  bytes.fill(0);
  const origin = {}, observed: unknown[] = [];
  client.on('update', (_update, source) => observed.push(source));
  candidate.install(origin);
  expect(observed).toHaveLength(1);
  expect(observed[0]).toBe(origin);
  expect(Buffer.compare(Y.encodeStateAsUpdate(client), Y.encodeStateAsUpdate(control))).toBe(0);
  expect(() => candidate.install(origin)).toThrow('already installed');
});
