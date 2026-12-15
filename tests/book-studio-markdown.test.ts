import { readFileSync } from 'node:fs';
import { incompleteArtwork } from '../examples/react-app/src/book-studio/book-images';
import { exportMarkdownBook } from '../examples/react-app/src/book-studio/markdown-publication';
import { readStudioArchive } from '../examples/react-app/src/book-studio/read-version-archive';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { checkLinksAndImages, publication, previewHTML, type PreviewEquation } from '../examples/react-app/src/book-studio/publication';
import { expect, it } from 'vitest';
import { inspectFootnotes } from 'fountainjs-editor/pages';
import { chapterDestinations, missingChapterLinks } from '../examples/react-app/src/book-studio/chapter-links';
import { manuscriptInputs, planLocalImages } from '../examples/react-app/src/book-studio/markdown-images';
import { imagePath, makeEPUB } from './fixtures/epub-fixture';
import { importManuscript } from '../examples/react-app/src/book-studio/import-manuscript';
import { schema, readBook, usesBodyHeading } from '../examples/react-app/src/book-studio/project';

it('checks the outer JPEG end marker even when all image rows are present', () => {
  const jpeg = readFileSync('tests/fixtures/whiteboard-readiness.jpg');
  const check = (bytes: Buffer) => incompleteArtwork('data:image/jpeg;base64,' + bytes.toString('base64'));
  expect(check(jpeg)).toBe(false);
  const scan = jpeg.subarray(0, jpeg.lastIndexOf(Buffer.from([0xff, 0xd9])));
  expect(check(scan)).toBe(true);
  expect(check(Buffer.concat([scan, Buffer.from([0xff, 0, 0xd9])]))).toBe(true);
});

async function open(text: string, filename = 'Voyage.md') {
  const book = await importManuscript(new File([text], filename), new AbortController().signal);
  return readBook(JSON.parse(JSON.stringify(book)));
}

it('creates chapters from parsed level-one headings while keeping formatted titles and references', async () => {
  const book = await open('Opening prose.\n\n# **First** watch\n\n## Crew\n\n[Visit][port]\n\n~~~\n# Example\n~~~\n\n> # Quoted\n\nLandfall\n========\n\n[port]: https://example.org/', 'Voyage.markdown');
  expect(book.sections.map(section => section.title)).toEqual(['Voyage', 'First watch', 'Landfall']);
  expect(book.sections.map(usesBodyHeading)).toEqual([false, true, true]);
  expect(book.sections[0].omitTitle).toBe(true);
  const first = schema.nodeFromJSON(book.sections[1].body);
  expect(first.child(0).child(0).marks[0].type.name).toBe('strong');
  expect(first.child(1).attrs.level).toBe(2);
  expect(first.child(2).child(0).marks[0].attrs.href).toBe('https://example.org/');
  expect(first.child(3).textContent).toContain('# Example');
  expect(first.child(4).type.name).toBe('blockquote');
});

it('keeps Markdown chapters sharing a footnote together and moves each definition with its references', async () => {
  const book = await open('# East\n\nMorning[^a]\n\n# West\n\nEvening[^a]\n\n# North\n\nNoon[^b]\n\n[^a]: Shared\n\n[^b]: Separate');
  expect(book.sections.map(section => section.title)).toEqual(['East', 'North']);
  expect(book.importReports?.[0].notes).toContainEqual(expect.stringContaining('shared footnote'));
  const reports = book.sections.map(part => inspectFootnotes(schema.nodeFromJSON(part.body)));
  expect(reports.map(report => report.issues)).toEqual([[], []]);
  expect(reports.map(report => report.references.length)).toEqual([2, 1]);
  expect(reports.map(report => report.definitions.length)).toEqual([1, 1]);
});

