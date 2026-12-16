import { describe, expect, it } from 'vitest';
import { visibleText } from '../src/react/integrity-preview';
import { AllSelection, Selection, createEditor } from '../src/core';
import { CoreExtension, composeExtensions } from '../src/extensions';
import { TypographyExtension } from '../src/extensions/typography';
import {
  applySelectionSanitization,
  inspectSelectionIntegrity,
  inspectTextIntegrity,
  previewSelectionSanitization,
  previewTextSanitization,
  scanInvisibleCharacters,
} from '../src/integrity';
import {
  InvisibleCharacterExtension,
  getIntegrityDisplayState,
  integrityDisplayKey,
  setShowInvisibles,
  setVerbatimMode,
} from '../src/integrity/dom';

describe('text integrity inspection', () => {
  it('counts warnings past the retained list without changing offsets or scan filters', () => {
    const text = ' \r\n\u200b\u202e\t\ud800\r\n';
    const report = inspectTextIntegrity(text, { maxFindings: 2 });
    expect(report.invisibleCharacters).toEqual(scanInvisibleCharacters(text, { maxFindings: 2 }));
    expect(report.invisibleCharacters.map(item => item.index)).toEqual([0, 1]);
    expect(report.accessibleSummary).toBe('7 invisible characters found; 3 warnings.');
    expect(report.invisibleCount).toBe(7);
    expect(report.warningCount).toBe(3);
    expect(report.truncated).toBe(true);
    expect(scanInvisibleCharacters(text, { warningsOnly: true, maxFindings: 2 }).map(item => item.index)).toEqual([3, 4]);
    expect(scanInvisibleCharacters(' \t\r\n\r\u202e', { warningsOnly: true, bidiControls: false }).map(item => item.kind))
      .toEqual(['carriage-return']);
    const filtered = inspectTextIntegrity(text, { maxFindings: 1, bidiControls: false, lineEndings: false });
    expect(filtered.accessibleSummary).toBe('4 invisible characters found; 2 warnings.');
    expect(filtered.lineEndings).toEqual({ crlf: 2, cr: 0, lf: 0, mixed: false });
    expect(inspectTextIntegrity('\u200b', { maxFindings: 1 }).truncated).toBe(false);
  });

  it('reports exact UTF-16 positions, Unicode names, bytes, endings, and normalization', () => {
    const text = `A\u200bB\u00a0e\u0301\r\n\u202e`;
    const report = inspectTextIntegrity(text);
    expect(report.invisibleCharacters.map(({ kind, index }) => ({ kind, index }))).toEqual([
      { kind: 'zero-width-space', index: 1 },
      { kind: 'no-break-space', index: 3 },
      { kind: 'crlf', index: 6 },
      { kind: 'bidi-control', index: 8 },
    ]);
    expect(report.codePoints.find((point) => point.index === 1)).toMatchObject({
      codePoint: 'U+200B', utf8Hex: 'E2 80 8B', name: 'ZERO WIDTH SPACE',
    });
    expect(report.lineEndings).toEqual({ lf: 0, crlf: 1, cr: 0, mixed: false });
    expect(report.normalization.currentForms).not.toContain('NFC');
    expect(report.accessibleSummary).toContain('3 warnings');
    expect(Object.isFrozen(report.codePoints)).toBe(true);
  });

  it('can hide ordinary spaces without hiding integrity warnings', () => {
    const findings = scanInvisibleCharacters('a b\u2060c', { spaces: false });
    expect(findings.map((finding) => finding.kind)).toEqual(['word-joiner']);
  });

  it('reports the standard UTF-8 replacement for an isolated surrogate', () => {
    const report = inspectTextIntegrity('\ud800');
    expect(report.codePoints[0]).toMatchObject({
      codePoint: 'U+D800', utf8Hex: 'EF BF BD', invisible: 'unpaired-surrogate',
    });
  });

  it('previews only explicitly selected sanitation categories', () => {
    const source = `key\u200b\u00a0value\t\r\nR\u202e`;
    const preview = previewTextSanitization(source, {
      zeroWidthSpace: 'remove',
      noBreakSpace: 'space',
      tabs: 'spaces',
      tabSize: 4,
      lineEndings: 'lf',
    });
    expect(preview.result).toBe('key value    \nR\u202e');
    expect(preview.edits.map((edit) => edit.kind)).toEqual([
      'zero-width-space', 'no-break-space', 'tab', 'crlf',
    ]);
    expect(preview.after.invisibleCharacters.some((finding) => finding.kind === 'bidi-control')).toBe(true);
    expect(preview.policy.bidiControls).toBeUndefined();
  });

  it('can distinguish Mongolian vowel separators from zero-width spaces without changing legacy policies', () => {
    const source = 'A\u200bB\u180eC\u200dD\u200cE\u2060F\u034fG\ufeffH';
    const spaces = previewTextSanitization(source, { zeroWidthSpace: 'remove', mongolianVowelSeparator: 'preserve' });
    expect(spaces.result).toBe(source.replace('\u200b', ''));
    expect(previewTextSanitization(source, { mongolianVowelSeparator: 'remove' }).result).toBe(source.replace('\u180e', ''));
    expect(previewTextSanitization(source, { zeroWidthSpace: 'remove' }).result).toBe(source.replace(/[\u200b\u180e]/g, ''));
  });

  it('preserves formatting, partial endpoints and the selected result in one cleanup', () => {
    const kit = composeExtensions([CoreExtension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [
      { type: 'paragraph', content: [
        { type: 'text', text: '\u200bA\u200b' },
        { type: 'text', text: 'B\u00a0', marks: [{ type: 'strong' }] },
        { type: 'text', text: 'C\u200bD\u200b', marks: [{ type: 'em' }] },
      ] },
    ] } });
    const select = (end: number) => editor.dispatch(editor.createTransaction().setSelection(Selection.range([0, 0], 1, [0, end], 3)));
    select(2);
    expect(inspectSelectionIntegrity(editor)?.text).toBe('A\u200bB\u00a0C\u200bD');
    const preview = previewSelectionSanitization(editor, { zeroWidthSpace: 'remove', noBreakSpace: 'space' })!;
    expect(preview.result).toBe('AB CD');
    editor.dispatch(editor.createTransaction().setSelection(Selection.range([0, 0], 1, [0, 1], 2)));
    expect(applySelectionSanitization(editor, preview)).toBe(false);
    select(2);
    expect(applySelectionSanitization(editor, preview)).toBe(true);
    expect(editor.state.doc.child(0).content.map(n => [n.text, n.marks[0]?.type.name])).toEqual([
      ['\u200bA', undefined], ['B ', 'strong'], ['CD\u200b', 'em'],
    ]);
    expect(inspectSelectionIntegrity(editor)?.text).toBe(preview.result);
    editor.destroy();
  });

  it('does not skip edge atoms or empty paragraphs during Select All cleanup', () => {
    const kit = composeExtensions([CoreExtension]);
    const text = { type: 'text', text: 'A\u200bB' }, br = { type: 'hard_break' };
    const paragraph = { type: 'paragraph', content: [text] };
    for (const content of [
      [paragraph, { type: 'paragraph' }],
      [{ type: 'paragraph', content: [br, text] }],
      [{ type: 'paragraph', content: [text, br] }],
      [{ type: 'paragraph', content: [text, br, text] }],
    ]) {
      const editor = createEditor({ schema: kit.schema, content: { type: 'doc', content } });
      editor.dispatch(editor.createTransaction().setSelection(new AllSelection(editor.state.doc)));
      expect(inspectSelectionIntegrity(editor)).toBeNull();
      expect(previewSelectionSanitization(editor, { zeroWidthSpace: 'remove' })).toBeNull();
      editor.destroy();
    }
  });

  it('refuses cross-style composition and skips no embedded content', () => {
    const kit = composeExtensions([CoreExtension]);
    const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content: { type: 'doc', content: [
      { type: 'paragraph', content: [
        { type: 'text', text: 'e' }, { type: 'text', text: '\u0301', marks: [{ type: 'strong' }] },
        { type: 'hard_break' }, { type: 'text', text: 'B' },
      ] },
      { type: 'paragraph', content: [{ type: 'text', text: 'C' }] },
    ] } });
    editor.dispatch(editor.createTransaction().setSelection(Selection.range([0, 0], 0, [0, 1], 1)));
    expect(inspectSelectionIntegrity(editor)?.text).toBe('e\u0301');
    expect(previewSelectionSanitization(editor, { normalization: 'NFC' })).toBeNull();
    for (const end of [[0, 3], [1, 0]]) {
      editor.dispatch(editor.createTransaction().setSelection(Selection.range([0, 0], 0, end, 1)));
      expect(inspectSelectionIntegrity(editor)).toBeNull();
      expect(previewSelectionSanitization(editor, {})).toBeNull();
    }
    editor.destroy();
  });

  it('guards explicit selection sanitation against stale content', () => {
    const kit = composeExtensions([CoreExtension]);
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A\u200bB' }] }] },
    });
    editor.dispatch(editor.state.createTransaction().setSelection(new Selection([0, 0], 0, 3)));
    const preview = previewSelectionSanitization(editor, { zeroWidthSpace: 'remove' });
    expect(preview?.result).toBe('AB');
    editor.setEditable(false);
    expect(applySelectionSanitization(editor, preview!)).toBe(false);
    expect(editor.state.doc.textContent).toBe('A\u200bB');
    editor.setEditable(true);
    expect(applySelectionSanitization(editor, preview!)).toBe(true);
    expect(editor.state.doc.textContent).toBe('AB');
    expect(applySelectionSanitization(editor, preview!)).toBe(false);
    editor.destroy();
  });
});

