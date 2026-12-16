import { maxReadingFileBytes, epubSizeError, maxEPUBBytes, maxExpandedEPUBBytes, studioEPUB } from './epub-limits';
import { wordMediaBytes } from './word-limits';
import { renderChartPicture } from './epub-charts';
import { previewBlock, unreadableImages } from './book-images';
import { localImagePath, webImage } from './markdown-images';
import { bookmarkContainer, chapterDestinations, chapterLinkReview, reservedChapterLinks, withBookmark } from './chapter-links';
import { ebookContents } from './ebook-contents';
import { addReaderMargins } from './epub-margins';
import { MAX_CHAPTER_BYTES } from '../../../../src/epub/profile';
import { renderLabHTMLMath, type MathFallback } from '../conversion-html-math';
import { HTMLExporter, Schema, composeExtensions } from 'fountainjs-editor';
import { resolveParagraphGap, type NodeJSON, type ParagraphLayout } from 'fountainjs-editor';
import { renderedLinkDestination } from '../../../../src/core/link-destination';
import { rasterDimensions } from '../../../../src/core/raster-dimensions';
import { contentsHierarchyMessage } from '../../../../src/epub/contents-order';
import { bookContents, missingContentsLinks, validateBookXML, type BookContentsEntry } from './book-contents';
import { distinctPublicationFootnotes, footnoteIssues, isFootnoteDefinition } from './publication-footnotes';
import { hasRunningPageNumbers, isRunningTemplate, publicationTemplates, withRunningHeaders } from './page-numbering';
import { hasVisibleText, additionalAuthors, bookByline, originalEPUBBytes, PublicationFieldError, invalidXMLText, firstInvalidXMLCharacter, type CharacterTarget, bookExtensions, bookMarginMm, bookPrintSetup, inReadingOrder, schema, usesBodyHeading, type Book, type BookSection } from './project';
import { firstStrongDirection } from '../../../../src/core/first-strong-direction';

const generatedDir = (text: string, direction?: BookSection['direction']) =>
  !direction && firstStrongDirection(text) === 'rtl' ? { dir: 'rtl', align: 'right' } : {};
const textBlock = (type: string, text: string, direction?: BookSection['direction']): NodeJSON => ({
  type,
  attrs: { ...(type === 'heading' && { level: 1 }), ...generatedDir(text, direction) },
  content: [{ type: 'text', text }],
});
const originalTitlePage = (book: Book) => book.sections.find(section => section.titlePage);
// Only promote an uncaptioned leading image that is also the selected cover.
// Keep other title-page illustrations, captions and bookmarks where authored.
function leadingCover(book: Book) {
  const first = originalTitlePage(book)?.body.content?.[0];
  return first?.type === 'image_super' && !first.attrs?.caption && !first.content?.length
    && first.attrs?.src === book.coverImage && book.coverImage ? first : undefined;
}

function manuscriptContents(book: Book) {
  return book.omitPrintContents && book.sections.find(s => s.kind === 'front' && s.omitFromContents
    && /^(?:table of )?contents$/i.test(s.title.trim()));
}

function separateCover(book: Book, titlePage = originalTitlePage(book)) {
  const matches = (node: NodeJSON): boolean => (['image_super', 'inline_image'].includes(node.type)
    && node.attrs?.src === book.coverImage) || node.content?.some(matches) === true;
  return book.coverImage && (!titlePage || !matches(titlePage.body)) ? book.coverImage : undefined;
}
interface Subheading { label: string; id: string }

// Generate destinations in the publication copy only. A reopened Studio EPUB
// can already have anchors, including ones referenced by the author's prose.
export function outlinedSections(book: Book, format: 'epub' | 'docx' | 'original' = 'epub') {
  const sections = distinctPublicationFootnotes(inReadingOrder(book));
  const used = sections.some(s => s.listHeadings) ? reservedDestinations(book) : new Set<string>();
  let next = 999999;
  return sections.map(section => {
    const subheadings: Subheading[] = [];
    if (!section.listHeadings || book.contents) return { ...section, subheadings };
    const content = section.body.content?.map((node, index) => {
      if (node.type !== 'heading' || Number(node.attrs?.level ?? 1) < 2 || (!index && usesBodyHeading(section))) return node;
      const label = schema.nodeFromJSON(node).textContent.replace(/\s+/gu, ' ').trim();
      if (!label) return node;
      const existing = node.content?.[0];
      const anchor = existing?.type === 'html_anchor' && existing.attrs?.id;
      if (typeof anchor === 'string' && (/^epub-bookmark-[1-9]\d{0,5}$/u.test(anchor)
          || (format === 'docx' && /^FountainBookmark_\d+$/u.test(anchor)))) {
        subheadings.push({ label, id: anchor });
        return node;
      }
      if (format === 'original') throw Error('Use Export EPUB to create new subheading destinations.');
      while (next && used.has('epub-bookmark-' + next)) next--;
      if (!next) throw Error('No free bookmarks remain for subheadings.');
      const id = 'epub-bookmark-' + next--;
      subheadings.push({ label, id });
      return { ...node, content: [{ type: 'html_anchor', attrs: { id } }, ...(node.content ?? [])] };
    });
    return { ...section, subheadings, body: { ...section.body, content } };
  });
}

function continuesHeading(prior: BookSection | undefined, s: BookSection) {
  return prior?.leadsIntoHeading && prior.importedSectionIndex !== undefined
    && s.importedSectionIndex === prior.importedSectionIndex + 1 && s.kind === 'chapter' && prior.kind === 'chapter'
    && prior.body.content?.length === 1 && usesBodyHeading(prior) && usesBodyHeading(s);
}

export function parts(book: Book, positions?: Map<NodeJSON, number>, format: 'epub' | 'docx' = 'epub'): Array<Pick<BookSection, 'title' | 'language' | 'direction' | 'contentsLabel' | 'omitFromContents'> & { continueHeading?: boolean; subheadings?: Subheading[]; id?: string; bookmark?: string; content: readonly NodeJSON[] }> {
  const originalTitle = originalTitlePage(book);
  const links = chapterDestinations(book, true);
  return [
    ...(!originalTitle ? [{ title: 'Title page', content: [textBlock('heading', book.title), textBlock('paragraph', bookByline(book))] }] : []),
    ...outlinedSections(book, format).map((s, index, all) => {
      const prior = all[index - 1];
      const continueHeading = continuesHeading(prior, s);
      const body = s.body.content ?? [];
      if (positions) body.forEach((node, index) => positions.set(node, index));
      const content = s.titlePage || s.omitTitle || usesBodyHeading(s) ? body : [textBlock('heading', s.title, s.direction), ...body];
      return {
        subheadings: s.subheadings, continueHeading,
        id: s.id, bookmark: links.get(s.id),
        title: s.titlePage ? 'Title page' : s.title,
        contentsLabel: s.contentsLabel,
        omitFromContents: s.omitFromContents,
        language: s.language,
        direction: s.direction,
        content: s.contentsBookmark ? withBookmark(content, s.contentsBookmark, positions) : content,
      };
    }),
  ];
}

function wordContents(book: Book, chapters: ReturnType<typeof parts>, authored: ReturnType<typeof bookContents>, positions?: Map<NodeJSON, number>) {
  // An unresolved manuscript reference must never acquire a destination
  // just because the printed contents need a synthetic chapter bookmark.
  const used = reservedDestinations(book);
  const roles = new Map(book.sections.map(part => [part.id, part.kind]));
  let sectionNumber = 1;
  const destinations = chapters.map(chapter => {
    let id = chapter.bookmark;
    const opening = chapter.content[0]?.content?.[0];
    const existing = opening?.type === 'html_anchor' && opening.attrs?.id;
    if (!positions) {
      // Native Word bookmark names carry the outline role even without a
      // numbering restart. Keep separately referenced destinations intact.
      const role = chapter.id && roles.get(chapter.id);
      const prefix = authored ? (role === 'front' ? 'FountainTocFront_' : role === 'back' ? 'FountainTocBack_' : 'FountainTocChapter_')
        : role === 'back' ? (chapter.omitFromContents ? 'FountainBackUnlisted_' : 'FountainBack_')
        : chapter.omitFromContents ? 'FountainUnlisted_' : role === 'front' ? 'FountainFront_' : 'FountainChapter_';
      if (id) chapter.content = withBookmark(chapter.content, id);
      if (typeof existing === 'string' && existing.startsWith(prefix) && /^\d+$/.test(existing.slice(prefix.length))) {
        return existing;
      }
      do { id = prefix + sectionNumber++; } while (used.has(id));
    } else if (!id) {
      if (typeof existing === 'string' && /^FountainBookmark_\d+$/.test(existing)) return existing;
      do { id = 'book-section-' + sectionNumber++; } while (used.has(id));
    }
    used.add(id);
    chapter.content = withBookmark(chapter.content, id, positions);
    return id;
  });
  const entry = (label: string, target: string | undefined, depth: number, direction?: BookSection['direction']): NodeJSON => ({
    type: 'paragraph',
    attrs: { ...generatedDir(label, direction), layout: { unit: 'pt', indentStart: depth * 14, fontFamily: 'Georgia', fontSize: 11 } },
    content: [{ type: 'text', text: label, ...(target && { marks: [
      { type: 'link', attrs: { href: '#' + target, target: '_self' } }, { type: 'underline' },
    ] }) }],
  });
  const titleOffset = Number(!!originalTitlePage(book));
  const nested = (item: BookContentsEntry, depth: number): NodeJSON[] => {
    const destination = item.sectionIndex === undefined ? item.target : destinations[item.sectionIndex - titleOffset];
    return item.sectionIndex !== undefined && !destination ? [] : [
      entry(item.label, destination, depth), ...item.children.flatMap(child => nested(child, depth + 1)),
    ];
  };
  const sources = new Map<NodeJSON, typeof chapters[number]>();
  const entries = authored
    ? authored.completeEntries.flatMap(item => nested(item, 0))
    : chapters.flatMap((chapter, index) => {
      if (chapter.omitFromContents) return [];
      const label = entry(chapter.contentsLabel?.trim() || chapter.title, destinations[index], 0, chapter.direction);
      const rows = [label, ...(chapter.subheadings ?? []).map(item => entry(item.label, item.id, 1, chapter.direction))];
      for (const row of rows) sources.set(row, chapter);
      return rows;
    });
  const title = authored?.title ?? (book.contentsHeading?.trim() || 'Contents');
  return { sources, title, content: [textBlock('heading', title), ...entries] };
}

