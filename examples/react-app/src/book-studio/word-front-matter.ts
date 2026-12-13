import type { NodeJSON, ParagraphLayout } from 'fountainjs-editor';
import { isBookCover, schema, type Book, type BookSection } from './project';

function contentsLink(line: NodeJSON | undefined, id: string) {
  const text = line?.content?.[0];
  if (line?.type !== 'paragraph' || line.content?.length !== 1 || text?.type !== 'text'
      || !text.text?.trim() || /[\r\n]/.test(text.text)
      || !text.marks?.some(mark => mark.type === 'link' && mark.attrs?.href === '#' + id && !mark.attrs.title)
      || !text.marks.every(mark => ['link', 'underline', 'font_family', 'font_size'].includes(mark.type))) return;
  return text.text;
}

// Only regenerate a complete list of matching destinations in reading order.
// Extra text, annotations or custom subheading labels keep the page editable.
function generatedContents(part: BookSection, chapters: BookSection[], firstChapter?: number) {
  const [heading, ...lines] = part.body.content ?? [];
  // Writer moves the next heading's page start to the previous paragraph.
  if (lines.at(-1)?.type === 'page_break') lines.pop();
  if (heading?.type !== 'heading' || heading.content?.length !== 1 || heading.content[0].text !== 'Contents'
      || heading.content[0].marks?.some(mark => !['font_family', 'font_size', 'strong'].includes(mark.type))) return;
  const indent = (line?: NodeJSON) => (line?.attrs?.layout as ParagraphLayout | undefined)?.indentStart;
  const updates: Partial<BookSection>[] = [];
  let index = 0;
  let body = false, back = false;
  for (const chapter of chapters) {
    const anchor = chapter.body.content?.[0].content?.[0];
    const id = anchor?.type === 'html_anchor' && anchor.attrs?.id;
    if (typeof id !== 'string') return;
    const role = /^Fountain(Front|Unlisted|Chapter|Back|BackUnlisted|Bookmark)_\d+$/.exec(id)?.[1];
    if (!role) return;
    const ending = role === 'Back' || role === 'BackUnlisted';
    if ((ending && !body) || (back && !ending)) return;
    back = ending;
    const front = role === 'Bookmark' ? chapter.kind === 'front' : !ending && role !== 'Chapter';
    if ((body && front) || (firstChapter !== undefined && front !== (chapter.kind === 'front'))) return;
    if (!front) body = true;
    if (role === 'Unlisted' || role === 'BackUnlisted') {
      updates.push({ kind: ending ? 'back' : 'front', omitFromContents: true });
      continue;
    }
    const label = contentsLink(lines[index++], id);
    if (!label || label.length > 512) return;
    const update: Partial<BookSection> = { kind: front ? 'front' : ending ? 'back' : 'chapter', ...(label !== chapter.title && { contentsLabel: label }) };
    if (!front && !ending && indent(lines[index]) === 14) {
      for (const block of chapter.body.content?.slice(1) ?? []) {
        if (block.type !== 'heading' || Number(block.attrs?.level ?? 1) < 2) continue;
        const title = schema.nodeFromJSON(block).textContent.replace(/\s+/gu, ' ').trim();
        if (!title) continue;
        const opening = block.content?.[0];
        const target = opening?.type === 'html_anchor' && opening.attrs?.id;
        if (typeof target !== 'string' || !/^FountainBookmark_\d+$/.test(target)
            || indent(lines[index]) !== 14 || contentsLink(lines[index], target) !== title) return;
        index++;
        update.listHeadings = true;
      }
    }
    updates.push(update);
  }
  if (body && index === lines.length) return updates;
}

function restoreNumbers(book: Book, roman: boolean) {
  const footers = book.sections.flatMap(section => section.body.content?.filter(node => node.type === 'page_footer') ?? []);
  const variant = (name: string) => footers.find(node => node.attrs?.variant === name);
  const pattern = (footer?: NodeJSON) => {
    const line = footer?.content?.[0];
    if (footer?.content?.length !== 1 || line?.type !== 'paragraph') return;
    if (!line.content?.length) return { align: 'blank' };
    if (line.content.some(run => run.marks?.some(mark => !['font_family', 'font_size'].includes(mark.type)))) return;
    const [a, b, c, d] = line.content;
    const field = (run?: NodeJSON) => run?.type === 'page_field' && run.attrs?.kind === 'page-number';
    const align = line.attrs?.align === 'start' ? (line.attrs.dir === 'rtl' ? 'right' : 'left')
      : line.attrs?.align === 'end' ? (line.attrs.dir === 'rtl' ? 'left' : 'right') : line.attrs?.align;
    if (line.content.length === 1 && field(a)) return { align, format: 'number' as const };
    if (!roman && line.content.length === 4 && a.text === 'Page ' && field(b) && c.text === ' of '
        && d.type === 'page_field' && d.attrs?.kind === 'page-count') return { align, format: 'page-of-total' as const };
  };
  const odd = pattern(variant('default'));
  const even = variant('even') ? pattern(variant('even')) : odd;
  const first = variant('first') ? pattern(variant('first')) : odd;
  if (!odd?.format || !first || even?.format !== odd.format
      || (odd.align !== 'left' && odd.align !== 'right' && odd.align !== 'center')
      || (first.align !== 'blank' && (first.align !== odd.align || first.format !== odd.format))
      || (even.align !== odd.align && !(odd.align === 'right' && even.align === 'left'))) return false;
  book.pageNumbering = { format: roman ? 'roman-front' : odd.format, firstPage: first.align !== 'blank',
    position: even.align === odd.align ? odd.align : 'outside' };
  for (const part of book.sections) {
    if (part.body.content?.some(node => node.type === 'page_footer')) {
      part.body = { ...part.body, content: part.body.content.filter(node => node.type !== 'page_footer') };
    }
  }
  return true;
}

