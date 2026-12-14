import { expect, it } from 'vitest';
import { newBook, schema, section } from '../examples/react-app/src/book-studio/project';
import { mergeChapters } from '../examples/react-app/src/book-studio/merge-chapters';
import { chapterComparison, contentsComparison, recoverVersion, savedSectionOrder } from '../examples/react-app/src/book-studio/recover-version';

it('restores rich blocks across shifted positions and leaves both chapter sources untouched', () => {
  const book = newBook();
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const quote = { type: 'blockquote', content: [para('A nested line')] };
  const old = { ...book.sections[0], body: { type: 'doc', content: [para('Start'), quote, para('Mid'), para('End')] } };
  const now = { ...old, title: 'Retitled', body: { type: 'doc', content: [para('New'), para('Start'), para('Mid'), para('Final')] } };
  const saved = { ...book, sections: [old] }, current = { ...book, sections: [now] };
  const rows = chapterComparison(old, now).rows;
  expect(rows.map(row => [row.before, row.after])).toEqual([[undefined, 0], [0, 1], [1, undefined], [2, 2], [3, 3]]);
  const blocks = new Map([[now.id, { current: now, saved: old, indices: new Set([2, 4]) }]]);
  const result = recoverVersion(current, saved, new Set(), { blocks });
  expect(result.sections[0].title).toBe('Retitled');
  expect(result.sections[0].body.content).toEqual([para('New'), ...old.body.content]);
  expect(now.body.content).toEqual([para('New'), para('Start'), para('Mid'), para('Final')]);
  expect(old.body.content).toHaveLength(4);
  expect(() => recoverVersion(current, saved, new Set([old.id]), { blocks })).toThrow(/Review/);
  expect(() => recoverVersion({ ...current, sections: [{ ...now }] }, saved, new Set(), { blocks })).toThrow(/Review/);
  blocks.get(now.id)!.indices = new Set([0]);
  expect(recoverVersion(current, saved, new Set(), { blocks }).sections[0].body.content).toEqual(now.body.content.slice(1));
});

it('groups nested edits by their top-level paragraph and checks recovered links', () => {
  const book = newBook();
  const old = { ...book.sections[0], body: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Read', marks: [{ type: 'link', attrs: { href: '#missing' } }] }] },
  ] } };
  const now = { ...old, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Go' }] }] } };
  const rows = chapterComparison(old, now).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0].edits).toHaveLength(2);
  const blocks = new Map([[now.id, { current: now, saved: old, indices: new Set([0]) }]]);
  expect(() => recoverVersion({ ...book, sections: [now] }, { ...book, sections: [old] }, new Set(), { blocks }))
    .toThrow(/no destination/);
});

it('requires the linked draft and publication when recovering across local identities', () => {
  const saved = newBook();
  const current = { ...saved, id: 'separate', publicationId: saved.id };
  const selected = new Set([saved.sections[0].id]);
  const link = { recoverySourceId: saved.id };
  expect(() => recoverVersion(current, saved, selected)).toThrow(/this manuscript/);
  expect(() => recoverVersion(current, { ...saved, id: 'another', publicationId: saved.id }, selected, link)).toThrow(/this manuscript/);
  expect(() => recoverVersion({ ...current, publicationId: 'unrelated' }, saved, selected, link)).toThrow(/this manuscript/);
  const combined = recoverVersion(current, saved, selected, link);
  expect(combined.publicationId).toBe(saved.id);
  expect([saved.id, current.id]).not.toContain(combined.id);
});

it('recovers order across groups while keeping current wording, new sections and regrouped sections', () => {
  const saved = newBook();
  const [one] = saved.sections;
  const two = section('chapter', 'Two'), three = section('chapter', 'Three');
  const notes = section('back', 'Notes'), credits = section('back', 'Credits');
  saved.sections.push(two, three, notes, credits);
  const renamed = { ...one, title: 'New opening' };
  const moved = { ...two, kind: 'back' as const };
  const added = section('chapter', 'Interlude');
  const current = { ...saved, sections: [three, added, renamed, credits, moved, notes] };
  const copy = recoverVersion(current, saved, new Set(), { order: true });
  expect(copy.sections).toEqual([renamed, added, three, notes, moved, credits]);
  expect(savedSectionOrder(copy, saved)).toBeUndefined();
  expect(current.sections).toEqual([three, added, renamed, credits, moved, notes]);
  expect(recoverVersion(current, saved, new Set([one.id, two.id]), { order: true }).sections)
    .toEqual([one, added, two, three, notes, credits]);
});