function pagedParts(book: Book, outline = parts(book), authored = bookContents(book), positions?: Map<NodeJSON, number>) {
  const imported = outline.flatMap(part => part.content.filter(isRunningTemplate));
  const templates = publicationTemplates(withRunningHeaders(imported, book), book.pageNumbering);
  const footnotes = outline.flatMap(part => part.content.filter(isFootnoteDefinition));
  const [title, ...chapters] = outline.map(part => ({
    ...part, content: part.content.filter(node => !isRunningTemplate(node) && !isFootnoteDefinition(node)),
  }));
  const contents = wordContents(book, chapters, authored, positions);
  const image = book.printScope === 'interior' ? undefined : separateCover(book);
  const cover = image ? {
    title: 'Cover', content: [{ type: 'image_super', attrs: { src: image, alt: book.title + ' cover' } }],
  } : undefined;
  const sections: ReturnType<typeof parts> = [...(cover ? [cover] : []), title, contents, ...chapters];
  return { title, cover, contents, sections, stories: [...templates, ...footnotes] };
}

function needsPageBreak(previous: readonly NodeJSON[] | undefined, next: NodeJSON | undefined) {
  if (!previous || !next || next.type === 'page_break' || (next.attrs?.layout as ParagraphLayout | undefined)?.pageBreakBefore) return false;
  // Some EPUBs put empty styled lines between a manual break and a chapter
  // opening. Keep those lines on the new page without forcing another sheet.
  for (let i = previous.length - 1; i >= 0; i--) {
    const block = previous[i];
    if (block.type === 'page_break') return false;
    if (block.type !== 'paragraph' && block.type !== 'heading') return true;
    if (block.content?.some(child => child.type !== 'text' || /[^ \t\r\n]/u.test(child.text ?? ''))) return true;
    if ((block.attrs?.layout as ParagraphLayout | undefined)?.pageBreakBefore) return false;
  }
  return true;
}

export function bookPrintFlow(book: Book) {
  // Record manuscript positions before filtering detached stories and inserting bookmarks.
  const positions = new Map<NodeJSON, number>();
  const { title, cover, contents, sections, stories } = pagedParts(book, parts(book, positions), bookContents(book), positions);
  const opening = leadingCover(book);
  let coverSheet: (typeof sections)[number] | undefined = cover;
  if (opening && title.content[0]?.attrs?.src === opening.attrs?.src) {
    const [image, ...rest] = title.content;
    title.content = rest;
    if (book.printScope !== 'interior') {
      const first = { title: 'Cover', content: [image], id: title.id };
      coverSheet = first;
      sections.unshift(first);
    }
  }
  const flow: { node: NodeJSON; edit?: { section: string; boundary: number }; kind?: 'cover' | 'title' | 'contents'; section?: string; lang?: string; dir?: BookSection['direction'] }[] = [];
  let previous: readonly NodeJSON[] | undefined;
  for (const section of sections) {
    // Keep chapter bookmarks even when the generated list is hidden in print.
    if (section === contents && book.omitPrintContents) continue;
    const first = section.content[0];
    if (!section.continueHeading && needsPageBreak(previous, first)) {
      flow.push({ node: { type: 'page_break' } });
    }
    if (first) previous = section.content;
    const firstContent = section.content.find(node => node.type !== 'page_break');
    for (const node of section.content) flow.push({
      node, kind: section === title ? 'title' : section === coverSheet ? 'cover' : section === contents ? 'contents' : undefined,
      edit: section.id && positions.has(node) ? { section: section.id, boundary: positions.get(node)! } : undefined,
      section: node === firstContent ? section.id : undefined,
      lang: contents.sources.get(node)?.language ?? section.language,
      dir: contents.sources.get(node)?.direction ?? section.direction,
    });
  }
  for (const node of stories) flow.push({ node });
  return { document: schema.nodeFromJSON({ type: 'doc', content: flow.map(item => item.node) }), flow };
}

function fitWordOpeningImage(node: NodeJSON, maxWidth: number, maxHeight: number): NodeJSON {
  if (node.type !== 'image_super' || typeof node.attrs?.src !== 'string') return node;
  const embedded = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/iu.exec(node.attrs.src);
  if (!embedded) return node;
  let size: ReturnType<typeof rasterDimensions>;
  try {
    size = rasterDimensions(Uint8Array.from(atob(embedded[2]), char => char.charCodeAt(0)), embedded[1].toLowerCase());
  } catch {
    return node;
  }
  if (!size) return node;
  const [width, height] = size;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  const pixels = (length: number) => Math.max(1, Math.floor(length * scale * 100) / 100) + 'px';
  return { ...node, attrs: { ...node.attrs, width: pixels(width), height: pixels(height) } };
}

// Page layout uses 17 CSS px Georgia. Resolve the inherited sizes here,
// rounded to Word half points. Explicit paragraph and run fonts still win.
const wordHeadingPoints = [25.5, 21, 15, 13, 10.5, 8.5];
function headerText(node: NodeJSON): NodeJSON {
  if (node.type === 'text' && !node.marks?.some(mark => mark.type === 'strong')) {
    return { ...node, marks: [...(node.marks ?? []), { type: 'strong' }] };
  }
  return node.content?.length ? { ...node, content: node.content.map(headerText) } : node;
}

// Some EPUBs repeat the same line height on every run, including breaks.
// Word only has paragraph spacing. Leave mixed runs for the loss report.
function wordLineSpacing(node: NodeJSON, layout?: ParagraphLayout) {
  if (layout?.lineHeightRule || !node.content?.length) return;
  const height = (run: NodeJSON) => run.marks?.find(mark => mark.type === 'line_height')?.attrs?.lineHeight;
  const value = height(node.content[0]);
  if (typeof value !== 'string' || !node.content.every(run =>
    (run.type === 'text' || run.type === 'hard_break') && height(run) === value)) return;
  const match = /^(\d+(?:\.\d+)?)(px|em|%)?$/.exec(value);
  if (!match) return;
  const amount = Number(match[1]);
  const spacing = match[2] === 'px'
    ? { lineHeight: amount * .75, lineHeightUnit: 'pt', lineHeightRule: 'exact' }
    : { lineHeight: match[2] === '%' ? amount / 100 : amount, lineHeightUnit: 'multiple', lineHeightRule: 'auto' };
  const content = node.content.map(run => ({ ...run, marks: run.marks?.filter(mark => mark.type !== 'line_height') }));
  return { spacing, content };
}

// Word collapses neighbouring paragraph margins. EPUB padding adds to the
// opposite edge instead. Store that gap once on the following paragraph.
function wordGaps(blocks: NodeJSON[]) {
  const layout = (node: NodeJSON) => node.type === 'paragraph' || node.type === 'heading'
    ? node.attrs?.layout as ParagraphLayout | undefined : undefined;
  for (let i = 1; i < blocks.length; i++) {
    const previous = blocks[i - 1], next = blocks[i];
    const left = layout(previous), right = layout(next);
    if (!left?.spacingAfter || !right?.spacingBefore || right.pageBreakBefore ||
        (!left.innerSpacing && !right.innerSpacing)) continue;
    const gap = resolveParagraphGap(left, right);
    if (gap <= Math.max(left.spacingAfter, right.spacingBefore) || gap > 100_000) continue;
    blocks[i - 1] = { ...previous, attrs: { ...previous.attrs, layout: { ...left, spacingAfter: 0 } } };
    blocks[i] = { ...next, attrs: { ...next.attrs, layout: { ...right, spacingBefore: gap } } };
  }
  return blocks;
}

export function importedParagraphFont(node: NodeJSON) {
  const font: { fontFamily?: string; fontSize?: string } = {};
  const layout = node.attrs?.layout as ParagraphLayout | undefined;
  if (node.type !== 'paragraph' || layout?.lineHeightUnit !== 'multiple') return font;
  // EPUB import can carry a paragraph's uniform font on its text runs. Match
  // the source line box before measuring the sheet without changing the draft.
  const runs = node.content?.filter(run => run.type === 'text') ?? [];
  const textRuns = runs.filter(run => run.text?.trim());
  const sample = textRuns.length ? textRuns : runs;
  for (const [mark, attribute, style] of [
    ['font_size', 'size', 'fontSize'], ['font_family', 'family', 'fontFamily'],
  ] as const) {
    if (layout[style] !== undefined) continue;
    const value = sample[0]?.marks?.find(item => item.type === mark)?.attrs?.[attribute];
    if (typeof value === 'string' && (style === 'fontFamily' || /^\d+(?:\.\d+)?(?:pt|px)$/u.test(value))
      && sample.every(run => run.marks?.find(item => item.type === mark)?.attrs?.[attribute] === value)) {
      font[style] = value;
    }
  }
  return font;
}

