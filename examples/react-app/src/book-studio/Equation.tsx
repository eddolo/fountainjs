import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { insertInlineMath, insertMathBlock, type Editor } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { renderEquation } from './project';

export function Equation({ editor, focusEditor }: { editor: Editor; focusEditor: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<typeof editor.state>();
  const [source, setSource] = useState('');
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
      target.textContent = 'Preview unavailable. Check the LaTeX or insert it as source.';
    }
  }, [draft, source, display]);

  return <>
    <FountainToolbarButton actionId="insert-equation" label="Equation" aria-haspopup="dialog" onAction={() => {
      const state = editor.state;
      setDraft(state);
      setSource('');
      setError('');
      setDisplay(!(state.selection.kind === 'text' && state.selection.isSingleText && state.selection.isCollapsed));
    }} />
    {draft && createPortal(<dialog className="paragraph-spacing-dialog book-equation" ref={dialog} aria-label="Insert equation"
      onClose={() => { setDraft(undefined); focusEditor(); }}>
      <form onSubmit={event => {
        event.preventDefault();
        if (draft.doc !== editor.state.doc || !draft.selection.eq(editor.state.selection) || editor.state.selection.kind === 'all') {
          setError('Close this window and place the cursor where you want the equation.');
          return;
        }
        const label = String(new FormData(event.currentTarget).get('description') ?? '');
        if ((display ? insertMathBlock : insertInlineMath)(editor, source, label)) dialog.current?.close();
        else setError('Cannot insert here. Place the cursor in a paragraph and try again.');
      }}>
        <h2>Insert equation</h2>
        <label>LaTeX source<textarea autoFocus rows={3} maxLength={20000} spellCheck={false} placeholder="\sqrt{x}"
          value={source} onChange={event => setSource(event.target.value)} /></label>
        <div className="equation-preview" ref={preview} />
        <label>Placement<select value={display ? 'block' : 'inline'} onChange={event => setDisplay(event.target.value === 'block')}>
          <option value="inline" disabled={!inline}>Inline at cursor</option>
          <option value="block">Separate line after this block</option>
        </select></label>
        <label>Description (optional)<input name="description" maxLength={1000} /></label>
        <p>Click an equation in the manuscript to edit its source.</p>
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={!source.trim()}>Insert equation</button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}
