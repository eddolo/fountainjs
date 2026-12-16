// @vitest-environment node
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { LEAF, ORDER, RetainedTextStore, type RetainedTextSeed, type RetainedTextRun } from '../src/yjs/retained-text';

const plain = (store: RetainedTextStore, id: string) => store.project(id).runs.map(run => run.text).join('');

it('reserves escaped styles at the exact provenance limit before writing any seed run', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'limit');
  try {
    const envelope = JSON.stringify({ id: '9007199254740991:9007199254740991', attributes: { z: '', a: '😀' } });
    const room = 2_000_000 - envelope.length;
    const z = '\0'.repeat(Math.floor(room / 6)) + 'x'.repeat(room % 6);
    const first = { id: 'first', stream: 'one', runs: [{ text: 'first' }] };
    const last = (value: string) => ({ id: 'last', stream: 'two', runs: [{ text: 'last', attributes: { z: value, a: '😀' } }] });
    const before = Y.encodeStateAsUpdate(document);
    expect(() => store.seed([first, last(z + 'x')])).toThrow('provenance is too large');
    expect(Y.encodeStateAsUpdate(document)).toEqual(before);
    store.seed([first, last(z)]);
    expect(store.project('last').runs[0].attributes).toEqual({ a: '😀', z });
    expect([...document.getMap('limit:styles').values()]).toContain(JSON.stringify({ a: '😀', z }));
  } finally { store.destroy(); document.destroy(); }
});

it('resolves a peer cursor by live stream identity without enumerating unrelated text', () => {
  const doc = new Y.Doc(), store = new RetainedTextStore(doc, 'local'), other = new RetainedTextStore(doc, 'foreign');
  try {
    store.seed(Array.from({ length: 500 }, (_, i) => ({
      stream: 'stream' + i, id: 'part' + i, runs: [{ text: 'Draft' }],
    })));
    other.create('stream499', 'part499', [{ text: 'Draft' }]);
    const anchor = store.relative('part499', 3, -1);
    const foreign = other.relative('part499', 3, -1);
    const pool = doc.getMap<Y.Text>('local:texts');
    const scan = vi.spyOn(pool, Symbol.iterator);
    expect(store.resolve(anchor)).toEqual({ id: 'part499', offset: 3, association: -1 });
    expect(store.resolve(foreign)).toBeUndefined();
    expect(store.resolve(Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(doc.getText('loose'), 0)))).toBeUndefined();
    pool.set('stream499', new Y.Text('replacement'));
    expect(store.resolve(anchor)).toBeUndefined();
    expect(scan).not.toHaveBeenCalled();
  } finally { store.destroy(); other.destroy(); doc.destroy(); }
});

it('validates IDs at stream and partition entry points before reusing a checked owner', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  try {
    const longest = 'Z' + '0_.:-'.repeat(39) + 'test';
    store.create(longest, longest, [{ text: 'A', attributes: { [LEAF]: longest, [ORDER]: '[]' } }]);
    expect(store.partitions(longest)[0].id).toBe(longest);
    expect(store.project(longest).id).toBe(longest);
    for (const id of ['', '.a', 'a/', 'a\n', 'é', longest + 'a', '__proto__', 'constructor', 'prototype']) {
      document.getMap('seed:texts').set(id, new Y.Text());
      document.getMap('seed:owners').set(id, id);
      expect(() => store.partitions(id)).toThrow('Unknown retained text stream');
      expect(() => store.project(id)).toThrow('Unknown retained text partition');
    }
  } finally { store.destroy(); document.destroy(); }
});

it('reads a compact single run with the same offsets and formatting as a stream with edit history', () => {
  const document = new Y.Doc({ gc: false }), store = new RetainedTextStore(document, 'seed');
  const attributes = { [LEAF]: 'first', [ORDER]: '[]' };
  store.create('stream', 'first', [{ text: 'A🌱B', attributes }]);
  const text = document.getMap<Y.Text>('seed:texts').get('stream')!;
  const delta = vi.spyOn(text, 'toDelta');
  try {
    const compact = store.project('first');
    expect(compact).toEqual({ id: 'first', streamId: 'stream', from: 1, to: 5, runs: [{ text: 'A🌱B', attributes }] });
    expect(delta).not.toHaveBeenCalled();
    expect(Object.isFrozen(compact.runs[0].attributes)).toBe(true);

    store.insert('first', 1, 'X', attributes);
    store.delete('first', 1, 2);
    delta.mockClear();
    expect(store.project('first')).toEqual(compact);
    expect(delta).toHaveBeenCalledOnce();
  } finally { delta.mockRestore(); store.destroy(); document.destroy(); }
});

it('avoids a second index of plain leaf styles and keeps complex styles cached across room reads', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  try {
    const entries = Array.from({ length: 200 }, (_, i) => ({
      stream: 'stream' + i, id: 'field' + i,
      runs: [{ text: 'Paragraph ' + i, attributes: { [LEAF]: 'leaf' + i, [ORDER]: '[]' } }],
    }));
    store.seed(entries);
    const ids = entries.map(entry => entry.id);
    const before = store.projectMany(ids);
    expect(store['decodedStyles'].size).toBe(0);
    const styles = document.getMap<string>('seed:styles');
    const key = [...styles.keys()][0];
    const original = styles.get(key)!;
    const marked = { ...JSON.parse(original), strong: '{}' };
    styles.set(key, JSON.stringify(marked));
    const first = store.project('field0').runs[0].attributes;
    expect(first).toEqual(marked);
    expect(store.project('field0').runs[0].attributes).toBe(first);
    expect(store['decodedStyles'].size).toBe(1);
    styles.set(key, original);
    expect(store.projectMany(ids)).toEqual(before);
  } finally { store.destroy(); document.destroy(); }
});

it.each(['{}', JSON.stringify({ href: '/guide', title: 'A "quote" in 日本語' })])(
  'shares only the canonical mark suffix and keeps each paragraph identity on replay (%s)', payload => {
  const doc = new Y.Doc(), store = new RetainedTextStore(doc, 'marked');
  const key = 'm_007300740072006f006e0067_0';
  const entries = Array.from({ length: 100 }, (_, i) => ({
    stream: 's' + i, id: 'p' + i, runs: [{ text: 'Line ' + i, attributes: {
      [LEAF]: 'leaf' + i, [ORDER]: JSON.stringify([key]), [key]: payload,
    } }],
  }));
  try {
    store.seed(entries);
    const projected = store.projectMany(entries.map(entry => entry.id));
    for (const { id, runs } of entries) {
      expect(projected.get(id)?.runs).toEqual(runs);
      expect(Object.isFrozen(projected.get(id)?.runs[0].attributes)).toBe(true);
    }
    expect(store['decodedStyles'].size).toBe(0);
    const styles = doc.getMap<string>('marked:styles'), first = [...styles.keys()][0];
    const original = styles.get(first)!;
    const read = () => store.project('p0').runs[0].attributes;
    styles.set(first, original.replace('leaf0', 'le\\u0061f0'));
    expect(read()).toEqual(entries[0].runs[0].attributes);
    styles.set(first, original.replace('leaf0', 'leaf0","extra":"yes'));
    expect(read()).toEqual({ ...entries[0].runs[0].attributes, extra: 'yes' });
    styles.set(first, original.replace(JSON.stringify(payload), JSON.stringify('[]')));
    expect(read()?.[key]).toBe('[]');
    styles.set(first, original.replace('leaf0', 'bad"leaf'));
    expect(read).toThrow();
    styles.set(first, original);
    expect(read()).toEqual(entries[0].runs[0].attributes);
  } finally { store.destroy(); doc.destroy(); }
});

