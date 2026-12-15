import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';

const frameHeight = (locator: Locator) => locator.evaluate(element => Number.parseFloat(element.style.height));

test('copies connected board objects with a separate editable document and cuts as one undoable action', async ({ page, browserName }, info) => {
  test.setTimeout(75_000);
  const mime = 'application/x-fountain-whiteboard+json';
  const webkitClipboardUnavailable = browserName === 'webkit' && process.platform === 'win32';
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  await page.goto('/whiteboard.html');
  await page.getByRole('button', { name: '+ Document frame' }).click();
  const originalDoc = stage.getByRole('textbox', { name: 'Launch checklist' });
  await expect(originalDoc.locator('td').getByText('Mina', { exact: true })).toBeVisible();
  await originalDoc.press('Escape');
  await page.getByRole('button', { name: '+ Approval card' }).click();
  const originalShape = stage.locator('button[data-kind="custom"]');
  await originalShape.press('F2');
  await stage.getByRole('button', { name: 'Approve release' }).press('Space');
  await stage.getByRole('button', { name: 'Reopen review' }).press('Escape');
  const originalFrame = stage.getByRole('button', { name: 'Launch checklist', exact: true });
  await originalFrame.press('Enter');
  await originalShape.press('Shift+Enter');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  const sourceLinks = stage.locator('[data-board-connector]');
  await expect(sourceLinks).toHaveCount(4);
  const originalIds = [await originalFrame.getAttribute('data-board-id'), await originalShape.getAttribute('data-board-id')];

  await page.evaluate(type => {
    const capture = document.body.dataset;
    document.addEventListener('copy', event => {
      capture.selectionHtml = event.clipboardData?.getData('text/html');
      capture.selectionJson = event.clipboardData?.getData(type);
      capture.selectionPlain = event.clipboardData?.getData('text/plain');
    }, { once: true });
  }, mime);
  await originalShape.press('ControlOrMeta+c');
  await expect(page.locator('#board-status')).toHaveText('Board selection copied.');
  const copied = await page.locator('body').evaluate(element => ({ html: element.dataset.selectionHtml!,
    json: element.dataset.selectionJson!, plain: element.dataset.selectionPlain! }));
  expect(copied.html).toContain('data-fountain-whiteboard=');
  expect(copied.plain).toContain('Launch checklist');
  expect(copied.plain).toContain('Approved');
  const bundle = JSON.parse(copied.json);
  expect(bundle.content.map((node: { type: string }) => node.type)).toEqual(['board_document_frame', 'board_custom_shape', 'board_connector']);
  expect(bundle.documents[0].id).toBe(bundle.content[0].attrs.documentId);

  const destination = await page.context().newPage();
  await destination.goto('/whiteboard.html');
  const target = destination.getByRole('region', { name: 'Launch plan canvas' });
  const pastedFrame = target.getByRole('button', { name: 'Launch checklist', exact: true });
  const pastedShape = target.locator('button[data-kind="custom"]');
  const targetLinks = target.locator('[data-board-connector]');
  if (!webkitClipboardUnavailable) {
    // A real paste into a separate tab also checks the plain representation in an outside control.
    await destination.evaluate(() => { const field = document.createElement('textarea'); field.id = 'external-clipboard-target'; document.body.prepend(field); });
    const outside = destination.locator('#external-clipboard-target');
    await outside.press('ControlOrMeta+v');
    await expect(outside).toHaveValue(copied.plain);
    await outside.evaluate(element => element.remove());
    await destination.evaluate(type => {
      document.addEventListener('paste', event => {
        const transfer = event.clipboardData;
        document.body.dataset.boardPaste = JSON.stringify({
          target: (event.target as HTMLElement).tagName,
          active: document.activeElement?.id,
          types: Array.from(transfer?.types ?? []),
          marker: transfer?.getData('text/html').includes('data-fountain-whiteboard'),
          custom: transfer?.getData(type).length,
        });
      }, { once: true });
    }, mime);
    await target.press('ControlOrMeta+v');
    await info.attach('native-paste-delivery', { body: (await destination.locator('body').getAttribute('data-board-paste')) ?? 'No paste event', contentType: 'text/plain' });
    await expect(pastedFrame).toBeVisible();
    await destination.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(pastedFrame).toHaveCount(0);
  } else test.info().annotations.push({ type: 'environment', description: 'Windows WebKit uses event transfer because its native event-authored clipboard drops data.' });
  // Some clipboard managers retain only standard types. Transfer the actual captured HTML with no custom data.
  const handled = await target.evaluate((element, html) => {
    const transfer = new DataTransfer();
    transfer.setData('text/html', html);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: transfer });
    return !element.dispatchEvent(event);
  }, copied.html);
  expect(handled).toBe(true);
  await expect(destination.locator('#board-status')).toHaveText('Board objects pasted.');
  await expect(pastedFrame).toHaveAttribute('aria-pressed', 'true');
  await expect(pastedShape).toHaveAttribute('aria-pressed', 'true');
  expect(await pastedFrame.getAttribute('data-board-id')).not.toBe(originalIds[0]);
  expect(await pastedShape.getAttribute('data-board-id')).not.toBe(originalIds[1]);
  await expect(targetLinks).toHaveCount(4);
  await expect(target.locator('[data-custom-shape]').getByRole('status')).toHaveText('Approved');
  await pastedFrame.press('F2');
  const copiedDoc = target.getByRole('textbox', { name: 'Launch checklist' });
  await expect(copiedDoc.getByRole('columnheader', { name: 'Owner' })).toBeVisible();
  await copiedDoc.locator('td').getByText('Mina', { exact: true }).click();
  await destination.keyboard.press('End');
  await destination.keyboard.insertText(' Ortiz');
  await expect(copiedDoc.locator('td').getByText('Mina Ortiz', { exact: true })).toBeVisible();
  await destination.screenshot({ path: info.outputPath('clipboard-document-copy.png'), fullPage: true });
  await copiedDoc.press('Escape');
  await destination.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(pastedFrame).toHaveCount(0);
  await expect(pastedShape).toHaveCount(0);
  await expect(targetLinks).toHaveCount(3);
  await destination.getByRole('button', { name: 'Redo', exact: true }).click();
  await pastedFrame.press('F2');
  await expect(copiedDoc.locator('td').getByText('Mina Ortiz', { exact: true })).toBeVisible();

  await page.bringToFront();
  await originalFrame.press('F2');
  await expect(originalDoc.locator('td').getByText('Mina', { exact: true })).toBeVisible();
  await originalDoc.press('Escape');
  await originalShape.press('Shift+Enter');
  const blockedCut = await originalShape.evaluate(element => {
    const data = new DataTransfer();
    data.setData = () => { throw new Error('Clipboard write rejected'); };
    const event = new ClipboardEvent('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    return element.dispatchEvent(event);
  });
  expect(blockedCut).toBe(true);
  await expect(page.locator('#board-status')).toHaveText('The clipboard selection could not be transferred.');
  await expect(originalFrame).toHaveCount(1);
  await expect(originalShape).toHaveCount(1);
  await originalShape.press('ControlOrMeta+x');
  await expect(page.locator('#board-status')).toHaveText('Board selection cut.');
  await expect(originalFrame).toHaveCount(0);
  await expect(originalShape).toHaveCount(0);
  await expect(sourceLinks).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(originalFrame).toHaveCount(1);
  await expect(originalShape).toHaveCount(1);
  await expect(sourceLinks).toHaveCount(4);
});

