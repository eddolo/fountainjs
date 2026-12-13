import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { VersionComparison } from './VersionComparison';
import { downloadFile, downloadProject, filename, readBook, type Book } from './project';

import { versions, type VersionKey } from './version-store';
import type { Draft, DraftWriter } from './library';

async function listVersions(id: string) {
  const range = IDBKeyRange.bound([id], [id, []]);
  const keys = await versions('readonly', store => store.getAllKeys(range));
  return (keys as VersionKey[]).reverse();
}

type VersionSource = { book: Book; writer: DraftWriter; recovery?: never }
  | { book?: never; writer?: never; recovery: Pick<Book, 'id' | 'title'> };

export function Versions({ book, writer, recovery, open }: VersionSource & { open: (copy: Book, notice: string) => void }) {
  const id = (book ?? recovery).id;
  const [expanded, setExpanded] = useState(!!recovery);
  const [items, setItems] = useState<VersionKey[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [comparison, setComparison] = useState<{ saved: Book; label: string }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [choice, setChoice] = useState<{ local: Book; saved?: Draft }>();
  const backupButton = useRef<HTMLButtonElement>(null);
  const returnToBackup = useRef(false);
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
    listVersions(id).then(keys => {
      if (!cancelled) setItems(keys);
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
  const backup = async (chosen?: Book) => {
    // Check keys without loading the full snapshots twice. Compare membership
    // even when a deletion and an addition leave the same number of versions.
    const matchesList = async () => {
      const keys = await listVersions(id);
      if (!panel.current?.isConnected || !panel.current.open) return false;
      if (keys.length === items.length && keys.every((key, index) => indexedDB.cmp(key, items[index]) === 0)) return true;
      setItems(keys);
      setError('The saved versions changed. No ZIP was downloaded. ' + (keys.length
        ? 'Review the refreshed list and start the backup again.'
        : 'There are no saved versions left.'));
      return false;
    };
    try {
      if (!await matchesList()) return;
      if (book && !chosen) {
        // A different tab can advance the draft without saving a named version.
        // Keep a backup of this tab available even if the disk copy is unreadable.
        const saved = await writer.newerDraft(id).catch(() => null);
        if (!panel.current?.isConnected || !panel.current.open) return;
        if (saved !== undefined) {
          setChoice({ local: book, saved: saved ?? undefined });
          return;
        }
      }
      const draft = chosen ?? book;
      const { versionArchive } = await import('./version-archive');
      const archive = await versionArchive(draft, items, async key => {
        if (!panel.current?.isConnected || !panel.current.open) throw Error('Backup cancelled.');
        const saved = readBook(await versions('readonly', store => store.get(key)));
        if (saved.id !== id) throw Error('Mismatched manuscript.');
        return saved;
      });
      if (!await matchesList()) return;
      downloadFile(archive, filename(draft ?? recovery!) + ' - versions.zip');
      setMessage('Backup download started. Drop the ZIP into Studio to open a separate copy of a version.');
    } catch {
      setError('Could not back up every version. No ZIP was downloaded. Reopen the list and try again or download individual project files.');
      // A listed snapshot can disappear between the two inventory checks.
      try { await matchesList(); } catch { /* Keep the backup error when storage is unavailable. */ }
    }
  };
  useLayoutEffect(() => {
    if (!returnToBackup.current || choice || pending) return;
    returnToBackup.current = false;
    if (document.activeElement === document.body) backupButton.current?.focus({ preventScroll: true });
  }, [choice, pending]);
  const finishChoice = (draft?: Book) => {
    returnToBackup.current = true;
    setChoice(undefined);
    if (draft) void run(() => backup(draft));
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
      {book && <small>Back up this draft and the versions below. If the Library has a newer draft, you can choose which copy to include.</small>}
      <button ref={backupButton} disabled={pending} onClick={() => void run(backup)}>
        {book ? 'Back up draft and versions (ZIP)' : 'Back up saved versions (ZIP)'}
      </button>
    </p>}
    {choice && <dialog className="paper-settings-dialog" aria-label="Choose a draft to back up"
      ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
      onCancel={() => finishChoice()}>
      <h2>Choose a draft to back up</h2>
      <p>{choice.saved ? 'Another tab saved a newer draft.' : 'Studio could not check the Library draft.'}
        {' '}The ZIP includes the selected draft and the listed versions. Both drafts stay unchanged.</p>
      <p>This tab · <bdi>{choice.local.title || 'Untitled manuscript'}</bdi></p>
      {choice.saved && <p>Library · <bdi>{choice.saved.book.title || 'Untitled manuscript'}</bdi>
        <small>Saved {new Date(choice.saved.updated).toLocaleString()}</small></p>}
      <div className="paragraph-spacing-actions">
        <button onClick={() => finishChoice()}>Cancel</button>
        <button onClick={() => finishChoice(choice.local)}>Back up this tab</button>
        {choice.saved && <button className="primary" onClick={() => finishChoice(choice.saved?.book)}>Back up Library draft</button>}
      </div>
    </dialog>}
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
