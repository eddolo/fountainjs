// @vitest-environment node
import { readFileSync } from 'node:fs';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportLab, importLab, labImages, labKit, labSchema } from '../examples/react-app/src/conversion-lab';
import { exportODT, importODT } from 'fountainjs-editor/odt';
import { Schema, StarterKit, createEditor, insertText, isListLayout, selectText, textPointToPosition, toggleMark, type Node } from 'fountainjs-editor';
import { findTrackedSuggestions, resolveTrackedDocument, resolveTrackedSuggestion, toggleTrackedChanges, validateTrackedDocument } from 'fountainjs-editor/tracked-changes';
import { makeWriterIndentationODT, makeWriterNumberingODT } from './fixtures/odt-numbering';

const fixture = new URL('./fixtures/native-odt/creek-monitoring.odt', import.meta.url);
const writerFormulas = new URL('./fixtures/native-odt/sampling-variance.odt', import.meta.url);
const writerNotes = new URL('./fixtures/native-odt/water-sampling-notes.odt', import.meta.url);
const writerHeaders = new URL('./fixtures/native-odt/field-journal.odt', import.meta.url);
const writerComments = new URL('./fixtures/native-odt/field-review.odt', import.meta.url);
const writerThreads = new URL('./fixtures/native-odt/thread-review.odt', import.meta.url);
const writerRichComments = new URL('./fixtures/native-odt/rich-review.odt', import.meta.url);
const writerLinkedComments = new URL('./fixtures/native-odt/linked-review.odt', import.meta.url);
const writerRevisions = new URL('./fixtures/native-odt/sample-revisions.odt', import.meta.url);
const nestedWriterRevisions = new URL('./fixtures/native-odt/nested-revisions.odt', import.meta.url);
const MIME = 'application/vnd.oasis.opendocument.text';
const namespace = 'urn:oasis:names:tc:opendocument:xmlns:';

function testODT(body: string, extraManifest = ''): Uint8Array {
  return zipSync({
    mimetype: [strToU8(MIME), { level: 0 }],
    'content.xml': strToU8(`<o:document-content xmlns:o="${namespace}office:1.0"
      xmlns:t="${namespace}text:1.0" xmlns:g="${namespace}drawing:1.0"
      xmlns:table="${namespace}table:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:x="http://www.w3.org/1999/xlink"
      xmlns:writer="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"><o:body><o:text>${body}</o:text></o:body></o:document-content>`),
    'META-INF/manifest.xml': strToU8(`<m:manifest xmlns:m="${namespace}manifest:1.0">
      <m:file-entry m:full-path="/" m:media-type="${MIME}"/>
      <m:file-entry m:full-path="content.xml" m:media-type="text/xml"/>${extraManifest}</m:manifest>`),
  });
}

function find(node: Node, type: string): Node[] {
  const found: Node[] = [];
  node.descendants(child => { if (child.type.name === type) found.push(child); });
  return found;
}

