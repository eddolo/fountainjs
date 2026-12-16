// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate';
import { importManuscript, readEPUB, recoverImportedTitles } from '../examples/react-app/src/book-studio/import-manuscript';
import { exportOriginalLayoutEPUB, prepareOriginalLayoutEPUB } from '../examples/react-app/src/book-studio/original-layout-epub';
import { bookContents } from '../examples/react-app/src/book-studio/book-contents';
import { newBook, readBook, schema } from '../examples/react-app/src/book-studio/project';
import { firstChapter, secondChapter, makeEPUB, makeLegacyEPUB, imagePath, nativeNotes, crossChapterNotes, legacyNCXSource, legacyContentsPath, pairedContents } from './fixtures/epub-fixture';

const line = 'Check the reading.';
const edited = 'Check the latest reading.';
const packagePath = 'OEBPS/book.opf';

async function project(bytes: Uint8Array) {
  const book = newBook();
  const file = new File([Uint8Array.from(bytes)], 'notes.epub', { type: 'application/epub+zip' });
  await readEPUB(file, book, false);
  book.originalEPUB = { name: file.name, base64: Buffer.from(bytes).toString('base64') };
  return book;
}

it('exports a correction spanning a bookmark and a directional phrase in the original XHTML', async () => {
  const passage = '<p>Before Sun<a id="dawn"></a>ri<bdi dir="ltr">se near</bdi> us.</p>';
  const updated = '<p>Before Daybreak<a id="dawn"></a><bdi dir="ltr"> near</bdi> us.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(n => n.content?.[0].text === 'Before Sun')!;
  const runs = paragraph.content!;
  runs[0].text = 'Before Daybreak';
  runs[2].text = '';
  runs[3].content![0].text = ' near';
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter]).replace(passage, updated));
  expect(runs[2].text).toBe('');
  const reopened = await project(bytes);
  expect(reopened.sections[0].body.content).toContainEqual({ ...paragraph, content: runs.filter((_, i) => i !== 2) });
});

it.each(['inside', 'after'])('locates the edited occurrence %s an EPUB bookmark enclosing repeated text', async location => {
  const passage = '<p>Echo<a id="response">Echo</a>Echo</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(n => n.content?.[0].text === 'Echo')!;
  expect(paragraph.content![1].type).toBe('html_anchor');
  const target = location === 'inside' ? paragraph.content![1].content![0] : paragraph.content![2];
  target.text = 'Reply';
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(passage, location === 'inside' ? '<p>Echo<a id="response">Reply</a>Echo</p>'
      : '<p>Echo<a id="response">Echo</a>Reply</p>'));
});

it('repairs an edited reading copy without rebuilding publisher markup or changing the source', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup:
    '<p class="opening">A &amp; B<hr style="page-break-before:always;display:none;"/></p><h2>Outro<hr/></h2>' }));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]).replace('</head>',
    '<style>@import url(https://example.test/font);.opening{color:red}</style></head>'));
  files['OEBPS/nav.xhtml'] = strToU8(strFromU8(files['OEBPS/nav.xhtml']).replace('<title>Contents</title>', ''));
  const original = zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
  const book = await project(original);
  book.title = 'Revised readings';
  const repaired = await prepareOriginalLayoutEPUB(book, 'repaired');
  const archive = unzipSync(repaired.bytes);
  expect(strFromU8(archive[firstChapter])).toBe(strFromU8(files[firstChapter])
    .replace('@import url(https://example.test/font);', '')
    .replace('B<hr style="page-break-before:always;display:none;"/></p>', 'B</p><hr style="page-break-before:always;display:none;"/><p></p>')
    .replace('Outro<hr/></h2>', 'Outro</h2><hr/>'));
  expect(strFromU8(archive['OEBPS/nav.xhtml'])).toContain('<title>Contents</title>');
  expect(archive[secondChapter]).toEqual(files[secondChapter]);
  expect(archive[imagePath]).toEqual(files[imagePath]);
  const reopened = await project(repaired.bytes);
  expect(reopened.title).toBe(book.title);
  expect((await prepareOriginalLayoutEPUB(reopened, 'repaired')).bytes).toEqual(repaired.bytes);
  expect((await prepareOriginalLayoutEPUB(book, 'imported')).bytes).toEqual(original);
  expect(unzipSync(await exportOriginalLayoutEPUB(book))[firstChapter]).toEqual(files[firstChapter]);
});

it('leaves local styles, comments, and rules followed by content untouched', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup:
    '<p>Before<hr/>after</p><!-- <p>Ignore<hr/></p> -->' }));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]).replace('</head>',
    '<style>@import url(../local.css);</style></head>'));
  const bytes = zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
  const book = await project(bytes);
  expect((await prepareOriginalLayoutEPUB(book, 'repaired')).bytes).toEqual(bytes);
});

it('keeps repeated publisher and rights entries, including explicit removals in an older project', async () => {
  const source = makeEPUB({ layout: '<dc:publisher>One</dc:publisher><dc:publisher>Two</dc:publisher>' +
    '<dc:rights xml:lang="en">First notice</dc:rights><dc:rights>Other</dc:rights>' });
  const book = await project(source);
  expect(book.publishers).toEqual(['One', 'Two']);
  expect(book.rights).toEqual(['First notice', 'Other']);
  delete book.rights;
  book.publishers = ['', 'Two'];
  const recovered = await recoverImportedTitles(book);
  expect(recovered.publishers).toEqual(['', 'Two']);
  expect(recovered.rights).toEqual(['First notice', 'Other']);
  recovered.rights = ['Updated & corrected', '', 'Last notice'];
  const output = await exportOriginalLayoutEPUB(recovered);
  expect(strFromU8(unzipSync(output)[packagePath])).toContain('<dc:rights xml:lang="en">Updated &amp; corrected</dc:rights>');
  const back = await project(output);
  expect(back.publishers).toEqual(['Two']);
  expect(back.rights).toEqual(['Updated & corrected', 'Last notice']);
  expect(() => readBook({ ...book, publishers: [1] })).toThrow();
});

it('distinguishes removing all EPUB contributors from inheriting the source credits', async () => {
  const book = await project(makeEPUB({ layout: '<dc:contributor>Kai</dc:contributor>' }));
  book.epubContributors = [];
  expect(readBook(book).epubContributors).toEqual([]);
  const removed = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(removed[packagePath])).not.toContain('dc:contributor');
  delete book.epubContributors;
  const original = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(original[packagePath])).toContain('<dc:contributor>Kai</dc:contributor>');
});

it('updates contributor metadata alone without rewriting chapters or creator roles', async () => {
  const author = '<dc:creator id="studio-credit-1">Ada</dc:creator><meta refines="#studio-credit-1" property="role">aut</meta>';
  const source = makeEPUB({ layout: author + '<dc:contributor id="old">Kai</dc:contributor><meta refines="#old" property="role">trl</meta>' });
  const book = await project(source);
  book.epubContributors = [{ name: 'Lee & Jo', details: [{ property: 'role', value: 'ill', scheme: 'marc:relators' }] }];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  for (const [path, bytes] of Object.entries(unzipSync(source))) if (path !== packagePath) expect(output[path]).toEqual(bytes);
  const opf = strFromU8(output[packagePath]);
  expect(opf).toContain(author);
  expect(opf).toContain('id="studio-credit-2">Lee &amp; Jo');
  expect(opf).not.toContain('#old');
  expect(opf).toContain('refines="#studio-credit-2" property="role" scheme="marc:relators">ill');
});

it('uses qualified role and sort attributes for legacy EPUB contributors', async () => {
  const book = await project(makeLegacyEPUB());
  book.epubContributors = [{ name: 'Kai', details: [{ property: 'role', value: 'trl', scheme: 'marc:relators' },
    { property: 'file-as', value: 'Lee, "Kai"' }] }];
  const opf = strFromU8(unzipSync(await exportOriginalLayoutEPUB(book))[packagePath]);
  expect(opf).toContain('opf:role="trl" opf:file-as="Lee, &quot;Kai&quot;">Kai');
});

it('refuses to silently detach an alternate script from an edited contributor', async () => {
  const book = await project(makeEPUB({ layout: '<dc:contributor id="c">Kai</dc:contributor>' +
    '<meta refines="#c" property="alternate-script" xml:lang="ja">カイ</meta>' }));
  book.epubContributors = [];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/custom or ambiguous metadata/);
});

it('rejects malformed contributor data before opening a project', () => {
  for (const credit of [{ name: ' ', details: [] }, { name: 'Kai', details: null },
    { name: 'Kai', details: [{ property: 'role', value: 'bad\u0000text' }] }]) {
    expect(() => readBook({ ...newBook(), epubContributors: [credit] })).toThrow(/Invalid EPUB contributor/);
  }
});

it('keeps EPUB labels separate from headings and preserves original export for older projects', async () => {
  const bytes = makeEPUB();
  const book = await project(bytes);
  // The source title is Observations, while the visible heading has a longer name.
  const section = book.sections[0];
  expect(section.omitTitle).toBe(true);
  expect(section.body.content?.[0].type).toBe('heading');
  delete section.omitTitle;
  expect((await prepareOriginalLayoutEPUB(book)).bytes).toEqual(bytes);
  section.omitTitle = false;
  const saved = readBook(JSON.parse(JSON.stringify(book)));
  await expect(prepareOriginalLayoutEPUB(saved)).rejects.toThrow('Use Export EPUB to show or hide');
});

it('recognizes a chapter title split across styled runs with adjoining spaces', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!)
    .replace('<title>Observations</title>', '<title>Field Notes</title>')
    .replace('<h1>Creek discharge observations</h1>', '<h1><strong>Field </strong> Notes</h1>'));
  const book = await project(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  expect(book.sections[0].title).toBe('Field Notes');
  expect(book.sections[0].titleFromHeading).toBe(true);
  expect(book.sections[0].body.content![0].content!.map(run => run.text).join('')).toBe('Field  Notes');
  expect(book.sections[1].titleFromHeading).toBeUndefined();
});

it('moves the spine and styled contents links without moving chapter text between publisher files', async () => {
  const input = makeEPUB({ extraMarkup: '<p class="note">' + line + '</p>',
    contents: '<nav epub:type="toc"><ol><li class="lead"><a href="Text/observations.xhtml">Observations</a></li>' +
      '<li><a href="Text/method.xhtml"><em>Sampling method</em></a></li></ol></nav>' });
  const book = await project(input);
  book.sections.reverse();
  const output = await exportOriginalLayoutEPUB(book);
  const files = unzipSync(output);
  for (const [path, data] of Object.entries(unzipSync(input))) {
    if (path !== packagePath && path !== 'OEBPS/nav.xhtml') expect(files[path]).toEqual(data);
  }
  expect(strFromU8(files['OEBPS/nav.xhtml']!)).toContain('<em>Sampling method</em></a></li><li class="lead">');
  expect((await project(output)).sections.map(item => item.title)).toEqual(['Method', 'Observations']);
  book.sections[1].body = JSON.parse(JSON.stringify(book.sections[1].body).replace(line, edited));
  const corrected = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(corrected[firstChapter]!)).toBe(strFromU8(files[firstChapter]!).replace(line, edited));
  expect(corrected[secondChapter]).toEqual(files[secondChapter]);
});

it('recovers moved chapters from opening bookmarks in drafts saved before import indexes', async () => {
  const book = await project(makeEPUB());
  for (const section of book.sections) delete section.importedSectionIndex;
  book.sections.reverse();
  const reopened = await project(await exportOriginalLayoutEPUB(book));
  expect(reopened.sections.map(section => section.title)).toEqual(['Method', 'Observations']);
});

it.each([false, true])('moves nested NCX entries and keeps playback order in sync (modern navigation %s)', async modern => {
  const ncx = legacyNCXSource.replace('playOrder="3"', "playOrder = '3'");
  const input = makeLegacyEPUB({ modern, ncx });
  const book = await project(input);
  book.sections.reverse();
  const output = await exportOriginalLayoutEPUB(book);
  const files = unzipSync(output);
  const original = unzipSync(input);
  const method = ncx.slice(ncx.indexOf('<navPoint id="method"'), ncx.lastIndexOf('</navPoint>') + '</navPoint>'.length);
  const observations = ncx.slice(ncx.indexOf('<navPoint id="observations"'), ncx.indexOf(method)).trimEnd();
  expect(strFromU8(files[legacyContentsPath]!)).toBe(ncx.replace(observations, method.replace("'3'", "'1'"))
    .replace(method, observations.replace('playOrder="2"', 'playOrder="3"').replace('playOrder="1"', 'playOrder="2"')));
  if (modern) expect(strFromU8(files['OEBPS/nav.xhtml']!)).toContain('Sampling method</a></li><li><a href="Text/observations.xhtml">');
  for (const path of [firstChapter, secondChapter]) expect(files[path]).toEqual(original[path]);
  const reopened = await project(output);
  expect(reopened.sections.map(item => item.title)).toEqual(['Method', 'Observations']);
  if (!modern) expect(reopened.contents?.entries[1].children[0].label).toBe('Readings & trend');
});

it('keeps unlisted copyright and non-linear pages in place when the listed chapters move', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const copyright = 'OEBPS/Text/copyright.xhtml';
  const supplement = 'OEBPS/Text/supplement.xhtml';
  for (const [path, title] of [[copyright, 'Copyright'], [supplement, 'Supplement']]) {
    files[path] = strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><head><title>' + title +
      '</title></head><body><p>' + title + '</p></body></html>');
  }
  const auxiliary = '<itemref linear="no" idref="supplement"/>';
  const opf = strFromU8(files[packagePath]!).replace('</manifest>',
    '<item id="copyright" href="Text/copyright.xhtml" media-type="application/xhtml+xml"/>' +
    '<item id="supplement" href="Text/supplement.xhtml" media-type="application/xhtml+xml"/></manifest>')
    .replace('<spine>', '<spine><itemref idref="copyright"/>')
    .replace('<itemref idref="method"/>', auxiliary + '<itemref idref="method"/>');
  files[packagePath] = strToU8(opf);
  const book = await project(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  expect(book.sections.map(section => section.title)).toEqual(['Copyright', 'Observations', 'Method']);
  book.sections.splice(1, 2, book.sections[2], book.sections[1]);
  const bytes = await exportOriginalLayoutEPUB(book);
  const output = unzipSync(bytes);
  expect(strFromU8(output[packagePath]!)).toContain('<itemref idref="copyright"/><itemref idref="method"/>' +
    auxiliary + '<itemref idref="observations"/>');
  expect(output[copyright]).toEqual(files[copyright]);
  expect(output[supplement]).toEqual(files[supplement]);
  const reopened = await project(bytes);
  expect(reopened.sections.map(section => section.title)).toEqual(['Copyright', 'Method', 'Observations']);
  expect(reopened.contents?.entries.map(entry => entry.label)).toEqual(['Sampling method', 'Observations']);
});

it('moves an XHTML contents subtree intact when its subheadings belong to the same file', async () => {
  const group = '<li><a href="Text/observations.xhtml">Observations</a>' +
    '<ol><li><a href="Text/observations.xhtml#detail">Detail</a></li></ol></li>';
  const method = '<li><a href="Text/method.xhtml">Method</a></li>';
  const book = await project(makeEPUB({ extraMarkup: '<h2 id="detail">Detail</h2>',
    contents: '<nav epub:type="toc"><ol>' + group + method + '</ol></nav>' }));
  book.sections.reverse();
  const output = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(output)['OEBPS/nav.xhtml']!)).toContain(method + group);
  expect((await project(output)).contents?.entries[1].children[0].label).toBe('Detail');
});

