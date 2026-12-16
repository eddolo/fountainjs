import { epubSizeError, maxReadingFileBytes, studioEPUB } from './epub-limits';
import { slug, simpleTitle } from './markdown-headings';
import { composeExtensions, MarkdownImporter, Schema, type Node, type NodeJSON } from 'fountainjs-editor';
import { bookByline, bookExtensions, hasVisibleText, isBookCover, isSectionDirection, isSectionLanguage, isWordPaperSettings, inReadingOrder, maxEPUBBytes, newBook, originalEPUBBytes, recordImport, retainOriginalEPUB, schema, section, type Book } from './project';
import { embedMarkdownImages } from './markdown-images';
import { chapterDestinations } from './chapter-links';
import { chaptersByHeading } from './chapters-by-heading';
import { restoreTitleLinks } from './book-contents';
import { openProjectFile } from './project-file';
import { restoreBookCharts } from './epub-charts';
import { readChapter, wordImportNotes, type WordChapter } from './WordChapterImport';
import { firstStrongDirection } from '../../../../src/core/first-strong-direction';
import { contentsRowDirection, generatedMarkerSpace, addReadingLandmarks, setGeneratedHeading, setContentsLanguage } from './publication';

export const manuscriptFiles = '.epub,.docx,.fbook,.zip,.md,.markdown,.txt';

