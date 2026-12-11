import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { makeWriterIndentationODT, makeWriterNumberingODT } from '../fixtures/odt-numbering';

test('keeps modern Writer list markers and separate first and wrapped line positions', async ({ page }, info) => {
  const source = await readFile(resolve('tests/fixtures/native-odt/aligned-checklist.odt'));
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'aligned-checklist.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: aligned-checklist.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const verify = async (surface: typeof editor) => {
    const outer = surface.locator('ol').first();
    const nested = outer.locator('ol');
    await expect(outer).toHaveAttribute('start', '4');
    await expect(nested).toHaveAttribute('start', '2');
    const outerParagraph = outer.locator(':scope > li > p').first();
    expect(await outerParagraph.evaluate(element => getComputedStyle(element, '::before').content)).toContain('upper-roman');
    expect(await outerParagraph.evaluate(element => getComputedStyle(element, '::before').textAlign)).toBe('right');
    expect(await nested.locator('p').first().evaluate(element => getComputedStyle(element, '::before').content)).toContain('lower-alpha');
    const positions = await surface.locator('[data-fountain-text-path]').evaluateAll(elements => {
      const range = document.createRange();
      return elements.map(element => {
        range.selectNodeContents(element);
        return { text: element.textContent, left: range.getBoundingClientRect().left };
      });
    });
    const left = (prefix: string) => positions.find(item => item.text?.startsWith(prefix))!.left;
    const origin = left('Equipment reference.');
    for (const [prefix, points] of [['Field work', 36], ['Prepare the field kit.', 48], ['Check replacement labels.', 36], ['Sort spare labels.', 78]] as const) {
      expect(Math.abs(left(prefix) - origin - points * 4 / 3)).toBeLessThan(0.75);
    }
  };
  await verify(editor);
  await editor.getByText('Sort spare labels.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Confirm the count.');
  await expect(editor.getByText('Sort spare labels. Confirm the count.', { exact: true })).toBeVisible();
  await verify(editor);
  await editor.screenshot({ path: info.outputPath('aligned-checklist-editor.png') });
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  for (const [type, file] of [['odt', 'aligned-export-writer.odt'], ['docx', 'aligned-export-word.docx']] as const) {
    await workspace.getByRole('combobox', { name: 'Export format' }).selectOption(type);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(file));
    await expect(preview.getByText('Sort spare labels. Confirm the count.', { exact: true })).toBeVisible();
    await verify(preview);
  }
});

test('preserves Writer paragraph indents through editing and both office downloads', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'paragraph-indent.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: Buffer.from(makeWriterIndentationODT()),
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: paragraph-indent.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const verify = async (surface: typeof editor) => {
    const first = surface.locator('p').filter({ hasText: 'First line moves inward.' });
    await expect(first).toHaveCSS('margin-inline-start', '48px');
    await expect(first).toHaveCSS('margin-inline-end', '24px');
    await expect(first).toHaveCSS('text-indent', '24px');
    const hanging = surface.locator('p').filter({ hasText: 'The hanging first line starts earlier.' });
    await expect(hanging).toHaveCSS('margin-inline-start', '48px');
    await expect(hanging).toHaveCSS('text-indent', '-24px');
    const reset = surface.locator('p').filter({ hasText: /^An explicit zero clears the inherited start\.$/u });
    await expect(reset).toHaveCSS('margin-inline-start', '0px');
    await expect(reset).toHaveCSS('text-indent', '0px');
    const rtl = surface.locator('p').filter({ hasText: 'Right-to-left continuation.' });
    await expect(rtl).toHaveCSS('direction', 'rtl');
    await expect(rtl).toHaveCSS('margin-right', '48px');
    await expect(rtl).toHaveCSS('margin-left', '24px');
  };
  await verify(editor);
  const line = editor.getByText('First line moves inward.', { exact: true });
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Reviewed.');
  await expect(editor.getByText('First line moves inward. Reviewed.', { exact: true })).toBeVisible();
  await verify(editor);
  await editor.screenshot({ path: info.outputPath('writer-indents-editor.png') });

  const format = workspace.getByRole('combobox', { name: 'Export format' });
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  for (const [type, file] of [['odt', 'paragraph-indent-writer.odt'], ['docx', 'paragraph-indent-word.docx']] as const) {
    await format.selectOption(type);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(file));
    await expect(preview.getByText('First line moves inward. Reviewed.', { exact: true })).toBeVisible();
    await verify(preview);
  }
});