it.each([false, true])('moves multiple top-level links per chapter in publisher order (modern %s)', async modern => {
  const ncx = legacyNCXSource.replace('<navPoint id="readings"', '</navPoint><navPoint id="readings"')
    .replace('</navPoint>\n    </navPoint>', '</navPoint>').replace('name="dtb:depth" content="2"', 'name="dtb:depth" content="1"');
  const contents = pairedContents.replace('</a><ol>', '</a></li>').replace('</li></ol></li>', '</li>');
  const input = makeLegacyEPUB({ modern, ncx, contents });
  const book = await project(input);
  book.sections.reverse();
  const output = await exportOriginalLayoutEPUB(book);
  const files = unzipSync(output);
  const original = unzipSync(input);
  for (const path of [firstChapter, secondChapter]) expect(files[path]).toEqual(original[path]);
  expect([...strFromU8(files[legacyContentsPath]).matchAll(/<navPoint id="([^"]+)" playOrder="(\d+)"/gu)]
    .map(match => match.slice(1))).toEqual([['method', '1'], ['observations', '2'], ['readings', '3']]);
  if (modern) expect(strFromU8(files['OEBPS/nav.xhtml'])).toContain('<em>Readings &amp; trend</em>');
  const reopened = await project(output);
  expect(reopened.contents!.entries.map(entry => entry.label)).toEqual(['Field procedure', 'Field observations', 'Readings & trend']);
  for (const path of modern ? [legacyContentsPath, 'OEBPS/nav.xhtml'] : [legacyContentsPath]) {
    const links = (data: Uint8Array) => [...strFromU8(data).matchAll(/(?:src|href)="([^"]+\.xhtml#[^"]+)"/gu)].map(match => match[1]);
    const [opening, readings, method] = links(original[path]);
    expect(links(files[path])).toEqual([method, opening, readings]);
  }
});

it('redirects ambiguous moves to rebuilt export instead of swapping chapter bodies', async () => {
  const book = await project(makeLegacyEPUB({ modern: true,
    ncx: legacyNCXSource.replace('observations.xhtml#readings', 'method.xhtml#procedure') }));
  book.sections.reverse();
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('Use Export EPUB');
  book.sections[1].importedSectionIndex = 1;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('Use Export EPUB');
});

it('corrects XHTML body language and direction without rewriting unrelated markup or archive parts', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const xhtml = strFromU8(files[secondChapter]!).replace('<body>', `<body class="main" xml:lang='de' dir = "ltr"><p lang="fr" dir="ltr">Bonjour</p>`);
  files[secondChapter] = strToU8(xhtml);
  const book = await project(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  expect(book.sections[1].language).toBe('de');
  book.sections[1].language = 'ar';
  book.sections[1].direction = 'rtl';
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  for (const [path, data] of Object.entries(files)) {
    if (path !== secondChapter) expect(output[path]).toEqual(data);
  }
  expect(strFromU8(output[secondChapter]!)).toBe(xhtml.replace("xml:lang='de'", "xml:lang='ar'").replace('dir = "ltr"', 'dir = "rtl"'));
});

it('adds and clears section defaults and retains a text correction in the same XHTML file', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: '<p>' + line + '</p>' }));
  const xhtml = strFromU8(files[firstChapter]!).replace(' lang="en" xml:lang="en"', '');
  files[firstChapter] = strToU8(xhtml);
  const book = await project(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  book.sections[0].language = 'ar';
  book.sections[0].direction = 'rtl';
  book.sections[0].body = JSON.parse(JSON.stringify(book.sections[0].body).replace(line, edited));
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter]!)).toContain('lang="ar" xml:lang="ar" dir="rtl"');
  const reopened = await project(bytes);
  delete reopened.sections[0].language;
  delete reopened.sections[0].direction;
  const cleared = strFromU8(unzipSync(await exportOriginalLayoutEPUB(reopened))[firstChapter]!);
  expect(cleared).not.toMatch(/(?:lang|dir)="/u);
  expect(cleared).toContain(edited);
});

it('declines automatic direction on a legacy spine and supports fixed direction', async () => {
  const book = await project(makeLegacyEPUB());
  book.sections[1].direction = 'auto';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('fixed direction for EPUB 2');
  book.sections[1].direction = 'rtl';
  expect(strFromU8(unzipSync(await exportOriginalLayoutEPUB(book))[secondChapter]!)).toContain('dir="rtl"');
});

it('requires consistent settings across sections that share one reading file', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  files[packagePath] = strToU8(strFromU8(files[packagePath]!).replace('<itemref idref="method"/>', ''));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace(/<body>[\s\S]*<\/body>/u, `<body>
    <p style="text-align:center">Creek discharge</p>
    <p style="text-align:center"><img src="../Images/discharge%20chart.png" alt="Cover" width="320" height="480"/></p>
    <hr style="display:none;page-break-before:always;"/>
    <h2>North</h2><p>High water</p><h2>South</h2><p>Low water</p></body>`));
  const book = await project(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  expect(book.sections).toHaveLength(3);
  book.sections[1].direction = 'rtl';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('share one XHTML file');
  for (const section of book.sections) section.direction = 'rtl';
  const output = await project(await exportOriginalLayoutEPUB(book));
  expect(output.sections.map(section => section.direction)).toEqual(['rtl', 'rtl', 'rtl']);
});

it('preserves a signed archive exactly when unedited and declines to invalidate its signature', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: '<p>' + line + '</p>' }));
  files['META-INF/signatures.xml'] = strToU8('<signatures/>');
  const source = zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
  const book = await project(source);
  book.printSize = 'custom';
  book.customPaper = { unit: 'in', width: 8, height: 5, marginTop: .55, marginRight: .8, marginBottom: .65, marginLeft: .95 };
  book.pageNumbering = { position: 'outside', format: 'page-of-total', firstPage: false };
  book.printScope = 'interior';
  expect(await exportOriginalLayoutEPUB(book)).toEqual(source);
  book.sections[0].body = JSON.parse(JSON.stringify(book.sections[0].body).replace(line, edited));
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('invalidate its package signature');
});

it('proofreads hundreds of paragraphs while preserving per-file matches, entities and unindexed text', async () => {
  const rows = Array.from({ length: 250 }, (_, i) => '<p>Reading ' + i + ': <i>draft</i> &#38; notes.</p>').join('');
  const source = makeEPUB({ extraMarkup: rows + '<div>Unnumbered draft.</div>', extraMethodMarkup: rows });
  const book = await project(source);
  let edits = 0;
  for (const section of book.sections) {
    for (const paragraph of section.body.content!) {
      for (const run of paragraph.content ?? []) {
        if (run.text?.includes('draft')) {
          run.text = run.text.replace('draft', section === book.sections[0] ? 'verified' : 'reviewed');
          edits++;
        }
      }
    }
  }
  expect(edits).toBe(501);
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  for (const path of Object.keys(before)) {
    if (path === firstChapter || path === secondChapter) {
      expect(strFromU8(after[path])).toBe(strFromU8(before[path]).replaceAll('draft', path === firstChapter ? 'verified' : 'reviewed'));
    } else expect(after[path], path).toEqual(before[path]);
  }
});

it.each([0, 1, 2])('edits only occurrence %i across repeated directional XHTML runs', async index => {
  const passage = '<p>Badge<bdi dir="rtl"><strong>Badge</strong></bdi>Badge</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.some(child => child.type === 'inline_direction'))!;
  const runs = paragraph.content!;
  const target = index === 1 ? runs[1].content![0] : runs[index];
  expect(target.text).toBe('Badge');
  target.text = 'Label';
  const bytes = await exportOriginalLayoutEPUB(book);
  const output = unzipSync(bytes);
  const original = unzipSync(source);
  let position = 0;
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(original[firstChapter]!).replace(passage,
    passage.replace(/Badge/g, () => position++ === index ? 'Label' : 'Badge')));
  expect(output[secondChapter]).toEqual(original[secondChapter]);
  expect((await project(bytes)).sections[0].body).toEqual(book.sections[0].body);
});

it('corrects identical passages independently in two original reading files', async () => {
  const passage = '<p>Collect one sample.</p><p>' + line + '</p><p>Log the result.</p>';
  const source = makeEPUB({ extraMarkup: passage, extraMethodMarkup: passage });
  const book = await project(source);
  const corrections = [edited, 'Check the second reading.'];
  for (const [index, section] of book.sections.entries()) {
    const target = section.body.content!.find(node => node.content?.[0]?.text === line)!;
    target.content![0].text = corrections[index];
  }
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  for (const [index, path] of [firstChapter, secondChapter].entries()) {
    expect(strFromU8(after[path])).toBe(strFromU8(before[path]).replace(line, corrections[index]));
  }
});

it('limits a paragraph deletion to its own chapter when the next chapter repeats the instructions', async () => {
  const passage = '<p>Collect one sample.</p><p>' + line + '</p><p>Log the result.</p>';
  const source = makeEPUB({ extraMarkup: passage, extraMethodMarkup: passage });
  const book = await project(source);
  const blocks = book.sections[1].body.content!;
  book.sections[1].body = { ...book.sections[1].body, content: blocks.filter(node => node.content?.[0]?.text !== line) };
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(after[firstChapter]).toEqual(before[firstChapter]);
  expect(strFromU8(after[secondChapter])).toBe(strFromU8(before[secondChapter]).replace('<p>' + line + '</p>', ''));
});

it.each(['ol', 'ul'])('uses a preceding %s entry to distinguish a repeated chapter synopsis', async tag => {
  const summary = '<p>' + line + '</p>';
  const list = '<' + tag + '><li><span>Sampling places</span></li></' + tag + '>';
  const source = makeEPUB({ extraMarkup: list + summary + '<p></p><h2>Station one</h2>' + summary });
  const book = await project(source);
  const target = book.sections[0].body.content!.find(node => node.content?.[0]?.text === line)!;
  target.content![0].text = edited;
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(list + summary, list + '<p>' + edited + '</p>'));
});

it('limits the fallback scan when many edits have no matching XHTML paragraphs', async () => {
  const source = makeEPUB({ extraMarkup: Array.from({ length: 65 }, (_, i) => '<div>Loose ' + i + '</div>').join('') });
  const book = await project(source);
  for (const p of book.sections[0].body.content!) {
    const run = p.content?.[0];
    if (run?.text?.startsWith('Loose ')) run.text += ' revised';
  }
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('Too many edits lack matching source paragraphs');
});

it('identifies an ambiguous edit by section ID after the author reorders chapters', async () => {
  const passage = '<p>Collect one sample.</p><p>' + line + '</p><p>Log the result.</p>';
  const book = await project(makeEPUB({ extraMarkup: passage.repeat(2),
    contents: '<nav epub:type="toc"><ol><li><a href="Text/observations.xhtml">Observations</a></li>' +
      '<li><a href="Text/method.xhtml">Sampling method</a></li></ol></nav>' }));
  const chapter = book.sections[0];
  chapter.body.content!.find(node => node.content?.[0]?.text === line)!.content![0].text = edited;
  book.sections.reverse();
  await expect(exportOriginalLayoutEPUB(book)).rejects.toMatchObject({
    sectionId: chapter.id, message: expect.stringContaining('could not be matched uniquely'),
  });
});

it('keeps an ambiguous text correction in the draft without choosing a duplicate source location', async () => {
  const passage = '<p>Collect one sample.</p><p>' + line + '</p><p>Log the result.</p>';
  const book = await project(makeEPUB({ extraMarkup: passage.repeat(2) }));
  const target = book.sections[0].body.content!.find(node => node.content?.[0]?.text === line)!;
  target.content![0].text = edited;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be matched uniquely');
  const text = JSON.stringify(book.sections[0].body);
  expect(text).toContain(edited);
  expect(text).toContain(line);
});

it('preserves a cursor page break alongside a plain split in styled publisher XHTML', async () => {
  const passage = '<p class="rule"><em>North.&#38; South.East.</em></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'North.& South.East.');
  const block = blocks[at]!, run = block.content![0]!;
  const part = (text: string) => ({ ...block, content: [{ ...run, text }] });
  blocks.splice(at, 1, part('North.'), { type: 'page_break' }, part('& South.'), part('East.'));
  body.content = blocks;
  const output = await exportOriginalLayoutEPUB(book);
  const text = strFromU8(unzipSync(output)[firstChapter]!);
  expect(text).toBe(strFromU8(unzipSync(source)[firstChapter]!).replace(passage,
    '<p class="rule"><em>North.</em></p>'
    + '<hr data-fountain-page-break="true" aria-hidden="true" style="display:block;border:0;height:0;margin:0;page-break-after:always;break-after:page"/>'
    + '<p class="rule"><em>&#38; South.</em></p><p class="rule"><em>East.</em></p>'));
  expect((await project(output)).sections[0].body).toEqual(body);
});

it.each([
  ['North bank. ', 'Lower bank.'],
  ['Upper bank. ', 'South bank.'],
  ['Rising water.', 'Flood warning.'],
  ['North bank. ', 'South shore.'],
])('keeps the publisher class when revising a split passage %s / %s', async (left, right) => {
  const source = makeEPUB({ extraMarkup: '<p class="rule"><em>North bank. South bank.</em></p>' });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'North bank. South bank.');
  const block = blocks[at]!, run = block.content![0]!;
  const part = (text: string) => ({ ...block, content: [{ ...run, text }] });
  blocks.splice(at, 1, part(left), { type: 'page_break' }, part(right));
  body.content = blocks;
  const output = await exportOriginalLayoutEPUB(book);
  const text = strFromU8(unzipSync(output)[firstChapter]!);
  expect(text).toContain('<p class="rule"><em>' + left + '</em></p><hr data-fountain-page-break');
  expect(text).toContain('/><p class="rule"><em>' + right + '</em></p>');
  expect((await project(output)).sections[0].body).toEqual(body);
});

it('retains nested publisher styling and entity spelling when both pages are revised', async () => {
  const wrap = (text: string) => '<p class="rule"><span class="voice"><em>' + text + '</em></span></p>';
  const source = makeEPUB({ extraMarkup: wrap('North &#38; west. South bank.') });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'North & west. South bank.');
  const block = blocks[at]!, run = block.content![0]!;
  const part = (text: string) => ({ ...block, content: [{ ...run, text }] });
  blocks.splice(at, 1, part('East & west. '), { type: 'page_break' }, part('Water < 2 m & falling.'));
  body.content = blocks;
  const output = await exportOriginalLayoutEPUB(book);
  const text = strFromU8(unzipSync(output)[firstChapter]!);
  expect(text).toContain(wrap('East &#38; west. ') + '<hr data-fountain-page-break');
  expect(text).toContain('/>' + wrap('Water &lt; 2 m &amp; falling.'));
  expect((await project(output)).sections[0].body).toEqual(body);
});

it('declines a complete rewrite when different publisher spans look identical in the editor', async () => {
  const source = makeEPUB({ extraMarkup: '<p><span class="first">North.</span><span class="last">South.</span></p>' });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.map(run => run.text).join('') === 'North.South.');
  expect(at).toBeGreaterThan(-1);
  const block = blocks[at]!;
  const part = (text: string) => ({ ...block, content: [{ type: 'text', text }] });
  blocks.splice(at, 1, part('Upstream.'), { type: 'page_break' }, part('Downstream.'));
  body.content = blocks;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('split or join could not be matched safely');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
});

it('uses the original neighbors to split only the selected repeated paragraph', async () => {
  const repeated = '<p class="rule"><em>Check A &#38; B twice.</em></p>';
  const source = makeEPUB({ extraMarkup: '<p>First reading.</p>' + repeated + '<p>Repeat the procedure.</p>'
    + repeated + '<p>Record the result.</p>' });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findLastIndex(node => node.content?.[0]?.text === 'Check A & B twice.');
  const block = blocks[at]!;
  const run = block.content![0]!;
  blocks.splice(at, 1,
    { ...block, content: [{ ...run, text: 'Check A ' }] },
    { ...block, content: [{ ...run, text: '& B ' }] },
    { ...block, content: [{ ...run, text: 'twice.' }] });
  body.content = blocks;
  const text = strFromU8(unzipSync(await exportOriginalLayoutEPUB(book))[firstChapter]!);
  expect(text).toContain('<p>First reading.</p>' + repeated);
  expect(text).toContain('<p>Repeat the procedure.</p><p class="rule"><em>Check A </em></p>'
    + '<p class="rule"><em>&#38; B </em></p><p class="rule"><em>twice.</em></p><p>Record the result.</p>');
});