// Only discard front pages Studio can regenerate exactly. An extra paragraph,
// nested contents entry or styled title makes the original an editable chapter.
async function generatedFrontMatter(bytes: Uint8Array, paths: readonly string[], chapters: readonly Node[], title?: string, author?: string) {
  const titlePage = 'EPUB/chapter-1.xhtml';
  const contentsPage = 'EPUB/nav.xhtml';
  const start = paths[1] === contentsPage ? 2 : 1;
  if (!title || !author || paths.length < 3 || paths[0] !== titlePage || chapters[0].attrs.title !== 'Title page') return;
  const { unzipSync, strFromU8 } = await import('fflate');
  const pages = unzipSync(bytes, { filter: entry =>
    (entry.name === titlePage || entry.name === contentsPage) && entry.originalSize <= 1024 * 1024 });
  if (!pages[titlePage] || !pages[contentsPage]) return;
  const parser = new DOMParser();
  const parse = (xml: string) => parser.parseFromString(xml, 'application/xhtml+xml');
  const skeleton = (content: string) => parse('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>' + content + '</body></html>');
  const savedTitle = parse(strFromU8(pages[titlePage])).body;
  const retained = savedTitle?.getAttribute('data-fountain-book-title-page') === 'true';
  const expectedTitle = skeleton('<h1 id="heading-1"></h1><p></p>');
  expectedTitle.querySelector('h1')!.textContent = title;
  expectedTitle.querySelector('p')!.textContent = author;
  for (const element of expectedTitle.body.children) {
    if (savedTitle?.querySelector(element.localName)?.getAttribute('dir') === 'rtl'
        && firstStrongDirection(element.textContent ?? '') === 'rtl') {
      element.setAttribute('dir', 'rtl');
      element.setAttribute('style', 'text-align:right');
    }
  }
  if (!retained && !expectedTitle.body.isEqualNode(savedTitle)) return;

  const actual = parse(strFromU8(pages[contentsPage]));
  const expected = skeleton('<nav epub:type="toc" id="toc"><h1>Contents</h1><ol></ol></nav>');
  const list = expected.querySelector('ol')!;
  const firstChapter = Array.from(actual.getElementsByTagName('a'))
    .find(a => a.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'bodymatter')?.getAttribute('href');
  const mainIndex = firstChapter ? paths.indexOf('EPUB/' + firstChapter) : 2;
  const firstBack = Array.from(actual.getElementsByTagName('a'))
    .find(a => a.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'backmatter')?.getAttribute('href');
  const backIndex = firstBack ? paths.indexOf('EPUB/' + firstBack) : paths.length;
  if (mainIndex < 2 || backIndex <= mainIndex) return;
  // A menu outside the spine must point to an actual Contents section
  // before the main text. Verify the rest of the generated navigation below.
  const contentsFile = start === 1 ? Array.from(actual.getElementsByTagName('a'))
    .find(a => a.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'toc')?.getAttribute('href') : undefined;
  if (start === 1) {
    const index = paths.indexOf('EPUB/' + contentsFile);
    if (!firstChapter || !contentsFile || index < 1 || index >= mainIndex || paths.includes(contentsPage)
      || !/^(?:table of )?contents$/i.test(String(chapters[index].attrs.title).trim())) return;
  }
  const toc = actual.body?.firstElementChild;
  const custom = toc?.getAttribute('data-fountain-book-contents') === 'custom';
  const overrides = new Map<number, { contentsLabel?: string; omitFromContents?: true; listHeadings?: true }>();
  const links = new Map<string, Element>();
  if (custom) expected.body.firstElementChild!.setAttribute('data-fountain-book-contents', 'custom');
  for (const link of toc?.querySelectorAll('a[href]') ?? []) links.set(link.getAttribute('href')!, link);
  paths.forEach((path, i) => {
    if (i === 1 && start === 2) return;
    const item = expected.createElementNS(list.namespaceURI, 'li');
    const link = expected.createElementNS(list.namespaceURI, 'a');
    const href = path.slice('EPUB/'.length);
    const actualLink = links.get(href);
    if (custom && !actualLink && i >= start && (i < mainIndex || i >= backIndex)) {
      overrides.set(i, { omitFromContents: true });
      return;
    }
    link.setAttribute('href', href);
    const { title, language, direction } = chapters[i].attrs;
    link.textContent = String(title);
    // Accept old untagged Studio links. Tagged links must match the chapter
    // exactly before treating a publisher's contents page as regenerable.
    setContentsLanguage(link,
      actualLink?.hasAttribute('lang') && isSectionLanguage(language) ? language : undefined,
      isSectionDirection(direction) && actualLink?.hasAttribute('dir') ? direction : undefined);
    const label = actualLink?.textContent?.trim();
    if (custom && i >= start && actualLink?.getAttribute('data-fountain-label') === 'custom' && label && label.length <= 512 && !/[\r\n]/u.test(label)) {
      link.setAttribute('data-fountain-label', 'custom');
      link.textContent = label;
      overrides.set(i, { contentsLabel: label });
    }
    const rowDirection = isSectionDirection(direction) ? direction : undefined;
    if (actualLink?.parentElement?.hasAttribute('dir')) contentsRowDirection(item, link.textContent ?? '', rowDirection);
    item.append(link);
    if (i >= mainIndex && i < backIndex && actualLink?.parentElement?.getAttribute('data-fountain-headings') === 'true') {
      const nested = expected.createElementNS(list.namespaceURI, 'ol');
      for (const [index, block] of chapters[i].content.entries()) {
        if (block.type.name !== 'heading' || Number(block.attrs.level) < 2) continue;
        const text = block.textContent.replace(/\s+/gu, ' ').trim();
        if (!text || (!index && text === String(title).replace(/\s+/gu, ' ').trim())) continue;
        const anchor = block.content[0];
        const id = anchor?.type.name === 'html_anchor' && anchor.attrs.id;
        if (typeof id !== 'string' || !/^epub-bookmark-[1-9]\d{0,5}$/u.test(id)) return;
        const child = expected.createElementNS(list.namespaceURI, 'li');
        const destination = link.cloneNode(false) as Element;
        destination.removeAttribute('data-fountain-label');
        destination.setAttribute('href', href + '#' + id);
        destination.textContent = text;
        if (links.get(destination.getAttribute('href')!)?.parentElement?.hasAttribute('dir')) {
          contentsRowDirection(child, text, rowDirection, link.textContent ?? '');
        }
        child.append(destination);
        nested.append(child);
      }
      item.setAttribute('data-fountain-headings', 'true');
      item.append(nested);
      overrides.set(i, { ...overrides.get(i), listHeadings: true });
    }
    list.append(item);
  });
  // Older Studio exports did not reserve space for right-side markers.
  if (toc?.querySelector(':scope > ol[style]')) generatedMarkerSpace(list);
  if (firstChapter) addReadingLandmarks(expected, firstChapter, firstBack ?? undefined, contentsFile ?? undefined);
  const heading = toc?.querySelector(':scope > h1[dir="auto"]')?.textContent;
  const contentsHeading = heading && heading.length <= 512 && !/[\r\n]/u.test(heading) ? heading : undefined;
  if (contentsHeading) setGeneratedHeading(expected, contentsHeading,
    links.get('chapter-1.xhtml')?.textContent === title ? title : undefined);
  if (expected.body.isEqualNode(actual.body)) return { start, mainText: mainIndex, backIndex, authored: false, retained, overrides, contentsHeading };
  if (toc?.getAttribute('data-fountain-book-contents') === 'authored') {
    // Generated nav files may carry arbitrary contents trees. Require the
    // rest of the page to match the generated landmarks before removing it.
    expected.body.firstElementChild?.replaceWith(toc.cloneNode(true));
    if (expected.body.isEqualNode(actual.body)) {
      const groups = new Map<string, number>();
      for (const token of toc.getAttribute('data-fountain-heading-groups')?.split(' ') ?? []) {
        const match = /^(chapter-\d+\.xhtml):([1-9]\d*)$/u.exec(token);
        if (match) groups.set('EPUB/' + match[1], Number(match[2]));
      }
      return { start, mainText: mainIndex, backIndex, authored: true, retained, groups };
    }
  }
}

