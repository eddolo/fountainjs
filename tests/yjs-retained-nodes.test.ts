// @vitest-environment node
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { retainedIdentityAllocator, retainedSeedAllocator, RetainedNodeStore, type RetainedNodeProjection, type RetainedNodeSeed } from '../src/yjs/retained-nodes';

const factory = (prefix: string) => { let value = 0; return () => `${prefix}-${value++}`; };
const flatten = (node: RetainedNodeProjection): readonly RetainedNodeProjection[] => [node, ...node.content.flatMap(flatten)];
const seedNode = (id: string, content: readonly RetainedNodeSeed[] = []): RetainedNodeSeed => ({ id, type: 'paragraph', content });

it('preserves writer bits, counter boundaries and disjoint namespaces for compact seed IDs', () => {
  const doc = new Y.Doc();
  try {
    const ids = new Set<string>();
    for (const client of [0, 873142, 36 ** 4 - 1, 36 ** 4, 0x3fffffff, 0x40000000,
      0x7fffffff, 0x80000000, 0xbfffffff, 0xc0000000, 0xfffffffe, 0xffffffff, 0x100000000]) {
      doc.clientID = client;
      const allocate = retainedSeedAllocator(doc);
      for (let i = 0; i <= 1296; i++) {
        const value = allocate();
        if (client < 36 ** 4 || client > 0xffffffff) {
          expect(value).toBe('s' + client.toString(36) + '-' + i.toString(36));
        } else if ([0, 35, 36, 1295, 1296].includes(i)) {
          expect(value).toMatch(/^[A-D][A-Za-z0-9_-]{5}[0-9a-z]+$/);
          const bytes = Buffer.alloc(6);
          bytes.writeUInt32BE(client, 2);
          expect(value.slice(0, 6)).toBe(bytes.toString('base64url').slice(2));
          expect(value.slice(6)).toBe(i.toString(36));
        }
        ids.add(value);
      }
    }
    expect(ids.size).toBe(13 * 1297);
  } finally { doc.destroy(); }
});

it('keeps all controller bits separate from the sequence across counter width changes', () => {
  const ids = new Set<string>();
  for (const uuid of ['00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000001',
    'ffffffff-ffff-4fff-bfff-ffffffffffff', 'ffffffff-ffff-4fff-bfff-fffffffffffe']) {
    const next = retainedIdentityAllocator(uuid);
    const expected = BigInt('0x' + uuid.replaceAll('-', ''));
    for (let i = 0; i <= 1296; i++) {
      const value = next();
      if ([0, 35, 36, 1295, 1296].includes(i)) {
        const controller = [...value.slice(0, 25)].reduce((n, digit) => n * 36n + BigInt(parseInt(digit, 36)), 0n);
        expect(controller).toBe(expected);
        expect(value.slice(25)).toBe(i.toString(36));
        expect(value).toMatch(/^[a-z0-9]{26,28}$/);
      }
      ids.add(value);
    }
  }
  expect(ids.size).toBe(4 * 1297);
});

it('validates the only live child after a tombstone and rechecks a corrected reference', () => {
  const doc = new Y.Doc();
  try {
    const store = new RetainedNodeStore(doc, 'single', factory('local'));
    store.seed([seedNode('parent', [seedNode('only')])]);
    const record = doc.getMap<Y.Map<unknown>>('single:nodes').get('parent')!;
    const children = record.get('children') as Y.Array<unknown>;
    const original = children.get(0);
    const expected = store.project();
    doc.transact(() => {
      children.delete(0);
      children.push([{ id: 'only', token: 'only', extra: true }]);
      expect(() => store.project()).toThrow('Invalid retained child reference');
      children.delete(0);
      children.push([original]);
      expect(store.project()).toEqual(expected);
    });
    expect(store.project()).toEqual(expected);
  } finally { doc.destroy(); }
});

it('checks repeated paragraph metadata and text layouts on every projection', () => {
  const doc = new Y.Doc();
  try {
    const store = new RetainedNodeStore(doc, 'plain', factory('local'));
    const layout = { field: 'leaf', empty: false };
    store.seed([
      { ...seedNode('one'), attrs: { align: 'left' } },
      { ...seedNode('two', [{ id: 'leaf', type: 'text', textLayout: layout, content: [] }]), attrs: { align: 'left' } },
      { ...seedNode('three'), attrs: { align: 'right' } },
      seedNode('four'),
    ]);
    const expected = store.project();
    const [one, two, three, four] = expected.root.content;
    expect(two.attrs).toEqual({ align: 'left' });
    expect(two.attrs).not.toBe(one.attrs);
    expect(three.attrs).toEqual({ align: 'right' });
    expect(four.attrs).toBeUndefined();
    expect(two.content[0].textLayout).toEqual(layout);
    const records = doc.getMap<Y.Map<unknown>>('plain:nodes');
    const leaf = records.get('leaf')!;
    leaf.set('textLayout', { ...layout, empty: 0 });
    expect(() => store.project()).toThrow('Invalid retained text layout');
    leaf.set('textLayout', layout);
    const bare = records.get('four')!;
    bare.set('unexpected', 'left');
    expect(() => store.project()).toThrow('Unknown retained node metadata');
    bare.delete('unexpected');
    expect(store.project()).toEqual(expected);
  } finally { doc.destroy(); }
});

