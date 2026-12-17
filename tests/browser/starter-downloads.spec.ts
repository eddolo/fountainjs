import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

test('links the editor comparison to the measured build and its raw runs', async ({ page }, info) => {
  await page.goto('./prosemirror-alternative.html');
  await page.getByRole('link', { name: /Compare collaboration timings/ }).click();
  const results = page.getByRole('region', { name: 'Opening a fully mounted document' });
  await expect(results.getByRole('heading')).toBeInViewport();
  await expect(page.getByRole('textbox', { name: 'Local shared document' })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await results.getByRole('link', { name: 'Download benchmark data (JSON)' }).click();
  const file = await download;
  const report = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(report.fountainCommit).toMatch(/^[a-f0-9]{40}$/);
  expect(file.suggestedFilename()).toBe('yjs-matched-' + report.fountainCommit.slice(0, 8) + '.json');
  await expect(results.getByRole('link', { name: /FountainJS build/ })).toHaveAttribute('href',
    'https://github.com/eddolo/fountainjs/tree/' + report.fountainCommit);
  for (const [key, label] of [
    ['retained', 'FountainJS with stock Yjs'],
    ['trusted', 'FountainJS with trusted V1'],
    ['tiptap', 'Tiptap ' + report.results.tiptap.versions['@tiptap/core']],
  ]) {
    const { runs, firstEditPeerBytes } = report.results[key];
    expect(runs).toHaveLength(12);
    expect(firstEditPeerBytes).toBeGreaterThan(0);
    const cells = results.getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell');
    await expect(cells).toHaveCount(2);
    for (const [index, metric] of ['openThroughLayout', 'editThroughLayout'].entries()) {
      const sorted = runs.slice(2).map((row: Record<string, number>) => row[metric]).sort((a: number, b: number) => a - b);
      const median = cells.nth(index).locator('strong');
      const range = cells.nth(index).locator('small');
      await expect(median).toBeVisible();
      await expect(median).toHaveText(((sorted[4] + sorted[5]) / 2).toFixed(2));
      await expect(range).toBeVisible();
      await expect(range).toHaveText(sorted[0].toFixed(2) + ' to ' + sorted[9].toFixed(2));
    }
  }
  await page.screenshot({ path: info.outputPath('comparison-timings.png') });
});

test('switches the toolbar language without replacing the document or its history', async ({ page }, info) => {
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const original = 'Review the launch plan before confirming the launch date.';
  const edited = original.replaceAll('launch', 'release');
  await expect(editor).toHaveText(original);
  const start = await editor.elementHandle();
  await example.getByRole('button', { name: 'Find and replace', exact: true }).click();
  await example.getByRole('textbox', { name: 'Find text' }).fill('launch');
  await expect(example.getByText('2 matches', { exact: true })).toBeVisible();

  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  await language.selectOption('he');
  const toolbar = example.getByRole('toolbar', { name: 'עיצוב ותוכן' });
  const search = example.getByRole('form', { name: 'חיפוש והחלפה' });
  await expect(toolbar).toHaveCSS('direction', 'rtl');
  await expect(toolbar.locator('xpath=..')).toHaveAttribute('lang', 'he');
  await expect(editor).toHaveCSS('direction', 'ltr');
  const paragraph = toolbar.getByRole('button', { name: 'פסקה' });
  await paragraph.focus();
  await paragraph.press('ArrowLeft');
  await expect(toolbar.getByRole('button', { name: 'כותרת 1' })).toBeFocused();
  await expect(search.getByRole('textbox', { name: 'טקסט לחיפוש' })).toHaveValue('launch');
  await expect(search.getByText('נמצאו 2 תוצאות', { exact: true })).toBeVisible();
  const query = search.getByRole('textbox', { name: 'טקסט לחיפוש' });
  await query.fill('review');
  await expect(search.getByText('נמצאה תוצאה אחת', { exact: true })).toBeVisible();
  await query.fill('launch');
  await search.getByRole('textbox', { name: 'טקסט חלופי' }).fill('release');
  await search.getByRole('button', { name: 'החלפת כל התוצאות' }).click();
  await expect(editor).toHaveText(edited);
  await example.screenshot({ path: info.outputPath('hebrew-toolbar.png') });

  await language.selectOption('en');
  await expect(example.getByRole('form', { name: 'Find and replace' })
    .getByRole('textbox', { name: 'Replacement text' })).toHaveValue('release');
  expect(await editor.evaluate((element, before) => element === before, start)).toBe(true);
  await example.getByRole('button', { name: 'Close', exact: true }).click();
  await example.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveText(original);
});

test('switches table and column resize labels without losing the grid or its history', async ({ page }) => {
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  await editor.click();
  await example.getByRole('button', { name: 'Insert table', exact: true }).click();
  await example.getByRole('button', { name: 'Insert', exact: true }).click();
  const table = editor.locator('table');
  const mounted = await table.elementHandle();
  const cell = table.locator('th').first();
  const width = async () => (await cell.boundingBox())!.width;
  const original = await width();
  const grid = (await table.boundingBox())!.width;
  await language.selectOption('he');
  expect(await mounted!.evaluate(el => el.isConnected)).toBe(true);
  const column = cell.getByRole('separator', { name: 'שינוי רוחב העמודה' });
  const edge = table.getByRole('separator', { name: 'שינוי רוחב הטבלה' }).first();
  await expect(edge).toHaveAttribute('title', 'שינוי רוחב הטבלה');
  await expect(edge).toHaveAttribute('aria-valuetext', Math.round(grid) + ' פיקסלים');
  await column.press('Shift+ArrowLeft');
  expect(await width()).toBeLessThan(original - 20);
  expect((await table.boundingBox())!.width).toBeCloseTo(grid, 0);
  await expect(column).toHaveAttribute('aria-valuetext', Math.round(await width()) + ' פיקסלים');
  const resized = await width();
  const afterResize = await table.elementHandle();
  await language.selectOption('en');
  expect(await afterResize!.evaluate(el => el.isConnected)).toBe(true);
  await expect(cell.getByRole('separator', { name: 'Resize table column' }))
    .toHaveAttribute('aria-valuetext', Math.round(resized) + ' pixels');
  await example.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await width()).toBeCloseTo(original, 0);
});

