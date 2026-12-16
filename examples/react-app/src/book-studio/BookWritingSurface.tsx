import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { CellSelection, compactTableRows, selectNode, getActiveTableCell, setNodeAttributes, imageFileToDataURL, nodeRangeAtPath, Selection, selectionAtPosition, textPointToPosition, type Editor, type ImageUploadHandler, type ImageUploadSnapshot, type ImageUploadTask } from 'fountainjs-editor';
import { type ChartType, selectedChart, setChartType, tableChartAction, toggleTableChart } from 'fountainjs-editor/charts';
import { inspectFootnotes, insertFootnote, insertPageBreak, removeFootnote, selectFootnoteDefinition } from 'fountainjs-editor/pages';
import { FountainEditor, FountainToolbar, FountainToolbarButton, FountainToolbarGroup, useFountainState, type FountainEditorHandle } from 'fountainjs-editor/react';
import { createPortal } from 'react-dom';
import { FountainIntegrityInspector } from 'fountainjs-editor/react/integrity';
import { checkIllustration } from './book-images';
import { chapterFootnotes } from './publication-footnotes';
import { manuscriptLength } from './manuscript-body';
import { ChartSettings } from './ChartSettings';
import { ChapterLink } from './ChapterLink';
import { usesBodyHeading, type Book, type BookSection } from './project';
import { breakAtCursor, canBreakAtCursor } from './page-break';
import { Equation } from './Equation';
import { ParagraphSpacing } from './ParagraphSpacing';
import { BookObjectHandles } from './BookObjectHandles';

const readIllustration: ImageUploadHandler = async (file, { signal }) =>
  checkIllustration(await imageFileToDataURL(file, undefined, signal), signal);

function referenceMarker(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest('a[role="doc-noteref"]')?.closest<HTMLElement>('[data-fountain-footnote-reference][data-fountain-path]')
    : undefined;
}

export function selectBookFootnoteReference(editor: Editor, id: string, index: number) {
  const state = editor.state;
  const references = inspectFootnotes(state.doc).references.filter(item => item.id === id);
  const target = references[index] ?? references[0];
  if (!target) return false;
  const caret = selectionAtPosition(state.doc, nodeRangeAtPath(state.doc, target.path).to);
  return state.selection.eq(caret) || editor.dispatch(state.createTransaction().setSelection(caret).setMeta('addToHistory', false));
}

interface ChapterNoteNavigation {
  labels: ReadonlyMap<string, string>;
  open(id: string, referenceIndex: number): boolean;
  isShared(id: string): boolean;
  returnTo?: { id: string; open: () => void };
}