it('seeds nested identities, opaque metadata and text layouts that reopen and remain editable by a peer', () => {
  const document = new Y.Doc(), remote = new Y.Doc(), origin = {};
  const store = new RetainedNodeStore(document, 'seed', factory('local'), origin);
  const content: RetainedNodeSeed[] = [{ ...seedNode('quote', [{ ...seedNode('text'), type: 'text', textLayout: { field: 'text', empty: true } }]), type: 'blockquote',
    attrs: { owner: 'Ada', source: { exact: '\\alpha + β', nested: [1, true] } }, marks: [{ type: 'custom', attrs: { keep: true } }] }, seedNode('last')];
  try {
    store.setAttribute('root', 'source', { retained: true }); store.seed(content);
    expect([...document.getMap('seed:identities').keys()]).toEqual(['quote', 'text', 'last']);
    expect(store.placementIdentity('text')).toBe('text');
    const projected = store.project(); expect(projected.issues).toEqual([]);
    expect(projected.root).toMatchObject({ attrs: { source: { retained: true } }, content: [
      { id: 'quote', type: 'blockquote', attrs: content[0].attrs, marks: content[0].marks, content: [{ id: 'text', type: 'text', textLayout: { field: 'text', empty: true } }] }, { id: 'last' },
    ] });
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(document));
    const peer = new RetainedNodeStore(remote, 'seed', factory('peer'));
    expect(peer.project()).toEqual(projected); store.move('text', 'last', 0); peer.setAttribute('text', 'annotation', 'remote');
    expect(store.placementIdentity('text')).not.toBe('text');
    expect(document.getMap('seed:identities').get('text')).toBe(true);
    const before = Y.encodeStateAsUpdate(document), after = Y.encodeStateAsUpdate(remote); Y.applyUpdate(remote, before); Y.applyUpdate(document, after);
    expect(store.project()).toEqual(peer.project());
    expect(store.project().root.content[1].content[0]).toMatchObject({ id: 'text', attrs: { annotation: 'remote' }, textLayout: { field: 'text', empty: true } });
  } finally { document.destroy(); remote.destroy(); }
});

it('reserves the short seed token once even with a matching custom node ID', () => {
  const document = new Y.Doc({ gc: false });
  try {
    const store = new RetainedNodeStore(document, 'seed', () => 's');
    store.seed([seedNode('first'), seedNode('s')], true);
    expect(store.childrenOf('root')).toEqual(['first', 's']);
    expect(store.placementIdentity('s')).toBe('s');
    expect(store.placementIdentity('first')).toBe('s');
    expect(() => store.move('first', 's', 0)).toThrow('fresh retained identity');
    const tokens = document.getMap('seed:identities');
    expect([...tokens.keys()]).toEqual(['s']);
    const writes = [...document.store.clients.values()].flat().filter(item => item instanceof Y.Item && item.parent === tokens);
    expect(writes).toHaveLength(1);
  } finally { document.destroy(); }
});

it('recovers initial placements by node and rejects reuse of a sibling ID absent from the token pool', () => {
  const document = new Y.Doc(), remote = new Y.Doc();
  try {
    const store = new RetainedNodeStore(document, 'seed', factory('writer'));
    store.seed([seedNode('first', [seedNode('inner')]), seedNode('second')], true);
    const before = store.project();
    expect([...document.getMap('seed:identities').keys()]).toEqual(['s']);
    const placements = document.getMap('seed:placements');
    placements.delete('inner');
    placements.delete('second');
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(document));
    const peer = new RetainedNodeStore(remote, 'seed', () => 'inner');
    expect(peer.project()).toEqual(before);
    expect(() => peer.create({ type: 'paragraph' })).toThrow('fresh retained identity');
    expect(() => peer.move('second', 'first', 0)).toThrow('fresh retained identity');
    expect(peer.project()).toEqual(before);
    store.move('inner', 'second', 0);
    expect(store.placementIdentity('inner')).toBe('writer-0');
    expect(store.placementIdentity('second')).toBe('s');
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(document, Y.encodeStateVector(remote)));
    expect(peer.project()).toEqual(store.project());
    expect(peer.childrenOf('second')).toEqual(['inner']);
    expect(peer.childrenOf('first')).toEqual([]);
  } finally { document.destroy(); remote.destroy(); }
});

it('stores fresh sibling references together and preserves order through later peer moves and reopening', () => {
  const document = new Y.Doc(), remote = new Y.Doc();
  try {
    const store = new RetainedNodeStore(document, 'seed', factory('local'));
    store.seed([seedNode('first', [seedNode('nested-a'), seedNode('nested-b')]), seedNode('second'), seedNode('third')]);
    const top = document.getArray('seed:root-children');
    const nodes = document.getMap<Y.Map<unknown>>('seed:nodes');
    const nested = nodes.get('first')!.get('children') as Y.Array<unknown>;
    expect(Y.getTypeChildren(top).map(item => item.length)).toEqual([3]);
    expect(Y.getTypeChildren(nested).map(item => item.length)).toEqual([2]);

    Y.applyUpdate(remote, Y.encodeStateAsUpdate(document));
    const peer = new RetainedNodeStore(remote, 'seed', factory('peer'));
    peer.move('second', 'first', 1);
    Y.applyUpdate(document, Y.encodeStateAsUpdate(remote, Y.encodeStateVector(document)));
    expect(store.childrenOf('root')).toEqual(['first', 'third']);
    expect(store.childrenOf('first')).toEqual(['nested-a', 'second', 'nested-b']);
    expect(store.project()).toEqual(peer.project());
  } finally { document.destroy(); remote.destroy(); }
});

