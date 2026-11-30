import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('rearranges a launch plan, edits and connects cards, then downloads and reopens it', async ({ page }, info) => {
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const canvas = stage.locator('.fountain-board__canvas');
  const brief = stage.getByRole('button', { name: /Launch brief/ });
  const editorial = stage.getByRole('button', { name: /Editorial review/ });
  const existingArrow = stage.locator('[data-board-connector="brief-review"]');
  const originalArrow = await existingArrow.getAttribute('d');
  const start = await brief.boundingBox();
  if (!start) throw new Error('Launch brief is not rendered.');
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 28, start.y + start.height / 2 + 72, { steps: 7 });
  await expect(existingArrow).not.toHaveAttribute('d', originalArrow!);
  await page.mouse.up();
  await expect(brief).toHaveAttribute('aria-pressed', 'true');
  await expect(brief).toHaveCSS('left', '60px');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(existingArrow).toHaveAttribute('d', originalArrow!);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(brief).toHaveCSS('left', '60px');

  await brief.press('Enter');
  await editorial.press('Shift+Enter');
  await expect(editorial).toHaveAttribute('aria-pressed', 'true');
  await editorial.press('ArrowDown');
  await expect(brief).toHaveCSS('top', '122px');
  await expect(editorial).toHaveCSS('top', '56px');

  await page.getByRole('button', { name: '+ Sticky note', exact: true }).click();
  const content = page.getByRole('textbox', { name: 'Card text' });
  await expect(content).toBeFocused();
  await content.fill('Confirm partner assets.\nSend the signed release.');
  await page.getByRole('combobox', { name: 'Color', exact: true }).selectOption('mint');
  await page.getByLabel('Width', { exact: true }).fill('215');
  await page.getByRole('button', { name: 'Apply changes', exact: true }).click();
  const partner = stage.getByRole('button', { name: /Confirm partner assets/ });
  await expect(partner).toBeFocused();
  await expect(partner).toHaveCSS('width', '215px');
  await partner.press('F2');
  await expect(content).toBeFocused();
  await content.press('Escape');
  await expect(partner).toBeFocused();
  await partner.press('Shift+ArrowLeft');
  await stage.getByRole('button', { name: 'Release ready', exact: true }).press('Shift+Enter');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  const link = page.getByRole('listitem').filter({ hasText: 'Confirm partner assets. → Release ready' });
  await expect(link).toBeVisible();
  await stage.locator('[data-board-connector]').last().waitFor({ state: 'attached' });
  await expect(stage.locator('[data-board-connector]')).toHaveCount(4);
  await page.screenshot({ path: info.outputPath('launch-board.png'), fullPage: true });

  const pendingDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const output = info.outputPath('launch-plan.fountain-board.json');
  await (await pendingDownload).saveAs(output);
  expect(JSON.parse(await readFile(output, 'utf8')).content).toHaveLength(9);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(partner).toHaveCount(0);
  await expect(link).toHaveCount(0);
  const file = page.getByLabel('Open a Fountain board');
  await file.setInputFiles(output);
  await expect(partner).toBeVisible();
  await expect(link).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  await file.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"type":"doc"}') });
  await expect(page.getByRole('status')).toContainText('The current plan was kept.');
  await expect(partner).toBeVisible();
  await expect(stage.locator('[data-board-connector]')).toHaveCount(4);

  const fitted = await canvas.evaluate(node => node.style.transform);
  const viewport = await stage.boundingBox();
  if (!viewport) throw new Error('Canvas is not rendered.');
  await page.mouse.move(viewport.x + 12, viewport.y + 18);
  await page.mouse.down();
  await page.mouse.move(viewport.x + 90, viewport.y + 47, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => canvas.evaluate(node => node.style.transform)).not.toBe(fitted);
  await page.getByRole('button', { name: 'Fit to board' }).click();
  await expect.poll(() => canvas.evaluate(node => node.style.transform)).toBe(fitted);
});

