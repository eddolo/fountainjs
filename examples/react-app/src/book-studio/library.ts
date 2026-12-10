import type { Book } from './project';

export interface Draft {
  book: Book;
  revision: number;
  updated: number;
}
export class DraftConflict extends Error {}

export function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('books', { keyPath: 'book.id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export function drafts(db: IDBDatabase): Promise<Draft[]> {
  return new Promise((resolve, reject) => {
    const request = db.transaction('books').objectStore('books').getAll();
    request.onsuccess = () => resolve((request.result as Draft[]).sort((a, b) => b.updated - a.updated));
    request.onerror = () => reject(request.error);
  });
}
function persist(db: IDBDatabase, book: Book, revision: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    const previous = store.get(book.id);
    let conflict = false;
    previous.onsuccess = () => {
      if ((previous.result?.revision ?? 0) !== revision) {
        conflict = true;
        tx.abort();
      } else store.put({ book, revision: revision + 1, updated: Date.now() } satisfies Draft);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        conflict
          ? new DraftConflict('A newer draft exists in another tab. Save your edits as a local copy or download a project file.')
          : Error('Browser storage could not save your edits. Save a project file to keep a copy.')
      );
  });
}
// Coalesce edits made during a write. A transaction checks the revision so a
// second tab cannot overwrite a newer manuscript.
export class DraftWriter {
  private next: Book | undefined;
  private writing: Promise<void> | undefined;
  constructor(private db: IDBDatabase | null, private revision: number) {}
  save(book: Book): Promise<void> {
    this.next = book;
    if (!this.writing)
      this.writing = this.drain().finally(() => {
        this.writing = undefined;
      });
    return this.writing;
  }
  private async drain() {
    if (!this.db) throw Error('Browser storage is unavailable. Save a project file before leaving.');
    while (this.next) {
      const book = this.next;
      this.next = undefined;
      await persist(this.db, book, this.revision);
      this.revision++;
    }
  }
}
