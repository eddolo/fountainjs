import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContents, EPUBContentsEntry } from 'fountainjs-editor/epub';
import { linkedContents } from './book-contents';
import type { Book } from './project';

const clean = (value: string) => value.trim().replace(/\s+/gu, ' ');

export function ImportedContents({ book, apply }: { book: Book; apply: (contents: EPUBContents) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [view, setView] = useState<EPUBContents>();
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    if (view) dialog.current?.showModal();
  }, [view]);
  const destinations = useMemo(() => {
    const result = new Map<string, string>();
    if (!view) return result;
    for (const section of book.sections) {
      const visit = (node: NodeJSON) => {
        if (node.type === 'html_anchor' && typeof node.attrs?.id === 'string') result.set(node.attrs.id, section.title);
        node.content?.forEach(visit);
      };
      visit(section.body);
    }
    return result;
  }, [view, book.sections]);
  const fields = (entries: readonly EPUBContentsEntry[], prefix: string) => (
    <ol>{entries.map((entry, index) => {
      const key = prefix + (index + 1);
      return <li key={key}>
        <label>{entry.target ? 'Link' : 'Group'} {key}
          {entry.target && <span className="contents-destination"> → <bdi>{destinations.get(entry.target) || 'Destination unavailable'}</bdi></span>}
          <input name={key} required maxLength={512} defaultValue={entry.label} />
        </label>
        {!!entry.children.length && fields(entry.children, key + '.')}
      </li>;
    })}</ol>
  );
  return <>
    <button type="button" className="split-chapter" aria-haspopup="dialog" onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      setError('');
      setView(linkedContents(book));
    }}>Edit contents labels</button>
    <dialog ref={dialog} className="paper-settings-dialog contents-editor" aria-labelledby={heading} onClose={() => setView(undefined)}>
      <h2 id={heading}>Edit contents labels</h2>
      <p className="paper-settings-note">Listed in the imported order. Editing labels keeps the chapter headings and link destinations. Use Export EPUB if the original layout cannot preserve these changes.</p>
      {view && <form onInput={() => setError('')} onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const read = (key: string) => clean(String(data.get(key) ?? ''));
        for (const [key] of data) {
          const text = read(key);
          if (!text || /[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u.test(text)) {
            setError('Enter a readable label for every entry.');
            (form.elements.namedItem(key) as HTMLInputElement).focus();
            return;
          }
        }
        const update = (entries: readonly EPUBContentsEntry[], visible: readonly EPUBContentsEntry[], prefix: string): EPUBContentsEntry[] =>
          entries.map((entry, index) => {
            const key = prefix + (index + 1);
            const label = read(key);
            // Keep automatic chapter renames linked until their label is edited.
            return { ...entry, label: label === clean(visible[index].label) ? entry.label : label,
              children: update(entry.children, visible[index].children, key + '.') };
          });
        const source = book.contents!;
        apply({ title: read('heading') === clean(source.title) ? source.title : read('heading'),
          entries: update(source.entries, view.entries, '') });
        dialog.current?.close();
      }}>
        <label>Contents heading<input name="heading" defaultValue={view.title} required maxLength={512} /></label>
        {fields(view.entries, '')}
        {error && <p role="alert">{error}</p>}
        <div className="paragraph-spacing-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary">Save labels</button>
        </div>
      </form>}
    </dialog>
  </>;
}
