// @vitest-environment node
import { expect, it } from 'vitest';
import { hiddenCharacters, revealHidden } from '../examples/react-app/src/book-studio/hidden-characters';
import { newBook, section, schema } from '../examples/react-app/src/book-studio/project';

it('counts derived titles once and rescans only the edited text on the next search', () => {
  const book = newBook();
  const first = section('chapter', 'One\u200b');
  first.titleFromHeading = true;
  first.body = schema.node('doc', {}, [
    schema.node('heading', { level: 1 }, [schema.text(first.title)]),
    schema.node('paragraph', {}, [schema.text('A \u00a0B')]),
  ]).toJSON();
  const second = section('chapter', 'Two\u200b');
  book.sections = [first, second];
  const counts = () => Object.fromEntries(hiddenCharacters(book).map(({ finding, count }) => [finding.marker, count]));
  expect(counts()).toEqual({ ZWSP: 2, '⍽': 1 });
  book.sections = [{ ...first, body: section('chapter', 'Blank').body, title: 'One' }, second];
  expect(counts()).toEqual({ ZWSP: 1 });
});

it('counts beyond the scanner cap without splitting a Unicode pair at the chunk boundary', () => {
  const book = newBook();
  const text = 'x'.repeat(16383) + '🌱' + '\u200b'.repeat(50001) + '\u202e';
  book.sections[0].body = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text(text)])]).toJSON();
  expect(hiddenCharacters(book).map(item => [item.finding.marker, item.count])).toEqual([['ZWSP', 50001], ['RLO', 1]]);
  expect(revealHidden(text).endsWith('⟦ZWSP⟧⟦RLO⟧')).toBe(true);
  expect(revealHidden('⟦RLO⟧\u202e')).toBe('⟦⟦RLO⟧⟧⟦RLO⟧');
});
