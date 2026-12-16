import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('undo, redo and save a text highlight on the original PDF page', async ({ page }, info) => {
  const inputFile = 'tests/fixtures/pdf-workspace-agreement.pdf';
  const source = await readFile(inputFile);
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.goto('pdf-workspace.html');
  const picker = page.getByLabel('Choose PDF file');
  await picker.setInputFiles(inputFile);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  const download = page.getByRole('button', { name: 'Download PDF', exact: true });
  const firstPage = page.locator('.pdfViewer .page').first();
  const sentence = firstPage.locator('.textLayer').getByText('Review the equipment list before signing this form.', { exact: true });
  await expect(sentence).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await page.getByRole('button', { name: 'Highlight', exact: true }).click();
  await expect(firstPage.locator('.annotationEditorLayer')).toHaveClass(/highlightEditing/);
  const word = await sentence.evaluate(element => {
    const range = document.createRange();
    range.setStart(element.firstChild!, 0);
    range.setEnd(element.firstChild!, 'Review'.length);
    const { left, right, top, height } = range.getBoundingClientRect();
    return { left, right, middle: top + height / 2 };
  });
  await page.mouse.move(word.left + 1, word.middle);
  await page.mouse.down();
  await page.mouse.move(word.right - 1, word.middle, { steps: 8 });
  await page.mouse.up();
  const mark = firstPage.locator('.highlightEditor[role="mark"]');
  await expect(mark).toBeVisible();
  const unsaved = page.getByText('Unsaved changes', { exact: true });
  await expect(unsaved).toBeVisible();
  await expect(undo).toBeEnabled();

  await undo.focus();
  await page.keyboard.press('Enter');
  await expect(mark).toHaveCount(0);
  await expect(unsaved).toHaveCount(0);
  await expect(undo).toBeDisabled();
  await expect(undo).toBeFocused();
  await expect(redo).toBeEnabled();
  const originalDownload = page.waitForEvent('download');
  await download.click();
  expect(await readFile(await (await originalDownload).path())).toEqual(source);

  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await redo.click();
  await expect(unsaved).toBeVisible();
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();
  const editedDownload = page.waitForEvent('download');
  await download.click();
  const output = info.outputPath('highlighted-agreement.pdf');
  await (await editedDownload).saveAs(output);
  await expect(unsaved).toHaveCount(0);
  const edited = await readFile(output);
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length)).toEqual(source);
  await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeEnabled();
  await picker.setInputFiles(output);
  await expect(firstPage.locator('.highlightAnnotation')).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
});

test('add a drawn signature and fill a native field without replacing the original PDF pages', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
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
  // Lift the pen and underline the signature in a separate stroke.
  await move(.28, .78);
  await page.mouse.down();
  await move(.50, .78);
  await page.mouse.up();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const output = info.outputPath('signed-agreement.pdf');
  await (await pending).saveAs(output);
  const edited = await readFile(output);
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length).equals(source)).toBe(true);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(edited), standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' });
  try {
    const pdf = await task.promise;
    const signedPage = await pdf.getPage(1);
    const annotations = await signedPage.getAnnotations();
    const ink = annotations.filter(annotation => annotation.subtype === 'Ink');
    expect(ink).toHaveLength(1);
    expect(ink[0].inkLists).toHaveLength(2);
    const [signature, underline] = ink[0].inkLists as Float32Array[];
    const viewport = signedPage.getViewport({ scale: 1 });
    const points = (stroke: Float32Array) => Array.from({ length: stroke.length / 2 }, (_, i) => {
      const [x, y] = viewport.convertToViewportPoint(stroke[2 * i], stroke[2 * i + 1]);
      return { x: x / viewport.width, y: y / viewport.height };
    });
    const line = points(underline);
    expect(line[0].x).toBeCloseTo(.28, 1);
    expect(line.at(-1)!.x).toBeCloseTo(.50, 1);
    expect(line.every(point => Math.abs(point.y - .78) < .01)).toBe(true);
    expect(Math.max(...points(signature).map(point => point.y))).toBeLessThan(line[0].y);
  } finally {
    await task.destroy();
  }
  await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 740 });
  await picker.setInputFiles({ name: 'Edited agreement.pdf', mimeType: 'application/pdf', buffer: edited });
  await expect(page.getByText('Edited agreement.pdf', { exact: true })).toBeVisible();
  await expect(field).toHaveValue('Test reviewer');
  await expect(firstPage.locator('.inkAnnotation')).toHaveCount(1);
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(256);
  const viewer = await page.getByLabel('PDF pages').boundingBox();
  expect(viewer?.height).toBeGreaterThan(370);
  // Reproduce wider button metrics without relying on the runner's fonts.
  await page.addStyleTag({ content: '.pdf-workspace button { letter-spacing: .6px }' });
  expect((await page.getByLabel('PDF pages').boundingBox())?.height).toBeGreaterThan(370);
  await page.screenshot({ path: info.outputPath('signed-narrow.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Equipment inventory', { exact: true })).toBeInViewport();
  expect(errors).toEqual([]);
});

