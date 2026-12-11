import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { nodeRangeAtPath, Selection, selectionAtPosition, textPointToPosition, type Editor } from 'fountainjs-editor';
import { inspectFootnotes, insertFootnote, insertPageBreak, removeFootnote, selectFootnoteDefinition } from 'fountainjs-editor/pages';
import { FountainComposer, FountainToolbarButton, FountainToolbarGroup, useFountainState, type FountainEditorHandle } from 'fountainjs-editor/react';
import { ParagraphSpacing } from './ParagraphSpacing';

function referenceMarker(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest('a[role="doc-noteref"]')?.closest<HTMLElement>('[data-fountain-footnote-reference][data-fountain-path]')
    : undefined;
}

export function BookWritingSurface({ editor, composer }: { editor: Editor; composer: RefObject<FountainEditorHandle | null> }) {
  const { doc, selection } = useFountainState(editor)!;
  const footnotes = useMemo(() => inspectFootnotes(doc), [doc]);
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
  const returnTo = useRef<{ id: string; index: number } | undefined>(undefined);
  const [notice, setNotice] = useState<{ doc: typeof doc; message: string }>();
  const report = (message: string) => setNotice({ doc: editor.state.doc, message });
  const focusEditor = () => {
    composer.current?.focus();
    composer.current?.view?.scrollSelectionIntoView();
  };

  const editNote = (id: string, index = 0) => {
    if (!selectFootnoteDefinition(editor, id)) {
      report('This footnote has no editable text.');
      return;
    }
    returnTo.current = { id, index };
    setNotice(undefined);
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
      || !insertFootnote(editor, { id })) {
      const current = editor.state;
      if (current.doc === state.doc && !current.selection.eq(state.selection)) {
        editor.dispatch(current.createTransaction().setSelection(state.selection).setMeta('addToHistory', false));
      }
      report('Could not insert the footnote. Check that any existing notes in this chapter have a reference.');
      return;
    }
    editNote(id);
  };

  const returnToReference = (id: string) => {
    const references = footnotes.references.filter(item => item.id === id);
    const saved = returnTo.current;
    const target = references[saved?.id === id ? saved.index : 0] ?? references[0];
    if (!target) return false;
    const state = editor.state;
    const caret = selectionAtPosition(state.doc, nodeRangeAtPath(state.doc, target.path).to);
    return editor.dispatch(state.createTransaction().setSelection(caret).setMeta('addToHistory', false));
  };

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
    <FountainComposer
      ref={composer}
      editor={editor}
      ariaLabel="Manuscript text"
      placeholder="Start writing…"
      toolbarProps={{
        lang: 'en',
        dir: 'ltr',
        groups: ['history', 'block-types', 'marks', 'alignment', 'insert', 'table'],
        extraActions: <>
          <ParagraphSpacing editor={editor} focusEditor={focusEditor} />
          <FountainToolbarButton actionId="insert-page-break" label="Insert page break"
            title="Insert a page break after this block" onAction={() => insertPageBreak(editor)} />
          <FountainToolbarGroup label="Footnotes">
            <FountainToolbarButton actionId="insert-footnote" label="Insert footnote" onAction={addNote} />
          </FountainToolbarGroup>
        </>,
      }}
    />
    {active && <div className="book-footnote-actions" role="group" aria-label="Current footnote">
      {reference && <FountainToolbarButton label="Edit footnote" onAction={() => {
        editNote(reference.id, footnotes.references.filter(item => item.id === reference.id).indexOf(reference));
      }} />}
      {definition && footnotes.references.some(item => item.id === definition.id) &&
        <FountainToolbarButton label="Back to reference" onAction={() => {
          if (returnToReference(definition.id)) focusEditor();
        }} />}
      <FountainToolbarButton label="Remove footnote" title="Remove the footnote and all of its references" onAction={() => {
        if (definition) returnToReference(active.id);
        if (removeFootnote(editor, active.id)) {
          report('Footnote and its references removed. Undo restores them.');
          focusEditor();
        } else report('Could not remove this footnote.');
      }} />
    </div>}
    <p className="footnote-notice" role="status">{notice?.doc === doc ? notice.message : ''}</p>
  </div>;
}