it('rejects an invalid sibling batch before writing any of its records', () => {
  const document = new Y.Doc(), store = new RetainedNodeStore(document, 'batch', factory('local'));
  try {
    const before = Y.encodeStateAsUpdate(document);
    expect(() => store.createSiblings([{ type: 'paragraph' }, { type: 'paragraph', attrs: { bad: NaN } }], 'root')).toThrow();
    expect(Y.encodeStateAsUpdate(document)).toEqual(before);
  } finally { document.destroy(); }
});

it('keeps empty mark registers sparse across creation and reopen while retaining older empty registers', () => {
  const document = new Y.Doc(), reopened = new Y.Doc();
  try {
    const store = new RetainedNodeStore(document, 'seed', factory('local'));
    store.seed([{ ...seedNode('sparse'), marks: [] }, seedNode('older')]);
    const nodes = document.getMap<Y.Map<unknown>>('seed:nodes');
    expect(nodes.get('sparse')!.has('marks')).toBe(false);
    nodes.get('older')!.set('marks', '[]');
    const created = store.create({ type: 'paragraph', marks: [] });
    expect(nodes.get(created)!.has('marks')).toBe(false);
    expect(store.placementIdentity(created)).toBe(created);
    const marked = store.create({ type: 'paragraph', marks: [{ type: 'custom' }] });
    expect(document.getMap('seed:identities').size).toBe(4);
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(document));
    const reader = new RetainedNodeStore(reopened, 'seed', factory('reader'));
    expect(reader.project().root.content.map(node => node.marks ?? [])).toEqual([[], [], [], [{ type: 'custom' }]]);
    expect(reopened.getMap<Y.Map<unknown>>('seed:nodes').get('older')!.get('marks')).toBe('[]');
  } finally { document.destroy(); reopened.destroy(); }
});

it.each(['duplicate', 'reserved identity', 'metadata', 'layout', 'sparse', 'extended', 'depth', 'count'] as const)('refuses an invalid %s seed before any shared write', kind => {
  const document = new Y.Doc(), store = new RetainedNodeStore(document, 'seed', factory('local'));
  let content: readonly RetainedNodeSeed[] = [seedNode('first'), seedNode('second')];
  if (kind === 'duplicate') content = [seedNode('first'), seedNode('first')];
  if (kind === 'reserved identity') content = [seedNode('first'), seedNode('root')];
  if (kind === 'metadata') content = [seedNode('first'), { ...seedNode('second'), attrs: { invalid: undefined } }];
  if (kind === 'layout') content = [seedNode('first'), { ...seedNode('second'), textLayout: { field: 'second', empty: true } }];
  if (kind === 'sparse') content = [seedNode('first'), , seedNode('third')] as RetainedNodeSeed[];
  if (kind === 'extended') content = Object.assign([seedNode('first')], { extra: true });
  if (kind === 'depth') { let nested = seedNode('leaf'); for (let index = 0; index < 101; index++) nested = seedNode(`parent-${index}`, [nested]); content = [nested]; }
  if (kind === 'count') content = Array.from({ length: 100_001 }, (_, index) => seedNode(`node-${index}`));
  try {
    const before = Y.encodeStateAsUpdate(document); expect(() => store.seed(content)).toThrow(); expect(Y.encodeStateAsUpdate(document)).toEqual(before);
    expect(store.project().root.content).toEqual([]);
  } finally { document.destroy(); }
});

it.each(['nodes', 'placements', 'identities', 'root-children'] as const)('refuses fresh seeding over existing %s data', kind => {
  const document = new Y.Doc(), store = new RetainedNodeStore(document, 'seed', factory('local'));
  try {
    if (kind === 'root-children') document.getArray('seed:root-children').push([{ id: 'foreign', token: 'foreign-placement' }]);
    else document.getMap(`seed:${kind}`).set('foreign', kind === 'nodes' ? new Y.Map() : true);
    const before = Y.encodeStateAsUpdate(document); expect(() => store.seed([seedNode('first')])).toThrow('empty pools'); expect(Y.encodeStateAsUpdate(document)).toEqual(before);
  } finally { document.destroy(); }
});

it('preserves foreign writes made by a seed input getter and refuses to continue seeding', () => {
  const document = new Y.Doc(), store = new RetainedNodeStore(document, 'seed', factory('local')), content = seedNode('first');
  Object.defineProperty(content, 'type', { get: () => { document.getMap('seed:identities').set('foreign', true); return 'paragraph'; } });
  try {
    expect(() => store.seed([content])).toThrow('empty pools'); expect(document.getMap('seed:identities').get('foreign')).toBe(true);
    expect(document.getMap('seed:nodes').size).toBe(0); expect(document.getArray('seed:root-children').length).toBe(0);
  } finally { document.destroy(); }
});

