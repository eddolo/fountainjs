import { useEffect, useRef, useState } from 'react';
import type { NodeJSON } from 'fountainjs-editor';
import { isRunningTemplate } from './page-numbering';
import { isFootnoteDefinition } from './publication-footnotes';
import { chaptersByHeading } from './chapters-by-heading';
import { isSectionLanguage, schema, section, type BookImportReport, type BookSection } from './project';

interface WordChapter {
  source?: Uint8Array;
  firstChapter?: number;
  defaultLanguage?: string;
  mixedChapter: boolean;
  mixedSections: Set<BookSection>;
  chapter: BookSection;
  byHeading: BookSection[];
  changes: string[];
  filename: string;
}

export function wordImportNotes(result: WordChapter, split: boolean) {
  return (split ? result.byHeading.some(part => result.mixedSections.has(part)) : result.mixedChapter)
    ? [...result.changes, 'Some chapters have mixed or invalid Word proofing languages. Check Language and direction for those chapters.']
    : result.changes;
}

// Word expresses direction per paragraph. Only infer a section default
// when every body paragraph agrees, including those inside lists and tables.
function restoreDirection(part: BookSection) {
  const directions = new Set<unknown>();
  function visit(node: NodeJSON) {
    if (directions.size > 1 || isRunningTemplate(node) || isFootnoteDefinition(node)) return;
    if (node.type === 'heading' || node.type === 'paragraph') directions.add(node.attrs?.dir);
    else node.content?.forEach(visit);
  }
  part.body.content?.forEach(visit);
  const [dir] = directions;
  if (directions.size !== 1 || (dir !== 'rtl' && dir !== 'ltr')) return;
  part.direction = dir;
  // Leave the section setting editable. Split and unsplit import choices
  // share source nodes, so never clear paragraph overrides in place.
  function inherit(node: NodeJSON): NodeJSON {
    if (isRunningTemplate(node) || isFootnoteDefinition(node)) return node;
    if (node.type === 'heading' || node.type === 'paragraph') {
      const { dir: _dir, ...attrs } = node.attrs ?? {};
      return { ...node, attrs };
    }
    return node.content ? { ...node, content: node.content.map(inherit) } : node;
  }
  part.body = inherit(part.body);
}

export async function readChapter(file: File, wholeManuscript = false): Promise<WordChapter> {
  const maxArchiveBytes = 25 * 1024 * 1024;
  if (file.size > maxArchiveBytes) throw Error('Choose a Word document of 25 MiB or smaller.');
  const { importDOCX } = await import('fountainjs-editor/docx');
  const source = new Uint8Array(await file.arrayBuffer());
  const result = importDOCX(source, schema, { maxArchiveBytes });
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
  const byHeading = chaptersByHeading(result.document, body, title, 'Word', changes, wholeManuscript);
  const blocks = body.content ?? [];
  const firstChapter = result.romanFrontMatterBlocks === undefined ? undefined :
    byHeading.findIndex(part => part.body.content?.[0] === blocks[result.romanFrontMatterBlocks!]);
  if (firstChapter !== undefined && firstChapter < 1) {
    changes.add('The Word numbering restart did not match a chapter heading. Check page numbering.');
  }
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
  const mixedSections = new Set(byHeading.filter(assignLanguage));
  const mixedChapter = assignLanguage(chapter);
  // Resolve proofing and numbering by source block identity before copying.
  restoreDirection(chapter);
  byHeading.forEach(restoreDirection);
  return {
    source: wholeManuscript ? source : undefined,
    firstChapter,
    defaultLanguage: isSectionLanguage(result.proofingLanguage) ? result.proofingLanguage : undefined,
    mixedChapter,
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