test('PDF page navigation keeps keyboard focus at both ends and jumps by page number', async ({ page }) => {
  await page.goto('pdf-workspace.html');
  await page.getByLabel('Choose PDF file').setInputFiles('tests/fixtures/pdf-workspace-agreement.pdf');
  const next = page.getByRole('button', { name: 'Next page' });
  const previous = page.getByRole('button', { name: 'Previous page' });
  const second = page.getByText('Equipment inventory', { exact: true });
  const first = page.getByRole('textbox', { name: /reviewer/i });
  await expect(first).toBeInViewport();
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(second).toBeInViewport();
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(second).toBeInViewport();
  await previous.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeInViewport();
  await expect(previous).toBeDisabled();
  await expect(previous).toBeFocused();
  await page.keyboard.press('Tab');
  const number = page.getByRole('textbox', { name: 'Page number' });
  await expect(number).toBeFocused();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect(second).toBeInViewport();
  await expect(number).toHaveValue('2');
  await number.fill('3');
  await number.press('Enter');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await expect(second).toBeInViewport();
  await number.press('Escape');
  await expect(number).toHaveValue('2');
  await number.fill('1');
  await number.press('Enter');
  await expect(first).toBeInViewport();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 740 });
  const fit = page.getByRole('button', { name: 'Fit page' });
  const before = await fit.boundingBox();
  await number.fill('354');
  await number.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Enter a page from 1 to 2.');
  await expect(fit).toBeInViewport();
  expect((await fit.boundingBox())?.y).toEqual(before?.y);
});

test('canceling PDF unlock returns keyboard focus to the file chooser trigger', async ({ page }) => {
  await page.goto('pdf-workspace.html');
  const password = page.getByLabel('Password', { exact: true });
  for (const name of ['Choose a PDF', 'Open PDF']) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.focus();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles('tests/fixtures/pdf-workspace-password.pdf');
    await expect(password).toBeFocused();
    if (name === 'Choose a PDF') await page.keyboard.press('Escape');
    else {
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await page.keyboard.press('Enter');
    }
    await expect(trigger).toBeEnabled();
    await expect(trigger).toBeFocused();
  }
  const retry = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await retry).setFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('bad') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeFocused();
});

