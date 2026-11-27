// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { CellSelection, createEditor, EditorState, Schema, StarterKit } from '../src';
// @ts-expect-error The Directus adapter is authored in JavaScript.
import { blockFormat, toggleBlockFormat } from '../integrations/directus/block-formats.js';
// @ts-expect-error The Directus adapter is authored in JavaScript.
import { parseFieldHTML } from '../integrations/directus/page-break.js';
// @ts-expect-error The Directus adapter is authored in JavaScript.
import { serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error The Directus adapter is authored in JavaScript.
import { tableNodes } from '../integrations/directus/tables.js';

const schema = new Schema({ ...StarterKit.schema, nodes: { ...StarterKit.schema.nodes, ...tableNodes } });
const sized = '<table style="min-width: 145px;"><colgroup><col style="width: 120px;"><col style="min-width: 25px;"></colgroup><tbody>'
  + '<tr><th colspan="1" rowspan="1" colwidth="120"><p>Name</p></th><th colspan="1" rowspan="1"><p></p></th></tr>'
  + '<tr><td colspan="2" rowspan="1" colwidth="120,0"><p><strong>Ada</strong></p></td></tr></tbody></table>';
const ordinary = '<table><tbody><tr><td colspan="1" rowspan="1"><p>Previous table</p></td></tr></tbody></table>';

it('retains both stored table dialects in one field, including merged and individually sized cells', () => {
  const doc = parseFieldHTML(sized + ordinary, schema);
  expect(doc.child(0).child(1).child(0).attrs.colwidth).toEqual([120, 0]);
  expect(serializeField(doc)).toBe(sized + ordinary);
});

it('keeps the exact-source guard active for unrepresented captions or legacy attributes', () => {
  for (const html of [sized.replace('<colgroup>', '<caption>Overview</caption><colgroup>'),
    sized.replace('<td colspan', '<td bgcolor="pink" colspan')]) {
    expect(serializeField(parseFieldHTML(html, schema))).not.toBe(html);
  }
});

it('applies a mixed table selector once per selected owner and retains widths, spans and unselected cells', () => {
  const doc = parseFieldHTML(sized + ordinary, schema);
  const selection = new CellSelection(doc, [0, 0, 0], [0, 0, 1]);
  const editor = createEditor({ schema: schema.spec, state: EditorState.create({ schema, doc, selection }) });
  const format = blockFormat({ selector: 'table,tr,th,td', classes: 'reviewed' });
  try {
    expect(toggleBlockFormat(editor, format)).toBe(true);
    const expected = sized.replace('<table ', '<table class="reviewed" ').replace('<tr>', '<tr class="reviewed">')
      .replaceAll('<th ', '<th class="reviewed" ') + ordinary;
    const saved = serializeField(editor.state.doc);
    expect(saved).toBe(expected);
    expect(serializeField(parseFieldHTML(saved, schema))).toBe(saved);
    expect(toggleBlockFormat(editor, format)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(sized + ordinary);
  } finally { editor.destroy(); }
});