function wordParagraphs(node: NodeJSON, inherited: BookSection['direction'], afterTable = false, header = false): NodeJSON {
  const direction = node.attrs?.dir ?? inherited;
  const dir = direction === 'ltr' || direction === 'rtl' ? direction : undefined;
  if (node.type === 'image_super' && (node.content?.length || node.attrs?.caption)) {
    // Studio captions inherit Georgia at .875em, about 11 Word points.
    const layout = node.attrs?.captionLayout as ParagraphLayout | undefined;
    return { ...node, attrs: { ...node.attrs, captionLayout: {
      unit: 'pt', fontFamily: 'Georgia', fontSize: 11, ...layout,
    } } };
  }
  if (node.type !== 'heading' && node.type !== 'paragraph') {
    // Word stores the reading direction and font on the inner paragraphs.
    const bold = node.type === 'table_header' || (header && node.type !== 'table');
    const content = node.content;
    return content?.length ? { ...node, content: wordGaps(content.map((child, index) =>
      wordParagraphs(child, dir, content[index - 1]?.type === 'table', bold))) } : node;
  }
  const fontSize = node.type === 'heading' ? wordHeadingPoints[Number(node.attrs?.level ?? 1) - 1] : 13;
  const layout = node.attrs?.layout as ParagraphLayout | undefined;
  const body = header && node.attrs?.emphasis !== 'explicit' ? headerText(node) : node;
  const line = wordLineSpacing(body, layout);
  return { ...body, ...(line && { content: line.content }), attrs: { ...node.attrs, ...(dir && { dir }), layout: {
    unit: 'pt', fontFamily: 'Georgia', fontSize, ...line?.spacing,
    // Tables have a 1.25em bottom margin in the page preview.
    ...(afterTable && !layout?.pageBreakBefore && { spacingBefore: 16 }),
    ...layout,
  } } };
}

async function wordDocument(book: Book, outline: ReturnType<typeof parts>, authored: ReturnType<typeof bookContents>, warnings: string[]) {
  const { title, cover, contents, sections, stories } = pagedParts(book, outline, authored);
  if (!cover && book.coverImage && !separateCover(book)) {
    const { coverBookmark } = await import('./word-cover');
    const id = title.content[0]?.type === 'heading' && await coverBookmark(book.coverImage);
    if (id && !reservedDestinations(book).has(id)) title.content = withBookmark(title.content, id);
    else warnings.push('The title page keeps its artwork. Choose the cover again after importing this Word document.');
  }
  const setup = bookPrintSetup(book);
  const paper = setup.word;
  const bodyWidth = (paper.width - paper.marginLeft - paper.marginRight) * 96 / 72;
  const bodyHeight = (paper.height - paper.marginTop - paper.marginBottom) * 96 / 72;
  const content: NodeJSON[] = [];
  const sectionIds: (string | undefined)[] = [];
  const directions: BookSection['direction'][] = [];
  const languages: (string | undefined)[] = [];
  const restart = book.pageNumbering?.format === 'roman-front' && !hasRunningPageNumbers(book)
    ? book.sections.find(part => part.kind === 'chapter')?.id : undefined;
  let romanFrontMatterBlocks: number | undefined;
  let previous: readonly NodeJSON[] | undefined;
  for (const section of sections) {
    const openingArt = section === cover || section === title;
    const [first, ...rest] = openingArt ? section.content.map(node =>
      fitWordOpeningImage(node, bodyWidth, section === cover ? bodyHeight - 44 : bodyHeight * .56)) : section.content;
    if (!first) continue;
    const boundary = restart !== undefined && section.id === restart;
    if (boundary) romanFrontMatterBlocks = content.length;
    const breakBefore = !boundary && !section.continueHeading && needsPageBreak(previous, first);
    previous = section.content;
    if ((first.type === 'paragraph' || first.type === 'heading') && breakBefore) {
      content.push({ ...first, attrs: { ...first.attrs, layout: {
        unit: 'pt',
        ...(first.attrs?.layout as ParagraphLayout | undefined),
        pageBreakBefore: true,
      } } });
    } else {
      if (breakBefore) content.push({ type: 'page_break' });
      content.push(first);
    }
    content.push(...rest);
    // Index the emitted Word body, including generated headings and page breaks.
    // Synthetic cover, contents and detached stories have no editable section.
    while (sectionIds.length < content.length) {
      const index = sectionIds.length;
      const source = contents.sources.get(content[index]) ?? section;
      directions.push(source.direction);
      sectionIds.push(section.id);
      languages.push(source.language);
    }
  }
  if (typeof window !== 'undefined' && content.some(block => block.type === 'table')) {
    const { measureWordTables } = await import('./word-table-widths');
    await measureWordTables(content, setup, warnings);
  }
  for (let [index, block] of content.entries()) {
    // A larger paragraph default than the visible runs expands the line box
    // when Word returns the manuscript, even when every run is unchanged.
    if (book.originalEPUB && block.type === 'paragraph') {
      const { fontFamily, fontSize } = importedParagraphFont(block);
      const points = fontSize && parseFloat(fontSize) * (fontSize.endsWith('px') ? .75 : 1);
      const size = points && points >= 1 && points <= 384 ? points : undefined;
      if (fontFamily || size) block = { ...block, attrs: { ...block.attrs, layout: {
        ...block.attrs?.layout as ParagraphLayout, ...(fontFamily && { fontFamily }), ...(size && { fontSize: size }),
      } } };
    }
    content[index] = wordParagraphs(block, directions[index], content[index - 1]?.type === 'table');
  }
  const document = schema.nodeFromJSON({ type: 'doc', attrs: { pageSettings: paper }, content: [...wordGaps(content), ...stories] });
  const storyLanguages = new Map(outline.flatMap(section =>
    section.content.filter(isFootnoteDefinition).map(note => [note, section.language] as const)));
  for (const story of stories) languages.push(storyLanguages.get(story));
  return { document, sectionIds, languages, romanFrontMatterBlocks };
}

export function validatePublication(book: Book, draftPreview = false) {
  if (!hasVisibleText(book.title)) throw new PublicationFieldError('title', 'Enter a book title with visible text before exporting.');
  if (!draftPreview && !hasVisibleText(book.author)) throw new PublicationFieldError('author', 'Enter an author name with visible text before exporting.');
  if (additionalAuthors(book).some(name => !hasVisibleText(name)))
    throw new PublicationFieldError('additionalAuthors', 'Enter a visible name on each author line or clear the line.');
  if (!book.contents && book.contentsHeading?.trim() && !hasVisibleText(book.contentsHeading))
    throw new PublicationFieldError('contentsHeading', 'Enter a visible contents heading or clear it to use the default.');
  try {
    if (!Intl.getCanonicalLocales(book.language).length) throw Error();
  } catch {
    throw new PublicationFieldError('language', 'Enter a valid publication language, such as en or it.');
  }
  for (const section of inReadingOrder(book)) {
    if (!hasVisibleText(section.title))
      throw new PublicationFieldError('section', 'Enter a section title with visible text for the table of contents.', section.id);
    if (!book.contents && !section.omitFromContents && section.contentsLabel?.trim() && !hasVisibleText(section.contentsLabel))
      throw new PublicationFieldError('contentsLabel', 'Enter a visible contents label or clear it to use the section title.', section.id);
  }
}
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const authoredContentsStyle = 'nav[data-fountain-book-contents="authored"] ol { list-style-type: none; }';
const previewStyles = `
  @page { size: auto; margin: ${bookMarginMm}mm; }
  * { box-sizing: border-box; }
  body { max-width: 42em; margin: 0 auto; padding: 8%; font: 17px/1.7 Georgia, serif; color: #202822; overflow-wrap: anywhere; }
  header, section, nav { padding: 2em 0; border-bottom: 1px solid #ddd; }
  h1 { font-size: 2.2em; line-height: 1.15; }
  h2 { line-height: 1.3; }
  ${authoredContentsStyle}
  img { max-width: 100%; height: auto !important; object-fit: contain; }
  figure { max-width: 100%; margin-inline: auto; }
  .cover { padding: 0; border: 0; display: grid; place-items: center; break-after: page; }
  .cover img { display: block; width: auto; max-height: 100vh; object-fit: contain; }
  .cover + .title-page:empty { display: none; }
  @media screen {
    body:has(.cover) { max-width: none; padding: 0; }
    body:has(.cover) > :not(.cover) { width: min(84%, 42em); margin-inline: auto; }
    .cover {
      height: 100dvh; margin: 0 0 2rem; padding: 3dvh 4vw;
      background: radial-gradient(ellipse at center, #464d48, #202623);
    }
    .cover img {
      width: auto; height: auto !important; max-width: 92vw; max-height: 94dvh;
      box-shadow: 0 1.25rem 2rem #0007, 0 2px 5px #0006;
    }
  }
  .title-page { padding-top: 0; }
  .title-page img { width: auto !important; height: auto !important; max-height: 68vh; object-fit: contain; }
  blockquote { padding-inline-start: 1em; border-inline-start: 2px solid #87998c; }
  table { border-collapse: collapse; width: 100%; max-width: 100%; overflow-wrap: anywhere; }
  table[style*="--fountain-grid-width"] { width: min(100%, var(--fountain-grid-width)) !important; }
  table:has([data-colwidth]) { table-layout: fixed !important; }
  table[data-fountain-table-layout='fixed'] > tbody > tr > :is(td, th)[data-colwidth] { width: auto !important; }
  td, th { border: 1px solid #aaa; padding: .4em; }
  pre { white-space: pre-wrap; }
  a { color: #245947; }
  a[aria-disabled="true"] { color: #933b21; text-decoration: underline dotted; }
  @media screen {
    hr[data-fountain-page-break] {
      border: 0;
      border-top: 1px dashed #87998c;
      margin: 2.25em 0;
      color: #496052;
      text-align: center;
    }
    hr[data-fountain-page-break]::after {
      content: 'Page break';
      display: block;
      padding-top: .35em;
      font: 12px/1.5 system-ui, sans-serif;
    }
  }
  @media print {
    body { max-width: none; margin: 0; padding: 0; }
    nav, section:not(.title-page) { break-before: page; }
    header, section, nav { border: 0; }
    @page bookCover { margin: 0; }
    .cover { page: bookCover; height: 100vh; }
    .cover img { height: 100vh !important; width: 100%; max-height: none; }
    h1, h2, h3 { break-after: avoid; }
    img { max-height: 80vh; object-fit: contain; }
    figure, img, tr { break-inside: avoid; }
    hr[data-fountain-page-break] {
      display: block;
      border: 0;
      height: 0;
      margin: 0;
      page-break-after: always;
      break-after: page;
    }
  }
`;

