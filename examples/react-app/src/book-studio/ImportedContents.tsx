import { type Ref, useImperativeHandle, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EPUBContents, EPUBContentsEntry } from 'fountainjs-editor/epub';
import { contentsChoices, contentsDestinations, contentsLabelError, linkedContents, type ContentsLabelError } from './book-contents';
import type { Book, BookSection } from './project';

const clean = (value: string) => value.trim().replace(/\s+/gu, ' ');

function hasMissing(entries: readonly EPUBContentsEntry[], destinations: Map<string, string>): boolean {
  return entries.some(entry => !!entry.target && !destinations.has(entry.target) || hasMissing(entry.children, destinations));
}

// Use the original field numbers until Save so removing an earlier sibling
// cannot shift edits or redirects onto another entry.
function removalPlan(view: EPUBContents | undefined, unlink: Set<string>) {
  const discard = new Set<string>();
  const visit = (entries: readonly EPUBContentsEntry[], prefix: string) => {
    let kept = 0;
    entries.forEach((entry, index) => {
      const key = prefix + (index + 1);
      const children = visit(entry.children, key + '.');
      if (!children && (unlink.has(key) || (!entry.target && entry.children.length))) discard.add(key);
      else kept++;
    });
    return kept;
  };
  const generated = !!view && unlink.size > 0 && !visit(view.entries, '');
  return { discard, generated };
}

export function ImportedContents({ book, apply, editLabels, deleted }: {
  book: Book;
  deleted?: BookSection;
  apply: (contents: EPUBContents | undefined, openings: Map<string, string>) => void;
  editLabels: Ref<(error?: ContentsLabelError) => void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [view, setView] = useState<EPUBContents>();
  const errorId = useId();
  const [error, setError] = useState<{ key: string; message: string; offset?: number }>();
  const [redirect, setRedirect] = useState(new Set<string>());
  const [unlink, setUnlink] = useState(new Set<string>());
  const { discard, generated } = useMemo(() => removalPlan(view, unlink), [view, unlink]);
  const repairing = useRef(false);
  const focusDestination = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const key = focusDestination.current;
    if (!key) return;
    focusDestination.current = undefined;
    const picker = dialog.current?.querySelector<HTMLSelectElement>('select[name="destination-' + key + '"]');
    picker?.focus({ preventScroll: true });
    picker?.scrollIntoView({ block: 'center' });
  }, [redirect]);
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
  const destinations = useMemo(() => view ? contentsDestinations(book.sections, true) : new Map<string, string>(), [view, book.sections]);
  const choices = useMemo(() => view && (redirect.size || hasMissing(view.entries, destinations)) ? contentsChoices(book, deleted) : [], [book, deleted, destinations, view, redirect.size]);
  const sectionChoices = choices.filter(choice => !choice.heading);
  const headings = choices.filter(choice => choice.heading);
  const fields = (entries: readonly EPUBContentsEntry[], prefix: string) => (
    <ol>{entries.map((entry, index) => {
      const key = prefix + (index + 1);
      const resolved = !!entry.target && destinations.has(entry.target);
      return <li key={key}>
        <label>{entry.target ? 'Link' : 'Group'} {key}
          {entry.target && <span className="contents-destination"> → <bdi>{destinations.get(entry.target) || 'Destination unavailable'}</bdi></span>}
          <input disabled={discard.has(key)} {...invalid(key)} name={key} required maxLength={512} defaultValue={entry.label} />
        </label>
        {discard.has(key) && <span className="contents-destination">{entry.target ? 'Entry will be removed.' : 'Empty group will be removed.'}</span>}
        {resolved && <button type="button" className="change-destination" aria-expanded={redirect.has(key)}
          aria-label={(redirect.has(key) ? 'Cancel destination change for entry ' : 'Change destination for entry ') + key}
          onClick={() => {
            const next = new Set(redirect);
            if (next.has(key)) next.delete(key);
            else { next.add(key); focusDestination.current = key; }
            setRedirect(next);
          }}>{redirect.has(key) ? 'Cancel destination change' : 'Change destination'}</button>}
        {entry.target && (!resolved || redirect.has(key)) && <label>New destination for link {key}
          <select name={'destination-' + key} defaultValue="" onChange={event => {
            const next = new Set(unlink);
            if (event.currentTarget.value === 'remove') next.add(key);
            else next.delete(key);
            setUnlink(next);
          }}>
            <option value="">{resolved ? 'Keep current destination' : 'Keep unresolved'}</option>
            {!!sectionChoices.length && <optgroup label="Section openings">
              {sectionChoices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
            </optgroup>}
            {!!headings.length && <optgroup label="Bookmarked headings">
              {headings.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
            </optgroup>}
            {!resolved && <option value="remove">Remove this link</option>}
          </select>
          <span className="contents-destination">{resolved
            ? 'Choose a section opening or bookmarked heading. The link label stays the same unless you edit it.'
            : unlink.has(key)
            ? discard.has(key) ? '' : 'The label stays as a group for its nested links.'
            : choices.length
            ? 'Choose a destination, remove this link or restore the section.'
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
    <dialog ref={dialog} className="paper-settings-dialog contents-editor" aria-labelledby={heading} onClose={() => { setView(undefined); setUnlink(new Set()); setRedirect(new Set()); }}>
      <h2 id={heading}>Edit contents labels</h2>
      <p className="paper-settings-note">Entries follow the imported order. Changes here leave chapter text and headings intact. Use Export EPUB for changes to the link structure.</p>
      {view && <form onInput={() => setError(undefined)} onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (generated) {
          apply(undefined, new Map());
          dialog.current?.close();
          return;
        }
        // Read input values before whitespace cleanup or FormData conversion
        // can turn an invalid character into a space or replacement symbol.
        const values = new Map<string, string>();
        for (const input of form.querySelectorAll<HTMLInputElement>('input:enabled')) {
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
          entries.flatMap((entry, index) => {
            const key = prefix + (index + 1);
            if (discard.has(key)) return [];
            // Keep automatic chapter renames linked until their label is edited.
            const target = (form.elements.namedItem('destination-' + key) as HTMLSelectElement | null)?.value;
            const choice = target && choices.find(option => option.id === target);
            if (choice && !choice.heading && !destinations.has(choice.id)) openings.set(choice.section, choice.id);
            const label = saved(key, visible[index].label, entry.label);
            const children = update(entry.children, visible[index].children, key + '.');
            if (unlink.has(key)) return [{ label, children }];
            return [{ ...entry, ...(choice && { target: choice.id }), label, children }];
          });
        const source = book.contents!;
        apply({ title: saved('heading', view.title, source.title),
          entries: update(source.entries, view.entries, '') }, openings);
        dialog.current?.close();
      }}>
        <label>Contents heading<input disabled={generated} {...invalid('heading')} name="heading" defaultValue={view.title} required maxLength={512} /></label>
        {fields(view.entries, '')}
        <div className="paragraph-spacing-actions">
          <p role="status" className="paper-settings-note">{generated
            ? 'Removing the last imported link replaces this list and heading with contents generated from chapter titles.'
            : unlink.size ? 'Saving removes the selected links and any groups left empty.' : ''}</p>
          {error && <p id={errorId} className="publication-error" role="alert">{error.message}</p>}
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary">Save labels</button>
        </div>
      </form>}
    </dialog>
  </>;
}
