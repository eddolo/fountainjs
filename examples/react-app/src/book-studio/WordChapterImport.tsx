import { useRef, useState } from 'react';
import { schema, section, type BookSection } from './project';

interface WordChapter {
  chapter: BookSection;
  changes: string[];
  filename: string;
}

async function readChapter(file: File): Promise<WordChapter> {
  const maxArchiveBytes = 25 * 1024 * 1024;
  if (file.size > maxArchiveBytes) throw Error('Choose a Word document of 25 MiB or smaller.');
  const { importDOCX } = await import('fountainjs-editor/docx');
  const result = importDOCX(await file.arrayBuffer(), schema, { maxArchiveBytes });
  const changes = new Set(result.report.issues.map((issue) => issue.message));
  if (result.comments.length) {
    changes.add(
      `The Word file contains ${result.comments.length} review thread(s). Review threads stay in the original file.`
    );
  }
  const title =
    file.name
      .replace(/\.docx$/i, '')
      .trim()
      .slice(0, 512) || 'Imported chapter';
  return {
    chapter: { ...section('chapter', title), body: result.document.toJSON() },
    changes: [...changes],
    filename: file.name,
  };
}

export function WordChapterImport({ insert }: { insert: (chapter: BookSection) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<WordChapter>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const choose = async (file?: File) => {
    if (!file) return;
    setReading(true);
    setError('');
    setPending(undefined);
    try {
      setPending(await readChapter(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read this Word document.');
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="chapter-import">
      <input
        hidden
        type="file"
        accept=".docx"
        aria-label="Word chapter file"
        ref={input}
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <button disabled={reading} onClick={() => input.current?.click()}>
        {reading ? 'Reading document…' : 'Import Word chapter'}
      </button>
      {error && <p role="alert">{error}</p>}
      {pending && (
        <section aria-label="Review Word import">
          <strong>{pending.filename}</strong>
          <p>Add the document body as one editable chapter. Published pages use the book’s layout.</p>
          {pending.changes.length > 0 && (
            <details>
              <summary>Review conversion notes ({pending.changes.length})</summary>
              <ul>
                {pending.changes.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </details>
          )}
          <button
            className="primary"
            onClick={() => {
              insert(pending.chapter);
              setPending(undefined);
            }}
          >
            Add to manuscript
          </button>
          <button onClick={() => setPending(undefined)}>Cancel import</button>
        </section>
      )}
    </div>
  );
}
