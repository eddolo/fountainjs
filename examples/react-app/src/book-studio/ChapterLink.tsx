import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { editLink, getActiveLink, removeLink, type Editor, type EditorState, type ActiveLink } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { chapterLinkChoices } from './chapter-links';
import { inReadingOrder, type Book } from './project';

export function ChapterLink({ editor, book, activeId, focusEditor }: {
  editor: Editor; book: Book; activeId: string; focusEditor: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState<{ state: EditorState; active: ActiveLink | null; hint: string; destinations: Map<string, string> }>();
  const [error, setError] = useState('');
  const [destination, setDestination] = useState('');
  useLayoutEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal();
  }, [draft]);
  function open() {
    const active = getActiveLink(editor);
    const existing = active?.href.startsWith('#') ? active.href.slice(1) : '';
    const { destinations, selected, hint } = chapterLinkChoices(book, activeId, existing);
    setDestination(selected);
    setError('');
    setDraft({ state: editor.state, active, destinations, hint });
  }
  function restore() {
    if (!draft || draft.state.doc !== editor.state.doc) return false;
    const { selection } = draft.state;
    if (!selection.eq(editor.state.selection)) {
      editor.dispatch(editor.state.createTransaction().setSelection(selection).setMeta('addToHistory', false));
    }
    return selection.eq(editor.state.selection);
  }
  function unlink() {
    if (!restore() || !removeLink(editor)) {
      setError('Could not remove the link. Check the manuscript selection and try again.');
      return;
    }
    dialog.current?.close();
  }
  function apply() {
    const section = book.sections.find(item => draft?.destinations.get(item.id) === destination);
    if (!section || !restore() || !editLink(editor, '#' + destination, {
      target: '_self', text: section.title.trim() || 'Untitled', title: draft?.active?.title,
    })) {
      setError('Could not apply this link. Check the manuscript selection and try again.');
      return;
    }
    dialog.current?.close();
  }
  const image = draft?.state.selection.kind === 'node' && draft.state.selection.nodeType === 'inline_image';
  return <>
    <FountainToolbarButton actionId="chapter-link" label="Link to chapter" aria-haspopup="dialog" onAction={open} />
    {draft && createPortal(<dialog ref={dialog} className="paper-settings-dialog paragraph-spacing-dialog"
      aria-labelledby={title} onClose={() => { restore(); setDraft(undefined); focusEditor(); }}>
      <h2 id={title}>Link to chapter</h2>
      <form onSubmit={event => { event.preventDefault(); apply(); }}>
        {draft.hint && <p>{draft.hint}</p>}
        {!draft.destinations.size ? <p>No other sections are available. Add a chapter or front matter page to link to.</p>
          : <><p>{image ? 'Use the selected image as the chapter link.' : draft.state.selection.isCollapsed
            ? draft.hint ? 'Choose a new destination or remove the link to keep just the text.'
              : draft.active ? 'Change the destination and keep the current link text.' : 'Insert the section title at the cursor.'
            : 'Use the selected words as the link text.'}</p>
          <label>Destination
            <select required value={destination} onChange={event => setDestination(event.target.value)}>
              <option value="">Choose a section</option>
              {inReadingOrder(book).map((section, index) => draft.destinations.has(section.id) &&
                <option key={section.id} value={draft.destinations.get(section.id)}>{index + 1}. {section.title || 'Untitled'}</option>)}
            </select>
          </label></>}
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions" style={{ flexWrap: 'wrap' }}>
          {draft.active && (image || draft.state.selection.isCollapsed) && <button type="button" onClick={unlink}>Remove link</button>}
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={!destination}>Apply link</button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}