test('keeps Writer continuation and reset numbers visible when editing and exporting', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'sampling-checklist.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: Buffer.from(makeWriterNumberingODT()),
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: sampling-checklist.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const verifyNumbers = async (surface: typeof editor) => {
    await expect(surface.locator('p').filter({ hasText: /^Sampling checklist$/u })).toHaveCSS('margin-inline-start', '24px');
    const lists = surface.locator('ol');
    await expect(lists).toHaveCount(6);
    expect(await lists.evaluateAll(elements => elements.map(element => (element as HTMLOListElement).start))).toEqual([3, 5, 3, 7, 12, 14]);
    // CSSOM reports generated counters as expressions, even when the browser paints the number.
    const markers = await surface.locator('ol > li > p:first-child').evaluateAll(items => items.map(item =>
      getComputedStyle(item, '::before').content.replaceAll('"', '').trim()));
    expect(markers).toHaveLength(9);
    expect(markers.every(marker => marker === 'counter(list-item) .')).toBe(true);
  };
  await verifyNumbers(editor);
  const item = editor.getByText('Store the sample.', { exact: true });
  await item.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Refrigerate it.');
  const updated = 'Store the sample. Refrigerate it.';
  await expect(editor.getByText(updated, { exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(item).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.getByText(updated, { exact: true })).toBeVisible();
  await verifyNumbers(editor);
  await editor.screenshot({ path: info.outputPath('writer-numbering-editor.png') });

  const format = workspace.getByRole('combobox', { name: 'Export format' });
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  for (const [type, file] of [['odt', 'numbering-export-writer.odt'], ['docx', 'numbering-export-word.docx']] as const) {
    await format.selectOption(type);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(file));
    await expect(preview.getByText(updated, { exact: true })).toBeVisible();
    await verifyNumbers(preview);
    await preview.screenshot({ path: info.outputPath(`writer-numbering-reopened-${type}.png`) });
  }
});

test('edits a LibreOffice ODT and reopens both Writer and Word exports', async ({ page }, info) => {
  const source = await readFile(resolve('tests/fixtures/native-odt/creek-monitoring.odt'));
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'creek-monitoring.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: creek-monitoring.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(editor.getByRole('heading', { name: 'Sampling protocol' })).toBeVisible();
  await expect(editor.locator('strong').filter({ hasText: 'upstream station' })).toHaveText('upstream station');
  await expect(editor.locator('ol')).toHaveAttribute('start', '3');
  await expect(editor.getByRole('columnheader', { name: 'Sampling observations' })).toHaveAttribute('colspan', '2');
  const image = editor.getByRole('img', { name: 'Discharge rose over five readings' });
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveJSProperty('naturalWidth', 320);
  await editor.screenshot({ path: info.outputPath('02-imported-editor.png') });

  const text = editor.locator('p').filter({ hasText: 'The readings are ready for review.' });
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Checked by Mina.');
  await expect(text).toHaveText('The readings are ready for review. Checked by Mina.');
  const format = workspace.getByRole('combobox', { name: 'Export format' });
  await expect(format).toHaveValue('odt');
  const original = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download untouched original' }).click();
  expect(await readFile((await (await original).path())!)).toEqual(source);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  for (const extension of ['odt', 'docx']) {
    await format.selectOption(extension);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export' }).click();
    await (await download).saveAs(info.outputPath(`creek-monitoring.converted.${extension}`));
    await expect(preview).toContainText('The readings are ready for review. Checked by Mina.');
    await expect(preview.locator('ol')).toHaveAttribute('start', '3');
    await expect(preview.locator('sup')).toHaveText('2');
    await expect(preview.getByRole('columnheader', { name: 'Sampling observations' })).toHaveAttribute('colspan', '2');
    const reopenedImage = preview.getByRole('img', { name: 'Discharge rose over five readings' });
    await reopenedImage.scrollIntoViewIfNeeded();
    await expect(reopenedImage).toHaveJSProperty('naturalWidth', 320);
    await preview.screenshot({ path: info.outputPath(`03-reopened-${extension}.png`) });
  }
});

