import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getActiveMath, insertInlineMath, insertMathBlock, setMathSource, type Editor } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { renderEquation } from './project';

export function Equation({ editor, focusEditor }: { editor: Editor; focusEditor: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const applied = useRef<typeof editor.state | undefined>(undefined);
  const [draft, setDraft] = useState<typeof editor.state>();
  const [source, setSource] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<ReturnType<typeof getActiveMath>>(null);
  const selected = getActiveMath(editor);
  const title = editing ? 'Edit equation' : 'Insert equation';
  const original = String(editing?.node.attrs.latex ?? '');
  const originalLabel = String(editing?.node.attrs.ariaLabel ?? '');
  const changed = source !== original;
  const [display, setDisplay] = useState(false);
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
    setSource(String(active?.node.attrs.latex ?? ''));
    setDescription(String(active?.node.attrs.ariaLabel ?? ''));
    setError('');
    setDisplay(active?.displayMode ?? !(state.selection.kind === 'text' && state.selection.isSingleText && state.selection.isCollapsed));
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
        if (editing) {
          if ((!changed && description === originalLabel) || setMathSource(editor, source, description, editing.path)) finish();
          else setError('Could not update this equation. Check the source and description.');
          return;
        }
        if ((display ? insertMathBlock : insertInlineMath)(editor, source, description)) finish();
        else setError('Cannot insert here. Place the cursor in a paragraph and try again.');
      }}>
        <h2>{title}</h2>
        <label>LaTeX source<textarea autoFocus rows={3} maxLength={20000} spellCheck={false} placeholder="\sqrt{x}"
          value={source} onChange={event => setSource(event.target.value)} /></label>
        <div className="equation-preview" ref={preview} />
        {!editing && <label>Placement<select value={display ? 'block' : 'inline'} onChange={event => setDisplay(event.target.value === 'block')}>
          <option value="inline" disabled={!inline}>Inline at cursor</option>
          <option value="block">Separate line after this block</option>
        </select></label>}
        <label>Description (optional)<input name="description" maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} /></label>
        {editing && changed && originalLabel && description === originalLabel &&
          <p role="status">Check that the description still matches the updated equation.</p>}
        {!editing && <p>Select an equation and choose Edit equation to change its source or description.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={!source.trim()}>{editing ? 'Save equation' : title}</button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}
