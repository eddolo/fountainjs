import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { readDocumentDOMText } from './document-dom-text';

test.use({ video: 'on', trace: 'on' });
test('changes interaction mode without replacing the editor or consuming document undo', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/browser-tests.html?fixture=editability');
  const surface = page.getByRole('textbox', { name: 'Browser contract editor', exact: true });
  const paragraph = surface.locator(':scope > p').first();
  const model = page.getByLabel('Document JSON', { exact: true });
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta');
  await surface.evaluate(element => { element.setAttribute('data-mode-test-instance', 'original-view'); });
  await paragraph.click(); await page.keyboard.press('End'); await page.keyboard.type('!');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta!');
  const counter = surface.getByRole('button', { name: 'Count 0', exact: true });
  await counter.evaluate(element => { element.setAttribute('data-local-state', 'pending-preview'); });
  const edited = await model.textContent();
  await page.getByRole('button', { name: 'Switch to read-only', exact: true }).click();
  await expect(surface).toHaveAttribute('contenteditable', 'false');
  await expect(surface).toHaveAttribute('aria-readonly', 'true');
  await expect(surface).toHaveAttribute('data-mode-test-instance', 'original-view');
  await expect(surface.getByRole('checkbox')).toBeDisabled();
  await expect(counter).toBeDisabled();
  await expect(counter).toHaveAttribute('data-local-state', 'pending-preview');
  await expect(page.locator('#editor').getByRole('button', { name: 'Drag Paragraph block', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Test undo', exact: true })).toBeDisabled();
  await paragraph.click();
  await page.keyboard.type('blocked'); await page.keyboard.press('Enter'); await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await model.textContent()).toBe(edited);
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta!');
  // Preserve the caret style so screenshot capture does not mutate NodeViews.
  await page.locator('#editor').screenshot({ path: info.outputPath('read-only-mode.png'), caret: 'initial' });
  await page.getByRole('button', { name: 'Switch to editing', exact: true }).click();
  await expect(surface).toHaveAttribute('contenteditable', 'true');
  await expect(surface).not.toHaveAttribute('aria-readonly', 'true');
  await expect(surface).toHaveAttribute('data-mode-test-instance', 'original-view');
  await expect(counter).toHaveAttribute('data-local-state', 'pending-preview');
  await paragraph.click(); await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta!');
  expect(await model.textContent()).toBe(edited);
  await surface.getByRole('checkbox').check();
  await expect(surface.getByRole('checkbox')).toBeChecked();
  await counter.click();
  await expect(surface.getByRole('button', { name: 'Count 1', exact: true })).toBeVisible();
  await page.locator('#editor').screenshot({ path: info.outputPath('editing-restored.png'), caret: 'initial' });
  await writeFile(info.outputPath('editability.json'), JSON.stringify({ engine: info.project.name,
    scope: 'Native keyboard use of source-served browser fixture; task/custom controls and history verified. Not real GitLab, backend authorization, physical IME or AT certification.',
    blockedEditing: true, historyRetained: true, viewRetained: true, errors }, null, 2));
  expect(errors).toEqual([]);
});

test('a host rejection keeps widget edits pending and preserves the native input focus', async ({ page }, info) => {
  await page.goto('/browser-tests.html?fixture=widget-host-review');
  const input = page.getByRole('textbox', { name: 'Assignee', exact: true });
  const editor = page.getByRole('textbox', { name: 'Review widget editor' });
  const save = page.getByRole('button', { name: 'Save assignee' });
  const result = page.getByLabel('Save result', { exact: true });
  const saved = page.getByLabel('Saved assignee', { exact: true });
  await input.fill('Ada');
  await save.click();
  await expect(result).toHaveText('Change rejected');
  await expect(saved).toHaveText('Mina');
  await input.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Ada');
  const draftControl = await input.elementHandle();
  await editor.screenshot({ path: info.outputPath('widget-held.png') });
  expect(await draftControl!.evaluate(element => element.isConnected)).toBe(true);
  await expect(input).toBeFocused();

  await page.getByLabel('Hold changes for review').uncheck();
  await expect(input).toHaveValue('Ada');
  await save.click();
  await expect(result).toHaveText('Saved');
  await expect(saved).toHaveText('Ada');
  await input.press('Enter');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Next: ');
  await expect(editor.locator('p')).toHaveText('Next: Follow-up');
  await editor.screenshot({ path: info.outputPath('widget-released.png') });
});

test('keeps the caret and backward presence selection in the active view of a shared editor', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=shared-editor-views');
  const first = page.getByRole('textbox', { name: 'Browser contract editor', exact: true });
  const second = page.getByRole('textbox', { name: 'Second view', exact: true });
  async function typeAndSelect(active: typeof first, peer: typeof first, character: string, text: string) {
    await active.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(character);
    await expect(active).toBeFocused();
    await expect.poll(() => readDocumentDOMText(peer.locator('p').first())).toBe(text);
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(character);
    await page.getByRole('button', { name: 'Read presence selection' }).click();
    await expect(page.getByLabel('Presence selection', { exact: true })).toHaveText('backward');
  }
  await typeAndSelect(first, second, 'A', 'Alpha BetaA');
  await typeAndSelect(second, first, 'B', 'Alpha BetaAB');
  await page.getByRole('button', { name: 'Close second view' }).click();
  await expect(second).toHaveCount(0);
  await first.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('B');
  await page.getByRole('button', { name: 'Read presence selection' }).click();
  await expect(page.getByLabel('Presence selection', { exact: true })).toHaveText('backward');
});