test('switches mounted image controls between English and Hebrew without losing edits', async ({ page }) => {
  await page.route('**/diagram-for-language-test.gif', route => route.fulfill({
    contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
  }));
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  await editor.click();
  await example.getByRole('button', { name: 'Insert image from URL', exact: true }).click();
  await example.getByLabel('Image URL', { exact: true }).fill(new URL('diagram-for-language-test.gif', page.url()).href);
  await example.getByLabel('Alternative text', { exact: true }).fill('Diagram');
  await example.getByRole('button', { name: 'Insert URL' }).click();
  const figure = editor.locator('.fountain-image');
  const mounted = await figure.elementHandle();
  await language.selectOption('he');
  await expect(figure.getByLabel('כיתוב לתמונה')).toHaveAttribute('placeholder', 'הוספת כיתוב');
  const bottom = figure.getByRole('slider', { name: 'שינוי גובה התמונה' });
  await expect(bottom).toHaveAttribute('aria-valuetext', 'גובה אוטומטי');
  await expect(figure.getByRole('slider', { name: 'שינוי רוחב התמונה מימין' })).toHaveCount(1);
  await figure.getByLabel('כיתוב לתמונה').fill('Figure one');
  await language.selectOption('en');
  await expect(figure.getByLabel('Image caption')).toHaveValue('Figure one');
  await figure.getByLabel('Image caption').press('Control+Enter');
  await expect(figure.locator('figcaption')).toContainText('Figure one');
  await expect(figure.getByRole('slider', { name: 'Resize image height' })).toHaveAttribute('aria-valuetext', 'Automatic height');
  expect(await mounted!.evaluate(el => el.isConnected)).toBe(true);
  await example.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(figure.getByLabel('Image caption')).toHaveValue('');
});

test('keeps reviewed Unicode cleanup intact across inspector language changes', async ({ page }) => {
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  const inspector = example.locator('#localized-integrity');
  await inspector.locator('summary').click();
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText('A\u200bB');
  await editor.press('ControlOrMeta+a');
  await inspector.getByRole('checkbox', { name: /Remove zero-width spaces/ }).check();
  await inspector.getByRole('button', { name: 'Preview cleanup' }).click();
  await expect(inspector).toContainText('1 explicit change ready to review.');
  await language.selectOption('he');
  const panel = inspector.getByRole('region', { name: 'תקינות הטקסט' });
  await expect(panel).toHaveAttribute('lang', 'he');
  await expect(panel).toHaveCSS('direction', 'rtl');
  await expect(panel).toContainText('אזהרה אחת');
  await expect(panel).toContainText('שינוי אחד מוכן לבדיקה.');
  await expect(panel.getByRole('checkbox', { name: /U\+200B/ })).toBeChecked();
  await expect(panel.locator('.fountain-integrity__summary code').first()).toHaveCSS('direction', 'ltr');
  await expect.poll(() => editor.textContent()).toBe('A\u200bB');
  await panel.getByRole('button', { name: 'החלת השינויים שנבדקו' }).click();
  await expect.poll(() => editor.textContent()).toBe('AB');
  await language.selectOption('en');
  await expect(inspector).toContainText('Reviewed cleanup applied.');
  await editor.press('ControlOrMeta+z');
  await expect.poll(() => editor.textContent()).toBe('A\u200bB');
});

