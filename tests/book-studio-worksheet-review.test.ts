// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createEditor } from 'fountainjs-editor';
import { insertBarChart, selectedBarChart } from 'fountainjs-editor/charts';
import { exportDOCX } from 'fountainjs-editor/docx';
import { readChapter } from '../examples/react-app/src/book-studio/WordChapterImport';
import { bookKit, schema } from '../examples/react-app/src/book-studio/project';

it('updates only the selected chart across split and unsplit Word previews without rebuilding unrelated chapters', async () => {
  const editor = createEditor({ schema: bookKit.schema });
  expect(insertBarChart(editor, 'Orders', [['May', 17]])).toBe(true);
  const chart = schema.nodeFromJSON(selectedBarChart(editor)!.toJSON());
  editor.destroy();
  const heading = (title: string) => schema.node('heading', { level: 1 }, [schema.text(title)]);
  const doc = schema.node('doc', {}, [
    heading('Opening'),
    schema.node('paragraph', {}, [schema.text('See note'), schema.node('footnote_reference', { id: '1' })]),
    heading('Plan'), chart,
    heading('Actual'), chart,
    schema.node('footnote_definition', { id: '1' }, [schema.node('paragraph', {}, [schema.text('A source')])]),
  ]);
  const parts = unzipSync(exportDOCX(doc).bytes);
  for (const [index, value] of [23, 36].entries()) {
    const path = 'word/embeddings/chart' + (index + 1) + '.xlsx';
    const sheet = 'xl/worksheets/sheet1.xml';
    const files = unzipSync(parts[path]!);
    files[sheet] = strToU8(strFromU8(files[sheet]!).replace('<v>17</v>', '<v>' + value + '</v>'));
    parts[path] = zipSync(files);
  }
  const bytes = zipSync(parts);
  const file = new File([Uint8Array.from(bytes)], 'Orders.docx');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
  const original = await readChapter(file);
  expect(original.byHeading.map(section => section.title)).toEqual(['Opening', 'Plan', 'Actual']);
  const { targets, select } = original.worksheets!;
  const keys = Array.from(targets.keys());
  expect(keys).toHaveLength(2);
  const selected = select(new Set([keys[1]!]));
  expect(selected.chapter.id).toBe(original.chapter.id);
  expect(selected.byHeading.map(section => section.id)).toEqual(original.byHeading.map(section => section.id));
  expect(selected.byHeading[0]).toBe(original.byHeading[0]);
  expect(selected.byHeading[1]).toBe(original.byHeading[1]);
  expect(selected.byHeading[2]).not.toBe(original.byHeading[2]);
  const values = (chapter: typeof original.chapter) => schema.nodeFromJSON(chapter.body).content
    .filter(block => block.type.name === 'bar_chart').map(block => block.content.at(-1)!.child(1).child(1).textContent);
  expect(values(selected.chapter)).toEqual(['17', '36']);
  expect(selected.byHeading.flatMap(values)).toEqual(['17', '36']);
  expect(select(new Set(keys)).byHeading.flatMap(values)).toEqual(['23', '36']);
  expect(select(new Set([keys[0]!])).byHeading.flatMap(values)).toEqual(['23', '17']);
  expect(select(new Set())).toBe(original);
  expect(values(original.chapter)).toEqual(['17', '17']);
});