it('locates preview-only equation limits separately from syntax failures and skips generated bookmarks', async () => {
  const book = await open('# Field notes\n\n## Rate $\\unknown{x}$\n\n' + Array(128).fill('$x$').join(' '));
  const chapter = book.sections[0];
  chapter.listHeadings = true;
  const issues: PreviewEquation[] = [];
  const html = previewHTML(book, issues);
  expect(html).toContain('epub-bookmark-');
  expect(issues).toEqual([
    expect.objectContaining({ section: chapter.id, path: [1, 1], ordinal: 1, limited: false }),
    expect.objectContaining({ section: chapter.id, path: [2, 254], ordinal: 129, limited: true }),
  ]);
});

it('keeps unheaded Markdown and literal plain text in one section', async () => {
  const book = await open('## A smaller heading\n\nBody');
  expect(book.sections).toHaveLength(1);
  expect(usesBodyHeading(book.sections[0])).toBe(false);
  const plain = await open('# First\n# Second', 'Voyage.txt');
  expect(plain.sections).toHaveLength(1);
  expect(schema.nodeFromJSON(plain.sections[0].body).child(0).textContent).toBe('# First');
});

it('keeps a leading footnote definition with its chapter without creating a blank introduction', async () => {
  const book = await open('[^a]: First note\n\n# East\n\nMorning[^a]\n\n# West\n\nNight');
  expect(book.sections.map(section => section.title)).toEqual(['East', 'West']);
  const report = inspectFootnotes(schema.nodeFromJSON(book.sections[0].body));
  expect(report.issues).toEqual([]);
  expect(report.definitions).toHaveLength(1);
});

it('binds only unique Markdown chapter links and leaves ambiguous or invalid targets for review', async () => {
  const book = await open('# Start\n\n[Next](#east-bay) [Ambiguous](#west) [Bad](#%zz)\n\n## West\n\n# East Bay\n\n# West');
  const chapter = book.sections[1];
  const id = chapterDestinations(book, false).get(chapter.id);
  expect(id).toBeTruthy();
  chapter.title = 'New name';
  book.sections.reverse();
  expect(chapterDestinations(book, true).get(chapter.id)).toBe(id);
  expect([...missingChapterLinks(book).values()]).toEqual([new Set(['#west', '#%zz'])]);
});

it('carries a renamed Markdown subheading through a project save and Word export', async () => {
  const book = await open('# Start\n\n[Details](#caf%C3%A9-notes)\n\n# Finish\n\n## **Café** notes\n\nEnd.');
  book.author = 'A. Writer';
  const heading = book.sections[1].body.content![1];
  expect(heading.content![0].type).toBe('html_anchor');
  expect(heading.content![1].marks![0].type).toBe('strong');
  heading.content![2].text = ' readings';
  const reopened = readBook(JSON.parse(JSON.stringify(book)));
  expect(missingChapterLinks(reopened).size).toBe(0);
  const { blob, warnings } = await publication(reopened, 'docx');
  expect(warnings).toEqual([]);
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']);
  const link = [...xml.matchAll(/<w:hyperlink\b([^>]*)>(.*?)<\/w:hyperlink>/gs)]
    .find(([, , body]) => body.includes('>Details</w:t>'));
  const id = link?.[1].match(/w:anchor="([^"]+)"/)?.[1];
  expect(id).toBeTruthy();
  expect(xml).toContain('w:name="' + id + '"');
});

it('links sections in a manuscript without chapters and leaves unreferenced headings untouched', async () => {
  const book = await open('[Read](#notes)\n\n## Notes\n\n## More');
  expect(missingChapterLinks(book).size).toBe(0);
  const blocks = book.sections[0].body.content!;
  expect(blocks[1].content![0].type).toBe('html_anchor');
  expect(blocks[2].content).toEqual([{ type: 'text', text: 'More' }]);
});

