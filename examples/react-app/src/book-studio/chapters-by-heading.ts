import type { Node, NodeJSON } from 'fountainjs-editor';
import { inspectFootnotes } from 'fountainjs-editor/pages';
import { section, type BookSection } from './project';

// Use the parsed top-level blocks so code fences, nested headings and
// reference definitions keep their meaning across chapter boundaries.
export function chaptersByHeading(document: Node, body: NodeJSON, title: string, format: 'Markdown' | 'Word', changes: Set<string>) {
  const byHeading: BookSection[] = [];
  let start = 0;
  let heading: string | undefined;
  const blocks = body.content ?? [];
  const footnotes = inspectFootnotes(document);
  if (footnotes.issues.some(issue => issue.code === 'duplicate-definition' || issue.code === 'nested-definition')) {
    changes.add('Kept the manuscript together because it contains duplicate or nested footnote definitions.');
    return [];
  }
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
  // Authored Word outlines may use any heading level and untitled opening pages.
  let insideOutline = false;
  document.content.forEach((node, index) => {
    const first = blocks[index]?.content?.[0];
    const marked = format === 'Word' && first?.type === 'html_anchor' &&
      /^FountainToc(Chapter|Front|Back)_\d+$/.test(String(first.attrs?.id));
    if (marked) insideOutline = true;
    if (marked || (!insideOutline && node.type.name === 'heading' && node.attrs.level === 1 && node.textContent.trim())) {
      if (index <= lastSharedReference) {
        changes.add(`Headings connected by a shared footnote stay together when splitting this ${format} file into chapters.`);
      } else {
        collect(index);
        start = index;
        heading = node.type.name === 'heading' ? node.textContent.trim() || undefined : undefined;
      }
    }
    for (const id of references.get(index) ?? []) {
      chapterNotes.add(id);
      lastSharedReference = Math.max(lastSharedReference, lastReference.get(id)!);
    }
  });
  if (heading !== undefined || insideOutline) collect(blocks.length);
  return byHeading;
}
