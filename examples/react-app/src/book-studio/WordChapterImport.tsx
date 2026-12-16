import { wordArchiveMiB, wordImportLimits } from './word-limits';
import { useEffect, useRef, useState } from 'react';
import type { DOCXImportResult } from 'fountainjs-editor/docx';
import { readWordFile, type WordProgress } from './word-file';
import { Transform, type NodeJSON, type Node as FountainNode } from 'fountainjs-editor';
import type { WorksheetReview, WorksheetTarget } from '../chart-workbook-review';
import { isRunningTemplate } from './page-numbering';
import { isFootnoteDefinition } from './publication-footnotes';
import { chaptersByHeading } from './chapters-by-heading';
import { isSectionLanguage, schema, section, type BookImportReport, type BookSection } from './project';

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
  worksheets?: {
    targets: Map<string, WorksheetTarget>;
    select: (parts: ReadonlySet<string>) => WordChapter;
  };
  reviewWarning?: string;
  earlier?: {
    chapter: WordChapter;
    edits: string[];
    rows: { index: number; deleted: boolean; children: number[]; matching: number[] }[];
    select: (rejected: ReadonlySet<number>) => WordChapter;
  };
  properties?: DOCXImportResult['coreProperties'];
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
  part.body = inheritDirection(part.body);
}

function inheritDirection(node: NodeJSON): NodeJSON {
  if (isRunningTemplate(node) || isFootnoteDefinition(node)) return node;
  if (node.type === 'heading' || node.type === 'paragraph') {
    const { dir: _dir, ...attrs } = node.attrs ?? {};
    return { ...node, attrs };
  }
  return node.content ? { ...node, content: node.content.map(inheritDirection) } : node;
}

type ChartLocations = Map<number, { section: number; block: number }>;

function worksheetChoices(original: WordChapter, targets: Map<string, WorksheetTarget>, locations: ChartLocations, noteParts: Map<string, string>,
  apply: typeof import('../chart-workbook-review').applyWorksheetEdits): WordChapter['worksheets'] {
  // Validate each chart in isolation once. Never serialize the entire book
  // or regenerate section identities when the author changes a checkbox.
  const cache = new Map<string, NodeJSON>();
  return { targets, select(parts) {
    if (!parts.size) return original;
    const copies = new Map<BookSection, NodeJSON[]>();
    const replace = (section: BookSection, index: number, chart: NodeJSON) => {
      let content = copies.get(section);
      if (!content) {
        content = section.body.content!.slice();
        copies.set(section, content);
      }
      content[index] = section.direction ? inheritDirection(chart) : chart;
    };
    for (const part of parts) {
      const target = targets.get(part)!;
      let chart = cache.get(part);
      if (!chart) {
        const tr = new Transform(schema.node('doc', {}, [target.node]));
        apply(tr, { ...target, index: 0 });
        chart = tr.doc.child(0).toJSON();
        cache.set(part, chart);
      }
      replace(original.chapter, target.index, chart);
      const split = locations.get(target.index);
      if (split) replace(original.byHeading[split.section]!, split.block, chart);
    }
    const update = (section: BookSection) => {
      const content = copies.get(section);
      return content ? { ...section, body: { ...section.body, content } } : section;
    };
    const byHeading = original.byHeading.map(update);
    const mixedSections = new Set(byHeading.filter((_, i) => original.mixedSections.has(original.byHeading[i]!)));
    const changes = original.changes.map(note => {
      const part = noteParts.get(note);
      return part && parts.has(part)
        ? targets.get(part)!.label + ' - Used reviewed worksheet values. The original Word file is unchanged.'
        : note;
    });
    return { ...original, chapter: update(original.chapter), byHeading, mixedSections, changes };
  } };
}

export function WordReadProgress({ percent, arranging }: { percent: WordProgress; arranging?: boolean }) {
  if (typeof percent !== 'number') return <div className="book-read-progress">
    <progress aria-label="Checking Word blocks" max={percent.total} value={percent.checked} />
    <span role="status">Checking Word blocks</span>
    <span>{percent.checked.toLocaleString()} of {percent.total.toLocaleString()}</span>
  </div>;
  const reading = percent < 100;
  const label = arranging ? 'Building chapters and preparing images' : reading ? 'Reading Word file' : 'Processing Word document';
  return <div className="book-read-progress">
    <progress aria-label={label} max={100} value={reading ? percent : undefined} />
    <span role="status">{label}</span>
    {reading && <span aria-hidden="true">{percent}%</span>}
  </div>;
}