it('validates each alternating mark once without sharing leaf IDs or trusting changed styles', () => {
  const doc = new Y.Doc(), store = new RetainedTextStore(doc, 'alternating');
  const entries = Array.from({ length: 50 }, (_, i) => {
    const key = i % 2 ? 'm_0065006d_0' : 'm_007300740072006f006e0067_0';
    return { stream: 's' + i, id: 'p' + i, runs: [{ text: 'Line ' + i, attributes: {
      [LEAF]: 'leaf' + i, [ORDER]: JSON.stringify([key]), [key]: '{}',
    } }] };
  });
  try {
    store.seed(entries);
    const styles = doc.getMap<string>('alternating:styles');
    const definitions = new Set(styles.values());
    const parse = vi.spyOn(JSON, 'parse');
    try {
      const projected = store.projectMany(entries.map(entry => entry.id));
      expect(parse.mock.calls.filter(([encoded]) => definitions.has(encoded))).toHaveLength(2);
      for (const entry of entries) expect(projected.get(entry.id)?.runs).toEqual(entry.runs);
    } finally { parse.mockRestore(); }
    const first = [...styles.keys()][0], original = styles.get(first)!;
    styles.set(first, original.replace('leaf0', 'broken"leaf'));
    expect(() => store.project('p0')).toThrow();
    styles.set(first, original);
    expect(store.project('p0').runs).toEqual(entries[0].runs);
  } finally { store.destroy(); doc.destroy(); }
});

it('retains decoded styles for distinct destinations across full reads', () => {
  const doc = new Y.Doc(), store = new RetainedTextStore(doc, 'links');
  const key = 'm_006c0069006e006b_0';
  const entries = Array.from({ length: 10 }, (_, i) => ({
    stream: 's' + i, id: 'p' + i, runs: [{ text: 'Line ' + i, attributes: {
      [LEAF]: 'leaf' + i, [ORDER]: JSON.stringify([key]), [key]: JSON.stringify({ href: '/page/' + i }),
    } }],
  }));
  try {
    store.seed(entries);
    const ids = entries.map(entry => entry.id);
    const first = store.projectMany(ids);
    const second = store.projectMany(ids);
    for (const entry of entries) expect(second.get(entry.id)?.runs).toEqual(entry.runs);
    expect(second.get('p4')?.runs[0].attributes).toBe(first.get('p4')?.runs[0].attributes);
  } finally { store.destroy(); doc.destroy(); }
});

it('reads only exact plain styles directly and rejects an alias for another partition', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  const attributes = { [LEAF]: 'leaf', [ORDER]: '[]' };
  try {
    store.create('stream', 'first', [{ text: 'Alpha', attributes }]);
    const styles = document.getMap('seed:styles'), key = [...styles.keys()][0];
    const read = () => store.projectMany(['first', 'first']).get('first')!.runs[0].attributes;
    expect(read()).toEqual(attributes);
    styles.set(key, '{"fountain_marks":"[]","fountain_leaf":"le\\u0061f"}');
    expect(read()).toEqual(attributes);
    styles.set(key, JSON.stringify({ ...attributes, strong: '{}' }));
    expect(read()).toEqual({ ...attributes, strong: '{}' });
    styles.set(key, '{"fountain_leaf":"leaf","fountain_marks":"[]"}!');
    expect(read).toThrow();
    styles.set(key, JSON.stringify(attributes));
    document.getMap('seed:owners').set('alias', 'stream');
    expect(() => store.projectMany(['first', 'alias'])).toThrow('boundary is missing');
    expect(read()).toEqual(attributes);
  } finally { store.destroy(); document.destroy(); }
});

it('checks the compact boundary owner once per projection and rereads pending changes', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  store.create('stream', 'first', [{ text: 'Alpha' }]);
  const owners = document.getMap('seed:owners');
  const read = vi.spyOn(owners, 'get');
  try {
    document.transact(() => {
      expect(plain(store, 'first')).toBe('Alpha');
      expect(read).toHaveBeenCalledExactlyOnceWith('first');
      owners.set('first', 'missing');
      expect(() => store.project('first')).toThrow('Unknown retained text stream');
      expect(() => store.partitions('stream')).toThrow('Invalid retained text partition owner');
      owners.set('first', 'stream');
      expect(plain(store, 'first')).toBe('Alpha');
    });
  } finally { read.mockRestore(); store.destroy(); document.destroy(); }
});

it('still validates the style reference and owner of an exact compact stream', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  store.create('stream', 'first', [{ text: 'Alpha' }]);
  const text = document.getMap<Y.Text>('seed:texts').get('stream')!;
  const style = text._start?.right?.content;
  try {
    expect(style).toBeInstanceOf(Y.ContentFormat);
    const reference = (style as Y.ContentFormat).value;
    if (!Array.isArray(reference)) throw new Error('Expected a style reference');
    const incomplete = reference.slice();
    delete incomplete[1];
    (style as Y.ContentFormat).value = incomplete;
    expect(() => store.project('first')).toThrow('Invalid retained format provenance');
    (style as Y.ContentFormat).value = [1, 2, -1];
    expect(() => store.project('first')).toThrow('Invalid retained format provenance');
    const owners = document.getMap('seed:owners');
    owners.set('other', 'stream');
    owners.delete('first');
    expect(() => store.project('other')).toThrow('Invalid retained text partition owner');
  } finally { store.destroy(); document.destroy(); }
});

it.each(['metadata', 'existing style', 'other stream', 'partition marker'] as const)('refuses native projection reuse after an unexpected %s change', kind => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'proof');
  try {
    store.seed([{ stream: 'a', id: 'first', runs: [{ text: 'Alpha', attributes: { mark: '1' } }] },
      { stream: 'b', id: 'second', runs: [{ text: 'Beta', attributes: { mark: '1' } }] }]);
    document.transact(transaction => {
      const proof = store.prepareNativeProjection('first', transaction); store.insert('first', 2, 'X', { mark: '1' });
      if (kind === 'metadata') document.getMap('proof:metadata').set('extra', true);
      if (kind === 'existing style') { const styles = document.getMap('proof:styles'), key = [...styles.keys()][0]; styles.set(key, String(styles.get(key)) + ' '); }
      if (kind === 'other stream') store.insert('second', 1, 'Y', { mark: '1' });
      if (kind === 'partition marker') store.split('first', 'third', 1);
      expect(proof.unchangedOutside()).toBe(false); expect(proof.partitions()).toBeUndefined();
    });
  } finally { store.destroy(); document.destroy(); }
});

it('reads all shifted partitions after an eligible native edit and detects delete-only write versions', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'proof');
  try {
    store.create('a', 'first', [{ text: 'Alpha', attributes: { mark: '1' } }]); store.split('first', 'second', 2);
    document.transact(transaction => {
      const proof = store.prepareNativeProjection('first', transaction); store.insert('first', 1, 'X', { mark: '1' });
      expect(proof.unchangedOutside()).toBe(true);
      expect(proof.partitions()).toEqual(store.partitions('a')); expect(plain(store, 'second')).toBe('pha');
      const vector = Y.encodeStateVector(document), stamp = store.writeVersion(transaction);
      store.delete('first', 1, 2); expect(Y.encodeStateVector(document)).toEqual(vector); expect(store.writeVersion(transaction)).not.toBe(stamp);
    });
  } finally { store.destroy(); document.destroy(); }
});

