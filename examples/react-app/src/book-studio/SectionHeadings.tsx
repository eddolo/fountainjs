import { useMemo, useState } from 'react';
import type { Editor } from 'fountainjs-editor';
import { useFountainState } from 'fountainjs-editor/react';
import { buildTableOfContents } from 'fountainjs-editor/table-of-contents';

interface Props {
  editor: Editor;
  language: string;
  jump: (path: readonly number[]) => void;
}

export function chapterNumber(title: string) {
  const prefix = /^\s*(?:chapter\s+)?([0-9]{1,4})(?:[.):–—-]\s+|\s+[–—-]\s+)(?=\S)/iu.exec(title);
  return prefix ? Number(prefix[1]) : undefined;
}

export function possibleChapterStarts<T>(blocks: readonly T[], start: number, end: number, paragraph: (block: T) => string | undefined) {
  const matches: { title: string; index: number }[] = [];
  for (const [index, block] of blocks.entries()) {
    if (!index) continue;
    const title = paragraph(block)?.trim();
    if (!title) continue;
    const number = chapterNumber(title);
    if (number === undefined || number <= start || number >= end) continue;
    if (title.length > 512 || number !== start + matches.length + 1) return [];
    matches.push({ title, index });
  }
  return matches.length === end - start - 1 ? matches : [];
}

// Some EPUBs mix heading elements with visually styled chapter paragraphs.
// Offer jumps only for an unambiguous sequence between two numbered titles.
export function ChapterGaps({ editor, language, jump, start, end, split }: Props & {
  start: number; end: number; split: () => void;
}) {
  const { doc, selection } = useFountainState(editor)!;
  const selected = selection.kind === 'text' && selection.isCollapsed ? selection.path[0] : undefined;
  const candidates = useMemo(() => possibleChapterStarts(doc.content, start, end, block =>
    block.type.name === 'paragraph' && block.content.every(n => n.isText || n.type.name === 'html_anchor')
      ? block.textContent : undefined), [doc, start, end]);
  if (!candidates.length) return null;
  return <details className="section-headings chapter-gaps">
    <summary>Possible chapter starts ({candidates.length})</summary>
    <p>Choose a paragraph to review before splitting.</p>
    <ul>{candidates.map(({ title, index }) => <li key={index}>
      <button type="button" lang={language} aria-current={selected === index ? 'location' : undefined}
        onClick={() => jump([index])}><bdi>{title}</bdi></button>
      {selected === index && <button type="button" className="chapter-gap-split"
        onMouseDown={event => event.preventDefault()} onClick={() => {
          const current = editor.state.selection;
          if (editor.state.doc === doc && current.kind === 'text' && current.isCollapsed && current.path[0] === index) split();
        }}>Start chapter here</button>}
    </li>)}</ul>
  </details>;
}

export function SectionHeadings(props: Props) {
  const [open, setOpen] = useState(false);
  return <details className="section-headings" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Headings in this section</summary>
    {open && <HeadingList {...props} />}
  </details>;
}

function HeadingList({ editor, language, jump }: Props) {
  const state = useFountainState(editor)!;
  const { doc, selection } = state;
  const entries = useMemo(() => buildTableOfContents(doc).entries, [doc]);
  const path = selection.kind === 'text' ? selection.path : selection.kind === 'node' ? selection.nodePath : undefined;
  // Compare document paths so a caret in body text stays under its last
  // heading without computing absolute offsets on every selection change.
  const current = path && entries.findLast(entry => {
    for (let i = 0; i < entry.path.length; i++) {
      if (i >= path.length) return false;
      if (entry.path[i] !== path[i]) return entry.path[i] < path[i];
    }
    return true;
  });
  if (!entries.length) return <p>Use a heading style in the manuscript to add a jump here.</p>;
  return <ul>
    {entries.map(entry => (
      <li key={entry.id}>
        <button type="button" lang={language} style={{ paddingInlineStart: 8 + entry.depth * 12 }}
          aria-current={entry === current ? 'location' : undefined}
          onClick={() => jump(entry.path)}>
          <span>H{entry.level}</span> <bdi>{entry.title}</bdi>
        </button>
      </li>
    ))}
  </ul>;
}