test('unlock a password-protected PDF, sign and reopen the encrypted copy', async ({ page }, info) => {
  const inputFile = 'tests/fixtures/pdf-workspace-password.pdf';
  const source = await readFile(inputFile);
  const correctPassword = 'field-station';
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.goto('pdf-workspace.html');
  const picker = page.getByLabel('Choose PDF file');
  const open = page.getByRole('button', { name: 'Open PDF', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Unlock PDF' });
  const password = dialog.getByLabel('Password', { exact: true });
  const field = page.getByRole('textbox', { name: /reviewer/i });
  await picker.setInputFiles('tests/fixtures/pdf-workspace-agreement.pdf');
  await expect(field).toHaveValue('Pending');

  await picker.setInputFiles(inputFile);
  await expect(password).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeEnabled();
  await expect(page.locator('.pdf-name')).toHaveText('pdf-workspace-agreement.pdf');

  await picker.setInputFiles(inputFile);
  await password.fill('incorrect');
  await password.press('Enter');
  await expect(dialog.getByText('The password was incorrect. Try again.')).toBeVisible();
  await expect(password).toHaveValue('');
  await password.fill(correctPassword);
  await dialog.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.locator('.pdf-name')).toHaveText('pdf-workspace-password.pdf');
  await expect(field).toHaveValue('Pending');
  await field.fill('Jordan Rivera');
  await page.getByRole('button', { name: 'Draw signature', exact: true }).click();
  const first = page.locator('.pdfViewer .page').first();
  const layer = first.locator('.annotationEditorLayer');
  await expect(layer).toHaveClass(/inkEditing/);
  const bounds = (await layer.boundingBox())!;
  const move = (x: number, y: number) => page.mouse.move(bounds.x + x * bounds.width, bounds.y + y * bounds.height, { steps: 5 });
  await move(.26, .76);
  await page.mouse.down();
  for (const [x, y] of [[.30, .68], [.31, .77], [.36, .70], [.39, .75], [.45, .73], [.51, .74]]) await move(x, y);
  await page.mouse.up();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const output = info.outputPath('signed-password-protected.pdf');
  await (await pending).saveAs(output);
  const edited = await readFile(output);
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length)).toEqual(source);

  await expect(open).toBeEnabled();
  await picker.setInputFiles(output);
  await expect(dialog.getByText('Enter the password for this PDF.')).toBeVisible();
  await password.fill(correctPassword);
  await password.press('Enter');
  await expect(field).toHaveValue('Jordan Rivera');
  await expect(first.locator('.inkAnnotation')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('signed-pdf-reopened.png') });
});