it('refreshes every visible partition in a changed stream and refuses a missing boundary', () => {
  const writer = new Y.Doc(), reader = new Y.Doc();
  const left = new RetainedTextStore(writer, 'proof');
  left.create('a', 'first', [{ text: 'Alpha' }]);
  left.split('first', 'second', 2);
  Y.applyUpdate(reader, Y.encodeStateAsUpdate(writer));
  const right = new RetainedTextStore(reader, 'proof');
  const previous = right.projectMany(['first', 'second']), visible = new Map([['a', 2]]);
  const refresh = (transaction: Y.Transaction) => {
    if (!transaction.local) updated = right.refreshRemotePartitions(transaction, previous, visible);
  };
  let updated: ReturnType<RetainedTextStore['refreshRemotePartitions']>;
  reader.on('afterTransaction', refresh);
  const sync = (edit: () => void) => {
    const vector = Y.encodeStateVector(reader);
    edit();
    Y.applyUpdate(reader, Y.encodeStateAsUpdate(writer, vector));
  };
  try {
    sync(() => left.insert('first', 1, 'X'));
    expect(updated).toEqual(right.partitions('a'));
    expect(previous.get('second')?.from).toBe(updated![1].from - 1);
    const second = left.project('second');
    const stream = writer.getMap<Y.Text>('proof:texts').get('a')!;
    sync(() => stream.delete(second.from - 1, second.to - second.from + 1));
    expect(updated).toBeUndefined();
    expect(() => right.project('second')).toThrow('partition boundary');
  } finally { reader.off('afterTransaction', refresh); left.destroy(); right.destroy(); writer.destroy(); reader.destroy(); }
});

it('checks shared pool bounds once for a remote batch across many streams', () => {
  const pair = peers();
  try {
    const ids = Array.from({ length: 64 }, (_, i) => 'field-' + i);
    for (const id of ids) pair.left.create(id, id, [{ text: 'A' }]);
    pair.sync();
    const previous = pair.left.projectMany(ids);
    const owners = pair.leftDoc.getMap('candidate-text:owners');
    // A physical index over the limit (including tombstones) requires a
    // linear live count. Force that branch without allocating 100k entries.
    const bound = vi.spyOn(owners._map, 'size', 'get').mockReturnValue(100_001);
    const counts = vi.spyOn(owners, 'size', 'get');
    try {
      let result: ReturnType<RetainedTextStore['refreshRemotePartitions']>;
      pair.leftDoc.on('afterTransaction', transaction => {
        if (!transaction.local) result = pair.left.refreshRemotePartitions(transaction, previous, new Map());
      });
      for (const id of ids) pair.right.insert(id, 1, 'B');
      pair.sync();
      expect(result?.map(entry => entry.runs.map(run => run.text).join(''))).toEqual(ids.map(() => 'AB'));
      expect(counts).toHaveBeenCalledOnce();
    } finally { counts.mockRestore(); bound.mockRestore(); }
  } finally { pair.destroy(); }
});

it('requires a visible boundary even when the singleton stream count is implicit', () => {
  const pair = peers();
  try {
    pair.left.create('hidden', 'unused', [{ text: 'Hidden' }]);
    pair.sync();
    const previous = pair.left.projectMany(['first']);
    const received: Array<ReturnType<RetainedTextStore['refreshRemotePartitions']>> = [];
    pair.leftDoc.on('afterTransaction', transaction => {
      if (!transaction.local) received.push(pair.left.refreshRemotePartitions(transaction, previous, new Map()));
    });
    pair.right.insert('unused', 0, '?');
    pair.sync();
    expect(received).toEqual([undefined]);
    pair.right.insert('first', 0, '!');
    pair.sync();
    expect(received[1]).toEqual(pair.left.partitions('stream'));
    const stream = pair.rightDoc.getMap<Y.Text>('candidate-text:texts').get('stream')!;
    stream.delete(0, stream.length);
    pair.sync();
    expect(received).toHaveLength(3);
    expect(received[2]).toBeUndefined();
    expect(() => pair.left.project('first')).toThrow('partition boundary');
  } finally { pair.destroy(); }
});

it('refreshes text alongside a new remote definition and refuses reuse after a definition replacement', () => {
  const pair = peers();
  try {
    const ids = ['first'], visible = new Map([['stream', 1]]);
    let previous = pair.left.projectMany(ids), refresh: ReturnType<RetainedTextStore['refreshRemotePartitions']>;
    pair.leftDoc.on('afterTransaction', transaction => {
      if (!transaction.local) refresh = pair.left.refreshRemotePartitions(transaction, previous, visible);
    });
    pair.right.insert('first', 5, '!');
    pair.sync();
    expect(refresh).toEqual(pair.left.partitions('stream'));

    previous = pair.left.projectMany(ids);
    const styles = pair.rightDoc.getMap('candidate-text:styles'), original = [...styles.keys()][0];
    pair.rightDoc.transact(() => {
      pair.right.insert('first', 6, '?');
      styles.set(original, '{"label":"replaced"}');
    });
    pair.sync();
    expect(refresh).toBeUndefined();
    expect(pair.left.project('first').runs[0].attributes).toEqual({ label: 'replaced' });
  } finally { pair.destroy(); }
});

it('seeds identical wire provenance to sequential creation and reuses those definitions on later insertion', () => {
  const a = new Y.Doc(), b = new Y.Doc(); a.clientID = 101; b.clientID = 101;
  const left = new RetainedTextStore(a, 'seed'), right = new RetainedTextStore(b, 'seed');
  const entries: RetainedTextSeed[] = [{ stream: 'a', id: 'first', runs: [{ text: 'Al', attributes: { strong: '{}' } }, { text: 'pha', attributes: { em: '{}', strong: '{}' } }] },
    { stream: 'b', id: 'second', runs: [{ text: 'Beta', attributes: { strong: '{}', em: '{}' } }] }, { stream: 'c', id: 'empty', runs: [] }];
  try {
    left.seed(entries); b.transact(() => { for (const entry of entries) right.create(entry.stream, entry.id, entry.runs); });
    expect(Y.encodeStateAsUpdate(a)).toEqual(Y.encodeStateAsUpdate(b));
    expect(a.getMap('seed:styles').size).toBe(2); expect(plain(left, 'first')).toBe('Alpha'); expect(left.project('empty').runs).toEqual([]);
    left.insert('second', 2, 'X', { strong: '{}', em: '{}' }); right.insert('second', 2, 'X', { em: '{}', strong: '{}' });
    expect(left.project('second')).toEqual(right.project('second')); expect(a.getMap('seed:styles').size).toBe(2);
  } finally { left.destroy(); right.destroy(); a.destroy(); b.destroy(); }
});