export function restoreWordFrontMatter(book: Book, firstChapter: number | undefined, notes: string[]) {
  if (firstChapter !== undefined && firstChapter < 1) return;
  const roman = firstChapter !== undefined;
  if (roman) for (const part of book.sections.slice(0, firstChapter)) part.kind = 'front';
  const opening = book.sections[0].body.content;
  const image = opening?.length === 1 && opening[0].type === 'image_super' ? opening[0] : undefined;
  const cover = image && !image.content?.length && !image.attrs?.caption && !image.attrs?.title &&
    image.attrs?.alt === book.sections[1]?.title + ' cover' && isBookCover(image.attrs.src) ? image.attrs.src : undefined;
  const offset = cover ? 1 : 0;
  const [title, contents, ...chapters] = book.sections.slice(offset);
  const updates = chapters.length && title.titleFromHeading && generatedContents(contents, chapters, firstChapter);
  if (updates) {
    if (cover) {
      book.coverImage = cover;
      book.sections.shift();
    }
    chapters.forEach((chapter, index) => Object.assign(chapter, updates[index]));
    title.kind = 'front';
    title.titlePage = true;
    book.title = title.title;
    const byline = title.body.content?.[1];
    const standalone = title.body.content?.length === 2 ||
      (title.body.content?.length === 3 && title.body.content[2].type === 'page_break');
    if (standalone && byline?.type === 'paragraph' && byline.content?.length === 1
        && byline.content[0].type === 'text') book.author = byline.content[0].text ?? '';
    book.sections.splice(1, 1);
    notes.push('The linked Word contents list was rebuilt from the matching chapter headings.');
  } else if (roman || (contents?.title === 'Contents' && chapters.some(part => {
    const opening = part.body.content?.[0].content?.[0];
    return opening?.type === 'html_anchor' && /^Fountain(Front|Chapter|Unlisted|Back|BackUnlisted|Bookmark)_/.test(String(opening.attrs?.id));
  }))) {
    notes.push('The original opening pages remain in the manuscript. Check for duplicate title or contents pages before publishing.');
  }
  if (!updates && !roman) return;
  if (!restoreNumbers(book, roman) && roman) {
    notes.push('Word uses a custom running template. Check the numbering restart before printing.');
  }
}

// Imported Word headings and headers are literal text. Offer an explicit,
// reversible update only for the simple title/byline layout we recognize.
export function wordTitleUpdate(book: Book, direction: 'to-page' | 'from-page' = 'to-page') {
  const page = book.sections.find(part => part.titlePage);
  if (book.additionalAuthors?.trim() || !book.wordPaper || !page?.titleFromHeading) return;
  const blocks = page.body.content ?? [];
  if (blocks.length !== 2 && !(blocks.length === 3 && blocks[2].type === 'page_break')) return;
  function plain(block: NodeJSON) {
    const run = block.content?.[0];
    if (block.content?.length === 1 && run?.type === 'text' &&
        !run.marks?.some(mark => !['font_family', 'font_size', 'strong', 'em'].includes(mark.type))) return run.text;
  }
  const [heading, byline] = blocks;
  const title = plain(heading), author = plain(byline);
  if (heading.type !== 'heading' || byline.type !== 'paragraph' || !title || !author ||
      (title === book.title && author === book.author)) return;
  const fromPage = direction === 'from-page';
  const source = fromPage ? book : { title, author };
  const target = fromPage ? { title, author } : book;
  if (!target.title.trim() || !target.author.trim() || target.title.length > 512 ||
      /[\r\n]/.test(target.title + target.author)) return;
  const replace = (block: NodeJSON, text: string) => ({ ...block, content: [{ ...block.content![0], text }] });
  // Defer scanning the manuscript until the author commits a choice.
  const plan = () => {
    let headers = 0;
    const changes = book.sections.flatMap(before => {
      let count = 0;
      const content = before.body.content?.map(block => {
        if (!fromPage && before === page && (block === heading || block === byline)) {
          const text = block === heading ? book.title : book.author;
          if (plain(block) === text) return block;
          count++;
          return replace(block, text);
        }
        if (block.type !== 'page_header' || block.content?.length !== 1 || source.title === source.author) return block;
        const line = block.content[0];
        if (line.type !== 'paragraph') return block;
        const old = plain(line);
        const text = old === source.title ? target.title : old === source.author ? target.author : undefined;
        if (!text || text === old) return block;
        count++;
        headers++;
        return { ...block, content: [replace(line, text)] };
      });
      if (!count) return [];
      const after = { ...before, body: { ...before.body, content }, ...(before === page && { title: target.title }) };
      return [{ before, after, count }];
    });
    return { headers, changes };
  };
  return { title, author, plan };
}
