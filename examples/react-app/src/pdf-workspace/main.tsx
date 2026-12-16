/// <reference types="vite/client" />
import { StudioSwitch, StudioTrail } from '../StudioNavigation';
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AnnotationEditorParamsType, AnnotationEditorType, AnnotationMode, getDocument, GlobalWorkerOptions, PasswordResponses, PermissionFlag,
  type PDFDocumentProxy, type AnnotationEditorUIManager,
} from 'pdfjs-dist';
import { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import ImageExportProbe from './image-export.worker?worker';
import 'pdfjs-dist/web/pdf_viewer.css';
import './workspace.css';
import { isPDFName, pdfFileLimit, pdfFileLimitMessage, receivePDFHandoff } from './file-handoff';

GlobalWorkerOptions.workerSrc = workerURL;
const pdfAssets = new URL(import.meta.env.BASE_URL + 'pdfjs/', location.href).href;
const imageUnavailable = 'This browser cannot save full-color images. Use Trace signature for a dark PNG or JPEG signature, or Draw signature to sign by hand.';

const tools = {
  Read: { mode: AnnotationEditorType.NONE, hint: 'Select text or fill existing form fields.' },
  'Add text': { mode: AnnotationEditorType.FREETEXT, hint: 'Click the page and type. Click outside the text to finish.' },
  Highlight: { mode: AnnotationEditorType.HIGHLIGHT, hint: 'Select text on the page to highlight it.' },
  'Draw signature': { mode: AnnotationEditorType.INK, hint: 'Write directly on the page with a mouse, touch or stylus. This adds a visible signature.' },
  'Trace signature': { mode: AnnotationEditorType.SIGNATURE, hint: 'Check the black outline. Drag or resize the signature before downloading.' },
  'Add image': { mode: AnnotationEditorType.STAMP, hint: 'Choose an image, such as a scanned signature. Drag it into place or resize it on the page.' },
} as const;
type Tool = keyof typeof tools;
type OpenPDF = {
  file: File;
  pdf: PDFDocumentProxy;
  access: 'read-only' | 'fill-forms' | 'annotate';
  accessMessage: string;
};
const emptyHistory = { hasSomethingToUndo: false, hasSomethingToRedo: false };
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function hasUnsavedChanges(opened: OpenPDF, annotations: AnnotationEditorUIManager | undefined, savedHash: string) {
  if (opened.access === 'read-only') return false;
  const active = annotations?.getActive();
  if (active?.isInEditMode() && !active.isEmpty()) return true;
  // Saved annotations can be edited in place without another storage event.
  return opened.pdf.annotationStorage.serializable.hash !== savedHash;
}

function PageNumber({ page, total, jump }: { page: number; total: number; jump: (target: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  function reset() {
    setDraft(undefined);
    setInvalid(false);
  }
  useEffect(reset, [page]);
  return <>
    <span className="pdf-page-number">
      <input aria-label="Page number" inputMode="numeric" enterKeyHint="go" autoComplete="off"
        title={'Enter a page from 1 to ' + total + ' and press Enter'}
        aria-invalid={invalid} aria-describedby={invalid ? 'pdf-page-error' : 'pdf-page-help'}
        value={draft ?? page} onFocus={event => event.currentTarget.select()} onBlur={reset}
        onChange={event => { setDraft(event.currentTarget.value); setInvalid(false); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') { event.preventDefault(); reset(); return; }
          if (event.key !== 'Enter') return;
          event.preventDefault();
          const value = event.currentTarget.value.trim();
          const target = Number(value);
          if (!/^\d+$/.test(value) || target < 1 || target > total) {
            setInvalid(true);
            event.currentTarget.select();
            return;
          }
          reset();
          jump(target);
          event.currentTarget.select();
        }} />
      <span aria-hidden="true"> / {total}</span>
    </span>
    <span className="pdf-sr-only" id="pdf-page-help">Page {page} of {total}. Press Enter to go to a page. Escape cancels.</span>
    <output className="pdf-sr-only">Page {page} of {total}</output>
    {invalid && <span id="pdf-page-error" role="alert">Enter a page from 1 to {total}.</span>}
  </>;
}

function Workspace() {
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const scan = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const pickerTrigger = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const passwordDialog = useRef<HTMLDialogElement>(null);
  const passwordRequest = useRef<(password: string | null) => void>(null);
  const controller = useRef<{ viewer: PDFViewer; events: EventBus; signal: AbortSignal; annotations?: AnnotationEditorUIManager }>(null);
  const loading = useRef(false);
  const savedHash = useRef('');
  const [opened, setOpened] = useState<OpenPDF>();
  const [fileBusy, setFileBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [passwordIncorrect, setPasswordIncorrect] = useState(false);
  const [notice, setNotice] = useState('');
  const [tool, setTool] = useState<Tool>('Read');
  const [history, setHistory] = useState(emptyHistory);
  const [page, setPage] = useState(1);
  const [imageExport, setImageExport] = useState<boolean>();

  useEffect(() => {
    let probe: Worker;
    try {
      probe = new ImageExportProbe();
    } catch {
      setImageExport(false);
      return;
    }
    const finish = (supported: boolean) => {
      setImageExport(supported);
      probe.terminate();
    };
    probe.onmessage = ({ data }) => finish(data === true);
    probe.onerror = () => finish(false);
    return () => probe.terminate();
  }, []);

  useEffect(() => {
    if (!opened || !container.current) return;
    const eventsLifetime = new AbortController();
    const signal = eventsLifetime.signal;
    // PDF.js computes resize deltas from screen coordinates. Some WebKit
    // environments report (0, 0) throughout a drag. Use one consistent
    // coordinate space for that pointer until the resize ends.
    container.current.addEventListener('pointerdown', event => {
      if (event.screenX || event.screenY || !(event.target instanceof Element)
        || !event.target.closest('.annotationEditorLayer .resizer')) return;
      const drag = new AbortController();
      const coordinates = (e: PointerEvent) => {
        if (e.pointerId !== event.pointerId) return;
        Object.defineProperties(e, { screenX: { value: e.clientX }, screenY: { value: e.clientY } });
      };
      const finish = (e: PointerEvent) => {
        if (e.pointerId === event.pointerId) drag.abort();
      };
      const options = { capture: true, signal: AbortSignal.any([signal, drag.signal]) };
      coordinates(event);
      window.addEventListener('pointermove', coordinates, options);
      window.addEventListener('pointerup', finish, options);
      window.addEventListener('pointercancel', finish, options);
      window.addEventListener('blur', () => drag.abort(), options);
    }, { capture: true, signal });
    const events = new EventBus();
    const links = new PDFLinkService({ eventBus: events, externalLinkTarget: 2 });
    const viewer = new PDFViewer({
      container: container.current, eventBus: events, linkService: links,
      annotationMode: opened.access === 'read-only' ? AnnotationMode.ENABLE : AnnotationMode.ENABLE_FORMS,
      annotationEditorMode: opened.access === 'annotate' ? AnnotationEditorType.NONE : AnnotationEditorType.DISABLE,
      annotationEditorHighlightColors: 'yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF4F5F',
      imageResourcesPath: pdfAssets + 'web/images/',
      enablePermissions: true,
      // PDF.js also supports these viewer options before its declarations list them.
      ...{ abortSignal: signal, enableAutoLinking: false },
    });
    const session = { viewer, events, signal, annotations: undefined as AnnotationEditorUIManager | undefined };
    controller.current = session;
    events.on('annotationeditoruimanager', ({ uiManager }: { uiManager: AnnotationEditorUIManager }) => {
      session.annotations = uiManager;
    }, { signal });
    events.on('editingstateschanged', ({ details }: { details: typeof emptyHistory }) => {
      const { hasSomethingToUndo, hasSomethingToRedo } = details;
      setHistory(previous => previous.hasSomethingToUndo === hasSomethingToUndo && previous.hasSomethingToRedo === hasSomethingToRedo
        ? previous : { hasSomethingToUndo, hasSomethingToRedo });
    }, { signal });
    events.on('pagesinit', () => {
      viewer.currentScaleValue = window.matchMedia('(max-width: 560px)').matches ? 'page-width' : 'page-fit';
      setReady(true);
    }, { signal });
    events.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => setPage(pageNumber), { signal });
    events.on('switchannotationeditormode', ({ mode }: { mode: number }) => {
      const next = (Object.keys(tools) as Tool[]).find(name => tools[name].mode === mode);
      if (!next || opened.access !== 'annotate') return;
      viewer.annotationEditorMode = { mode };
      setTool(next);
    }, { signal });
    events.on('pagerendered', ({ error: failure }: { error?: Error }) => {
      if (failure) setError('A page could not be rendered. ' + errorText(failure));
    }, { signal });
    events.on('annotationlayerrendered', ({ source }: { source: { div: HTMLDivElement } }) => {
      for (const field of source.div.querySelectorAll<HTMLElement>('.annotationLayer :is(input, select, textarea)[name]')) {
        if (field.hasAttribute('aria-label') || field.hasAttribute('aria-labelledby')) continue;
        const name = field.closest('[title]')?.getAttribute('title') || field.getAttribute('name');
        if (name) field.setAttribute('aria-label', name);
      }
    }, { signal });
    if (opened.access !== 'read-only') {
      const changed = () => hasUnsavedChanges(opened, session.annotations, savedHash.current);
      window.addEventListener('beforeunload', event => {
        if (changed()) event.preventDefault();
      }, { signal });
      // Recheck after PDF.js commits the interaction. Avoid serializing the
      // annotations on every keystroke, pointer move or page render.
      let pending: number | undefined;
      const refresh = () => {
        if (pending !== undefined) return;
        pending = window.setTimeout(() => {
          pending = undefined;
          const dirty = changed();
          setUnsaved(dirty);
          if (dirty) setNotice('');
        }, 180);
      };
      for (const name of ['input', 'change', 'focusout', 'pointerup', 'keyup']) {
        container.current.addEventListener(name, refresh, { capture: true, signal });
      }
      events.on('editingstateschanged', refresh, { signal });
      events.on('editingaction', refresh, { signal });
      signal.addEventListener('abort', () => clearTimeout(pending), { once: true });
    }
    links.setViewer(viewer);
    links.setDocument(opened.pdf);
    viewer.setDocument(opened.pdf);
    return () => {
      controller.current = null;
      viewer.setDocument(null!); // PDFViewer uses null to detach a document.
      links.setDocument(null);
      viewer.cleanup();
      eventsLifetime.abort();
      void opened.pdf.loadingTask.destroy();
    };
  }, [opened]);

  function canLeave(action: 'open' | 'close') {
    if (loading.current || saving) return false;
    if (container.current?.querySelector('.annotationEditorLayer.waiting')) {
      setError('Wait for the image to finish loading before ' + (action === 'close' ? 'closing this PDF.' : 'opening another PDF.'));
      return false;
    }
    return !opened || !hasUnsavedChanges(opened, controller.current?.annotations, savedHash.current)
      || window.confirm(action === 'close' ? 'Close this PDF and discard the unsaved changes?'
        : 'Open another PDF and discard the unsaved changes?');
  }

  function closePDF() {
    if (!canLeave('close')) return;
    setReady(false);
    setError('');
    setNotice('');
    setOpened(undefined);
    setUnsaved(false);
    openButton.current?.focus();
  }

  useEffect(() => {
    // The trigger stays disabled while PDF.js tears down a canceled load.
    if (fileBusy || !returnFocus.current) return;
    // WebKit can still report a control inside the closed dialog until paint.
    // Respect focus if the user has already moved to another visible control.
    const active = document.activeElement;
    if (active === document.body || passwordDialog.current?.contains(active)) returnFocus.current.focus();
    returnFocus.current = null;
  }, [fileBusy, error]);

  async function open(source?: File | Promise<File>, trigger?: HTMLButtonElement | null) {
    if (!source || !canLeave('open')) return;
    returnFocus.current = null;
    loading.current = true;
    setError('');
    setNotice('');
    setFileBusy(true);
    let task: ReturnType<typeof getDocument> | undefined;
    let cancelled = false;
    try {
      const file = await source;
      if (!isPDFName(file.name) || file.size > pdfFileLimit) throw Error(pdfFileLimitMessage);
      task = getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        cMapUrl: pdfAssets + 'cmaps/',
        standardFontDataUrl: pdfAssets + 'standard_fonts/',
        wasmUrl: pdfAssets + 'wasm/',
        iccUrl: pdfAssets + 'iccs/',
      });
      task.onPassword = (update: (password: string | Error) => void, reason: number) => {
        passwordRequest.current = password => {
          cancelled = password === null;
          update(password ?? new Error('PDF opening canceled.'));
        };
        setPasswordIncorrect(reason === PasswordResponses.INCORRECT_PASSWORD);
        passwordDialog.current?.showModal();
      };
      const pdf = await task.promise;
      const [signatures, permissions] = await Promise.all([pdf.getSignatures(), pdf.getPermissions()]);
      let access: OpenPDF['access'] = 'annotate';
      let accessMessage = '';
      if (signatures?.length) {
        access = 'read-only';
        accessMessage = 'This PDF contains a certificate signature. It is open for reading.';
      } else if (permissions && !(permissions.has(PermissionFlag.MODIFY_ANNOTATIONS) && permissions.has(PermissionFlag.MODIFY_CONTENTS))) {
        if (permissions.has(PermissionFlag.MODIFY_ANNOTATIONS) || permissions.has(PermissionFlag.FILL_INTERACTIVE_FORMS)) {
          access = 'fill-forms';
          accessMessage = 'You can fill existing form fields. Annotation tools are unavailable for this protected PDF.';
        } else {
          access = 'read-only';
          accessMessage = 'This PDF restricts changes to annotations. It is open for reading.';
        }
      }
      if (pdf.isPureXfa) throw Error('This PDF uses an XFA form. Open it in a reader that supports XFA.');
      setReady(false);
      setTool('Read');
      setHistory(emptyHistory);
      setPage(1);
      savedHash.current = '';
      setUnsaved(false);
      setOpened({ file, pdf, access, accessMessage });
    } catch (failure) {
      await task?.destroy();
      if (cancelled || trigger) returnFocus.current = trigger ?? openButton.current;
      if (!cancelled) setError(errorText(failure));
    } finally {
      loading.current = false;
      setFileBusy(false);
    }
  }

  function answerPassword(password: string | null) {
    const answer = passwordRequest.current;
    passwordRequest.current = null;
    const dialog = passwordDialog.current;
    dialog?.querySelector('form')?.reset();
    dialog?.close();
    answer?.(password);
  }

  useEffect(() => {
    void open(receivePDFHandoff());
  }, []);

  function pickPDF(event: React.MouseEvent<HTMLButtonElement>) {
    pickerTrigger.current = event.currentTarget;
    input.current?.click();
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    void open(file, pickerTrigger.current);
    pickerTrigger.current = null;
  }

  function drop(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (event.dataTransfer.files.length !== 1) setError('Drop one PDF at a time.');
    else void open(event.dataTransfer.files[0]);
  }

  function blockUnsupportedImage(event: ClipboardEvent | DragEvent) {
    if (imageExport || opened?.access !== 'annotate') return;
    const transfer = 'clipboardData' in event ? event.clipboardData : event.dataTransfer;
    if (!Array.from(transfer.items).some(item => item.type.startsWith('image/'))) return;
    event.preventDefault();
    event.stopPropagation();
    setError(imageUnavailable);
  }

  async function placeSignature(file?: File) {
    const session = controller.current;
    if (!file || !session || opened?.access !== 'annotate' || loading.current || saving) return;
    setError('');
    setNotice('');
    setFileBusy(true);
    try {
      const { traceSignature } = await import('./trace-signature');
      const lines = await traceSignature(file);
      if (session.signal.aborted) return;
      const manager = session.annotations;
      if (!manager?.currentLayer) throw Error('Wait for the PDF page to load.');
      const place = () => {
        manager.updateParams(AnnotationEditorParamsType.CREATE, { signatureData: {
          lines, mustSmooth: false, areContours: true, heightInPage: 48, description: 'Scanned signature',
        } });
        setTool('Trace signature');
      };
      const mode = AnnotationEditorType.SIGNATURE;
      if (manager.getMode() === mode) place();
      else {
        session.events.on('annotationeditormodechanged', ({ mode: current }: { mode: number }) => {
          if (current === mode) place();
        }, { once: true, signal: session.signal });
        session.viewer.annotationEditorMode = { mode };
      }
    } catch (failure) {
      setError('Could not trace the signature. ' + errorText(failure));
    } finally {
      setFileBusy(false);
    }
  }

  function selectTool(next: Tool) {
    const session = controller.current;
    if (!session || opened?.access !== 'annotate') return;
    setError('');
    if (next === 'Trace signature') {
      scan.current?.click();
      return;
    }
    const { mode } = tools[next];
    if (next === 'Add image') {
      if (!imageExport) {
        setError(imageUnavailable);
        return;
      }
      if (container.current?.querySelector('.annotationEditorLayer.waiting, .stampEditor[hidden]')) return;
      const chooseImage = () => {
        if (!session.annotations?.currentLayer) {
          setError('Wait for the page to finish loading before adding an image.');
          return;
        }
        // PDF.js opens its local image picker and creates a native stamp on this page.
        session.annotations.updateParams(AnnotationEditorParamsType.CREATE, undefined);
      };
      if (session.annotations?.getMode() === mode) chooseImage();
      else session.events.on('annotationeditormodechanged', ({ mode: activeMode }: { mode: number }) => {
        if (activeMode === mode) chooseImage();
      }, { once: true, signal: session.signal });
    }
    session.viewer.annotationEditorMode = { mode };
    setTool(next);
    setNotice('');
  }

  function changeHistory(name: 'undo' | 'redo', available: boolean) {
    if (!available) return;
    controller.current?.events.dispatch('editingaction', { name });
    setNotice('');
  }

  async function download() {
    if (!opened || saving) return;
    if (container.current?.querySelector('.annotationEditorLayer.waiting')) {
      setError('Wait for the image to finish loading before downloading.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      controller.current?.annotations?.commitOrRemove();
      const hash = opened.pdf.annotationStorage.serializable.hash;
      const keepOriginal = opened.access === 'read-only' || !hash;
      const saved = keepOriginal ? opened.file : new Blob([await opened.pdf.saveDocument()], { type: 'application/pdf' });
      const url = URL.createObjectURL(saved);
      const link = document.createElement('a');
      link.href = url;
      link.download = keepOriginal ? opened.file.name : opened.file.name.replace(/\.pdf$/i, '') + ' - edited.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      savedHash.current = hash;
      setUnsaved(false);
      setNotice('Download started for ' + link.download);
    } catch (failure) {
      setError('Could not save the PDF. ' + errorText(failure));
    } finally {
      setSaving(false);
    }
  }

  const unavailable = !ready || saving || fileBusy;
  return <main className="pdf-workspace" onPasteCapture={blockUnsupportedImage} onDropCapture={blockUnsupportedImage} onDragOver={event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  }} onDrop={drop}>
    <header className="workspace-heading">
      <StudioTrail pdf />
      <StudioSwitch to="book" />
      <button ref={openButton} type="button" disabled={fileBusy || saving} onClick={pickPDF}>Open PDF</button>
      <input ref={input} type="file" accept="application/pdf,.pdf" aria-label="Choose PDF file" hidden onChange={choose} />
      <span className="pdf-name">{opened?.file.name}</span>
      {opened && <button type="button" className="download-pdf" disabled={unavailable} onClick={() => void download()}>
        {saving ? 'Saving…' : opened.access === 'read-only' ? 'Download original' : 'Download PDF'}
      </button>}
      {opened && <button type="button" className="close-pdf" disabled={fileBusy || saving} onClick={closePDF}>Close PDF</button>}
    </header>
    <dialog ref={passwordDialog} className="pdf-password" aria-labelledby="pdf-password-title"
      aria-describedby="pdf-password-message" onCancel={event => { event.preventDefault(); answerPassword(null); }}>
      <form onSubmit={event => {
        event.preventDefault();
        const password = new FormData(event.currentTarget).get('password');
        if (typeof password === 'string' && password) answerPassword(password);
      }}>
        <h2 id="pdf-password-title">Unlock PDF</h2>
        <p id="pdf-password-message" aria-live="polite">
          {passwordIncorrect ? 'The password was incorrect. Try again.' : 'Enter the password for this PDF.'}
        </p>
        <label>Password <input name="password" type="password" required autoFocus autoComplete="off" /></label>
        <div className="pdf-password-actions">
          <button type="button" onClick={() => answerPassword(null)}>Cancel</button>
          <button type="submit" className="pdf-primary">Unlock</button>
        </div>
      </form>
    </dialog>
    {opened && <div className="pdf-tools" aria-label="PDF tools">
      {opened.access === 'annotate' && <fieldset disabled={unavailable}>
        <legend>Editing tools</legend>
        <input hidden ref={scan} type="file" accept="image/png,image/jpeg" aria-label="Choose a signature scan" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void placeSignature(file);
        }} />
        {(Object.keys(tools) as Tool[]).filter(name => name !== 'Trace signature' || imageExport === false).map(name => <button type="button" key={name} aria-pressed={tool === name}
          title={name === 'Trace signature' ? 'Turn dark ink in a PNG or JPEG into a black signature' : undefined}
          disabled={name === 'Add image' && imageExport === undefined} onClick={() => selectTool(name)}>{name}</button>)}
        <button type="button" aria-disabled={!history.hasSomethingToUndo}
          onClick={() => changeHistory('undo', history.hasSomethingToUndo)}>Undo</button>
        <button type="button" aria-disabled={!history.hasSomethingToRedo}
          onClick={() => changeHistory('redo', history.hasSomethingToRedo)}>Redo</button>
      </fieldset>}
      <fieldset disabled={unavailable}>
        <legend>Page view</legend>
        <button type="button" aria-label="Previous page" aria-disabled={page <= 1}
          onClick={() => { if (page > 1) controller.current?.viewer.previousPage(); }}>←</button>
        <PageNumber page={page} total={opened.pdf.numPages} jump={target => {
          if (controller.current) controller.current.viewer.currentPageNumber = target;
        }} />
        <button type="button" aria-label="Next page" aria-disabled={page >= opened.pdf.numPages}
          onClick={() => { if (page < opened.pdf.numPages) controller.current?.viewer.nextPage(); }}>→</button>
        <button type="button" onClick={() => { if (controller.current) controller.current.viewer.currentScaleValue = 'page-width'; }}>Fit width</button>
        <button type="button" onClick={() => { if (controller.current) controller.current.viewer.currentScaleValue = 'page-fit'; }}>Fit page</button>
      </fieldset>
    </div>}
    <div className="pdf-status" role={error ? 'alert' : 'status'}>
      {unsaved && <strong className="pdf-unsaved">Unsaved changes</strong>}
      {error || (fileBusy ? 'Opening PDF…' : notice || (opened && (opened.accessMessage || tools[tool].hint)))}
    </div>
    <div className="pdf-stage">
      {!opened && <div className="pdf-empty">
        <h2>Drop a PDF here</h2>
        <p>Fill form fields, add text or highlights, or place a signature on the original pages. Files stay on this device.</p>
        <button type="button" disabled={fileBusy} onClick={pickPDF}>Choose a PDF</button>
      </div>}
      <div className="pdf-scroll" onInputCapture={() => { if (notice) setNotice(''); }} ref={container} hidden={!opened} aria-label="PDF pages" tabIndex={0} inert={saving || fileBusy}>
        <div className="pdfViewer" />
      </div>
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Workspace />);
