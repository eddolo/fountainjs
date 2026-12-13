import { strFromU8, unzipSync } from 'fflate';
import { publication } from '../examples/react-app/src/book-studio/publication';
import { expect, it } from 'vitest';
import { inspectFootnotes } from 'fountainjs-editor/pages';
import { chapterDestinations, missingChapterLinks } from '../examples/react-app/src/book-studio/chapter-links';
import { importManuscript } from '../examples/react-app/src/book-studio/import-manuscript';
import { schema, readBook, usesBodyHeading } from '../examples/react-app/src/book-studio/project';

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
