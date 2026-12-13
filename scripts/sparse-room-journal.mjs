// Private, single-room SQLite experiment. Trusted local fixtures only.
// The public checkpoint repository deliberately refuses this format.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import * as Y from 'yjs';

const maximum = 64 * 1024 * 1024;
function checkBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maximum)
    throw Error('Invalid snapshot size');
}
function digest({ revision, generation, format, identity, wire, anchors }) {
  return createHash('sha256').update(JSON.stringify([revision, generation, format, identity, anchors])).update(wire).digest('hex');
}

export function openJournal(path, { project, seed }, readOnly = false) {
  const db = new DatabaseSync(path, { timeout: 2000, allowExtension: false, readOnly });
  try {
    if (!readOnly) db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS trial_snapshots (
        revision INTEGER PRIMARY KEY CHECK(revision > 0),
        generation TEXT UNIQUE NOT NULL,
        format TEXT NOT NULL CHECK(format IN ('retained','compact')),
        identity TEXT NOT NULL,
        wire BLOB NOT NULL CHECK(length(wire) BETWEEN 1 AND 67108864),
        anchors TEXT NOT NULL,
        digest TEXT NOT NULL
      ) STRICT;`);
    const latest = db.prepare('SELECT * FROM trial_snapshots ORDER BY revision DESC LIMIT 1');
    const archived = db.prepare('SELECT * FROM trial_snapshots WHERE revision=?');
    if (readOnly) return { read, close: () => db.close() };
    // One conditional INSERT archives the prior state and activates the next.
    // No write lock is held while the editor validates a disposable copy.
    const append = db.prepare(`INSERT INTO trial_snapshots
      SELECT ?,?,?,?,?,?,? WHERE (SELECT generation FROM trial_snapshots ORDER BY revision DESC LIMIT 1) IS ?`);
    function read(revision) {
      const row = revision === undefined ? latest.get() : archived.get(revision);
      if (!row || digest(row) !== row.digest) throw Error('Missing or corrupt room snapshot');
      const anchors = JSON.parse(row.anchors);
      const { identity, model, positions } = project(row.format, row.wire, anchors);
      if (identity !== row.identity) throw Error('Stored room identity mismatch');
      return { ...row, model, anchors, positions };
    }
    function current(lease) {
      const row = read();
      if (row.generation !== lease.generation || row.revision !== lease.revision ||
          row.identity !== lease.identity || row.format !== lease.format) throw Error('Stale room writer');
      return row;
    }
    function commit(previous, format, wire, registrations = previous?.anchors ?? []) {
      checkBytes(wire);
      const bytes = Uint8Array.from(wire);
      const transfer = previous && previous.format !== format;
      const { identity, model, anchors, positions } = project(format, bytes,
        registrations, transfer ? previous.positions : undefined);
      if (!previous && positions.some(point => !point.range)) throw Error('Invalid initial anchor');
      if (transfer && !isDeepStrictEqual(previous.positions, positions))
        throw Error('Transfer changed anchor positions');
      if (previous && previous.format === format && previous.identity !== identity)
        throw Error('Update changed room identity');
      if (transfer && !isDeepStrictEqual(previous.model, model))
        throw Error('Transfer changed document content');
      const revision = (previous?.revision ?? 0) + 1;
      const generation = randomUUID();
      const next = { revision, generation, format, identity, wire: bytes, anchors: JSON.stringify(anchors) };
      if (!append.run(revision, generation, format, identity, bytes, next.anchors, digest(next), previous?.generation ?? null).changes)
        throw Error('Stale room writer');
      return { revision, generation, format, identity };
    }
    return {
      read,
      initialize: (wire, anchors) => commit(undefined, 'retained', wire, anchors),
      transfer(lease) {
        const prior = current(lease);
        const format = prior.format === 'retained' ? 'compact' : 'retained';
        return commit(prior, format, seed(format, structuredClone(prior.model)));
      },
      // A host saves one accepted comment operation against the same
      // generation as the editor. Never replace unrelated discussions.
      saveThread(lease, thread) {
        const prior = current(lease);
        const registrations = [...prior.anchors];
        const index = registrations.findIndex(entry => entry.id === thread.id);
        const previous = registrations[index];
        if (previous && (!previous.thread || thread.revision !== previous.thread.revision + 1 ||
            thread.anchor.relativeRange !== previous.token))
          throw Error('Conflicting thread update');
        if (!previous && thread.revision !== 1) throw Error('Missing thread history');
        registrations[index < 0 ? registrations.length : index] = {
          id: thread.id, token: thread.anchor.relativeRange, thread,
        };
        return commit(prior, prior.format, prior.wire, registrations);
      },
      update(lease, getDelta) {
        const prior = current(lease);
        const delta = getDelta();
        checkBytes(delta);
        const candidate = new Y.Doc();
        try {
          Y.applyUpdate(candidate, prior.wire);
          Y.applyUpdate(candidate, delta);
          if (candidate.store.pendingStructs || candidate.store.pendingDs) throw Error('Incomplete update');
          return commit(prior, prior.format, Y.encodeStateAsUpdate(candidate));
        } finally { candidate.destroy(); }
      },
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