it('embeds a selected local Markdown image in block and inline positions without touching remote links', async () => {
  const png = Uint8Array.from(unzipSync(makeEPUB())[imagePath]);
  const map = new File([png], 'My map.png');
  const file = new File(['![Atlas](./art/My%20map.png)\n\nSee ![Inset](art/My%20map.png)\n\n![Online](https://example.org/My%20map.png)'], 'Maps.md');
  const [input] = manuscriptInputs([map, file]);
  const book = await importManuscript(input.file, new AbortController().signal, input.illustrations);
  const blocks = book.sections[0].body.content!;
  const src = 'data:image/png;base64,' + Buffer.from(png).toString('base64');
  expect(blocks[0].attrs).toMatchObject({ src, alt: 'Atlas' });
  expect(blocks[1].content![1].attrs).toMatchObject({ src, alt: 'Inset' });
  expect(blocks[2].attrs?.src).toBe('https://example.org/My%20map.png');
  expect(book.importReports).toBeUndefined();
});

it('keeps a repairable Markdown path when the PNG ends before its final chunk', async () => {
  const bytes = Uint8Array.from(unzipSync(makeEPUB())[imagePath]);
  const broken = new File([bytes.slice(0, -1)], 'map.png');
  const book = await importManuscript(new File(['![Map](map.png)'], 'Maps.md'), new AbortController().signal, [broken]);
  expect(book.sections[0].body.content![0].attrs?.src).toBe('map.png');
  expect(book.importReports?.[0].notes).toContainEqual(expect.stringContaining('Incomplete PNG'));
});

it('avoids guessing ambiguous local images, rejects disguised files and isolates separate selections', async () => {
  const png = new File([Uint8Array.from(unzipSync(makeEPUB())[imagePath])], 'map.png');
  const bad = new File(['<svg/>'], 'bad.jpg', { type: 'image/jpeg' });
  const file = new File(['![A](a/map.png)\n\n![B](b/map.png)\n\n![C](bad.jpg)\n\n![D](none.png)'], 'Maps.md');
  const book = await importManuscript(file, new AbortController().signal, [png, bad]);
  expect(book.sections[0].body.content!.map(node => node.attrs?.src)).toEqual(['a/map.png', 'b/map.png', 'bad.jpg', 'none.png']);
  expect(book.importReports?.[0].notes).toEqual([
    expect.stringContaining('Multiple images'), expect.stringContaining('recognized PNG'), expect.stringContaining('Missing local'),
  ]);
  expect(manuscriptInputs([file])[0].illustrations).toBeUndefined();
  expect(manuscriptInputs([file, new File([''], 'Other.md'), png])).toHaveLength(3);
});

it('never reads unmatched or duplicate image files and limits the cost of repeated artwork', async () => {
  const book = new File(['![A](map.png)\n\n' + '![B](large.png)\n\n'.repeat(5)], 'Maps.md');
  const large = new File([new Uint8Array(4 * 1024 * 1024)], 'large.png');
  const map = new File(['unused'], 'map.png');
  const extra = new File(['extra'], 'other.png');
  for (const image of [large, map, extra]) image.arrayBuffer = async () => { throw Error('Unexpected read'); };
  const result = await importManuscript(book, new AbortController().signal, [large, map, map, extra]);
  expect(result.importReports?.[0].notes).toEqual([
    expect.stringContaining('Multiple images'), expect.stringContaining('16 MiB'), expect.stringContaining('Unused illustration'),
  ]);
});

it('keeps the original draft intact while reviewing a partial image repair', async () => {
  const book = await open('# First\n\n![Map](map.png)\n\n# Second\n\n![Chart](chart.png)');
  const second = book.sections[1].body.content![1];
  second.attrs = { ...second.attrs, srcset: 'large.png 2x' };
  const before = JSON.stringify(book);
  const png = Uint8Array.from(unzipSync(makeEPUB())[imagePath]);
  const choices = ['map.png', 'chart.png'].map(name => new File([png], name));
  const plan = await planLocalImages(book, choices, new AbortController().signal);
  expect(JSON.stringify(book)).toBe(before);
  expect(plan.changes).toHaveLength(1);
  expect(plan.changes[0].before).toBe(book.sections[0]);
  expect(plan.changes[0].after.body.content![1].attrs?.src).toMatch(/^data:image\/png/);
  expect(plan.notes).toEqual([expect.stringContaining('responsive image settings')]);
});


