import { useEffect, useRef, useState } from 'react';
import type { Book } from './project';
import { openProjectFile } from './project-file';

export function VerifyProjectBackup({ book, hasDeleted, close }: {
  book: Book; hasDeleted: boolean; close: (trigger: HTMLButtonElement) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const [check, setCheck] = useState<{ source: Book; result: 'reading' | 'verified' | 'different' | 'invalid' }>();
  const result = check?.source === book ? check.result : undefined;
  useEffect(() => () => request.current?.abort(), [book]);

  async function verify(file: File) {
    request.current?.abort();
    const controller = request.current = new AbortController();
    setCheck({ source: book, result: 'reading' });
    try {
      const expected = JSON.stringify(book);
      if (!/\.fbook$/i.test(file.name) || file.size !== new Blob([expected]).size) {
        setCheck({ source: book, result: 'different' });
        return;
      }
      // Use the same schema and worker path as opening a project. A download
      // click alone cannot tell us whether the file reached the user's disk.
      const copy = await openProjectFile(file, controller.signal);
      if (!controller.signal.aborted)
        setCheck({ source: book, result: JSON.stringify(copy) === expected ? 'verified' : 'different' });
    } catch {
      if (!controller.signal.aborted) setCheck({ source: book, result: 'invalid' });
    }
  }

  return <div className="notice backup-check">
    {hasDeleted ? <span>Project files exclude the deleted section recovery copy. Restore or discard that copy before closing with a backup.</span>
      : <>
        <input ref={picker} hidden type="file" accept=".fbook" aria-label="Check downloaded project file"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void verify(file);
          }} />
        <span role="status">{result === 'verified' ? 'Backup matches this draft. Reopen the file to continue editing. The local library will stay unchanged.'
          : result === 'reading' ? 'Checking the project file…'
          : result === 'different' ? 'This file does not match the current draft. Save a new project file and check it again.'
          : result === 'invalid' ? 'Studio could not reopen this file. Keep the manuscript open and save another copy.'
          : 'To close this tab without a local save, choose Save project file, then check the downloaded .fbook here.'}</span>
        {result === 'verified'
          ? <button type="button" onClick={event => close(event.currentTarget)}>Close backed-up tab</button>
          : <button type="button" disabled={result === 'reading'} onClick={() => picker.current?.click()}>Check project backup</button>}
      </>}
  </div>;
}
