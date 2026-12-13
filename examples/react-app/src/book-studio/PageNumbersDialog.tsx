import { useId, useLayoutEffect, useRef, useState } from 'react';
import { hasRunningPageNumbers } from './page-numbering';
import { pageNumberPositions, type Book, type BookPageNumbering } from './project';

const positions = { left: 'Left', center: 'Centre', right: 'Right', outside: 'Outside edge' };
const defaults: BookPageNumbering = { position: 'center', format: 'number', firstPage: false };

export function PageNumbersDialog({ book, apply, close }: {
  book: Book; apply: (numbering?: BookPageNumbering) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [enabled, setEnabled] = useState(!!book.pageNumbering);
  const [numbering, setNumbering] = useState(book.pageNumbering ?? defaults);
  const alreadyNumbered = hasRunningPageNumbers(book);
  useLayoutEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  return <dialog className="paper-settings-dialog" ref={dialog} aria-labelledby={heading} onClose={close}>
    <h2 id={heading}>Page numbers</h2>
    {alreadyNumbered ? <>
      <p>This manuscript already has page numbers in its running text. The preview and exports use those fields.</p>
      <button onClick={() => dialog.current?.close()}>Close</button>
    </> : <form onSubmit={event => {
      event.preventDefault();
      apply(enabled ? numbering : undefined);
      dialog.current?.close();
    }}>
      <label className="paper-settings-check">
        <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.currentTarget.checked)} />
        Add automatic page numbers
      </label>
      {enabled && <>
        <div className="paper-settings-fields">
          <label>Position <select value={numbering.position} onChange={event =>
            setNumbering({ ...numbering, position: event.currentTarget.value as BookPageNumbering['position'] })}>
            {pageNumberPositions.map(position => <option value={position} key={position}>{positions[position]}</option>)}
          </select></label>
          <label>Number format <select value={numbering.format} onChange={event =>
            setNumbering({ ...numbering, format: event.currentTarget.value as BookPageNumbering['format'] })}>
            <option value="number">Number only</option>
            <option value="page-of-total">Page X of Y</option>
            <option value="roman-front">i, ii, iii then 1, 2, 3</option>
          </select></label>
        </div>
        <label className="paper-settings-check">
          <input type="checkbox" checked={numbering.firstPage} onChange={event =>
            setNumbering({ ...numbering, firstPage: event.currentTarget.checked })} />
          Show number on the first sheet
        </label>
        <p className="paper-settings-note">{numbering.format === 'roman-front'
          ? 'Print and PDF count opening sheets from i, including the first sheet even when hidden. The first chapter starts at 1. Word uses continuous numbers.'
          : 'Numbering counts every sheet, including the first.'}</p>
      </>}
      <div className="paragraph-spacing-actions">
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className="primary">Apply page numbers</button>
      </div>
    </form>}
  </dialog>;
}
