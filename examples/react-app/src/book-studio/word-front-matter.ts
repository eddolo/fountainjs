import type { NodeJSON, ParagraphLayout } from 'fountainjs-editor';
import { authoredMarker, generatedMarker, openingMarker } from './chapters-by-heading';
import { openingBookmarks } from './book-contents';
import { isBookCover, schema, type Book, type BookSection } from './project';

function contentsLink(line: NodeJSON | undefined, id: string) {
  const text = line?.content?.[0];
  if (line?.type !== 'paragraph' || line.content?.length !== 1 || text?.type !== 'text'
      || !text.text?.trim() || /[\r\n]/.test(text.text)
      || !text.marks?.some(mark => mark.type === 'link' && mark.attrs?.href === '#' + id && !mark.attrs.title)
      || !text.marks.every(mark => ['link', 'underline', 'font_family', 'font_size'].includes(mark.type))) return;
  return text.text;
}

// Studio's authored list can link to the title page and to arbitrary
// paragraphs. Recover only plain linked rows with unique live destinations.
function authoredContents(book: Book, title: BookSection, part: BookSection, chapters: BookSection[]) {
  const [heading, ...lines] = part.body.content ?? [];
  if (lines.at(-1)?.type === 'page_break') lines.pop();
  const name = heading?.content?.[0];
  if (heading?.type !== 'heading' || heading.content?.length !== 1 || !name?.text?.trim() ||
      name.text.length > 512 || name.marks?.some(m => !['font_family', 'font_size', 'strong'].includes(m.type))
      || !lines.length || lines.length > 1200) return;
  const parts = [title, ...chapters];
  const anchors = new Map<string, number>();
  const inspect = (node: NodeJSON) => {
    const id = node.attrs?.id;
    if (node.type === 'html_anchor' && typeof id === 'string') anchors.set(id, (anchors.get(id) ?? 0) + 1);
    node.content?.forEach(inspect);
  };
  parts.forEach(section => inspect(section.body));
  type Entry = { label: string; target: string; children: Entry[] };
  const entries: Entry[] = [], stack = [entries];
  const targets = new Map<string, string>(), labels = new Map<string, string>();
  for (const line of lines) {
    const href = line.content?.[0].marks?.find(mark => mark.type === 'link')?.attrs?.href;
    if (typeof href !== 'string' || !href.startsWith('#')) return;
    const id = href.slice(1);
    const label = contentsLink(line, id);
    const depth = ((line.attrs?.layout as ParagraphLayout | undefined)?.indentStart ?? 0) / 14;
    if (!label || label.length > 512 || anchors.get(id) !== 1 ||
        !Number.isInteger(depth) || depth < 0 || depth >= stack.length || depth >= 16) return;
    const target = targets.get(id) ?? 'epub-bookmark-' + (targets.size + 1);
    targets.set(id, target);
    labels.set(id, label);
    const children: Entry[] = [];
    stack[depth].push({ label, target, children });
    stack.length = depth + 1;
    stack.push(children);
  }
  const updates: Partial<BookSection>[] = [];
  let body = false, back = false;
  for (const chapter of chapters) {
    const id = openingMarker(chapter.body.content?.[0], authoredMarker);
    const role = id && authoredMarker.exec(id)?.[1];
    if (!role || (role === 'Front' && body) ||
        (role === 'Back' && !body) || (back && role !== 'Back')) return;
    if (role === 'Chapter') body = true;
    if (role === 'Back') back = true;
    updates.push({ kind: role === 'Front' ? 'front' : back ? 'back' : 'chapter',
      ...(!chapter.titleFromHeading && { omitTitle: true, title: openingBookmarks(chapter).map(key => labels.get(key)).find(Boolean) ?? 'Untitled section' }) });
  }
  if (!body) return;
  // Word bookmark names cannot contain the hyphens used by EPUB navigation.
  // Rename the corresponding manuscript links in the same pass.
  const convert = (node: NodeJSON): NodeJSON => {
    const id = node.type === 'html_anchor' && targets.get(String(node.attrs?.id));
    return { ...node, ...(id && { attrs: { ...node.attrs, id } }),
      ...(node.marks && { marks: node.marks.map(mark => {
        const href = mark.attrs?.href;
        const target = mark.type === 'link' && typeof href === 'string' && href.startsWith('#') && targets.get(href.slice(1));
        return target ? { ...mark, attrs: { ...mark.attrs, href: '#' + target } } : mark;
      }) }),
      ...(node.content && { content: node.content.map(convert) }) };
  };
  for (const section of parts) section.body = convert(section.body);
  book.contents = { title: name.text, entries };
  return updates;
}