describe('invisible-character DOM extension', () => {
  it('adds bounded view-only markers only while display is enabled', () => {
    const kit = composeExtensions([CoreExtension, InvisibleCharacterExtension]);
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: {
        type: 'doc', content: [{ type: 'paragraph', content: [
          { type: 'text', text: 'A B\u200b' },
          { type: 'hard_break' },
          { type: 'text', text: 'C' },
        ] }],
      },
    });
    const documentBeforeDisplay = editor.state.doc.toJSON();
    const plugin = editor.state.plugins.find((candidate) => candidate.key === integrityDisplayKey);
    expect((plugin?.spec.props?.decorations?.(editor.state) as any).decorations).toHaveLength(0);
    expect(setShowInvisibles(editor, true)).toBe(true);
    expect(getIntegrityDisplayState(editor)).toMatchObject({ showInvisibles: true });
    const decorations = plugin?.spec.props?.decorations?.(editor.state);
    const list = 'decorations' in (decorations as any) ? (decorations as any).decorations : decorations;
    expect(list.map((decoration: any) => decoration.attrs['data-fountain-invisible'])).toEqual([
      undefined, 'space', 'zero-width-space', 'hard-break',
    ]);
    expect(editor.state.doc.toJSON()).toEqual(documentBeforeDisplay);
    editor.destroy();
  });

  it('keeps code input literal before typography and paste transformations', () => {
    const kit = composeExtensions([CoreExtension, InvisibleCharacterExtension, TypographyExtension]);
    const editor = createEditor({
      schema: kit.schema,
      plugins: kit.plugins,
      content: { type: 'doc', content: [
        { type: 'code_block', attrs: { language: 'text', lineNumbers: false }, content: [{ type: 'text', text: '-' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'outside' }] },
      ] },
    });
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([0, 0], 1)));
    expect(setVerbatimMode(editor, true)).toBe(true);
    expect(getIntegrityDisplayState(editor)).toMatchObject({ verbatimRequested: true, verbatimActive: true });
    const handled = editor.state.plugins.some((plugin) => plugin.spec.props?.handleTextInput?.(editor, 1, 1, '-'));
    expect(handled).toBe(true);
    expect(editor.state.doc.child(0).textContent).toBe('--');
    editor.dispatch(editor.state.createTransaction().setSelection(Selection.cursor([1, 0], 1)));
    expect(getIntegrityDisplayState(editor)).toMatchObject({ verbatimRequested: true, verbatimActive: false });
    editor.destroy();
  });
});

