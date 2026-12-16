import type { NodeJSON } from 'fountainjs-editor';
import type { Draft } from './library';
import { DraftConflict, persist } from './draft-store';

type Request = { name: string; version: number } | { draft: Draft; lengths: number[] }
  | { index: number; start: number; blocks: NodeJSON[] } | 'commit';

let db: IDBDatabase | undefined;
let pending: { draft: Draft; lengths: number[] } | undefined;

self.onmessageerror = () => {
  pending = undefined;
  db?.close();
  self.postMessage('failed');
};

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if (data === 'commit') {
      if (!db || !pending) throw Error();
      const { draft, lengths } = pending;
      if (draft.book.sections.length !== lengths.length ||
          draft.book.sections.some(({ body }, i) => (body.content?.length ?? 0) !== lengths[i])) throw Error();
      await persist(db, draft);
      db.close();
      self.postMessage('saved');
    } else if ('name' in data) {
      // Only write to the existing library. Never recreate a deleted database.
      const request = indexedDB.open(data.name, data.version);
      request.onupgradeneeded = () => request.transaction?.abort();
      request.onerror = request.onblocked = () => self.postMessage('unavailable');
      request.onsuccess = () => {
        db = request.result;
        self.postMessage('ready');
      };
    } else if ('draft' in data) {
      pending = data;
    } else {
      const content = pending?.draft.book.sections[data.index]?.body.content as NodeJSON[] | undefined;
      if (!content || content.length !== data.start) throw Error();
      content.push(...data.blocks);
    }
  } catch (error) {
    db?.close();
    pending = undefined;
    self.postMessage(error instanceof DraftConflict ? error.missing ? 'missing' : 'conflict' : 'failed');
  }
};