// Some reflowable exports put an illustrated title page before the first
// explicit break in one XHTML file and omit cover metadata entirely.
export const illustratedTitleMarker = 'data-fountain-illustrated-title';

async function markedOpening(bytes: Uint8Array, path: string) {
  const { unzipSync, strFromU8 } = await import('fflate');
  const file = unzipSync(bytes, { filter: entry => entry.name === path && entry.originalSize <= maxReadingFileBytes })[path];
  if (!file) return false;
  const source = strFromU8(file);
  if (!source.includes(illustratedTitleMarker)) return false;
  const { parse } = await import('parse5');
  const root = parse(source, { scriptingEnabled: false }).childNodes.find(node => 'tagName' in node && node.tagName === 'html');
  const body = root && 'childNodes' in root && root.childNodes.find(node => 'tagName' in node && node.tagName === 'body');
  return body && 'attrs' in body ? body.attrs.find(attr => attr.name === illustratedTitleMarker)?.value : undefined;
}

async function illustratedTitle(blocks: readonly Node[], titles: readonly string[], bytes: Uint8Array, path: string, declaredCover?: string) {
  const boundary = blocks.findIndex(block => block.type.name === 'page_break');
  if (boundary < 1 || boundary > 14 || boundary >= blocks.length - 1) return;
  const page = blocks.slice(0, boundary);
  const first = page.findIndex(block => block.textContent.trim());
  const initial = page[first]?.textContent.trim() ?? '';
  if (!initial || page[first].attrs.align !== 'center' || !['paragraph', 'heading'].includes(page[first].type.name)) return;
  const picture = page.at(-1)!;
  const media = picture.type.name === 'image_super' ? picture
    : picture.attrs.align === 'center' && picture.content.every(node =>
      ['inline_image', 'html_anchor', 'hard_break'].includes(node.type.name) || node.isText && !node.text?.trim())
      ? picture.content.find(node => node.type.name === 'inline_image') : undefined;
  // Studio can move just the artwork into the package cover, leaving the
  // centered title and its original break in the same reading file.
  let cover: string;
  if (!media) {
    if (!declaredCover || await markedOpening(bytes, path) !== 'separate') return;
    cover = declaredCover;
  } else {
    if (boundary < 2 || !isBookCover(media.attrs.src)) return;
    cover = media.attrs.src;
    const width = Number.parseFloat(String(media.attrs.width)), height = Number.parseFloat(String(media.attrs.height));
    if (!(height > width && width >= 100)) return;
    if ((initial.length < 5 || !titles.some(title => title.toLowerCase().startsWith(initial.toLowerCase())))
      && await markedOpening(bytes, path) !== 'true') return;
  }
  const byline = page.findIndex(block => /^by$/i.test(block.textContent.trim()));
  const author = byline > first ? page[byline + 1]?.textContent.trim() : undefined;
  const describe = (node: NodeJSON): NodeJSON => ['image_super', 'inline_image'].includes(node.type)
    && node.attrs?.src === cover && !node.attrs.alt ? { ...node, attrs: { ...node.attrs, alt: initial + ' cover' } } : node;
  const body = page.map((node, index): NodeJSON => {
    const json = node.toJSON();
    if (media && node === picture) return node === media ? describe(json) : { ...json, content: json.content!.map(describe) };
    return index === first ? { ...json, type: 'heading', attrs: { ...json.attrs, level: 1 } } : json;
  });
  return { boundary, title: initial, body, cover, author: author && author.length <= 200 ? author : undefined };
}

