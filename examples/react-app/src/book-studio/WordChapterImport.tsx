import { wordArchiveMiB, wordImportLimits } from './word-limits';
import { useEffect, useRef, useState } from 'react';
import { schema, section, type BookSection } from './project';

interface WordChapter {
  chapter: BookSection;
  byHeading: BookSection[];
  changes: string[];
  filename: string;
}

export async function readChapter(file: File): Promise<WordChapter> {
  if (file.size > wordImportLimits.maxArchiveBytes) throw Error(`Choose a Word document of ${wordArchiveMiB} MiB or smaller.`);
  const { importDOCX } = await import('fountainjs-editor/docx');
  const result = importDOCX(await file.arrayBuffer(), schema, wordImportLimits);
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
  const body = result.document.toJSON();
  const chapter = { ...section('chapter', title), body };
  const byHeading: BookSection[] = [];
  let start = 0;
  let heading: string | undefined;
  const blocks = body.content ?? [];
  const collect = (end: number) => {
    if (start === end) return;
    byHeading.push({
      ...section('chapter', heading ?? title),
      titleFromHeading: heading !== undefined,
      body: { ...body, content: blocks.slice(start, end) },
    });
  };
  result.document.content.forEach((node, index) => {
    if (node.type.name !== 'heading' || node.attrs.level !== 1 || !node.textContent.trim()) return;
    collect(index);
    start = index;
    heading = node.textContent.trim();
  });
  if (heading !== undefined) collect(blocks.length);
  return {
    chapter,
    byHeading,
    changes: [...changes],
    filename: file.name,
  };
}

export function WordChapterImport({
  insert,
  emptyStarter,
}: {
  insert: (chapters: BookSection[], useStarter: boolean) => void;
  emptyStarter: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<WordChapter>();
  const [reading, setReading] = useState(false);
  const [split, setSplit] = useState(false);
  const [useStarter, setUseStarter] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!pending) return;
    const review = dialog.current!;
    review.showModal();
    return () => review.close();
  }, [pending]);
  const choose = async (file?: File) => {
    if (!file) return;
    setReading(true);
    setError('');
    setPending(undefined);
    setSplit(false);
    setUseStarter(true);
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
        <dialog ref={dialog} aria-label="Review Word import" onCancel={() => setPending(undefined)}>
          <h2>{pending.filename}</h2>
          <p>
            {split
              ? 'Edit chapter headings directly in the manuscript.'
              : 'Add the document body as one editable chapter.'}{' '}
            Published pages use the book’s layout.
          </p>
          {pending.byHeading.length > 0 && (
            <label>
              <input type="checkbox" checked={split} onChange={(event) => setSplit(event.target.checked)} />
              Split at Heading 1
            </label>
          )}
          {split && (
            <ol aria-label="Chapters to import">
              {pending.byHeading.map((item) => (
                <li key={item.id}>{item.title}</li>
              ))}
            </ol>
          )}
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
          {emptyStarter && (
            <label>
              <input
                type="checkbox"
                checked={useStarter}
                onChange={(event) => setUseStarter(event.target.checked)}
              />
              Replace empty Chapter 1
            </label>
          )}
          <button
            className="primary"
            onClick={() => {
              insert(split ? pending.byHeading : [pending.chapter], emptyStarter && useStarter);
              setPending(undefined);
            }}
          >
            Add to manuscript
          </button>
          <button onClick={() => setPending(undefined)}>Cancel import</button>
        </dialog>
      )}
    </div>
  );
}