function peers() {
  const leftDoc = new Y.Doc(), rightDoc = new Y.Doc(), leftOrigin = {}, rightOrigin = {};
  const left = new RetainedNodeStore(leftDoc, 'candidate-nodes', factory('left'), leftOrigin);
  const paragraph = left.create({ type: 'paragraph', attrs: { nodeId: 'original-block', label: 'Alpha', owner: 'Ada', custom: { source: ['keep', 12, true] } } });
  const a = left.create({ type: 'callout', attrs: { title: 'A' } }), b = left.create({ type: 'blockquote', attrs: { title: 'B' } });
  Y.applyUpdate(rightDoc, Y.encodeStateAsUpdate(leftDoc));
  const right = new RetainedNodeStore(rightDoc, 'candidate-nodes', factory('right'), rightOrigin);
  return { leftDoc, rightDoc, leftOrigin, rightOrigin, left, right, paragraph, a, b,
    sync: (reverse = false) => {
      const updateA = Y.encodeStateAsUpdate(leftDoc), updateB = Y.encodeStateAsUpdate(rightDoc);
      if (reverse) { Y.applyUpdate(rightDoc, updateA, 'peer'); Y.applyUpdate(leftDoc, updateB, 'peer'); }
      else { Y.applyUpdate(leftDoc, updateB, 'peer'); Y.applyUpdate(rightDoc, updateA, 'peer'); }
    }, destroy: () => { leftDoc.destroy(); rightDoc.destroy(); },
  };
}

it.each([false, true])('preserves concurrent metadata on the same record through reparenting (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    const record = pair.rightDoc.getMap('candidate-nodes:nodes').get(pair.paragraph);
    pair.left.move(pair.paragraph, pair.a, 0); pair.right.setAttribute(pair.paragraph, 'owner', 'Grace'); pair.sync(reverse);
    const projected = pair.left.project(); expect(projected).toEqual(pair.right.project()); expect(projected.issues).toEqual([]);
    const parent = projected.root.content.find(node => node.id === pair.a)!;
    expect(parent.content[0]).toMatchObject({ id: pair.paragraph, attrs: { nodeId: 'original-block', owner: 'Grace', custom: { source: ['keep', 12, true] } } });
    expect(pair.rightDoc.getMap('candidate-nodes:nodes').get(pair.paragraph)).toBe(record);
  } finally { pair.destroy(); }
});

it.each([false, true])('chooses one placement after concurrent moves without duplicating the node (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    pair.left.move(pair.paragraph, pair.a, 0); pair.right.move(pair.paragraph, pair.b, 0); pair.sync(reverse);
    const left = pair.left.project(), right = pair.right.project(); expect(left).toEqual(right); expect(left.issues).toEqual([]);
    expect(flatten(left.root).filter(node => node.id === pair.paragraph)).toHaveLength(1);
    expect(left.root.content.filter(parent => parent.content.some(node => node.id === pair.paragraph))).toHaveLength(1);
  } finally { pair.destroy(); }
});

it.each([false, true])('projects concurrent parent cycles deterministically without repair writes or dropping nodes (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    pair.left.move(pair.a, pair.b, 0); pair.right.move(pair.b, pair.a, 0); pair.sync(reverse);
    const before = Y.encodeStateVector(pair.leftDoc), left = pair.left.project(), right = pair.right.project();
    expect(left).toEqual(right); expect(Y.encodeStateVector(pair.leftDoc)).toEqual(before);
    expect(left.issues).toEqual([{ kind: 'cycle-lifted', id: [pair.a, pair.b].sort().at(-1) }]);
    expect(flatten(left.root).map(node => node.id).sort()).toEqual(['root', pair.paragraph, pair.a, pair.b].sort());
  } finally { pair.destroy(); }
});

it.each(['paragraph', 'heading', 'bullet_list', 'table', 'image_super', 'custom_widget'])(
  'retains opaque %s metadata and descendants while its parent changes', type => {
    const pair = peers();
    try {
      const block = pair.left.create({ type, attrs: { source: { exact: '\\alpha + β', items: [1, 2] } }, marks: [{ type: 'test_mark', attrs: { value: 'retained' } }] });
      const child = pair.left.create({ type: 'text_partition', attrs: { partition: 'stream-part' } }, block);
      pair.sync(); pair.left.move(block, pair.a, 0); pair.right.setAttribute(child, 'annotation', 'peer change'); pair.sync();
      const actual = flatten(pair.left.project().root).find(node => node.id === block)!;
      expect(actual).toMatchObject({ type, attrs: { source: { exact: '\\alpha + β', items: [1, 2] } },
        marks: [{ type: 'test_mark', attrs: { value: 'retained' } }], content: [{ id: child, attrs: { partition: 'stream-part', annotation: 'peer change' } }] });
      expect(pair.left.project()).toEqual(pair.right.project());
    } finally { pair.destroy(); }
  });

it('merges concurrent initial documents through stable named root containers', () => {
  const a = new Y.Doc(), b = new Y.Doc();
  try {
    const left = new RetainedNodeStore(a, 'init', factory('left')), right = new RetainedNodeStore(b, 'init', factory('right'));
    const x = left.create({ type: 'paragraph', attrs: { label: 'Left' } }), y = right.create({ type: 'paragraph', attrs: { label: 'Right' } });
    const updateA = Y.encodeStateAsUpdate(a), updateB = Y.encodeStateAsUpdate(b); Y.applyUpdate(a, updateB); Y.applyUpdate(b, updateA);
    expect(left.project()).toEqual(right.project());
    expect(left.project().root.content.map(node => node.id).sort()).toEqual([x, y].sort());
    expect(left.project().issues).toEqual([]);
  } finally { a.destroy(); b.destroy(); }
});