test('edits a native Writer fraction and exports editable ODF math', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  // Windows WebKit can reject this disk-backed File before the importer runs.
  // Supply the original fixture bytes so the workflow still exercises ODT conversion.
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'sampling-variance.odt',
    mimeType: 'application/vnd.oasis.opendocument.text',
    buffer: await readFile(resolve('tests/fixtures/native-odt/sampling-variance.odt')),
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: sampling-variance.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const block = editor.locator('[data-fountain-math="block"]');
  await expect(editor.locator('[data-fountain-math="inline"]')).toHaveAttribute('data-latex', String.raw`\sqrt{n}`);
  await expect(block).toHaveAttribute('data-latex', String.raw`\frac{3}{5}`);
  await block.locator('.fountain-math__output').click();
  const latex = String.raw`\frac{7}{11}`;
  const input = block.getByLabel('Edit math source', { exact: true });
  await input.fill(latex);
  await input.press('Control+Enter');
  await expect(block).toHaveAttribute('data-latex', latex);
  await expect(block.locator('.katex')).toBeVisible();
  await editor.screenshot({ path: info.outputPath('math-edited-fountain.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('sampling-variance.edited.odt');
  await (await download).saveAs(path);
  const parts = unzipSync(await readFile(path));
  expect(strFromU8(parts['Formula2/content.xml']!)).toMatch(/<mfrac><mn(?: [^>]*)?>7<\/mn><mn(?: [^>]*)?>11<\/mn><\/mfrac>/);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('[data-fountain-math="block"]')).toHaveAttribute('data-latex', latex);
  await expect(preview.locator('[data-fountain-math="inline"]')).toHaveAttribute('data-latex', String.raw`\sqrt{n}`);
});

test('edits a Writer footnote and keeps its second reference native', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/water-sampling-notes.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: water-sampling-notes.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const first = editor.locator('[data-fountain-footnote-definition="ftn0"]');
  await expect(editor.locator('[data-fountain-footnote-reference="ftn0"]')).toHaveCount(2);
  await expect(first.locator('em').filter({ hasText: 'Field protocol.' })).toBeVisible();
  const body = first.locator('p').filter({ hasText: 'Bottle blanks were kept on ice.' });
  await body.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Verified in Fountain.');
  await expect(body).toHaveText('Bottle blanks were kept on ice. Verified in Fountain.');
  await first.screenshot({ path: info.outputPath('footnote-edited.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('water-sampling-notes.edited.odt');
  await (await download).saveAs(path);
  const content = strFromU8(unzipSync(await readFile(path))['content.xml']!);
  expect(content.match(/<text:note text:note-class="footnote"/g)).toHaveLength(2);
  expect(content).toContain('<text:note-ref text:note-class="footnote" text:reference-format="text" text:ref-name="ftn0">1</text:note-ref>');
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('[data-fountain-footnote-reference="ftn0"]')).toHaveCount(2);
  await expect(preview.locator('[data-fountain-footnote-definition="ftn0"]')).toContainText('Verified in Fountain.');
});

test('edits a running Writer header and retains native page number fields', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/field-journal.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: field-journal.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const header = editor.locator('[data-fountain-page-header="default"] p');
  await expect(header).toHaveText('Field journal');
  await expect(editor.locator('[data-fountain-page-header="first"]')).toContainText('first page');
  await expect(editor.locator('[data-fountain-page-header="even"]')).toContainText('even pages');
  await expect(editor.locator('[data-fountain-page-footer="default"] [data-fountain-page-field]')).toHaveCount(2);
  await header.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' | reviewed');
  await expect(header).toHaveText('Field journal | reviewed');
  await header.screenshot({ path: info.outputPath('running-header-edited.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('field-journal.edited.odt');
  await (await download).saveAs(path);
  const styles = strFromU8(unzipSync(await readFile(path))['styles.xml']!);
  expect(styles).toContain('<style:header-first>');
  expect(styles).toContain('<style:footer-first>');
  expect(styles).toContain('<text:page-number style:num-format="1" text:select-page="current">');
  expect(styles).toContain('<text:page-count style:num-format="1">');
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('[data-fountain-page-header="default"]')).toContainText('Field journal | reviewed');
  await expect(preview.locator('[data-fountain-page-footer="default"] [data-fountain-page-field]')).toHaveCount(2);
});

test('moves a Writer comment anchor with a body edit and reopens native annotations', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/field-review.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: field-review.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const comments = workspace.getByRole('complementary', { name: 'Writer comments', exact: true });
  await expect(comments.getByText('Mina Park', { exact: true })).toBeVisible();
  await expect(comments.getByRole('region', { name: 'Thread by Ada Rivera' }).locator('time')).toHaveCount(0);
  await expect(comments.getByText(/Can we cite the temperature log/)).toBeVisible();
  const anchor = comments.getByRole('button', { name: /inline stayed cold/i });
  await expect(anchor).toBeVisible();
  await editor.locator('p').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor).toContainText('Draft: Field review');
  await expect(editor.locator('[data-fountain-comment-thread="odt-comment-1"]')).toHaveText('stayed cold');
  await anchor.click();
  await comments.screenshot({ path: info.outputPath('writer-review-panel.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('field-review.edited.odt');
  await (await download).saveAs(path);
  const data = strFromU8(unzipSync(await readFile(path))['content.xml']!);
  const nativeName = /<office:annotation office:name="([^"]+)"><dc:creator>Mina Park/.exec(data)?.[1];
  expect(nativeName).toBeTruthy();
  expect(data).toContain(`<office:annotation-end office:name="${nativeName}"/>`);
  const reopened = workspace.getByRole('list', { name: 'Reopened Writer comments' });
  await expect(reopened.getByText(/Mina Park · “stayed cold”/)).toBeVisible();
  await expect(reopened.getByText(/Confirm the count/)).toBeVisible();
});

test('reviews native Writer suggestions and exports both pending edits after undo', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/sample-revisions.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: sample-revisions.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const insertion = review.getByRole('listitem').filter({ hasText: 'Insertion' });
  await expect(review.getByText('2 open suggestions')).toBeVisible();
  await expect(insertion.getByText('Mina Park')).toBeVisible();
  await expect(editor.locator('ins')).toHaveText('sealed,');
  await expect(editor.locator('del')).toHaveText('old');
  await editor.screenshot({ path: info.outputPath('writer-edits-editor.png') });

  await workspace.getByLabel('Export format').selectOption('html');
  await workspace.getByRole('button', { name: 'Check round trip', exact: true }).click();
  await expect(workspace.getByRole('alert')).toHaveText(/Accept or reject the pending suggestions/);
  await workspace.getByLabel('Export format').selectOption('odt');

  await insertion.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(review.getByText('1 open suggestion')).toBeVisible();
  await expect(editor.locator('ins')).toHaveCount(0);
  await expect(editor).toContainText('sealed, chilled');
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(review.getByText('2 open suggestions')).toBeVisible();
  await expect(editor.locator('ins')).toHaveText('sealed,');
  await editor.locator('p').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor).toContainText('Draft: Sample review');
  await expect(review.getByText('2 open suggestions')).toBeVisible();
  await review.screenshot({ path: info.outputPath('writer-edits-panel.png') });

  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('sample-revisions.edited.odt');
  await (await download).saveAs(path);
  const content = strFromU8(unzipSync(await readFile(path))['content.xml']!);
  expect(content).toContain('<text:insertion><office:change-info><dc:creator>Mina Park</dc:creator>');
  expect(content).toContain('<text:deletion><office:change-info><dc:creator>Mina Park</dc:creator>');
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  await expect(preview.locator('ins')).toHaveText('sealed,');
  await expect(preview.locator('del')).toHaveText('old');
});