it.each([
  '<hr id="bookmark" data-fountain-page-break="true"/>',
  '<!-- publisher note --><hr data-fountain-page-break="true"/>',
  '<hr data-fountain-page-break="true"/><!-- publisher note -->',
])('declines to join across protected markup %s', async marker => {
  const source = makeEPUB({ extraMarkup: '<p>First.</p>' + marker + '<p>Second.</p>' });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'First.');
  expect(blocks[at + 1]?.type).toBe('page_break');
  blocks.splice(at, 3, { ...blocks[at], content: [{ type: 'text', text: 'First.Second.' }] });
  body.content = blocks;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('split or join could not be matched safely');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
});

it('retains an editor comment between paragraphs by declining to join across it', async () => {
  const source = makeEPUB({ extraMarkup: '<p><em>First reading.</em></p><!-- book note --><p><strong> Second reading.</strong></p>' });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'First reading.');
  const [left, right] = blocks.slice(at, at + 2);
  blocks.splice(at, 2, { ...left, content: [...left.content!, ...right.content!] });
  body.content = blocks;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('split or join could not be matched safely');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
  expect(blocks[at]?.content?.map(node => node.text)).toEqual(['First reading.', ' Second reading.']);
});

it('uses the full paragraph to locate a correction when the same emphasized run repeats elsewhere', async () => {
  const repeated = '<p>A separate instruction: Check the reading. Check the reading.</p>';
  const paragraph = '<p>For this sample, <em>Check the reading.</em> Then record the result.</p>';
  const source = makeEPUB({ extraMarkup: repeated + paragraph });
  const book = await project(source);
  const target = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'For this sample, ')!;
  target.content![1].text = edited;
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const original = unzipSync(source);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(original[firstChapter]!)
    .replace(paragraph, paragraph.replace(line, edited)));
  for (const part of Object.keys(original)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(original[part]);
  }
});

it('wraps the exact source entity when adding bold and italic to only one character', async () => {
  const source = makeEPUB({ extraMarkup: '<p>Read A &#38; B together.</p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Read A & B together.')!;
  const originalRun = paragraph.content![0];
  paragraph.content = [
    { ...originalRun, text: 'Read A ' },
    { ...originalRun, text: '&', marks: [{ type: 'strong' }, { type: 'em' }] },
    { ...originalRun, text: ' B together.' },
  ];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const initial = unzipSync(source);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(initial[firstChapter]!)
    .replace('Read A &#38; B together.', 'Read A <strong><em>&#38;</em></strong> B together.'));
});

it('corrects text in a source span when the editable run extends through several spans', async () => {
  const passage = '<p class="epigraph"><span class="lead">Check A &#38; B</span> before <span class="tail">leaving.</span></p>';
  const source = makeEPUB({ extraMarkup: '<p>Preparation.</p>' + passage + '<p>In the field.</p>' + passage + '<p>Record the result.</p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.findLast(node => node.content?.[0]?.text?.startsWith('Check A'))!;
  expect(paragraph.content?.map(node => [node.text, node.marks])).toEqual([
    ['Check A & B', undefined], [' before ', undefined], ['leaving.', undefined],
  ]);
  paragraph.content![0].text = 'Check A & C';

  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace('<p>In the field.</p>' + passage,
    '<p>In the field.</p>' + passage.replace('&#38; B', '&#38; C')));
  for (const part of Object.keys(before)) {
    if (part !== firstChapter) expect(after[part], part).toEqual(before[part]);
  }
});

for (const [replacement, first, last] of [
  ['port & bay', 'port &amp; bay', ''], ['har-bour', 'har-', 'bour'], ['', '', ''],
]) it('corrects a word split across matching source spans to ' + JSON.stringify(replacement), async () => {
  const passage = '<p><span class="body">A &#38; B: har</span><!--proof--><span class="body">bour.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('A & B:'))!;
  paragraph.content = [{ type: 'text', text: 'A & B: ' + replacement + '.' }];
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  const corrected = passage.replace('har</span>', first + '</span>').replace('bour.', last + '.');
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace(passage, corrected));
  for (const path of Object.keys(before)) if (path !== firstChapter) expect(after[path], path).toEqual(before[path]);
});

it('preserves separate publisher styles and unchanged entities through several corrections to a merged run', async () => {
  const passage = '<p><span class="lead">Rose</span> &#38; Yew met <span class="tail">Rose</span> again.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Rose')!;
  paragraph.content = [{ type: 'text', text: 'Violet & Yew met Iris again.' }];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace('lead">Rose', 'lead">Violet').replace('tail">Rose', 'tail">Iris'));
});

it.each(['Violet Lake', 'Rose Hill', 'Blue Rose', 'Ash & Elm'])(
  'keeps repeated multi-word corrections in their own source spans for %s', async replacement => {
    const passage = '<p><span class="lead">Rose</span> &#38; Yew met <span class="tail">Rose</span> again.</p>';
    const source = makeEPUB({ extraMarkup: passage });
    const book = await project(source);
    const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Rose')!;
    paragraph.content = [{ type: 'text', text: replacement + ' & Yew met ' + replacement + ' again.' }];
    const output = unzipSync(await exportOriginalLayoutEPUB(book));
    expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
      .replace(passage, passage.replaceAll('Rose', replacement.replace('&', '&amp;'))));
  },
);

it('keeps smart quotes, apostrophes and dashes in their original publisher spans', async () => {
  const passage = '<p><span class="lead">&quot;Rose&#39;s</span> &#38; Yew -- <span class="tail">Iris...&quot;</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.includes('Rose'))!;
  paragraph.content = [{ type: 'text', text: '“Violet’s & Yew — Iris…”' }];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter]).replace(passage,
    '<p><span class="lead">“Violet’s</span> &#38; Yew — <span class="tail">Iris…”</span></p>'));
});

it.each(['Violet, Iris.', 'Violet and pale Iris.', 'Violet and Iris!', 'Violet — Iris.'])(
  'declines ambiguous redistribution of styled words in %s', async text => {
    const source = makeEPUB({ extraMarkup: '<p><span class="lead">Rose</span> and <span class="tail">Rose</span>.</p>' });
    const book = await project(source);
    const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Rose')!;
    paragraph.content = [{ type: 'text', text }];
    await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/matched uniquely/);
    expect(paragraph.content[0].text).toBe(text);
  },
);

it('keeps a replacement emphasized across matching spans without dropping a source comment', async () => {
  const passage = '<p><span>At har</span><!--keep--><span>bour.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'At har')!;
  paragraph.content = [
    { type: 'text', text: 'At ' }, { type: 'text', text: 'port', marks: [{ type: 'em' }] }, { type: 'text', text: '.' },
  ];
  const after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toContain('<span>At <em>port</em></span><!--keep--><span>.</span>');
});

for (const boundary of ['<span class="different">', '<span id="target">', '<span></span><span>']) {
  it('declines a correction across a non-equivalent XHTML boundary ' + boundary, async () => {
    const source = makeEPUB({ extraMarkup: '<p><span>At har</span>' + boundary + 'bour.</span></p>' });
    const book = await project(source);
    const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'At har')!;
    paragraph.content = [{ type: 'text', text: 'At port.' }];
    await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/matched uniquely/);
  });
}

it('adds emphasis across styled XHTML spans without changing their markup or entity spelling', async () => {
  const passage = '<p class="epigraph"><span class="lead">Check A &#38; B</span> before <span class="tail">leaving.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('Check A'))!;
  paragraph.content = [
    { type: 'text', text: 'Check A ' },
    { type: 'text', text: '& B before leaving', marks: [{ type: 'em' }] },
    { type: 'text', text: '.' },
  ];
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace(passage,
    '<p class="epigraph"><span class="lead">Check A <em>&#38; B</em></span><em> before </em><span class="tail"><em>leaving</em>.</span></p>'));
  for (const part of Object.keys(before)) {
    if (part !== firstChapter) expect(after[part], part).toEqual(before[part]);
  }
});

it('combines a correction inside one span with emphasis that spans several of them', async () => {
  const passage = '<p><span class="lead">Check A &#38; B</span> before <span class="tail">leaving.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('Check A'))!;
  paragraph.content = [
    { type: 'text', text: 'Check A ' },
    { type: 'text', text: '& C before leaving', marks: [{ type: 'em' }] },
    { type: 'text', text: '.' },
  ];
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace(passage,
    '<p><span class="lead">Check A <em>&#38; C</em></span><em> before </em><span class="tail"><em>leaving</em>.</span></p>'));
});

it('removes emphasis across adjacent equivalent wrappers while keeping an intervening source comment', async () => {
  const passage = '<p><em>Check A &#38; B</em><!-- leave with epigraph --><i> before leaving.</i></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('Check A'))!;
  paragraph.content = [
    { type: 'text', text: 'Check A ', marks: [{ type: 'em' }] },
    { type: 'text', text: '& B before ' },
    { type: 'text', text: 'leaving.', marks: [{ type: 'em' }] },
  ];
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace(passage,
    '<p><em>Check A </em>&#38; B<!-- leave with epigraph --> before <i>leaving.</i></p>'));
});

it('keeps a subtitle prefix typed before an indented styled run in publisher XHTML', async () => {
  const passage = '<p>\n  <strong>Subtitle</strong>\n</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.some(run => run.text === 'Subtitle'))!;
  expect(paragraph.content![0].text).toBe(' ');
  paragraph.content![0].text = 'A & B  ';
  const output = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(output)[firstChapter]!)).toBe(strFromU8(unzipSync(source)[firstChapter]!)
    .replace(passage, '<p><span>A &amp; B </span>\n  <strong>Subtitle</strong>\n</p>'));
  const reopened = (await project(output)).sections[0].body.content!.find(node => node.content?.some(run => run.text === 'Subtitle'))!;
  expect(reopened.content!.map(run => run.text).join('')).toBe('A & B  Subtitle ');
  expect(reopened.content!.find(run => run.text === 'Subtitle')).toEqual(paragraph.content![1]);
});

it('matches formatted whitespace by its position between imported styled spans', async () => {
  const passage = '<p style="text-align:center">\n  <strong>Check the </strong>\n  <b>reading.</b><br/>\n  Save the result.\n</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.some(run => run.text === 'Check the '))!;
  const [opening, first, gap, second, ...remaining] = paragraph.content!;
  expect([opening.text, first.text, gap.text, second.text]).toEqual([' ', 'Check the ', ' ', 'reading.']);
  const italic = { type: 'em' };
  paragraph.content = [opening, ...[first, gap, second].map(run => ({
    ...run, text: run === second ? 'results.' : run.text, marks: [...(run.marks ?? []), italic],
  })), ...remaining];
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace(passage,
    '<p style="text-align:center">\n  <strong><em>Check the </em></strong><em>\n  </em><b><em>results.</em></b><br/>\n  Save the result.\n</p>'));
});

it('keeps cross-span replacements in the draft when writing them would remove original markup', async () => {
  const source = makeEPUB({ extraMarkup: '<p><span class="lead">Check A &#38; B</span> before <span class="tail">leaving.</span></p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('Check A'))!;
  paragraph.content = [{ type: 'text', text: 'Check C when leaving.' }];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be matched uniquely');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
  expect(paragraph.content[0].text).toBe('Check C when leaving.');
});

it('corrects and marks the same source run without re-encoding unchanged entities', async () => {
  const original = 'Read A &#38; B with <strong>carefully chosen values</strong>.';
  const source = makeEPUB({ extraMarkup: '<p>' + original + '</p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Read A & B with ')!;
  const [first, ...rest] = paragraph.content!;
  paragraph.content = [
    { ...first, text: 'Review A & B', marks: [{ type: 'em' }] },
    { ...first, text: ' with ' },
    ...rest,
  ];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const initial = unzipSync(source);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(initial[firstChapter]!)
    .replace(original, '<em>Review A &#38; B</em> with <strong>carefully chosen values</strong>.'));
});

it('keeps newly emphasized text inside its existing source wrapper at a style boundary', async () => {
  const original = 'Consider <strong class="voice">the measurements</strong>.';
  const source = makeEPUB({ extraMarkup: '<p>' + original + '</p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Consider ')!;
  const [leading, emphasis, trailing] = paragraph.content!;
  paragraph.content = [
    leading,
    { ...emphasis, text: 'all', marks: [...emphasis.marks!, { type: 'em' }] },
    { ...emphasis, text: ' the measurements' },
    trailing,
  ];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const initial = unzipSync(source);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(initial[firstChapter]!)
    .replace(original, 'Consider <strong class="voice"><em>all</em> the measurements</strong>.'));
});

it('removes a complete emphasis tag and preserves its link and entity spelling', async () => {
  const original = '<p><a href="https://example.org/sample"><em>Water &#38; rainfall.</em></a></p>';
  const input = makeEPUB({ extraMarkup: original });
  const book = await project(input);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Water & rainfall.')!;
  const run = paragraph.content![0];
  run.marks = run.marks!.filter(mark => mark.type !== 'em');
  const source = unzipSync(input), output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(source[firstChapter]!).replace(original,
    original.replace('<em>', '').replace('</em>', '')));
  for (const path of Object.keys(source)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(source[path]);
  }
});

it('removes outer italic from two slices of nested bold while preserving untouched text', async () => {
  const original = '<p><i><b>Read A &#38; B twice.</b></i></p>';
  const source = makeEPUB({ extraMarkup: original });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Read A & B twice.')!;
  const run = paragraph.content![0];
  const bold = run.marks!.filter(mark => mark.type === 'strong');
  paragraph.content = [
    { ...run, text: 'Read A ' }, { ...run, text: '&', marks: bold }, { ...run, text: ' B ' },
    { ...run, text: 'twice.', marks: bold },
  ];
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(unzipSync(source)[firstChapter]!).replace(original,
    '<p><i><b>Read A </b></i><b>&#38;</b><i><b> B </b></i><b>twice.</b></p>'));
});

it('combines a text correction with removing emphasis inside a wrapper that spans several runs', async () => {
  const original = '<p><i>Before <strong>downstream reading</strong> after.</i></p>';
  const source = makeEPUB({ extraMarkup: original });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Before ')!;
  const run = paragraph.content![1];
  run.text = 'upstream reading';
  run.marks = run.marks!.filter(mark => mark.type !== 'em');
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(unzipSync(source)[firstChapter]!).replace(original,
    '<p><i>Before </i><strong>upstream reading</strong><i> after.</i></p>'));
});

it.each([
  ['<em id="epigraph">', '</em>', 'em'], ['<span style="font-style:italic">', '</span>', 'em'],
  ['<sup id="source-note">', '</sup>', 'superscript'], ['<del>', '</del>', 'strike'],
  ['<span style="text-decoration:underline;color:#a40000">', '</span>', 'underline'],
])('keeps the draft when removing formatting would change %s', async (opening, closing, removed) => {
  const book = await project(makeEPUB({ extraMarkup: '<p>' + opening + line + closing + '</p>' }));
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === line)!;
  const run = paragraph.content![0];
  const remaining = run.marks!.filter(mark => mark.type !== removed);
  if (remaining.length) run.marks = remaining;
  else delete run.marks;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('plain formatting tags');
  expect(run.marks ?? []).toEqual(remaining);
});

it.each([
  ['u', 'underline'], ['s', 'strike'],
])('removes a plain %s wrapper while keeping its original text and entity', async (tag, mark) => {
  const phrase = 'Check A &#38; B.';
  const markup = `<p class="check"><${tag}>${phrase}</${tag}></p>`;
  const source = makeEPUB({ extraMarkup: markup });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Check A & B.')!;
  const run = paragraph.content![0];
  expect(run.marks).toEqual([{ type: mark }]);
  delete run.marks;
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(unzipSync(source)[firstChapter]!)
    .replace(markup, '<p class="check">' + phrase + '</p>'));
});

it('writes native script elements into EPUB 2 without changing the NCX or package', async () => {
  const { mimetype, ...files } = unzipSync(makeLegacyEPUB());
  const original = '<p>Formula H2O with a reference <sup>A &#38; B</sup>.</p>';
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</body>', original + '</body>'));
  const input = zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
  const book = await project(input);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Formula H2O with a reference ')!;
  const [formula, reference, tail] = paragraph.content!;
  paragraph.content = [
    { ...formula, text: 'Formula H' }, { ...formula, text: '2', marks: [{ type: 'subscript' }] },
    { ...formula, text: 'O with a reference A ' }, { ...reference, text: '&' }, { ...tail, text: ' B' + tail.text },
  ];
  const source = unzipSync(input), output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(source[firstChapter]!).replace(original,
    '<p>Formula H<sub>2</sub>O with a reference A <sup>&#38;</sup> B.</p>'));
  for (const part of Object.keys(source)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(source[part]);
  }
});