test('localizes live counts and navigates English headings in the Hebrew outline', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  const count = example.locator('output.fountain-character-count');
  await expect(count).toHaveRole('status');
  await expect(example.getByRole('navigation', { name: 'Document outline' })).toContainText('Add a heading to build an outline.');
  await expect(count).toContainText('9 words');

  await language.selectOption('he');
  const outline = example.getByRole('navigation', { name: 'מתאר המסמך' });
  await expect(outline).toContainText('כדי ליצור מתאר, יש להוסיף כותרת למסמך.');
  await expect(outline).toHaveCSS('direction', 'rtl');
  await expect(count).toHaveAttribute('lang', 'he');
  await expect(count).toHaveAttribute('dir', 'rtl');
  await expect(count).toContainText('9 מילים');
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText('A');
  await expect(count.getByText('מילה אחת', { exact: true })).toBeVisible();
  await expect(count.getByText('תו אחד', { exact: true })).toBeVisible();
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText('1. Launch plan');

  const toolbar = example.getByRole('toolbar', { name: 'עיצוב ותוכן' });
  await toolbar.getByRole('button', { name: 'כותרת 1', exact: true }).click();
  const heading = editor.getByRole('heading', { name: '1. Launch plan', level: 1 });
  await heading.click();
  await editor.press('End');
  await editor.press('Enter');
  await page.keyboard.insertText('Review details');
  await toolbar.getByRole('button', { name: 'כותרת 2', exact: true }).click();
  await expect(outline.getByRole('button', { name: 'Review details' })).toHaveAttribute('aria-current', 'location');
  await expect(count).toContainText('5 מילים');
  const launch = outline.getByRole('button', { name: '1. Launch plan' });
  await expect(launch.locator('bdi')).toHaveCSS('direction', 'ltr');
  await launch.press('Enter');
  await expect(launch).toHaveAttribute('aria-current', 'location');
  await expect(editor).toHaveCSS('direction', 'ltr');
  if (info.project.name === 'chromium') await example.screenshot({ path: info.outputPath('hebrew-outline-and-count.png') });

  await language.selectOption('en');
  await expect(example.getByRole('navigation', { name: 'Document outline' })
    .getByRole('button', { name: '1. Launch plan' })).toHaveAttribute('aria-current', 'location');
  await expect(count).toContainText('5 words');
  await heading.click();
  await editor.press('ControlOrMeta+z');
  await expect(editor.getByRole('heading', { level: 2 })).toHaveCount(0);
  await expect(editor).toContainText('Review details');
});

test('finds and runs Hebrew slash commands in the English document', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  const original = 'Review the launch plan before confirming the launch date.';
  await expect(editor).toHaveText(original);
  const mounted = await editor.elementHandle();
  await language.selectOption('he');
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('/אין התאמה');
  const label = 'הוספת בלוק או הפעלת פקודה';
  const menu = example.getByRole('region', { name: label });
  await expect(menu.getByRole('status')).toHaveText('לא נמצאו הצעות מתאימות.');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('/כותרת 2');
  const listbox = menu.getByRole('listbox', { name: label });
  const option = listbox.getByRole('option', { name: /^כותרת 2/ });
  await expect(listbox).toHaveCSS('direction', 'rtl');
  await expect(menu).toHaveAttribute('lang', 'he');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  const active = await option.getAttribute('id');
  expect(active).toBeTruthy();
  await expect(editor).toHaveAttribute('aria-activedescendant', active!);
  await expect(menu).toBeInViewport({ ratio: 0.95 });
  await menu.screenshot({ path: info.outputPath('hebrew-slash-command.png') });
  await page.keyboard.press('Enter');
  await expect(editor.getByRole('heading', { level: 2 })).toHaveCount(1);
  await expect(menu).toHaveCount(0);
  await expect(editor).not.toHaveAttribute('aria-activedescendant');
  await expect(editor).toHaveAttribute('lang', 'en');
  await expect(editor).toHaveCSS('direction', 'ltr');
  expect(await editor.evaluate((element, before) => element === before, mounted)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('p').last()).toHaveText('/כותרת 2');
  await expect(editor.locator('p').first()).toHaveText(original);
});

