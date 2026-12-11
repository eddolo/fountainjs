// @vitest-environment node
import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Schema, type Node } from '../src/core';
import { StarterKit } from '../src/extensions';
import { exportDOCX, importDOCX } from '../src/docx';
import { makeThemeColorDOCX, makeThemeShadingDOCX, wordThemeCellFills, wordThemeParagraphFills, wordThemeSamples } from './fixtures/docx-theme-colors';

const schema = new Schema(StarterKit.schema);
function colors(document: Node) {
  const result = new Map<string, string | undefined>();
  document.descendants(node => {
    if (node.isText && node.text) result.set(node.text, node.marks.find(mark => mark.type.name === 'text_color')?.attrs.color as string | undefined);
  });
  return result;
}

it('resolves run colors through Word defaults, styles, tables and direct overrides', () => {
  const imported = importDOCX(makeThemeColorDOCX(), schema);
  for (const [label, expected] of wordThemeSamples) expect(colors(imported.document).get(label), label).toBe(expected);
  expect(colors(imported.document).get('Explicit automatic color')).toBeUndefined();
  expect(imported.report.issues.some(issue => issue.code === 'theme-color-not-resolved')).toBe(false);
  expect(imported.report.issues).toContainEqual(expect.objectContaining({ code: 'theme-color-materialized', severity: 'info' }));

  const exported = exportDOCX(imported.document).bytes;
  const xml = strFromU8(unzipSync(exported)['word/document.xml']!);
  for (const [, color] of wordThemeSamples) expect(xml).toContain(`<w:color w:val="${color.slice(1).toUpperCase()}"`);
  expect(colors(importDOCX(exported, schema).document)).toEqual(colors(imported.document));
});

it('resolves direct colors without a stylesheet and gives the theme precedence over cached RGB', () => {
  const imported = importDOCX(makeThemeColorDOCX({ withStyles: false,
    directColor: '<w:color w:val="223344" w:themeColor="accent5"/>' }), schema);
  expect(colors(imported.document).get('Direct accent color')).toBe('#4bacc6');
});

it.each([
  { externalTheme: true, directColor: '<w:color w:val="223344" w:themeColor="accent5"/>' },
  { directColor: '<w:color w:val="223344" w:themeColor="accent5" w:themeTint="invalid"/>' },
  { directColor: '<w:color w:val="223344" w:themeColor="unknown"/>' },
])('retains valid cached RGB and reports an unresolved declaration', options => {
  const result = importDOCX(makeThemeColorDOCX({ ...options, withStyles: false }), schema);
  expect(colors(result.document).get('Direct accent color')).toBe('#223344');
  expect(result.report.issues).toContainEqual(expect.objectContaining({ code: 'theme-color-not-resolved', severity: 'warning', path: [3] }));
});

it('retains themed paragraph and cell backgrounds as editable RGB through export and reopen', () => {
  const imported = importDOCX(makeThemeShadingDOCX(), schema);
  const verify = (document: Node) => {
    for (const [index, [label, expected]] of wordThemeParagraphFills.entries()) {
      const paragraph = document.child(index);
      expect(paragraph.textContent).toBe(label);
      expect((paragraph.attrs.layout as { background?: string }).background).toBe(expected ?? undefined);
    }
    for (const [index, [label, expected]] of wordThemeCellFills.entries()) {
      const cell = document.child(3).child(0).child(index);
      expect(cell.textContent).toBe(label);
      expect(cell.attrs.background).toBe(expected ?? '');
    }
  };
  verify(imported.document);
  expect(imported.report.issues.filter(issue => /theme|shd/i.test(issue.code + issue.message))).toEqual([
    expect.objectContaining({ code: 'theme-color-materialized', severity: 'info' }),
  ]);
  verify(importDOCX(exportDOCX(imported.document).bytes, schema).document);
});

it('resolves a direct paragraph fill without styles and uses its cache when the theme is unavailable', () => {
  const resolved = importDOCX(makeThemeShadingDOCX({ withStyles: false }), schema);
  expect(resolved.document.child(1).attrs.layout).toMatchObject({ background: '#4bacc6' });
  const fallback = importDOCX(makeThemeShadingDOCX({ withStyles: false, cached: true, directTheme: 'unknown' }), schema);
  expect(fallback.document.child(1).attrs.layout).toMatchObject({ background: '#4bacc6' });
  expect(fallback.report.issues).toContainEqual(expect.objectContaining({ code: 'unresolved-paragraph-properties', path: [1] }));
});