test('reviews Writer suggestions in a list and table and reopens both office exports', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/nested-revisions.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: nested-revisions.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const list = editor.locator('ol');
  const table = editor.locator('table');
  await expect(review.getByText('4 open suggestions')).toBeVisible();
  await expect(list.locator('ins strong, strong ins')).toHaveText('sterile');
  await expect(list.locator('del')).toHaveText('outdated');
  await expect(table.locator('ins strong, strong ins')).toHaveText('worn');
  await expect(table.locator('del')).toHaveText('old');
  await editor.screenshot({ path: info.outputPath('writer-list-table-revisions.png') });

  const discard = review.getByRole('listitem').filter({ has: page.getByText('old', { exact: true }) });
  await expect(discard).toHaveCount(1);
  await discard.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(review.getByText('3 open suggestions')).toBeVisible();
  await expect(table.locator('del')).toHaveCount(0);
  await expect(table).toContainText('Keep the old log.');
  await expect(list.locator('del')).toHaveText('outdated');
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(review.getByText('4 open suggestions')).toBeVisible();
  await expect(table.locator('del')).toHaveText('old');
  await editor.locator('h1').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Draft: ');
  await expect(editor.locator('h1')).toHaveText('Draft: Dispatch review');

  for (const format of ['odt', 'docx'] as const) {
    await workspace.getByLabel('Export format').selectOption(format);
    const exportFile = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await exportFile).saveAs(info.outputPath(`nested-revisions.edited.${format}`));
    const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
    await expect(preview.locator('ol ins')).toHaveText('sterile');
    await expect(preview.locator('ol del')).toHaveText('outdated');
    await expect(preview.locator('table ins')).toHaveText('worn');
    await expect(preview.locator('table del')).toHaveText('old');
    await preview.screenshot({ path: info.outputPath(`nested-revisions-${format}.png`) });
  }
});

