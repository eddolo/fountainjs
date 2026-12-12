// A separate on-demand store keeps full manuscripts out of autosave and
// Library scans. Listing uses only keys, even for image-heavy projects.
export type VersionKey = [book: string, saved: number, id: string, label: string];

export async function versions<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio-versions', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('versions');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('versions', mode);
      const request = action(tx.objectStore('versions'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