it('merges independent attribute fields and retains the peer update during author-scoped move undo/redo', () => {
  const pair = peers(), undo = new Y.UndoManager([...pair.left.scope], { trackedOrigins: new Set([pair.leftOrigin]), captureTimeout: 0 });
  try {
    pair.left.move(pair.paragraph, pair.a, 0); pair.right.setAttribute(pair.paragraph, 'owner', 'Grace'); pair.sync();
    expect(undo.undo()).toBeTruthy(); pair.sync();
    expect(pair.left.project().root.content[0]).toMatchObject({ id: pair.paragraph, attrs: { owner: 'Grace' } });
    expect(undo.redo()).toBeTruthy(); pair.sync();
    expect(pair.left.project().root.content.find(node => node.id === pair.a)!.content[0]).toMatchObject({ id: pair.paragraph, attrs: { owner: 'Grace' } });
    expect(pair.left.project()).toEqual(pair.right.project());
  } finally { undo.destroy(); pair.destroy(); }
});

it('retains record identity during type and mark changes while merging another attribute field', () => {
  const pair = peers();
  try {
    const record = pair.leftDoc.getMap('candidate-nodes:nodes').get(pair.paragraph);
    pair.left.setType(pair.paragraph, 'heading'); pair.left.setMarks(pair.paragraph, [{ type: 'test_mark' }]);
    pair.right.setAttribute(pair.paragraph, 'owner', 'Grace'); pair.sync();
    expect(pair.leftDoc.getMap('candidate-nodes:nodes').get(pair.paragraph)).toBe(record);
    expect(pair.left.project().root.content[0]).toMatchObject({ type: 'heading', marks: [{ type: 'test_mark' }], attrs: { owner: 'Grace' } });
    expect(pair.left.project()).toEqual(pair.right.project());
  } finally { pair.destroy(); }
});

it('keeps deletion ownership through a concurrent move and restores peer metadata on undo', () => {
  const pair = peers(), undo = new Y.UndoManager([...pair.left.scope], { trackedOrigins: new Set([pair.leftOrigin]), captureTimeout: 0 });
  try {
    pair.left.remove(pair.paragraph); pair.right.move(pair.paragraph, pair.b, 0); pair.right.setAttribute(pair.paragraph, 'owner', 'Grace'); pair.sync();
    expect(flatten(pair.left.project().root).some(node => node.id === pair.paragraph)).toBe(false);
    expect(undo.undo()).toBeTruthy(); pair.sync();
    expect(pair.left.project().root.content.find(node => node.id === pair.b)!.content[0]).toMatchObject({ id: pair.paragraph, attrs: { owner: 'Grace' } });
    expect(pair.left.project()).toEqual(pair.right.project());
  } finally { undo.destroy(); pair.destroy(); }
});

it('rejects malformed metadata, cycles, bounds and bad identity factories before shared mutation', () => {
  const pair = peers();
  try {
    const before = Y.encodeStateVector(pair.leftDoc);
    expect(() => pair.left.move(pair.a, pair.a, 0)).toThrow('cycle');
    expect(() => pair.left.create({ type: 'paragraph', attrs: { invalid: NaN } })).toThrow();
    expect(() => pair.left.create({ type: 'paragraph' }, pair.a, 3)).toThrow();
    expect(() => pair.left.setAttribute(pair.paragraph, 'x'.repeat(201), 'bad')).toThrow();
    expect(() => pair.left.setAttribute(pair.paragraph, 'sparse', new Array(2))).toThrow('sparse');
    expect(() => pair.left.setAttribute(pair.paragraph, 'symbols', { [Symbol()]: 'lost' })).toThrow('symbol');
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(before);
    const broken = new RetainedNodeStore(pair.leftDoc, 'candidate-nodes', () => pair.paragraph);
    expect(() => broken.create({ type: 'paragraph' })).toThrow('fresh');
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(before);
  } finally { pair.destroy(); }
});

it('detects disconnected records even when every visible placement is valid during a transaction', () => {
  const doc = new Y.Doc();
  const store = new RetainedNodeStore(doc, 'tree', factory('test'));
  try {
    store.seed([seedNode('one', [seedNode('nested')]), seedNode('two')]);
    const original = store.project();
    const references = doc.getArray('tree:root-children');
    doc.transact(() => {
      const second = references.get(1);
      references.delete(1, 1);
      const vector = Y.encodeStateVector(doc);
      expect(store.project().issues).toEqual([{ kind: 'unattached', id: 'two' }]);
      expect(Y.encodeStateVector(doc)).toEqual(vector);
      references.insert(1, [second]);
      expect(store.project()).toEqual(original);
    });
  } finally { doc.destroy(); }
});

