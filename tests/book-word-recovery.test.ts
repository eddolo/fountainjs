import { expect, it } from 'vitest';
import { applyWords, wordEdits } from '../examples/react-app/src/book-studio/recover-words';

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (value: string) => ({ type: 'paragraph', content: [text(value)] });

it('keeps words inside their original marks, links and adjacent inline objects', () => {
  const linked = { ...text('East'), marks: [{ type: 'link', attrs: { href: '#east' } }] };
  const divider = { type: 'hard_break' };
  const current = { type: 'paragraph', content: [linked, divider, text('Down the river at sunset')] };
  const saved = { ...current, content: [{ ...linked, text: 'West' }, divider, text('Up the river at sunrise')] };
  const edits = wordEdits(saved, current);
  expect(edits.map(edit => edit.saved)).toEqual(['West', 'Up', 'sunrise']);
  expect(applyWords(current, edits, new Set([0, 2])).content)
    .toEqual([saved.content[0], divider, text('Down the river at sunrise')]);
  expect(wordEdits({ ...saved, content: [text('West'), ...saved.content.slice(1)] }, current)).toEqual([]);
  expect(current.content[0]).toEqual(linked);
});

it('can insert and remove separate phrases without rewriting intervening whitespace', () => {
  const current = paragraph('Wind at the old pier');
  const saved = paragraph('Strong wind at the pier');
  const edits = wordEdits(saved, current);
  expect(applyWords(current, edits, new Set([0]))).toEqual(paragraph('Strong wind at the old pier'));
  expect(applyWords(current, edits, new Set([1]))).toEqual(paragraph('Wind at the pier'));
});

it('reconstructs either endpoint including repeated words, Unicode clusters, spaces and punctuation', () => {
  const strings = ['a  b c', 'a b  c', 'a b a b', 'b a c b a', '🌈 blue café 🌊', '🧑‍🔬 blue café 🏝️',
    '你好世界', '世界好', 'two\twords.', 'two words!', 'نص جديد', 'x', ' x ', '...'];
  for (const a of strings) for (const b of strings) {
    if (a === b) continue;
    const saved = paragraph(a), current = paragraph(b);
    const edits = wordEdits(saved, current);
    expect(applyWords(current, edits, new Set(edits.keys()))).toEqual(saved);
    expect(current).toEqual(paragraph(b));
  }
});
