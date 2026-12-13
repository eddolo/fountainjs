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
      ) STRICT;
      CREATE TABLE IF NOT EXISTS trial_offline (
        ticket TEXT PRIMARY KEY,
        started INTEGER NOT NULL REFERENCES trial_snapshots(revision),
        accepted INTEGER REFERENCES trial_snapshots(revision),
        payload TEXT,
        CHECK ((accepted IS NULL) = (payload IS NULL))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS trial_conflicts (
        ticket TEXT NOT NULL REFERENCES trial_offline(ticket),
        digest TEXT NOT NULL,
        wire BLOB NOT NULL CHECK(length(wire) BETWEEN 1 AND 67108864),
        PRIMARY KEY(ticket, digest)
      ) STRICT;`);
    const latest = db.prepare('SELECT * FROM trial_snapshots ORDER BY revision DESC LIMIT 1');
    const archived = db.prepare('SELECT * FROM trial_snapshots WHERE revision=?');
    // Bind each draft to the original ticket and immutable base. Resolve the
    // codec from that revision even if the active room has since switched.
    function conflictDigest(ticket, generation, wire) {
      return createHash('sha256').update(JSON.stringify([ticket, generation])).update(wire).digest('hex');
    }
    function listConflicts(ticket) {
      return db.prepare('SELECT digest FROM trial_conflicts WHERE ticket=? ORDER BY rowid')
        .all(ticket).map(row => row.digest);
    }
    function recoverConflict(ticket, hash) {
      const row = db.prepare(`SELECT started, wire FROM trial_conflicts JOIN trial_offline USING(ticket)
        WHERE ticket=? AND digest=?`).get(ticket, hash);
      if (!row) throw Error('Unknown offline draft');
      const base = read(row.started);
      if (conflictDigest(ticket, base.generation, row.wire) !== hash) throw Error('Corrupt offline draft');
      const { identity, model } = project(base.format, row.wire, []);
      if (identity !== base.identity) throw Error('Foreign offline draft');
      return { format: base.format, identity, model, wire: row.wire, started: row.started };
    }
    const reader = { read, listConflicts, recoverConflict, close: () => db.close() };
    if (readOnly) return reader;
    const archiveConflict = db.prepare(`INSERT INTO trial_conflicts(ticket, digest, wire)
      VALUES (?, ?, ?) ON CONFLICT(ticket, digest) DO NOTHING`);
    // One conditional INSERT archives the prior state and activates the next.
    // No write lock is held while the editor validates a disposable copy.
    const append = db.prepare(`INSERT INTO trial_snapshots
      SELECT ?,?,?,?,?,?,? WHERE (SELECT generation FROM trial_snapshots ORDER BY revision DESC LIMIT 1) IS ?`);
    // Registration and format changes compete inside SQLite, including
    // registrations made while the new room is being prepared.
    db.exec(`CREATE TRIGGER IF NOT EXISTS trial_wait_for_offline BEFORE INSERT ON trial_snapshots
      WHEN NEW.format <> (SELECT format FROM trial_snapshots ORDER BY revision DESC LIMIT 1)
        AND EXISTS (SELECT 1 FROM trial_offline WHERE accepted IS NULL)
      BEGIN SELECT RAISE(ABORT, 'Pending offline edits'); END;`);
    const reserve = db.prepare(`INSERT INTO trial_offline(ticket, started)
      SELECT ?, revision FROM trial_snapshots WHERE generation = ?
        AND revision = (SELECT MAX(revision) FROM trial_snapshots)`);
    const session = db.prepare('SELECT * FROM trial_offline WHERE ticket = ?');
    const accept = db.prepare('UPDATE trial_offline SET accepted=?, payload=? WHERE ticket=? AND accepted IS NULL');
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
    function commit(previous, format, wire, registrations = previous?.anchors ?? [], offline) {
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
      if (offline) db.exec('BEGIN IMMEDIATE');
      try {
        if (!append.run(revision, generation, format, identity, bytes, next.anchors, digest(next), previous?.generation ?? null).changes)
          throw Error('Stale room writer');
        if (offline) {
          if (!accept.run(revision, offline.payload, offline.ticket).changes) throw Error('Offline session already closed');
          db.exec('COMMIT');
        }
      } catch (error) {
        if (offline && db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
      return { revision, generation, format, identity };
    }
    function merge(prior, delta, offline) {
      checkBytes(delta);
      const candidate = new Y.Doc();
      try {
        if (offline) {
          Y.applyUpdate(candidate, delta);
          if (!Y.snapshotContainsUpdate(Y.snapshot(candidate), offline.base))
            throw Error('Offline snapshot predates its registered base');
        }
        Y.applyUpdate(candidate, prior.wire);
        if (!offline) Y.applyUpdate(candidate, delta);
        if (candidate.store.pendingStructs || candidate.store.pendingDs) throw Error('Incomplete update');
        const merged = Y.encodeStateAsUpdate(candidate);
        if (offline) {
          // Copies can reuse a writer clock with a different payload, even
          // inside the registered base. Yjs deduplicates by ID. Require the
          // complete merged wire to agree in both orders before issuing a receipt.
          const reverse = new Y.Doc();
          try {
            Y.applyUpdate(reverse, prior.wire);
            Y.applyUpdate(reverse, delta);
            if (reverse.store.pendingStructs || reverse.store.pendingDs ||
                !isDeepStrictEqual(merged, Y.encodeStateAsUpdate(reverse))) {
              const hash = conflictDigest(offline.ticket, offline.generation, delta);
              archiveConflict.run(offline.ticket, hash, delta);
              // Also check an existing row on retry before reporting recovery.
              recoverConflict(offline.ticket, hash);
              throw Error('Conflicting offline writer history. Draft archived for recovery: ' + hash);
            }
          } finally { reverse.destroy(); }
        }
        return commit(prior, prior.format, merged, prior.anchors, offline);
      } finally { candidate.destroy(); }
    }
    return {
      ...reader,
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
        return merge(current(lease), getDelta());
      },
      // The trusted host records a unique ticket before granting offline
      // editing. No timeout or disconnect implies permission to discard it.
      beginOffline(lease, ticket) {
        const prior = current(lease);
        if (typeof ticket !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(ticket)) throw Error('Invalid offline ticket');
        if (!reserve.run(ticket, prior.generation).changes) throw Error('Stale room writer');
        return prior.wire;
      },
      finishOffline(ticket, snapshot) {
        const entry = session.get(ticket);
        if (!entry) throw Error('Unknown offline session');
        checkBytes(snapshot);
        const bytes = Uint8Array.from(snapshot);
        const payload = createHash('sha256').update(bytes).digest('hex');
        if (entry.accepted !== null) {
          if (entry.payload !== payload) throw Error('Offline session already closed');
          const { revision, generation, format, identity } = read(entry.accepted);
          return { revision, generation, format, identity };
        }
        const prior = read(), base = read(entry.started);
        if (prior.format !== base.format || prior.identity !== base.identity ||
            project(base.format, bytes, []).identity !== base.identity) throw Error('Foreign offline snapshot');
        return merge(prior, bytes, { ticket, payload, base: base.wire, generation: base.generation });
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
