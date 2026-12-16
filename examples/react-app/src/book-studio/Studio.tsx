import { StudioSwitch, StudioTrail } from '../StudioNavigation';
import { canRepairOpening, repairOpening } from './word-front-matter';
import { SectionStream, type StreamCaret } from './SectionStream';
import { pageBreakShortcut } from './page-break';
import { unreadableImages } from './book-images';
import { Fragment, lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { composeExtensions, createEditor, EditorState, RangeSelection, Selection, textPointToPosition, nodeRangeAtPath, selectionAtPosition, selectNode, selectText, type Editor, type NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { InvisibleCharacterExtension } from 'fountainjs-editor/integrity/dom';
import { createPagesExtension, PagesExtension, selectFootnoteDefinition } from 'fountainjs-editor/pages';
import { useFountainState, type FountainEditorHandle } from 'fountainjs-editor/react';
import { hasIncomingLinks, manuscriptClipboard } from './chapter-links';
import { bookContents, ContentsLabelError, missingContentsLinks, openingBookmarks } from './book-contents';
import { VersionComparison } from './VersionComparison';
import { Versions } from './Versions';
import { DraftConflict, DraftWriter, UnreadableDraft, importName, listDrafts, openLibrary, readDraft, restoreSection, writingPlace, type WritingPlace, type DeletedSection, type Draft, type DraftListing } from './library';
import {
  downloadFile,
  downloadProject,
  downloadOriginalEPUB,
  bookExtensions,
  filename,
  bookByline,
  kindleLanguageIssue,
  kindleTitleCredits,
  hasEmptyStarter,
  inReadingOrder,
  newBook,
  PublicationFieldError,
  copyrightPage,
  hasVisibleText,
  PublicationTextError,
  PublicationImageError,
  PublicationSectionError,
  recordImport,
  schema,
  section,
  usesBodyHeading,
  type Book,
  type BookImportReport,
  type BookPageNumbering,
  type BookPrintSize,
  type BookSection,
  type BlockCount,
  type CustomBookPaper,
} from './project';
import { checkLinksAndImages, generatedDescriptionWarning, markMissingPreviewLinks, previewHTML, publication, PublicationFootnoteError, reviewExportArtwork, type PreviewEquation, type ReviewLocations, type ReviewTarget } from './publication';
import { breaksFootnote, chapterFootnotes, importedFootnotes, publicationFootnoteLabels, separateSplitFootnotes } from './publication-footnotes';
import { manuscriptBody, manuscriptWriter } from './manuscript-body';
import { VerifyProjectBackup } from './VerifyProjectBackup';
import { ManuscriptCount } from './ManuscriptCount';
import { SectionGroup, SectionOrder, useSectionDrag } from './SectionOrder';
import { splitChapter } from './split-chapter';
import { hasSeparateTitle, mergeChapters } from './merge-chapters';
import { ImportedContents } from './ImportedContents';
import { chapterNumber } from './chapter-starts';
import { ChapterGaps, SectionHeadings } from './SectionHeadings';
import { SectionLanguage } from './SectionLanguage';
import { readChapter, WordChapterImport, WordOpeningDialog, WordReadProgress, type WordOpening, type WordReview } from './WordChapterImport';
import type { WordProgress } from './word-file';
import { BookWritingSurface, selectBookFootnoteReference } from './BookWritingSurface';
import { StudioGuide } from './StudioGuide';
import { OfflineAccess } from './OfflineAccess';
import { ColumnDivider, restoreColumnWidths } from './ColumnDivider';
import { titlePageUpdate } from './title-page';
import { findPassages } from './manuscript-search';
import { BookSearch, titleMatches, type BookHit, type Replacement } from './BookSearch';
import { Contributors } from './Contributors';
import { BookCover, KindleCoverReview, kindleTitleBody, matchingArtwork, optionalKindleArtwork, replaceArtwork } from './BookCover';
import { AttachImages } from './AttachImages';
import { illustrationFiles, manuscriptInputs, type ManuscriptInput } from './markdown-images';
import { importManuscript, manuscriptFiles } from './import-manuscript';
import { isPDFName, openPDFWorkspace, pdfFileLimit, pdfFileLimitMessage } from '../pdf-workspace/file-handoff';

// Literal input must run after core and before manuscript shortcuts.
const [core, ...otherExtensions] = bookExtensions;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const BookPageLayout = lazy(() => import('./BookPageLayout').then(module => ({ default: module.BookPageLayout })));
const OriginalEPUBPreview = lazy(() => import('./OriginalEPUBPreview').then(module => ({ default: module.OriginalEPUBPreview })));
type SessionData = { wordReview?: WordReview; wordCreator?: string; db: IDBDatabase | null; draft: Draft; error?: string; versionNotice?: string };
type ManuscriptTab = { key: string; id: string; session?: SessionData; title: string; importedFrom?: string; copyKind?: Draft['copyKind'] };
type TabActivation = { reviewSave?: boolean; trigger?: HTMLButtonElement; canActivate?: () => boolean };
type RememberedWorkspace = { active: string; tabs: Pick<ManuscriptTab, 'id' | 'title' | 'copyKind' | 'importedFrom'>[] };
function tabHints(tabs: ManuscriptTab[]) {
  const groups = new Map<string, ManuscriptTab[]>();
  const hints = new Map<string, string>();
  for (const tab of tabs) {
    const title = tab.title.trim() || 'Untitled manuscript';
    const group = groups.get(title) ?? [];
    group.push(tab);
    groups.set(title, group);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sources = new Map<string, ManuscriptTab[]>();
    for (const tab of group) {
      const name = tab.importedFrom ?? '';
      const matches = sources.get(name) ?? [];
      matches.push(tab);
      sources.set(name, matches);
    }
    for (const [name, matches] of sources) matches.forEach((tab, index) => {
      const number = matches.length > 1 ? (index + 1) + ' of ' + matches.length : '';
      hints.set(tab.id, [number, name].filter(Boolean).join(' · '));
    });
  }
  return hints;
}

function CompareDrafts({ db, book, combine, edition }: {
  edition?: { entry: DraftListing; currentName?: string; descriptionId: string };
  db: IDBDatabase; book: Book; combine?: { sourceId: string; open: (copy: Book) => void };
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [snapshot, setSnapshot] = useState<Draft>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const compare = async () => {
    setReading(true);
    setError('');
    try {
      const saved = await readDraft(db, edition?.entry.id ?? combine?.sourceId ?? book.id);
      if (!saved) throw Error('The saved draft is no longer in the Library.');
      if (combine && (saved.book.publicationId ?? saved.book.id) !== book.publicationId)
        throw Error('The original draft belongs to a different publication.');
      if (trigger.current?.isConnected) setSnapshot(saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setReading(false);
    }
  };
  return <>
    <button ref={trigger} data-save-recovery={!edition && !combine ? true : undefined} disabled={reading} onClick={compare} aria-describedby={edition?.descriptionId}
      aria-label={edition ? 'Compare with current draft' : undefined}>
      {reading ? 'Reading draft…' : edition ? 'Compare' : combine ? 'Combine with original' : 'Compare drafts'}
    </button>
    {error && <span role="alert">{error}</span>}
    {snapshot && <VersionComparison saved={snapshot.book} current={book}
      edition={edition && {
        saved: snapshot.importedFrom || snapshot.book.title || 'Untitled manuscript',
        current: edition.currentName || book.title || 'Untitled manuscript',
      }}
      recoverySourceId={combine?.sourceId} open={combine?.open}
      label={new Date(snapshot.updated).toLocaleString()}
      close={() => { setSnapshot(undefined); trigger.current?.focus(); }} />}
  </>;
}

type SaveProblem = 'conflict' | 'missing' | 'failed';
type SaveStatus = 'checking' | 'saving' | 'saved' | SaveProblem;
type WriterJump = BookHit | { section: string } & ({ target: ReviewTarget | { kind: 'equation'; path: number[] } | { kind: 'heading'; path?: readonly number[] } | { kind: 'paragraph'; path: readonly number[] } | { kind: 'print'; selection: Selection } | { kind: 'resume' } | { kind: 'new-title' } } | { bookmark: string } | { footnote: string; referenceIndex?: number } | { boundary: number; caret?: StreamCaret });
type NoteTrail = { id: string; from: string; to: string; index: number };
const manuscriptExtensions = new Set(manuscriptFiles.split(','));
const isManuscript = (name: string) => manuscriptExtensions.has('.' + name.split('.').pop()?.toLowerCase());
const fresh = (book = newBook()): Draft => ({ book, revision: 0, updated: Date.now() });
const workspaceKey = 'book-studio-workspace';

function rememberedWorkspace(): RememberedWorkspace | undefined {
  try {
    const stored = JSON.parse(sessionStorage.getItem(workspaceKey) ?? 'null') as RememberedWorkspace | null;
    if (!stored || typeof stored.active !== 'string' || !Array.isArray(stored.tabs)) return;
    const tabs = new Map<string, RememberedWorkspace['tabs'][number]>();
    for (const tab of stored.tabs) {
      if (typeof tab?.id === 'string' && typeof tab.title === 'string') tabs.set(tab.id, { id: tab.id, title: tab.title, importedFrom: importName(tab.importedFrom), copyKind: tab.copyKind === 'combined' || tab.copyKind === 'recovery' ? tab.copyKind : undefined });
    }
    return { active: stored.active, tabs: [...tabs.values()] };
  } catch { /* Optional preference. */ }
}

async function resume(preferredId?: string, progress?: (count?: BlockCount) => void): Promise<SessionData> {
  try {
    const db = await openLibrary();
    let preferred = preferredId;
    if (!preferred) {
      try { preferred = localStorage.getItem('book-studio-current') ?? undefined; } catch { /* Optional preference. */ }
    }
    let skipped = false;
    const tryDraft = async (id: string) => {
      try {
        progress?.();
        return await readDraft(db, id, progress);
      } catch (error) {
        if (!(error instanceof UnreadableDraft)) throw error;
        skipped = true;
        return undefined;
      }
    };
    let draft = preferred === undefined ? undefined : await tryDraft(preferred);
    if (!draft) {
      for (const { id } of await listDrafts(db)) {
        if (id === preferred) continue;
        draft = await tryDraft(id);
        if (draft) break;
      }
    }
    return { db, draft: draft ?? fresh(), error: skipped ? 'A saved manuscript could not be read. It is still in the Library.' : undefined };
  } catch (e) {
    return {
      db: null,
      draft: fresh(),
      error: 'Could not open the local library. Project files remain available. ' + errorText(e),
    };
  }
}
// Strict Mode and Fast Refresh replay effects on the same component. Keep
// its resources until the cleanup survives the synchronous replay.
function useSessionLifetime(start: () => void | (() => void)) {
  const session = useRef<{ active: boolean; dispose?: void | (() => void) } | null>(null);
  useEffect(() => {
    const entry = session.current ??= { active: true, dispose: start() };
    entry.active = true;
    return () => {
      entry.active = false;
      queueMicrotask(() => {
        if (entry.active) return;
        session.current = null;
        entry.dispose?.();
      });
    };
  }, []);
}

function ManuscriptDrop({ chooseFiles, dropFiles }: { chooseFiles: () => void; dropFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false);
  return (
    <button className="manuscript-drop" aria-keyshortcuts="Control+O Meta+O"
      title="Open files in new tabs (Ctrl+O or Command+O)" data-dragging={dragging} onClick={chooseFiles}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault(); setDragging(false);
        dropFiles(Array.from(event.dataTransfer.files));
      }}>
      <strong>Drop or open manuscripts or PDFs</strong>
      <small>EPUB, DOCX, FBOOK, Studio ZIP, Markdown with PNG, JPEG, GIF or WebP images, TXT or PDF</small>
    </button>
  );
}

function DraftLabel({ entry }: { entry: DraftListing }) {
  return <>
    <strong>{entry.title || 'Untitled manuscript'}</strong>
    {entry.importedFrom && <small><bdi>{entry.importedFrom}</bdi></small>}
    {entry.copyKind && <small>{entry.copyKind === 'combined' ? 'Combined copy' : 'Recovery copy'}</small>}
    {entry.updated > 0 && <small>{new Date(entry.updated).toLocaleString()}</small>}
  </>;
}

function LibraryHome({ db, open, children }: {
  db: IDBDatabase | null; open: (session: SessionData, focusTab: boolean) => void; children: React.ReactNode;
}) {
  const [entries, setEntries] = useState<DraftListing[]>();
  const [recovery, setRecovery] = useState<DraftListing>();
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<symbol | null>(null);
  useLayoutEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    let live = true;
    setError('');
    setEntries(undefined);
    setRecovery(undefined);
    if (db) void listDrafts(db).then(items => {
      if (live) setEntries(items);
    }).catch(e => { if (live) setError(errorText(e)); });
    return () => { live = false; request.current = null; };
  }, [db]);
  const reopen = async (entry: DraftListing) => {
    if (!db) return;
    const token = request.current = Symbol();
    setRecovery(undefined);
    setError('');
    try {
      const draft = await readDraft(db, entry.id);
      if (request.current !== token) return;
      if (!draft) throw Error('This manuscript is no longer in the Library.');
      open({ db, draft }, true);
    } catch (e) {
      if (request.current !== token) return;
      if (e instanceof UnreadableDraft) setRecovery(entry);
      setError(errorText(e));
    }
  };
  return <div className="studio-app">
    <header className="app-head">
      <StudioTrail />
      <StudioSwitch to="pdf" />
    </header>
    <main className="library-home" aria-label="Manuscript library">
      <h1 tabIndex={-1} ref={heading}>Your manuscripts</h1>
      <div className="row">
        <button className="primary" onClick={() => {
          request.current = null;
          open({ db, draft: fresh() }, true);
        }}>New manuscript</button>
      </div>
      {children}
      {error && <p role="alert">{error}</p>}
      {db && recovery && <Versions key={recovery.id} recovery={recovery}
        open={(copy, versionNotice) => open({ db, draft: fresh(copy), versionNotice }, true)} />}
      {db && <section>
        <h2>Saved in this browser</h2>
        {!entries && !error && <p role="status">Loading manuscripts...</p>}
        {entries?.length === 0 && <p>No manuscripts saved here yet.</p>}
        {entries?.map(entry => <button key={entry.id} className="library-entry" onClick={() => void reopen(entry)}>
          <DraftLabel entry={entry} />
        </button>)}
      </section>}
    </main>
  </div>;
}