test('uses an interactive custom shape with board history, connectors, and a portable fallback', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const tile = stage.locator('button[data-kind="custom"]');
  const component = stage.locator('[data-custom-shape]');
  const approve = component.getByRole('button', { name: 'Approve release' });
  const reopen = component.getByRole('button', { name: 'Reopen review' });
  await page.getByRole('button', { name: '+ Approval card' }).click();
  await expect(tile).toBeFocused();
  await tile.press('F2');
  await expect(approve).toBeFocused();
  await approve.press('Space');
  await expect(reopen).toBeFocused();
  await expect(component.getByRole('status')).toHaveText('Approved');
  await reopen.press('Escape');
  await expect(tile).toBeFocused();
  await tile.press('ControlOrMeta+z');
  await expect(component.getByRole('status')).toHaveText('Pending review');
  await stage.getByRole('button', { name: /Launch brief/ }).press('Enter');
  await approve.click();
  await expect(component.getByRole('status')).toHaveText('Approved');
  await reopen.press('Escape');
  await expect(tile).toBeFocused();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('Shape width').fill('276');
  await page.getByRole('button', { name: 'Apply shape size' }).click();
  await expect(component).toHaveCSS('width', '276px');
  await stage.getByRole('button', { name: /Launch brief/ }).press('Enter');
  await tile.press('Shift+Enter');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  const link = stage.locator('[data-board-connector]').last();
  const original = await link.getAttribute('d');
  await tile.press('Enter');
  const oldLeft = Number.parseFloat(await tile.evaluate(button => button.style.left));
  await tile.press('ArrowRight');
  await expect(component).toHaveCSS('left', `${oldLeft + 8}px`);
  await expect(link).not.toHaveAttribute('d', original!);
  await page.getByRole('button', { name: 'Fit to board' }).click();
  const box = await tile.boundingBox();
  const start = { x: box!.x + box!.width * .8, y: box!.y + box!.height * .2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 34, start.y, { steps: 4 });
  await expect(component).not.toHaveCSS('translate', 'none');
  await page.mouse.up();
  const movedLeft = Number.parseFloat(await tile.evaluate(button => button.style.left));
  expect(movedLeft).toBeGreaterThan(oldLeft + 24);
  await expect(component).toHaveCSS('left', `${movedLeft}px`);
  await page.screenshot({ path: info.outputPath('custom-approval-card.png'), fullPage: true });
  const canvas = stage.locator('.fountain-board__canvas');
  const initialCamera = await canvas.evaluate(element => element.style.transform);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => canvas.evaluate(element => element.style.transform)).not.toBe(initialCamera);

  async function downloadArtwork(format: 'SVG' | 'PNG', filename: string) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format}`, exact: true }).click();
    const file = info.outputPath(filename);
    await (await pending).saveAs(file);
    return readFile(file);
  }
  const svg = (await downloadArtwork('SVG', 'approval.svg')).toString('utf8');
  const png = await downloadArtwork('PNG', 'approval.png');
  const linkId = (await link.getAttribute('data-board-connector'))!;
  const artwork = await page.evaluate(async ({ svg, png, linkId }) => {
    const exported = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const shape = exported.querySelector('[data-kind="custom"]')!;
    const drawing = shape.querySelector('[transform]')!;
    const [x, y] = drawing.getAttribute('transform')!.slice(10, -1).split(' ').map(Number);
    const [left, top, width, height] = exported.documentElement.getAttribute('viewBox')!.split(' ').map(Number);
    const badge = drawing.querySelector('rect[fill="#d5f2e6"]')!;
    const image = new Image();
    image.src = png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixelX = Math.floor((x + 108 - left) * canvas.width / width);
    const pixelY = Math.floor((y + Number(badge.getAttribute('y')) + 12 - top) * canvas.height / height);
    return {
      x, labels: [...drawing.querySelectorAll('text')].map(text => text.textContent), title: shape.querySelector('title')?.textContent,
      paths: drawing.querySelectorAll('path').length, badge: [...context.getImageData(pixelX, pixelY, 1, 1).data],
      active: shape.querySelectorAll('script, foreignObject, button, a').length,
      linkPath: exported.querySelector(`[data-board-connector="${linkId}"]`)?.getAttribute('d'),
    };
  }, { svg, png: `data:image/png;base64,${png.toString('base64')}`, linkId });
  expect(artwork).toEqual({ x: movedLeft, labels: ['Release approval', 'Approved'], title: 'Release approval · Approved',
    paths: 1, badge: [213, 242, 230, 255], active: 0, linkPath: await link.getAttribute('d') });
  expect(svg).not.toContain('Reopen review');
  await expect(tile).toHaveAttribute('aria-pressed', 'true');

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const saved = info.outputPath('approval.fountain-board.json');
  await (await downloaded).saveAs(saved);
  const file = JSON.parse(await readFile(saved, 'utf8'));
  const custom = file.content.find((node: { type: string }) => node.type === 'board_custom_shape');
  expect(custom.attrs).toMatchObject({ data: { approved: true }, width: 276, x: movedLeft });
  await page.reload();
  await page.getByLabel('Open a Fountain board').setInputFiles(saved);
  await expect(component.getByRole('status')).toHaveText('Approved');
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  await expect(reopen).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Read-only view' }).uncheck();
  custom.attrs.shapeType = 'unregistered.approval';
  custom.attrs.label = 'Review <img src=x>';
  await page.getByLabel('Open a Fountain board').setInputFiles({
    name: 'portable-approval.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(component).toHaveCount(0);
  await expect(tile).toHaveText('Review <img src=x>');
  await expect(tile.locator('img')).toHaveCount(0);
  await expect(stage.locator('[data-board-connector]')).toHaveCount(4);
  const fallback = (await downloadArtwork('SVG', 'approval-fallback.svg')).toString('utf8');
  const fallbackText = await page.evaluate(svg => {
    const shape = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('[data-kind="custom"]')!;
    return { text: shape.querySelector('text')?.textContent, artwork: shape.querySelector('[transform], image') !== null };
  }, fallback);
  expect(fallbackText).toEqual({ text: 'Review <img src=x>', artwork: false });
});

test('fits a document frame to edited contents, bounds scrolling, and preserves manual sizing', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const title = 'Launch checklist';
  const tile = stage.getByRole('button', { name: title, exact: true });
  const frame = stage.getByRole('region', { name: title, exact: true });
  const doc = frame.getByRole('textbox', { name: title });
  await page.getByRole('button', { name: '+ Document frame' }).click();
  await expect(doc).toBeFocused();
  await expect(page.getByLabel('Minimum height')).toHaveValue('260');
  const original = await frameHeight(frame);
  await doc.getByText('Add review notes here.', { exact: true }).click();
  await page.keyboard.press('End');
  await frame.getByRole('button', { name: 'Add table' }).click();
  await expect(doc.locator('table')).toHaveCount(2);
  await expect.poll(() => frameHeight(frame)).toBeGreaterThan(original + 40);

  await doc.press('ControlOrMeta+z');
  await expect(doc.locator('table')).toHaveCount(1);
  await expect.poll(() => frameHeight(frame)).toBe(original);
  await doc.getByText('Add review notes here.', { exact: true }).click();
  await page.keyboard.press('End');
  for (let index = 1; index <= 9; index++) {
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(`Review note ${index}`);
  }
  await expect(doc.getByText('Review note 9', { exact: true })).toBeVisible();
  await expect.poll(() => frame.evaluate(element => element.scrollHeight > element.clientHeight + 40)).toBe(true);
  const viewport = await stage.boundingBox(), grown = await frame.boundingBox();
  expect(grown!.y).toBeGreaterThan(viewport!.y);
  expect(grown!.y + grown!.height).toBeLessThan(viewport!.y + viewport!.height);
  await frame.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(doc.getByText('Review note 9', { exact: true })).toBeInViewport();
  const controls = await frame.getByRole('group', { name: 'Document controls' }).boundingBox();
  expect(controls!.y).toBeGreaterThanOrEqual(grown!.y);
  expect(controls!.y).toBeLessThan(grown!.y + 10);
  await expect(stage.locator('button[data-kind="document-frame"]')).toHaveCSS('opacity', '0');
  await page.screenshot({ path: info.outputPath('document-frame-auto-height.png'), fullPage: true });
  const measured = await frameHeight(stage.locator('button[data-kind="document-frame"]'));
  const svgDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  const image = info.outputPath('auto-height-board.svg');
  await (await svgDownload).saveAs(image);
  const exported = await page.evaluate(svg => {
    const vector = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const clipped = vector.querySelector('g[data-kind="document-frame"] > g[clip-path]')!;
    const id = clipped.getAttribute('clip-path')!.match(/^url\(#(.+)\)$/)![1]!;
    const bounds = vector.getElementById(id)!.querySelector('rect')!;
    // The artwork border is inset by half a stroke on each side.
    const border = clipped.querySelector('g[transform] > rect[stroke]')!;
    return {
      clipHeight: Number(bounds.getAttribute('height')),
      paintedHeight: Number(border.getAttribute('height')) + Number(border.getAttribute('stroke-width') ?? 1),
    };
  }, await readFile(image, 'utf8'));
  expect(exported).toEqual({ clipHeight: measured, paintedHeight: measured });

  await doc.press('Escape');
  await expect(tile).toBeFocused();
  const footprint = await frameHeight(tile);
  expect(footprint).toBeGreaterThan(await stage.evaluate(element => element.clientHeight));
  const auto = page.getByLabel('Fit document contents');
  await auto.uncheck();
  await page.getByLabel('Frame height').fill('210');
  await page.getByRole('button', { name: 'Apply frame details' }).click();
  await expect(tile).toHaveCSS('height', '210px');
  await tile.press('F2');
  await expect(frame).toHaveCSS('height', '210px');
  await doc.press('Escape');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => frameHeight(tile)).toBe(footprint);
  await expect(auto).toBeChecked();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const file = info.outputPath('auto-height-board.fountain-board.json');
  await (await download).saveAs(file);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  expect(saved.content.find((node: { type: string }) => node.type === 'board_document_frame').attrs)
    .toMatchObject({ height: 260, heightMode: 'auto' });
  await page.reload();
  await page.getByLabel('Open a Fountain board').setInputFiles(file);
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  await tile.press('F2');
  await expect(doc.getByText('Review note 9', { exact: true })).toBeVisible();
  await expect.poll(() => frameHeight(frame)).toBeGreaterThan(original + 80);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => {
    const canvas = await stage.boundingBox(), opened = await frame.boundingBox();
    return !!canvas && !!opened && opened.x >= canvas.x && opened.x + opened.width <= canvas.x + canvas.width
      && opened.y >= canvas.y && opened.y + opened.height <= canvas.y + canvas.height;
  }).toBe(true);
});

test('edits a separate document in the canvas and reopens its table from a board file', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  await page.getByRole('button', { name: '+ Document frame' }).click();
  const surface = stage.getByRole('region', { name: 'Launch checklist' });
  const doc = surface.getByRole('textbox', { name: 'Launch checklist' });
  const mina = doc.locator('td').getByText('Mina', { exact: true });
  const tile = stage.getByRole('button', { name: 'Launch checklist', exact: true });
  await expect(doc).toBeFocused();
  await expect(doc.getByRole('columnheader', { name: 'Owner' })).toBeVisible();
  await mina.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Patel');
  await expect(doc.locator('td').getByText('Mina Patel', { exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(mina).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(doc.locator('td').getByText('Mina Patel', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('document-frame-edit.png'), fullPage: true });

  await page.keyboard.press('Escape');
  await expect(tile).toBeFocused();
  const initialX = Number.parseFloat(await tile.evaluate(button => button.style.left));
  await tile.press('ArrowRight');
  await expect(tile).toHaveCSS('left', `${initialX + 8}px`);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tile).toHaveCSS('left', `${initialX}px`);
  await tile.press('F2');
  await expect(doc.locator('td').getByText('Mina Patel', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  await expect(surface).toHaveCount(0);
  await tile.press('F2');
  await expect(doc).toHaveAttribute('contenteditable', 'false');
  await expect(surface.getByRole('button', { name: 'Add table' })).toHaveCount(0);
  await surface.getByRole('button', { name: 'Close document' }).click();

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const download = await downloaded;
  const saved = info.outputPath('launch-frame.fountain-board.json');
  await download.saveAs(saved);
  const file = JSON.parse(await readFile(saved, 'utf8'));
  const frame = file.content.find((node: { type: string }) => node.type === 'board_document_frame');
  expect(file.documents).toHaveLength(1);
  expect(file.documents[0].id).toBe(frame.attrs.documentId);
  expect(frame.content).toBeUndefined();
  const imageDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  const snapshot = info.outputPath('launch-frame.svg');
  await (await imageDownload).saveAs(snapshot);
  const svg = await readFile(snapshot, 'utf8');
  expect(svg).toContain('data-kind="document-frame"');
  expect(svg).toContain('Launch checklist');
  expect(svg).toContain('Review the release criteria before publishing.');
  expect(svg).toContain('Mina Patel');
  expect(svg).not.toContain('Close document');
  const pngDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  const pngPath = info.outputPath('launch-frame.png');
  await (await pngDownload).saveAs(pngPath);
  const png = await readFile(pngPath);
  const headerColor = await page.evaluate(async ({ svg, data }) => {
    const vector = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    const preview = vector.querySelector('[data-kind="document-frame"] g[transform]')!;
    const header = preview.querySelector('rect[fill="#ebe5f8"]')!;
    const [left, top, width, height] = vector.getAttribute('viewBox')!.split(' ').map(Number);
    const [x, y] = preview.getAttribute('transform')!.slice(10, -1).split(' ').map(Number);
    const image = new Image();
    image.src = data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixelX = (x + Number(header.getAttribute('x')) + Number(header.getAttribute('width')) - 6 - left) * canvas.width / width;
    const pixelY = (y + Number(header.getAttribute('y')) + 5 - top) * canvas.height / height;
    return Array.from(context.getImageData(Math.floor(pixelX), Math.floor(pixelY), 1, 1).data);
  }, { svg, data: `data:image/png;base64,${png.toString('base64')}` });
  expect(headerColor).toEqual([235, 229, 248, 255]);

  await page.reload();
  await expect(tile).toHaveCount(0);
  await page.getByLabel('Open a Fountain board').setInputFiles(saved);
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  await tile.press('F2');
  const reopenedOwner = doc.locator('td').getByText('Mina Patel', { exact: true });
  await expect(reopenedOwner).toBeVisible();
  await expect(doc.getByRole('columnheader', { name: 'Owner' })).toBeVisible();
  await reopenedOwner.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('-Hall');
  await expect(doc.locator('td').getByText('Mina Patel-Hall', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  // Reimporting a snapshot never overwrites a document still referenced by board history.
  await page.getByLabel('Open a Fountain board').setInputFiles(saved);
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  await tile.press('F2');
  await expect(reopenedOwner).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await tile.press('F2');
  await expect(doc.locator('td').getByText('Mina Patel-Hall', { exact: true })).toBeVisible();

  await page.reload();
  await page.getByLabel('Open a Fountain board').setInputFiles({
    name: 'placement-only.fountain-board.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...file, documents: undefined })),
  });
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  const fallback = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  const fallbackFile = info.outputPath('launch-frame-placement-only.svg');
  await (await fallback).saveAs(fallbackFile);
  const fallbackSVG = await readFile(fallbackFile, 'utf8');
  expect(fallbackSVG).toContain('Launch checklist');
  expect(fallbackSVG).not.toContain('Mina Patel');
  expect(fallbackSVG).not.toContain('Review the release criteria before publishing.');
});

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
  const formatText = page.getByRole('button', { name: 'Format text', exact: true });
  await note.press('Enter');
  await formatText.click();
  const dialog = page.getByRole('dialog', { name: 'Edit card text' });
  const draft = dialog.getByRole('textbox', { name: 'Formatted card text' });
  await expect(draft).toBeFocused();
  await draft.press('Control+a');
  await dialog.getByRole('button', { name: 'Bold', exact: true }).press('Enter');
  await expect(draft.locator('strong').first()).toHaveText('Launch brief');
  await draft.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(formatText).toBeFocused();
  await expect(note.locator('strong')).toHaveCount(0);

  await formatText.click();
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
  await expect(card).toBeFocused();
  await page.screenshot({ path: info.outputPath('reopened-rich-card.png'), fullPage: true });
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  const readText = page.getByRole('button', { name: 'Read text', exact: true });
  await readText.click();
  const reader = page.getByRole('dialog', { name: 'Read card text' });
  await expect(reader.getByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
  await expect(reader.getByRole('listitem')).toHaveText(['Export the changelog', 'Send the release notice']);
  await expect(reader.getByRole('button', { name: 'Save text' })).toHaveCount(0);
  await reader.getByRole('button', { name: 'Close' }).click();
  await expect(readText).toBeFocused();
});

test('draws and erases ink with pointer and keyboard, then reopens the strokes', async ({ page }, info) => {
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const tools = page.getByRole('group', { name: 'Drawing tools' });
  const pen = tools.getByRole('button', { name: 'Pen', exact: true });
  const strokes = stage.locator('[data-board-stroke]');
  const line = (index: number) => strokes.nth(index).locator('.fountain-board__ink-line');
  await tools.getByRole('combobox', { name: 'Ink color' }).selectOption('teal');
  await tools.getByRole('combobox', { name: 'Line width' }).selectOption('8');
  await pen.click();
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
  await stage.scrollIntoViewIfNeeded();
  const box = await stage.boundingBox();
  if (!box) throw new Error('Canvas is not rendered.');
  const start = { x: box.x + 95, y: box.y + 350 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 45, start.y + 35, { steps: 8 });
  await page.mouse.move(start.x + 105, start.y - 22, { steps: 10 });
  await expect(strokes).toHaveCount(0);
  await expect(stage.locator('.fountain-board__ink > path')).toHaveAttribute('d', / L/);
  await page.mouse.up();
  await expect(strokes).toHaveCount(1);
  await expect(line(0)).toHaveAttribute('data-ink-color', 'teal');
  await expect(line(0)).toHaveAttribute('stroke-width', '8');
  const original = await line(0).getAttribute('d');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(strokes).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(line(0)).toHaveAttribute('d', original!);

  await pen.click();
  await stage.press('Enter');
  await stage.press('ArrowRight');
  await stage.press('Escape');
  await expect(strokes).toHaveCount(1);
  await expect(stage.locator('.fountain-board__ink > path')).not.toHaveAttribute('d', /./);
  await stage.press('Enter');
  await stage.press('Shift+ArrowRight');
  await stage.press('ArrowDown');
  await stage.press('Enter');
  await expect(strokes).toHaveCount(2);

  const firstObject = page.getByRole('button', { name: /Stroke 1 · teal/ });
  await firstObject.press('Enter');
  await expect(stage).toBeFocused();
  await stage.press('ArrowRight');
  await expect(line(0)).not.toHaveAttribute('d', original!);
  const moved = await line(0).getAttribute('d');
  await tools.getByRole('button', { name: 'Eraser', exact: true }).click();
  await stage.scrollIntoViewIfNeeded();
  const newBox = await stage.boundingBox();
  if (!newBox) throw new Error('Canvas is not rendered.');
  await page.mouse.move(newBox.x + 103, newBox.y + 350);
  await page.mouse.down();
  await page.mouse.move(newBox.x + 148, newBox.y + 385, { steps: 8 });
  await page.mouse.up();
  await expect(strokes).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const allPaths = await strokes.locator('.fountain-board__ink-line').evaluateAll(elements => elements.map(element => element.getAttribute('d')));
  expect(allPaths).toContain(moved);
  await expect(strokes).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('board-drawings.png'), fullPage: true });

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const output = info.outputPath('drawings.fountain-board.json');
  await (await download).saveAs(output);
  await page.reload();
  await page.getByLabel('Open a Fountain board').setInputFiles(output);
  await expect(strokes).toHaveCount(2);
  const reopened = await strokes.locator('.fountain-board__ink-line').evaluateAll(elements => elements.map(element => element.getAttribute('d')));
  expect(reopened.sort()).toEqual(allPaths.sort());
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  await expect(pen).toBeDisabled();
  await expect(strokes).toHaveCount(2);
});

test('imports a real image, describes and connects it, then reopens the embedded pixels', async ({ page }, info) => {
  const path = 'tests/fixtures/cross-container-figure.png';
  const source = await readFile(path);
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '+ Image', exact: true }).click();
  await (await picker).setFiles(path);
  const image = stage.locator('button[data-kind="image"]');
  await expect(image).toHaveCount(1);
  const pictured = image.locator('img');
  const width = source.readUInt32BE(16);
  await expect(pictured).toHaveJSProperty('naturalWidth', width);
  await image.press('F2');
  await expect(page.getByRole('textbox', { name: 'Image description' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Image description' }).fill('Readiness chart for the launch team');
  await page.getByLabel('Image width', { exact: true }).fill('250');
  await page.getByRole('button', { name: 'Apply image details' }).click();
  await expect(image).toHaveAccessibleName('Readiness chart for the launch team');
  await expect(image).toHaveCSS('width', '250px');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(pictured).toHaveAttribute('alt', '');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(pictured).toHaveAttribute('alt', 'Readiness chart for the launch team');
  await image.press('Enter');
  const brief = stage.getByRole('button', { name: /Launch brief/ });
  await brief.press('Shift+Enter');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  const arrow = stage.locator('[data-board-connector]').last();
  const initialPath = await arrow.getAttribute('d');
  await image.press('Enter');
  await image.press('ArrowRight');
  await expect(arrow).not.toHaveAttribute('d', initialPath!);
  const position = await image.evaluate(button => [button.style.left, button.style.top]);

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download board' }).click();
  const saved = info.outputPath('launch-board-with-image.json');
  await (await downloaded).saveAs(saved);
  const file = JSON.parse(await readFile(saved, 'utf8'));
  const placedImage = file.content.find((item: { type: string }) => item.type === 'board_image');
  expect(Buffer.from(placedImage.content[0].attrs.src.split(',')[1], 'base64')).toEqual(source);

  await page.reload();
  await page.getByLabel('Open a Fountain board').setInputFiles(saved);
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  await expect(pictured).toHaveJSProperty('naturalWidth', width);
  await expect(image).toHaveAccessibleName('Readiness chart for the launch team');
  expect(await image.evaluate(button => [button.style.left, button.style.top])).toEqual(position);
  await expect(stage.locator('[data-board-connector]')).toHaveCount(4);
  await page.screenshot({ path: info.outputPath('reopened-board-image.png'), fullPage: true });
  const broken = JSON.stringify(file).replace(placedImage.content[0].attrs.src, `data:image/png;base64,${source.subarray(0, 24).toString('base64')}`);
  await page.getByLabel('Open a Fountain board').setInputFiles({
    name: 'invalid-embedded-image.json', mimeType: 'application/json', buffer: Buffer.from(broken),
  });
  await expect(page.getByRole('status')).toContainText('Could not display cross-container-figure.png.');
  await expect(pictured).toHaveJSProperty('naturalWidth', width);
  await page.locator('#board-image-input').setInputFiles([
    { name: 'readiness.png', mimeType: 'image/png', buffer: source },
    { name: 'unsupported.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') },
  ]);
  await expect(page.getByRole('status')).toContainText('Choose a PNG, JPEG, or WebP image.');
  await expect(image).toHaveCount(1);

  for (const eventType of ['paste', 'drop'] as const) {
    await stage.evaluate((element, { bytes, eventType }) => {
      const event = new MouseEvent(eventType, { bubbles: true, cancelable: true,
        clientX: element.getBoundingClientRect().left + 140, clientY: element.getBoundingClientRect().top + 320 });
      Object.defineProperty(event, eventType === 'paste' ? 'clipboardData' : 'dataTransfer', { value: {
        files: [new File([new Uint8Array(bytes)], `${eventType}.png`, { type: 'image/png' })],
      } });
      element.dispatchEvent(event);
    }, { bytes: [...source], eventType });
    await expect(image).toHaveCount(eventType === 'paste' ? 2 : 3);
  }
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(image).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  await expect(page.getByRole('button', { name: '+ Image' })).toBeDisabled();
  await expect(pictured.first()).toHaveJSProperty('naturalWidth', width);
});

test('imports JPEG and WebP together as one undoable edit', async ({ page }) => {
  await page.goto('/whiteboard.html');
  await page.locator('#board-image-input').setInputFiles([
    'tests/fixtures/whiteboard-readiness.jpg',
    'tests/fixtures/whiteboard-readiness.webp',
  ]);
  const images = page.getByRole('region', { name: 'Launch plan canvas' }).locator('button[data-kind="image"] img');
  await expect(images).toHaveCount(2);
  await expect(images.first()).toHaveAttribute('src', /^data:image\/jpeg;/);
  await expect(images.last()).toHaveAttribute('src', /^data:image\/webp;/);
  await expect(images.first()).toHaveJSProperty('naturalWidth', 48);
  await expect(images.last()).toHaveJSProperty('naturalWidth', 48);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(images).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(images).toHaveCount(2);
});

test('exports the committed board as a full SVG and a matching PNG beyond the viewport', async ({ page }, info) => {
  const source = await readFile('tests/fixtures/cross-container-figure.png');
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const brief = stage.getByRole('button', { name: /Launch brief/ });
  await brief.press('Enter');
  await page.getByRole('button', { name: 'Format text', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit card text' });
  await dialog.getByRole('textbox').press('Control+a');
  await dialog.getByRole('button', { name: 'Bold', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save text', exact: true }).click();
  await expect(brief.locator('strong').first()).toHaveText('Launch brief');
  const boldWeight = await brief.locator('strong').first().evaluate(element => getComputedStyle(element).fontWeight);

  await page.locator('#board-image-input').setInputFiles('tests/fixtures/cross-container-figure.png');
  const photo = stage.locator('button[data-kind="image"]');
  await expect(photo.locator('img')).toHaveJSProperty('naturalWidth', source.readUInt32BE(16));
  await page.getByRole('textbox', { name: 'Image description' }).fill('Launch chart & diagram');
  await page.getByRole('button', { name: 'Apply image details' }).click();
  await brief.press('Shift+Enter');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(stage.locator('[data-board-connector]')).toHaveCount(4);
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  await stage.press('Enter');
  await stage.press('Shift+ArrowRight');
  await stage.press('Shift+ArrowDown');
  await stage.press('Enter');
  const ink = stage.locator('[data-board-stroke] .fountain-board__ink-line');
  await expect(ink).toHaveCount(1);
  const inkPath = await ink.getAttribute('d');
  await stage.screenshot({ path: info.outputPath('export-source.png') });

  const zoom = page.getByRole('button', { name: 'Zoom in' });
  for (let index = 0; index < 4; index += 1) await zoom.click();
  const camera = stage.locator('.fountain-board__canvas');
  const transform = await camera.evaluate(element => element.style.transform);
  // Leave a second stroke in progress to prove exports use committed content.
  await stage.press('Enter');
  await stage.press('ArrowLeft');
  await expect(stage.locator('.fountain-board__ink > path')).toHaveAttribute('d', / L/);

  async function download(format: 'SVG' | 'PNG') {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format}`, exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(`Board exported as ${format}.`);
    const output = info.outputPath(`launch-plan.${format.toLowerCase()}`);
    await (await pending).saveAs(output);
    return readFile(output);
  }
  const vector = await download('SVG');
  const raster = await download('PNG');
  await expect.poll(() => camera.evaluate(element => element.style.transform)).toBe(transform);
  await expect(stage.locator('.fountain-board__ink > path')).toHaveAttribute('d', / L/);

  const checked = await page.evaluate(async ({ svg, png, image }) => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;
    const [left, top, width, height] = root.getAttribute('viewBox')!.split(/\s+/u).map(Number);
    const original = root.querySelector('image')!;
    const load = async (url: string) => {
      const bitmap = new Image();
      bitmap.src = url;
      await bitmap.decode();
      return bitmap;
    };
    const [photograph, exported] = await Promise.all([load(image), load(png)]);
    const measure = document.createElement('canvas');
    const pixels = measure.getContext('2d', { willReadFrequently: true })!;
    const [x, y, imageWidth, imageHeight] = ['x', 'y', 'width', 'height'].map(attr => Number(original.getAttribute(attr)));
    const fit = Math.min(imageWidth / photograph.naturalWidth, imageHeight / photograph.naturalHeight);
    const sampleX = 0.86, sampleY = 0.60;
    const sampleBoardX = x + imageWidth / 2 + (sampleX - 0.5) * photograph.naturalWidth * fit;
    const sampleBoardY = y + imageHeight / 2 + (sampleY - 0.5) * photograph.naturalHeight * fit;
    measure.width = exported.naturalWidth;
    measure.height = exported.naturalHeight;
    pixels.drawImage(exported, 0, 0);
    const actual = Array.from(pixels.getImageData(Math.floor((sampleBoardX - left) * measure.width / width),
      Math.floor((sampleBoardY - top) * measure.height / height), 1, 1).data);
    const firstStroke = root.querySelector('[data-board-stroke]')?.getAttribute('d');
    const ink = firstStroke?.match(/^M (-?\d+) (-?\d+) L/u);
    const inkColor = ink ? Array.from(pixels.getImageData(
      Math.floor((Number(ink[1]) + 16 - left) * measure.width / width),
      Math.floor((Number(ink[2]) - top) * measure.height / height), 1, 1).data) : [];
    measure.width = photograph.naturalWidth;
    measure.height = photograph.naturalHeight;
    pixels.drawImage(photograph, 0, 0);
    const expected = Array.from(pixels.getImageData(Math.floor(sampleX * measure.width), Math.floor(sampleY * measure.height), 1, 1).data);
    return {
      shapes: root.querySelectorAll('[data-board-id]').length,
      arrows: root.querySelectorAll('[data-board-connector]').length,
      strokes: Array.from(root.querySelectorAll('[data-board-stroke]'), node => node.getAttribute('d')),
      text: Array.from(root.querySelectorAll('[data-board-id="brief"] text'), node => [node.textContent, node.getAttribute('font-weight')]),
      title: root.querySelector('title')?.textContent,
      alt: root.querySelector('[data-kind="image"] title')?.textContent,
      asset: original.getAttribute('href') === image,
      vectorSize: [width, height], rasterSize: [exported.naturalWidth, exported.naturalHeight],
      colorDifference: Math.max(...actual.map((value, index) => Math.abs(value - expected[index]))),
      inkColor,
      activeElements: root.querySelectorAll('script, foreignObject, button').length,
    };
  }, { svg: vector.toString('utf8'), png: `data:image/png;base64,${raster.toString('base64')}`, image: `data:image/png;base64,${source.toString('base64')}` });
  expect(checked).toMatchObject({
    shapes: 5, arrows: 4, strokes: [inkPath], title: 'Launch planning board', alt: 'Launch chart & diagram', asset: true, activeElements: 0,
  });
  expect(checked.text).toContainEqual(['Launch brief', boldWeight]);
  expect(checked.rasterSize).toEqual(checked.vectorSize.map(value => value * 2));
  expect(checked.colorDifference).toBeLessThanOrEqual(8);
  expect(checked.inkColor).toEqual([99, 66, 207, 255]);
});

