import type { Draft } from './library';

export class DraftConflict extends Error {
  constructor(readonly missing: boolean) {
    super(missing
      ? 'This manuscript is missing from the local library. Save as a local copy or download a project file before leaving.'
      : 'A newer draft exists in another tab. Save your edits as a local copy or download a project file.');
  }
}

export function persist(db: IDBDatabase, draft: Draft): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    const previous = store.get(draft.book.id);
    let conflict: DraftConflict | undefined;
    previous.onsuccess = () => {
      if ((previous.result?.revision ?? 0) !== draft.revision) {
        conflict = new DraftConflict(previous.result === undefined);
        tx.abort();
      } else {
        try { store.put({ ...draft, revision: draft.revision + 1, updated: Date.now() }); }
        catch { tx.abort(); }
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        conflict ?? Error('Browser storage could not save your edits. Save a project file to keep a copy.')
      );
  });
}