describe('reviewing cleanup before applying it', () => {
  it('distinguishes literal markers from hidden controls, preserving Unicode offsets', () => {
    const source = '🌱⟦U+200B ZWSP⟧\u200b\u202e123\u202c\u00a0End';
    const preview = previewTextSanitization(source, { zeroWidthSpace: 'remove', bidiControls: 'remove', noBreakSpace: 'space' });
    expect(visibleText(preview.before)).toBe('🌱⟦⟦U+200B·ZWSP⟧⟧⟦U+200B ZWSP⟧⟦U+202E RLO⟧123⟦U+202C PDF⟧⟦U+00A0 ⍽⟧End');
    expect(visibleText(preview.after)).toBe('🌱⟦⟦U+200B·ZWSP⟧⟧123·End');
    expect(preview.source).toBe(source);
    expect(preview.result).toBe('🌱⟦U+200B ZWSP⟧123 End');
  });

  it('shows controls past the findings cap and preserves CRLF as one boundary', () => {
    const report = inspectTextIntegrity('A\r\nB\u2067C\u2069\ud800', { maxFindings: 1 });
    expect(visibleText(report)).toBe('A⟦U+000D U+000A CRLF⟧\nB⟦U+2067 RLI⟧C⟦U+2069 PDI⟧⟦U+D800⟧');
  });

  it('keeps an empty result distinct from a literal empty-set symbol', () => {
    expect(visibleText(inspectTextIntegrity(''))).toBe('⟦empty⟧');
    expect(visibleText(inspectTextIntegrity('∅'))).toBe('∅');
  });
});
