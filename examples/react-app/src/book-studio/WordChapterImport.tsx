import { useEffect, useRef, useState } from 'react';
import { inspectFootnotes } from 'fountainjs-editor/pages';
import { isSectionLanguage, schema, section, type BookImportReport, type BookSection } from './project';

interface WordChapter {
  defaultLanguage?: string;
  mixedChapter: boolean;
  mixedSections: boolean;
  chapter: BookSection;
  byHeading: BookSection[];
  changes: string[];
  filename: string;
}

export function wordImportNotes(result: WordChapter, split: boolean) {
  return (split ? result.mixedSections : result.mixedChapter)
    ? [...result.changes, 'Some chapters have mixed or invalid Word proofing languages. Check Language and direction for those chapters.']
    : result.changes;
}

export async function readChapter(file: File): Promise<WordChapter> {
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
  const body = result.document.toJSON();
  const chapter = { ...section('chapter', title), body };
  const first = result.document.content[0];
  if (first?.type.name === 'heading' && first.attrs.level === 1 && first.textContent.trim() === title) {
    chapter.titleFromHeading = true;
  }
  const byHeading: BookSection[] = [];
  let start = 0;
  let heading: string | undefined;
  const blocks = body.content ?? [];
  const proofing = new Map(blocks.map((block, index) => [block, result.blockProofingLanguages?.[index]]));
  const untagged = new Set(blocks.filter((block, index) => result.blockProofingLanguages &&
    proofing.get(block) === undefined && result.document.child(index).textContent.trim()));
  const assignLanguage = (part: BookSection) => {
    const tags = new Set(part.body.content?.map(block => proofing.get(block)));
    tags.delete(undefined);
    if (!tags.size) return false;
    const [tag] = tags;
    if (tags.size > 1 || !isSectionLanguage(tag) || part.body.content?.some(block => untagged.has(block))) return true;
    part.language = tag;
    return false;
  };
  const footnotes = inspectFootnotes(result.document);
  const definitions = new Map(footnotes.definitions.map(note => [note.id, blocks[note.path[0]]]));
  const references = new Map<number, string[]>();
  const lastReference = new Map<string, number>();
  for (const { id, path: [index] } of footnotes.references) {
    const ids = references.get(index) ?? [];
    ids.push(id);
    references.set(index, ids);
    lastReference.set(id, index);
  }
  const chapterNotes = new Set<string>();
  let lastSharedReference = -1;
  const collect = (end: number) => {
    if (start === end) return;
    const notes = [...chapterNotes].flatMap(id => definitions.get(id) ?? []);
    if (end === blocks.length) {
      for (const [id, node] of definitions) {
        if (!lastReference.has(id)) notes.push(node);
      }
    }
    byHeading.push({
      ...section('chapter', heading ?? title),
      titleFromHeading: heading !== undefined,
      body: { ...body, content: [...blocks.slice(start, end).filter(node => node.type !== 'footnote_definition'), ...notes] },
    });
    chapterNotes.clear();
  };
  result.document.content.forEach((node, index) => {
    if (node.type.name === 'heading' && node.attrs.level === 1 && node.textContent.trim()) {
      if (index <= lastSharedReference) {
        changes.add('Headings connected by a shared footnote stay together when splitting this Word file into chapters.');
      } else {
        collect(index);
        start = index;
        heading = node.textContent.trim();
      }
    }
    for (const id of references.get(index) ?? []) {
      chapterNotes.add(id);
      lastSharedReference = Math.max(lastSharedReference, lastReference.get(id)!);
    }
  });
  if (heading !== undefined) collect(blocks.length);
  const mixedSections = byHeading.map(assignLanguage).some(Boolean);
  return {
    defaultLanguage: isSectionLanguage(result.proofingLanguage) ? result.proofingLanguage : undefined,
    mixedChapter: assignLanguage(chapter),
    mixedSections,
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
  insert: (chapters: BookSection[], useStarter: boolean, report: BookImportReport) => void;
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
  const notes = pending ? wordImportNotes(pending, split) : [];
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
          {notes.length > 0 && (
            <details>
              <summary>Review conversion notes ({notes.length})</summary>
              <ul>
                {notes.map((message) => (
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
              insert(split ? pending.byHeading : [pending.chapter], emptyStarter && useStarter,
                { filename: pending.filename, notes });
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