test('fill a protected PDF when its permissions allow forms only', async ({ page }, info) => {
  const inputFile = 'tests/fixtures/pdf-workspace-fill-only.pdf';
  const source = await readFile(inputFile);
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.goto('pdf-workspace.html');
  const picker = page.getByLabel('Choose PDF file');
  await picker.setInputFiles(inputFile);
  const field = page.getByRole('textbox', { name: /reviewer/i });
  await expect(field).toHaveValue('Pending');
  await expect(page.getByRole('status').filter({ hasText: 'You can fill existing form fields' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Editing tools' })).toHaveCount(0);
  await expect(page.locator('.annotationEditorLayer')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('form-before.png') });
  await field.fill('Field inspection complete');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const output = info.outputPath('protected-form-filled.pdf');
  await (await pending).saveAs(output);
  const edited = await readFile(output);
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length)).toEqual(source);

  await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeEnabled();
  await picker.setInputFiles(output);
  await expect(page.locator('.pdf-name')).toHaveText('protected-form-filled.pdf');
  await expect(field).toHaveValue('Field inspection complete');
  await expect(page.getByRole('group', { name: 'Editing tools' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('form-reopened.png') });
});

test('place a scanned signature on an original page and reopen it from the downloaded PDF', async ({ page }, info) => {
  const inputFile = 'tests/fixtures/pdf-workspace-agreement.pdf';
  const source = await readFile(inputFile);
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.goto('pdf-workspace.html');
  const picker = page.getByLabel('Choose PDF file');
  await picker.setInputFiles(inputFile);
  const downloadPDF = page.getByRole('button', { name: 'Download PDF', exact: true });
  await expect(page.getByRole('textbox', { name: /reviewer/i })).toHaveValue('Pending');
  const untouched = page.waitForEvent('download');
  await downloadPDF.click();
  expect(await readFile(await (await untouched).path())).toEqual(source);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Equipment inventory', { exact: true })).toBeInViewport();

  const hasWorkerCanvas = await page.evaluate(async () => {
    const url = URL.createObjectURL(new Blob([
      'self.postMessage(typeof OffscreenCanvas !== "undefined" && !!new OffscreenCanvas(1, 1).getContext("2d"))',
    ], { type: 'text/javascript' }));
    const worker = new Worker(url);
    try {
      return await new Promise<boolean>((resolve, reject) => {
        worker.onmessage = event => resolve(event.data);
        worker.onerror = reject;
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  });
  const addImage = page.getByRole('button', { name: 'Add image', exact: true });
  if (!hasWorkerCanvas) {
    await addImage.click();
    await expect(page.getByRole('alert')).toHaveText('This browser cannot save full-color images. Use Trace signature for a dark PNG or JPEG signature, or Draw signature to sign by hand.');
    await page.getByRole('button', { name: 'Draw signature', exact: true }).click();
    await expect(page.locator('.pdfViewer .page').last().locator('.annotationEditorLayer')).toHaveClass(/inkEditing/);
    await page.getByLabel('PDF pages').evaluate(element => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([], 'stamp.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    });
    await expect(page.getByRole('alert')).toHaveText('This browser cannot save full-color images. Use Trace signature for a dark PNG or JPEG signature, or Draw signature to sign by hand.');
    await expect(page.locator('.stampEditor')).toHaveCount(0);
  }

  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 144;
    canvas.height = 48;
    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = '#134681';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, 40);
    ctx.bezierCurveTo(27, 35, 24, 3, 43, 10);
    ctx.bezierCurveTo(57, 14, 22, 55, 64, 23);
    ctx.bezierCurveTo(79, 50, 78, 5, 89, 28);
    ctx.bezierCurveTo(98, 42, 125, 18, 137, 26);
    ctx.stroke();
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const chosen = page.waitForEvent('filechooser');
  await (hasWorkerCanvas ? addImage : page.getByRole('button', { name: 'Trace signature' })).click();
  await (await chosen).setFiles({ name: 'signature.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const stampPage = page.locator('.pdfViewer .page').last();
  const stamp = stampPage.locator(hasWorkerCanvas ? '.stampEditor' : '.signatureEditor');
  await expect(stamp).toBeVisible();
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  if (hasWorkerCanvas) await expect(stamp.getByRole('img')).toBeVisible();
  else {
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(stamp).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(stamp).toBeVisible();
    await stamp.click();
    await expect(stamp.locator('.resizer.bottomRight')).toBeVisible();
  }
  const before = (await stamp.boundingBox())!;
  const pageBounds = (await stampPage.boundingBox())!;
  const start = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(pageBounds.x + pageBounds.width * .35, pageBounds.y + pageBounds.height * .72, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await stamp.boundingBox())?.y ?? 0).toBeGreaterThan(before.y + 75);

  await stamp.click();
  const handle = stamp.locator('.resizer.bottomRight');
  await expect(handle).toBeVisible();
  const placed = (await stamp.boundingBox())!;
  const corner = (await handle.boundingBox())!;
  const cornerX = corner.x + corner.width / 2;
  const cornerY = corner.y + corner.height / 2;
  await page.mouse.move(cornerX, cornerY);
  await page.mouse.down();
  await page.mouse.move(cornerX + (cornerX - placed.x - placed.width / 2) / 3,
    cornerY + (cornerY - placed.y - placed.height / 2) / 3, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await stamp.boundingBox())?.width ?? 0).toBeGreaterThan(placed.width + 10);
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const pending = page.waitForEvent('download');
  await downloadPDF.click();
  await expect(page.getByRole('status').filter({ hasText: 'Download started' })).toBeVisible();
  const output = info.outputPath('image-signed-agreement.pdf');
  await (await pending).saveAs(output);
  const edited = await readFile(output);
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length)).toEqual(source);
  await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toBeEnabled();
  await picker.setInputFiles(output);
  await expect(page.getByRole('textbox', { name: /reviewer/i })).toHaveValue('Pending');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(stampPage.locator('.stampAnnotation')).toHaveCount(1);
  await expect(stampPage.locator('.stampAnnotation')).toBeVisible();
  await page.screenshot({ path: info.outputPath('image-signature-reopened.png') });
});

test('close a PDF safely before and after downloading a changed form', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('pdf-workspace.html');
  const choose = page.getByLabel('Choose PDF file');
  const close = page.getByRole('button', { name: 'Close PDF', exact: true });
  const field = page.getByRole('textbox', { name: /reviewer/i });
  const prompts: string[] = [];
  let discard = false;
  page.on('dialog', async prompt => {
    prompts.push(prompt.message());
    if (discard) await prompt.accept();
    else await prompt.dismiss();
  });
  await choose.setInputFiles('tests/fixtures/pdf-workspace-agreement.pdf');
  await expect(field).toHaveValue('Pending');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await field.fill('Review one');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  const switching = page.context().waitForEvent('page');
  await page.getByRole('link', { name: 'Book Studio (opens in a new tab)' }).click();
  const book = await switching;
  await expect(book.getByLabel('Book title', { exact: true })).toBeVisible();
  await book.close();
  await expect(field).toHaveValue('Review one');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('pdf-unsaved.png') });
  await close.click();
  await expect(field).toHaveValue('Review one');
  const warning = 'Close this PDF and discard the unsaved changes?';
  expect(prompts).toEqual([warning]);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const saved = await readFile(await (await download).path());
  await close.click();
  await expect(page.getByRole('button', { name: 'Open PDF' })).toBeFocused();
  await expect(page.locator('.pdfViewer .page')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Drop a PDF here' })).toBeVisible();
  expect(prompts).toEqual([warning]);
  await choose.setInputFiles({ name: 'Review.pdf', mimeType: 'application/pdf', buffer: saved });
  await expect(field).toHaveValue('Review one');
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('pdf-close.png') });
  await field.fill('Later changes');
  discard = true;
  await close.press('Enter');
  await expect(close).toHaveCount(0);
  expect(prompts).toEqual([warning, warning]);
  await choose.setInputFiles('tests/fixtures/pdf-workspace-agreement.pdf');
  await expect(field).toHaveValue('Pending');
  await close.click();
  await expect(close).toHaveCount(0);
  expect(prompts).toEqual([warning, warning]);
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
  await editor.press('Control+a');
  await page.keyboard.press('Backspace');
  await cancelReplacement();
  await expect(editor).toBeFocused();
  await page.keyboard.type('Review complete');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  await page.getByRole('heading', { name: 'PDF Studio' }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await cancelReplacement();
  await expect(editor).toHaveText('Review complete');
  const edited = await download();
  expect(edited.subarray(0, source.length).equals(source)).toBe(true);
  await picker.setInputFiles({ name: 'Saved review.pdf', mimeType: 'application/pdf', buffer: edited });
  await expect(page.locator('.pdf-name')).toHaveText('Saved review.pdf');
  await expect(page.locator('.freeTextAnnotation')).toHaveCount(1);
});

