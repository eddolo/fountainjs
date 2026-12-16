import { DraftConflict, persist } from './draft-store';
export { DraftConflict } from './draft-store';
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
// Send bounded slices, yielding between them on slower devices. The worker
// owns the expensive IndexedDB clone of the old and new revisions.
async function saveInBackground(db: IDBDatabase, draft: Draft): Promise<boolean> {
  // A disconnected session must take the same recovery route as a small draft.
  db.transaction('books', 'readonly');
  let worker: Worker;
  try {
    const { default: Writer } = await import('./draft-writer.worker.ts?worker&inline');
    worker = new Writer();
  } catch { return false; }
  let committing = false;
  let stopped = false;
  let startup: number | undefined;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      startup = window.setTimeout(() => resolve(false), 10000);
      const fail = () => committing ? reject(Error('Could not confirm the local save. Check the Library before retrying.')) : resolve(false);
      worker.onerror = fail;
      worker.onmessageerror = fail;
      const { book } = draft;
      const sections = book.sections.map(({ body, ...section }) => ({ ...section, body: { ...body, content: body.content ? [] : undefined } }));
      const lengths = book.sections.map(section => section.body.content?.length ?? 0);
      async function send() {
        worker.postMessage({ draft: { ...draft, book: { ...book, sections } }, lengths });
        let deadline = performance.now() + 8;
        for (const [index, section] of book.sections.entries()) {
          const content = section.body.content;
          if (!content) continue;
          for (let start = 0; start < content.length; start += 128) {
            worker.postMessage({ index, start, blocks: content.slice(start, start + 128) });
            if (performance.now() >= deadline) {
              await new Promise(resolve => setTimeout(resolve, 0));
              if (stopped) return;
              deadline = performance.now() + 8;
            }
          }
        }
        committing = true;
        worker.postMessage('commit');
      }
      worker.onmessage = ({ data }) => {
        window.clearTimeout(startup);
        if (data === 'ready') void send().catch(fail);
        else if (data === 'saved') resolve(true);
        else if (data === 'missing' || data === 'conflict') reject(new DraftConflict(data === 'missing'));
        else if (data === 'unavailable' && !committing) resolve(false);
        else reject(Error('Browser storage could not save your edits. Save a project file to keep a copy.'));
      };
      try { worker.postMessage({ name: db.name, version: db.version }); }
      catch { fail(); }
    });
  } finally {
    stopped = true;
    window.clearTimeout(startup);
    worker.terminate();
  }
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
        const draft: Draft = { book, deleted, lastEdit, revision: this.revision, updated: 0,
          importedFrom: this.origin.importedFrom, copyKind: this.origin.copyKind, recoverySourceId: this.origin.recoverySourceId };
        const large = book.sections.reduce((n, section) => n + (section.body.content?.length ?? 0), 0) >= 1000;
        if (!large || typeof Worker === 'undefined' || !await saveInBackground(db, draft)) await persist(db, draft);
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