function contentsEntry(list: Element, label: string, href?: string, children: Element[] = []) {
  const nav = list.ownerDocument;
  const li = nav.createElementNS(list.namespaceURI, 'li');
  const text = nav.createElementNS(list.namespaceURI, href ? 'a' : 'span');
  if (href) text.setAttribute('href', href);
  if (invalidXMLText.test(label)) throw Error('A contents label contains a character that EPUB cannot store.');
  text.textContent = label;
  li.append(text);
  if (children.length) {
    const nested = nav.createElementNS(list.namespaceURI, 'ol');
    nested.append(...children);
    li.append(nested);
  }
  return li;
}

// A contents label is read in the navigation file, outside its chapter.
export function setContentsLanguage(link: Element, language?: string, direction?: string) {
  if (language) {
    // Match the EPUB exporter's canonical spelling and fallback.
    try {
      const code = Intl.getCanonicalLocales(language)[0];
      if (code) {
        link.setAttribute('lang', code);
        link.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:lang', code);
      }
    } catch { /* Invalid languages inherit the book language. */ }
  }
  if (direction) link.setAttribute('dir', direction);
}

// The list marker belongs to the list item, outside the link's direction scope.
export function contentsRowDirection(item: Element, label: string, direction?: BookSection['direction'], parentLabel?: string) {
  const resolved = direction ?? firstStrongDirection(label);
  if (resolved && (direction || resolved === 'rtl' || (parentLabel && firstStrongDirection(parentLabel) === 'rtl'))) {
    item.setAttribute('dir', resolved);
  }
}

// Browsers reserve marker space on the list's start side only. Rows can
// switch direction independently, so allow room on both sides of a mixed list.
const markerSpace = 'padding-right:3em';
export function generatedMarkerSpace(list: Element) {
  if (list.querySelector('li[dir="rtl"], li[dir="auto"]')) list.setAttribute('style', markerSpace);
  else if (list.getAttribute('style') === markerSpace) list.removeAttribute('style');
}

export function writeGeneratedContents(list: Element,
  sections: readonly (Pick<BookSection, 'title' | 'contentsLabel' | 'omitFromContents' | 'language' | 'direction'> & { subheadings?: Subheading[] })[],
  chapterFiles: readonly string[]) {
  if (sections.some(s => s.omitFromContents || s.contentsLabel?.trim())) {
    list.parentElement!.setAttribute('data-fountain-book-contents', 'custom');
  } else list.parentElement!.removeAttribute('data-fountain-book-contents');
  list.replaceChildren(...sections.flatMap((s, i) => {
    if (s.omitFromContents) return [];
    const label = s.contentsLabel?.trim();
    const children = s.subheadings?.map(heading => {
      const child = contentsEntry(list, heading.label, chapterFiles[i] + '#' + heading.id);
      contentsRowDirection(child, heading.label, s.direction, label || s.title);
      setContentsLanguage(child.firstElementChild!, s.language, s.direction);
      return child;
    });
    const item = contentsEntry(list, label || s.title, chapterFiles[i], children);
    if (children?.length) item.setAttribute('data-fountain-headings', 'true');
    contentsRowDirection(item, label || s.title, s.direction);
    setContentsLanguage(item.firstElementChild!, s.language, s.direction);
    if (label) item.firstElementChild!.setAttribute('data-fountain-label', 'custom');
    return [item];
  }));
  generatedMarkerSpace(list);
}

export function setGeneratedHeading(nav: Document, value?: string, bookTitle?: string) {
  const heading = nav.querySelector('nav#toc > h1')!;
  const title = value?.trim() || 'Contents';
  heading.textContent = title;
  if (title === 'Contents') heading.removeAttribute('dir');
  else heading.setAttribute('dir', 'auto');
  // Keep the internal title-page filename and chapter identity stable.
  // A localized contents page can link by book name without English UI text.
  if (bookTitle && title !== 'Contents') {
    const link = nav.querySelector('nav#toc > ol > li > a[href="chapter-1.xhtml"]');
    if (link) {
      link.textContent = bookTitle;
      if (!link.hasAttribute('dir')) contentsRowDirection(link.parentElement!, bookTitle);
      generatedMarkerSpace(nav.querySelector('nav#toc > ol')!);
    }
  }
  const landmark = nav.querySelector('a[href="nav.xhtml#toc"]');
  if (landmark) landmark.textContent = title;
}

export function addReadingLandmarks(nav: Document, firstChapter: string, firstBack?: string, contentsFile = 'nav.xhtml#toc') {
  const epub = 'http://www.idpf.org/2007/ops';
  const element = (tag: string) => nav.createElementNS(nav.documentElement.namespaceURI, tag);
  const landmarks = element('nav');
  landmarks.setAttributeNS(epub, 'epub:type', 'landmarks');
  landmarks.setAttribute('hidden', 'hidden');
  const heading = element('h2');
  heading.textContent = 'Book navigation';
  const list = element('ol');
  for (const [type, label, href] of [
    ['toc', 'Contents', contentsFile],
    ['bodymatter', 'Start of text', firstChapter],
    ...(firstBack ? [['backmatter', 'Back matter', firstBack]] : []),
  ]) {
    const item = element('li');
    const link = element('a');
    link.setAttributeNS(epub, 'epub:type', type);
    link.setAttribute('href', href);
    link.textContent = label;
    item.append(link);
    list.append(item);
  }
  landmarks.append(heading, list);
  nav.getElementsByTagName('body')[0].append(landmarks);
}
function reservedDestinations(book: Book) {
  const used = reservedChapterLinks(book);
  for (const key of [...used]) used.add(fragmentId(key));
  return used;
}

export function markMissingPreviewLinks(doc: Document | null) {
  if (doc) markInvalidDestinations(doc, false);
}

// Check the source before pagination. A single source block can appear on
// multiple sheets, and the page renderer gives each clone its own ID.
export function markInvalidDestinations(doc: Document | HTMLElement, printing: boolean) {
  const names = new Set<string>(), duplicates = new Set<string>();
  for (const element of doc.querySelectorAll('[id], a[name]')) {
    for (const name of new Set([element.id, element.matches('a') && element.getAttribute('name')])) {
      if (!name) continue;
      if (names.has(name)) duplicates.add(name);
      names.add(name);
    }
  }
  for (const link of doc.querySelectorAll('a[href^="#"]')) {
    const id = fragmentId(link.getAttribute('href')!.slice(1));
    if (!id || (!duplicates.has(id) && (printing || names.has(id)))) continue;
    if (printing) link.setAttribute('data-book-ambiguous-reference', id);
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
    link.setAttribute('title', duplicates.has(id)
      ? 'Multiple destinations. Use Check links and images to review this reference.'
      : 'Missing destination. Use Check links and images to repair this reference.');
  }
}

export type PreviewEquation = MathFallback & { section: string; title: string; path?: number[] };

function manuscriptEquations(section: BookSection) {
  const equations: { path: number[]; latex: unknown; display: boolean }[] = [];
  function collect(node: NodeJSON, path: number[]) {
    if (node.type === 'math_block' || node.type === 'inline_math') {
      equations.push({ path, latex: node.attrs?.latex, display: node.type === 'math_block' });
    }
    node.content?.forEach((child, index) => collect(child, [...path, index]));
  }
  section.body.content?.forEach((block, index) => {
    if (!isRunningTemplate(block)) collect(block, [index]);
  });
  return equations;
}