it('writes EPUB 2 decorations on existing text and added paragraphs without using u or s', async () => {
  const input = makeLegacyEPUB();
  const book = await project(input);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const index = blocks.findIndex(node => node.content?.[0]?.text === 'Review these readings.');
  const [run] = blocks[index].content!;
  blocks[index].content = [
    { ...run, text: 'Review', marks: [{ type: 'underline' }] },
    { ...run, text: ' these readings.' },
  ];
  blocks.splice(index + 1, 0, { type: 'paragraph', attrs: { align: 'left' }, content: [
    { type: 'text', text: 'Old reading', marks: [{ type: 'strike' }] },
  ] });
  body.content = blocks;
  const expected = '<p><span style="text-decoration:underline">Review</span> these readings.</p><p><span style="text-decoration:line-through">Old reading</span></p>';
  const source = unzipSync(input), output = unzipSync(await exportOriginalLayoutEPUB(book));
  const previous = strFromU8(source[firstChapter]!);
  const xhtml = strFromU8(output[firstChapter]!);
  expect(xhtml).toBe(previous.replace('<p>Review these readings.</p>', expected));
  for (const part of Object.keys(source)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(source[part]);
  }
});

it('adds a web link to an EPUB 2 chapter without changing the NCX or using a target attribute', async () => {
  const input = makeLegacyEPUB();
  const book = await project(input);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Review these readings.')!;
  const [run] = paragraph.content!;
  paragraph.content = [
    { ...run, text: 'Review ' },
    { ...run, text: 'these readings', marks: [{ type: 'link', attrs: { href: 'https://example.org/data?year=2025&lang=en', title: 'Lab “data”', target: '_blank' } }] },
    { ...run, text: '.' },
  ];
  const source = unzipSync(input), output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(source[firstChapter]!).replace('Review these readings.',
    'Review <a href="https://example.org/data?year=2025&amp;lang=en" title="Lab “data”">these readings</a>.'));
  for (const part of Object.keys(source)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(source[part]);
  }
});

it('keeps the draft if a link update covers only part of an original anchor', async () => {
  const source = makeEPUB({ extraMarkup: '<p><a href="https://example.org/old">Read our guide.</a></p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Read our guide.')!;
  const [run] = paragraph.content!;
  paragraph.content = [
    { ...run, text: 'Read', marks: [{ type: 'link', attrs: { href: 'https://example.org/new', title: '', target: '_blank' } }] },
    { ...run, text: ' our guide.' },
  ];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('Select the whole external link');
  expect(paragraph.content[0].marks?.[0].attrs?.href).toBe('https://example.org/new');
});

it('adds one external link across source spans and distinct font runs without rewriting their tags', async () => {
  const label = '<span class="station"><em>Station A &#38; B</em></span> and <span class="measure">water level</span>';
  const passage = '<p>Check ' + label + ' before departure.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Check ')!;
  const link = { type: 'link', attrs: { href: 'https://example.org/levels?day=1&year=2025', title: '', target: '_blank' } };
  const anchored = '<a href="https://example.org/levels?day=1&amp;year=2025" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  expect(paragraph.content?.map(node => node.text)).toEqual(['Check ', 'Station A & B', ' and ', 'water level', ' before departure.']);
  paragraph.content = paragraph.content!.map((run, index) => index >= 1 && index <= 3
    ? { ...run, marks: [...(run.marks ?? []), link] } : run);
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter]!)).toBe(strFromU8(before[firstChapter]!).replace(label, anchored));
  for (const part of Object.keys(before)) {
    if (part !== firstChapter) expect(after[part], part).toEqual(before[part]);
  }
});

it('keeps the draft when a spanning link would require splitting a styled source tag', async () => {
  const source = makeEPUB({ extraMarkup: '<p>Check <em id="station">Station A</em> and <span>water level</span>.</p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Check ')!;
  const [before, station, gap, level, after] = paragraph.content!;
  const link = { type: 'link', attrs: { href: 'https://example.org/levels', title: '', target: '_blank' } };
  paragraph.content = [
    before, { ...station, text: 'Station ' }, { ...station, text: 'A', marks: [...station.marks!, link] },
    { ...gap, marks: [link] }, { ...level, marks: [link] }, after,
  ];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('The new link would cross an XHTML tag that must stay intact');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
  expect(paragraph.content[2].marks).toContainEqual(link);
});

it('refuses to nest an external link in an unresolved source anchor', async () => {
  const source = makeEPUB({ extraMarkup: '<p><a href="unavailable.xhtml" data-origin="publisher">Project appendix.</a></p>' });
  const book = await project(source);
  const run = book.sections[0].body.content!.flatMap(node => node.content ?? [])
    .find(node => node.text === 'Project appendix.')!;
  expect(run).toBeDefined();
  run.marks = [{ type: 'link', attrs: { href: 'https://example.org/appendix', title: '', target: '_blank' } }];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('overlaps an existing source anchor');
});

it.each([['p', 'h2'], ['h2', 'h3'], ['h3', 'p']])('changes %s to %s in place without losing publisher markup', async (from, to) => {
  const passage = (tag: string) => `<${tag} id="methods" class="topic" data-editor="publisher"><em>Rain &#38; wind</em><!--keep--></${tag}>`;
  const source = makeEPUB({ extraMarkup: passage(from) });
  const book = await project(source);
  const block = book.sections[0].body.content!.find(node => node.content?.some(child => child.text === 'Rain & wind'))!;
  const { level: _level, ...shared } = block.attrs ?? {};
  block.type = to === 'p' ? 'paragraph' : 'heading';
  block.attrs = to === 'p' ? shared : { ...shared, level: Number(to[1]) };
  const initial = unzipSync(source), output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(initial[firstChapter]).replace(passage(from), passage(to)));
  for (const path of Object.keys(initial)) if (path !== firstChapter) expect(output[path], path).toEqual(initial[path]);
});

it('inserts a page break before an anchored introduction without rewriting the publisher layout', async () => {
  const heading = '<h2 id="intro">Introduction</h2>';
  const source = makeEPUB({ extraMarkup: '<p class="quote">An epigraph.</p><!--publisher-->' + heading });
  const book = await project(source);
  const blocks = [...book.sections[0].body.content!];
  const at = blocks.findIndex(node => node.content?.some(child => child.text === 'Introduction'));
  expect(at).toBeGreaterThan(0);
  blocks.splice(at, 0, { type: 'page_break' });
  book.sections[0].body.content = blocks;
  const initial = unzipSync(source), output = unzipSync(await exportOriginalLayoutEPUB(book));
  const marker = '<hr data-fountain-page-break="true" aria-hidden="true" style="display:block;border:0;height:0;margin:0;page-break-after:always;break-after:page"/>';
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(initial[firstChapter]).replace(heading, marker + heading));
  for (const path of Object.keys(initial)) if (path !== firstChapter) expect(output[path], path).toEqual(initial[path]);
});

it('keeps the page break when both surrounding paragraphs are revised', async () => {
  const source = makeEPUB({ extraMarkup: '<p>Last quote.</p><p class="opening">First sentence.</p>' });
  const book = await project(source);
  const blocks = [...book.sections[0].body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'First sentence.');
  blocks[at - 1].content![0].text = 'Closing quote.';
  blocks[at].content![0].text = 'New opening.';
  blocks.splice(at, 0, { type: 'page_break' });
  book.sections[0].body.content = blocks;
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toMatch(/Closing quote\.<\/p><hr data-fountain-page-break="true"[^>]+\/><p class="opening">New opening\./u);
});

it('refuses to guess which repeated boundary should receive a page break', async () => {
  const source = makeEPUB({ extraMarkup: '<p>Before.</p><p>After.</p>'.repeat(2) });
  const book = await project(source);
  const blocks = [...book.sections[0].body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'After.');
  blocks.splice(at, 0, { type: 'page_break' });
  book.sections[0].body.content = blocks;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be placed uniquely');
  expect(blocks[at].type).toBe('page_break');
});

it.each([
  '<hr data-fountain-page-break="true" aria-hidden="true" style="page-break-after:always"/>',
  '<hr style="display:none;page-break-before:always;"/>',
])('removes just the standalone page marker %s while keeping both paragraphs', async marker => {
  const source = makeEPUB({ extraMarkup: '<p>End quote.</p><!--keep-->' + marker + '<p class="intro">First line.</p>' });
  const book = await project(source);
  const body = book.sections[0].body;
  expect(body.content!.filter(node => node.type === 'page_break')).toHaveLength(1);
  body.content = body.content!.filter(node => node.type !== 'page_break');
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter]).replace(marker, ''));
});

it.each(['', '<p class="gap"><span></span></p>'])('removes a nested page marker without losing the quote, closing tag or authored spacing (%s)', async gap => {
  const marker = '<hr style="page-break-before:always;display:none;"/>';
  const passage = '<p class="quote"><span>Last quote.<br/>Last line.</span>\n  ' + marker + '\n</p>' + gap + '<p>Introduction.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const body = book.sections[0].body;
  expect(body.content!.filter(node => node.type === 'page_break')).toHaveLength(1);
  body.content = body.content!.filter(node => node.type !== 'page_break');
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter]).replace(marker + '\n</p>', '\n</p><p></p>'));
});

it.each(['protected', 'repeated'])('refuses an unsafe nested page marker (%s)', async kind => {
  const anchor = kind === 'protected' ? ' id="page-4"' : '';
  const passage = '<p>Last quote.<hr' + anchor + ' style="page-break-before:always;display:none;"/></p><p>Introduction.</p>';
  const source = makeEPUB({ extraMarkup: kind === 'repeated' ? passage + passage : passage });
  const book = await project(source);
  const blocks = book.sections[0].body.content!;
  const at = blocks.findIndex(node => node.type === 'page_break');
  expect(at).toBeGreaterThan(0);
  book.sections[0].body.content = blocks.filter((_, index) => index !== at);
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('page break could not be removed safely');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
});

it.each([
  '<hr data-fountain-page-break="true" data-publisher="keep"/>',
  '<hr data-fountain-page-break="true" id="page-4"/>',
  '',
])('keeps protected or implicit breaks in the source when removal is unsafe (%s)', async marker => {
  const intro = marker ? '<p>First line.</p>' : '<p style="page-break-before:always">First line.</p>';
  const source = makeEPUB({ extraMarkup: '<p>End quote.</p>' + marker + intro });
  const book = await project(source);
  const body = book.sections[0].body;
  expect(body.content!.some(node => node.type === 'page_break')).toBe(true);
  body.content = body.content!.filter(node => node.type !== 'page_break');
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('page break could not be removed safely');
  expect(book.originalEPUB!.base64).toBe(Buffer.from(source).toString('base64'));
});

it('inserts styled paragraphs between matching source passages while preserving the surrounding XHTML', async () => {
  const original = '<p class="begin">The opening line.</p>\r\n    <!-- preserve this -->\r\n    <p id="other">A second line &amp; more.</p>';
  const source = makeEPUB({ extraMarkup: original });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.some(child => child.text === 'A second line & more.'));
  blocks.splice(at, 0, { type: 'paragraph', attrs: { align: 'center' }, content: [
    { type: 'text', text: '—', marks: [{ type: 'strong' }] },
    { type: 'hard_break' }, { type: 'text', text: 'An added line.' },
  ] });
  const opening = blocks[at - 1].content![0];
  opening.text = 'The revised opening line.';
  body.content = blocks;
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const initial = unzipSync(source);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(initial[firstChapter]!)
    .replace('The opening line.', 'The revised opening line.')
    .replace('<p id="other">', '<p style="text-align:center"><strong>—</strong><br/>An added line.</p>\r\n    <p id="other">'));
  for (const entry of Object.keys(initial).filter(path => path !== firstChapter)) {
    expect(output[entry], entry).toEqual(initial[entry]);
  }
});

it('keeps a paragraph insertion in the draft if the source boundary is repeated', async () => {
  const pair = '<p>A repeated start.</p><p>A repeated end.</p>';
  const book = await project(makeEPUB({ extraMarkup: pair + pair }));
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const at = blocks.findIndex(node => node.content?.[0]?.text === 'A repeated end.');
  blocks.splice(at, 0, { type: 'paragraph', content: [{ type: 'text', text: 'The new paragraph.' }] });
  body.content = blocks;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be placed uniquely');
  expect(blocks[at].content?.[0]?.text).toBe('The new paragraph.');
});

it('realigns long sections in separate reading files without changing publisher spans or the rest of the archive', async () => {
  const rows = Array.from({ length: 140 }, (_, i) => '<p class="verse"><i>Reading ' + i + '</i> &#38; notes.</p>').join('');
  const source = makeEPUB({ extraMarkup: rows, extraMethodMarkup: rows });
  const book = await project(source);
  const before = unzipSync(source);
  for (const [index, section] of book.sections.entries()) {
    const selected = section.body.content!.filter(node => node.content?.[0]?.text?.startsWith('Reading '));
    expect(selected).toHaveLength(140);
    for (const paragraph of selected) paragraph.attrs = { ...paragraph.attrs, align: index ? 'right' : 'center' };
  }
  const after = unzipSync(await exportOriginalLayoutEPUB(book));
  for (const path of Object.keys(before)) {
    if (path === firstChapter || path === secondChapter) {
      const align = path === firstChapter ? 'center' : 'right';
      expect(strFromU8(after[path])).toBe(strFromU8(before[path]).replaceAll('<p class="verse">', '<p class="verse" style="text-align:' + align + '!important">'));
    } else expect(after[path], path).toEqual(before[path]);
  }
});

it('uses adjacent quotations to edit only the chosen separator in the original XHTML', async () => {
  const dash = '<p class="separator">—</p>';
  const quote = (name: string) => '<blockquote><p><em>' + name + '</em></p><p>Same ending.</p></blockquote>';
  const source = makeEPUB({ extraMarkup: quote('A') + dash + quote('B') + dash + quote('C') });
  const book = await project(source);
  const separators = book.sections[0].body.content!.filter(node => node.content?.[0]?.text === '—');
  expect(separators).toHaveLength(2);
  separators[1].attrs = { ...separators[1].attrs, align: 'center' };
  separators[1].content![0].text = '* * *';
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(dash + quote('C'), '<p class="separator" style="text-align:center!important">* * *</p>' + quote('C')));
});

it('declines a divider edit when the quotations on both sides are identical', async () => {
  const quote = '<blockquote><p>Same quote.</p></blockquote>';
  const book = await project(makeEPUB({ extraMarkup: [quote, quote, quote].join('<p>—</p>') }));
  const separators = book.sections[0].body.content!.filter(node => node.content?.[0]?.text === '—');
  expect(separators).toHaveLength(2);
  separators[0].attrs = { ...separators[0].attrs, align: 'center' };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be matched uniquely');
});

it('distinguishes repeated separators throughout a long chapter', async () => {
  const rows = Array.from({ length: 80 }, (_, i) => '<p>Quote ' + i + '.</p><p>—</p>').join('');
  const source = makeEPUB({ extraMarkup: rows + '<p>Closing quote.</p>' });
  const book = await project(source);
  const separators = book.sections[0].body.content!.filter(node => node.content?.[0]?.text === '—');
  expect(separators).toHaveLength(80);
  const alignment = (index: number) => index % 2 ? 'center' : 'right';
  separators.forEach((node, i) => { node.attrs = { ...node.attrs, align: alignment(i) }; });
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  let index = 0;
  const expected = rows.replaceAll('<p>—</p>', () => '<p style="text-align:' + alignment(index++) + '!important">—</p>');
  expect(strFromU8(output[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter]).replace(rows, expected));
});