export function BookWritingSurface({ spellcheck, editor, composer, chapterNotes, book, deleted, activeId }: {
  book: Book; deleted?: BookSection; activeId: string; spellcheck: boolean;
  editor: Editor;
  composer: RefObject<FountainEditorHandle | null>;
  chapterNotes: ChapterNoteNavigation;
}) {
  const { doc, selection } = useFountainState(editor)!;
  const wholeTable = selection.kind === 'node' && selection.nodeType === 'table';
  const table = getActiveTableCell(editor, wholeTable ? [...selection.nodePath, 0, 0] : undefined);
  const preference = table?.table.attrs.preferredWidth as { unit?: string; value?: number } | undefined;
  const tableWidth = preference?.unit === 'percent' ? preference.value : undefined;
  const chartAction = tableChartAction(editor);
  const chart = selectedChart(editor);
  const bodyTitle = selection.path[0] === 0 && usesBodyHeading(book.sections.find(section => section.id === activeId)!);
  // FountainEditor creates its view in a passive effect. Update that view
  // in place so changing a preference keeps the selection and scroll position.
  useEffect(() => {
    const dom = composer.current?.view?.dom;
    if (dom) dom.spellcheck = spellcheck;
  }, [composer, editor, spellcheck]);
  const [inspecting, setInspecting] = useState(false);
  const toolbarId = useId();
  const dock = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(() => {
    try { return sessionStorage.getItem('book-studio-toolbar') !== 'collapsed'; }
    catch { return true; }
  });
  useLayoutEffect(() => {
    const bar = dock.current!;
    // The document scrolls, not the manuscript. Both browser caret navigation
    // and EditorView read the scroll padding of the actual scroll container.
    const owner = bar.ownerDocument;
    const root = owner.documentElement;
    let height = bar.offsetHeight;
    const measure = () => {
      const previous = height;
      height = bar.offsetHeight;
      root.style.setProperty('--book-toolbar-height', height + 'px');
      // Expanding a pinned toolbar can cover a stationary caret. Only reveal
      // content newly covered by the bar, leaving a distant reading position alone.
      const view = composer.current?.view;
      if (height <= previous || !view || owner.activeElement !== view.dom) return;
      const native = owner.getSelection();
      if (!native?.rangeCount || !view.dom.contains(native.focusNode)) return;
      const caret = native.getRangeAt(0).getBoundingClientRect();
      const bounds = bar.getBoundingClientRect();
      if (caret.top >= bounds.top + previous && caret.top < bounds.bottom) view.scrollSelectionIntoView();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--book-toolbar-height');
    };
  }, [composer]);
  const [imageError, setImageError] = useState<string>();
  useEffect(() => {
    const dom = composer.current?.view?.dom;
    if (!dom) return;
    const onUpload = (event: Event) => {
      const { snapshot, task } = (event as CustomEvent<{ snapshot: ImageUploadSnapshot; task: ImageUploadTask }>).detail;
      if (snapshot.status !== 'failed') return;
      const help = snapshot.error instanceof RangeError
        ? 'Choose an image of 8 MiB or less.'
        : 'Check the image file and try again.';
      setImageError('Could not insert “' + snapshot.fileName + '”. ' + help + ' Any later files in this batch were skipped.');
      // Studio embeds local files. A fresh drop starts a new task, so release
      // the retry subscription for the failed paste or drop.
      task.cancel();
    };
    dom.addEventListener('fountain-image-upload', onUpload);
    return () => dom.removeEventListener('fountain-image-upload', onUpload);
  }, [composer, editor]);
  const footnotes = useMemo(() => inspectFootnotes(doc), [doc]);
  const labels = chapterNotes.labels;
  useEffect(() => {
    const view = composer.current?.view;
    if (!view) return;
    return view.addDOMProjection(() => {
      for (const marker of view.dom.querySelectorAll<HTMLElement>(
        '[data-fountain-footnote-reference],[data-fountain-footnote-definition]',
      )) {
        const id = marker.dataset.fountainFootnoteReference ?? marker.dataset.fountainFootnoteDefinition!;
        const label = labels.get(id);
        if (!label || marker.dataset.fountainFootnoteNumber === label) continue;
        marker.dataset.fountainFootnoteNumber = label;
        const link = marker.dataset.fountainFootnoteReference && marker.querySelector('a[role="doc-noteref"]');
        if (link) link.textContent = label;
        (link || marker).setAttribute('aria-label', 'Footnote ' + label);
      }
    });
  }, [composer, editor, labels]);
  const caret = selection.isCollapsed && (selection.kind === 'text' && selection.path.length
    ? textPointToPosition(doc, selection.path, selection.from)
    : selection.kind === 'range' ? selection.anchor : undefined);
  const reference = selection.kind === 'node' && selection.nodeType === 'footnote_reference'
    ? footnotes.references.find(item => item.path.join('.') === selection.nodePath.join('.'))
    : typeof caret === 'number' ? footnotes.references.find(item => {
      if (item.path[0] !== selection.path[0]) return false;
      const range = nodeRangeAtPath(doc, item.path);
      return caret === range.from || caret === range.to;
    }) : undefined;
  const definition = footnotes.definitions.find(item => item.path.length === 1 && item.path[0] === selection.path[0]);
  const active = reference ?? definition;
  const destinations = reference && !footnotes.definitions.some(note => note.id === reference.id)
    ? book.sections.filter(section => section.id !== activeId && chapterFootnotes(section).definitions.has(reference.id)).length
    : 1;
  const needsRepair = destinations !== 1;
  const controls = useRef<HTMLDivElement>(null);
  const activePath = active?.path.join('.');
  useLayoutEffect(() => {
    const view = composer.current?.view;
    if (!view || !controls.current || !activePath) return;
    // The sticky controls mount after the editor initially reveals the caret.
    // Account for their actual height, including wrapped buttons on mobile.
    const marker = view.dom.querySelector<HTMLElement>(`[data-fountain-path="${activePath}"]`);
    if (!marker) return;
    const target = marker.querySelector('p') ?? marker;
    const bounds = target.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > controls.current.getBoundingClientRect().top) {
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [activePath, composer, editor]);
  const returnTo = useRef<{ id: string; index: number } | undefined>(undefined);
  const [notice, setNotice] = useState<{ doc: typeof doc; message: string }>();
  const report = (message: string) => setNotice({ doc: editor.state.doc, message });
  const focusEditor = () => {
    composer.current?.focus();
    composer.current?.view?.scrollSelectionIntoView();
  };
  const selectTable = (path: readonly number[]) => {
    if (selectNode(editor, path)) composer.current?.view?.dom.focus({ preventScroll: true });
  };

  const editNote = (id: string, index = 0) => {
    if (!selectFootnoteDefinition(editor, id)) {
      if (chapterNotes.open(id, index)) return;
      const marker = footnotes.references.filter(item => item.id === id)[index];
      if (marker && !footnotes.definitions.some(item => item.id === id)) {
        selectNode(editor, marker.path);
        focusEditor();
      } else report('This footnote has no editable text.');
      return;
    }
    returnTo.current = { id, index };
    setNotice(undefined);
    focusEditor();
  };

  const replaceNote = () => {
    if (!reference || !needsRepair || !editor.editable || editor.state.doc !== doc) return;
    // Retarget this occurrence only. Other chapters, including the recovery
    // copy of a deleted chapter, may still own the original ID.
    const id = crypto.randomUUID();
    const { schema } = editor.state;
    const note = schema.node('footnote_definition', { id }, [schema.node('paragraph', {}, [schema.text('')])]);
    // Keep the trailing notes in first-reference order even when the author
    // repairs markers backwards. Leave in-body notes and prose in place.
    const end = manuscriptLength(doc);
    let position = end;
    while (position && doc.child(position - 1).type.name === 'footnote_definition') position--;
    const preceding = new Set(footnotes.references.slice(0, footnotes.references.indexOf(reference)).map(item => item.id));
    while (position < end && preceding.has(String(doc.child(position).attrs.id))) position++;
    const transaction = editor.state.createTransaction()
      .setNodeAttrs(reference.path, { id })
      .replace(position, position, [note])
      .setSelection(Selection.cursor([position, 0, 0], 0));
    if (!editor.dispatch(transaction)) {
      report('Could not create a replacement footnote.');
      return;
    }
    returnTo.current = { id, index: 0 };
    focusEditor();
  };

  const addNote = () => {
    const state = editor.state;
    const text = state.selection.kind === 'text' ? state.selection
      : state.selection.kind === 'range' ? state.selection.textSelection : undefined;
    const block = text && state.doc.content[text.endPath[0]];
    if (!text || !block || ['footnote_definition', 'page_header', 'page_footer'].includes(block.type.name)) {
      report('Place the cursor in the manuscript text to insert a footnote.');
      return;
    }
    // Anchor at the right edge of the range so adding a citation preserves the selected words.
    const cursor = Selection.cursor(text.endPath, text.to);
    const id = crypto.randomUUID();
    if ((!state.selection.eq(cursor) && !editor.dispatch(state.createTransaction().setSelection(cursor).setMeta('addToHistory', false)))
      || !insertFootnote(editor, { id, otherSections: book.sections.filter(section => section.id !== activeId).map(chapterFootnotes) })) {
      const current = editor.state;
      if (current.doc === state.doc && !current.selection.eq(state.selection)) {
        editor.dispatch(current.createTransaction().setSelection(state.selection).setMeta('addToHistory', false));
      }
      report('Could not insert the footnote. Check that each marker has one note and each note has a reference.');
      return;
    }
    editNote(id);
  };

  const returnToReference = (id: string) => {
    const saved = returnTo.current;
    return selectBookFootnoteReference(editor, id, saved?.id === id ? saved.index : 0);
  };
  const externalReturn = definition && returnTo.current?.id !== definition.id
    && chapterNotes.returnTo?.id === definition.id ? chapterNotes.returnTo : undefined;

  const activateReference = (event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) => {
    const marker = referenceMarker(event.target);
    const id = marker?.dataset.fountainFootnoteReference;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    const index = footnotes.references.filter(item => item.id === id)
      .findIndex(item => item.path.join('.') === marker.dataset.fountainPath);
    editNote(id, Math.max(0, index));
  };

  return <div onPointerDownCapture={event => {
    if (event.button !== 0 || !referenceMarker(event.target)) return;
    // The editor selects ordinary atoms on pointer down. The link owns this
    // gesture so selecting its atom cannot move the link before it is clicked.
    event.stopPropagation();
    if (event.pointerType !== 'touch') event.preventDefault();
  }} onClick={activateReference} onKeyDownCapture={event => {
    if (event.key === 'Enter') activateReference(event);
  }}>
    <section className="fountain-composer">
      <div ref={dock} className="book-toolbar-dock" dir="ltr" lang="en">
        <button type="button" className="book-toolbar-toggle" aria-controls={toolbarId} aria-expanded={expanded}
          aria-label={expanded ? 'Collapse formatting toolbar' : 'Show formatting toolbar'}
          title={expanded ? 'Collapse formatting toolbar' : 'Show formatting toolbar'}
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            setExpanded(!expanded);
            try { sessionStorage.setItem('book-studio-toolbar', expanded ? 'collapsed' : 'expanded'); }
            catch { /* The control also works without session storage. */ }
          }}>
          {!expanded && 'Show toolbar'}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d={expanded ? 'M3 10l5-5 5 5' : 'M3 6l5 5 5-5'} />
          </svg>
        </button>
        <div id={toolbarId} hidden={!expanded} className="book-toolbar-controls">
        <FountainToolbar editor={editor} imageUpload={readIllustration} lang="en" dir="ltr"
          groups={['history', 'block-types', 'alignment', 'marks', 'insert', 'table']}
          extraActions={<>
          {/* Match the contextual table menu's footprint even before the
              first click. Changing toolbar height can retarget a double click. */}
          <span className="book-table-slot" aria-hidden="true" />
          <FountainToolbarGroup label="Table layout" className="book-table-tools">
            <FountainToolbarButton label="Select table" disabled={!table} active={wholeTable}
              onAction={() => { if (table) selectTable(table.tablePath); }} />
            <FountainToolbarButton label="Select all cells" disabled={!table} onAction={() => {
              if (!table) return;
              const first = table.map.cellAt(0, 0);
              const last = table.map.cellAt(table.map.height - 1, table.map.width - 1);
              if (first && last) editor.dispatch(editor.state.createTransaction()
                .setSelection(new CellSelection(doc, first.path, last.path)).setMeta('addToHistory', false));
              focusEditor();
            }} />
            <FountainToolbarButton label="Compact rows" title="Clear fixed row heights and reduce vertical padding"
              disabled={!table} onAction={() => { compactTableRows(editor); focusEditor(); }} />
            <select aria-label="Table alignment" disabled={!table} value={String(table?.table.attrs.placement ?? '')}
              onChange={event => {
                if (!table) return;
                setNodeAttributes(editor, table.tablePath, { placement: event.currentTarget.value || undefined, indentTwips: undefined });
                if (!wholeTable) focusEditor();
              }}>
              <option value="" disabled>Align table</option>
              <option value="left">Left</option><option value="center">Center table</option><option value="right">Right</option>
            </select>
            <select aria-label="Table width" disabled={!table} value={tableWidth ?? ''}
              onChange={event => {
                if (!table) return;
                setNodeAttributes(editor, table.tablePath, { preferredWidth: { unit: 'percent', value: Number(event.currentTarget.value) }, indentTwips: undefined });
                if (!wholeTable) focusEditor();
              }}>
              <option value="" disabled>Table width</option>
              {tableWidth !== undefined && ![50, 75, 100].includes(tableWidth) && <option value={tableWidth}>{Math.round(tableWidth * 10) / 10}%</option>}
              <option value="50">50%</option><option value="75">75%</option><option value="100">Fit page</option>
            </select>
          </FountainToolbarGroup>
          <FountainToolbarGroup label="Chart" className="book-chart-tools">
            <FountainToolbarButton label={chartAction === 'unwrap' ? 'Keep as table' : 'Chart this table'}
              disabled={!chartAction} title={chartAction ? (chart ? 'Keep as table' : 'Chart this table') : 'Select a table to create a chart'}
              onAction={() => { if (toggleTableChart(editor)) focusEditor(); else report('This table cannot be converted here.'); }} />
            <select aria-label="Chart type" disabled={!chart} value={String(chart?.attrs.kind ?? 'bar')}
              onChange={event => {
                setChartType(editor, event.currentTarget.value as ChartType);
                focusEditor();
              }}>
              <option value="bar">Bar chart</option>
              <option value="column">Column chart</option>
              <option value="line">Line chart</option>
              <option value="pie">Pie chart</option>
            </select>
            <ChartSettings editor={editor} chart={chart} focusEditor={focusEditor} />
          </FountainToolbarGroup>
          {selection.kind === 'node' && selection.nodeType === 'image_super' &&
            <FountainToolbarButton label="Auto height" title="Restore the image’s original proportions at this width"
              onAction={() => setNodeAttributes(editor, selection.nodePath, { height: 'auto' })} />}
          <ChapterLink editor={editor} book={book} deleted={deleted} activeId={activeId} focusEditor={focusEditor} />
          <ParagraphSpacing editor={editor} focusEditor={focusEditor} />
          <Equation editor={editor} focusEditor={focusEditor} />
          <FountainToolbarButton actionId="inspect-text" label="Inspect text" aria-haspopup="dialog"
            title="Inspect Unicode, reveal invisible characters or review cleanup" onAction={() => setInspecting(true)} />
          <FountainToolbarButton actionId="page-break-at-cursor" label="Start new page here" aria-keyshortcuts="Control+Enter Meta+Enter"
            title="Start a new page at the cursor (Ctrl+Enter or Command+Enter)" disabled={!canBreakAtCursor(editor, bodyTitle)}
            onAction={() => { if (breakAtCursor(editor, bodyTitle)) focusEditor(); }} />
          <FountainToolbarButton actionId="insert-page-break" label="Insert page break"
            title="Insert a page break after this block" onAction={() => insertPageBreak(editor)} />
          <FountainToolbarGroup label="Footnotes">
            <FountainToolbarButton actionId="insert-footnote" label="Insert footnote" onAction={addNote} />
          </FountainToolbarGroup>
          </>} />
        </div>
      </div>
      <FountainEditor ref={composer} editor={editor} imageUpload={readIllustration}
        ariaLabel="Manuscript text" placeholder="Start writing…" />
      <BookObjectHandles editor={editor} activeTable={table?.tablePath.join('.')} selectTable={selectTable} />
    </section>
    {inspecting && createPortal(<dialog className="book-integrity" aria-label="Inspect manuscript text"
      ref={node => { if (node && !node.open) node.showModal(); }}
      onClose={() => {
        setInspecting(false);
        // Let the browser finish restoring native dialog focus before
        // returning the selection to the same mounted manuscript.
        const view = composer.current?.view;
        requestAnimationFrame(() => {
          if (view && view === composer.current?.view) focusEditor();
        });
      }}>
      <FountainIntegrityInspector editor={editor} />
      <form method="dialog"><button className="primary" type="submit">Back to writing</button></form>
    </dialog>, document.body)}
    {imageError && <div className="book-image-error notice">
      <span role="alert">{imageError}</span>
      <button type="button" onClick={() => { setImageError(undefined); focusEditor(); }}>Dismiss</button>
    </div>}
    {active && <div ref={controls} className="book-footnote-actions" role="group" aria-label="Current footnote">
      {needsRepair && <>
        <span>{destinations ? 'Multiple notes match this marker.' : 'This marker has no note.'}</span>
        <FountainToolbarButton label="Write note for this marker" onAction={replaceNote} />
      </>}
      {reference && !needsRepair && <FountainToolbarButton label="Edit footnote" onAction={() => {
        editNote(reference.id, footnotes.references.filter(item => item.id === reference.id).indexOf(reference));
      }} />}
      {definition && (externalReturn || footnotes.references.some(item => item.id === definition.id)) &&
        <FountainToolbarButton label="Back to reference" onAction={() => {
          if (externalReturn) externalReturn.open();
          else if (returnToReference(definition.id)) focusEditor();
        }} />}
      {!chapterNotes.isShared(active.id) && <FountainToolbarButton label="Remove footnote" title="Remove the footnote and all of its references" onAction={() => {
        if (definition) returnToReference(active.id);
        if (removeFootnote(editor, active.id)) {
          report('Footnote and its references removed. Undo restores them.');
          focusEditor();
        } else report('Could not remove this footnote.');
      }} />}
    </div>}
    <p className="footnote-notice" role="status">{notice?.doc === doc ? notice.message : ''}</p>
  </div>;
}
