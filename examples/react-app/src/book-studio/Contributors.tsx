import { useId, useLayoutEffect, useRef, useState } from 'react';
import { originalEPUBBytes, validContributors, type Book } from './project';
import { readCredits, type Credit } from './epub-credits';

const roles = [
  ['edt', 'Editor'], ['ill', 'Illustrator'], ['trl', 'Translator'], ['pht', 'Photographer'],
  ['ctb', 'Contributor'], ['nrt', 'Narrator'], ['bkd', 'Book designer'],
];

function load(book: Book) {
  const warnings: string[] = [];
  let original: Credit[] = [];
  if (book.originalEPUB) {
    try { original = readCredits(originalEPUBBytes(book.originalEPUB), warnings).contributors; }
    catch { warnings.push('Could not read contributor credits from the source EPUB.'); }
  }
  return { original, warnings };
}

export function Contributors({ book, apply }: { book: Book; apply: (credits?: Credit[]) => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button ref={trigger} type="button" onClick={() => setOpen(true)}>EPUB contributors</button>
    {open && <CreditsDialog book={book} apply={apply} close={() => { setOpen(false); trigger.current?.focus(); }} />}
  </>;
}

function CreditsDialog({ book, apply, close }: {
  book: Book; apply: (credits?: Credit[]) => void; close: () => void;
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [{ original, warnings }] = useState(() => load(book));
  const [credits, setCredits] = useState(book.epubContributors ?? original);
  const [error, setError] = useState('');
  const focus = useRef<number | 'add' | undefined>(undefined);
  useLayoutEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (focus.current === undefined) return;
    const target = focus.current === 'add' ? dialog.current?.querySelector<HTMLButtonElement>('[data-add]')
      : dialog.current?.querySelectorAll<HTMLInputElement>('[data-name]')[focus.current];
    target?.focus();
    focus.current = undefined;
  }, [credits]);

  function update(index: number, next: Credit) {
    setError('');
    setCredits(credits.map((credit, i) => i === index ? next : credit));
  }

  return <dialog className="paper-settings-dialog epub-credits" ref={dialog} aria-labelledby={heading} onClose={close}>
    <h2 id={heading}>EPUB contributors</h2>
    <p className="paper-settings-note">Credit people separately from the book’s authors. Choose Export EPUB to publish changes.</p>
    {warnings.map(message => <p key={message}>{message}</p>)}
    <form onSubmit={event => {
      event.preventDefault();
      if (!validContributors(credits)) {
        setError('Check each name and sort name for blank text or invalid XML characters.');
        return;
      }
      apply(JSON.stringify(credits) === JSON.stringify(original) ? undefined : credits);
      dialog.current?.close();
    }}>
      {credits.map((credit, index) => {
        const { details } = credit;
        const role = details.find(item => item.property === 'role');
        const sort = details.find(item => item.property === 'file-as');
        const changeDetail = (previous?: Credit['details'][number], next?: Credit['details'][number]) => {
          const values = details.filter(item => item !== previous);
          if (next) values.splice(previous ? details.indexOf(previous) : values.length, 0, next);
          update(index, { ...credit, details: values });
        };
        return <fieldset key={index}>
          <legend>Contributor {index + 1}</legend>
          <label>Name<input data-name required value={credit.name}
            onChange={event => update(index, { ...credit, name: event.target.value })} /></label>
          <div className="paper-settings-fields">
            <label>Role<select value={role?.value ?? ''} onChange={event => {
              const value = event.target.value;
              changeDetail(role, value ? { property: 'role', value, scheme: 'marc:relators' } : undefined);
            }}>
              <option value="">Unspecified</option>
              {role && !roles.some(([code]) => code === role.value) && <option value={role.value}>{role.value}</option>}
              {roles.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select></label>
            <label>Sort name<input placeholder="Optional" value={sort?.value ?? ''} onChange={event => {
              const value = event.target.value;
              changeDetail(sort, value ? { property: 'file-as', value } : undefined);
            }} /></label>
          </div>
          {details.filter(item => item !== role && item !== sort).map((item, i) =>
            <p key={i}>Also retained · {item.property} · {item.value}</p>)}
          <button type="button" onClick={() => {
            focus.current = credits.length === 1 ? 'add' : Math.min(index, credits.length - 2);
            setCredits(credits.filter((_, i) => i !== index));
            setError('');
          }}>Remove contributor</button>
        </fieldset>;
      })}
      <button type="button" data-add onClick={() => {
        focus.current = credits.length;
        setCredits([...credits, { name: '', details: [] }]);
      }}>Add contributor</button>
      {error && <p role="alert">{error}</p>}
      <div className="paragraph-spacing-actions">
        {book.originalEPUB && <button type="button" onClick={() => {
          setCredits(original);
          setError('');
        }}>Restore original credits</button>}
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className="primary">Save credits</button>
      </div>
    </form>
  </dialog>;
}