test('reviews native Writer paragraph deletions and keeps later typing when accepted', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles([
    resolve('tests/fixtures/native-odt/mixed-paragraph-deletion.odt'),
    resolve('tests/fixtures/native-odt/styled-paragraph-deletion.odt'),
  ]);
  const workspace = page.getByRole('region', { name: 'Conversion workspace: mixed-paragraph-deletion.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const group = review.getByRole('listitem').filter({ hasText: '2 paragraph joins' });
  const paragraphs = editor.locator('p');
  const pending = ['Keep the old cover.', 'Discard the duplicate.', 'Remove the labels and keep the ledger.', 'Closing note.'];
  await expect(review.getByText('1 open suggestion')).toBeVisible();
  await expect(group).toContainText('Removed: old cover.');
  await expect(paragraphs).toHaveText(pending);
  await expect(editor.locator('del')).toHaveText(['old cover.', 'Discard the duplicate.', 'Remove the labels and keep the']);
  await review.screenshot({ path: info.outputPath('writer-deletion-review.png') });
  const undo = workspace.getByRole('button', { name: 'Undo', exact: true });
  const accept = group.getByRole('button', { name: 'Accept', exact: true });
  await accept.click();
  await expect(paragraphs).toHaveText(['Keep the ledger.', 'Closing note.']);
  await undo.click();
  await group.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(paragraphs).toHaveText(pending);
  await expect(editor.locator('del')).toHaveCount(0);
  await undo.click();
  await expect(editor.locator('del')).toHaveCount(3);

  const download = async (surface: typeof workspace, format: string, file: string) => {
    await surface.getByLabel('Export format').selectOption(format);
    const next = page.waitForEvent('download');
    await surface.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await next).saveAs(info.outputPath(file));
  };
  await download(workspace, 'odt', 'writer-deletion.odt');
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
  await expect(preview.locator('del')).toHaveCount(3);
  await expect(workspace.getByText('odt-revision-split', { exact: true })).toHaveCount(0);
  await download(workspace, 'docx', 'writer-deletion.docx');
  await expect(workspace.getByText('docx-revision-split', { exact: true })).toBeVisible();

  await paragraphs.nth(1).click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 'Discard '.length; i++) await page.keyboard.press('ArrowRight');
  await workspace.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.insertText('signed ');
  await expect(paragraphs.nth(1)).toHaveText('Discard signed the duplicate.');
  await download(workspace, 'odt', 'writer-deletion-edited.odt');
  await expect(workspace.getByText('odt-revision-split', { exact: true })).toBeVisible();
  await accept.click();
  await expect(paragraphs).toHaveText(['Keep the signed ledger.', 'Closing note.']);
  await expect(editor.locator('strong')).toHaveText('signed');

  await page.getByRole('button', { name: 'styled-paragraph-deletion.odt', exact: true }).click();
  const styled = page.getByRole('region', { name: 'Conversion workspace: styled-paragraph-deletion.odt', exact: true });
  const styledReview = styled.getByRole('region', { name: 'Review suggested edits', exact: true });
  const styledEditor = styled.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(styledReview.getByText('3 open suggestions')).toBeVisible();
  await download(styled, 'odt', 'writer-styled-deletion.odt');
  await styledReview.getByRole('button', { name: 'Reject shown', exact: true }).click();
  await expect(styledEditor.locator('p')).toHaveText(pending);
  await expect(styledEditor.locator('strong')).toHaveText('Discard the duplicate.');
});

