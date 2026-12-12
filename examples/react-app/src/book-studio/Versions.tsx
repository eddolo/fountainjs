import { useEffect, useRef, useState } from 'react';
import { VersionComparison } from './VersionComparison';
import { downloadFile, downloadProject, filename, readBook, type Book } from './project';

// A separate on-demand store keeps full manuscripts out of autosave and
// Library scans. Listing uses only keys, even for image-heavy projects.
type VersionKey = [book: string, saved: number, id: string, label: string];

async function versions<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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

type VersionSource = { book: Book; recovery?: never } | { book?: never; recovery: Pick<Book, 'id' | 'title'> };

export function Versions({ book, recovery, open }: VersionSource & { open: (copy: Book, notice: string) => void }) {
  const id = (book ?? recovery).id;
  const [expanded, setExpanded] = useState(!!recovery);
  const [items, setItems] = useState<VersionKey[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [comparison, setComparison] = useState<{ saved: Book; label: string }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const compareButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (recovery) panel.current?.querySelector('summary')?.focus();
  }, [recovery]);
  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    const range = IDBKeyRange.bound([id], [id, []]);
    versions('readonly', store => store.getAllKeys(range)).then(keys => {
      if (!cancelled) setItems((keys as VersionKey[]).reverse());
    }, () => {
      if (!cancelled) setError('Could not load versions. Save a project file to keep a copy.');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [expanded, id]);

  const pending = loading || busy;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch { setError('Could not complete that version request. Your manuscript is unchanged. Save a project file to keep a copy.'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!book) return;
    const key: VersionKey = [id, Date.now(), crypto.randomUUID(), label.trim()];
    await versions('readwrite', store => store.add(readBook(book), key));
    setItems(previous => [key, ...previous]);
    setLabel('');
    setMessage('Version saved on this device.');
  };
  const backup = async () => {
    const { versionArchive } = await import('./version-archive');
    try {
      const archive = await versionArchive(book, items, async key => {
        if (!panel.current?.isConnected || !panel.current.open) throw Error('Backup cancelled.');
        const saved = readBook(await versions('readonly', store => store.get(key)));
        if (saved.id !== id) throw Error('Mismatched manuscript.');
        return saved;
      });
      if (!panel.current?.isConnected || !panel.current.open) return;
      downloadFile(archive, filename(book ?? recovery) + ' - versions.zip');
      setMessage('Backup download started. Drop the ZIP into Studio to open a separate copy of a version.');
    } catch {
      setError('Could not back up every version. No ZIP was downloaded. Reopen the list and try again or download individual project files.');
    }
  };
  const inspect = async (key: VersionKey, action: 'compare' | 'download' | 'open') => {
    const saved = readBook(await versions('readonly', store => store.get(key)));
    if (saved.id !== id) throw Error('Mismatched manuscript.');
    if (panel.current?.isConnected && panel.current.open) {
      if (action === 'compare') setComparison({ saved, label: key[3] });
      else if (action === 'download') {
        downloadProject(saved, key[3]);
        setMessage('Project download started for ' + key[3] + '.');
      }
      else open({ ...saved, id: crypto.randomUUID(), publicationId: saved.publicationId ?? saved.id }, 'Opened a separate copy of ' + key[3] + '. Your draft is unchanged.');
    }
  };
  const remove = async (key: VersionKey) => {
    if (!window.confirm('Permanently delete the saved version "' + key[3] + '" from this browser?')) return;
    await versions('readwrite', store => store.delete(key));
    setItems(previous => previous.filter(item => item[2] !== key[2]));
    setMessage('Version deleted.');
    input.current?.focus();
  };

  return <details className="book-versions" ref={panel} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{recovery ? 'Recover saved versions of “' + (recovery.title || 'Untitled manuscript') + '”' : 'Saved versions of this manuscript'}</summary>
    <p>Versions stay in this browser. Download a project file for a backup or open a copy to edit separately.</p>
    {book && <form onSubmit={event => {
      event.preventDefault();
      if (!pending && label.trim()) void run(save);
    }}>
      <label>Version name<input ref={input} maxLength={100} value={label} placeholder="Before review"
        readOnly={pending} onChange={event => setLabel(event.target.value)} /></label>
      <button className="primary" disabled={pending || !label.trim()}>Save version</button>
    </form>}
    {!!items.length && <p>
      <button disabled={pending} onClick={() => void run(backup)}>
        {book ? 'Back up draft and versions (ZIP)' : 'Back up saved versions (ZIP)'}
      </button>
    </p>}
    {!pending && !items.length && !error && !message && <p role="status">{recovery
      ? 'No saved versions found for this manuscript. You can open a .fbook backup if you have one.'
      : 'No versions saved yet.'}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {items.length > 0 && <ul>{items.map(key => <li key={key[2]}>
      <div><strong>{key[3]}</strong><small>{new Date(key[1]).toLocaleString()}</small></div>
      {book && <button disabled={pending} onClick={event => {
        compareButton.current = event.currentTarget;
        void run(() => inspect(key, 'compare'));
      }}>Compare</button>}
      <button disabled={pending} onClick={() => void run(() => inspect(key, 'open'))}>Open copy</button>
      <button disabled={pending} onClick={() => void run(() => inspect(key, 'download'))}>Download .fbook</button>
      {book && <button className="delete-version" disabled={pending} onClick={() => void run(() => remove(key))}>Delete version</button>}
    </li>)}</ul>}
    {book && comparison && <VersionComparison {...comparison} current={book}
      open={copy => open(copy, 'Opened a recovered copy with selections from ' + comparison.label + '. Your draft is unchanged.')}
      close={() => { setComparison(undefined); compareButton.current?.focus(); }} />}
  </details>;
}
