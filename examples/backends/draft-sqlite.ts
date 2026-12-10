import type { DatabaseSync } from 'node:sqlite';
import type { Schema } from '../../src/core';
import { migrateFountainDocument, type FountainDocumentMigratorOptions } from '../../src/migrations';

export const maxDraftBytes = 2 * 1024 * 1024;

export interface DraftSchema {
  readonly schema: Schema;
  readonly migrationOptions?: Omit<FountainDocumentMigratorOptions, 'validate'>;
}

interface StoredDraft {
  readonly revision: number;
  readonly envelope: string;
}

export function encodeStoredDraft(input: unknown, config: DraftSchema): string {
  const { envelope } = migrateFountainDocument(input, {
    ...config.migrationOptions,
    validate(document) {
      const root = config.schema.nodeFromJSON(document);
      if (root.type !== config.schema.topNodeType) throw TypeError('Expected a document root.');
    },
  });
  return JSON.stringify(envelope);
}

export function prepareDraftStore(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS portable_drafts (
    document_id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
    envelope TEXT NOT NULL
  ) STRICT;`);
  const read = db.prepare('SELECT revision, envelope FROM portable_drafts WHERE document_id = ?');
  const insert = db.prepare(`INSERT INTO portable_drafts (document_id, revision, envelope)
    VALUES (?, 1, ?) ON CONFLICT(document_id) DO NOTHING RETURNING revision, envelope`);
  const update = db.prepare(`UPDATE portable_drafts SET revision = revision + 1, envelope = ?
    WHERE document_id = ? AND revision = ? RETURNING revision, envelope`);
  return {
    read: (id: string) => read.get(id) as StoredDraft | undefined,
    save(id: string, envelope: string, expected: number | 'new') {
      // The condition is part of the write. A read followed by an unconditional
      // write would allow two independent hosts to overwrite the same revision.
      return (expected === 'new' ? insert.get(id, envelope) : update.get(envelope, id, expected)) as StoredDraft | undefined;
    },
  };
}
