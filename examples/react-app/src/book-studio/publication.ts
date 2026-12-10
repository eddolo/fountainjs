import { HTMLExporter, Schema, composeExtensions } from 'fountainjs-editor';
import type { NodeJSON } from 'fountainjs-editor';
import type { EPUBContentsEntry } from 'fountainjs-editor/epub';
import { bookContents } from './book-contents';
import { bookExtensions, inReadingOrder, schema, usesBodyHeading, type Book, type BookSection } from './project';

const textBlock = (type: string, text: string): NodeJSON => ({
  type,
  ...(type === 'heading' ? { attrs: { level: 1 } } : {}),
  content: [{ type: 'text', text }],
});
function parts(book: Book): Array<Pick<BookSection, 'title' | 'language' | 'direction'> & { content: readonly NodeJSON[] }> {
  return [
    { title: 'Title page', content: [textBlock('heading', book.title), textBlock('paragraph', book.author)] },
    ...inReadingOrder(book).map((s) => ({
      title: s.title,
      language: s.language,
      direction: s.direction,
      content: usesBodyHeading(s)
        ? s.body.content!
        : [textBlock('heading', s.title), ...(s.body.content ?? [])],
    })),
  ];
}

function wordContents(book: Book, chapters: ReturnType<typeof parts>) {
  const authored = bookContents(book);
  const used = new Set<string>();
  const visit = (node: NodeJSON) => {
    if (node.type === 'html_anchor') used.add(String(node.attrs?.id || node.attrs?.name || ''));
    node.content?.forEach(visit);
  };
  for (const chapter of chapters) chapter.content.forEach(visit);
  let sectionNumber = 1;
  const destinations = chapters.map(chapter => {
    let id = 'book-section-' + sectionNumber++;
    while (used.has(id)) id = 'book-section-' + sectionNumber++;
    used.add(id);
    const heading = chapter.content[0];
    chapter.content = [{ ...heading, content: [
      { type: 'html_anchor', attrs: { id } },
      ...(heading.content ?? []),
    ] }, ...chapter.content.slice(1)];
    return id;
  });
  const entry = (label: string, target: string | undefined, depth: number): NodeJSON => ({
    type: 'paragraph',
    attrs: { layout: { unit: 'pt', indentStart: depth * 14, fontFamily: 'Georgia', fontSize: 11 } },
    content: [{ type: 'text', text: label, ...(target && { marks: [
      { type: 'link', attrs: { href: '#' + target, target: '_self' } }, { type: 'underline' },
    ] }) }],
  });
  const nested = (item: EPUBContentsEntry, depth: number): NodeJSON[] => [
    entry(item.label, item.target, depth), ...item.children.flatMap(child => nested(child, depth + 1)),
  ];
  const entries = authored
    ? [
        ...authored.entries.map(item => ({ index: authored.indexOf(item), nodes: nested(item, 0) })),
        ...authored.added.map(item => ({ index: item.index, nodes: [entry(item.label, destinations[item.index], 0)] })),
      ].sort((a, b) => a.index - b.index).flatMap(item => item.nodes)
    : chapters.map((chapter, index) => entry(chapter.title, destinations[index], 0));
  return { title: 'Contents', content: [textBlock('heading', authored?.title ?? 'Contents'), ...entries] };
}