test('passes a dropped PDF to its original-page workspace and keeps the existing lab draft', async ({ page, context }, info) => {
  const source = await readFile('tests/fixtures/pdf-workspace-agreement.pdf');
  await page.goto('conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('Original project note.'),
  });
  const draft = page.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await draft.locator('p').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Still editing.');
  await expect(draft).toHaveText('Original project note. Still editing.');

  const fileName = 'Agreement #2 & notes.PDF';
  const transfer = await page.evaluateHandle(({ bytes, name }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }));
    return data;
  }, { bytes: [...source], name: fileName });
  await page.getByRole('region', { name: 'Local file import' }).dispatchEvent('drop', { dataTransfer: transfer });
  await expect(page.getByRole('heading', { name: fileName, exact: true })).toBeVisible();

  const nextPage = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Open in PDF Studio (new tab)', exact: true }).click();
  const pdf = await nextPage;
  const field = pdf.getByRole('textbox', { name: /reviewer/i });
  await expect(pdf.locator('.pdf-name')).toHaveText(fileName);
  await expect(field).toHaveValue('Pending');
  expect(new URL(pdf.url()).hash).toBe('');
  expect(await pdf.evaluate(() => window.opener)).toBeNull();
  await field.fill('Saved from the lab');
  const pending = pdf.waitForEvent('download');
  await pdf.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const output = info.outputPath('agreement-edited.pdf');
  await (await pending).saveAs(output);
  const edited = await readFile(output);
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length).equals(source)).toBe(true);
  await pdf.screenshot({ path: info.outputPath('pdf-workspace.png') });
  await pdf.close();

  await page.getByRole('navigation', { name: 'Imported files', exact: true })
    .getByRole('button', { name: 'notes.md', exact: true }).click();
  await expect(draft).toHaveText('Original project note. Still editing.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(draft).toHaveText('Original project note.');
});