test('formats a note and a document card with independent draft and board history', async ({ page }, info) => {
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const note = stage.getByRole('button', { name: /Launch brief/ });
  await note.press('Enter');
  await page.getByRole('button', { name: 'Format text', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit card text' });
  const draft = dialog.getByRole('textbox', { name: 'Formatted card text' });
  await expect(draft).toBeFocused();
  await draft.press('Control+a');
  await dialog.getByRole('button', { name: 'Bold', exact: true }).press('Enter');
  await expect(draft.locator('strong').first()).toHaveText('Launch brief');
  await draft.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(note).toBeFocused();
  await expect(note.locator('strong')).toHaveCount(0);

  await page.getByRole('button', { name: 'Format text', exact: true }).click();
  await draft.press('Control+a');
  await dialog.getByRole('button', { name: 'Bold', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save text', exact: true }).click();
  await expect(note.locator('strong').first()).toHaveText('Launch brief');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(note.locator('strong')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(note.locator('strong').first()).toHaveText('Launch brief');

  await page.getByRole('button', { name: '+ Document card', exact: true }).click();
  await expect(draft).toBeFocused();
  await draft.locator('h2').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('Release checks');
  await draft.locator('p').click();
  await draft.evaluate(element => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      files: [], types: ['text/html', 'text/plain'],
      getData: (type: string) => type === 'text/html' ? '<p><strong>Export the changelog</strong></p>'
        : type === 'text/plain' ? 'Export the changelog' : '',
    } });
    element.dispatchEvent(event);
  });
  await expect(draft.locator('strong')).toHaveText('Export the changelog');
  await dialog.getByRole('button', { name: 'Numbered list', exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Send the release notice');
  await expect(draft.locator('li')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('document-card-draft.png') });
  await dialog.getByRole('button', { name: 'Save text', exact: true }).click();
  const card = stage.getByRole('button', { name: /Release checks/ });
  await expect(card).toBeFocused();
  await expect(card.locator('[data-board-text="list_item"]')).toHaveCount(2);
  await expect(card.locator('.fountain-board__bullet')).toHaveText(['1.', '2.']);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const output = info.outputPath('rich-launch-plan.fountain-board.json');
  await (await download).saveAs(output);
  const file = JSON.parse(await readFile(output, 'utf8'));
  expect(file.attrs.version).toBe(2);
  expect(file.content.find((node: { attrs: { kind: string } }) => node.attrs.kind === 'document').content.map((node: { type: string }) => node.type))
    .toEqual(['heading', 'ordered_list']);
  await page.reload();
  await page.getByLabel('Open a Fountain board').setInputFiles(output);
  await expect(note.locator('strong').first()).toHaveText('Launch brief');
  await expect(card.locator('[data-board-text="list_item"]')).toHaveCount(2);
  await card.press('F2');
  await expect(draft.locator('h2')).toHaveText('Release checks');
  await expect(draft.locator('li')).toHaveText(['Export the changelog', 'Send the release notice']);
  await expect(draft.locator('li').first().locator('strong')).toHaveText('Export the changelog');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.screenshot({ path: info.outputPath('reopened-rich-card.png'), fullPage: true });
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  await page.getByRole('button', { name: 'Read text', exact: true }).click();
  const reader = page.getByRole('dialog', { name: 'Read card text' });
  await expect(reader.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
  await expect(reader.getByRole('listitem')).toHaveText(['Export the changelog', 'Send the release notice']);
  await expect(reader.getByRole('button', { name: 'Save text' })).toHaveCount(0);
  await reader.getByRole('button', { name: 'Close' }).click();
  await expect(card).toBeFocused();
});

test.describe('narrow touch viewport', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('uses touch selection and camera controls while read-only preserves the plan', async ({ page }, info) => {
    await page.goto('/whiteboard.html');
    const stage = page.getByRole('region', { name: 'Launch plan canvas' });
    const brief = stage.getByRole('button', { name: /Launch brief/ });
    const canvas = stage.locator('.fountain-board__canvas');
    const original = await canvas.evaluate(node => node.style.transform);
    await brief.tap();
    await expect(brief).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Select multiple', exact: true }).tap();
    await stage.getByRole('button', { name: 'Release ready', exact: true }).tap();
    await page.getByRole('button', { name: 'Connect', exact: true }).tap();
    await expect(stage.locator('[data-board-connector]')).toHaveCount(4);
    await page.getByRole('button', { name: 'Select multiple', exact: true }).tap();
    await stage.getByRole('button', { name: /Support handoff/ }).tap();
    await page.getByRole('button', { name: 'Zoom in' }).tap();
    await expect.poll(() => canvas.evaluate(node => node.style.transform)).not.toBe(original);
    await page.getByRole('button', { name: 'Fit to board' }).tap();
    await expect.poll(() => canvas.evaluate(node => node.style.transform)).toBe(original);
    await page.getByRole('button', { name: 'Format text', exact: true }).tap();
    const dialog = page.getByRole('dialog', { name: 'Edit card text' });
    await expect(dialog.getByRole('textbox')).toContainText('Share the changelog and FAQs.');
    expect(await dialog.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(366);
    await dialog.screenshot({ path: info.outputPath('narrow-card-draft.png') });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Read-only view' }).check();
    await expect(page.getByRole('button', { name: '+ Sticky note', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Apply changes', exact: true })).toBeDisabled();
    await brief.press('Delete');
    await expect(brief).toBeVisible();
    expect(await page.locator('body').evaluate(node => node.scrollWidth)).toBe(390);
    await page.screenshot({ path: info.outputPath('narrow-board.png'), fullPage: true });
  });
});
