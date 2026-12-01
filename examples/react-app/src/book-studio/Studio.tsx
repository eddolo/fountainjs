import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createEditor, StarterKit, type Editor } from 'fountainjs-editor';
import { FountainComposer } from 'fountainjs-editor/react';
import { DraftWriter, drafts, openLibrary, type Draft } from './library';
import {
  downloadFile,
  filename,
  hasEmptyStarter,
  inReadingOrder,
  newBook,
  readBook,
  section,
  usesBodyHeading,
  type Book,
  type BookSection,
} from './project';
import { previewHTML, publication } from './publication';
import { WordChapterImport } from './WordChapterImport';
import { OfflineAccess } from './OfflineAccess';
import { openProjectFile } from './project-file';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
type SessionData = { db: IDBDatabase | null; draft: Draft; error?: string };
const fresh = (book = newBook()): Draft => ({ book, revision: 0, updated: Date.now() });
async function resume(): Promise<SessionData> {
  try {
    const db = await openLibrary();
    const saved = await drafts(db);
    const recent = saved.find((d) => d.book.id === localStorage.getItem('book-studio-current')) ?? saved[0];
    if (recent) readBook(recent.book);
    return { db, draft: recent ?? fresh() };
  } catch (e) {
    return {
      db: null,
      draft: fresh(),
      error: 'Could not open the local library. Project files remain available. ' + errorText(e),
    };
  }
}
export function Studio() {
  const [session, setSession] = useState<SessionData>();
  useEffect(() => {
    void resume().then(setSession);
  }, []);
  return session ? (
    <Workspace key={session.draft.book.id} session={session} open={setSession} />
  ) : (
    <p>Opening your manuscript…</p>
  );
}
function Workspace({ session, open }: { session: SessionData; open: (s: SessionData) => void }) {
  const [book, setBook] = useState(session.draft.book);
  const current = useRef(book);
  const [activeId, select] = useState(() => {
    try {
      return sessionStorage.getItem('book-section-' + book.id) || book.sections[0].id;
    } catch {
      return book.sections[0].id;
    }
  });
  const active = book.sections.find((s) => s.id === activeId) ?? book.sections[0];
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outline = useRef<HTMLElement>(null);
  const outlineToggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const list = outline.current;
    const selected = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !selected) return;
    const reveal = () => {
      if (!list.clientHeight) return;
      const bounds = list.getBoundingClientRect();
      const entry = selected.getBoundingClientRect();
      if (entry.top < bounds.top) list.scrollTop += entry.top - bounds.top;
      else if (entry.bottom > bounds.bottom) list.scrollTop += entry.bottom - bounds.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [active.id, outlineOpen]);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [status, setStatus] = useState(session.draft.revision ? 'Saved locally' : 'Saving…');
  const [notice, setNotice] = useState(session.error ?? '');
  const [library, setLibrary] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<{ blob: Blob; name: string; warnings: string[] } | null>(null);
  const editors = useRef(new Map<string, Editor>());
  const dirty = useRef(false);
  const [writer] = useState(() => new DraftWriter(session.db, session.draft.revision));
  const input = useRef<HTMLInputElement>(null);
  const projectRead = useRef<AbortController | null>(null);
  const [openingFile, setOpeningFile] = useState('');
  const preview = useRef<HTMLIFrameElement>(null);
  const [previewURL, setPreviewURL] = useState<string>();
  useEffect(() => {
    if (mode !== 'preview') {
      setPreviewURL(undefined);
      return;
    }
    const url = URL.createObjectURL(new Blob([previewHTML(book)], { type: 'text/html' }));
    setPreviewURL(url);
    return () => URL.revokeObjectURL(url);
  }, [book, mode]);
  const metadata = useRef<HTMLDetailsElement>(null);
  const save = useCallback(
    (next: Book) => {
      dirty.current = true;
      setStatus('Saving…');
      void writer.save(next).then(
        () => {
          if (current.current === next) {
            dirty.current = false;
            setStatus('Saved locally');
          }
        },
        (error) => {
          setStatus('Local save failed');
          setNotice(errorText(error));
        }
      );
    },
    [writer]
  );
  const change = useCallback(
    (next: Book) => {
      current.current = next;
      setBook(next);
      setPrepared(null);
      save(next);
    },
    [save]
  );
  const [mounted, setMounted] = useState<{ id: string; editor: Editor }>();
  const editor = mounted?.id === active.id ? mounted.editor : undefined;
  useLayoutEffect(() => {
    let selected = editors.current.get(active.id);
    if (!selected) {
      selected = createEditor({
        schema: StarterKit.schema,
        plugins: StarterKit.plugins,
        content: active.body,
      });
      editors.current.set(active.id, selected);
    }
    setMounted({ id: active.id, editor: selected });
    const unsubscribe = selected.subscribe((state, transaction) => {
      if (transaction.docChanged) {
        const latest = current.current;
        const body = state.doc.toJSON();
        change({
          ...latest,
          sections: latest.sections.map((s) => {
            if (s.id !== active.id) return s;
            const edited = { ...s, body };
            if (usesBodyHeading(edited)) edited.title = state.doc.content[0].textContent.trim();
            return edited;
          }),
        });
      }
    });
    return () => {
      unsubscribe();
      if (!current.current.sections.some(section => section.id === active.id)) {
        selected.destroy();
        editors.current.delete(active.id);
      }
    };
  }, [active.id, change]);
  useEffect(() => {
    try {
      localStorage.setItem('book-studio-current', book.id);
    } catch {
      /* Project file mode. */
    }
    if (!session.draft.revision) save(current.current);
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    const cache = editors.current;
    return () => {
      window.removeEventListener('beforeunload', guard);
      projectRead.current?.abort();
      cache.forEach((e) => e.destroy());
    };
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem('book-section-' + book.id, active.id);
    } catch {
      /* Optional preference. */
    }
  }, [book.id, active.id]);
  const go = (id: string) => {
    if (outlineOpen) outlineToggle.current?.focus({ preventScroll: true });
    setOutlineOpen(false);
    select(id);
    setMode('write');
  };
  const field = (key: 'title' | 'author' | 'description' | 'language', value: string) =>
    change({ ...current.current, [key]: value });
  const ordered = inReadingOrder(book);
  const peers = ordered.filter((s) => s.kind === active.kind);
  const position = peers.findIndex((s) => s.id === active.id);
  const move = (step: number) => {
    const destination = peers[position + step];
    if (!destination) return;
    change({
      ...book,
      sections: ordered.map((s) => (s.id === active.id ? destination : s.id === destination.id ? active : s)),
    });
  };
  const append = (items: BookSection[], useStarter = false) => {
    const latest = current.current;
    const replace = useStarter && hasEmptyStarter(latest);
    change({ ...latest, sections: replace ? items : [...latest.sections, ...items] });
    go(items[0].id);
  };
  const add = (kind: BookSection['kind']) =>
    append([
      section(
        kind,
        kind === 'front' ? 'Preface' : 'Chapter ' + (ordered.filter((s) => s.kind === kind).length + 1)
      ),
    ]);
  const remove = () => {
    if (!window.confirm('Delete “' + active.title + '” and its text from this manuscript?')) return;
    const remaining = ordered.filter((s) => s.id !== active.id);
    change({ ...book, sections: remaining });
    go(remaining[0].id);
  };
  const switchBook = async (draft: Draft, signal?: AbortSignal) => {
    if (!signal) projectRead.current?.abort();
    if (dirty.current) {
      try {
        await writer.save(current.current);
      } catch (e) {
        if (signal?.aborted) return;
        setNotice(errorText(e));
        if (!window.confirm('Your latest edits could not be saved locally. Leave this manuscript anyway?'))
          return;
      }
    }
    if (signal?.aborted) return;
    if (draft.book.id !== book.id) open({ db: session.db, draft });
    setLibrary(null);
  };
  const openFile = async (file?: File) => {
    if (!file) return;
    projectRead.current?.abort();
    const reader = new AbortController();
    projectRead.current = reader;
    setOpeningFile(file.name);
    setNotice('');
    try {
      const loaded = await openProjectFile(file, reader.signal);
      reader.signal.throwIfAborted();
      // Opening a portable copy never replaces an existing local manuscript.
      await switchBook(
        fresh({ ...loaded, publicationId: loaded.publicationId ?? loaded.id, id: crypto.randomUUID() }),
        reader.signal
      );
    } catch (e) {
      if (!reader.signal.aborted) setNotice('Could not open ' + file.name + '. ' + errorText(e));
    } finally {
      if (projectRead.current === reader) {
        projectRead.current = null;
        setOpeningFile('');
      }
    }
  };
  const saveProject = () => {
    try {
      const snapshot = current.current;
      downloadFile(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }), filename(snapshot) + '.fbook');
    } catch (e) {
      setNotice('Could not create the project file. ' + errorText(e));
    }
  };
  const exportBook = async (kind: 'epub' | 'docx') => {
    const snapshot = current.current;
    setBusy(true);
    setNotice('');
    setPrepared(null);
    try {
      const result = await publication(snapshot, kind);
      if (current.current !== snapshot)
        throw Error('The manuscript changed during export. Export the current draft again.');
      const name = filename(snapshot) + '.' + kind;
      if (result.warnings.length) setPrepared({ ...result, name });
      else {
        downloadFile(result.blob, name);
        setNotice(name + ' is ready in your downloads.');
      }
    } catch (e) {
      setNotice(errorText(e));
      if (metadata.current) metadata.current.open = true;
    } finally {
      setBusy(false);
    }
  };
  const listing = async () => {
    try {
      setLibrary(session.db ? await drafts(session.db) : []);
    } catch (e) {
      setNotice(errorText(e));
    }
  };
  const buttons = (kind: BookSection['kind']) =>
    ordered
      .filter((s) => s.kind === kind)
      .map((s, i) => (
        <button
          className="section-link"
          key={s.id}
          aria-current={active.id === s.id ? 'page' : undefined}
          onClick={() => go(s.id)}
        >
          <span aria-hidden="true">{kind === 'chapter' ? String(i + 1).padStart(2, '0') : '§'}</span>
          {s.title || 'Untitled section'}
        </button>
      ));
  return (
    <div className="studio-app">
      <header className="app-head">
        <a className="brand" href="./">
          <b>F</b> FountainJS
        </a>
        <span className="brand-rule">/</span>
        <strong>Book Studio</strong>
        <div className="file-bar">
          <span role="status" className="save-state" data-error={status === 'Local save failed'}>
            {status}
          </span>
          <button onClick={listing}>Library</button>
          <button onClick={() => input.current?.click()}>Open project</button>
          <button onClick={saveProject}>Save project file</button>
        </div>
        <input
          hidden
          type="file"
          accept=".fbook,application/json"
          ref={input}
          aria-label="Open book project file"
          onChange={(e) => {
            void openFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </header>
      {openingFile && (
        <div className="notice" role="status">
          Opening {openingFile}… <button onClick={() => projectRead.current?.abort()}>Cancel opening</button>
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}{' '}
          <button onClick={() => setNotice('')} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}
      {library && (
        <section className="library" aria-label="Manuscript library">
          <div className="row">
            <h2>Your manuscripts</h2>
            <button onClick={() => setLibrary(null)}>Close</button>
          </div>
          {library.map((d) => (
            <button className="library-entry" key={d.book.id} onClick={() => void switchBook(d)}>
              <strong>{d.book.title || 'Untitled manuscript'}</strong>
              <small>{new Date(d.updated).toLocaleString()}</small>
            </button>
          ))}
          <button className="primary" onClick={() => void switchBook(fresh())}>
            New manuscript
          </button>
          <OfflineAccess />
        </section>
      )}
      <div className="workbench">
        <aside className="binder">
          <div className="book-symbol" aria-hidden="true">
            ❦
          </div>
          <h1>{book.title || 'Untitled manuscript'}</h1>
          <p className="byline">{book.author || 'Author manuscript'}</p>
          <button
            type="button"
            className="outline-toggle"
            ref={outlineToggle}
            aria-expanded={outlineOpen}
            aria-controls="book-outline"
            onClick={() => setOutlineOpen(!outlineOpen)}
          >
            Manuscript outline <span aria-hidden="true">{outlineOpen ? '▴' : '▾'}</span>
          </button>
          <nav
            id="book-outline"
            className="book-outline"
            ref={outline}
            aria-label="Manuscript sections"
            data-open={outlineOpen}
          >
            <div className="binder-label">
              <h2>Front matter</h2>
              <button aria-label="Add front matter" onClick={() => add('front')}>
                ＋
              </button>
            </div>
            <button
              className="section-link title-page"
              onClick={() => {
                if (metadata.current) {
                  setOutlineOpen(false);
                  metadata.current.open = true;
                  metadata.current.querySelector('input')?.focus();
                }
              }}
            >
              <span>▤</span>Title page
            </button>
            {buttons('front')}
            <div className="binder-label">
              <h2>Chapters</h2>
            </div>
            {buttons('chapter')}
          </nav>
          <button className="add-chapter" aria-label="Add chapter" onClick={() => add('chapter')}>
            ＋ Add chapter
          </button>
          <WordChapterImport insert={append} emptyStarter={hasEmptyStarter(book)} />
        </aside>
        <main className="writing">
          <div className="mode-bar" aria-label="Manuscript view">
            <div>
              <button aria-pressed={mode === 'write'} onClick={() => setMode('write')}>
                Write
              </button>
              <button aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>
                Book preview
              </button>
            </div>
            {mode === 'preview' && (
              <button onClick={() => preview.current?.contentWindow?.print()}>Print / Save PDF</button>
            )}
          </div>
          {mode === 'write' ? (
            <article className="sheet">
              <div className="section-kind">
                {active.kind === 'chapter' ? 'Chapter ' + (position + 1) : 'Front matter'}
              </div>
              {!usesBodyHeading(active) && (
                <input
                  className="chapter-title"
                  aria-label="Section title"
                  value={active.title}
                  maxLength={512}
                  onChange={(e) =>
                    change({
                      ...book,
                      sections: book.sections.map((s) =>
                        s.id === active.id ? { ...s, title: e.target.value } : s
                      ),
                    })
                  }
                />
              )}
              {editor && (
                <FountainComposer
                  key={active.id}
                  editor={editor}
                  ariaLabel="Manuscript text"
                  placeholder="Start writing…"
                  toolbarProps={{
                    groups: ['history', 'block-types', 'marks', 'alignment', 'insert', 'table'],
                  }}
                />
              )}
            </article>
          ) : (
            <iframe
              ref={preview}
              className="preview"
              title="Manuscript reading preview"
              sandbox="allow-same-origin allow-modals"
              src={previewURL}
            />
          )}
        </main>
        <aside className="inspector">
          <details ref={metadata} open>
            <summary>Book details</summary>
            <label>
              Book title
              <input maxLength={512} value={book.title} onChange={(e) => field('title', e.target.value)} />
            </label>
            <label>
              Author
              <input value={book.author} onChange={(e) => field('author', e.target.value)} />
            </label>
            <label>
              Language
              <input
                value={book.language}
                placeholder="en"
                onChange={(e) => field('language', e.target.value)}
              />
            </label>
            <label>
              Description
              <textarea
                rows={3}
                value={book.description}
                onChange={(e) => field('description', e.target.value)}
              />
            </label>
          </details>
          <section>
            <h2>Section order</h2>
            <div className="controls">
              <button disabled={!position} onClick={() => move(-1)}>
                Move up
              </button>
              <button disabled={position === peers.length - 1} onClick={() => move(1)}>
                Move down
              </button>
            </div>
            <button
              className="text-button"
              onClick={remove}
              disabled={active.kind === 'chapter' && peers.length === 1}
            >
              Delete section
            </button>
          </section>
          <section className="publish">
            <h2>Publish manuscript</h2>
            <button className="primary" disabled={busy} onClick={() => void exportBook('epub')}>
              Export EPUB ↓
            </button>
            <button disabled={busy} onClick={() => void exportBook('docx')}>
              Export Word document
            </button>
            <a href="https://kdp.amazon.com/en_US/help/topic/G202131170" target="_blank" rel="noreferrer">
              Check in Kindle Previewer ↗
            </a>
            {prepared && (
              <div role="status">
                <p>Review these export changes</p>
                <ul>
                  {[...new Set(prepared.warnings)].map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
                <button
                  onClick={() => {
                    downloadFile(prepared.blob, prepared.name);
                    setPrepared(null);
                  }}
                >
                  Download with these changes
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
