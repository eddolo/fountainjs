import { useMemo, useState } from 'react';
import type { Editor } from 'fountainjs-editor';
import { useFountainState } from 'fountainjs-editor/react';
import { buildTableOfContents } from 'fountainjs-editor/table-of-contents';

interface Props {
  editor: Editor;
  language: string;
  jump: (path: readonly number[]) => void;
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