it.each([[false, false], [false, true], [true, false], [true, true]])(
  'reconstructs a single run through concurrent split, formatting and author undo (bulk %s, initially bold %s)', (bulk, bold) => {
  const source = new Y.Doc(), replica = new Y.Doc(), origin = {};
  const left = new RetainedTextStore(source, 'plain');
  const plainStyle = { [LEAF]: 'leaf', [ORDER]: '[]', ...(bold ? { a_lang: '"fr"' } : {}) };
  const boldStyle = { ...plainStyle, [ORDER]: '["strong"]', strong: '{}' };
  const format = bold ? boldStyle : plainStyle;
  const runs = [{ text: 'Alpha', attributes: format }];
  if (bulk) left.seed([{ stream: 'stream', id: 'first', runs }]);
  else left.create('stream', 'first', runs);
  Y.applyUpdate(replica, Y.encodeStateAsUpdate(source));
  const right = new RetainedTextStore(replica, 'plain', origin);
  const history = new Y.UndoManager([...right.scope], { trackedOrigins: new Set([origin]), captureTimeout: 0 });
  const exchange = () => {
    const a = Y.encodeStateAsUpdate(source), b = Y.encodeStateAsUpdate(replica);
    Y.applyUpdate(source, b); Y.applyUpdate(replica, a);
    expect(left.partitions('stream')).toEqual(right.partitions('stream'));
  };
  try {
    const text = source.getMap<Y.Text>('plain:texts').get('stream')!;
    expect(Object.keys(text.toDelta()[1].attributes)).toEqual(['$f']);
    expect(right.project('first').runs).toEqual(runs);

    left.split('first', 'second', 3);
    const changed = bold ? plainStyle : boldStyle;
    right.format('first', 0, 5, { [ORDER]: changed[ORDER], strong: bold ? null : '{}' });
    exchange();
    expect(left.partitions('stream').map(partition => partition.runs)).toEqual(
      ['Alp', 'ha'].map(text => [{ text, attributes: changed }]));
    history.undo();
    exchange();
    expect(left.partitions('stream').map(partition => partition.runs)).toEqual(
      ['Alp', 'ha'].map(text => [{ text, attributes: format }]));
    history.redo();
    exchange();
    expect(left.project('second').runs[0].attributes).toEqual(changed);
    const reopened = new Y.Doc();
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(source));
    const restored = new RetainedTextStore(reopened, 'plain');
    try { expect(restored.partitions('stream')).toEqual(left.partitions('stream')); }
    finally { restored.destroy(); reopened.destroy(); }
  } finally { history.destroy(); left.destroy(); right.destroy(); source.destroy(); replica.destroy(); }
});

it.each([false, true])('keeps mixed run styles separate across a concurrent removal and insertion (reverse %s)', reverse => {
  const a = new Y.Doc(), b = new Y.Doc(), origin = {};
  const left = new RetainedTextStore(a, 'mixed', origin);
  const bold = { [LEAF]: 'one', [ORDER]: '["strong"]', strong: '{}' };
  const middle = { [LEAF]: 'two', [ORDER]: '[]' };
  const italic = { [LEAF]: 'three', [ORDER]: '["em"]', em: '{}' };
  left.create('stream', 'field', [
    { text: 'Bold', attributes: bold }, { text: ' or ', attributes: middle }, { text: 'italic', attributes: italic },
  ]);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const right = new RetainedTextStore(b, 'mixed');
  const undo = new Y.UndoManager([...left.scope], { trackedOrigins: new Set([origin]) });
  const check = (removed: boolean) => {
    const aa = Y.encodeStateAsUpdate(a), bb = Y.encodeStateAsUpdate(b);
    if (reverse) { Y.applyUpdate(b, aa); Y.applyUpdate(a, bb); }
    else { Y.applyUpdate(a, bb); Y.applyUpdate(b, aa); }
    const runs = [
      { text: 'Bold', attributes: removed ? { [LEAF]: 'one', [ORDER]: '[]' } : bold },
      { text: ' or else ', attributes: middle }, { text: 'italic', attributes: italic },
    ];
    for (const store of [left, right]) expect(store.project('field').runs).toEqual(runs);
  };
  try {
    const delta = a.getMap<Y.Text>('mixed:texts').get('stream')!.toDelta();
    expect(delta.slice(1).map((run: { attributes: object }) => Object.keys(run.attributes))).toEqual([['$f'], ['$f'], ['$f']]);
    left.format('field', 0, 4, { strong: null, [ORDER]: '[]' });
    right.insert('field', 7, ' else', middle);
    check(true);
    undo.undo(); check(false);
    undo.redo(); check(true);
  } finally { undo.destroy(); left.destroy(); right.destroy(); a.destroy(); b.destroy(); }
});

it.each([false, true])('retains styled offline insertion after all seeded source text is deleted (reverse exchange: %s)', reverse => {
  const a = new Y.Doc(), b = new Y.Doc(), left = new RetainedTextStore(a, 'seed');
  left.seed([{ stream: 'a', id: 'first', runs: [{ text: 'Alpha', attributes: { strong: '{}' } }] }, { stream: 'b', id: 'empty', runs: [] }]);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); const right = new RetainedTextStore(b, 'seed');
  try {
    left.delete('first', 0, 5); right.insert('first', 2, 'X', { strong: '{}', em: '{}' });
    const aa = Y.encodeStateAsUpdate(a), bb = Y.encodeStateAsUpdate(b);
    if (reverse) { Y.applyUpdate(b, aa); Y.applyUpdate(a, bb); } else { Y.applyUpdate(a, bb); Y.applyUpdate(b, aa); }
    expect(left.project('first')).toEqual(right.project('first')); expect(left.project('first').runs).toEqual([{ text: 'X', attributes: { strong: '{}', em: '{}' } }]);
    expect(left.project('empty').runs).toEqual([]); expect(right.project('empty').runs).toEqual([]);
  } finally { left.destroy(); right.destroy(); a.destroy(); b.destroy(); }
});

it.each(['text', 'attributes', 'stream', 'partition', 'sparse-runs', 'sparse-entries', 'extended-runs', 'text-limit', 'entry-limit', 'style-limit'] as const)(
  'rejects a malformed %s seed before any shared write', kind => {
    const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
    let entries: readonly RetainedTextSeed[] = [{ stream: 'a', id: 'first', runs: [{ text: 'Alpha' }] }, { stream: 'b', id: 'second', runs: [{ text: 'Beta' }] }];
    if (kind === 'text') entries = [entries[0], { ...entries[1], runs: [{ text: 4 } as never] }];
    if (kind === 'attributes') entries = [entries[0], { ...entries[1], runs: [{ text: 'Beta', attributes: { invalid: 4 } as never }] }];
    if (kind === 'stream') entries = [entries[0], { ...entries[1], stream: 'a' }];
    if (kind === 'partition') entries = [entries[0], { ...entries[1], id: 'first' }];
    if (kind === 'sparse-runs') entries = [entries[0], { ...entries[1], runs: [{ text: 'B' }, , { text: 'eta' }] as RetainedTextRun[] }];
    if (kind === 'sparse-entries') entries = [entries[0], , entries[1]] as RetainedTextSeed[];
    if (kind === 'extended-runs') entries = [{ ...entries[0], runs: Object.assign([{ text: 'Alpha' }], { extra: true }) }];
    if (kind === 'text-limit') entries = [entries[0], { ...entries[1], runs: [{ text: 'x'.repeat(10_000_001) }] }];
    if (kind === 'entry-limit') entries = new Array(100_001) as RetainedTextSeed[];
    if (kind === 'style-limit') entries = [{ ...entries[0], runs: Array.from({ length: 100_001 }, (_, index) => ({ text: 'x', attributes: { value: String(index) } })) }];
    try { const before = Y.encodeStateAsUpdate(document); expect(() => store.seed(entries)).toThrow(); expect(Y.encodeStateAsUpdate(document)).toEqual(before); }
    finally { store.destroy(); document.destroy(); }
  },
);

it.each(['texts', 'owners', 'styles'] as const)('refuses text seeding over existing %s data', kind => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  try {
    document.getMap(`seed:${kind}`).set('foreign', kind === 'texts' ? new Y.Text('foreign') : '{}');
    const before = Y.encodeStateAsUpdate(document); expect(() => store.seed([{ stream: 'a', id: 'first', runs: [] }])).toThrow('fresh pools'); expect(Y.encodeStateAsUpdate(document)).toEqual(before);
  } finally { store.destroy(); document.destroy(); }
});

it('preserves foreign style writes from an input getter and refuses text seeding', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed'), run: RetainedTextRun = { text: 'Alpha' };
  Object.defineProperty(run, 'attributes', { get: () => { document.getMap('seed:styles').set('foreign', '{}'); return {}; } });
  try {
    expect(() => store.seed([{ stream: 'a', id: 'first', runs: [run] }])).toThrow('fresh pools'); expect(document.getMap('seed:styles').get('foreign')).toBe('{}');
    expect(document.getMap('seed:texts').size).toBe(0); expect(document.getMap('seed:owners').size).toBe(0);
  } finally { store.destroy(); document.destroy(); }
});