export function Studio() {
  useLayoutEffect(restoreColumnWidths, []);
  const [spellcheck, setSpellcheck] = useState(() => {
    try { return localStorage.getItem('book-studio-spellcheck') !== 'off'; } catch { return true; }
  });
  function changeSpellcheck(enabled: boolean) {
    setSpellcheck(enabled);
    try { localStorage.setItem('book-studio-spellcheck', enabled ? 'on' : 'off'); } catch { /* Session only. */ }
  }
  const [workspaceTabs, setTabs] = useState<ManuscriptTab[]>([]);
  const [connection, setConnection] = useState<IDBDatabase | null>(null);
  const disconnect = useCallback((closed: IDBDatabase) => {
    setConnection(current => current === closed ? null : current);
  }, []);
  useLayoutEffect(() => {
    if (!connection) return;
    const lost = () => disconnect(connection);
    connection.addEventListener('close', lost);
    return () => connection.removeEventListener('close', lost);
  }, [connection, disconnect]);
  const [connecting, setConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  // An import started while disconnected can finish after reconnection.
  // Supply the connection to those sessions too, without remounting editors.
  const tabs = useMemo(() => workspaceTabs.map(tab =>
    tab.session && tab.session.db !== connection ? { ...tab, session: { ...tab.session, db: connection } } : tab
  ), [workspaceTabs, connection]);
  async function reconnect() {
    if (connecting || connection) return;
    setConnecting(true);
    setConnectionError('');
    try { setConnection(await openLibrary()); }
    catch { setConnectionError('Could not reconnect to local storage.'); }
    finally { setConnecting(false); }
  }
  const hints = useMemo(() => tabHints(tabs), [tabs]);
  // A recovery copy changes its book ID but stays in the same mounted tab.
  // These warnings belong to the live workspace, never to stored tab hints.
  const [saveProblems, setSaveProblems] = useState(new Map<string, SaveProblem>());
  const reportSave = useCallback((key: string, problem?: SaveProblem) => {
    setSaveProblems(previous => {
      if (previous.get(key) === problem) return previous;
      const next = new Map(previous);
      if (problem) next.set(key, problem);
      else next.delete(key);
      return next;
    });
  }, []);
  const [active, activate] = useState('');
  const outlet = useRef<HTMLDivElement>(null);
  const activeTab = useRef<HTMLButtonElement>(null);
  const requestedTabFocus = useRef<{ id: string; reviewSave?: boolean } | null>(null);
  const importPicker = useRef<HTMLInputElement>(null);
  const restoringTab = useRef<symbol | null>(null);
  const [tabStatus, setTabStatus] = useState<{ title: string; error?: string }>();
  const intake = useRef<{ controller: AbortController; files: ManuscriptInput[]; keepCurrent: boolean } | null>(null);
  const [opening, setOpening] = useState<{ name: string; position: number; count: number; percent?: WordProgress; arranging?: boolean }>();
  const [backgroundImport, setBackgroundImport] = useState<string>();
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [wordOpening, setWordOpening] = useState<WordOpening>();
  const [backup, setBackup] = useState<{
    name: string; current: boolean; count: number; choices: { name: string; label: string }[]; choose: (name?: string) => void;
  }>();
  const [pdfs, setPDFs] = useState<{ id: string; file: File }[]>([]);
  const [ready, setReady] = useState(false);
  const [restoring, setRestoring] = useState<BlockCount>();
  const libraryHome = ready && !active;
  const connected = !!connection;
  useEffect(() => { setBackgroundImport(undefined); }, [active]);
  useEffect(() => {
    // Inactive editors stay mounted in detached portals. Route shortcuts
    // through the one visible workspace, including when a tab has focus.
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey === event.metaKey
        || event.altKey || event.shiftKey || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if (key !== 's' && key !== 'o') return;
      const save = outlet.current?.querySelector<HTMLButtonElement>('[data-save-project]');
      if (!save && (key === 's' || !document.querySelector('.library-home'))) return;
      event.preventDefault();
      if (event.repeat) return;
      if (key === 's') save?.click();
      else importPicker.current?.click();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  const focusActiveManuscript = useCallback(() => {
    (activeTab.current ?? outlet.current?.querySelector<HTMLButtonElement>('[data-manuscript-library]'))?.focus();
  }, []);
  const stage = useCallback((session: SessionData) => {
    const { id, title } = session.draft.book;
    const tab = { key: crypto.randomUUID(), id, session, title, importedFrom: session.draft.importedFrom, copyKind: session.draft.copyKind };
    setTabs(current => current.some(item => item.id === id) ? current : [...current, tab]);
    return id;
  }, []);
  const open = useCallback((session: SessionData, focusTab = false) => {
    const id = stage(session);
    restoringTab.current = null;
    setTabStatus(undefined);
    if (focusTab && id !== active) requestedTabFocus.current = { id };
    activate(id);
  }, [active, stage]);
  const activateOpenManuscript = (id: string, { trigger, canActivate, reviewSave }: TabActivation = {}) => {
    const tab = tabs.find(item => item.id === id);
    if (!tab) return false;
    const activateTab = () => {
      restoringTab.current = null;
      setTabStatus(undefined);
      if (canActivate && !canActivate()) return;
      if (id !== active) requestedTabFocus.current = { id, reviewSave };
      activate(id);
    };
    if (tab.session) {
      activateTab();
      return true;
    }
    const db = connection;
    if (!db) return false;
    const request = Symbol();
    restoringTab.current = request;
    setTabStatus({ title: tab.title });
    void readDraft(db, id).then(draft => {
      if (restoringTab.current !== request) return;
      if (!draft) throw Error('This draft was not saved locally.');
      setTabs(items => items.map(item => item.key === tab.key
        ? { ...item, title: draft.book.title, importedFrom: draft.importedFrom, copyKind: draft.copyKind, session: { db, draft } }
        : item));
      activateTab();
    }).catch(error => {
      if (restoringTab.current !== request) return;
      restoringTab.current = null;
      if (document.activeElement === trigger || document.activeElement === document.body) {
        requestedTabFocus.current = { id: active };
      }
      setTabs(items => items.filter(item => item.key !== tab.key));
      setTabStatus({ title: tab.title, error: errorText(error) });
    });
    return true;
  };
  const startupFiles = useRef<ManuscriptInput[]>([]);
  const openFiles = (files: File[]) => openInputs(manuscriptInputs(files));
  const openInputs = async (files: ManuscriptInput[]) => {
    if (!files.length) return;
    if (!ready) {
      startupFiles.current.push(...files);
      return;
    }
    restoringTab.current = null;
    setTabStatus(undefined);
    if (intake.current && !intake.current.controller.signal.aborted) {
      const pending = intake.current.files;
      pending.push(...files);
      setOpening(recent => recent && { ...recent, count: pending.length });
      return;
    }
    const controller = new AbortController();
    setBackgroundImport(undefined);
    const job = { controller, files, keepCurrent: false };
    intake.current = job;
    const { signal } = controller;
    const origin = active, db = connection;
    let firstImported: string | undefined;
    let stagedPDF = false;
    setImportErrors([]);
    const report = (name: string, problem: string) => setImportErrors(previous =>
      [...previous, 'Could not open ' + name + '. ' + problem]);
    try {
      for (const [position, { file, illustrations }] of job.files.entries()) {
        if (signal.aborted) break;
        if (isPDFName(file.name)) {
          if (file.size > pdfFileLimit) report(file.name, pdfFileLimitMessage);
          else {
            const item = { id: crypto.randomUUID(), file };
            const startsSelection = !stagedPDF;
            setPDFs(previous => startsSelection ? [item] : [...previous, item]);
            stagedPDF = true;
          }
          continue;
        }
        setOpening({ name: file.name, position: position + 1, count: job.files.length });
        try {
          let manuscript = file;
          let pictures = illustrations;
          let verifyCover: ((image?: string) => Promise<void>) | undefined;
          if (/\.zip$/i.test(file.name)) {
            const { readStudioArchive } = await import('./read-version-archive');
            const archive = await readStudioArchive(file, signal);
            signal.throwIfAborted();
            if (archive.kind === 'kindle') {
              manuscript = archive.manuscript;
              verifyCover = archive.verifyCover;
            } else if (archive.kind === 'markdown') {
              manuscript = archive.manuscript;
              pictures = archive.illustrations;
            } else {
              const selected = await new Promise<string | undefined>(resolve => {
                const cancel = () => choose();
                const choose = (name?: string) => {
                  signal.removeEventListener('abort', cancel);
                  setBackup(undefined);
                  resolve(name);
                };
                signal.addEventListener('abort', cancel);
                setBackup({ name: file.name, choices: archive.choices, current: archive.current, count: archive.count, choose });
              });
              if (!selected) continue;
              if (selected === 'history' && db) {
                const draft = await archive.restore(db, position => setOpening(previous =>
                  previous && { ...previous, name: file.name + ' · Restoring version ' + position + ' of ' + archive.count }));
                const id = stage({ db, draft, versionNotice: 'Restored a separate manuscript with its saved versions.' });
                firstImported ??= id;
                continue;
              }
              manuscript = await archive.read(selected);
            }
          }
          let selectedWord;
          if (/\.docx$/i.test(manuscript.name)) {
            const progress = (percent: WordProgress) => {
              if (!signal.aborted) setOpening(previous => previous && { ...previous, percent });
            };
            progress(0);
            const proposal = await readChapter(manuscript, true, signal, progress);
            signal.throwIfAborted();
            selectedWord = proposal;
            if (proposal.earlier || proposal.reviewWarning || proposal.worksheets) {
              setOpening(previous => previous && { ...previous, percent: undefined });
              selectedWord = await new Promise<typeof proposal | undefined>(resolve => {
                const cancel = () => choose();
                const choose: WordOpening['choose'] = version => {
                  signal.removeEventListener('abort', cancel);
                  setWordOpening(undefined);
                  resolve(version);
                };
                signal.addEventListener('abort', cancel);
                setWordOpening({ proposal, choose });
              });
              if (!selectedWord) continue;
            }
          }
          const wordReview = selectedWord?.comments.length
            ? { filename: selectedWord.filename, comments: selectedWord.comments } : undefined;
          if (selectedWord) {
            setOpening(previous => previous && { ...previous, percent: 100, arranging: true });
            await new Promise(resolve => setTimeout(resolve, 40));
            signal.throwIfAborted();
          }
          const book = await importManuscript(manuscript, signal, pictures, selectedWord);
          if (verifyCover) await verifyCover(book.coverImage);
          signal.throwIfAborted();
          // Keep the Word account out of saved projects until the author accepts it.
          const creator = selectedWord?.properties?.creator;
          const wordCreator = !book.author && creator && creator !== 'FountainJS' && hasVisibleText(creator) ? creator : undefined;
          const id = stage({ db, draft: { ...fresh(book), importedFrom: importName(file.name) }, wordReview, wordCreator });
          firstImported ??= id;
        } catch (error) {
          if (!signal.aborted) report(file.name, errorText(error));
        }
      }
    } finally {
      if (intake.current === job) {
        intake.current = null;
        setOpening(undefined);
        const imported = firstImported;
        if (imported && !origin) {
          // A cancelled batch may already have opened a complete manuscript.
          activate(current => current || imported);
        } else if (imported && !signal.aborted) {
          if (job.keepCurrent || outlet.current?.querySelector('dialog[open]')) setBackgroundImport(imported);
          else activate(current => current === origin ? imported : current);
        }
      }
    }
  };
  useLayoutEffect(() => {
    if (ready && startupFiles.current.length) {
      void openInputs(startupFiles.current.splice(0));
    }
  }, [ready]);
  useLayoutEffect(() => {
    const request = requestedTabFocus.current;
    if (!active || active !== request?.id) return;
    requestedTabFocus.current = null;
    if (request.reviewSave) {
      const action = outlet.current?.querySelector<HTMLButtonElement>('.file-bar [data-save-recovery]:enabled');
      if (action) { action.focus(); return; }
    }
    // The last tab closes into a newly mounted pane. Wait for React to
    // finish reattaching the portal before focusing its Library button.
    if (activeTab.current) focusActiveManuscript();
    else queueMicrotask(focusActiveManuscript);
  }, [active, tabs, focusActiveManuscript]);
  useSessionLifetime(() => {
    const workspace = rememberedWorkspace();
    let closed = false;
    let startInLibrary = workspace?.active === '' && !workspace.tabs.length;
    if (!workspace) try {
      startInLibrary = localStorage.getItem('book-studio-current') === '';
    } catch { /* Optional preference. */ }
    if (startInLibrary) {
      void openLibrary().then(db => {
        if (closed) db.close();
        else setConnection(db);
      }).catch(e => { if (!closed) setConnectionError(errorText(e)); })
        .finally(() => { if (!closed) setReady(true); });
    } else void resume(workspace?.active, count => { if (!closed) setRestoring(count); }).then(session => {
      if (closed) { session.db?.close(); return; }
      setConnection(session.db);
      const { id, title } = session.draft.book;
      const { copyKind, importedFrom } = session.draft;
      const remembered = session.db ? (workspace?.tabs ?? []) : [];
      const tabs: ManuscriptTab[] = remembered
        .filter(tab => tab.id !== workspace?.active || tab.id === id)
        .map(tab => ({ ...tab, key: crypto.randomUUID(), ...(tab.id === id && { title, session, copyKind, importedFrom }) }));
      if (!tabs.some(tab => tab.id === id)) tabs.unshift({ key: crypto.randomUUID(), id, title, session, copyKind, importedFrom });
      setTabs(tabs);
      activate(id);
      setReady(true);
    });
    return () => {
      closed = true;
      intake.current?.controller.abort();
    };
  });
  useEffect(() => {
    if (active && connected) try { localStorage.setItem('book-studio-current', active); } catch { /* Optional preference. */ }
  }, [active, connected]);
  useEffect(() => {
    if (!ready || (active ? !connected : tabs.length > 0)) return;
    try {
      sessionStorage.setItem(workspaceKey, JSON.stringify({ active, tabs: tabs.map(({ id, title, copyKind, importedFrom }) => ({ id, title, copyKind, importedFrom })) }));
    } catch { /* Optional preference. */ }
  }, [active, tabs, connected, ready]);
  const updateTab = useCallback((previousId: string, { id, title }: Book) => {
    setTabs(current => current.map(tab => tab.id === previousId ? { ...tab, id, title, copyKind: id !== previousId ? 'recovery' : tab.copyKind } : tab));
    if (id !== previousId) activate(current => current === previousId ? id : current);
  }, []);
  const unsaved = tabs.filter(tab => tab.id !== active && saveProblems.has(tab.key));
  const firstIssue = unsaved[0];
  const availableTabs = connected ? tabs : tabs.filter(tab => tab.session);
  const importFeedback = <>
    {!connected && <div className="notice library-reconnect">
      <span role="alert">
        {connecting ? 'Opening the local library…' : connectionError || 'Local storage is unavailable.'}{' '}
        {libraryHome ? 'Reconnect to open saved manuscripts or work from project files.' : <>
        {saveProblems.size === tabs.length ? (tabs.length === 1 ? 'This manuscript is unsaved.' : 'All ' + tabs.length + ' open manuscripts are unsaved.')
          : 'Autosave is paused.'}{' '}
        Reconnect to save your work here or download a project file for each manuscript.</>}
      </span>
      <button type="button" disabled={connecting} onClick={reconnect}>Reconnect library</button>
    </div>}
    {opening && <div className="notice opening-progress">
      <span role="status">Opening {opening.name}{opening.count > 1 ? ` (${opening.position} of ${opening.count})` : ''}…</span>{' '}
      <button onClick={() => {
        intake.current?.controller.abort();
        setOpening(undefined);
        outlet.current?.querySelector<HTMLButtonElement>('.manuscript-drop')?.focus({ preventScroll: true });
      }}>Cancel opening</button>
      {opening.percent !== undefined && <WordReadProgress percent={opening.percent} arranging={opening.arranging} />}
    </div>}
    {!!pdfs.length && <div className={pdfs.length === 1 ? 'pdf-intake' : undefined}>{pdfs.map(({ id, file }) => <div className="notice pdf-selection" key={id}>
      <span role="status">PDF selected <strong>{file.name}</strong></span>
      <button type="button" aria-label={pdfs.length > 1 ? 'Open ' + file.name + ' in PDF Studio' : undefined}
        onClick={() => openPDFWorkspace(file)}>Open in PDF Studio</button>
      <button type="button" onClick={() => setPDFs(previous => previous.filter(item => item.id !== id))}
        aria-label={pdfs.length > 1 ? 'Clear ' + file.name : 'Clear selected PDF'}>×</button>
    </div>)}</div>}
    {!!importErrors.length && <div className="notice manuscript-import-errors">
      <div role="status"><ul>{importErrors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>
      <button onClick={() => setImportErrors([])} aria-label="Dismiss import messages">×</button>
    </div>}
  </>;
  // Manuscript panes are portals. Listen on their common React ancestor
  // and exclude the import picker and its own confirmation dialogs.
  const keepWriting = (event: React.SyntheticEvent) => {
    if (intake.current && event.target instanceof Element && outlet.current?.contains(event.target)
      && !event.target.closest('.manuscript-drop')) intake.current.keepCurrent = true;
  };
  return <div onPointerDownCapture={keepWriting} onKeyDownCapture={keepWriting} onInputCapture={keepWriting}
    onCompositionStartCapture={keepWriting} onPasteCapture={keepWriting} onDragOver={event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  }} onDropCapture={event => {
    const files = Array.from(event.dataTransfer.files);
    if (event.target instanceof Element && event.target.closest('.manuscript-drop')) return;
    if (!files.some(file => isPDFName(file.name) || isManuscript(file.name))) return;
    event.preventDefault();
    // Let the cover panel clear its drag highlight for manuscript drops.
    if (!(event.target instanceof Element && event.target.closest('.book-cover'))) event.stopPropagation();
    void openFiles(files);
  }} onDrop={event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  }}>
    {wordOpening && <WordOpeningDialog key={wordOpening.proposal.chapter.id} {...wordOpening} />}
    {backup && <dialog className="paper-settings-dialog paragraph-spacing-dialog" aria-label="Open a backup"
      ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
      onCancel={() => backup.choose()}>
      <h2>Open a backup</h2>
      <p style={{ overflowWrap: 'anywhere' }}>{backup.name}</p>
      <form onSubmit={event => {
        event.preventDefault();
        backup.choose(String(new FormData(event.currentTarget).get('snapshot')));
      }}>
        <label>Manuscript version
          <select name="snapshot" style={{ minWidth: 0, maxWidth: '100%' }}>
            {backup.choices.map(item => <option key={item.name} value={item.name}>{item.label}</option>)}
          </select>
        </label>
        <p>The selected version opens as a separate manuscript. Your open drafts stay unchanged.</p>
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => backup.choose()}>Cancel</button>
          <button type="submit" className="primary">Open copy</button>
        </div>
      </form>
      {connection && backup.count > 0 && <div className="backup-history">
        <p>{backup.current ? 'Start from the current draft' : 'Start from the newest saved version'} and keep all named versions in a new manuscript.</p>
        <button type="button" onClick={() => backup.choose('history')}>Restore with version history ({backup.count})</button>
      </div>}
    </dialog>}
    <input hidden type="file" multiple accept={manuscriptFiles + ',.pdf,application/pdf,' + illustrationFiles}
      ref={importPicker} aria-label="Open book project file" onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        void openFiles(files);
      }} />
    <span className="move-status" aria-live="polite">{backgroundImport && backgroundImport !== active &&
      tabs.some(tab => tab.id === backgroundImport) && 'Import complete. Find your book under Open manuscripts.'}</span>
    {tabs.length > 1 && <nav className="manuscript-tabs" aria-label="Open manuscripts">
      {tabs.map(({ key, id, title, copyKind, session }) => <button key={key} ref={id === active ? activeTab : undefined}
        disabled={!connected && !session} title={!connected && !session ? 'Reconnect the library to open this manuscript' : undefined}
        aria-describedby={hints.get(id) ? 'edition-' + key : undefined}
        aria-current={id === active ? 'page' : undefined}
        onClick={event => activateOpenManuscript(id, { trigger: event.currentTarget })}>
        {title || 'Untitled manuscript'}
        {copyKind && tabs.some(other => other.id !== id && other.title === title) && (copyKind === 'combined' ? ' · Combined copy' : ' · Recovery copy')}
        {hints.get(id) && <small aria-hidden="true" id={'edition-' + key} title={hints.get(id)}><bdi>{hints.get(id)}</bdi></small>}
      </button>)}
    </nav>}
    {connected && firstIssue && <div role="alert" className="notice background-save-warning">
      <span>{saveProblems.get(firstIssue.key) === 'conflict' ? 'Draft conflict in ' : 'Local save failed for '}
        <strong><bdi>{firstIssue.title.trim() || 'Untitled manuscript'}</bdi></strong>
        {hints.get(firstIssue.id) && <> (<bdi>{hints.get(firstIssue.id)}</bdi>)</>}.
        {unsaved.length > 1 && <> {unsaved.length - 1} more unsaved.</>} Keep this window open until your edits are safe.</span>
      <button type="button" onClick={() => activateOpenManuscript(firstIssue.id, { reviewSave: true })}>Review unsaved draft</button>
    </div>}
    {tabStatus && <div role="status" className="notice">
      {tabStatus.error ? 'Could not reopen “' + tabStatus.title + '”. ' + tabStatus.error : 'Opening “' + tabStatus.title + '”…'}
      {tabStatus.error && <button aria-label="Dismiss reopening message" onClick={() => {
        setTabStatus(undefined);
        focusActiveManuscript();
      }}>×</button>}
    </div>}
    {libraryHome && <LibraryHome db={connection} open={open}>
      <ManuscriptDrop chooseFiles={() => importPicker.current?.click()} dropFiles={openFiles} />
      {importFeedback}
    </LibraryHome>}
    {!ready && <div className="book-read-progress">
      <progress aria-label="Opening saved manuscript" max={restoring?.total} value={restoring?.checked} />
      <span role="status">Opening your manuscript…</span>
      {restoring && <span>{restoring.checked.toLocaleString()} of {restoring.total.toLocaleString()} blocks</span>}
    </div>}
    <div ref={outlet} />
    {availableTabs.map(({ key, id, session }, i) => session && <ManuscriptPane key={key} active={id === active} outlet={outlet}>
      <Workspace disconnect={disconnect} tabKey={key} reportSave={reportSave} spellcheck={spellcheck} changeSpellcheck={changeSpellcheck} session={session} open={open} updateTab={updateTab} importFeedback={importFeedback}
        activateOpenManuscript={activateOpenManuscript}
        chooseFiles={() => importPicker.current?.click()} dropFiles={openFiles} close={opening ? undefined : (trigger, canClose) => {
        if (availableTabs.length === 1) {
          if (!canClose() || intake.current) return;
          restoringTab.current = null;
          requestedTabFocus.current = null;
          setTabStatus(undefined);
          reportSave(key);
          // Avoid changing another window's preferred manuscript.
          try {
            if (localStorage.getItem('book-studio-current') === id) localStorage.setItem('book-studio-current', '');
          } catch { /* Optional preference. */ }
          setTabs([]);
          activate('');
          return;
        }
        activateOpenManuscript(availableTabs[i > 0 ? i - 1 : 1].id, { trigger, canActivate: () => {
          // A lazily restored neighbor can finish after editing has resumed.
          if (!canClose()) return false;
          reportSave(key);
          setTabs(current => current.filter(tab => tab.key !== key));
          return true;
        } });
      }} />
    </ManuscriptPane>)}
  </div>;
}
// Keep inactive editors, undo stacks and pending writes alive without hidden duplicate controls.
function ManuscriptPane({ active, outlet, children }: {
  active: boolean; outlet: React.RefObject<HTMLDivElement | null>; children: React.ReactNode;
}) {
  const [pane] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    if (active) outlet.current?.append(pane);
    return () => pane.remove();
  }, [active, outlet, pane]);
  return createPortal(children, pane);
}
function PictureRepair({ issue, editor, find, finish }: {
  issue: PublicationImageError;
  editor?: Editor;
  find: () => void;
  finish: (message: string) => void;
}) {
  const selection = useFountainState(editor ?? null)?.selection;
  const { field, value, offset, target } = issue;
  if (!editor || selection?.kind !== 'node' || selection.nodePath.length !== target.path.length ||
      !selection.nodePath.every((part, i) => part === target.path[i])) {
    return <button className="notice-section" onClick={find}>Find image</button>;
  }
  return <button className="notice-section" onClick={() => {
    const { state } = editor;
    const node = target.path.reduce<typeof state.doc | undefined>((parent, index) => parent?.content[index], state.doc);
    if (!state.selection.eq(selection) || !node || !['image_super', 'inline_image'].includes(node.type.name) ||
        node.attrs[field] !== value) {
      finish('The picture changed. Export again to check the current manuscript.');
      return;
    }
    const next = value.slice(0, offset) + value.slice(offset + 1);
    if (editor.dispatch(state.createTransaction().setNodeAttrs(target.path, { ...node.attrs, [field]: next }))) {
      finish('');
    } else finish('Could not change this picture. Check the image settings and try again.');
  }}>Remove {target.label}</button>;
}