it('writes alignment and spacing only to the repeated separator identified by its neighbors', async () => {
  const dash = '<p class="separator" style="text-align:center;padding-top:12pt!important">—</p>';
  const last = '<p>Third quote.<hr /></p>';
  const source = makeEPUB({ extraMarkup: `<p>First quote.</p>${dash}<p>Second quote.</p>${dash}${last}` });
  const book = await project(source);
  const blocks = book.sections[0].body.content!;
  const separator = blocks.findLast(node => node.content?.[0]?.text === '—')!;
  expect(separator.attrs?.layout).toMatchObject({ innerSpacing: 'before' });
  separator.attrs = { ...separator.attrs, align: 'right', layout: { ...separator.attrs!.layout as object, spacingBefore: 7.5, spacingAfter: 7.5, lineHeightRule: 'normal' } };
  const input = unzipSync(source), output = unzipSync(await exportOriginalLayoutEPUB(book));
  const editedDash = dash.replace('12pt!important"',
    '12pt!important;padding-top:7.5pt!important;margin-bottom:7.5pt!important;margin-block-end:7.5pt!important;line-height:normal!important;text-align:right!important"');
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!).replace(dash + last, editedDash + last));
  for (const path of Object.keys(input)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(input[path]);
  }
});

it('changes and clears paragraph direction while preserving the surrounding XHTML', async () => {
  const source = makeEPUB({ extraMarkup: '<p class="verse">River</p><h2 dir="ltr">Bank</h2>' });
  const book = await project(source);
  const find = (draft: typeof book, text: string) => draft.sections[0].body.content!.find(node => node.content?.[0]?.text === text)!;
  const verse = find(book, 'River'), heading = find(book, 'Bank');
  verse.attrs = { ...verse.attrs, dir: 'rtl', align: 'start', layout: { unit: 'pt', indentStart: 21, indentEnd: 3 } };
  heading.attrs = { ...heading.attrs, dir: 'auto' };
  const bytes = await exportOriginalLayoutEPUB(book);
  const files = unzipSync(bytes);
  const html = strFromU8(files[firstChapter]!);
  expect(html).toContain('<p class="verse" dir="rtl" style="margin-left:3pt!important;margin-right:21pt!important');
  expect(html).toContain('<h2 dir="auto">Bank</h2>');
  for (const [path, data] of Object.entries(unzipSync(source))) if (path !== firstChapter) expect(files[path]).toEqual(data);
  const reopened = await project(bytes);
  const updated = find(reopened, 'River');
  expect(updated.attrs?.dir).toBe('rtl');
  delete updated.attrs!.dir;
  const result = await exportOriginalLayoutEPUB(reopened);
  expect(strFromU8(unzipSync(result)[firstChapter]!)).toMatch(/<p class="verse" +style="margin-left:21pt!important;margin-right:3pt!important/);
  expect(find(await project(result), 'River').attrs?.dir).toBeUndefined();
});

it('keeps an explicitly left-aligned passage left when its direction changes', async () => {
  const book = await project(makeEPUB({ extraMarkup: '<p style="text-align:left">Fixed edge</p>' }));
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Fixed edge')!;
  expect(paragraph.attrs).toMatchObject({ align: 'left', alignExplicit: true });
  paragraph.attrs = { ...paragraph.attrs, dir: 'rtl' };
  const reopened = await project(await exportOriginalLayoutEPUB(book));
  expect(reopened.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Fixed edge')?.attrs)
    .toMatchObject({ align: 'left', alignExplicit: true, dir: 'rtl' });
});

it('refuses automatic paragraph direction in EPUB 2', async () => {
  const book = await project(makeLegacyEPUB());
  const paragraph = book.sections[1].body.content!.find(node => node.type === 'paragraph')!;
  paragraph.attrs = { ...paragraph.attrs, dir: 'auto' };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('fixed direction for EPUB 2');
});

it('maps paired indents to physical edges only when direction is fixed', async () => {
  const source = makeEPUB({ extraMarkup: '<p>Inherited</p><p dir="ltr">Local</p><p dir="auto">Automatic</p><p>Single</p>' });
  const book = await project(source);
  book.sections[0].direction = 'rtl';
  for (const label of ['Inherited', 'Local', 'Automatic', 'Single']) {
    const node = book.sections[0].body.content!.find(block => block.content?.[0]?.text === label)!;
    node.attrs = { ...node.attrs, layout: { unit: 'pt', indentStart: 18, ...(label === 'Single' ? {} : { indentEnd: 6 }) } };
  }
  const xhtml = strFromU8(unzipSync(await exportOriginalLayoutEPUB(book))[firstChapter]!);
  const tag = (label: string) => xhtml.match(new RegExp('<p [^>]+>' + label))![0];
  expect(tag('Inherited')).toContain('margin-left:6pt!important;margin-right:18pt!important');
  expect(tag('Local')).toContain('margin-left:18pt!important;margin-right:6pt!important');
  for (const label of ['Automatic', 'Single']) {
    expect(tag(label)).toContain('margin-inline-start:18pt!important');
    expect(tag(label)).not.toMatch(/margin-(left|right):/);
  }
  expect(tag('Single')).not.toContain('margin-inline-end');
});

it('lets an author release a publisher keep rule and keep a different passage intact', async () => {
  const source = makeEPUB({ extraMarkup: '<h2 style="page-break-after:avoid">Evening song</h2><p>Verse one.</p>' });
  const book = await project(source);
  const find = (draft: typeof book, text: string) => draft.sections[0].body.content!.find(node => node.content?.[0]?.text === text)!;
  const title = find(book, 'Evening song');
  expect(title.attrs?.layout).toMatchObject({ keepWithNext: true });
  title.attrs = { ...title.attrs, layout: { unit: 'pt', keepWithNext: false } };
  const verse = find(book, 'Verse one.');
  verse.attrs = { ...verse.attrs, layout: { unit: 'pt', keepLinesTogether: true } };
  const bytes = await exportOriginalLayoutEPUB(book);
  const html = strFromU8(unzipSync(bytes)[firstChapter]!);
  expect(html).toContain('page-break-after:auto!important;break-after:auto!important');
  expect(html).toContain('page-break-inside:avoid!important;break-inside:avoid!important');
  const reopened = await project(bytes);
  expect(find(reopened, 'Evening song').attrs?.layout).toMatchObject({ keepWithNext: false });
  expect(find(reopened, 'Verse one.').attrs?.layout).toMatchObject({ keepLinesTogether: true });
});

it('keeps the original padding on an older project saved with numeric spacing only', async () => {
  const input = makeEPUB({ extraMarkup: '<p style="padding-top:6pt;padding-bottom:12pt">Old verse.</p>' });
  const book = await project(input);
  const verse = book.sections[0].body.content!.find(block => block.content?.[0]?.text === 'Old verse.')!;
  verse.attrs = { ...verse.attrs, layout: { unit: 'pt', spacingBefore: 6, spacingAfter: 12 } };
  expect(await exportOriginalLayoutEPUB(book)).toEqual(input);
  verse.attrs = { ...verse.attrs, layout: { unit: 'pt', spacingBefore: 9, spacingAfter: 12 } };
  const output = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(output)[firstChapter]!)).toContain('padding-bottom:12pt;padding-top:9pt!important');
  const updated = await project(output);
  expect(updated.sections[0].body.content!.find(block => block.content?.[0]?.text === 'Old verse.')?.attrs?.layout)
    .toMatchObject({ spacingBefore: 9, spacingAfter: 12, innerSpacing: 'both' });
});

it.each(['padding-bottom:12pt', 'padding:0 2pt 12pt', 'padding-block:0 12pt'])(
  'edits mixed margin and padding from linked CSS without changing other verses (%s)', async padding => {
  const files = unzipSync(makeEPUB({ extraMarkup: '<p class="verse">Morning tide.</p><p class="verse">Evening tide.</p>' }));
  files['OEBPS/book.opf'] = strToU8(strFromU8(files['OEBPS/book.opf']!).replace('</manifest>',
    '<item id="verse" href="verse.css" media-type="text/css"/></manifest>'));
  files['OEBPS/verse.css'] = strToU8('p.verse{margin-block-start:9pt!important;' + padding + '}');
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
    '<link rel="stylesheet" href="../verse.css"/></head>'));
  const book = await project(zipSync(files, { level: 0 }));
  const verse = book.sections[0].body.content!.find(block => block.content?.[0]?.text === 'Morning tide.')!;
  expect(verse.attrs?.layout).toMatchObject({ spacingBefore: 9, spacingAfter: 12 });
  expect(verse.attrs?.layout).toMatchObject({ innerSpacing: 'after' });
  verse.attrs = { ...verse.attrs, layout: { ...verse.attrs!.layout as object, spacingBefore: 0, spacingAfter: 6 } };
  const updated = await exportOriginalLayoutEPUB(book);
  const output = unzipSync(updated);
  expect(output['OEBPS/verse.css']).toEqual(files['OEBPS/verse.css']);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(files[firstChapter]!).replace(
    '<p class="verse">Morning', '<p class="verse" style="margin-top:0pt!important;margin-block-start:0pt!important;padding-bottom:6pt!important">Morning'));
  const reopened = await project(updated);
  expect(reopened.sections[0].body.content!.find(block => block.content?.[0]?.text === 'Morning tide.')?.attrs?.layout)
    .toMatchObject({ spacingBefore: 0, spacingAfter: 6 });
});

it('replaces spacing on a Studio paragraph inserted into a publisher EPUB', async () => {
  const book = await project(makeEPUB({ extraMarkup: '<p>First quote.</p><p>Second quote.</p>' }));
  const blocks = [...book.sections[0].body.content!];
  blocks.splice(blocks.findIndex(block => block.content?.[0]?.text === 'Second quote.'), 0, {
    type: 'paragraph', attrs: { align: 'center', layout: { unit: 'pt', spacingBefore: 12, spacingAfter: 9 } },
    content: [{ type: 'text', text: '—' }],
  });
  book.sections[0].body.content = blocks;
  const reopened = await project(await exportOriginalLayoutEPUB(book));
  const separator = reopened.sections[0].body.content!.find(block => block.content?.[0]?.text === '—')!;
  separator.attrs = { ...separator.attrs, layout: { unit: 'pt', spacingBefore: 6, spacingAfter: 0 } };
  const updated = await exportOriginalLayoutEPUB(reopened);
  const html = strFromU8(unzipSync(updated)[firstChapter]!);
  expect(html).toContain('margin-top:6pt!important;margin-block-start:6pt!important');
  expect(html).toContain('margin-bottom:0pt!important;margin-block-end:0pt!important');
  expect(html).not.toContain('padding-top:6pt');
});

it('replaces shared Studio margins when spacing and reading direction change together', async () => {
  const source = makeEPUB({ extraMarkup: '<p class="fjm0" style="line-height:1.15;margin-left:12pt;margin-right:18pt;margin-inline-start:18pt;margin-inline-end:12pt">Observation</p>' });
  const files = unzipSync(source);
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!)
    .replace('<html ', '<html dir="rtl" data-fountain-reader-margins="true" ')
    .replace('</head>', '<style>.fjm0{margin-top:6pt;margin-bottom:9pt}</style></head>'));
  const book = await project(zipSync(files, { level: 0 }));
  const row = book.sections[0].body.content!.find(block => block.content?.[0]?.text === 'Observation')!;
  expect(row.attrs?.layout).toMatchObject({ spacingBefore: 6, spacingAfter: 9, indentStart: 18, indentEnd: 12 });
  row.attrs = { ...row.attrs, layout: { ...row.attrs!.layout as object, spacingBefore: 3, spacingAfter: 0 } };
  book.sections[0].direction = 'ltr';
  const exported = await exportOriginalLayoutEPUB(book);
  const xhtml = strFromU8(unzipSync(exported)[firstChapter]!);
  expect(xhtml).toContain('margin-left:18pt;margin-right:12pt');
  expect(xhtml).toContain('margin-top:3pt!important;margin-block-start:3pt!important');
  expect(xhtml).toContain('margin-bottom:0pt!important;margin-block-end:0pt!important');
  expect(xhtml).not.toContain('padding-top:3pt');
  const reopened = await project(exported);
  expect(reopened.sections[0].body.content!.find(block => block.content?.[0]?.text === 'Observation')?.attrs?.layout)
    .toMatchObject({ spacingBefore: 3, spacingAfter: 0, indentStart: 18, indentEnd: 12 });
});

it('refreshes inherited fallback margins after reopening and changing only the chapter direction', async () => {
  const source = makeEPUB({ extraMarkup: '<p style="color:teal">Inherited</p><div dir="ltr"><p>Fixed</p></div>' });
  const book = await project(source);
  for (const label of ['Inherited', 'Fixed']) {
    const node = book.sections[0].body.content!.find(block => block.content?.[0]?.text === label)!;
    node.attrs = { ...node.attrs, layout: { unit: 'pt', indentStart: 18, indentEnd: 6 } };
  }
  let bytes = await exportOriginalLayoutEPUB(book);
  for (const direction of ['rtl', 'auto', 'ltr'] as const) {
    const reopened = await project(bytes);
    reopened.sections[0].direction = direction;
    bytes = await exportOriginalLayoutEPUB(reopened);
    const xhtml = strFromU8(unzipSync(bytes)[firstChapter]!);
    const physical = direction === 'auto' ? '' : direction === 'rtl'
      ? 'margin-left:6pt!important;margin-right:18pt!important;'
      : 'margin-left:18pt!important;margin-right:6pt!important;';
    expect(xhtml).toContain('color:teal;' + physical + 'margin-inline-start:18pt!important;margin-inline-end:6pt!important');
    expect(xhtml).toContain('<div dir="ltr"><p style="margin-left:18pt!important;margin-right:6pt!important;');
  }
});

it('round-trips physical left alignment and its replacement on a right-to-left heading', async () => {
  const heading = 'تقرير المياه';
  const original = `<h2 dir="rtl">${heading}</h2>`;
  const source = makeEPUB({ extraMarkup: original });
  const book = await project(source);
  const find = (draft: typeof book) => draft.sections[0].body.content!.find(node => node.content?.[0]?.text === heading)!;
  const paragraph = find(book);
  paragraph.attrs = { ...paragraph.attrs, align: 'left', alignExplicit: true };
  const left = await exportOriginalLayoutEPUB(book);
  const leftTag = '<h2 dir="rtl" style="text-align:left!important" data-fountain-align-explicit="true">';
  expect(strFromU8(unzipSync(left)[firstChapter]!)).toBe(strFromU8(unzipSync(source)[firstChapter]!)
    .replace(original, leftTag + heading + '</h2>'));

  const revised = await project(left);
  const updated = find(revised);
  updated.attrs = { ...updated.attrs, align: 'center' };
  delete updated.attrs.alignExplicit;
  const centered = strFromU8(unzipSync(await exportOriginalLayoutEPUB(revised))[firstChapter]!);
  expect(centered).toContain('<h2 dir="rtl" style="text-align:left!important;text-align:center!important" >' + heading + '</h2>');
});

it('refuses spacing edits when repeated separators have the same neighboring paragraphs', async () => {
  const quote = '<p>Before the separator.</p><p>—</p><p>After the separator.</p>';
  const book = await project(makeEPUB({ extraMarkup: quote + quote }));
  const separator = book.sections[0].body.content!.find(node => node.content?.[0]?.text === '—')!;
  separator.attrs = { ...separator.attrs, layout: { unit: 'pt', spacingBefore: 7.5 } };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('spacing edit could not be matched uniquely');
  expect(separator.attrs.layout).toEqual({ unit: 'pt', spacingBefore: 7.5 });
});

it('removes an identified blank line and adds a separator while preserving adjacent markup', async () => {
  const before = '<p class="keep">The opening.</p>';
  const blankToKeep = '<p class="keep-spacing" style="text-align:left"></p>';
  const blankToRemove = '<p class="extra-spacing" style="text-align:center"><span></span></p>';
  const lineOne = '<p class="quote">Some jokes are just jokes.</p>';
  const lineTwo = '<p class="quote">History is written by the victors.</p>';
  const original = before + blankToKeep + '<!-- keep me -->' + blankToRemove + lineOne + lineTwo;
  const source = makeEPUB({ extraMarkup: original });
  const book = await project(source);
  const body = book.sections[0].body;
  const blocks = [...body.content!];
  const first = blocks.findIndex(node => node.content?.[0]?.text === 'Some jokes are just jokes.');
  blocks.splice(first - 1, 1);
  blocks.splice(first, 0, { type: 'paragraph', attrs: { align: 'center' }, content: [{ type: 'text', text: '—' }] });
  body.content = blocks;

  const input = unzipSync(source), output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!)
    .replace(original, before + blankToKeep + '<!-- keep me -->' + lineOne + '<p style="text-align:center">—</p>' + lineTwo));
  for (const path of Object.keys(input)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(input[path]);
  }
});

