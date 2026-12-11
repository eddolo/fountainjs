import { useId, useLayoutEffect, useRef, useState } from 'react';
import { bookPrintSetup, customPaperIssue, paperGeometryFields, type Book, type CustomBookPaper } from './project';

const labels = {
  width: 'Width', height: 'Height', marginTop: 'Top margin',
  marginRight: 'Right margin', marginBottom: 'Bottom margin', marginLeft: 'Left margin',
};

function initialPaper(book: Book): CustomBookPaper {
  if (book.customPaper) return book.customPaper;
  const { size, margins, word } = bookPrintSetup(book);
  const physical = typeof margins === 'number'
    ? { top: margins, right: margins, bottom: margins, left: margins } : margins;
  const rounded = (value: number) => Number(value.toFixed(6));
  return { unit: 'mm', width: rounded(size.width), height: rounded(size.height),
    ...(word.mirrorMargins && { mirrorMargins: true }),
    marginTop: rounded(physical.top), marginRight: rounded(physical.right),
    marginBottom: rounded(physical.bottom), marginLeft: rounded(physical.left) };
}

export function CustomPaperDialog({ book, apply, close }: {
  book: Book; apply: (paper: CustomBookPaper) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [paper, setPaper] = useState(() => initialPaper(book));
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const changeUnit = (unit: CustomBookPaper['unit']) => {
    if (unit === paper.unit) return;
    const scale = unit === 'mm' ? 25.4 : 1 / 25.4;
    const next = { ...paper, unit };
    for (const field of paperGeometryFields) next[field] = Number((next[field] * scale).toFixed(6));
    setPaper(next);
    setError('');
  };
  return <dialog ref={dialog} className="paper-settings-dialog" aria-labelledby={heading} onClose={close}>
    <h2 id={heading}>Custom paper</h2>
    <form noValidate onSubmit={event => {
      event.preventDefault();
      const issue = customPaperIssue(paper);
      if (issue) { setError(issue); return; }
      apply(paper);
      dialog.current?.close();
    }}>
      <label>Units <select value={paper.unit} onChange={event => changeUnit(event.target.value === 'in' ? 'in' : 'mm')}>
        <option value="mm">Millimetres (mm)</option>
        <option value="in">Inches (in)</option>
      </select></label>
      <label className="paper-settings-check">
        <input type="checkbox" checked={paper.mirrorMargins ?? false} onChange={event =>
          setPaper({ ...paper, mirrorMargins: event.currentTarget.checked || undefined })} />
        Mirror margins for facing pages
      </label>
      <div className="paper-settings-fields">
        {paperGeometryFields.map(field => <label key={field}>
          {paper.mirrorMargins && field === 'marginLeft' ? 'Inside margin'
            : paper.mirrorMargins && field === 'marginRight' ? 'Outside margin' : labels[field]}
          <input type="number" inputMode="decimal" step="any" value={Number.isFinite(paper[field]) ? paper[field] : ''}
            onChange={event => {
              setPaper({ ...paper, [field]: event.target.valueAsNumber });
              setError('');
            }} />
        </label>)}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="paragraph-spacing-actions">
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className="primary">Apply paper settings</button>
      </div>
    </form>
  </dialog>;
}