test('uses packaged Hebrew table and clipboard controls on a narrow viewport', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  await expect(editor).toContainText('Review the launch plan');
  await example.getByRole('combobox', { name: 'Editor controls language' }).selectOption('he');

  await example.getByRole('button', { name: 'הוספת טבלה', exact: true }).click();
  const insert = example.getByRole('form', { name: 'הוספת טבלה' });
  await insert.getByRole('spinbutton', { name: 'שורות הטבלה' }).fill('2');
  await insert.getByRole('spinbutton', { name: 'עמודות הטבלה' }).fill('3');
  await insert.getByRole('button', { name: 'הוספה', exact: true }).click();
  const table = editor.locator('table');
  await expect(table.locator('tr')).toHaveCount(2);
  await expect(table.locator('tr').first().locator('th')).toHaveCount(3);
  await table.locator('td').first().click();
  await example.getByRole('button', { name: 'אפשרויות טבלה', exact: true }).click();
  const tools = example.getByRole('form', { name: 'אפשרויות טבלה' });
  await expect(tools.getByRole('group', { name: 'שורות', exact: true })).toBeVisible();
  await tools.getByRole('button', { name: 'הוספת שורה מעל' }).click();
  await expect(table.locator('tr')).toHaveCount(3);
  await tools.screenshot({ path: info.outputPath('hebrew-table-options.png') });
  await tools.getByRole('button', { name: 'מחיקת הטבלה כולה' }).click();
  await expect(table).toHaveCount(0);
  await example.getByRole('button', { name: 'ביטול פעולה', exact: true }).click();
  await expect(table.locator('tr')).toHaveCount(3);

  await example.getByRole('button', { name: /^היסטוריית הלוח/ }).click();
  const clipboard = example.getByRole('dialog', { name: 'היסטוריית הלוח' });
  await expect(clipboard.getByRole('searchbox', { name: 'חיפוש בהיסטוריית הלוח' })).toBeFocused();
  await expect(clipboard.getByRole('status')).toHaveText('העתקת טקסט בעורך הזה תתחיל את היסטוריית הלוח.');
  await clipboard.getByRole('button', { name: 'סגירת היסטוריית הלוח' }).click();
  await expect(clipboard).toHaveCount(0);
});