function sectionsAtTopHeadings(blocks: readonly Node[]) {
  const headings = blocks.flatMap((node, index) => node.type.name === 'heading' && node.textContent.trim()
    ? [{ level: Number(node.attrs.level), index, title: node.textContent.trim().slice(0, 512) }] : []);
  const top = Math.min(...headings.map(node => node.level));
  const starts = headings.filter(node => node.level === top);
  if (starts.length < 2) return;
  return {
    opening: blocks.slice(0, starts[0].index),
    chapters: starts.map(({ index, title }, next) => ({ title, blocks: blocks.slice(index, starts[next + 1]?.index) })),
  };
}

export async function readEPUB(file: File, book: Book, retainOriginal = true) {
  if (file.size > maxEPUBBytes) throw Error(epubSizeError);
  const { EPUBChapterExtension, importEPUB, readEPUBContents } = await import('fountainjs-editor/epub');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kit = composeExtensions([...bookExtensions, EPUBChapterExtension]);
  const result = importEPUB(bytes, new Schema(kit.schema), studioEPUB);
  const { title, creator, description, language, identifier } = result.metadata;
  book.title = title || book.title;
  book.author = creator ?? '';
  book.additionalAuthors = (result.metadata.creators ?? []).slice(1)
    .map(name => name.replace(/[\r\n]+/gu, ' ')).join('\n');
  book.language = language || book.language;
  book.pageProgression = result.metadata.pageProgression ?? 'default';
  book.description = description ?? '';
  book.publishers = result.metadata.publishers ?? [];
  book.rights = result.metadata.rights ?? [];
  const notes = new Set(result.issues.map(issue => issue.message));
  if (result.coverImage) {
    if (isBookCover(result.coverImage)) book.coverImage = result.coverImage;
    else notes.add('Studio supports JPEG and PNG covers. The original cover remains in your EPUB.');
  }
  if (identifier) book.publicationId = identifier;
  const chapters = result.document.content;
  const defaultLanguage = book.language.toLowerCase();
  const defaultFrontMatter = chapters.slice(0, result.chapters[1] === 'EPUB/nav.xhtml' ? 2 : 1).every(({ attrs }) => !attrs.direction
    && (!attrs.language || String(attrs.language).toLowerCase() === defaultLanguage));
  const front = defaultFrontMatter
    ? await generatedFrontMatter(bytes, result.chapters, chapters, title, bookByline(book))
    : undefined;
  const { start, mainText } = front ?? { start: 0, mainText: 0 };
  if (start === 1) book.omitPrintContents = true;
  if (!front || front.authored) book.contents = readEPUBContents(result.document);
  else if (front.contentsHeading) book.contentsHeading = front.contentsHeading;
  // Front matter can be generated or split, so section indexes are not spine indexes.
  const readingFiles = new Map<string, string>();
  const makeSection = (node: Node, i: number, body = node.content, defaultTitle?: string) => {
    const heading = body[0];
    const label = defaultTitle ?? String(node.attrs.title || heading?.textContent || 'Chapter ' + (i - start + 1));
    const titlePage = front?.retained && i === 0;
    const item = section(titlePage || i < mainText ? 'front' : front && i >= front.backIndex ? 'back' : 'chapter', label);
    Object.assign(item, front?.overrides?.get(i));
    readingFiles.set(item.id, result.chapters[i]);
    if (book.contents && label.length <= 512) item.importedTitle = label;
    if (titlePage) item.titlePage = true;
    if (front?.retained && i >= start && i < mainText && heading?.type.name !== 'heading') item.omitTitle = true;
    // Word can keep a volume label with the following heading. Studio's
    // exported chapter already includes both, in that order.
    if (front && heading?.type.name === 'paragraph' && body[1]?.type.name === 'heading'
      && body[1].textContent.replace(/\s+/gu, ' ').trim() === label.replace(/\s+/gu, ' ').trim()) {
      item.omitTitle = true;
    }
    item.body = { type: 'doc', content: body.map(block => block.toJSON()) };
    if (isSectionLanguage(node.attrs.language)) item.language = node.attrs.language;
    if (isSectionDirection(node.attrs.direction)) item.direction = node.attrs.direction;
    // EPUB titles collapse whitespace. Keep the styled heading as the only
    // visible title when inline runs introduce extra spaces between words.
    if (heading?.type.name === 'heading' && (titlePage ||
        heading.textContent.replace(/\s+/gu, ' ').trim() === label.replace(/\s+/gu, ' ').trim())) {
      item.titleFromHeading = true;
      // Studio's title-page filename label is generic and XHTML titles
      // collapse spaces. Match the outline to the editable heading on open,
      // just as we do on the first keystroke, without relabeling navigation.
      const visible = heading.textContent.trim();
      if (front && visible && visible.length <= 512) {
        item.title = visible;
        if (book.contents) item.importedTitle = visible;
      }
    }
    return item;
  };
  book.sections = chapters.flatMap((node, index) => {
    if (index < start && !(index === 0 && front?.retained)) return [];
    const count = front?.groups?.get(result.chapters[index]);
    if (front && count && count > 1 && index >= mainText && index < front.backIndex && count <= node.content.length) {
      const openings = node.content.slice(0, count);
      if (openings.every(block => block.type.name === 'heading' && block.textContent.trim()
        && block.textContent.trim().length <= 512)) {
        return openings.map((block, i) => makeSection(node, index,
          i === count - 1 ? node.content.slice(i) : [block], block.textContent.trim()));
      }
    }
    return [makeSection(node, index)];
  });
  const first = chapters[0];
  const original = !front && first ? await illustratedTitle(first.content, [title ?? '', String(first.attrs.title ?? '')], bytes, result.chapters[0], book.coverImage) : undefined;
  if (original) {
    const titlePage = makeSection(first, 0, [], original.title);
    titlePage.kind = 'front';
    titlePage.titlePage = true;
    titlePage.titleFromHeading = original.body[0]?.type === 'heading';
    titlePage.body = { type: 'doc', content: original.body };
    const manuscript = first.content.slice(original.boundary + 1);
    const split = result.chapters.length === 1 ? sectionsAtTopHeadings(manuscript) : undefined;
    const sections = split ? split.chapters.map(chapter => makeSection(first, 0, chapter.blocks, chapter.title))
      : [makeSection(first, 0, manuscript, 'Manuscript')];
    if (split?.opening.length) {
      const opening = makeSection(first, 0, split.opening, 'Opening pages');
      opening.kind = 'front';
      opening.omitTitle = true;
      sections.unshift(opening);
    }
    book.sections.splice(0, 1, titlePage, ...sections);
    book.coverImage ??= original.cover;
    if (!book.author && original.author) book.author = original.author;
    notes.add('The illustrated title page and its cover artwork were kept before the table of contents.');
    if (split) notes.add('The single reading file was split at its top-level headings.');
  }
  inReadingOrder(book).forEach((item, index, all) => {
    item.importedSectionIndex = index;
    if (item.titleFromHeading && item.body.content?.length === 1) {
      const next = all[index + 1];
      item.leadsIntoHeading = !!next?.titleFromHeading && readingFiles.get(item.id) === readingFiles.get(next.id);
    }
  });
  const pictures = await restoreBookCharts(book, notes);
  if (retainOriginal) book.originalEPUB = await retainOriginalEPUB(file);
  return { notes: [...notes], inferredCover: !!original && !result.coverImage, generatedContents: !!front,
    packagePath: result.packagePath, chapters: result.chapters,
    chartPictures: inReadingOrder(book).map(item => pictures.get(item.id) ?? []),
    sectionPaths: inReadingOrder(book).map(item => readingFiles.get(item.id)!) };
}

