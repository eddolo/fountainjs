import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useFountainState } from 'fountainjs-editor/react';
import type { AnySelection, Editor, Node, NodeJSON, Selection } from 'fountainjs-editor';
import { createPortal } from 'react-dom';
import { inReadingOrder, type Book, type BookSection } from './project';

// Editor nodes are immutable. Keep no manuscript text here and let the
// cache expire with the block, including when undo history is discarded.
const blockWords = new WeakMap<Node, { language: string; words: number }>();

// A formatting boundary can fall inside a word. Separate blocks and hard
// breaks, while reading adjacent text runs as a single passage.
type CountRoot = { content?: readonly (NodeJSON | Node)[] };
function countBody(body: CountRoot | Node[], language: string, range?: Selection, details = false) {
  let segmenter: Intl.Segmenter | undefined;
  if (typeof Intl.Segmenter === 'function') {
    try { segmenter = new Intl.Segmenter(language || undefined, { granularity: 'word' }); }
    catch { segmenter = new Intl.Segmenter(undefined, { granularity: 'word' }); }
  }
  const graphemes = details && segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let characters = 0, compact = 0, total = 0;
  let text = '';
  function flush() {
    if (!text) return;
    if (details && /^[\x20-\x7e]+$/u.test(text)) {
      characters += text.length;
      compact += text.replaceAll(' ', '').length;
    } else if (details) {
      const count = (part: string) => {
        characters++;
        if (!/^\s+$/u.test(part)) compact++;
      };
      if (graphemes) for (const part of graphemes.segment(text)) count(part.segment);
      else for (const part of text) count(part);
    }
    if (segmenter) {
      // Some Firefox builds report false for words ending in a combining
      // accent and for Han text. Keep their boundaries and count letters.
      for (const part of segmenter.segment(text)) {
        if (part.isWordLike || /[\p{L}\p{Nd}]/u.test(part.segment)) total++;
      }
    } else total += text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu)?.length ?? 0;
    text = '';
  }
  function visit(node: CountRoot, depth = 0, start = !!range, end = !!range) {
    // Follow only the selected branches. Offsets apply at the two edge leaves.
    const children = node.content ?? [];
    const first = start ? range!.path[depth] : 0;
    const last = end ? range!.endPath[depth] : children.length - 1;
    for (let i = first; i <= last; i++) {
      const child = children[i];
      const left = start && i === first, right = end && i === last;
      if (child.text !== undefined) {
        text += child.text.slice(left ? range!.from : 0, right ? range!.to : undefined);
      } else {
        // A bookmark or direction span may start inside a word or grapheme.
        // Keep the shared text buffer across either edge of these wrappers.
        const type = typeof child.type === 'string' ? child.type : child.type.name;
        const inline = type === 'html_anchor' || type === 'inline_direction';
        if (!inline) flush();
        // Only reuse complete top-level blocks. Formatting, bookmarks and
        // both edges of a partial selection still flow through the tokenizer.
        const block = !details && !depth && !inline && !left && !right &&
          typeof child.type !== 'string' ? child as Node : undefined;
        const cached = block && blockWords.get(block);
        if (cached?.language === language) {
          total += cached.words;
          continue;
        }
        const previous = total;
        if (child.content?.length) visit(child, depth + 1, left, right);
        if (!inline) flush();
        if (block) blockWords.set(block, { language, words: total - previous });
      }
    }
  }
  for (const root of Array.isArray(body) ? body : [body]) {
    visit(root);
    flush();
  }
  return { words: total, characters, compact };
}

// Studio replaces the edited section's body on each document transaction.
const counts = new WeakMap<NodeJSON, { language: string; words: number; stats?: Statistics }>();
const format = new Intl.NumberFormat('en');
type Statistics = ReturnType<typeof countBody>;
function sectionStats(item: BookSection, book: Book) {
  const language = item.language || book.language;
  const cached = counts.get(item.body);
  if (cached?.language === language && cached.stats) return cached.stats;
  const stats = countBody(item.body, language, undefined, true);
  counts.set(item.body, { language, words: stats.words, stats });
  return stats;
}

function values(stats: Statistics) {
  return <><td>{format.format(stats.words)}</td><td>{format.format(stats.characters)}</td><td>{format.format(stats.compact)}</td></>;
}

function sum(rows: Statistics[]) {
  return rows.reduce((a, b) => ({
    words: a.words + b.words, characters: a.characters + b.characters, compact: a.compact + b.compact,
  }), { words: 0, characters: 0, compact: 0 });
}