test('reviews a mixed Writer insertion atomically and keeps text typed inside it independent', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/mixed-paragraph-insertion.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: mixed-paragraph-insertion.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const insertion = review.getByRole('listitem').filter({ hasText: '2 paragraph splits' });
  const paragraphs = editor.locator('p');
  await expect(review.getByText('1 open suggestion')).toBeVisible();
  await expect(insertion).toContainText('Added: Writer addition.');
  await expect(editor.locator('ins')).toHaveText('Writer addition.');
  await expect(paragraphs).toHaveText(['Alpha', 'Writer addition.', 'Beta']);
  await review.screenshot({ path: info.outputPath('writer-mixed-review.png') });
  const reject = insertion.getByRole('button', { name: 'Reject', exact: true });
  await reject.click();
  await expect(paragraphs).toHaveText(['Alpha Beta']);
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs).toHaveText(['Alpha', 'Writer addition.', 'Beta']);

  const format = workspace.getByLabel('Export format');
  const download = async (file: string) => {
    const next = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await next).saveAs(info.outputPath(file));
  };
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
  await format.selectOption('odt');
  await download('writer-mixed.odt');
  await expect(preview.locator('ins')).toHaveText('Writer addition.');
  await expect(workspace.getByText('odt-revision-split', { exact: true })).toHaveCount(0);
  await format.selectOption('docx');
  await download('writer-mixed.docx');
  await expect(preview.locator('ins')).toHaveText('Writer addition.');
  await expect(workspace.getByText('docx-revision-split', { exact: true })).toBeVisible();

  await paragraphs.nth(1).click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 'Writer '.length; i++) await page.keyboard.press('ArrowRight');
  await workspace.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.insertText('Saved ');
  await expect(paragraphs.nth(1)).toHaveText('Writer Saved addition.');
  await expect(editor.locator('ins')).toHaveText(['Writer', 'addition.']);
  await expect(insertion).toContainText('Added: Writer addition.');
  await format.selectOption('odt');
  await download('writer-mixed-edited.odt');
  await expect(workspace.getByText('odt-revision-split', { exact: true })).toBeVisible();
  await reject.click();
  await expect(paragraphs).toHaveText(['Alpha Saved Beta']);
  await expect(editor.locator('strong')).toHaveText('Saved');
});

test('reviews a grouped Writer split as one decision and protects later interior text', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/grouped-paragraph-revisions.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: grouped-paragraph-revisions.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const group = review.getByRole('listitem').filter({ has: page.getByText('2 paragraph splits', { exact: true }) });
  const paragraphs = editor.locator('p');
  const pending = ['Alpha', '', 'Beta', 'Archive the labels.', 'Keep the log.', 'Close the record.'];
  await expect(review.getByText('3 open suggestions')).toBeVisible();
  await expect(paragraphs).toHaveText(pending);
  const id = await paragraphs.first().getAttribute('data-fountain-suggestion-id');
  expect(id).toBeTruthy();
  await expect(editor.locator(`p[data-fountain-suggestion-id="${id}"]`)).toHaveCount(2);
  await review.screenshot({ path: info.outputPath('writer-group-review.png') });

  await group.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(paragraphs).toHaveText(['Alpha Beta', ...pending.slice(3)]);
  await expect(review.getByText('2 open suggestions')).toBeVisible();
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs).toHaveText(pending);
  await expect(group).toBeVisible();

  const exportFormat = workspace.getByLabel('Export format');
  const download = async (name: string) => {
    const next = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await next).saveAs(info.outputPath(name));
  };
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
  await exportFormat.selectOption('odt');
  await download('writer-group.odt');
  await expect(preview.locator('p')).toHaveText(pending);
  await expect(workspace.getByText('odt-revision-split', { exact: true })).toHaveCount(0);
  await exportFormat.selectOption('docx');
  await download('writer-group.docx');
  await expect(preview.locator('p')).toHaveText(pending);
  await expect(workspace.getByText('docx-revision-split', { exact: true })).toBeVisible();

  await paragraphs.nth(1).click();
  await page.keyboard.insertText('Saved ');
  await expect(paragraphs.nth(1)).toHaveText('Saved');
  await expect(group).toBeVisible();
  await exportFormat.selectOption('odt');
  await download('writer-group-edited.odt');
  await expect(preview.locator('p').nth(1)).toHaveText('Saved');
  await expect(workspace.getByText('odt-revision-split', { exact: true })).toBeVisible();
});