it.each([false, true])('snapshots run text and attributes once before writing (bulk: %s)', bulk => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed'); let textReads = 0, attributeReads = 0;
  const run = { get text() { return ++textReads === 1 ? 'Alpha' : 'changed'; }, get attributes() { attributeReads++; return { strong: '{}' }; } };
  try {
    if (bulk) store.seed([{ stream: 'a', id: 'first', runs: [run] }]); else store.create('a', 'first', [run]);
    expect(plain(store, 'first')).toBe('Alpha'); expect(textReads).toBe(1); expect(attributeReads).toBe(1);
  } finally { store.destroy(); document.destroy(); }
});

it('refuses a fresh seed after text-store destruction', () => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'seed');
  try { store.destroy(); expect(() => store.seed([])).toThrow('destroyed'); } finally { document.destroy(); }
});

it('merges concurrently initialized pools without replacing either shared container', () => {
  const a = new Y.Doc(), b = new Y.Doc();
  const left = new RetainedTextStore(a, 'concurrent-init'), right = new RetainedTextStore(b, 'concurrent-init');
  try {
    left.create('left-stream', 'left-block', [{ text: 'Left' }]);
    right.create('right-stream', 'right-block', [{ text: 'Right' }]);
    const updateA = Y.encodeStateAsUpdate(a), updateB = Y.encodeStateAsUpdate(b);
    Y.applyUpdate(a, updateB); Y.applyUpdate(b, updateA);
    expect(plain(left, 'left-block')).toBe('Left'); expect(plain(left, 'right-block')).toBe('Right');
    expect(plain(right, 'left-block')).toBe('Left'); expect(plain(right, 'right-block')).toBe('Right');
  } finally { left.destroy(); right.destroy(); a.destroy(); b.destroy(); }
});
function peers(value = 'Alpha', reverseIDs?: boolean) {
  const leftDoc = new Y.Doc(), leftOrigin = {}, rightOrigin = {};
  if (reverseIDs !== undefined) leftDoc.clientID = reverseIDs ? 202 : 101;
  const left = new RetainedTextStore(leftDoc, 'candidate-text', leftOrigin);
  left.create('stream', 'first', [{ text: value }]);
  const rightDoc = new Y.Doc(); if (reverseIDs !== undefined) rightDoc.clientID = reverseIDs ? 101 : 202;
  Y.applyUpdate(rightDoc, Y.encodeStateAsUpdate(leftDoc));
  const right = new RetainedTextStore(rightDoc, 'candidate-text', rightOrigin);
  return { leftDoc, rightDoc, left, right, leftOrigin, rightOrigin,
    sync: (reverse = false) => {
      const a = Y.encodeStateAsUpdate(leftDoc), b = Y.encodeStateAsUpdate(rightDoc);
      if (reverse) { Y.applyUpdate(rightDoc, a, 'peer'); Y.applyUpdate(leftDoc, b, 'peer'); }
      else { Y.applyUpdate(leftDoc, b, 'peer'); Y.applyUpdate(rightDoc, a, 'peer'); }
    },
    destroy: () => { left.destroy(); right.destroy(); leftDoc.destroy(); rightDoc.destroy(); },
  };
}

for (const reverse of [false, true]) it.each([false, true])(`does not resurrect a removed mark from a concurrent format snapshot (reverse exchange: ${reverse}, reverse IDs: %s)`, reverseIDs => {
  const pair = peers('Alpha', reverseIDs);
  try {
    pair.left.format('first', 0, 5, { strong: '{}' }); pair.sync();
    pair.left.format('first', 1, 4, { strong: null }); pair.right.format('first', 1, 4, { em: '{}' }); pair.sync(reverse);
    expect(pair.left.project('first').runs).toEqual(pair.right.project('first').runs);
    const middle = pair.left.project('first').runs.filter(run => run.attributes?.em);
    expect(middle.map(run => run.text).join('')).toBe('lph');
    expect(middle.every(run => !run.attributes?.strong)).toBe(true);
  } finally { pair.destroy(); }
});

it.each([false, true])('preserves both independently styled insertions when a third peer deletes all original text (reverse IDs: %s)', reverseIDs => {
  const pair = peers('Alpha', reverseIDs), document = new Y.Doc();
  Y.applyUpdate(document, Y.encodeStateAsUpdate(pair.leftDoc), 'seed');
  const third = new RetainedTextStore(document, 'candidate-text');
  try {
    pair.left.insert('first', 2, 'X', { strong: '{}' }); pair.right.insert('first', 2, 'Y', { em: '{}' }); third.delete('first', 0, 5);
    const updates = [pair.leftDoc, pair.rightDoc, document].map(doc => Y.encodeStateAsUpdate(doc));
    for (const doc of [pair.leftDoc, pair.rightDoc, document]) for (const update of updates) Y.applyUpdate(doc, update, 'peer');
    const runs = pair.left.project('first').runs;
    expect(runs).toEqual(pair.right.project('first').runs); expect(runs).toEqual(third.project('first').runs);
    expect(runs.map(run => run.text).join('').split('').sort().join('')).toBe('XY');
    expect(runs.find(run => run.text.includes('X'))?.attributes).toEqual({ strong: '{}' });
    expect(runs.find(run => run.text.includes('Y'))?.attributes).toEqual({ em: '{}' });
  } finally { third.destroy(); document.destroy(); pair.destroy(); }
});

it('retains opaque format strings exactly and rejects oversized snapshots before writing', () => {
  const pair = peers();
  try {
    const source = JSON.stringify({ source: '\u200b\\alpha\n"quoted"', attrs: JSON.parse('{"__proto__":"data"}') });
    pair.left.insert('first', 2, 'X', { format: source }); pair.sync();
    expect(pair.left.project('first').runs.find(run => run.text === 'X')?.attributes).toEqual({ format: source });
    const state = Y.encodeStateVector(pair.leftDoc);
    expect(() => pair.left.insert('first', 0, 'bad', { a: '\u0000'.repeat(400_000) })).toThrow('provenance is too large');
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state);
  } finally { pair.destroy(); }
});

it.each(['missing', 'invalid', 'missing-fields'] as const)('refuses %s provenance without overwriting the raw shared state', kind => {
  const pair = peers();
  try {
    const text = pair.leftDoc.getMap('candidate-text:texts').get('stream') as Y.Text;
    text.format(1, 1, { '$f': kind === 'missing' ? null : kind === 'invalid' ? '{"id":"bad","attributes":{}}' : '{"id":"1:2","unknown":{}}' });
    const state = Y.encodeStateVector(pair.leftDoc), original = text.toDelta();
    expect(() => pair.left.project('first')).toThrow(/provenance/);
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state); expect(text.toDelta()).toEqual(original);
  } finally { pair.destroy(); }
});

it.each([1, 2])('refuses provisional text codec %s instead of silently converting its existing data', version => {
  const document = new Y.Doc();
  try {
    document.getMap('candidate-text:metadata').set('version', `fountain-retained-text/${version}`);
    const state = Y.encodeStateVector(document);
    expect(() => new RetainedTextStore(document, 'candidate-text')).toThrow('Unsupported');
    expect(Y.encodeStateVector(document)).toEqual(state);
  } finally { document.destroy(); }
});