it('keeps the draft when a blank source paragraph carries a bookmark or hidden markup', async () => {
  const first = 'Before the blank.';
  for (const blank of ['<p id="bookmark"></p>', '<p><!-- editor note --></p>']) {
    const book = await project(makeEPUB({ extraMarkup: '<p>' + first + '</p>' + blank + '<p>After the blank.</p>' }));
    const body = book.sections[0].body;
    const blocks = [...body.content!];
    blocks.splice(blocks.findIndex(node => node.content?.[0]?.text === first) + 1, 1);
    body.content = blocks;
    await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be removed uniquely');
  }
});

it('deletes consecutive prose paragraphs and corrects a separate passage in the original XHTML', async () => {
  const first = '<p class="obsolete"><em>Early &#38; incomplete reading.</em></p>';
  const second = '<p><strong>Discard the <a href="https://example.org/">duplicate measurement</a>.</strong></p>';
  const bytes = makeEPUB({ extraMarkup: '<p>Check the reading.</p>' + first + '<!-- keep this note -->' + second
    + '<p class="result">The final reading follows.</p><p>Keep the existing archive.</p>' });
  const book = await project(bytes), body = book.sections[0].body;
  const lines = [...body.content!];
  const start = lines.findIndex(node => node.content?.[0]?.text === line);
  lines[start].content![0].text = edited;
  lines.splice(start + 1, 2);
  body.content = lines;
  const input = unzipSync(bytes), output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(Object.keys(output).sort()).toEqual(Object.keys(input).sort());
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!)
    .replace(first, '').replace(second, '').replace(line, edited));
  for (const path of Object.keys(input)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(input[path]);
  }
});

it('removes a full paragraph inside a quote while keeping its wrapper and alignment', async () => {
  const removed = '<p class="redundant">Skip the duplicate quotation.</p>';
  const quote = '<blockquote class="voice"><p>One reading.</p>' + removed + '<p style="text-align:center">Closing quotation.</p></blockquote>';
  const bytes = makeEPUB({ extraMarkup: quote });
  const book = await project(bytes);
  const target = book.sections[0].body.content!.find(node => node.type === 'blockquote')!;
  target.content = target.content!.filter((_, index) => index !== 1);
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(unzipSync(bytes)[firstChapter]!).replace(removed, ''));
});

it.each([
  '<p id="sample">Excess reading.</p>',
  '<p><a href="method.xhtml#procedure">Excess reading.</a></p>',
  '<p>Excess reading.<!-- hidden annotation --></p>',
])('keeps the draft when deleting a paragraph with protected XHTML %s', async markup => {
  const book = await project(makeEPUB({ extraMarkup: '<p>Retained opening.</p>' + markup + '<p>Retained closing.</p>' }));
  const body = book.sections[0].body, lines = [...body.content!];
  lines.splice(lines.findIndex(node => node.content?.[0]?.text === 'Retained opening.') + 1, 1);
  body.content = lines;
  const draft = JSON.stringify(book.sections);
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be removed safely');
  expect(JSON.stringify(book.sections)).toBe(draft);
});

it('refuses ambiguous deletions among indistinguishable prose paragraphs', async () => {
  const before = '<p>Retained opening.</p>', after = '<p>Retained closing.</p>';
  const repeated = '<p>Excess reading.</p>';
  for (const markup of [before + repeated + repeated + after, (before + repeated + after).repeat(2)]) {
    const book = await project(makeEPUB({ extraMarkup: markup }));
    const body = book.sections[0].body, lines = [...body.content!];
    lines.splice(lines.findIndex(node => node.content?.[0]?.text === 'Excess reading.'), 1);
    body.content = lines;
    await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/indistinguishable|could not be removed safely/);
  }
});

it('prevents a reordered creator from inheriting a different credit in the original layout', async () => {
  const book = await project(makeEPUB({ layout: '<dc:creator id="a">Ada</dc:creator><dc:creator>Kai</dc:creator>' +
    '<meta refines="#a" property="role" scheme="marc:relators">aut</meta>' }));
  book.author = 'Kai';
  book.additionalAuthors = 'Ada';
  const result = await exportOriginalLayoutEPUB(book);
  const opf = strFromU8(unzipSync(result)[packagePath]);
  expect(opf).toContain('<dc:creator>Kai</dc:creator><dc:creator id="a">Ada</dc:creator>');
  expect(opf).toContain('<meta refines="#a" property="role" scheme="marc:relators">aut</meta>');
  expect((await project(result)).author).toBe('Kai');
});

it('adds and removes coauthors without changing the reading files or retained metadata', async () => {
  const source = makeEPUB({ layout: '<dc:creator id="a">Ada</dc:creator><dc:creator id="k">Kai</dc:creator>' +
    '<meta refines="#k" property="file-as">Lee, Kai</meta><dc:contributor>Jo</dc:contributor>' });
  const book = await project(source);
  book.additionalAuthors = 'Lee & Co\nKai';
  const added = await exportOriginalLayoutEPUB(book);
  const reopened = await project(added);
  expect(reopened.additionalAuthors).toBe('Lee & Co\nKai');
  expect(strFromU8(unzipSync(added)[packagePath])).toContain('refines="#k"');
  reopened.additionalAuthors = 'Lee & Co';
  const files = unzipSync(await exportOriginalLayoutEPUB(reopened));
  const opf = strFromU8(files[packagePath]);
  expect(opf).not.toContain('refines="#k"');
  expect(opf).not.toContain('Kai');
  expect(opf).toContain('<dc:creator id="a">Ada</dc:creator>');
  expect(opf).toContain('<dc:contributor>Jo</dc:contributor>');
  for (const [path, bytes] of Object.entries(unzipSync(source))) if (path !== packagePath) expect(files[path]).toEqual(bytes);
});

it('keeps legacy inline creator attributes with their owners', async () => {
  const { mimetype, ...files } = unzipSync(makeLegacyEPUB());
  const credit = '<dc:creator xmlns:o="http://www.idpf.org/2007/opf" o:role="aut">Ada</dc:creator>';
  files[packagePath] = strToU8(strFromU8(files[packagePath]).replace('</metadata>', credit + '</metadata>'));
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  book.author = 'Kai';
  book.additionalAuthors = 'Ada';
  expect(strFromU8(unzipSync(await exportOriginalLayoutEPUB(book))[packagePath])).toContain('>Kai</dc:creator>' + credit);
});

it('refuses ambiguous list edits when removal could orphan a linked credit', async () => {
  const book = await project(makeEPUB({ layout: '<dc:creator id="a">Ada</dc:creator><dc:creator>Kai</dc:creator>' +
    '<meta refines="#a" property="alternate-script" xml:lang="ja">エイダ</meta>' }));
  book.author = 'Kai';
  book.additionalAuthors = '';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/custom or ambiguous/);
  book.additionalAuthors = 'Kai';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/unique name/);
  book.additionalAuthors = 'Jo';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/separately/);
});

it('edits only the intended package fields and preserves creator refinements and other entries', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const original = strFromU8(files[packagePath]!).replaceAll('dc:', 'bib:').replace('xmlns:dc', 'xmlns:bib')
    .replace('</metadata>', '<bib:creator id="author-primary">  Original author </bib:creator>'
      + '<bib:creator>Coauthor</bib:creator><meta refines="#author-primary" property="role">aut</meta></metadata>');
  files[packagePath] = strToU8(original);
  const source = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
  const book = await project(source);
  book.title = 'Field guide <2026>';
  book.author = 'Smith & Mensah';
  book.description = 'New <reader> edition';
  book.language = 'en-GB';
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const initial = unzipSync(source);
  expect(Object.keys(output).sort()).toEqual(Object.keys(initial).sort());
  for (const path of Object.keys(initial)) {
    if (path !== packagePath) expect(output[path], path).toEqual(initial[path]);
  }
  expect(strFromU8(output[packagePath]!)).toBe(original
    .replace('Creek discharge field report', 'Field guide &lt;2026&gt;')
    .replace('  Original author ', '  Smith &amp; Mensah ')
    .replace('<bib:language>en</bib:language>', '<bib:language>en-GB</bib:language>')
    .replace('</metadata>', '<dc:description xmlns:dc="http://purl.org/dc/elements/1.1/">New &lt;reader&gt; edition</dc:description></metadata>'));
});

it('removes plain optional package metadata and refuses to erase embedded source markup', async () => {
  const source = makeEPUB({ layout: '<dc:description>Old description</dc:description><dc:creator>Some<!-- editor note -->body</dc:creator>' });
  const book = await project(source);
  book.description = '';
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  const initial = unzipSync(source);
  expect(strFromU8(output[packagePath]!)).toBe(strFromU8(initial[packagePath]!).replace('<dc:description>Old description</dc:description>', ''));
  book.author = 'Another author';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('metadata contains markup');
  expect(book.author).toBe('Another author');
});

const replacementCover = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

it('refuses ambiguous or external illustration insertions without changing the manuscript', async () => {
  const source = makeEPUB({ extraMarkup: '<p>North</p><p>South</p>'.repeat(2) });
  const book = await project(source);
  const blocks = [...book.sections[0].body.content!];
  const figure = schema.node('image_super', { src: replacementCover, alt: 'Survey plate' }).toJSON();
  blocks.splice(blocks.findIndex(node => node.content?.[0].text === 'South'), 0, figure);
  book.sections[0].body = { ...book.sections[0].body, content: blocks };
  const snapshot = JSON.stringify(book);
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/illustration could not be placed uniquely/);
  expect(JSON.stringify(book)).toBe(snapshot);
  figure.attrs = { ...figure.attrs, src: 'https://example.org/gauge.png' };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/local illustration/);
});

it('packages an added illustration between source paragraphs without rewriting existing artwork or other chapters', async () => {
  const passage = '<p class="before">The gauge.</p><p id="after">Field notes.</p>';
  const original = makeEPUB({ extraMarkup: passage });
  const book = await project(original);
  const blocks = [...book.sections[0].body.content!];
  const figure = schema.node('image_super', {
    src: replacementCover, alt: 'Gauge & ruler', width: '45%', align: 'right',
  }, [
    schema.text('Reading < 20 cm', [schema.mark('strong')]),
    schema.node('hard_break'),
    schema.text('Creek & river', [schema.mark('em'), schema.mark('underline')]),
    schema.text(' estimate', [schema.mark('strike')]),
    schema.text(' H'), schema.text('2', [schema.mark('subscript')]), schema.text('O, m'),
    schema.text('3', [schema.mark('superscript')]),
    schema.text(' Site', [schema.mark('link', { href: 'https://example.org/creek?day=1&year=2025' })]),
  ]).toJSON();
  blocks.splice(blocks.findIndex(node => node.content?.[0].text === 'Field notes.'), 0, figure);
  book.sections[0].body = { ...book.sections[0].body, content: blocks };
  const bytes = await exportOriginalLayoutEPUB(book);
  const before = unzipSync(original), after = unzipSync(bytes);
  const added = Object.keys(after).filter(path => !(path in before));
  expect(added).toHaveLength(1);
  expect(Buffer.from(after[added[0]]).toString('base64')).toBe(replacementCover.split(',')[1]);
  expect(strFromU8(after[packagePath])).toContain(added[0].slice('OEBPS/'.length));
  const chapter = strFromU8(after[firstChapter]);
  const inserted = chapter.match(/<figure[^>]*><img [^>]*alt="Gauge &amp; ruler"[^>]*\/>[\s\S]*?<\/figure>/u)?.[0];
  expect(inserted).toContain('<strong>Reading &lt; 20 cm</strong><br/>');
  expect(inserted).toContain('Creek &amp; river');
  expect(inserted).toContain('href="https://example.org/creek?day=1&amp;year=2025"');
  expect(chapter.replace(inserted!, '')).toEqual(strFromU8(before[firstChapter]));
  for (const path of Object.keys(before)) {
    if (path !== firstChapter && path !== packagePath) expect(after[path]).toEqual(before[path]);
  }
  const reopened = await project(bytes);
  expect(reopened.sections[0].body.content).toEqual(blocks);
  const saved = reopened.sections[0].body.content!.find(node => node.attrs?.alt === 'Gauge & ruler')!;
  saved.content![0].text = 'Reading < 30 cm';
  const revised = await exportOriginalLayoutEPUB(reopened);
  expect(strFromU8(unzipSync(revised)[firstChapter])).toEqual(chapter.replace('20 cm', '30 cm'));
  expect((await project(revised)).sections[0].body).toEqual(reopened.sections[0].body);
});

it('keeps EPUB 2 illustrations compatible and checks cover and image formats independently', async () => {
  const book = await project(makeLegacyEPUB());
  const figure = book.sections[0].body.content!.flatMap(node => node.content ?? []).find(node => node.type === 'inline_image')!;
  const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  figure.attrs = { ...figure.attrs, src: 'data:image/webp;base64,' + readFileSync('tests/fixtures/whiteboard-readiness.webp').toString('base64') };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('older EPUB');
  figure.attrs = { ...figure.attrs, src: replacementCover.replace('image/png', 'image/gif') };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('image replacement');
  figure.attrs = { ...figure.attrs, src: gif };
  book.coverImage = gif;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('Invalid embedded book cover');
  delete book.coverImage;
  const reopened = await project(await exportOriginalLayoutEPUB(book));
  expect(reopened.sections[0].body.content!.flatMap(node => node.content ?? []).find(node => node.type === 'inline_image')?.attrs?.src).toBe(gif);
});

for (const modern of [true, false]) {
  it('adds, replaces and clears an EPUB ' + (modern ? 3 : 2) + ' library cover while retaining the illustration', async () => {
    const source = makeLegacyEPUB({ modern });
    const before = unzipSync(source);
    const book = await project(source);
    book.coverImage = 'data:image/png;base64,' + Buffer.from(before[imagePath]).toString('base64');
    const added = await exportOriginalLayoutEPUB(book);
    const next = await project(added);
    expect(next.coverImage).toBe(book.coverImage);
    const png = replacementCover;
    next.coverImage = png;
    next.author = 'New edition';
    const replaced = await exportOriginalLayoutEPUB(next);
    const files = unzipSync(replaced);
    const opf = strFromU8(files[packagePath]);
    expect(opf.match(modern ? /cover-image/g : /name="cover"/g)).toHaveLength(1);
    for (const name of Object.keys(before)) if (name !== packagePath) expect(files[name], name).toEqual(before[name]);
    const last = await project(replaced);
    expect(last.coverImage).toBe(png);
    expect(last.author).toBe(next.author);
    delete last.coverImage;
    const cleared = await exportOriginalLayoutEPUB(last);
    expect((await project(cleared)).coverImage).toBeUndefined();
    expect(unzipSync(cleared)[imagePath]).toEqual(before[imagePath]);
  });
}

function sharedCover(legacy: string) {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  files[packagePath] = strToU8(strFromU8(files[packagePath])
    .replace('</metadata>', `<meta name="cover" content='${legacy}'/></metadata>`)
    .replace('id="chart"', `id="chart" properties = 'cover-image'`)
    .replace('</manifest>', '<item id="studio-cover-1" href="studio-cover-2.png" media-type="image/png"/></manifest>'));
  files['OEBPS/studio-cover-2.png'] = files[imagePath];
  return zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
}

it('updates both declarations of a shared cover without changing the original figure or reusing a filename', async () => {
  const source = sharedCover('chart');
  const book = await project(source);
  expect(book.coverImage).toBeTruthy();
  book.coverImage = replacementCover;
  const files = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(files[packagePath])).toContain("content='studio-cover-3'");
  expect(strFromU8(files[packagePath])).toContain('href="studio-cover-3.png"');
  expect(files[imagePath]).toEqual(unzipSync(source)[imagePath]);
  expect(files[firstChapter]).toEqual(unzipSync(source)[firstChapter]);
});

