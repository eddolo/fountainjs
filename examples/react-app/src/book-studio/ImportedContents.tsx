import { type Ref, useImperativeHandle, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EPUBContents, EPUBContentsEntry } from 'fountainjs-editor/epub';
import { contentsChoices, contentsDestinations, contentsLabelError, linkedContents, type ContentsLabelError } from './book-contents';
import type { Book, BookSection } from './project';

const clean = (value: string) => value.trim().replace(/\s+/gu, ' ');

function hasMissing(entries: readonly EPUBContentsEntry[], destinations: Map<string, string>): boolean {
  return entries.some(entry => !!entry.target && !destinations.has(entry.target) || hasMissing(entry.children, destinations));
}

export function ImportedContents({ book, apply, editLabels, deleted }: {
  book: Book;
  deleted?: BookSection;
  apply: (contents: EPUBContents, openings: Map<string, string>) => void;
  editLabels: Ref<(error?: ContentsLabelError) => void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [view, setView] = useState<EPUBContents>();
  const errorId = useId();
  const [error, setError] = useState<{ key: string; message: string; offset?: number }>();
  const repairing = useRef(false);
  useImperativeHandle(editLabels, () => problem => {
    repairing.current = !problem;
    setView(linkedContents(book));
    setError(problem);
  }, [book]);
  useLayoutEffect(() => {
    if (!view || !dialog.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    if (repairing.current) {
      repairing.current = false;
      dialog.current.querySelector('select')?.focus();
    }
    if (!error) return;
    const field = dialog.current.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    field?.focus();
    if (error.offset !== undefined) field?.setSelectionRange(error.offset, error.offset + 1);
  }, [view, error]);
  const invalid = (key: string) => error?.key === key ? { 'aria-invalid': true, 'aria-describedby': errorId } as const : {};
  const destinations = useMemo(() => view ? contentsDestinations(book.sections) : new Map<string, string>(), [view, book.sections]);
  const choices = useMemo(() => view && hasMissing(view.entries, destinations) ? contentsChoices(book, deleted) : [], [book, deleted, destinations, view]);
  const fields = (entries: readonly EPUBContentsEntry[], prefix: string) => (
    <ol>{entries.map((entry, index) => {
      const key = prefix + (index + 1);
      return <li key={key}>
        <label>{entry.target ? 'Link' : 'Group'} {key}
          {entry.target && <span className="contents-destination"> → <bdi>{destinations.get(entry.target) || 'Destination unavailable'}</bdi></span>}
          <input {...invalid(key)} name={key} required maxLength={512} defaultValue={entry.label} />
        </label>
        {entry.target && !destinations.has(entry.target) && <label>New destination for link {key}
          <select name={'destination-' + key} defaultValue="">
            <option value="">Keep unresolved</option>
            {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
          </select>
          <span className="contents-destination">{choices.length
            ? 'Choose a chapter opening or restore the missing section.'
            : 'No chapter openings remain. Restore the missing section.'}</span>
        </label>}
        {!!entry.children.length && fields(entry.children, key + '.')}
      </li>;
    })}</ol>
  );
  return <>
    <button type="button" className="split-chapter" aria-haspopup="dialog" onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      setError(undefined);
      setView(linkedContents(book));
    }}>Edit contents labels</button>
    <dialog ref={dialog} className="paper-settings-dialog contents-editor" aria-labelledby={heading} onClose={() => setView(undefined)}>
      <h2 id={heading}>Edit contents labels</h2>
      <p className="paper-settings-note">Listed in the imported order. Editing labels keeps the chapter headings and link destinations. Use Export EPUB if the original layout cannot preserve these changes.</p>
      {view && <form onInput={() => setError(undefined)} onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        // Read input values before whitespace cleanup or FormData conversion
        // can turn an invalid character into a space or replacement symbol.
        const values = new Map<string, string>();
        for (const input of form.querySelectorAll('input')) {
          const issue = contentsLabelError(input.name, input.value);
          const text = clean(input.value);
          if (issue || !text) {
            setError(issue ?? { key: input.name, message: 'Enter a readable label for every entry.' });
            return;
          }
          values.set(input.name, text);
        }
        const saved = (key: string, visible: string, source: string) => {
          const text = values.get(key)!;
          return text === clean(visible) && !contentsLabelError(key, visible) ? source : text;
        };
        const openings = new Map<string, string>();
        const update = (entries: readonly EPUBContentsEntry[], visible: readonly EPUBContentsEntry[], prefix: string): EPUBContentsEntry[] =>
          entries.map((entry, index) => {
            const key = prefix + (index + 1);
            // Keep automatic chapter renames linked until their label is edited.
            const target = (form.elements.namedItem('destination-' + key) as HTMLSelectElement | null)?.value;
            const choice = target && choices.find(option => option.id === target);
            if (choice && !destinations.has(choice.id)) openings.set(choice.section, choice.id);
            return { ...entry, ...(choice && { target: choice.id }), label: saved(key, visible[index].label, entry.label),
              children: update(entry.children, visible[index].children, key + '.') };
          });
        const source = book.contents!;
        apply({ title: saved('heading', view.title, source.title),
          entries: update(source.entries, view.entries, '') }, openings);
        dialog.current?.close();
      }}>
        <label>Contents heading<input {...invalid('heading')} name="heading" defaultValue={view.title} required maxLength={512} /></label>
        {fields(view.entries, '')}
        <div className="paragraph-spacing-actions">
          {error && <p id={errorId} className="publication-error" role="alert">{error.message}</p>}
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary">Save labels</button>
        </div>
      </form>}
    </dialog>
  </>;
}