function selectionStats(doc: Node, selection: AnySelection, language: string, details = false) {
  const at = (path: readonly number[]) => path.reduce((node, index) => node.child(index), doc);
  if (selection.kind === 'all') return countBody(doc, language, undefined, details);
  if (selection.kind === 'node') return countBody(at(selection.nodePath), language, undefined, details);
  if (selection.kind === 'cell') {
    // A rectangular selection may skip cells between the first and last
    // text leaves. The table map already lists each spanning cell once.
    return countBody(selection.cellPaths.map(at), language, undefined, details);
  }
  const range = selection.kind === 'range' ? selection.textSelection : selection.kind === 'text' ? selection : null;
  if (range && !range.isCollapsed) return countBody(doc, language, range, details);
}

export function ManuscriptCount({ book, active, editor, openSection }: {
  book: Book; active: BookSection; editor?: Editor; openSection: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [report, setReport] = useState<{ rows: { item: BookSection; stats: Statistics }[]; selection?: Statistics }>();
  useEffect(() => { if (report) dialog.current?.showModal(); }, [report]);
  const state = useFountainState(editor ?? null);
  const language = active.language || book.language;
  const selected = useMemo(() => state ? selectionStats(state.doc, state.selection, language)?.words : undefined,
    [state, language]);
  const [result, setResult] = useState<{ section: number; total: number }>();
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      let deadline = performance.now() + 8;
      let total = 0, section = 0;
      for (const item of book.sections) {
        const language = item.language || book.language;
        let cached = counts.get(item.body);
        if (cached?.language !== language) {
          // The active editor shares unchanged blocks across transactions.
          // Inactive sections only need their saved JSON and section total.
          const body = item === active && state ? state.doc : item.body;
          // Yield only between whole blocks. Inline runs and bookmarks can
          // divide a single word and must reach the tokenizer together.
          const blocks = body.content ?? [];
          let words = 0;
          for (let start = 0; start < blocks.length; start += 128) {
            words += countBody({ content: blocks.slice(start, start + 128) }, language).words;
            if (performance.now() >= deadline) {
              await new Promise(resolve => window.setTimeout(resolve, 0));
              if (cancelled) return;
              deadline = performance.now() + 8;
            }
          }
          cached = { language, words };
          counts.set(item.body, cached);
        }
        total += cached.words;
        if (item.id === active.id) section = cached.words;
      }
      setResult({ section, total });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [active, book.sections, book.language, state?.doc]);
  return <>
    <button type="button" className="manuscript-count" aria-haspopup="dialog" title="View manuscript statistics"
      onClick={event => {
        // WebKit does not focus a clicked button before opening a modal.
        event.currentTarget.focus({ preventScroll: true });
        setReport({
          rows: inReadingOrder(book).map(item => ({ item, stats: sectionStats(item, book) })),
          selection: state?.selection.kind === 'all' ? sectionStats(active, book)
            : state ? selectionStats(state.doc, state.selection, language, true) : undefined,
        });
      }}>
      {!result && selected === undefined && <>Word count</>}
      {selected !== undefined && <>{format.format(selected)} selected{result && ' · '}</>}
      {result && <>{format.format(result.section)} {result.section === 1 ? 'word' : 'words'} here · {format.format(result.total)} in book</>}
    </button>
    {report && createPortal(<dialog ref={dialog} aria-labelledby={title} className="paper-settings-dialog manuscript-stats"
      onClose={() => setReport(undefined)}>
      <header><h2 id={title}>Manuscript statistics</h2><button onClick={() => dialog.current?.close()}>Close</button></header>
      <table aria-label="Manuscript counts">
        <thead><tr><th scope="col">Section</th><th scope="col">Words</th><th scope="col">Characters</th><th scope="col">Without spaces</th></tr></thead>
        <tbody>
          {report.selection && <tr><th scope="row">Selection</th>{values(report.selection)}</tr>}
          <tr className="book-total"><th scope="row">Whole book</th>{values(sum(report.rows.map(row => row.stats)))}</tr>
        </tbody>
        {(['front', 'chapter', 'back'] as const).map(kind => {
          const rows = report.rows.filter(row => row.item.kind === kind);
          return rows.length > 0 && <tbody key={kind}>
            <tr className="group-total"><th scope="row">{kind === 'front' ? 'Front matter' : kind === 'back' ? 'Back matter' : 'Chapters'}</th>{values(sum(rows.map(row => row.stats)))}</tr>
            {rows.map(({ item, stats }, index) => <tr key={item.id}>
              <th scope="row"><button aria-current={active.id === item.id ? 'location' : undefined} onClick={() => {
                dialog.current?.close();
                openSection(item.id);
              }}>{kind === 'chapter' && (index + 1) + '. '}<bdi>{item.title.trim() || 'Untitled'}</bdi></button></th>
              {values(stats)}
            </tr>)}
          </tbody>;
        })}
      </table>
      <p>Choose a section to go there. Counts include body headings and exclude separate titles, generated contents and paragraph breaks.</p>
    </dialog>, document.body)}
  </>;
}