it('shares one local style definition across insertions and keeps it available through author undo/redo', () => {
  const pair = peers('Alpha', false);
  const manager = new Y.UndoManager([...pair.left.scope], { trackedOrigins: new Set([pair.leftOrigin]), captureTimeout: 0 });
  try {
    pair.left.insert('first', 2, 'X', { strong: '{}' }); pair.left.insert('first', 3, 'Y', { strong: '{}' });
    const definitions = pair.leftDoc.getMap('candidate-text:styles'); expect(definitions.size).toBe(2);
    const original = pair.left.project('first'); pair.sync();
    manager.undo(); manager.undo(); expect(plain(pair.left, 'first')).toBe('Alpha'); expect(definitions.size).toBe(2);
    manager.redo(); manager.redo(); pair.sync(true);
    expect(pair.left.project('first')).toEqual(original); expect(pair.right.project('first')).toEqual(original);
    expect(definitions.size).toBe(2);
  } finally { manager.destroy(); pair.destroy(); }
});

it('uses distinct definition identities for multiple controllers on the same Y.Doc', () => {
  const pair = peers('Alpha', false), second = new RetainedTextStore(pair.leftDoc, 'candidate-text');
  try {
    pair.left.insert('first', 0, 'X', { strong: '{}' }); second.insert('first', 0, 'Y', { em: '{}' }); pair.sync();
    expect(pair.left.project('first').runs).toEqual(second.project('first').runs);
    expect(pair.left.project('first').runs.find(run => run.text === 'X')?.attributes).toEqual({ strong: '{}' });
    expect(pair.left.project('first').runs.find(run => run.text === 'Y')?.attributes).toEqual({ em: '{}' });
  } finally { second.destroy(); pair.destroy(); }
});

it.each(['missing', 'malformed'] as const)('invalidates decoded styles after a %s shared definition change without repairing it', kind => {
  const pair = peers();
  try {
    pair.left.project('first'); const definitions = pair.leftDoc.getMap('candidate-text:styles'), key = [...definitions.keys()][0];
    if (kind === 'missing') definitions.delete(key); else definitions.set(key, '"not a format object"');
    const state = Y.encodeStateVector(pair.leftDoc), original = definitions.toJSON();
    expect(() => pair.left.project('first')).toThrow(); expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state); expect(definitions.toJSON()).toEqual(original);
  } finally { pair.destroy(); }
});

it('projects compact style references in deterministic order and still applies explicit overrides', () => {
  const pair = peers();
  try {
    const styles = pair.leftDoc.getMap('candidate-text:styles'), key = [...styles.keys()][0];
    styles.set(key, '{"zeta":"old","alpha":"kept"}');
    const original = pair.left.project('first').runs[0].attributes!;
    expect(Object.keys(original)).toEqual(['alpha', 'zeta']);
    expect(original).toEqual({ alpha: 'kept', zeta: 'old' });
    pair.left.format('first', 0, 5, { zeta: 'changed', alpha: null });
    pair.sync();
    expect(pair.right.project('first').runs[0].attributes).toEqual({ zeta: 'changed' });
    expect(original).toEqual({ alpha: 'kept', zeta: 'old' });
  } finally { pair.destroy(); }
});

it('does not let the adjacent-run cache bypass validation of a changed wire field', () => {
  const pair = peers();
  try {
    pair.left.insert('first', 0, 'X', { strong: '{}' }); pair.left.insert('first', 1, 'Y', { strong: '{}' });
    const text = pair.leftDoc.getMap('candidate-text:texts').get('stream') as Y.Text;
    text.format(2, 1, { strong: null, prototype: 'null' });
    expect(() => pair.left.project('first')).toThrow('Invalid retained text attribute');
  } finally { pair.destroy(); }
});

it('keeps literal null/false strings distinct from a format-removal value', () => {
  const pair = peers();
  try {
    pair.left.insert('first', 2, 'X', { literalFalse: 'false', literalNull: 'null', quoted: '"quoted"' });
    expect(pair.left.project('first').runs.find(run => run.text === 'X')?.attributes).toEqual({ literalFalse: 'false', literalNull: 'null', quoted: '"quoted"' });
    pair.left.format('first', 2, 3, { literalFalse: null }); pair.sync();
    expect(pair.right.project('first').runs.find(run => run.text === 'X')?.attributes).toEqual({ literalNull: 'null', quoted: '"quoted"' });
  } finally { pair.destroy(); }
});

it('reopens compact definitions, removals and relative anchors from a Yjs V2 saved update', () => {
  const pair = peers(), document = new Y.Doc(); let reopened: RetainedTextStore | undefined;
  try {
    pair.left.insert('first', 2, '😀', { strong: '{}' }); pair.left.split('first', 'second', 4);
    pair.left.format('first', 2, 4, { strong: null, em: '{}' });
    const anchor = JSON.parse(JSON.stringify(pair.left.relative('first', 4, -1)));
    Y.applyUpdateV2(document, Y.encodeStateAsUpdateV2(pair.leftDoc));
    reopened = new RetainedTextStore(document, 'candidate-text');
    expect(reopened.partitions('stream')).toEqual(pair.left.partitions('stream'));
    expect(reopened.resolve(anchor)).toEqual(pair.left.resolve(anchor));
  } finally { reopened?.destroy(); document.destroy(); pair.destroy(); }
});

it.each([{ reference: [101, 1, 999_999] }, { reference: [101, -1, 0] }, { reference: [101, 1] }])('rejects an invalid compact reference $reference without a default-style fallback', ({ reference }) => {
  const pair = peers('Alpha', false);
  try {
    const text = pair.leftDoc.getMap('candidate-text:texts').get('stream') as Y.Text;
    text.format(1, 1, { '$f': reference }); const state = Y.encodeStateVector(pair.leftDoc);
    expect(() => pair.left.project('first')).toThrow(/provenance/); expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state);
  } finally { pair.destroy(); }
});

it.each([1, 7, 19, 31, 47, 73])('preserves each local text/style operation during a deterministic offline edit sequence (seed %s)', seed => {
  const pair = peers('Alpha', seed % 4 === 1); let state = seed;
  const random = (limit: number) => { state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0; return state % limit; };
  const cells = (store: RetainedTextStore, id: string) => store.project(id).runs.flatMap(run =>
    run.text.split('').map(text => ({ text, attributes: { ...run.attributes } as Record<string, string> })));
  try {
    for (let round = 0; round < 4; round++) {
      for (const [who, store] of [['left', pair.left], ['right', pair.right]] as const) for (let index = 0; index < 10; index++) {
        const parts = store.partitions('stream'), at = random(parts.length), id = parts[at].id, before = cells(store, id);
        const from = random(before.length + 1), to = from + random(before.length - from + 1), operation = random(5);
        if (operation === 0) {
          const format: Record<string, string> = random(2) ? { strong: '{}' } : { em: '{}' }, text = who === 'left' ? 'L' : 'R';
          store.insert(id, from, text, format); before.splice(from, 0, { text, attributes: format });
          expect(cells(store, id)).toEqual(before);
        } else if (operation === 1) {
          store.delete(id, from, to); before.splice(from, to - from); expect(cells(store, id)).toEqual(before);
        } else if (operation === 2) {
          const key = random(2) ? 'strong' : 'em', value = random(2) ? '{}' : null;
          store.format(id, from, to, { [key]: value });
          for (const cell of before.slice(from, to)) { if (value === null) delete cell.attributes[key]; else cell.attributes[key] = value; }
          expect(cells(store, id)).toEqual(before);
        } else if (operation === 3 && parts.length < 8) {
          const next = `${who}-${round}-${index}`; store.split(id, next, from);
          expect(cells(store, id)).toEqual(before.slice(0, from)); expect(cells(store, next)).toEqual(before.slice(from));
        } else if (at + 1 < parts.length) {
          const next = parts[at + 1].id, expected = [...before, ...cells(store, next)]; store.join(id, next); expect(cells(store, id)).toEqual(expected);
        }
      }
      pair.sync(round % 2 === 1); expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
    }
  } finally { pair.destroy(); }
});

