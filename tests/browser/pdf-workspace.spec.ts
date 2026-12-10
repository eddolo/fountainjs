import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('add a drawn signature and fill a native field without replacing the original PDF pages', async ({ page }) => {
  const inputFile = 'tests/fixtures/pdf-workspace-agreement.pdf';
  const source = await readFile(inputFile);
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.goto('pdf-workspace.html');
  const picker = page.getByLabel('Choose PDF file');
  await picker.setInputFiles(inputFile);
  const field = page.getByRole('textbox', { name: /reviewer/i });
  await expect(field).toHaveValue('Pending');
  const firstPage = page.locator('.pdfViewer .page').first();
  const canvas = firstPage.locator('.canvasWrapper canvas').first();
  const formLayer = firstPage.locator('.annotationLayer');
  await expect.poll(async () => {
    const image = await canvas.boundingBox();
    const form = await formLayer.boundingBox();
    return image && form && Math.max(Math.abs(image.width - form.width), Math.abs(image.height - form.height));
  }).toBeLessThanOrEqual(1);
  await field.fill('Test reviewer');
  await page.getByRole('button', { name: 'Draw signature' }).click();
  const layer = firstPage.locator('.annotationEditorLayer');
  await expect(layer).toHaveClass(/inkEditing/);
  const bounds = (await layer.boundingBox())!;
  const move = (x: number, y: number) => page.mouse.move(bounds.x + bounds.width * x, bounds.y + bounds.height * y, { steps: 4 });
  await move(.27, .76);
  await page.mouse.down();
  for (const [x, y] of [[.31, .67], [.33, .74], [.38, .69], [.39, .77], [.45, .72], [.51, .74]]) await move(x, y);
  await page.mouse.up();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const edited = await readFile(await (await pending).path());
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length).equals(source)).toBe(true);
  await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 740 });
  await picker.setInputFiles({ name: 'Edited agreement.pdf', mimeType: 'application/pdf', buffer: edited });
  await expect(page.getByText('Edited agreement.pdf', { exact: true })).toBeVisible();
  await expect(field).toHaveValue('Test reviewer');
  await expect(firstPage.locator('.inkAnnotation')).toHaveCount(1);
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(256);
  const viewer = await page.getByLabel('PDF pages').boundingBox();
  expect(viewer?.height).toBeGreaterThan(370);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Equipment inventory', { exact: true })).toBeInViewport();
});

test('protect a PDF annotation from replacement before blur and after a previous download', async ({ page }) => {
  const inputFile = 'tests/fixtures/pdf-workspace-agreement.pdf';
  const source = await readFile(inputFile);
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.goto('pdf-workspace.html');
  const picker = page.getByLabel('Choose PDF file');
  await picker.setInputFiles(inputFile);
  await page.getByRole('button', { name: 'Add text' }).click();
  const layer = page.locator('.annotationEditorLayer').first();
  await expect(layer).toHaveClass(/freetextEditing/);
  const bounds = (await layer.boundingBox())!;
  await page.mouse.click(bounds.x + bounds.width * .4, bounds.y + bounds.height * .55);
  const editor = page.getByRole('textbox', { name: 'Text Editor' });
  await expect(editor).toBeFocused();
  await page.keyboard.type('Pending review');

  const transfer = await page.evaluateHandle(bytes => {
    const data = new DataTransfer();
    const file = new File([new Uint8Array(bytes)], 'Replacement.pdf', { type: 'application/pdf' });
    data.items.add(file);
    return data;
  }, [...source]);
  const drop = () => page.locator('.pdf-workspace').dispatchEvent('drop', { dataTransfer: transfer });
  const cancelReplacement = async () => {
    const messages: string[] = [];
    page.once('dialog', async dialog => {
      messages.push(dialog.message());
      await dialog.dismiss();
    });
    await drop();
    expect(messages).toEqual(['Open another PDF and discard the unsaved changes?']);
    await expect(page.locator('.pdf-name')).toHaveText('pdf-workspace-agreement.pdf');
  };
  await cancelReplacement();
  await expect(editor).toHaveText('Pending review');

  const download = async () => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    const bytes = await readFile(await (await pending).path());
    await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeEnabled();
    return bytes;
  };
  expect((await download()).subarray(0, source.length).equals(source)).toBe(true);

  const annotation = layer.locator('.freeTextEditor');
  await annotation.dblclick();
  await expect(editor).toBeFocused();
  await editor.fill('Review complete');
  await page.getByRole('heading', { name: 'PDF Workspace' }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await cancelReplacement();
  await expect(editor).toHaveText('Review complete');
  const edited = await download();
  expect(edited.subarray(0, source.length).equals(source)).toBe(true);
  await picker.setInputFiles({ name: 'Saved review.pdf', mimeType: 'application/pdf', buffer: edited });
  await expect(page.locator('.pdf-name')).toHaveText('Saved review.pdf');
  await expect(page.locator('.freeTextAnnotation')).toHaveCount(1);
});
