import type { Book } from './project';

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

export function* manuscriptStarts(book: Book) {
  const chapters = book.sections.filter(section => section.kind === 'chapter');
  for (const [i, section] of chapters.entries()) {
    const start = chapterNumber(section.title);
    const end = chapterNumber(chapters[i + 1]?.title ?? '');
    if (start === undefined || end === undefined || end <= start + 1) continue;
    const candidates = possibleChapterStarts(section.body.content ?? [], start, end, block =>
      block.type === 'paragraph' && block.content?.every(n => n.type === 'text' || n.type === 'html_anchor')
        ? block.content.map(n => n.text).join('') : undefined);
    for (const { index, title } of candidates) yield { section, index, title };
  }
}