// Only regenerate a complete list of matching destinations in reading order.
// Extra text, annotations or custom subheading labels keep the page editable.
function generatedContents(part: BookSection, chapters: BookSection[], firstChapter?: number) {
  const [heading, ...lines] = part.body.content ?? [];
  // Writer moves the next heading's page start to the previous paragraph.
  if (lines.at(-1)?.type === 'page_break') lines.pop();
  if (heading?.type !== 'heading' || heading.content?.length !== 1 || !heading.content[0].text?.trim()
      || heading.content[0].text.length > 512 || /[\r\n]/u.test(heading.content[0].text)
      || (heading.content[0].text !== 'Contents' && !chapters.every(chapter => openingMarker(chapter.body.content?.[0], generatedMarker)))
      || heading.content[0].marks?.some(mark => !['font_family', 'font_size', 'strong'].includes(mark.type))) return;
  const indent = (line?: NodeJSON) => (line?.attrs?.layout as ParagraphLayout | undefined)?.indentStart;
  const updates: Partial<BookSection>[] = [];
  let index = 0;
  let body = false, back = false;
  for (const chapter of chapters) {
    const first = chapter.body.content?.[0];
    const id = openingMarker(first, generatedMarker) ?? openingMarker(first, /^FountainBookmark_\d+$/);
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
      updates.push({ kind: ending ? 'back' : 'front', omitFromContents: true,
        ...(!chapter.titleFromHeading && { omitTitle: true, title: ending ? 'Back matter' : 'Front matter' }) });
      continue;
    }
    const label = contentsLink(lines[index++], id);
    if (!label || label.length > 512) return;
    const update: Partial<BookSection> = { kind: front ? 'front' : ending ? 'back' : 'chapter' };
    if (!chapter.titleFromHeading) Object.assign(update, { omitTitle: true, title: label });
    else if (label !== chapter.title) update.contentsLabel = label;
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

function illustratedOpening(book: Book) {
  const [title, contents, ...chapters] = book.sections;
  const opening = title.body.content;
  return !title.titleFromHeading && contents?.titleFromHeading && chapters.length > 0
    && /^(?:table of )?contents$/i.test(contents.title.trim())
    && opening?.[0]?.type === 'image_super' && isBookCover(opening[0].attrs?.src)
    && opening.slice(1).every(node => node.type === 'paragraph' &&
      (node.content ?? []).every(child => child.type === 'html_anchor' || child.type === 'text'));
}

export function canRepairOpening(book: Book) {
  return book.sections.length >= 3 && !book.originalEPUB && !book.contents && !book.sections.some(part => part.titlePage)
    && book.sections[0].kind === 'chapter' && book.sections[1]?.kind === 'chapter'
    && book.sections.slice(2).some(part => part.kind === 'chapter')
    && book.sections.slice(0, 2).every(part => !part.contentsBookmark && !part.contentsLabel)
    && (!book.coverImage || book.coverImage === book.sections[0].body.content?.[0]?.attrs?.src)
    && illustratedOpening(book);
}

export function repairOpening(book: Book): Book {
  if (!canRepairOpening(book)) throw Error('The opening pages have changed.');
  const copy = { ...book, id: crypto.randomUUID(), publicationId: book.publicationId ?? book.id,
    sections: book.sections.map(section => ({ ...section })) };
  const image = copy.sections[0].body.content![0];
  const alt = image.attrs?.alt;
  if (copy.title === copy.sections[0].title && typeof alt === 'string' && alt.trim() &&
      alt.length <= 512 && !/[\r\n]/.test(alt) && !/\.(png|jpe?g)$/i.test(alt)) copy.title = alt.trim();
  restoreIllustratedOpening(copy, []);
  return copy;
}

function restoreIllustratedOpening(book: Book, notes: string[]) {
  const [title, contents] = book.sections;
  const opening = title.body.content!;
  // Some Word books put a volume label and the Contents destination just
  // after the cover. Keep the source blocks and anchors in reading order.
  title.kind = 'front';
  title.titlePage = true;
  title.title = 'Cover';
  book.coverImage = opening[0].attrs!.src as string;
  contents.kind = 'front';
  contents.omitFromContents = true;
  book.omitPrintContents = true;
  // A short bookmarked label with keep-next belongs to the heading after
  // it. Splitting at H1 alone would strand it on a sheet of its own.
  for (let index = 1; index < book.sections.length; index++) {
    const before = book.sections[index - 1], next = book.sections[index];
    const label = before.body.content?.at(-1);
    if (!next.titleFromHeading || label?.type !== 'paragraph' ||
        !(label.attrs?.layout as ParagraphLayout | undefined)?.keepWithNext ||
        !label.content?.some(node => node.type === 'html_anchor') ||
        !label.content.every(node => node.type === 'html_anchor' || node.type === 'text') ||
        label.content.map(node => node.text ?? '').join('').length > 80) continue;
    before.body = { ...before.body, content: before.body.content!.slice(0, -1) };
    next.body = { ...next.body, content: [label, ...next.body.content ?? []] };
    next.titleFromHeading = false;
    next.omitTitle = true;
  }
  notes.push('Kept the opening illustration and contents as front matter. The original contents replace the generated print list.');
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
  const updates = chapters.length && title.titleFromHeading && (generatedContents(contents, chapters, firstChapter)
    ?? authoredContents(book, title, contents, chapters));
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
    if (book.contents) notes.push('Restored the linked Word contents and their nesting from the manuscript.');
    else {
      const name = contents.body.content?.[0].content?.[0].text;
      if (name && name !== 'Contents') book.contentsHeading = name;
      notes.push('The linked Word contents list was rebuilt from the matching chapter headings.');
    }
  } else if (!roman && illustratedOpening(book)) {
    restoreIllustratedOpening(book, notes);
  } else if (roman || chapters.some(part => {
    const opening = part.body.content?.[0].content?.[0];
    return opening?.type === 'html_anchor' && (contents?.title === 'Contents' || String(opening.attrs?.id).startsWith('FountainToc')) &&
      /^Fountain(Toc)?(Front|Chapter|Unlisted|Back|BackUnlisted|Bookmark)_/.test(String(opening.attrs?.id));
  })) {
    notes.push('The original opening pages remain in the manuscript. Check for duplicate title or contents pages before publishing.');
  }
  if (!updates && !roman) return;
  if (!restoreNumbers(book, roman) && roman) {
    notes.push('Word uses a custom running template. Check the numbering restart before printing.');
  }
}
