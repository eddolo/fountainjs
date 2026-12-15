import type { NodeJSON } from 'fountainjs-editor';
import { recoverImportedTitles } from './import-manuscript';
import { inReadingOrder, readBook, readStoredBook, type BlockCount, type Book, type BookSection } from './project';

// Local recovery data belongs to the draft, never to the portable book.
export interface DeletedSection {
  lastEdit?: WritingPlace;
  section: BookSection;
  index: number;
  following?: string;
}

export function restoreSection(book: Book, deleted: DeletedSection): Book {
  return readBook(withDeletedSection(book, deleted));
}

function withDeletedSection(book: Book, deleted: DeletedSection): Book {
  const sections = inReadingOrder(book);
  const next = sections.findIndex(item => item.id === deleted.following);
  sections.splice(next < 0 ? deleted.index : next, 0, deleted.section);
  return { ...book, sections };
}

export interface WritingPlace {
  section: string;
  path: readonly number[];
  offset: number;
}

// Ignore stale positions and temporary editor carets omitted from the stored body.
export function writingPlace(book: Book, place?: WritingPlace): WritingPlace | undefined {
  if (!place || !Array.isArray(place.path) || !Number.isSafeInteger(place.offset) || place.offset < 0) return;
  let node: NodeJSON | undefined = book.sections.find(section => section.id === place.section)?.body;
  for (const index of place.path) {
    if (!Number.isSafeInteger(index) || index < 0 || !node?.content?.[index]) return;
    node = node.content[index];
  }
  if (node?.type === 'text' && typeof node.text === 'string' && place.offset <= node.text.length) {
    return { section: place.section, path: place.path, offset: place.offset };
  }
}

export type CopyKind = 'recovery' | 'combined';
export interface Draft {
  importedFrom?: string;
  copyKind?: CopyKind;
  recoverySourceId?: string;
  lastEdit?: WritingPlace;
  book: Book;
  deleted?: DeletedSection;
  revision: number;
  updated: number;
}
export class DraftConflict extends Error {
  constructor(readonly missing: boolean) {
    super(missing
      ? 'This manuscript is missing from the local library. Save as a local copy or download a project file before leaving.'
      : 'A newer draft exists in another tab. Save your edits as a local copy or download a project file.');
  }
}
export class UnreadableDraft extends Error {}
export interface DraftListing {
  importedFrom?: string;
  copyKind?: CopyKind;
  id: string;
  title: string;
  updated: number;
}

// A local hint for distinguishing editions. Never put it in the book payload.
export function importName(value: unknown) {
  if (typeof value !== 'string') return;
  return value.split(/[\\/]/u).pop()?.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/gu, '').trim().slice(0, 512) || undefined;
}

function copyKindOf(record?: Partial<Draft> & { recoveryCopy?: boolean }): CopyKind | undefined {
  if (record?.copyKind === 'combined') return 'combined';
  if (record?.copyKind === 'recovery' || record?.recoveryCopy === true) return 'recovery';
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
          importedFrom: importName(stored?.importedFrom),
          copyKind: copyKindOf(stored),
          title: typeof stored?.book?.title === 'string' ? stored.book.title : '',
          updated: typeof updated === 'number' && Number.isFinite(updated) ? updated : 0,
        });
      }
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

function readRecord(db: IDBDatabase, id: string) {
  return new Promise<Partial<Draft> | undefined>((resolve, reject) => {
    const request = db.transaction('books').objectStore('books').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readDraft(db: IDBDatabase, id: string, progress?: (count: BlockCount) => void): Promise<Draft | undefined> {
  const record = await readRecord(db, id);
  if (record === undefined) return;
  try {
    const book = await readStoredBook(record.book, progress);
    const { revision, updated } = record;
    if (book.id !== id || revision === undefined || !Number.isSafeInteger(revision) || revision < 1
      || updated === undefined || !Number.isFinite(updated)) throw Error('Invalid local draft record.');
    const draft: Draft = { book: await recoverImportedTitles(book), revision, updated };
    draft.importedFrom = importName(record.importedFrom);
    draft.copyKind = copyKindOf(record);
    if (draft.copyKind === 'recovery' && typeof record.recoverySourceId === 'string' && record.recoverySourceId !== id)
      draft.recoverySourceId = record.recoverySourceId;
    draft.lastEdit = writingPlace(draft.book, record.lastEdit);
    const deleted = record.deleted;
    if (deleted && Number.isSafeInteger(deleted.index) && deleted.index >= 0) {
      try {
        const restored = await readStoredBook(withDeletedSection(draft.book, deleted));
        const place = deleted.lastEdit;
        draft.deleted = { ...deleted, lastEdit: place?.section === deleted.section.id
          ? writingPlace(restored, place) : undefined };
      } catch { /* A damaged recovery entry must not lock the current book. */ }
    }
    return draft;
  } catch (error) {
    throw new UnreadableDraft('This saved manuscript could not be read. It is still in the Library.', { cause: error });
  }
}
function persist(db: IDBDatabase, book: Book, revision: number, origin: Pick<Draft, 'copyKind' | 'recoverySourceId' | 'importedFrom'>, deleted?: DeletedSection, lastEdit?: WritingPlace): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    const previous = store.get(book.id);
    let conflict: DraftConflict | undefined;
    previous.onsuccess = () => {
      if ((previous.result?.revision ?? 0) !== revision) {
        conflict = new DraftConflict(previous.result === undefined);
        tx.abort();
      } else store.put({ book, deleted, lastEdit, importedFrom: origin.importedFrom, copyKind: origin.copyKind, recoverySourceId: origin.recoverySourceId, revision: revision + 1, updated: Date.now() } satisfies Draft);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        conflict ?? Error('Browser storage could not save your edits. Save a project file to keep a copy.')
      );
  });
}
// Coalesce edits made during a write. A transaction checks the revision so a
// second tab cannot overwrite a newer manuscript.
export class DraftWriter {
  private next: Pick<Draft, 'book' | 'deleted' | 'lastEdit'> | undefined;
  private writing: Promise<void> | undefined;
  constructor(private db: IDBDatabase | null, private revision: number, readonly origin: Pick<Draft, 'copyKind' | 'recoverySourceId' | 'importedFrom'> = {}) {}
  // Preserve the last committed revision across connection changes. A
  // competing writer must still cause a conflict after reconnection.
  connect(db: IDBDatabase | null) {
    if (this.db === db) return false;
    this.db = db;
    return true;
  }
  async verifyRevision(id: string) {
    if (!this.db) throw Error('Browser storage is unavailable.');
    const record = await readRecord(this.db, id);
    if (record?.revision !== this.revision) throw new DraftConflict(record === undefined);
  }
  async newerDraft(id: string) {
    if (!this.db) return;
    const saved = await readDraft(this.db, id);
    return saved && saved.revision > this.revision ? saved : undefined;
  }
  save(book: Book, deleted?: DeletedSection, lastEdit?: WritingPlace): Promise<void> {
    if (!this.db) return Promise.reject(Error('Browser storage is unavailable. Save a project file before leaving.'));
    this.next = { book, deleted, lastEdit };
    return this.writing ??= this.drain(this.db);
  }
  private async drain(db: IDBDatabase) {
    try {
      while (this.next) {
        const { book, deleted, lastEdit } = this.next;
        this.next = undefined;
        await persist(db, book, this.revision, this.origin, deleted, lastEdit);
        this.revision++;
      }
    } finally {
      // Release ownership in the same turn as the last queue check. A
      // promise.finally callback leaves a microtask where a new edit can
      // attach to an already finished write and be reported as saved.
      this.writing = undefined;
    }
  }
}