test('opens a Book Studio PDF in its own workspace while preserving the manuscript and undo', async ({ page, context }, info) => {
  const source = await readFile('tests/fixtures/pdf-workspace-agreement.pdf');
  await page.goto('book-studio.html');
  const manuscript = page.locator('.sheet [contenteditable=true]').first();
  await manuscript.click();
  await page.keyboard.insertText('Manuscript draft');
  await expect(manuscript).toHaveText('Manuscript draft');

  const switchApp = page.getByRole('link', { name: 'PDF Studio (opens in a new tab)' });
  const studioPage = context.waitForEvent('page');
  await switchApp.click();
  const studio = await studioPage;
  await expect(studio.getByRole('heading', { name: 'PDF Studio' })).toBeVisible();
  await expect(studio.getByRole('link', { name: 'Book Studio (opens in a new tab)' })).toHaveAttribute('href', './book-studio.html');
  const pdfChooser = studio.waitForEvent('filechooser');
  await studio.getByRole('button', { name: 'Open PDF', exact: true }).click();
  expect(await (await pdfChooser).element().getAttribute('accept')).toContain('.pdf');
  await studio.close();
  await expect(manuscript).toHaveText('Manuscript draft');

  const fileName = 'Book agreement #2.PDF';
  await expect(page.getByLabel('Open book project file')).toHaveAttribute('accept', /\.pdf/);
  const transfer = await page.evaluateHandle(({ bytes, name }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }));
    return data;
  }, { bytes: [...source], name: fileName });
  await manuscript.dispatchEvent('drop', { dataTransfer: transfer });

  const openInWorkspace = page.getByRole('button', { name: 'Open in PDF Studio', exact: true });
  await expect(page.getByText(fileName, { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(openInWorkspace).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('book-studio-pdf-selected.png') });
  const nextPage = context.waitForEvent('page');
  await openInWorkspace.click();
  const pdf = await nextPage;
  await expect(pdf.locator('.pdf-name')).toHaveText(fileName);
  const field = pdf.getByRole('textbox', { name: /reviewer/i });
  await expect(field).toHaveValue('Pending');
  await field.fill('Reviewed from Book Studio');
  const saved = pdf.waitForEvent('download');
  await pdf.getByRole('button', { name: 'Download PDF' }).click();
  const edited = await readFile(await (await saved).path());
  expect(edited.length).toBeGreaterThan(source.length);
  expect(edited.subarray(0, source.length)).toEqual(source);
  await pdf.close();

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ }).click();
  await (await chooser).setFiles({ name: 'Saved agreement.pdf', mimeType: 'application/pdf', buffer: edited });
  await expect(page.getByText('Saved agreement.pdf', { exact: true })).toBeVisible();
  const reopenedPage = context.waitForEvent('page');
  await openInWorkspace.click();
  const reopened = await reopenedPage;
  await expect(reopened.getByRole('textbox', { name: /reviewer/i })).toHaveValue('Reviewed from Book Studio');
  await reopened.close();

  await expect(manuscript).toHaveText('Manuscript draft');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(manuscript).toHaveText('');
});

test('rejects remote PDF handoff links and keeps the local file picker available', async ({ page }) => {
  let attempted = false;
  await page.route('https://example.test/**', route => {
    attempted = true;
    return route.abort();
  });
  await page.goto('pdf-workspace.html#pdf=https%3A%2F%2Fexample.test%2Fsample.pdf&name=sample.pdf');
  await expect(page.getByRole('alert')).toHaveText('The selected PDF is unavailable. Choose the file again.');
  await expect(page.getByRole('button', { name: 'Choose a PDF', exact: true })).toBeEnabled();
  expect(attempted).toBe(false);
});