it.each([false, true])('projects a private split boundary that inherited concurrent formatting (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    pair.left.split('first', 'second', 3); pair.right.format('first', 0, 5, { strong: '{}' }); pair.sync(reverse);
    expect(['first', 'second'].map(id => plain(pair.left, id))).toEqual(['Alp', 'ha']);
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
    for (const id of ['first', 'second']) expect(pair.left.project(id).runs.every(run => run.attributes?.strong === '{}')).toBe(true);
  } finally { pair.destroy(); }
});

it.each([false, true])('retains character identity through concurrent formatting (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    pair.left.insert('first', 2, 'X'); pair.right.format('first', 1, 4, { strong: '{}' }); pair.sync(reverse);
    expect(plain(pair.left, 'first')).toBe('AlXpha');
    expect(pair.left.project('first').runs).toEqual(pair.right.project('first').runs);
    expect(pair.left.project('first').runs.filter(run => run.attributes?.strong).map(run => run.text).join('').replace('X', '')).toBe('lph');
  } finally { pair.destroy(); }
});

it.each([false, true])('retains the explicit bold value of an offline insertion during a competing removal (reverse exchange: %s)', reverse => {
  const pair = peers('Alpha', false);
  try {
    pair.left.insert('first', 1, 'X', { strong: '{}' });
    pair.right.format('first', 0, 1, { strong: null });
    pair.sync(reverse);
    const expected = [{ text: 'A' }, { text: 'X', attributes: { strong: '{}' } }, { text: 'lpha' }];
    expect(pair.left.project('first').runs).toEqual(expected);
    expect(pair.right.project('first').runs).toEqual(expected);
  } finally { pair.destroy(); }
});

it.each([false, true])('keeps offline insertion on its original side of a split (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    pair.left.insert('first', 2, 'X'); pair.right.split('first', 'second', 3); pair.sync(reverse);
    expect(['first', 'second'].map(id => plain(pair.left, id))).toEqual(['AlXp', 'ha']);
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
  } finally { pair.destroy(); }
});

it.each([false, true])('retains independent deletions and duplicate-text identity through splitting (reverse exchange: %s)', reverse => {
  const pair = peers('aaaaaa');
  try {
    pair.left.delete('first', 1, 3); pair.left.insert('first', 1, 'X');
    pair.right.split('first', 'second', 4); pair.sync(reverse);
    expect(['first', 'second'].map(id => plain(pair.left, id))).toEqual(['aXa', 'aa']);
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
  } finally { pair.destroy(); }
});

it.each([false, true])('partitions concurrent splits exactly once rather than duplicating suffixes (reverse exchange: %s)', reverse => {
  const pair = peers('abcdef');
  try {
    pair.left.split('first', 'left-cut', 2); pair.right.split('first', 'right-cut', 4); pair.sync(reverse);
    expect(pair.left.partitions('stream').map(part => plain(pair.left, part.id))).toEqual(['ab', 'cd', 'ef']);
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
  } finally { pair.destroy(); }
});

it.each([false, true])('keeps concurrent typing on each side of an existing paragraph boundary (reverse exchange: %s)', reverse => {
  const pair = peers();
  try {
    pair.left.split('first', 'second', 2); pair.sync();
    pair.left.insert('first', 2, 'L'); pair.right.insert('second', 0, 'R'); pair.sync(reverse);
    expect(['first', 'second'].map(id => plain(pair.left, id))).toEqual(['AlL', 'Rpha']);
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
  } finally { pair.destroy(); }
});

it('keeps repeated empty splits in their actual sequence order and inserts into the chosen empty block', () => {
  const pair = peers();
  try {
    pair.left.split('first', 'second', 0); pair.left.split('first', 'third', 0);
    pair.left.insert('third', 0, 'X'); pair.sync();
    expect(pair.left.partitions('stream').map(part => [part.id, plain(pair.left, part.id)])).toEqual([
      ['first', ''], ['third', 'X'], ['second', 'Alpha'],
    ]);
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
  } finally { pair.destroy(); }
});

it('uses UTF-16 offsets consistently for astral characters, combining sequences and invisible text', () => {
  const pair = peers('A😀e\u0301\u200BZ');
  try {
    pair.left.split('first', 'second', 3); pair.right.insert('first', 1, 'X'); pair.sync();
    expect(['first', 'second'].map(id => plain(pair.left, id))).toEqual(['AX😀', 'e\u0301\u200BZ']);
  } finally { pair.destroy(); }
});

it('resolves relative carets on both sides of a split without exposing boundary embeds as text', () => {
  const pair = peers();
  try {
    const left = pair.left.relative('first', 3, -1), right = pair.left.relative('first', 3, 1);
    pair.right.split('first', 'second', 3); pair.sync();
    expect(pair.left.resolve(left)).toEqual({ id: 'first', offset: 3, association: -1 });
    expect(pair.left.resolve(right)).toEqual({ id: 'second', offset: 0, association: 1 });
    expect(pair.right.resolve(left)).toEqual(pair.left.resolve(left));
    expect(pair.right.resolve(right)).toEqual(pair.left.resolve(right));
  } finally { pair.destroy(); }
});

it('undoes a split without undoing remote typing, and redoes the boundary on the same text sequence', () => {
  const pair = peers();
  const undo = new Y.UndoManager([...pair.right.scope], { trackedOrigins: new Set([pair.rightOrigin]), captureTimeout: 0 });
  try {
    pair.right.split('first', 'second', 3); pair.left.insert('first', 2, 'X'); pair.sync();
    expect(['first', 'second'].map(id => plain(pair.right, id))).toEqual(['AlXp', 'ha']);
    expect(undo.undo()).toBeTruthy(); pair.sync(); expect(plain(pair.right, 'first')).toBe('AlXpha');
    expect(undo.redo()).toBeTruthy(); pair.sync();
    expect(['first', 'second'].map(id => plain(pair.right, id))).toEqual(['AlXp', 'ha']);
  } finally { undo.destroy(); pair.destroy(); }
});

it('joins adjacent partitions without copying source text and preserves remote typing', () => {
  const pair = peers();
  try {
    pair.left.split('first', 'second', 2); pair.sync();
    const caret = pair.right.relative('second', 1);
    pair.left.join('first', 'second'); pair.right.insert('second', 1, 'X'); pair.sync();
    expect(plain(pair.left, 'first')).toBe('AlpXha');
    expect(pair.left.resolve(caret)).toEqual({ id: 'first', offset: 4, association: 1 });
    expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
  } finally { pair.destroy(); }
});

it('updates text operations inside a single transaction and refuses reads after destroy', () => {
  const pair = peers();
  try {
    pair.leftDoc.transact(() => {
      pair.left.split('first', 'second', 2); pair.left.insert('second', 0, 'X'); pair.left.format('second', 0, 1, { strong: '{}' });
      expect(plain(pair.left, 'first')).toBe('Al'); expect(plain(pair.left, 'second')).toBe('Xpha');
      pair.left.delete('second', 1, 2); expect(plain(pair.left, 'second')).toBe('Xha');
      pair.left.join('first', 'second'); expect(plain(pair.left, 'first')).toBe('AlXha');
      pair.left.format('first', 2, 3, { strong: null });
      expect(pair.left.project('first').runs.some(run => run.attributes?.strong)).toBe(false);
      expect(pair.left.has('second')).toBe(false);
    }, pair.leftOrigin);
    pair.sync(); expect(pair.left.partitions('stream')).toEqual(pair.right.partitions('stream'));
    pair.left.destroy(); pair.left.destroy(); expect(() => pair.left.project('first')).toThrow('destroyed');
  } finally { pair.destroy(); }
});

