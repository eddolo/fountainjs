import { composeExtensions, MarkdownImporter, Schema } from 'fountainjs-editor';
import { bookExtensions, isBookCover, isSectionDirection, isSectionLanguage, newBook, schema, section, type Book } from './project';
import { openProjectFile } from './project-file';
import { readChapter } from './WordChapterImport';
import { addReadingLandmarks } from './publication';

export const manuscriptFiles = '.epub,.docx,.fbook,.md,.markdown,.txt';

// Only discard front pages Studio can regenerate exactly. An extra paragraph,
// nested contents entry or styled title makes the original an editable chapter.
async function generatedFrontMatter(bytes: Uint8Array, paths: readonly string[], labels: string[], title?: string, author?: string) {
  const titlePage = 'EPUB/chapter-1.xhtml';
  const contentsPage = 'EPUB/nav.xhtml';
  if (!title || !author || paths.length < 3 || paths[0] !== titlePage || paths[1] !== contentsPage || labels[0] !== 'Title page') return;
  const { unzipSync, strFromU8 } = await import('fflate');
  const pages = unzipSync(bytes, { filter: entry =>
    (entry.name === titlePage || entry.name === contentsPage) && entry.originalSize <= 1024 * 1024 });
  if (!pages[titlePage] || !pages[contentsPage]) return;
  const parser = new DOMParser();
  const parse = (xml: string) => parser.parseFromString(xml, 'application/xhtml+xml');
  const skeleton = (content: string) => parse('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>' + content + '</body></html>');
  const expectedTitle = skeleton('<h1 id="heading-1"></h1><p></p>');
  expectedTitle.querySelector('h1')!.textContent = title;
  expectedTitle.querySelector('p')!.textContent = author;
  if (!expectedTitle.body.isEqualNode(parse(strFromU8(pages[titlePage])).body)) return;

  const actual = parse(strFromU8(pages[contentsPage]));
  const expected = skeleton('<nav epub:type="toc" id="toc"><h1>Contents</h1><ol></ol></nav>');
  const list = expected.querySelector('ol')!;
  paths.forEach((path, i) => {
    if (i === 1) return;
    const item = expected.createElementNS(list.namespaceURI, 'li');
    const link = expected.createElementNS(list.namespaceURI, 'a');
    link.setAttribute('href', path.slice('EPUB/'.length));
    link.textContent = labels[i];
    item.append(link);
    list.append(item);
  });
  const firstChapter = Array.from(actual.getElementsByTagName('a'))
    .find(a => a.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'bodymatter')?.getAttribute('href');
  const mainIndex = firstChapter ? paths.indexOf('EPUB/' + firstChapter) : 2;
  if (mainIndex < 2) return;
  if (firstChapter) addReadingLandmarks(expected, firstChapter);
  if (expected.body.isEqualNode(actual.body)) return { start: 2, mainText: mainIndex, authored: false };
  const toc = actual.body?.firstElementChild;
  if (toc?.getAttribute('data-fountain-book-contents') === 'authored') {
    // Generated nav files may carry arbitrary contents trees. Require the
    // rest of the page to match the generated landmarks before removing it.
    expected.body.firstElementChild?.replaceWith(toc.cloneNode(true));
    if (expected.body.isEqualNode(actual.body)) return { start: 2, mainText: mainIndex, authored: true };
  }
}

async function readEPUB(file: File, book: Book) {
  if (file.size > 8 * 1024 * 1024) throw Error('Choose an EPUB of 8 MiB or smaller.');
  const { EPUBChapterExtension, importEPUB, readEPUBContents } = await import('fountainjs-editor/epub');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kit = composeExtensions([...bookExtensions, EPUBChapterExtension]);
  const result = importEPUB(bytes, new Schema(kit.schema));
  const { title, creator, description, language, identifier } = result.metadata;
  book.title = title || book.title;
  book.author = creator ?? '';
  book.language = language || book.language;
  book.description = description ?? '';
  const notes = new Set(result.issues.map(issue => issue.message));
  if (result.coverImage) {
    if (isBookCover(result.coverImage)) book.coverImage = result.coverImage;
    else notes.add('Studio supports JPEG and PNG covers. The original cover remains in your EPUB.');
  }
  if (identifier) book.publicationId = identifier;
  const chapters = result.document.content;
  const defaultLanguage = book.language.toLowerCase();
  const defaultFrontMatter = chapters.slice(0, 2).every(({ attrs }) => !attrs.direction
    && (!attrs.language || String(attrs.language).toLowerCase() === defaultLanguage));
  const front = defaultFrontMatter
    ? await generatedFrontMatter(bytes, result.chapters, chapters.map(n => String(n.attrs.title)), title, creator)
    : undefined;
  const { start, mainText } = front ?? { start: 0, mainText: 0 };
  if (!front || front.authored) book.contents = readEPUBContents(result.document);
  book.sections = chapters.slice(start).map((node, i) => {
    const heading = node.content[0];
    const label = String(node.attrs.title || heading?.textContent || 'Chapter ' + (i + 1));
    const item = section(i + start < mainText ? 'front' : 'chapter', label);
    item.body = { type: 'doc', content: node.content.map(block => block.toJSON()) };
    if (isSectionLanguage(node.attrs.language)) item.language = node.attrs.language;
    if (isSectionDirection(node.attrs.direction)) item.direction = node.attrs.direction;
    if (heading?.type.name === 'heading' && heading.attrs.level === 1 && heading.textContent === label) item.titleFromHeading = true;
    return item;
  });
  return [...notes];
}

export async function importManuscript(file: File, signal: AbortSignal): Promise<{ book: Book; notes: string[] }> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const book = newBook();
  book.title = file.name.replace(/\.[^.]+$/, '') || book.title;
  let notes: string[] = [];
  if (extension === 'fbook') {
    const source = await openProjectFile(file, signal);
    return { book: { ...source, id: book.id, publicationId: source.publicationId ?? source.id }, notes };
  }
  if (extension === 'epub') notes = await readEPUB(file, book);
  else if (extension === 'docx') {
    const result = await readChapter(file);
    book.sections = result.byHeading.length ? result.byHeading : [result.chapter];
    notes = result.changes;
  } else if (extension === 'md' || extension === 'markdown' || extension === 'txt') {
    const text = await file.text();
    book.sections[0].body = extension === 'txt'
      ? { type: 'doc', content: text.split(/\r\n|\r|\n/).map(line => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) }
      : MarkdownImporter.parse(text, schema).toJSON();
  } else throw Error('Choose an EPUB, Word (.docx), Book Studio (.fbook), Markdown or plain text file.');
  signal.throwIfAborted();
  return { book, notes };
}