it('writes current Markdown headings and restores both chapter and subheading links on reopening', async () => {
  const book = await open('# Start\n\n[Go](#end) [Details](#crew)\n\n# End\n\n## Crew\n\nAboard.');
  book.sections[1].body.content![0].content![0].text = 'Safe harbour';
  const before = JSON.stringify(book);
  const { blob, warnings } = exportMarkdownBook(book);
  expect(warnings).toEqual([]);
  const text = await blob.text();
  expect(text).toContain('[Go](#safe-harbour)');
  expect(text).toContain('[Details](#crew)');
  expect(text).not.toContain('fjs-');
  const reopened = await open(text);
  expect(reopened.sections.map(s => s.title)).toEqual(['Start', 'Safe harbour']);
  expect(JSON.stringify(reopened.sections[0].body)).toContain('#fjs-heading-');
  expect(JSON.stringify(reopened.sections[0].body)).toContain('#fjs-chapter-');
  expect(JSON.stringify(book)).toBe(before);
});

it('reports ambiguous destinations instead of silently redirecting them', async () => {
  const book = await open('# Start\n\n[Go](#end)\n\n# End\n\n## Else');
  book.sections[1].body.content![1].content![0].text = 'End';
  const result = exportMarkdownBook(book);
  expect(result.warnings).toContainEqual(expect.stringContaining('no unique Markdown heading'));
  expect(await result.blob.text()).toContain('\nGo\n');
  expect(result.locations.get(result.warnings[0])).toContain(book.sections[0].id);
});

it('bundles each embedded illustration once and reopens both occurrences from the extracted files', async () => {
  const png = Uint8Array.from(unzipSync(makeEPUB())[imagePath]);
  const file = new File(['# Atlas\n\n![Map](map.png)\n\nSee ![Inset](map.png)'], 'Atlas.md');
  const book = await importManuscript(file, new AbortController().signal, [new File([png], 'map.png')]);
  const { blob, warnings } = exportMarkdownBook(book);
  expect(warnings).toEqual([]);
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  expect(Object.keys(files).sort()).toEqual(['figure-1.png', 'manuscript.md']);
  expect(files['figure-1.png']).toEqual(png);
  const text = strFromU8(files['manuscript.md']);
  expect(text.match(/figure-1.png/g)).toHaveLength(2);
  const reopened = await importManuscript(new File([text], 'Atlas.md'), new AbortController().signal,
    [new File([Uint8Array.from(files['figure-1.png'])], 'figure-1.png')]);
  expect(JSON.stringify(reopened.sections[0].body).match(/data:image\/png/g)).toHaveLength(2);
});

it('checks both Kindle files and refuses mixed packages or a conflicting store cover', async () => {
  const epub = makeEPUB();
  const cover = unzipSync(epub)[imagePath];
  const entries = { 'manuscript.epub': epub, 'cover.png': cover };
  const read = (data: Uint8Array) => readStudioArchive(new File([Uint8Array.from(data)], 'Files.zip'), new AbortController().signal);
  const bytes = zipSync(entries, { level: 0 });
  const result = await read(bytes);
  if (result.kind !== 'kindle') throw Error('Wrong archive type');
  expect(new Uint8Array(await result.manuscript.arrayBuffer())).toEqual(epub);
  await result.verifyCover('data:image/png;base64,' + Buffer.from(cover).toString('base64'));
  await expect(result.verifyCover('data:image/png;base64,AAAA')).rejects.toThrow('differs');
  await expect(result.verifyCover(undefined)).rejects.toThrow('differs');
  for (const [offset, name] of [[30 + 'manuscript.epub'.length, 'manuscript.epub'],
    [60 + 'manuscript.epubcover.png'.length + epub.length, 'cover.png']] as const) {
    const damaged = bytes.slice();
    damaged[offset] ^= 1;
    await expect(read(damaged)).rejects.toThrow('checksum failed for ' + name);
  }
  await expect(read(zipSync({ ...entries, 'manuscript.md': cover }, { level: 0 }))).rejects.toThrow('Studio');
  await expect(read(zipSync({ 'manuscript.md': epub, 'cover.png': cover }, { level: 0 }))).rejects.toThrow('Studio');
});