export async function recoverImportedTitles(book: Book): Promise<Book> {
  const source = book.originalEPUB;
  const recoverLinks = book.contents && !book.sections.some(section => section.importedTitle !== undefined);
  const needsHeading = (item: Book['sections'][number]) => item.importedSectionIndex !== undefined
    && item.leadsIntoHeading === undefined && item.titleFromHeading && item.body.content?.length === 1;
  const recoverHeadings = book.sections.some(needsHeading);
  if (!source || (!recoverLinks && !recoverHeadings && book.additionalAuthors !== undefined && book.publishers && book.rights && book.pageProgression)) return book;
  const original = newBook();
  try {
    await readEPUB(new File([originalEPUBBytes(source)], source.name, { type: 'application/epub+zip' }), original, false);
  } catch {
    // The retained archive is optional. The validated draft remains editable
    // even if its old source can no longer be parsed or loaded offline.
    return book;
  }
  // Older projects did not store the secondary creators. An explicit empty
  // field in a newer draft means the author deliberately removed the names.
  const draft = { ...book, pageProgression: book.pageProgression ?? original.pageProgression, additionalAuthors: book.additionalAuthors ?? original.additionalAuthors,
    publishers: book.publishers ?? original.publishers, rights: book.rights ?? original.rights };
  if (recoverHeadings) {
    const ordered = inReadingOrder(original);
    draft.sections = draft.sections.map(item => needsHeading(item)
      ? { ...item, leadsIntoHeading: !!ordered[item.importedSectionIndex!]?.leadsIntoHeading } : item);
  }
  return recoverLinks ? restoreTitleLinks(draft, original) : draft;
}

