import type { Node, NodeJSON } from 'fountainjs-editor';
import { inspectFootnotes } from 'fountainjs-editor/pages';
import { section, type BookSection } from './project';

// Writer may reorder several bookmarks at the same text position.
export function openingMarker(block: NodeJSON | undefined, pattern: RegExp) {
  for (const child of block?.content ?? []) {
    if (child.type !== 'html_anchor') break;
    if (typeof child.attrs?.id === 'string' && pattern.test(child.attrs.id)) return child.attrs.id;
  }
}

export const authoredMarker = /^FountainToc(Chapter|Front|Back)_\d+$/;

export const generatedMarker = /^Fountain(Front|Unlisted|Chapter|Back|BackUnlisted)_\d+$/;

// Use the parsed top-level blocks so code fences, nested headings and
// reference definitions keep their meaning across chapter boundaries.
export function chaptersByHeading(document: Node, body: NodeJSON, title: string, format: 'Markdown' | 'Word', changes: Set<string>, restoreOutline = false) {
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
  // Opening a complete Studio manuscript uses its bookmarks. The explicit
  // chapter import option always splits at Heading 1.
  let insideOutline = false;
  document.content.forEach((node, index) => {
    const marked = restoreOutline && (openingMarker(blocks[index], authoredMarker) || openingMarker(blocks[index], generatedMarker));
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