function previewSection(body: NodeJSON, original: BookSection, fallback: PreviewEquation[]) {
  const doc = schema.nodeFromJSON({ ...body, content: body.content?.filter(node => !isRunningTemplate(node)).map(previewBlock) });
  const html = HTMLExporter.export(doc, { document: false });
  const rendered = renderLabHTMLMath(html, doc);
  if (rendered.fallbacks.length) {
    // Preview can add heading bookmarks and replace local images with text.
    // Match by equation order, then use the manuscript path for editing.
    const equations = manuscriptEquations(original);
    for (const item of rendered.fallbacks) {
      const source = equations[item.ordinal - 1];
      fallback.push({ ...item, section: original.id, title: original.title,
        path: source?.latex === item.latex ? source.path : undefined });
    }
  }
  return rendered.html;
}

export function previewHTML(book: Book, fallback: PreviewEquation[] = []) {
  const originals = new Map(book.sections.map(section => [section.id, section]));
  const links = chapterDestinations(book, true);
  const sections = outlinedSections(book);
  const authored = bookContents(book);
  const used = reservedDestinations(book);
  let extra = sections.length;
  const ids = sections.map((_, index) => {
    let id = 'section-' + index;
    while (used.has(id)) id = 'section-' + extra++;
    return id;
  });
  const item = (section: BookSection, href: string, label: string, children = '') => '<li dir="' + (section.direction ?? 'auto') + '"><a href="' + href + '"' +
    (section.language ? ' lang="' + escape(section.language) + '"' : '') +
    (section.direction ? ' dir="' + section.direction + '"' : '') + '>' +
    escape(label) + '</a>' + (children ? '<ol>' + children + '</ol>' : '') + '</li>';
  const entries = (nodes: readonly BookContentsEntry[]): string => nodes.map(entry => {
    const target = entry.sectionIndex === undefined ? entry.target : ids[entry.sectionIndex];
    const label = target ? '<a href="#' + escape(target) + '">' + escape(entry.label) + '</a>' : '<span>' + escape(entry.label) + '</span>';
    return '<li>' + label + (entry.children.length ? '<ol>' + entries(entry.children) + '</ol>' : '') + '</li>';
  }).join('');
  const heading = escape(authored?.title ?? (book.contentsHeading?.trim() || 'Contents'));
  const mixed = !authored && sections.some(s => s.direction ? s.direction !== 'ltr'
    : firstStrongDirection(s.contentsLabel?.trim() || s.title) === 'rtl'
      || s.subheadings.some(child => firstStrongDirection(child.label) === 'rtl'));
  const toc =
    '<nav aria-label="' + heading + '"' + (authored ? ' data-fountain-book-contents="authored"' : '') + '><h2 dir="auto">' +
    heading + '</h2><ol' + (mixed ? ' style="' + markerSpace + '"' : '') + '>' +
    (authored ? entries(authored.completeEntries)
      : sections.map((s, i) => s.titlePage || s.omitFromContents ? '' : item(s, '#' + ids[i], s.contentsLabel?.trim() || s.title,
          s.subheadings.map(child => item(s, '#' + child.id, child.label)).join(''))).join('')) +
    '</ol></nav>';
  const opening = leadingCover(book);
  const sectionHTML = sections
    .map(
      (s, i) =>
        '<section id="' +
        ids[i] + '" tabindex="-1"' + (s.titlePage ? ' class="title-page"' : '') +
        (s.language ? ' lang="' + escape(s.language) + '"' : '') +
        (s.direction ? ' dir="' + s.direction + '"' : '') + '>' +
        (s.contentsBookmark ? '<a id="' + escape(s.contentsBookmark) + '"></a>' : '') +
        (links.has(s.id) ? '<a id="' + links.get(s.id) + '"></a>' : '') +
        (s.titlePage || s.omitTitle || usesBodyHeading(s) ? '' : (s.direction ? '<h1>' : '<h1 dir="auto">') + escape(s.title) + '</h1>') +
        (s.titlePage && opening && s.body.content?.length === 1 ? '' :
          previewSection(s.titlePage && opening ? { ...s.body, content: s.body.content?.slice(1) } : s.body, originals.get(s.id)!, fallback)) +
        '</section>'
    );
  const original = originalTitlePage(book);
  const cover = opening ? book.coverImage : separateCover(book, original);
  const title = original ? sectionHTML.shift()! : '<header><h1 dir="auto">' + escape(book.title) + '</h1><p dir="auto">' + escape(bookByline(book)) + '</p></header>';
  return (
    '<!DOCTYPE html><html lang="' +
    escape(book.language || 'en') +
    '"><head><meta charset="utf-8"><title>' +
    escape(book.title.trim() || 'Untitled manuscript') +
    '</title><style>' + previewStyles + '</style></head><body>' +
    (cover ? '<header class="cover"><img alt="Book cover" src="' + escape(cover) + '"></header>' : '') +
    title +
    (manuscriptContents(book) ? '' : toc) +
    '<main>' + sectionHTML.join('') + '</main>' +
    '</body></html>'
  );
}

export type ReviewTarget = CharacterTarget | {
  kind: 'link' | 'image' | 'equation' | 'footnote';
  linkedImage?: boolean;
  path: number[];
  label: string;
};

export type ReviewLocations = Map<string, Map<string, ReviewTarget[]>>;

// Generated headings, contents, and Kindle cover removal can shift paths.
// Match the whole sequence before offering a jump, even for identical formulas.
function equationTargets(originals: BookSection[], exported: { latex: unknown; display: boolean }[]) {
  const expected = originals.flatMap(section =>
    manuscriptEquations(section).map((eq, j) => ({ ...eq, id: section.id, ordinal: j + 1 })));
  if (expected.length !== exported.length || expected.some((eq, j) =>
    exported[j].latex !== eq.latex || exported[j].display !== eq.display)) return;
  return expected.map(({ id, path, ordinal, latex }) => ({
    id, target: { kind: 'equation' as const, path, label: ordinal + ' · ' + latex },
  }));
}

function addEquationTarget(targets: ReviewLocations, message: string, id: string, target: ReviewTarget) {
  const sections = targets.get(message) ?? new Map<string, ReviewTarget[]>();
  const entries = sections.get(id) ?? [];
  entries.push(target);
  sections.set(id, entries);
  targets.set(message, sections);
}

type Omissions = Map<string, Set<string>>;

function recordOmission(omitted: Omissions, id: string | undefined, source: string) {
  if (!id) return;
  const sources = omitted.get(id) ?? new Set<string>();
  sources.add(source);
  omitted.set(id, sources);
}

// Unknown or specialized content (media, tables, tasks, notes) is a reason
// to keep a chapter. Only flag a known empty text or layout skeleton.
const chapterSkeleton = new Set(['doc', 'paragraph', 'heading', 'text', 'blockquote', 'direction_scope',
  'inline_direction', 'html_anchor', 'hard_break', 'horizontal_rule', 'page_break']);

export class PublicationFootnoteError extends Error {
  constructor(readonly section: BookSection, readonly target: ReviewTarget, message: string) {
    super(message + ' Check “' + section.title + '”. Restore the note or replace the selected marker before publishing.');
  }
}

function reviewFootnotes(book: Book) {
  const issues = footnoteIssues(book.sections);
  const targets = new Map<string, ReviewTarget[]>();
  let missing = 0, ambiguous = 0;
  for (const section of book.sections) {
    const affected = issues.get(section.id);
    if (!affected) continue;
    const markers: ReviewTarget[] = [];
    const path: number[] = [];
    function visit(node: NodeJSON) {
      if (node.type === 'footnote_reference') {
        const reason = affected?.get(String(node.attrs?.id));
        if (!reason) return;
        if (reason === 'missing') missing++;
        else ambiguous++;
        markers.push({ kind: 'footnote', path: [...path], label: reason + ' destination ' + (markers.length + 1) });
      }
      node.content?.forEach((child, index) => {
        path.push(index);
        visit(child);
        path.pop();
      });
    }
    visit(section.body);
    targets.set(section.id, markers);
  }
  const warnings = [
    missing === 1 ? '1 footnote reference has no destination.' : missing ? missing + ' footnote references have no destination.' : '',
    ambiguous === 1 ? '1 footnote reference has multiple destinations.' : ambiguous ? ambiguous + ' footnote references have multiple destinations.' : '',
  ].filter(Boolean);
  return { targets, warnings };
}