test('exports selected cards and ink with only their internal connectors', async ({ page }, info) => {
  await page.goto('/whiteboard.html');
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  const scope = page.getByLabel('Image export scope');
  await scope.selectOption('selection');
  await page.getByRole('button', { name: 'Download SVG', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Select an object to export.');

  const content = [
    { type: 'board_card', attrs: { id: 'start', kind: 'note', x: 40, y: 50, width: 120, height: 100, text: 'Field notes', color: 'sun' } },
    { type: 'board_card', attrs: { id: 'end', kind: 'rectangle', x: 230, y: 80, width: 140, height: 100, text: 'Review', color: 'mint' } },
    { type: 'board_card', attrs: { id: 'outside', kind: 'note', x: 1000, y: 400, width: 120, height: 100, text: 'Other work', color: 'lilac' } },
    { type: 'board_stroke', attrs: { id: 'underline', points: [[55, 133], [135, 133]], width: 4, color: 'teal' } },
    { type: 'board_stroke', attrs: { id: 'outside-ink', points: [[1000, 390]], width: 4, color: 'ember' } },
    { type: 'board_connector', attrs: { id: 'inside-link', from: 'start', to: 'end' } },
    { type: 'board_connector', attrs: { id: 'outside-link', from: 'end', to: 'outside' } },
  ];
  await page.getByLabel('Open a Fountain board').setInputFiles({
    name: 'field-board.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ type: 'whiteboard', attrs: { version: 2 }, content })),
  });
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  await page.getByRole('checkbox', { name: 'Read-only view' }).check();
  await page.getByRole('button', { name: 'Stroke 1 · teal, 4 px', exact: true }).click();
  const notes = stage.getByRole('button', { name: 'Field notes' });
  const review = stage.getByRole('button', { name: 'Review', exact: true });
  await notes.press('Shift+Enter');
  await review.press('Shift+Enter');
  await expect(notes).toHaveAttribute('aria-pressed', 'true');
  await expect(review).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const canvas = stage.locator('.fountain-board__canvas');
  const camera = await canvas.evaluate(node => node.style.transform);

  async function download(format: 'SVG' | 'PNG') {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format}`, exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(`Selection exported as ${format}.`);
    const file = await pending;
    const filename = `launch-plan-selection.${format.toLowerCase()}`;
    expect(file.suggestedFilename()).toBe(filename);
    const path = info.outputPath(filename);
    await file.saveAs(path);
    return readFile(path);
  }
  const svg = (await download('SVG')).toString('utf8'), png = await download('PNG');
  const report = await page.evaluate(source => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
    const ids = (name: string) => [...svg.querySelectorAll(`[${name}]`)].map(node => node.getAttribute(name));
    return { viewBox: svg.getAttribute('viewBox'), title: svg.querySelector('title')?.textContent,
      cards: ids('data-board-id'), ink: ids('data-board-stroke'), links: ids('data-board-connector') };
  }, svg);
  expect(report).toEqual({ viewBox: '16 26 378 178', title: 'Launch planning selection',
    cards: ['start', 'end'], ink: ['underline'], links: ['inside-link'] });
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([756, 356]);
  await expect.poll(() => canvas.evaluate(node => node.style.transform)).toBe(camera);
  await expect(stage.getByRole('button', { name: 'Other work' })).not.toHaveAttribute('aria-pressed', 'true');
  await expect(notes).toHaveAttribute('aria-pressed', 'true');
  await expect(review).toHaveAttribute('aria-pressed', 'true');
});

test('keeps distant objects in the export and bounds raster memory', async ({ page }, info) => {
  await page.goto('/whiteboard.html');
  const content = [
    { type: 'board_card', attrs: { id: 'northwest', kind: 'note', x: -100_000, y: -100_000,
      width: 120, height: 120, text: 'Start', color: 'sun' } },
    { type: 'board_card', attrs: { id: 'southeast', kind: 'note', x: 100_000, y: 100_000,
      width: 120, height: 120, text: 'Finish', color: 'mint' } },
  ];
  await page.getByLabel('Open a Fountain board').setInputFiles({
    name: 'wide-board.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ type: 'whiteboard', attrs: { version: 2 }, content })),
  });
  await expect(page.getByRole('status')).toHaveText('Board opened.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Board exported as PNG.');
  const output = info.outputPath('wide-board.png');
  await (await pending).saveAs(output);
  const buffer = await readFile(output);
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  expect(width).toBe(height);
  expect(width).toBeGreaterThan(2_800);
  expect(width).toBeLessThanOrEqual(4_096);
  expect(width * height).toBeLessThanOrEqual(8_000_000);
});

test.describe('narrow touch viewport', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('uses touch selection and camera controls while read-only preserves the plan', async ({ page, browserName }, info) => {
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
    await page.getByRole('button', { name: 'Pen', exact: true }).tap();
    await stage.tap({ position: { x: 40, y: 40 } });
    const strokes = stage.locator('[data-board-stroke]');
    await expect(strokes).toHaveCount(1);
    if (browserName === 'chromium') {
      const box = await stage.boundingBox();
      if (!box) throw new Error('Touch canvas is not rendered.');
      const session = await page.context().newCDPSession(page);
      const touch = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(55, 65)] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(85, 91)] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(112, 69)] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
      await expect(strokes).toHaveCount(2);
      await expect(strokes.last().locator('.fountain-board__ink-line')).toHaveAttribute('d', / L/);
    }
    await page.getByRole('checkbox', { name: 'Read-only view' }).check();
    await stage.getByRole('button', { name: /Support handoff/ }).tap();
    await expect(page.getByRole('button', { name: '+ Sticky note', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Apply changes', exact: true })).toBeDisabled();
    await brief.press('Delete');
    await expect(brief).toBeVisible();
    expect(await page.locator('body').evaluate(node => node.scrollWidth)).toBe(390);
    await page.screenshot({ path: info.outputPath('narrow-board.png'), fullPage: true });
  });
});