it('reads direct shared edits made between projections inside a caller-owned transaction', () => {
  const pair = peers();
  try {
    expect(plain(pair.left, 'first')).toBe('Alpha');
    const text = pair.leftDoc.getMap('candidate-text:texts').get('stream') as Y.Text;
    const format = text.toDelta().find((operation: { insert?: unknown }) => typeof operation.insert === 'string')!.attributes;
    pair.leftDoc.transact(() => {
      text.insert(3, 'X', format);
      expect(plain(pair.left, 'first')).toBe('AlXpha');
      text.delete(3, 1);
      expect(plain(pair.left, 'first')).toBe('Alpha');
    });
  } finally { pair.destroy(); }
});

it('projects requested partitions across streams without emitting shared transactions or retaining a stale batch', () => {
  const pair = peers();
  try {
    pair.left.split('first', 'second', 2);
    pair.left.create('other-stream', 'other', [{ text: 'Ω', attributes: { strong: '{}' } }]);
    const transactions: Y.Transaction[] = [];
    const record = (transaction: Y.Transaction) => transactions.push(transaction);
    pair.leftDoc.on('afterTransaction', record);
    const first = pair.left.projectMany(['second', 'other', 'first', 'second']);
    expect([...first].map(([id, value]) => [id, value.runs.map(run => run.text).join('')])).toEqual([
      ['second', 'pha'], ['other', 'Ω'], ['first', 'Al'],
    ]);
    expect(transactions).toEqual([]);
    pair.leftDoc.off('afterTransaction', record);
    const text = pair.leftDoc.getMap('candidate-text:texts').get('stream') as Y.Text;
    const format = text.toDelta().find((operation: { insert?: unknown }) => typeof operation.insert === 'string')!.attributes;
    pair.leftDoc.transact(() => {
      text.insert(2, 'X', format);
      expect(pair.left.projectMany(['first']).get('first')!.runs.map(run => run.text).join('')).toBe('AXl');
      expect(first.get('first')!.runs.map(run => run.text).join('')).toBe('Al');
      expect(() => pair.left.projectMany(['missing'])).toThrow('Unknown');
    });
  } finally { pair.destroy(); }
});

it('refuses a pending malformed style definition without repairing it or poisoning later batch reads', () => {
  const pair = peers();
  try {
    pair.left.projectMany(['first']);
    const styles = pair.leftDoc.getMap('candidate-text:styles'), key = [...styles.keys()][0], original = styles.get(key);
    pair.leftDoc.transact(() => {
      styles.set(key, '"invalid format"');
      const state = Y.encodeStateVector(pair.leftDoc);
      expect(() => pair.left.projectMany(['first'])).toThrow();
      expect(Y.encodeStateVector(pair.leftDoc)).toEqual(state);
      expect(styles.get(key)).toBe('"invalid format"');
      styles.set(key, original);
      expect(plain(pair.left, 'first')).toBe('Alpha');
    });
  } finally { pair.destroy(); }
});

it('rechecks changed streams and existing format definitions during a remote structural read', () => {
  const pair = peers();
  try {
    pair.left.create('independent', 'other', [{ text: 'Keep this partition' }]);
    pair.sync();
    const ids = ['first', 'other'], source = pair.right.projectMany(ids);
    let previous = source;
    let result: ReturnType<RetainedTextStore['projectMany']> | undefined;
    pair.rightDoc.on('afterTransaction', transaction => {
      if (!transaction.local) result = pair.right.projectAfterRemoteStructure(ids, transaction, previous);
    });

    pair.left.split('first', 'tail', 2);
    pair.sync();
    expect(result?.get('first')?.runs.map(run => run.text)).toEqual(['Al']);
    expect(result?.get('other')).toBe(previous.get('other'));
    previous = result!;

    const styles = pair.leftDoc.getMap('candidate-text:styles'), key = [...styles.keys()][0];
    styles.set(key, '{"label":"updated definition"}');
    pair.sync();
    expect(result?.get('first')?.runs[0].attributes).toEqual({ label: 'updated definition' });
    expect(result?.get('other')).not.toBe(previous.get('other'));
    expect(source.get('first')?.runs[0].text).toBe('Alpha');
  } finally { pair.destroy(); }
});

it.each(['owners', 'texts', 'styles'])('retains the global %s bound during an open transaction and a subsequent read', container => {
  const document = new Y.Doc(), store = new RetainedTextStore(document, 'bounds');
  try {
    const map = document.getMap(`bounds:${container}`);
    document.transact(() => {
      for (let index = 0; index <= 100_000; index++) map.set(`entry-${index}`, true);
      const state = Y.encodeStateVector(document);
      expect(() => store.projectMany([])).toThrow(container === 'styles' ? 'Too many retained style definitions' : 'Retained text pool is too large');
      expect(Y.encodeStateVector(document)).toEqual(state);
    });
    expect(() => store.projectMany([])).toThrow();
  } finally { store.destroy(); document.destroy(); }
});

it('rejects malformed or incompatible shared values without repairing over them', () => {
  const pair = peers();
  try {
    const before = Y.encodeStateVector(pair.leftDoc);
    expect(() => pair.left.split('first', 'first', 2)).toThrow();
    expect(() => pair.left.insert('first', -1, 'X')).toThrow();
    expect(() => pair.left.format('first', 0, 1, { bad: 12 } as never)).toThrow();
    expect(Y.encodeStateVector(pair.leftDoc)).toEqual(before);
    pair.left.metadata.set('version', 'future-format');
    expect(() => pair.left.project('first')).toThrow('Unsupported');
    expect(() => new RetainedTextStore(pair.leftDoc, 'candidate-text')).toThrow('Unsupported');
    expect(pair.left.metadata.get('version')).toBe('future-format');
  } finally { pair.destroy(); }
});

it('rejects unknown embeds rather than discarding unsupported content', () => {
  const pair = peers();
  try {
    const texts = pair.leftDoc.getMap('candidate-text:texts'), text = texts.get('stream') as Y.Text;
    text.insertEmbed(2, { unsupported: 'preserve me' });
    expect(() => pair.left.project('first')).toThrow('Unknown retained text embed');
    expect(text.toDelta().some((operation: { insert: unknown }) => operation.insert !== null && typeof operation.insert === 'object'
      && 'unsupported' in operation.insert && operation.insert.unsupported === 'preserve me')).toBe(true);
  } finally { pair.destroy(); }
});

it('reopens saved shared state and relative anchors without a browser or local index cache', () => {
  const pair = peers(), document = new Y.Doc();
  let reopened: RetainedTextStore | undefined;
  try {
    pair.left.split('first', 'second', 2); pair.left.format('second', 0, 2, { strong: '{}' });
    pair.left.insert('second', 1, '\u200B');
    const anchor = JSON.parse(JSON.stringify(pair.left.relative('second', 2, -1)));
    Y.applyUpdate(document, Y.encodeStateAsUpdate(pair.leftDoc));
    reopened = new RetainedTextStore(document, 'candidate-text');
    expect(reopened.partitions('stream')).toEqual(pair.left.partitions('stream'));
    expect(reopened.resolve(anchor)).toEqual(pair.left.resolve(anchor));
    expect(plain(reopened, 'second')).toBe('p\u200Bha');
  } finally { reopened?.destroy(); document.destroy(); pair.destroy(); }
});