function Workspace({ disconnect, tabKey, reportSave, spellcheck, changeSpellcheck, session, open, activateOpenManuscript, updateTab, chooseFiles, dropFiles, importFeedback, close }: {
  disconnect: (closed: IDBDatabase) => void;
  tabKey: string; reportSave: (key: string, problem?: SaveProblem) => void;
  spellcheck: boolean; changeSpellcheck: (enabled: boolean) => void;
  session: SessionData; open: (s: SessionData, focusTab?: boolean) => void;
  activateOpenManuscript: (id: string) => boolean;
  chooseFiles: () => void; dropFiles: (files: File[]) => void; importFeedback: React.ReactNode;
  updateTab: (id: string, book: Book) => void;
  close?: (trigger: HTMLButtonElement, canClose: () => boolean) => void;
}) {
  const [{ book, deletedSection }, setDraft] = useState({
    book: session.draft.book, deletedSection: session.draft.deleted,
  });
  const current = useRef(book);
  const lastEdit = useRef(session.draft.lastEdit);
  const [activeId, select] = useState(() => {
    try {
      const previous = sessionStorage.getItem('book-section-' + book.id);
      if (previous && book.sections.some(section => section.id === previous)) return previous;
    } catch { /* Optional per-tab preference. */ }
    return lastEdit.current?.section ?? book.sections[0].id;
  });
  const active = book.sections.find((s) => s.id === activeId) ?? book.sections[0];
  const ordered = inReadingOrder(book);
  const byline = bookByline(book);
  const [mode, setMode] = useState<'write' | 'pages' | 'preview' | 'epub'>('write');
  const [previewSection, setPreviewSection] = useState<string>();
  const outlineId = mode === 'epub' ? previewSection : active.id;
  const activePosition = ordered.findIndex(section => section.id === outlineId);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const revealSettings = () => { if (rightCollapsed) flushSync(() => setRightCollapsed(false)); };
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outline = useRef<HTMLElement>(null);
  const outlineToggle = useRef<HTMLButtonElement>(null);
  const writingPanel = useRef<HTMLElement>(null);
  const settingsToggle = useRef<HTMLButtonElement>(null);
  const outlineOrigin = useRef<'title' | 'body' | undefined>(undefined);
  const focusOutline = useRef(false);
  useLayoutEffect(() => {
    const list = outline.current;
    const selected = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !selected) return;
    if (focusOutline.current) {
      focusOutline.current = false;
      selected.focus();
    }
    let frame = 0;
    const reveal = () => {
      if (!list.clientHeight) return;
      const bounds = list.getBoundingClientRect();
      const heading = list.querySelector<HTMLElement>('.section-headings[open] [aria-current="location"]');
      const focused = list.querySelector('.section-link:focus');
      const entry = (focused ?? heading ?? selected).getBoundingClientRect();
      const margin = Math.max(0, Math.min(40, (bounds.height - entry.height) / 2));
      if (entry.top < bounds.top + margin) list.scrollTop += entry.top - bounds.top - margin;
      else if (entry.bottom > bounds.bottom - margin) list.scrollTop += entry.bottom - bounds.bottom + margin;
    };
    reveal();
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        reveal();
      });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(list);
    // The live heading list subscribes to selection changes independently.
    // Follow transitions only, leaving manual outline scrolling alone as the author types.
    const headingChanges = new MutationObserver(records => {
      if (records.some(({ target }) => target instanceof Element && target.closest('.section-headings'))) schedule();
    });
    headingChanges.observe(list, { subtree: true, attributes: true, attributeFilter: ['aria-current', 'open'] });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      headingChanges.disconnect();
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
    };
  }, [outlineId, activePosition, book.title, outlineOpen]);
  const [searchRequest, setSearchRequest] = useState<{ text?: string }>();
  const searchOrigin = useRef<'title' | 'body' | 'button'>('button');
  const findButton = useRef<HTMLButtonElement>(null);
  const closeSearch = () => {
    setSearchRequest(undefined);
    const title = sheet.current?.querySelector<HTMLInputElement>('.chapter-title');
    if (searchOrigin.current === 'title' && title) title.focus();
    else if (searchOrigin.current !== 'button' && composer.current?.view) composer.current.view.focus();
    else findButton.current?.focus();
  };
  const [showPages, setShowPages] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(session.draft.revision ? 'saved' : 'saving');
  const saveProblem = status === 'failed' || status === 'conflict' || status === 'missing' ? status : undefined;
  const reported = useRef(false);
  useEffect(() => {
    if (status === 'checking' || status === 'saving' || (!saveProblem && !reported.current)) return;
    reported.current = !!saveProblem;
    reportSave(tabKey, saveProblem);
  }, [status, saveProblem, tabKey, reportSave]);
  const [notice, setNotice] = useState<string | PublicationSectionError | PublicationFootnoteError>((session.db && session.error) || session.versionNotice || '');
  const [library, setLibrary] = useState<DraftListing[] | null>(null);
  const [recoverySource, setRecoverySource] = useState<DraftListing>();
  const libraryRead = useRef<symbol | null>(null);
  const saveState = useRef<HTMLSpanElement>(null);
  const libraryId = useId();
  const libraryTrigger = useRef<HTMLButtonElement>(null);
  const libraryClose = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (library && document.activeElement === libraryTrigger.current) libraryClose.current?.focus();
  }, [library]);
  const [busy, setBusy] = useState(false);
  const exportScan = useRef<AbortController | null>(null);
  useEffect(() => () => exportScan.current?.abort(), []);
  const [manuscriptCheck, setManuscriptCheck] = useState<ReturnType<typeof checkLinksAndImages>>();
  useEffect(() => {
    if (!manuscriptCheck?.pendingImages.size) return;
    const snapshot = current.current;
    const scan = new AbortController();
    void unreadableImages(manuscriptCheck.pendingImages, scan.signal).then(failed => {
      if (scan.signal.aborted) return;
      const result = failed.size ? checkLinksAndImages(snapshot, failed) : { ...manuscriptCheck, pendingImages: new Set<string>() };
      setManuscriptCheck(previous => previous === manuscriptCheck ? result : previous);
    });
    return () => scan.abort();
  }, [manuscriptCheck]);
  const manuscriptCheckId = useId();
  const [prepared, setPrepared] = useState<{ trigger: HTMLButtonElement; announce: boolean; blob: Blob; name: string; warnings: string[]; contentsWarning?: string; locations?: Map<string, Set<string>>; targets?: ReviewLocations } | null>(null);
  const clearPreviewReview = useCallback((trigger: HTMLButtonElement) => {
    setPrepared(previous => previous?.trigger === trigger ? null : previous);
  }, []);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const reviewId = useId();
  useLayoutEffect(() => {
    // An author may have moved on to another task while the file was prepared.
    if (!prepared || document.activeElement !== prepared.trigger) return;
    reviewTitle.current?.focus({ preventScroll: true });
    reviewTitle.current?.scrollIntoView({ block: 'start' });
  }, [prepared]);
  const closeReview = () => {
    prepared?.trigger.focus();
    setPrepared(null);
  };
  const editors = useRef(new Map<string, Editor>());
  const deleted = useRef<DeletedSection | undefined>(session.draft.deleted);
  const writingKit = useMemo(() => {
    const pages = createPagesExtension({
      resolveFootnote(editor, id) {
        const sections = current.current.sections;
        const active = sections.find(section => editors.current.get(section.id) === editor);
        if (!active) return undefined;
        const removed = deleted.current && chapterFootnotes(deleted.current.section);
        let reserved = removed?.references.has(id) || removed?.definitions.has(id);
        let owner: BookSection | undefined;
        for (const section of sections) {
          if (section === active) continue;
          const index = chapterFootnotes(section);
          reserved ||= index.references.has(id);
          if (!index.definitions.has(id)) continue;
          if (owner) return null;
          owner = section;
        }
        if (!owner) return reserved ? null : undefined;
        const notes = owner.body.content?.filter(node => node.type === 'footnote_definition' && node.attrs?.id === id);
        return notes?.length === 1 ? editor.state.schema.nodeFromJSON(notes[0]!) : null;
      },
    });
    return composeExtensions([core, InvisibleCharacterExtension, ...otherExtensions.map(ext => ext === PagesExtension ? pages : ext)]);
  }, []);
  const plugins = useMemo(() => [
    manuscriptClipboard(writingKit.plugins, editor => ({
      book: current.current, deleted: deleted.current?.section,
      active: current.current.sections.find(section => editors.current.get(section.id) === editor)?.id,
    })),
    pageBreakShortcut(editor => {
      const section = current.current.sections.find(item => editors.current.get(item.id) === editor);
      return !!section && usesBodyHeading(section);
    }),
    ...writingKit.plugins,
  ], [writingKit]);
  const dirty = useRef(false);
  const checking = useRef<Promise<void> | null>(null);
  const pendingCopy = useRef(false);
  const [saveIssue, setSaveIssue] = useState('');
  const writer = useRef<DraftWriter>(null);
  writer.current ??= new DraftWriter(session.db, session.draft.revision, {
    importedFrom: session.draft.importedFrom, copyKind: session.draft.copyKind, recoverySourceId: session.draft.recoverySourceId,
  });
  const [readyPreview, setReadyPreview] = useState<string>();
  const [previewURL, setPreviewURL] = useState<string>();
  const [equations, setEquations] = useState<PreviewEquation[]>([]);
  useEffect(() => {
    if (mode !== 'preview') {
      setPreviewURL(undefined);
      setEquations(previous => previous.length ? [] : previous);
      return;
    }
    let url: string | undefined;
    setPreviewURL(undefined);
    const timer = setTimeout(() => {
      const fallback: PreviewEquation[] = [];
      url = URL.createObjectURL(new Blob([previewHTML(book, fallback)], { type: 'text/html' }));
      setEquations(fallback);
      setPreviewURL(url);
    }, 40);
    return () => {
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [book, mode]);
  const layoutButton = useRef<HTMLButtonElement>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const metadata = useRef<HTMLDetailsElement>(null);
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const editLabels = useRef<((error?: ContentsLabelError) => void) | null>(null);
  const repairContents = <button type="button" aria-haspopup="dialog" onClick={() => editLabels.current?.()}>Repair contents links</button>;
  const contentsSettings = useRef<HTMLDetailsElement>(null);
  const showCoverSettings = () => {
    if (!metadata.current) return;
    revealSettings();
    metadata.current.open = true;
    const picker = metadata.current.querySelector<HTMLButtonElement>('.cover-heading button');
    picker?.focus({ preventScroll: true });
    picker?.scrollIntoView({ block: 'center', inline: 'nearest' });
  };
  const showBookDetails = () => {
    if (!metadata.current) return;
    revealSettings();
    setOutlineOpen(false);
    metadata.current.open = true;
    metadata.current.querySelector('input')?.focus();
  };
  const [problem, setProblem] = useState<PublicationFieldError>();
  const problemId = useId();
  const invalidField = (field: PublicationFieldError['field']) =>
    problem?.field === field && (!problem.sectionId || problem.sectionId === active.id)
      ? { 'aria-invalid': true, 'aria-describedby': problemId } as const : {};
  const fieldMessage = (field: PublicationFieldError['field']) => invalidField(field)['aria-invalid'] && (
    <p className="publication-error" id={problemId} role="alert">{problem?.message}</p>
  );
  const save = useCallback(
    (next: Book, verifyOnly = false) => {
      if (!verifyOnly) dirty.current = true;
      setStatus(verifyOnly ? 'checking' : 'saving');
      setSaveIssue('');
      const operation = verifyOnly
        ? writer.current!.verifyRevision(next.id)
        : writer.current!.save(next, deleted.current, lastEdit.current);
      checking.current = verifyOnly ? operation : null;
      void operation.then(
        () => {
          if (current.current === next && (!verifyOnly || checking.current === operation)) {
            checking.current = null;
            dirty.current = false;
            setStatus('saved');
            if (pendingCopy.current) {
              pendingCopy.current = false;
              setNotice('Your edits are in a separate manuscript.');
            }
          }
        },
        (error) => {
          // Explicitly closed connections can reject the next transaction
          // without delivering a close event. Ignore stale handles.
          if (session.db && error instanceof DOMException && error.name === 'InvalidStateError') disconnect(session.db);
          if (current.current === next && (!verifyOnly || checking.current === operation)) {
            checking.current = null;
            dirty.current = true;
            setStatus(error instanceof DraftConflict ? (error.missing ? 'missing' : 'conflict') : 'failed');
            setSaveIssue(errorText(error));
          }
        }
      );
    },
    [session.db, disconnect]
  );
  const change = useCallback(
    (next: Book, place?: WritingPlace) => {
      const prior = current.current;
      const previous = lastEdit.current;
      if (place) lastEdit.current = writingPlace(next, place);
      else if (previous) {
        // Metadata and reordering keep a position. Replaced or removed bodies invalidate it.
        const before = prior.sections.find(s => s.id === previous.section);
        const after = next.sections.find(s => s.id === previous.section);
        if (!after || before?.body !== after.body) lastEdit.current = undefined;
      }
      if (prior.id !== next.id || prior.title !== next.title) updateTab(prior.id, next);
      exportScan.current?.abort();
      current.current = next;
      setDraft({ book: next, deletedSection: deleted.current });
      setProblem(error => {
        if (!error) return;
        if (error.field !== 'section' && error.field !== 'contentsLabel') return prior[error.field] === next[error.field] ? error : undefined;
        const section = next.sections.find(item => item.id === error.sectionId);
        const previous = prior.sections.find(item => item.id === error.sectionId);
        if (!section || !previous) return;
        if (error.field === 'contentsLabel')
          return !section.omitFromContents && section.contentsLabel === previous.contentsLabel ? error : undefined;
        return section.title === previous.title ? error : undefined;
      });
      setNotice(message => typeof message === 'string' ? message : '');
      setPrepared(null);
      setManuscriptCheck(undefined);
      save(next);
    },
    [save, updateTab]
  );
  // Keep history for unmounted chapters without starting editor services.
  // Key by immutable body so title edits retain history and new bodies cannot
  // accidentally inherit it from a deleted or restructured chapter.
  const pendingHistory = useRef(new WeakMap<NodeJSON, EditorState>());
  const [replacements, setReplacements] = useState<{
    changes: Replacement[];
    place?: WritingPlace;
    kind: 'images' | 'title' | 'search' | 'numbers' | 'title-links';
    details?: { before: Pick<Book, 'title' | 'author'>; after: Pick<Book, 'title' | 'author'> };
    originals: Map<string, EditorState>;
  }>();
  const revised = replacements?.details?.after;
  const canUndoBatch = replacements?.changes.every(item => book.sections.includes(item.after)) &&
    (!revised || (book.title === revised.title && book.author === revised.author));
  useEffect(() => {
    if (replacements && !canUndoBatch) setReplacements(undefined);
  }, [replacements, canUndoBatch]);
  const [editorVersion, refreshEditor] = useState(0);
  const [mounted, setMounted] = useState<{ id: string; editor: Editor }>();
  const editor = mounted?.id === active.id ? mounted.editor : undefined;
  const composer = useRef<FountainEditorHandle>(null);
  const sheet = useRef<HTMLElement>(null);
  const [continuous, setContinuous] = useState(true);
  const repairable = useMemo(() => canRepairOpening(book), [book]);
  const stream = (parts: BookSection[]) => continuous && !showPages && ordered.length > 1 &&
    parts.map(section => <SectionStream key={section.id} section={section} language={book.language}
      edit={(boundary, caret) => {
        go(section.id, true, !caret);
        setJump({ section: section.id, boundary, caret });
      }} />);
  const writingEditors = useRef(new WeakSet<Editor>());
  const focusProblem = useRef(false);
  useEffect(() => {
    if (!problem || !focusProblem.current) return;
    if (rightCollapsed && problem.field !== 'section') { setRightCollapsed(false); return; }
    const focusInput = (input: HTMLInputElement | HTMLTextAreaElement | null) => {
      input?.focus();
      if (problem.characterIndex !== undefined) input?.setSelectionRange(problem.characterIndex, problem.characterIndex + 1);
    };
    if (problem.field === 'contentsLabel') {
      if (active.id !== problem.sectionId || !contentsSettings.current) return;
      contentsSettings.current.open = true;
      focusInput(contentsSettings.current.querySelector<HTMLInputElement>('input[aria-invalid="true"]'));
    } else if (problem.field === 'section') {
      if (active.id !== problem.sectionId || !editor || !sheet.current) return;
      if (usesBodyHeading(active)) {
        setJump({ section: active.id, target: { kind: 'heading' } });
      } else {
        focusInput(sheet.current.querySelector<HTMLInputElement>('.chapter-title'));
      }
    } else if (metadata.current) {
      metadata.current.open = true;
      const field = metadata.current.querySelector<HTMLInputElement | HTMLTextAreaElement>('[aria-describedby="' + problemId + '"]');
      focusInput(field);
    }
    focusProblem.current = false;
  }, [problem, problemId, active, editor, rightCollapsed]);
  const [reviewTarget, setReviewTarget] = useState<string>();
  useLayoutEffect(() => {
    if (!reviewTarget || active.id !== reviewTarget || !editor || !sheet.current) return;
    sheet.current.focus({ preventScroll: true });
    sheet.current.scrollIntoView({ block: 'start' });
    setReviewTarget(undefined);
  }, [reviewTarget, active.id, editor]);
  const [jump, setJump] = useState<WriterJump>();
  const imageWarning = useRef<HTMLDivElement>(null);
  const [noteTrail, setNoteTrail] = useState<NoteTrail>();
  useEffect(() => {
    if (!jump || mode !== 'write' || jump.section !== active.id || !editor) return;
    // A newly mounted chapter can replay its view effect in StrictMode. Resolve
    // the live view after the commit, never focus a view about to be disposed.
    let cancelled = false;
    queueMicrotask(() => {
      const view = composer.current?.view;
      if (cancelled || !view) return;
      if ('query' in jump) {
        if (jump.title) {
          const title = sheet.current?.querySelector<HTMLInputElement>('.chapter-title');
          const match = title && titleMatches(title.value, jump.query, jump.options)[jump.index];
          if (title && match) {
            title.focus();
            title.setSelectionRange(match.from, match.to);
            title.scrollIntoView({ block: 'center' });
          }
        } else {
          const match = findPassages(editor.state.doc, jump.query, jump.options, { offset: jump.index, limit: 1 })[0];
          if (match) {
            const selection = Selection.range(match.path, match.from, match.endPath, match.to);
            editor.dispatch(editor.state.createTransaction().setSelection(selection).setMeta('addToHistory', false));
            view.focus();
            view.scrollSelectionIntoView();
            // Bringing a distant result into view mounts preceding stream chunks
            // through IntersectionObserver. Measure again after their first layout.
            const revealMatch = () => {
              const native = window.getSelection();
              if (!view.dom.isConnected || !native?.rangeCount || !view.dom.contains(native.anchorNode) || !editor.state.selection.eq(selection)) return;
              const bounds = native.getRangeAt(0).getBoundingClientRect();
              const bar = sheet.current?.closest('.writing')?.querySelector('.book-search');
              if (!bar) return;
              const toolbar = sheet.current?.querySelector('.book-toolbar-dock');
              const top = Math.max(bar.getBoundingClientRect().bottom, toolbar?.getBoundingClientRect().bottom ?? 0) + 12;
              if (bounds.top < top || bounds.bottom > window.innerHeight - 12) {
                window.scrollBy(0, bounds.top - Math.max(top, (window.innerHeight + top - bounds.height) / 2));
              }
            };
            requestAnimationFrame(() => {
              revealMatch();
              requestAnimationFrame(revealMatch);
            });
          }
        }
        setJump(undefined);
        return;
      }
      if ('boundary' in jump) {
        const { doc } = editor.state;
        const { caret } = jump;
        if (caret) {
          const matches = (point: StreamCaret) => {
            const run = point.path.reduce<typeof doc | undefined>((node, index) => node?.content[index], doc);
            return run?.isText && run.text === point.text && point.offset <= run.text.length;
          };
          if (matches(caret) && (!caret.anchor || matches(caret.anchor))) {
            const selection = caret.anchor
              ? new RangeSelection(doc, textPointToPosition(doc, caret.anchor.path, caret.anchor.offset),
                textPointToPosition(doc, caret.path, caret.offset))
              : Selection.cursor(caret.path, caret.offset);
            editor.dispatch(editor.state.createTransaction().setSelection(selection).setMeta('addToHistory', false));
            view.focus();
            const native = view.dom.ownerDocument.getSelection();
            if (native?.rangeCount && view.dom.contains(native.anchorNode)) {
              const focus = native.getRangeAt(0).cloneRange();
              focus.collapse(selection instanceof RangeSelection && selection.backward);
              const rect = focus.getBoundingClientRect();
              if (rect.height) window.scrollBy(0, rect.top + rect.height / 2 - caret.y);
              else view.scrollSelectionIntoView();
            } else view.scrollSelectionIntoView();
            setJump(undefined);
            return;
          }
        }
        let start: number[] | undefined;
        doc.descendants((node, path) => {
          if (start || path[0] < jump.boundary) return false;
          if (node.isText) start = path;
        });
        if (start) selectText(editor, start, 0);
        else if (doc.content[jump.boundary]) selectNode(editor, [jump.boundary]);
        view.focus();
        view.scrollSelectionIntoView();
        setJump(undefined);
        return;
      }
      if ('target' in jump) {
        if (jump.target.kind === 'equation' || jump.target.kind === 'image' || jump.target.kind === 'footnote' || jump.target.kind === 'link' && jump.target.linkedImage) selectNode(editor, jump.target.path);
        else if (jump.target.kind === 'character') {
          selectText(editor, jump.target.path, jump.target.offset, jump.target.offset + 1);
        } else if (jump.target.kind === 'heading' || jump.target.kind === 'paragraph') {
          // An empty heading has no leaf. A text position there would redirect
          // the correction to the following paragraph.
          const path = jump.target.path ?? [0];
          let heading = editor.state.doc;
          for (const index of path) heading = heading.child(index);
          let first: number[] | undefined;
          heading.descendants((node, relative) => {
            if (first) return false;
            if (node.isText) first = [...path, ...relative];
          });
          if (first) selectText(editor, first, 0);
          else selectNode(editor, path);
        } else if (jump.target.kind === 'new-title') {
          const title = sheet.current?.querySelector<HTMLInputElement>('.chapter-title');
          title?.focus();
          title?.select();
          setJump(undefined);
          return;
        } else if (jump.target.kind === 'resume') {
          // Keep the mounted editor's selection and stored formatting. Leave
          // room on both sides of the caret to continue writing after preview.
          view.focus();
          view.scrollSelectionIntoView();
          const native = window.getSelection();
          if (native?.rangeCount && native.isCollapsed && view.dom.contains(native.focusNode)) {
            const rect = native.getRangeAt(0).getBoundingClientRect();
            if (rect.height && (rect.top < innerHeight * 0.2 || rect.bottom > innerHeight * 0.8))
              window.scrollBy(0, rect.top - innerHeight / 2);
          }
          setJump(undefined);
          return;
        } else if (jump.target.kind === 'print') {
          editor.dispatch(editor.state.createTransaction().setSelection(jump.target.selection).setMeta('addToHistory', false));
        } else selectText(editor, jump.target.path, 0);
        view.focus();
        if (jump.target.kind === 'heading' || jump.target.kind === 'paragraph') {
          const native = window.getSelection();
          if (native?.anchorNode && view.dom.contains(native.anchorNode))
            native.anchorNode.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
          else view.scrollSelectionIntoView();
        } else view.scrollSelectionIntoView();
        if (jump.target.kind === 'image' && imageWarning.current) {
          // Let the browser finish its native image selection and the toolbar
          // replace Find image before moving keyboard focus to the warning.
          const warning = imageWarning.current;
          requestAnimationFrame(() => {
            const focused = document.activeElement;
            if (warning.isConnected && (focused === document.body || view.dom.contains(focused) || warning.contains(focused)))
              warning.focus({ preventScroll: true });
          });
        }
        setJump(undefined);
        return;
      }
      if ('footnote' in jump) {
        const found = jump.referenceIndex === undefined ? selectFootnoteDefinition(editor, jump.footnote)
          : selectBookFootnoteReference(editor, jump.footnote, jump.referenceIndex);
        if (found) {
          view.focus();
          view.scrollSelectionIntoView();
        }
        setJump(undefined);
        return;
      }
      const { doc } = editor.state;
      let target: number[] | undefined;
      doc.descendants((node, path) => {
        if (target) return false;
        if (node.type.name === 'html_anchor' && node.attrs.id === jump.bookmark) target = path;
      });
      if (target) {
        const position = nodeRangeAtPath(doc, target).to;
        editor.dispatch(editor.state.createTransaction().setSelection(selectionAtPosition(doc, position)));
        view.focus();
        const marker = view.dom.querySelector('#' + CSS.escape(jump.bookmark));
        if (marker) marker.scrollIntoView({ block: 'center', inline: 'nearest' });
        else view.scrollSelectionIntoView();
      }
      setJump(undefined);
    });
    return () => { cancelled = true; };
  }, [active.id, editor, jump, mode]);
  useLayoutEffect(() => {
    let selected = editors.current.get(active.id);
    if (!selected) {
      selected = createEditor({
        schema: writingKit.schema,
        plugins,
        content: active.body,
        state: pendingHistory.current.get(active.body),
      });
      pendingHistory.current.delete(active.body);
      editors.current.set(active.id, selected);
    }
    setMounted({ id: active.id, editor: selected });
    const snapshot = manuscriptWriter();
    const unsubscribe = selected.subscribe((state, transaction) => {
      if (transaction.docChanged) {
        const latest = current.current;
        const body = snapshot(state.doc);
        const { selection } = state;
        change({
          ...latest,
          sections: latest.sections.map((s) => {
            if (s.id !== active.id) return s;
            const edited = { ...s, body };
            if (usesBodyHeading(edited)) edited.title = state.doc.content[0].textContent.trim();
            return edited;
          }),
        }, selection.kind === 'text' ? { section: active.id, path: selection.endPath, offset: selection.to } : undefined);
      }
    });
    return () => {
      unsubscribe();
      if (!editors.current.has(active.id) || !current.current.sections.some(section => section.id === active.id)) {
        selected.destroy();
        editors.current.delete(active.id);
      }
    };
  }, [active.id, change, editorVersion, plugins, writingKit]);
  const titlePage = book.sections.find(section => section.titlePage);
  const artwork = useMemo(() => titlePage && book.coverImage ? matchingArtwork(titlePage.body, book.coverImage) : undefined,
    [titlePage?.body, book.coverImage]);
  const titleUpdate = useMemo(() => titlePageUpdate(book), [book]);
  const detailsUpdate = useMemo(() => titlePageUpdate(book, 'from-page'), [book]);
  const printedPage = detailsUpdate ?? titleUpdate;
  const optionalArtwork = useMemo(() => titlePage && book.coverImage && !artwork
    ? optionalKindleArtwork(titlePage.body) : undefined, [titlePage?.body, book.coverImage, artwork]);
  const [skippedArtwork, setSkippedArtwork] = useState<typeof optionalArtwork>();
  useEffect(() => { setSkippedArtwork(undefined); }, [optionalArtwork]);
  const kindleBody = useMemo(() => titlePage && artwork ? kindleTitleBody(titlePage.body, artwork)
    : optionalArtwork && skippedArtwork === optionalArtwork ? optionalArtwork.withoutImage : undefined,
    [titlePage, artwork, optionalArtwork, skippedArtwork]);
  const creditsOnly = kindleBody?.content?.length === 0;
  const kindleBook = useMemo(() => {
    if (!titlePage || !kindleBody) return;
    // Keep the original section ID and links when the cover was its only block.
    const body = creditsOnly ? { ...kindleBody, content: kindleTitleCredits(book) } : kindleBody;
    return { ...book, sections: book.sections.map(section =>
      section === titlePage ? { ...section, body } : section) };
  }, [book, titlePage, kindleBody, creditsOnly]);
  const replaceSections = (changes: Replacement[], restore?: Map<string, EditorState>, coverImage?: string, kind: 'images' | 'title' | 'search' | 'numbers' | 'title-links' = 'search',
    metadataUpdate?: Pick<Book, 'title' | 'author'>) => {
    const latest = current.current;
    const bySection = new Map(changes.map(({ before, after }) => restore ? [after, before] : [before, after]));
    const sections = latest.sections.map(s => bySection.get(s) ?? s);
    if (sections.filter((s, i) => s !== latest.sections[i]).length !== changes.length) return false;
    // Stage every transaction before detaching any live editor. A local Undo
    // reverses one body, while batch undo restores the exact pre-batch states,
    // including any redo branches and the author's prior selection.
    const originals = new Map<string, EditorState>();
    const staged = new Map<NodeJSON, EditorState>();
    for (const [prior, next] of bySection) {
      if (prior.body === next.body) continue;
      if (restore) {
        const original = restore.get(prior.id);
        if (!original) return false;
        staged.set(next.body, original);
      } else {
        const state = editors.current.get(prior.id)?.state ?? pendingHistory.current.get(prior.body)
          ?? EditorState.create({ schema, plugins, doc: schema.nodeFromJSON(prior.body) });
        const transaction = state.createTransaction().replaceDocument(state.schema.nodeFromJSON(next.body));
        originals.set(prior.id, state);
        staged.set(next.body, state.apply(transaction));
      }
    }
    for (const [prior, next] of bySection) {
      if (prior.body === next.body) continue;
      pendingHistory.current.delete(prior.body);
      pendingHistory.current.set(next.body, staged.get(next.body)!);
      // The mounted editor is destroyed by the layout effect after unmount.
      if (prior.id === active.id) {
        setMounted(undefined);
        refreshEditor(version => version + 1);
      } else editors.current.get(prior.id)?.destroy();
      editors.current.delete(prior.id);
    }
    const details = metadataUpdate && { before: { title: latest.title, author: latest.author }, after: metadataUpdate };
    const previous = lastEdit.current;
    // Undo restores the original position unless writing continued in another chapter.
    const place = restore
      ? (!previous || previous.section === replacements?.place?.section ? replacements?.place : undefined)
      : changes.find(item => item.before.id === previous?.section)?.place;
    setReplacements(restore || coverImage ? undefined : { changes, originals, kind, details,
      place: previous && originals.has(previous.section) ? previous : undefined });
    change({ ...latest, ...metadataUpdate, sections, coverImage: coverImage ?? latest.coverImage }, place);
    return true;
  };
  useLayoutEffect(() => {
    if (!writer.current?.connect(session.db)) return;
    setLibrary(null);
    // An open connection can point at a newly created, empty library.
    // Check clean tabs without writing or advancing their revisions.
    if (session.db) save(current.current, !dirty.current);
    else if (!dirty.current) {
      checking.current = null;
      setStatus('saved');
    }
  }, [session.db, save]);
  useSessionLifetime(() => {
    if (!session.draft.revision) save(current.current);
    const cache = editors.current;
    return () => {
      cache.forEach(editor => editor.destroy());
      cache.clear();
    };
  });
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty.current || checking.current || !session.db) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [session.db]);
  useEffect(() => {
    try {
      sessionStorage.setItem('book-section-' + book.id, active.id);
    } catch {
      /* Optional preference. */
    }
  }, [book.id, active.id]);
  // Resolve section navigation before a more precise jump restores the caret.
  // The saved section may be thousands of pixels below the first preview.
  // Wait for the manuscript portal to attach before consuming the initial jump.
  const scrollToSection = useRef<string | undefined>(ordered[0] !== active ? active.id : undefined);
  useLayoutEffect(() => {
    if (scrollToSection.current !== active.id || mode !== 'write' || !sheet.current?.isConnected) return;
    scrollToSection.current = undefined;
    if (!jump) sheet.current.scrollIntoView({ block: 'start' });
  });
  const go = (id: string, openWriter = mode !== 'pages', scrollToStart = true) => {
    if (outlineOpen) outlineToggle.current?.focus({ preventScroll: true });
    setOutlineOpen(false);
    select(id);
    scrollToSection.current = scrollToStart && openWriter && continuous && !showPages && ordered.length > 1 ? id : undefined;
    if (scrollToSection.current === active.id && mode === 'write') sheet.current?.scrollIntoView({ block: 'start' });
    if (openWriter) setMode('write');
  };
  const goToReviewTarget = (section: string, target: ReviewTarget) => {
    go(section, true);
    setJump({ section, target });
  };
  const goToText = (section: string, selection: Selection) => {
    go(section, true);
    setJump({ section, target: { kind: 'print', selection } });
  };
  const openOtherFootnote = (id: string, referenceIndex: number) => {
    const destinations = current.current.sections.filter(section => section.id !== active.id && chapterFootnotes(section).definitions.has(id));
    if (destinations.length !== 1) return false;
    const [section] = destinations;
    setNoteTrail({ id, from: active.id, to: section.id, index: referenceIndex });
    go(section.id, true);
    setJump({ section: section.id, footnote: id });
    return true;
  };
  const field = (key: 'title' | 'author' | 'additionalAuthors' | 'description' | 'language', value: string) =>
    change({ ...current.current, [key]: value });
  const showSectionTitle = (show: boolean) => {
    const latest = current.current;
    change({ ...latest, sections: latest.sections.map(section => {
      if (section.id !== active.id || section.titlePage || usesBodyHeading(section)) return section;
      const { omitTitle: _omit, ...rest } = section;
      if (show && !latest.originalEPUB) return rest;
      return { ...rest, omitTitle: !show };
    }) });
  };
  const changePaper = (printSize?: BookPrintSize, customPaper: CustomBookPaper | undefined = current.current.customPaper) =>
    change({ ...current.current, printSize, customPaper });
  const updateContents = (label: string, omit: boolean) => {
    const latest = current.current;
    change({ ...latest, sections: latest.sections.map(section => {
      if (section.id !== active.id) return section;
      const { contentsLabel: _label, omitFromContents: _omit, ...rest } = section;
      return { ...rest, ...(label && { contentsLabel: label }), ...(omit && { omitFromContents: true as const }) };
    }) });
  };
  const changeHeaders = (runningHeaders?: Book['runningHeaders']) => change({ ...current.current, runningHeaders });
  const changeNumbering = (pageNumbering?: BookPageNumbering) => change({ ...current.current, pageNumbering });
  const applyReferences = (source: Book, changes: Replacement[], kind: 'title-links' | 'numbers') => source === current.current &&
    replaceSections(changes, undefined, undefined, kind);
  const undoReferences = (replacements?.kind === 'numbers' || replacements?.kind === 'title-links') && canUndoBatch
    ? () => replaceSections(replacements.changes, replacements.originals) : undefined;
  const changePrintContents = (include: boolean) => change({ ...current.current, omitPrintContents: include ? undefined : true });
  const changePrintScope = (printScope: Book['printScope']) => change({ ...current.current, printScope });
  const footnoteLabels = useMemo(() => publicationFootnoteLabels(inReadingOrder(book), active), [book, active]);
  const [showContents, setShowContents] = useState(false);
  const imported = useMemo(() => showContents ? bookContents(book) : undefined, [book, showContents]);
  useLayoutEffect(() => {
    if (!showContents) return;
    const list = outline.current;
    const panel = list?.querySelector<HTMLElement>('.imported-contents');
    if (!list || !panel) return;
    // Reveal the links inside the outline without scrolling the manuscript.
    const bounds = list.getBoundingClientRect();
    const contents = panel.getBoundingClientRect();
    const overflow = contents.bottom - bounds.bottom;
    if (overflow > 0) list.scrollTop += Math.max(0, Math.min(overflow, contents.top - bounds.top));
  }, [showContents]);
  const goToEntry = (entry: EPUBContentsEntry) => {
    if (!imported || !entry.target) return;
    const section = ordered[imported.indexOf(entry)];
    go(section.id, true);
    if (entry.target === section.contentsBookmark) setJump({ section: section.id, boundary: 0 });
    else setJump({ section: section.id, bookmark: entry.target });
  };
  const contentsList = (entries: readonly EPUBContentsEntry[]) => (
    <ul>
      {entries.map((entry, index) => (
        <li key={index}>
          {entry.target ? (
            <button type="button" onClick={() => goToEntry(entry)}>{entry.label}</button>
          ) : <span>{entry.label}</span>}
          {!!entry.children.length && contentsList(entry.children)}
        </li>
      ))}
    </ul>
  );
  const peers = active.titlePage ? [active] : ordered.filter((s) => s.kind === active.kind && !s.titlePage);
  const numbered = active.kind === 'chapter' ? chapterNumber(active.title) : undefined;
  const following = numbered !== undefined ? chapterNumber(peers[peers.indexOf(active) + 1]?.title ?? '') : undefined;
  const jumpToBlock = (path: readonly number[]) => {
    go(active.id, true);
    setJump({ section: active.id, target: { kind: 'heading', path } });
  };
  const [moveStatus, setMoveStatus] = useState('');
  const move = (item: BookSection, destination: BookSection, after?: boolean) => {
    const latest = current.current;
    const sections = inReadingOrder(latest);
    const from = sections.findIndex(section => section.id === item.id);
    const to = sections.findIndex(section => section.id === destination.id);
    if (from < 0 || to < 0 || from === to || sections[from].kind !== sections[to].kind
      || sections[from].titlePage || sections[to].titlePage) return;
    const target = after === undefined ? to : to + Number(after) - Number(from < to);
    if (target === from) return;
    const [moved] = sections.splice(from, 1);
    sections.splice(target, 0, moved);
    change({ ...latest, sections });
    const group = sections.filter(section => section.kind === moved.kind && !section.titlePage);
    setMoveStatus('Moved “' + (moved.title || 'Untitled section') + '” to position ' + (group.indexOf(moved) + 1) + ' of ' + group.length + '.');
  };
  const dragProps = useSectionDrag(move);
  const [split, setSplit] = useState<{ source: BookSection; first: BookSection; next: BookSection; place?: WritingPlace; chapterLinks?: Book['chapterLinks'] }>();
  const [merge, setMerge] = useState<ReturnType<typeof mergeChapters>['recovery'] & { place?: WritingPlace }>();
  const mergeDialog = useRef<HTMLDialogElement>(null);
  const mergeLabel = useId();
  const previousChapter = active.kind === 'chapter' ? peers[peers.indexOf(active) - 1] : undefined;
  const combine = (keepTitle: boolean) => {
    const latest = current.current;
    try {
      const { result, boundary, recovery, movePlace } = mergeChapters(latest, active.id, keepTitle);
      editors.current.get(recovery.first.id)?.destroy();
      editors.current.delete(recovery.first.id);
      setSplit(undefined);
      setMerge({ ...recovery, place: lastEdit.current });
      change(result, movePlace(lastEdit.current));
      go(recovery.first.id, true);
      setJump({ section: recovery.first.id, boundary });
    } catch (error) {
      setNotice(errorText(error));
    }
  };
  const undoMerge = () => {
    const latest = current.current;
    if (!merge || !latest.sections.includes(merge.merged)) return;
    const sections = inReadingOrder(latest);
    sections.splice(sections.indexOf(merge.merged), 1, merge.first, merge.second);
    editors.current.delete(merge.first.id);
    setMerge(undefined);
    change({ ...latest, sections, chapterLinks: merge.chapterLinks, ...(merge.contents && { contents: merge.contents }) },
      lastEdit.current?.section === merge.merged.id ? merge.place : undefined);
    go(merge.second.id, true);
    setReviewTarget(merge.second.id);
  };
  const canRestoreSplit = split && book.sections.includes(split.first) && book.sections.includes(split.next);
  const splitHere = (mode: 'cursor' | 'title') => {
    if (!editor) return;
    const latest = current.current;
    const sections = inReadingOrder(latest);
    const index = sections.findIndex(item => item.id === active.id);
    if (index < 0) return;
    const source = sections[index];
    try {
      const titles = new Set(sections.map(item => item.title));
      let number = peers.indexOf(active) + 2;
      while (titles.has('Chapter ' + number)) number++;
      const cut = splitChapter({ ...source, body: manuscriptBody(editor.state.doc) }, editor.state, 'Chapter ' + number, mode);
      const { movePlace } = cut;
      const others = sections.filter(item => item !== source);
      if (deleted.current) others.push(deleted.current.section);
      const [first, next] = separateSplitFootnotes(cut.first, cut.next, others);
      // A bookmarked subheading can become a chapter opening. Track its
      // initial title so matching contents labels follow later renames.
      if (latest.contents && next.titleFromHeading && next.title.length <= 512 && openingBookmarks(next).length) {
        next.importedTitle = next.title;
      }
      sections.splice(index, 1, first, next);
      // The cached editor contains both halves. Its history must never put
      // the moved text back into the first chapter after the split.
      editors.current.delete(source.id);
      setSplit({ source, first, next, place: lastEdit.current, chapterLinks: latest.chapterLinks });
      setMerge(undefined);
      change({ ...latest, sections, chapterLinks: [...(latest.chapterLinks ?? []), [first.id, next.id]] }, movePlace(lastEdit.current));
      go(next.id, true);
      setReviewTarget(next.id);
    } catch (error) {
      setNotice(errorText(error));
    }
  };
  const undoSplit = () => {
    if (!split || !canRestoreSplit) return;
    const latest = current.current;
    if (!latest.sections.includes(split.first) || !latest.sections.includes(split.next)) return;
    const sections = latest.sections.filter(item => item !== split.next)
      .map(item => item === split.first ? split.source : item);
    editors.current.get(split.first.id)?.destroy();
    editors.current.delete(split.first.id);
    setSplit(undefined);
    change({ ...latest, sections, chapterLinks: split.chapterLinks },
      lastEdit.current?.section === split.first.id || lastEdit.current?.section === split.next.id ? split.place : undefined);
    go(split.source.id, true);
    setReviewTarget(split.source.id);
  };
  const append = (items: BookSection[], useStarter = false, report?: BookImportReport) => {
    const latest = current.current;
    const replace = useStarter && hasEmptyStarter(latest);
    const existing = replace ? [] : latest.sections;
    const incoming = report ? importedFootnotes(items, deleted.current ? [...existing, deleted.current.section] : existing) : items;
    change(recordImport({ ...latest, sections: [...existing, ...incoming] }, report));
    go(items[0].id);
  };
  const copyright = ordered.find(item => item.kind === 'front' && !item.titlePage && item.title.trim().toLowerCase() === 'copyright');
  const openCopyright = () => {
    const latest = current.current;
    const page = copyright ?? copyrightPage(latest);
    if (!page) return;
    if (!copyright) change({ ...latest, sections: [page, ...latest.sections] });
    go(page.id, true);
    setReviewTarget(page.id);
  };
  const add = (kind: BookSection['kind'], event: React.MouseEvent<HTMLButtonElement>) => {
    const item = section(kind, kind === 'front' ? 'Preface' : kind === 'back' ? 'Appendix'
      : 'Chapter ' + (ordered.filter(s => s.kind === kind).length + 1));
    append([item]);
    if (event.detail === 0 && mode !== 'pages') setJump({ section: item.id, target: { kind: 'new-title' } });
  };
  const remove = () => {
    const latest = current.current;
    const sections = inReadingOrder(latest);
    const index = sections.findIndex(item => item.id === active.id);
    if (index < 0) return;
    const previous = deleted.current;
    const warning = previous
      ? 'This replaces the recovery copy of “' + (previous.section.title || 'Untitled section') + '”.'
      : 'You can restore it from Section settings until you delete another section.';
    const contents = missingContentsLinks(latest, active.id).length ? 'This will break links in the table of contents. ' : '';
    const links = hasIncomingLinks(latest, active.id)
      ? 'Other sections link here. Deleting this section will break those links. ' : '';
    const notes = breaksFootnote(sections, sections[index]) ? 'Another section refers to a footnote here. Deleting this section will break that reference. ' : '';
    if (!window.confirm('Delete “' + (sections[index].title || 'Untitled section') + '” from this manuscript? ' + links + contents + notes + warning)) return;
    const [section] = sections.splice(index, 1);
    deleted.current = {
      section, index, following: sections[index]?.id,
      lastEdit: lastEdit.current?.section === section.id ? lastEdit.current : undefined,
    };
    change({ ...latest, sections });
    go(sections[0].id);
  };
  const recoverSection = () => {
    const entry = deleted.current;
    if (!entry) return;
    try {
      const restored = restoreSection(current.current, entry);
      deleted.current = undefined;
      // Revalidation rebuilds the bodies. Keep a newer writing position if one exists.
      change(restored, lastEdit.current ?? entry.lastEdit);
      go(entry.section.id, true);
      setReviewTarget(entry.section.id);
    } catch (error) {
      setNotice('Could not restore the section. ' + errorText(error));
    }
  };
  const closeLibrary = () => {
    libraryRead.current = null;
    setLibrary(null);
    libraryTrigger.current?.focus();
  };
  const openVersion = (copy: Book, versionNotice: string) => {
    libraryRead.current = null;
    setLibrary(null);
    open({ db: session.db, draft: fresh(copy), versionNotice }, true);
  };
  const openFromLibrary = async (entry: DraftListing) => {
    const { id, title } = entry;
    setRecoverySource(undefined);
    if (id === current.current.id) {
      closeLibrary();
      return;
    }
    if (activateOpenManuscript(id)) {
      closeLibrary();
      return;
    }
    if (!session.db) return;
    const request = Symbol();
    libraryRead.current = request;
    const stillOpening = () => libraryRead.current === request && libraryTrigger.current?.isConnected;
    try {
      const draft = await readDraft(session.db, id);
      if (!stillOpening()) return;
      if (!draft) throw Error('This manuscript is no longer in the Library.');
      setLibrary(null);
      open({ db: session.db, draft }, true);
    } catch (error) {
      if (stillOpening() && error instanceof UnreadableDraft) setRecoverySource(entry);
      if (stillOpening()) setNotice('Could not open “' + (title || 'Untitled manuscript') + '”. ' + errorText(error));
    } finally {
      if (libraryRead.current === request) libraryRead.current = null;
    }
  };
  const saveProject = () => {
    try {
      downloadProject(current.current);
    } catch (e) {
      setNotice('Could not create the project file. ' + errorText(e));
    }
  };
  const saveLocalCopy = () => {
    if (status !== 'conflict' && status !== 'missing') return;
    const original = current.current;
    pendingCopy.current = true;
    writer.current = new DraftWriter(session.db, 0, { copyKind: 'recovery', recoverySourceId: original.id, importedFrom: writer.current?.origin.importedFrom });
    change({ ...original, id: crypto.randomUUID(), publicationId: original.publicationId ?? original.id });
  };
  const offerDownload = (result: Pick<NonNullable<typeof prepared>, 'blob' | 'warnings' | 'contentsWarning' | 'locations' | 'targets'>,
    name: string, trigger: HTMLButtonElement) => {
    if (result.warnings.length) setPrepared({ ...result, name, trigger, announce: document.activeElement !== trigger });
    else {
      downloadFile(result.blob, name);
      setNotice(name + ' is ready in your downloads.');
    }
  };
  const exportBook = async (kind: 'epub' | 'docx' | 'md' | 'original-layout' | 'kindle' | 'kindle-files', trigger: HTMLButtonElement) => {
    if (busy) return;
    const snapshot = current.current;
    const scan = new AbortController();
    exportScan.current = scan;
    setBusy(true);
    setProblem(undefined);
    setNotice('');
    setPrepared(null);
    try {
      if (kind === 'kindle' || kind === 'kindle-files') {
        const issue = kindleLanguageIssue(snapshot.language);
        if (issue) throw new PublicationFieldError('language', issue);
      }
      let manuscript = snapshot;
      if (kind === 'kindle' || (kind === 'kindle-files' && kindleBody)) {
        if (!kindleBook || snapshot !== book)
          throw Error('The cover or title page changed. Check the artwork and export again.');
        manuscript = kindleBook;
      }
      const result = kind === 'original-layout'
        ? await import('./original-layout-epub').then(async ({ exportOriginalLayoutEPUB }) => ({
          blob: new Blob([await exportOriginalLayoutEPUB(snapshot)], { type: 'application/epub+zip' }), warnings: [] as string[],
        }))
        : kind === 'md' ? await import('./markdown-publication').then(module => module.exportMarkdownBook(snapshot))
        : await publication(manuscript, kind === 'kindle' || kind === 'kindle-files' ? 'epub' : kind, snapshot);
      if (!scan.signal.aborted) {
        const includeCover = kind !== 'md' && !(kind === 'docx' && manuscript.printScope === 'interior');
        await reviewExportArtwork(result, manuscript, snapshot, includeCover, scan.signal);
      }
      if (kind === 'kindle-files' && !scan.signal.aborted) {
        if (!snapshot.coverImage) throw Error('Choose a book cover before downloading Kindle files.');
        const { kindleFiles } = await import('./kindle-files');
        const bundle = await kindleFiles(result.blob, snapshot.coverImage);
        result.blob = bundle.blob;
        if (bundle.warning) result.warnings.push(bundle.warning);
      }
      if (scan.signal.aborted || current.current !== snapshot)
        throw Error('The manuscript changed during export. Export the current draft again.');
      const name = filename(snapshot) + (kind === 'original-layout' ? ' - original layout.epub'
        : kind === 'md' && result.blob.type === 'application/zip' ? ' - Markdown.zip'
        : kind === 'kindle-files' ? ' - Kindle files.zip'
        : kind === 'kindle' ? ' - Kindle.epub' : '.' + kind);
      offerDownload(result, name, trigger);
    } catch (e) {
      if (current.current !== snapshot) {
        setNotice('The manuscript changed during export. Export the current draft again.');
      } else if (e instanceof ContentsLabelError && editLabels.current &&
        (document.activeElement === trigger || (trigger.isConnected && document.activeElement === document.body))) {
        editLabels.current(e);
      } else if (e instanceof PublicationSectionError) {
        setNotice(e);
        if (e instanceof PublicationImageError &&
          (document.activeElement === trigger || (trigger.isConnected && document.activeElement === document.body))) {
          goToReviewTarget(e.sectionId, e.target);
        }
      } else if (e instanceof PublicationTextError || e instanceof PublicationFootnoteError) {
        setNotice(e instanceof PublicationFootnoteError ? e : e.message);
        if (document.activeElement === trigger || (trigger.isConnected && document.activeElement === document.body)) {
          go(e.section.id, true);
          setJump({ section: e.section.id, target: e.target });
        }
      } else if (e instanceof PublicationFieldError &&
        (document.activeElement === trigger || (trigger.isConnected && document.activeElement === document.body))) {
        if (e.sectionId) go(e.sectionId, true);
        focusProblem.current = true;
        setProblem(e);
      } else {
        setNotice(errorText(e));
      }
    } finally {
      exportScan.current = null;
      setBusy(false);
    }
  };
  const listing = async () => {
    if (library) {
      closeLibrary();
      return;
    }
    setRecoverySource(undefined);
    libraryTrigger.current?.focus({ preventScroll: true });
    try {
      setLibrary(session.db ? await listDrafts(session.db) : []);
    } catch (e) {
      setNotice(errorText(e));
    }
  };
  const navigateSections = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const list = outline.current;
    if (!list) return;
    const entries = Array.from(list.querySelectorAll<HTMLButtonElement>('.section-link:not(.title-page)'));
    const index = entries.indexOf(event.currentTarget);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1
      : index + (event.key === 'ArrowDown' ? 1 : -1);
    entries[next]?.focus();
  };
  const buttons = (kind: BookSection['kind']) =>
    ordered
      .filter((s) => s.kind === kind)
      .map((s, i) => (
        <Fragment key={s.id}>
          <button
            className="section-link"
            {...dragProps(s)}
            onKeyDown={navigateSections}
            aria-current={outlineId === s.id ? 'page' : undefined}
            onClick={event => {
              go(s.id);
              // Keyboard activation enters the writer. Pointer navigation keeps
              // the outline usable without opening a phone's on-screen keyboard.
              if (event.detail === 0 && mode !== 'pages') setJump({ section: s.id, target: { kind: 'resume' } });
            }}
          >
            {(kind !== 'chapter' || chapterNumber(s.title) === undefined) &&
              <span aria-hidden="true">{kind === 'chapter' ? String(i + 1).padStart(2, '0') : '§'}</span>}
            <bdi lang={s.title ? s.language : undefined} dir={s.direction}>{s.title || 'Untitled section'}</bdi>
          </button>
          {mode === 'write' && active.id === s.id && editor && (
            <>
              {numbered !== undefined && following !== undefined && following > numbered + 1 &&
                <ChapterGaps start={numbered} end={following} editor={editor} language={s.language || book.language}
                  jump={jumpToBlock} split={() => splitHere('title')} />}
              <SectionHeadings editor={editor} language={s.language || book.language} jump={jumpToBlock} />
            </>
          )}
        </Fragment>
      ));
  return (
    <div className="studio-app">
      <header className="app-head">
        <StudioTrail />
        <StudioSwitch to="pdf" />
        <div className="file-bar">
          <span ref={saveState} tabIndex={-1} role="status" className="save-state" data-error={!!saveProblem}>
            {status === 'saved' ? (session.db ? 'Saved locally' : 'Autosave paused') : status === 'checking' ? 'Checking local draft…' : status === 'missing' ? 'Local draft missing' : status === 'saving' ? 'Saving…' : status === 'conflict' ? 'Draft conflict' : 'Local save failed'}
          </span>
          <StudioGuide details={showBookDetails}
            library={() => library ? libraryClose.current?.focus() : void listing()}
            layout={() => { setMode('pages'); layoutButton.current?.focus(); }}
            publish={() => { revealSettings(); checkButton.current?.focus(); }} />
          <button ref={libraryTrigger} data-manuscript-library aria-expanded={!!library} aria-controls={library ? libraryId : undefined}
            onClick={listing}>Library</button>
          <button data-save-project onClick={saveProject} aria-keyshortcuts="Control+S Meta+S"
            title="Download the current .fbook project (Ctrl+S or Command+S)">Save project file</button>
          {book.originalEPUB && <button onClick={() => downloadOriginalEPUB(book.originalEPUB!)}>Download original EPUB</button>}
          {status === 'failed' && session.db && <button data-save-recovery onClick={() => {
            saveState.current?.focus();
            save(current.current);
          }}>Retry local save</button>}
          {status === 'conflict' && session.db && <CompareDrafts db={session.db} book={book} />}
          {(status === 'conflict' || status === 'missing') && <button data-save-recovery onClick={() => {
            saveState.current?.focus();
            saveLocalCopy();
          }}>Save as local copy</button>}
          {close && <button disabled={!session.db || status !== 'saved'}
            onClick={event => close(event.currentTarget, () => !dirty.current)}>Close tab</button>}
        </div>
      </header>
      {importFeedback}
      {close && saveProblem && <VerifyProjectBackup book={book} hasDeleted={!!deletedSection}
        close={trigger => close(trigger, () => current.current === book && !deleted.current)} />}
      {session.db && saveIssue && <div className="notice" role="alert">
        {saveIssue}{' '}
        <button onClick={() => setSaveIssue('')} aria-label="Dismiss save message">×</button>
      </div>}
      {notice && (
        <div className="notice" role="status" {...(notice instanceof PublicationImageError && {
          ref: imageWarning, tabIndex: -1, className: 'notice picture-warning',
        })}>
          <span>{typeof notice === 'string' ? notice : notice.message}
            {notice instanceof PublicationImageError && ' Remove this character or choose Edit selected image to revise the field.'}
          </span>{' '}
          {notice instanceof PublicationImageError ? (
            <PictureRepair issue={notice} editor={mode === 'write' && active.id === notice.sectionId ? editor : undefined}
              find={() => goToReviewTarget(notice.sectionId, notice.target)}
              finish={message => {
                composer.current?.view?.focus();
                setNotice(message);
              }} />
          ) : notice instanceof PublicationFootnoteError ? (
            <button className="notice-section" onClick={() => goToReviewTarget(notice.section.id, notice.target)}>Go to marker</button>
          ) : notice instanceof PublicationSectionError && book.sections.some(section => section.id === notice.sectionId) &&
            <button className="notice-section" onClick={() => {
              go(notice.sectionId, true);
              setJump({ section: notice.sectionId, boundary: 0 });
              setNotice('');
            }}>View section</button>}
          <button onClick={() => setNotice('')} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}
      {library && (
        <section id={libraryId} className="library" aria-label="Manuscript library" onKeyDown={event => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          event.preventDefault();
          closeLibrary();
        }}>
          <div className="row">
            <h2>Your manuscripts</h2>
            <button ref={libraryClose} onClick={closeLibrary}>Close</button>
          </div>
          {session.db && recoverySource && <Versions key={'recover-' + recoverySource.id} recovery={recoverySource} open={openVersion} />}
          {session.db && status === 'saved' && writer.current.origin.recoverySourceId &&
            <CompareDrafts db={session.db} book={book} combine={{
              sourceId: writer.current.origin.recoverySourceId,
              open: copy => {
                libraryRead.current = null;
                setLibrary(null);
                open({ db: session.db, draft: { ...fresh(copy), copyKind: 'combined' },
                  versionNotice: 'Opened a combined copy. The original and recovery copy remain in Library.' }, true);
              },
            }} />}
          {library.map((d, index) => (
            <div className="library-item" key={d.id}>
              <button className="library-entry" id={libraryId + '-entry-' + index} onClick={() => void openFromLibrary(d)}>
                <DraftLabel entry={d} />
              </button>
              {session.db && d.id !== book.id && <CompareDrafts db={session.db} book={book}
                edition={{ entry: d, currentName: writer.current?.origin.importedFrom, descriptionId: libraryId + '-entry-' + index }} />}
            </div>
          ))}
          <button className="primary" onClick={() => {
            libraryRead.current = null;
            setLibrary(null);
            open({ db: session.db, draft: fresh() }, true);
          }}>
            New manuscript
          </button>
          {session.db && <Versions key={book.id} book={book} writer={writer.current} open={openVersion} />}
          <OfflineAccess />
        </section>
      )}
      <main className="workbench" data-left-collapsed={leftCollapsed} data-right-collapsed={rightCollapsed}>
        <div className="mobile-panel-controls">
          <button type="button" aria-controls={'binder-' + book.id} aria-expanded={!leftCollapsed}
            onClick={() => setLeftCollapsed(!leftCollapsed)}>
            Files &amp; outline <span aria-hidden="true">{leftCollapsed ? '▸' : '▾'}</span>
          </button>
          <button type="button" onClick={() => {
            revealSettings();
            settingsToggle.current?.focus({ preventScroll: true });
            settingsToggle.current?.scrollIntoView({ block: 'start' });
          }}>Book settings <span aria-hidden="true">↓</span></button>
        </div>
        <section aria-label="Manuscript outline" className="binder" id={'binder-' + book.id}>
          <div className="binder-inner">
            <ManuscriptDrop chooseFiles={chooseFiles} dropFiles={dropFiles} />
            {!!book.importReports?.length && <details className="import-notes"><summary>Import notes</summary>
              <ul>{book.importReports.map(({ filename, notes }, index) => <li key={filename + ':' + index}>
                <details>
                  <summary><bdi>{filename}</bdi></summary>
                  <ul>{notes.map((note, position) => <li key={position}>{note}</li>)}</ul>
                </details>
              </li>)}</ul>
            </details>}
            <h1 dir="auto" title={book.title}>{book.title || 'Untitled manuscript'}</h1>
            <p className="byline" dir="auto" title={byline}>{byline || 'Author manuscript'}</p>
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
              aria-keyshortcuts="Alt+Shift+O"
              onBlur={event => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) outlineOrigin.current = undefined;
              }}
              onKeyDown={event => {
                if (event.key !== 'Escape' || event.defaultPrevented || !outlineOrigin.current) return;
                event.preventDefault();
                const origin = outlineOrigin.current;
                outlineOrigin.current = undefined;
                setOutlineOpen(false);
                if (origin === 'title') sheet.current?.querySelector<HTMLInputElement>('.chapter-title')?.focus();
                else setJump({ section: active.id, target: { kind: 'resume' } });
              }}
              data-open={outlineOpen}
            >
              <div className="binder-label">
                <h2>Front matter</h2>
                <button aria-label="Add front matter" onClick={event => add('front', event)}>Add</button>
              </div>
              {!book.sections.some(s => s.titlePage) && <button
                className="section-link title-page"
                onClick={showBookDetails}
              >
                <span aria-hidden="true">▤</span>Title page
              </button>}
              {buttons('front')}
              <div className="binder-label">
                <h2>Chapters</h2>
              </div>
              {buttons('chapter')}
              <div className="binder-label">
                <h2>Back matter</h2>
                <button aria-label="Add back matter" onClick={event => add('back', event)}>Add</button>
              </div>
              {buttons('back')}
              {book.contents && (
                <details className="imported-contents" onToggle={event => setShowContents(event.currentTarget.open)}>
                  <summary>Imported contents</summary>
                  {imported ? contentsList(imported.entries) : showContents && <p>No linked headings remain.</p>}
                </details>
              )}
            </nav>
            <button className="add-chapter" aria-label="Add chapter" onClick={event => add('chapter', event)}>
              ＋ Add chapter
            </button>
            <WordChapterImport initialReview={session.wordReview} insert={append} emptyStarter={hasEmptyStarter(book)} />
          </div>
        </section>
        <ColumnDivider side="left" collapsed={leftCollapsed} onToggle={() => setLeftCollapsed(!leftCollapsed)} controls={'binder-' + book.id} />
        <section aria-label="Manuscript" className="writing" ref={writingPanel} tabIndex={-1} onKeyDown={event => {
          if (mode !== 'write' || event.defaultPrevented || event.nativeEvent.isComposing) return;
          const target = event.target;
          if (!(target instanceof HTMLElement) || target.closest('dialog')) return;
          if (event.key.toLowerCase() === 'o' && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
            const fromTitle = target.matches('.chapter-title');
            if (!fromTitle && target !== composer.current?.view?.dom) return;
            const selected = outline.current?.querySelector<HTMLButtonElement>('[aria-current="page"]');
            if (!selected) return;
            event.preventDefault();
            outlineOrigin.current = fromTitle ? 'title' : 'body';
            if (leftCollapsed) flushSync(() => setLeftCollapsed(false));
            if (selected.getClientRects().length) selected.focus();
            else {
              focusOutline.current = true;
              setOutlineOpen(true);
            }
          } else if (event.key.toLowerCase() === 'f' && event.ctrlKey !== event.metaKey && !event.altKey && !event.shiftKey) {
            const body = composer.current?.view?.dom;
            let text = '';
            if (target instanceof HTMLInputElement && target.matches('.chapter-title')) {
              searchOrigin.current = 'title';
              text = target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0);
            } else if (body?.contains(target)) {
              searchOrigin.current = 'body';
              const selection = window.getSelection();
              if (selection && body.contains(selection.anchorNode) && body.contains(selection.focusNode)) text = selection.toString();
            } else if (!target.closest('.book-search')) return;
            event.preventDefault();
            setSearchRequest({ text: text.trim() && text.length <= 512 && !/[\r\n]/.test(text) ? text : undefined });
          } else if (event.key === 'Escape' && searchRequest) {
            event.preventDefault();
            closeSearch();
          }
        }}>
          <div className="mode-bar" role="group" aria-label="Manuscript view">
            <div>
              <button aria-pressed={mode === 'write'} onClick={() => {
                if (mode !== 'write' && editor && writingEditors.current.has(editor))
                  setJump({ section: active.id, target: { kind: 'resume' } });
                setMode('write');
              }}>
                Write
              </button>
              <button ref={layoutButton} aria-pressed={mode === 'pages'} onClick={() => setMode('pages')}>
                Page layout
              </button>
              <button aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>
                Book preview
              </button>
              <button aria-pressed={mode === 'epub'} onClick={() => setMode('epub')}>EPUB preview</button>
            </div>
            {mode === 'write' && <div>
              {!showPages && ordered.length > 1 && <button aria-pressed={continuous} onClick={() => setContinuous(value => !value)}>
                Continuous scroll
              </button>}
              {lastEdit.current && <button title="Return to the last text edit saved with this draft" onClick={() => {
                const place = lastEdit.current;
                if (place) goToText(place.section, Selection.cursor(place.path, place.offset));
              }}>Last edit</button>}
              <button ref={findButton} aria-expanded={!!searchRequest} aria-keyshortcuts="Control+f Meta+f"
                title="Find in book (Ctrl+F or Command+F while writing)" onClick={() => {
                  searchOrigin.current = 'button';
                  setSearchRequest(searchRequest ? undefined : {});
                }}>Find in book</button>
              <button aria-pressed={showPages} onClick={() => setShowPages(open => !open)}>Show pages</button>
            </div>}
          </div>
          {repairable && <div className="notice opening-repair">
            <strong>Cover and Contents are numbered as chapters.</strong>
            <p>Move them before chapter 1 and use the book’s own contents list. Your current manuscript stays open with its edits.</p>
            <button type="button" onClick={() => openVersion(repairOpening(book),
              'Opened a corrected copy. Check the title and author in Book details. Your previous draft is still open.')}>
              Fix opening pages in a copy
            </button>
          </div>}
          {mode === 'write' && searchRequest && <BookSearch place={lastEdit.current} request={searchRequest} book={book} pending={!!jump && 'query' in jump} close={closeSearch} apply={replaceSections}
            undo={replacements?.kind === 'search' && canUndoBatch ? () => replaceSections(replacements.changes, replacements.originals) : undefined}
            open={hit => {
            if (searchOrigin.current !== 'button') searchOrigin.current = hit.title ? 'title' : 'body';
            go(hit.section, true);
            setJump(hit);
          }} />}
          {mode === 'preview' && (
            <p className="preview-note">Text flows to fit the window. Open Page layout to see the printed pages.</p>
          )}
          {mode === 'preview' && (!previewURL || readyPreview !== previewURL) &&
            <div className="studio-loading" role="status"><progress aria-label="Preparing book preview" />
              {previewURL ? 'Loading text and illustrations…' : 'Building book preview…'}
            </div>}
          {mode === 'preview' && previewURL && equations.length > 0 && (
            <div className="preview-note">
              <p role="status">{equations.length === 1 ? '1 equation appears' : equations.length + ' equations appear'} as LaTeX source in this preview.</p>
              <details className="typed-references">
                <summary>Review equations</summary>
                <ul>{equations.map(item => <li key={item.section + ':' + item.ordinal}>
                  <button onClick={() => {
                    go(item.section, true);
                    if (item.path) setJump({ section: item.section, target: { kind: 'equation', path: item.path } });
                  }}>{item.title} · Equation {item.ordinal} · <bdi>{item.latex.slice(0, 60)}</bdi></button>
                  <span>{item.limited ? 'Chapter preview limit reached (128 equations or 128,000 source characters).' : 'Check the LaTeX for errors or unsupported commands.'}</span>
                </li>)}</ul>
              </details>
            </div>
          )}
          {mode === 'write' ? (
            <div className="writing-layout" data-pages={showPages}>
              {stream(ordered.slice(0, ordered.indexOf(active)))}
              <article className="sheet" data-fountain-fit-tables="" ref={sheet} tabIndex={-1} onFocusCapture={event => {
                if (editor && composer.current?.view?.dom.contains(event.target)) writingEditors.current.add(editor);
              }} aria-label={active.title} lang={active.language || book.language || undefined} dir={active.direction}>
                <div className="section-kind" lang="en" dir="ltr">
                  {active.titlePage ? 'Title page' : active.kind === 'chapter' ? 'Chapter ' + (numbered ?? peers.indexOf(active) + 1) : active.kind === 'back' ? 'Back matter' : 'Front matter'}
                  {!active.titlePage && !usesBodyHeading(active) && <label className="section-heading-switch">
                    <input type="checkbox" checked={!active.omitTitle}
                      onChange={event => showSectionTitle(event.target.checked)} />
                    Show title as heading
                  </label>}
                  <ManuscriptCount editor={editor} key={active.id} book={book} active={active} openSection={section => {
                    go(section, true);
                    setJump({ section, boundary: 0 });
                  }} />
                </div>
                {fieldMessage('section')}
                {!usesBodyHeading(active) && (
                  <input
                    className="chapter-title" data-label-only={active.omitTitle || active.titlePage || undefined} spellCheck={spellcheck}
                    aria-label="Section title" dir={active.direction ?? "auto"}
                    aria-description={active.omitTitle || active.titlePage ? 'Outline label. No extra heading appears above the section text.' : undefined}
                    {...invalidField('section')}
                    value={active.title}
                    maxLength={512}
                    onChange={(e) =>
                      change({
                        ...current.current,
                        sections: current.current.sections.map((s) =>
                          s.id === active.id ? { ...s, title: e.target.value } : s
                        ),
                      })
                    }
                  />
                )}
                {!usesBodyHeading(active) && (active.omitTitle || active.titlePage) &&
                  <p className="section-label-note">Outline label · No extra heading above the text</p>}
                {editor && <BookWritingSurface key={active.id} spellcheck={spellcheck} book={book} deleted={deleted.current?.section} activeId={active.id} editor={editor} composer={composer} chapterNotes={{
                  labels: footnoteLabels,
                  open: openOtherFootnote,
                  isShared: id => book.sections.some(section => {
                    if (section.id === active.id) return false;
                    const { references, definitions } = chapterFootnotes(section);
                    return references.has(id) || definitions.has(id);
                  }),
                  returnTo: noteTrail?.to === active.id && book.sections.some(section => section.id === noteTrail.from)
                    ? { id: noteTrail.id, open: () => {
                      go(noteTrail.from, true);
                      setJump({ section: noteTrail.from, footnote: noteTrail.id, referenceIndex: noteTrail.index });
                      setNoteTrail(undefined);
                    } }
                    : undefined,
                }} />}
              </article>
              {stream(ordered.slice(ordered.indexOf(active) + 1))}
              {showPages && <aside className="writing-pages" aria-label="Live page preview">
                <Suspense fallback={<p className="preview-note" role="status">Opening page layout…</p>}>
                  <BookPageLayout live editText={goToText} editTarget={goToReviewTarget} repairContents={() => editLabels.current?.()} book={book} activeSection={active.id} changePaper={changePaper} changeNumbering={changeNumbering} changeHeaders={changeHeaders}
                    changePrintScope={changePrintScope} changePrintContents={changePrintContents} />
                </Suspense>
              </aside>}
            </div>
          ) : mode === 'pages' ? (
            <Suspense fallback={<p className="preview-note" role="status">Opening page layout…</p>}>
              <BookPageLayout applyReferences={applyReferences} undoReferences={undoReferences} undoTitleLinks={replacements?.kind === 'title-links'} editText={goToText} editTarget={goToReviewTarget} repairContents={() => editLabels.current?.()} book={book} activeSection={active.id} changePaper={changePaper} changeNumbering={changeNumbering} changeHeaders={changeHeaders}
                changePrintScope={changePrintScope} changePrintContents={changePrintContents} />
            </Suspense>
          ) : mode === 'epub' ? (
            <Suspense fallback={<p className="preview-note" role="status">Opening EPUB preview…</p>}>
              <OriginalEPUBPreview fixPicture={issue => {
                setNotice(issue);
                goToReviewTarget(issue.sectionId, issue.target);
              }} onSection={setPreviewSection} activeId={active.id} edit={id => go(id, true)} book={book} kindle={kindleBook} busy={busy} clearReview={clearPreviewReview}
                coverSettings={showCoverSettings} download={(result, name, trigger) => {
                if (busy || current.current !== book) return;
                setPrepared(null);
                offerDownload(result, name, trigger);
              }} />
            </Suspense>
          ) : (
            <iframe
              className="preview"
              title="Manuscript reading preview"
              sandbox="allow-same-origin allow-modals"
              onLoad={event => {
                markMissingPreviewLinks(event.currentTarget.contentDocument);
                setReadyPreview(event.currentTarget.contentDocument?.URL);
              }}
              src={previewURL}
            />
          )}
        </section>
        <div className="mobile-panel-controls">
          <button type="button" ref={settingsToggle} aria-controls={'details-' + book.id} aria-expanded={!rightCollapsed}
            onClick={() => setRightCollapsed(!rightCollapsed)}>
            {rightCollapsed ? 'Show settings' : 'Hide settings'} <span aria-hidden="true">{rightCollapsed ? '▸' : '▾'}</span>
          </button>
          <button type="button" onClick={() => {
            writingPanel.current?.focus({ preventScroll: true });
            writingPanel.current?.scrollIntoView({ block: 'start' });
          }}>Manuscript <span aria-hidden="true">↑</span></button>
        </div>
        <ColumnDivider side="right" collapsed={rightCollapsed} onToggle={() => setRightCollapsed(!rightCollapsed)} controls={'details-' + book.id} />
        <section aria-label="Book details and publishing" className="inspector" id={'details-' + book.id}>
          <details ref={metadata} open>
            <summary>Book details</summary>
            <p className="settings-help">These details describe the whole book. The title and author identify it in ebook libraries. Edit chapter titles in Write.</p>
            <label>
              Book title
              <input maxLength={512} {...invalidField('title')} dir="auto" value={book.title} onChange={(e) => field('title', e.target.value)} />
            </label>
            {fieldMessage('title')}
            <label>
              Author
              <input {...invalidField('author')} dir="auto" value={book.author} onChange={(e) => field('author', e.target.value)} />
            </label>
            {fieldMessage('author')}
            {!book.author && session.wordCreator && <div>
              <p className="settings-help">Word lists <bdi>{session.wordCreator}</bdi> as the file creator. This may be an account name.</p>
              <button type="button" onClick={() => field('author', session.wordCreator!)}>Use as author</button>
            </div>}
            <label>
              Additional authors
              <textarea rows={2} placeholder="One name per line" {...invalidField('additionalAuthors')} dir="auto"
                value={book.additionalAuthors ?? ''} onChange={e => field('additionalAuthors', e.target.value)} />
            </label>
            {fieldMessage('additionalAuthors')}
            <Contributors book={book} apply={epubContributors => change({ ...current.current, epubContributors })} />
            {printedPage && <>
              <p>Title page “{printedPage.title}” by {printedPage.author}
                differs from Book details. {detailsUpdate ? 'Choose which version to keep.' : 'Update the page to match your book details or keep it as written.'}
                {book.wordPaper && ' Matching running headers follow your choice.'}</p>
              {titleUpdate && <button type="button" onClick={() => replaceSections(titleUpdate.plan().changes, undefined, undefined, 'title')}>
                Update title page
              </button>}
              {detailsUpdate && <button type="button" onClick={() => replaceSections(detailsUpdate.plan().changes, undefined, undefined, 'title',
                { title: detailsUpdate.title, author: detailsUpdate.author })}>
                Use title page for book details
              </button>}
            </>}
            {replacements?.kind === 'title' && canUndoBatch && <button type="button"
              onClick={() => replaceSections(replacements.changes, replacements.originals, undefined, 'title', replacements.details?.before)}>
              {replacements.details ? 'Undo book details update' : 'Undo title page update'}
            </button>}
            <label>
              Language
              <input
                {...invalidField('language')}
                value={book.language}
                placeholder="en"
                onChange={(e) => field('language', e.target.value)}
              />
            </label>
            {fieldMessage('language')}
            {!book.contents && <>
              <label>Contents heading
                <input {...invalidField('contentsHeading')} dir="auto" placeholder="Contents" maxLength={512}
                  value={book.contentsHeading ?? ''} onChange={event =>
                    change({ ...current.current, contentsHeading: event.currentTarget.value || undefined })} />
              </label>
              {fieldMessage('contentsHeading')}
            </>}
            <label>EPUB page direction
              <select className="page-progression" value={book.pageProgression ?? 'default'} onChange={event =>
                change({ ...current.current, pageProgression: event.currentTarget.value as Book['pageProgression'] })}>
                <option value="default">Reader default</option>
                <option value="ltr">Left to right</option>
                <option value="rtl">Right to left</option>
              </select>
            </label>
            <small>Sets how pages turn in compatible readers. Chapter order and paragraph direction stay the same.</small>
            <label>
              Description
              <textarea
                rows={3}
                {...invalidField('description')}
                ref={descriptionField}
                value={book.description}
                onChange={(e) => field('description', e.target.value)}
              />
            </label>
            {fieldMessage('description')}
            {(['publishers', 'rights'] as const).map(key => {
              const label = key === 'publishers' ? 'EPUB publisher' : 'EPUB rights notice';
              const entries = book[key]?.length ? book[key] : [''];
              return <div className="epub-statements" key={key}>
                {entries.map((value, index) => <div key={index}>
                  <label htmlFor={problemId + key + index}>{label}{index ? ' ' + (index + 1) : ''}</label>
                  <textarea id={problemId + key + index} rows={key === 'rights' ? 2 : 1} value={value}
                    {...(problem?.entryIndex === index ? invalidField(key) : {})}
                    onChange={event => change({ ...current.current,
                      [key]: entries.map((item, i) => i === index ? event.target.value : item) })} />
                </div>)}
                {fieldMessage(key)}
                {entries.every(value => value.trim()) && <button type="button" onClick={event => {
                  const parent = event.currentTarget.parentElement;
                  change({ ...current.current, [key]: [...entries, ''] });
                  requestAnimationFrame(() => parent?.querySelectorAll('textarea')[entries.length]?.focus());
                }}>Add another {key === 'publishers' ? 'publisher' : 'rights notice'}</button>}
              </div>;
            })}
            {(copyright || book.rights?.some(value => value.trim())) && <div className="epub-statements">
              <button type="button" onClick={openCopyright}>
                {copyright ? 'Open copyright page' : 'Add copyright page'}
              </button>
              <p>{copyright ? 'Edit this page separately from the EPUB details.' :
                'Copy the notices and publishers into editable front matter. Later changes here won’t overwrite the page.'}</p>
            </div>}
            <BookCover title={book.title} image={book.coverImage} artwork={artwork} change={(coverImage, ratio) => {
              const latest = current.current;
              if (latest.coverImage !== book.coverImage) throw Error('The cover changed. Choose the replacement again.');
              if (ratio && coverImage) {
                const before = latest.sections.find(section => section.titlePage);
                if (!before || !artwork || before.body !== titlePage?.body)
                  throw Error('The title page or cover changed. Choose the replacement again.');
                const after = { ...before, body: replaceArtwork(before.body, artwork, coverImage, ratio) };
                replaceSections([{ before, after, count: 1 }], undefined, coverImage);
              } else change({ ...latest, coverImage });
            }} />
            {book.originalEPUB && <p className="cover-note">Original-layout export keeps previous image files in the EPUB. Replacing the cover alone leaves manuscript artwork unchanged.</p>}
          </details>
          <section>
            <h2>Section settings</h2>
            <p className="settings-help">Working on <strong><bdi>{active.title || 'Untitled section'}</bdi></strong>. Set its language and how it appears in the book.</p>
            <SectionLanguage key={active.id} spellcheck={spellcheck} changeSpellcheck={changeSpellcheck} section={active} bookLanguage={book.language} original={!!book.originalEPUB}
              apply={settings => change({
                ...current.current,
                sections: current.current.sections.map(section => {
                  if (section.id !== active.id) return section;
                  const { language: _language, direction: _direction, ...rest } = section;
                  return { ...rest, ...settings };
                }),
              })} />
            {book.contents && <ImportedContents editLabels={editLabels} book={book} deleted={deleted.current?.section} apply={(contents, openings) => {
              if (JSON.stringify(contents) === JSON.stringify(current.current.contents)) return;
              setMerge(undefined);
              const sections = current.current.sections.map(section => {
                const contentsBookmark = openings.get(section.id);
                return contentsBookmark ? { ...section, contentsBookmark } : section;
              });
              change({ ...current.current, contents, sections });
            }} />}
            {!book.contents && !active.titlePage && <details ref={contentsSettings} className="contents-settings">
              <summary>Table of contents</summary>
              {active.kind !== 'chapter' && <label className="merge-title">
                <input type="checkbox" checked={!active.omitFromContents}
                  onChange={e => updateContents(active.contentsLabel ?? '', !e.target.checked)} />
                Include in contents
              </label>}
              {!active.omitFromContents && <label>Contents label
                <input {...invalidField('contentsLabel')} dir="auto" maxLength={512} value={active.contentsLabel ?? ''} placeholder={active.title || 'Section title'}
                  onChange={e => updateContents(e.target.value, false)} />
              </label>}
              {fieldMessage('contentsLabel')}
              {active.kind === 'chapter' && <label className="merge-title">
                <input type="checkbox" checked={!!active.listHeadings} onChange={event => {
                  const enabled = event.target.checked;
                  const latest = current.current;
                  change({ ...latest, sections: latest.sections.map(section => {
                    if (section.id !== active.id) return section;
                    const { listHeadings: _, ...rest } = section;
                    return enabled ? { ...rest, listHeadings: true as const } : rest;
                  }) });
                }} />
                List subheadings under this chapter
              </label>}
              {active.listHeadings && <p className="cover-note">Includes H2–H6 in the chapter body. Use Export EPUB to rebuild the list.</p>}
              <p className="cover-note">{active.omitFromContents
                ? 'This page stays in the book. Only its contents link is hidden.'
                : 'Leave blank to use the section title. The heading in the book stays unchanged.'}</p>
              {active.omitFromContents && active.contentsLabel && <p className="cover-note">
                Your project file keeps the hidden label. Published books leave it out.
              </p>}
              {book.originalEPUB && <p className="cover-note">Original-layout export supports changes to lists generated by Book Studio.</p>}
            </details>}
            <SectionGroup key={'group-' + active.id} book={book} active={active} apply={(before, sections) => {
              if (current.current.sections === before) change({ ...current.current, sections });
            }} />
            <SectionOrder key={'order-' + active.id} active={active} peers={peers} move={move} />
            <span className="move-status" role="status">{moveStatus}</span>
            {mode === 'write' && active.kind === 'chapter' &&
              <>
                <button className="split-chapter" disabled={!editor} onMouseDown={event => event.preventDefault()} onClick={() => splitHere('cursor')}>Split chapter at cursor</button>
                <button className="split-chapter" disabled={!editor} onMouseDown={event => event.preventDefault()} onClick={() => splitHere('title')}>Start chapter with this paragraph</button>
                <p className="cover-note">The whole paragraph becomes the new chapter title. Its formatting stays in the manuscript.</p>
              </>}
            {canRestoreSplit && active === split.next && <div className="section-recovery">
              <p role="status">Split from “<bdi>{split.first.title}</bdi>”. You can undo before editing either chapter.</p>
              <button onClick={undoSplit}>Undo split</button>
            </div>}
            {mode === 'write' && previousChapter && <>
              <button className="split-chapter" disabled={!editor} aria-haspopup="dialog" onClick={event => {
                event.currentTarget.focus({ preventScroll: true });
                mergeDialog.current?.querySelector('form')?.reset();
                mergeDialog.current?.showModal();
              }}>Merge with previous chapter</button>
              <dialog ref={mergeDialog} className="paper-settings-dialog" aria-labelledby={mergeLabel}>
                <h2 id={mergeLabel}>Merge chapters</h2>
                <p>Move everything in <strong><bdi>{active.title}</bdi></strong> to the end of <strong><bdi>{previousChapter.title}</bdi></strong>.</p>
                <form onSubmit={event => {
                  event.preventDefault();
                  const retain = new FormData(event.currentTarget).has('keepTitle');
                  mergeDialog.current?.close();
                  combine(retain);
                }}>
                  {hasSeparateTitle(active) && <label className="merge-title">
                    <input type="checkbox" name="keepTitle" defaultChecked={!active.omitTitle} />
                    {active.omitTitle ? 'Add the outline label' : 'Keep'} “<bdi>{active.title}</bdi>” as a subheading
                  </label>}
                  <p className="paper-settings-note">Existing headings stay in the text. The combined chapter starts a new editing history.</p>
                  {book.originalEPUB && <p className="paper-settings-note">Use Export EPUB to publish the new structure.</p>}
                  <div className="paragraph-spacing-actions">
                    <button type="button" onClick={() => mergeDialog.current?.close()}>Cancel</button>
                    <button type="submit" className="primary">Merge chapters</button>
                  </div>
                </form>
              </dialog>
            </>}
            {merge && active === merge.merged && <div className="section-recovery">
              <p role="status">Merged “<bdi>{merge.second.title}</bdi>”. You can undo before editing the combined chapter.</p>
              <button onClick={undoMerge}>Undo merge</button>
            </div>}
            <button
              className="text-button"
              onClick={remove}
              disabled={active.kind === 'chapter' && peers.length === 1}
            >
              Delete section
            </button>
            {deletedSection && <div className="section-recovery">
              <p role="status">Deleted “<bdi>{deletedSection.section.title || 'Untitled section'}</bdi>”</p>
              <button onClick={recoverSection}>Restore section</button>
              <button className="text-button" onClick={() => {
                if (!window.confirm('Discard this local recovery copy? You will no longer be able to restore this section.')) return;
                deleted.current = undefined;
                change({ ...current.current });
                setReviewTarget(active.id);
              }}>Discard recovery copy</button>
            </div>}
          </section>
          <section className="publish">
            <h2>Publish manuscript</h2>
            <p className="settings-help">Check the whole manuscript and download a copy. Your local project stays editable. Nothing is sent to a publisher.</p>
            <button ref={checkButton} aria-controls={manuscriptCheckId} onClick={() => setManuscriptCheck(checkLinksAndImages(current.current))}>
              Check links and images
            </button>
            <small>Also checks for empty chapters.</small>
            {replacements?.kind === 'images' && canUndoBatch && <button onClick={() => {
              if (replaceSections(replacements.changes, replacements.originals)) {
                checkButton.current?.focus();
                setManuscriptCheck(checkLinksAndImages(current.current));
              }
            }}>Undo attached images</button>}
            <div id={manuscriptCheckId} className="export-review">
              <div role="status">
                {manuscriptCheck && <>
                  {manuscriptCheck.footnoteWarnings.map(message => <p key={message}>{message}</p>)}
                  {manuscriptCheck.links > 0 && <p>{manuscriptCheck.links === 1 ? '1 missing link destination.' : manuscriptCheck.links + ' missing link destinations.'}</p>}
                  {!!manuscriptCheck.duplicates.size && <p>
                    Multiple destinations share a bookmark. {manuscriptCheck.bookmarkConflicts.length
                      ? <>Find the heading or paragraph that needs a new bookmark and choose <b>Link to chapter</b>.</>
                      : 'Review duplicate anchors in the source document.'} Check each affected link before publishing.
                  </p>}
                  {manuscriptCheck.images > 0 && <p>
                    {manuscriptCheck.images === 1 ? '1 image has' : manuscriptCheck.images + ' images have'} no alternative text.
                    Leave it blank for decorative images.
                  </p>}
                  {manuscriptCheck.webImages > 0 && <p>
                    {manuscriptCheck.webImages === 1 ? '1 image loads' : manuscriptCheck.webImages + ' images load'} from the web.
                    Attach local copies or the standard EPUB will show only the alternative text.
                  </p>}
                  {manuscriptCheck.missingContents > 0 && <p>{manuscriptCheck.missingContents === 1
                    ? '1 missing contents link.' : manuscriptCheck.missingContents + ' missing contents links.'}</p>}
                  {manuscriptCheck.pendingImages.size > 0 && <p>Checking embedded images…</p>}
                  {manuscriptCheck.brokenCover && <p>This browser cannot display the cover. Replace it under Book cover.</p>}
                  {manuscriptCheck.brokenImages > 0 && <p>
                    This browser cannot display {manuscriptCheck.brokenImages === 1 ? '1 embedded image' : manuscriptCheck.brokenImages + ' embedded images'}.
                    {' '}Choose Find image, then Edit selected image and Replace file.
                  </p>}
                  {!manuscriptCheck.pendingImages.size && !manuscriptCheck.brokenCover &&
                    !manuscriptCheck.duplicates.size && !manuscriptCheck.missingContents && !manuscriptCheck.sections.size && <p>No missing chapter links or blank image descriptions found.</p>}
                </>}
              </div>
              {!!manuscriptCheck?.emptyChapters.length && <div className="chapter-review">
                <p role="status">{manuscriptCheck.emptyChapters.length === 1
                  ? '1 chapter has no body content.' : manuscriptCheck.emptyChapters.length + ' chapters have no body content.'}
                  {' '}Keep intentional blanks or open a chapter to write.</p>
                <ul aria-label="Empty chapters">
                  {manuscriptCheck.emptyChapters.map(section => {
                    const { id } = section;
                    const boundary = usesBodyHeading(section) ? 1 : 0;
                    return <li key={id}><button onClick={() => {
                      go(id, true);
                      if (section.body.content?.[boundary]) setJump({ section: id, boundary });
                      else setReviewTarget(id);
                    }}>Review chapter · {section.title || 'Untitled'}</button></li>;
                  })}
                </ul>
              </div>}
              {manuscriptCheck && (manuscriptCheck.localImages > 0 || manuscriptCheck.webImages > 0) && <AttachImages
                key={manuscriptCheck.localImages + ':' + manuscriptCheck.webImages} book={book}
                count={manuscriptCheck.localImages} webCount={manuscriptCheck.webImages}
                apply={changes => {
                  if (!replaceSections(changes, undefined, undefined, 'images')) return false;
                  checkButton.current?.focus();
                  setManuscriptCheck(checkLinksAndImages(current.current));
                  return true;
                }} />}
              {!!manuscriptCheck?.missingContents && repairContents}
              {!!manuscriptCheck?.bookmarkConflicts.length && <ul>
                {manuscriptCheck.bookmarkConflicts.map(({ section, path, title, kind }) => (
                  <li key={section + ':' + path.join('.')}>
                    {book.sections.find(item => item.id === section)?.title || 'Untitled'}
                    <button onClick={() => {
                      go(section, true);
                      setJump({ section, target: { kind, path } });
                    }}>Find {kind} · {title.slice(0, 80)}</button>
                  </li>
                ))}
              </ul>}
              {!!manuscriptCheck?.sections.size && <ul>
                {ordered.map((section, index) => {
                  const targets = manuscriptCheck.sections.get(section.id);
                  return targets && <li key={section.id}>
                    {index + 1}. {section.title || 'Untitled'}
                    {targets.map(target => (
                      <button key={target.kind + ':' + target.path.join('.')} onClick={() => {
                        go(section.id, true);
                        setJump({ section: section.id, target });
                      }}>{target.kind === 'image' ? 'Find image ' + target.label : 'Find ' + target.kind + ' · ' + target.label.slice(0, 80)}</button>
                    ))}
                  </li>;
                })}
              </ul>}
            </div>
            <label className="cover-sync">
              <input type="checkbox" disabled={busy} checked={!!book.hideEbookPageNumbers}
                onChange={event => {
                  setPrepared(null);
                  change({ ...current.current, hideEbookPageNumbers: event.currentTarget.checked || undefined });
                }} />
              Hide print numbers after linked titles in ebooks
            </label>
            {book.hideEbookPageNumbers && <small>Applies to rebuilt EPUB and Kindle downloads. Check the count in EPUB preview.</small>}
            <button className="primary" aria-disabled={busy} onClick={event => void exportBook('epub', event.currentTarget)}>
              Export EPUB ↓
            </button>
            <KindleCoverReview key={book.coverImage} image={book.coverImage} title={book.title} byline={byline} settings={showCoverSettings} />
            {optionalArtwork && <div className="kindle-artwork">
              <img src={optionalArtwork.src} alt="Current title-page illustration" />
              <small>This image differs from the book cover. Keep it unless it shows an earlier cover.</small>
              <label className="cover-sync">
                <input type="checkbox" disabled={busy} checked={skippedArtwork === optionalArtwork}
                  onChange={event => {
                    setPrepared(null);
                    setSkippedArtwork(event.currentTarget.checked ? optionalArtwork : undefined);
                  }} />
                Skip this image in Kindle downloads
              </label>
            </div>}
            {kindleBody && <>
              {creditsOnly ? <small>The Kindle edition uses your book title and author names in place of the title-page image. Your draft keeps the artwork.</small>
                : artwork && <small>Kindle displays the cover separately. Skip the repeated title-page image in this download only.</small>}
              <button aria-disabled={busy} onClick={event => void exportBook('kindle', event.currentTarget)}>
                Export Kindle EPUB with one cover
              </button>
            </>}
            {book.coverImage && <>
              <button aria-disabled={busy} onClick={event => void exportBook('kindle-files', event.currentTarget)}>
                Download Kindle files (ZIP)
              </button>
              <small>Drop the ZIP here to reopen it. For KDP, unzip and upload the EPUB and cover separately.{kindleBody && ' This EPUB skips the title-page image.'}</small>
            </>}
            {book.originalEPUB && <button aria-disabled={busy} onClick={event => void exportBook('original-layout', event.currentTarget)}>
              Export EPUB with original layout
            </button>}
            <button aria-disabled={busy} onClick={event => void exportBook('docx', event.currentTarget)}>
              Export Word document
            </button>
            <button aria-disabled={busy} onClick={event => void exportBook('md', event.currentTarget)}>
              Export Markdown
            </button>
            <small>Books with images download as a ZIP. Drop it into Studio to reopen the manuscript. Keep your project for book settings and cover art.</small>
            <a href="https://kdp.amazon.com/en_US/help/topic/G202131170" target="_blank" rel="noreferrer">
              Check in Kindle Previewer ↗
            </a>
            <span className="export-announcement" role="status">
              {prepared?.announce ? 'Review export changes for ' + prepared.name : ''}
            </span>
            {prepared && (
              <div role="group" aria-labelledby={reviewId} className="export-review" onKeyDown={event => {
                if (event.key !== 'Escape' || event.defaultPrevented) return;
                event.preventDefault();
                closeReview();
              }}>
                <h3 id={reviewId} tabIndex={-1} ref={reviewTitle}>Review these export changes</h3>
                <p>{prepared.name}</p>
                <ul>
                  {[...new Set(prepared.warnings)].map((w) => (
                    <li key={w}>
                      {w}
                      {w === generatedDescriptionWarning && <button type="button" onClick={() => {
                        if (metadata.current) metadata.current.open = true;
                        descriptionField.current?.focus();
                        descriptionField.current?.select();
                      }}>Review description</button>}
                      {w === prepared.contentsWarning && <div>{repairContents}</div>}
                      {prepared.locations && ordered.map((section, index) =>
                        prepared.locations?.get(w)?.has(section.id) && (
                          <div key={section.id}>
                            <button onClick={() => {
                              go(section.id, true);
                              setReviewTarget(section.id);
                            }}>
                              View section {index + 1} · {section.title || 'Untitled'}
                            </button>
                            {prepared.targets?.get(w)?.get(section.id)?.map(target => (
                              <button key={target.kind + ':' + target.path.join('.')} onClick={() => {
                                go(section.id, true);
                                setJump({ section: section.id, target });
                              }}>
                                Find {target.kind} · {target.label.slice(0, 80)}
                              </button>
                            ))}
                          </div>
                        ))}
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => {
                    downloadFile(prepared.blob, prepared.name);
                    closeReview();
                  }}
                >
                  Download with these changes
                </button>
                <button onClick={closeReview}>Cancel export</button>
              </div>
            )}
          </section>
        </section>
      </main>
    </div>
  );
}
