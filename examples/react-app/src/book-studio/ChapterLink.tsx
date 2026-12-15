import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReplaceNodeStep, Selection, editLink, getActiveLink, removeLink, type Editor, type EditorState, type ActiveLink } from 'fountainjs-editor';
import { FountainToolbarButton } from 'fountainjs-editor/react';
import { bookmarkContainer, chapterLinkChoices } from './chapter-links';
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
    const heading = draft?.choices.headings.get(destination) ?? draft?.choices.paragraphs.get(destination);
    if ((!section && !heading) || !restore() || !editLink(editor, '#' + destination, {
      target: '_self', text: heading?.title || section?.title.trim() || 'Untitled', title: draft?.active?.title,
    })) {
      setError('Could not apply this link. Check the manuscript selection and try again.');
      return;
    }
    dialog.current?.close();
  }
  const caret = draft?.state.selection;
  const path = caret?.kind === 'text' && caret.isCollapsed && caret.path.length >= 2 ? caret.path : undefined;
  const parentPath = path?.slice(0, -1);
  const block = parentPath?.reduce<EditorState['doc'] | undefined>((node, index) =>
    node && bookmarkContainer(node.type.name) ? node.content[index] : undefined, draft?.state.doc);
  const atHeading = block?.type.name === 'heading';
  const canBookmark = (atHeading || block?.type.name === 'paragraph') && block.textContent.trim() &&
    !book.sections.find(section => section.id === activeId)?.titlePage;
  const bookmarked = block?.content[0]?.type.name === 'html_anchor' &&
    draft?.choices.headings.has(String(block.content[0].attrs.id));
  const duplicate = block?.content.findIndex(node => node.type.name === 'html_anchor' && !node.childCount &&
    typeof node.attrs.id === 'string' && draft?.choices.duplicates.has(node.attrs.id)) ?? -1;
  const blockName = atHeading ? 'heading' : 'paragraph';
  function bookmarkBlock() {
    const id = draft?.choices.nextBookmark;
    if (!block || !path || !parentPath || !id || !caret || !restore() || !editor.editable) return;
    const content = [...block.content];
    if (duplicate >= 0) {
      const anchor = content[duplicate];
      const attrs = anchor.attrs;
      content[duplicate] = anchor.withAttrs({ ...attrs, id, name: attrs.name === attrs.id ? id : attrs.name });
    } else content.unshift(editor.state.schema.node('html_anchor', { id }));
    const transaction = editor.state.createTransaction()
      .step(new ReplaceNodeStep(parentPath, [block.copy(content)]))
      .setSelection(Selection.cursor([...parentPath, path.at(-1)! + Number(duplicate < 0)], caret.from));
    if (editor.dispatch(transaction)) dialog.current?.close();
    else setError('Could not bookmark this ' + blockName + '.');
  }
  const image = draft?.state.selection.kind === 'node' && draft.state.selection.nodeType === 'inline_image';
  return <>
    <FountainToolbarButton actionId="chapter-link" label="Link to chapter" aria-haspopup="dialog" onAction={open} />
    {draft && createPortal(<dialog ref={dialog} className="paper-settings-dialog paragraph-spacing-dialog"
      aria-labelledby={title} onClose={() => { restore(); setDraft(undefined); focusEditor(); }}>
      <h2 id={title}>Link to chapter</h2>
      <form onSubmit={event => { event.preventDefault(); apply(); }}>
        {draft.choices.hint && <p>{draft.choices.hint}</p>}
        {canBookmark && duplicate >= 0 && <>
          <p>This bookmark is shared by multiple destinations. Existing links will keep pointing to the old bookmark. Review those links before publishing.</p>
          <button type="button" disabled={!draft.choices.nextBookmark} onClick={bookmarkBlock}>Give this {blockName} a new bookmark</button>
        </>}
        {canBookmark && atHeading && duplicate < 0 && (bookmarked ? <p>This heading is available as a link destination.</p> :
          <button type="button" disabled={!draft.choices.nextBookmark} onClick={bookmarkBlock}>Bookmark this heading</button>)}
        {!draft.choices.destinations.size && !draft.choices.headings.size && !draft.choices.paragraphs.size ? <p>No destinations yet. Bookmark a heading or add another section.</p>
          : <><p>{image ? 'Use the selected image as the chapter link.' : draft.state.selection.isCollapsed
            ? draft.choices.hint ? 'Choose a new destination or remove the link to keep just the text.'
              : draft.active ? 'Change the destination and keep the current link text.' : 'Insert the destination title at the cursor.'
            : 'Use the selected words as the link text.'}</p>
          <label>Destination
            <select required value={destination} onChange={event => setDestination(event.target.value)}>
              <option value="">Choose a destination</option>
              {inReadingOrder(book).map((section, index) => draft.choices.destinations.has(section.id) &&
                <option key={section.id} value={draft.choices.destinations.get(section.id)}>{index + 1}. {section.title || 'Untitled'}</option>)}
              {!!draft.choices.headings.size && <optgroup label="Bookmarked headings">
                {[...draft.choices.headings].map(([id, heading]) => <option key={id} value={id}>{heading.label}</option>)}
              </optgroup>}
              {!!draft.choices.paragraphs.size && <optgroup label="Bookmarked paragraphs">
                {[...draft.choices.paragraphs].map(([id, paragraph]) => <option key={id} value={id}>{paragraph.label}</option>)}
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