export function validatePublication(book: Book) {
  if (!book.title.trim() || !book.author.trim())
    throw Error('Enter a book title and author under Book details before exporting.');
  try {
    if (!Intl.getCanonicalLocales(book.language).length) throw Error();
  } catch {
    throw Error('Enter a valid publication language, such as en or it.');
  }
  if (book.sections.some((s) => !s.title.trim()))
    throw Error('Give every section a title for the table of contents.');
}
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const previewStyles = `
  @page { size: auto; margin: 22mm; }
  * { box-sizing: border-box; }
  body { max-width: 42em; margin: 0 auto; padding: 8%; font: 17px/1.7 Georgia, serif; color: #202822; overflow-wrap: anywhere; }
  header, section, nav { padding: 2em 0; border-bottom: 1px solid #ddd; }
  h1 { font-size: 2.2em; line-height: 1.15; }
  h2 { line-height: 1.3; }
  img { max-width: 100%; height: auto; }
  .cover img { display: block; margin: auto; max-height: 80vh; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #aaa; padding: .4em; }
  pre { white-space: pre-wrap; }
  a { color: #245947; }
  hr[data-fountain-page-break] { display: none; }
  @media print {
    body { max-width: none; margin: 0; padding: 0; }
    nav, section { break-before: page; }
    header, section, nav { border: 0; }
    .cover { break-after: page; padding: 0; }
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

export function addReadingLandmarks(nav: Document, firstChapter: string) {
  const epub = 'http://www.idpf.org/2007/ops';
  const element = (tag: string) => nav.createElementNS(nav.documentElement.namespaceURI, tag);
  const landmarks = element('nav');
  landmarks.setAttributeNS(epub, 'epub:type', 'landmarks');
  landmarks.setAttribute('hidden', 'hidden');
  const heading = element('h2');
  heading.textContent = 'Book navigation';
  const list = element('ol');
  for (const [type, label, href] of [
    ['toc', 'Contents', 'nav.xhtml#toc'],
    ['bodymatter', 'Start of text', firstChapter],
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
export function previewHTML(book: Book) {
  const sections = inReadingOrder(book);
  const authored = bookContents(book);
  const item = (label: string, href: string) => '<li><a href="' + href + '">' + escape(label) + '</a></li>';
  const entries = (nodes: readonly EPUBContentsEntry[]): string => nodes.map(entry => {
    const label = entry.target ? '<a href="#' + escape(entry.target) + '">' + escape(entry.label) + '</a>' : '<span>' + escape(entry.label) + '</span>';
    return '<li>' + label + (entry.children.length ? '<ol>' + entries(entry.children) + '</ol>' : '') + '</li>';
  }).join('');
  const authoredItems = authored && [
    ...authored.entries.map(entry => ({ index: authored.indexOf(entry), html: entries([entry]) })),
    ...authored.added.map(s => ({ index: s.index, html: item(s.label, '#section-' + s.index) })),
  ].sort((a, b) => a.index - b.index);
  const toc =
    '<nav aria-label="Contents"><h2>' + escape(authored?.title ?? 'Contents') + '</h2><ol>' +
    (authoredItems ? authoredItems.map(entry => entry.html).join('')
      : sections.map((s, i) => item(s.title, '#section-' + i)).join('')) +
    '</ol></nav>';
  const body = sections
    .map(
      (s, i) =>
        '<section id="section-' +
        i + '"' +
        (s.language ? ' lang="' + escape(s.language) + '"' : '') +
        (s.direction ? ' dir="' + s.direction + '"' : '') + '>' +
        (usesBodyHeading(s) ? '' : '<h1>' + escape(s.title) + '</h1>') +
        HTMLExporter.export(schema.nodeFromJSON(s.body), { document: false }) +
        '</section>'
    )
    .join('');
  return (
    '<!DOCTYPE html><html lang="' +
    escape(book.language) +
    '"><head><meta charset="utf-8"><title>' +
    escape(book.title) +
    '</title><style>' + previewStyles + '</style></head><body>' +
    (book.coverImage ? '<header class="cover"><img alt="Book cover" src="' + escape(book.coverImage) + '"></header>' : '') + '<header><h1>' +
    escape(book.title) +
    '</h1><p>' +
    escape(book.author) +
    '</p></header>' +
    toc +
    body +
    '</body></html>'
  );
}
export async function publication(book: Book, kind: 'epub' | 'docx') {
  validatePublication(book);
  const sections = parts(book);
  if (kind === 'docx') {
    const { exportDOCX } = await import('fountainjs-editor/docx');
    const chapters = sections.slice(1);
    const contents = wordContents(book, chapters);
    const wordParts = [
      ...(book.coverImage ? [{ title: 'Cover', content: [
        { type: 'image_super', attrs: { src: book.coverImage, alt: book.title + ' cover' } },
      ] as NodeJSON[] }] : []),
      sections[0],
      contents,
      ...chapters,
    ];
    const doc = schema.nodeFromJSON({
      type: 'doc',
      content: wordParts.flatMap((s, index) =>
        s.content.map((node, position) =>
          position === 0
            ? {
                ...node,
                attrs: {
                  ...node.attrs,
                  layout: {
                    unit: 'pt',
                    fontFamily: 'Georgia',
                    fontSize: 26,
                    ...(node.attrs?.layout as object),
                    pageBreakBefore: index > 0,
                  },
                },
              }
            : node
        )
      ),
    });
    const result = exportDOCX(doc, {
      title: book.title,
      creator: book.author,
      description: book.description,
      page: 'a4',
    });
    return {
      blob: new Blob([Uint8Array.from(result.bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      warnings: result.report.issues
        .filter((issue) => issue.code !== 'page-settings-defaulted')
        .map((issue) => issue.message),
    };
  }
  const { EPUBChapterExtension, exportEPUB } = await import('fountainjs-editor/epub');
  const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate');
  const kit = composeExtensions([...bookExtensions, EPUBChapterExtension]);
  const bookSchema = new Schema(kit.schema);
  const authored = bookContents(book);
  const doc = bookSchema.nodeFromJSON({
    type: 'doc',
    ...(authored && { attrs: { epubContents: { title: authored.title, entries: authored.entries } } }),
    content: sections.map((s) => ({
      type: 'epub_chapter',
      attrs: { title: s.title, language: s.language ?? '', direction: s.direction ?? '' },
      content: s.content,
    })),
  });
  const publicationId = book.publicationId ?? book.id;
  const isUUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(publicationId);
  const result = exportEPUB(doc, {
    coverImage: book.coverImage,
    title: book.title,
    language: book.language,
    identifier: isUUID ? 'urn:uuid:' + publicationId : publicationId,
  });
  const files = unzipSync(result.bytes);
  const parse = (name: string) => new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml');
  const opf = parse('EPUB/package.opf');
  const metadata = opf.getElementsByTagName('metadata')[0];
  for (const [tag, value] of [
    ['creator', book.author],
    ['description', book.description],
  ]) {
    if (!value.trim()) continue;
    const element = opf.createElementNS('http://purl.org/dc/elements/1.1/', 'dc:' + tag);
    element.textContent = value;
    metadata.append(element);
  }
  const spine = opf.getElementsByTagName('spine')[0];
  const chapters = Array.from(spine.children);
  if (chapters.length !== sections.length)
    throw Error('The EPUB reading order does not match this manuscript.');
  const navRef = opf.createElementNS(spine.namespaceURI, 'itemref');
  navRef.setAttribute('idref', 'nav');
  chapters[0].after(navRef);
  const nav = parse('EPUB/nav.xhtml');
  const list = nav.getElementsByTagName('ol')[0];
  if (!authored) list.replaceChildren();
  const manifestFiles = new Map(Array.from(opf.getElementsByTagName('item'), (item) => [
    item.getAttribute('id'), item.getAttribute('href'),
  ]));
  const chapterFiles = sections.map((s, i) => {
    const manifestId = chapters[i].getAttribute('idref');
    const file = manifestFiles.get(manifestId);
    if (!file) throw Error('A chapter is missing from the EPUB manifest.');
    return file;
  });
  const appendEntry = (label: string, href: string) => {
    const li = nav.createElementNS(list.namespaceURI, 'li');
    const a = nav.createElementNS(list.namespaceURI, 'a');
    a.setAttribute('href', href);
    a.textContent = label;
    li.append(a);
    list.append(li);
  };
  if (authored) {
    list.parentElement!.setAttribute('data-fountain-book-contents', 'authored');
    const positions = new Map(chapterFiles.map((file, index) => [file, index]));
    for (const s of authored.added) appendEntry(s.label, chapterFiles[s.index + 1]);
    if (authored.added.length) {
      const position = (entry: Element) => positions.get(entry.querySelector('a')?.getAttribute('href')?.split('#')[0] ?? '') ?? Infinity;
      list.replaceChildren(...Array.from(list.children).sort((a, b) => position(a) - position(b)));
    }
  } else sections.forEach((s, i) => appendEntry(s.title, chapterFiles[i]));
  // The title page precedes the author's sections in the package.
  const firstChapter = inReadingOrder(book).findIndex((section) => section.kind === 'chapter');
  if (firstChapter < 0) throw Error('The manuscript needs a chapter to mark the start of its main text.');
  addReadingLandmarks(nav, chapterFiles[1 + firstChapter]);
  const serialize = (document: Document) => strToU8(new XMLSerializer().serializeToString(document));
  files['EPUB/package.opf'] = serialize(opf);
  files['EPUB/nav.xhtml'] = serialize(nav);
  const { mimetype, ...entries } = files;
  const bytes = zipSync({ mimetype: [mimetype, { level: 0 }], ...entries }, { level: 6 });
  return {
    blob: new Blob([Uint8Array.from(bytes)], { type: 'application/epub+zip' }),
    warnings: result.issues
      .filter((issue) => issue.code !== 'epub-reflowable-export')
      .map((issue) => issue.message),
  };
}
