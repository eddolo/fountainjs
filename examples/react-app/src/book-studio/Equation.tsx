import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MAX_MATH_SOURCE_LENGTH, NodeSelection, Selection, nodeRangeAtPath, type EditorState, getActiveMath, insertInlineMath, insertMathBlock, setMathSource, type Editor } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { renderEquation } from './project';

// Only offer replacement when every selected unit is plain source.
function selectedTeX({ selection, schema, doc }: EditorState) {
  const text = selection.kind === 'range' ? selection.textSelection : selection.kind === 'text' ? selection : null;
  if (!text?.isSingleText || text.isCollapsed || text.path.length < 2 || text.to - text.from > MAX_MATH_SOURCE_LENGTH) return;
  const parent = text.path.slice(0, -1).reduce((node, index) => node.child(index), doc);
  if (parent.type.name !== 'paragraph') return;
  const leaf = parent.child(text.path.at(-1)!);
  if (!leaf.isText || !leaf.eq(schema.text(leaf.text!))) return;
  if (selection.kind === 'range') {
    const { from } = nodeRangeAtPath(doc, text.path);
    if (selection.structuralFrom !== from + text.from || selection.structuralTo !== from + text.to) return;
  }
  const source = leaf.text!.slice(text.from, text.to);
  if (!source.trim() || source.includes('\0')) return;
  const whole = text.path.length === 2 && source === leaf.text && parent.eq(schema.node('paragraph', { layout: parent.attrs.layout }, [leaf]));
  return { source, text, whole, layout: parent.attrs.layout };
}

type Placement = 'inline' | 'block' | 'replace';