it('keeps a split chapter together when recovering other chapters in saved order', () => {
  const saved = newBook();
  const [first] = saved.sections;
  const middle = section('chapter', 'Middle'), end = section('chapter', 'End');
  saved.sections.push(middle, end);
  const part = section('chapter', 'Part two');
  const current = { ...saved, sections: [end, first, part, middle], chapterLinks: [[first.id, part.id]] as const };
  expect(savedSectionOrder(current, saved)).toEqual([middle, first, part, end]);
});

it('restores a deleted appendix after new chapters and before its surviving back matter sibling', () => {
  const saved = newBook();
  const appendix = section('back', 'Appendix');
  const credits = section('back', 'Credits');
  saved.sections.push(appendix, credits);
  const last = section('chapter', 'Finale');
  const current = { ...saved, sections: [saved.sections[0], credits, last] };
  const restored = recoverVersion(current, saved, new Set([appendix.id]));
  expect(restored.sections).toEqual([saved.sections[0], last, appendix, credits]);
});

it('returns regrouped sections to saved siblings and skips siblings that moved away', () => {
  const saved = newBook();
  const [opening] = saved.sections;
  const middle = section('chapter', 'Middle'), end = section('chapter', 'End');
  saved.sections.push(middle, end);
  const moved = { ...middle, kind: 'back' as const };
  const current = { ...saved, sections: [end, moved] };
  expect(recoverVersion(current, saved, new Set([opening.id])).sections).toEqual([opening, end, moved]);
  expect(recoverVersion(current, saved, new Set([opening.id, middle.id])).sections).toEqual(saved.sections);
});

it('requires a replacement chapter when restoring the only chapter to front matter', () => {
  const saved = newBook();
  const intro = section('front', 'Preface');
  saved.sections.unshift(intro);
  const current = { ...saved, sections: [{ ...intro, kind: 'chapter' as const }] };
  expect(() => recoverVersion(current, saved, new Set([intro.id]))).toThrow('Select a saved chapter');
  expect(recoverVersion(current, saved, new Set(saved.sections.map(s => s.id))).sections).toEqual(saved.sections);
});

it('restores consecutive deletions around surviving siblings and retains the active publication', () => {
  const saved = newBook();
  const [first] = saved.sections;
  const second = section('chapter', 'Second'), last = section('chapter', 'Last');
  const dedication = section('front', 'Dedication');
  saved.sections = [dedication, first, second, last];
  const current = { ...saved, title: 'New title', sections: [last] };
  const result = recoverVersion(current, saved, new Set([second.id, dedication.id, first.id]));
  expect(result.id).not.toBe(saved.id);
  expect(result.publicationId).toBe(current.id);
  expect(result.title).toBe('New title');
  expect(result.sections).toEqual(saved.sections);
  expect(current.sections).toEqual([last]);
});

it('can revert to no cover independently or alongside a chapter without mutating either draft', () => {
  const saved = newBook();
  const cover = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const current = { ...saved, coverImage: cover, sections: [{ ...saved.sections[0], title: 'New chapter title' }] };
  const copy = recoverVersion(current, saved, new Set(), { cover: true });
  expect(copy.coverImage).toBeUndefined();
  expect(copy.sections).toEqual(current.sections);
  expect(copy.id).not.toBe(current.id);
  const chapters = new Set([saved.sections[0].id]);
  expect(recoverVersion(current, saved, chapters).coverImage).toBe(cover);
  const both = recoverVersion(current, saved, chapters, { cover: true });
  expect(both.coverImage).toBeUndefined();
  expect(both.sections).toEqual(saved.sections);
  expect(current.coverImage).toBe(cover);
  expect(() => recoverVersion(current, newBook(), new Set(), { cover: true })).toThrow('this manuscript');
});

it('restores nested contents labels only when their original destinations still match', () => {
  const saved = newBook();
  const target = 'epub-bookmark-1';
  saved.sections[0].body = schema.node('doc', {}, [schema.node('paragraph', {}, [
    schema.node('html_anchor', { id: target }), schema.text('Original'),
  ])]).toJSON();
  const outline = (label: string, id = target) => ({ title: 'Contents', entries: [
    { label: 'Fieldwork', children: [{ label, target: id, children: [] }] },
  ] });
  saved.contents = outline('Map');
  const current = { ...saved, contents: { ...outline('New label'), title: 'Guide' } };
  const labels = new Set(['1.1']);
  const restore = () => recoverVersion(current, saved, new Set(), { labels });
  expect(restore().contents).toEqual({ ...saved.contents, title: 'Guide' });
  expect(current.contents.entries[0].children[0].label).toBe('New label');
  current.contents = outline('New label', 'epub-bookmark-2');
  expect(contentsComparison(current, saved)).toBeUndefined();
  expect(restore).toThrow('no longer match');
  current.contents = outline('New label');
  current.sections = [section('chapter', 'Lost target')];
  expect(restore).toThrow('no destination');
  expect(recoverVersion(current, saved, new Set([saved.sections[0].id]), { labels }).contents).toEqual(saved.contents);
});