export async function readChapter(file: File, wholeManuscript = false, signal = new AbortController().signal, progress?: (value: WordProgress) => void): Promise<WordChapter> {
  if (file.size > wordImportLimits.maxArchiveBytes) throw Error(`Choose a Word document of ${wordArchiveMiB} MiB or smaller.`);
  const { source, result } = await readWordFile(file, signal, progress);
  const helper = result.chartWorkbooks?.length ? await import('../chart-workbook-review') : undefined;
  const reviews: WorksheetReview[] = [];
  const issues = helper?.chartWorkbookWarnings(source, result.chartWorkbooks, reviews) ?? [];
  const workbookNotes = issues.map(issue => issue.sourcePart + ' - ' + issue.message);
  const locations: ChartLocations = new Map();
  let current = prepareChapter(file, result, wholeManuscript, workbookNotes, reviews.length ? locations : undefined);
  // Only reparse chapters with native review data. Ordinary books don't need
  // the review extension, and no review marks enter the writing schema.
  const revision = ({ code }: DOCXImportResult['report']['issues'][number]) =>
    code === 'accepted-insertion' || code === 'omitted-deletion' || code.includes('revision');
  if (!result.report.issues.some(revision)) {
    // Revision choices can replace the source blocks. Never apply a worksheet
    // comparison made against one revision to a different document.
    if (helper && reviews.length && result.chartParts) {
      const sources = new WeakMap<FountainNode, string>();
      for (const [index, part] of result.chartParts) sources.set(result.document.child(index), part);
      const targets = new Map<string, WorksheetTarget>();
      for (const review of reviews) {
        const target = helper.worksheetTarget(result.document, sources, review);
        if (target) targets.set(review.chartPart, target);
      }
      if (targets.size) {
        const noteParts = new Map(issues.map((issue, i) => [workbookNotes[i]!, issue.sourcePart]));
        current.worksheets = worksheetChoices(current, targets, locations, noteParts, helper.applyWorksheetEdits);
      }
    }
    return current;
  }
  const unavailable = 'Check tracked changes in Word before publishing. Studio could not reconstruct all earlier wording.';
  try {
    const { findTrackedSuggestions, resolveTrackedSuggestion,
      normalizeTrackedChangeList, TRACKED_NODE_ATTRIBUTE } =
      await import('fountainjs-editor/tracked-changes');
    progress?.(100);
    const { result: tracked } = await readWordFile(source, signal, progress);
    if (!tracked.report.issues.some(revision)) {
      const edits = findTrackedSuggestions(tracked.document);
      // The DOCX adapter only exposes independent rows with a stable table grid.
      const rows = edits.flatMap((edit, index) => {
        const nodes = [...(edit.insertedNodes ?? []), ...(edit.deletedNodes ?? [])];
        if (edit.type !== 'structure' || nodes.length !== 1 || nodes[0].type !== 'table_row') return [];
        const deleted = !!edit.deletedNodes?.length;
        const children = edits.flatMap((child, i) =>
          child.from > edit.from && child.to < edit.to ? [i] : []);
        const matching = children.filter(i => edits[i].type === (deleted ? 'delete' : 'insert'));
        return [{ index, deleted, children, matching }];
      });
      if (edits.length && edits.every((edit, index) => edit.paragraphBoundary ||
          (rows.some(row => row.index === index) || (!edit.insertedNodes?.length && !edit.deletedNodes?.length &&
            ['insert', 'delete', 'markChange'].includes(edit.type))))) {
        const indexById = new Map(edits.map((edit, index) => [edit.id, index]));
        const sourceBlocks = tracked.document.content;
        const labels = new Map<string, string>();
        const boundaries = sourceBlocks.map((block, index) => {
          const records = block.attrs[TRACKED_NODE_ATTRIBUTE];
          if (!records) return;
          const marker = normalizeTrackedChangeList(records).find(change =>
            change.component === 'paragraphJoin' || change.component === 'paragraphSplit');
          if (!marker) return;
          const next = sourceBlocks[index + 1];
          const decision = indexById.get(marker.id);
          if (!next || decision === undefined || index + 1 === tracked.romanFrontMatterBlocks) {
            throw Error('Cannot resolve this paragraph boundary.');
          }
          const left = block.textContent.trimEnd().slice(-60) || '(empty paragraph)';
          const right = next.textContent.trimStart().slice(0, 60) || '(empty paragraph)';
          labels.set(marker.id, left + ' \u00b6 ' + right);
          return { decision, join: marker.component === 'paragraphJoin' };
        });
        // Keep both ends of a tracked break together, including chains of
        // adjacent breaks. Cache each independent group between decisions.
        const groups: ((rejected: ReadonlySet<number>) => typeof sourceBlocks)[] = [];
        for (let start = 0; start < sourceBlocks.length;) {
          let end = start + 1;
          while (boundaries[end - 1]) end++;
          const root = tracked.document.copy(sourceBlocks.slice(start, end));
          const local = findTrackedSuggestions(root);
          let previous = '';
          let resolved = root.content;
          groups.push((rejected: ReadonlySet<number>) => {
            const key = local.map(edit => rejected.has(indexById.get(edit.id)!) ? 'r' : 'a').join('');
            if (previous !== key) {
              const next = local.reduce((doc, edit, index) =>
                resolveTrackedSuggestion(doc, edit.id, key[index] === 'r' ? 'reject' : 'accept'), root);
              if (findTrackedSuggestions(next).length) throw Error('Unresolved Word edits.');
              resolved = next.content;
              previous = key;
            }
            return resolved;
          });
          start = end;
        }
        const project = (rejected: ReadonlySet<number>) => {
          const resolved = tracked.document.copy(groups.flatMap(resolve => resolve(rejected)));
          // A joined paragraph consumes two source coordinates. Do not shift
          // language overrides or the Roman-to-decimal restart onto later text.
          const languages: (string | null | undefined)[] = [];
          let restart: number | undefined;
          let hasText = false;
          for (const [index, block] of sourceBlocks.entries()) {
            if (index === tracked.romanFrontMatterBlocks) restart = languages.length;
            const tag = tracked.blockProofingLanguages?.[index];
            const edge = boundaries[index - 1];
            if (edge && edge.join !== rejected.has(edge.decision)) {
              if (!hasText) languages[languages.length - 1] = tag;
              else if (languages.at(-1) !== tag && block.textContent.trim()) languages[languages.length - 1] = null;
            } else {
              languages.push(tag);
              hasText = false;
            }
            hasText ||= !!block.textContent.trim();
          }
          if (languages.length !== resolved.childCount) throw Error('Word chapter boundaries changed.');
          const document = schema.nodeFromJSON(resolved.toJSON());
          return prepareChapter(file, { ...tracked, document, romanFrontMatterBlocks: restart,
            blockProofingLanguages: tracked.blockProofingLanguages && languages }, wholeManuscript, workbookNotes);
        };
        // Plain DOCX import retains both paragraphs of a proposed join.
        // Apply the review decisions explicitly even for the default version.
        if (labels.size) current = project(new Set());
        const earlier = project(new Set(edits.keys()));
        earlier.changes.unshift('Imported the version before tracked edits. The original Word file retains the review history.');
        current.changes.unshift('Imported the version with tracked edits applied. The original Word file retains the review history.');
        current.earlier = {
          chapter: earlier,
          rows,
          select(rejected) {
            if (!rejected.size) return current;
            if (rejected.size === edits.length) return earlier;
            const mixed = project(rejected);
            mixed.changes.unshift('Accepted ' + (edits.length - rejected.size) + ' and rejected ' + rejected.size + ' tracked edits. The original Word file retains the review history.');
            return mixed;
          },
          edits: edits.map(edit => {
            if (edit.paragraphBoundary) {
              const action = edit.paragraphBoundary === 'join' ? 'Deleted paragraph break' : 'Inserted paragraph break';
              return action + ' by ' + edit.user.name + ' \u2014 ' + labels.get(edit.id);
            }
            const row = edit.deletedNodes?.[0] ?? edit.insertedNodes?.[0];
            if (row) {
              const cells = row.content?.map(cell => messageText(cell).trim()).join(' | ');
              return (edit.deletedNodes?.length ? 'Deleted row' : 'Inserted row') + ' by ' + edit.user.name +
                ' \u2014 ' + (cells || 'Empty row');
            }
            const action = edit.type === 'delete' ? 'Deleted' : edit.type === 'insert' ? 'Inserted' : 'Changed formatting';
            return action + ' by ' + edit.user.name + ' \u2014 ' + (edit.replacedText || edit.text || 'Line break');
          }),
        };
        return current;
      }
    }
  } catch {
    signal.throwIfAborted();
    // A failed optional reconstruction must leave the standard import available.
  }
  current.reviewWarning = unavailable;
  current.changes.unshift(unavailable);
  return current;
}