test('authors and exports adjacent paragraph review decisions from the keyboard', async ({ page }, info) => {
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles(resolve('tests/fixtures/native-odt/paragraph-review-draft.odt'));
  const workspace = page.getByRole('region', { name: 'Conversion workspace: paragraph-review-draft.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
  const paragraphs = editor.locator('p');
  await review.getByRole('checkbox', { name: 'Track my edits' }).check();
  await editor.getByText('Alpha Beta', { exact: true }).click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(review.getByText('Paragraph split', { exact: true })).toHaveCount(2);
  await page.keyboard.insertText('Reviewed ');
  await expect(paragraphs.nth(2)).toHaveText('Reviewed Beta');
  await expect(paragraphs.nth(1)).toHaveText('');
  await review.getByRole('listitem').filter({ hasText: 'Reviewed' }).getByRole('button', { name: 'Accept', exact: true }).click();

  for (const line of ['Keep the log.', 'Close the record.']) {
    await editor.getByText(line, { exact: true }).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
  }
  await expect(review.getByText('4 open suggestions')).toBeVisible();
  await expect(review.getByText('Paragraph join', { exact: true })).toHaveCount(2);
  const pending = ['Alpha', '', 'Reviewed Beta', 'Archive the labels.', 'Keep the log.', 'Close the record.'];
  await expect(paragraphs).toHaveText(pending);
  await review.getByRole('listitem').filter({ hasText: 'Paragraph join' }).first().getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(paragraphs).toHaveText(['Alpha', '', 'Reviewed Beta', 'Archive the labels. Keep the log.', 'Close the record.']);
  await expect(review.getByText('3 open suggestions')).toBeVisible();
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs).toHaveText(pending);
  await expect(review.getByText('4 open suggestions')).toBeVisible();
  await review.screenshot({ path: info.outputPath('authored-boundaries-review.png') });

  for (const format of ['docx', 'odt']) {
    await workspace.getByLabel('Export format').selectOption(format);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await download).saveAs(info.outputPath(`authored-boundaries.${format}`));
    const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
    await expect(preview.locator('p')).toHaveText(pending);
    await preview.screenshot({ path: info.outputPath(`authored-boundaries-${format}.png`) });
  }
});