it('rejects duplicate bookmarks and unresolved contents destinations', () => {
  const saved = newBook();
  const [first] = saved.sections;
  first.body = schema.node('doc', {}, [schema.node('paragraph', {}, [
    schema.node('html_anchor', { id: 'landing' }), schema.text('First'),
  ])]).toJSON();
  const other = { ...section('chapter', 'Later'), body: first.body };
  const current = { ...saved, sections: [other] };
  expect(() => recoverVersion(current, saved, new Set([first.id]))).toThrow('same bookmark');
  const book = { ...saved, contents: { title: 'Contents', entries: [{ target: 'epub-bookmark-42', label: 'Lost', children: [] }] } };
  expect(() => recoverVersion(book, saved, new Set([first.id]))).toThrow('no destination');
});

it('separates chapter-local Word notes and refuses ambiguous cross-chapter references', () => {
  const saved = newBook();
  const local = (name: string) => ({ ...section('chapter', name), body: schema.node('doc', {}, [
    schema.node('paragraph', {}, [schema.text(name), schema.node('footnote_reference', { id: '1' })]),
    schema.node('footnote_definition', { id: '1' }, [schema.node('paragraph', {}, [schema.text(name + ' note')])]),
  ]).toJSON() });
  const first = local('Harbour'), second = local('Estuary');
  saved.sections = [first, second];
  const current = { ...saved, sections: [second] };
  const result = recoverVersion(current, saved, new Set([first.id]));
  const ids = result.sections.map(chapter => {
    const [paragraph, definition] = chapter.body.content!;
    expect(paragraph.content![1].attrs?.id).toBe(definition.attrs?.id);
    expect(schema.nodeFromJSON(definition).textContent).toBe(chapter.title + ' note');
    return definition.attrs?.id;
  });
  expect(new Set(ids).size).toBe(2);
  expect(second.body.content![1].attrs?.id).toBe('1');
  const remote = { ...section('chapter', 'Remote'), body: { type: 'doc', content: [first.body.content![0]] } };
  expect(() => recoverVersion({ ...current, sections: [second, remote] }, saved, new Set([first.id])))
    .toThrow('more than one destination');
});

it('requires the matching footnote definition when restoring a reference across chapters', () => {
  const saved = newBook();
  const [first] = saved.sections;
  const notes = section('chapter', 'Notes');
  const paragraph = schema.node('paragraph', {}, [schema.text('Explanation')]);
  first.body = schema.node('doc', {}, [schema.node('paragraph', {}, [
    schema.text('Details'), schema.node('footnote_reference', { id: '1' }),
  ])]).toJSON();
  notes.body = schema.node('doc', {}, [schema.node('footnote_definition', { id: '1' }, [paragraph])]).toJSON();
  saved.sections.push(notes);
  const current = { ...saved, sections: [section('chapter', 'New chapter')] };
  expect(() => recoverVersion(current, saved, new Set([first.id]))).toThrow('no destination');
  expect(recoverVersion(current, saved, new Set([notes.id, first.id])).sections).toEqual([...current.sections, first, notes]);
});

it('restores both sides of a merge together and keeps unrelated edits', () => {
  const saved = newBook();
  const first = saved.sections[0], second = section('chapter', 'Middle'), third = section('chapter', 'Ending');
  saved.sections.push(second, third);
  const { result } = mergeChapters(saved, second.id, true);
  result.sections[1] = { ...third, title: 'Revised ending' };
  for (const id of [first.id, second.id]) {
    expect(() => recoverVersion(result, saved, new Set([id]))).toThrow('Restore related chapters together');
  }
  expect(recoverVersion(result, saved, new Set([first.id, second.id])).sections)
    .toEqual([first, second, result.sections[1]]);
});

it('follows successive splits, ignoring splits already present at save time', () => {
  const saved = newBook();
  const first = saved.sections[0], second = section('chapter', 'Middle'), third = section('chapter', 'Ending');
  saved.sections.push(second);
  saved.chapterLinks = [[first.id, second.id]];
  const fourth = section('chapter', 'Coda');
  const current = { ...saved, sections: [{ ...first, title: 'Revised' }, second, third, fourth],
    chapterLinks: [...saved.chapterLinks, [second.id, third.id] as const, [third.id, fourth.id] as const] };
  expect(recoverVersion(current, saved, new Set([second.id])).sections).toEqual([current.sections[0], second]);
  expect(current.sections).toHaveLength(4);
});