export function Equation({ editor, focusEditor }: { editor: Editor; focusEditor: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const applied = useRef<typeof editor.state | undefined>(undefined);
  const [draft, setDraft] = useState<typeof editor.state>();
  const [source, setSource] = useState('');
  const [asText, setAsText] = useState(false);
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<ReturnType<typeof getActiveMath>>(null);
  const selected = getActiveMath(editor);
  const title = editing ? 'Edit equation' : 'Insert equation';
  const original = String(editing?.node.attrs.latex ?? '');
  const originalLabel = String(editing?.node.attrs.ariaLabel ?? '');
  const changed = source !== original;
  const [placement, setPlacement] = useState<Placement>('inline');
  const [conversion, setConversion] = useState<ReturnType<typeof selectedTeX>>();
  const display = placement !== 'inline';
  const [error, setError] = useState('');
  const inline = draft?.selection.kind === 'text' && draft.selection.isSingleText && draft.selection.isCollapsed;

  useLayoutEffect(() => {
    if (!draft || !dialog.current || !preview.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    const target = preview.current;
    target.replaceChildren();
    if (!source.trim()) return;
    try {
      target.append(renderEquation(source, { displayMode: display, document }));
    } catch {
      target.textContent = 'Preview unavailable. Check the LaTeX or keep it as source.';
    }
  }, [draft, source, display]);

  function open(mode: 'insert' | 'edit') {
    const active = mode === 'edit' ? getActiveMath(editor) : null;
    if (mode === 'edit' && !active) return;
    const state = editor.state;
    applied.current = undefined;
    setDraft(state);
    setEditing(active);
    setAsText(false);
    const selected = active ? undefined : selectedTeX(state);
    setConversion(selected);
    setSource(String(active?.node.attrs.latex ?? selected?.source ?? ''));
    setDescription(String(active?.node.attrs.ariaLabel ?? ''));
    setError('');
    const atCursor = state.selection.kind === 'text' && state.selection.isSingleText && state.selection.isCollapsed;
    setPlacement((active ? active.displayMode : !selected && !atCursor) ? 'block' : 'inline');
  }

  function replaceWithSource() {
    if (!draft || !editing || !editor.editable) return false;
    const { path, node, displayMode } = editing;
    const text = draft.schema.text(source, node.marks);
    const replacement = displayMode
      ? draft.schema.node('paragraph', { layout: node.attrs.layout }, [text])
      : text;
    const target = displayMode ? [...path, 0] : path;
    const transaction = editor.createTransaction().replaceNode(path, [replacement]);
    transaction.setSelection(Selection.range(target, 0, target, source.length));
    return editor.dispatch(transaction);
  }

  function finish() {
    applied.current = editor.state;
    dialog.current?.close();
  }

  function close() {
    // Native dialog focus restoration can collapse the browser selection
    // at the start of the manuscript before the close event runs.
    const snapshot = applied.current ?? draft;
    const { state } = editor;
    if (snapshot?.doc === state.doc && !snapshot.selection.eq(state.selection)) {
      editor.dispatch(state.createTransaction().setSelection(snapshot.selection).setMeta('addToHistory', false));
    }
    applied.current = undefined;
    setDraft(undefined);
    focusEditor();
  }

  return <>
    <FountainToolbarButton actionId="insert-equation" label="Equation" aria-haspopup="dialog" onAction={() => open('insert')} />
    {selected && <FountainToolbarButton actionId="edit-equation" label="Edit equation" aria-haspopup="dialog"
      onAction={() => open('edit')} />}
    {draft && createPortal(<dialog className="paragraph-spacing-dialog book-equation" ref={dialog} aria-label={title}
      onClose={close}>
      <form onSubmit={event => {
        event.preventDefault();
        if (draft.doc !== editor.state.doc || !draft.selection.eq(editor.state.selection) || editor.state.selection.kind === 'all') {
          setError('Close this window and place the cursor where you want the equation.');
          return;
        }
        if (editing && asText) {
          if (replaceWithSource()) finish();
          else setError('Could not replace this equation with text.');
          return;
        }
        if (editing) {
          if ((!changed && description === originalLabel) || setMathSource(editor, source, description, editing.path)) finish();
          else setError('Could not update this equation. Check the source and description.');
          return;
        }
        if (conversion && placement === 'replace' && conversion.whole && editor.editable) {
          const path = conversion.text.path.slice(0, -1);
          const math = draft.schema.node('math_block', { latex: source, ariaLabel: description, layout: conversion.layout });
          const transaction = editor.createTransaction().replaceNode(path, [math]);
          transaction.setSelection(new NodeSelection(transaction.doc, path));
          if (editor.dispatch(transaction)) finish();
          else setError('Could not replace the paragraph.');
          return;
        }
        if (conversion && !display && draft.selection.kind === 'range') {
          // The inline command expects an ordered text selection, including
          // when the browser selection was drawn from right to left.
          editor.dispatch(editor.createTransaction().setSelection(conversion.text).setMeta('addToHistory', false));
          if (editor.state.doc !== draft.doc || !editor.state.selection.eq(conversion.text)) {
            setError('Could not select the original text.');
            return;
          }
        }
        if ((display ? insertMathBlock : insertInlineMath)(editor, source, description)) finish();
        else setError('Cannot insert here. Place the cursor in a paragraph and try again.');
      }}>
        <h2>{title}</h2>
        <label>LaTeX source<textarea autoFocus rows={3} maxLength={MAX_MATH_SOURCE_LENGTH} spellCheck={false} placeholder="\sqrt{x}"
          value={source} onChange={event => setSource(event.target.value)} /></label>
        <div className="equation-preview" ref={preview} />
        {!editing && <label>Placement<select value={placement} onChange={event => setPlacement(event.target.value as Placement)}>
          <option value="inline" disabled={!inline && !conversion}>{conversion ? 'Replace selected text inline' : 'Inline at cursor'}</option>
          {conversion?.whole && <option value="replace">Replace paragraph with display equation</option>}
          <option value="block">{conversion ? 'Keep text and add equation below' : 'Separate line after this block'}</option>
        </select></label>}
        {editing && <label>Format<select value={asText ? 'text' : 'math'} onChange={event => setAsText(event.target.value === 'text')}>
          <option value="math">Rendered equation</option>
          <option value="text">Editable LaTeX text</option>
        </select></label>}
        {asText && <p role="status">The source above will replace the equation as {editing?.displayMode ? 'a paragraph' : 'inline text'}.
          Plain text drops the equation description and any imported math structure. Undo restores the equation.</p>}
        {!asText && <label>Description (optional)<input name="description" maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} /></label>}
        {editing && !asText && changed && originalLabel && description === originalLabel &&
          <p role="status">Check that the description still matches the updated equation.</p>}
        {conversion && !editing && <p>{placement === 'block' ? 'The selected text stays in the manuscript.'
          : 'The equation will replace the selected text. Undo restores the source.'}</p>}
        {!editing && !conversion && <p>Select an equation and choose Edit equation to change its source or description.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={!source.trim() || source.includes('\0') || source.length > MAX_MATH_SOURCE_LENGTH}>
            {asText ? 'Replace with text' : editing ? 'Save equation' : conversion && placement !== 'block' ? 'Replace selection' : title}
          </button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}