test('keeps an open discussion draft and tracked edit when switching review language', async ({ page }, info) => {
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  await expect(editor).toContainText('Review the launch plan');
  await language.selectOption('he');
  const review = example.locator('#localized-review');
  await review.locator('summary').click();
  const comments = review.getByRole('complementary', { name: 'תגובות' });
  const changes = review.getByRole('region', { name: 'סקירת שינויים' });
  await expect(comments).toHaveAttribute('dir', 'rtl');
  await expect(changes).toHaveAttribute('lang', 'he');
  await expect(comments.getByText('אין דיונים · מחובר')).toBeVisible();

  await editor.click();
  await editor.press('Home');
  await editor.press('Shift+End');
  await comments.getByRole('button', { name: 'תגובה חדשה' }).click();
  await comments.getByRole('textbox', { name: 'תגובה חדשה' }).fill('Please verify the date.');
  await comments.getByRole('button', { name: 'פתיחת דיון' }).click();
  await expect(comments.getByText('Please verify the date.')).toBeVisible();
  const anchor = editor.locator('[data-fountain-comment-thread]').first();
  await expect(anchor).toHaveAttribute('aria-label', 'דיון בתגובה מאת Ada');
  const reply = comments.getByRole('textbox', { name: 'מענה לדיון של Ada' });
  await reply.fill('The schedule is confirmed.');

  await changes.getByRole('checkbox', { name: 'מעקב אחר העריכות שלי' }).check();
  await editor.click();
  await editor.press('End');
  await page.keyboard.insertText(' Confirmed.');
  await expect(changes.getByText('הצעה פתוחה אחת')).toBeVisible();
  await expect(changes.locator('.fountain-tracked-change-card__summary')).toContainText('Confirmed.');
  const marker = editor.locator('[data-fountain-suggestion-id]').first();
  const mark = editor.locator('ins[data-fountain-suggestion]').first();
  await expect(marker).toHaveAttribute('aria-label', 'הצעת הוספה מאת Ada');
  await expect(mark).toHaveAttribute('title', 'הצעת הוספה מאת Ada');
  const originalMark = await mark.elementHandle();
  await changes.getByRole('combobox', { name: 'סוג השינוי' }).selectOption('insert');
  await expect(comments.getByRole('heading', { name: 'תגובות' })).toHaveCSS('font-size', '16px');
  await expect(changes.locator('.fountain-tracked-change-card footer')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await review.screenshot({ path: info.outputPath('hebrew-review.png') });

  await language.selectOption('en');
  const englishComments = review.getByRole('complementary', { name: 'Comments' });
  const englishChanges = review.getByRole('region', { name: 'Review changes' });
  await expect(englishComments.getByRole('textbox', { name: 'Reply to thread by Ada' })).toHaveValue('The schedule is confirmed.');
  await expect(englishChanges.getByText('1 open suggestion')).toBeVisible();
  await expect(anchor).toHaveAttribute('aria-label', 'Comment thread by Ada');
  await expect(mark).toHaveAttribute('title', 'Suggested insertion by Ada');
  expect(await mark.evaluate((node, before) => node === before, originalMark)).toBe(true);
  await expect(englishChanges.getByRole('combobox', { name: 'Change type' })).toHaveValue('insert');
  await englishComments.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(englishComments.getByText('The schedule is confirmed.', { exact: true })).toBeVisible();

  await language.selectOption('he');
  await changes.getByRole('button', { name: 'אישור', exact: true }).click();
  await expect(changes.getByText('אין הצעות פתוחות')).toBeVisible();
  await expect(editor).toContainText('Confirmed.');
  await expect(editor).toHaveCSS('direction', 'ltr');
  await comments.getByRole('button', { name: 'סימון כנפתר' }).click();
  await expect(comments.getByText('נפתר', { exact: true })).toBeVisible();
});

test('runs package-backed named versions, comparison, and keyboard-safe restore and delete', async ({ page }, info) => {
  await page.goto('./');
  const workspace = page.locator('.versions-demo__workspace');
  const panel = workspace.getByRole('region', { name: 'Saved versions' });
  const editor = workspace.getByRole('textbox', { name: 'Version history demo editor' });
  await expect(panel).toContainText('2 loaded · Unsaved changes');
  await expect(panel).toContainText('First complete draft — nothing hidden after an ellipsis');
  await expect(panel).toContainText('Team review with the complete descriptive name visible');
  await expect(editor).toContainText('The current working draft');

  const review = panel.locator('.fountain-version-card').filter({ hasText: 'Team review with the complete descriptive name visible' });
  await review.getByRole('button', { name: 'Compare to current' }).click();
  const comparison = panel.getByRole('region', { name: 'Version comparison' });
  await expect(comparison).toContainText('reviewed');
  await expect(comparison).toContainText('current working');

  const first = panel.getByRole('article').filter({ has: page.getByRole('heading', { name: 'First complete draft — nothing hidden after an ellipsis', exact: true }) });
  await first.getByRole('button', { name: 'Preview' }).click();
  await expect(panel.getByRole('region', { name: /Preview of First complete draft/ })).toContainText('The first complete draft explains the launch in plain language.');

  const restore = first.getByRole('button', { name: 'Restore', exact: true });
  await restore.press('Enter');
  const restoreDialog = page.getByRole('alertdialog', { name: 'Restore saved version' });
  await expect(restoreDialog).toHaveAccessibleDescription(/First complete draft.*backup first/);
  await expect(restoreDialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('restore-confirmation.png') });
  await page.keyboard.press('Escape');
  await expect(restoreDialog).toHaveCount(0);
  await expect(restore).toBeFocused();
  await expect(editor).toContainText('The current working draft');
  await restore.press('Enter');
  await restoreDialog.getByRole('button', { name: 'Confirm restore' }).press('Enter');
  await expect(restore).toBeFocused();
  await expect(editor).toContainText('The first complete draft explains the launch in plain language.');
  await expect(panel).toContainText('4 loaded · Current version saved');

  const remove = review.getByRole('button', { name: 'Delete', exact: true });
  await remove.press('Enter');
  const deleteDialog = page.getByRole('alertdialog', { name: 'Delete saved version' });
  await expect(deleteDialog).toHaveAccessibleDescription(/Permanently delete Team review/);
  await expect(deleteDialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(remove).toBeFocused();
  await expect(review).toBeVisible();
  await remove.press('Enter');
  await deleteDialog.getByRole('button', { name: 'Confirm delete' }).press('Enter');
  await expect(review).toHaveCount(0);
  await expect(panel.getByRole('textbox', { name: 'Version name (optional)' })).toBeFocused();
  await expect(editor).toContainText('The first complete draft explains the launch in plain language.');
});

test('saves, compares and safely restores versions while switching review language', async ({ page }, info) => {
  await page.goto('./developers.html#localized-toolbar');
  const example = page.locator('#localized-toolbar');
  const language = example.getByRole('combobox', { name: 'Editor controls language' });
  const editor = example.getByRole('textbox', { name: 'Localization example document' });
  const original = 'Review the launch plan before confirming the launch date.';
  await expect(editor).toHaveText(original);
  await example.getByText('Save and compare versions', { exact: true }).click();
  await language.selectOption('he');
  const versions = example.getByRole('region', { name: 'היסטוריית גרסאות' });
  await versions.getByRole('button', { name: 'שמירת הגרסה הנוכחית' }).click();
  const first = versions.getByRole('article').filter({ has: page.getByRole('heading', { name: 'גרסה 1', exact: true }) });
  await expect(first).toBeVisible();
  await editor.click();
  await editor.press('End');
  await page.keyboard.insertText(' Review ready.');
  await versions.getByRole('textbox', { name: 'שם הגרסה (רשות)' }).fill('Current document');
  await versions.getByRole('button', { name: 'שמירת הגרסה הנוכחית' }).click();
  await expect(versions.getByRole('heading', { name: 'Current document', exact: true })).toBeVisible();
  await editor.click();
  await editor.press('End');
  await page.keyboard.insertText(' Release approved.');

  await versions.getByRole('combobox', { name: 'גרסת בסיס' }).selectOption({ label: 'גרסה 1' });
  await versions.getByRole('combobox', { name: 'גרסה להשוואה' }).selectOption({ label: 'Current document' });
  await versions.getByRole('button', { name: 'השוואה', exact: true }).click();
  const comparison = versions.getByRole('region', { name: 'השוואת גרסאות' });
  await expect(comparison.getByRole('heading')).toHaveText('גרסת בסיס: גרסה 1 · להשוואה: Current document');
  await expect(comparison.locator('ol')).toContainText('Review ready.');
  await expect(comparison.locator('ol')).not.toContainText('Release approved.');

  await first.getByRole('button', { name: 'השוואה למסמך הנוכחי' }).click();
  await expect(comparison.getByRole('heading')).toContainText('המסמך הנוכחי');
  await expect(versions.getByRole('combobox', { name: 'גרסה להשוואה' })).toHaveValue('');
  await expect(comparison.locator('ol')).toContainText('Release approved.');
  await comparison.screenshot({ path: info.outputPath('hebrew-version-comparison.png') });
  await first.getByRole('button', { name: 'שחזור', exact: true }).click();
  const hebrewDialog = page.getByRole('alertdialog', { name: 'שחזור גרסה שמורה' });
  await expect(hebrewDialog).toHaveAccessibleDescription(/לשחזר את גרסה 1/);
  await expect(hebrewDialog.getByRole('button', { name: 'ביטול', exact: true })).toBeFocused();
  await hebrewDialog.getByRole('button', { name: 'ביטול', exact: true }).click();
  await language.selectOption('en');
  const english = example.getByRole('region', { name: 'Version history' });
  await expect(english.getByRole('region', { name: 'Version comparison' }).getByRole('heading')).toHaveText('Version 1 → Current document');
  await expect(english.getByRole('combobox', { name: 'To' }).locator('optgroup')).toHaveAttribute('label', 'Saved versions');
  await expect(editor).toContainText('Release approved.');
  const initial = english.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Version 1', exact: true }) });
  await initial.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Restore saved version' }).getByRole('button', { name: 'Confirm restore' }).click();
  await expect(editor).toHaveText(original);
  const backup = english.getByRole('article').filter({ hasText: 'Before restoring Version 1' });
  await expect(backup).toBeVisible();
  await backup.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(english.getByRole('region', { name: 'Preview of Before restoring Version 1' })).toContainText('Release approved.');
});

test('opens the homepage at the requested section while the embedded editors initialize', async ({ page }) => {
  for (const fragment of ['', '#review', '#collaboration']) {
    await page.goto('about:blank');
    await page.goto('./' + fragment);
    await expect(page.getByRole('textbox', { name: 'Tracked changes demo editor' })).toBeAttached();
    await expect(page.getByRole('textbox', { name: 'Grace collaborative editor' })).toBeAttached();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    if (fragment) {
      await expect(page.locator(fragment + ' h2').first()).toBeInViewport();
    } else {
      await expect(page.locator('#top h1')).toBeInViewport();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
    expect(await page.evaluate(() => !!document.activeElement?.closest('[contenteditable=true]'))).toBe(false);
  }
});

test('keeps site navigation in place and follows the visible home section', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./');
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    const sections = page.getByRole('navigation', { name: 'Homepage sections' });
    const banner = page.getByRole('complementary', { name: 'Website build information' });
    const home = nav.getByRole('link', { name: 'Home', exact: true });
    const demos = nav.getByRole('link', { name: 'Demos', exact: true });
    await page.evaluate(() => document.fonts.ready);
    await expect(home).toHaveAttribute('aria-current', 'page');
    const position = await demos.boundingBox();
    await sections.getByRole('link', { name: 'Open source' }).click();
    await expect(sections.getByRole('link', { name: 'Open source' })).toHaveAttribute('aria-current', 'location');
    await expect(home).not.toHaveAttribute('aria-current');
    await page.locator('#what').evaluate(el => window.scrollTo(0, scrollY + el.getBoundingClientRect().top));
    await expect(sections.getByRole('link', { name: 'What it is' })).toHaveAttribute('aria-current', 'location');
    expect((await banner.boundingBox())!.y).toBe(0);
    await demos.click();
    await expect(demos).toHaveAttribute('aria-current', 'page');
    await page.evaluate(() => document.fonts.ready);
    const destination = await demos.boundingBox();
    expect(Math.abs(position!.x - destination!.x)).toBeLessThan(2);
    expect(Math.abs(position!.y - destination!.y)).toBeLessThan(2);
    await sections.getByRole('link', { name: 'Review' }).click();
    await expect(sections.getByRole('link', { name: 'Review' })).toHaveAttribute('aria-current', 'location');
    expect((await banner.boundingBox())!.y).toBe(0);
  }
});

