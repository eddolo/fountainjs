import { expect, it } from 'vitest';
import { findText, ReplaceTextRangeStep, type Node, type TextMatch } from 'fountainjs-editor';
import { schema } from '../examples/react-app/src/book-studio/project';
import { replacePassages } from '../examples/react-app/src/book-studio/replace-passages';

// Previous Studio algorithm, applied to one top-level block at a time.
function reference(doc: Node, hits: readonly TextMatch[], replacement: string) {
  const blocks = [...doc.content];
  for (let i = hits.length - 1; i >= 0; i--) {
    const { path, from, endPath, to } = hits[i];
    const step = new ReplaceTextRangeStep(path.slice(1), from, endPath.slice(1), to, replacement);
    blocks[path[0]] = step.apply(blocks[path[0]]);
  }
  return doc.copy(blocks);
}

it('matches individual edits across every formatting boundary and inclusion pattern', () => {
  const text = 'abABab';
  for (let split = 0; split < 32; split++) {
    const cuts = [0, ...[1, 2, 3, 4, 5].filter(i => split & (1 << (i - 1))), text.length];
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph',
      content: cuts.slice(1).map((end, i) => ({
        type: 'text', text: text.slice(cuts[i], end), marks: [{ type: i % 2 ? 'em' : 'strong' }],
      })),
    }] });
    const hits = findText(doc, 'ab');
    expect(hits).toHaveLength(3);
    for (let mask = 0; mask < 8; mask++) {
      const selected = hits.filter((_, i) => mask & (1 << i));
      for (const replacement of ['', 'A', '🎼 longer']) {
        const positions = new Map<TextMatch, TextMatch>();
        const result = replacePassages(doc, selected, replacement, positions);
        const runs = result.child(0).content;
        selected.forEach((hit, index) => {
          const target = positions.get(hit)!;
          const start = runs.slice(0, target.path[1]).map(run => run.text).join('').length + target.from;
          expect(start).toBe(hits.indexOf(hit) * 2 + index * (replacement.length - 2));
          expect(result.textContent.slice(start, start + target.to - target.from)).toBe(replacement);
        });
        expect(result.toJSON()).toEqual(reference(doc, selected, replacement).toJSON());
        schema.validate(result);
      }
    }
    expect(doc.textContent).toBe(text);
  }
});

it('keeps untouched siblings, directional spans and hard breaks outside selected ranges', () => {
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Unchanged' }] },
    { type: 'blockquote', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'before a' }, { type: 'hard_break' }, { type: 'text', text: 'b ' },
      { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [
        { type: 'text', text: 'a' }, { type: 'hard_break' }, { type: 'text', text: 'b' },
      ] },
      { type: 'text', text: ' a' }, { type: 'hard_break' }, { type: 'text', text: 'b after' },
    ] }] },
  ] });
  const hits = findText(doc, 'a\nb');
  expect(hits).toHaveLength(3);
  for (const selected of [hits, hits.slice(1), [hits[0], hits[2]]]) {
    const result = replacePassages(doc, selected, 'c');
    expect(result.child(0)).toBe(doc.child(0));
    expect(result.toJSON()).toEqual(reference(doc, selected, 'c').toJSON());
    schema.validate(result);
  }
});

it('prepares a large single paragraph in one pass and preserves the original', () => {
  const original = 'river '.repeat(100_000);
  const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text(original)])]);
  const hits = findText(doc, 'river');
  const result = replacePassages(doc, hits, 'stream');
  expect(result.textContent).toBe('stream '.repeat(100_000));
  expect(doc.textContent).toBe(original);
});