it('shares decoded attribute names without sharing values or bypassing metadata checks', () => {
  const doc = new Y.Doc();
  const store = new RetainedNodeStore(doc, 'tree', factory('test'));
  try {
    store.seed([
      { ...seedNode('one'), attrs: { align: 'left' } },
      { ...seedNode('two'), attrs: { align: 'right' } },
      { ...seedNode('many'), attrs: Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['field' + (300 - i), i])) },
    ]);
    const first = store.project().root.content;
    expect(first.map(node => node.attrs?.align)).toEqual(['left', 'right', undefined]);
    expect(Object.keys(first[2].attrs!)).toEqual(Object.keys(first[2].attrs!).sort());
    expect(first[2].attrs).toMatchObject({ field1: 299, field300: 0 });
    store.setAttribute('one', 'align', 'center');
    expect(store.project().root.content[0].attrs?.align).toBe('center');
    expect(first[0].attrs?.align).toBe('left');
    const record = doc.getMap<Y.Map<unknown>>('tree:nodes').get('two')!;
    record.set('deleted', 0);
    expect(() => store.project()).toThrow('Invalid retained node metadata');
    record.delete('deleted');
    record.set('attr:invalid', 'false');
    expect(() => store.project()).toThrow('Invalid retained attribute encoding');
  } finally { doc.destroy(); }
});

it('isolates repeated projected fields and checks the exact encoded key and value', () => {
  const doc = new Y.Doc();
  const store = new RetainedNodeStore(doc, 'tree', factory('test'));
  try {
    const metadata = { items: ['item'] };
    const values = [{ align: 'left' }, { align: 'left' }, { side: 'left' }, { side: 'right' },
      { metadata }, { metadata }, { align: 'left', side: 'right' }];
    store.seed(values.map((attrs, i) => ({ ...seedNode('p' + i), attrs })));
    const projected = store.project().root.content.map(node => node.attrs!);
    expect(projected).toEqual(values);
    expect(projected[0]).not.toBe(projected[1]);
    expect(projected[4].metadata).not.toBe(projected[5].metadata);
    const record = doc.getMap<Y.Map<unknown>>('tree:nodes').get('p1')!;
    const field = [...record.keys()].find(key => key.startsWith('attr:'))!;
    record.set(field, 'left');
    expect(() => store.project()).toThrow(SyntaxError);
    record.set(field, JSON.stringify('right'));
    expect(store.project().root.content[1].attrs).toEqual({ align: 'right' });
  } finally { doc.destroy(); }
});

it('validates metadata on a complete tree and rejects an extra reserved record', () => {
  const doc = new Y.Doc();
  const store = new RetainedNodeStore(doc, 'tree', factory('test'));
  try {
    store.seed([seedNode('one', [seedNode('nested')])]);
    const nodes = doc.getMap<Y.Map<unknown>>('tree:nodes');
    const nested = nodes.get('nested')!;
    nested.set('unexpected', true);
    expect(() => store.project()).toThrow('Unknown retained node metadata');
    nested.delete('unexpected');
    expect(store.project().issues).toEqual([]);
    nodes.set('root', new Y.Map());
    expect(() => store.project()).toThrow('Invalid retained node identity');
  } finally { doc.destroy(); }
});

it('reports nested duplicates once across a recovery pass and follows a moved child', () => {
  const doc = new Y.Doc();
  try {
    const store = new RetainedNodeStore(doc, 'nested', factory('local'));
    store.seed([seedNode('first', [seedNode('child')]), seedNode('second'), seedNode('removed')]);
    const children = doc.getMap<Y.Map<unknown>>('nested:nodes').get('first')!.get('children') as Y.Array<unknown>;
    children.push([children.get(0)]);
    const expected = [{ kind: 'duplicate-reference', id: 'child' }];
    expect(store.project().issues).toEqual(expected);
    store.remove('removed');
    expect(store.project().issues).toEqual(expected);
    store.move('child', 'second', 0);
    const result = store.project();
    expect(result.issues).toEqual([]);
    expect(result.root.content.map(parent => parent.content.map(child => child.id))).toEqual([[], ['child']]);
  } finally { doc.destroy(); }
});

it('renders a duplicated active placement once and reports it without destructive repair', () => {
  const pair = peers();
  try {
    const references = pair.leftDoc.getArray('candidate-nodes:root-children');
    references.push([references.get(0)]);
    const state = Y.encodeStateVector(pair.leftDoc), projected = pair.left.project();
    expect(flatten(projected.root).filter(node => node.id === pair.paragraph)).toHaveLength(1);
    expect(projected.issues).toEqual([{ kind: 'duplicate-reference', id: pair.paragraph }]);
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state);
  } finally { pair.destroy(); }
});

it('does not overwrite a future representation version', () => {
  const pair = peers();
  try {
    pair.left.metadata.set('version', 'future-format'); const before = Y.encodeStateVector(pair.leftDoc);
    expect(() => pair.left.project()).toThrow('Unsupported');
    expect(() => new RetainedNodeStore(pair.leftDoc, 'candidate-nodes', factory('unused'))).toThrow('Unsupported');
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(before);
  } finally { pair.destroy(); }
});

it('reopens a moved structured record from saved shared state without depending on process objects', () => {
  const pair = peers(), document = new Y.Doc();
  try {
    pair.left.move(pair.paragraph, pair.a, 0); pair.left.setAttribute(pair.paragraph, 'owner', 'Grace');
    Y.applyUpdate(document, Y.encodeStateAsUpdate(pair.leftDoc));
    const reopened = new RetainedNodeStore(document, 'candidate-nodes', factory('reopened'));
    expect(reopened.project()).toEqual(pair.left.project());
    const added = reopened.create({ type: 'paragraph', attrs: { label: 'New session' } });
    expect(reopened.project().root.content.some(node => node.id === added)).toBe(true);
  } finally { document.destroy(); pair.destroy(); }
});