test('opens the GitLab showcase, compares saved records and edits the native composers independently', async ({ page }, info) => {
  await page.goto('./demos.html');
  await page.getByRole('link', { name: 'Explore the GitLab integration' }).click();
  await expect(page.getByRole('heading', { name: 'FountainJS inside GitLab' })).toBeVisible();
  await expect.poll(() => page.locator('.gl-cover img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1280);
  await page.screenshot({ path: info.outputPath('gitlab-integration-desktop.png') });
  for (const name of ['Merge requests', 'Collaborative wikis', 'Deployment & rollback', 'Issues']) {
    await page.getByRole('button', { name, exact: true }).click();
    const image = page.getByRole('link', { name: 'Open full-size GitLab capture' }).locator('img');
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(100);
  }
  await page.getByRole('button', { name: 'Stock GitLab' }).click();
  await expect(page.locator('.gl-result figure img')).toHaveAttribute('alt', /stock issue/i);
  const video = page.getByLabel('GitLab quick-action recording');
  await video.evaluate(el => (el as HTMLVideoElement).load());
  await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).duration)).toBeGreaterThan(200);
  await page.getByRole('button', { name: 'Open both editors' }).click();
  const tasks = page.locator('.gl-composer').filter({ has: page.getByRole('heading', { name: 'Release checklist' }) });
  const notes = page.locator('.gl-composer').filter({ has: page.getByRole('heading', { name: 'Handoff notes' }) });
  await tasks.locator('[data-fountain-task-toggle]').first().click();
  await tasks.getByText('Inspect GitLab Markdown').click();
  await expect(tasks.locator('pre')).toContainText('- [x] Verify deployment');
  const editor = notes.getByRole('textbox', { name: 'Handoff notes editor' });
  await editor.locator('p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Ready for review.');
  await notes.getByText('Inspect GitLab Markdown').click();
  await expect(notes.locator('pre')).toContainText('Ready for review.');
  await tasks.getByRole('button', { name: 'Undo' }).click();
  await expect(tasks.locator('pre')).toContainText('- [ ] Verify deployment');
  await expect(notes.locator('pre')).toContainText('Ready for review.');
  await notes.getByRole('button', { name: 'Undo' }).click();
  await expect(notes.locator('pre')).not.toContainText('Ready for review.');
  await tasks.getByRole('button', { name: 'Redo' }).click();
  await expect(tasks.locator('pre')).toContainText('- [x] Verify deployment');
  await page.locator('.gl-live').screenshot({ path: info.outputPath('gitlab-live-composers.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'FountainJS', exact: true }).click();
  await page.locator('.gl-evidence').screenshot({ path: info.outputPath('gitlab-issue-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test('opens the Outline showcase and serves evidence from one exact build', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./demos.html');
  await page.getByRole('link', { name: 'Explore product workflows' }).click();
  const products = page.getByRole('region', { name: 'Reference integrations' });
  await expect(products.getByRole('heading', { level: 2 })).toHaveCount(3);
  await products.getByRole('link', { name: 'Explore the Outline integration' }).click();
  await expect(page).toHaveURL(/\/outline\.html$/);
  await expect(page.getByRole('heading', { name: 'FountainJS inside Outline' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Compare the captures' })).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('complementary', { name: 'Website build information' })).toBeVisible();
  await expect.poll(() => page.locator('.outline-cover img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(1280);
  await page.screenshot({ path: info.outputPath('outline-showcase-desktop.png') });

  await page.getByRole('link', { name: 'Compare the captures' }).click();
  const capture = page.getByRole('link', { name: 'Open the current Outline capture at full size' }).locator('img');
  await expect(capture).toHaveAttribute('alt', /FountainJS inside Outline/);
  await page.getByRole('button', { name: 'Stock after rollback' }).click();
  await expect(capture).toHaveAttribute('alt', /stock editor reopened/);
  await expect.poll(() => capture.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(1280);

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download the exact build manifest and receipt index' }).click();
  const manifest = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(manifest.passed).toBe(true);
  expect(manifest.journeys).toHaveLength(11);
  const evidence = await page.getByRole('table').getByRole('link').all();
  expect(evidence).toHaveLength(11);
  for (const [index, link] of evidence.entries()) {
    const response = await page.request.get(new URL((await link.getAttribute('href'))!, page.url()).href);
    expect(response.ok()).toBe(true);
    const receipt = await response.json();
    expect(receipt.candidate).toEqual(manifest.candidate);
    expect(receipt.engine).toBe(manifest.journeys[index].engine);
    expect(receipt.rollback.structuredContentUnchanged).toBe(true);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { name: 'FountainJS inside Outline' }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.screenshot({ path: info.outputPath('outline-showcase-mobile.png') });
  await page.getByRole('link', { name: 'Back to workflow lab' }).click();
  await expect(page).toHaveURL(/\/workflows\.html$/);
});

test('downloads complete standalone projects from the developer guide', async ({ page }, info) => {
  const publishedStarter = JSON.parse(await readFile('examples/starters/published-version.json', 'utf8'));
  const hiddenAssets = new Set<string>();
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.includes('/assets/') && path.split('/').some(segment => segment.startsWith('.')))
      hiddenAssets.add(path);
  });
  await page.goto('workflows.html');
  await page.getByRole('link', { name: /Download the template workspace/ }).click();
  await expect(page).toHaveURL(/developers\.html#starter-templates$/);
  await expect(page.getByRole('button', { name: 'Download template workspace' })).toBeVisible();
  await page.getByRole('link', { name: 'Download a starter' }).click();
  await expect(page.getByRole('heading', { name: 'Start with a working project.' })).toBeVisible();
  for (const { kind, label, projectFiles } of [
    { kind: 'plain-dom', label: 'Download plain DOM starter', projectFiles: ['index.html', 'main.js'] },
    { kind: 'react', label: 'Download React starter', projectFiles: ['index.html', 'main.jsx'] },
    { kind: 'vue', label: 'Download Vue starter', projectFiles: ['index.html', 'main.js', 'vite.vue.config.js', 'ReviewForm.vue'] },
    { kind: 'svelte', label: 'Download Svelte starter', projectFiles: ['index.html', 'main.js', 'vite.config.js', 'HandoffForm.svelte'] },
    { kind: 'angular', label: 'Download Angular starter', projectFiles: ['angular.json', 'tsconfig.json', 'src/index.html', 'src/main.ts', 'src/styles.css'] },
    { kind: 'node', label: 'Download Node.js starter', projectFiles: ['convert.mjs', 'sample.md'] },
    { kind: 'templates', label: 'Download template workspace', projectFiles: ['.gitignore','index.html','main.js','inline-fields.mjs','model.mjs','server.mjs','style.css','workflow.test.mjs'] },
  ]) {
    const name = `fountainjs-${kind}`;
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: label }).click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe(`${name}.zip`);
    const zipPath = info.outputPath(download.suggestedFilename());
    await download.saveAs(zipPath);
    const files = unzipSync(await readFile(zipPath));
    const expected = ['README.md', 'package.json', ...projectFiles];
    expect(Object.keys(files).sort()).toEqual(expected.map(file => `${name}/${file}`).sort());
    for (const file of expected) {
      expect(strFromU8(files[`${name}/${file}`])).toBe(await readFile(`examples/starters/${kind}/${file}`, 'utf8'));
    }
    const manifest = JSON.parse(strFromU8(files[`${name}/package.json`]));
    expect(manifest.dependencies['fountainjs-editor']).toBe(publishedStarter.version);
  }
  expect([...hiddenAssets], 'GitHub Pages omits dot-prefixed build assets').toEqual([]);
  await page.locator('#starters').screenshot({ path: info.outputPath('starter-downloads.png') });
  for (const { kind, demo, host } of [
    { kind: 'plain-dom', demo: 'plain-dom-notes', host: 'Plain DOM' },
    { kind: 'react', demo: 'react-article', host: 'React' },
    { kind: 'vue', demo: 'vue-runbook', host: 'Vue' },
    { kind: 'svelte', demo: 'svelte-report', host: 'Svelte' },
    { kind: 'angular', demo: 'angular-media', host: 'Angular' },
    { kind: 'node', demo: 'node-markdown', host: 'Node.js' },
  ]) {
    await page.goto(`demos/${demo}.html`);
    await page.getByRole('link', { name: `Get the ${host} starter` }).click();
    await expect(page).toHaveURL(new RegExp(`developers\\.html#starter-${kind}$`));
    await expect(page.locator(`#starter-${kind}`).getByRole('button', { name: /download/i })).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const nodeStarter = page.locator('#starter-node');
  await nodeStarter.scrollIntoViewIfNeeded();
  await expect(nodeStarter.getByRole('button', { name: 'Download Node.js starter' })).toBeInViewport();
  const card = await nodeStarter.boundingBox();
  expect(card?.x).toBeGreaterThanOrEqual(0);
  expect(card!.x + card!.width).toBeLessThanOrEqual(390);
  await nodeStarter.screenshot({ path: info.outputPath('node-starter-narrow.png') });
});