// Markdown has no universal heading ID scheme. Only bind simple titles
// that identify one heading in the entire file, including nested headings.
function bindMarkdownHeadings(book: Book, document: Node) {
  const candidates = new Map<string, { id?: string; heading: NodeJSON }>();
  const destinations = chapterDestinations(book, false);
  for (const section of book.sections) {
    for (const [index, heading] of (section.body.content ?? []).entries()) {
      if (heading.type !== 'heading' || !heading.content?.every(run => run.type === 'text')) continue;
      const title = heading.content.map(run => run.text).join('').trim();
      if (!simpleTitle(title)) continue;
      const id = index === 0 && section.titleFromHeading ? destinations.get(section.id) : undefined;
      candidates.set(slug(title), { id, heading });
    }
  }
  if (!candidates.size) return;
  const seen = new Set<string>();
  document.descendants(node => {
    if (node.type.name !== 'heading') return;
    const key = slug(node.textContent.replace(/[^\p{L}\p{N}_ -]/gu, ''));
    if (seen.has(key)) candidates.delete(key);
    seen.add(key);
  });
  // These are fresh toJSON records. Replace only their link marks instead
  // of allocating another copy of the entire manuscript.
  const bind = (node: NodeJSON) => {
    node.content?.forEach(bind);
    if (node.marks?.some(mark => mark.type === 'link')) node.marks = node.marks.map(mark => {
      const href = mark.attrs?.href;
      if (mark.type !== 'link' || typeof href !== 'string' || !href.startsWith('#')) return mark;
      let key: string;
      try { key = decodeURIComponent(href.slice(1)); } catch { return mark; }
      const target = candidates.get(key);
      if (!target) return mark;
      // Anchor only referenced subheadings. Delay insertion until traversal
      // finishes so self-links cannot shift the children being visited.
      target.id ??= 'fjs-heading-' + crypto.randomUUID();
      return { ...mark, attrs: { ...mark.attrs, href: '#' + target.id } };
    });
  };
  for (const chapter of book.sections) bind(chapter.body);
  for (const { id, heading } of candidates.values()) {
    if (id?.startsWith('fjs-heading-'))
      heading.content = [{ type: 'html_anchor', attrs: { id } }, ...heading.content!];
  }
}

