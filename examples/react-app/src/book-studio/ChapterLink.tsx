import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReplaceNodeStep, Selection, editLink, getActiveLink, removeLink, type Editor, type EditorState, type ActiveLink } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { chapterLinkChoices } from './chapter-links';
import { inReadingOrder, type Book, type BookSection } from './project';

export function ChapterLink({ editor, book, deleted, activeId, focusEditor }: {
  editor: Editor; book: Book; deleted?: BookSection; activeId: string; focusEditor: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState<{ state: EditorState; active: ActiveLink | null; choices: ReturnType<typeof chapterLinkChoices> }>();
  const [error, setError] = useState('');
  const [destination, setDestination] = useState('');
  useLayoutEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal();
  }, [draft]);
  function open() {
    const active = getActiveLink(editor);
    const existing = active?.href.startsWith('#') ? active.href.slice(1) : '';
    const choices = chapterLinkChoices(book, activeId, existing, deleted);
    setDestination(choices.selected);
    setError('');
    setDraft({ state: editor.state, active, choices });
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
    const section = book.sections.find(item => draft?.choices.destinations.get(item.id) === destination);
    const heading = draft?.choices.headings.get(destination);
    if ((!section && !heading) || !restore() || !editLink(editor, '#' + destination, {
      target: '_self', text: heading?.title || section?.title.trim() || 'Untitled', title: draft?.active?.title,
    })) {
      setError('Could not apply this link. Check the manuscript selection and try again.');
      return;
    }
    dialog.current?.close();
  }
  const caret = draft?.state.selection;
  const path = caret?.kind === 'text' && caret.isCollapsed && caret.path.length === 2 ? caret.path : undefined;
  const block = path && draft?.state.doc.content[path[0]];
  const atHeading = block?.type.name === 'heading' && block.textContent.trim() &&
    !book.sections.find(section => section.id === activeId)?.titlePage;
  const bookmarked = block?.content[0]?.type.name === 'html_anchor' &&
    draft?.choices.headings.has(String(block.content[0].attrs.id));
  function bookmarkHeading() {
    const id = draft?.choices.nextBookmark;
    if (!block || !path || !id || !caret || !restore() || !editor.editable) return;
    const anchor = editor.state.schema.node('html_anchor', { id });
    const transaction = editor.state.createTransaction()
      .step(new ReplaceNodeStep([path[0]], [block.copy([anchor, ...block.content])]))
      .setSelection(Selection.cursor([path[0], path[1] + 1], caret.from));
    if (editor.dispatch(transaction)) dialog.current?.close();
    else setError('Could not bookmark this heading.');
  }
  const image = draft?.state.selection.kind === 'node' && draft.state.selection.nodeType === 'inline_image';
  return <>
    <FountainToolbarButton actionId="chapter-link" label="Link to chapter" aria-haspopup="dialog" onAction={open} />
    {draft && createPortal(<dialog ref={dialog} className="paper-settings-dialog paragraph-spacing-dialog"
      aria-labelledby={title} onClose={() => { restore(); setDraft(undefined); focusEditor(); }}>
      <h2 id={title}>Link to chapter</h2>
      <form onSubmit={event => { event.preventDefault(); apply(); }}>
        {draft.choices.hint && <p>{draft.choices.hint}</p>}
        {atHeading && (bookmarked ? <p>This heading is available as a link destination.</p> :
          <button type="button" disabled={!draft.choices.nextBookmark} onClick={bookmarkHeading}>Bookmark this heading</button>)}
        {!draft.choices.destinations.size && !draft.choices.headings.size ? <p>No destinations yet. Bookmark a heading or add another section.</p>
          : <><p>{image ? 'Use the selected image as the chapter link.' : draft.state.selection.isCollapsed
            ? draft.choices.hint ? 'Choose a new destination or remove the link to keep just the text.'
              : draft.active ? 'Change the destination and keep the current link text.' : 'Insert the destination title at the cursor.'
            : 'Use the selected words as the link text.'}</p>
          <label>Destination
            <select required value={destination} onChange={event => setDestination(event.target.value)}>
              <option value="">Choose a section or heading</option>
              {inReadingOrder(book).map((section, index) => draft.choices.destinations.has(section.id) &&
                <option key={section.id} value={draft.choices.destinations.get(section.id)}>{index + 1}. {section.title || 'Untitled'}</option>)}
              {!!draft.choices.headings.size && <optgroup label="Bookmarked headings">
                {[...draft.choices.headings].map(([id, heading]) => <option key={id} value={id}>{heading.label}</option>)}
              </optgroup>}
            </select>
          </label></>}
        {!atHeading && <details>
          <summary>How do I link to a heading?</summary>
          <p>Place the cursor in a heading, then choose Link to chapter → Bookmark this heading. Return here to choose it from Bookmarked headings.</p>
        </details>}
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