it('projects concurrent attribute fields in a deterministic order for document equality and hashing', () => {
  const pair = peers();
  try {
    pair.left.setAttribute(pair.paragraph, 'zeta', 'left'); pair.right.setAttribute(pair.paragraph, 'alpha', 'right'); pair.sync();
    expect(pair.left.project()).toEqual(pair.right.project());
    expect(JSON.stringify(pair.left.project().root)).toBe(JSON.stringify(pair.right.project().root));
  } finally { pair.destroy(); }
});

it('reads pending metadata on every projection without shared repair or stale results after a rejected read', () => {
  const pair = peers();
  try {
    const first = pair.left.project(), record = pair.leftDoc.getMap('candidate-nodes:nodes').get(pair.paragraph) as Y.Map<unknown>;
    pair.leftDoc.transact(() => {
      record.set('type', 'heading');
      expect(pair.left.project().root.content[0].type).toBe('heading');
      expect(first.root.content[0].type).toBe('paragraph');
      record.set('unknown-field', 'preserve');
      const state = Y.encodeStateVector(pair.leftDoc);
      expect(() => pair.left.project()).toThrow('Unknown retained node metadata');
      expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state);
      record.delete('unknown-field');
      expect(pair.left.project().root.content[0].type).toBe('heading');
    });
  } finally { pair.destroy(); }
});

it('counts live metadata toward the projection limit after attribute deletions', () => {
  const pair = peers();
  try {
    const record = pair.leftDoc.getMap('candidate-nodes:nodes').get(pair.paragraph) as Y.Map<unknown>;
    pair.leftDoc.transact(() => {
      // The paragraph starts with standard fields. Fill the rest with valid
      // attribute entries, then add one live entry above the metadata limit.
      const keys = Array.from({ length: 1_006 - record.size }, (_, index) => `attr:${(index + 0x1000).toString(16)}`);
      for (const key of keys) record.set(key, 'null');
      expect(() => pair.left.project()).toThrow('Invalid retained node metadata');
      for (const key of keys) record.delete(key);
      const before = Y.encodeStateAsUpdate(pair.leftDoc);
      expect(pair.left.project().root.content[0].type).toBe('paragraph');
      expect(Y.encodeStateAsUpdate(pair.leftDoc)).toEqual(before);
    });
  } finally { pair.destroy(); }
});

it('projects pending moves, deletion and restoration without changing earlier ownership snapshots', () => {
  const pair = peers();
  try {
    const first = pair.left.project();
    pair.leftDoc.transact(() => {
      pair.left.move(pair.paragraph, pair.a, 0);
      const moved = pair.left.project();
      expect(moved.root.content.find(node => node.id === pair.a)!.content[0].id).toBe(pair.paragraph);
      pair.left.remove(pair.paragraph);
      expect(flatten(pair.left.project().root).some(node => node.id === pair.paragraph)).toBe(false);
      const record = pair.leftDoc.getMap('candidate-nodes:nodes').get(pair.paragraph) as Y.Map<unknown>;
      record.set('deleted', false); pair.left.move(pair.paragraph, pair.b, 0);
      const beforeRead = Y.encodeStateAsUpdate(pair.leftDoc), restored = pair.left.project();
      expect(restored.root.content.find(node => node.id === pair.b)!.content[0].id).toBe(pair.paragraph);
      expect(Y.encodeStateAsUpdate(pair.leftDoc)).toEqual(beforeRead);
      expect(first.root.content[0].id).toBe(pair.paragraph);
      expect(moved.root.content.find(node => node.id === pair.a)!.content[0].id).toBe(pair.paragraph);
    });
  } finally { pair.destroy(); }
});

it.each(['parent', 'token', 'extra'] as const)('refuses a newly malformed %s placement and recovers within the same outer transaction', field => {
  const pair = peers();
  try {
    const valid = pair.left.project(), placements = pair.leftDoc.getMap('candidate-nodes:placements'), original = placements.get(pair.paragraph) as Record<string, unknown>;
    pair.leftDoc.transact(() => {
      placements.set(pair.paragraph, { ...original, [field]: field === 'extra' ? true : 'bad identity!' });
      const before = Y.encodeStateAsUpdate(pair.leftDoc);
      expect(() => pair.left.project()).toThrow('Invalid retained placement');
      expect(Y.encodeStateAsUpdate(pair.leftDoc)).toEqual(before);
      placements.set(pair.paragraph, original);
      expect(pair.left.project()).toEqual(valid);
    });
  } finally { pair.destroy(); }
});

it('reads each placement once after a complete deletion and restores moved children on undo', () => {
  const pair = peers();
  const undo = new Y.UndoManager([...pair.left.scope], { trackedOrigins: new Set([pair.leftOrigin]), captureTimeout: 0 });
  try {
    pair.left.move(pair.paragraph, pair.a, 0);
    const before = pair.left.project();
    pair.left.remove(pair.paragraph);
    pair.sync();
    const placements = pair.rightDoc.getMap('candidate-nodes:placements');
    const get = vi.spyOn(placements, 'get');
    const result = pair.right.project();
    // Two current parents, the original root reference and its moved copy.
    expect(get).toHaveBeenCalledTimes(4);
    get.mockRestore();
    expect(result.issues).toEqual([]);
    expect(result.root.displacedChild).toBeUndefined();
    expect(flatten(result.root).map(node => node.id)).toEqual(['root', pair.a, pair.b]);
    expect(undo.undo()).toBeTruthy();
    pair.sync();
    expect(pair.right.project()).toEqual(before);
  } finally { undo.destroy(); pair.destroy(); }
});