it('stops before changing conflicting EPUB cover declarations', async () => {
  const book = await project(sharedCover('studio-cover-1'));
  delete book.coverImage;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('cover declaration');
});

it('keeps inferred title-page artwork distinct from a new library cover', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]).replace('<body>', `<body>
    <p style="text-align:center">Creek discharge</p>
    <p style="text-align:center"><img src="../Images/discharge%20chart.png" alt="Title art" width="320" height="480"/></p>
    <hr style="display:none;page-break-before:always;"/>`));
  const source = zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
  const book = await project(source);
  expect(book.sections[0].titlePage).toBe(true);
  expect(book.coverImage).toBeDefined();
  const kindle = await prepareOriginalLayoutEPUB(book, 'kindle-layout');
  const single = await project(kindle.bytes);
  expect(single.coverImage).toBe(book.coverImage);
  expect(single.sections[0].titlePage).toBe(true);
  expect(single.sections[0].body.content).toEqual(book.sections[0].body.content!.slice(0, -1));
  expect(single.sections.slice(1).map(s => s.body)).toEqual(book.sections.slice(1).map(s => s.body));
  const printed = structuredClone(book);
  printed.sections[0].title = 'Tide';
  printed.sections[0].body.content![0].content!.find(node => node.type === 'text')!.text = 'Tide';
  const retitled = await project(await exportOriginalLayoutEPUB(printed));
  expect(retitled.title).toBe(book.title);
  expect(retitled.sections[0].titlePage).toBe(true);
  expect(retitled.sections[0].body).toEqual(printed.sections[0].body);
  expect(retitled.sections.slice(1).map(s => s.body)).toEqual(book.sections.slice(1).map(s => s.body));
  const protectedImage = strFromU8(files[firstChapter]).replace('<img ', '<img id="cover-target" ');
  const linked = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files, [firstChapter]: strToU8(protectedImage) }));
  await expect(prepareOriginalLayoutEPUB(linked, 'kindle-layout')).rejects.toThrow(/cover|title page/);
  const renamed = structuredClone(book);
  renamed.title = 'Creek discharge revised';
  expect(unzipSync(await exportOriginalLayoutEPUB(renamed))[firstChapter]).toEqual(files[firstChapter]);
  renamed.title = 'A new survey';
  const revised = await exportOriginalLayoutEPUB(renamed);
  const reopened = await project(revised);
  expect(reopened.title).toBe(renamed.title);
  expect(reopened.coverImage).toBe(book.coverImage);
  expect(reopened.sections[0].body).toEqual(book.sections[0].body);
  expect(reopened.sections[0].titlePage).toBe(true);
  reopened.title = 'Another edition';
  const next = unzipSync(await exportOriginalLayoutEPUB(reopened));
  expect(next[firstChapter]).toEqual(unzipSync(revised)[firstChapter]);
  expect(next[secondChapter]).toEqual(files[secondChapter]);
  const artwork = structuredClone(book);
  const picture = artwork.sections[0].body.content!.at(-1)!;
  const image = picture.type === 'image_super' ? picture : picture.content!.find(node => node.type === 'inline_image')!;
  image.attrs = { ...image.attrs, src: replacementCover };
  const illustrated = await project(await exportOriginalLayoutEPUB(artwork));
  expect(illustrated.coverImage).toBe(book.coverImage);
  expect(illustrated.sections[0].body).toEqual(artwork.sections[0].body);
  artwork.coverImage = replacementCover;
  const replaced = await prepareOriginalLayoutEPUB(artwork, 'kindle-layout');
  const replacedBook = await project(replaced.bytes);
  expect(replacedBook.coverImage).toBe(replacementCover);
  expect(replacedBook.sections[0].body).toEqual(single.sections[0].body);
  const oldCover = book.coverImage!;
  delete book.coverImage;
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('illustrated title page');
  book.coverImage = replacementCover;
  await expect(prepareOriginalLayoutEPUB(book, 'kindle-layout')).rejects.toThrow('title page');
  const skipped = await prepareOriginalLayoutEPUB(book, 'kindle-layout', oldCover);
  expect((await project(skipped.bytes)).sections[0].body).toEqual(single.sections[0].body);
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(unzipSync(bytes)[firstChapter]).toEqual(files[firstChapter]);
  expect((await project(bytes)).coverImage).toBe(replacementCover);
});

it('replaces just one occurrence of a shared image and preserves neighbouring markup', async () => {
  const markup = '<p>Inline <img class="icon" src="../Images/discharge%20chart.png" alt="Icon" width="32"/>.</p>';
  const source = makeEPUB({ extraMarkup: markup });
  const book = await project(source);
  const image = book.sections[0].body.content!.at(-1)!.content!.find(node => node.type === 'inline_image')!;
  image.attrs = { ...image.attrs, src: replacementCover, alt: 'Green & "blue"' };
  const files = unzipSync(await exportOriginalLayoutEPUB(book));
  const before = unzipSync(source);
  expect(files[imagePath]).toEqual(before[imagePath]);
  expect(files[secondChapter]).toEqual(before[secondChapter]);
  expect(strFromU8(files[firstChapter])).toBe(strFromU8(before[firstChapter]).replace(markup,
    '<p>Inline <img class="icon" src="../studio-image-1.png" alt="Green &amp; &quot;blue&quot;" width="32"/>.</p>'));
  expect(Buffer.from(files['OEBPS/studio-image-1.png']).toString('base64')).toBe(replacementCover.split(',')[1]);
  expect(strFromU8(files[packagePath])).toContain('href="studio-image-1.png" media-type="image/png"');
});

it('adds missing alternative text to a figure without repackaging its asset', async () => {
  const { mimetype, ...parts } = unzipSync(makeEPUB());
  const before = strFromU8(parts[firstChapter]).replace(/ alt="Five bars[^"]*"/u, '');
  parts[firstChapter] = strToU8(before);
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...parts }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, alt: 'Creek levels' };
  const files = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(files[packagePath]).toEqual(parts[packagePath]);
  expect(strFromU8(files[firstChapter])).toBe(before.replace('height="120"/>', 'height="120" alt="Creek levels"/>'));
});

it('does not replace just the fallback of a responsive picture', async () => {
  const source = makeEPUB({ extraMarkup: '<p>Inline <img src="../Images/discharge%20chart.png" srcset="alternate.png 2x" alt="Icon"/>.</p>' });
  const book = await project(source);
  const image = book.sections[0].body.content!.at(-1)!.content!.find(node => node.type === 'inline_image')!;
  image.attrs = { ...image.attrs, src: replacementCover };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/responsive/i);
});

it('shares one replacement between a figure and an inline use while retaining the old package cover', async () => {
  const { mimetype, ...entries } = unzipSync(makeEPUB({
    extraMethodMarkup: '<p>Later <img src="../Images/discharge%20chart.png" alt="Icon"/>.</p>',
  }));
  entries[packagePath] = strToU8(strFromU8(entries[packagePath]).replace('id="chart"', 'id="chart" properties="cover-image"'));
  const source = zipSync({ mimetype: [mimetype, { level: 0 }], ...entries });
  const book = await project(source);
  const figure = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  const inline = book.sections[1].body.content!.at(-1)!.content!.find(node => node.type === 'inline_image')!;
  for (const node of [figure, inline]) node.attrs = { ...node.attrs, src: replacementCover };
  const bytes = await exportOriginalLayoutEPUB(book);
  const files = unzipSync(bytes);
  expect(Object.keys(files).filter(path => path.includes('studio-image-'))).toEqual(['OEBPS/studio-image-1.png']);
  for (const file of [firstChapter, secondChapter]) {
    expect(strFromU8(files[file])).toBe(strFromU8(entries[file]).replace('../Images/discharge%20chart.png', '../studio-image-1.png'));
  }
  expect(files[packagePath].length).toBeGreaterThan(entries[packagePath].length);
  expect((await project(bytes)).coverImage).toBe(book.coverImage);
});

it('corrects one plain caption and adds a title while retaining the source caption identity and entities', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const before = strFromU8(files[firstChapter]).replace('<figcaption>Creek discharge across five readings.',
    '<figcaption id="plot-label" class="small">Creek &#38; river across five readings.');
  files[firstChapter] = strToU8(before);
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, caption: 'Creek & river across six readings.', title: 'Flow < 10 "units"' };
  const result = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(result[firstChapter])).toBe(before
    .replace('height="120"/>', 'height="120" title="Flow &lt; 10 &quot;units&quot;"/>')
    .replace('river across five', 'river across six'));
  for (const path of Object.keys(files)) if (path !== firstChapter) expect(result[path], path).toEqual(files[path]);
});

it('adds a first figure caption with two missing image attributes and then clears the caption and title', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const before = strFromU8(files[firstChapter]).replace(/ alt="Five bars[^"]*"/u, '').replace(/<figcaption>.*?<\/figcaption>/u, '');
  files[firstChapter] = strToU8(before);
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, alt: 'Creek', title: 'Water level', caption: 'A < B & C' };
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toBe(before.replace('height="120"/>',
    'height="120" alt="Creek" title="Water level"/>').replace('</figure>', '<figcaption>A &lt; B &amp; C</figcaption></figure>'));
  const next = await project(bytes);
  const figure = next.sections[0].body.content!.find(node => node.type === 'image_super')!;
  figure.attrs = { ...figure.attrs, caption: '', title: '' };
  const cleared = unzipSync(await exportOriginalLayoutEPUB(next));
  expect(strFromU8(cleared[firstChapter])).toContain('<figcaption></figcaption>');
  expect(strFromU8(cleared[firstChapter])).not.toContain('Water level');
});

it('does not overwrite structured caption content with a plain image attribute', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]).replace('Creek discharge across', '<em>Creek</em> discharge across'));
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, caption: 'Revised' };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/formatted caption/i);
});

it('formats a previously plain caption while retaining its id and unchanged XML entities', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const raw = strFromU8(files[firstChapter]).replace('<figcaption>Creek discharge across five readings.',
    '<figcaption id="plot-label">Creek &#38; river across five readings.');
  files[firstChapter] = strToU8(raw);
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, caption: '' };
  image.content = [schema.text('Creek & river across '), schema.text('six', [schema.mark('strong')]),
    schema.text(' readings.')].map(node => node.toJSON());
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toContain('<figcaption id="plot-label">Creek &#38; river across <strong>six</strong> readings.</figcaption>');
  expect((await project(bytes)).sections[0].body).toEqual(book.sections[0].body);
});

it('links an imported caption to a source without accepting unsafe destinations', async () => {
  const book = await project(makeEPUB());
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, caption: '' };
  const link = { type: 'link', attrs: { href: 'https://example.org/data?a=1&b=2', title: 'Study "A"', target: '_blank' } };
  image.content = [{ type: 'text', text: 'Creek discharge', marks: [link] }, { type: 'text', text: ' across five readings.' }];
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toContain('<figcaption><a href="https://example.org/data?a=1&amp;b=2" title="Study &quot;A&quot;" target="_blank" rel="noopener noreferrer">Creek discharge</a>');
  expect((await project(bytes)).sections[0].body).toEqual(book.sections[0].body);
  link.attrs.href = 'javascript:alert(1)';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow();
});

it('adds a multiline caption to a figure without treating the author’s text as XHTML', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]).replace(/<figcaption>.*?<\/figcaption>/u, ''));
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.content = [schema.text('A & B'), schema.node('hard_break'),
    schema.text('<flow>', [schema.mark('em')])].map(node => node.toJSON());
  const bytes = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toContain('<figcaption>A &amp; B<br/><em>&lt;flow&gt;</em></figcaption>');
  expect((await project(bytes)).sections[0].body).toEqual(book.sections[0].body);
});

it('keeps a resized right-aligned figure, direct caption edit and unrelated XHTML styles', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const raw = strFromU8(files[firstChapter]).replace('<figure>', '<figure id="flow" style="padding:0;width:320px" data-align="left">')
    .replace('<img ', '<img style="height:120px;border:0" ');
  files[firstChapter] = strToU8(raw);
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, width: '45%', height: 'auto', align: 'right', caption: '' };
  image.content = [{ type: 'text', text: 'Wet & dry readings' }];
  const bytes = await exportOriginalLayoutEPUB(book);
  const after = unzipSync(bytes);
  const chapter = strFromU8(after[firstChapter]);
  expect(chapter).toContain('id="flow" style="padding:0;');
  expect(chapter).toContain('data-align="right"');
  expect(chapter).toContain('border:0');
  expect(chapter).toContain('<figcaption>Wet &amp; dry readings</figcaption>');
  expect(after[imagePath]).toEqual(files[imagePath]);
  expect(after[packagePath]).toEqual(files[packagePath]);
  const reopened = await project(bytes);
  expect(reopened.sections[0].body).toEqual(book.sections[0].body);
});

it('resizes inline artwork independently of its paragraph and adds the title in the same edit', async () => {
  const markup = '<p dir="rtl">Read <img src="../Images/discharge%20chart.png" alt="Icon" width="24" height="9"/> here.</p>';
  const source = makeEPUB({ extraMarkup: markup });
  const book = await project(source);
  const image = book.sections[0].body.content!.at(-1)!.content!.find(node => node.type === 'inline_image')!;
  image.attrs = { ...image.attrs, width: '4em', height: '1.5em', title: 'Gauge' };
  const files = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(files[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace('height="9"/>', 'height="9" title="Gauge" style="width:4em;height:1.5em"/>'));
});

it('declines unexpected image layout values before inserting CSS into the source', async () => {
  const book = await project(makeEPUB());
  const image = book.sections[0].body.content!.find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, width: '50%;color:red' };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/image size/i);
});

it('corrects a footnote independently of matching prose and keeps its publisher backlink', async () => {
  const sentence = 'The sensor was calibrated on Monday.';
  const source = makeEPUB({ extraMarkup: '<p>' + sentence + '</p>' + nativeNotes.replace('</a> The sensor', '</a>The sensor') });
  const book = await project(source);
  const note = book.sections[0].body.content!.find(node => node.type === 'footnote_definition')!;
  note.content![0].content!.find(node => node.type === 'text')!.text = sentence.replace('Monday', 'Tuesday');
  const files = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(files[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace('Monday.</p></aside>', 'Tuesday.</p></aside>'));
});

it('keeps repeated prose separate from a cross-chapter footnote with two return links', async () => {
  const text = 'The reference gauge was checked before recording.';
  const source = makeEPUB({ ...crossChapterNotes, extraMethodMarkup: '<p>' + text + '</p>' + crossChapterNotes.extraMethodMarkup });
  const book = await project(source);
  const blocks = book.sections[1].body.content!;
  const note = blocks.find(node => node.type === 'footnote_definition')!;
  const paragraph = blocks.find(node => node.content?.[0].text === text)!;
  paragraph.content![0].text = 'See the calibration log.';
  note.content!.find(node => node.content?.some(child => child.text === text))!.content!
    .find(child => child.text === text)!.text = 'Checked twice before recording.';
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(after[firstChapter]).toEqual(before[firstChapter]);
  expect(strFromU8(after[secondChapter])).toBe(strFromU8(before[secondChapter])
    .replace(text, 'See the calibration log.').replace(text, 'Checked twice before recording.'));
});

it('declines a correction when two footnotes match equally well', async () => {
  const note = (number: number) => `<p>See <a role="doc-noteref" href="#note-${number}">${number}</a></p>
    <aside role="doc-footnote" id="note-${number}"><p>See appendix.</p></aside>`;
  const book = await project(makeEPUB({ extraMarkup: note(1) + note(2) }));
  const notes = book.sections[0].body.content!.filter(node => node.type === 'footnote_definition');
  expect(notes).toHaveLength(2);
  notes[1].content![0].content!.find(node => node.type === 'text')!.text = 'See appendix B.';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be matched uniquely');
});

for (const replacement of ['Lily', 'Rosemary', 'R', 'R&D']) {
  it('changes only the second identical bold run to ' + replacement, async () => {
    const passage = '<p>🌿 <b>Rose</b> &#38; <!--keep--><b>Rose</b>.</p>';
    const source = makeEPUB({ extraMarkup: passage });
    const book = await project(source);
    const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('🌿'))!;
    paragraph.content!.filter(node => node.text === 'Rose')[1].text = replacement;
    const after = unzipSync(await exportOriginalLayoutEPUB(book));
    expect(strFromU8(after[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
      .replace('<!--keep--><b>Rose', '<!--keep--><b>' + replacement.replace('&', '&amp;')));
  });
}

it('adds emphasis to only the chosen occurrence of a repeated run', async () => {
  const source = makeEPUB({ extraMarkup: '<p><b>Echo</b> and <b>Echo</b>.</p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Echo')!;
  const target = paragraph.content![2];
  target.marks = [...target.marks!, { type: 'em' }];
  const after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter])).toContain('<p><b>Echo</b> and <b><em>Echo</em></b>.</p>');
});

