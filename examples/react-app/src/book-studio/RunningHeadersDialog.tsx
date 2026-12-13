import { useId, useLayoutEffect, useRef, useState } from 'react';
import { headerSources, type Book, type RunningHeaders } from './project';

const labels = { none: 'Blank', title: 'Book title', author: 'Author' };

export function RunningHeadersDialog({ book, apply, close }: {
  book: Book; apply: (headers?: RunningHeaders) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [headers, setHeaders] = useState<RunningHeaders>(book.runningHeaders ?? { even: 'author', odd: 'title', firstPage: false });
  const imported = book.sections.some(section => section.body.content?.some(node => node.type === 'page_header'));
  useLayoutEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  return <dialog className="paper-settings-dialog" ref={dialog} aria-labelledby={heading} onClose={close}>
    <h2 id={heading}>Running headers</h2>
    {imported ? <>
      <p>This manuscript already has headers. Page layout, PDF and Word use the imported text.</p>
      <button onClick={() => dialog.current?.close()}>Close</button>
    </> : <form onSubmit={event => {
      event.preventDefault();
      apply(headers.even === 'none' && headers.odd === 'none' ? undefined : headers);
      dialog.current?.close();
    }}>
      <p className="paper-settings-note">Centre text from Book details above each page in print, PDF and Word.</p>
      <div className="paper-settings-fields">
        {(['even', 'odd'] as const).map(side => <label key={side}>
          {side === 'even' ? 'Even pages' : 'Odd pages'}
          <select value={headers[side]} onChange={event => setHeaders({ ...headers, [side]: event.currentTarget.value })}>
            {headerSources.map(source => <option key={source} value={source}>{labels[source]}</option>)}
          </select>
        </label>)}
      </div>
      <label className="paper-settings-check">
        <input type="checkbox" checked={headers.firstPage && headers.odd !== 'none'} disabled={headers.odd === 'none'}
          onChange={event => setHeaders({ ...headers, firstPage: event.currentTarget.checked })} />
        Show header on the first sheet
      </label>
      <div className="paragraph-spacing-actions">
        {book.runningHeaders && <button type="button" onClick={() => {
          apply(undefined);
          dialog.current?.close();
        }}>Remove headers</button>}
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className="primary">Apply headers</button>
      </div>
    </form>}
  </dialog>;
}