export function checkLinksAndImages(book: Book, failed?: ReadonlySet<string>) {
  const notes = reviewFootnotes(book);
  const pendingImages = new Set<string>();
  if (book.coverImage && !failed) pendingImages.add(book.coverImage);
  const brokenCover = !!book.coverImage && !!failed?.has(book.coverImage);
  let brokenImages = 0;
  const { missing, ambiguous, duplicates } = chapterLinkReview(book);
  const sections = reviewSections(book, missing, 'link');
  const conflicts = duplicates.size ? reviewSections(book, ambiguous, 'link') : new Map<string, ReviewTarget[]>();
  const bookmarkConflicts: { section: string; path: number[]; title: string; kind: 'heading' | 'paragraph' }[] = [];
  let links = 0;
  let images = 0;
  let localImages = 0, webImages = 0;
  const emptyChapters: BookSection[] = [];
  const ordered = inReadingOrder(book);
  for (const [index, section] of ordered.entries()) {
    const following = ordered[index + 1];
    // Imported title/subtitle pairs can share a single reading file.
    let hasBody = section.kind !== 'chapter' || section.titlePage ||
      (following && continuesHeading(section, following));
    const skipHeading = usesBodyHeading(section);
    const targets = sections.get(section.id) ?? [];
    links += targets.length;
    targets.push(...(notes.targets.get(section.id) ?? []));
    targets.push(...(conflicts.get(section.id) ?? []));
    // Count occurrences, including repeated uses of a single image. Descriptions
    // belong to the individual placement and may intentionally be empty.
    let ordinal = 0;
    const path: number[] = [];
    function visit(node: NodeJSON, editable = true) {
      if (!hasBody && !(skipHeading && path[0] === 0)) {
        // Whitespace, bookmarks, page breaks and separators alone are
        // common leftovers after splitting or clearing a chapter.
        hasBody = !chapterSkeleton.has(node.type) || hasVisibleText(node.text ?? '');
      }
      if (duplicates.size && !section.titlePage && editable && (node.type === 'heading' || node.type === 'paragraph') &&
          node.content?.some(child => child.type === 'html_anchor' && !child.content?.length &&
            typeof child.attrs?.id === 'string' && duplicates.has(child.attrs.id))) {
        const title = schema.nodeFromJSON(node).textContent.trim();
        if (title) bookmarkConflicts.push({ section: section.id, path: [...path], title, kind: node.type });
      }
      if (node.type === 'image_super' || node.type === 'inline_image') {
        ordinal++;
        const web = webImage(node);
        const local = web ? undefined : localImagePath(node);
        if (web) webImages++;
        const blank = !String(node.attrs?.alt ?? '').trim();
        if (local) localImages++;
        if (blank) images++;
        const src = node.attrs?.src;
        if (!failed && typeof src === 'string' && /^data:image\//i.test(src)) pendingImages.add(src);
        const broken = typeof src === 'string' && failed?.has(src);
        if (broken) brokenImages++;
        const source = broken ? 'Cannot display' : web?.label ?? local;
        if (blank || source) targets.push({ kind: 'image', path: [...path], label: source ? ordinal + ' · ' + source : String(ordinal) });
      }
      node.content?.forEach((child, index) => {
        path.push(index);
        visit(child, editable && duplicates.size > 0 && bookmarkContainer(node.type));
        path.pop();
      });
    }
    visit(section.body);
    if (!hasBody) emptyChapters.push(section);
    if (targets.length) sections.set(section.id, targets);
  }
  return { sections, emptyChapters, links, footnoteWarnings: notes.warnings, duplicates, bookmarkConflicts, images, localImages, webImages, pendingImages, brokenImages, brokenCover, missingContents: missingContentsLinks(book).length };
}

function fragmentId(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}

export function printLinkTargets(book: Book, unresolved: Set<string>) {
  if (!unresolved.size) return [];
  const { missing: omitted, ambiguous } = chapterLinkReview(book);
  for (const [section, sources] of ambiguous) {
    for (const href of sources) recordOmission(omitted, section, href);
  }
  for (const [section, sources] of omitted) {
    for (const href of sources) if (!unresolved.has(fragmentId(href.slice(1)))) sources.delete(href);
    if (!sources.size) omitted.delete(section);
  }
  const locations = reviewSections(book, omitted, 'link');
  return inReadingOrder(book).flatMap(section => (locations.get(section.id) ?? []).map(target => ({
    section: section.id, title: section.title || 'Untitled', target,
  })));
}

// Use the editable paths, since generated headings and title pages offset export paths.
function reviewSections(book: Book, omitted: Omissions, kind: 'link' | 'image') {
  const sections = new Map<string, ReviewTarget[]>();
  for (const section of book.sections) {
    const sources = omitted.get(section.id);
    if (!sources) continue;
    const targets: ReviewTarget[] = [];
    schema.nodeFromJSON(section.body).descendants((node, path, parent) => {
      if (kind === 'image') {
        if ((node.type.name === 'image_super' || node.type.name === 'inline_image') && sources.has(String(node.attrs.src))) {
          const label = String(node.attrs.alt || node.attrs.title || '').trim() || 'Image ' + (targets.length + 1);
          targets.push({ kind, path, label });
        }
        return;
      }
      if ((!node.isText && node.type.name !== 'inline_image') || !parent) return;
      const mark = node.marks.find(item => item.type.name === 'link');
      if (!mark || !sources.has(renderedLinkDestination(String(mark.attrs.href), mark.attrs.htmlHref).trim())) return;
      if (node.type.name === 'inline_image') {
        const alt = String(node.attrs.alt || node.attrs.title || '').trim();
        targets.push({ kind, path, linkedImage: true, label: alt ? 'Image: ' + alt : 'Inline image' });
        return;
      }
      const index = path.at(-1)!;
      if (index && parent.child(index - 1).isText && parent.child(index - 1).marks.some(item => item.eq(mark))) {
        targets[targets.length - 1].label += node.textContent;
      } else targets.push({ kind, path, label: node.textContent });
    });
    if (targets.length) sections.set(section.id, targets);
  }
  return sections;
}

function characterTargets(draft: Book, affected: Set<string>) {
  const sections = new Map<string, ReviewTarget[]>();
  for (const section of draft.sections) {
    if (!affected.has(section.id)) continue;
    const target = firstInvalidXMLCharacter(section.body);
    if (target) sections.set(section.id, [target]);
  }
  return sections;
}

// Check the manuscript snapshot even when the author skips the manual review.
// Only walk editable paths again on failure, since Kindle can omit title-page art.
export async function reviewExportArtwork(
  result: { warnings: string[]; locations?: Map<string, Set<string>>; targets?: ReviewLocations },
  manuscript: Book, draft: Book, includeCover: boolean, signal: AbortSignal,
) {
  const sources = new Set<string>();
  const cover = includeCover && manuscript.coverImage;
  if (cover) sources.add(cover);
  const placements = new Map<string, Set<string>>();
  function collect(node: NodeJSON, id: string) {
    const src = node.attrs?.src;
    if ((node.type === 'image_super' || node.type === 'inline_image') &&
      typeof src === 'string' && /^data:image\//i.test(src)) {
      sources.add(src);
      recordOmission(placements, id, src);
    }
    node.content?.forEach(child => collect(child, id));
  }
  for (const section of manuscript.sections) collect(section.body, section.id);
  if (!sources.size) return;
  const failed = await unreadableImages(sources, signal);
  if (!failed.size || signal.aborted) return;
  if (cover && failed.has(cover)) {
    result.warnings.push('This browser could not verify the embedded cover. Replace it under Book cover before publishing.');
  }
  const omitted = new Map<string, Set<string>>();
  for (const [id, images] of placements) {
    for (const image of images) if (failed.has(image)) recordOmission(omitted, id, image);
  }
  const targets = reviewSections(draft, omitted, 'image');
  if (!targets.size) return;
  const warning = 'Some embedded images could not be verified in this browser and may appear broken. Replace the files before publishing.';
  result.warnings.push(warning);
  (result.locations ??= new Map()).set(warning, new Set(targets.keys()));
  (result.targets ??= new Map()).set(warning, targets);
}

// EPUB readers cannot rely on the editor's CSS plots. Include a static plot
// alongside the actual cells, without mutating the working manuscript.
async function epubCharts(root: import('fountainjs-editor').Node, warnings: string[]) {
  type Block = typeof root;
  const charts: Block[] = [];
  root.descendants(node => { if (node.type.name === 'bar_chart') charts.push(node); });
  if (!charts.length) return root;
  const images = new Map<Block, Block>();
  for (const chart of charts) {
    const title = chart.content[0]?.type.name === 'paragraph' ? chart.child(0).textContent : '';
    try {
      images.set(chart, await renderChartPicture(chart, root, warnings));
    } catch (error) {
      throw Error('Could not draw ' + (title || 'a chart') + ' for EPUB. ' +
        (error instanceof Error ? error.message : '') + ' Check its values or choose Keep as table.');
    }
  }
  function expand(node: Block): Block[] {
    const image = images.get(node);
    if (image) return [...node.content, image];
    if (!node.childCount) return [node];
    const children = node.content.flatMap(expand);
    return [children.some((child, index) => child !== node.content[index]) ? node.copy(children) : node];
  }
  warnings.push('EPUB includes each chart as a PNG with its data table. Keep the Studio project to edit the chart.');
  return expand(root)[0];
}

export const generatedDescriptionWarning =
  'The description says “generated by python-docx”. This software credit will appear in the exported metadata. Check the author and description before publishing.';

export async function publication(book: Book, kind: 'epub' | 'docx', draft = book, mode: 'export' | 'preview' = 'export', signal?: AbortSignal) {
  const needsMath = (node: NodeJSON): boolean =>
    ((node.type === 'inline_math' || node.type === 'math_block') && !node.attrs?.expression) || !!node.content?.some(needsMath);
  const resolveMath = book.sections.some(section => needsMath(section.body))
    ? (await import('../mathjax-docx')).compileTeXForDOCX : undefined;
  validateBookXML(book, kind === 'docx' ? 'Word' : 'EPUB', draft);
  validatePublication(book, kind === 'epub' && mode === 'preview');
  const notes = reviewFootnotes(draft);
  if (mode === 'export' && notes.targets.size) {
    const section = inReadingOrder(draft).find(item => notes.targets.has(item.id))!;
    throw new PublicationFootnoteError(section, notes.targets.get(section.id)![0], notes.warnings.join(' '));
  }
  const sections = parts(book, undefined, kind);
  const authored = bookContents(book);
  const hierarchyIssues = authored?.hierarchyChanged ? [contentsHierarchyMessage] : [];
  const original = originalTitlePage(book);
  const generatedTitleCount = original ? 0 : 1;
  const warnings = [...hierarchyIssues, ...notes.warnings];
  if (book.description.trim() === 'generated by python-docx') warnings.push(generatedDescriptionWarning);
  const missing = missingContentsLinks(book);
  const contentsWarning = missing.length ? 'The table of contents will omit ' +
    (missing.length === 1 ? 'the link for ' : missing.length + ' links, including ') +
    '\u201c' + missing[0] + '\u201d. Restore the missing destination or choose another chapter.' : undefined;
  if (contentsWarning) warnings.push(contentsWarning);
  const locations = new Map<string, Set<string>>();
  const locate = (message: string, id?: string) => {
    if (!id) return;
    const ids = locations.get(message) ?? new Set<string>();
    ids.add(id);
    locations.set(message, ids);
  };
  const targets: ReviewLocations = new Map();
  const { duplicates, ambiguous } = chapterLinkReview(book);
  const hiddenNumbers = kind === 'epub' && book.hideEbookPageNumbers ? ebookContents(book, sections, duplicates) : undefined;
  if (duplicates.size) {
    const warning = 'Multiple destinations share a bookmark. Ambiguous links are omitted. Use Check links and images before publishing.';
    warnings.push(warning);
    if (ambiguous.size) {
      targets.set(warning, reviewSections(book, ambiguous, 'link'));
      for (const id of ambiguous.keys()) locate(warning, id);
    }
  }
  if (kind === 'docx') {
    const { exportDOCX } = await import('fountainjs-editor/docx');
    const { document, sectionIds, languages, romanFrontMatterBlocks } = await wordDocument(book, sections, authored, warnings);
    const result = exportDOCX(document, {
      maxMediaBytes: wordMediaBytes,
      resolveMath: resolveMath ? node => resolveMath(String(node.attrs.latex), node.type.name === 'math_block') : undefined,
      proofingLanguage: book.language,
      blockProofingLanguages: languages,
      romanFrontMatterBlocks,
      title: book.title,
      creator: bookByline(book),
      description: book.description,
    });
    for (const section of sections) {
      if (section.direction !== 'auto') continue;
      const message = 'Word cannot detect section direction from text. Choose a fixed reading direction to preserve it in Word.';
      warnings.push(message);
      locate(message, section.id);
    }
    const imagesByWarning = new Map<string, Omissions>();
    const linksByWarning = new Map<string, Omissions>();
    const mathWarnings = new Map<string, string>();
    for (const issue of result.report.issues) {
      if (issue.code === 'page-settings-defaulted') continue;
      if (issue.code === 'native-math-experimental') {
        const message = 'Check editable equations in Word. Saving changes there may prevent TeX recovery. LibreOffice Writer needs the Math component to display equations.';
        warnings.push(message);
        if (issue.path?.length) locate(message, sectionIds[issue.path[0]]);
        continue;
      }
      if (issue.path?.length && issue.code === 'math-projection-failed') {
        const message = issue.message.replace('Native math was rejected; source text was retained.', 'Word will show the TeX source for this equation.');
        warnings.push(message);
        locate(message, sectionIds[issue.path[0]]);
        mathWarnings.set(issue.path.join('.'), message);
        continue;
      }
      if (issue.path?.length && (issue.code === 'inline-fallback' || issue.code === 'block-fallback')) {
        const key = issue.path.join('.');
        // The exporter reports the compiler error before its text fallback.
        if (mathWarnings.has(key)) continue;
        const node = issue.path.reduce<typeof document | undefined>((parent, index) => parent?.content[index], document);
        if (node?.type.name === 'math_block' || node?.type.name === 'inline_math') {
          const message = 'Word will show the TeX source for this equation.';
          warnings.push(message);
          locate(message, sectionIds[issue.path[0]]);
          mathWarnings.set(key, message);
          continue;
        }
      }
      warnings.push(issue.message);
      if (!issue.path?.length) continue;
      const id = sectionIds[issue.path[0]];
      locate(issue.message, id);
      const linkIssue = issue.code === 'word-bookmark-link-omitted' || issue.code === 'unsafe-hyperlink-omitted';
      const imageIssue = ['image-source-unavailable', 'unsupported-image-type', 'image-type-mismatch', 'image-resolver-failed'].includes(issue.code);
      if (!id || (!linkIssue && !imageIssue)) continue;
      // The Word body can include synthetic pages, headings and navigation anchors.
      // Resolve its path here, then locate the source in the editable manuscript.
      let node: typeof document | undefined = document;
      for (const index of issue.path) node = node?.content[index];
      if (linkIssue) {
        const mark = node?.marks.find(mark => mark.type.name === 'link');
        if (mark) {
          const omitted = linksByWarning.get(issue.message) ?? new Map();
          recordOmission(omitted, id, renderedLinkDestination(String(mark.attrs.href), mark.attrs.htmlHref).trim());
          linksByWarning.set(issue.message, omitted);
        }
        continue;
      }
      if (node?.type.name !== 'image_super' && node?.type.name !== 'inline_image') continue;
      const omitted = imagesByWarning.get(issue.message) ?? new Map();
      recordOmission(omitted, id, String(node.attrs.src));
      imagesByWarning.set(issue.message, omitted);
    }
    for (const [message, omitted] of linksByWarning) targets.set(message, reviewSections(book, omitted, 'link'));
    for (const [message, omitted] of imagesByWarning) targets.set(message, reviewSections(book, omitted, 'image'));
    if (mathWarnings.size) {
      const formulas = new Map<string, { latex: unknown; display: boolean; warning?: string }[]>();
      document.descendants((node, path) => {
        const id = sectionIds[path[0]];
        if (!id || (node.type.name !== 'math_block' && node.type.name !== 'inline_math')) return;
        const list = formulas.get(id) ?? [];
        list.push({ latex: node.attrs.latex, display: node.type.name === 'math_block', warning: mathWarnings.get(path.join('.')) });
        formulas.set(id, list);
      });
      for (const section of draft.sections) {
        const list = formulas.get(section.id);
        if (!list?.some(item => item.warning)) continue;
        equationTargets([section], list)?.forEach(({ id, target }, j) => {
          const message = list[j].warning;
          if (message) addEquationTarget(targets, message, id, target);
        });
      }
    }
    return {
      targets,
      blob: new Blob([Uint8Array.from(result.bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      contentsWarning,
      warnings,
      locations,
    };
  }
  // Word stores running templates after the body. Keep them in the project
  // and print layout, but never append them as prose in a reflowable ebook.
  for (const section of sections) section.content = section.content.filter(node => !isRunningTemplate(node));
  const { buildEPUB } = await import('./epub-build');
  const { EPUBChapterExtension } = await import('fountainjs-editor/epub');
  const { strFromU8, strToU8 } = await import('fflate');
  const kit = composeExtensions([...bookExtensions, EPUBChapterExtension]);
  const bookSchema = new Schema(kit.schema);
  // A spine boundary can force a page turn even when a heading requests
  // keep-with-next. Share a file only if both openings have distinct links
  // in the authored contents and can share a language and reading direction.
  const targetsById = new Set<string>();
  function collectTargets(entries: readonly BookContentsEntry[]) {
    for (const entry of entries) {
      if (entry.target) targetsById.add(entry.target);
      collectTargets(entry.children);
    }
  }
  if (authored) collectTargets(authored.entries);
  const openings = sections.map(section => {
    for (const child of section.content[0]?.content ?? []) {
      if (child.type !== 'html_anchor') break;
      const id = child.attrs?.id;
      if (typeof id === 'string' && targetsById.has(id) && !duplicates.has(id)) return id;
    }
  });
  const groups: number[][] = [];
  const fileIndex = sections.map((section, i) => {
    const prior = sections[i - 1];
    if (section.continueHeading && openings[i] && openings[i - 1] && openings[i] !== openings[i - 1]
      && !(section.content[0].attrs?.layout as ParagraphLayout | undefined)?.pageBreakBefore
      && section.language === prior.language && section.direction === prior.direction) groups.at(-1)!.push(i);
    else groups.push([i]);
    return groups.length - 1;
  });
  // Word's fixed height distorts a cover when a reader narrows the figure.
  // Change only the reflowable copy, leaving the printed dimensions intact.
  if (leadingCover(book)) {
    const [cover, ...rest] = sections[0].content;
    if (cover?.type === 'image_super') {
      sections[0].content = [{ ...cover, attrs: { ...cover.attrs, height: 'auto' } }, ...rest];
    }
  }
  const doc = bookSchema.nodeFromJSON({
    type: 'doc',
    ...(authored && { attrs: { epubContents: { title: authored.title, entries: authored.entries } } }),
    content: groups.map(group => ({
      type: 'epub_chapter',
      attrs: { title: sections[group[0]].title, language: sections[group[0]].language ?? '', direction: sections[group[0]].direction ?? '' },
      content: group.flatMap(i => {
        const s = sections[i];
        return s.bookmark ? withBookmark(s.content, s.bookmark) : s.content;
      }),
    })),
  });
  const publicationId = book.publicationId ?? book.id;
  const isUUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(publicationId);
  const omittedLinks: Omissions = new Map();
  const omittedImages: Omissions = new Map();
  const collect = (omitted: Omissions) => (source: string, index: number) => {
    for (const i of groups[index] ?? []) recordOmission(omitted, sections[i].id, source);
  };
  const result = await buildEPUB(await epubCharts(doc, warnings), {
    ...studioEPUB,
    resolveMath,
    onUnresolvedLink: collect(omittedLinks),
    onOmittedImage: collect(omittedImages),
    coverImage: book.coverImage,
    title: book.title,
    language: book.language,
    pageProgression: book.pageProgression,
    identifier: isUUID ? 'urn:uuid:' + publicationId : publicationId,
  }, signal);
  const { files } = result;
  const parse = (name: string) => new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml');
  const opf = parse('EPUB/package.opf');
  const metadata = opf.getElementsByTagName('metadata')[0];
  for (const [tag, value] of [
    ['creator', book.author],
    ...additionalAuthors(book).map(name => ['creator', name]),
    ['description', book.description],
    ...(book.publishers ?? []).map(value => ['publisher', value]),
    ...(book.rights ?? []).map(value => ['rights', value]),
  ]) {
    if (!value.trim()) continue;
    const element = opf.createElementNS('http://purl.org/dc/elements/1.1/', 'dc:' + tag);
    element.textContent = value;
    metadata.append(element);
  }
  if (book.originalEPUB || book.epubContributors?.length) {
    const { restoreCredits } = await import('./epub-credits');
    restoreCredits(book.originalEPUB && originalEPUBBytes(book.originalEPUB), metadata, warnings, book.epubContributors);
  }
  const spine = opf.getElementsByTagName('spine')[0];
  const chapters = Array.from(spine.children);
  if (chapters.length !== groups.length)
    throw Error('The EPUB reading order does not match this manuscript.');
  // Keep the reader menu in the manifest. Only add it to the reading
  // order when the manuscript has no Contents page of its own.
  const contents = manuscriptContents(book);
  const contentsIndex = contents ? sections.findIndex(section => section.id === contents.id) : -1;
  if (contentsIndex < 0) {
    const navRef = opf.createElementNS(spine.namespaceURI, 'itemref');
    navRef.setAttribute('idref', 'nav');
    chapters[0].after(navRef);
  }
  const nav = parse('EPUB/nav.xhtml');
  const list = nav.getElementsByTagName('ol')[0];
  const manifestFiles = new Map(Array.from(opf.getElementsByTagName('item'), (item) => [
    item.getAttribute('id'), item.getAttribute('href'),
  ]));
  const readingFiles = groups.map((_, i) => {
    const manifestId = chapters[i].getAttribute('idref');
    const file = manifestFiles.get(manifestId);
    if (!file) throw Error('A chapter is missing from the EPUB manifest.');
    return file;
  });
  const chapterFiles = fileIndex.map(i => readingFiles[i]);
  const sectionByBookmark = new Map<string, string>();
  const shared: string[] = [];
  groups.forEach((group, index) => {
    if (group.length < 2) return;
    shared.push(readingFiles[index] + ':' + group.length);
    for (const i of group) sectionByBookmark.set(openings[i]!, sections[i].id!);
  });
  if (authored) {
    // Use only the destinations that survived the EPUB exporter's validation.
    const destinations = new Map<string, string>();
    for (const link of list.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href')!;
      const hash = href.indexOf('#');
      if (hash >= 0) destinations.set(href.slice(hash + 1), href);
    }
    const render = (entries: readonly BookContentsEntry[]): Element[] => entries.flatMap(entry => {
      const href = entry.sectionIndex === undefined ? destinations.get(entry.target ?? '') : chapterFiles[entry.sectionIndex + generatedTitleCount];
      const children = render(entry.children);
      return href || children.length ? [contentsEntry(list, entry.label, href, children)] : [];
    });
    if (authored.entries.some(function hasDestination(entry): boolean {
      return !!entry.target && destinations.has(entry.target) || entry.children.some(hasDestination);
    })) {
      list.parentElement!.setAttribute('data-fountain-book-contents', 'authored');
      if (shared.length) list.parentElement!.setAttribute('data-fountain-heading-groups', shared.join(' '));
      list.replaceChildren(...render(authored.completeEntries));
      files['EPUB/book.css'] = strToU8(strFromU8(files['EPUB/book.css']) + '\n' + authoredContentsStyle);
    }
  } else {
    writeGeneratedContents(list, sections, chapterFiles);
  }
  // The title page precedes the author's sections in the package.
  const firstChapter = inReadingOrder(book).findIndex((section) => section.kind === 'chapter');
  if (firstChapter < 0) throw Error('The manuscript needs a chapter to mark the start of its main text.');
  const firstBack = inReadingOrder(book).findIndex(section => section.kind === 'back');
  addReadingLandmarks(nav, chapterFiles[generatedTitleCount + firstChapter],
    firstBack < 0 ? undefined : chapterFiles[generatedTitleCount + firstBack], chapterFiles[contentsIndex]);
  if (!authored) setGeneratedHeading(nav, book.contentsHeading, book.title);
  const serialize = (document: Document) => strToU8(new XMLSerializer().serializeToString(document));
  for (const [index, file] of readingFiles.entries()) {
    const name = 'EPUB/' + file;
    const titlePage = original && index === 0;
    const source = strFromU8(files[name]);
    if (!titlePage && !source.includes('margin-block-') && !source.includes('margin-inline-')) continue;
    const page = new DOMParser().parseFromString(source, 'application/xml');
    if (page.documentElement.localName !== 'html' || page.getElementsByTagName('parsererror').length)
      throw Error('Unable to read the generated EPUB chapter. Check the manuscript for invalid XML characters.');
    if (titlePage) page.getElementsByTagName('body')[0].setAttribute('data-fountain-book-title-page', 'true');
    addReaderMargins(page);
    files[name] = serialize(page);
    if (files[name].length > maxReadingFileBytes) throw Error('EPUB XHTML exceeds the 8 MiB per-part limit.');
  }
  files['EPUB/package.opf'] = serialize(opf);
  files['EPUB/nav.xhtml'] = serialize(nav);
  // Studio adds metadata and navigation after the engine has checked part sizes.
  if (files['EPUB/package.opf'].length > MAX_CHAPTER_BYTES) throw Error('EPUB package metadata exceeds 1 MiB. Shorten the book details.');
  if (files['EPUB/nav.xhtml'].length > MAX_CHAPTER_BYTES) throw Error('EPUB contents exceed 1 MiB. Shorten the contents labels.');
  if (Object.values(files).reduce((total, file) => total + file.length, 0) > maxExpandedEPUBBytes)
    throw Error('EPUB exceeds the expanded-content limit.');
  for (const issue of result.issues) {
    if (issue.code === 'epub-reflowable-export') continue;
    const message = issue.code === 'epub-xml-character-replaced'
      ? 'This EPUB will show a replacement symbol (U+FFFD) for unsupported characters. Your draft is unchanged.'
      : issue.message;
    warnings.push(message);
    if (issue.code === 'epub-link-omitted') targets.set(message, reviewSections(book, omittedLinks, 'link'));
    if (issue.code === 'epub-image-omitted') targets.set(message, reviewSections(book, omittedImages, 'image'));
    if (issue.code === 'epub-math-as-source') {
      // A reading file can span sections. Check the complete sequence against
      // the editable draft before offering paths, including repeated formulas.
      const originals = new Map(draft.sections.map(section => [section.id, section]));
      for (const index of issue.chapterIndexes ?? []) {
        const exported = Array.from(parse('EPUB/' + readingFiles[index]).querySelectorAll('[data-fountain-math]'));
        const source = groups[index].flatMap(i => {
          const section = originals.get(sections[i].id ?? '');
          return section ? [section] : [];
        });
        equationTargets(source, exported.map(el => ({
          latex: el.getAttribute('data-latex'), display: el.getAttribute('data-fountain-math') === 'block',
        })))?.forEach(({ id, target }, j) => {
          if (!exported[j].getElementsByTagNameNS('http://www.w3.org/1998/Math/MathML', 'math').length)
            addEquationTarget(targets, message, id, target);
        });
      }
    }
    for (const index of issue.chapterIndexes ?? []) for (const i of groups[index] ?? []) locate(message, sections[i].id);
    // The Kindle export can omit cover art, so resolve text paths in the editable draft.
    if (issue.code === 'epub-xml-character-replaced') {
      const affected = locations.get(message);
      if (affected) targets.set(message, characterTargets(draft, affected));
    }
  }
  const { finishEPUB } = await import('./epub-pack');
  const { bytes, archive } = await finishEPUB(files, mode === 'preview', signal);
  if (bytes.length > maxEPUBBytes) throw Error(epubSizeError);
  return {
    footnoteWarning: notes.warnings.join(' '),
    archive,
    hiddenNumbers,
    sectionByBookmark,
    sectionByFile: new Map(groups.flatMap(([first], index) =>
      sections[first].id ? [['EPUB/' + readingFiles[index], sections[first].id!] as const] : [])),
    readingOrder: (contentsIndex >= 0 ? readingFiles : [readingFiles[0], 'nav.xhtml', ...readingFiles.slice(1)]).map(path => 'EPUB/' + path),
    blob: new Blob([Uint8Array.from(bytes)], { type: 'application/epub+zip' }),
    contentsWarning,
    warnings,
    targets,
    locations,
  };
}
