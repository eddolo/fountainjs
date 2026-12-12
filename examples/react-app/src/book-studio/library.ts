import { recoverImportedTitles } from './import-manuscript';
import { inReadingOrder, readBook, type Book, type BookSection } from './project';

// Local recovery data belongs to the draft, never to the portable book.
export interface DeletedSection {
  section: BookSection;
  index: number;
  following?: string;
}

export function restoreSection(book: Book, deleted: DeletedSection): Book {
  const sections = inReadingOrder(book);
  const next = sections.findIndex(item => item.id === deleted.following);
  sections.splice(next < 0 ? deleted.index : next, 0, deleted.section);
  return readBook({ ...book, sections });
}

export interface Draft {
  book: Book;
  deleted?: DeletedSection;
  revision: number;
  updated: number;
}
export class DraftConflict extends Error {}
export class UnreadableDraft extends Error {}
export interface DraftListing {
  id: string;
  title: string;
  updated: number;
}

export function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('books', { keyPath: 'book.id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export function listDrafts(db: IDBDatabase): Promise<DraftListing[]> {
  return new Promise((resolve, reject) => {
    const titles: DraftListing[] = [];
    const request = db.transaction('books').objectStore('books').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(titles.sort((a, b) => b.updated - a.updated));
        return;
      }
      if (typeof cursor.primaryKey === 'string') {
        const stored = cursor.value as Partial<Draft> | undefined;
        const updated = stored?.updated;
        titles.push({
          id: cursor.primaryKey,
          title: typeof stored?.book?.title === 'string' ? stored.book.title : '',
          updated: typeof updated === 'number' && Number.isFinite(updated) ? updated : 0,
        });
      }
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

export async function readDraft(db: IDBDatabase, id: string): Promise<Draft | undefined> {
  const record = await new Promise<Partial<Draft> | undefined>((resolve, reject) => {
    const request = db.transaction('books').objectStore('books').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (record === undefined) return;
  try {
    const book = readBook(record.book);
    const { revision, updated } = record;
    if (book.id !== id || revision === undefined || !Number.isSafeInteger(revision) || revision < 1
      || updated === undefined || !Number.isFinite(updated)) throw Error('Invalid local draft record.');
    const draft: Draft = { book: await recoverImportedTitles(book), revision, updated };
    const deleted = record.deleted;
    if (deleted && Number.isSafeInteger(deleted.index) && deleted.index >= 0) {
      try {
        restoreSection(draft.book, deleted);
        draft.deleted = deleted;
      } catch { /* A damaged recovery entry must not lock the current book. */ }
    }
    return draft;
  } catch (error) {
    throw new UnreadableDraft('This saved manuscript could not be read. It is still in the Library.', { cause: error });
  }
}
function persist(db: IDBDatabase, book: Book, revision: number, deleted?: DeletedSection): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    const previous = store.get(book.id);
    let conflict = false;
    previous.onsuccess = () => {
      if ((previous.result?.revision ?? 0) !== revision) {
        conflict = true;
        tx.abort();
      } else store.put({ book, deleted, revision: revision + 1, updated: Date.now() } satisfies Draft);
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
  private next: Pick<Draft, 'book' | 'deleted'> | undefined;
  private writing: Promise<void> | undefined;
  constructor(private db: IDBDatabase | null, private revision: number) {}
  save(book: Book, deleted?: DeletedSection): Promise<void> {
    this.next = { book, deleted };
    if (!this.writing)
      this.writing = this.drain().finally(() => {
        this.writing = undefined;
      });
    return this.writing;
  }
  private async drain() {
    if (!this.db) throw Error('Browser storage is unavailable. Save a project file before leaving.');
    while (this.next) {
      const { book, deleted } = this.next;
      this.next = undefined;
      await persist(this.db, book, this.revision, deleted);
      this.revision++;
    }
  }
}
