import { useEffect, useRef, useState } from 'react';
import type { DOCXImportResult } from 'fountainjs-editor/docx';
import { composeExtensions, Schema, type NodeJSON } from 'fountainjs-editor';
import { isRunningTemplate } from './page-numbering';
import { isFootnoteDefinition } from './publication-footnotes';
import { chaptersByHeading } from './chapters-by-heading';
import { bookExtensions, isSectionLanguage, schema, section, type BookImportReport, type BookSection } from './project';

export interface WordReview {
  filename: string;
  comments: DOCXImportResult['comments'];
}

function messageText(node: NodeJSON): string {
  if (node.type === 'hard_break') return '\n';
  return node.text ?? node.content?.map(messageText).join(node.type === 'doc' ? '\n' : '') ?? '';
}

function ReviewThreads({ review }: { review: WordReview }) {
  const [expanded, setExpanded] = useState(false);
  if (!review.comments.length) return null;
  return (
    <details className="word-feedback" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Word comments ({review.comments.length})</summary>
      {expanded && <>
        <p>Original feedback, shown as plain text. Comments stay in the Word file and disappear here when you close or reload this tab.</p>
        <ol aria-label="Word comment threads">
          {review.comments.map(thread => (
            <li key={thread.id}>
              <strong>{thread.resolved ? 'Resolved' : 'Open'}</strong>
              {thread.anchor.quote && <blockquote dir="auto">{thread.anchor.quote}</blockquote>}
              {thread.comments.map(message => (
                <p key={message.id} dir="auto"><bdi>{message.author.name}</bdi><br />
                  {typeof message.content === 'string' ? message.content : messageText(message.content)}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </>}
    </details>
  );
}

export interface WordChapter extends WordReview {
  reviewWarning?: string;
  earlier?: { chapter: WordChapter; edits: string[] };
  source?: Uint8Array;
  firstChapter?: number;
  defaultLanguage?: string;
  mixedChapter: boolean;
  mixedSections: Set<BookSection>;
  chapter: BookSection;
  byHeading: BookSection[];
  changes: string[];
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
  const current = prepareChapter(file, result, wholeManuscript, wholeManuscript ? source : undefined);
  // Only reparse chapters with native review data. Ordinary books don't need
  // the review extension, and no review marks enter the writing schema.
  const revision = ({ code }: DOCXImportResult['report']['issues'][number]) =>
    code === 'accepted-insertion' || code === 'omitted-deletion' || code.includes('revision');
  if (!result.report.issues.some(revision)) return current;
  const unavailable = 'Check tracked changes in Word before publishing. Studio could not reconstruct all earlier wording.';
  try {
    const { createTrackedChangesExtension, findTrackedSuggestions, resolveTrackedDocument } =
      await import('fountainjs-editor/tracked-changes');
    const review = createTrackedChangesExtension({ enabled: false, user: { id: 'studio', name: 'Book Studio' } });
    const reviewSchema = new Schema(composeExtensions([...bookExtensions, review]).schema);
    const tracked = importDOCX(source, reviewSchema, { maxArchiveBytes });
    if (!tracked.report.issues.some(revision)) {
      const edits = findTrackedSuggestions(tracked.document);
      // Keep one-to-one source block coordinates for language and section metadata.
      if (edits.length && edits.every(edit => !edit.paragraphBoundary && !edit.insertedNodes?.length &&
          !edit.deletedNodes?.length && ['insert', 'delete', 'markChange'].includes(edit.type))) {
        // Run-level decisions are independent across blocks. Avoid walking
        // the whole manuscript once per reviewer edit.
        const before = tracked.document.copy(tracked.document.content.map(block =>
          resolveTrackedDocument(tracked.document.copy([block]), 'reject').child(0)));
        if (!findTrackedSuggestions(before).length && before.childCount === result.document.childCount) {
          const document = schema.nodeFromJSON(before.toJSON());
          const earlier = prepareChapter(file, { ...tracked, document }, wholeManuscript, current.source);
          earlier.changes.unshift('Imported the version before tracked edits. The original Word file retains the review history.');
          current.changes.unshift('Imported the version with tracked edits applied. The original Word file retains the review history.');
          current.earlier = { chapter: earlier, edits: edits.map(edit => {
            const action = edit.type === 'delete' ? 'Deleted' : edit.type === 'insert' ? 'Inserted' : 'Changed formatting';
            return action + ' by ' + edit.user.name + ' \u2014 ' + (edit.replacedText || edit.text || 'Line break');
          }) };
          return current;
        }
      }
    }
  } catch {
    // A failed optional reconstruction must leave the standard import available.
  }
  current.reviewWarning = unavailable;
  current.changes.unshift(unavailable);
  return current;
}

function prepareChapter(file: File, result: DOCXImportResult, wholeManuscript: boolean, source?: Uint8Array): WordChapter {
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
    source,
    firstChapter,
    defaultLanguage: isSectionLanguage(result.proofingLanguage) ? result.proofingLanguage : undefined,
    mixedChapter,
    mixedSections,
    chapter,
    byHeading,
    comments: result.comments,
    changes: [...changes],
    filename: file.name,
  };
}

function WordVersions({ proposal, beforeEdits, select }: {
  proposal: WordChapter; beforeEdits: boolean; select: (before: boolean) => void;
}) {
  return <>
    {proposal.reviewWarning && <p role="note">{proposal.reviewWarning}</p>}
    {proposal.earlier && <fieldset className="word-revisions">
      <legend>Tracked changes</legend>
      <label><input type="radio" name="word-version" checked={!beforeEdits}
        onChange={() => select(false)} /> Apply tracked edits</label>
      <label><input type="radio" name="word-version" checked={beforeEdits}
        onChange={() => select(true)} /> Use wording before edits</label>
      <details>
        <summary>Review edits ({proposal.earlier.edits.length})</summary>
        <ul>{proposal.earlier.edits.map((edit, index) => <li dir="auto" key={index}>{edit}</li>)}</ul>
      </details>
      <p>Only the selected version enters the book. The Word file stays unchanged.</p>
    </fieldset>}
  </>;
}

export interface WordOpening {
  proposal: WordChapter;
  choose: (version?: WordChapter) => void;
}

export function WordOpeningDialog({ proposal, choose }: WordOpening) {
  const [before, select] = useState(false);
  const selected = before && proposal.earlier ? proposal.earlier.chapter : proposal;
  return (
    <dialog className="paragraph-spacing-dialog word-opening" aria-label="Review Word manuscript"
      ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
      onCancel={() => choose()}>
      <h2>Review Word manuscript</h2>
      <p><bdi>{proposal.filename}</bdi></p>
      <WordVersions proposal={proposal} beforeEdits={before} select={select} />
      <p>Open as a new book. Your other manuscripts stay open.</p>
      <div className="paragraph-spacing-actions">
        <button onClick={() => choose()}>Skip file</button>
        <button className="primary" onClick={() => choose(selected)}>Open manuscript</button>
      </div>
    </dialog>
  );
}

export function WordChapterImport({
  insert,
  initialReview,
  emptyStarter,
}: {
  insert: (chapters: BookSection[], useStarter: boolean, report: BookImportReport) => void;
  initialReview?: WordReview;
  emptyStarter: boolean;
}) {
  const [reviews, setReviews] = useState<WordReview[]>(() => initialReview ? [initialReview] : []);
  const feedback = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [proposal, setProposal] = useState<WordChapter>();
  const [beforeEdits, setBeforeEdits] = useState(false);
  const pending = beforeEdits && proposal?.earlier ? proposal.earlier.chapter : proposal;
  const [reading, setReading] = useState(false);
  const [split, setSplit] = useState(false);
  const [useStarter, setUseStarter] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!proposal) return;
    const review = dialog.current!;
    review.showModal();
    return () => review.close();
  }, [proposal]);
  const choose = async (file?: File) => {
    if (!file) return;
    setBeforeEdits(false);
    setReading(true);
    setError('');
    setProposal(undefined);
    setSplit(false);
    setUseStarter(true);
    try {
      setProposal(await readChapter(file));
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
      {!!reviews.length && <>
        <button onClick={() => feedback.current?.showModal()}>Read Word feedback</button>
        <dialog ref={feedback} aria-label="Imported Word feedback">
          <h2>Imported Word feedback</h2>
          {reviews.map((review, index) => <section key={index}>
            <strong><bdi>{review.filename}</bdi></strong>
            <ReviewThreads review={review} />
          </section>)}
          <button onClick={() => feedback.current?.close()}>Close</button>
        </dialog>
      </>}
      {error && <p role="alert">{error}</p>}
      {proposal && pending && (
        <dialog ref={dialog} aria-label="Review Word import" onCancel={() => setProposal(undefined)}>
          <h2>{pending.filename}</h2>
          <p>
            {split
              ? 'Edit chapter headings directly in the manuscript.'
              : 'Add the document body as one editable chapter.'}{' '}
            Published pages use the book’s layout.
          </p>
          <WordVersions proposal={proposal} beforeEdits={beforeEdits}
            select={value => { setBeforeEdits(value); setSplit(false); }} />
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
          <ReviewThreads review={pending} />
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
              const { filename, comments } = pending;
              if (comments.length) setReviews(previous => [...previous, { filename, comments }]);
              setProposal(undefined);
            }}
          >
            Add to manuscript
          </button>
          <button onClick={() => setProposal(undefined)}>Cancel import</button>
        </dialog>
      )}
    </div>
  );
}