it('recognizes illustrated manuscripts by contents and rejects damaged or mixed ZIPs', async () => {
  const entries = { 'manuscript.md': new TextEncoder().encode('![Map](figure-1.png)'), 'figure-1.png': unzipSync(makeEPUB())[imagePath] };
  const read = (data: Uint8Array) => readStudioArchive(new File([Uint8Array.from(data)], 'Journey.zip'), new AbortController().signal);
  const bytes = zipSync(entries, { level: 0 });
  const result = await read(bytes);
  if (result.kind !== 'markdown') throw Error('Wrong archive type');
  expect(result.manuscript.name).toBe('Journey.md');
  expect(result.illustrations.map(file => file.name)).toEqual(['figure-1.png']);
  bytes[30 + 'manuscript.md'.length] ^= 1;
  await expect(read(bytes)).rejects.toThrow('checksum failed for manuscript.md');
  await expect(read(zipSync({ ...entries, 'index.json': new Uint8Array() }, { level: 0 }))).rejects.toThrow('Studio backup or Markdown ZIP');
  await expect(read(zipSync(entries, { level: 6 }))).rejects.toThrow('Studio backup or Markdown ZIP');
});

it('warns before downloading artwork that exceeds the Studio reimport limit', async () => {
  const book = await open('# Map\n\n![Level](chart.png)');
  const picture = book.sections[0].body.content![1];
  const png = Buffer.alloc(4 * 1024 * 1024 + 1);
  png.set(unzipSync(makeEPUB())[imagePath]);
  picture.attrs = { ...picture.attrs, src: 'data:image/png;base64,' + png.toString('base64') };
  const { blob, warnings } = exportMarkdownBook(book);
  expect(warnings).toContainEqual(expect.stringContaining('reopening in Studio can skip illustrations'));
  expect(unzipSync(new Uint8Array(await blob.arrayBuffer()))['figure-1.png'].length).toBe(png.length);
});

it('only matches web illustrations by explicit request and keeps signed URLs out of review labels', async () => {
  const url = 'https://media.example.org/art/Tide%20map.png?signature=private';
  const book = await open('# Start\n\n![Map](' + url + ')\n\n# End\n\nSee ![Chart](' + url + ')');
  const check = checkLinksAndImages(book);
  expect(check.webImages).toBe(2);
  expect(check.localImages).toBe(0);
  expect(JSON.stringify([...check.sections])).not.toContain('signature');
  const signal = new AbortController().signal;
  const png = new File([Uint8Array.from(unzipSync(makeEPUB())[imagePath])], 'Tide map.png');
  expect((await planLocalImages(book, [png], signal)).changes).toEqual([]);
  const plan = await planLocalImages(book, [png], signal, true);
  expect(plan.changes.map(change => change.count)).toEqual([1, 1]);
  expect(JSON.stringify([...plan.pictures])).not.toContain('signature');
  expect(checkLinksAndImages({ ...book, sections: plan.changes.map(change => change.after) }).webImages).toBe(0);
  expect(checkLinksAndImages(book).webImages).toBe(2);
});

it('never assigns one illustration to distinct URLs or a conflicting local path', async () => {
  const signal = new AbortController().signal;
  const png = new File(['not read'], 'map.png');
  png.arrayBuffer = async () => { throw Error('Ambiguous file must not be read'); };
  for (const other of ['https://site.test/map.png?v=2', 'https://else.test/map.png', 'figures/map.png']) {
    const book = await open('![One](https://site.test/map.png?v=1)\n\n![Two](' + other + ')');
    const plan = await planLocalImages(book, [png], signal, true);
    expect(plan.changes).toEqual([]);
    expect(plan.notes).toEqual([expect.stringContaining('Multiple images or paths')]);
  }
});