export async function importManuscript(file: File, signal: AbortSignal, illustrations: File[] = [], selectedWord?: WordChapter): Promise<Book> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const book = newBook();
  book.title = file.name.replace(/\.[^.]+$/, '') || book.title;
  let notes: string[] = [];
  if (extension === 'fbook') {
    const source = await recoverImportedTitles(await openProjectFile(file, signal));
    signal.throwIfAborted();
    return { ...source, id: book.id, publicationId: source.publicationId ?? source.id };
  }
  if (extension === 'epub') ({ notes } = await readEPUB(file, book));
  else if (extension === 'docx') {
    const result = selectedWord ?? await readChapter(file, true, signal);
    book.sections = result.byHeading.length ? result.byHeading : [result.chapter];
    if (result.defaultLanguage) {
      book.language = result.defaultLanguage;
      for (const part of book.sections) if (part.language === book.language) delete part.language;
    }
    if (result.byHeading.length >= 3 || (result.firstChapter && result.firstChapter > 0)) {
      const { restoreWordFrontMatter } = await import('./word-front-matter');
      restoreWordFrontMatter(book, result.firstChapter, notes);
      if (book.sections[0]?.titlePage) {
        if (!book.coverImage) {
          const { restoreInlineCover } = await import('./word-cover');
          await restoreInlineCover(book, book.sections[0], notes);
        }
      }
    }
    if (result.properties) {
      const { title, creator, description } = result.properties;
      if (book.sections[0]?.titlePage) {
        if ((hasVisibleText(title) && book.title !== title) || (hasVisibleText(creator) && book.author !== creator)) {
          notes.push('Word properties differ from the title page. Check the publishing title and author in Book details before exporting.');
        }
        if (hasVisibleText(creator)) book.author = creator;
      }
      if (hasVisibleText(title)) {
        book.title = title;
        // A single untitled body needs a navigation label, not a new printed heading.
        if (!result.byHeading.length && !result.chapter.titleFromHeading) {
          book.sections = [{ ...result.chapter, title, omitTitle: true }];
        }
      }
      book.description = description;
    }
    // A regenerated contents list can mix languages without any chapter doing so.
    notes.unshift(...wordImportNotes(result, result.byHeading.length > 0));
    const paper = result.chapter.body.attrs?.pageSettings;
    if (isWordPaperSettings(paper)) book.wordPaper = paper;
    else if (paper) notes.push('Studio uses its standard A4 setup because this Word file has incomplete or unsupported page dimensions or margins.');
  } else if (extension === 'md' || extension === 'markdown' || extension === 'txt') {
    const text = await file.text();
    if (extension === 'txt') {
      book.sections[0].body = { type: 'doc', content: text.split(/\r\n|\r|\n/).map(line => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) };
    } else {
      const document = MarkdownImporter.parse(text, schema);
      const body = document.toJSON();
      const changes = new Set<string>();
      await embedMarkdownImages(body, illustrations, changes, signal);
      const chapters = chaptersByHeading(document, body, book.title, 'Markdown', changes);
      if (chapters.length) {
        // Keep opening prose without inserting a second copy of the book title.
        if (!chapters[0].titleFromHeading) chapters[0].omitTitle = true;
        book.sections = chapters;
      } else book.sections[0].body = body;
      bindMarkdownHeadings(book, document);
      notes = [...changes];
    }
  } else if (['png', 'jpg', 'jpeg'].includes(extension ?? '')) {
    throw Error('Select exactly one Markdown manuscript together with its images, or drop images directly into the writing area.');
  } else throw Error('Choose an EPUB, Word (.docx), Book Studio (.fbook), Markdown or plain text file.');
  signal.throwIfAborted();
  return recordImport(book, { filename: file.name, notes });
}