for (const [format, source] of [['odt', 'Writer'], ['docx', 'Word']] as const) {
  test(`reviews paragraph splits and joins from ${source} after converting to the other format`, async ({ page }, info) => {
    await page.goto('/conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles(resolve(`tests/fixtures/native-${format}/paragraph-revisions.${format}`));
    const workspace = page.getByRole('region', { name: `Conversion workspace: paragraph-revisions.${format}`, exact: true });
    const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
    const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
    const suggestion = (summary: string) => review.getByRole('listitem').filter({ has: page.getByText(summary, { exact: true }) });
    const undo = workspace.getByRole('button', { name: 'Undo', exact: true });
    const paragraphs = editor.locator('p').filter({ hasText: /Inspect labels|samples|Archive the labels|Keep the log/u });
    const pending = ['Inspect labels:', 'two samples.', 'Archive the labels.', 'Keep the log.'];
    await expect(paragraphs).toHaveText(pending);
    await expect(review.getByText('2 open suggestions')).toBeVisible();
    await review.screenshot({ path: info.outputPath('paragraph-revisions-review.png') });

    await suggestion('Paragraph split').getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(paragraphs).toHaveText(['Inspect labels: two samples.', 'Archive the labels.', 'Keep the log.']);
    await expect(suggestion('Paragraph join')).toBeVisible();
    await undo.click();
    await expect(paragraphs).toHaveText(pending);
    await suggestion('Paragraph join').getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(paragraphs).toHaveText(['Inspect labels:', 'two samples.', 'Archive the labels. Keep the log.']);
    await expect(suggestion('Paragraph split')).toBeVisible();
    await undo.click();
    await expect(paragraphs).toHaveText(pending);

    await paragraphs.last().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' File the record.');
    const edited = [...pending.slice(0, 3), 'Keep the log. File the record.'];
    await expect(paragraphs).toHaveText(edited);
    await expect(review.getByText('2 open suggestions')).toBeVisible();

    const target = format === 'odt' ? 'docx' : 'odt';
    await workspace.getByLabel('Export format').selectOption(target);
    const exportFile = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await exportFile).saveAs(info.outputPath(`paragraph-revisions.edited.${target}`));
    const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
    await expect(preview.locator('p').filter({ hasText: /Inspect labels|samples|Archive the labels|Keep the log/u })).toHaveText(edited);
    await preview.screenshot({ path: info.outputPath('paragraph-revisions-reopened.png') });
  });

  test(`reviews manual line breaks from ${source} after converting to the other format`, async ({ page }, info) => {
    await page.goto('/conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles(resolve(`tests/fixtures/native-${format}/break-revisions.${format}`));
    const workspace = page.getByRole('region', { name: `Conversion workspace: break-revisions.${format}`, exact: true });
    const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
    const review = workspace.getByRole('region', { name: 'Review suggested edits', exact: true });
    const added = editor.locator('p').filter({ hasText: 'Inspect labels:' });
    const removed = editor.locator('p').filter({ hasText: 'Archive the labels.' });
    const suggestion = (summary: string) => review.getByRole('listitem').filter({ has: page.getByText(summary, { exact: true }) });
    await expect(review.getByText('2 open suggestions')).toBeVisible();
    await expect(added.locator('br')).toHaveCount(1);
    await expect(removed.locator('br')).toHaveCount(1);
    await review.screenshot({ path: info.outputPath('break-revisions-review.png') });

    await suggestion('Added: Line break').getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(added.locator('br')).toHaveCount(0);
    await expect(removed.locator('br')).toHaveCount(1);
    await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(added.locator('br')).toHaveCount(1);
    await suggestion('Removed: Line break').getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(added.locator('br')).toHaveCount(1);
    await expect(removed.locator('br')).toHaveCount(0);
    await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(review.getByText('2 open suggestions')).toBeVisible();
    await editor.locator('h1').click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText('Draft: ');
    await expect(editor.locator('h1')).toHaveText('Draft: Dispatch review');

    const target = format === 'odt' ? 'docx' : 'odt';
    await workspace.getByLabel('Export format').selectOption(target);
    const exportFile = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
    await (await exportFile).saveAs(info.outputPath(`break-revisions.edited.${target}`));
    const preview = workspace.getByRole('textbox', { name: 'Reopened export preview' });
    await expect(preview.locator('p').filter({ hasText: 'Inspect labels:' }).locator('br')).toHaveCount(1);
    await expect(preview.locator('p').filter({ hasText: 'Archive the labels.' }).locator('br')).toHaveCount(1);
    await expect(preview.locator('li h1')).toHaveCount(0);
    await preview.screenshot({ path: info.outputPath('break-revisions-reopened.png') });

    await review.getByRole('checkbox', { name: 'Track my edits' }).check();
    const heading = editor.locator('h1');
    await heading.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Enter');
    await expect(review.getByText('3 open suggestions')).toBeVisible();
    await expect(review.getByText('Added: Line break', { exact: true })).toHaveCount(2);
    await page.keyboard.insertText('Note');
    await expect.poll(() => heading.innerText()).toBe('Draft: Dispatch review\nNote');
  });
}