it('keeps identical repeated runs ambiguous when their full paragraphs also tie', async () => {
  const markup = '<p>Before</p><p><b>Echo</b> and <b>Echo</b>.</p><p>After</p>';
  const book = await project(makeEPUB({ extraMarkup: markup.repeat(2) }));
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text === 'Echo')!;
  paragraph.content![2].text = 'New';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow('could not be matched uniquely');
});

it('edits nested NCX labels independently of chapter titles and preserves destinations and play order', async () => {
  const source = makeLegacyEPUB();
  const book = await project(source);
  const [first, second] = book.contents!.entries;
  book.contents = { ...book.contents!, entries: [
    { ...first, children: [{ ...first.children[0], label: 'Current & tide' }] }, second,
  ] };
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[legacyContentsPath])).toBe(legacyNCXSource.replace('Readings &amp; trend', 'Current &amp; tide'));
  const before = unzipSync(source);
  for (const name of Object.keys(before)) if (name !== legacyContentsPath) expect(output[name]).toEqual(before[name]);
});

it('refuses retargeting disguised as a contents label change', async () => {
  const book = await project(makeLegacyEPUB());
  const [first, second] = book.contents!.entries;
  book.contents = { ...book.contents!, entries: [{ ...first, target: second.target, label: 'New title' }, second] };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/navigation labels/);
});

it.each([false, true])('updates matching EPUB 3 and NCX indexes with an optional NCX heading (%s)', async hasHeading => {
  const ncx = hasHeading ? legacyNCXSource.replace('<navMap>', '<navMap><navLabel><text>Contents</text></navLabel>') : legacyNCXSource;
  const source = makeLegacyEPUB({ modern: true, contents: pairedContents, ncx });
  const book = await project(source);
  const [first, second] = book.contents!.entries;
  book.contents = { title: 'Guide', entries: [
    { ...first, children: [{ ...first.children[0], label: 'Tide & time' }] }, { ...second, label: 'Method' },
  ] };
  const before = unzipSync(source), after = unzipSync(await exportOriginalLayoutEPUB(book));
  for (const path of Object.keys(before)) {
    if (path !== 'OEBPS/nav.xhtml' && path !== legacyContentsPath) expect(after[path]).toEqual(before[path]);
    else expect(strFromU8(after[path])).toBe(strFromU8(before[path])
      .replace('>Contents</h1>', '>Guide</h1>').replace('>Contents</text>', '>Guide</text>')
      .replace('Readings &amp; trend', 'Tide &amp; time').replace('Field procedure', 'Method'));
  }
});

it.each(['#observations', '#missing', '#%zz'])('refuses matching labels with conflicting NCX fragments (%s)', async fragment => {
  const source = makeLegacyEPUB({ modern: true, contents: pairedContents, ncx: legacyNCXSource.replace('#readings', fragment) });
  const book = await project(source);
  const [first, second] = book.contents!.entries;
  book.contents = { ...book.contents!, entries: [{ ...first, children: [{ ...first.children[0], label: 'New label' }] }, second] };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/navigation labels/);
});

it('does not guess which secondary NCX labels correspond to EPUB 3 links', async () => {
  const book = await project(makeLegacyEPUB({ modern: true }));
  book.contents = { ...book.contents!, title: 'New heading' };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/navigation labels/);
});

it('renames the original chapter and linked contents label while preserving a custom label and its destination', async () => {
  const source = makeEPUB();
  const book = await project(source);
  book.sections[0].title = 'Water & weather';
  book.sections[1].title = 'Measurement notes';
  expect(bookContents(book)?.entries.map(entry => entry.label)).toEqual(['Water & weather', 'Sampling method']);
  const before = unzipSync(source);
  const bytes = await exportOriginalLayoutEPUB(book);
  const after = unzipSync(bytes);
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(before[firstChapter])
    .replace('<title>Observations</title>', '<title>Water &amp; weather</title>'));
  expect(strFromU8(after[secondChapter])).toBe(strFromU8(before[secondChapter])
    .replace('<title>Method</title>', '<title>Measurement notes</title>'));
  expect(strFromU8(after['OEBPS/nav.xhtml'])).toBe(strFromU8(before['OEBPS/nav.xhtml'])
    .replace('>Observations</a>', '>Water &amp; weather</a>'));
  const reopened = await project(bytes);
  expect(reopened.sections.map(section => section.title)).toEqual(['Water & weather', 'Measurement notes']);
  expect(reopened.contents?.entries.map(entry => entry.target)).toEqual(book.contents?.entries.map(entry => entry.target));
});

it.each([
  [' <span class="chapter"><i> Observations </i></span> ', 'Water & weather', 'Observations', 'Water &amp; weather'],
  ['<b>Observ</b><span>ations</span>', 'Observers', 'ations', 'ers'],
  ['<span>Observ</span>ations', 'Locations', 'Observ', 'Loc'],
])('keeps original navigation styling when renaming %s', async (label, title, before, after) => {
  const contents = '<nav epub:type="toc"><ol><li><a href="Text/observations.xhtml">' + label +
    '</a></li><li><a href="Text/observations.xhtml"><i>Observations</i> appendix</a></li></ol></nav>';
  const source = makeEPUB({ contents });
  const book = await project(source);
  book.sections[0].title = title;
  const bytes = await exportOriginalLayoutEPUB(book);
  const nav = 'OEBPS/nav.xhtml';
  expect(strFromU8(unzipSync(bytes)[nav])).toBe(strFromU8(unzipSync(source)[nav]).replace(label, label.replace(before, after)));
  expect((await project(bytes)).contents?.entries.map(entry => entry.label)).toEqual([title, 'Observations appendix']);
});

it('renames both sides of a styled contents label around a unique publisher separator', async () => {
  const label = '<b>Chapter 1</b>  &#8212;\n  <i>Foreword</i>';
  const source = makeLegacyEPUB({
    modern: true, contents: pairedContents.replace('<em>Readings &amp; trend</em>', label),
    ncx: legacyNCXSource.replace('Readings &amp; trend', 'Chapter 1 \u2014 Foreword'),
  });
  const book = await project(source);
  const [first, second] = book.contents!.entries;
  const next = 'Part II \u2014 Water & weather';
  book.contents = { ...book.contents!, entries: [
    { ...first, children: [{ ...first.children[0], label: next }] }, second,
  ] };
  const bytes = await exportOriginalLayoutEPUB(book);
  const files = unzipSync(bytes);
  const nav = 'OEBPS/nav.xhtml';
  expect(strFromU8(files[nav])).toBe(strFromU8(unzipSync(source)[nav])
    .replace(label, '<b>Part II</b>  &#8212;\n  <i>Water &amp; weather</i>'));
  expect(strFromU8(files[legacyContentsPath])).toContain('Part II \u2014 Water &amp; weather');
  expect((await project(bytes)).contents!.entries[0].children[0].label).toBe(next);
});

it.each(['Part II', 'Part II \u2014 Water \u2014 Weather'])('refuses an ambiguous styled label boundary in %s', async label => {
  const contents = pairedContents.replace('<em>Readings &amp; trend</em>', '<b>Chapter 1</b> \u2014 <i>Foreword</i>');
  const book = await project(makeEPUB({ contents }));
  const [first, second] = book.contents!.entries;
  book.contents = { ...book.contents!, entries: [{ ...first, children: [{ ...first.children[0], label }] }, second] };
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/formatted contents label/);
});

it('requires a fresh export if a rename would redistribute text across distinct styles', async () => {
  const contents = '<nav epub:type="toc"><ol><li><a href="Text/observations.xhtml"><b>Observ</b><i>ations</i></a></li></ol></nav>';
  const book = await project(makeEPUB({ contents }));
  book.sections[0].title = 'Weather';
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/formatted contents label/);
});

it('keeps a renamed opening heading, its XHTML title and a linked nested contents label together', async () => {
  const { mimetype, ...files } = unzipSync(makeEPUB({ contents: '<nav epub:type="toc"><ol><li><span>Part one</span><ol><li><a href="Text/observations.xhtml#first">Observations</a></li></ol></li></ol></nav>' }));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]).replace('<h1>Creek discharge observations', '<h1 id="first">Observations'));
  const book = await project(zipSync({ mimetype: [mimetype, { level: 0 }], ...files }));
  expect(book.sections[0].titleFromHeading).toBe(true);
  book.sections[0].title = 'Fieldwork';
  book.sections[0].body.content![0].content!.find(node => node.type === 'text')!.text = 'Fieldwork';
  const after = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(after[firstChapter])).toContain('<h1 id="first">Fieldwork</h1>');
  expect(strFromU8(after['OEBPS/nav.xhtml'])).toContain('href="Text/observations.xhtml#first">Fieldwork</a>');
});

it('keeps identically named subsections and other navigation outside the chapter rename', async () => {
  const contents = '<nav epub:type="toc"><ol><li><a href="Text/observations.xhtml">Observations</a>' +
    '<ol><li><a href="Text/observations.xhtml#later">Observations</a></li></ol></li></ol></nav>' +
    '<nav epub:type="landmarks"><ol><li><a href="Text/observations.xhtml">Observations</a></li></ol></nav>';
  const source = makeEPUB({ contents, extraMarkup: '<h2 id="later">Other observations</h2>' });
  const book = await project(source);
  book.sections[0].title = 'Revised';
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output['OEBPS/nav.xhtml'])).toBe(strFromU8(unzipSync(source)['OEBPS/nav.xhtml'])
    .replace('>Observations</a>', '>Revised</a>'));
});

it('renames a linked NCX chapter while keeping its child label and play order', async () => {
  const ncx = legacyNCXSource.replace('Field observations', 'Observations');
  const book = await project(makeLegacyEPUB({ ncx }));
  book.sections[0].title = 'Stage <2>';
  const output = unzipSync(await exportOriginalLayoutEPUB(book));
  expect(strFromU8(output[legacyContentsPath])).toBe(ncx.replace('Observations', 'Stage &lt;2&gt;'));
});

async function reopenOldProject(book: Awaited<ReturnType<typeof project>>) {
  const previous = { ...book, sections: book.sections.map(({ importedTitle: _, ...section }) => section) };
  return importManuscript(new File([JSON.stringify(previous)], 'saved.fbook'), new AbortController().signal);
}

it('recovers old project chapter labels by bookmark after reordering without replacing edited prose', async () => {
  const book = await project(makeEPUB({ extraMarkup: '<p>Old text.</p>' }));
  book.sections[0].title = 'Current title';
  book.sections[0].body.content!.at(-1)!.content![0].text = 'Author’s correction.';
  book.sections[1].title = 'Another title';
  book.sections.reverse();
  const recovered = await reopenOldProject(book);
  expect(recovered.sections.map(section => section.importedTitle)).toEqual(['Method', 'Observations']);
  expect(recovered.sections).toEqual(book.sections);
  expect(recovered.originalEPUB).toEqual(book.originalEPUB);
  expect(bookContents(recovered)?.entries.map(entry => entry.label)).toEqual(['Sampling method', 'Current title']);
});

it('exports a previously renamed chapter and an existing correction from an older project', async () => {
  const book = await project(makeEPUB({ extraMarkup: '<p>Old text.</p>' }));
  book.sections[0].title = 'Current title';
  book.sections[0].body.content!.at(-1)!.content![0].text = 'Author’s correction.';
  const recovered = await reopenOldProject(book);
  const reopened = await project(await exportOriginalLayoutEPUB(recovered));
  expect(reopened.contents?.entries[0].label).toBe('Current title');
  expect(reopened.sections[0].body).toEqual(book.sections[0].body);
});

it('keeps older project edits accessible even when the retained EPUB is truncated', async () => {
  const book = await project(makeEPUB());
  book.originalEPUB!.base64 = book.originalEPUB!.base64.slice(0, 128);
  book.sections[0].title = 'Still readable';
  const recovered = await reopenOldProject(book);
  expect(recovered.sections[0].title).toBe('Still readable');
  expect(recovered.sections[0].importedTitle).toBeUndefined();
  expect(recovered.originalEPUB).toEqual(book.originalEPUB);
});

it.each([
  ['&#8203;', '\u200b', ''],
  ['&#160;', '\u00a0', ' '],
  ['&#xAD;', '\u00ad', ''],
])('keeps untouched XML between hidden character corrections for %s', async (entity, character, replacement) => {
  const passage = '<p><span class="lead">A' + entity + 'B &#x26; C' + entity +
    'D</span><!--keep--> <span class="tail">E' + entity + 'F</span>.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('A' + character))!;
  const original = paragraph.content!.map(run => run.text).join('');
  expect(original).toBe('A' + character + 'B & C' + character + 'D E' + character + 'F.');
  paragraph.content = [{ type: 'text', text: original.replaceAll(character, replacement) }];
  const output = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(output)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(passage, passage.replaceAll(entity, replacement)));
});

it.each(['<em>&#8203;</em>', '<strong>i&#8203;d</strong>', '<span lang="en">&#8203;</span>'])(
  'keeps surrounding links and language markup after cleaning %s', async fragment => {
    const passage = '<p>Badge <strong>A</strong>' + fragment +
      '<a href="https://example.org/field">B</a> 👩&#x200d;💻 می&#x200c;روم.</p>';
    const source = makeEPUB({ extraMarkup: passage });
    const book = await project(source);
    const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('Badge'))!;
    const run = paragraph.content!.find(node => node.text?.includes('\u200b'))!;
    run.text = run.text!.replace('\u200b', '');
    const output = await exportOriginalLayoutEPUB(book);
    expect(strFromU8(unzipSync(output)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
      .replace(passage, passage.replace('&#8203;', '')));
  });

it('preserves XHTML between separate wording changes in one imported paragraph', async () => {
  const passage = '<p><span class="lead">The cold wind &#38;   sea at dawn.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('The cold'))!;
  paragraph.content = [{ type: 'text', text: 'The warm wind & sea at dusk.' }];
  const output = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(output)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(passage, passage.replace('cold', 'warm').replace('dawn', 'dusk')));
  const reopened = await project(output);
  expect(reopened.sections[0].body).toEqual(book.sections[0].body);
});

it('preserves separate publisher spans when removing a space and replacing an NBSP together', async () => {
  const passage = '<p><span class="lead">Rain&#8203;fall</span><!--source--><span lang="en"> at&#160;noon</span>.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('Rain'))!;
  paragraph.content = [{ type: 'text', text: 'Rainfall at noon.' }];
  const output = await exportOriginalLayoutEPUB(book);
  expect(strFromU8(unzipSync(output)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(passage, passage.replace('&#8203;', '').replace('&#160;', ' ')));
});

it('refuses ambiguous conversion and deletion of neighboring NBSPs across publisher styles', async () => {
  const source = makeEPUB({ extraMarkup: '<p><span class="lead">A&#160;</span><span class="tail">&#160;B</span></p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('A\u00a0'))!;
  paragraph.content = [{ type: 'text', text: 'A B' }];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/matched uniquely/);
});

it('refuses to guess between repeated controls on opposite sides of a style boundary', async () => {
  const source = makeEPUB({ extraMarkup: '<p><span class="lead">A&#8203;</span><span class="tail">&#8203;B&#8203;C</span></p>' });
  const book = await project(source);
  const paragraph = book.sections[0].body.content!.find(node => node.content?.[0]?.text?.startsWith('A\u200b'))!;
  paragraph.content = [{ type: 'text', text: 'A\u200bBC' }];
  await expect(exportOriginalLayoutEPUB(book)).rejects.toThrow(/matched uniquely/);
});