it('still validates a deleted node placement referenced by the visible parent', () => {
  const pair = peers();
  try {
    pair.left.project(); pair.left.remove(pair.paragraph);
    pair.leftDoc.getMap('candidate-nodes:placements').set(pair.paragraph, { parent: 'root', token: null });
    const before = Y.encodeStateAsUpdate(pair.leftDoc);
    expect(() => pair.left.project()).toThrow('Invalid retained placement');
    expect(Y.encodeStateAsUpdate(pair.leftDoc)).toEqual(before);
  } finally { pair.destroy(); }
});

it.each([{ id: 'bad id', token: 'bad id' }, { id: 'valid', token: 'bad token' }])(
  'rejects invalid child references even when the token repeats the identity %j', reference => {
    const pair = peers();
    try {
      pair.leftDoc.getArray('candidate-nodes:root-children').push([reference]);
      expect(() => pair.left.project()).toThrow('Invalid retained child reference');
    } finally { pair.destroy(); }
  },
);

it.each(['unplaced', 'claimed', 'malformed'] as const)('checks %s references outside the node pool without changing the shared data', kind => {
  const pair = peers();
  try {
    const valid = pair.left.project(), references = pair.leftDoc.getArray('candidate-nodes:root-children');
    references.push(Array.from({ length: 128 }, (_, index) => ({ id: `absent-${index}`, token: `absent-token-${index}` })));
    const placements = pair.leftDoc.getMap('candidate-nodes:placements');
    if (kind !== 'unplaced') placements.set('absent-0', { parent: 'root', token: kind === 'claimed' ? 'absent-token-0' : null });
    const before = Y.encodeStateAsUpdate(pair.leftDoc);
    if (kind === 'unplaced') expect(pair.left.project()).toEqual(valid);
    else expect(() => pair.left.project()).toThrow(kind === 'claimed' ? 'Unknown retained node' : 'Invalid retained placement');
    expect(Y.encodeStateAsUpdate(pair.leftDoc)).toEqual(before);
    placements.delete('absent-0'); expect(pair.left.project()).toEqual(valid);
  } finally { pair.destroy(); }
});

it('rechecks deleted ancestors, hidden identities and tombstones during the same transaction', () => {
  const pair = peers();
  try {
    const nodes = pair.leftDoc.getMap('candidate-nodes:nodes');
    const original = pair.left.project();
    const parent = nodes.get(pair.paragraph) as Y.Map<unknown>;
    pair.leftDoc.transact(() => {
      parent.set('deleted', true);
      const hidden = pair.left.project();
      expect(hidden.root.content.some(node => node.id === pair.paragraph)).toBe(false);
      expect(pair.left.project()).toEqual(hidden);
      parent.set('deleted', false);
      expect(pair.left.project()).toEqual(original);
      nodes.set('bad id', new Y.Map());
      expect(() => pair.left.project()).toThrow('Invalid retained node identity');
      nodes.delete('bad id');
      expect(pair.left.project()).toEqual(original);
    });
  } finally { pair.destroy(); }
});

it('reads a replacement record at the same identity within a pending transaction', () => {
  const pair = peers();
  try {
    const nodes = pair.leftDoc.getMap('candidate-nodes:nodes'), original = nodes.get(pair.paragraph) as Y.Map<unknown>;
    const first = pair.left.project();
    pair.leftDoc.transact(() => {
      const replacement = original.clone(); nodes.set(pair.paragraph, replacement); replacement.set('type', 'heading');
      const projected = pair.left.project();
      expect(projected.root.content[0]).toMatchObject({ id: pair.paragraph, type: 'heading', attrs: { owner: 'Ada' } });
      expect(first.root.content[0].type).toBe('paragraph');
    });
  } finally { pair.destroy(); }
});

it('checks node-pool capacity before traversing even during a caller-owned transaction', () => {
  const document = new Y.Doc(), store = new RetainedNodeStore(document, 'bounds', factory('bound'));
  try {
    const nodes = document.getMap('bounds:nodes');
    document.transact(() => {
      for (let index = 0; index <= 100_000; index++) nodes.set(`entry-${index}`, true);
      const state = Y.encodeStateVector(document);
      expect(() => store.project()).toThrow('Retained node pool is too large');
      expect(Y.encodeStateVector(document)).toEqual(state);
    });
    expect(() => store.project()).toThrow('Retained node pool is too large');
  } finally { document.destroy(); }
});

it('returns fresh child-order batches after a move inside the same outer transaction', () => {
  const pair = peers();
  try {
    const first = pair.left.childrenOfMany(['root', pair.a, pair.b]);
    pair.leftDoc.transact(() => {
      pair.left.move(pair.paragraph, pair.a, 0);
      const second = pair.left.childrenOfMany(['root', pair.a, pair.b]);
      expect(second.get(pair.a)).toEqual([pair.paragraph]);
      expect(first.get(pair.a)).toEqual([]);
      pair.left.move(pair.paragraph, pair.b, 0);
      expect(pair.left.childrenOfMany([pair.a, pair.b]).get(pair.b)).toEqual([pair.paragraph]);
      expect(second.get(pair.a)).toEqual([pair.paragraph]);
    });
  } finally { pair.destroy(); }
});