function prepareChapter(file: File, result: DOCXImportResult, wholeManuscript: boolean, workbookNotes: string[], locations?: ChartLocations): WordChapter {
  const changes = new Set([...workbookNotes, ...result.report.issues.map((issue) => issue.message)]);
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
  if (body.content?.some(isRunningTemplate)) {
    changes.add('Running headers and footers stay in the project and print layout. Reflowable EPUBs omit them, including any images they contain.');
  }
  const chapter = { ...section('chapter', title), body };
  const first = result.document.content[0];
  if (first?.type.name === 'heading' && first.attrs.level === 1 && first.textContent.trim() === title) {
    chapter.titleFromHeading = true;
  }
  const byHeading = chaptersByHeading(result.document, body, title, 'Word', changes, wholeManuscript);
  const blocks = body.content ?? [];
  if (locations && byHeading.length) {
    // A split can move footnotes. Bind by source identity before direction
    // inheritance copies the blocks, never by accumulated chapter lengths.
    const charts = new Map<NodeJSON, number>();
    blocks.forEach((node, index) => { if (node.type === 'bar_chart') charts.set(node, index); });
    byHeading.forEach((part, section) => part.body.content?.forEach((node, block) => {
      const index = charts.get(node);
      if (index !== undefined) locations.set(index, { section, block });
    }));
  }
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
  let properties = wholeManuscript ? result.coreProperties : undefined;
  if (properties && (properties.title.length > 512 || /[\r\n]/.test(properties.title + properties.creator))) {
    changes.add('Word document properties could not be read safely. Check the title, author and description in Book details.');
    properties = undefined;
  }
  return {
    properties,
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

function WordVersions({ proposal, select }: {
  proposal: WordChapter; select: (version: WordChapter) => void;
}) {
  const [rejected, setRejected] = useState(new Set<number>());
  const [chosen, setChosen] = useState(new Set<string>());
  const [error, setError] = useState('');
  const worksheets = proposal.worksheets;
  if (worksheets) return <fieldset className="word-revisions">
    <legend>Chart values</legend>
    <p>Word saved different numbers in the chart and worksheet. Leave a chart unchecked to keep its plotted values. Formulas are skipped.</p>
    {Array.from(worksheets.targets, ([part, target]) => <div key={part}>
      <label><input type="checkbox" checked={chosen.has(part)} onChange={event => {
        const next = new Set(chosen);
        if (event.currentTarget.checked) next.add(part);
        else next.delete(part);
        try {
          select(worksheets.select(next));
          setChosen(next);
          setError('');
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Could not use these values. The previous choices are still selected.');
        }
      }} /> Use worksheet values for <bdi>{target.label}</bdi></label>
      <ul>{target.edits.map(({ category, series, change }, i) => <li key={i}>
        <span>{series} · {change.address} · {category} · {change.plotted} → {change.stored}</span>
      </li>)}</ul>
    </div>)}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
  const review = proposal.earlier;
  if (!review) return proposal.reviewWarning ? <p role="note">{proposal.reviewWarning}</p> : null;
  const omitted = new Set(review.rows.filter(row => row.deleted !== rejected.has(row.index)));
  const excluded = new Set([...omitted].flatMap(row => row.children));
  const cells = new Set(review.rows.flatMap(row => row.children));
  const rowAt = new Map(review.rows.map(row => [row.index, row]));
  const update = (next: Set<number>) => {
    try {
      select(review.select(next));
      setRejected(next);
      setError('');
    } catch {
      setError('Could not apply this combination. The previous choices are still selected.');
    }
  };
  return <fieldset className="word-revisions">
    <legend>Tracked changes</legend>
    <label><input type="radio" name="word-version" checked={!rejected.size}
      onChange={() => update(new Set())} /> Apply tracked edits</label>
    <label><input type="radio" name="word-version" checked={rejected.size === review.edits.length}
      onChange={() => update(new Set(review.edits.keys()))} /> Use wording before edits</label>
    <details>
      <summary>Review edits ({review.edits.length})</summary>
      {!!review.rows.length && <p>Row labels show the source values. Keep a row to review its cell edits.</p>}
      <ul>{review.edits.map((edit, index) => {
        const row = rowAt.get(index);
        return <li key={index} hidden={excluded.has(index)} className={cells.has(index) ? 'word-cell-edit' : undefined}>
          <span dir="auto">{edit}</span>
          <select aria-label={'Decision for edit ' + (index + 1) + ', ' + edit}
            value={rejected.has(index) ? 'reject' : 'accept'} onChange={event => {
              const next = new Set(rejected);
              // Word often records both a row deletion and the same deletion
              // in each cell. Restoring just the container would leave it empty.
              for (const i of [index, ...(row?.matching ?? [])]) {
                if (event.target.value === 'reject') next.add(i);
                else next.delete(i);
              }
              update(next);
            }}>
            <option value="accept">Accept</option>
            <option value="reject">Reject</option>
          </select>
          {row && <small>{omitted.has(row) ? 'Row omitted' : 'Row kept'}</small>}
        </li>;
      })}</ul>
    </details>
    <p role="status">{review.edits.length - rejected.size} accepted, {rejected.size} rejected</p>
    {!!excluded.size && <p>Totals include {excluded.size} hidden cell {excluded.size === 1 ? 'edit' : 'edits'} in omitted rows.</p>}
    {error && <p role="alert">{error}</p>}
    <p>Only the selected version enters the book. The Word file stays unchanged.</p>
  </fieldset>;
}

export interface WordOpening {
  proposal: WordChapter;
  choose: (version?: WordChapter) => void;
}

export function WordOpeningDialog({ proposal, choose }: WordOpening) {
  const [selected, select] = useState(proposal);
  return (
    <dialog className="paragraph-spacing-dialog word-opening" aria-label="Review Word manuscript"
      ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
      onCancel={() => choose()}>
      <div className="word-opening-body">
        <h2>Review Word manuscript</h2>
        <p><bdi>{proposal.filename}</bdi></p>
        <WordVersions proposal={proposal} select={select} />
        <p>Open as a new book. Your other manuscripts stay open.</p>
      </div>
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
  const [pending, setPending] = useState<WordChapter>();
  const clear = () => { setProposal(undefined); setPending(undefined); };
  const [percent, setPercent] = useState<WordProgress>();
  const reading = percent !== undefined;
  const chooseButton = useRef<HTMLButtonElement>(null);
  const activeRead = useRef<AbortController | null>(null);
  useEffect(() => () => activeRead.current?.abort(), []);
  const cancelRead = () => {
    activeRead.current?.abort();
    activeRead.current = null;
    setPercent(undefined);
    requestAnimationFrame(() => chooseButton.current?.focus());
  };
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
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    setPercent(0);
    setError('');
    clear();
    setSplit(false);
    setUseStarter(true);
    try {
      const chapter = await readChapter(file, false, controller.signal, value => {
        if (!controller.signal.aborted) setPercent(value);
      });
      controller.signal.throwIfAborted();
      setPending(chapter);
      setProposal(chapter);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not read this Word document.');
    } finally {
      if (activeRead.current === controller) {
        activeRead.current = null;
        setPercent(undefined);
      }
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
      <button ref={chooseButton} disabled={reading} onClick={() => input.current?.click()}>
        {reading ? 'Reading document…' : 'Import Word chapter'}
      </button>
      {reading && <>
        <button type="button" onClick={cancelRead}>Cancel chapter import</button>
        <WordReadProgress percent={percent} />
      </>}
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
        <dialog ref={dialog} aria-label="Review Word import" onCancel={clear}>
          <h2>{pending.filename}</h2>
          <p>
            {split
              ? 'Edit chapter headings directly in the manuscript.'
              : 'Add the document body as one editable chapter.'}{' '}
            Published pages use the book’s layout.
          </p>
          <WordVersions proposal={proposal} select={value => { setPending(value); if (!proposal.worksheets) setSplit(false); }} />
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
              clear();
            }}
          >
            Add to manuscript
          </button>
          <button onClick={clear}>Cancel import</button>
        </dialog>
      )}
    </div>
  );
}