describe('ODT body interchange', () => {
  it('reports a modern Writer list tab before the wrapped indent', () => {
    const input = readFileSync(nestedWriterRevisions);
    const { document, issues } = importODT(input, labSchema);
    expect(issues.map(issue => issue.code)).toContain('odt-list-tab-projected');
    expect(find(document, 'ordered_list')[0]!.attrs.layout).toMatchObject({ markerStyle: 'decimal', firstLineIndent: 0 });
  });

  it('retains tab-aligned Writer markers and relative coordinates at two list levels', () => {
    const input = readFileSync(new URL('./fixtures/native-odt/aligned-checklist.odt', import.meta.url));
    const imported = importODT(input, labSchema);
    for (const format of ['odt', 'docx'] as const) {
      const output = exportLab(imported.document, format);
      expect(output.issues.some(issue => issue.code === 'odt-list-layout-omitted')).toBe(false);
      const reopened = importLab(output.bytes, format).document;
      for (const document of [imported.document, reopened]) {
        const lists = find(document, 'ordered_list');
        expect(lists.map(node => node.attrs.start)).toEqual([4, 2]);
        const outer = lists[0]!.attrs.layout, nested = lists[1]!.attrs.layout;
        if (!isListLayout(outer) || !isListLayout(nested)) throw new Error('Expected geometry for both list levels.');
        expect(outer).toMatchObject({ markerStyle: 'upper-roman', markerAlign: 'right', markerSuffix: '.' });
        expect(nested).toMatchObject({ markerStyle: 'lower-alpha', markerSuffix: ')' });
        expect(outer.indentStart).toBeCloseTo(36, 1);
        expect(outer.markerOffset).toBeCloseTo(-12, 1);
        expect(outer.firstLineIndent).toBeCloseTo(12, 1);
        expect(nested.indentStart).toBeCloseTo(30, 1);
        expect(nested.markerOffset).toBeCloseTo(-18, 1);
        expect(nested.firstLineIndent).toBeCloseTo(12, 1);
      }
    }
  });

  it('retains physical paragraph and list-header indents through Writer and Word', () => {
    const { document } = importODT(makeWriterIndentationODT(), labSchema);
    const expected = [
      undefined, { indentStart: 36, indentEnd: 18, firstLineIndent: 18 },
      { indentStart: 36, indentEnd: 18, hangingIndent: 18 },
      { indentStart: 0, indentEnd: 18, firstLineIndent: 0 },
      undefined, { indentStart: 36, indentEnd: 18, firstLineIndent: 18 },
    ];
    for (const format of ['odt', 'docx'] as const) {
      const downloaded = exportLab(document, format);
      expect(downloaded.issues.map(issue => issue.code)).not.toContain('odt-paragraph-layout-omitted');
      const reopened = importLab(downloaded.bytes, format).document;
      for (const draft of [document, reopened]) {
        draft.content.forEach((node, index) => {
          const layout = expected[index];
          if (layout) expect(node.attrs.layout).toMatchObject(layout);
        });
        expect(draft.child(5).attrs.dir).toBe('rtl');
      }
    }
    expect(importODT(makeWriterNumberingODT(), labSchema).document.child(0).attrs.layout).toMatchObject({ indentStart: 18 });
  });

  it('reports an unsupported Writer indent without reviving the inherited value', () => {
    const input = makeWriterNumberingODT('<text:p text:style-name="Child">Indented text</text:p>', `
      <style:style style:name="Parent" style:family="paragraph"><style:paragraph-properties fo:margin-left="24pt" fo:margin-right="-6pt" fo:text-indent="9pt"/></style:style>
      <style:style style:name="Child" style:family="paragraph" style:parent-style-name="Parent">
        <style:paragraph-properties fo:margin-left="15%" style:auto-text-indent="true"/>
      </style:style>`);
    const { document, issues } = importODT(input, labSchema);
    expect(document.child(0).attrs.layout).toEqual({ unit: 'pt', indentEnd: -6 });
    expect(issues.map(issue => issue.code)).toContain('odt-paragraph-indent-omitted');
  });

  it('keeps Writer list continuations, resets and unnumbered headers in both office formats', () => {
    const source = importODT(makeWriterNumberingODT(), labSchema);
    const expected = [3, 5, 3, 7, 12, 14];
    expect(source.document.child(0).textContent).toBe('Sampling checklist');
    expect(source.issues.map(issue => issue.code)).toContain('odt-list-continuation-projected');
    expect(source.issues.map(issue => issue.code)).not.toContain('odt-list-continuation-omitted');
    for (const document of [source.document, ...(['odt', 'docx'] as const).map(format =>
      importLab(exportLab(source.document, format).bytes, format).document)]) {
      expect(document.child(0).type.name).toBe('paragraph');
      const lists = find(document, 'ordered_list');
      expect(lists.map(node => node.attrs.start)).toEqual(expected);
      expect(lists[4]!.content.map(node => node.textContent)).toEqual(['Store the sample.', 'Record the time.']);
    }
  });

  it('reports unresolved list IDs without treating them as implicit continuations', () => {
    const ordered = (attrs: string, item = '') => `<text:list text:style-name="Steps" ${attrs}><text:list-item ${item}><text:p>Keep this item</text:p></text:list-item></text:list>`;
    const imported = importODT(makeWriterNumberingODT(
      ordered('xml:id="duplicate"', 'text:start-value="5"')
      + ordered('text:continue-list="duplicate" text:continue-numbering="true"')
      + ordered('xml:id="duplicate"', 'text:start-value="9"')
      + ordered('text:continue-list="missing" text:continue-numbering="true"')
      + ordered('text:continue-numbering="true"', 'text:start-value="1e3"')
      + ordered('', 'text:start-value="0"'),
    ), labSchema);
    expect(find(imported.document, 'ordered_list').map(list => list.attrs.start)).toEqual([5, 3, 9, 3, 4, 0]);
    expect(imported.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['odt-list-continuation-omitted', 'odt-list-start-omitted']));
  });

  it('keeps nested and table-cell counters independent of the enclosing list', () => {
    const imported = importODT(makeWriterNumberingODT(`
      <text:list text:style-name="Steps">
        <text:list-item><text:p>Prepare</text:p>
          <text:list><text:list-item><text:p>Check seal</text:p></text:list-item></text:list>
          <table:table><table:table-row><table:table-cell>
            <text:list text:style-name="Steps"><text:list-item><text:p>Cell step</text:p></text:list-item></text:list>
          </table:table-cell></table:table-row></table:table>
        </text:list-item>
        <text:list-item><text:p>Proceed</text:p></text:list-item>
      </text:list>
      <text:list text:style-name="Steps" text:continue-numbering="true">
        <text:list-item><text:p>Follow-up</text:p></text:list-item>
      </text:list>`), labSchema);
    expect(find(imported.document, 'ordered_list').map(list => [list.attrs.start, list.childCount])).toEqual([[3, 2], [1, 1], [3, 1], [5, 1]]);
  });

  it.each([
    ['mixed-paragraph-deletion', 1, false],
    ['styled-paragraph-deletion', 3, true],
  ] as const)('retains native deletion decisions and restores original text from %s', (fixtureName, count, bold) => {
    const source = readFileSync(new URL(`./fixtures/native-odt/${fixtureName}.odt`, import.meta.url));
    const original = importODT(source, labSchema);
    expect(original.issues.map(issue => issue.code)).not.toContain('odt-revision-projected');
    const output = exportODT(original.document);
    expect(output.issues.map(issue => issue.code)).not.toContain('odt-revision-split');
    const xml = new TextDecoder().decode(unzipSync(output.bytes)['content.xml']);
    expect(xml.match(/<text:deletion>/gu)).toHaveLength(count);
    for (const draft of [original.document, labSchema.nodeFromJSON(original.document.toJSON()), importODT(output.bytes, labSchema).document]) {
      const changes = findTrackedSuggestions(draft);
      expect(changes).toHaveLength(count);
      if (!bold) expect(changes[0]).toMatchObject({
        type: 'structure', paragraphBoundary: 'join', paragraphBoundaryCount: 2,
        replacedText: 'old cover.\nDiscard the duplicate.\nRemove the labels and keep the ',
      });
      const accepted = resolveTrackedDocument(draft, 'accept');
      expect(accepted.content.map(node => node.textContent)).toEqual(['Keep the ledger.', 'Closing note.']);
      const rejected = resolveTrackedDocument(draft, 'reject');
      expect(rejected.content.map(node => node.textContent)).toEqual([
        'Keep the old cover.', 'Discard the duplicate.', 'Remove the labels and keep the ledger.', 'Closing note.',
      ]);
      expect(rejected.child(1).child(0).marks.some(mark => mark.type.name === 'strong')).toBe(bold);
      expect(findTrackedSuggestions(accepted)).toHaveLength(0);
      expect(findTrackedSuggestions(rejected)).toHaveLength(0);
    }
  });

  it.each([false, true])('keeps later typing out of a grouped deletion with tracking %s', enabled => {
    const source = readFileSync(new URL('./fixtures/native-odt/mixed-paragraph-deletion.odt', import.meta.url));
    const imported = importODT(source, labSchema);
    const editor = createEditor({ schema: labKit.schema, plugins: labKit.plugins, content: imported.document.toJSON() });
    const [original] = findTrackedSuggestions(editor.state.doc);
    toggleTrackedChanges(editor, enabled);
    selectText(editor, [1, 0], 'Discard '.length);
    expect(toggleMark(editor, 'strong')).toBe(true);
    expect(insertText(editor, 'signed ')).toBe(true);
    const pending = findTrackedSuggestions(editor.state.doc);
    expect(pending.find(change => change.id === original!.id)?.replacedText).toBe(original!.replacedText);
    const accepted = resolveTrackedSuggestion(editor.state.doc, original!.id, 'accept');
    expect(accepted.child(0).textContent).toBe('Keep the signed ledger.');
    expect(accepted.child(0).content.find(node => node.text === 'signed ')?.marks.some(mark => mark.type.name === 'strong')).toBe(true);
    if (enabled) expect(findTrackedSuggestions(accepted)).toMatchObject([{ type: 'insert', fullText: 'signed ' }]);
    else expect(findTrackedSuggestions(accepted)).toHaveLength(0);
    const output = exportODT(editor.state.doc);
    expect(output.issues.map(issue => issue.code)).toContain('odt-revision-split');
    expect(resolveTrackedDocument(importODT(output.bytes, labSchema).document, 'accept').child(0).textContent)
      .toBe('Keep the signed ledger.');
    editor.destroy();
  });

  it('retains Writer’s grouped splits through JSON and a native ODT region', () => {
    const source = readFileSync(new URL('./fixtures/native-odt/grouped-paragraph-revisions.odt', import.meta.url));
    const original = importODT(source, labSchema);
    expect(original.issues.map(issue => issue.code)).not.toContain('odt-revision-projected');
    const archived = exportODT(original.document);
    expect(archived.issues.map(issue => issue.code)).not.toContain('odt-revision-split');
    const xml = new TextDecoder().decode(unzipSync(archived.bytes)['content.xml']);
    expect(xml.match(/<text:insertion>/gu)).toHaveLength(1);
    for (const copy of [original.document, labSchema.nodeFromJSON(original.document.toJSON()), importODT(archived.bytes, labSchema).document]) {
      const review = findTrackedSuggestions(copy);
      expect(review).toHaveLength(3);
      expect(review[0]).toMatchObject({ paragraphBoundary: 'split', paragraphBoundaryCount: 2, user: { name: 'Local reviewer' } });
      expect(resolveTrackedSuggestion(copy, review[0]!.id, 'accept').content.map(node => node.textContent))
        .toEqual(['Alpha ', '', 'Beta', 'Archive the labels. ', 'Keep the log. ', 'Close the record.']);
      const rejected = resolveTrackedSuggestion(copy, review[0]!.id, 'reject');
      expect(rejected.content.map(node => node.textContent)).toEqual(['Alpha Beta', 'Archive the labels. ', 'Keep the log. ', 'Close the record.']);
      expect(findTrackedSuggestions(rejected).map(change => change.paragraphBoundary)).toEqual(['join', 'join']);
    }
    const content = [...original.document.content];
    content.splice(2, 0, labSchema.node('paragraph', {}, [labSchema.text('An unrelated paragraph.')]));
    expect(() => validateTrackedDocument(original.document.copy(content))).toThrow(/pair adjacent paragraphs/);
  });

  it('protects later interior text when a grouped split is exported to ODT', () => {
    const source = readFileSync(new URL('./fixtures/native-odt/grouped-paragraph-revisions.odt', import.meta.url));
    const { document } = importODT(source, labSchema);
    const content = [...document.content];
    content[1] = content[1]!.copy([labSchema.text('Saved ')]);
    const edited = document.copy(content);
    const grouped = findTrackedSuggestions(edited)[0]!;
    expect(resolveTrackedSuggestion(edited, grouped.id, 'reject').child(0).textContent).toBe('Alpha Saved Beta');
    const exported = exportODT(edited);
    expect(exported.issues.map(issue => issue.code)).toContain('odt-revision-split');
    const reopened = importODT(exported.bytes, labSchema).document;
    expect(findTrackedSuggestions(reopened).map(change => change.paragraphBoundary)).toEqual(['split', 'split', 'join', 'join']);
    expect(resolveTrackedDocument(reopened, 'reject').child(0).textContent).toBe('Alpha Saved Beta');
  });

  it('keeps native Writer text and all of its paragraph breaks in one decision', () => {
    const fixture = readFileSync(new URL('./fixtures/native-odt/mixed-paragraph-insertion.odt', import.meta.url));
    const { document, issues } = importODT(fixture, labSchema);
    expect(issues.map(issue => issue.code)).not.toContain('odt-revision-projected');
    const exported = exportODT(document);
    expect(exported.issues.map(issue => issue.code)).not.toContain('odt-revision-split');
    const xml = new TextDecoder().decode(unzipSync(exported.bytes)['content.xml']);
    expect(xml.match(/<text:insertion>/gu)).toHaveLength(1);
    for (const draft of [document, labSchema.nodeFromJSON(document.toJSON()), importODT(exported.bytes, labSchema).document]) {
      expect(findTrackedSuggestions(draft)).toMatchObject([{
        type: 'structure', paragraphBoundary: 'split', paragraphBoundaryCount: 2, fullText: 'Writer addition.',
      }]);
      expect(resolveTrackedDocument(draft, 'accept').content.map(node => node.textContent)).toEqual(['Alpha ', 'Writer addition.', 'Beta']);
      expect(resolveTrackedDocument(draft, 'reject').content.map(node => node.textContent)).toEqual(['Alpha Beta']);
    }
    const children = [...document.content];
    const marked = children[1]!.child(0);
    children[1] = children[1]!.copy([marked.withText('Writer '), labSchema.text('Saved '), marked.withText('addition.')]);
    const edited = document.copy(children);
    const split = exportODT(edited);
    expect(split.issues.map(issue => issue.code)).toContain('odt-revision-split');
    for (const draft of [edited, importODT(split.bytes, labSchema).document]) {
      expect(resolveTrackedDocument(draft, 'reject').content.map(node => node.textContent)).toEqual(['Alpha Saved Beta']);
    }
    const unrelated = document.copy([...document.content, labSchema.node('paragraph', {}, [marked.withText('Outside the group')])]);
    expect(() => validateTrackedDocument(unrelated)).toThrow(/within the reviewed paragraphs/);
  });

  it('round trips partial endpoint inserts and a manual break in one Writer region', () => {
    const source = testODT('<t:tracked-changes><t:changed-region t:id="one"><t:insertion>'
      + '<o:change-info><dc:creator>Ada</dc:creator><dc:date>2026-11-29T20:00:00Z</dc:date></o:change-info>'
      + '</t:insertion></t:changed-region></t:tracked-changes><t:p>Start<t:change-start t:change-id="one"/> first</t:p>'
      + '<t:p>Middle<t:line-break/>line</t:p><t:p>last <t:change-end t:change-id="one"/>Finish</t:p>');
    const imported = importODT(source, labSchema);
    expect(imported.issues.map(issue => issue.code)).not.toContain('odt-revision-projected');
    const result = exportODT(imported.document);
    expect(result.issues.map(issue => issue.code)).not.toContain('odt-revision-split');
    for (const draft of [imported.document, importODT(result.bytes, labSchema).document]) {
      expect(findTrackedSuggestions(draft)).toMatchObject([{
        paragraphBoundary: 'split', paragraphBoundaryCount: 2, fullText: ' first\nMiddle\nline\nlast ',
      }]);
      const accepted = resolveTrackedDocument(draft, 'accept');
      expect(accepted.content.map(node => node.textContent)).toEqual(['Start first', 'Middleline', 'last Finish']);
      expect(accepted.child(1).content.filter(node => node.type.name === 'hard_break')).toHaveLength(1);
      expect(resolveTrackedDocument(draft, 'reject').content.map(node => node.textContent)).toEqual(['StartFinish']);
    }
  });

  it.each([[false, false], [true, false], [false, true], [true, true]])('keeps interior typing independent with tracking %s and bold %s', (enabled, bold) => {
    const input = readFileSync(new URL('./fixtures/native-odt/mixed-paragraph-insertion.odt', import.meta.url));
    const imported = importODT(input, labSchema);
    const editor = createEditor({ schema: labKit.schema, plugins: labKit.plugins, content: imported.document.toJSON() });
    const [original] = findTrackedSuggestions(editor.state.doc);
    toggleTrackedChanges(editor, enabled);
    selectText(editor, [1, 0], 7);
    if (bold) expect(toggleMark(editor, 'strong')).toBe(true);
    expect(insertText(editor, 'Saved ')).toBe(true);
    const suggestions = findTrackedSuggestions(editor.state.doc);
    expect(suggestions.find(change => change.id === original!.id)?.fullText).toBe('Writer addition.');
    const rejected = resolveTrackedSuggestion(editor.state.doc, original!.id, 'reject');
    expect(rejected.textContent).toBe('Alpha Saved Beta');
    expect(rejected.child(0).content.find(node => node.text === 'Saved ')?.marks.some(mark => mark.type.name === 'strong')).toBe(bold);
    if (enabled) expect(findTrackedSuggestions(rejected)).toMatchObject([{ type: 'insert', fullText: 'Saved ' }]);
    else expect(findTrackedSuggestions(rejected)).toHaveLength(0);
    editor.destroy();
  });

  it('reports a grouped range crossing an unsupported inline element', () => {
    const document = testODT('<t:tracked-changes><t:changed-region t:id="one"><t:insertion>'
      + '<o:change-info><dc:creator>Ada</dc:creator><dc:date>2026-11-29T20:00:00Z</dc:date></o:change-info>'
      + '</t:insertion></t:changed-region></t:tracked-changes><t:p>Start<t:change-start t:change-id="one"/></t:p>'
      + '<t:p>Native inserted text<t:soft-page-break/></t:p><t:p><t:change-end t:change-id="one"/>Finish</t:p>');
    const imported = importODT(document, labSchema);
    expect(imported.issues.map(issue => issue.code)).toContain('odt-revision-projected');
    expect(findTrackedSuggestions(imported.document)).toHaveLength(0);
    expect(imported.document.content.map(node => node.textContent)).toEqual(['Start', 'Native inserted text', 'Finish']);
  });

  it('keeps native manual line-break decisions portable between Word and Writer', () => {
    const changes = (document: Node) => findTrackedSuggestions(document).map(change => [
      change.user.name, change.insertedNodes?.[0]?.type, change.deletedNodes?.[0]?.type,
    ]);
    const breaks = (document: Node) => [document.child(1), document.child(2)]
      .map(paragraph => paragraph.content.filter(node => node.type.name === 'hard_break').length);
    const expected = [['Mina Park', 'hard_break', undefined], ['Mina Park', undefined, 'hard_break']];
    for (const input of ['docx', 'odt'] as const) {
      const source = readFileSync(new URL(`./fixtures/native-${input}/break-revisions.${input}`, import.meta.url));
      const { document } = importLab(source, input);
      expect(document.child(0).type.name).toBe('heading');
      expect(changes(document)).toEqual(expected);
      expect(breaks(document)).toEqual([1, 1]);
      for (const output of ['odt', 'docx'] as const) {
        const reopened = importLab(exportLab(document, output).bytes, output).document;
        expect(reopened.child(0).type.name).toBe('heading');
        const accepted = resolveTrackedDocument(reopened, 'accept');
        const rejected = resolveTrackedDocument(reopened, 'reject');
        expect(changes(reopened)).toEqual(expected);
        expect(breaks(accepted)).toEqual([1, 0]);
        expect(breaks(rejected)).toEqual([0, 1]);
        for (const result of [accepted, rejected]) {
          expect(result.child(1).textContent).toBe('Inspect labels: two samples.');
          expect(result.child(2).textContent).toBe('Archive the labels. Keep the log.');
        }
      }
    }
  });

  it('keeps four native Writer text decisions attached to list items and cells through Word and Writer conversion', () => {
    const { document, issues } = importODT(readFileSync(nestedWriterRevisions), labSchema);
    const signature = (value: Node) => findTrackedSuggestions(value).map(suggestion => [
      suggestion.type, suggestion.type === 'insert' ? suggestion.text : suggestion.replacedText, suggestion.user.name,
    ]);
    const expected = [
      ['insert', 'sterile ', 'Mina Park'], ['delete', 'outdated ', 'Mina Park'],
      ['insert', 'worn ', 'Mina Park'], ['delete', 'old ', 'Mina Park'],
    ];
    expect(signature(document)).toEqual(expected);
    expect(issues).not.toContainEqual(expect.objectContaining({ code: 'odt-revision-projected' }));
    expect(find(document, 'ordered_list')).toHaveLength(1);
    expect(find(document, 'table')).toHaveLength(1);
    const text = (value: Node, types: string[]) => types.map(type => find(value, type).map(node => node.textContent));
    const types = ['list_item', 'table_cell'];
    const accepted = [['Inspect sterile bottles.', 'Keep the checklist.'], ['Task', 'Status', 'Replace worn seals.', 'Keep the log.']];
    const rejected = [['Inspect bottles.', 'Keep the outdated checklist.'], ['Task', 'Status', 'Replace seals.', 'Keep the old log.']];
    for (const format of ['odt', 'docx'] as const) {
      const reopened = importLab(exportLab(document, format).bytes, format).document;
      expect(signature(reopened)).toEqual(expected);
      expect(text(resolveTrackedDocument(reopened, 'accept'), types)).toEqual(accepted);
      expect(text(resolveTrackedDocument(reopened, 'reject'), types)).toEqual(rejected);
      expect(find(reopened, 'text').filter(node => ['sterile ', 'worn '].includes(node.text ?? '')).map(node =>
        node.marks.some(mark => mark.type.name === 'strong'))).toEqual([true, true]);
    }
  });

  it('keeps repeated Writer rows and cells as current text without copying a pending edit into several locations', () => {
    const info = '<o:change-info><dc:creator>Reviewer</dc:creator><dc:date>2026-11-01T09:00:00Z</dc:date></o:change-info>';
    const source = testODT(`<t:tracked-changes><t:changed-region t:id="d"><t:deletion>${info}<t:p>Removed.</t:p></t:deletion></t:changed-region>`
      + `<t:changed-region t:id="i"><t:insertion>${info}</t:insertion></t:changed-region></t:tracked-changes>`
      + '<table:table><table:table-row table:number-rows-repeated="2"><table:table-cell>'
      + '<t:p>Keep<t:change t:change-id="d"/> this.</t:p></table:table-cell></table:table-row></table:table>'
      + '<table:table><table:table-row><table:table-cell table:number-columns-repeated="2">'
      + '<t:p><t:change-start t:change-id="i"/>Accepted<t:change-end t:change-id="i"/> text.</t:p>'
      + '</table:table-cell></table:table-row></table:table>');
    const { document, issues } = importODT(source, labSchema);
    expect(find(document, 'table_cell').map(cell => cell.textContent)).toEqual(['Keep this.', 'Keep this.', 'Accepted text.', 'Accepted text.']);
    expect(findTrackedSuggestions(document)).toEqual([]);
    expect(issues).toContainEqual(expect.objectContaining({ code: 'odt-revision-projected' }));
  });

  it('retains native inserted and deleted text as independent decisions with author, whitespace and styling', () => {
    const source = readFileSync(writerRevisions);
    const imported = importODT(source, labSchema);
    const [insertion, deletion] = findTrackedSuggestions(imported.document);
    expect(insertion).toMatchObject({ type: 'insert', text: 'sealed, ', user: { name: 'Mina Park' } });
    expect(deletion).toMatchObject({ type: 'delete', replacedText: 'old ', user: { name: 'Mina Park' } });
    expect(find(imported.document, 'text').find(node => node.text === 'sealed, ')?.marks.map(mark => mark.type.name)).toContain('strong');
    expect(resolveTrackedDocument(imported.document, 'accept').textContent).toContain('Keep the sealed, chilled bottles and the labels.');
    expect(resolveTrackedDocument(imported.document, 'reject').textContent).toContain('Keep the chilled bottles and the old labels.');
    expect(() => exportLab(imported.document, 'html')).toThrow(/Accept or reject/);
    const word = importLab(exportLab(imported.document, 'docx').bytes, 'docx').document;
    expect(findTrackedSuggestions(word).map(suggestion => [suggestion.type, suggestion.text, suggestion.replacedText])).toEqual(
      findTrackedSuggestions(imported.document).map(suggestion => [suggestion.type, suggestion.text, suggestion.replacedText]));
    const json = importLab(exportLab(imported.document, 'json').bytes, 'json').document;
    expect(findTrackedSuggestions(json)).toEqual(findTrackedSuggestions(imported.document));
    const exported = exportODT(imported.document);
    const reopened = importODT(exported.bytes, labSchema);
    expect(findTrackedSuggestions(reopened.document)).toEqual(findTrackedSuggestions(imported.document));
    expect(find(reopened.document, 'text').filter(node => node.marks.some(mark => mark.type.name === 'tracked_change')).map(node => node.text)).toEqual(['sealed, ', 'old ']);
    const plain = importODT(source, new Schema(StarterKit.schema));
    expect(plain.document.textContent).toContain('Keep the sealed, chilled bottles and the labels.');
    expect(plain.document.textContent).not.toContain('old labels');
    expect(plain.issues).toContainEqual(expect.objectContaining({ code: 'odt-revision-schema' }));
  });

  it('never restores an unsupported or multiply bound deleted region into visible text', () => {
    const info = '<o:change-info><dc:creator>Reviewer</dc:creator><dc:date>2026-11-01T09:00:00Z</dc:date></o:change-info>';
    const source = testODT(`<t:tracked-changes><t:changed-region t:id="d"><t:deletion>${info}<t:p>Removed.</t:p></t:deletion></t:changed-region>`
      + `<t:changed-region t:id="i"><t:insertion>${info}</t:insertion></t:changed-region></t:tracked-changes>`
      + '<t:p>Live<t:change t:change-id="d"/><t:change-start t:change-id="i"/></t:p>'
      + '<t:p> text<t:change-end t:change-id="i"/><t:change t:change-id="d"/></t:p>');
    const { document, issues } = importODT(source, labSchema);
    expect(document.content.slice(0, 2).map(node => node.textContent)).toEqual(['Live', ' text']);
    expect(findTrackedSuggestions(document)).toMatchObject([{ paragraphBoundary: 'split', fullText: ' text' }]);
    expect(resolveTrackedDocument(document, 'reject').textContent).toBe('Live');
    expect(issues).toContainEqual(expect.objectContaining({ code: 'odt-revision-projected' }));
  });

  it('keeps a heading on both review branches and requires a decision for nested Fountain changes', () => {
    const source = testODT('<t:tracked-changes><t:changed-region t:id="d"><t:deletion>'
      + '<o:change-info><dc:creator>Reviewer</dc:creator><dc:date>2026-11-01T09:00:00Z</dc:date></o:change-info>'
      + '<t:h t:outline-level="2">Draft </t:h></t:deletion></t:changed-region></t:tracked-changes>'
      + '<t:h t:outline-level="2"><t:change t:change-id="d"/>Conclusions</t:h>');
    const { document } = importODT(source, labSchema);
    const reopened = importODT(exportODT(document).bytes, labSchema).document;
    expect(resolveTrackedDocument(reopened, 'reject').content[0]).toMatchObject({ type: { name: 'heading' }, attrs: { level: 2 }, textContent: 'Draft Conclusions' });
    const nested = document.copy([labSchema.node('blockquote', {}, [document.content[0]!])]);
    expect(() => exportODT(nested)).toThrow(/Review pending formatting, structural, nested or overlapping suggestions/);
  });
  it('recovers the LibreOffice-authored fixture in pure Node and reopens its Word conversion', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const source = readFileSync(fixture);
    const result = importODT(source, labSchema);
    expect(find(result.document, 'heading').map(node => node.textContent)).toEqual(['Sampling protocol', 'Observations']);
    const leaves = find(result.document, 'text');
    expect(leaves.find(node => node.text === 'upstream station')?.marks.map(mark => mark.type.name)).toContain('strong');
    expect(leaves.find(node => node.text === 'rising discharge')?.marks.map(mark => mark.type.name)).toContain('em');
    expect(leaves.find(node => node.text === '2')?.marks.map(mark => mark.type.name)).toContain('superscript');
    expect(find(result.document, 'ordered_list')[0]?.attrs.start).toBe(3);
    expect(find(result.document, 'table_header')[0]?.attrs.colspan).toBe(2);
    expect(find(result.document, 'table')[0]?.attrs.preferredWidth).toEqual({ unit: 'pt', value: 139.5 });
    expect(find(result.document, 'table')[0]?.attrs.layout).toBe('fixed');
    const [image] = labImages(result.document);
    expect(image?.alt).toBe('Discharge rose over five readings');
    const bytes = unzipSync(source);
    const picture = Object.keys(bytes).find(name => name.startsWith('Pictures/') && name.endsWith('.png'))!;
    expect(Buffer.from(image!.source.split(',')[1]!, 'base64')).toEqual(Buffer.from(bytes[picture]!));
    const word = importLab(exportLab(result.document, 'docx').bytes, 'docx').document;
    expect(word.textContent).toContain('The readings are ready for review.');
    expect(find(word, 'ordered_list')[0]?.attrs.start).toBe(3);
    expect(find(word, 'table_header')[0]?.attrs.colspan).toBe(2);
    expect(find(word, 'table')[0]?.attrs.preferredWidth).toMatchObject({ unit: 'pt', value: 139.5 });
    expect(find(word, 'text').find(node => node.text === '2')?.marks.map(mark => mark.type.name)).toContain('superscript');
    expect(labImages(word)[0]?.alt).toBe(image?.alt);
  });

  it('reads namespace-qualified text and refuses encrypted, unsafe and oversized ODT content', () => {
    const result = importODT(testODT('<t:p>A<t:s t:c="2"/>B<t:line-break/>C</t:p><t:p><g:frame><g:image x:href="https://example.invalid/no.png"/></g:frame></t:p>'), labSchema);
    expect(result.document.textContent).toContain('A  B');
    expect(find(result.document, 'hard_break')).toHaveLength(1);
    expect(labImages(result.document)).toHaveLength(0);
    expect(result.issues.map(issue => issue.code)).toContain('odt-media-omitted');
    expect(() => importODT(testODT('<t:p>Text</t:p>', '<m:file-entry m:full-path="styles.xml"><m:encryption-data/></m:file-entry>'), labSchema)).toThrow('Encrypted ODT');
    expect(() => importODT(testODT('<t:p>A<t:s t:c="4294967295"/>B</t:p>'), labSchema)).toThrow('repetition');
    const { mimetype, ...parts } = unzipSync(testODT('<t:p>Text</t:p>'));
    expect(() => importODT(zipSync({ mimetype: [mimetype!, { level: 0 }], ...parts, '../outside.xml': strToU8('unsafe') }), labSchema)).toThrow('archive path');
  });

  it('writes native Writer paragraphs, lists, table headers, and a byte-identical package image', () => {
    const original = readFileSync(fixture);
    const { document } = importODT(original, labSchema);
    const last = document.child(document.childCount - 1);
    const edit = last.copy([...last.content, labSchema.text(' Checked by Mina.')]);
    const draft = document.copy([...document.content.slice(0, -1), edit]);
    const result = exportODT(draft);
    const archive = unzipSync(result.bytes);
    const originalParts = unzipSync(original);
    const picture = Object.keys(originalParts).find(name => name.startsWith('Pictures/') && name.endsWith('.png'))!;
    expect(Object.keys(archive)[0]).toBe('mimetype');
    expect(archive['Pictures/Image1.png']).toEqual(originalParts[picture]);
    const content = new TextDecoder().decode(archive['content.xml']);
    expect(content).toContain('<text:list-item text:start-value="3">');
    expect(content).toContain('<table:table-header-rows>');
    expect(content).toContain('<table:covered-table-cell/>');
    expect(content).not.toContain('data:image');
    const reopened = importODT(result.bytes, labSchema).document;
    expect(reopened.textContent).toContain('The readings are ready for review. Checked by Mina.');
    expect(find(reopened, 'ordered_list')[0]?.attrs.start).toBe(3);
    expect(find(reopened, 'table_header')[0]?.attrs.colspan).toBe(2);
    expect(find(reopened, 'table')[0]?.attrs.preferredWidth).toEqual({ unit: 'pt', value: 139.5 });
    expect(find(reopened, 'table')[0]?.attrs.placement).toBe('left');
    expect(document.attrs.pageSettings).toMatchObject({ unit: 'pt', marginTop: 28.346, marginLeft: 56.693 });
    expect(reopened.attrs.pageSettings).toEqual(document.attrs.pageSettings);
    expect(find(reopened, 'ordered_list')[0]?.attrs.layout).toMatchObject({ indentStart: 35.467, markerOffset: -14.148 });
    const imageLayout = find(document, 'image_super')[0]?.attrs.imageLayout;
    expect(imageLayout).toMatchObject({ unit: 'pt', spacingAfter: expect.any(Number) });
    expect(find(reopened, 'image_super')[0]?.attrs.imageLayout).toEqual(imageLayout);
    expect(find(reopened, 'text').find(node => node.text === '2')?.marks.map(mark => mark.type.name)).toContain('superscript');
    expect(labImages(reopened)).toEqual(labImages(document));
  });

  it('retains repeated edge spaces, nested list types, vertical spans, and an inline image without fetching remote media', () => {
    const { document } = importODT(readFileSync(fixture), labSchema);
    const [image] = find(document, 'image_super');
    const node = labSchema.node.bind(labSchema);
    const p = (value: string) => node('paragraph', {}, [labSchema.text(value)]);
    const cell = (value: string, rowspan = 1) => node('table_cell', { rowspan }, [p(value)]);
    const row = (...cells: Node[]) => node('table_row', {}, cells);
    const draft = node('doc', {}, [
      p('  A  B  '),
      node('ordered_list', { start: 3 }, [node('list_item', {}, [p('Parent'),
        node('bullet_list', {}, [node('list_item', {}, [p('Child')])])])]),
      node('table', {}, [row(cell('A', 2), cell('B')), row(cell('C'))]),
      node('paragraph', {}, [node('inline_image', { src: image!.attrs.src, alt: 'Inline chart' })]),
      node('image_super', { src: 'https://example.invalid/remote.png', alt: 'Remote photo' }),
    ]);
    const result = exportODT(draft);
    const reopened = importODT(result.bytes, labSchema).document;
    expect(reopened.child(0).textContent).toBe('  A  B  ');
    expect(find(reopened, 'ordered_list')[0]?.attrs.start).toBe(3);
    expect(find(reopened, 'bullet_list')[0]?.textContent).toBe('Child');
    expect(find(reopened, 'table_cell')[0]?.attrs.rowspan).toBe(2);
    expect(find(reopened, 'inline_image')[0]?.attrs.alt).toBe('Inline chart');
    expect(reopened.textContent).toContain('Remote photo');
    expect(result.issues.map(issue => issue.code)).toContain('odt-image-omitted');
    expect(new TextDecoder().decode(unzipSync(result.bytes)['content.xml'])).not.toContain('example.invalid');
  });

  it('imports genuine Writer formula objects and writes edited TeX into a native ODF formula part', () => {
    const { document } = importODT(readFileSync(writerFormulas), labSchema);
    const [inline] = find(document, 'inline_math');
    const [block] = find(document, 'math_block');
    expect(inline?.attrs).toMatchObject({ latex: String.raw`\sqrt{n}`, ariaLabel: 'Square root of sample size',
      expression: { type: 'radical', body: { type: 'text', value: 'n' } } });
    expect(block?.attrs).toMatchObject({ latex: String.raw`\frac{3}{5}`, ariaLabel: 'Working ratio',
      expression: { type: 'fraction', numerator: { type: 'text', value: '3' }, denominator: { type: 'text', value: '5' } } });
    const latex = String.raw`\frac{7}{11}`;
    const edited = document.copy(document.content.map(node => node === block ? node.withAttrs({ ...node.attrs, latex, expression: undefined }) : node));
    const fallback = exportODT(edited);
    expect(fallback.issues.some(issue => issue.code === 'odt-math-source')).toBe(true);
    expect(importODT(fallback.bytes, labSchema).document.textContent).toContain(latex);
    const exported = exportLab(edited, 'odt');
    const archive = unzipSync(exported.bytes);
    const math = new TextDecoder().decode(archive['Formula2/content.xml']);
    expect(math).toMatch(/<mfrac><mn(?: [^>]*)?>7<\/mn><mn(?: [^>]*)?>11<\/mn><\/mfrac>/);
    expect(math).toContain(`<annotation encoding="application/x-tex">${latex}</annotation>`);
    const reopened = importODT(exported.bytes, labSchema).document;
    expect(find(reopened, 'math_block')[0]?.attrs).toMatchObject({ latex, ariaLabel: 'Working ratio' });
    expect(find(reopened, 'inline_math')[0]?.attrs.latex).toBe(String.raw`\sqrt{n}`);
  });

  it('uses a readable fallback for a declared formula part containing a forbidden entity declaration', () => {
    const archive = unzipSync(readFileSync(writerFormulas));
    const mimetype = archive.mimetype!;
    delete archive.mimetype;
    archive['Object 2/content.xml'] = strToU8('<!DOCTYPE math [<!ENTITY test SYSTEM "https://example.invalid/formula">]><math>&test;</math>');
    const result = importODT(zipSync({ mimetype: [mimetype, { level: 0 }], ...archive }), labSchema);
    expect(find(result.document, 'inline_math')).toHaveLength(1);
    expect(find(result.document, 'math_block')).toHaveLength(0);
    expect(result.document.textContent).toContain('Working ratio');
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'odt-formula-unavailable', sourcePart: 'Object 2/content.xml' }));
  });

  it('keeps Writer footnote bodies, styling and repeated anchors linked through a native ODT round trip', () => {
    const source = readFileSync(writerNotes);
    const { document, issues } = importODT(source, labSchema);
    expect(issues.some(issue => issue.code.startsWith('odt-footnote'))).toBe(false);
    expect(find(document, 'footnote_reference').map(note => note.attrs.id)).toEqual(['ftn0', 'ftn1', 'ftn0']);
    const definitions = find(document, 'footnote_definition');
    expect(definitions.map(node => [node.attrs.id, node.childCount])).toEqual([['ftn0', 2], ['ftn1', 1]]);
    expect(find(definitions[0]!, 'text').find(node => node.text === 'Field protocol.')?.marks.some(mark => mark.type.name === 'em')).toBe(true);
    const definition = definitions[0]!;
    const last = definition.child(1);
    const editedNote = definition.copy([definition.child(0), last.copy([...last.content, labSchema.text(' Verified in Fountain.')])]);
    const draft = document.copy(document.content.map(node => node === definition ? editedNote : node));
    const exported = exportODT(draft);
    const content = new TextDecoder().decode(unzipSync(exported.bytes)['content.xml']);
    expect(content.match(/<text:note text:note-class="footnote"/g)).toHaveLength(2);
    expect(content).toContain('<text:note-ref text:note-class="footnote" text:reference-format="text" text:ref-name="ftn0">1</text:note-ref>');
    expect(content).toContain('Verified in Fountain.');
    const reopened = importODT(exported.bytes, labSchema).document;
    expect(find(reopened, 'footnote_reference').map(note => note.attrs.id)).toEqual(['ftn0', 'ftn1', 'ftn0']);
    expect(find(reopened, 'footnote_definition')[0]?.child(1).textContent).toBe('Bottle blanks were kept on ice. Verified in Fountain.');
    expect(() => exportODT(draft.copy(draft.content.filter(node => node !== editedNote)))).toThrow('Footnote reference ftn0 has no definition');
    const flat = importODT(source, new Schema(StarterKit.schema));
    expect(flat.document.textContent).toContain('Bottle blanks were kept on ice.');
    expect(flat.issues).toContainEqual(expect.objectContaining({ code: 'odt-note-projected-as-text' }));
  });

  it('keeps unsupported endnote bodies and cached page reference values readable', () => {
    const result = importODT(testODT(`<t:p>Main<t:note t:id="end" t:note-class="endnote"><t:note-citation>i</t:note-citation><t:note-body><t:p>Endnote text.</t:p></t:note-body></t:note>.</t:p>
      <t:p>See page <t:note-ref t:note-class="endnote" t:reference-format="page" t:ref-name="end">4</t:note-ref>.</t:p>`), labSchema);
    expect(find(result.document, 'footnote_definition')).toHaveLength(0);
    expect(result.document.content.map(node => node.textContent)).toEqual(['Maini.', 'See page 4.', 'Endnote i', 'Endnote text.']);
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['odt-note-projected-as-text', 'odt-note-field-projected-as-text']));
  });

  it('retains native Writer header variants and dynamic page fields in the master page', () => {
    const { document, issues } = importODT(readFileSync(writerHeaders), labSchema);
    expect(issues.map(issue => issue.code)).not.toContain('odt-master-content-omitted');
    const headers = find(document, 'page_header');
    expect(headers.map(node => [node.attrs.variant, node.textContent])).toEqual([
      ['default', 'Field journal'], ['even', 'Field journal | even pages'], ['first', 'Field journal | first page'],
    ]);
    expect(find(document, 'page_footer').map(node => node.attrs.variant)).toEqual(['default', 'first']);
    expect(find(document, 'page_field').map(node => node.attrs.kind)).toEqual(['page-number', 'page-count', 'page-number', 'page-count']);
    expect(find(document, 'page_break')).toHaveLength(2);
    expect(document.attrs.pageSettings).toMatchObject({ headerDistance: 56.693, footerDistance: 56.693, marginTop: 82.721, marginBottom: 82.721 });
    const header = headers[0]!;
    const paragraph = header.child(0);
    const updated = header.copy([paragraph.copy([...paragraph.content, labSchema.text(' | reviewed')])]);
    const draft = document.copy(document.content.map(node => node === header ? updated : node));
    const { bytes } = exportODT(draft);
    const bundle = unzipSync(bytes);
    const styles = new TextDecoder().decode(bundle['styles.xml']);
    expect(styles).toContain('<style:header-left>');
    expect(styles).toContain('<style:header-first>');
    expect(styles).toContain('<style:footer-first>');
    expect(styles).toContain('<text:page-number style:num-format="1" text:select-page="current">');
    expect(styles).toContain('<text:page-count style:num-format="1">');
    expect(new TextDecoder().decode(bundle['content.xml'])).not.toContain('Field journal');
    const reopened = importODT(bytes, labSchema).document;
    expect(find(reopened, 'page_header').map(node => node.textContent)).toEqual(['Field journal | reviewed', 'Field journal | even pages', 'Field journal | first page']);
    expect(find(reopened, 'page_footer')[0]?.textContent).toBe('Page {page} of {pages}');
    expect(reopened.attrs.pageSettings).toEqual(document.attrs.pageSettings);
  });

  it('keeps fixed and offset page fields as readable text', () => {
    const original = unzipSync(readFileSync(writerHeaders));
    const mime = original.mimetype!;
    delete original.mimetype;
    original['styles.xml'] = strToU8(new TextDecoder().decode(original['styles.xml'])
      .replaceAll('text:select-page="current"', 'text:select-page="next"')
      .replaceAll('<text:page-count ', '<text:page-count text:fixed="true" '));
    const result = importODT(zipSync({ mimetype: [mime, { level: 0 }], ...original }), labSchema);
    expect(find(result.document, 'page_field')).toHaveLength(0);
    expect(find(result.document, 'page_footer').map(node => node.textContent)).toEqual(['Page 3 of 3', 'Page 1 of 3']);
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'odt-page-field-projected-as-text' }));
  });

  it('keeps native Writer range and point comments out of body text and reopens them as attached annotations', () => {
    const result = importODT(readFileSync(writerComments), labSchema);
    const [range, point] = result.comments;
    const styledParagraph = (text: string) => ({ type: 'paragraph', content: [
      { text, marks: [{ type: 'font_size', attrs: { size: '10pt' } }] },
    ] });
    expect(range).toMatchObject({ author: { name: 'Mina Park' }, anchor: { status: 'attached', quote: 'stayed cold' },
      comments: [{ content: { type: 'doc', content: [styledParagraph('Can we cite the temperature log?'),
        styledParagraph('Please include the trip date.')] }, createdAt: '2026-09-12T10:30:00.000Z' }] });
    expect(point).toMatchObject({ author: { name: 'Ada Rivera' },
      comments: [{ content: { type: 'doc', content: [styledParagraph('Confirm the count.')] } }] });
    expect(point?.anchor.from).toBe(point?.anchor.to);
    expect(result.document.textContent).not.toContain('temperature log');
    const reopened = importODT(exportODT(result.document, { comments: result.comments }).bytes, labSchema);
    expect(reopened.document.textContent).toBe(result.document.textContent);
    expect(reopened.comments.map(thread => [thread.author.name, thread.anchor, thread.comments[0]?.content])).toEqual(
      result.comments.map(thread => [thread.author.name, thread.anchor, thread.comments[0]?.content]),
    );
  });

  it('keeps a cross-paragraph comment range without treating source private-use text as a boundary', () => {
    const source = testODT('<t:p>\ue0000\ue000 before <o:annotation o:name="r"><t:p>Review both lines.</t:p></o:annotation>first</t:p>'
      + '<t:p>second<o:annotation-end o:name="r"/> after</t:p>');
    const output = importODT(source, labSchema);
    expect(output.document.child(0).textContent).toBe('\ue0000\ue000 before first');
    expect(output.comments[0]?.anchor).toMatchObject({ status: 'attached', quote: 'first\nsecond' });
    const reopened = importODT(exportODT(output.document, { comments: output.comments }).bytes, labSchema);
    expect(reopened.comments[0]?.anchor.quote).toBe('first\nsecond');
  });

  it('preserves formatted Writer comments through DOCX and ODT with their original paragraph boundaries', () => {
    const source = importODT(readFileSync(writerRichComments), labSchema);
    const [thread] = source.comments;
    expect(source.document.textContent).not.toContain('Can we cite');
    expect(thread?.anchor).toMatchObject({ status: 'attached', quote: 'stayed cold' });
    const content = thread?.comments[0]?.content;
    expect(content).toMatchObject({ type: 'doc', content: [
      { type: 'paragraph', content: [
        { text: 'Can we cite ' },
        { text: 'the temperature log', marks: [{ type: 'strong' }, { type: 'underline' }] },
        { text: '?' },
      ] },
      { type: 'paragraph', content: [{ text: 'Use the field copy.' }] },
      { type: 'paragraph', content: [
        { text: 'Please include the ' }, { text: 'trip date', marks: [{ type: 'em' }] }, { text: '.' },
      ] },
    ] });
    for (const format of ['odt', 'docx'] as const) {
      const file = exportLab(source.document, format, undefined, undefined, { comments: source.comments });
      const reopened = importLab(file.bytes, format);
      expect(file.issues).not.toContainEqual(expect.objectContaining({ code: `${format}-comment-format-projected` }));
      expect(reopened.comments).toMatchObject([{ anchor: { quote: 'stayed cold' }, comments: [{ content }] }]);
    }
    const plain = importODT(readFileSync(writerRichComments), new Schema({ ...StarterKit.schema, marks: {} }));
    expect(plain.issues).toContainEqual(expect.objectContaining({ code: 'odt-comment-format-projected' }));
    expect(plain.comments[0]?.comments[0]?.content).toBe('Can we cite the temperature log?\nUse the field copy.\nPlease include the trip date.');
  });

  it('keeps a resolved Writer conversation, named reply and independent point through DOCX and ODT', () => {
    const source = importODT(readFileSync(writerThreads), labSchema);
    const expected = [
      { author: { name: 'Mina Park' }, resolved: true, anchor: { status: 'attached', quote: 'stayed cold' },
        comments: [
          { author: { name: 'Mina Park' }, createdAt: '2026-09-12T10:30:00.000Z' },
          { author: { name: 'Nora Chen' }, content: 'Temperature log attached.', createdAt: '2026-09-12T10:45:00.000Z' },
        ] },
      { author: { name: 'Ada Rivera' }, resolved: false, anchor: { status: 'attached', quote: '' },
        comments: [{ content: 'Confirm the count.' }] },
    ];
    expect(source.comments).toMatchObject(expected);
    expect(source.issues).not.toContainEqual(expect.objectContaining({ code: 'odt-comment-thread-unbound' }));
    for (const format of ['odt', 'docx'] as const) {
      const file = exportLab(source.document, format, undefined, undefined, { comments: source.comments });
      const reopened = importLab(file.bytes, format);
      expect(reopened.comments).toMatchObject(expected);
      expect(reopened.document.textContent).toBe(source.document.textContent);
    }
  });

  it('keeps a native Writer citation as a safe link in both formats with an inert fallback', () => {
    const bytes = readFileSync(writerLinkedComments);
    const source = importODT(bytes, labSchema);
    const content = source.comments[0]!.comments[0]!.content;
    if (typeof content === 'string') throw new Error('Expected a structured comment.');
    expect(content.content?.at(-1)?.content).toMatchObject([
      { text: 'Source: ' },
      { text: 'field temperature log', marks: [{ type: 'link', attrs: { href: 'https://example.com/field-log?day=12&view=review#temperature' } }] },
    ]);
    for (const format of ['odt', 'docx'] as const) {
      const file = exportLab(source.document, format, undefined, undefined, { comments: source.comments });
      expect(importLab(file.bytes, format).comments?.[0]?.comments[0]?.content).toEqual(content);
    }
    const { mimetype, ...files } = unzipSync(bytes);
    files['content.xml'] = strToU8(new TextDecoder().decode(files['content.xml'])
      .replace(/xlink:href="https:\/\/example\.com\/field-log[^"]*"/u, 'xlink:href="file:///opt/review.txt"'));
    const blocked = importODT(zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }), labSchema);
    expect(blocked.issues).toContainEqual(expect.objectContaining({ code: 'odt-comment-format-projected' }));
    expect(JSON.stringify(blocked.comments[0]?.comments[0]?.content)).not.toContain('"link"');
    expect(JSON.stringify(blocked.comments[0]?.comments[0]?.content)).toContain('field temperature log');
  });

  it('keeps conflicting Writer reply links separate and binds only the matching parent and point', () => {
    const source = testODT('<t:p><o:annotation o:name="r" writer:resolved="1"><t:p>Root.</t:p></o:annotation>'
      + 'First<o:annotation-end o:name="r"/><o:annotation writer:parent-name="r"><t:p>Correct reply.</t:p></o:annotation>'
      + ' <o:annotation o:name="s" writer:parent-name="r"><t:p>Different range.</t:p></o:annotation>'
      + 'second<o:annotation-end o:name="s"/><o:annotation writer:parent-name="missing"><t:p>Missing parent.</t:p></o:annotation></t:p>');
    const result = importODT(source, labSchema);
    expect(result.comments.map(thread => [thread.anchor.quote, thread.resolved, thread.comments.map(message => message.content)])).toEqual([
      ['First', true, ['Root.', 'Correct reply.']],
      ['second', false, ['Different range.']],
      ['', false, ['Missing parent.']],
    ]);
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'odt-comment-thread-unbound' }));
  });

  it('writes an annotation only at the selected occurrence of a reused immutable leaf', () => {
    const initial = importODT(readFileSync(writerComments), labSchema).comments[0]!;
    const leaf = labSchema.text('Repeated sentence');
    const paragraph = labSchema.node('paragraph', {}, [leaf]);
    const document = labSchema.node('doc', {}, [paragraph, paragraph]);
    const from = textPointToPosition(document, [1, 0], 0);
    const to = textPointToPosition(document, [1, 0], 8);
    const output = importODT(exportODT(document, { comments: [{ ...initial, anchor: { ...initial.anchor, from, to } }] }).bytes, labSchema);
    expect(output.comments[0]?.anchor).toMatchObject({ from, to, quote: 'Repeated' });
    expect(output.comments).toHaveLength(1);
  });

  it('retains a comment as unplaced when the same native marker projects to repeated table rows', () => {
    const source = testODT('<table:table><table:table-row table:number-rows-repeated="2"><table:table-cell>'
      + '<t:p>Sample<o:annotation><t:p>Check the source.</t:p></o:annotation></t:p>'
      + '</table:table-cell></table:table-row></table:table>');
    const output = importODT(source, labSchema);
    expect(find(output.document, 'table_row')).toHaveLength(2);
    expect(output.comments).toHaveLength(1);
    expect(output.comments[0]?.anchor.status).toBe('orphaned');
    expect(output.issues).toContainEqual(expect.objectContaining({ code: 'odt-comment-unplaced' }));
  });
});
