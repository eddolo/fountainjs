import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { BarChartExtension, insertBarChart } from 'fountainjs-editor/charts';
import { composeExtensions, CoreExtension, createEditor, Schema, StarterKit, type NodeJSON } from 'fountainjs-editor';
import { exportDOCX, importDOCX } from 'fountainjs-editor/docx';
import { exportEPUB, importEPUB, readEPUBContents } from 'fountainjs-editor/epub';
import { createLabContext } from '../../examples/react-app/src/conversion-lab';
import { schema as bookStudioSchema, type Book } from '../../examples/react-app/src/book-studio/project';
import { chartAlt, crossChapterNotes, firstChapter, imagePath, legacyContentsPath, legacyNCXSource, pairedContents, makeEPUB, makeInheritedTypographyEPUB, makeLegacyEPUB, makeScopedStyleEPUB, nativeMath, nativeNotes, pngChunk, secondChapter } from '../fixtures/epub-fixture';

test('cancel a large Word read and retry without changing the current manuscript', async ({ page }) => {
  // Hold the first two requests at the worker boundary to make cancellation
  // deterministic even on fast machines. Retry uses the real parser.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const stop = Worker.prototype.terminate;
    const held = new Set<Worker>();
    let starts = 0;
    Worker.prototype.postMessage = function (data: unknown, options?: StructuredSerializeOptions | Transferable[]) {
      if (data instanceof File && data.name === 'Survey.docx' && ++starts <= 2) {
        held.add(this);
        document.body.dataset.heldReads = String(starts);
        this.dispatchEvent(new MessageEvent('message', { data: { percent: 42 } }));
        window.addEventListener('finish-file-read', () => {
          this.dispatchEvent(new MessageEvent('message', { data: { percent: 100 } }));
        }, { once: true });
        return;
      }
      Reflect.apply(send, this, [data, options]);
    };
    Worker.prototype.terminate = function () {
      if (held.delete(this)) document.body.dataset.stoppedReads = String(starts);
      stop.call(this);
    };
  });
  const doc = bookStudioSchema.node('doc', {}, [
    bookStudioSchema.node('paragraph', {}, [bookStudioSchema.text('Illustrated survey')]),
  ]);
  const parts = unzipSync(exportDOCX(doc).bytes);
  parts['word/media/unused.bin'] = new Uint8Array(1024 * 1024);
  const file = { name: 'Survey.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(zipSync(parts, { level: 0 })) };
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  await title.fill('Keep my draft');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles(file);
  const checkProgress = async () => {
    await expect(page.getByRole('progressbar', { name: 'Reading Word file' })).toHaveAttribute('value', '42');
    await expect(page.getByText('42%', { exact: true })).toBeVisible();
    await page.evaluate(() => { window.dispatchEvent(new Event('finish-file-read')); });
    const processing = page.getByRole('progressbar', { name: 'Processing Word document' });
    await expect(processing).toBeVisible();
    await expect(processing).not.toHaveAttribute('value');
    await expect(page.locator('.book-read-progress')).not.toContainText('%');
  };
  await expect(page.locator('body')).toHaveAttribute('data-held-reads', '1');
  await checkProgress();
  await page.getByRole('button', { name: 'Cancel opening' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-stopped-reads', '1');
  await page.getByLabel('Word chapter file').setInputFiles(file);
  await expect(page.locator('body')).toHaveAttribute('data-held-reads', '2');
  await checkProgress();
  await page.getByRole('button', { name: 'Cancel chapter import' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-stopped-reads', '2');
  await expect(page.locator('.book-read-progress')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import Word chapter' })).toBeFocused();
  await expect(title).toHaveValue('Keep my draft');
  await picker.setInputFiles(file);
  await expect(page.locator('.sheet [contenteditable=true]').first()).toContainText('Illustrated survey');
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Keep my draft' }).click();
  await expect(title).toHaveValue('Keep my draft');
  await expect(page.locator('.sheet [contenteditable=true]').first()).not.toContainText('Illustrated survey');
});

test('cancels Word validation after the reader finishes without replacing the open draft', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (data: unknown, options?: StructuredSerializeOptions | Transferable[]) {
      if (!(data instanceof File) || data.name !== 'Long.docx') return Reflect.apply(send, this, [data, options]);
      const block = { type: 'paragraph', content: [{ type: 'text', text: 'Unfinished manuscript' }] };
      this.dispatchEvent(new MessageEvent('message', { data: {
        source: new Uint8Array(), document: { type: 'doc', content: Array(20000).fill(block) },
        details: { comments: [], report: { issues: [] } },
      } }));
    };
  });
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  await title.fill('Original draft');
  for (const [input, cancel] of [['Open book project file', 'Cancel opening'], ['Word chapter file', 'Cancel chapter import']]) {
    // Act on the first rendered batch, even on machines faster than a locator poll.
    await page.evaluate(label => {
      delete document.body.dataset.interrupted;
      const observer = new MutationObserver(() => {
        const meter = document.querySelector<HTMLProgressElement>('progress[aria-label="Checking Word blocks"]');
        const button = [...document.querySelectorAll('button')].find(item => item.textContent === label);
        if (!meter || !button || meter.max !== 20000 || meter.value <= 0 || meter.value >= meter.max) return;
        observer.disconnect();
        document.body.dataset.interrupted = label;
        button.click();
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    }, cancel);
    await page.getByLabel(input).setInputFiles({ name: 'Long.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.alloc(1024 * 1024) });
    await expect(page.locator('body')).toHaveAttribute('data-interrupted', cancel);
    await expect(page.locator('.book-read-progress')).toHaveCount(0);
    await expect(title).toHaveValue('Original draft');
    await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Long' })).toHaveCount(0);
  }
});

async function manuscriptClipboard(page: Page, browserName: string, writer: Locator) {
  // Windows Playwright WebKit advertises text/html but returns empty event-authored data.
  // Exercise the actual copy and paste handlers there without claiming native OS coverage.
  const transfer = browserName === 'webkit' && process.platform === 'win32'
    ? await page.evaluateHandle(() => new DataTransfer()) : undefined;
  if (transfer) test.info().annotations.push({ type: 'clipboard', description: 'In-page DataTransfer on Windows WebKit' });
  const clipboard = async (key: string) => {
    if (!transfer) return page.keyboard.press(key);
    const type = key === 'Control+c' ? 'copy' : key === 'Control+x' ? 'cut' : 'paste';
    await writer.evaluate((element, { type, data }) => {
      if (type !== 'paste') data.clearData();
      element.dispatchEvent(new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }));
    }, { type, data: transfer });
  };
  return clipboard;
}

test('copies phrases from lists, quotations and cells without adding blocks', async ({ page, browserName }) => {
  const book = coastalNotesWithBrokenLinks();
  const phrase = { type: 'paragraph', content: [
    { type: 'text', text: 'Use' }, { type: 'text', text: '-chicken stock', marks: [{ type: 'strong' }] },
  ] };
  book.sections[0].body = { type: 'doc', content: [
    { type: 'blockquote', content: [phrase] },
    { type: 'ordered_list', content: [{ type: 'list_item', content: [phrase] }] },
    { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [phrase] }] }] },
    { ...phrase, type: 'heading', attrs: { level: 2 } },
    { type: 'paragraph', content: [{ type: 'text', text: 'Tare seasoning' }] },
  ] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'ingredients.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.locator('.sheet .fountain-editor');
  const clipboard = await manuscriptClipboard(page, browserName, editor);
  const target = editor.locator('p').filter({ hasText: 'Tare' });
  for (const container of ['blockquote', 'li', 'td']) {
    await selectRun(editor.locator(container + ' strong'), '', '-chicken stock', '');
    await clipboard('Control+c');
    await selectRun(target, 'Tare', '', ' seasoning');
    await clipboard('Control+v');
    await expect(target).toHaveText('Tare-chicken stock seasoning');
    await expect(target.locator('strong')).toHaveText('-chicken stock');
    await expect(editor.locator('blockquote, li, td')).toHaveCount(3);
    await page.keyboard.press('Control+z');
    await expect(target).toHaveText('Tare seasoning');
  }
  const heading = editor.locator('h2');
  await selectRun(heading.locator('strong'), '', '-chicken stock', '');
  await clipboard('Control+x');
  await expect(heading).toHaveText('Use');
  await selectRun(target, 'Tare', '', ' seasoning');
  await clipboard('Control+v');
  await expect(target).toHaveText('Tare-chicken stock seasoning');
  await expect(target.locator('strong')).toHaveText('-chicken stock');
  await expect(heading).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(target).toHaveText('Tare seasoning');
  await page.keyboard.press('Control+z');
  await expect(heading).toHaveText('Use-chicken stock');
});

test('pasting part of a formatted Word paragraph stays inline in the manuscript', async ({ page, browserName }) => {
  const prefix = 'Tare is the concentrated';
  const suffix = ' seasoning that brings a stock to serving strength.';
  const fragment = '-chicken stock';
  const attrs = { layout: { unit: 'pt', keepWithNext: true } };
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Sauces' }] },
    { type: 'paragraph', attrs: { align: 'center', layout: { unit: 'pt', keepWithNext: true } },
      content: [{ type: 'text', marks: [{ type: 'strong' }], text: 'Soup' + fragment + ' and soy' }] },
    { type: 'paragraph', attrs, content: [{ type: 'text', text: prefix + suffix }] },
    { type: 'paragraph', attrs, content: [{ type: 'text', text: 'Add' + fragment + ' here' }] },
  ] });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'soup.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc, { title: 'Sauces', creator: 'Team' }).bytes) });
  const paragraphs = page.locator('.sheet .fountain-editor p');
  const clipboard = await manuscriptClipboard(page, browserName, page.locator('.sheet .fountain-editor'));
  const source = paragraphs.filter({ hasText: 'Soup' });
  const destination = paragraphs.filter({ hasText: prefix });
  await selectRun(source, 'Soup', fragment, ' and soy');
  await clipboard('Control+c');
  await selectRun(destination, prefix, '', suffix);
  await clipboard('Control+v');
  await expect(destination).toHaveText(prefix + fragment + suffix);
  await expect(destination.locator('strong')).toHaveText(fragment);
  await expect(paragraphs).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(destination).toHaveText(prefix + suffix);
  await selectRun(paragraphs.filter({ hasText: 'Add' }), 'Add', fragment, ' here');
  await clipboard('Control+c');
  await selectRun(destination, prefix, '', suffix);
  await clipboard('Control+v');
  await expect(destination).toHaveText(prefix + fragment + suffix);
  await expect(destination.locator('strong')).toHaveCount(0);
  await expect(paragraphs).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(destination).toHaveText(prefix + suffix);
  await expect(source).toHaveText('Soup' + fragment + ' and soy');
});

test('published EPUB tables fit a phone and retain their Word grid when reopened', async ({ page }) => {
  const row = { repeatHeader: true, keepTogether: true, rowHeight: { rule: 'atLeast', twips: 340 } };
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'table', attrs: { layout: 'fixed', preferredWidth: { unit: 'pt', value: 470.5 } },
      content: [{ type: 'table_row', attrs: row, content: [
        { type: 'table_cell', attrs: { colspan: 2, colwidth: [220, 407] }, content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Glossary' }] },
        ] },
      ] }, { type: 'table_row', attrs: { keepTogether: false, repeatHeader: false },
        content: ['Term', 'A long explanation that must wrap without clipping.'].map((text, i) => ({
          type: 'table_cell', attrs: { colwidth: [i ? 407 : 220] },
          content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
        })) }] },
  ] });
  const { bytes } = exportEPUB(doc);
  const files = unzipSync(bytes);
  await page.route('https://reader.test/*', route => {
    const file = new URL(route.request().url()).pathname;
    return route.fulfill({ body: Buffer.from(files['EPUB' + file]!),
      contentType: file.endsWith('.css') ? 'text/css' : 'application/xhtml+xml' });
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('https://reader.test/book.xhtml');
  const table = page.locator('table');
  await expect(table).toContainText('without clipping.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect((await table.boundingBox())!.width).toBeGreaterThan(300);
  await page.setViewportSize({ width: 960, height: 740 });
  expect((await table.boundingBox())!.width).toBeCloseTo(470.5 * 4 / 3, 0);
  const reopened = importEPUB(bytes, bookStudioSchema).document;
  const tables = reopened.content.filter(node => node.type.name === 'table');
  expect(tables).toHaveLength(1);
  const [grid] = tables;
  expect(grid.attrs.preferredWidth).toEqual({ unit: 'pt', value: 470.5 });
  expect(grid.child(0).attrs).toMatchObject(row);
  expect(grid.child(0).child(0).attrs.colwidth).toEqual([220, 407]);
  expect(grid.child(1).attrs).toMatchObject({ keepTogether: false, repeatHeader: false });
});

test('long manuscript controls keep formatting, table and image sizing in reach', async ({ page }, info) => {
  await page.setViewportSize({ width: 970, height: 650 });
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const lines = (start: number) => Array.from({ length: 60 }, (_, i) => para('Line ' + (start + i)));
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    { ...para('Glossary'), type: 'heading', attrs: { level: 1 } }, ...lines(0),
    { type: 'table', attrs: { layout: 'fixed' }, content: [['Term', 'Meaning'], ['Stock', 'The base of the soup'],
      ['Tare', 'A concentrated seasoning']].map(row => ({ type: 'table_row',
      attrs: { rowHeight: { rule: 'atLeast', twips: 900 } },
      content: row.map((text, i) => ({ type: 'table_cell', attrs: { colwidth: [i ? 260 : 180] }, content: [para(text)] })) })) },
    para('Diagram'), { type: 'image_super', attrs: { src, width: '160px', height: '300px', alt: 'Diagram' } }, ...lines(60),
  ] });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'terms.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc, { title: 'Terms', creator: 'Team' }).bytes) });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const line = page.locator('.sheet p').filter({ hasText: 'Line 48' });
  await line.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await selectRun(line, '', 'Line 48', '');
  await expect(button('Bold')).toBeInViewport();
  await button('Collapse formatting toolbar').click();
  await expect(button('Bold')).toBeHidden();
  await button('Show formatting toolbar').click();
  await button('Bold').click();
  await expect(line.locator('strong')).toHaveText('Line 48');
  const table = page.locator('.sheet table').first();
  await table.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await table.locator('td').first().click();
  const before = (await table.boundingBox())!;
  await button('Compact rows').click();
  expect((await table.boundingBox())!.height).toBeLessThan(before.height - 40);
  const drag = async (target: Locator, x: number, y: number) => {
    await target.hover();
    const box = (await target.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y, { steps: 5 });
    await page.mouse.up();
  };
  const handles = table.locator('tr').first().locator('.fountain-table-cell__resize-handle');
  const term = async () => (await table.locator('td').first().boundingBox())!.width;
  const start = await term();
  await drag(handles.first(), -130, 0);
  expect(await term()).toBeLessThan(start - 120);
  const narrow = await term();
  await drag(handles.last(), 60, 0);
  expect(await term()).toBeGreaterThan(narrow + 5);
  expect((await table.boundingBox())!.width).toBeGreaterThan(before.width + 50);
  await button('Select table').press('Enter');
  await expect(table.locator('xpath=ancestor::*[@contenteditable="true"][1]')).toBeFocused();
  await expect(table).toHaveAttribute('data-fountain-selected-node', 'true');
  await page.getByLabel('Table alignment', { exact: true }).selectOption('center');
  const share = (await term()) / (await table.boundingBox())!.width;
  await drag(handles.last(), -110, 0);
  const dimensions = (target: Locator) => target.evaluate(element => {
    const box = element.getBoundingClientRect();
    const parent = element.parentElement!.getBoundingClientRect();
    return { width: box.width / parent.width, center: (box.left + box.right - parent.left - parent.right) / 2,
      fraction: element.querySelector('td')!.getBoundingClientRect().width / box.width };
  });
  const resizedTable = await dimensions(table);
  expect(resizedTable.width).toBeLessThan(.65);
  expect(Math.abs(resizedTable.fraction - share)).toBeLessThan(.005);
  expect(Math.abs(resizedTable.center)).toBeLessThan(2);
  await page.screenshot({ path: info.outputPath('terms.png') });
  const image = page.locator('.sheet .fountain-image img').first();
  await image.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await image.click();
  const size = (await image.boundingBox())!;
  await drag(page.getByRole('slider', { name: 'Resize image height' }), 0, -70);
  const resized = (await image.boundingBox())!;
  expect(resized.width).toBeCloseTo(size.width, 0);
  expect(resized.height).toBeCloseTo(size.height - 70, -1);
  await button('Undo').click();
  expect((await image.boundingBox())!.height).toBeCloseTo(size.height, 0);
  await image.click();
  await button('Auto height').click();
  await expect.poll(() => image.evaluate(el => (el as HTMLElement).style.height)).toBe('auto');
  const download = page.waitForEvent('download');
  await button('Save project file').click();
  const file = await download;
  // A clean context forces Studio to use the saved file, without any local draft.
  const fresh = await page.context().browser()!.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await fresh.goto(page.url());
    await fresh.getByLabel('Open book project file').setInputFiles({
      name: file.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await file.path()),
    });
    const checkTable = async (target: Locator) => {
      await expect(target).toContainText('A concentrated seasoning');
      const padding = await target.locator('td').first().evaluate(cell => {
        const style = getComputedStyle(cell);
        return [style.paddingTop, style.paddingBottom].map(parseFloat);
      });
      for (const side of padding) expect(side).toBeCloseTo(4 / 3, 1);
      const shape = await dimensions(target);
      expect(Math.abs(shape.center)).toBeLessThan(2);
      expect(Math.abs(shape.fraction - resizedTable.fraction)).toBeLessThan(.01);
      expect(Math.abs(shape.width - resizedTable.width)).toBeLessThan(.02);
    };
    await checkTable(fresh.locator('.sheet table').first());
    await fresh.getByRole('button', { name: 'Book preview', exact: true }).click();
    await checkTable(fresh.frameLocator('iframe[title="Manuscript reading preview"]').locator('table').first());
    await fresh.getByRole('button', { name: 'Page layout', exact: true }).click();
    await checkTable(fresh.frameLocator('iframe[title="Manuscript page layout"]').locator('#book-page-output table').first());
  } finally {
    await fresh.close();
  }
});

test('illustrated Word opening pages scroll into editable chapters and tables fit the sheet', async ({ page }) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const heading = (text: string) => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'image_super', attrs: { src, width: '800px', height: '900px', alt: 'Cover artwork' } },
    { type: 'paragraph', attrs: { layout: { unit: 'pt', keepWithNext: true } },
      content: [{ type: 'html_anchor', attrs: { id: 'Contents' } }, { type: 'text', text: 'Volume I' }] },
    heading('Contents'), para('1. Fieldwork'), heading('Fieldwork'), para('Creek records'),
    { type: 'table', attrs: { layout: 'fixed' }, content: [1, 2].map(row => ({ type: 'table_row',
      content: ['Station', 'Month', 'Level', 'Change'].map(name => ({ type: 'table_cell',
        attrs: { colwidth: [160] }, content: [para(name + row)] })) })) },
    heading('Appendix'), para('Original notes'),
    ...Array.from({ length: 36 }, (_, i) => para('Observation ' + i)),
    { type: 'paragraph', content: [{ type: 'text', text: 'Source ' },
      { type: 'text', marks: [{ type: 'strong' }], text: 'reference' }] },
    ...Array.from({ length: 24 }, (_, i) => para('Sample ' + i)),
  ] });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'report.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc, { title: 'Field report', creator: 'Team' }).bytes) });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await expect(outline.locator('.section-link')).toHaveText([/Cover/, /Contents/, /01\s*Fieldwork/, /02\s*Appendix/]);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Book preview').click();
  const frame = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const art = frame.locator('.cover img');
  await expect(art).toBeVisible();
  await expect(frame.locator('nav')).toHaveCount(0);
  await expect(frame.locator('h1').first()).toHaveText('Contents');
  expect(await art.evaluate(async node => {
    const image = node as HTMLImageElement;
    await image.decode();
    return Math.abs(image.width / image.height - image.naturalWidth / image.naturalHeight);
  })).toBeLessThan(0.05);
  await button('Write').click();
  await button('Page layout').click();
  const pages = page.frameLocator('iframe[title="Manuscript page layout"]').locator('.fountain-page-preview__sheet');
  const cover = pages.first().locator('[data-book-page-kind="cover"] img');
  await expect(cover).toBeVisible();
  await expect(pages.first()).not.toContainText('Volume I');
  // Printed cells need the same content wrapper as the editor for sizing.
  await expect(pages.locator('td > .fountain-table-cell__content').first()).toBeVisible();
  await expect(pages.nth(1)).toContainText('Volume I');
  await expect(pages.nth(1)).toContainText('Contents');
  expect(await cover.evaluate(image => {
    const box = image.getBoundingClientRect();
    const sheet = image.closest('.fountain-page-preview__sheet')!.getBoundingClientRect();
    return Math.abs(box.height - sheet.height) < 2 && Math.abs(box.width - sheet.width) < 2 &&
      getComputedStyle(image).objectFit === 'contain';
  })).toBe(true);
  await button('Write').click();
  const field = page.locator('.stream-page').filter({ has: button('Edit Fieldwork') });
  await field.scrollIntoViewIfNeeded();
  await expect(field).toContainText('Creek records');
  // Clicking the inactive chapter should place the caret inside the clicked cell.
  const clickAfter = async (label: string, offset: number) => {
    const run = page.locator('.stream-body [data-fountain-text-path]').filter({ hasText: label });
    await run.scrollIntoViewIfNeeded();
    const point = await run.evaluate((element, offset) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      range.setStart(walker.nextNode()!, offset);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      return { x: rect.left, y: rect.top + rect.height / 2 };
    }, offset);
    await page.mouse.click(point.x, point.y);
    return point.y;
  };
  await clickAfter('Level2', 3);
  const table = page.locator('.sheet table').first();
  await expect(table).toBeVisible();
  await page.keyboard.type('X');
  await expect(table.locator('td').nth(6)).toHaveText('LevXel2');
  await page.keyboard.press('Control+z');
  await expect(table.locator('td').nth(6)).toHaveText('Level2');
  await table.locator('td').first().click();
  await button('Select all cells').click();
  await expect(table.locator('[data-fountain-selected-cell="true"]')).toHaveCount(8);
  await page.getByLabel('Table width', { exact: true }).selectOption('50');
  await page.getByLabel('Table alignment', { exact: true }).selectOption('center');
  const geometry = () => table.evaluate(element => {
    const parent = element.closest('.fountain-editor')!.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return { width: box.width / parent.width, gap: box.left - parent.left, end: parent.right - box.right };
  });
  const centered = await geometry();
  expect(centered.width).toBeCloseTo(.5, 1);
  expect(Math.abs(centered.gap - centered.end)).toBeLessThan(2);
  await table.hover();
  await button('Select whole table').click();
  await expect(table.locator('xpath=ancestor::*[@contenteditable="true"][1]')).toBeFocused();
  await expect(table).toHaveAttribute('data-fountain-selected-node', 'true');
  await page.getByLabel('Table alignment', { exact: true }).selectOption('left');
  expect((await geometry()).gap).toBeLessThan(2);
  await page.getByLabel('Table alignment', { exact: true }).selectOption('center');
  expect((await geometry()).width).toBeCloseTo(centered.width, 3);
  expect((await geometry()).gap).toBeCloseTo(centered.gap, 0);
  const firstWidth = async () => (await table.locator('td').first().boundingBox())!.width;
  const originalWidth = await firstWidth();
  const divider = table.locator('tr').first().locator('.fountain-table-cell__resize-handle').first();
  await divider.hover();
  await page.mouse.down();
  const rect = (await divider.boundingBox())!;
  await page.mouse.move(rect.x - 20, rect.y + 5, { steps: 4 });
  await page.mouse.up();
  expect(await firstWidth()).toBeLessThan(originalWidth - 12);
  expect((await geometry()).width).toBeCloseTo(centered.width, 2);
  const narrow = await firstWidth();
  const handle = table.locator('tr').first().locator('.fountain-table-cell__resize-handle').last();
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 1300, box.y + 5, { steps: 5 });
  expect((await geometry()).width).toBeGreaterThan(.9);
  // Return inside the viewport so Firefox delivers pointerup to the page.
  await page.mouse.move(page.viewportSize()!.width - 10, box.y + 5);
  expect((await geometry()).end).toBeGreaterThanOrEqual(-1);
  await page.mouse.up();
  expect((await geometry()).end).toBeGreaterThanOrEqual(-1);
  expect((await geometry()).width).toBeGreaterThan(.9);
  expect(await firstWidth()).toBeGreaterThan(narrow * 1.8);
  await button('Edit Appendix').click();
  await expect(page.locator('.sheet')).toContainText('Original notes');
  await outline.locator('.section-link').filter({ hasText: 'Fieldwork' }).click();
  await expect(table).toHaveAttribute('data-fountain-table-placement', 'center');
  const later = page.locator('.stream-page').filter({ has: button('Edit Appendix') });
  await later.locator('[data-start="32"]').scrollIntoViewIfNeeded();
  const y = await clickAfter('reference', 5);
  const activeRun = page.locator('.sheet [data-fountain-text-path]').filter({ hasText: 'reference' });
  await expect(activeRun).toBeVisible();
  await expect.poll(async () => {
    const box = await activeRun.boundingBox();
    return box && Math.abs(box.y + box.height / 2 - y);
  }).toBeLessThan(24);
  await page.keyboard.type('X');
  await expect(page.locator('.sheet strong').filter({ hasText: 'referXence' })).toHaveCount(1);
});

test('dragging text in a neighboring chapter keeps the selected words and direction', async ({ page }) => {
  const chapter = (title: string) => [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] },
    { type: 'paragraph', content: [
      { type: 'text', text: 'A quiet ' },
      { type: 'text', marks: [{ type: 'strong' }], text: 'river flows' },
    ] },
  ];
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [...chapter('Spring'), ...chapter('Summer')] });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'seasons.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc).bytes) });
  for (const backward of [true, false]) {
    const next = backward ? 'Summer' : 'Spring';
    const stream = page.locator('.stream-page').filter({ has: page.getByRole('button', { name: 'Edit ' + next, exact: true }) });
    const paragraph = stream.locator('p').filter({ hasText: 'A quiet river flows' });
    await paragraph.scrollIntoViewIfNeeded();
    const points = await paragraph.evaluate(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      return [2, 5].map(offset => {
        const range = document.createRange();
        range.setStart(walker.nextNode()!, offset);
        range.collapse(true);
        const box = range.getBoundingClientRect();
        return { x: box.left, y: box.top + box.height / 2 };
      });
    });
    const [from, to] = backward ? points.reverse() : points;
    if (backward) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(2, from.y, { steps: 5 });
      await page.mouse.up();
      await expect(stream).toBeVisible();
      await expect(stream.locator('.stream-selection span')).toHaveCount(0);
    }
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    const highlight = await stream.locator('.stream-selection span').evaluateAll(spans => {
      const bounds = spans.map(span => span.getBoundingClientRect());
      return [Math.min(...bounds.map(rect => rect.left)), Math.max(...bounds.map(rect => rect.right))];
    });
    expect(Math.abs(highlight[0] - Math.min(from.x, to.x))).toBeLessThan(2);
    expect(Math.abs(highlight[1] - Math.max(from.x, to.x))).toBeLessThan(2);
    if (backward) await paragraph.screenshot({ path: test.info().outputPath('drag-preview.png') });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => {
      const selection = getSelection()!;
      if (!selection.rangeCount || !selection.anchorNode?.parentElement?.closest('.sheet')) return null;
      const range = selection.getRangeAt(0);
      return { text: selection.toString(), backward: selection.anchorNode === range.endContainer };
    })).toEqual({ text: 'quiet river', backward });
    await page.keyboard.type('lake');
    const body = page.locator('.sheet p').filter({ hasText: 'A lake flows' });
    await expect(body).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.sheet p').filter({ hasText: 'A quiet river flows' })).toHaveCount(1);
  }
});

test('leaving a large EPUB preview stops packaging and retry preserves the artwork', async ({ page }, info) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const stop = Worker.prototype.terminate;
    const held = new Map<string, Worker>();
    Worker.prototype.postMessage = function (data: { doc?: NodeJSON; files?: Record<string, Uint8Array> }, options?: StructuredSerializeOptions | Transferable[]) {
      const step = data?.doc?.type === 'doc' ? 'conversion' : data?.files?.['EPUB/package.opf'] ? 'packing' : undefined;
      if (step && !held.has(step)) {
        held.set(step, this);
        document.body.dataset[step] = 'started';
        return;
      }
      Reflect.apply(send, this, [data, options]);
    };
    Worker.prototype.terminate = function () {
      for (const [step, worker] of held) if (worker === this) document.body.dataset[step] = 'cancelled';
      stop.call(this);
    };
  });
  const png = unzipSync(makeEPUB())[imagePath]!;
  const artwork = Buffer.concat([png.subarray(0, -12), pngChunk('raNd', Buffer.alloc(1048576)), png.subarray(-12)]);
  const src = 'data:image/png;base64,' + artwork.toString('base64');
  const book: Book = { format: 'fountain-book', version: 1, id: 'atlas', title: 'Atlas', author: 'Ada',
    language: 'en', description: '', sections: [{ id: 'maps', title: 'Maps', kind: 'chapter',
      body: { type: 'doc', content: [{ type: 'image_super', attrs: { src, alt: 'Map' } }] } },
      { id: 'index', title: 'Sites', kind: 'chapter', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Lost site', marks: [{ type: 'link', attrs: { href: '#absent' } }] }] },
        { type: 'image_super', attrs: { src: 'data:image/png;base64,AAAA', alt: 'Missing map' } },
        { type: 'math_block', attrs: { latex: 'x^2' } },
      ] } }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'atlas.fbook', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(book)) });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Atlas');
  for (const step of ['conversion', 'packing']) {
    await button('EPUB preview').click();
    await expect(page.locator('body')).toHaveAttribute('data-' + step, 'started');
    await button('Write').click();
    await expect(page.locator('body')).toHaveAttribute('data-' + step, 'cancelled');
  }
  await button('EPUB preview').click();
  await expect(page.locator('iframe[title="Published EPUB preview"]')).toBeVisible();
  const download = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  for (const [warning, target] of [['Unresolved links', 'Find link · Lost site'], ['Could not embed image', 'Find image · Missing map']]) {
    const row = review.getByRole('listitem').filter({ hasText: warning });
    await expect(row.getByRole('button', { name: /^View section/ })).toHaveText(['View section 2 · Sites']);
    await expect(row.getByRole('button', { name: target })).toBeVisible();
  }
  await button('Download with these changes').click();
  const path = info.outputPath('atlas.epub');
  await (await download).saveAs(path);
  const archive = unzipSync(await readFile(path));
  expect(strFromU8(archive.mimetype)).toBe('application/epub+zip');
  expect(artwork.equals(archive['EPUB/images/image-1.png'])).toBe(true);
  expect(Object.entries(archive).some(([name, data]) => name.endsWith('.xhtml') && strFromU8(data).includes('<msup>'))).toBe(true);
});

test('keeps the Word cover proportional and reads the manuscript contents once in EPUB', async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const heading = (text: string) => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'image_super', attrs: { src, width: '800px', height: '1000px', alt: 'Field guide' } },
    heading('Contents'),
    { type: 'paragraph', content: [{ type: 'text', text: '01 Fieldwork, page 3',
      marks: [{ type: 'link', attrs: { href: '#Fieldwork' } }] }] },
    { type: 'paragraph', attrs: { layout: { unit: 'pt', keepWithNext: true } },
      content: [{ type: 'html_anchor', attrs: { id: 'Fieldwork' } }, { type: 'text', text: 'BOOK 01' }] },
    heading('Fieldwork'), para('Creek observations'),
  ] });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'draft-01.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc, { title: 'Survey handbook', creator: 'Team' }).bytes) });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' }).locator('.section-link');
  await expect(outline).toHaveText([/Cover/, /Contents/, /01\s*Fieldwork/]);
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Survey handbook');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('EPUB preview').click();
  const reader = page.frameLocator('iframe[title="Published EPUB preview"]');
  const cover = reader.locator('img').first();
  await expect(cover).toBeVisible();
  expect(await cover.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return Math.abs(image.width / image.height - image.naturalWidth / image.naturalHeight);
  })).toBeLessThan(0.01);
  await page.getByRole('button', { name: /Next file/ }).click();
  await expect(reader.locator('body')).toContainText('01 Fieldwork, page 3');
  await reader.getByRole('link', { name: '01 Fieldwork, page 3' }).click();
  await expect(page.getByText('File 3 of 3', { exact: true })).toBeVisible();
  await expect(reader.locator('body')).toContainText('Creek observations');
  await expect(reader.locator('body')).toContainText('BOOK 01');
  const saved = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const path = info.outputPath('survey.epub');
  await (await saved).saveAs(path);
  const files = unzipSync(await readFile(path));
  const opf = strFromU8(files['EPUB/package.opf']);
  expect(opf).toContain('href="nav.xhtml"');
  expect(opf).not.toContain('idref="nav"');
  expect(strFromU8(files['EPUB/nav.xhtml'])).toContain('href="chapter-3.xhtml"');
  await picker.setInputFiles(path);
  await expect(outline).toHaveText([/Title page/, /Contents/, /01\s*Fieldwork/]);
  await button('Book preview').click();
  const reopened = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(reopened.locator('nav')).toHaveCount(0);
  await expect(reopened.locator('body')).toContainText('01 Fieldwork, page 3');
  await expect(reopened.getByRole('heading', { name: 'Fieldwork', exact: true })).toHaveCount(1);
  await reopened.getByRole('link', { name: '01 Fieldwork, page 3' }).click();
  await expect(reopened.getByRole('heading', { name: 'Fieldwork', exact: true })).toBeInViewport();
});

test('reviews a Word generator credit before packaging Kindle files and uses the corrected metadata', async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const heading = (text: string) => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'image_super', attrs: { src, alt: 'Survey' } },
    heading('Contents'), heading('Fieldwork'),
    { type: 'paragraph', content: [{ type: 'text', text: 'A survey of the estuary.' }] },
  ] });
  const description = 'generated by python-docx';
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'survey.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc, { title: 'Survey', creator: 'Survey', description }).bytes) });
  const field = page.getByRole('textbox', { name: 'Description', exact: true });
  await expect(field).toHaveValue(description);
  await page.getByText('Book details', { exact: true }).click();
  const bundle = page.getByRole('button', { name: 'Download Kindle files (ZIP)' });
  await bundle.click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText(description);
  await review.getByRole('button', { name: 'Review description' }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(description);
  await field.fill('Estuary survey notes');
  await expect(review).toHaveCount(0);
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await bundle.click();
  // The small fixture cover still needs a separate resolution warning.
  await expect(review).toContainText('separate KDP store cover');
  await expect(review).not.toContainText(description);
  const pending = page.waitForEvent('download');
  await review.getByRole('button', { name: 'Download with these changes' }).click();
  const path = info.outputPath('survey.zip');
  await (await pending).saveAs(path);
  const files = unzipSync(unzipSync(await readFile(path))['manuscript.epub']);
  const metadata = strFromU8(files['EPUB/package.opf']);
  expect(metadata).toContain('Estuary survey notes');
  expect(metadata).toContain('Field team');
  expect(metadata).not.toContain(description);
  expect(strFromU8(files['EPUB/chapter-1.xhtml'])).toContain('Field team');
});

test('repairs a saved Word opening in a separate draft and previews without an author', async ({ page, browserName }) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = { format: 'fountain-book', version: 1, id: 'old-book', title: 'Field-01', author: '',
    language: 'en', description: '', sections: ['Field-01', 'Contents', 'Fieldwork'].map((title, i) => ({
      id: 'section-' + i, title, kind: 'chapter', titleFromHeading: i > 0,
      body: { type: 'doc', content: i === 0
        ? [{ type: 'image_super', attrs: { src, alt: 'The field guide' } }]
        : [{ ...paragraph(title), type: 'heading', attrs: { level: 1 } }, paragraph(i === 1 ? '1 Fieldwork' : 'Saved revision')] },
    })) };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'field.fbook', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(book)) });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Fix opening pages in a copy').click();
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await expect(outline.locator('.section-link')).toHaveText([/Cover/, /Contents/, /01\s*Fieldwork/]);
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('The field guide');
  await button('Book preview').click();
  const reader = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(reader.locator('.cover img')).toBeVisible();
  await expect(reader.locator('nav')).toHaveCount(0);
  await expect(reader.locator('body')).toContainText('Saved revision');
  await expect(page.locator('.studio-loading')).toHaveCount(0);
  await button('EPUB preview').click();
  await expect(page.getByText(/Draft preview. Add an author/)).toBeVisible();
  await expect(page.locator('iframe[title="Published EPUB preview"]')).toBeVisible();
  await expect(button('Download this EPUB')).toBeDisabled();
  await button('Page layout').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const output = frame.locator('#book-page-output');
  await expect(output.locator('[data-fountain-page]').first().locator('[data-book-page-kind="cover"] img')).toBeVisible();
  await expect(page.locator('.studio-loading')).toHaveCount(0);
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await button('Select manuscript').click();
    await button('Copy formatted').click();
    await expect(page.getByText(/Manuscript copied with formatting/)).toBeVisible();
    const destination = await page.context().newPage();
    await destination.setContent('<article contenteditable="true"></article>');
    const pasted = destination.locator('article');
    await pasted.click();
    await destination.keyboard.press('ControlOrMeta+v');
    await expect(pasted.locator('h1')).toHaveText(['Contents', 'Fieldwork']);
    await expect(pasted.locator('img')).toHaveCount(1);
    expect((await pasted.innerText()).match(/Saved revision/g)).toHaveLength(1);
    await destination.close();
    await page.bringToFront();
  }
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async (text: string) => { document.body.dataset.copied = text; },
    write: async ([item]: ClipboardItem[]) => {
      const html = new DOMParser().parseFromString(await (await item.getType('text/html')).text(), 'text/html');
      document.body.dataset.headings = JSON.stringify(Array.from(html.querySelectorAll('h1'), h => h.textContent));
      document.body.dataset.images = String(html.images.length);
      document.body.dataset.plain = await (await item.getType('text/plain')).text();
    },
  } }));
  const contents = output.locator('[data-fountain-page] h1').filter({ hasText: /^Contents$/ }).first();
  await contents.evaluate(heading => heading.ownerDocument.getSelection()!.selectAllChildren(heading));
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'Contents');
  await button('Select manuscript').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Manuscript selected\. Choose Copy text/)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(button('Copy text')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copied', /Saved revision/);
  const text = await page.locator('body').getAttribute('data-copied');
  expect(text?.match(/Saved revision/g)).toHaveLength(1);
  expect(text?.match(/Contents/g)).toHaveLength(1);
  await page.keyboard.press('Tab');
  await expect(button('Copy formatted')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Manuscript copied with formatting/)).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-headings', JSON.stringify(['Contents', 'Fieldwork']));
  expect(await page.locator('body').getAttribute('data-images')).toBe('1');
  expect(await page.locator('body').getAttribute('data-plain')).toBe(text);
  // A shortened Select All still reaches the final page. Firefox can
  // anchor it on body while Chromium starts inside the reading copy.
  await output.evaluate(root => {
    const doc = root.ownerDocument;
    const last = Array.from(root.querySelectorAll('[data-fountain-page] p span'))
      .find(span => span.textContent === 'Saved revision')!.firstChild!;
    doc.getSelection()!.setBaseAndExtent(doc.body, 0, last, 5);
  });
  await button('Copy formatted').click();
  await expect(page.locator('body')).toHaveAttribute('data-plain', /Saved$/);
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', /Saved$/);
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: /Field-01/ }).click();
  await expect(outline.locator('.section-link')).toHaveText([/Title page/, /01\s*Field-01/, /02\s*Contents/, /03\s*Fieldwork/]);
});

async function chooseEPUB(page: Page, name: string, bytes: Uint8Array) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ }).click(),
  ]);
  await chooser.setFiles({ name, mimeType: 'application/epub+zip', buffer: Buffer.from(bytes) });
}

// A reopened edition can have the same title and content as the draft. Check
// the active file, not a transient notification or the still-open original.
async function expectReopenedEdition(page: Page, title: string, filename: string) {
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: title, exact: true })).toHaveCount(2);
  const active = tabs.locator('[aria-current="page"]');
  await expect(active).toHaveAccessibleName(title);
  await expect(active).toHaveAccessibleDescription(filename);
}

test('keeps chapter dividers visible across the printable text width', async ({ page, context, browserName }, info) => {
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'dividers', title: 'Field notes', author: 'Survey team',
    language: 'en', description: '', sections: [
      { id: 'one', kind: 'chapter', title: 'Water levels', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Morning readings' }] },
        { type: 'horizontal_rule' },
        { type: 'paragraph', content: [{ type: 'text', text: 'Evening readings' }] },
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'dividers.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheet = preview.locator('[data-fountain-page]').filter({ hasText: 'Morning readings' });
  await expect(sheet).toContainText('Evening readings');
  const rule = sheet.locator('hr');
  await expect(rule).toBeVisible();
  expect(await rule.evaluate(el => {
    const text = el.previousElementSibling!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return Math.abs(text.left - box.left) < 1 && Math.abs(text.right - box.right) < 1 && box.height > 0;
  })).toBe(true);
  await sheet.screenshot({ path: info.outputPath('divider.png') });
  if (browserName === 'chromium') {
    const print = await context.newPage();
    try {
      await print.setContent(await preview.locator('html').evaluate(root => '<!doctype html>' + root.outerHTML));
      await print.pdf({ preferCSSPageSize: true, path: info.outputPath('divider.pdf') });
    } finally { await print.close(); }
  }
});

test('uses page layout proportions for automatic Word tables without shading clear headers', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Field observations.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Readings\n\n| Station | Depth | Temperature |\n| --- | --- | --- |\n| Ridge | 3 m | 12 C |\n| Cove | 5 m | 10 C |'),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Field observations');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript page layout"]');
  const table = preview.locator('[data-fountain-page] table').filter({ hasText: 'Temperature' }).first();
  await expect(table.locator('th')).toHaveCount(3);
  await table.screenshot({ path: info.outputPath('preview-table.png') });
  const widths = await table.locator('th').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width));
  expect(widths[2]).toBeGreaterThan(widths[1]);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const download = await pending;
  const path = info.outputPath('readings.docx');
  await download.saveAs(path);
  const xml = strFromU8(unzipSync(await readFile(path))['word/document.xml']!);
  expect(xml).not.toContain('EDE9FE');
  const grid = Array.from(xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g), match => Number(match[1]));
  expect(grid).toHaveLength(3);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  grid.forEach((value, i) => expect(Math.abs(value / sum(grid) - widths[i] / sum(widths))).toBeLessThan(.01));
  const save = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const saved: Book = JSON.parse(await readFile(await (await save).path(), 'utf8'));
  const original = saved.sections.flatMap(section => section.body.content ?? []).find(node => node.type === 'table')!;
  for (const row of original.content!) for (const cell of row.content!) {
    expect(cell.attrs?.colwidth ?? null).toBeNull();
    expect(cell.attrs?.background ?? '').toBe('');
  }
});

test('measures merged Word grids across rows without guessing hidden boundaries', async ({ page }, info) => {
  const header = (text: string, colspan = 1, rowspan = 1) => ({
    type: 'table_header', attrs: { colspan, rowspan },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'spans', title: 'Merged readings', author: 'Field team',
    language: 'en', description: '', sections: [
      { id: 'one', kind: 'chapter', title: 'Readings', body: { type: 'doc', content: [
        { type: 'table', content: [
          { type: 'table_row', content: [header('Station', 1, 2), header('Measurements', 2)] },
          { type: 'table_row', content: [header('ID'), header('Water temperature')] },
        ] },
        { type: 'table', content: [
          { type: 'table_row', content: [header('Combined stations', 2), header('Depth')] },
        ] },
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'merged.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript page layout"]');
  const table = preview.locator('[data-fountain-page] table').filter({ hasText: 'Water temperature' }).first();
  await expect(table.locator('th')).toHaveCount(4);
  await table.screenshot({ path: info.outputPath('merged-preview.png') });
  const widths = await table.locator('th:not([colspan="2"])').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width));
  expect(widths[2]).toBeGreaterThan(widths[1]);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const path = info.outputPath('merged.docx');
  await (await pending).saveAs(path);
  const bytes = await readFile(path);
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!);
  const grids = Array.from(xml.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/gs),
    match => Array.from(match[1].matchAll(/<w:gridCol w:w="(\d+)"\/>/g), col => Number(col[1])));
  expect(grids[1]).toEqual([2400, 2400, 2400]);
  expect(grids[0]).toHaveLength(3);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  grids[0].forEach((value, i) => expect(Math.abs(value / sum(grids[0]) - widths[i] / sum(widths))).toBeLessThan(.01));
  const restored = importDOCX(bytes, bookStudioSchema).document.content.find(node => node.type.name === 'table')!;
  expect(restored.child(0).child(0).attrs.rowspan).toBe(2);
  expect(restored.child(0).child(0).attrs.appearance).toMatchObject({ verticalAlign: 'center' });
  expect(restored.child(0).child(1).attrs.colspan).toBe(2);
  expect(restored.child(0).child(1).attrs.colwidth).toEqual(grids[0].slice(1).map(value => value / 15));
});

test('fits embedded illustrations to Word table cells at page preview dimensions', async ({ page }, info) => {
  const png = Buffer.from(unzipSync(makeEPUB())[imagePath]!);
  const src = 'data:image/png;base64,' + png.toString('base64');
  const label = (text: string) => ({ type: 'table_cell', content: [
    { type: 'paragraph', content: [{ type: 'text', text }] },
  ] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'pictures', title: 'Illustrated readings', author: 'Field team',
    language: 'en', description: '', sections: [
      { id: 'one', kind: 'chapter', title: 'Readings', body: { type: 'doc', content: [
        { type: 'table', content: [
          { type: 'table_row', content: [label('Cove'), { type: 'table_cell', content: [
            { type: 'image_super', attrs: { src, alt: 'Cove chart', width: '80%', height: 'auto' },
              content: [{ type: 'text', text: 'Winter', marks: [{ type: 'em' }] }, { type: 'text', text: ' readings' }] },
          ] }] },
          { type: 'table_row', content: [label('Ridge'), { type: 'table_cell', content: [
            { type: 'paragraph', content: [
              { type: 'text', text: 'Trend ' },
              { type: 'inline_image', attrs: { src, alt: 'Ridge chart', width: 'auto', height: '3em' } },
            ] },
          ] }] },
        ] },
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'illustrated.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript page layout"]');
  const table = preview.locator('[data-fountain-page] table').filter({ hasText: 'Cove' }).first();
  await expect(table.locator('img')).toHaveCount(2);
  await table.screenshot({ path: info.outputPath('illustrated-preview.png') });
  const sizes = await table.locator('img').evaluateAll(images => images.map(img => [
    (img as HTMLImageElement).offsetWidth, (img as HTMLImageElement).offsetHeight,
  ]));
  const proportion = await table.evaluate(el => el.querySelector('td')!.offsetWidth / (el as HTMLElement).offsetWidth);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const path = info.outputPath('illustrated.docx');
  await (await pending).saveAs(path);
  const parts = unzipSync(await readFile(path));
  const xml = strFromU8(parts['word/document.xml']!);
  expect(Object.entries(parts).some(([name, data]) => name.startsWith('word/media/') && png.equals(data))).toBe(true);
  const dimensions = Array.from(xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g),
    match => [Math.round(Number(match[1]) / 9525), Math.round(Number(match[2]) / 9525)]);
  expect(dimensions).toEqual(sizes);
  const restored = importDOCX(await readFile(path), bookStudioSchema).document.content.find(node => node.type.name === 'table')!;
  for (const row of restored.content) expect(row.child(0).attrs.appearance).toMatchObject({ verticalAlign: 'center' });
  await page.getByLabel('Open book project file').setInputFiles(path);
  const sections = page.getByRole('navigation', { name: 'Manuscript sections' });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: book.title, exact: true })).toHaveCount(2);
  await sections.getByRole('button', { name: 'Readings', exact: true }).click();
  const reopened = page.locator('.sheet table').filter({ hasText: 'Cove' }).first();
  await expect(reopened.locator('img')).toHaveCount(2);
  const caption = reopened.locator('[data-fountain-image-caption-content]');
  await expect(caption.locator('em')).toHaveText('Winter');
  await selectRun(caption, '', 'Winter', '');
  await page.keyboard.type('Spring', { delay: 90 });
  await expect(caption.locator('em')).toHaveText('Spring');
  await page.screenshot({ path: info.outputPath('reopened.png') });
  const saved = page.waitForEvent('download', { timeout: 8000 });
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Download with these changes' });
  if (await Promise.race([saved.then(() => false), confirm.waitFor().then(() => true)])) await confirm.click();
  const edited = info.outputPath('spring.docx');
  await (await saved).saveAs(edited);
  const revised = await readFile(edited);
  const roundTrip = importDOCX(revised, bookStudioSchema).document.content.find(node => node.type.name === 'table')!;
  const figure = roundTrip.child(0).child(1).child(0);
  expect(figure.attrs.alt).toBe('Cove chart');
  expect(figure.child(0).text).toBe('Spring');
  expect(figure.child(0).marks.some(mark => mark.type.name === 'em')).toBe(true);
  expect(figure.child(1).text).toBe(' readings');
  expect(roundTrip.child(1).child(1).child(0).child(1).attrs.alt).toBe('Ridge chart');
  const revisedXML = strFromU8(unzipSync(revised)['word/document.xml']!);
  expect(revisedXML.match(/<w:r>.*?<\/w:r>/gu)?.find(run => run.includes('Spring'))).toContain('w:ascii="Georgia"');
  expect(Array.from(revisedXML.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g),
    match => [Math.round(Number(match[1]) / 9525), Math.round(Number(match[2]) / 9525)])).toEqual(sizes);
  const grid = Array.from(xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g), match => Number(match[1]));
  expect(Math.abs(grid[0] / (grid[0] + grid[1]) - proportion)).toBeLessThan(.01);
});

test('retains author widths and explicit header color when exporting a Word table', async ({ page }) => {
  const widths = [260, 90, 110];
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'widths', title: 'Fixed grid', author: 'Field team',
    language: 'en', description: '', sections: [
      { id: 'one', kind: 'chapter', title: 'Readings', body: { type: 'doc', content: [
        { type: 'table', content: [{ type: 'table_row', content: widths.map((width, i) => ({
          type: 'table_header', attrs: { colwidth: [width], background: i ? '' : '#ede9fe' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: ['Id', 'Station', 'Temperature'][i] }] }],
        })) }] },
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'widths.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const xml = strFromU8(unzipSync(await readFile(await (await pending).path()))['word/document.xml']!);
  expect(xml.match(/w:fill="EDE9FE"/g)).toHaveLength(1);
  expect(Array.from(xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g), match => Number(match[1])))
    .toEqual(widths.map(width => width * 15));
});

test('reviews equation fallbacks across chapters and returns to the exact formula', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'survey.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Introduction\n\nSample $x$.\n\n# Findings\n\nCompare $\\unknown{x}$ and $\\unknown{x}$.'),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('survey');
  const preview = page.getByRole('button', { name: 'Book preview', exact: true });
  await preview.click();
  await expect(page.getByRole('status').filter({ hasText: '2 equations appear as LaTeX' })).toBeVisible();
  await page.getByText('Review equations', { exact: true }).click();
  await page.screenshot({ path: info.outputPath('equation-review.png') });
  await page.getByRole('button', { name: /Findings .*Equation 2/ }).click();
  await page.getByRole('button', { name: 'Edit equation', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit equation' });
  await expect(dialog.getByLabel('LaTeX source')).toHaveValue('\\unknown{x}');
  await dialog.getByLabel('LaTeX source').fill('\\sqrt{x}');
  await dialog.getByRole('button', { name: 'Save equation' }).click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer.locator('[data-fountain-math]').nth(1).locator('math msqrt')).toHaveText('x');
  await preview.click();
  await expect(page.getByRole('status').filter({ hasText: '1 equation appears as LaTeX' })).toBeVisible();
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /equation on page \d+ will print as LaTeX/ })).toBeVisible();
});

for (const format of ['EPUB', 'Word']) test('finds a repeated TeX fallback in ' + format + ' and repairs the exact occurrence', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'study.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Intro\n\nOne $x$.\n\n# Results\n\nFirst $\\unknown{x}$, then $y$, last $\\unknown{x}$.'),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('study');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  const publish = page.getByRole('button', { name: format === 'EPUB' ? /^Export EPUB \u2193$/ : /^Export Word document$/ });
  await publish.click();
  const find = page.getByRole('button', { name: /^Find equation/ });
  await expect(find).toHaveCount(2);
  await expect(find.last()).toContainText('3');
  if (format === 'Word') {
    await expect(page.getByText(/Word will show the TeX source.*Undefined control sequence/)).toHaveCount(1);
    await expect(page.getByText(/inline_math was exported/)).toHaveCount(0);
  }
  await page.screenshot({ path: info.outputPath('export-equations.png') });
  await find.last().click();
  await page.getByRole('button', { name: 'Edit equation', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit equation' });
  await expect(dialog.getByLabel('LaTeX source')).toHaveValue('\\unknown{x}');
  await dialog.getByLabel('LaTeX source').fill('z^2');
  await dialog.getByRole('button', { name: 'Save equation' }).click();
  const formulas = page.getByRole('textbox', { name: 'Manuscript text', exact: true }).locator('[data-fountain-math]');
  await expect(formulas.first()).toHaveAttribute('data-latex', '\\unknown{x}');
  await expect(formulas.nth(2)).toHaveAttribute('data-latex', 'z^2');
  await publish.click();
  await expect(find).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const files = unzipSync(await readFile(await (await download).path()));
  if (format === 'EPUB') {
    const results = strFromU8(files['EPUB/chapter-3.xhtml']!);
    expect(results.match(/<code>\\unknown\{x\}<\/code>/g)).toHaveLength(1);
    expect(results).toContain('<msup>');
  } else {
    const results = strFromU8(files['word/document.xml']!);
    expect(results.match(/\\unknown\{x\}/g)).toHaveLength(1);
    expect(results).toContain('<m:sSup>');
  }
});

test('converts selected LaTeX to inline and display equations without losing surrounding text', async ({ page }, info) => {
  const formula = '\\sqrt{n}';
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Research.txt', mimeType: 'text/plain', buffer: Buffer.from('Intro\n\nResult ' + formula + '\n\nx^2\n\nEnd'),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const equation = page.getByRole('dialog', { name: 'Insert equation' });
  const placement = equation.getByLabel('Placement');
  const result = editor.locator('p').filter({ hasText: 'Result ' });
  await result.click();
  await page.keyboard.press('End');
  for (let i = 0; i < formula.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe(formula);
  await button('Equation').click();
  await expect(equation.getByLabel('LaTeX source')).toHaveValue(formula);
  await expect(equation.locator('math msqrt')).toHaveText('n');
  await expect(placement).toHaveValue('inline');
  await expect(placement.locator('option[value=replace]')).toHaveCount(0);
  await equation.getByLabel('Description (optional)').fill('Square root of n');
  await button('Replace selection').click();
  await expect(result.locator('[data-fountain-math=inline] math msqrt')).toHaveText('n');
  await expect(result.locator('[data-fountain-math=inline]')).toHaveAttribute('data-latex', formula);
  await button('Undo').click();
  await expect(result).toHaveText('Result ' + formula);
  await button('Redo').click();
  await expect(result.locator('[aria-label="Square root of n"]')).toHaveCount(1);
  await editor.getByText('x^2', { exact: true }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await button('Equation').click();
  await expect(equation.getByLabel('LaTeX source')).toHaveValue('x^2');
  await placement.selectOption('replace');
  if (info.project.name === 'chromium') await equation.screenshot({ path: info.outputPath('convert.png') });
  await button('Replace selection').click();
  await expect(editor.locator('[data-fountain-math=block] math msup')).toHaveText('x2');
  await expect(editor.locator('p').first()).toHaveText('Intro');
  await expect(editor.locator('p').last()).toHaveText('End');
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved: Book = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  const content = saved.sections[0].body.content!;
  const paragraph = content.find(node => node.content?.some(child => child.type === 'inline_math'))!;
  expect(paragraph.content!.map(node => node.text ?? '').join('')).toBe('Result ');
  expect(paragraph.content!.find(node => node.type === 'inline_math')!.attrs).toMatchObject({ latex: formula, ariaLabel: 'Square root of n' });
  expect(content.find(node => node.type === 'math_block')!.attrs?.latex).toBe('x^2');
  expect(content.some(node => node.content?.some(child => child.text === 'x^2'))).toBe(false);
  await button('Undo').click();
  await expect(editor.getByText('x^2', { exact: true })).toBeVisible();
  await expect(result.locator('math msqrt')).toHaveText('n');
});

test('keeps selected source on request and protects linked text from equation replacement', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Derivation.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes\n\n[Example](https://example.org/)\n\ny^3'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Insert equation' });
  const open = page.getByRole('button', { name: 'Equation', exact: true });
  await expect(writer.getByRole('link', { name: 'Example' })).toBeVisible();
  await selectRun(writer, '', 'Example', '');
  await open.click();
  await expect(dialog.getByLabel('LaTeX source')).toHaveValue('');
  await expect(dialog.getByLabel('Placement').locator('option[value=inline]')).toHaveJSProperty('disabled', true);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(writer.getByRole('link')).toHaveAttribute('href', 'https://example.org/');
  await selectRun(writer, '', 'y^3', '');
  await open.click();
  await expect(dialog.getByLabel('LaTeX source')).toHaveValue('y^3');
  await dialog.getByLabel('Placement').selectOption('block');
  await dialog.getByRole('button', { name: 'Insert equation' }).click();
  await expect(writer.locator('p').filter({ hasText: 'y^3' })).toHaveCount(1);
  await expect(writer.locator('[data-fountain-math=block] math msup')).toHaveText('y3');
});

test('returns imported display and inline equations to editable source and restores their metadata on undo', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'source.epub', makeEPUB({ extraMarkup: nativeMath }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const edit = page.getByRole('button', { name: 'Edit equation', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Edit equation' });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const saveBody = async () => {
    const download = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const saved: Book = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    return saved.sections.map(section => section.body);
  };
  const block = editor.locator('[aria-label="Normalized depth formula"]');
  await expect(block).toBeVisible();
  const original = await saveBody();
  expect(JSON.stringify(original)).toContain('"expression":');
  await block.click();
  await edit.click();
  const latex = await dialog.getByLabel('LaTeX source').inputValue();
  await dialog.getByLabel('Format').selectOption('text');
  await expect(dialog.getByRole('status')).toContainText('imported math structure');
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('source.png') });
  await button('Replace with text').click();
  await expect(block).toHaveCount(0);
  await expect(editor.getByText(latex, { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe(latex);
  await button('Undo').click();
  await expect(block.locator('math mfrac')).toHaveCount(1);
  expect(await saveBody()).toEqual(original);

  const inline = editor.locator('[data-fountain-math=inline]');
  await inline.click();
  await edit.click();
  await expect(dialog.getByLabel('Format')).toHaveValue('math');
  await dialog.getByLabel('Format').selectOption('text');
  await dialog.getByLabel('LaTeX source').fill('\\sqrt{x}');
  await button('Replace with text').click();
  const paragraph = editor.locator('p').filter({ hasText: 'Normalize the samples' });
  await expect(paragraph).toHaveText('Normalize the samples by \\sqrt{x} before averaging.');
  await expect(inline).toHaveCount(0);
  await button('Undo').click();
  await expect(inline.locator('math msqrt')).toHaveText('n');
  expect(await saveBody()).toEqual(original);
  await button('Redo').click();
  await expect(paragraph).toHaveText('Normalize the samples by \\sqrt{x} before averaging.');
});

test('keeps paragraph spacing when changing between display math and LaTeX text', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[0]];
  const layout = { unit: 'pt', spacingBefore: 6, spacingAfter: 9 };
  book.sections[0].body = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Formula' }] },
    { type: 'math_block', attrs: { latex: 'x^2', layout } },
  ] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Layout.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const block = editor.locator('[data-fountain-math=block]');
  const check = async (type: string) => {
    const download = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const saved: Book = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    expect(saved.sections[0].body.content![1]).toMatchObject({ type, attrs: { layout } });
  };
  await block.click();
  await button('Edit equation').click();
  await page.getByRole('dialog').getByLabel('Format').selectOption('text');
  await button('Replace with text').click();
  await expect(editor.getByText('x^2', { exact: true })).toBeVisible();
  await check('paragraph');
  await button('Equation').click();
  await page.getByRole('dialog').getByLabel('Placement').selectOption('replace');
  await button('Replace selection').click();
  await expect(block.locator('msup')).toHaveText('x2');
  await check('math_block');
});

test('updates native MathML in the original EPUB layout without rewriting adjacent markup', async ({ page }, info) => {
  const original = makeEPUB({ extraMarkup: nativeMath.replace('<math ', '<math class="root" id="eq-root" ') });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'native.epub', original);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.locator('[aria-label="Normalized depth formula"]').click();
  await page.getByRole('button', { name: 'Edit equation', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Edit equation' });
  await settings.getByLabel('Description (optional)').fill('Depth & height');
  await settings.getByRole('button', { name: 'Save equation' }).click();
  const root = writer.locator('[data-fountain-math=inline]');
  await root.click();
  const input = writer.locator('textarea[aria-label="Edit math source"]:visible');
  await input.fill('\\sqrt{x}');
  await input.press('Enter');
  await expect(root.locator('math msqrt')).toHaveText('x');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const revised = await readFile(await (await pending).path());
  const before = unzipSync(original), after = unzipSync(revised);
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  for (const path of Object.keys(before)) if (path !== firstChapter) expect(after[path]).toEqual(before[path]);
  const chapter = strFromU8(after[firstChapter]);
  expect(chapter).toContain('\\sqrt{x}');
  expect(chapter.replace(/<semantics>[\s\S]*?<\/semantics>/u, '<msqrt><mi>n</mi></msqrt>')
    .replace('Depth &amp; height', 'Normalized depth formula')).toBe(strFromU8(before[firstChapter]));
  await chooseEPUB(page, 'corrected.epub', revised);
  await expectReopenedEdition(page, 'Creek discharge field report', 'corrected.epub');
  await expect(writer.locator('math msqrt')).toHaveText('x');
  await expect(writer.locator('[aria-label="Depth & height"] math mfrac')).toHaveCount(1);
  if (info.project.name === 'chromium') await writer.screenshot({ path: info.outputPath('formula.png') });
});

test('keeps Studio EPUB equation source, reader MathML and accessible labels together across corrections', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'input.epub', makeEPUB({ extraMarkup: nativeMath }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const root = writer.locator('[data-fountain-math=inline]');
  await expect(root.locator('math msqrt')).toHaveText('n');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  const download = async (name: string | RegExp) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
    return readFile(await (await pending).path());
  };
  const original = await download(/^Export EPUB \u2193$/);
  const before = unzipSync(original);
  const path = Object.keys(before).find(key => key.endsWith('.xhtml') && strFromU8(before[key]).includes('data-fountain-math="inline"'))!;
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await chooseEPUB(page, 'studio.epub', original);
  await expect(tabs.getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await root.click();
  const input = writer.locator('textarea[aria-label="Edit math source"]:visible');
  await input.fill('\\sqrt{y}');
  await input.press('Enter');
  await writer.locator('[aria-label="Normalized depth formula"]').click();
  await page.getByRole('button', { name: 'Edit equation', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Edit equation' });
  await settings.getByLabel('Description (optional)').fill('Area & depth');
  await settings.getByRole('button', { name: 'Save equation' }).click();
  const revised = await download('Export EPUB with original layout');
  const after = unzipSync(revised);
  for (const key of Object.keys(before)) if (key !== path) expect(after[key]).toEqual(before[key]);
  const corrected = strFromU8(after[path]);
  const outsideEquations = (source: string) => source.replace(/<(span|div) [^>]*data-fountain-math="(?:inline|block)"[^>]*><math [\s\S]*?<\/math><\/\1>/gu, '');
  expect(outsideEquations(corrected)).toBe(outsideEquations(strFromU8(before[path])));
  expect(corrected).toContain('aria-label="Math expression: \\sqrt{y}"');
  expect(corrected).toContain('alttext="\\sqrt{y}"');
  expect(corrected).toContain('data-latex="\\sqrt{y}"');
  expect(corrected).toContain('encoding="application/x-tex">\\sqrt{y}</annotation>');
  expect(corrected).toMatch(/<msqrt>.*?>y<\/mi>/u);
  expect(corrected).not.toContain('Normalized depth formula');
  expect(corrected.match(/(?:alttext|aria-label)="Area &amp; depth"/gu)).toHaveLength(3);
  await chooseEPUB(page, 'corrected.epub', revised);
  await expect(tabs.getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(3);
  await expect(root.locator('math msqrt')).toHaveText('y');
  await expect(writer.locator('[aria-label="Area & depth"] math mfrac')).toHaveCount(1);
  if (info.project.name === 'chromium') await writer.screenshot({ path: info.outputPath('formula.png') });
});

test('corrects only the chosen occurrences of repeated native MathML in an EPUB', async ({ page }, info) => {
  const sample = (station: string) => '<p>Station ' + station + ': <math xmlns="http://www.w3.org/1998/Math/MathML" id="station-' +
    station + '"><msqrt><mi>n</mi></msqrt></math></p>';
  const extraMarkup = ['A', 'B', 'C', 'D'].map(sample).join('');
  const original = makeEPUB({ extraMarkup });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'stations.epub', original);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const roots = writer.locator('[data-fountain-math=inline]');
  await expect(roots).toHaveCount(4);
  for (const [index, variable] of [[3, 'y'], [1, 'x']] as const) {
    await roots.nth(index).click();
    const input = writer.locator('textarea[aria-label="Edit math source"]:visible');
    await input.fill('\\sqrt{' + variable + '}');
    await input.press('Enter');
    await expect(roots.nth(index).locator('math msqrt')).toHaveText(variable);
  }
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const revised = await readFile(await (await pending).path());
  const chapter = strFromU8(unzipSync(revised)[firstChapter]);
  expect(chapter).toContain(sample('A'));
  expect(chapter).toContain(sample('C'));
  expect(chapter.replace(/<semantics>[\s\S]*?<\/semantics>/gu, '<msqrt><mi>n</mi></msqrt>'))
    .toBe(strFromU8(unzipSync(original)[firstChapter]));
  await chooseEPUB(page, 'revised-stations.epub', revised);
  await expectReopenedEdition(page, 'Creek discharge field report', 'revised-stations.epub');
  await expect(roots.locator('math msqrt')).toHaveText(['n', 'x', 'n', 'y']);
  if (info.project.name === 'chromium') await writer.screenshot({ path: info.outputPath('stations.png') });
});

test('protects native MathML annotations when correcting an imported formula', async ({ page }) => {
  const extraMarkup = nativeMath.replace('<msqrt><mi>n</mi></msqrt>',
    '<semantics><msqrt><mi>n</mi></msqrt><annotation encoding="text/plain">Research note</annotation></semantics>');
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'annotated.epub', makeEPUB({ extraMarkup }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.locator('[data-fountain-math=inline]').click();
  const input = writer.locator('textarea[aria-label="Edit math source"]:visible');
  await input.fill('\\sqrt{x}');
  await input.press('Enter');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByText(/This equation cannot be updated safely/u)).toBeVisible();
  await expect(writer.locator('math msqrt')).toHaveText('x');
});

test('edits manuscript equations and reopens native EPUB math', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'formula.epub', makeEPUB({ extraMarkup: nativeMath }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const root = writer.locator('[data-fountain-math=inline]');
  await expect(root.locator('math msqrt')).toHaveText('n');
  await expect(writer.locator('math mfrac')).toHaveCount(1);
  await writer.locator('[aria-label="Normalized depth formula"]').click();
  const edit = page.getByRole('button', { name: 'Edit equation', exact: true });
  await edit.click();
  const settings = page.getByRole('dialog', { name: 'Edit equation' });
  await expect(settings.getByLabel('Description (optional)')).toHaveValue('Normalized depth formula');
  await settings.getByLabel('Description (optional)').fill('Depth squared divided by two');
  await settings.screenshot({ path: info.outputPath('edit-equation.png') });
  await settings.getByRole('button', { name: 'Save equation' }).click();
  await expect(writer.locator('[aria-label="Depth squared divided by two"] math mfrac')).toHaveCount(1);
  await root.click();
  await edit.click();
  await expect(settings.getByLabel('LaTeX source')).toHaveValue('\\sqrt{n}');
  await settings.getByLabel('Description (optional)').fill('Discard me');
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await expect(root).not.toHaveAttribute('aria-label', 'Discard me');
  await root.click();
  const input = writer.locator('textarea[aria-label="Edit math source"]:visible');
  await input.fill('\\sqrt{x}');
  await input.press('Enter');
  await expect(root.locator('math msqrt')).toHaveText('x');
  await writer.getByText('Normalize the samples', { exact: false }).first().click();
  await page.getByRole('button', { name: 'Equation', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Insert equation' });
  await dialog.getByLabel('LaTeX source').fill('z^3');
  await expect(dialog.locator('math msup')).toHaveText('z3');
  await dialog.getByLabel('Placement').selectOption('block');
  await dialog.getByRole('button', { name: 'Insert equation' }).click();
  await expect(writer.locator('math msup').filter({ hasText: 'z3' })).toHaveCount(1);
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await writer.getByText('Normalize the samples', { exact: false }).first().click();
  await page.keyboard.press('End');
  await page.getByRole('button', { name: 'Equation', exact: true }).click();
  await expect(dialog.getByLabel('Placement')).toHaveValue('inline');
  await dialog.getByLabel('LaTeX source').fill('a_1');
  await dialog.getByRole('button', { name: 'Insert equation' }).click();
  await expect(writer.locator('math msub')).toHaveText('a1');
  await writer.getByText('Normalize the samples', { exact: false }).first().click();
  await writer.locator('math mfrac').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: info.outputPath('equations.png') });
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.locator('math msqrt')).toHaveText('x');
  await expect(preview.locator('math mfrac')).toHaveCount(1);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  const pending = page.waitForEvent('download', { timeout: 12000 });
  await page.getByRole('button', { name: /^Export EPUB \u2193$/ }).click();
  const bytes = await readFile(await (await pending).path());
  await chooseEPUB(page, 'edited.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await expect(writer.locator('math msqrt')).toHaveText('x');
  await expect(writer.locator('math msub')).toHaveText('a1');
  await expect(writer.locator('math msup').filter({ hasText: 'z3' })).toHaveCount(1);
  await expect(writer.locator('[aria-label="Depth squared divided by two"] math mfrac')).toHaveCount(1);
});

async function selectRun(target: Locator, before: string, selected: string, after: string) {
  await expect(target).toBeVisible();
  await target.evaluate((element, { text, from, to }) => {
    element.closest<HTMLElement>('[contenteditable]')?.focus();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode.textContent !== text) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, from);
      range.setEnd(walker.currentNode, to);
      const selection = document.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    throw Error('Could not find the expected text run.');
  }, { text: before + selected + after, from: before.length, to: before.length + selected.length });
}

async function openEPUBChapter(page: Page, archive: Record<string, Uint8Array>) {
  await page.route('https://epub.invalid/**', async route => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    const bytes = archive[path];
    if (!bytes) return route.fulfill({ status: 404 });
    await route.fulfill({ body: Buffer.from(bytes), contentType: path.endsWith('.css') ? 'text/css'
      : path.endsWith('.png') ? 'image/png' : 'application/xhtml+xml' });
  });
  await page.goto('https://epub.invalid/' + firstChapter);
}

test('saves only the active manuscript and opens project backups by keyboard', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const downloads: string[] = [];
  page.on('download', item => downloads.push(item.suggestedFilename()));
  await title.fill('Harbour');
  await editor.click();
  await page.keyboard.insertText('First manuscript.');
  const save = async (keys: string, name: string) => {
    const pending = page.waitForEvent('download');
    await page.keyboard.press(keys);
    const file = await pending;
    expect(file.suggestedFilename()).toBe(name);
    const path = info.outputPath(name);
    await file.saveAs(path);
    return path;
  };
  const first = await save('Control+s', 'Harbour.fbook');
  await expect(editor).toBeFocused();
  await page.keyboard.insertText(' Keep this edit.');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'New manuscript', exact: true }).click();
  await title.fill('Estuary');
  const second = await save('Meta+s', 'Estuary.fbook');
  expect(JSON.parse(await readFile(second, 'utf8')).title).toBe('Estuary');
  await expect(title).toBeFocused();
  const picker = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await picker).setFiles(first);
  await expect(editor).toHaveText('First manuscript.');
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button')).toHaveCount(3);
  await tabs.getByRole('button', { name: 'Harbour', exact: true }).first().click();
  await expect(editor).toHaveText('First manuscript. Keep this edit.');
  expect(downloads).toEqual(['Harbour.fbook', 'Estuary.fbook']);
});

for (const width of [1280, 390]) {
  test(`keeps keyboard focus when opening and switching manuscripts at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('book-studio.html');
    const trigger = page.getByRole('button', { name: 'Library', exact: true });
    const library = page.getByRole('region', { name: 'Manuscript library' });
    const close = library.getByRole('button', { name: 'Close', exact: true });
    const title = page.getByRole('textbox', { name: 'Section title', exact: true });
    const text = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
    await page.getByLabel('Book title', { exact: true }).fill('Field guide');
    await title.fill('Introduction');
    await text.pressSequentially('The original draft remains open.');
    await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();

    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(close).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(library).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('Enter');
    await expect(close).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(trigger).toBeFocused();
    await expect(library).toBeHidden();

    await page.keyboard.press('Enter');
    await expect(close).toBeFocused();
    await page.keyboard.press('Tab');
    const existing = library.getByRole('button', { name: /^Field guide/ });
    await expect(existing).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(library.getByRole('button', { name: 'New manuscript', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(library.locator('.book-versions summary')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(library.getByRole('button', { name: 'New manuscript', exact: true })).toBeFocused();
    await page.screenshot({ path: info.outputPath('keyboard-library.png') });
    await page.keyboard.press('Enter');

    const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
    const selected = tabs.locator('[aria-current="page"]');
    await expect(selected).toHaveText('Untitled manuscript');
    await expect(selected).toBeFocused();
    await expect(title).toHaveValue('Chapter 1');
    await expect(library).toBeHidden();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(selected).toHaveText('Field guide');
    await expect(title).toHaveValue('Introduction');
    await expect(text).toHaveText('The original draft remains open.');
    await expect(selected).toBeFocused();
    await selected.press('Enter');
    const bookTitle = page.getByLabel('Book title', { exact: true });
    await bookTitle.fill('Field guide revised');
    await expect(selected).toHaveText('Field guide revised');
    await expect(bookTitle).toBeFocused();
  });
}

test('edits a pie chart title without flattening formatted text or moving the table caret', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Readers.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Results\n\n| Region | Readers |\n| --- | --- |\n| North | 60 |\n| South | 40 |'),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('North', { exact: true }).click();
  await button('Chart this table').click();
  await page.getByRole('combobox', { name: 'Chart type' }).selectOption('pie');
  const pie = editor.locator('figure[data-fountain-chart="pie"]');
  const settings = page.getByRole('dialog', { name: 'Chart settings' });
  const input = settings.getByLabel('Chart title');
  await pie.getByText('60', { exact: true }).first().dblclick();
  await button('Chart settings').click();
  await expect(settings.getByLabel('Minimum')).toHaveCount(0);
  await input.fill('Regional readership');
  await button('Apply settings').click();
  await page.keyboard.insertText('65');
  await expect(editor.getByRole('heading')).toHaveText('Results');
  await expect(pie.locator('td').filter({ hasText: /^65$/ })).toHaveCount(1);
  await button('Chart settings').click();
  await input.clear();
  await button('Apply settings').click();
  await expect(pie.getByText('Regional readership', { exact: true })).toHaveCount(0);
  await button('Undo').click();
  const title = pie.getByText('Regional readership', { exact: true }).first();
  await title.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+b');
  await expect(pie.locator('strong')).toHaveText('R');
  await button('Chart settings').click();
  await expect(input).toHaveAttribute('readonly', '');
  await button('Apply settings').click();
  await expect(pie.locator('strong')).toHaveText('R');
  await expect(pie.locator('td').filter({ hasText: /^65$/ })).toHaveCount(1);
});

test('keeps table controls and the manuscript steady when moving between prose and cells', async ({ page }) => {
  await page.goto('book-studio.html');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const tools = page.getByRole('group', { name: 'Table layout', exact: true });
  await expect(writer).toBeVisible();
  await expect(tools).toBeHidden();
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Survey.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Survey\n\nDaily readings\n\n| Day | Count |\n| --- | --- |\n| Friday | 42 |'),
  });
  const prose = writer.getByText('Daily readings', { exact: true });
  const value = writer.getByText('42', { exact: true });
  await prose.click();
  await expect(tools).toBeVisible();
  const width = tools.getByLabel('Table width');
  await expect(width).toBeDisabled();
  const position = () => value.evaluate(el => el.getBoundingClientRect().top - el.closest('.sheet')!.getBoundingClientRect().top);
  const initial = await position();
  await value.dblclick();
  await expect(width).toBeEnabled();
  expect(await position()).toBeCloseTo(initial, 0);
  await prose.click();
  await expect(width).toBeDisabled();
  expect(await position()).toBeCloseTo(initial, 0);
});

test('publishes an editable table chart in Word and a readable graph with data in EPUB', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Monthly change.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Results\n\n| Month | Change |\n| --- | --- |\n| April | -4 |\n| May | 12 |\n| June | 8 |'),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Monthly change');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  await editor.getByText('April', { exact: true }).click();
  await button('Chart this table').click();
  await page.getByRole('combobox', { name: 'Chart type' }).selectOption('pie');
  await button('Export EPUB \u2193').click();
  await expect(page.getByText(/Could not draw .* for EPUB/)).toBeVisible();
  await editor.getByText('April', { exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Chart type' }).selectOption('column');
  const settings = page.getByRole('dialog', { name: 'Chart settings' });
  const figure = editor.locator('figure[data-fountain-chart="column"]');
  await expect(figure).toBeVisible();
  await figure.getByText('12', { exact: true }).first().dblclick();
  await page.keyboard.insertText('17');
  await expect(figure.getByRole('img')).toContainText(/May \u00b7 17(?!\d)/);
  await button('Chart settings').click();
  await settings.getByLabel('Chart title').fill('Orders by month');
  await button('Add shaded range').click();
  const band = settings.getByRole('group', { name: 'Shaded range 1' });
  await expect(band.getByLabel('Label')).toBeFocused();
  await band.getByLabel('Label').fill('Expected');
  await band.getByLabel('Lower value').fill('5');
  await band.getByLabel('Upper value').fill('4');
  await button('Apply settings').click();
  await expect(settings.getByRole('alert')).toContainText('greater than');
  await band.getByLabel('Upper value').fill('10');
  await button('Add reference line').click();
  const reference = settings.getByRole('group', { name: 'Reference line 2' });
  await reference.getByLabel('Label').fill('Baseline');
  await reference.getByLabel('Value', { exact: true }).fill('0');
  await button('Apply settings').click();
  const guides = async () => {
    await expect(editor.locator('[data-chart-reference-band]')).toBeVisible();
    await expect(editor.locator('[data-chart-reference-line]')).toBeVisible();
    await expect(editor.getByRole('img')).toContainText('Expected');
    await expect(editor.getByRole('img')).toContainText('Baseline');
  };
  await guides();
  await button('Undo').click();
  await expect(editor.locator('[data-chart-reference-band], [data-chart-reference-line]')).toHaveCount(0);
  await expect(figure.locator('p').filter({ hasText: 'Orders by month' })).toHaveCount(0);
  await expect(figure.getByRole('img')).toContainText(/May \u00b7 17(?!\d)/);
  await button('Redo').click();
  await guides();
  if (info.project.name === 'chromium') await figure.screenshot({ path: info.outputPath('chart.png') });
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.locator('[data-fountain-chart-plot] [role=img]')).toContainText(/May \u00b7 17(?!\d)/);
  await button('Page layout').click();
  const layout = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheet = layout.locator('[data-fountain-page]').filter({ hasText: 'April' });
  await expect(sheet.locator('[data-fountain-chart-plot]')).toContainText(/May \u00b7 17(?!\d)/);
  if (info.project.name === 'chromium') {
    await sheet.screenshot({ path: info.outputPath('page.png') });
    const print = await page.context().newPage();
    try {
      await print.setContent(await layout.locator('html').evaluate(root => '<!doctype html>' + root.outerHTML));
      await print.pdf({ preferCSSPageSize: true, path: info.outputPath('chart.pdf') });
    } finally { await print.close(); }
  }
  await button('Write').click();
  const download = async (name: string) => {
    await button(name).click();
    const pending = page.waitForEvent('download');
    await button('Download with these changes').click();
    return readFile(await (await pending).path());
  };
  const epubBytes = await download('Export EPUB \u2193');
  const epub = unzipSync(epubBytes);
  const chapter = Object.entries(epub).filter(([path]) => path.endsWith('.xhtml')).map(([, bytes]) => strFromU8(bytes))
    .find(source => source.includes('April'))!;
  expect(chapter).toContain('<table');
  expect(chapter).toContain('17');
  expect(chapter).toContain('<img');
  expect(chapter).toContain('Values in the accompanying table');
  const png = Object.entries(epub).find(([path]) => path.endsWith('.png'))![1];
  expect([...png.slice(0, 4)]).toEqual([137, 80, 78, 71]);
  if (info.project.name === 'chromium') await writeFile(info.outputPath('epub.png'), png);
  const word = await download('Export Word document');
  const wordPlot = strFromU8(unzipSync(word)['word/charts/chart1.xml']!);
  expect(wordPlot).toContain('<c:v>17</c:v>');
  expect(wordPlot).toContain('<a:gradFill');
  expect(wordPlot).toContain('Baseline');
  expect(wordPlot).toContain('Orders by month');
  if (info.project.name === 'chromium') await writeFile(info.outputPath('ranges.docx'), word);
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Reviewed.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word,
  });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Monthly change', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Results', exact: true }).first().click();
  await expect(figure.getByRole('img')).toContainText(/May \u00b7 17(?!\d)/);
  await expect(editor.locator('table')).toHaveCount(1);
  await guides();
  await expect(figure.locator('[data-fountain-chart-source]')).toContainText('Orders by month');
  await chooseEPUB(page, 'Results.epub', epubBytes);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Monthly change', exact: true })).toHaveCount(3);
  await expect(figure.getByRole('img')).toContainText(/May \u00b7 17(?!\d)/);
  await expect(editor.locator('table')).toHaveCount(1);
  await expect(editor.locator('img')).toHaveCount(0);
  await guides();
  const may = figure.getByText('17', { exact: true }).first();
  await may.evaluate(element => element.scrollIntoView({ block: 'center' }));
  const before = await may.boundingBox();
  await may.dblclick();
  expect((await may.boundingBox())!.y).toBeCloseTo(before!.y, 0);
  await page.keyboard.insertText('23');
  await expect(figure.locator('td').filter({ hasText: /^23$/ })).toHaveCount(1);
  await expect(figure.getByRole('img')).toContainText(/May \u00b7 23(?!\d)/);

  const readingFile = Object.keys(epub).find(path => path.endsWith('.xhtml') && strFromU8(epub[path]) === chapter)!;
  const pngPath = Object.keys(epub).find(path => path.endsWith('.png'))!;
  await page.getByRole('combobox', { name: 'Chart type' }).selectOption('line');
  await button('Chart settings').click();
  await expect(settings.getByLabel('Chart title')).toHaveValue('Orders by month');
  await settings.getByLabel('Chart title').fill('Revised orders');
  await settings.getByLabel('Category axis').fill('Month');
  await settings.getByLabel('Value axis').fill('Orders');
  await settings.getByLabel('Minimum').fill('30');
  await settings.getByLabel('Maximum').fill('25');
  await button('Apply settings').click();
  await expect(settings.getByRole('alert')).toContainText('greater than minimum');
  await settings.getByLabel('Minimum').fill('-5');
  await settings.getByLabel('Tick interval').fill('5');
  await settings.getByLabel('Target value').fill('15');
  await settings.getByLabel('Target label').fill('Weekly goal');
  await expect(settings.getByRole('img')).toBeVisible();
  if (info.project.name === 'chromium') {
    const viewport = page.viewportSize()!;
    for (const [width, height] of [[390, 700], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await expect(button('Apply settings')).toBeInViewport({ ratio: 1 });
      expect(await settings.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await reference.scrollIntoViewIfNeeded();
      await expect(reference.getByLabel('Label')).toBeInViewport();
      await expect(button('Apply settings')).toBeInViewport({ ratio: 1 });
      await settings.screenshot({ path: info.outputPath('settings-' + width + '.png') });
    }
    await page.setViewportSize(viewport);
  }
  await button('Apply settings').click();
  await expect(settings).toBeHidden();
  await expect(editor.locator('[data-chart-target-line]')).toBeVisible();
  await button('Undo').click();
  await expect(editor.locator('[data-chart-target-line]')).toHaveCount(0);
  await expect(editor.locator('[data-fountain-chart-source]')).toContainText('Orders by month');
  await expect(editor.locator('figure[data-fountain-chart="line"]')).toBeVisible();
  await button('Redo').click();
  await expect(editor.locator('[data-chart-target-line]')).toBeVisible();
  const pendingLayout = page.waitForEvent('download');
  await button('Export EPUB with original layout').click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const revisedBytes = await readFile(await (await pendingLayout).path());
  const revised = unzipSync(revisedBytes);
  expect(Object.keys(revised).sort()).toEqual(Object.keys(epub).sort());
  expect(Object.keys(epub).filter(path => !Buffer.from(epub[path]).equals(revised[path])).sort()).toEqual([readingFile, pngPath].sort());
  if (info.project.name === 'chromium') await writeFile(info.outputPath('updated.png'), revised[pngPath]);
  await chooseEPUB(page, 'Edited.epub', revisedBytes);
  await expect(tabs.getByRole('button', { name: 'Monthly change', exact: true })).toHaveCount(4);
  expect(strFromU8(revised[readingFile])).toContain('>23<');
  expect(strFromU8(revised[readingFile])).toContain('Revised orders. Values in the accompanying table.');
  const line = editor.locator('figure[data-fountain-chart="line"]');
  await expect(line.getByRole('img').getByText('2. May \u00b7 23', { exact: true })).toBeVisible();
  await expect(line.locator('td').filter({ hasText: /^23$/ })).toHaveCount(1);

  await expect(line.getByRole('img')).toContainText('Weekly goal');
  await expect(line.locator('[data-fountain-chart-source]')).toContainText('Revised orders');
  await line.getByText('23', { exact: true }).last().click();
  await button('Chart settings').click();
  await expect(settings.getByLabel('Value axis')).toHaveValue('Orders');
  await expect(settings.getByLabel('Tick interval')).toHaveValue('5');
  await expect(band.getByLabel('Lower value')).toHaveValue('5');
  await expect(band.getByLabel('Upper value')).toHaveValue('10');
  await expect(reference.getByLabel('Value', { exact: true })).toHaveValue('0');
  await button('Remove annotation 1').click();
  await expect(settings.getByRole('group', { name: 'Reference line 1' }).getByLabel('Label')).toHaveValue('Baseline');
  await button('Use automatic scale').click();
  await button('Remove target').click();
  await expect(settings.getByLabel('Minimum')).toHaveValue('');
  await expect(settings.getByLabel('Target value')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(line.locator('[data-chart-target-line]')).toBeVisible();

  await guides();
  // An external editor changes the table without refreshing the picture.
  const modified = chapter.replace('>17<', '>99<');
  expect(modified).not.toBe(chapter);
  const { mimetype, ...rest } = epub;
  await chooseEPUB(page, 'Independent edit.epub', zipSync({
    mimetype: [mimetype, { level: 0 }], ...rest, [readingFile]: strToU8(modified),
  }));
  await expect(tabs.getByRole('button', { name: 'Monthly change', exact: true })).toHaveCount(5);
  await expect(editor.locator('table')).toContainText('99');
  await expect(editor.locator('img')).toHaveCount(1);
  await expect(editor.locator('[data-fountain-chart]')).toHaveCount(0);
  await page.getByText('Import notes', { exact: true }).click();
  await page.locator('.import-notes').getByText('Independent edit.epub').click();
  await expect(page.getByText(/Could not verify a chart against its source table/)).toBeVisible();
});

test('reviews paragraph breaks and exports the selected paragraph boundaries to EPUB', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles('tests/fixtures/native-docx/paragraph-revisions.docx');
  const dialog = page.getByRole('dialog', { name: 'Review Word manuscript' });
  await dialog.getByText('Review edits (2)').click();
  const split = dialog.getByRole('combobox', { name: /Inserted paragraph break .*Inspect labels: .*two samples/ });
  await split.selectOption('reject');
  await expect(dialog.getByRole('combobox', { name: /Deleted paragraph break .*Archive the labels.*Keep the log/ })).toHaveValue('accept');
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('breaks.png') });
  await dialog.getByRole('button', { name: 'Open manuscript' }).click();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const expected = ['Inspect labels: two samples.', 'Archive the labels. Keep the log.'];
  for (const text of expected) await expect(editor.locator('p').filter({ hasText: text })).toHaveCount(1);
  await page.getByLabel('Author', { exact: true }).fill('Dispatch team');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB \u2193', exact: true }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  const chapters = Object.entries(files).filter(([path]) => path.endsWith('.xhtml')).map(([, bytes]) => strFromU8(bytes));
  const paragraphs = await page.evaluate(xml => xml.flatMap(source =>
    Array.from(new DOMParser().parseFromString(source, 'application/xhtml+xml').querySelectorAll('p'), p => p.textContent)), chapters);
  expect(paragraphs).toEqual(expect.arrayContaining(expected));
});

test('restores tracked Word rows with their cell values and publishes the chosen table', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles('tests/fixtures/native-docx/row-review.docx');
  const dialog = page.getByRole('dialog', { name: 'Review Word manuscript' });
  await dialog.getByText('Review edits (6)').click();
  const decision = (name: RegExp) => dialog.getByRole('combobox', { name });
  const removed = decision(/Deleted row by Mina Park .*Retired inlet .*09:00/);
  const inserted = decision(/Inserted row by Mina Park .*Overflow inlet .*11:00/);
  const time = decision(/Deleted by Mina Park .*09:00/);
  await expect(time).toBeHidden();
  await removed.selectOption('reject');
  await expect(time).toHaveValue('reject');
  await expect(dialog.getByText('Row kept', { exact: true })).toHaveCount(2);
  await expect(dialog.getByRole('status')).toHaveText('3 accepted, 3 rejected');
  await inserted.selectOption('reject');
  await expect(dialog.getByLabel('Use wording before edits')).toBeChecked();
  await expect(decision(/Inserted by Mina Park .*11:00/)).toBeHidden();
  await time.selectOption('accept');
  await expect(dialog.getByRole('status')).toHaveText('1 accepted, 5 rejected');
  const open = dialog.getByRole('button', { name: 'Open manuscript' });
  await expect(open).toBeInViewport();
  if (info.project.name === 'chromium') {
    await dialog.screenshot({ path: info.outputPath('rows.png') });
    await page.setViewportSize({ width: 390, height: 740 });
    await dialog.getByRole('status').scrollIntoViewIfNeeded();
    await expect(dialog.getByRole('status')).toBeInViewport();
    await expect(open).toBeInViewport();
    expect(await dialog.locator('.word-opening-body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await dialog.screenshot({ path: info.outputPath('phone.png') });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await dialog.getByRole('button', { name: 'Open manuscript' }).click();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor.locator('tr')).toHaveCount(3);
  await expect(editor.locator('tr').nth(1)).toContainText('Retired inlet');
  await expect(editor).not.toContainText('09:00');
  await expect(editor).not.toContainText('Overflow inlet');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB \u2193', exact: true }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  const chapters = Object.entries(files).filter(([path]) => path.endsWith('.xhtml'))
    .map(([, bytes]) => strFromU8(bytes)).join('\n');
  expect(chapters).toContain('Retired inlet');
  expect(chapters).toContain('Main inlet');
  expect(chapters).not.toMatch(/Overflow inlet|09:00|Mina Park|docx-revision-/u);
});

test('mixes individual Word decisions in a manuscript and a chapter', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const file = 'tests/fixtures/native-docx/sample-revisions.docx';
  for (const whole of [true, false]) {
    await page.getByLabel(whole ? 'Open book project file' : 'Word chapter file').setInputFiles(file);
    const dialog = page.getByRole('dialog', { name: whole ? 'Review Word manuscript' : 'Review Word import' });
    await dialog.getByText('Review edits (2)').click();
    const insertion = dialog.getByRole('combobox', { name: /Inserted by Mina Park/ });
    const deletion = dialog.getByRole('combobox', { name: /Deleted by Mina Park/ });
    await insertion.selectOption('reject');
    await expect(dialog.getByRole('status')).toHaveText('1 accepted, 1 rejected');
    await dialog.getByLabel('Use wording before edits').check();
    await expect(deletion).toHaveValue('reject');
    await dialog.getByLabel('Apply tracked edits').check();
    await expect(insertion).toHaveValue('accept');
    await expect(deletion).toHaveValue('accept');
    await (whole ? deletion : insertion).selectOption('reject');
    await expect(dialog.getByRole('status')).toHaveText('1 accepted, 1 rejected');
    if (whole && info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('mixed.png') });
    await dialog.getByRole('button', { name: whole ? 'Open manuscript' : 'Add to manuscript' }).click();
    const text = whole ? 'Keep the sealed, chilled bottles and the old labels.' : 'Keep the chilled bottles and the labels.';
    await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toContainText(text);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project file' }).click();
    const saved = await readFile(await (await download).path(), 'utf8');
    expect(saved).not.toMatch(/Mina Park|docx-revision-/u);
    expect(saved).toContain('Accepted 1 and rejected 1 tracked edits');
    const project: Book = JSON.parse(saved);
    expect(bookStudioSchema.nodeFromJSON(project.sections.at(-1)!.body).textContent).toContain(text);
    await page.getByLabel('Author', { exact: true }).fill('Survey team');
    const epub = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export EPUB \u2193', exact: true }).click();
    const files = unzipSync(await readFile(await (await epub).path()));
    const chapters = Object.entries(files).filter(([path]) => path.endsWith('.xhtml'))
      .map(([, bytes]) => strFromU8(bytes)).join('\n');
    expect(chapters).not.toMatch(/Mina Park|docx-revision-/u);
    expect(chapters.replace(/<[^>]*>/gu, '')).toContain(text);
  }
});

test('opens reviewed Word manuscripts independently and skips one file in a batch', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Existing draft');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.click();
  await page.keyboard.insertText('Keep my unsent edits.');
  const buffer = await readFile('tests/fixtures/native-docx/sample-revisions.docx');
  await page.getByLabel('Open book project file').setInputFiles(['Skipped', 'Earlier', 'Proposed'].map(name => ({
    name: name + '.docx', buffer, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })));
  const dialog = page.getByRole('dialog', { name: 'Review Word manuscript' });
  await expect(dialog).toContainText('Skipped.docx');
  await page.keyboard.press('Escape');
  await expect(dialog).toContainText('Earlier.docx');
  await dialog.getByLabel('Use wording before edits').check();
  await dialog.getByText('Review edits (2)').click();
  await expect(dialog.getByText(/Deleted by Mina Park .*old/)).toBeVisible();
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('manuscript.png') });
  await dialog.getByRole('button', { name: 'Open manuscript' }).click();
  await expect(dialog).toContainText('Proposed.docx');
  await expect(dialog.getByLabel('Apply tracked edits')).toBeChecked();
  await dialog.getByRole('button', { name: 'Open manuscript' }).click();
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const tab = (name: string) => tabs.getByRole('button', { name, exact: true });
  await expect(tab('Earlier')).toBeVisible();
  await expect(tab('Skipped')).toHaveCount(0);
  for (const [name, sentence] of [['Earlier', 'Keep the chilled bottles and the old labels.'],
    ['Proposed', 'Keep the sealed, chilled bottles and the labels.']] as const) {
    await tab(name).click();
    await expect(editor).toContainText(sentence);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project file' }).click();
    const saved = await readFile(await (await download).path(), 'utf8');
    expect(saved).not.toMatch(/Mina Park|docx-revision-/u);
    const book: Book = JSON.parse(saved);
    expect(book.sections.map(section => bookStudioSchema.nodeFromJSON(section.body).textContent).join(' ')).toContain(sentence);
  }
  await tab('Existing draft').click();
  await expect(editor).toHaveText('Keep my unsent edits.');
});

test('chooses the earlier or proposed Word chapter without leaking discarded edits', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const file = 'tests/fixtures/native-docx/sample-revisions.docx';
  const dialog = page.getByRole('dialog', { name: 'Review Word import' });
  const original = 'Keep the chilled bottles and the old labels.';
  const proposed = 'Keep the sealed, chilled bottles and the labels.';
  for (const earlier of [true, false]) {
    await page.getByLabel('Word chapter file').setInputFiles(file);
    await expect(dialog.getByLabel('Apply tracked edits')).toBeChecked();
    await dialog.getByText('Review edits (2)').click();
    await expect(dialog.getByText(/Deleted by Mina Park .*old/)).toBeVisible();
    await expect(dialog.getByText(/Inserted by Mina Park .*sealed/)).toBeVisible();
    if (earlier) await dialog.getByLabel('Use wording before edits').check();
    if (earlier && info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('edits.png') });
    await dialog.getByRole('button', { name: 'Add to manuscript' }).click();
    const body = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
    await expect(body).toContainText(earlier ? original : proposed);
    await expect(body).not.toContainText(earlier ? proposed : original);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project file' }).click();
    const project: Book = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    const chapter = project.sections.at(-1)!;
    expect(bookStudioSchema.nodeFromJSON(chapter.body).textContent).toContain(earlier ? original : proposed);
    expect(JSON.stringify(project)).not.toMatch(/Mina Park|docx-revision-/u);
  }
});

test('warns instead of offering a partial earlier Word chapter', async ({ page }) => {
  const parts = unzipSync(await readFile('tests/fixtures/native-docx/sample-revisions.docx'));
  const body = 'word/document.xml';
  const xml = strFromU8(parts[body]!);
  parts[body] = strToU8(xml.replace('<w:body>', '<w:body><w:p><w:ins w:id="111"><w:r><w:t>Uncredited</w:t></w:r></w:ins></w:p>'));
  await page.goto('book-studio.html');
  await page.getByLabel('Word chapter file').setInputFiles({
    name: 'partial.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(zipSync(parts)),
  });
  const dialog = page.getByRole('dialog', { name: 'Review Word import' });
  await expect(dialog.getByRole('note')).toContainText('Check tracked changes in Word');
  await expect(dialog.getByLabel('Use wording before edits')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel import' }).click();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).not.toContainText('Uncredited');

  await page.setViewportSize({ width: 390, height: 740 });
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'partial.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(zipSync(parts)),
  });
  const warning = page.getByRole('dialog', { name: 'Review Word manuscript' });
  await expect(warning.getByRole('note')).toContainText('Check tracked changes in Word');
  await expect(warning.getByLabel('Use wording before edits')).toHaveCount(0);
  await expect(warning.getByRole('button', { name: 'Open manuscript' })).toBeInViewport();
  await warning.getByRole('button', { name: 'Skip file' }).click();
  await expect(warning).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).not.toContainText('Uncredited');
});

test('reviews imported Word comments without saving feedback in the book', async ({ page }, info) => {
  const file = 'tests/fixtures/native-docx/thread-review.docx';
  await page.goto('book-studio.html');
  const chapter = page.getByLabel('Word chapter file');
  const pending = page.getByRole('dialog', { name: 'Review Word import' });
  const read = page.getByRole('button', { name: 'Read Word feedback' });
  const feedback = page.getByRole('dialog', { name: 'Imported Word feedback' });
  const inspect = async (dialog: Locator) => {
    await dialog.getByText('Word comments (2)', { exact: true }).click();
    const thread = dialog.getByRole('list', { name: 'Word comment threads' }).getByRole('listitem').first();
    for (const text of ['Resolved', 'stayed cold', 'Mina Park', 'Please include the trip date.', 'Nora Chen', 'Temperature log attached.']) {
      await expect(thread).toContainText(text);
    }
  };
  await chapter.setInputFiles(file);
  await inspect(pending);
  await pending.getByRole('button', { name: 'Cancel import' }).click();
  await expect(read).toHaveCount(0);
  await chapter.setInputFiles(file);
  await pending.getByRole('button', { name: 'Add to manuscript' }).click();
  await read.click();
  await inspect(feedback);
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('review.png') });
  await feedback.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('heading', { name: 'thread-review', exact: true, level: 1 })).toBeVisible();
  await read.click();
  await inspect(feedback);
  await page.keyboard.press('Escape');
  await expect(feedback).toBeHidden();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const saved = await readFile(await (await download).path(), 'utf8');
  expect(saved).toContain('stayed cold');
  expect(saved).toContain('2 review thread');
  expect(saved).not.toMatch(/Mina Park|Please include the trip date|Temperature log attached/u);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Import Word chapter' })).toBeVisible();
  await expect(read).toHaveCount(0);
});

test('keeps EPUB and appended Word conversion notes with the saved project', async ({ page }, info) => {
  const source = makeEPUB({ extraMarkup:
    '<p>A missing illustration: <img src="https://example.invalid/field-map.png" alt="Map of the field site"/></p>' });
  const wordFile = 'tests/fixtures/native-docx/cooling-report.docx';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-survey.epub', source);
  const notes = page.locator('.import-notes');
  const openNotes = () => notes.getByText('Import notes', { exact: true }).click();
  const epubReport = notes.getByText('field-survey.epub', { exact: true });
  const wordReport = notes.getByText('cooling-report.docx', { exact: true });
  const missingImage = notes.getByText('An image had no supported packaged raster source. Its alternative text remains.', { exact: true });
  await openNotes();
  await epubReport.click();
  await expect(missingImage).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toContainText('Map of the field site');

  const original = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  await expect(readFile(await (await original).path())).resolves.toEqual(Buffer.from(source));

  const chapterFile = page.getByLabel('Word chapter file');
  const review = page.getByRole('dialog', { name: 'Review Word import' });
  await chapterFile.setInputFiles(wordFile);
  await review.getByRole('button', { name: 'Cancel import' }).click();
  await expect(wordReport).toHaveCount(0);
  await chapterFile.setInputFiles(wordFile);
  await review.getByRole('button', { name: 'Add to manuscript' }).click();
  await wordReport.click();
  const wordWarning = notes.getByText(/Supported Word theme color declarations were resolved to fixed RGB/u);
  await expect(wordWarning).toBeVisible();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();

  await page.reload();
  await openNotes();
  await epubReport.click();
  await expect(missingImage).toBeVisible();
  await epubReport.click();
  await wordReport.click();
  await expect(wordWarning).toBeVisible();
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('saved-conversion-notes.png') });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const saved = info.outputPath('field-survey.fbook');
  await (await pending).saveAs(saved);
  const project: Book = JSON.parse(await readFile(saved, 'utf8'));
  expect(project.importReports?.map(report => report.filename)).toEqual(['field-survey.epub', 'cooling-report.docx']);
  await page.getByLabel('Open book project file').setInputFiles(saved);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await openNotes();
  await epubReport.click();
  await expect(missingImage).toBeVisible();
  await wordReport.click();
  await expect(wordWarning).toBeVisible();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.getByText('Map of the field site', { exact: false }).first()).toBeVisible();
  await expect(preview.getByText(/Supported Word theme color declarations were resolved to fixed RGB/u)).toHaveCount(0);
});

test('saves a text edit and added emphasis alongside book details in the original EPUB', async ({ page }, info) => {
  const { mimetype, ...files } = unzipSync(makeEPUB());
  const packagePath = 'OEBPS/book.opf';
  const originalLine = 'Hold the &quot;original&quot; sample &amp; log.';
  files[packagePath] = strToU8(strFromU8(files[packagePath]!).replace('<manifest>',
    '<manifest><item id="style" media-type="text/css" href="reading.css"/><item id="extra" media-type="application/xhtml+xml" href="extra.xhtml"/>'));
  files['OEBPS/reading.css'] = strToU8('.instruction{background-color:#f0f2ef}.instruction:first-child{text-indent:40px}');
  files['OEBPS/extra.xhtml'] = strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><body><p>' + originalLine + '</p></body></html>');
  const styled = strFromU8(files[firstChapter]!).replace('</head>', '<link rel="stylesheet" href="../reading.css"/></head>')
    .replace('</body>', '<p class="instruction" data-revision="original" title="Survey note">' + originalLine + '</p></body>');
  files[firstChapter] = strToU8(styled);
  const epub = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await chooseEPUB(page, 'field-notes.epub', epub);
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const paragraph = manuscript.locator('p').filter({ hasText: 'Hold the "original" sample & log.' });
  await expect(paragraph).toBeVisible();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Review <twice>.');
  await expect(paragraph).toHaveText('Hold the "original" sample & log. Review <twice>.');
  await paragraph.evaluate(element => {
    const phrase = 'Review <twice>.';
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const selection = getSelection()!;
    element.closest<HTMLElement>('[contenteditable]')?.focus();
    while (walker.nextNode()) {
      const offset = walker.currentNode.textContent!.indexOf(phrase);
      if (offset < 0) continue;
      const selected = document.createRange();
      selected.setStart(walker.currentNode, offset);
      selected.setEnd(walker.currentNode, offset + phrase.length);
      selection.removeAllRanges();
      selection.addRange(selected);
      return;
    }
    throw Error('The inserted phrase could not be selected.');
  });
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(paragraph.locator('strong')).toHaveText('Review <twice>.');
  const emphasis = manuscript.locator('strong').filter({ hasText: 'rising discharge' });
  await emphasis.evaluate(element => {
    const text = element.firstChild!;
    element.closest<HTMLElement>('[contenteditable]')?.focus();
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 'rising'.length);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  await expect(manuscript.locator('strong em, em strong').filter({ hasText: /^rising$/ })).toBeVisible();
  await page.getByLabel('Book title', { exact: true }).fill('Amended & annotated field notes');
  const description = page.getByRole('textbox', { name: 'Description', exact: true });
  await description.fill('An updated <field> edition.');

  const originalLayout = page.getByRole('button', { name: 'Export EPUB with original layout', exact: true });
  const pending = page.waitForEvent('download');
  await originalLayout.click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const result = info.outputPath('original-layout.epub');
  await (await pending).saveAs(result);
  const output = unzipSync(await readFile(result));
  const input = unzipSync(epub);
  expect(Object.keys(output).sort()).toEqual(Object.keys(input).sort());
  for (const path of Object.keys(input)) {
    if (path !== firstChapter && path !== packagePath) expect(output[path], path).toEqual(input[path]);
  }
  expect(strFromU8(output[packagePath]!)).toBe(strFromU8(input[packagePath]!)
    .replace('Creek discharge field report', 'Amended &amp; annotated field notes')
    .replace('</metadata>', '<dc:description xmlns:dc="http://purl.org/dc/elements/1.1/">An updated &lt;field&gt; edition.</dc:description></metadata>'));
  expect(strFromU8(output[firstChapter]!)).toBe(styled.replace(originalLine, originalLine + ' <strong>Review &lt;twice&gt;.</strong>')
    .replace('<strong>rising discharge</strong>', '<strong><em>rising</em> discharge</strong>'));
  await page.screenshot({ path: info.outputPath('original-layout-saved.png') });

  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('A new heading changes the structure.');
  await page.getByRole('button', { name: 'H2 — Heading 2', exact: true }).click();
  const withHeading = page.waitForEvent('download');
  await originalLayout.click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const extended = info.outputPath('with-heading.epub');
  await (await withHeading).saveAs(extended);
  expect(strFromU8(unzipSync(await readFile(extended))[firstChapter])).toContain(
    '<h2><mark style="background-color:#f0f2ef;color:inherit"><strong>A new heading changes the structure.</strong></mark></h2>');

  // Adding a whole reading file still needs a rebuilt EPUB.
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await originalLayout.click();
  const blocked = page.getByRole('status').filter({ hasText: 'Use Export EPUB to include new sections' });
  await expect(blocked).toBeVisible();
  await blocked.getByRole('button', { name: 'View section' }).click();
  await expect(manuscript).toBeFocused();
  await expect(page.getByRole('button', { name: 'Export EPUB ↓', exact: true })).toBeEnabled();

  await picker.setInputFiles(extended);
  await expect(manuscript.getByRole('heading', { name: 'A new heading changes the structure.', level: 2 })).toBeVisible();
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Amended & annotated field notes');
  await expect(description).toHaveValue('An updated <field> edition.');
  await expect(paragraph).toHaveText('Hold the "original" sample & log. Review <twice>.');
  await expect(paragraph.locator('strong')).toHaveText('Review <twice>.');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.getByText('Review <twice>.', { exact: true })).toBeVisible();
  await expect(preview.locator('strong em, em strong').filter({ hasText: /^rising$/ })).toBeVisible();
});

test('locates an ambiguous EPUB edit from another chapter without losing the correction', async ({ page }) => {
  const passage = '<p>Collect one sample.</p><p>Check the reading.</p><p>Log the result.</p>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'repeated.epub', makeEPUB({ extraMarkup: passage.repeat(2) }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('Check the reading.', { exact: true }).first().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Revised.');
  const sections = page.getByRole('navigation', { name: 'Manuscript sections' });
  await sections.getByRole('button', { name: 'Method', exact: true }).click();
  await expect(editor.getByRole('heading', { name: 'Sampling method' })).toBeVisible();
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  const blocked = page.getByRole('status').filter({ hasText: 'could not be matched uniquely' });
  await expect(blocked).toContainText('Observations');
  await blocked.getByRole('button', { name: 'View section' }).click();
  await expect(editor).toBeFocused();
  await expect(editor.getByText('Check the reading. Revised.', { exact: true })).toBeVisible();
  await expect(editor.getByText('Check the reading.', { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const author = page.getByRole('textbox', { name: 'Author', exact: true });
  await expect(author).toBeFocused();
  await author.fill('Field team');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const bytes = await readFile(await (await pending).path());
  await chooseEPUB(page, 'rebuilt.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button',
    { name: 'Creek discharge field report' })).toHaveCount(2);
  await sections.getByRole('button', { name: 'Observations', exact: true }).click();
  await expect(editor.locator('p').filter({ hasText: 'Check the reading.' })).toHaveText([
    'Check the reading. Revised.', 'Check the reading.',
  ]);
});

test('restyles a single divider between epigraphs and preserves the publisher XHTML', async ({ page }, info) => {
  const divider = '<p class="divider">—</p>';
  const quotes = ['River', 'Stream', 'Sea'].map(word => '<blockquote><p><em>' + word + '</em></p><p>Field notes</p></blockquote>');
  const source = makeEPUB({ extraMarkup: quotes.join(divider) });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'epigraphs.epub', source);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('—', { exact: true }).last().click();
  await page.getByRole('button', { name: 'Align center', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const archive = unzipSync(await readFile(await (await pending).path()));
  expect(strFromU8(archive[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(divider + quotes[2], '<p class="divider" style="text-align:center!important">—</p>' + quotes[2]));
  await openEPUBChapter(page, archive);
  const dividers = page.locator('p.divider');
  await expect(dividers).toHaveCount(2);
  await expect(dividers.first()).not.toHaveCSS('text-align', 'center');
  await expect(dividers.last()).toHaveCSS('text-align', 'center');
  await page.locator('body').screenshot({ path: info.outputPath('epigraphs-exported.png') });
});

test('promotes an imported paragraph to a centered heading and reopens its original layout', async ({ page }, info) => {
  const passage = '<p id="topic" class="section"><em>Rain &#38; wind</em></p>';
  const input = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'weather.epub', input);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('Rain & wind', { exact: true }).click();
  await page.getByRole('button', { name: 'H2 — Heading 2', exact: true }).click();
  await page.getByRole('button', { name: 'Align center', exact: true }).click();
  const heading = editor.getByRole('heading', { name: 'Rain & wind', level: 2 });
  await expect(heading).toHaveCSS('text-align', 'center');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('weather-heading.epub');
  await (await pending).saveAs(file);
  const bytes = await readFile(file);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toBe(strFromU8(unzipSync(input)[firstChapter]).replace(passage,
    '<h2 id="topic" class="section" style="text-align:center!important"><em>Rain &#38; wind</em></h2>'));
  await chooseEPUB(page, 'weather-heading.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(heading).toHaveCSS('text-align', 'center');
  await expect(heading.locator('em')).toHaveText('Rain & wind');
  await heading.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('reopened-heading.png') });
});

test('removes italic from one of two repeated EPUB quotes while preserving the original layout', async ({ page, context, browserName }, info) => {
  const originalQuote = '<strong><em>After rain &#38; wind the river settles.</em></strong>';
  const target = '<p id="field-quote" style="text-align:center">' + originalQuote + '</p>';
  const original = makeEPUB({ extraMarkup: '<p>Opening epigraph</p>'
    + '<p id="opening-quote">' + originalQuote + '</p><p>Field observations</p>' + target + '<p>Closing discussion</p>' });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await chooseEPUB(page, 'field-epigraph.epub', original);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const quotes = writer.locator('p').filter({ hasText: 'After rain & wind the river settles.' });
  await expect(quotes).toHaveCount(2);
  const quote = quotes.nth(1);
  await expect(quote.locator('em')).toHaveText('After rain & wind the river settles.');
  await quote.click();
  await page.keyboard.press('Home');
  for (const _ of 'After ') await page.keyboard.press('ArrowRight');
  for (const _ of 'rain & wind') await page.keyboard.press('Shift+ArrowRight');
  expect(await writer.evaluate(node => node.ownerDocument.getSelection()?.toString())).toBe('rain & wind');
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  await expect(quote.locator('em')).toHaveText(['After', 'the river settles.']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(quote.locator('em')).toHaveText('After rain & wind the river settles.');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(quote.locator('em')).toHaveCount(2);

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const path = info.outputPath('field-epigraph-revised.epub');
  await (await pending).saveAs(path);
  const source = unzipSync(original), output = unzipSync(await readFile(path));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(source[firstChapter]!).replace(
    target, target.replace('<em>After rain &#38; wind the river settles.</em>', '<em>After </em>rain &#38; wind<em> the river settles.</em>')));
  for (const part of Object.keys(source)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(source[part]);
  }

  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    const exported = proof.locator('#field-quote');
    await expect(exported).toHaveCSS('text-align', 'center');
    await expect(exported.locator('strong')).toHaveCSS('font-weight', '700');
    await expect(exported.locator('strong')).toHaveCSS('font-style', 'normal');
    await expect(exported.locator('em')).toHaveCount(2);
    await expect(exported.locator('em').first()).toHaveCSS('font-style', 'italic');
    await expect(proof.locator('#opening-quote em')).toHaveText('After rain & wind the river settles.');
    if (browserName === 'chromium') await proof.screenshot({ path: info.outputPath('epigraph-xhtml.png'), fullPage: true });
  } finally {
    await proof.close();
  }
  await picker.setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(quote.locator('em')).toHaveText(['After', 'the river settles.']);
  await expect(quotes.first().locator('em')).toHaveText('After rain & wind the river settles.');
});

test('edits and formats a passage spanning several XHTML text nodes and reopens the EPUB', async ({ page, context, browserName }, info) => {
  const passage = '<p id="reading" style="text-align:center"><span class="lead" style="letter-spacing:1px">Check A &#38; B</span>'
    + ' before <span class="tail">leaving.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-checklist.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const paragraph = writer.getByText('Check A & B before leaving.', { exact: true });
  await paragraph.click();
  await page.keyboard.press('Home');
  for (const _ of 'Check A & ') await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  expect(await writer.evaluate(node => node.ownerDocument.getSelection()?.toString())).toBe('B');
  await page.keyboard.insertText('C');
  await expect(writer.getByText('Check A & C before leaving.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraph).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  const revised = writer.getByText('Check A & C before leaving.', { exact: true });
  await revised.click();
  await page.keyboard.press('Home');
  for (const _ of 'Check A ') await page.keyboard.press('ArrowRight');
  for (const _ of '& C before leaving') await page.keyboard.press('Shift+ArrowRight');
  expect(await writer.evaluate(node => node.ownerDocument.getSelection()?.toString())).toBe('& C before leaving');
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  const italicText = async () => (await revised.locator('em').allTextContents()).join('');
  await expect.poll(italicText).toBe('& C before leaving');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const path = info.outputPath('field-checklist-revised.epub');
  await (await pending).saveAs(path);
  const original = unzipSync(source), output = unzipSync(await readFile(path));
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(original[firstChapter]!).replace(passage,
    '<p id="reading" style="text-align:center"><span class="lead" style="letter-spacing:1px">Check A <em>&#38; C</em></span>'
    + '<em> before </em><span class="tail"><em>leaving</em>.</span></p>'));

  const proof = await context.newPage();
  try {
    if (browserName === 'chromium') {
      await openEPUBChapter(proof, original);
      await expect(proof.locator('#reading')).toHaveText('Check A & B before leaving.');
      await proof.screenshot({ path: info.outputPath('original-xhtml.png'), fullPage: true });
      await proof.unroute('https://epub.invalid/**');
    }
    await openEPUBChapter(proof, output);
    const exported = proof.locator('#reading');
    await expect(exported).toHaveText('Check A & C before leaving.');
    await expect(exported).toHaveCSS('text-align', 'center');
    await expect(exported.locator('.lead')).toHaveCSS('letter-spacing', '1px');
    await expect(exported.locator('.tail')).toHaveText('leaving.');
    await expect(exported.locator('em')).toHaveText(['& C', 'before', 'leaving']);
    await expect(exported.locator('em').first()).toHaveCSS('font-style', 'italic');
    if (browserName === 'chromium') await proof.screenshot({ path: info.outputPath('edited-xhtml.png'), fullPage: true });
  } finally {
    await proof.close();
  }
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await expect.poll(italicText).toBe('& C before leaving');
});

test('saves edited subscripts and superscripts in the original EPUB layout', async ({ page, context, browserName }, info) => {
  const chemistry = '<p id="chemistry" style="text-align:center">The <strong>H2O</strong> sample remained stable.</p>';
  const area = '<p id="area">The area measured 90 m2 near the inlet.</p>';
  const code = '<p id="code">Legacy code <sup>V2</sup> was retired.</p>';
  const source = makeEPUB({ extraMarkup: chemistry + area + code });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-units.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const water = writer.locator('p').filter({ hasText: 'The H2O sample remained stable.' });
  const measurement = writer.locator('p').filter({ hasText: 'The area measured 90 m2 near the inlet.' });
  const legacy = writer.locator('p').filter({ hasText: 'Legacy code V2 was retired.' });
  for (const [target, before, selected, after, button] of [
    [water.locator('strong'), 'H', '2', 'O', /Subscript$/],
    [measurement, 'The area measured 90 m', '2', ' near the inlet.', /Superscript$/],
    [legacy.locator('sup'), '', 'V2', '', /Superscript$/],
  ] as const) {
    await selectRun(target, before, selected, after);
    await page.getByRole('button', { name: button }).click();
  }
  await expect(water.locator('strong sub, sub strong')).toHaveText('2');
  await expect(measurement.locator('sup')).toHaveText('2');
  await expect(legacy.locator('sup')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(legacy.locator('sup')).toHaveText('V2');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(legacy.locator('sup')).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const file = info.outputPath('field-units-revised.epub');
  await (await download).saveAs(file);
  const input = unzipSync(source), output = unzipSync(await readFile(file));
  expect(Object.keys(output).sort()).toEqual(Object.keys(input).sort());
  for (const part of Object.keys(input)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(input[part]);
  }
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!)
    .replace(chemistry, chemistry.replace('H2O', 'H<sub>2</sub>O'))
    .replace(area, area.replace('m2', 'm<sup>2</sup>'))
    .replace(code, code.replace('<sup>V2</sup>', 'V2')));

  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    await expect(proof.locator('#chemistry')).toHaveCSS('text-align', 'center');
    await expect(proof.locator('#chemistry sub')).toHaveCSS('vertical-align', 'sub');
    await expect(proof.locator('#area sup')).toHaveCSS('vertical-align', 'super');
    await expect(proof.locator('#code sup')).toHaveCount(0);
    if (browserName === 'chromium') await proof.screenshot({ path: info.outputPath('field-units-xhtml.png') });
  } finally {
    await proof.close();
  }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(water.locator('strong sub, sub strong')).toHaveText('2');
  await expect(measurement.locator('sup')).toHaveText('2');
  await expect(legacy.locator('sup')).toHaveCount(0);
});

test('saves underline and strikethrough changes in the original EPUB layout', async ({ page, context, browserName }, info) => {
  const instruction = '<p id="instruction">Use the blue vial and record each reading.</p>';
  const calibration = '<p id="calibration">The calibration card is out of date.</p>';
  const span = '<span style=" text-decoration: underline; ">';
  const samples = '<p id="samples">' + span + 'Keep samples A &#38; B separate.</span></p>';
  const source = makeEPUB({ extraMarkup: instruction + calibration + samples });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-corrections.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const vial = writer.locator('p').filter({ hasText: 'Use the blue vial and record each reading.' });
  const card = writer.locator('p').filter({ hasText: 'The calibration card is out of date.' });
  const label = writer.locator('p').filter({ hasText: 'Keep samples A & B separate.' });
  const underline = page.getByRole('button', { name: 'Underline', exact: true });
  await selectRun(vial, 'Use the ', 'blue vial', ' and record each reading.');
  await underline.click();
  await selectRun(card, 'The calibration card is ', 'out of date', '.');
  await page.getByRole('button', { name: 'Strikethrough', exact: true }).click();
  await selectRun(label.locator('u'), 'Keep samples ', 'A & B', ' separate.');
  await underline.click();

  await expect(vial.locator('u')).toHaveText('blue vial');
  await expect(card.locator('s')).toHaveText('out of date');
  await expect(label.locator('u')).toHaveText(['Keep samples', 'separate.']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(label.locator('u')).toHaveText('Keep samples A & B separate.');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(label.locator('u')).toHaveCount(2);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const file = info.outputPath('field-corrections-revised.epub');
  await (await download).saveAs(file);
  const input = unzipSync(source), output = unzipSync(await readFile(file));
  expect(Object.keys(output).sort()).toEqual(Object.keys(input).sort());
  for (const part of Object.keys(input)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(input[part]);
  }
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!)
    .replace(instruction, instruction.replace('blue vial', '<span style="text-decoration:underline">blue vial</span>'))
    .replace(calibration, calibration.replace('out of date', '<span style="text-decoration:line-through">out of date</span>'))
    .replace(samples, samples.replace('A &#38; B', '</span>A &#38; B' + span)));
  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    await expect(proof.locator('#instruction span')).toHaveCSS('text-decoration-line', 'underline');
    await expect(proof.locator('#calibration span')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(proof.locator('#samples span')).toHaveText(['Keep samples', 'separate.']);
    if (browserName === 'chromium') await proof.screenshot({ path: info.outputPath('field-corrections-xhtml.png') });
  } finally {
    await proof.close();
  }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(vial.locator('u')).toHaveText('blue vial');
  await expect(card.locator('s')).toHaveText('out of date');
  await expect(label.locator('u')).toHaveText(['Keep samples', 'separate.']);
});

test('proofreads a word split across matching EPUB spans and reopens the original layout', async ({ page }, info) => {
  const passage = '<p><span class="body">At har</span><!--proof--><span class="body">bour &#38; beyond.</span></p>';
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'coast.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const line = writer.locator('p').filter({ hasText: 'At harbour & beyond.' });
  await line.click();
  await page.keyboard.press('Home');
  for (const _ of 'At ') await page.keyboard.press('ArrowRight');
  for (const _ of 'harbour') await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('harbour');
  await page.keyboard.insertText('port');
  await expect(writer).toContainText('At port & beyond.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(line).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(writer).toContainText('At port & beyond.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('coast-corrected.epub');
  await (await pending).saveAs(file);
  const bytes = await readFile(file);
  const input = unzipSync(source), output = unzipSync(bytes);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!).replace(passage,
    '<p><span class="body">At port</span><!--proof--><span class="body"> &#38; beyond.</span></p>'));
  for (const path of Object.keys(input)) if (path !== firstChapter) expect(output[path], path).toEqual(input[path]);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(writer).toContainText('At port & beyond.');
});

test('exports one link across styled spans in the original EPUB layout', async ({ page, context }, info) => {
  const label = 'Station A & B and water level';
  const styledLabel = '<span class="station"><em>Station A &#38; B</em></span> and <span class="measure">water level</span>';
  const source = makeEPUB({ extraMarkup: '<p>Check ' + styledLabel + ' first.</p>' });
  const url = 'https://example.org/field-readings?year=2025&day=1';
  await page.setViewportSize({ width: 1480, height: 960 });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-readings.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const line = writer.locator('p').filter({ hasText: 'Check ' + label + ' first.' });
  await line.click();
  await page.keyboard.press('Home');
  for (const _ of 'Check ') await page.keyboard.press('ArrowRight');
  for (const _ of label) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(label);
  await page.getByRole('button', { name: 'Add or edit link', exact: true }).click();
  await page.getByLabel('Link URL').fill(url);
  await page.getByRole('button', { name: 'Apply link', exact: true }).click();
  await expect(line.locator('a').first()).toHaveAttribute('href', url);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(line.locator('a')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('field-readings-linked.epub');
  await (await pending).saveAs(file);
  const input = unzipSync(source), output = unzipSync(await readFile(file));
  expect(Object.keys(output).sort()).toEqual(Object.keys(input).sort());
  for (const path of Object.keys(input)) if (path !== firstChapter) expect(output[path], path).toEqual(input[path]);
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!).replace(styledLabel,
    '<a href="https://example.org/field-readings?year=2025&amp;day=1" target="_blank" rel="noopener noreferrer">' + styledLabel + '</a>'));
  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    const link = proof.getByRole('link', { name: label, exact: true });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', url);
    await expect(link.locator('span.station em')).toHaveCSS('font-style', 'italic');
    await expect(link.locator('span.measure')).toHaveText('water level');
    await proof.screenshot({ path: info.outputPath('field-readings-linked-xhtml.png') });
  } finally { await proof.close(); }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(line.locator('a').first()).toHaveAttribute('href', url);
});

test('updates external links while retaining original EPUB anchors and navigation', async ({ page, context, browserName }, info) => {
  const originalLink = '<a class="source-reference" id="weather" href="https://example.org/old" rel="external"><em>weather archive</em> and station notes</a>';
  const newDestination = 'https://example.org/reports?mode=full&year=2025';
  const retiredLink = '<a href="https://example.org/retired">retired instructions</a>';
  const contact = '<p id="contact">Contact the field team for corrections.</p>';
  const source = makeEPUB({ extraMarkup: `<p>Review the ${originalLink}.</p><p>Ignore the ${retiredLink}.</p>` + contact });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-references.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const edit = page.getByRole('button', { name: 'Add or edit link', exact: true });
  const link = writer.getByRole('link', { name: /weather archive/ });
  await selectRun(link.locator('em').or(writer.locator('em:has(a[href="https://example.org/old"])')), 'weather', '', ' archive');
  await edit.click();
  await expect(page.getByLabel('Link URL')).toHaveValue('https://example.org/old');
  await page.getByLabel('Link URL').fill(newDestination);
  await page.getByLabel('Link title').fill('New "report"');
  await page.getByLabel('Link destination').selectOption('_self');
  await page.getByRole('button', { name: 'Save link', exact: true }).click();
  await expect(link.first()).toHaveAttribute('href', newDestination);

  const contactLine = writer.locator('p').filter({ hasText: 'Contact the field team for corrections.' });
  await contactLine.click();
  await expect(edit).toHaveAttribute('aria-pressed', 'false');
  await selectRun(contactLine, 'Contact the ', 'field team', ' for corrections.');
  await edit.click();
  await page.getByLabel('Link URL').fill('field@example.org');
  await page.getByRole('button', { name: 'Apply link', exact: true }).click();
  await expect(contactLine.getByRole('link')).toHaveAttribute('href', 'mailto:field@example.org');

  const retired = writer.getByRole('link', { name: 'retired instructions', exact: true });
  await retired.click();
  await selectRun(retired, 'retired', '', ' instructions');
  await page.getByRole('button', { name: 'Remove link', exact: true }).click();
  await expect(retired).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(retired).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(retired).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('field-references-revised.epub');
  await (await download).saveAs(file);
  const input = unzipSync(source), output = unzipSync(await readFile(file));
  expect(Object.keys(output).sort()).toEqual(Object.keys(input).sort());
  for (const part of Object.keys(input)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(input[part]);
  }
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!)
    .replace(originalLink, originalLink.replace('https://example.org/old', 'https://example.org/reports?mode=full&amp;year=2025')
      .replace('rel="external">', 'rel="external" title="New &quot;report&quot;" target="_self">'))
    .replace(retiredLink, 'retired instructions')
    .replace(contact, contact.replace('field team', '<a href="mailto:field@example.org" target="_blank" rel="noopener noreferrer">field team</a>')));
  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    const weather = proof.locator('a#weather.source-reference');
    await expect(weather).toHaveAttribute('href', newDestination);
    await expect(weather.locator('em')).toHaveText('weather archive');
    await expect(proof.getByRole('link', { name: 'field team' })).toHaveAttribute('href', 'mailto:field@example.org');
    if (browserName === 'chromium') await proof.screenshot({ path: info.outputPath('field-references-xhtml.png') });
    await proof.getByRole('link', { name: 'sampling method' }).click();
    await expect(proof).toHaveURL(/method\.xhtml#procedure$/u);
  } finally {
    await proof.close();
  }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(link.first()).toHaveAttribute('href', newDestination);
  await expect(contactLine.getByRole('link')).toHaveAttribute('href', 'mailto:field@example.org');
  await expect(retired).toHaveCount(0);
});

test('trims a blank line and reopens a separator in the original EPUB layout', async ({ page }, info) => {
  const first = 'Some jokes are just jokes.';
  const second = 'History is written by the victors.';
  const blank = '<p class="trim" style="text-align:center"></p>';
  const boundary = `<p class="opening">${first}</p>\n    <p id="history">`;
  const source = makeEPUB({ extraMarkup: '<p>A preface.</p><p class="keep"></p>' + blank + boundary + second + '</p>' });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await chooseEPUB(page, 'opening.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.getByText(first, { exact: true }).locator('xpath=ancestor-or-self::p[1]/preceding-sibling::p[1]').evaluate(element => {
    element.closest<HTMLElement>('[contenteditable]')?.focus();
    const cursor = document.createRange();
    cursor.selectNodeContents(element);
    cursor.collapse(true);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(cursor);
  });
  await page.keyboard.press('Backspace');
  await writer.getByText(first, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('—');
  await page.getByRole('button', { name: 'Align center', exact: true }).click();
  await expect(writer.getByText('—', { exact: true })).toHaveCSS('text-align', 'center');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('opening-with-separator.epub');
  await (await pending).saveAs(file);
  const input = unzipSync(source), output = unzipSync(await readFile(file));
  for (const path of Object.keys(input)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(input[path]);
  }
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(input[firstChapter]!)
    .replace(blank, '')
    .replace(boundary, boundary.replace('<p id="history">', '<p style="text-align:center">—</p>\n    <p id="history">')));
  await picker.setInputFiles(file);
  await expect(writer.getByText('—', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(frame.getByText('—', { exact: true })).toHaveCSS('text-align', 'center');
});

function illustratedReport() {
  const { mimetype, ...files } = unzipSync(makeEPUB({
    contents: '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="Text/observations.xhtml#observations">Observations</a></li><li><a href="Text/observations.xhtml#conclusion">Conclusion</a></li></ol></nav>',
  }));
  const opf = 'OEBPS/book.opf';
  files[opf] = strToU8(strFromU8(files[opf]!).replace('<manifest>', '<manifest><item id="style" media-type="text/css" href="body.css"/>')
    .replace('<itemref idref="method"/>', ''));
  files['OEBPS/body.css'] = strToU8('.opening{ text-align: center; margin-left: 30pt; margin-right: 30pt }');
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace(/<\/head>[\s\S]*<\/body>/u, `
    <link rel="stylesheet" href="../body.css"/>
    <style>@import url(https://example.test/import.css); .title{text-align:center} .title span{color:red}
      p.emphasis{font-style:italic} .force{text-align:right !important} @media print{.title{text-align:left}}</style>
    </head><body>
      <p class="title"><span>Creek discharge</span></p>
      <p class="title">Field report</p><p class="title">By</p><p class="title">Field team</p>
      <p class="title"><span><img src="../Images/discharge%20chart.png" alt="Illustrated cover" width="320" height="480"/></span></p>
      <hr style="display:none;page-break-before:always;"/>
      <p class="opening emphasis">“A slow river tells a longer story.”</p>
      <h2 id="observations">Observations</h2>
      <p class="force" style="text-align:left">The marker stays on the right.</p>
      <blockquote><p>The archive report records five readings.</p></blockquote>
      <h2 id="conclusion">Conclusion</h2><p>The field copy is complete.</p>
    </body>`));
  const epub = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
  return epub;
}

for (const padded of [false, true]) test('replaces a cover-only title page with book credits in Kindle files only' +
  (padded ? ' with blank lines' : ''), async ({ page }, info) => {
  await page.goto('book-studio.html');
  const cover = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 1280;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#194a40';
    pen.fillRect(0, 0, 800, 1280);
    pen.fillStyle = 'white';
    pen.font = '80px Georgia';
    pen.fillText('Tidal atlas', 120, 320);
    return canvas.toDataURL('image/jpeg');
  });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'tidal-atlas', title: 'Tidal atlas', author: 'Mira Day',
    additionalAuthors: 'Alex Hill', language: 'en', description: '', coverImage: cover,
    sections: [
      { id: 'title', kind: 'front', title: 'Title page', titlePage: true, body: { type: 'doc', content: [
        ...(padded ? [{ type: 'paragraph' }] : []),
        { type: 'image_super', attrs: { src: cover, alt: 'Atlas front' } },
        ...(padded ? [{ type: 'paragraph', content: [{ type: 'text', text: '\u00a0' }] }] : []),
      ] } },
      { id: 'chapter', kind: 'chapter', title: 'Tides', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'High water at sunrise.' }] },
      ] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'tidal.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Export Kindle EPUB with one cover')).toBeVisible();
  const language = page.getByLabel('Language', { exact: true });
  if (!padded) {
    await language.fill('und');
    await button('Export Kindle EPUB with one cover').click();
    await expect(language).toBeFocused();
    await expect(language).toHaveAttribute('aria-invalid', 'true');
  }
  await button('EPUB preview').click();
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  const frame = page.frameLocator('iframe[title="Published EPUB preview"]');
  if (!padded) {
    await expect(button('Download Kindle ZIP')).toBeDisabled();
    await expect(button('Download this EPUB')).toBeEnabled();
  }
  await edition.selectOption('kindle');
  if (!padded) {
    await expect(button('Download Kindle ZIP')).toBeDisabled();
    await expect(button('Download this EPUB')).toBeDisabled();
    await language.fill('en');
    await expect(button('Download Kindle ZIP')).toBeEnabled();
  }
  await expect(frame.getByRole('heading', { name: 'Tidal atlas' })).toBeVisible();
  await expect(frame.getByRole('heading', { name: 'Tidal atlas' })).toHaveCSS('text-align', 'center');
  await expect(frame.getByText('Mira Day, Alex Hill')).toHaveCSS('text-align', 'center');
  await expect(frame.locator('img')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('credits.png') });
  const pending = page.waitForEvent('download');
  await button('Download Kindle files (ZIP)').click();
  const file = info.outputPath('tidal.zip');
  await (await pending).saveAs(file);
  const bundle = unzipSync(await readFile(file));
  expect(Buffer.from(bundle['cover.jpg']).toString('base64') === cover.split(',')[1]).toBe(true);
  const epub = unzipSync(bundle['manuscript.epub']);
  expect(strFromU8(epub['EPUB/chapter-1.xhtml'])).toContain('Mira Day, Alex Hill');
  expect(strFromU8(epub['EPUB/chapter-1.xhtml'])).not.toContain('<img');
  expect(strFromU8(epub['EPUB/chapter-2.xhtml'])).toContain('High water at sunrise.');
  await edition.selectOption('rebuilt');
  await expect(frame.getByRole('img', { name: 'Atlas front' })).toBeVisible();
  await page.getByLabel('Open book project file').setInputFiles(file);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Tidal atlas', exact: true })).toHaveCount(2);
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', cover);
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(manuscript).toContainText('Mira Day, Alex Hill');
  if (padded) return;
  await page.getByLabel('Book title', { exact: true }).fill('Tidal atlas revised');
  await page.getByRole('textbox', { name: 'Additional authors' }).fill('Hill, Alex');
  await expect(manuscript).toContainText('Mira Day, Alex Hill');
  await expect(button('Use title page for book details')).toHaveCount(0);
  await button('Update title page').click();
  await expect(manuscript).toContainText('Mira Day, Hill, Alex');
  await button('Undo title page update').click();
  await expect(manuscript).toContainText('Mira Day, Alex Hill');
  await button('Update title page').click();
  const layout = page.waitForEvent('download', { timeout: 6000 });
  await button('Export EPUB with original layout').click();
  const preserved = info.outputPath('revised.epub');
  await (await layout).saveAs(preserved);
  const sourceFiles = unzipSync(await readFile(preserved));
  expect(strFromU8(sourceFiles['EPUB/chapter-1.xhtml'])).toBe(strFromU8(epub['EPUB/chapter-1.xhtml'])
    .replace('Tidal atlas', 'Tidal atlas revised').replace('Mira Day, Alex Hill', 'Mira Day, Hill, Alex'));
  for (const name of Object.keys(epub)) {
    if (!name.endsWith('.opf') && name !== 'EPUB/chapter-1.xhtml') expect(sourceFiles[name]).toEqual(epub[name]);
  }
  const revised = page.waitForEvent('download');
  await button('Download Kindle files (ZIP)').click();
  const archive = unzipSync(unzipSync(await readFile(await (await revised).path()))['manuscript.epub']);
  const titlePage = strFromU8(archive['EPUB/chapter-1.xhtml']);
  expect(titlePage).toContain('Tidal atlas revised');
  expect(titlePage).toContain('Mira Day, Hill, Alex');
  expect(titlePage).toMatch(/text-align:\s*center/);
  const metadata = strFromU8(archive[Object.keys(archive).find(path => path.endsWith('.opf'))!]);
  expect(metadata.match(/<dc:creator\b/g)).toHaveLength(2);
  expect(metadata).toContain('>Hill, Alex</dc:creator>');
});

test('keeps different title artwork unless explicitly skipped in Kindle downloads', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'illustrated.epub', illustratedReport());
  const image = page.getByRole('img', { name: 'Illustrated cover' });
  const original = await image.getAttribute('src');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const replace = async (color: string) => {
    const src = await page.evaluate(color => {
      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 900;
      const context = canvas.getContext('2d')!;
      context.fillStyle = color;
      context.fillRect(0, 0, 600, 900);
      return canvas.toDataURL('image/jpeg');
    }, color);
    await page.getByLabel('Book cover', { exact: true }).setInputFiles({
      name: 'revised.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(src.split(',')[1], 'base64'),
    });
    await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', src);
    return src;
  };
  const updated = await replace('#154941');
  const skip = page.getByLabel('Skip this image in Kindle downloads');
  await expect(skip).not.toBeChecked();
  await expect(page.getByRole('img', { name: 'Current title-page illustration' })).toHaveAttribute('src', original!);
  const download = async (name: string) => {
    const pending = page.waitForEvent('download');
    await button(name).click();
    return unzipSync(await readFile(await (await pending).path()));
  };
  const bundle = 'Download Kindle files (ZIP)';
  const title = (epub: Uint8Array) => strFromU8(unzipSync(epub)['EPUB/chapter-1.xhtml']);
  expect(title((await download(bundle))['manuscript.epub'])).toContain('Illustrated cover');
  await skip.check();
  await page.locator('.kindle-artwork').screenshot({ path: info.outputPath('skip.png') });
  const files = await download(bundle);
  expect(Buffer.from(files['cover.jpg']).toString('base64') === updated.split(',')[1]).toBe(true);
  expect(title(files['manuscript.epub'])).not.toContain('<img');
  expect(title(files['manuscript.epub'])).toContain('Creek discharge');
  expect(strFromU8((await download('Export EPUB ↓'))['EPUB/chapter-1.xhtml'])).toContain('Illustrated cover');
  await expect(image).toHaveAttribute('src', original!);
  await button('EPUB preview').click();
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  await edition.selectOption('kindle-layout');
  await expect(button('Download Kindle ZIP')).toBeVisible();
  const repaired = await download('Download Kindle ZIP');
  expect(Buffer.from(repaired['cover.jpg']).toString('base64') === updated.split(',')[1]).toBe(true);
  const layout = unzipSync(repaired['manuscript.epub']);
  expect(strFromU8(layout[firstChapter])).not.toContain('Illustrated cover');
  expect(layout[imagePath]).toEqual(unzipSync(illustratedReport())[imagePath]);
  await skip.uncheck();
  await expect(button('Download Kindle ZIP')).toHaveCount(0);
  await edition.selectOption('edited');
  await expect(page.frameLocator('iframe[title="Original-layout EPUB preview"]').getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
  await button('Write').click();
  await replace('#734621');
  await expect(skip).not.toBeChecked();
});

test('updates matching title-page artwork only on request and preserves it through original-layout export', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const epub = illustratedReport();
  await chooseEPUB(page, 'illustrated.epub', epub);
  const option = page.getByLabel('Also replace matching title-page artwork');
  await expect(option).not.toBeChecked();
  await option.check();
  const image = page.getByRole('img', { name: 'Illustrated cover' });
  const before = await image.getAttribute('src');
  const src = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 640;
    return canvas.toDataURL('image/jpeg');
  });
  await page.getByLabel('Book cover', { exact: true }).setInputFiles({
    name: 'updated.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(src.split(',')[1], 'base64'),
  });
  await expect(image).toHaveAttribute('src', src);
  await expect(option).not.toBeChecked();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(image).toHaveAttribute('src', before!);
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', src);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(image).toHaveAttribute('src', src);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('updated.epub');
  await (await pending).saveAs(file);
  const archive = unzipSync(await readFile(file));
  expect(strFromU8(archive[firstChapter])).toContain('height:512px');
  expect(archive[imagePath]).toEqual(unzipSync(epub)[imagePath]);
  expect(Object.values(archive).filter(bytes => Buffer.from(bytes).toString('base64') === src.split(',')[1])).toHaveLength(1);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(image).toHaveAttribute('src', src);
  await expect(option).not.toBeChecked();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.locator('body > :first-child')).toHaveClass('title-page');
  await expect(preview.locator('img')).toHaveCount(1);
});

test('warns about a damaged shared cover only where each EPUB export includes it', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  files[imagePath] = Buffer.from('iVBORw0KGgo=', 'base64');
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'damaged.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  const review = page.getByRole('group', { name: 'Review these export changes' });
  for (const name of ['Export EPUB with original layout', 'Export Kindle EPUB with one cover']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(review.getByText(/verify the embedded cover/)).toBeVisible();
    await expect(review.getByRole('button', { name: 'Find image · Illustrated cover' })).toHaveCount(name.includes('Kindle') ? 0 : 1);
    await review.getByRole('button', { name: 'Cancel export' }).click();
  }
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  await edition.selectOption('kindle');
  await page.getByRole('button', { name: 'Download this EPUB' }).click();
  await expect(review.getByText(/verify the embedded cover/)).toBeVisible();
  await expect(review).toContainText(' - Kindle.epub');
  await edition.selectOption('rebuilt');
  await expect(review).toHaveCount(0);
  await page.getByRole('button', { name: 'Download this EPUB' }).click();
  await expect(review.getByRole('button', { name: 'Find image · Illustrated cover' })).toBeVisible();
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(review).toHaveCount(0);
});

test('resumes typing after preview and reopens an edited indented EPUB list item', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  const list = '<ul><li>\n  <span style="font-size:11pt">Field survey\n  <br/>\n  </span>\n</li></ul>';
  const source = strFromU8(files[firstChapter]!).replace('</body>',
    '<p>Long passage.</p>'.repeat(35) + list + '<p>Appendix.</p>'.repeat(20) + '</body>');
  files[firstChapter] = strToU8(source);
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'list.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const chapter = page.locator('.section-link bdi').filter({ hasText: /^Conclusion$/ });
  await chapter.click();
  const body = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const item = body.locator('li p').filter({ hasText: 'Field survey' });
  await item.click();
  await page.keyboard.press('End');
  await page.keyboard.type('Revised');
  await button('EPUB preview').click();
  await expect(page.locator('iframe[title="Original-layout EPUB preview"]')).toBeVisible();
  await button('Write').click();
  await expect(body).toBeFocused();
  await expect(item).toBeInViewport();
  await page.keyboard.type(' today');
  await expect(item).toContainText('Revised today');
  const pending = page.waitForEvent('download');
  await button('Export EPUB with original layout').click();
  const bytes = await readFile(await (await pending).path());
  const updated = strFromU8(unzipSync(bytes)[firstChapter]!);
  expect(updated.replace('Revised today', '')).toBe(source);
  await chooseEPUB(page, 'revised.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await chapter.click();
  await expect(item).toContainText('Revised today');
});

test('jumps between the writer and separate headings in a shared EPUB reading file', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'illustrated.epub', illustratedReport());
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.locator('.section-link bdi').filter({ hasText: /^Conclusion$/ }).click();
  await button('EPUB preview').click();
  await button('Preview current section').click();
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  await expect.poll(() => frame.locator('body').evaluate(body => body.ownerDocument.location.hash)).toBe('#conclusion');
  await page.getByRole('combobox', { name: 'Contents', exact: true }).selectOption({ label: 'Observations' });
  await button('Edit selected section').click();
  await expect(page.getByRole('article', { name: 'Observations' })).toBeVisible();
});

test('tracks the visible section while scrolling a shared EPUB file and can revisit a bookmark', async ({ page }, info) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!)
    .replace('<h2 id="observations">', '<h2 style="padding-bottom:1400px" id="observations">')
    .replace('<h2 id="conclusion">', '<h2 style="padding-bottom:1400px" id="conclusion">'));
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'scroll.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  await expect(page.getByRole('article', { name: 'Creek discharge' })).toBeVisible();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('EPUB preview').click();
  const menu = page.getByRole('combobox', { name: 'Contents', exact: true });
  await menu.selectOption({ label: 'Observations' });
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  const heading = frame.locator('#observations');
  const scrollToConclusion = async () => {
    await heading.hover({ position: { x: 20, y: 20 } });
    const conclusion = frame.locator('#conclusion');
    const top = () => conclusion.evaluate(node => node.getBoundingClientRect().top);
    // Firefox can cap a single wheel gesture to less than one viewport.
    // Follow the actual page position independently of the contents menu.
    for (let i = 0; i < 6; i++) {
      const before = await top();
      if (before <= 0) break;
      await page.mouse.wheel(0, 400);
      await expect.poll(top).toBeLessThan(before);
    }
    await expect.poll(top).toBeLessThanOrEqual(0);
    await expect(conclusion).toBeInViewport();
    await expect(menu.locator('option:checked')).toHaveText('Conclusion');
  };
  await expect(heading).toBeInViewport();
  await expect(page.locator('.section-link[aria-current="page"] bdi')).toHaveText('Observations');
  await scrollToConclusion();
  const highlighted = page.locator('.section-link[aria-current="page"] bdi');
  await expect(highlighted).toHaveText('Conclusion');
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  const published = page.frameLocator('iframe[title="Published EPUB preview"]');
  for (const variant of ['rebuilt', 'kindle']) {
    await edition.selectOption(variant);
    await expect(published.getByRole('heading', { name: 'Conclusion' })).toBeInViewport();
    await expect(highlighted).toHaveText('Conclusion');
    await expect(menu.locator('option:checked')).toHaveText('Conclusion');
  }
  await edition.selectOption('imported');
  await expect(frame.locator('#conclusion')).toBeInViewport();
  await expect(menu.locator('option:checked')).toHaveText('Conclusion');
  await page.screenshot({ path: info.outputPath('edition-chapter.png') });
  await menu.selectOption({ label: 'Observations' });
  await expect(heading).toBeInViewport();
  await expect(page.locator('.section-link[aria-current="page"] bdi')).toHaveText('Observations');
  await scrollToConclusion();
  await button('Edit selected section').click();
  await expect(page.getByRole('article', { name: 'Conclusion' })).toBeVisible();
});

test('edits a printed title after reopening a single-cover Kindle EPUB', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'illustrated.epub', illustratedReport());
  const download = async (action: () => Promise<unknown>) => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), action()]);
    return readFile(await file.path());
  };
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Export Kindle EPUB with one cover')).toBeVisible();
  await button('EPUB preview').click();
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('kindle-layout');
  await expect(page.getByText(/Moved the title-page illustration/)).toBeVisible();
  const kindle = await download(() => button('Download this EPUB').click());
  await button('Write').click();
  await chooseEPUB(page, 'kindle.epub', kindle);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button');
  await expect(tabs).toHaveCount(3);
  const title = page.getByRole('textbox', { name: 'Manuscript text', exact: true }).locator('h1').first();
  await expect(button('Export Kindle EPUB with one cover')).toHaveCount(0);
  await expect(title).toHaveText('Creek discharge');
  await title.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('Tide');
  await expect(title).toHaveText('Tide');
  await page.keyboard.press('Control+z');
  await expect(title).toHaveText('Creek discharge');
  await page.keyboard.press('Control+y');
  await expect(title).toHaveText('Tide');
  const project = await download(() => page.keyboard.press('Control+s'));
  await page.getByLabel('Open book project file').setInputFiles({ name: 'edited.fbook', mimeType: 'application/json', buffer: project });
  await expect(tabs).toHaveCount(4);
  await expect(title).toHaveText('Tide');
  const result = await download(() => button('Export EPUB with original layout').click());
  const files = unzipSync(result);
  expect(strFromU8(files[firstChapter])).toContain('Tide');
  expect(strFromU8(files[firstChapter])).toContain('data-fountain-illustrated-title="separate"');
  expect(files[imagePath]).toEqual(unzipSync(kindle)[imagePath]);
  await chooseEPUB(page, 'edited.epub', result);
  await expect(tabs).toHaveCount(5);
  await expect(title).toHaveText('Tide');
  await expect(button('Observations')).toBeVisible();
  await expect(button('Conclusion')).toBeVisible();
  await page.screenshot({ path: info.outputPath('sample.png') });
});

test('previews optional EPUB repairs and keeps the original available', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter])
    .replace('The field copy is complete.</p>', 'The field copy is complete.<hr/></p>'));
  const original = zipSync({ mimetype: [mimetype, { level: 0 }], ...files });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'report.epub', original);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Export Kindle EPUB with one cover')).toBeVisible();
  await button('EPUB preview').click();
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  await edition.selectOption('repaired');
  await expect(page.getByText(/Moved misplaced dividers/)).toContainText('Removed remote stylesheet imports');
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  await expect(frame.getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
  const download = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const copy = await download;
  expect(copy.suggestedFilename()).toContain('repaired layout.epub');
  const repaired = await readFile(await copy.path());
  const xhtml = strFromU8(unzipSync(repaired)[firstChapter]);
  expect(xhtml).toContain('The field copy is complete.</p><hr/>');
  expect(xhtml).not.toContain('example.test/import.css');
  await button('Download Kindle ZIP').click();
  const zip = page.waitForEvent('download');
  await button('Download with these changes').click();
  const archive = unzipSync(await readFile(await (await zip).path()));
  expect(Buffer.from(archive['manuscript.epub']).equals(repaired)).toBe(true);
  await edition.selectOption('kindle-layout');
  await expect(page.getByText(/Moved the title-page illustration/)).toBeVisible();
  await expect(frame.getByText('Creek discharge', { exact: true })).toBeVisible();
  await expect(frame.getByRole('img', { name: 'Illustrated cover' })).toHaveCount(0);
  await expect(button('View packaged cover')).toBeVisible();
  const kindle = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const oneCover = unzipSync(await readFile(await (await kindle).path()));
  expect(oneCover[imagePath]).toEqual(files[imagePath]);
  expect(strFromU8(oneCover['OEBPS/book.opf'])).toContain('properties="cover-image"');
  expect(strFromU8(oneCover[firstChapter])).not.toContain('Illustrated cover');
  await edition.selectOption('imported');
  const source = page.waitForEvent('download');
  await button('Download this EPUB').click();
  expect(await readFile(await (await source).path())).toEqual(Buffer.from(original));
});

test('packages the exact edited EPUB preview and its cover for Kindle without rebuilding', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const source = illustratedReport();
  await chooseEPUB(page, 'illustrated.epub', source);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Export Kindle EPUB with one cover')).toBeVisible();
  await page.getByLabel('Book title', { exact: true }).fill('Revised creek survey');
  await button('EPUB preview').click();
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  await expect(edition).toHaveValue('edited');
  await expect(page.frameLocator('iframe[title="Original-layout EPUB preview"]').getByText('Creek discharge', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('renamed.png') });
  await expect(button('Download this EPUB')).toBeEnabled();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  const zip = button('Download Kindle ZIP');
  await zip.click();
  await expect(review).toContainText('Choose the one-cover Kindle edition');
  await expect(review).toContainText('uses its title-page illustration');
  await review.screenshot({ path: info.outputPath('zip-review.png') });
  await expect(review).toContainText('Check the separate KDP store cover');
  await edition.selectOption('imported');
  await expect(review).toHaveCount(0);
  await expect(button('Download this EPUB')).toBeEnabled();
  await expect(zip).toHaveCount(0);
  await edition.selectOption('edited');
  const epub = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const preview = await readFile(await (await epub).path());
  expect(strFromU8(unzipSync(preview)[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace('<body>', '<body data-fountain-illustrated-title="true">'));
  await zip.click();
  const pending = page.waitForEvent('download');
  await review.getByRole('button', { name: 'Download with these changes' }).click();
  const file = info.outputPath('reviewed.zip');
  await (await pending).saveAs(file);
  const bundle = unzipSync(await readFile(file));
  expect(Buffer.from(bundle['manuscript.epub']).equals(preview)).toBe(true);
  expect(bundle['cover.png']).toEqual(unzipSync(source)[imagePath]);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Revised creek survey', exact: true })).toHaveCount(2);
  await expect(button('Export Kindle EPUB with one cover')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
});

test('previews and downloads the rebuilt and one-cover EPUB editions independently', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'illustrated.epub', illustratedReport());
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Export Kindle EPUB with one cover')).toBeVisible();
  await button('EPUB preview').click();
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  await edition.selectOption('rebuilt');
  const frame = page.frameLocator('iframe[title="Published EPUB preview"]');
  await expect(frame.getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
  await edition.selectOption('kindle');
  await expect(frame.getByText('Creek discharge', { exact: true })).toBeVisible();
  await expect(frame.locator('img')).toHaveCount(0);
  await button('View packaged cover').click();
  const cover = page.getByRole('dialog', { name: 'Packaged cover' });
  await expect(cover.getByRole('status')).toContainText(' px');
  await expect(page.locator('.kindle-cover-check')).toContainText(await cover.getByRole('status').innerText());
  await expect(page.locator('.kindle-cover-check')).toContainText('Check sharpness');
  const bytes = await cover.getByRole('img').evaluate(async (img: HTMLImageElement) =>
    Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())));
  expect(Buffer.from(bytes)).toEqual(Buffer.from(unzipSync(illustratedReport())['OEBPS/Images/discharge chart.png']));
  await page.keyboard.press('Escape');
  await expect(button('View packaged cover')).toBeFocused();
  await page.locator('.inspector summary').first().click();
  await expect(button('Replace cover')).toBeHidden();
  await button('Cover settings').click();
  await expect(button('Replace cover')).toBeFocused();
  await expect(button('Replace cover')).toBeInViewport();
  await expect(edition).toHaveValue('kindle');
  await expect(frame.getByText('Creek discharge', { exact: true })).toBeVisible();
  await page.locator('.epub-preview-controls').screenshot({ path: info.outputPath('edition.png') });
  const download = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/ - Kindle\.epub$/);
  const previewed = await readFile(await file.path());
  const files = unzipSync(previewed);
  await button('Download Kindle ZIP').click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('Check the separate KDP store cover');
  await expect(review).not.toContainText('title-page');
  const zip = page.waitForEvent('download');
  await button('Download with these changes').click();
  const bundle = unzipSync(await readFile(await (await zip).path()));
  expect(Buffer.from(bundle['manuscript.epub']).equals(previewed)).toBe(true);
  expect(Buffer.from(bundle['cover.png'])).toEqual(Buffer.from(bytes));
  expect(strFromU8(files['EPUB/chapter-1.xhtml'])).not.toContain('<img');
  expect(strFromU8(files['EPUB/package.opf'])).toContain('cover-image');
  await edition.selectOption('rebuilt');
  await expect(button('Cover settings')).toHaveCount(0);
  await expect(frame.getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
});

test('repairs invisible publication fields and preserves joiners in the downloaded EPUB', async ({ page }) => {
  await page.goto('book-studio.html');
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const publish = page.getByRole('button', { name: /^Export EPUB \u2193$/ });
  const hidden = '\u200b\u2060';
  const author = '\u0645\u06cc\u200c\u0646\u0648\u06cc\u0633\u0645';
  await field('Manuscript text').fill('A morning by the sea.');
  await field('Author').fill(hidden);
  await field('Book title').fill('Coastal notes');
  await publish.press('Enter');
  await expect(field('Author')).toBeFocused();
  await expect(field('Author')).toHaveValue(hidden);
  await expect(field('Author')).toHaveAccessibleDescription(/visible text/);
  await field('Author').fill(author);
  await page.getByText('Table of contents', { exact: true }).first().click();
  const label = field('Contents label');
  await label.fill(hidden);
  await publish.press('Enter');
  await expect(label).toBeFocused();
  await expect(label).toHaveAccessibleDescription(/visible contents label/);
  await label.fill('Morning');
  const [download] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const files = unzipSync(await readFile(await download.path()));
  expect(strFromU8(files['EPUB/package.opf'])).toContain(author);
  expect(strFromU8(files['EPUB/nav.xhtml'])).toContain('Morning');
  expect(strFromU8(files['EPUB/chapter-2.xhtml'])).toContain('A morning by the sea.');
});

test('previews a new manuscript through its exported contents and refreshes edited metadata', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Estuary');
  await page.getByLabel('Section title', { exact: true }).fill('Tides');
  await page.getByRole('textbox', { name: 'Manuscript text', exact: true }).fill('A quiet morning.');
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Published EPUB preview"]');
  const download = page.getByRole('button', { name: 'Download this EPUB', exact: true });
  const draftNote = page.getByText(/Draft preview. Add an author/);
  await expect(draftNote).toBeVisible();
  await expect(frame.getByRole('heading', { name: 'Estuary' })).toBeVisible();
  await expect(download).toBeDisabled();
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await expect(frame.getByText('Field team')).toBeVisible();
  await expect(download).toBeEnabled();
  await expect(draftNote).toHaveCount(0);
  await page.getByLabel('Author', { exact: true }).clear();
  await expect(draftNote).toBeVisible();
  await expect(download).toBeDisabled();
  await expect(frame.getByRole('heading', { name: 'Estuary' })).toBeVisible();
  await expect(frame.getByText('Field team')).toHaveCount(0);
  await page.getByLabel('Author', { exact: true }).fill('New team');
  await expect(frame.getByText('New team')).toBeVisible();
  const previous = page.getByRole('button', { name: 'Previous file', exact: true });
  const next = page.getByRole('button', { name: 'Next file', exact: true });
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(page.getByText('File 2 of 3', { exact: true })).toBeVisible();
  await previous.click();
  await expect(frame.getByText('New team')).toBeVisible();
  await page.getByRole('combobox', { name: 'Contents', exact: true }).selectOption({ label: 'Tides' });
  await expect(frame.getByText('A quiet morning.')).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Reading file', exact: true })).toHaveValue('2');
  await previous.click();
  await expect(page.getByRole('button', { name: 'Edit this section', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview current section' }).click();
  await expect(frame.getByText('A quiet morning.')).toBeVisible();
  await page.getByRole('button', { name: 'Edit this section', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toContainText('A quiet morning.');
});

test('exports one Kindle cover without editing the illustrated title page', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const source = illustratedReport();
  await chooseEPUB(page, 'illustrated.epub', source);
  const outline = page.locator('.section-link bdi');
  await expect(outline.first()).toHaveText('Creek discharge');
  const originalTitles = await outline.allTextContents();
  await page.getByLabel('EPUB page direction').selectOption('rtl');
  const image = page.getByRole('img', { name: 'Illustrated cover' });
  await expect(image).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Kindle EPUB with one cover' }).click();
  const path = info.outputPath('kindle.epub');
  await (await pending).saveAs(path);
  const files = unzipSync(await readFile(path));
  const opf = strFromU8(files['EPUB/package.opf']!);
  expect(opf).toContain('page-progression-direction="rtl"');
  const cover = /href="([^"]+)"[^>]+properties="cover-image"/u.exec(opf)?.[1];
  expect(cover).toBeTruthy();
  expect(files['EPUB/' + cover]).toEqual(unzipSync(source)['OEBPS/Images/discharge chart.png']);
  const title = strFromU8(files['EPUB/chapter-1.xhtml']!);
  expect(title).toContain('Creek discharge');
  expect(title).toContain('Field team');
  expect(title).not.toContain('<img');
  await expect(image).toBeVisible();
  await expect(page.locator('.cover-resolution')).toContainText('at least 500 px');
  await page.getByRole('button', { name: 'Download Kindle files (ZIP)' }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('separate KDP store cover');
  await review.screenshot({ path: info.outputPath('cover-review.png') });
  const zipped = page.waitForEvent('download');
  await review.getByRole('button', { name: 'Download with these changes' }).click();
  const archive = unzipSync(await readFile(await (await zipped).path()));
  expect(Object.keys(archive).sort()).toEqual(['cover.png', 'manuscript.epub']);
  expect(archive['cover.png']).toEqual(files['EPUB/' + cover]);
  const bundled = unzipSync(archive['manuscript.epub']);
  expect(bundled['EPUB/chapter-1.xhtml']).toEqual(files['EPUB/chapter-1.xhtml']);
  expect(bundled['EPUB/' + cover]).toEqual(archive['cover.png']);
  const normal = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const regular = unzipSync(await readFile(await (await normal).path()));
  expect(strFromU8(regular['EPUB/chapter-1.xhtml']!)).toContain('Illustrated cover');
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export Kindle EPUB with one cover' })).toHaveCount(0);
  expect(await outline.allTextContents()).toEqual(originalTitles);
});

test('keeps a styled illustrated title page ahead of the contents through EPUB export and reopen', async ({ page }, info) => {
  const epub = illustratedReport();
  const external: string[] = [];
  page.on('request', request => { if (request.url().startsWith('https://example.test')) external.push(request.url()); });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'illustrated-field-report.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(epub) });
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(manuscript.locator('h1')).toHaveText('Creek discharge');
  await expect(manuscript.locator('h1')).toHaveCSS('text-align', 'center');
  await expect(manuscript.getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Field team');
  const projectDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const project = info.outputPath('with-original.fbook');
  await (await projectDownload).saveAs(project);
  await picker.setInputFiles(project);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  const originalDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original EPUB', exact: true }).click();
  expect(await readFile(await (await originalDownload).path())).toEqual(Buffer.from(epub));
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const checkPreview = async () => {
    await page.getByRole('button', { name: 'Book preview', exact: true }).click();
    const cover = preview.getByRole('img', { name: 'Illustrated cover' });
    const title = preview.locator('section.title-page');
    await expect(title.locator('h1')).toHaveCSS('text-align', 'center');
    await expect(cover).toBeVisible();
    await expect(cover).toHaveJSProperty('complete', true);
    await expect(preview.locator('body > :first-child')).toHaveClass('title-page');
    await expect(preview.locator('body > nav').first()).toHaveAccessibleName('Contents');
    const quote = preview.locator('p').filter({ hasText: 'A slow river tells a longer story.' });
    await expect(quote).toHaveCSS('text-align', 'center');
    await expect(quote).toHaveCSS('margin-inline-start', '40px');
    await expect(quote.locator('em')).toBeVisible();
    await expect(preview.getByRole('heading', { name: 'Opening pages', exact: true })).toHaveCount(0);
    await expect(preview.getByText('The marker stays on the right.')).toHaveCSS('text-align', 'right');
    await expect(preview.locator('blockquote')).toContainText('The archive report records five readings.');
    await expect(preview.getByRole('img', { name: 'Illustrated cover' })).toHaveCount(1);
    const toc = preview.getByRole('navigation', { name: 'Contents', exact: true });
    const conclusion = toc.getByRole('link', { name: 'Conclusion', exact: true });
    await expect(conclusion).toHaveAttribute('href', /^#epub-bookmark-/u);
    await conclusion.click();
    await expect(preview.getByRole('heading', { name: 'Conclusion', exact: true })).toBeInViewport();
  };
  await checkPreview();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const output = info.outputPath('illustrated-field-report.epub');
  await (await pending).saveAs(output);
  const archive = unzipSync(await readFile(output));
  expect(strFromU8(archive['EPUB/package.opf']!)).toContain('properties="cover-image"');
  expect(strFromU8(archive['EPUB/chapter-1.xhtml']!)).toContain('data-fountain-book-title-page="true"');
  await picker.setInputFiles(output);
  await expect(page.getByRole('button', { name: 'Write', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(manuscript.getByRole('img', { name: 'Illustrated cover' })).toBeVisible();
  await checkPreview();
  expect(external).toEqual([]);
});

test('keeps bilingual contents links aligned with their chapters across EPUB revisions', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'tides', title: 'Tides', author: 'Field team',
    language: 'en', description: '', sections: ['Observations', 'طريقة القياس'].map((title, i) => ({
      id: 'reading-' + i, title, kind: 'chapter', ...(i ? { language: 'ar', direction: 'rtl' as const } : {}),
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: i ? 'المد' : 'High tide' }] }] },
    })),
  };
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'tides.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)) });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await button('Book preview').click();
  const toc = page.frameLocator('iframe[title="Manuscript reading preview"]').getByRole('navigation');
  const link = toc.getByRole('link', { name: book.sections[1].title });
  await expect(link).toHaveAttribute('lang', 'ar');
  await expect(link).toHaveCSS('direction', 'rtl');
  await expect(toc.getByRole('link', { name: 'Observations' })).toHaveCSS('direction', 'ltr');
  await toc.screenshot({ path: info.outputPath('bilingual-contents.png') });
  await button('Write').click();
  async function checkExport(action: string, language: string, direction: string) {
    const [file] = await Promise.all([page.waitForEvent('download'), button(action).click()]);
    const bytes = await readFile(await file.path());
    const nav = strFromU8(unzipSync(bytes)['EPUB/nav.xhtml']);
    expect(await page.evaluate(xml => {
      const doc = new DOMParser().parseFromString(xml, 'application/xhtml+xml');
      const link = doc.querySelector('nav#toc a[href="chapter-3.xhtml"]')!;
      return [link.getAttribute('lang'), link.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang'), link.getAttribute('dir')];
    }, nav)).toEqual([language, language, direction]);
    await picker.setInputFiles({ name: language + '.epub', mimeType: 'application/epub+zip', buffer: bytes });
    await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Tides', exact: true }))
      .toHaveCount(language === 'ar' ? 2 : 3);
    await expect(page.locator('.book-outline .section-link')).toHaveCount(3);
    await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: book.sections[1].title, exact: true }).click();
    await expect(page.locator('.sheet')).toHaveAttribute('lang', language);
  }
  await checkExport('Export EPUB ↓', 'ar', 'rtl');
  await button('Language and direction').click();
  await page.getByLabel('Section language code').fill('ar-EG');
  await page.getByLabel('Reading direction').selectOption('auto');
  await button('Apply to section').click();
  await checkExport('Export EPUB with original layout', 'ar-EG', 'auto');
});

test('saves a targeted spelling correction and keeps browser spellcheck preferences out of the EPUB', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const original = makeEPUB({ extraMarkup: '<p>Beyond the <strong>grean</strong> field.</p><p>The next sentence.</p>' });
  await chooseEPUB(page, 'field.epub', original);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const open = page.getByRole('button', { name: 'Language and direction', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Section language and direction' });
  const check = dialog.getByRole('checkbox', { name: 'Check spelling as I write' });
  await expect(writer).toContainText('Beyond the grean field.');
  await expect(writer).toHaveAttribute('spellcheck', 'true');
  await open.click();
  await check.uncheck();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(writer).toContainText('Beyond the grean field.');
  await expect(writer).toHaveAttribute('spellcheck', 'true');
  await open.click();
  await expect(check).toBeChecked();
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('spelling.png') });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await writer.getByText('The next sentence.', { exact: true }).first().click();
  await page.keyboard.press('End');
  const correct = () => writer.evaluate(dom => {
    const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() && walker.currentNode.textContent !== 'grean') { /* Locate the formatted word. */ }
    const target = new StaticRange({ startContainer: walker.currentNode, startOffset: 0, endContainer: walker.currentNode, endOffset: 5 });
    const event = new InputEvent('beforeinput', { bubbles: true, cancelable: true,
      inputType: 'insertReplacementText', data: 'green', targetRanges: [target] });
    if (!event.getTargetRanges().length) Object.defineProperty(event, 'getTargetRanges', { value: () => [target] });
    dom.dispatchEvent(event);
  });
  await correct();
  await expect(writer).toContainText('Beyond the green field.The next sentence.');
  await page.keyboard.press('Control+z');
  await expect(writer).toContainText('Beyond the grean field.');
  await page.keyboard.press('Control+Shift+z');
  await expect(writer).toContainText('Beyond the green field.');
  await open.click();
  await check.uncheck();
  await dialog.getByRole('button', { name: 'Apply to section' }).click();
  await expect(writer).toHaveAttribute('spellcheck', 'false');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(writer).toContainText('Beyond the green field.');
  await expect(writer).toHaveAttribute('spellcheck', 'false');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const revised = unzipSync(await readFile(await (await pending).path()));
  expect(strFromU8(revised[firstChapter])).toBe(strFromU8(unzipSync(original)[firstChapter]).replace('grean', 'green'));
  await open.click();
  await check.check();
  await dialog.getByRole('button', { name: 'Apply to section' }).click();
  await expect(writer).toHaveAttribute('spellcheck', 'true');
});

test('authors section language and direction without changing the rest of the book', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await page.getByLabel('Book title', { exact: true }).fill('Water survey');
  await page.getByLabel('Section title').fill('Observations');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.click();
  await page.keyboard.insertText('Morning readings.');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  const title = 'طريقة القياس';
  await page.getByLabel('Section title').fill(title);
  await editor.click();
  await page.keyboard.insertText('سجّلوا قياسات المياه.');
  const open = page.getByRole('button', { name: 'Language and direction', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Section language and direction' });
  const code = dialog.getByLabel('Section language code');
  const direction = dialog.getByLabel('Reading direction');
  const apply = dialog.getByRole('button', { name: 'Apply to section' });
  await open.click();
  await code.fill('ar_XX');
  await direction.selectOption('rtl');
  await apply.click();
  await expect(dialog.getByRole('alert')).toContainText('Enter a language code');
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'en');
  await code.fill('ar');
  await dialog.screenshot({ path: info.outputPath('section-settings.png') });
  await apply.click();
  await expect(editor).toHaveCSS('direction', 'rtl');
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'ar');
  await open.click();
  await expect(direction).toHaveValue('rtl');
  await direction.selectOption('ltr');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await open.click();
  await expect(direction).toHaveValue('rtl');
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  const sections = page.getByRole('navigation', { name: 'Manuscript sections' });
  await sections.getByRole('button', { name: 'Observations', exact: true }).click();
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'en');
  await expect(editor).toHaveCSS('direction', 'ltr');
  const save = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const file = info.outputPath('authored.fbook');
  await (await save).saveAs(file);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Water survey', exact: true })).toHaveCount(2);
  await sections.getByRole('button', { name: title, exact: true }).click();
  await expect(editor).toHaveCSS('direction', 'rtl');
  await expect(editor).toContainText('قياسات المياه');
  const publish = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const epub = info.outputPath('authored.epub');
  await (await publish).saveAs(epub);
  const files = unzipSync(await readFile(epub));
  expect(strFromU8(files['EPUB/chapter-2.xhtml']!)).toContain('xml:lang="en"');
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!)).toContain('xml:lang="ar" lang="ar" dir="rtl"');
  const word = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const wordFile = info.outputPath('bilingual.docx');
  await (await word).saveAs(wordFile);
  const bytes = await readFile(wordFile);
  const parts = unzipSync(bytes);
  expect(strFromU8(parts['word/styles.xml']!)).toContain('<w:lang w:val="en"');
  const runs = strFromU8(parts['word/document.xml']!).match(/<w:r>[\s\S]*?<\/w:r>/gu)!;
  expect(runs.find(run => run.includes('قياسات المياه'))).toContain('w:bidi="ar"');
  expect(runs.find(run => run.includes('Morning readings'))).not.toContain('<w:lang');
  const links = strFromU8(parts['word/document.xml']!).match(/<w:p>[\s\S]*?<\/w:p>/gu)!
    .filter(paragraph => paragraph.includes('<w:hyperlink'));
  const arabic = links.find(link => link.includes(title));
  expect(arabic).toContain('<w:bidi');
  expect(arabic).toContain('w:bidi="ar"');
  expect(links.find(link => link.includes('Observations'))).not.toContain('<w:bidi');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const entries = frame.locator('[data-fountain-page] .book-contents-entry');
  await expect(entries.filter({ hasText: title })).toHaveAttribute('lang', 'ar');
  await expect(entries.filter({ hasText: title })).toHaveCSS('direction', 'rtl');
  await expect(entries.filter({ hasText: 'Observations' })).toHaveCSS('direction', 'ltr');
  await frame.locator('[data-fountain-page="2"]').screenshot({ path: info.outputPath('bilingual-print.png') });
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  const reopened = importDOCX(bytes, bookStudioSchema).document;
  expect(reopened.content.find(node => node.textContent.includes('قياسات المياه'))?.attrs.dir).toBe('rtl');
  expect(reopened.content.find(node => node.textContent.includes('Morning readings'))?.attrs.dir).toBeUndefined();
  await open.click();
  await direction.selectOption('auto');
  await apply.click();
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('Word cannot detect section direction');
  await expect(review.getByRole('button', { name: 'View section 2 · ' + title })).toBeVisible();
  await open.click();
  await code.fill('');
  await direction.selectOption('');
  await apply.click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'en');
  await expect(editor).toHaveCSS('direction', 'ltr');
  await page.getByLabel('Open book project file').setInputFiles(wordFile);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Water survey', exact: true })).toHaveCount(3);
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Water survey');
  await sections.getByRole('button', { name: title, exact: true }).click();
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'ar');
  await expect(editor).toContainText('قياسات المياه');
  await open.click();
  await expect(code).toHaveValue('ar');
  await expect(direction).toHaveValue('rtl');
  await dialog.screenshot({ path: info.outputPath('reopened-word-language.png') });
  const paragraph = editor.locator('p').filter({ hasText: 'قياسات المياه' });
  await expect(paragraph).toHaveCSS('direction', 'rtl');
  await direction.selectOption('ltr');
  await apply.click();
  await expect(paragraph).toHaveCSS('direction', 'ltr');
  const revised = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const revisedPath = info.outputPath('revised-direction.docx');
  await (await revised).saveAs(revisedPath);
  const revisedDoc = importDOCX(await readFile(revisedPath), bookStudioSchema).document;
  expect(revisedDoc.content.find(node => node.textContent.includes('قياسات المياه'))?.attrs.dir).toBe('ltr');
  await sections.getByRole('button', { name: 'Observations', exact: true }).click();
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'en');
  await expect(editor).toContainText('Morning readings');
});

test('corrects chapter settings in the original EPUB while keeping other files intact', async ({ page }, info) => {
  const { mimetype, ...source } = unzipSync(makeEPUB());
  const phrase = 'سجّلوا عمق المياه.';
  const xhtml = strFromU8(source[secondChapter]!).replace('Record the water depth.', phrase)
    .replace('</body>', '<p dir="ltr" lang="en">Station A-17</p></body>');
  source[secondChapter] = strToU8(xhtml);
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field-notes.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...source }));
  const method = page.getByRole('navigation', { name: 'Manuscript sections' })
    .getByRole('button', { name: 'Method', exact: true });
  await method.click();
  await page.getByRole('button', { name: 'Language and direction', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Section language and direction' });
  await dialog.getByLabel('Section language code').fill('ar');
  await dialog.getByLabel('Reading direction').selectOption('rtl');
  await dialog.getByRole('button', { name: 'Apply to section' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const path = info.outputPath('corrected-original.epub');
  await (await pending).saveAs(path);
  const files = unzipSync(await readFile(path));
  expect(strFromU8(files[secondChapter]!)).toBe(xhtml.replace('lang="en" xml:lang="en"', 'lang="ar" xml:lang="ar" dir="rtl"'));
  for (const [name, bytes] of Object.entries(source)) {
    if (name !== secondChapter) expect(files[name]).toEqual(bytes);
  }
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await method.click();
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('.sheet').getByText(phrase, { exact: false })).toHaveCSS('direction', 'rtl');
  await expect(page.locator('.sheet').getByText('Station A-17')).toHaveCSS('direction', 'ltr');
});

test('retains chapter language and reading direction through editing and EPUB export', async ({ page }, info) => {
  const { mimetype, ...source } = unzipSync(makeEPUB());
  const chapterTitle = 'طريقة أخذ العينات';
  const arabic = 'سجّلوا قياسات المياه قبل مراجعة النتائج.';
  source[secondChapter] = strToU8(strFromU8(source[secondChapter]!)
    .replace('lang="en" xml:lang="en"', 'lang="ar" xml:lang="ar" dir="rtl"')
    .replace('<title>Method</title>', '<title>' + chapterTitle + '</title>')
    .replace('Sampling method', 'إجراءات القياس')
    .replace('Record the water depth.', 'سجّلوا عمق المياه.')
    .replace('Check the upstream gauge.', 'تحقّقوا من مقياس المياه أعلى المجرى.')
    .replace('The readings are ready for review.', arabic)
    .replace('</body>', '<p dir="ltr">Station ID: A-17.</p></body>'));
  const bilingual = zipSync({ mimetype: [mimetype!, { level: 0 }], ...source });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'bilingual-field-report.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(bilingual) });

  const expectLanguage = async (element: ReturnType<typeof page.locator>, lang: string, direction: string) => {
    await expect.poll(() => element.evaluate(node => node.closest('[lang]')?.getAttribute('lang'))).toBe(lang);
    await expect(element).toHaveCSS('direction', direction);
  };
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expectLanguage(manuscript.getByText('Five readings show', { exact: false }), 'en', 'ltr');
  const openArabicChapter = async () => {
    await page.getByRole('navigation', { name: 'Manuscript sections' })
      .getByRole('button', { name: chapterTitle, exact: true }).click();
    await expectLanguage(manuscript.getByText(arabic, { exact: false }), 'ar', 'rtl');
    await expect(manuscript.getByText('Station ID: A-17.')).toHaveCSS('direction', 'ltr');
  };
  await openArabicChapter();
  await manuscript.getByText('Station ID: A-17.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Recorded.');
  await expect(manuscript).toContainText('Recorded.');
  await page.getByLabel('Author', { exact: true }).fill('Field team');

  const projectDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const projectPath = info.outputPath('bilingual-field-report.fbook');
  await (await projectDownload).saveAs(projectPath);
  await picker.setInputFiles(projectPath);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await openArabicChapter();
  await expect(manuscript).toContainText('Recorded.');

  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const previewParagraph = frame.getByText(arabic, { exact: false });
  await expectLanguage(previewParagraph, 'ar', 'rtl');
  await expect(frame.getByText('Station ID: A-17.', { exact: false })).toHaveCSS('direction', 'ltr');
  await previewParagraph.scrollIntoViewIfNeeded();
  await page.locator('iframe[title="Manuscript reading preview"]').screenshot({ path: info.outputPath('arabic-chapter.png') });

  const epubDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const epubPath = info.outputPath('bilingual-field-report.epub');
  await (await epubDownload).saveAs(epubPath);
  const exported = unzipSync(await readFile(epubPath));
  const chapter = strFromU8(exported['EPUB/chapter-3.xhtml']!);
  expect(chapter).toMatch(/<html[^>]* xml:lang="ar"[^>]* lang="ar"[^>]* dir="rtl"/u);
  expect(chapter).toMatch(/<p[^>]+dir="ltr"[^>]*>Station ID: A-17\. Recorded\.<\/p>/u);
  expect(strFromU8(exported['EPUB/package.opf']!)).toContain('<dc:language>en</dc:language>');
  await picker.setInputFiles(epubPath);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(3);
  await openArabicChapter();
  await expect(manuscript).toContainText('Recorded.');
});

test('follows the selected EPUB edition direction with keyboard reading controls', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'survey.epub', makeEPUB());
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await page.getByLabel('EPUB page direction').selectOption('rtl');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('EPUB preview').click();
  const controls = page.getByRole('group', { name: 'Reading file navigation' });
  const previous = button('Previous file');
  const next = button('Next file');
  const edition = page.getByRole('combobox', { name: 'Edition', exact: true });
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  await expect(controls.getByRole('button').first()).toHaveAccessibleName('Next file');
  await expect(frame.getByText('Five readings show', { exact: false })).toBeVisible();
  await next.press('ArrowLeft');
  await expect(previous).toBeFocused();
  await expect(frame.getByText('Record the water depth.', { exact: false })).toBeVisible();
  await expect(controls.getByRole('status')).toHaveText('File 2 of 2');
  await expect(previous).toHaveCSS('outline-style', 'solid');
  await controls.screenshot({ path: info.outputPath('rtl-files.png') });
  await page.keyboard.press('ArrowRight');
  await expect(next).toBeFocused();
  await expect(previous).toBeDisabled();
  await edition.focus();
  await edition.selectOption('imported');
  await expect(controls.getByRole('button').first()).toHaveAccessibleName('Previous file');
  await expect(edition).toBeFocused();
  // The controls are usable before the new edition's first iframe has loaded.
  await next.press('ArrowRight');
  await expect(previous).toBeFocused();
  await expect(frame.getByText('Record the water depth.', { exact: false })).toBeVisible();
  await expect(previous).toBeFocused();
  await page.keyboard.press('Home');
  await expect(frame.getByText('Five readings show', { exact: false })).toBeVisible();
  await expect(next).toBeFocused();
  await page.keyboard.press('End');
  await expect(previous).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(next).toBeFocused();
  await expect(controls.getByRole('status')).toHaveText('File 1 of 2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('changes EPUB page turns without reversing chapters or changing text direction', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const original = makeEPUB();
  await chooseEPUB(page, 'survey.epub', original);
  const turns = page.getByRole('combobox', { name: 'EPUB page direction', exact: true });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await expect(turns).toHaveValue('default');
  const save = async (name: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    return readFile(await (await pending).path());
  };
  const layout = 'Export EPUB with original layout';
  const packageXML = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['OEBPS/book.opf']!);
  const expected = (direction: string) => packageXML(original).replace('<spine>', `<spine page-progression-direction="${direction}">`);
  await turns.selectOption('rtl');
  await turns.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('page-direction.png') });
  const project = await save('Save project file');
  expect(JSON.parse(project.toString('utf8')).pageProgression).toBe('rtl');
  const rtl = await save(layout);
  expect(packageXML(rtl)).toBe(expected('rtl'));
  await turns.selectOption('ltr');
  await chooseEPUB(page, 'rtl.epub', rtl);
  await expect(turns).toHaveValue('rtl');
  await turns.selectOption('ltr');
  expect(packageXML(await save(layout))).toBe(expected('ltr'));
  await turns.selectOption('default');
  expect(packageXML(await save(layout))).toBe(expected('default'));
  await turns.selectOption('rtl');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const rebuilt = unzipSync(await save('Export EPUB \u2193'));
  expect(strFromU8(rebuilt['EPUB/package.opf']!)).toContain('page-progression-direction="rtl"');
  expect(strFromU8(rebuilt['EPUB/chapter-2.xhtml']!)).toContain('Five readings show');
  expect(strFromU8(rebuilt['EPUB/chapter-2.xhtml']!)).not.toContain('dir="rtl"');
});

test('recovers original chapter links from older local drafts and project files without losing edits', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'older.epub', makeEPUB({ extraMarkup: '<p>Earlier draft.</p>' }));
  const section = page.getByLabel('Section title', { exact: true });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(section).toHaveValue('Observations');
  await section.fill('Updated results');
  await selectRun(writer.locator('p').filter({ hasText: 'Earlier draft.' }), '', 'Earlier', ' draft.');
  await page.keyboard.insertText('Corrected');
  await expect(writer).toContainText('Corrected draft.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');

  // Recreate the stored v1 shape before importedTitle was recorded.
  const legacy = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('fountain-book-studio', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    const request = store.get(localStorage.getItem('book-studio-current')!);
    const result = await new Promise<Book>((resolve, reject) => {
      request.onsuccess = () => {
        const record = request.result;
        for (const chapter of record.book.sections) delete chapter.importedTitle;
        store.put(record);
      };
      tx.oncomplete = () => resolve(request.result.book);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return result;
  });
  const verify = async () => {
    await expect(section).toHaveValue('Updated results');
    await expect(writer).toContainText('Corrected draft.');
    await page.getByText('Imported contents', { exact: true }).click();
    const entries = page.locator('.imported-contents').getByRole('button');
    await expect(entries).toHaveText(['Updated results', 'Sampling method']);
    await expect(page.locator('.book-outline [aria-current="page"]')).toBeInViewport({ ratio: 0.95 });
    await expect(entries.first()).toBeInViewport({ ratio: 0.95 });
    await expect(entries.last()).toBeInViewport({ ratio: 0.95 });
  };
  await page.reload();
  await verify();
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'older.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)),
  });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await verify();
  await page.screenshot({ path: info.outputPath('recovered.png') });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const path = info.outputPath('recovered.epub');
  await (await download).saveAs(path);
  const archive = unzipSync(await readFile(path));
  expect(strFromU8(archive[firstChapter])).toContain('<p>Corrected draft.</p>');
  expect(strFromU8(archive['OEBPS/nav.xhtml'])).toContain('>Updated results</a>');
});

test('renames styled headings sharing one EPUB file without replacing its title or custom labels', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  const source = strFromU8(files[firstChapter]!)
    .replace('>Observations</h2>', '>\n  <strong>Observations</strong>\n</h2>')
    .replace('>Conclusion</h2>', '>\n  <strong>Conclusion</strong>\n</h2>');
  const nav = strFromU8(files['OEBPS/nav.xhtml']!).replace('>Conclusion</a>', '>Closing remarks</a>');
  files[firstChapter] = strToU8(source);
  files['OEBPS/nav.xhtml'] = strToU8(nav);
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'styled.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  const outline = page.locator('.section-link bdi');
  const heading = page.getByRole('textbox', { name: 'Manuscript text', exact: true }).getByRole('heading').first();
  await outline.filter({ hasText: /^Observations$/ }).click();
  await heading.locator('strong').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' revised');
  await outline.filter({ hasText: /^Conclusion$/ }).click();
  await heading.locator('strong').dblclick();
  await page.keyboard.type('Findings');
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const menu = page.getByRole('combobox', { name: 'Contents', exact: true });
  await expect(menu.locator('option')).toHaveText(['Start of reading file', 'Observations revised', 'Closing remarks']);
  await menu.selectOption({ label: 'Closing remarks' });
  const preview = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  await expect(preview.locator('#conclusion strong')).toHaveText('Findings');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download this EPUB' }).click();
  const bytes = await readFile(await (await pending).path());
  const output = unzipSync(bytes);
  expect(strFromU8(output['OEBPS/nav.xhtml']!)).toBe(nav.replace('>Observations</a>', '>Observations revised</a>'));
  const changed = strFromU8(output[firstChapter]!);
  expect(changed.replace('<span> revised</span>', '').replace(/Findings<\/strong>\n?<\/h2>/u, 'Conclusion</strong>\n</h2>')).toBe(source);
  await chooseEPUB(page, 'updated.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await outline.filter({ hasText: /^Findings$/ }).click();
  await expect(heading.locator('strong')).toHaveText('Findings');
});

test('renames an imported chapter in both previews and reopens its original-layout navigation', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const contentsMarkup = '<nav epub:type="toc"><h1>Contents</h1><ol>' +
    '<li><a href="Text/observations.xhtml"><span class="chapter"><i>Observations</i></span></a></li>' +
    '<li><a href="Text/method.xhtml">Sampling method</a></li></ol></nav>';
  await chooseEPUB(page, 'rename.epub', makeEPUB({ contents: contentsMarkup }));
  const title = page.getByLabel('Section title', { exact: true });
  await expect(title).toHaveValue('Observations');
  await title.fill('Water & weather');
  await page.getByText('Imported contents', { exact: true }).click();
  const contents = page.locator('.imported-contents');
  await expect(contents.getByRole('button')).toHaveText(['Water & weather', 'Sampling method']);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.getByRole('navigation', { name: 'Contents' }).getByRole('link'))
    .toHaveText(['Water & weather', 'Sampling method']);
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const menu = page.getByRole('combobox', { name: 'Contents', exact: true });
  await expect(menu.locator('option')).toHaveText(['Start of reading file', 'Water & weather', 'Sampling method']);
  await menu.selectOption({ label: 'Sampling method' });
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  await expect(frame.getByRole('heading', { name: 'Sampling method' })).toBeVisible();
  await menu.selectOption({ label: 'Water & weather' });
  await expect(frame.getByRole('heading', { name: 'Creek discharge observations' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('renamed.png') });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download this EPUB' }).click();
  const file = info.outputPath('renamed.epub');
  await (await download).saveAs(file);
  const nav = strFromU8(unzipSync(await readFile(file))['OEBPS/nav.xhtml']);
  expect(nav).toContain(contentsMarkup.replace('Observations', 'Water &amp; weather'));
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('imported');
  await expect(menu.locator('option')).toHaveText(['Start of reading file', 'Observations', 'Sampling method']);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(title).toHaveValue('Water & weather');
  await page.getByText('Imported contents', { exact: true }).click();
  await contents.getByRole('button', { name: 'Sampling method' }).click();
  await expect(title).toHaveValue('Method');
  await contents.getByRole('button', { name: 'Water & weather' }).click();
  await expect(title).toHaveValue('Water & weather');
});

test('keeps legacy EPUB contents links after editing and reordering chapters', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'legacy-field-report.epub', makeLegacyEPUB());
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await page.getByText('Imported contents', { exact: true }).click();
  await page.getByRole('button', { name: 'Readings & trend', exact: true }).click();
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(manuscript).toBeFocused();
  await page.keyboard.insertText('Updated ');
  await expect(manuscript.getByRole('heading', { name: 'Updated Readings and trend', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Field procedure', exact: true }).click();
  await expect(manuscript.getByRole('heading', { name: 'Sampling method', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Move up', exact: true }).click();

  const checkPreview = async () => {
    await page.getByRole('button', { name: 'Book preview', exact: true }).click();
    const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
    const contents = preview.getByRole('navigation', { name: 'Contents' });
    await expect(contents.getByRole('link')).toHaveText(['Field procedure', 'Field observations', 'Readings & trend']);
    await expect(contents.locator('ol ol a')).toHaveText('Readings & trend');
    await contents.getByRole('link', { name: 'Readings & trend', exact: true }).click();
    await expect(preview.getByRole('heading', { name: 'Updated Readings and trend', exact: true })).toBeInViewport();
  };
  await checkPreview();
  const retained = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const retainedPath = info.outputPath('reordered-legacy.epub');
  await (await retained).saveAs(retainedPath);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const path = info.outputPath('revised-legacy-book.epub');
  await (await download).saveAs(path);
  const bytes = await readFile(path);
  const archive = unzipSync(bytes);
  const nav = strFromU8(archive['EPUB/nav.xhtml']!);
  expect(nav).toMatch(/href="chapter-2\.xhtml#[^"]+">Field procedure/);
  expect(nav).toMatch(/href="chapter-3\.xhtml#[^"]+">Readings &amp; trend/);
  await chooseEPUB(page, 'revised-legacy-book.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await checkPreview();
  await page.locator('iframe[title="Manuscript reading preview"]').screenshot({ path: info.outputPath('legacy-contents-reopened.png') });
  await chooseEPUB(page, 'reordered-legacy.epub', await readFile(retainedPath));
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(3);
  await checkPreview();
  await page.locator('iframe[title="Manuscript reading preview"]').screenshot({ path: info.outputPath('legacy-original-reopened.png') });
});

test('inserts a new section into its reading position within an imported EPUB contents group', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'nested-contents.epub', makeEPUB({
    layout: '<dc:creator>Field team</dc:creator>',
    contents: `<nav epub:type="toc"><h1>Contents</h1><ol>
      <li><a href="Text/observations.xhtml">Field observations</a><ol><li><span>Field work</span><ol>
        <li><a href="Text/method.xhtml#procedure">Field procedure</a></li>
      </ol></li></ol></li></ol></nav>`,
  }));
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await expect(outline.getByRole('button', { name: 'Method', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await page.getByRole('textbox', { name: 'Section title', exact: true }).fill('Interlude');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.pressSequentially('A note between the two chapters.');
  await page.getByRole('button', { name: 'Move up', exact: true }).click();

  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const previewContents = preview.getByRole('navigation', { name: 'Contents' });
  const check = async () => {
    await page.getByRole('button', { name: 'Book preview', exact: true }).click();
    await expect(previewContents.getByRole('link')).toHaveText(['Field observations', 'Interlude', 'Field procedure']);
    await expect(previewContents.locator(':scope > ol')).toHaveCSS('list-style-type', 'none');
    await expect(previewContents.locator(':scope > ol > li > ol > li:first-child > a')).toHaveText('Interlude');
    await expect(previewContents.locator('li > span')).toHaveText('Field work');
    await previewContents.getByRole('link', { name: 'Interlude', exact: true }).click();
    await expect(preview.getByText('A note between the two chapters.', { exact: true })).toBeInViewport();
  };
  await check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const path = info.outputPath('inserted-contents.epub');
  await (await download).saveAs(path);
  const bytes = await readFile(path), archive = unzipSync(bytes);
  const nav = strFromU8(archive['EPUB/nav.xhtml']!);
  expect(nav).toMatch(/>Field observations<\/a><ol><li><a href="chapter-3\.xhtml">Interlude<\/a><\/li><li><span>Field work<\/span><ol><li><a href="chapter-4\.xhtml#epub-bookmark-\d+">Field procedure<\/a>/);
  expect(strFromU8(archive['EPUB/book.css']!)).toContain('nav[data-fountain-book-contents="authored"] ol { list-style-type: none; }');
  await chooseEPUB(page, 'inserted-contents.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await check();
});

for (const direction of ['ltr', 'rtl'] as const) test(`keeps figure placement and independent caption alignment through preview, print and EPUB (${direction})`, async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const alignments = ['left', 'center', 'right'];
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'aligned-art', title: 'Water levels', author: 'Field team',
    language: 'en', description: '',
    sections: [{ id: 'readings', kind: 'chapter', title: 'Readings', direction, body: { type: 'doc',
      content: alignments.map((align, index) => ({ type: 'image_super', attrs: {
        src, width: '40%', align, alt: 'Station ' + (index + 1), caption: 'Station ' + (index + 1), captionAlign: 'right',
      } })),
    } }],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'figures.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  async function checkPlacement(images: Locator, surface: string) {
    await expect(images).toHaveCount(3);
    const positions = await images.evaluateAll(elements => elements.map(element => {
      const image = element.getBoundingClientRect();
      const column = element.closest('figure')!.parentElement!.getBoundingClientRect();
      return Math.round(100 * (image.left - column.left) / (column.width - image.width));
    }));
    expect(positions, surface).toEqual([0, 50, 100]);
  }
  await checkPlacement(page.locator('.sheet figure img'), 'writer');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await checkPlacement(preview.locator('figure img'), 'reader');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const print = page.frameLocator('iframe[title="Manuscript page layout"]');
  await checkPlacement(print.locator('[data-fountain-page] figure img'), 'page layout');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const output = info.outputPath('figures-' + direction + '.epub');
  await (await pending).saveAs(output);
  const bytes = await readFile(output);
  const reopened = importEPUB(bytes, bookStudioSchema);
  const figures: unknown[] = [];
  reopened.document.descendants(node => {
    if (node.type.name === 'image_super') figures.push([node.attrs.align, node.attrs.width, node.attrs.captionAlign]);
  });
  expect(figures).toEqual(alignments.map(align => [align, '40%', 'right']));
  const files = unzipSync(bytes);
  const reader = await page.context().newPage();
  await reader.setViewportSize({ width: 640, height: 820 });
  await reader.route('https://reader.invalid/**', route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    const contentType = path.endsWith('.css') ? 'text/css' : path.endsWith('.png') ? 'image/png' : 'application/xhtml+xml';
    return route.fulfill({ body: Buffer.from(files[path]!), contentType });
  });
  await reader.goto('https://reader.invalid/EPUB/chapter-2.xhtml');
  await checkPlacement(reader.locator('figure img'), 'EPUB reading file');
  await expect(reader.locator('figcaption').first()).toHaveCSS('text-align', 'right');
  await reader.screenshot({ path: info.outputPath('aligned-epub.png') });
  await reader.close();
});

for (const format of ['Word', 'EPUB']) test(`repairs omitted ${format} images individually even when inline and block images share a source`, async ({ page }, info) => {
  const src = './print-fixtures/field-illustration.png';
  const image = Buffer.from(unzipSync(makeEPUB())[imagePath]!);
  await page.route('**/print-fixtures/field-illustration.png', route => route.abort());
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'repair-illustrations', title: 'Water levels', author: 'Field team',
    language: 'en', description: '',
    sections: [{ id: 'readings', kind: 'chapter', title: 'Readings', body: { type: 'doc', content: [
      { type: 'image_super', attrs: { src, alt: 'Water level chart' } },
      { type: 'paragraph', content: [
        { type: 'text', text: 'See inline data ' }, { type: 'inline_image', attrs: { src, alt: 'Day chart', width: 'auto', height: '1em' } },
      ] },
    ] } }],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'illustrations.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const publish = page.getByRole('button', { name: format === 'Word' ? 'Export Word document' : 'Export EPUB ↓', exact: true });
  const review = page.getByRole('group', { name: 'Review these export changes' });
  const labels = ['Water level chart', 'Day chart'];
  for (const [i, label] of labels.entries()) {
    await publish.click();
    await expect(review.getByRole('button', { name: /^Find image/ })).toHaveText(labels.slice(i).map(alt => 'Find image · ' + alt));
    await review.getByRole('button', { name: 'Find image · ' + label }).click();
    if (i === 0) await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
    await expect(page.getByLabel('Alternative text', { exact: true })).toHaveValue(label);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Replace file', exact: true }).click();
    await (await chooser).setFiles({ name: 'levels.png', mimeType: 'image/png', buffer: image });
    await expect(review).toHaveCount(0);
    await expect(page.locator('.sheet img[alt="' + label + '"]')).toHaveJSProperty('naturalWidth', 320);
    await expect(page.locator('.sheet img[alt="' + label + '"]')).toHaveAttribute('src', 'data:image/png;base64,' + image.toString('base64'));
    await expect(page.getByLabel('Replacement URL (optional)')).toHaveValue('');
  }
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(page.locator('.sheet img[data-fountain-inline-image]')).toHaveAttribute('style', /height:\s*1em/);
  await page.locator('.sheet').screenshot({ path: info.outputPath('recovered-images.png') });
  const pending = page.waitForEvent('download');
  await publish.click();
  const file = info.outputPath(format === 'Word' ? 'recovered.docx' : 'recovered.epub');
  await (await pending).saveAs(file);
  const bytes = await readFile(file);
  const files = unzipSync(bytes);
  if (format === 'Word') {
    const xml = strFromU8(files['word/document.xml']!);
    expect(xml.match(/<w:drawing>/g)).toHaveLength(2);
    // The inline drawing is 1em tall in a 13pt Studio paragraph. Word
    // stores font sizes in half points and extents in 12,700 EMUs per pt.
    const paragraph = xml.match(/<w:p(?: |>)[\s\S]*?<\/w:p>/gu)!.find(p => p.includes('See inline data'))!;
    const points = Number(paragraph.match(/<w:sz w:val="(\d+)"/)?.[1]) / 2;
    expect(points).toBe(13);
    const height = points * 12700;
    expect(paragraph).toContain('<wp:extent cx="' + Math.round(height * 320 / 120) + '" cy="' + height + '"');
    expect(files['word/media/image1.png']).toEqual(Uint8Array.from(image));
    const { document } = importDOCX(bytes, bookStudioSchema);
    const photos: string[] = [];
    document.descendants(node => {
      if (['image_super', 'inline_image'].includes(node.type.name)) photos.push(String(node.attrs.alt));
    });
    expect(photos).toEqual(labels);
    return;
  }
  const body = strFromU8(files['EPUB/chapter-2.xhtml']!);
  for (const label of labels) expect(body).toContain('alt="' + label + '"');
  expect(body).not.toContain(src);
  expect(files['EPUB/images/image-1.png']).toEqual(Uint8Array.from(image));
});

test('corrects missing publication details and an untitled chapter from preview before downloading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const author = page.getByLabel('Author', { exact: true });
  const language = page.getByLabel('Language', { exact: true });
  const section = page.getByLabel('Section title', { exact: true });
  const publish = page.getByRole('button', { name: 'Export EPUB ↓', exact: true });
  await title.fill('');
  await language.fill('en_US');
  await page.getByText('Book details', { exact: true }).click();
  await section.fill(' ');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await section.fill('Afterword');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  for (const [field, message, value] of [
    [title, /book title/, 'Coastal notes'], [author, /author/, 'Field team'],
    [language, /valid publication language/, 'en'], [section, /table of contents/, 'First observations'],
  ] as const) {
    await publish.press('Enter');
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
    await expect(field).toHaveAccessibleDescription(message);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.fill(value);
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
  }
  const download = page.waitForEvent('download');
  await publish.press('Enter');
  const files = unzipSync(await readFile(await (await download).path()));
  expect(strFromU8(files['EPUB/nav.xhtml']!)).toMatch(/First observations[\s\S]*Afterword/u);
});

test('corrects an imported heading used as a section title before Word export', async ({ page }) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'field-book', title: 'Field book', author: 'Field team',
    language: 'en', description: '', sections: [
      { id: 'one', kind: 'chapter', title: 'Start', body: { type: 'doc', content: [{ type: 'paragraph' }] } },
      { id: 'two', kind: 'chapter', title: '', titleFromHeading: true, body: { type: 'doc', content: [
        { type: 'heading', attrs: { level: 2 } }, { type: 'paragraph', content: [{ type: 'text', text: 'Keep this paragraph.' }] },
      ] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'field.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const publish = page.getByRole('button', { name: 'Export Word document' });
  await publish.press('Enter');
  const editor = page.getByRole('textbox', { name: 'Manuscript text' });
  await expect(editor).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('table of contents');
  await page.keyboard.insertText('Tidal zone');
  await expect(editor.getByRole('heading')).toHaveText('Tidal zone');
  await expect(page.getByRole('alert')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await publish.press('Enter');
  const reopened = importDOCX(await readFile(await (await download).path()), bookStudioSchema);
  expect(reopened.document.textContent).toContain('Tidal zoneKeep this paragraph.');
});

test('opens book search from a writing selection and resumes at the matched chapter', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'keyboard.epub', makeEPUB({ extraMethodMarkup: '<p>Show rising discharge again.</p>' }));
  const title = page.getByLabel('Section title', { exact: true });
  const body = page.getByRole('textbox', { name: 'Manuscript text' });
  const input = page.getByLabel('Search manuscript', { exact: true });
  await expect(title).toHaveValue('Observations');
  await title.selectText();
  await title.press('Control+f');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Observations');
  await page.keyboard.type('show rising discharge');
  await input.press('Enter');
  await expect(body).toBeFocused();
  await page.keyboard.press('Control+f');
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(title).toHaveValue('Method');
  await page.keyboard.press('Meta+f');
  await expect(input).toHaveValue('Show rising discharge');
  await expect(input).toBeFocused();
  await page.screenshot({ path: info.outputPath('find.png') });
  await input.press('Escape');
  await expect(body).toBeFocused();
  await page.keyboard.insertText('Measure');
  await expect(body).toContainText('Measure again.');
});

test('restores formatted mixed-direction text after a Word download', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'labels.epub', makeEPUB({
    extraMarkup: '<p>First <bdi dir="rtl">שלום <strong>Badge</strong> עולם</bdi> last.</p>',
  }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const badge = writer.locator('bdi[dir="rtl"] strong');
  await expect(badge).toHaveText('Badge');
  await page.getByLabel('Author', { exact: true }).fill('Mina Chen');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('Word may position punctuation differently');
  const download = page.waitForEvent('download');
  await review.getByRole('button', { name: 'Download with these changes' }).click();
  const word = info.outputPath('mixed.docx');
  await (await download).saveAs(word);
  await page.getByLabel('Open book project file').setInputFiles(word);
  await expectReopenedEdition(page, 'Creek discharge field report', 'mixed.docx');
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Mina Chen');
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Observations', exact: true }).click();
  await expect(writer.getByRole('heading', { name: 'Creek discharge observations', exact: true })).toBeVisible();
  await expect(writer.locator('bdi[dir="rtl"]')).toHaveText('שלום Badge עולם');
  await expect(badge).toHaveText('Badge');
  await writer.screenshot({ path: info.outputPath('mixed-word.png') });
});

test('edits one repeated label inside an RTL phrase and reopens the original EPUB layout', async ({ page, context }, info) => {
  const passage = '<p id="labels">First <strong>Badge</strong> <bdi dir="rtl">שלום <strong>Badge</strong> עולם</bdi> last <strong>Badge</strong>.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'labels.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer.locator('bdi strong')).toHaveText('Badge');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const input = page.getByLabel('Search manuscript', { exact: true });
  await input.fill('Badge');
  await input.press('Enter');
  await page.keyboard.press('F3');
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('bdi')?.dir)).toBe('rtl');
  await page.keyboard.insertText('Label');
  await expect(writer.locator('bdi strong')).toHaveText('Label');
  const download = page.waitForEvent('download', { timeout: 6000 });
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const path = info.outputPath('edited-labels.epub');
  await (await download).saveAs(path);
  const archive = unzipSync(await readFile(path));
  expect(strFromU8(archive[firstChapter]!)).toBe(strFromU8(unzipSync(source)[firstChapter]!)
    .replace('שלום <strong>Badge', 'שלום <strong>Label'));
  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, archive);
    await expect(proof.locator('#labels bdi')).toHaveCSS('direction', 'rtl');
    await expect(proof.locator('#labels strong')).toHaveText(['Badge', 'Label', 'Badge']);
    await proof.locator('#labels').screenshot({ path: info.outputPath('edited-labels.png') });
  } finally { await proof.close(); }
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await expect(writer.locator('bdi[dir="rtl"] strong')).toHaveText('Label');
});

test('finds and corrects words across EPUB bookmarks and direction spans without removing the targets', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'dawn.epub', makeEPUB({
    extraMarkup: '<p>Before Sun<a id="dawn"></a>ri<bdi dir="ltr">se near</bdi> us.</p>',
  }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const paragraph = writer.locator('p').filter({ hasText: 'Before Sun' });
  await expect(paragraph).toHaveText('Before Sunrise near us.');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const input = search.getByRole('textbox', { name: 'Search manuscript' });
  await search.getByLabel('Whole words').check();
  await input.fill('Sun');
  await expect(search.getByRole('status')).toHaveText('No matches');
  await input.fill('Sunrise');
  await input.press('Enter');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Sunrise');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  await dialog.getByLabel('Replace with').fill('Daybreak');
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  await expect(dialog.getByRole('group', { name: 'Original text in Observations' }).locator('p')).toHaveText('Before Sunrise near us.');
  await expect(dialog.getByRole('group', { name: 'Proposed text in Observations' }).locator('p')).toHaveText('Before Daybreak near us.');
  await dialog.screenshot({ path: info.outputPath('review.png') });
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  const changed = writer.locator('p').filter({ hasText: 'Before Daybreak' });
  await expect(changed).toHaveText('Before Daybreak near us.');
  await expect(changed.locator('a[id]')).toHaveCount(1);
  await expect(changed.locator('bdi')).toHaveText(' near');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const saved: Book = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  const body = bookStudioSchema.nodeFromJSON(saved.sections[0].body);
  const corrected = body.content.find(node => node.textContent === 'Before Daybreak near us.');
  expect(corrected?.content.find(node => node.type.name === 'html_anchor')?.attrs.id).toBe('dawn');
  expect(corrected?.content.find(node => node.type.name === 'inline_direction')?.attrs.dir).toBe('ltr');
  const edition = page.waitForEvent('download', { timeout: 6000 });
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const path = info.outputPath('corrected.epub');
  await (await edition).saveAs(path);
  const chapter = strFromU8(unzipSync(await readFile(path))[firstChapter]!);
  expect(chapter).toContain('<p>Before Daybreak<a id="dawn"></a><bdi dir="ltr"> near</bdi> us.</p>');
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(paragraph).toHaveText('Before Sunrise near us.');
  await expect(paragraph.locator('a[id]')).toHaveCount(1);
  await expect(paragraph.locator('bdi')).toHaveText('se near');
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(changed).toHaveText('Before Daybreak near us.');
  await expect(changed.locator('a[id="dawn"]')).toHaveCount(1);
  await expect(changed.locator('bdi[dir="ltr"]')).toHaveText(' near');
});

test('reviews mixed-direction matches in reading order with surrounding prose', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'labels.epub', makeEPUB({
    extraMarkup: '<p>First badge <bdi dir="rtl">שלום <strong>Ba</strong>dge עולם</bdi> last BADGE.</p>',
    extraMethodMarkup: '<p>Another badge here.</p>',
  }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer.locator('bdi')).toHaveText('שלום Badge עולם');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const input = search.getByRole('textbox', { name: 'Search manuscript' });
  await input.fill('badge');
  await expect(search.getByRole('status')).toHaveText('4 matches');
  await input.press('Enter');
  for (const [index, spelling] of ['badge', 'Badge', 'BADGE', 'badge'].entries()) {
    if (index) await page.keyboard.press('F3');
    await expect(search.getByRole('status')).toHaveText((index + 1) + ' of 4');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(spelling);
  }
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  await dialog.getByLabel('Replace with').fill('label');
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  const group = dialog.getByRole('group', { name: 'Original text in Observations' });
  await expect(group.locator('p')).toHaveText('First badge שלום Badge עולם last BADGE.');
  await expect(group.locator('bdi[dir="rtl"]')).toHaveText('שלום Badge עולם');
  await group.getByRole('button', { name: 'Next original passage' }).click();
  await expect(group.locator('p')).toHaveText('First badge שלום Badge עולם last BADGE.');
  await expect(group.locator('bdi[dir="rtl"] mark')).toHaveText('Badge');
  const proposed = dialog.getByRole('group', { name: 'Proposed text in Observations' });
  await expect(proposed.locator('bdi[dir="rtl"] ins')).toHaveText('label');
  await expect(proposed.locator('p')).toHaveText('First label שלום label עולם last label.');
  await group.getByLabel('Include match').uncheck();
  await page.screenshot({ path: info.outputPath('mixed-review.png') });
  await dialog.getByRole('button', { name: 'Replace selected' }).click();
  await expect(writer).toContainText('Another label here.');
  await input.press('Enter');
  await expect(writer).toContainText('First label שלום Badge עולם last label.');
  await expect(writer.locator('bdi[dir="rtl"] strong')).toHaveText('Ba');
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(writer).toContainText('First badge שלום Badge עולם last BADGE.');
});

test('browses book matches by chapter and selects the exact passage for correction', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const logs = Array.from({ length: 11 }, (_, i) => '<p>Station ' + (i + 1) + ' saw a heron.</p>').join('');
  await chooseEPUB(page, 'wetlands.epub', makeEPUB({
    extraMarkup: logs, extraMethodMarkup: '<p>A <strong>Her</strong>on crossed the channel.</p><p>The heron landed.</p>',
  }));
  await expect(page.getByRole('article', { name: 'Observations' })).toBeVisible();
  await page.getByRole('button', { name: 'Find in book', exact: true }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const input = search.getByRole('textbox');
  const browse = search.getByRole('button', { name: 'Browse matches' });
  await input.fill('heron');
  await expect(search.getByRole('status')).toHaveText('13 matches');
  await browse.click();
  const dialog = page.getByRole('dialog', { name: 'Browse matches' });
  const list = dialog.getByRole('list', { name: 'Matching passages' });
  const section = dialog.getByRole('combobox');
  await expect(list.getByRole('button')).toHaveCount(10);
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(list).toContainText('Station 11');
  await expect(list.getByRole('button')).toBeFocused();
  await section.selectOption({ label: '2. Method (2)' });
  await expect(list.locator('mark')).toHaveText(['Heron', 'heron']);
  await dialog.screenshot({ path: info.outputPath('chapter-matches.png') });
  await list.getByRole('button', { name: /crossed the channel/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(search.getByRole('status')).toHaveText('12 of 13');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Heron');
  await page.keyboard.insertText('crane');
  await page.keyboard.press('F3');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('heron');
  await expect(search.getByRole('status')).toHaveText('12 of 12');
  await page.setViewportSize({ width: 375, height: 690 });
  await browse.click();
  await expect(list.locator('[aria-current]')).toContainText('landed');
  await dialog.getByRole('button', { name: 'Previous' }).click();
  await expect(list).toContainText('Station 11');
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath('narrow-matches.png') });
  await page.keyboard.press('Escape');
  await expect(browse).toBeFocused();
  await input.fill('observations');
  await browse.click();
  await list.getByRole('button', { name: /Section title/ }).click();
  await expect(page.getByLabel('Section title', { exact: true })).toBeFocused();
});

test('finds manuscript text across chapters, titles and formatting without creating undo steps', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'find.epub', makeEPUB({ extraMethodMarkup: '<p>Show rising discharge again.</p>' }));
  await expect(page.getByRole('article', { name: 'Observations' })).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Find in book', exact: true });
  await toggle.click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const input = search.getByRole('textbox');
  const next = search.getByRole('button', { name: 'Next book match' });
  const previous = search.getByRole('button', { name: 'Previous book match' });
  const status = search.getByRole('status');
  const title = page.getByLabel('Section title', { exact: true });
  const selected = () => page.evaluate(() => getSelection()?.toString());
  const visible = () => search.evaluate(bar => {
    const selection = getSelection();
    if (!selection?.rangeCount) return false;
    const box = selection.getRangeAt(0).getBoundingClientRect();
    return box.top > bar.getBoundingClientRect().bottom && box.bottom <= innerHeight;
  });
  await expect(input).toBeFocused();
  await input.fill('no such phrase [.*]');
  await expect(status).toHaveText('No matches');
  await expect(next).toBeDisabled();
  await input.fill('show rising discharge');
  await expect(status).toHaveText('2 matches');
  await input.press('Enter');
  await expect.poll(selected).toBe('show rising discharge');
  await expect(status).toHaveText('1 of 2');
  await next.click();
  await expect(title).toHaveValue('Method');
  await expect.poll(selected).toBe('Show rising discharge');
  await expect.poll(visible).toBe(true);
  await page.screenshot({ path: info.outputPath('search.png') });
  await page.keyboard.insertText('Repeat the observation');
  await expect(status).toHaveText('1 match');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.sheet')).toContainText('Show rising discharge again.');
  await expect(status).toHaveText('2 of 2');
  await page.keyboard.press('Shift+F3');
  await expect(title).toHaveValue('Observations');
  await expect.poll(selected).toBe('show rising discharge');
  await previous.click();
  await expect.poll(selected).toBe('Show rising discharge');
  await page.keyboard.press('F3');
  await expect.poll(selected).toBe('show rising discharge');
  await input.fill('observations');
  await input.press('Enter');
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Observations');
  await expect.poll(() => title.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe('Observations');
  await page.setViewportSize({ width: 375, height: 720 });
  await input.fill('show rising discharge');
  await input.press('Shift+Enter');
  await expect.poll(selected).toBe('Show rising discharge');
  await expect(next).toBeInViewport();
  await expect.poll(() => search.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect.poll(visible).toBe(true);
  await page.screenshot({ path: info.outputPath('narrow.png') });
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

test('exports a book-wide name correction across formatted runs and reopens both EPUB chapters', async ({ page }, info) => {
  const first = '<p><strong>Ro</strong>se sailed &#38; <em>Rose</em> returned.</p>';
  const second = '<p>Meet <span class="guest">Rose</span> at noon. <span class="host">Rose</span> stays.</p>';
  const source = makeEPUB({ extraMarkup: first, extraMethodMarkup: second });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'proof.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText('Rose sailed & Rose returned.');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  await search.getByRole('textbox').fill('Rose');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  await dialog.getByLabel('Replace with').fill('Violet Lake');
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  await expect(dialog).toContainText('Replace 4 matches across 2 sections');
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  await expect(writer).toContainText('Violet Lake sailed & Violet Lake returned.');
  await search.getByRole('button', { name: 'Close book search' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('corrected.epub');
  await (await download).saveAs(file);
  const before = unzipSync(source), after = unzipSync(await readFile(file));
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(before[firstChapter])
    .replace(first, '<p><strong>Violet Lake</strong> sailed &#38; <em>Violet Lake</em> returned.</p>'));
  expect(strFromU8(after[secondChapter])).toBe(strFromU8(before[secondChapter]).replace(second, second.replaceAll('Rose', 'Violet Lake')));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  const passage = writer.locator('p').filter({ hasText: 'Violet Lake sailed & Violet Lake returned.' });
  await expect(passage.locator('strong')).toHaveText('Violet Lake');
  await expect(passage.locator('em')).toHaveText('Violet Lake');
  await passage.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('reopened-correction.png') });
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Method', exact: true }).click();
  await expect(writer).toContainText('Meet Violet Lake at noon. Violet Lake stays.');
});

test('requires deliberate keyboard confirmation for book-wide replacements and deletions', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.click();
  await page.keyboard.insertText('Rose and Rose');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const query = page.getByLabel('Search manuscript');
  await query.fill('Rose');
  const trigger = page.getByRole('button', { name: 'Replace in book…' });
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  const input = dialog.getByLabel('Replace with');
  await trigger.click();
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  for (const replacement of ['', 'Violet']) {
    await trigger.click();
    await input.fill(replacement);
    await page.keyboard.press('Enter');
    const summary = dialog.getByText(/^(Delete|Replace) 2 matches across 1 section/);
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    await input.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(writer).toHaveText('Rose and Rose');
    if (!replacement) {
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(trigger).toBeFocused();
      continue;
    }
    await dialog.screenshot({ path: info.outputPath('replacement-review.png') });
    const confirm = dialog.getByRole('button', { name: 'Replace all' });
    await confirm.focus();
    await page.keyboard.press('Enter');
    await expect(query).toBeFocused();
    await expect(writer).toHaveText('Violet and Violet');
    await page.getByRole('button', { name: 'Undo replacements' }).press('Enter');
    await expect(query).toBeFocused();
    await expect(writer).toHaveText('Rose and Rose');
  }
});

test('reviews replacements across sections, restores both chapters and reopens saved changes', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'names.epub', makeEPUB({
    extraMarkup: '<p>Rosemary gave a rose to <strong>Ro</strong>se.</p>',
    extraMethodMarkup: '<p>Rose arrived early. Rose stayed late.</p>',
  }));
  const title = page.getByLabel('Section title', { exact: true });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await expect(title).toHaveValue('Observations');
  await title.fill('Rose and Rosemary');
  await outline.getByRole('button', { name: 'Method', exact: true }).click();
  await expect(writer).toContainText('Rose arrived early.');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  await search.getByRole('textbox').fill('Rose');
  await search.getByLabel('Whole words').check();
  await search.getByLabel('Match case').check();
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  const review = async () => {
    await search.getByRole('button', { name: 'Replace in book…' }).click();
    await dialog.getByLabel('Replace with').fill('Lily');
    await dialog.getByRole('button', { name: 'Review changes' }).click();
    await expect(dialog).toContainText('Replace 4 matches across 2 sections');
    await expect(dialog).toContainText('Lily and Rosemary');
  };
  await review();
  const first = dialog.getByRole('group', { name: 'Original text in Rose and Rosemary' });
  await expect(first.locator('p')).toHaveText('Rosemary gave a rose to Rose.');
  await expect(first.locator('mark')).toHaveText('Rose');
  const second = dialog.getByRole('group', { name: 'Original text in Method' });
  await expect(second.locator('mark')).toHaveJSProperty('previousSibling', null);
  await second.getByRole('button', { name: 'Next original passage' }).click();
  await expect(second).toContainText('Original text 2 of 2');
  expect(await second.locator('mark').evaluate(mark => mark.previousSibling?.textContent)).toBe('Rose arrived early. ');
  const method = dialog.getByRole('checkbox', { name: 'Include Method' });
  await method.uncheck();
  await expect(dialog).toContainText('Replace 2 matches across 1 section');
  const includeTitle = dialog.getByRole('checkbox', { name: 'Include Rose and Rosemary' });
  await includeTitle.uncheck();
  const confirm = dialog.getByRole('button', { name: 'Replace selected' });
  await expect(confirm).toBeDisabled();
  await includeTitle.check();
  await page.screenshot({ path: info.outputPath('partial.png') });
  await confirm.click();
  await expect(writer).toContainText('Rose arrived early. Rose stayed late.');
  await outline.getByRole('button', { name: 'Lily and Rosemary', exact: true }).click();
  await expect(writer).toContainText('Rosemary gave a rose to Lily.');
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(title).toHaveValue('Rose and Rosemary');
  await outline.getByRole('button', { name: 'Method', exact: true }).click();
  await review();
  await page.screenshot({ path: info.outputPath('review.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(writer).toContainText('Rose arrived early.');
  await review();
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  await expect(writer).toContainText('Lily arrived early. Lily stayed late.');
  await outline.getByRole('button', { name: 'Lily and Rosemary', exact: true }).click();
  await expect(writer).toContainText('Rosemary gave a rose to Lily.');
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(title).toHaveValue('Rose and Rosemary');
  await expect(writer).toContainText('Rosemary gave a rose to Rose.');
  await expect(search.getByRole('status')).toHaveText('4 matches');
  await review();
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  await expect(title).toHaveValue('Lily and Rosemary');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await outline.getByRole('button', { name: 'Method', exact: true }).click();
  await expect(writer).toContainText('Lily arrived early. Lily stayed late.');
  await outline.getByRole('button', { name: 'Lily and Rosemary', exact: true }).click();
  await expect(writer).toContainText('Rosemary gave a rose to Lily.');
});

test('spares individual title and body matches across formatting during replacement', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'selective.epub', makeEPUB({
    extraMarkup: '<p>Rose gave <em>Ro</em>se a rose.</p>',
  }));
  const title = page.getByLabel('Section title', { exact: true });
  await expect(title).toHaveValue('Observations');
  await title.fill('Rose and Rose');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  await search.getByRole('textbox').fill('Rose');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  await dialog.getByLabel('Replace with').fill('Violet Lake');
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  const heading = dialog.getByRole('group', { name: 'Original title in Rose and Rose' });
  const body = dialog.getByRole('group', { name: 'Original text in Rose and Rose' });
  const chapter = dialog.getByRole('checkbox', { name: 'Include Rose and Rose', exact: true });
  for (const [group, matches] of [[heading, 2], [body, 3]] as const) {
    for (let i = 0; i < matches; i++) {
      await group.getByLabel('Include match').uncheck();
      await group.getByRole('button', { name: 'Next original passage' }).click();
    }
  }
  await expect(chapter).not.toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Replace selected' })).toBeDisabled();
  await chapter.check();
  await expect(dialog).toContainText('Replace 5 matches across 1 section');
  await heading.getByLabel('Include match').uncheck();
  await expect(dialog).toContainText('Rose and Violet Lake');
  const next = body.getByRole('button', { name: 'Next original passage' });
  const include = body.getByLabel('Include match');
  await next.click();
  await include.uncheck();
  await next.click();
  await expect(include).toBeChecked();
  await expect(body.locator('mark')).toHaveText('rose');
  const proposed = dialog.getByRole('group', { name: 'Proposed text in Rose and Rose' });
  await expect(proposed.locator('p')).toHaveText('Violet Lake gave Rose a Violet Lake.');
  await expect(proposed.locator('ins')).toHaveText('Violet Lake');
  expect(await proposed.locator('ins').evaluate(node => node.nextSibling?.textContent)).toBe('.');
  await dialog.screenshot({ path: info.outputPath('after-review.png') });
  await include.uncheck();
  await body.getByRole('button', { name: 'Previous original passage' }).click();
  await expect(include).not.toBeChecked();
  await expect(proposed).toHaveCount(0);
  await expect(dialog).toContainText('Replace 2 matches across 1 section');
  await chapter.uncheck();
  await chapter.check();
  await expect(include).not.toBeChecked();
  await expect(dialog).toContainText('2 of 5');
  await page.screenshot({ path: info.outputPath('individual.png') });
  await dialog.getByRole('button', { name: 'Replace selected' }).click();
  await expect(title).toHaveValue('Rose and Violet Lake');
  await expect(writer).toContainText('Violet Lake gave Rose a rose.');
  await expect(writer.locator('em').filter({ hasText: /^Ro$/ })).toHaveCount(1);
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(title).toHaveValue('Rose and Rose');
  await expect(writer).toContainText('Rose gave Rose a rose.');
});

test('keeps chapter history through batch undo and allows independent local undo and redo', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'history.epub', makeEPUB({
    extraMarkup: '<p>Rose reads first.</p>',
    extraMethodMarkup: '<p>Rose reads last.</p>',
  }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText('Rose reads first.');
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const input = search.getByRole('textbox', { name: 'Search manuscript' });
  const edit = async (word: string, replacement: string) => {
    await input.fill(word);
    await input.press('Enter');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(word);
    await page.keyboard.insertText(replacement);
    await expect(writer).toContainText(replacement);
  };
  await edit('reads first', 'arrives early');
  await edit('arrives early', 'leaves late');
  await undo.click();
  await expect(writer).toContainText('Rose arrives early.');
  await expect(redo).toBeEnabled();
  const replace = async () => {
    await input.fill('Rose');
    await search.getByRole('button', { name: 'Replace in book…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Replace in book' });
    await dialog.getByLabel('Replace with').fill('Lily');
    await dialog.getByRole('button', { name: 'Review changes' }).click();
    await dialog.getByRole('button', { name: 'Replace all' }).click();
  };
  await replace();
  await expect(writer).toContainText('Lily arrives early.');
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(writer).toContainText('Rose arrives early.');
  await redo.click();
  await expect(writer).toContainText('Rose leaves late.');
  await undo.click();
  await undo.click();
  await expect(writer).toContainText('Rose reads first.');
  await redo.click();
  await replace();
  await outline.getByRole('button', { name: 'Method', exact: true }).click();
  await expect(writer).toContainText('Lily reads last.');
  await undo.click();
  await expect(writer).toContainText('Rose reads last.');
  await expect(search.getByRole('button', { name: 'Undo replacements' })).toHaveCount(0);
  await redo.click();
  await expect(writer).toContainText('Lily reads last.');
  await outline.getByRole('button', { name: 'Observations', exact: true }).click();
  await expect(writer).toContainText('Lily arrives early.');
  await undo.click();
  await expect(writer).toContainText('Rose arrives early.');
  await undo.click();
  await expect(writer).toContainText('Rose reads first.');
});

test('refuses a blank section title and deletes repeated words without overwriting later edits', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'delete.epub', makeEPUB({ extraMarkup: '<p>Draft Draft final.</p>', extraMethodMarkup: '<p>Drafting notes.</p>' }));
  const title = page.getByLabel('Section title', { exact: true });
  await expect(title).toHaveValue('Observations');
  await title.fill('Draft');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const dialog = page.getByRole('dialog', { name: 'Replace in book' });
  await search.getByRole('textbox').fill('Draft');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText('title');
  const remove = dialog.getByRole('button', { name: 'Delete matches' });
  await expect(remove).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Include Draft' }).uncheck();
  await expect(dialog).toContainText('Delete 1 match across 1 section');
  await expect(remove).toBeEnabled();
  await dialog.getByRole('checkbox', { name: 'Include Draft' }).check();
  await expect(remove).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.sheet')).toContainText('Draft Draft final.');
  await search.getByRole('textbox').fill('Draft ');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  await expect(dialog).toContainText('Delete 2 matches');
  await dialog.getByRole('button', { name: 'Delete matches' }).click();
  await expect(page.locator('.sheet')).not.toContainText('Draft final.');
  await expect(page.locator('.sheet')).toContainText('final.');
  await expect(search.getByRole('button', { name: 'Undo replacements' })).toBeVisible();
  await title.fill('Final notes');
  await expect(search.getByRole('button', { name: 'Undo replacements' })).toHaveCount(0);
});

test('proofreads exact names across section titles and prose without skipping the next occurrence', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'names.epub', makeEPUB({
    extraMarkup: '<p>Rosemary gave a rose to <strong>Ro</strong>se.</p>',
    extraMethodMarkup: '<p>Rose arrived early. Rose stayed late.</p>',
  }));
  const title = page.getByLabel('Section title', { exact: true });
  await expect(title).toHaveValue('Observations');
  await title.fill('Rose and Rosemary');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const status = search.getByRole('status');
  const next = search.getByRole('button', { name: 'Next book match' });
  await search.getByRole('textbox').fill('Rose');
  await expect(status).toHaveText('7 matches');
  await search.getByLabel('Whole words').check();
  await expect(status).toHaveText('5 matches');
  await search.getByLabel('Match case').check();
  await expect(status).toHaveText('4 matches');
  await next.click();
  await expect(title).toBeFocused();
  await expect.poll(() => title.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 4]);
  await next.click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Rose');
  await page.keyboard.insertText('Lily');
  await expect(page.locator('.sheet')).toContainText('Rosemary gave a rose to Lily.');
  await expect(status).toHaveText('3 matches');
  await page.keyboard.press('F3');
  await expect(title).toHaveValue('Method');
  await expect(status).toHaveText('2 of 3');
  await page.keyboard.insertText('Lily');
  await expect(page.locator('.sheet')).toContainText('Lily arrived early. Rose stayed late.');
  await page.keyboard.press('F3');
  await expect(status).toHaveText('2 of 2');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Rose');
  await page.screenshot({ path: info.outputPath('names.png') });
});

test('proofreads a long chapter with Replace all and reopens the original publisher layout', async ({ page }, info) => {
  const rows = Array.from({ length: 120 }, (_, i) => '<p>Station ' + (i + 1) + ': <em>provisional</em> &#38; notes.</p>').join('');
  const source = makeEPUB({ extraMarkup: rows, extraMethodMarkup: rows });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'stations.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText('Station 120: provisional & notes.');
  await page.getByRole('button', { name: 'Find and replace', exact: true }).click();
  const form = page.getByRole('form', { name: 'Find and replace' });
  await form.getByRole('textbox', { name: 'Find text' }).fill('provisional');
  await expect(form.getByText('120 matches')).toBeVisible();
  await form.getByRole('textbox', { name: 'Replacement text' }).fill('verified');
  const replace = form.getByRole('button', { name: 'Replace all' });
  await replace.click();
  await expect(writer).toContainText('Station 120: verified & notes.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer).not.toContainText('verified');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(writer).not.toContainText('provisional');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('stations.epub');
  await (await download).saveAs(file);
  const before = unzipSync(source), after = unzipSync(await readFile(file));
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(before[firstChapter]).replaceAll('provisional', 'verified'));
  expect(after[secondChapter]).toEqual(before[secondChapter]);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  const last = writer.locator('p').filter({ hasText: 'Station 120: verified & notes.' });
  await expect(last.locator('em')).toHaveText('verified');
  await last.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('stations.png') });
});

for (const { original, first, second } of [
  { original: 'Rose', first: 'Violet', second: 'Iris' },
  { original: '"Rose"', first: '“Violet”', second: '“Iris”' },
]) test('proofreads two names in separate publisher spans and reopens both corrections for ' + original, async ({ page }, info) => {
  const passage = `<p><span class="lead">${original}</span> &#38; Yew met <span class="tail">${original}</span> again.</p>`;
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'proof.epub', source);
  const paragraph = page.locator('.sheet p').filter({ hasText: 'Yew met' });
  await expect(paragraph).toHaveText(`${original} & Yew met ${original} again.`);
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  await search.getByRole('textbox').fill(original);
  for (const name of [first, second]) {
    await search.getByRole('button', { name: 'Next book match' }).click();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(original);
    await page.keyboard.insertText(name);
    await expect(paragraph).toContainText(name);
  }
  await expect(search.getByRole('status')).toHaveText('No matches');
  await page.keyboard.press('Escape');
  await expect(paragraph).toHaveText(`${first} & Yew met ${second} again.`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('corrected.epub');
  await (await download).saveAs(file);
  const after = unzipSync(await readFile(file));
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace(passage, passage.replace(original, first).replace(original, second)));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(paragraph).toHaveText(`${first} & Yew met ${second} again.`);
  await paragraph.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('corrected.png') });
});

test('exports only the selected name when a styled name repeats in one EPUB paragraph', async ({ page }, info) => {
  const passage = '<p id="names"><strong>Ro</strong>se met <strong>Ro</strong>se at the pier.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'names.epub', source);
  const paragraph = page.locator('.sheet p').filter({ hasText: 'at the pier.' });
  await expect(paragraph).toHaveText('Rose met Rose at the pier.');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const input = page.getByRole('search', { name: 'Find in book' }).getByRole('textbox');
  await input.fill('Rose');
  await input.press('Shift+Enter');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Rose');
  await page.keyboard.insertText('Lily');
  await expect(paragraph).toHaveText('Rose met Lily at the pier.');
  await page.getByRole('button', { name: 'Close book search' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('names-revised.epub');
  await (await pending).saveAs(file);
  const after = unzipSync(await readFile(file));
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(unzipSync(source)[firstChapter])
    .replace('met <strong>Ro</strong>se', 'met <strong>Lily</strong>'));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(paragraph).toHaveText('Rose met Lily at the pier.');
  await expect(paragraph.locator('strong')).toHaveText(['Ro', 'Lily']);
  await paragraph.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('reopened.png') });
});

test('corrects a repeated instruction only in the selected EPUB reading file', async ({ page }, info) => {
  const passage = '<p>Collect one sample.</p><p>Check the reading.</p><p>Log the result.</p>';
  const source = makeEPUB({ extraMarkup: passage, extraMethodMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'instructions.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const method = page.getByRole('navigation', { name: 'Manuscript sections' })
    .getByRole('button', { name: 'Method', exact: true });
  await expect(writer).toContainText('Check the reading.');
  await method.click();
  const target = writer.locator('p').filter({ hasText: 'Check the reading.' });
  await selectRun(target, 'Check the ', 'reading', '.');
  await page.keyboard.insertText('second reading');
  await expect(writer).toContainText('Check the second reading.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  const file = info.outputPath('updated-instructions.epub');
  await (await pending).saveAs(file);
  const before = unzipSync(source), after = unzipSync(await readFile(file));
  expect(after[firstChapter]).toEqual(before[firstChapter]);
  expect(strFromU8(after[secondChapter])).toBe(strFromU8(before[secondChapter])
    .replace('Check the reading.', 'Check the second reading.'));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(writer).toContainText('Check the reading.');
  await method.click();
  await expect(writer).toContainText('Check the second reading.');
  await page.locator('.sheet').screenshot({ path: info.outputPath('method.png') });
});

test('resizes an EPUB figure and reopens its directly edited caption in the original layout', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'sizing.epub', makeEPUB());
  const sheet = page.locator('.sheet');
  const image = sheet.getByRole('img', { name: chartAlt });
  await image.click();
  await page.getByRole('button', { name: 'Edit selected image' }).click();
  const panel = page.locator('.fountain-toolbar__popover.is-image');
  await panel.getByLabel('Image width').fill('240px');
  await panel.getByLabel('Image height').fill('auto');
  await panel.getByLabel('Image alignment').selectOption('right');
  await panel.getByRole('button', { name: 'Save image' }).click();
  const caption = sheet.getByRole('textbox', { name: 'Image caption' });
  await caption.fill('Wet & dry readings');
  await caption.press('Tab');
  const edited = sheet.locator('[data-fountain-image-caption-content]');
  await expect(edited).toHaveText('Wet & dry readings');
  await expect(image).toHaveCSS('width', '240px');
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  const preview = frame.getByRole('img', { name: chartAlt });
  await expect(preview).toHaveCSS('width', '240px');
  await expect(preview).toHaveCSS('height', '90px');
  await expect(frame.locator('figcaption')).toHaveText('Wet & dry readings');
  expect(await frame.locator('figure').evaluate(figure =>
    Math.abs(figure.parentElement!.getBoundingClientRect().right - figure.getBoundingClientRect().right))).toBeLessThan(1);
  await page.locator('iframe[title="Original-layout EPUB preview"]').screenshot({ path: info.outputPath('figure.png') });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download this EPUB', exact: true }).click();
  const file = info.outputPath('resized.epub');
  await (await pending).saveAs(file);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(edited).toHaveText('Wet & dry readings');
  await expect(image).toHaveCSS('width', '240px');
  await expect(image).toHaveCSS('height', '90px');
  await expect(sheet.locator('figure')).toHaveAttribute('data-align', 'right');
});

test('proofreads plain and formatted figure captions and image titles in an original EPUB', async ({ page }, info) => {
  const markup = '<figure><img src="../Images/discharge%20chart.png" alt="Winter readings" width="320" height="120"/>' +
    '<figcaption id="winter"><em>Winter</em> measurements.</figcaption></figure>';
  const source = makeEPUB({ extraMarkup: markup });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'captions.epub', source);
  const sheet = page.locator('.sheet');
  const edit = page.getByRole('button', { name: 'Edit selected image', exact: true });
  const save = page.getByRole('button', { name: 'Save image', exact: true });
  const panel = page.locator('.fountain-toolbar__popover.is-image');
  await page.getByRole('img', { name: chartAlt }).click();
  await edit.click();
  const plain = panel.getByLabel('Image caption', { exact: true });
  await expect(plain).toHaveValue('Creek discharge across five readings.');
  await plain.fill('Readings at dawn & dusk.');
  await panel.getByLabel('Image title').fill('River < 20 metres');
  await save.click();
  await page.getByRole('img', { name: 'Winter readings' }).click();
  await edit.click();
  await expect(plain).toHaveCount(0);
  await expect(panel).toContainText('Edit the formatted caption directly beneath the image.');
  await panel.getByLabel('Image title').fill('Seasonal chart');
  await save.click();
  const caption = sheet.locator('[data-fountain-image-caption-content]').filter({ hasText: 'Winter' });
  await selectRun(caption, '', 'Winter', '');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Winter');
  await page.keyboard.insertText('Spring');
  await expect(sheet.locator('figcaption em')).toHaveText('Spring');
  await expect(sheet.locator('figure')).toHaveCount(2);
  await sheet.locator('figcaption em').click();
  await page.keyboard.press('Home');
  for (const _ of 'Spring') await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Spring');
  await page.keyboard.insertText('Autumn');
  await expect(sheet.locator('figcaption em')).toHaveText('Autumn');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('captions-updated.epub');
  await (await pending).saveAs(file);
  const before = unzipSync(source), after = unzipSync(await readFile(file));
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(before[firstChapter])
    .replace('height="120"/>', 'height="120" title="River &lt; 20 metres"/>')
    .replace('Creek discharge across five readings.', 'Readings at dawn &amp; dusk.')
    .replace('height="120"/>', 'height="120" title="Seasonal chart"/>')
    .replace('<em>Winter</em>', '<em>Autumn</em>'));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(sheet.locator('figcaption em')).toHaveText('Autumn');
  await expect(sheet.locator('figcaption textarea:visible')).toHaveValue('Readings at dawn & dusk.');
  await expect(sheet.locator('[data-fountain-image-caption-content]').first()).toBeHidden();
  await expect(sheet.locator('[data-fountain-image-caption-content]').last()).toBeVisible();
  await sheet.screenshot({ path: info.outputPath('captions.png') });
});

test('updates one repeated illustration and its alt text in an original-layout EPUB', async ({ page }, info) => {
  const source = makeEPUB({ extraMarkup: '<p>Compare <img src="../Images/discharge%20chart.png" alt="Earlier readings" width="120" height="45"/> here.</p>' });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'repeated-art.epub', source);
  const original = page.getByRole('img', { name: chartAlt });
  const unchanged = await original.getAttribute('src');
  const inline = page.getByRole('img', { name: 'Earlier readings' });
  await inline.click();
  await page.getByRole('button', { name: 'Edit selected image' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file', exact: true }).click();
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 90;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#faf2de';
    ctx.fillRect(0, 0, 240, 90);
    ctx.fillStyle = '#225a4b';
    [60, 26, 50, 72, 35].forEach((h, i) => ctx.fillRect(12 + i * 46, 82 - h, 31, h));
    return canvas.toDataURL('image/jpeg');
  });
  await (await chooser).setFiles({ name: 'autumn.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data.split(',')[1], 'base64') });
  await expect(inline).toHaveAttribute('src', data);
  await page.getByLabel('Alternative text', { exact: true }).fill('Autumn readings');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  const edited = page.getByRole('img', { name: 'Autumn readings' });
  await expect(edited).toHaveAttribute('src', data);
  await expect(original).toHaveAttribute('src', unchanged!);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('revised-art.epub');
  await (await pending).saveAs(file);
  const before = unzipSync(source), after = unzipSync(await readFile(file));
  expect(after[imagePath]).toEqual(before[imagePath]);
  expect(strFromU8(after[firstChapter])).toBe(strFromU8(before[firstChapter]).replace(
    'src="../Images/discharge%20chart.png" alt="Earlier readings"', 'src="../studio-image-1.jpg" alt="Autumn readings"'));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(edited).toHaveJSProperty('naturalWidth', 240);
  await expect(original).toHaveAttribute('src', unchanged!);
  await page.locator('.sheet').screenshot({ path: info.outputPath('illustrations.png') });
});

test('replaces GIF and WebP artwork in an original-layout EPUB and reopens the exact files', async ({ page }, info) => {
  const source = makeEPUB({ extraMarkup: '<p><img src="../Images/discharge%20chart.png" alt="Second illustration"/></p>' });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'art.epub', source);
  const images = [
    { alt: chartAlt, ext: 'gif', buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64') },
    { alt: 'Second illustration', ext: 'webp', buffer: await readFile('tests/fixtures/whiteboard-readiness.webp') },
  ];
  for (const { alt, ext, buffer } of images) {
    const illustration = page.getByRole('img', { name: alt, exact: true });
    await illustration.click();
    await page.getByRole('button', { name: 'Edit selected image' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Replace file', exact: true }).click();
    await (await chooser).setFiles({ name: 'new.' + ext, mimeType: 'image/' + ext, buffer });
    await expect(illustration).toHaveAttribute('src', 'data:image/' + ext + ';base64,' + buffer.toString('base64'));
    await page.getByRole('button', { name: 'Save image', exact: true }).click();
  }
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  const file = info.outputPath('art-revised.epub');
  await (await pending).saveAs(file);
  const after = unzipSync(await readFile(file));
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  for (const [index, { alt, ext, buffer }] of images.entries()) {
    const name = 'studio-image-' + (index + 1) + '.' + ext;
    expect(strFromU8(after['OEBPS/book.opf'])).toContain('href="' + name + '" media-type="image/' + ext + '"');
    expect(Buffer.from(after['OEBPS/' + name])).toEqual(buffer);
    const illustration = page.getByRole('img', { name: alt, exact: true });
    await expect(illustration).toHaveAttribute('src', 'data:image/' + ext + ';base64,' + buffer.toString('base64'));
    await illustration.evaluate(img => (img as HTMLImageElement).decode());
  }
});

test('replaces a shared library cover in the original EPUB without changing manuscript artwork', async ({ page }, info) => {
  const { mimetype, ...entries } = unzipSync(makeEPUB());
  const opf = 'OEBPS/book.opf';
  entries[opf] = strToU8(strFromU8(entries[opf]).replace('id="chart"', 'id="chart" properties="cover-image"'));
  const original = zipSync({ mimetype: [mimetype, { level: 0 }], ...entries });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'rivers.epub', original);
  const cover = page.getByRole('img', { name: 'Manuscript cover' });
  const before = 'data:image/png;base64,' + Buffer.from(entries[imagePath]).toString('base64');
  await expect(cover).toHaveAttribute('src', before);
  const saveCover = async (extension: string, expected: Uint8Array) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download cover', exact: true }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe('Creek discharge field report - cover.' + extension);
    expect((await readFile(await file.path())).equals(expected)).toBe(true);
  };
  await saveCover('png', entries[imagePath]);
  const replacement = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 720;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#123a43';
    ctx.fillRect(0, 0, 480, 720);
    ctx.fillStyle = '#f9edd2';
    ctx.font = '52px Georgia';
    ctx.fillText('Creek discharge', 48, 175);
    ctx.fillText('field report', 48, 237);
    ctx.font = '24px Georgia';
    ctx.fillText('REVISED EDITION', 48, 628);
    return canvas.toDataURL('image/jpeg');
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace cover', exact: true }).click();
  await (await chooser).setFiles({
    name: 'revised.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(replacement.split(',')[1], 'base64'),
  });
  await expect(cover).toHaveAttribute('src', replacement);
  await expect(page.locator('.book-cover small')).toHaveText('JPEG · 480 × 720 px');
  await expect(page.locator('.cover-resolution')).toContainText('Check cover resolution');
  await expect(page.locator('.cover-resolution a')).toHaveAttribute('href', 'https://kdp.amazon.com/en_US/help/topic/G6GTK3T3NUHKLEFX');
  await saveCover('jpg', Buffer.from(replacement.split(',')[1], 'base64'));
  await expect(page.locator('.book-cover input[type=file]')).toBeHidden();
  await page.locator('.book-cover').screenshot({ path: info.outputPath('cover-download.png') });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('revised.epub');
  await (await pending).saveAs(file);
  const files = unzipSync(await readFile(file));
  expect(strFromU8(files[opf]).match(/cover-image/g)).toHaveLength(1);
  for (const path of Object.keys(entries)) if (path !== opf) expect(files[path], path).toEqual(entries[path]);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(cover).toHaveAttribute('src', replacement);
  await expect(cover).toHaveJSProperty('naturalWidth', 480);
  await expect(page.getByRole('img', { name: chartAlt })).toHaveAttribute('src', before);
  await cover.scrollIntoViewIfNeeded();
  await page.locator('.inspector').screenshot({ path: info.outputPath('reopened.png') });
});

test('repairs EPUB section titles, contents labels and formatted headings in reading order', async ({ page }) => {
  const paragraph = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Notes' }] }] };
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'navigation', title: 'Coast', author: 'Team', language: 'en', description: '',
    sections: [
      { id: 'intro', kind: 'front', title: 'Intro', body: paragraph, omitFromContents: true, contentsLabel: 'Hidden\0label' },
      { id: 'east', kind: 'chapter', title: 'East\0shore', contentsLabel: 'East\u000btrail', body: paragraph },
      { id: 'west', kind: 'chapter', title: 'West c\u0001ast', titleFromHeading: true, body: { type: 'doc', content: [
        { type: 'heading', attrs: { level: 2 }, content: [
          { type: 'text', text: 'West ' }, { type: 'text', text: 'c\u0001ast', marks: [{ type: 'strong' }] },
        ] }, ...paragraph.content,
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'navigation.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const publish = page.getByRole('button', { name: 'Export EPUB \u2193', exact: true });
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  for (const [name, code, corrected] of [
    ['Section title', 'U+0000', 'East shore'], ['Contents label', 'U+000B', 'East trail'],
  ]) {
    await publish.press('Enter');
    const field = page.getByLabel(name, { exact: true });
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(new RegExp(code.replace('+', '\\+')));
    await page.keyboard.insertText(' ');
    await expect(field).toHaveValue(corrected);
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
  }
  await publish.press('Enter');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toBeFocused();
  await page.keyboard.insertText('o');
  await expect(editor.locator('h2 strong')).toHaveText('coast');
  expect(downloads).toEqual([]);
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const files = unzipSync(await readFile(await file.path()));
  const nav = strFromU8(files['EPUB/nav.xhtml']!);
  expect(nav).toMatch(/East trail[\s\S]*West coast/);
  expect(nav).not.toContain('Hidden');
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!)).toContain('East shore');
  expect(strFromU8(files['EPUB/chapter-4.xhtml']!)).toContain('<strong>coast</strong>');
  expect(downloads).toHaveLength(1);
});

test('rejects oversized EPUB details after escaping and invalid generated contents labels', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Package size and generated navigation checks use the same exporter.');
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'details', title: 'Coast', author: 'Team',
    language: 'en', description: '&'.repeat(210_000),
    sections: [{ id: 'east', kind: 'chapter', title: 'East', contentsLabel: 'East\u000bshore',
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Field notes' }] }] } }],
  };
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coast.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const publish = page.getByRole('button', { name: 'Export EPUB ↓', exact: true });
  await publish.press('Enter');
  await expect(page.getByLabel('Contents label', { exact: true })).toHaveAccessibleDescription(/U\+000B in the contents label/);
  await page.getByLabel('Contents label', { exact: true }).fill('East shore');
  await publish.press('Enter');
  await expect(page.getByText(/EPUB package metadata exceeds 1 MiB/)).toBeVisible();
  expect(downloads).toEqual([]);
});

test('repairs EPUB picture fields without rewriting the original assets or other chapters', async ({ page }) => {
  const source = makeEPUB({ layout: '<dc:creator>Field team</dc:creator>' });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'study.epub', source);
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Field team');
  const save = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const book: Book = JSON.parse(await readFile(await (await save).path(), 'utf8'));
  const image = book.sections.flatMap(section => section.body.content ?? []).find(node => node.type === 'image_super')!;
  image.attrs = { ...image.attrs, title: 'River\u0002 levels' };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'study.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.locator('.sheet figure img').first()).toHaveAttribute('title', 'River\u0002 levels');
  const publish = page.getByRole('button', { name: 'Export EPUB with original layout' });
  const files: string[] = [];
  page.on('download', file => files.push(file.suggestedFilename()));
  await publish.press('Enter');
  const notice = page.getByRole('status').filter({ hasText: 'EPUB cannot store U+0002 in the image title' });
  await notice.getByRole('button', { name: 'Remove U+0002' }).click();
  await expect(page.locator('.sheet figure img').first()).toHaveAttribute('title', 'River levels');
  expect(files).toEqual([]);
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const archive = unzipSync(await readFile(await file.path()));
  const before = unzipSync(source);
  expect(strFromU8(archive[firstChapter]!)).toContain('title="River levels"');
  expect(archive[imagePath]).toEqual(before[imagePath]);
  expect(archive[secondChapter]).toEqual(before[secondChapter]);
});

test('repairs EPUB picture fields on the correct title-page image when Kindle skips a cover', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const cover = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 1280;
    return canvas.toDataURL('image/jpeg');
  });
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'atlas', title: 'Tides', author: 'Mira Day',
    description: '', language: 'en', coverImage: cover, sections: [
      { id: 'title', kind: 'front', titlePage: true, title: 'Title page', body: { type: 'doc', content: [
        { type: 'image_super', attrs: { src: cover, alt: 'Tide\u0001 chart' } },
        { type: 'image_super', attrs: { src, alt: 'Tide\u0001 chart', caption: 'Harbour readings' } },
      ] } },
      { id: 'one', kind: 'chapter', title: 'Observations', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'High tide' }] },
      ] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'atlas.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const kindle = button('Export Kindle EPUB with one cover');
  await expect(kindle).toBeVisible();
  const files: string[] = [];
  page.on('download', file => files.push(file.suggestedFilename()));
  await button('EPUB preview').click();
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('kindle');
  const alert = page.getByRole('alert').filter({ hasText: 'EPUB cannot store U+0001' });
  await expect(alert).toContainText('alternative text');
  await alert.screenshot({ path: info.outputPath('kindle-warning.png') });
  await alert.getByRole('button', { name: 'Find image' }).click();
  const remove = button('Remove U+0001');
  await expect(remove).toBeInViewport();
  await remove.click();
  const pictures = page.locator('.sheet figure img');
  await expect(pictures.nth(0)).toHaveAttribute('alt', 'Tide\u0001 chart');
  await expect(pictures.nth(1)).toHaveAttribute('alt', 'Tide chart');
  expect(files).toEqual([]);
  const download = page.waitForEvent('download');
  await kindle.press('Enter');
  const path = info.outputPath('tides.epub');
  await (await download).saveAs(path);
  const archive = unzipSync(await readFile(path));
  const title = strFromU8(archive['EPUB/chapter-1.xhtml']!);
  expect(title).toContain('alt="Tide chart"');
  expect(title).toContain('Harbour readings');
  expect(title.match(/<img /g)).toHaveLength(1);
  expect(title).not.toContain('\ufffd');
  const rebuilt = button('Export EPUB ↓');
  await expect(rebuilt).toBeEnabled();
  await rebuilt.focus();
  await expect(rebuilt).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(remove).toBeInViewport();
  expect(files).toHaveLength(1);
  await remove.click();
  await expect(pictures.nth(0)).toHaveAttribute('alt', 'Tide chart');
});

test('repairs only the flagged Word picture field and lets the author undo it', async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'xml-pictures', title: 'Field notes', author: 'Field team',
    description: '', language: 'en', sections: [
      { id: 'one', kind: 'chapter', title: 'Summary', body: { type: 'doc', content: [
        { type: 'image_super', attrs: { src, alt: 'Overview chart' } },
      ] } },
      { id: 'two', kind: 'chapter', title: 'Observations', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Trend ' },
          { type: 'inline_image', attrs: { src, alt: 'Day \u{1f438}\u0001 chart', title: 'See\u0002 details', width: 'auto', height: '2em' } }] },
        { type: 'image_super', attrs: { src, alt: 'Night chart', caption: 'Moon\u000b light' } },
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'pictures.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const publish = page.getByRole('button', { name: 'Export Word document', exact: true });
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  const repair = async (code: string, field: string) => {
    await publish.press('Enter');
    const notice = page.getByRole('status').filter({ hasText: 'Word cannot store ' + code });
    await expect(notice).toContainText('Observations');
    await expect(notice).toContainText('in the ' + field);
    await expect(page.getByRole('button', { name: 'Edit selected image', exact: true })).toBeVisible();
    const remove = notice.getByRole('button', { name: 'Remove ' + code, exact: true });
    await expect(notice).toBeFocused();
    await expect(remove).toBeInViewport({ ratio: 1 });
    if (field === 'alternative text') {
      await page.screenshot({ path: info.outputPath('image-warning.png') });
      await page.locator('.sheet img[alt="Night chart"]').click();
      await expect(remove).toHaveCount(0);
      await notice.getByRole('button', { name: 'Find image' }).click();
      await expect(notice).toBeFocused();
    }
    if (field === 'image title') await page.screenshot({ path: info.outputPath('narrow-warning.png') });
    await page.keyboard.press('Tab');
    await expect(remove).toBeFocused();
    await page.keyboard.press('Enter');
  };
  await repair('U+0001', 'alternative text');
  const inline = page.locator('.sheet img[data-fountain-inline-image]');
  await expect(inline).toHaveAttribute('alt', 'Day \u{1f438} chart');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(inline).toHaveAttribute('alt', 'Day \u{1f438}\u0001 chart');
  await repair('U+0001', 'alternative text');
  await page.setViewportSize({ width: 390, height: 844 });
  await repair('U+0002', 'image title');
  await repair('U+000B', 'image caption');
  expect(downloads).toEqual([]);
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const bytes = await readFile(await file.path());
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!);
  expect(xml).toContain('Overview chart');
  expect(xml).toContain('Day \u{1f438} chart');
  expect(xml).toContain('See details');
  expect(xml).toContain('Moon light');
  expect(xml.match(/<w:drawing>/g)).toHaveLength(3);
  expect(downloads).toHaveLength(1);
});

test('Word export selects invalid metadata and later chapter text before offering a readable file', async ({ page }) => {
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'xml', title: 'Field notes', author: 'Field\u000bteam',
    description: '', language: 'en', sections: ['Overview', 'Observations'].map((title, i) => ({
      id: String(i), title, kind: 'chapter', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: i ? 'A \u{1f438} is re\u0001dy.' : 'Introduction' }] },
      ] },
    })),
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'notes.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const author = page.getByLabel('Author', { exact: true });
  await expect(author).toHaveValue(book.author);
  const publish = page.getByRole('button', { name: 'Export Word document', exact: true });
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await publish.press('Enter');
  await expect(author).toBeFocused();
  await expect(author).toHaveAccessibleDescription(/Word cannot store U\+000B/);
  await page.keyboard.insertText(' & ');
  await publish.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Word cannot store U+0001' })).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('\u0001');
  expect(downloads).toEqual([]);
  await page.keyboard.insertText('a');
  await expect(editor).toContainText('A \u{1f438} is ready.');
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const bytes = await readFile(await file.path());
  expect(importDOCX(bytes, bookStudioSchema).document.textContent).toContain('A \u{1f438} is ready.');
  expect(strFromU8(unzipSync(bytes)['docProps/core.xml']!)).toContain('Field &amp; team');
  expect(downloads).toHaveLength(1);
});

test('protects EPUB metadata from invalid XML and selects the offending character', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'study.epub', makeEPUB({ layout: '<dc:creator>Field team</dc:creator>' }));
  const author = page.getByLabel('Author', { exact: true });
  await expect(author).toHaveValue('Field team');
  const description = page.getByRole('textbox', { name: 'Description', exact: true });
  const publish = page.getByRole('button', { name: 'Export EPUB ↓', exact: true });
  const original = page.getByRole('button', { name: 'Export EPUB with original layout' });
  // Firefox strips controls during simulated typing. Import the same damaged
  // metadata on every engine, including the retained original EPUB.
  const project = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const book: Book = JSON.parse(await readFile(await (await project).path(), 'utf8'));
  book.author = 'Field\u000bteam';
  book.description = 'First line\nSecond\u0001line';
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'study.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(author).toHaveValue(book.author);
  await expect(description).toHaveValue(book.description);
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  for (const button of [publish, original]) {
    await button.press('Enter');
    await expect(author).toBeFocused();
    await expect(author).toHaveAccessibleDescription(/U\+000B/);
    expect(await author.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!))).toBe('\u000b');
  }
  await page.keyboard.insertText(' & ');
  await publish.press('Enter');
  await expect(description).toBeFocused();
  await expect(description).toHaveAccessibleDescription(/U\+0001/);
  await page.keyboard.insertText(' < ');
  expect(downloads).toEqual([]);
  const download = page.waitForEvent('download');
  await publish.press('Enter');
  const files = unzipSync(await readFile(await (await download).path()));
  const opf = strFromU8(files['EPUB/package.opf']!);
  expect(await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return ['creator', 'description'].map(name => doc.getElementsByTagNameNS('*', name)[0]?.textContent);
  }, opf)).toEqual(['Field & team', 'First line\nSecond < line']);
});

test('protects edited EPUB credits and imported navigation without changing the source', async ({ page }) => {
  await page.goto('book-studio.html');
  const source = makeEPUB();
  await chooseEPUB(page, 'study.epub', source);
  const author = page.getByLabel('Author', { exact: true });
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toHaveValue('Creek discharge field report');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const publish = button('Export EPUB with original layout');
  const download = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
    return readFile(await file.path());
  };
  expect(await download()).toEqual(Buffer.from(source));
  const hidden = '\u200b\u2060';
  for (const [field, replacement] of [[title, 'Stream study'], [author, 'A\u200cB']] as const) {
    await field.fill(hidden);
    await publish.press('Enter');
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(/visible/);
    await expect(field).toHaveValue(hidden);
    await field.fill(replacement);
  }
  await button('Edit contents labels').click();
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  const label = dialog.getByLabel(/^Link 2/);
  await label.fill(hidden);
  await button('Save labels').click();
  await expect(label).toBeFocused();
  await expect(label).toHaveAccessibleDescription(/visible text for the label for entry 2/);
  await label.fill('Field\u200dwork');
  await button('Save labels').click();
  await expect(dialog).toBeHidden();
  const files = unzipSync(await download());
  expect(strFromU8(files['OEBPS/book.opf'])).toContain('Stream study');
  expect(strFromU8(files['OEBPS/book.opf'])).toContain('A\u200cB');
  expect(strFromU8(files['OEBPS/nav.xhtml'])).toContain('Field\u200dwork');
  expect(files['OEBPS/Text/observations.xhtml']).toEqual(unzipSync(source)['OEBPS/Text/observations.xhtml']);
});

test('locates invalid original-layout EPUB metadata without trimming the author silently', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'study.epub', makeEPUB({ layout: '<dc:creator>Field team</dc:creator>' }));
  const author = page.getByLabel('Author', { exact: true });
  await expect(author).toHaveValue('Field team');
  await author.fill('Research team ');
  const publish = page.getByRole('button', { name: 'Export EPUB with original layout' });
  await publish.press('Enter');
  await expect(author).toBeFocused();
  await expect(author).toHaveAccessibleDescription(/trailing spaces/);
  await expect(author).toHaveValue('Research team ');
  await author.fill('Research team');
  const download = page.waitForEvent('download');
  await publish.press('Enter');
  const files = unzipSync(await readFile(await (await download).path()));
  expect(strFromU8(Object.entries(files).find(([path]) => path.endsWith('.opf'))![1])).toContain('Research team');
});

function coastalNotesWithBrokenLinks(): Book {
  const broken = { type: 'link', attrs: { href: '#absent' } };
  return {
    format: 'fountain-book', version: 1, id: 'link-review', title: 'Coastal notes', author: 'Field team',
    language: 'en', description: '',
    sections: ['North', 'Central', 'South'].map((title, index) => ({
      id: 'coast-' + index, title, kind: 'chapter',
      body: { type: 'doc', content: [{ type: 'paragraph', content: index === 2 ? [
        { type: 'text', text: 'Map', marks: [{ type: 'link', attrs: { href: 'https://example.org/map' } }] },
        { type: 'text', text: ' of ' },
        { type: 'text', text: 'South', marks: [broken, { type: 'strong' }] },
        { type: 'text', text: ' station', marks: [broken] },
      ] : [{ type: 'text', text: title + ' station', marks: index === 1 ? [] : [broken] }] }] },
    })),
  };
}

for (const action of ['Equation', 'Cancel equation', 'Inspect text', 'Link to chapter', 'Apply link', 'Insert equation'] as const) {
  test('continues typing in the selected paragraph after ' + action, async ({ page }) => {
    const book = coastalNotesWithBrokenLinks();
    book.sections[0].body = { type: 'doc', content: ['First paragraph', 'See station'].map(text =>
      ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
    await page.goto('book-studio.html');
    await page.getByLabel('Open book project file').setInputFiles({
      name: 'coastal.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
    });
    const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog');
    const station = editor.getByText('See station', { exact: true });
    if (action === 'Apply link' || action === 'Insert equation') {
      await station.click();
      await page.keyboard.press('End');
      if (action === 'Apply link') {
        await button('Link to chapter').click();
        await dialog.getByLabel('Destination').selectOption({ label: '2. Central' });
      } else {
        await button('Equation').click();
        await dialog.getByLabel('LaTeX source').fill('x');
      }
      await button(action).click();
    } else {
      await station.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Control+Shift+ArrowLeft');
      await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe('station');
      await button(action === 'Cancel equation' ? 'Equation' : action).click();
      await expect(dialog).toBeVisible();
      if (action === 'Cancel equation') {
        await dialog.getByLabel('LaTeX source').fill('discard');
        await button('Cancel').click();
      } else await page.keyboard.press('Escape');
    }
    await expect(editor).toBeFocused();
    if (action === 'Insert equation') await page.keyboard.press('ArrowRight');
    await page.keyboard.insertText('!');
    await expect(editor.locator('p').first()).toHaveText('First paragraph');
    const last = editor.locator('p').last();
    if (action === 'Insert equation') {
      await expect(last.locator('[data-fountain-math=inline]')).toHaveCount(1);
      await expect(last).toHaveText(/^See station.*!$/);
    } else await expect(last).toHaveText(action === 'Apply link' ? 'See stationCentral!' : 'See !');
  });
}

async function openIllustrationChapter(page: Page) {
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[0]];
  book.sections[0].body = { type: 'doc', content: ['Plate key', 'Notes'].map(text =>
    ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'plates.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text' });
  await editor.getByText('Plate key', { exact: true }).click();
  return editor;
}

test('keeps an illustration batch in drop order through reload and EPUB export', async ({ page }, info) => {
  const editor = await openIllustrationChapter(page);
  const images = editor.locator('img');
  const sources = await editor.getByText('Plate key', { exact: true }).evaluate(element => {
    const transfer = new DataTransfer();
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 56;
    const ctx = canvas.getContext('2d')!;
    const urls = ['East', 'West', 'South'].map((name, index) => {
      ctx.fillStyle = ['#296050', '#6b4430', '#293966'][index];
      ctx.fillRect(0, 0, 320, 56);
      ctx.fillStyle = '#fff';
      ctx.font = '20px serif';
      ctx.fillText(name, 20, 35);
      const url = canvas.toDataURL('image/png');
      transfer.items.add(new File([Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0))], name + '.png', { type: 'image/png' }));
      return url;
    });
    const box = element.getBoundingClientRect();
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: box.left + 5, clientY: box.top + box.height / 2 }));
    return urls;
  });
  await expect(images).toHaveCount(3);
  const order = () => images.evaluateAll(items => items.map(item => item.getAttribute('alt')));
  expect(await order()).toEqual(['East', 'West', 'South']);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(images).toHaveCount(3);
  expect(await order()).toEqual(['East', 'West', 'South']);
  await editor.screenshot({ path: info.outputPath('plates.png') });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const files = unzipSync(await readFile(await (await download).path()));
  const html = strFromU8(files['EPUB/chapter-2.xhtml']!);
  const paths = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map(match => match[1]);
  expect(paths.map(path => Buffer.from(files['EPUB/' + path]).toString('base64'))).toEqual(sources.map(url => url.split(',')[1]));
});

test('explains a rejected illustration and preserves the rest of the manuscript', async ({ page }) => {
  const editor = await openIllustrationChapter(page);
  await editor.evaluate(element => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'Large plate.png', { type: 'image/png' }));
    transfer.items.add(new File(['skipped'], 'Next.png', { type: 'image/png' }));
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  const message = page.getByRole('alert').filter({ hasText: 'Large plate.png' });
  await expect(message).toContainText('8 MiB');
  await expect(message).toContainText('later files in this batch were skipped');
  await expect(editor.locator('img')).toHaveCount(0);
  await expect(editor).toContainText('Plate key');
  await expect(editor).toContainText('Notes');
  await page.locator('.book-image-error').getByRole('button', { name: 'Dismiss' }).click();
  await expect(message).toHaveCount(0);
  await expect(editor).toBeFocused();
});

test('pasting a damaged illustration stops the batch and keeps earlier plates', async ({ page }) => {
  const editor = await openIllustrationChapter(page);
  await editor.getByText('Notes', { exact: true }).click();
  await editor.evaluate(element => {
    const canvas = document.createElement('canvas');
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0));
    const transfer = new DataTransfer();
    for (const name of ['First', 'Broken', 'Last']) {
      transfer.items.add(new File([name === 'Broken' ? bytes.slice(0, -12) : bytes], name + '.png', { type: 'image/png' }));
    }
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
    // Firefox creates an empty clipboard for synthetic events even with clipboardData supplied.
    if (!event.clipboardData?.files.length) Object.defineProperty(event, 'clipboardData', { value: transfer });
    element.dispatchEvent(event);
  });
  await expect(page.getByRole('alert').filter({ hasText: 'Broken.png' })).toContainText('later files in this batch were skipped');
  await expect(editor.locator('img')).toHaveCount(1);
  await expect(editor.locator('img')).toHaveAttribute('alt', 'First');
});

test('rejects incomplete replacement artwork without overwriting the saved illustration', async ({ page }) => {
  const editor = await openIllustrationChapter(page);
  const png = await readFile('tests/fixtures/cross-container-figure.png');
  const choose = async (name: string, buffer: Buffer) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name, exact: true }).click();
    await (await chooser).setFiles({ name: 'Plate.png', mimeType: 'image/png', buffer });
  };
  await choose('Upload image', png);
  const form = page.locator('form.is-image');
  await expect(form.getByLabel('Alternative text')).toHaveValue('Plate');
  await form.getByLabel('Alternative text').fill('Harbour at dusk');
  await form.getByRole('button', { name: 'Save image' }).click();
  const original = editor.getByRole('img', { name: 'Harbour at dusk' });
  await original.click();
  await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
  await choose('Replace file', png.subarray(0, 100));
  await expect(form.getByRole('status')).toContainText('Upload failed');
  await expect(original).toHaveAttribute('src', 'data:image/png;base64,' + png.toString('base64'));
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(original).toHaveAttribute('src', 'data:image/png;base64,' + png.toString('base64'));
});

test('a direct upload starts without the previous illustration settings', async ({ page }, info) => {
  const editor = await openIllustrationChapter(page);
  const upload = async (name: string) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Upload image', exact: true }).click();
    await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: Buffer.from(unzipSync(makeEPUB())[imagePath]!) });
  };
  const original = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  await upload('First.png');
  await expect(editor.locator('img')).toHaveCount(1);
  const form = page.locator('form.is-image');
  await expect(form.getByRole('button', { name: 'Save image' })).toBeVisible();
  await expect(form.getByLabel('Alternative text')).toHaveValue('First');
  const replacement = form.getByLabel('Replacement URL (optional)');
  await expect(replacement).toHaveValue('');
  await replacement.fill('/other.png');
  await replacement.clear();
  await form.getByLabel('Image caption').fill('First plate');
  await form.screenshot({ path: info.outputPath('first-plate.png') });
  await form.getByRole('button', { name: 'Save image' }).click();
  await expect(editor.locator('img')).toHaveCount(1);
  await expect(editor.getByRole('textbox', { name: 'Image caption' })).toHaveValue('First plate');
  await editor.locator('img').click();
  await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
  await form.getByLabel('Alternative text').fill('Original artwork');
  await form.getByLabel('Image caption').fill('First caption');
  await form.getByRole('button', { name: 'Close' }).click();
  await editor.getByText('Notes', { exact: true }).click();
  await upload('Second.png');
  await expect(editor.locator('img')).toHaveCount(2);
  await expect(editor.locator('img').last()).toHaveAttribute('alt', 'Second');
  await expect(form.getByLabel('Image caption')).toHaveValue('');
  await form.getByLabel('Alternative text').fill('Second plate');
  await form.getByRole('button', { name: 'Save image' }).click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(editor.locator('img')).toHaveCount(2);
  await expect(editor.locator('img').first()).toHaveAttribute('src', original);
  await expect(editor.locator('img').last()).toHaveAttribute('alt', 'Second plate');
  await expect(editor.getByRole('textbox', { name: 'Image caption' }).first()).toHaveValue('First plate');
  await expect(editor.getByRole('textbox', { name: 'Image caption' }).last()).toHaveValue('');
});

test('reviews damaged artwork when downloading an edited original-layout preview', async ({ page }, info) => {
  const damaged = unzipSync(makeEPUB())[imagePath].slice(0, 33);
  const bytes = makeEPUB({ firstImage: damaged });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'damaged.epub', bytes);
  await expect(page.locator('.book-outline .section-link').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download original EPUB' })).toBeVisible();
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(review.getByText(/Some embedded images/)).toBeVisible();
  await review.getByRole('button', { name: 'Cancel export' }).click();
  await page.getByRole('button', { name: 'EPUB preview' }).click();
  const save = page.getByRole('button', { name: 'Download this EPUB' });
  await save.click();
  await expect(review.getByText(/Some embedded images/)).toBeVisible();
  await expect(review.getByRole('button', { name: /Find image/ }).first()).toBeVisible();
  expect(downloads).toEqual([]);
  await review.screenshot({ path: info.outputPath('review.png') });
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('imported');
  await expect(review).toHaveCount(0);
  const original = page.waitForEvent('download');
  await save.click();
  await expect(readFile(await (await original).path())).resolves.toEqual(Buffer.from(bytes));
});

test('reviews damaged artwork before direct downloads and clears the warning after repair', async ({ page }) => {
  const src = 'data:image/png;base64,iVBORw0KGgo=';
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[1]];
  book.sections[0].body = { type: 'doc', content: [{ type: 'image_super', attrs: { src, alt: 'Damaged plate' } }] };
  book.coverImage = src;
  book.printScope = 'interior';
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'art.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  const review = page.getByRole('group', { name: 'Review these export changes' });
  for (const name of ['Export Markdown', 'Export EPUB ↓', 'Export Word document']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(review.getByText(/Some embedded images/)).toBeVisible();
    await expect(review.getByText(/verify the embedded cover/)).toHaveCount(name === 'Export EPUB ↓' ? 1 : 0);
    expect(downloads).toEqual([]);
    if (name !== 'Export Word document') await review.getByRole('button', { name: 'Cancel export' }).click();
  }
  await review.getByRole('button', { name: 'Find image · Damaged plate' }).click();
  await page.getByRole('button', { name: 'Edit selected image' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file', exact: true }).click();
  const png = Buffer.from(unzipSync(makeEPUB())[imagePath]!);
  await (await chooser).setFiles({ name: 'plate.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('img', { name: 'Damaged plate' })).toHaveJSProperty('naturalWidth', 320);
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(review).toHaveCount(0);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Markdown', exact: true }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  expect(Buffer.from(files['figure-1.png'])).toEqual(png);
});

test('finds undecodable embedded artwork in an unopened chapter and rechecks after replacement', async ({ page }, info) => {
  const book = coastalNotesWithBrokenLinks();
  const src = 'data:image/png;base64,iVBORw0KGgo=';
  book.coverImage = src;
  book.sections[2].body = { type: 'doc', content: [
    { type: 'image_super', attrs: { src, alt: 'North shore' } },
    { type: 'paragraph', content: [{ type: 'inline_image', attrs: { src, alt: '' } }] },
  ] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'plates.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const check = page.getByRole('button', { name: 'Check links and images' });
  await check.click();
  const targets = page.getByRole('button', { name: /^Find image/ });
  await expect(page.getByText(/cannot display 2 embedded images/)).toBeVisible();
  await expect(page.getByText(/cannot display the cover/)).toBeVisible();
  await expect(targets).toHaveText(['Find image 1 · Cannot display', 'Find image 2 · Cannot display']);
  await page.locator('.export-review').filter({ has: targets.first() }).first().screenshot({ path: info.outputPath('broken-images.png') });
  await targets.first().click();
  await page.getByRole('button', { name: 'Edit selected image' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file', exact: true }).click();
  await (await chooser).setFiles({ name: 'shore.png', mimeType: 'image/png', buffer: Buffer.from(unzipSync(makeEPUB())[imagePath]!) });
  await expect(page.getByRole('img', { name: 'North shore' })).toHaveJSProperty('naturalWidth', 320);
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(targets).toHaveCount(0);
  await check.click();
  await expect(page.getByText(/cannot display 1 embedded image/)).toBeVisible();
  await expect(targets).toHaveText(['Find image 2 · Cannot display']);
});

test('discards an embedded image scan if the manuscript changes while decoding', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  book.sections[2].body = { type: 'doc', content: [{ type: 'image_super', attrs: { src, alt: 'Map' } }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'map.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toHaveValue(book.title);
  const delayed = await page.evaluateHandle(() => {
    const decode = HTMLImageElement.prototype.decode;
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    let scanning: HTMLImageElement | undefined;
    HTMLImageElement.prototype.decode = function () {
      scanning = this;
      return pending;
    };
    return {
      started: () => !!scanning,
      released: () => !scanning?.hasAttribute('src'),
      resume() {
        HTMLImageElement.prototype.decode = decode;
        finish();
      },
    };
  });
  const check = page.getByRole('button', { name: 'Check links and images' });
  await check.click();
  await expect.poll(() => delayed.evaluate(scan => scan.started())).toBe(true);
  await title.fill('Revised notes');
  await expect.poll(() => delayed.evaluate(scan => scan.released())).toBe(true);
  await delayed.evaluate(scan => scan.resume());
  await expect(page.getByText(/missing link destination/)).toHaveCount(0);
  await check.click();
  await expect(page.getByText(/missing link destination/)).toBeVisible();
  await expect(page.getByText(/Checking embedded images|cannot display/)).toHaveCount(0);
});

test('reviews individual blank image descriptions across chapters and publishes the repaired EPUB', async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const book = coastalNotesWithBrokenLinks();
  book.sections[2].body = { type: 'doc', content: [
    { type: 'image_super', attrs: { src, alt: 'North shore' } },
    { type: 'paragraph', content: [
      { type: 'text', text: 'Compare ' },
      { type: 'inline_image', attrs: { src, alt: '  ' } },
    ] },
    { type: 'image_super', attrs: { src, alt: '' } },
  ] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coastal.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const check = page.getByRole('button', { name: 'Check links and images' });
  await check.click();
  const find = page.getByRole('button', { name: /^Find image/ });
  await expect(find).toHaveText(['Find image 2', 'Find image 3']);
  await expect(page.getByText('1 missing link destination.')).toBeVisible();
  await page.locator('.publish').screenshot({ path: info.outputPath('illustration-review.png') });
  for (const label of ['South shore', 'Tide levels']) {
    await find.first().click();
    await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
    await page.getByLabel('Alternative text', { exact: true }).fill(label);
    await page.getByRole('button', { name: 'Save image', exact: true }).click();
    await expect(find).toHaveCount(0);
    await check.click();
    await expect(find).toHaveCount(label === 'South shore' ? 1 : 0);
  }
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  const html = strFromU8(files['EPUB/chapter-4.xhtml']!);
  expect(html.match(/alt="[^"]*"/g)).toEqual(['alt="North shore"', 'alt="South shore"', 'alt="Tide levels"']);
});

test('repairs a missing chapter destination on an inline illustration and exports its link after reload', async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const book = coastalNotesWithBrokenLinks();
  book.sections[0].body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start' }] }] };
  const marks = [{ type: 'link', attrs: { href: '#absent' } }];
  book.sections[2].body = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'See', marks },
    { type: 'inline_image', attrs: { src, alt: 'Station map', srcset: '/old-variant.png 2x', sizes: '50vw' }, marks },
    { type: 'text', text: 'Legend', marks },
  ] }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'map.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const check = page.getByRole('button', { name: 'Check links and images' });
  const open = page.getByRole('button', { name: 'Link to chapter', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  const findings = page.getByRole('button', { name: /^Find link/ });
  await check.click();
  await expect(findings).toHaveText(['Find link · See', 'Find link · Image: Station map', 'Find link · Legend']);
  await findings.first().click();
  await open.click();
  await dialog.getByLabel('Destination').selectOption({ label: '1. North' });
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  await check.click();
  await expect(findings).toHaveText(['Find link · Image: Station map', 'Find link · Legend']);
  await findings.last().click();
  await open.click();
  await dialog.getByRole('button', { name: 'Remove link' }).click();
  await check.click();
  await expect(findings).toHaveText(['Find link · Image: Station map']);
  await findings.first().click();
  await open.click();
  await expect(dialog).toContainText('No matching chapter or bookmark');
  await expect(dialog.getByRole('button', { name: 'Remove link' })).toBeVisible();
  await dialog.getByLabel('Destination').selectOption({ label: '2. Central' });
  await dialog.screenshot({ path: info.outputPath('repair-image-link.png') });
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  const image = page.locator('.sheet a[href="#fjs-chapter-coast-1"] img');
  await expect(image).toHaveAttribute('src', src);
  await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 24;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#235e4f';
    ctx.fillRect(0, 0, 48, 24);
    return canvas.toDataURL('image/png');
  });
  const replacement = Buffer.from(data.split(',')[1], 'base64');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file', exact: true }).click();
  await (await chooser).setFiles({ name: 'updated.png', mimeType: 'image/png', buffer: replacement });
  await expect(image).toHaveAttribute('src', data);
  await page.getByLabel('Alternative text', { exact: true }).fill('Updated station map');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(image).toHaveAttribute('src', data);
  await expect(image).toHaveAttribute('alt', 'Updated station map');
  await expect(image).not.toHaveAttribute('srcset', /.+/);
  await expect(image).not.toHaveAttribute('sizes', /.+/);
  await check.click();
  await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  const html = strFromU8(files['EPUB/chapter-4.xhtml']!);
  expect(html).toContain('href="chapter-2.xhtml#fjs-chapter-coast-0">See</a>');
  expect(html).toContain('</a>Legend');
  expect(html).toMatch(/<a [^>]*href="chapter-3\.xhtml#fjs-chapter-coast-1"[^>]*><img [^>]*alt="Updated station map"/);
  const path = html.match(/<img [^>]*src="([^"]+)"/)?.[1];
  expect(Buffer.from(files['EPUB/' + path])).toEqual(replacement);
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!)).toContain('id="fjs-chapter-coast-1"');
});

test('checks links before export and repairs a formatted reference in another chapter', async ({ page }, info) => {
  const book = coastalNotesWithBrokenLinks();
  book.sections[0].body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start' }] }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coastal.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const check = page.getByRole('button', { name: 'Check links and images' });
  await check.click();
  const find = page.getByRole('button', { name: /^Find link/ });
  await expect(find).toHaveText(['Find link · South station']);
  await page.locator('.publish').screenshot({ path: info.outputPath('link-check.png') });
  await find.click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toBeFocused();
  await page.getByRole('button', { name: 'Link to chapter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  await expect(dialog).toContainText('No matching chapter or bookmark');
  await dialog.getByLabel('Destination').selectOption({ label: '2. Central' });
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  await expect(find).toHaveCount(0);
  await expect(writer).toHaveText('Map of South station');
  await expect(writer.locator('a[href="#absent"]')).toHaveCount(0);
  await expect(writer.locator('strong')).toHaveText('South');
  await check.click();
  await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await check.click();
  await expect(find).toHaveText(['Find link · South station']);
});

test('links EPUB export warnings to affected chapters and invalidates the download on edit', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coastal.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const trigger = page.getByRole('button', { name: 'Export EPUB ↓', exact: true });
  const review = page.getByRole('group', { name: 'Review these export changes' });
  const heading = review.getByRole('heading');
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(heading).toBeFocused();
  await expect(review.getByRole('button').first()).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(review.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(review).toHaveCount(0);
  await expect(trigger).toBeFocused();
  if (viewport) await page.setViewportSize(viewport);
  await page.keyboard.press('Enter');
  await expect(heading).toBeFocused();
  await review.getByRole('button', { name: 'Cancel export' }).press('Enter');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading).toBeFocused();
  const affected = review.getByRole('listitem').filter({ hasText: 'Unresolved links' });
  await expect(affected.getByRole('button', { name: /^View section/ })).toHaveText(['View section 1 · North', 'View section 3 · South']);
  await affected.getByRole('button', { name: 'Find link · South station' }).click();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveText('Map of South station');
  await page.getByRole('button', { name: 'Add or edit link', exact: true }).click();
  await expect(page.getByLabel('Link URL')).toHaveValue('#absent');
  await page.getByLabel('Link URL').fill('https://example.org/south');
  await page.getByRole('button', { name: 'Save link', exact: true }).click();
  await expect(review).toHaveCount(0);
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  await expect(affected.getByRole('button', { name: /^Find link/ })).toHaveText(['Find link · North station']);
  await affected.getByRole('button', { name: 'Find link · North station' }).click();
  await expect(editor).toHaveText('North station');
  await page.getByRole('button', { name: 'Remove link', exact: true }).click();
  await expect(review).toHaveCount(0);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  expect(strFromU8(files['EPUB/chapter-2.xhtml']!)).toContain('North station');
  expect(strFromU8(files['EPUB/chapter-2.xhtml']!)).not.toContain('#absent');
  const south = strFromU8(files['EPUB/chapter-4.xhtml']!);
  expect(south).toContain('href="https://example.org/south"');
  expect(south).toContain('href="https://example.org/map"');
  expect(south).toContain('<strong>');
  expect(south).not.toContain('#absent');
});

test('retains a chapter link at the join through merge, undo, reload and EPUB export', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'log', title: 'Estuary', author: 'Field team',
    language: 'en', description: '',
    sections: ['River', 'Delta', 'Index'].map(title => ({ id: title, title, kind: 'chapter',
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: title + ' notes' }] }] } })),
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'estuary.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await outline.getByRole('button', { name: 'Index', exact: true }).click();
  await writer.click();
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Link to chapter', exact: true }).click();
  await page.getByRole('combobox', { name: 'Destination', exact: true }).selectOption({ label: '2. Delta' });
  await page.getByRole('button', { name: 'Apply link' }).click();
  const href = (await writer.locator('a[href]').getAttribute('href'))!;
  await outline.getByRole('button', { name: 'Delta', exact: true }).click();
  const confirmation = page.waitForEvent('dialog');
  const deleting = page.getByRole('button', { name: 'Delete section' }).click();
  const warning = await confirmation;
  await warning.dismiss();
  await deleting;
  expect(warning.message()).toContain('Other sections link here');
  const merge = page.getByRole('button', { name: 'Merge with previous chapter' });
  const dialog = page.getByRole('dialog', { name: 'Merge chapters' });
  const confirm = dialog.getByRole('button', { name: 'Merge chapters' });
  await merge.click();
  await confirm.click();
  await expect(writer.locator('h2 ' + href)).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo merge' }).click();
  await expect(writer.locator(href)).toHaveCount(0);
  await merge.click();
  await dialog.getByRole('checkbox').uncheck();
  await confirm.click();
  await expect(writer.locator('p ' + href)).toHaveCount(1);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const frame = page.frameLocator('iframe');
  await frame.getByRole('link', { name: 'Index notes' }).click();
  await expect(frame.locator(href).locator('..')).toHaveText('Delta notes');
  await frame.locator('body').screenshot({ path: info.outputPath('joined-preview.png') });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const files = unzipSync(await readFile(await (await download).path()));
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!)).toContain('href="chapter-2.xhtml' + href + '"');
  const chapter = strFromU8(files['EPUB/chapter-2.xhtml']!);
  const anchor = chapter.indexOf('id="' + href.slice(1) + '"');
  expect(anchor).toBeGreaterThan(chapter.indexOf('River notes'));
  expect(anchor).toBeLessThan(chapter.indexOf('Delta notes'));

  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await outline.getByRole('button', { name: 'Index', exact: true }).click();
  await writer.locator('a[href]').click();
  await page.getByRole('button', { name: 'Link to chapter', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Link to chapter' });
  await expect(picker).toContainText('bookmark in \u201cRiver\u201d');
  await picker.screenshot({ path: info.outputPath('joined-picker.png') });
  await picker.getByRole('button', { name: 'Remove link' }).click();
  await expect(writer.locator('a[href]')).toHaveCount(0);
  await expect(writer).toHaveText('Index notes');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer.locator('a[href]')).toHaveAttribute('href', href);
});

test('merges imported chapters, undoes and publishes working cross-references in one chapter', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'report.epub', makeEPUB({ layout: '<dc:creator>Ada</dc:creator>' }));
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const titles = outline.locator('.section-link bdi');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const merge = page.getByRole('button', { name: 'Merge with previous chapter' });
  const dialog = page.getByRole('dialog', { name: 'Merge chapters' });
  const confirm = dialog.getByRole('button', { name: 'Merge chapters' });
  await outline.getByRole('button', { name: 'Method', exact: true }).click();
  await merge.click();
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await page.screenshot({ path: info.outputPath('merge.png') });
  await page.keyboard.press('Escape');
  await expect(merge).toBeFocused();
  await expect(titles).toHaveText(['Observations', 'Method']);
  await merge.click();
  await confirm.click();
  await expect(titles).toHaveText(['Observations']);
  await expect(editor.getByRole('heading')).toHaveText(['Creek discharge observations', 'Method', 'Sampling method']);
  await page.getByRole('button', { name: 'Undo merge' }).click();
  await expect(titles).toHaveText(['Observations', 'Method']);
  await expect(editor.getByRole('heading')).toHaveText(['Sampling method']);
  await merge.click();
  await dialog.getByRole('checkbox').uncheck();
  await confirm.click();
  await expect(editor.getByRole('heading')).toHaveText(['Creek discharge observations', 'Sampling method']);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(titles).toHaveText(['Observations']);
  await expect(editor.locator('strong')).toHaveText('rising discharge');
  await expect(editor.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await preview.getByRole('link', { name: 'sampling method', exact: true }).last().click();
  await expect(preview.getByRole('heading', { name: 'Sampling method', exact: true })).toBeInViewport();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const path = info.outputPath('merged.epub');
  await (await download).saveAs(path);
  const files = unzipSync(await readFile(path));
  expect(files['EPUB/chapter-3.xhtml']).toBeUndefined();
  const chapter = strFromU8(files['EPUB/chapter-2.xhtml']!);
  const target = /href="(?:chapter-2.xhtml)?#([^"]+)"[^>]*>sampling method<\/a>/u.exec(chapter)?.[1];
  expect(target).toBeTruthy();
  expect(chapter).toContain('id="' + target + '"');
  expect(chapter).toContain('Check the upstream gauge.');
});

test('keeps adjacent EPUB headings on the chapter page after a break and empty lines', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('<h2 id="conclusion">',
    '<hr style="display:none;page-break-before:always;"/><p> </p><p></p><h2>Field summary</h2><h2 id="conclusion">'));
  const bytes = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'summary.epub', bytes);
  await expect(page.locator('.section-link bdi').filter({ hasText: /^Field summary$/ })).toBeVisible();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Page layout').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page] .fountain-page-preview__body');
  const final = sheets.filter({ hasText: 'The field copy is complete.' });
  await expect(final).toContainText('Field summary');
  await expect(final).toContainText('Conclusion');
  const pages = await sheets.allTextContents();
  expect(pages.findIndex(text => text.includes('The field copy is complete.')))
    .toBe(pages.findIndex(text => text.includes('The marker stays on the right.')) + 1);
  await button('Write').click();
  const download = page.waitForEvent('download');
  await button('Export EPUB with original layout').click();
  expect(await readFile(await (await download).path())).toEqual(Buffer.from(bytes));
});

test('rebuilds linked adjacent titles in one EPUB reading file and reopens both outline entries', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('<h2 id="conclusion">',
    '<h2 id="summary">Field summary</h2><h2 id="conclusion">'));
  files['OEBPS/nav.xhtml'] = strToU8(strFromU8(files['OEBPS/nav.xhtml']!).replace('<li><a href="Text/observations.xhtml#conclusion">',
    '<li><a href="Text/observations.xhtml#summary">Field summary</a></li><li><a href="Text/observations.xhtml#conclusion">'));
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'paired.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const outline = page.locator('.section-link bdi');
  await expect(outline).toHaveCount(5);
  const titles = await outline.allTextContents();
  await button('EPUB preview').click();
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('rebuilt');
  const contents = page.getByRole('combobox', { name: 'Contents', exact: true });
  const frame = page.frameLocator('iframe[title="Published EPUB preview"]');
  for (const label of ['Field summary', 'Conclusion']) {
    await contents.selectOption({ label });
    await expect(page.locator('.section-link[aria-current] bdi')).toHaveText(label);
    await expect(frame.getByRole('heading', { name: label })).toBeVisible();
  }
  const download = page.waitForEvent('download');
  await button('Download this EPUB').click();
  const bytes = await readFile(await (await download).path());
  const archive = unzipSync(bytes);
  const nav = strFromU8(archive['EPUB/nav.xhtml']);
  const links = [...nav.matchAll(/href="(chapter-\d+\.xhtml)#([^"]+)">(Field summary|Conclusion)<\/a>/gu)];
  expect(links).toHaveLength(2);
  expect(links[0][1]).toBe(links[1][1]);
  expect(links[0][2]).not.toBe(links[1][2]);
  const shared = strFromU8(archive['EPUB/' + links[0][1]]);
  for (const link of links) expect(shared).toContain('id="' + link[2] + '"');
  await chooseEPUB(page, 'reopened.epub', bytes);
  await expect(page.locator('.manuscript-tabs button')).toHaveCount(3);
  await expect(outline).toHaveText(titles);
  await button('Conclusion').click();
  await expect(page.getByRole('article', { name: 'Conclusion' })).toContainText('The field copy is complete.');
  const original = page.waitForEvent('download');
  await button('Export EPUB with original layout').click();
  expect(await readFile(await (await original).path())).toEqual(bytes);
});

test('reviews gaps in numbered EPUB headings without silently splitting the book', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(illustratedReport());
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!)
    .replace('>Observations</h2>', '>1. Observations</h2>')
    .replace('<h2 id="conclusion">Conclusion', '<p><strong>2. High tide</strong></p><p>Upstream.</p>' +
      '<p>3. Low tide</p><p>Downstream.</p><h2 id="conclusion">4. Conclusion'));
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'numbered.epub', zipSync({ mimetype: [mimetype!, { level: 0 }], ...files }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const gaps = page.locator('.chapter-gaps');
  await button('4. Conclusion').click();
  await expect(button('4. Conclusion')).toHaveText('4. Conclusion');
  await expect(page.locator('.sheet .section-kind')).toContainText('Chapter 4');
  await button('1. Observations').click();
  await gaps.getByText('Possible chapter starts (2)').click();
  await button('2. High tide').click();
  const outline = page.locator('.section-link bdi');
  await expect(outline).toHaveCount(4);
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toBeFocused();
  await button('Start chapter here').click();
  await expect(outline).toHaveCount(5);
  await expect(gaps.locator('summary')).toHaveText('Possible chapter starts (1)');
  await expect(page.getByRole('heading', { name: '2. High tide' }).locator('strong')).toBeVisible();
  await button('Undo split').click();
  await expect(outline).toHaveCount(4);
  await expect(gaps.locator('summary')).toHaveText('Possible chapter starts (2)');
  await expect(page.locator('.sheet p strong').filter({ hasText: '2. High tide' })).toBeVisible();
});

test('starts a chapter from a styled paragraph and keeps its nested contents links', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'notes.epub', makeEPUB({
    extraMarkup: '<p style="text-align:center"><strong>Evening tide</strong></p><h3 id="dock">Dock</h3><p>At dusk.</p>',
    contents: '<nav epub:type="toc"><ol><li><a href="Text/observations.xhtml">Observations</a>'
      + '<ol><li><a href="Text/observations.xhtml#dock">Dock</a></li></ol></li>'
      + '<li><a href="Text/method.xhtml">Method</a></li></ol></nav>',
  }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const promote = page.getByRole('button', { name: 'Start chapter with this paragraph' });
  const line = editor.locator('p strong').filter({ hasText: 'Evening tide' });
  await line.click();
  await promote.click();
  await page.getByRole('button', { name: 'Undo split' }).click();
  await line.click();
  await promote.click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  const title = editor.getByRole('heading', { name: 'Evening tide' });
  await expect(title).toHaveCSS('text-align', 'center');
  await expect(title.locator('strong')).toHaveText('Evening tide');
  await page.getByLabel('Author', { exact: true }).fill('Ada');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const bytes = await readFile(await (await download).path());
  const files = unzipSync(bytes);
  const nav = strFromU8(files['EPUB/nav.xhtml']!);
  expect(nav).toMatch(/href="chapter-3.xhtml">Evening tide<\/a><ol><li><a href="chapter-3.xhtml#[^"]+">Dock<\/a>/);
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!).match(/Evening tide/g)).toHaveLength(2); // metadata and heading
  await chooseEPUB(page, 'published.epub', bytes);
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Evening tide', exact: true }).click();
  await expect(title).toHaveCount(1);
  await expect(editor).toContainText('At dusk.');
});

test('resumes the same passage across chapter splits, merges, undo and reload', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'River.md', mimeType: 'text/markdown', buffer: Buffer.from('# Journey\n\nForestRiver'),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await editor.locator('p').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('bank');
  const split = async () => {
    await editor.locator('p').click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await button('Split chapter at cursor').click();
    await expect(editor.locator('p')).toHaveText('Riverbank');
  };
  const resume = async (offset: number) => {
    await button('Last edit').click();
    await expect(editor).toBeFocused();
    await expect.poll(() => editor.evaluate(element => {
      const selection = element.ownerDocument.getSelection();
      return [selection?.anchorNode?.textContent, selection?.anchorOffset];
    })).toEqual([offset === 9 ? 'Riverbank' : 'ForestRiverbank', offset]);
  };
  await split();
  await resume(9);
  await button('Undo split').click();
  await resume(15);
  await split();
  const merge = async () => {
    await button('Merge with previous chapter').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Merge chapters' }).click();
    await expect(editor.locator('p')).toHaveText(['Forest', 'Riverbank']);
  };
  await merge();
  await resume(9);
  await button('Undo merge').click();
  await resume(9);
  await merge();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await resume(9);
  await page.keyboard.insertText(' at dusk');
  await expect(editor.locator('p')).toHaveText(['Forest', 'Riverbank at dusk']);
});

test('splits a formatted chapter at the caret, restores it, and keeps both halves after reload', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'draft', title: 'Journey', author: 'Ada', language: 'en', description: '',
    sections: [{ id: 'one', kind: 'chapter', title: 'Island', body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'ForestRiver', marks: [{ type: 'strong' }] }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Shore' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'The tide rose.' }] },
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'journey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const titles = outline.locator('.section-link bdi');
  const split = page.getByRole('button', { name: 'Split chapter at cursor' });
  const cut = async () => {
    await editor.locator('strong').click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await split.click();
    await expect(titles).toHaveText(['Island', 'Chapter 2']);
    await expect(editor.locator('strong')).toHaveText('River');
    await expect(editor.getByRole('heading')).toHaveText('Shore');
  };
  await cut();
  await page.getByRole('button', { name: 'Undo split' }).click();
  await expect(titles).toHaveText(['Island']);
  await expect(editor.locator('strong')).toHaveText('ForestRiver');
  await cut();
  await page.getByLabel('Section title', { exact: true }).fill('River');
  await expect(page.getByRole('button', { name: 'Undo split' })).toHaveCount(0);
  await editor.getByRole('heading').click();
  await page.keyboard.press('Home');
  await split.click();
  await expect(titles).toHaveText(['Island', 'River', 'Shore']);
  await expect(editor.getByRole('heading')).toHaveText('Shore');
  await expect(editor.locator('p')).toHaveText('The tide rose.');
  await page.screenshot({ path: info.outputPath('split.png') });
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(titles).toHaveText(['Island', 'River', 'Shore']);
  for (const [title, text] of [['Island', 'Forest'], ['River', 'River']]) {
    await outline.getByRole('button', { name: title, exact: true }).click();
    await expect(editor).toHaveText(text);
    await expect(editor.locator('strong')).toHaveText(text);
  }
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const path = info.outputPath('split.epub');
  await (await download).saveAs(path);
  const files = unzipSync(await readFile(path));
  expect(strFromU8(files['EPUB/chapter-2.xhtml']!)).toContain('<strong>Forest</strong>');
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!)).toContain('<strong>River</strong>');
  expect(strFromU8(files['EPUB/chapter-4.xhtml']!).match(/>Shore<\/h/g)).toHaveLength(1);
});

test('moves chapters by position and drag while retaining the active editor and exported reading order', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('book-studio.html');
  const names = ['Preface', 'Forest', 'River', 'Mountain', 'Coast', 'Island'];
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'journey', title: 'Journey', author: 'Ada', language: 'en', description: '',
    sections: names.map((title, i) => ({
      id: 's' + i, title, kind: i ? 'chapter' : 'front',
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: title + ' notes.' }] }] },
    })),
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'journey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const chapter = (name: string) => outline.getByRole('button', { name, exact: true });
  const titles = outline.locator('.section-link bdi');
  await chapter('Island').click();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Keep me.');
  const position = page.getByLabel(/^Chapter position/);
  await page.setViewportSize({ width: 390, height: 844 });
  await position.fill('6');
  await expect(page.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
  await position.fill('2');
  await expect(page.locator('.section-position small')).toContainText('Before “River”');
  await position.press('Enter');
  await expect(position).toHaveAttribute('placeholder', '2');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(titles).toHaveText(['Preface', 'Forest', 'Island', 'River', 'Mountain', 'Coast']);
  await expect(chapter('Island')).toHaveAttribute('aria-current', 'page');
  await chapter('Forest').dragTo(chapter('Mountain'), { targetPosition: { x: 12, y: 26 } });
  const reordered = ['Preface', 'Island', 'River', 'Mountain', 'Forest', 'Coast'];
  await expect(titles).toHaveText(reordered);
  await chapter('Coast').dragTo(chapter('Preface'));
  await expect(titles).toHaveText(reordered);
  await expect(editor).toHaveText('Island notes. Keep me.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveText('Island notes.');
  await expect(titles).toHaveText(reordered);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(titles).toHaveText(reordered);
  await expect(chapter('Island')).toHaveAttribute('aria-current', 'page');
  await position.fill('5');
  await expect(page.locator('.section-position small')).toContainText('After “Coast”');
  await page.screenshot({ path: info.outputPath('move-chapter.png') });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const files = unzipSync(await readFile(await (await download).path()));
  for (const [index, name] of reordered.entries()) {
    const file = 'EPUB/chapter-' + (index + 2) + '.xhtml';
    expect(strFromU8(files[file])).toContain(name + ' notes.');
  }
  await chooseEPUB(page, 'journey.epub', await readFile(await (await download).path()));
  await expect(page.getByRole('button', { name: 'Export EPUB with original layout', exact: true })).toBeVisible();
  await chapter('River').click();
  await page.getByRole('button', { name: 'Move up', exact: true }).click();
  const finalOrder = ['Preface', 'River', 'Island', 'Mountain', 'Forest', 'Coast'];
  await expect(titles).toHaveText(finalOrder);
  const original = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const path = info.outputPath('journey-reordered.epub');
  await (await original).saveAs(path);
  const edition = await readFile(path);
  const archive = unzipSync(edition);
  for (const [file, data] of Object.entries(files)) {
    if (file !== 'EPUB/package.opf' && file !== 'EPUB/nav.xhtml') expect(archive[file]).toEqual(data);
  }
  const nav = strFromU8(archive['EPUB/nav.xhtml']!);
  expect(nav).toContain('href="chapter-4.xhtml">Start of text</a>');
  await chooseEPUB(page, 'journey-reordered.epub', edition);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Journey', exact: true })).toHaveCount(3);
  await expect(titles).toHaveText(finalOrder);
  await chapter('River').click();
  await expect(editor.getByRole('heading', { name: 'River', exact: true })).toBeVisible();
  await expect(editor.locator('p')).toHaveText(['River notes.']);
  await expect(position).toHaveAttribute('placeholder', '1');
  await page.screenshot({ path: info.outputPath('reordered-studio.png') });
});

test('moves a publisher chapter and reopens the original layout with working contents', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const contents = pairedContents.replace('</a><ol>', '</a></li>').replace('</li></ol></li>', '</li>');
  const input = makeLegacyEPUB({ modern: true, contents });
  await chooseEPUB(page, 'report.epub', input);
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await outline.getByRole('button', { name: 'Method', exact: true }).click();
  await page.getByRole('button', { name: 'Move up', exact: true }).click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(outline.getByRole('button', { name: 'Method', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const path = info.outputPath('moved.epub');
  await (await download).saveAs(path);
  const bytes = await readFile(path);
  const files = unzipSync(bytes), original = unzipSync(input);
  for (const chapter of [firstChapter, secondChapter]) expect(files[chapter]).toEqual(original[chapter]);
  await chooseEPUB(page, 'moved.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const links = preview.getByRole('navigation', { name: 'Contents' }).getByRole('link');
  await expect(links).toHaveText(['Field procedure', 'Field observations', 'Readings & trend']);
  await links.first().click();
  await expect(preview.getByRole('heading', { name: 'Sampling method', exact: true })).toBeInViewport();
  await links.last().click();
  await expect(preview.getByRole('heading', { name: 'Readings and trend', exact: true })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('reopened.png') });
});

test('follows a renamed split heading in imported contents through EPUB export and reopen', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'survey.epub', makeEPUB({
    layout: '<dc:creator>Field team</dc:creator>',
    extraMarkup: '<h2 id="survey">Survey details</h2><p>High water.</p>',
    contents: '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="Text/observations.xhtml">Observations</a>' +
      '<ol><li><a href="Text/observations.xhtml#survey">Survey details</a></li>' +
      '<li><a href="Text/observations.xhtml#survey">Gauge notes</a></li></ol></li>' +
      '<li><a href="Text/method.xhtml">Field procedure</a></li></ol></nav>',
  }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('Survey details', { exact: true }).click();
  await page.getByRole('button', { name: 'Start chapter with this paragraph' }).click();
  await expect(editor.locator('h2')).toHaveText('Survey details');
  await editor.locator('h2').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' revisited');
  await expect(page.locator('.section-link[aria-current="page"] bdi')).toHaveText('Survey details revisited');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  const check = async () => {
    await page.getByRole('button', { name: 'Book preview', exact: true }).click();
    const frame = page.frameLocator('iframe[title="Manuscript reading preview"]');
    const contents = frame.getByRole('navigation', { name: 'Contents' });
    await expect(contents.getByRole('link')).toHaveText(['Observations', 'Survey details revisited', 'Gauge notes', 'Field procedure']);
    await contents.screenshot({ path: info.outputPath('renamed-contents.png') });
    await contents.getByRole('link', { name: 'Survey details revisited' }).click();
    await expect(frame.getByRole('heading', { name: 'Survey details revisited' })).toBeInViewport();
  };
  await check();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const path = info.outputPath('revised-survey.epub');
  await (await pending).saveAs(path);
  const bytes = await readFile(path);
  const files = unzipSync(bytes);
  const link = strFromU8(files['EPUB/nav.xhtml']!).match(/href="(chapter-\d+\.xhtml)#([^"]+)">Survey details revisited/u);
  expect(link).toBeTruthy();
  expect(strFromU8(files['EPUB/' + link![1]]!)).toContain('id="' + link![2] + '"');
  await chooseEPUB(page, 'revised-survey.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await check();
});

test('keeps imported contents links in spine order when a nested chapter moves before its parent', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const source = makeEPUB({ layout: '<dc:creator>Field team</dc:creator>', extraMarkup: '<h2 id="survey">Survey details</h2>',
    contents: `<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="Text/observations.xhtml">Observations</a>
      <ol><li><a href="Text/observations.xhtml#survey">Survey details</a></li>
        <li><a href="Text/method.xhtml#procedure">Field procedure</a></li></ol></li></ol></nav>` });
  await chooseEPUB(page, 'nested-chapters.epub', source);
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Method', exact: true }).click();
  await page.getByRole('button', { name: 'Move up', exact: true }).click();

  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const contents = preview.getByRole('navigation', { name: 'Contents' });
  const checkOrder = async () => {
    await page.getByRole('button', { name: 'Book preview', exact: true }).click();
    await expect(contents.getByRole('link')).toHaveText(['Field procedure', 'Observations', 'Survey details']);
    await expect(contents.locator('ol ol a')).toHaveText('Survey details');
    await contents.getByRole('link', { name: 'Field procedure', exact: true }).click();
    await expect(preview.getByRole('heading', { name: 'Sampling method', exact: true })).toBeInViewport();
  };
  await checkOrder();
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('Some nested contents entries moved to a higher level to follow the reading order.');
  await review.getByRole('button', { name: 'Cancel export' }).click();
  await expect(review).toHaveCount(0);
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const download = page.waitForEvent('download');
  await review.getByRole('button', { name: 'Download with these changes' }).click();
  const path = info.outputPath('reordered-chapters.epub');
  await (await download).saveAs(path);
  const bytes = await readFile(path);
  const nav = strFromU8(unzipSync(bytes)['EPUB/nav.xhtml']!);
  expect([...nav.matchAll(/href="chapter-(\d+)\.xhtml#[^"]+">([^<]+)/gu)].map(match => match.slice(1))).toEqual([
    ['2', 'Field procedure'], ['3', 'Observations'], ['3', 'Survey details'],
  ]);
  await chooseEPUB(page, 'reordered-chapters.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await checkOrder();
});

test('imports publisher spacing and indents as editable values matching the source XHTML', async ({ page, context }, info) => {
  const files = unzipSync(makeEPUB({ extraMarkup: '<p class="verse" style="margin-left:1pt;margin-inline-start:24px">Evening on the river.</p>' }));
  files['OEBPS/book.opf'] = strToU8(strFromU8(files['OEBPS/book.opf']!).replace('</manifest>',
    '<item id="verse" href="verse.css" media-type="text/css"/></manifest>'));
  files['OEBPS/verse.css'] = strToU8('.verse{margin:3pt 6pt 9pt;margin-inline-end:12pt!important}');
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
    '<link rel="stylesheet" href="../verse.css"/><style>.verse{margin-block-start:8px}</style></head>'));
  const reader = await context.newPage();
  const margins = (paragraph: Locator) => paragraph.evaluate(el => {
    const css = getComputedStyle(el);
    return [css.marginTop, css.marginRight, css.marginBottom, css.marginLeft];
  });
  await openEPUBChapter(reader, files);
  const expected = await margins(reader.locator('.verse'));
  expect(expected).toEqual(['8px', '16px', '12px', '24px']);
  await reader.close();
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'verses.epub', zipSync(files, { level: 0 }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const paragraph = editor.locator('p').filter({ hasText: 'Evening on the river.' });
  await paragraph.click();
  expect(await margins(paragraph)).toEqual(expected);
  await page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Paragraph spacing and indents' });
  await expect(dialog.getByLabel('Space before (pt)')).toHaveValue('6');
  await expect(dialog.getByLabel('Space after (pt)')).toHaveValue('9');
  await expect(dialog.getByLabel('Start indent (pt)')).toHaveValue('18');
  await expect(dialog.getByLabel('End indent (pt)')).toHaveValue('12');
  await dialog.screenshot({ path: info.outputPath('publisher-margins.png') });
  await dialog.getByLabel('Space before (pt)').fill('15');
  await dialog.getByLabel('Space after (pt)').fill('0');
  await dialog.getByRole('button', { name: 'Apply spacing' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const output = unzipSync(await readFile(await (await download).path()));
  const proof = await context.newPage();
  await openEPUBChapter(proof, output);
  const verse = proof.locator('.verse');
  expect(await margins(verse)).toEqual(['20px', '16px', '0px', '24px']);
  await expect(verse).toHaveCSS('padding-top', '0px');
  await expect(verse).toHaveCSS('padding-bottom', '0px');
  await proof.close();
});

test('reviews an empty chapter and writes in it without changing its title', async ({ page }, info) => {
  const book = coastalNotesWithBrokenLinks();
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  book.sections[0].body = { type: 'doc', content: [paragraph('At sunrise.')] };
  book.sections[1].body = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Central' }] },
    paragraph(''), { type: 'page_break' },
  ] };
  book.sections[1].titleFromHeading = true;
  book.sections[2].kind = 'back';
  book.sections[2].body = { type: 'doc', content: [paragraph('')] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Coast.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toHaveText('At sunrise.');
  const check = page.getByRole('button', { name: 'Check links and images' });
  await check.click();
  const review = page.getByRole('list', { name: 'Empty chapters' });
  await expect(review.getByRole('button')).toHaveText(['Review chapter · Central']);
  await page.locator('.publish .export-review').first().screenshot({ path: info.outputPath('empty.png') });
  await review.getByRole('button').click();
  await expect(writer).toBeFocused();
  await page.keyboard.insertText('At noon.');
  await expect(writer.locator('h1')).toHaveText('Central');
  await expect(writer.locator('p').first()).toHaveText('At noon.');
  await expect(review).toHaveCount(0);
  await check.click();
  await expect(review).toHaveCount(0);
  await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
});

test('keeps Last edit through book replacements, batch undo and reload', async ({ page }) => {
  await page.goto('book-studio.html');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await writer.fill('Rose met Rose by the sea.');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.insertText(' at dawn');
  await expect(writer).toHaveText('Rose met Rose by the sea at dawn.');
  await button('Find in book').click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const replace = async () => {
    await search.getByLabel('Search manuscript').fill('Rose');
    await search.getByRole('button', { name: 'Replace in book…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Replace in book' });
    await dialog.getByLabel('Replace with').fill('Rosalind');
    await dialog.getByRole('button', { name: 'Review changes' }).click();
    await dialog.getByRole('button', { name: 'Replace all' }).click();
    await expect(writer).toHaveText('Rosalind met Rosalind by the sea at dawn.');
  };
  await replace();
  await button('Undo replacements').click();
  await button('Last edit').click();
  await expect.poll(() => page.evaluate(() => getSelection()?.focusOffset)).toBe('Rose met Rose by the sea at dawn'.length);
  await replace();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Last edit').click();
  await expect(writer).toBeFocused();
  await page.keyboard.insertText(' today');
  await expect(writer).toHaveText('Rosalind met Rosalind by the sea at dawn today.');
});

test('resumes a saved text edit in a fresh tab without exporting the position', async ({ page, context }, info) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'log', title: 'Night crossings', author: 'Field team',
    language: 'en', description: '',
    sections: ['North', 'South'].map(title => ({ id: title, title, kind: 'chapter',
      body: { type: 'doc', content: ['Wind', 'Tide'].map(text => ({
        type: 'paragraph', content: [{ type: 'text', text }],
      })) } })),
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'log.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await outline.getByRole('button', { name: 'South', exact: true }).click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.locator('p').nth(1).click();
  await page.keyboard.press('Home');
  await page.keyboard.insertText('High ');
  await expect(writer.locator('p').nth(1)).toHaveText('High Tide');
  await page.getByLabel('Author', { exact: true }).fill('River team');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await outline.getByRole('button', { name: 'North', exact: true }).click();
  await expect(writer.locator('p').nth(1)).toHaveText('Tide');
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('book-studio.html');
  const restored = reopened.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(restored.locator('p').nth(1)).toHaveText('High Tide');
  await expect(restored).not.toBeFocused();
  await reopened.getByRole('navigation', { name: 'Manuscript sections' })
    .getByRole('button', { name: 'North', exact: true }).click();
  await reopened.getByRole('button', { name: 'Last edit', exact: true }).click();
  await expect(restored).toBeFocused();
  await reopened.keyboard.insertText('spring ');
  await expect(restored.locator('p').nth(1)).toHaveText('High spring Tide');
  await reopened.locator('.mode-bar').screenshot({ path: info.outputPath('last-edit.png') });
  const download = reopened.waitForEvent('download');
  await reopened.getByRole('button', { name: 'Save project file' }).click();
  const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(saved).not.toHaveProperty('lastEdit');
  expect(saved.sections[0].body.content[1].content[0].text).toBe('Tide');
  expect(saved.sections[1].body.content[1].content[0].text).toBe('High spring Tide');

  // A stale position must never prevent the manuscript itself from opening.
  await expect(reopened.locator('.save-state')).toHaveText('Saved locally');
  await reopened.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('books', 'readwrite');
      const store = tx.objectStore('books');
      const read = store.get(localStorage.getItem('book-studio-current')!);
      read.onsuccess = () => store.put({ ...read.result, lastEdit: { section: 'South', path: [1, 0], offset: 9999 } });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  }));
  await reopened.reload();
  await expect(restored.locator('p').nth(1)).toHaveText('High spring Tide');
  await expect(reopened.getByRole('button', { name: 'Last edit', exact: true })).toHaveCount(0);
});

test('carries a backward print selection across marks to the right repeated phrase in Write', async ({ page }, info) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'log', title: 'Coastal log', author: 'Field team',
    language: 'en', description: '', printSize: 'a5',
    sections: [{ id: 'shore', kind: 'chapter', title: 'Shore', omitTitle: true, body: { type: 'doc', content: [
      { type: 'paragraph', content: [
        { type: 'text', text: 'Morning high tide. ' },
        { type: 'text', text: 'Evening high ', marks: [{ type: 'strong' }] },
        { type: 'text', text: 'tide again.', marks: [{ type: 'em' }] },
      ] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Clouds gather.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Next observation.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Low' }, { type: 'hard_break' }, { type: 'text', text: 'water' }] },
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'log.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheet = frame.locator('[data-fountain-page="3"]');
  const edit = page.getByRole('button', { name: 'Edit selection', exact: true });
  await expect(edit).toBeEnabled();
  await sheet.evaluate(root => root.ownerDocument.getSelection()!.setBaseAndExtent(
    root.querySelector('strong')!.firstChild!, 8, root.querySelector('p:last-child span:last-child')!.firstChild!, 4));
  await edit.click();
  await expect(page.getByText(/Select text within one paragraph/)).toBeVisible();
  await sheet.evaluate(root => root.ownerDocument.getSelection()!.setBaseAndExtent(
    root.querySelector('em')!.firstChild!, 4, root.querySelector('strong')!.firstChild!, 8));
  await edit.click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toBeFocused();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('high tide');
  await writer.screenshot({ path: info.outputPath('selected-phrase.png') });
  await page.keyboard.insertText('low tide');
  await expect(writer.locator('p').first()).toHaveText('Morning high tide. Evening low tide again.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer.locator('strong')).toHaveText('Evening high ');
  await expect(writer.locator('em')).toHaveText('tide again.');

  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await expect(edit).toBeEnabled();
  await sheet.evaluate(root => root.ownerDocument.getSelection()!.setBaseAndExtent(
    root.querySelectorAll('p[data-edit-block]')[2].querySelector('span')!.firstChild!, 4,
    root.querySelector('strong')!.firstChild!, 8));
  await edit.click();
  await expect(writer).toBeFocused();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().replace(/\s+/g, ' '))).toBe('high tide again. Clouds gather. Next');
  await expect(page.locator('.sheet .manuscript-count')).toContainText('6 selected');
  await writer.screenshot({ path: info.outputPath('selected-paragraphs.png') });
  await page.keyboard.insertText('low tide. Last');
  await expect(writer.locator('p').first()).toHaveText('Morning high tide. Evening low tide. Last observation.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer.locator('em')).toHaveText('tide again.');
  await expect(writer.locator('p').nth(1)).toHaveText('Clouds gather.');
  await expect(writer.locator('p').nth(2)).toHaveText('Next observation.');
});

test('returns from selected quote, list and table text without editing a neighbour', async ({ page }, info) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('book-studio.html');
  const paragraph = () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Water level' }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'gauge', title: 'Gauge notebook', author: 'Survey team',
    language: 'en', description: '', printSize: 'a5',
    sections: [{ id: 'river', kind: 'chapter', title: 'Readings', body: { type: 'doc', content: [
      paragraph(),
      { type: 'blockquote', content: [paragraph(), paragraph()] },
      { type: 'bullet_list', content: [1, 2].map(() => ({ type: 'list_item', content: [paragraph()] })) },
      { type: 'table', content: [1, 2].map(() => ({ type: 'table_row', content: [1, 2].map(() =>
        ({ type: 'table_cell', content: [paragraph()] })) })) },
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'gauge.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheet = frame.locator('[data-fountain-page="3"]');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const edit = page.getByRole('button', { name: 'Edit paragraph' });
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async (text: string) => { document.body.dataset.copied = text; },
  } }));
  for (const [selector, label] of [['blockquote p', 'Quote'], ['li p', 'List'], ['td p', 'Table']]) {
    await page.getByRole('button', { name: 'Page layout', exact: true }).click();
    await expect(edit).toBeEnabled();
    if (label === 'Quote') {
      await sheet.getByText('Readings', { exact: true }).dblclick({ position: { x: 25, y: 15 } });
      await edit.click();
      await expect(page.getByText(/This selection has no editable paragraph/)).toBeVisible();
    }
    await sheet.locator(selector).last().dblclick({ position: { x: 25, y: 10 } });
    const selected = await sheet.evaluate(root => root.ownerDocument.getSelection()!.toString());
    expect(selected.trim()).toBe('Water');
    await page.evaluate(() => { delete document.body.dataset.copied; });
    await page.getByRole('button', { name: 'Copy text', exact: true }).click();
    await expect(page.locator('body')).toHaveAttribute('data-copied', selected);
    await edit.click();
    await expect(writer).toBeFocused();
    await page.keyboard.insertText(label + ' ');
    await expect(writer.locator(selector).last()).toHaveText(label + ' Water level');
    await expect(writer.locator(selector).first()).toHaveText('Water level');
    await expect(writer.locator('p').first()).toHaveText('Water level');
  }
  await writer.screenshot({ path: info.outputPath('nested-text.png') });
});

test('edits the chosen repeated paragraph from printed and live pages', async ({ page }, info) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('book-studio.html');
  const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'The tide turns.' }] };
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'tides', title: 'Tide diary', author: 'Field team',
    language: 'en', description: '', printSize: 'a5',
    sections: [
      { id: 'day', kind: 'chapter', title: 'Day', body: { type: 'doc', content: [paragraph] } },
      { id: 'night', kind: 'chapter', title: 'Night', omitTitle: true,
        body: { type: 'doc', content: [paragraph, { type: 'page_break' }, paragraph, paragraph] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'tides.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const last = frame.locator('[data-fountain-page="5"] p').filter({ hasText: 'The tide turns.' });
  await expect(last).toHaveCount(2);
  await last.last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('edit-print.png') });
  await last.last().dblclick({ position: { x: 25, y: 10 } });
  const edit = page.getByRole('button', { name: 'Edit paragraph' });
  await edit.click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toBeFocused();
  await page.keyboard.insertText('Late. ');
  const lines = writer.locator('p').filter({ hasText: 'The tide turns.' });
  await expect(lines).toHaveText(['The tide turns.', 'The tide turns.', 'Late. The tide turns.']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(lines.last()).toHaveText('The tide turns.');
  await page.getByRole('button', { name: 'Show pages', exact: true }).click();
  await frame.locator('[data-fountain-page="4"]').scrollIntoViewIfNeeded();
  await expect(edit).toBeEnabled();
  await edit.press('Enter');
  await expect(writer).toBeFocused();
  await page.keyboard.insertText('Early. ');
  await expect(lines).toHaveText(['Early. The tide turns.', 'The tide turns.', 'The tide turns.']);
});

test('edits visible text across two sheets of the same paragraph without copying hidden lines', async ({ page }, info) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  await page.goto('book-studio.html');
  const source = Array.from({ length: 450 }, (_, i) => 'Reading' + i).join(' ');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.click();
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.insertText(source);
  await expect(writer.locator('strong')).toHaveText(source);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const clips = frame.locator('[data-fountain-page] .fountain-page-preview__clip > p[data-edit-block]');
  await expect(clips.nth(1)).toBeAttached();
  const edit = page.getByRole('button', { name: 'Edit selection', exact: true });
  await expect(edit).toBeEnabled();
  // The opening word of the second clone is hidden above its sheet.
  await clips.evaluateAll(([a, b]) => a.ownerDocument.getSelection()!.setBaseAndExtent(
    a.querySelector('strong')!.firstChild!, 0, b.querySelector('strong')!.firstChild!, 7));
  await edit.click();
  await expect(page.getByText(/Select text within one paragraph/)).toBeVisible();
  const [from, to] = await clips.evaluateAll(([a, b]) => {
    const visibleWords = (block: Element) => {
      const text = block.querySelector('strong')!.firstChild!;
      const bounds = block.parentElement!.getBoundingClientRect();
      const probe = block.ownerDocument.createRange();
      const words = [...text.textContent!.matchAll(/Reading\d+/g)].filter(match => {
        probe.setStart(text, match.index!);
        probe.setEnd(text, match.index! + match[0].length);
        const rect = probe.getBoundingClientRect();
        const center = rect.top + rect.height / 2;
        return center >= bounds.top && center < bounds.bottom;
      });
      return { text, words };
    };
    const left = visibleWords(a), right = visibleWords(b);
    const start = left.words.at(-2)!.index!, end = right.words[1].index! + right.words[1][0].length;
    a.ownerDocument.getSelection()!.setBaseAndExtent(right.text, end, left.text, start);
    return [start, end];
  });
  expect(source.slice(from, to).split(' ')).toHaveLength(4);
  if (info.project.name === 'chromium' || info.project.name === 'firefox') {
    if (info.project.name === 'chromium') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.evaluate(() => navigator.clipboard.writeText('before copy'));
      await page.getByRole('button', { name: 'Copy text', exact: true }).click();
      await expect(page.getByText(/Selected text copied/)).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source.slice(from, to));
    }
    await clips.first().evaluate(node => node.ownerDocument.defaultView!.focus());
    await page.keyboard.press('ControlOrMeta+c');
    const external = await page.evaluateHandle(() => document.body.appendChild(document.createElement('textarea')));
    await external.evaluate(node => node.focus());
    await page.keyboard.press('ControlOrMeta+v');
    const pasted = await external.evaluate(node => { node.remove(); return node.value; });
    expect(pasted.length).toBe(to - from);
    expect(pasted).toBe(source.slice(from, to));
    const rich = await page.evaluateHandle(() => {
      const node = document.createElement('div');
      node.contentEditable = 'true';
      return document.body.appendChild(node);
    });
    await rich.evaluate(node => node.focus());
    await page.keyboard.press('ControlOrMeta+v');
    const copied = await rich.evaluate(node => {
      const result = { text: node.textContent, bold: node.querySelector('strong,b')?.textContent };
      node.remove();
      return result;
    });
    expect(copied).toEqual({ text: source.slice(from, to), bold: source.slice(from, to) });
  }
  await edit.click();
  await expect(writer).toBeFocused();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(source.slice(from, to));
  await expect.poll(() => page.evaluate(() => {
    const rect = getSelection()!.getRangeAt(0).getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight + 1;
  })).toBe(true);
  await page.screenshot({ path: info.outputPath('across-sheets.png') });
  await page.keyboard.insertText('Corrected');
  await expect(writer.locator('p').first()).toHaveText(source.slice(0, from) + 'Corrected' + source.slice(to));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer.locator('p').first()).toHaveText(source);
  if (info.project.name === 'chromium' || info.project.name === 'firefox') {
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await writer.click();
    await page.keyboard.insertText('Before  after');
    await page.keyboard.press('Home');
    for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ControlOrMeta+v');
    const checkPaste = async () => {
      await expect(writer.locator('p')).toHaveText(['Before ' + source.slice(from, to) + ' after']);
      await expect(writer.locator('strong')).toHaveText(source.slice(from, to));
    };
    await checkPaste();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(writer.locator('p')).toHaveText(['Before  after']);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.locator('.save-state')).toHaveText('Saved locally');
    await page.reload();
    await checkPaste();
    await writer.screenshot({ path: info.outputPath('pasted-passage.png') });
  }
});

test('copies only selected text and column positions through merged print cells', async ({ page, browserName }) => {
  const cell = (text: string, colspan = 1, rowspan = 1) => ({
    type: 'table_cell', attrs: { colspan, rowspan },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const rows = [
    [cell('Outside selection', 2, 3), cell('Above'), cell('Above')],
    [cell('Only alpha'), cell('Beta')],
    [cell('Merged', 2)],
    [cell('Rising', 1, 2), cell('End point'), cell('Hidden'), cell('Hidden')],
    [cell('Below'), cell('Below'), cell('Below')],
  ];
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'survey', title: 'Survey', author: 'Team',
    language: 'en', description: '',
    sections: [{ id: 'data', kind: 'chapter', title: 'Data', body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Survey notes' }] },
      { type: 'table', content: rows.map(content => ({ type: 'table_row', content })) },
    ] } }],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'survey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Page layout').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const table = frame.locator('[data-fountain-page] table');
  await expect(table.locator('tr')).toHaveCount(5);
  await table.evaluate(element => {
    const text = (row: number, column: number) =>
      (element as HTMLTableElement).rows[row].cells[column].querySelector('.book-print-text-run')!.firstChild!;
    element.ownerDocument.defaultView!.focus();
    element.ownerDocument.getSelection()!.setBaseAndExtent(text(1, 0), 5, text(3, 1), 3);
  });
  const expected = '\t\talpha\tBeta\n\t\tMerged\t\nRising\tEnd\t\t';
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.keyboard.press('ControlOrMeta+c');
    const cells = await page.evaluate(async () => {
      const html = await (await (await navigator.clipboard.read())[0].getType('text/html')).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return Array.from(doc.querySelectorAll('td'), td => [td.textContent, td.colSpan, td.rowSpan]);
    });
    expect(cells).toEqual([
      ['', 2, 2], ['alpha', 1, 1], ['Beta', 1, 1],
      ['Merged', 2, 1],
      ['Rising', 1, 1], ['End', 1, 1], ['', 1, 1], ['', 1, 1],
    ]);
  }
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async (text: string) => { document.body.dataset.copied = text; },
  } }));
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', expected);
  if (browserName === 'chromium') {
    await button('Write').click();
    const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
    await writer.getByText('Survey notes', { exact: true }).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(writer.locator('tr')).toHaveCount(3);
    await expect(writer.locator('td')).toHaveText(['', 'alpha', 'Beta', 'Merged', 'Rising', 'End', '', '']);
    await expect(writer.locator('td').first()).toHaveAttribute('colspan', '2');
    await expect(writer.locator('td').first()).toHaveAttribute('rowspan', '2');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(writer.locator('tr')).toHaveCount(5);
    await expect(writer).toContainText('Outside selection');
  }
});

test('copies from a quote into a list across a printed page break', async ({ page, browserName }) => {
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'extract', title: 'Extract', author: 'Team',
    language: 'en', description: '',
    sections: [{ id: 'walk', kind: 'chapter', title: 'Walk', body: { type: 'doc', content: [
      { type: 'blockquote', content: [paragraph('Skip this'), paragraph('Start here')] },
      { type: 'page_break' },
      { type: 'bullet_list', content: ['First', 'Last word', 'Outside'].map(text => ({ type: 'list_item', content: [paragraph(text)] })) },
      { type: 'ordered_list', attrs: { start: 6 }, content: ['Skip', 'Take two', 'Third item'].map(text => ({ type: 'list_item', content: [paragraph(text)] })) },
      { type: 'table', content: [{ type: 'table_row', content: [
        { type: 'table_cell', attrs: { colspan: 2 }, content: [paragraph('Route')] },
        { type: 'table_cell', content: [paragraph('Length')] },
      ] }] },
      { type: 'image_super', attrs: { alt: 'Path through trees', caption: 'Figure 1. Forest trail',
        src: 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64') } },
    ] } }],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'extract.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const output = page.frameLocator('iframe[title="Manuscript page layout"]').locator('#book-page-output');
  await expect(output.locator('[data-fountain-page] blockquote p').nth(1)).toBeAttached();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async (text: string) => { document.body.dataset.copied = text; },
  } }));
  await output.evaluate(root => {
    const point = (selector: string) => root.querySelectorAll('[data-fountain-page] ' + selector)[1].querySelector('span')!.firstChild!;
    root.ownerDocument.getSelection()!.setBaseAndExtent(point('ul li p'), 4, point('blockquote p'), 6);
  });
  await page.getByRole('button', { name: 'Copy text', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', '> here\n- First\n- Last');
  await output.locator('[data-fountain-page] blockquote p').first().click();
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Copy text', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', [
    'Extract', 'Team', 'Contents', 'Walk', 'Walk', '> Skip this\n> Start here',
    '- First\n- Last word\n- Outside', '6. Skip\n7. Take two\n8. Third item', 'Route\t\tLength',
    '[Image: Path through trees]\nFigure 1. Forest trail',
  ].join('\n\n'));
  if (browserName === 'webkit' && process.platform === 'win32') return;
  const copied = await output.evaluate(root => {
    const items = root.querySelectorAll('[data-fountain-page] ol li p span');
    const doc = root.ownerDocument;
    doc.getSelection()!.setBaseAndExtent(items[1].firstChild!, 5, items[2].firstChild!, 5);
    const data = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    doc.dispatchEvent(event);
    const list = new DOMParser().parseFromString(data.getData('text/html'), 'text/html').querySelector('ol');
    return { text: data.getData('text/plain'), start: list?.start, items: Array.from(list?.children ?? [], li => li.textContent) };
  });
  expect(copied).toEqual({ text: '7. two\n8. Third', start: 7, items: ['two', 'Third'] });
});

test('copies across chapter headings in reverse and pastes a split table and image once', async ({ page, browserName }) => {
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const rows = Array.from({ length: 44 }, (_, index) => ['Site ' + index, 'Count ' + (index + 1)]);
  const table = { type: 'table', content: rows.map((row, index) => ({ type: 'table_row', attrs: { repeatHeader: index === 0 }, content: row.map(text =>
    ({ type: 'table_cell', content: [paragraph(text)] })) })) };
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'islands', title: 'Islands', author: 'Team',
    language: 'en', description: '',
    sections: [
      { id: 'east', kind: 'chapter', title: 'East', body: { type: 'doc', content: [paragraph('Leaving port.')] } },
      { id: 'west', kind: 'chapter', title: 'West', body: { type: 'doc', content: [
        paragraph('Landing at dawn.'), table, { type: 'image_super', attrs: { src, alt: 'West coast' } }, paragraph('Returning home.'),
      ] } },
      { id: 'north', kind: 'chapter', title: 'North', body: { type: 'doc', content: [
        paragraph('Before'), { type: 'image_super', attrs: { src, alt: 'Small map', width: '48px' } }, paragraph('After'),
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'islands.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Page layout').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const output = frame.locator('#book-page-output');
  await expect(output.locator('[data-fountain-page] [data-edit-section="west"][data-edit-block="3.0"]')).toBeAttached();
  const select = (index: number) => output.evaluate((root, index) => {
    const point = (id: string, block: number) => root.querySelector(
      '[data-fountain-page] [data-edit-section="' + id + '"][data-edit-block="' + block + '.0"] .book-print-text-run',
    )!.firstChild!;
    root.ownerDocument.defaultView!.focus();
    root.ownerDocument.getSelection()!.setBaseAndExtent(point('west', index), 7, point('east', 0), 8);
  }, index);
  await select(0);
  const expected = 'port.\nWest\nLanding';
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.keyboard.press('ControlOrMeta+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
    const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
    expect(html).toMatch(/<h1[^>]*>West<\/h1>/);
  }
  await page.evaluate(() => {
    const read = navigator.clipboard?.read?.bind(navigator.clipboard);
    Object.defineProperty(navigator, 'clipboard', { value: {
      read, writeText: async (text: string) => { document.body.dataset.copied = text; },
    } });
  });
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', expected);
  await output.evaluate(root => {
    const [first, last] = root.querySelectorAll('[data-fountain-page] [data-edit-section="north"] .book-print-text-run');
    if (first.closest('[data-fountain-page]') !== last.closest('[data-fountain-page]')) throw Error('Expected one sheet');
    root.ownerDocument.getSelection()!.setBaseAndExtent(first.firstChild!, 2, last.firstChild!, 3);
  });
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'fore\n[Image: Small map]\nAft');
  await expect(output.locator('[data-fountain-page] table').nth(1)).toBeAttached();
  await output.evaluate(root => {
    const text = (path: string) => root.querySelector('[data-fountain-page] [data-edit-section="west"][data-edit-block="' + path + '"] .book-print-text-run')!.firstChild!;
    root.ownerDocument.getSelection()!.setBaseAndExtent(text('0.0'), 8, text('1.2.1.0.0'), 5);
  });
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'at dawn.\nSite 0\tCount 1\nSite 1\tCount 2\nSite 2\tCount');
  const lateRow = await output.evaluate(root => {
    const table = root.querySelectorAll<HTMLTableElement>('[data-fountain-page] table')[1];
    const text = (row: number, column: number) => table.rows[row].cells[column].querySelector('.book-print-text-run')!.firstChild!;
    root.ownerDocument.getSelection()!.setBaseAndExtent(text(0, 0), 0, text(1, 1), 5);
    return text(1, 0).textContent;
  });
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'Site 0\tCount 1\n' + lateRow + '\tCount');
  await output.evaluate(root => {
    const text = (path: string) => root.querySelector('[data-fountain-page] [data-edit-section="west"][data-edit-block="' + path + '"] .book-print-text-run')!.firstChild!;
    root.ownerDocument.defaultView!.focus();
    root.ownerDocument.getSelection()!.setBaseAndExtent(text('1.42.0.0.0'), 4, text('1.1.1.0.0'), 6);
  });
  if (browserName === 'chromium') {
    await page.keyboard.press('ControlOrMeta+c');
    const cells = await page.evaluate(async () => {
      const html = await (await (await navigator.clipboard.read())[0].getType('text/html')).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return Array.from(doc.querySelectorAll('td'), cell => cell.textContent);
    });
    expect(cells).toEqual(['', '2', ...rows.slice(2, 42).flat(), 'Site', '']);
  }
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied',
    ['\t2', ...rows.slice(2, 42).map(row => row.join('\t')), 'Site\t'].join('\n'));
  await select(3);
  const passage = ['port.', 'West', 'Landing at dawn.', ...rows.map(row => row.join('\t')), '[Image: West coast]', 'Returni'].join('\n');
  await button('Copy text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', passage);
  if (browserName === 'chromium') {
    await select(3);
    await page.keyboard.press('ControlOrMeta+c');
    await button('Write').click();
    const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
    await writer.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(writer.locator('table')).toHaveCount(1);
    await expect(writer.locator('tr')).toHaveCount(rows.length);
    await expect(writer.locator('td')).toHaveText(rows.flat());
    await expect(writer.locator('img[alt="West coast"]')).toHaveAttribute('src', src);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(writer).toHaveText('Leaving port.');
  }
});

test('edits consecutive paragraphs across automatic page turns but keeps manual breaks intact', async ({ page }, info) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  await page.goto('book-studio.html');
  const first = 'Opening ' + 'river reading '.repeat(160) + 'dusk.';
  const last = 'Morning ' + 'harbour forecast '.repeat(135) + 'end.';
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'trip', title: 'Field notes', author: 'Team',
    language: 'en', description: '', printSize: 'a5',
    sections: [{ id: 'walk', kind: 'chapter', title: 'Walk', omitTitle: true, body: { type: 'doc', content: [
      paragraph(first), { type: 'paragraph', content: [{ type: 'text', text: 'Overnight stop.', marks: [{ type: 'strong' }] }] },
      paragraph(last), { type: 'page_break' }, paragraph('After the break.'),
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'trip.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const output = frame.locator('#book-page-output');
  const edit = page.getByRole('button', { name: 'Edit selection', exact: true });
  await expect(edit).toBeEnabled();
  await expect(output.locator('[data-fountain-page] .fountain-page-preview__clip > p[data-edit-block="2.0"]').nth(1)).toBeAttached();
  await output.evaluate(root => {
    const start = root.querySelector('[data-fountain-page] [data-edit-block="0.0"] span')!.firstChild!;
    const end = root.querySelector('[data-fountain-page] [data-edit-block="4.0"] span')!.firstChild!;
    root.ownerDocument.getSelection()!.setBaseAndExtent(start, 8, end, 5);
  });
  const copy = () => page.evaluate(() => {
    const root = document.querySelector<HTMLIFrameElement>('iframe[title="Manuscript page layout"]')!.contentDocument!;
    const data = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    root.dispatchEvent(event);
    const html = new DOMParser().parseFromString(data.getData('text/html'), 'text/html');
    return { handled: event.defaultPrevented, text: data.getData('text/plain'),
      paragraphs: Array.from(html.querySelectorAll('p'), p => p.textContent), bold: html.querySelector('strong')?.textContent };
  });
  const events = await page.evaluate(() => {
    const doc = document.querySelector<HTMLIFrameElement>('iframe[title="Manuscript page layout"]')!.contentDocument!;
    const listener = (event: Event) => event.preventDefault();
    doc.addEventListener('copy', listener);
    const heard = !doc.dispatchEvent(new ClipboardEvent('copy', { cancelable: true }));
    doc.removeEventListener('copy', listener);
    return heard;
  });
  if (!events) {
    expect(info.project.name).toBe('webkit');
    await expect(page.getByText(/Keyboard shortcuts can repeat text/)).toBeVisible();
  }
  const copyButton = page.getByRole('button', { name: 'Copy text', exact: true });
  const acrossBreak = [first.slice(8), 'Overnight stop.', last, 'After'];
  if (events) expect(await copy()).toEqual({ handled: true, text: acrossBreak.join('\n'), paragraphs: acrossBreak, bold: 'Overnight stop.' });
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async (text: string) => { document.body.dataset.copied = text; },
    write: async ([item]: ClipboardItem[]) => {
      const text = await (await item.getType('text/plain')).text();
      const html = new DOMParser().parseFromString(await (await item.getType('text/html')).text(), 'text/html');
      document.body.dataset.formatted = JSON.stringify({ text, paragraphs: Array.from(html.querySelectorAll('p'), p => p.textContent),
        bold: html.querySelector('strong')?.textContent });
    },
  } }));
  const checkFormatted = async (parts: string[]) => {
    await page.getByRole('button', { name: 'Copy formatted', exact: true }).click();
    await expect(page.locator('body')).toHaveAttribute('data-formatted', JSON.stringify({
      text: parts.join('\n'), paragraphs: parts, bold: 'Overnight stop.',
    }));
  };
  await checkFormatted(acrossBreak);
  await copyButton.click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', acrossBreak.join('\n'));
  await edit.click();
  await expect(page.getByText(/Avoid manual breaks/)).toBeVisible();
  await output.evaluate(root => {
    const start = root.querySelector('[data-fountain-page] [data-edit-block="0.0"] span')!.firstChild!;
    const end = Array.from(root.querySelectorAll('[data-fountain-page] [data-edit-block="2.0"] span')).at(-1)!.firstChild!;
    root.ownerDocument.getSelection()!.setBaseAndExtent(end, end.textContent!.length - 4, start, 8);
  });
  const paragraphs = [first.slice(8), 'Overnight stop.', last.slice(0, -4)];
  if (events) expect(await copy()).toEqual({ handled: true, text: paragraphs.join('\n'), paragraphs, bold: 'Overnight stop.' });
  await checkFormatted(paragraphs);
  await copyButton.click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', paragraphs.join('\n'));
  await expect(page.getByText(/Selected text copied/)).toBeVisible();
  await edit.click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toBeFocused();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().replace(/[\r\n]+/g, '\n')))
    .toBe(first.slice(8) + '\nOvernight stop.\n' + last.slice(0, -4));
  await page.keyboard.insertText('to the ');
  await expect(writer.locator('p')).toHaveText(['Opening to the end.', 'After the break.']);
  await writer.screenshot({ path: info.outputPath('page-turn-edit.png') });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer.locator('p')).toHaveText([first, 'Overnight stop.', last, 'After the break.']);
});

test('targets the visible bookmark in an EPUB paragraph split across sheets', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'readings.epub', makeEPUB({
    contents: '<nav epub:type="toc"><h1>Observations</h1><ol>' +
      '<li><a href="Text/observations.xhtml#late">Evening reading</a></li></ol></nav>',
    extraMarkup: '<p>' + 'Hourly measurement<br/>'.repeat(55) + '<a id="late"></a>Low tide at dusk.</p>',
  }));
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const entry = frame.locator('[data-fountain-page] .book-contents-entry').filter({ hasText: 'Evening reading' });
  await expect(entry).toHaveAttribute('data-contents-page', /[0-9]+/);
  const target = await entry.locator('a').evaluate(link => {
    const anchor = link.ownerDocument.getElementById(link.getAttribute('href')!.slice(1))!;
    const clip = anchor.closest('.fountain-page-preview__clip')!.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    return { visible: rect.top < clip.bottom && rect.bottom > clip.top, page: anchor.closest('[data-fountain-page]')!.getAttribute('data-fountain-page') };
  });
  expect(target.visible).toBe(true);
  expect(await entry.getAttribute('data-contents-page')).toBe(target.page);
});

test('syncs Word title page and matching running headers on request', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles('tests/fixtures/native-docx/writer-field-guide.docx');
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toHaveValue('A field guide to the coast');
  await title.fill('Coastal paths');
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('Shore team');
  const update = page.getByRole('button', { name: 'Update title page', exact: true });
  await update.click();
  await expect(update).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo title page update' }).click();
  await expect(title).toHaveValue('Coastal paths');
  await update.click();
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(sheets.first()).toContainText('Coastal paths');
  await expect(sheets.first()).toContainText('Shore team');
  await expect(sheets.locator('.fountain-page-preview__header')).toHaveText(['', 'Shore team', 'Coastal paths']);
  await expect(sheets.last()).toContainText('Check the tide before leaving.');
});

test('makes a visible editable copyright page from the notices without overwriting edits', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await page.getByLabel('Book title', { exact: true }).fill('River guide');
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('Jo');
  await editor.click();
  await page.keyboard.type('Opening chapter.');
  await page.getByLabel('EPUB publisher', { exact: true }).fill('River & Field');
  const rights = page.getByLabel('EPUB rights notice', { exact: true });
  await rights.fill('© 2026 Jo\nIllustrations by Pat');
  await page.getByRole('button', { name: 'Add copyright page' }).click();
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Copyright');
  await expect(editor).toContainText('Illustrations by Pat');
  await editor.getByText('River & Field').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Books');
  await rights.fill('Updated metadata');
  await page.getByRole('button', { name: 'Open copyright page' }).click();
  await expect(editor).toContainText('River & Field Books');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.getByText('River & Field Books')).toBeVisible();
  await preview.getByText('River & Field Books').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('copyright.png') });
  for (const [name, file] of [['Export EPUB ↓', 'copyright.epub'], ['Export Word document', 'copyright.docx']]) {
    const pending = page.waitForEvent('download', { timeout: 8000 });
    await page.getByRole('button', { name, exact: true }).click();
    const path = info.outputPath(file);
    await (await pending).saveAs(path);
    const data = await readFile(path);
    const text = file.endsWith('.epub') ? importEPUB(data, bookStudioSchema).document.textContent :
      importDOCX(data, bookStudioSchema).document.textContent;
    expect(text.match(/River & Field Books/g)).toHaveLength(1);
    expect(text).toContain('Opening chapter.');
    expect(text.indexOf('River & Field Books')).toBeLessThan(text.indexOf('Opening chapter.'));
    expect(text).not.toContain('Updated metadata');
  }
  await rights.fill('Before reopening');
  await page.getByLabel('Open book project file').setInputFiles(info.outputPath('copyright.epub'));
  await expect(rights).toHaveValue('Updated metadata');
  await page.getByRole('button', { name: 'Open copyright page' }).click();
  await expect(editor).toContainText('River & Field Books');
  await expect(page.getByLabel('Include in contents', { exact: true })).not.toBeChecked();
});

test('publishes edited publisher and rights notices through both EPUB exports', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'publisher.epub', makeEPUB({ layout: '<dc:creator>Jo</dc:creator>' +
    '<dc:publisher>River Press</dc:publisher><dc:rights>Original notice</dc:rights>' }));
  const publisher = page.getByLabel('EPUB publisher', { exact: true });
  const rights = page.getByLabel('EPUB rights notice', { exact: true });
  await expect(publisher).toHaveValue('River Press');
  await publisher.fill('River & Field');
  await rights.fill('© 2026 Jo');
  await page.getByRole('button', { name: 'Add another rights notice' }).click();
  const second = page.getByLabel('EPUB rights notice 2');
  await expect(second).toBeFocused();
  await second.fill('Illustrations by Pat');
  await second.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('notices.png') });
  for (const [button, file, path] of [
    ['Export EPUB with original layout', 'original.epub', 'OEBPS/book.opf'],
    ['Export EPUB ↓', 'rebuilt.epub', 'EPUB/package.opf'],
  ]) {
    const pending = page.waitForEvent('download', { timeout: 8000 });
    await page.getByRole('button', { name: button, exact: true }).click();
    const target = info.outputPath(file);
    await (await pending).saveAs(target);
    const opf = strFromU8(unzipSync(await readFile(target))[path]);
    expect(opf).toContain('>River &amp; Field</dc:publisher>');
    expect(opf).toContain('>© 2026 Jo</dc:rights>');
    expect(opf).toContain('>Illustrations by Pat</dc:rights>');
  }
  await publisher.fill('Edited draft');
  await page.getByLabel('Open book project file').setInputFiles(info.outputPath('rebuilt.epub'));
  await expect(publisher).toHaveValue('River & Field');
  await expect(second).toHaveValue('Illustrations by Pat');
  await publisher.clear();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const project = info.outputPath('cleared.fbook');
  await (await pending).saveAs(project);
  await publisher.fill('Before reopening');
  await page.getByLabel('Open book project file').setInputFiles(project);
  await expect(publisher).toHaveValue('');
  await expect(second).toHaveValue('Illustrations by Pat');
});

test('edits EPUB contributors separately from authors and restores the source credits', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'credits.epub', makeEPUB({ layout: '<dc:creator>Ada</dc:creator>' +
    '<dc:contributor id="tr">Kai</dc:contributor><meta refines="#tr" property="role" scheme="marc:relators">trl</meta>' }));
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  const open = page.getByRole('button', { name: 'EPUB contributors' });
  const dialog = page.getByRole('dialog', { name: 'EPUB contributors' });
  const names = dialog.getByLabel('Name', { exact: true });
  const role = dialog.getByLabel('Role');
  const action = (name: string) => dialog.getByRole('button', { name, exact: true }).click();
  await open.click();
  await expect(names).toHaveValue('Kai');
  await expect(role).toHaveValue('trl');
  await names.fill('Discard this name');
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await expect(names).toHaveValue('Kai');
  await names.fill('Kai Lee');
  await dialog.getByLabel('Sort name').fill('Lee, Kai');
  await action('Add contributor');
  await expect(names.last()).toBeFocused();
  await names.last().fill('Jo & Kim');
  await role.last().selectOption('ill');
  await dialog.screenshot({ path: info.outputPath('credits.png') });
  await action('Save credits');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const project = info.outputPath('credits.fbook');
  await (await download).saveAs(project);
  await open.click();
  await dialog.getByRole('button', { name: 'Remove contributor' }).last().click();
  await expect(names).toBeFocused();
  await action('Restore original credits');
  await expect(names).toHaveValue('Kai');
  await action('Save credits');
  const title = page.getByLabel('Book title', { exact: true });
  await title.fill('Source copy');
  await page.getByLabel('Open book project file').setInputFiles(project);
  await expect(title).toHaveValue('Creek discharge field report');
  await open.click();
  await expect(names).toHaveCount(2);
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: info.outputPath('credits-mobile.png') });
  await action('Cancel');
  await page.setViewportSize(viewport);
  const retained = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const retainedPath = info.outputPath('retained-credits.epub');
  await (await retained).saveAs(retainedPath);
  const metadata = strFromU8(unzipSync(await readFile(retainedPath))['OEBPS/book.opf']);
  expect(metadata).toContain('>Kai Lee</dc:contributor>');
  expect(metadata).toContain('>Jo &amp; Kim</dc:contributor>');
  expect(metadata).toContain('>Lee, Kai</meta>');
  expect(metadata).toContain('>ill</meta>');
  expect(metadata).not.toContain('refines="#tr"');
  const epub = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const path = info.outputPath('credits.epub');
  await (await epub).saveAs(path);
  const opf = strFromU8(unzipSync(await readFile(path))['EPUB/package.opf']);
  expect(opf).toContain('<dc:creator>Ada</dc:creator>');
  expect(opf).toContain('>Kai Lee</dc:contributor>');
  expect(opf).toContain('>Lee, Kai</meta>');
  expect(opf).toContain('>Jo &amp; Kim</dc:contributor>');
  expect(opf).toContain('>ill</meta>');
  expect(opf).toContain('>trl</meta>');
});

test('keeps separate EPUB authors through original layout and rebuilt publication', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const source = makeEPUB({ layout: '<dc:creator>Lin, A.</dc:creator><dc:creator id="second">Kai</dc:creator>' +
    '<meta refines="#second" property="role" scheme="marc:relators">aut</meta><dc:creator>李</dc:creator>' +
    '<meta refines="#second" property="file-as">Kai, A.</meta><dc:contributor id="tr">Cora &amp; Jo</dc:contributor>' +
    '<meta refines="#tr" property="role" scheme="marc:relators">trl</meta>' });
  await chooseEPUB(page, 'credits.epub', source);
  const authors = page.getByRole('textbox', { name: 'Additional authors', exact: true });
  await expect(authors).toHaveValue('Kai\n李');
  const project = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const old = JSON.parse(await readFile(await (await project).path(), 'utf8'));
  delete old.additionalAuthors;
  old.title = 'Older project';
  await authors.fill('Other tab');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'older.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Older project');
  await expect(authors).toHaveValue('Kai\n李');
  await page.getByLabel('Book title', { exact: true }).fill('Creek discharge field report');
  await authors.fill('Kai & Jo\n李');
  const save = async (name: string, file: string) => {
    const pending = page.waitForEvent('download', { timeout: 8000 });
    await page.getByRole('button', { name, exact: true }).click();
    const path = info.outputPath(file);
    await (await pending).saveAs(path);
    return unzipSync(await readFile(path));
  };
  const original = await save('Export EPUB with original layout', 'original.epub');
  expect(strFromU8(original['OEBPS/book.opf'])).toBe(strFromU8(unzipSync(source)['OEBPS/book.opf']).replace('>Kai<', '>Kai &amp; Jo<'));
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  await expect(page.getByText(/A creator changed or has an ambiguous name/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel export' }).click();
  await authors.fill('李\nAda & Jo\nKai');
  const expanded = await save('Export EPUB with original layout', 'expanded.epub');
  const expandedPackage = strFromU8(expanded['OEBPS/book.opf']);
  expect(expandedPackage).toContain('>Ada &amp; Jo</dc:creator>');
  expect(expandedPackage).toContain('<dc:creator id="second">Kai</dc:creator>');
  expect(expandedPackage).toContain('refines="#second" property="file-as">Kai, A.</meta>');
  await authors.fill('李\nKai');
  const rebuilt = await save('Export EPUB ↓', 'rebuilt.epub');
  const names = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'application/xml')
    .getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'creator'), element => element.textContent),
    strFromU8(rebuilt['EPUB/package.opf']));
  expect(names).toEqual(['Lin, A.', '李', 'Kai']);
  const opf = strFromU8(rebuilt['EPUB/package.opf']);
  expect(opf).toContain('<dc:creator id="studio-credit-1">Kai</dc:creator>');
  expect(opf).toContain('refines="#studio-credit-1" property="role" scheme="marc:relators">aut</meta>');
  expect(opf).toContain('refines="#studio-credit-1" property="file-as">Kai, A.</meta>');
  expect(opf).toContain('<dc:contributor id="studio-credit-2">Cora &amp; Jo</dc:contributor>');
  expect(opf).toContain('refines="#studio-credit-2" property="role" scheme="marc:relators">trl</meta>');
  expect(strFromU8(rebuilt['EPUB/chapter-1.xhtml'])).toContain('Lin, A., 李, Kai');
  await authors.fill('Other tab');
  await page.getByLabel('Open book project file').setInputFiles(info.outputPath('rebuilt.epub'));
  await expect(authors).toHaveValue('李\nKai');
  await expect(page.getByRole('textbox', { name: 'Author', exact: true })).toHaveValue('Lin, A.');
});

test('reopens an illustrated EPUB through Word with the same cover and linked outline', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const source = illustratedReport();
  await chooseEPUB(page, 'river.epub', source);
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toHaveValue('Creek discharge field report');
  const outline = page.locator('.book-outline .section-link');
  const names = await outline.allTextContents();
  const publish = async (name: string) => {
    const download = page.waitForEvent('download', { timeout: 10000 });
    await page.getByRole('button', { name, exact: true }).click();
    const confirm = page.getByRole('button', { name: 'Download with these changes' });
    if (await Promise.race([download.then(() => false), confirm.waitFor().then(() => true)])) await confirm.click();
    return download;
  };
  const path = info.outputPath('field-report.docx');
  await (await publish('Export Word document')).saveAs(path);
  await title.fill('Other draft');
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(title).toHaveValue('Creek discharge field report');
  await expect(outline).toHaveText(names);
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toBeVisible();
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(sheets.first().locator('img')).toBeVisible();
  await sheets.first().screenshot({ path: info.outputPath('restored-title.png') });
  const files = unzipSync(await readFile(await (await publish('Export EPUB ↓')).path()));
  const cover = /href="([^"]+)"[^>]+properties="cover-image"/u.exec(strFromU8(files['EPUB/package.opf']))?.[1];
  expect(files['EPUB/' + cover]).toEqual(unzipSync(source)[imagePath]);
  const nav = strFromU8(files['EPUB/nav.xhtml']);
  for (const label of ['Observations', 'Conclusion']) {
    const href = new RegExp('href="([^"]+)">' + label + '</a>').exec(nav)?.[1];
    expect(href).toBeTruthy();
    const [chapter, anchor] = href!.split('#');
    expect(strFromU8(files['EPUB/' + chapter])).toContain('id="' + anchor + '"');
  }
});

test('carries publishing details from a reopened Word manuscript into EPUB', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const open = page.getByLabel('Open book project file');
  await open.setInputFiles('tests/fixtures/native-docx/writer-field-guide.docx');
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toHaveValue('A field guide to the coast');
  const description = page.getByRole('textbox', { name: 'Description', exact: true });
  await title.fill('Coasts & islands');
  await description.fill('Winds & tides.\nSecond edition.');
  const word = page.waitForEvent('download', { timeout: 8000 });
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  await page.getByRole('button', { name: 'Download with these changes' }).click();
  const path = info.outputPath('coastal-guide.docx');
  await (await word).saveAs(path);
  await description.fill('Different tab');
  await open.setInputFiles(path);
  await expect(description).toHaveValue('Winds & tides.\nSecond edition.');
  await expect(title).toHaveValue('Coasts & islands');
  await expect(page.getByRole('button', { name: 'Update title page', exact: true })).toBeVisible();
  const epub = page.waitForEvent('download', { timeout: 8000 });
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const files = unzipSync(await readFile(await (await epub).path()));
  const metadata = strFromU8(files['EPUB/package.opf']);
  expect(metadata).toContain('Coasts &amp; islands');
  expect(metadata).toContain('Winds &amp; tides.\nSecond edition.');
  expect(strFromU8(files['EPUB/chapter-1.xhtml'])).toContain('A field guide to the coast');
});

test('copies an edited Word title page back into book details and running headers', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles('tests/fixtures/native-docx/writer-field-guide.docx');
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toHaveValue('A field guide to the coast');
  await page.locator('.book-outline .section-link').first().click();
  const body = page.locator('.sheet [contenteditable=true]').first();
  await body.getByText('Survey team', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' North');
  await body.getByText('A field guide to the coast', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' II');
  const usePage = page.getByRole('button', { name: 'Use title page for book details' });
  await usePage.click({ timeout: 5000 });
  await expect(title).toHaveValue('A field guide to the coast II');
  const author = page.getByRole('textbox', { name: 'Author', exact: true });
  await expect(author).toHaveValue('Survey team North');
  await page.getByRole('button', { name: 'Undo book details update' }).click();
  await expect(author).toHaveValue('Survey team');
  await expect(body).toContainText('Survey team North');
  await usePage.click();
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(sheets.locator('.fountain-page-preview__header')).toHaveText(['', 'Survey team North', 'A field guide to the coast II']);
  const download = page.waitForEvent('download', { timeout: 7000 });
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const files = unzipSync(await readFile(await (await download).path()));
  const metadata = strFromU8(files['EPUB/package.opf']);
  expect(metadata).toContain('A field guide to the coast II');
  expect(metadata).toContain('Survey team North');
});

test('reopens edited Writer files with the correct running numbers and chapter count', async ({ page }, info) => {
  await page.goto('book-studio.html');
  for (const roman of [false, true]) {
    const sample = roman ? 'roman-walks' : 'field-guide';
    await page.getByLabel('Open book project file').setInputFiles('tests/fixtures/native-docx/writer-' + sample + '.docx');
    await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(roman ? 'Harbour walks' : 'A field guide to the coast');
    await page.getByRole('button', { name: 'Page layout', exact: true }).click();
    const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
    const sheets = frame.locator('[data-fountain-page]');
    await expect(sheets.locator('.fountain-page-preview__footer')).toHaveText(roman
      ? ['', 'ii', 'iii', 'iv', '1', '2'] : ['', 'Page 2 of 3', 'Page 3 of 3']);
    await expect(sheets.locator('.book-contents-entry')).toHaveCount(roman ? 4 : 1);
    await expect(sheets.last()).toContainText('Check the tide before leaving.');
    await sheets.last().screenshot({ path: info.outputPath(sample + '.png') });
  }
});

test('leaving page layout during sheet preparation keeps the manuscript editable', async ({ page }) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'trail', title: 'Field notes', author: 'Team',
    language: 'en', description: '',
    sections: [{ id: 'log', title: 'Journal', kind: 'chapter',
      body: { type: 'doc', content: Array.from({ length: 25 }, (_, i): NodeJSON[] => [
        ...(i ? [{ type: 'page_break' }] : []),
        { type: 'paragraph', content: [{ type: 'text', text: 'Observation ' + (i + 1) }] },
      ]).flat() },
    }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'trail.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  // Switch views at the progress checkpoint even on fast machines.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.studio-loading')?.textContent?.includes('Finishing links')) return;
      observer.disconnect();
      Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Write')!.click();
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  const layout = page.getByRole('button', { name: 'Page layout', exact: true });
  await layout.click();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toContainText('Observation 25');
  await editor.press('Control+Home');
  await page.keyboard.type('Verified ');
  await layout.click();
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(sheets.last()).toContainText('Observation 25');
  await expect(sheets.filter({ hasText: 'Verified Observation 1' })).toHaveCount(1);
});

test('maps repeated subheadings across contents sheets to distinct numbered PDF pages', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  const count = 24;
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'stations', title: 'River survey', author: 'Field team',
    language: 'en', description: '', printSize: 'a5',
    pageNumbering: { format: 'roman-front', position: 'center', firstPage: false },
    sections: [{ id: 'log', title: 'Station log', kind: 'chapter', listHeadings: true,
      body: { type: 'doc', content: Array.from({ length: count }, (_, i): NodeJSON[] => [
        ...(i ? [{ type: 'page_break' }] : []),
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Water level' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Station ' + (i + 1) + ' recorded a rise of ' + (i + 3) + ' cm.' }] },
      ]).flat() },
    }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'stations.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  const rows = sheets.locator('.book-contents-entry');
  await expect(rows).toHaveCount(count + 1);
  const front = await sheets.count() - count;
  expect(front).toBeGreaterThanOrEqual(3);
  const labels = ['1', ...Array.from({ length: count }, (_, i) => String(i + 1))];
  expect(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-contents-page')))).toEqual(labels);
  // Click the page-number column at the far end, outside the label.
  await rows.last().scrollIntoViewIfNeeded();
  const bounds = await rows.last().boundingBox();
  await page.mouse.click(bounds!.x + bounds!.width - 5, bounds!.y + bounds!.height / 2);
  await expect(sheets.last()).toBeInViewport();
  await expect(sheets.last()).toContainText('Station 24 recorded');
  if (browserName !== 'chromium') return;
  const output = await context.newPage();
  try {
    await output.setContent(await frame.locator('html').evaluate(root => {
      const copy = root.cloneNode(true) as HTMLElement;
      copy.querySelector('base')?.remove();
      return '<!doctype html>' + copy.outerHTML;
    }));
    const bytes = await output.pdf({ preferCSSPageSize: true, path: info.outputPath('stations.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(front + count);
      const destinations: number[] = [];
      for (let i = 2; i <= front; i++) {
        const sheet = await pdf.getPage(i);
        const links = (await sheet.getAnnotations()).filter(link => link.subtype === 'Link')
          .sort((a, b) => b.rect[3] - a.rect[3]);
        for (const link of links) {
          const dest = typeof link.dest === 'string' ? await pdf.getDestination(link.dest) : link.dest;
          // A5 with 22 mm margins. The link extends to the page number.
          expect(link.rect[2]).toBeGreaterThan(sheet.view[2] - 65);
          destinations.push(await pdf.getPageIndex(dest![0]) + 1);
        }
      }
      expect(destinations).toEqual(labels.map(label => front + Number(label)));
      for (let i = 1; i <= count; i++) {
        const sheet = await pdf.getPage(front + i);
        const items = (await sheet.getTextContent()).items;
        const text = items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
        expect(text).toContain('Station ' + i + ' recorded');
      }
    } finally { await task.destroy(); }
  } finally { await output.close(); }
});

test('restarts print numbering after Roman front matter and keeps contents linked to physical sheets', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'harbour', title: 'Harbour walks', author: 'S. Walker',
    language: 'en', description: '', printSize: 'a5',
    sections: ['Preface', 'Acknowledgements', 'East quay', 'The lighthouse'].map((title, i) => ({
      id: 'part-' + i, kind: i < 2 ? 'front' : 'chapter', title,
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text',
        text: ['A guide to walks along the shore.', 'With thanks to the harbour master.', 'Follow the old railway line.', 'Turn left at the pier.'][i],
      }] }] },
    })),
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'walks.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Page layout').click();
  await button('Page numbers').click();
  await page.getByLabel('Add automatic page numbers').check();
  await page.getByLabel('Number format').selectOption('roman-front');
  await button('Apply page numbers').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const footers = frame.locator('[data-fountain-page] .fountain-page-preview__footer');
  const entries = frame.locator('[data-fountain-page] .book-contents-entry');
  const labels = ['', 'ii', 'iii', 'iv', '1', '2'];
  await expect(footers).toHaveText(labels);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Page layout').click();
  await expect(footers).toHaveText(labels);
  expect(await entries.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-contents-page')))).toEqual(labels.slice(2));
  await entries.nth(2).locator('a').click();
  await expect(frame.locator('[data-fountain-page="5"]')).toBeInViewport();
  if (browserName === 'chromium') {
    const print = await context.newPage();
    try {
      await print.setContent(await frame.locator('html').evaluate(root => '<!doctype html>' + root.outerHTML));
      const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('walks.pdf') });
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({ data: new Uint8Array(bytes) });
      try {
        const pdf = await task.promise;
        expect(pdf.numPages).toBe(labels.length);
        for (let i = 1; i < labels.length; i++) {
          const items = (await (await pdf.getPage(i + 1)).getTextContent()).items;
          // PDF text order can put the footer before positioned contents entries.
          const footer = items.flatMap(item => 'str' in item && item.transform[5] < 60 && item.str.trim() ? [item.str] : []);
          expect(footer).toEqual([labels[i]]);
          const text = items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
          if (i === 1) expect(text).toMatch(/Preface\s+iii.*Acknowledgements\s+iv.*East quay\s+1.*The lighthouse\s+2/);
        }
      } finally { await task.destroy(); }
    } finally { await print.close(); }
  }
  await button('Export Word document').click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('Roman front matter');
  const saved = page.waitForEvent('download');
  await button('Download with these changes').click();
  const path = info.outputPath('walks.docx');
  await (await saved).saveAs(path);
  const xml = strFromU8(unzipSync(await readFile(path))['word/document.xml']);
  expect(xml.match(/<w:pgNumType[^>]+>/g)).toEqual([
    '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>', '<w:pgNumType w:fmt="decimal" w:start="1"/>',
  ]);
  expect(xml).toMatch(/lowerRoman[\s\S]*?With thanks to the harbour master\.[\s\S]*?East quay/);
  await page.getByLabel('Open book project file').setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Harbour walks', exact: true })).toHaveCount(2);
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('S. Walker');
  await button('Page layout').click();
  await expect(page.getByLabel('Paper size')).toHaveValue('word');
  await expect(footers).toHaveText(labels);
  await expect(entries).toHaveCount(4);
  await button('Page numbers').click();
  await expect(page.getByLabel('Number format')).toHaveValue('roman-front');
});

test('updates printed contents page numbers when the paper size changes', async ({ page, context, browserName }, info) => {
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'atlas', title: 'River atlas', author: 'Field team',
    language: 'en', description: '', printSize: 'a5',
    sections: [
      { id: 'spring', kind: 'chapter', title: 'The source', body: { type: 'doc', content: Array.from({ length: 20 }, (_, i) => ({
        type: 'paragraph', attrs: { layout: { unit: 'pt', lineHeight: 24, lineHeightRule: 'exact', lineHeightUnit: 'pt', spacingAfter: 2 } },
        content: [{ type: 'text', text: 'Observation ' + (i + 1) }],
      })) } },
      { id: 'delta', kind: 'chapter', title: 'From the floodplain to the delta and the fishing villages on the coast',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The river meets the sea.' }] }] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'atlas.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const contents = frame.locator('[data-fountain-page="2"]');
  const entries = contents.locator('.book-contents-entry');
  const destination = frame.locator('[data-fountain-page]').filter({ hasText: 'The river meets the sea.' });
  await expect(entries.first()).toHaveAttribute('data-contents-page', '3');
  await expect(destination).toHaveAttribute('data-fountain-page', '5');
  await expect(entries.last()).toHaveAttribute('data-contents-page', '5');
  await contents.screenshot({ path: info.outputPath('contents.png') });
  if (browserName === 'chromium') {
    const print = await context.newPage();
    try {
      await print.setContent(await frame.locator('html').evaluate(root => '<!doctype html>' + root.outerHTML));
      const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('atlas.pdf') });
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({ data: new Uint8Array(bytes) });
      try {
        const pdf = await task.promise;
        const text = async (number: number) => (await (await pdf.getPage(number)).getTextContent())
          .items.map(item => 'str' in item ? item.str : '').join(' ');
        expect(await text(2)).toMatch(/The source\s+3.*villages on the coast\s+5/u);
        expect(await text(5)).toContain('The river meets the sea.');
      } finally {
        await task.destroy();
      }
    } finally {
      await print.close();
    }
  }
  await page.getByLabel('Paper size').selectOption('a4');
  await expect(destination).toHaveAttribute('data-fountain-page', '4');
  await expect(entries.last()).toHaveAttribute('data-contents-page', '4');
  await entries.last().locator('a').click();
  await expect(destination).toBeInViewport();
});

test('keeps a caption and its verse on the same A5 page with one undo', async ({ page }, info) => {
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.goto('book-studio.html');
  const line = { unit: 'pt', lineHeight: 18, lineHeightUnit: 'pt', lineHeightRule: 'exact', spacingBefore: 0, spacingAfter: 0 };
  const draft: Book = {
    format: 'fountain-book', version: 1, id: 'verse', title: 'River songs', author: 'Field team',
    language: 'en', description: '', printSize: 'a5',
    sections: [{ id: 'evening', kind: 'chapter', title: 'Evening', body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Evening songs' }] },
      { type: 'page_break' },
      { type: 'paragraph', attrs: { layout: { ...line, spacingAfter: 350 } }, content: [{ type: 'text', text: 'Notes from the ferry.' }] },
      { type: 'paragraph', attrs: { layout: line }, content: [{ type: 'text', text: 'Song of the river' }] },
      { type: 'paragraph', attrs: { layout: line }, content: ['The water turns', 'Beyond the bend', 'Where evening falls',
        'On silver reeds', 'The ferry sways', 'A bell rings twice', 'And far away', 'A lantern glows', 'Across the bay.'].flatMap((text, index) =>
        [...(index ? [{ type: 'hard_break' }] : []), { type: 'text', text }]) },
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'songs.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(draft)),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const caption = writer.locator('p').filter({ hasText: 'Song of the river' });
  await expect(caption).toBeVisible();
  await page.getByRole('button', { name: 'Show pages', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  const start = sheets.filter({ hasText: 'Notes from the ferry.' });
  const end = frame.locator('[data-fountain-page="5"]');
  await expect(end).toContainText('Across the bay.');
  await expect(start).toContainText('Song of the river');
  await expect(start).toContainText('The water turns');
  await expect(end).not.toContainText('Song of the river');
  await caption.evaluate(p => {
    p.closest<HTMLElement>('[contenteditable]')!.focus();
    const verse = p.nextElementSibling!;
    getSelection()!.setBaseAndExtent(p, 0, verse, verse.childNodes.length);
  });
  const settings = page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: 'Paragraph spacing and indents' });
  await expect(dialog).toContainText('2 paragraphs selected');
  await dialog.getByLabel('Keep with next paragraph').check();
  await dialog.getByLabel('Keep lines together').check();
  await dialog.screenshot({ path: info.outputPath('keep-settings.png') });
  await dialog.getByRole('button', { name: 'Apply spacing' }).click();
  await expect(end).toContainText('Song of the river');
  await expect(end).toContainText('The water turns');
  await expect(start).not.toContainText('Song of the river');
  await end.screenshot({ path: info.outputPath('kept-verse.png') });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(start).toContainText('Song of the river');
  await expect(start).toContainText('The water turns');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(end).toContainText('Song of the river');
  await caption.click();
  await settings.click();
  await dialog.getByLabel('Keep lines together').uncheck();
  await dialog.getByRole('button', { name: 'Apply spacing' }).click();
  await caption.evaluate(p => {
    p.closest<HTMLElement>('[contenteditable]')!.focus();
    const verse = p.nextElementSibling!;
    getSelection()!.setBaseAndExtent(verse, verse.childNodes.length, p, 0);
  });
  await settings.click();
  await expect(dialog.getByLabel('Keep lines together')).toBeChecked({ indeterminate: true });
  await expect(dialog.getByLabel('Keep with next paragraph')).toBeChecked();
  await dialog.getByLabel('Space before (pt)').fill('2');
  await dialog.getByRole('button', { name: 'Apply spacing' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'River songs.docx is ready in your downloads.' })).toBeVisible();
  const word = importDOCX(await readFile(await (await pending).path()), bookStudioSchema).document;
  const saved = (text: string) => word.content.find(block => block.textContent.startsWith(text))?.attrs.layout;
  expect(saved('Song of the river')).toMatchObject({ spacingBefore: 2, keepWithNext: true, keepLinesTogether: false });
  expect(saved('The water turns')).toMatchObject({ spacingBefore: 2, keepWithNext: true, keepLinesTogether: true });
});

test('preserves margins in a compact single-chapter EPUB without logical CSS', async ({ page, context }, info) => {
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'logbook', title: 'River log', author: 'Field team',
    language: 'en', description: '',
    sections: [{ id: 'observations', title: 'Observations', kind: 'chapter', direction: 'rtl',
      body: { type: 'doc', content: Array.from({ length: 1800 }, (_, index) => ({
        type: 'paragraph', attrs: { layout: { unit: 'pt', spacingBefore: 6, spacingAfter: 9,
          indentStart: 18, indentEnd: index === 0 ? 12 : 18, lineHeight: 1.15, lineHeightUnit: 'multiple', lineHeightRule: 'auto' } },
        content: [{ type: 'text', text: 'Station ' + index + '. ' + 'Water levels rose overnight. '.repeat(14) }],
      })) },
    }],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'log.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const output = info.outputPath('log.epub');
  await (await pending).saveAs(output);
  const bytes = await readFile(output);
  const chapter = strFromU8(unzipSync(bytes)['EPUB/chapter-2.xhtml']!);
  const proof = await context.newPage();
  try {
    await proof.setContent(chapter.replace(/margin-(?:block|inline)-(?:start|end):[0-9.]+pt;?/g, ''));
    const rows = proof.locator('p');
    await expect(rows).toHaveCount(1800);
    await expect(rows.first()).toHaveCSS('margin-right', '24px');
    await expect(rows.first()).toHaveCSS('margin-left', '16px');
    await expect(rows.last()).toHaveCSS('margin-left', '24px');
    await expect(rows.last()).toHaveCSS('margin-right', '24px');
    await expect(rows.last()).toHaveCSS('margin-top', '8px');
    await expect(rows.last()).toHaveCSS('margin-bottom', '12px');
  } finally { await proof.close(); }
  const reopened = importEPUB(bytes, createLabContext({ epubNavigation: true }).schema);
  const observations = reopened.document.content.find(node => node.attrs.title === 'Observations')!;
  expect(observations.childCount).toBe(1801);
  expect(observations.child(1).attrs.layout).toMatchObject({
    spacingBefore: 6, spacingAfter: 9, indentStart: 18, indentEnd: 12,
  });
  expect(observations.content.at(-1)?.attrs.layout).toMatchObject({
    spacingBefore: 6, spacingAfter: 9, indentStart: 18, indentEnd: 18,
  });
});

test('exports paragraph margins for older readers from a new manuscript', async ({ page, context }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await page.getByLabel('Book title', { exact: true }).fill('Water survey');
  await page.getByLabel('Section title').fill('Observations');
  await page.getByRole('textbox', { name: 'Manuscript text', exact: true }).click();
  await page.keyboard.insertText('Morning readings.');
  await page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Paragraph spacing and indents' });
  await dialog.getByLabel('Start indent (pt)').fill('24');
  await dialog.getByLabel('End indent (pt)').fill('12');
  await dialog.getByLabel('Space before (pt)').fill('6');
  await dialog.getByLabel('Space after (pt)').fill('9');
  await dialog.getByRole('button', { name: 'Apply spacing' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const file = info.outputPath('fresh.epub');
  await (await pending).saveAs(file);
  const files = unzipSync(await readFile(file));
  const proof = await context.newPage();
  try {
    await proof.setContent(strFromU8(files['EPUB/chapter-2.xhtml']!));
    const paragraph = proof.locator('p').filter({ hasText: 'Morning readings.' });
    await paragraph.evaluate(el => {
      for (const edge of ['block-start', 'block-end', 'inline-start', 'inline-end']) el.style.removeProperty('margin-' + edge);
    });
    await expect(paragraph).toHaveCSS('margin-left', '32px');
    await expect(paragraph).toHaveCSS('margin-right', '16px');
    await expect(paragraph).toHaveCSS('margin-top', '8px');
    await expect(paragraph).toHaveCSS('margin-bottom', '12px');
  } finally { await proof.close(); }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Water survey', exact: true })).toHaveCount(2);
  await page.getByRole('textbox', { name: 'Manuscript text', exact: true }).getByText('Morning readings.').click();
  await page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true }).click();
  await expect(dialog.getByLabel('Start indent (pt)')).toHaveValue('24');
  await expect(dialog.getByLabel('End indent (pt)')).toHaveValue('12');
  await expect(dialog.getByLabel('Space before (pt)')).toHaveValue('6');
  await expect(dialog.getByLabel('Space after (pt)')).toHaveValue('9');
});

test('edits first-line and hanging indents and keeps them in original EPUB passages', async ({ page, context }, info) => {
  await page.goto('book-studio.html');
  const source = makeEPUB({ extraMarkup: '<p id="reference" style="text-indent:9pt;margin-left:6pt"><em>Field notes.</em> See the appendix for more detail. The observations in this chapter were recorded after heavy rain. Compare the upstream gauge with the five readings shown above before drawing conclusions about seasonal changes.</p>'
    + '<p id="opening" style="text-indent:-6pt">Begin the next section.</p>' });
  await chooseEPUB(page, 'indents.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text' });
  const reference = writer.locator('p').filter({ hasText: 'Field notes.' });
  const opening = writer.locator('p').filter({ hasText: 'Begin the next section.' });
  const spacing = page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Paragraph spacing and indents' });
  const firstLine = dialog.getByLabel('First line (pt)');
  const apply = dialog.getByRole('button', { name: 'Apply spacing' });
  await reference.click();
  await spacing.click();
  await expect(firstLine).toHaveValue('9');
  await expect(dialog.getByLabel('Start indent (pt)')).toHaveValue('6');
  await dialog.getByLabel('Start indent (pt)').fill('24');
  await dialog.getByLabel('End indent (pt)').fill('12');
  await firstLine.fill('12pt');
  await apply.click();
  await expect(dialog.getByRole('alert')).toContainText('First line');
  await firstLine.fill('-18');
  await page.screenshot({ path: info.outputPath('indents.png') });
  await apply.click();
  await expect(reference).toHaveCSS('text-indent', '-24px');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(reference).toHaveCSS('text-indent', '12px');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await opening.click();
  await spacing.click();
  await expect(firstLine).toHaveValue('-6');
  await page.setViewportSize({ width: 375, height: 740 });
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await firstLine.fill('15');
  await page.screenshot({ path: info.outputPath('indent-narrow.png') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await apply.click();
  await expect(opening).toHaveCSS('text-indent', '20px');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('indented.epub');
  await (await pending).saveAs(file);
  const output = unzipSync(await readFile(file));
  const proof = await context.newPage();
  try {
    await proof.setViewportSize({ width: 360, height: 760 });
    await openEPUBChapter(proof, output);
    await expect(proof.locator('#reference')).toHaveCSS('margin-left', '32px');
    await expect(proof.locator('#reference')).toHaveCSS('margin-right', '16px');
    await expect(proof.locator('#reference')).toHaveCSS('text-indent', '-24px');
    await expect(proof.locator('#reference em')).toHaveText('Field notes.');
    await expect(proof.locator('#opening')).toHaveCSS('text-indent', '20px');
    const checkLines = async () => {
      const starts = await proof.locator('#reference').evaluate(paragraph => {
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        const lines: number[] = [];
        let bottom = -Infinity;
        for (const rect of range.getClientRects()) {
          if (!rect.width || rect.top < bottom) continue;
          lines.push(rect.left - paragraph.getBoundingClientRect().left);
          bottom = rect.bottom;
        }
        return lines;
      });
      expect(starts.length).toBeGreaterThanOrEqual(3);
      expect(starts[0]).toBeCloseTo(-24, 0);
      for (const start of starts.slice(1)) expect(start).toBeCloseTo(0, 0);
    };
    await checkLines();
    await proof.locator('#reference').evaluate(el => {
      el.style.removeProperty('margin-inline-start');
      el.style.removeProperty('margin-inline-end');
    });
    await expect(proof.locator('#reference')).toHaveCSS('margin-left', '32px');
    await expect(proof.locator('#reference')).toHaveCSS('margin-right', '16px');
    await checkLines();
    await proof.screenshot({ path: info.outputPath('wrapped-reference.png') });
  } finally { await proof.close(); }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(reference).toHaveCSS('margin-inline-start', '32px');
  await expect(reference).toHaveCSS('margin-inline-end', '16px');
  await expect(reference).toHaveCSS('text-indent', '-24px');
  await expect(opening).toHaveCSS('text-indent', '20px');
  await page.getByRole('button', { name: 'Language and direction', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Section language and direction' });
  await settings.getByLabel('Reading direction').selectOption('rtl');
  await settings.getByRole('button', { name: 'Apply to section' }).click();
  await expect(reference).toHaveCSS('direction', 'rtl');
  const rtlDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  const rtlFile = info.outputPath('rtl.epub');
  await (await rtlDownload).saveAs(rtlFile);
  const rtlProof = await context.newPage();
  try {
    await openEPUBChapter(rtlProof, unzipSync(await readFile(rtlFile)));
    const paragraph = rtlProof.locator('#reference');
    await expect(paragraph).toHaveCSS('direction', 'rtl');
    await paragraph.evaluate(el => {
      el.style.removeProperty('margin-inline-start');
      el.style.removeProperty('margin-inline-end');
    });
    await expect(paragraph).toHaveCSS('margin-right', '32px');
    await expect(paragraph).toHaveCSS('margin-left', '16px');
  } finally { await rtlProof.close(); }
});

test('keeps the outline available deep in a chapter without imported contents or subheadings', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Journal.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Arrival\n\n' + 'Notes from the coast.\n\n'.repeat(80) +
      Array.from({ length: 20 }, (_, i) => '# Day ' + (i + 1) + '\n\nTides.\n\n').join('')),
  });
  const nav = page.getByRole('navigation', { name: 'Manuscript sections' });
  await expect(nav.locator('.section-link bdi')).toHaveCount(21);
  await page.getByLabel('Book title', { exact: true }).fill('Field notes from the coast and the islands beyond');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.locator('p').last().click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await expect(nav.locator('[aria-current="page"]')).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByRole('button', { name: 'Add chapter', exact: true })).toBeInViewport({ ratio: 0.95 });
  await expect(writer).toBeFocused();
  await expect(page.getByLabel('Book title', { exact: true })).toBeInViewport();
  const before = await page.evaluate(() => window.scrollY);
  const publish = page.getByRole('button', { name: 'Export EPUB ↓', exact: true });
  await publish.scrollIntoViewIfNeeded();
  await expect(publish).toBeInViewport({ ratio: 0.95 });
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await page.screenshot({ path: info.outputPath('writing-outline.png') });
  await nav.getByRole('button', { name: 'Day 20', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Day 20' })).toBeVisible();
});

test('keeps the current heading in view inside a long manuscript outline', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Journey.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Journey\n\n' + Array.from({ length: 30 }, (_, i) =>
      '## Stop ' + (i + 1) + '\n\nField notes.').join('\n\n')),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const nav = page.getByRole('navigation', { name: 'Manuscript sections' });
  const active = nav.locator('button[aria-current="location"]');
  await nav.getByText('Headings in this section', { exact: true }).click();
  await writer.locator('p').last().click();
  await expect(active).toHaveText('H2 Stop 30');
  await expect(active).toBeInViewport({ ratio: 0.95 });
  await expect(writer).toBeFocused();
  await page.keyboard.insertText('Last ');
  await expect(writer.locator('p').last()).toContainText('Last ');
  await nav.screenshot({ path: info.outputPath('long-outline.png') });
  await writer.locator('p').first().click();
  await expect(active).toHaveText('H2 Stop 1');
  await expect(active).toBeInViewport({ ratio: 0.95 });
  await expect(writer).toBeFocused();
});

test('jumps to duplicate headings in the active manuscript section', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Field.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Field study\n\n## Results\n\n### Samples\n\n' +
      'Water levels changed during the winter.\n\n'.repeat(55) + '## Results\n\nEnd.\n\n# Appendix\n\n## Tables'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const nav = page.getByRole('navigation', { name: 'Manuscript sections' });
  const results = writer.locator('h2');
  await expect(results).toHaveCount(2);
  const show = nav.getByText('Headings in this section', { exact: true });
  await show.click();
  const links = nav.getByRole('button', { name: 'H2 Results', exact: true });
  await expect(links).toHaveCount(2);
  await writer.locator('p').first().click();
  await expect(nav.getByRole('button', { name: 'H3 Samples' })).toHaveAttribute('aria-current', 'location');
  await links.last().press('Enter');
  await expect(writer).toBeFocused();
  await expect(results.last()).toBeInViewport();
  await expect(links.last()).toHaveAttribute('aria-current', 'location');
  await page.keyboard.insertText('Final ');
  await expect(results.last()).toHaveText('Final Results');
  await expect(results.first()).toHaveText('Results');
  await expect(nav.getByRole('button', { name: 'H2 Final Results' })).toBeVisible();
  await nav.screenshot({ path: info.outputPath('section-headings.png') });
  await page.keyboard.press('Control+z');
  await expect(links).toHaveCount(2);
  await nav.getByRole('button', { name: 'Appendix', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 780 });
  const toggle = page.getByRole('button', { name: 'Manuscript outline' });
  await toggle.click();
  await show.click();
  await expect(links).toHaveCount(0);
  await nav.getByRole('button', { name: 'H2 Tables' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(writer).toBeFocused();
  await page.keyboard.insertText('Data ');
  await expect(writer.locator('h2')).toHaveText('Data Tables');
});

test('changes paragraph direction independently and preserves mixed selections', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'survey.epub', makeEPUB({ extraMarkup: '<p>المياه</p><p>Station 17</p>' }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const first = editor.locator('p').filter({ hasText: 'المياه' });
  const second = editor.locator('p').filter({ hasText: 'Station 17' });
  const settings = page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Paragraph spacing and indents' });
  const direction = dialog.getByLabel('Paragraph direction');
  await first.click();
  await settings.click();
  await direction.selectOption('rtl');
  await dialog.getByRole('button', { name: 'Apply changes' }).click();
  await expect(first).toHaveCSS('direction', 'rtl');
  await expect(first).not.toHaveAttribute('data-fountain-paragraph-layout');
  await expect(second).toHaveCSS('direction', 'ltr');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(first).toHaveCSS('direction', 'ltr');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(first).toHaveCSS('direction', 'rtl');
  await first.evaluate(p => {
    p.closest<HTMLElement>('[contenteditable]')?.focus();
    const end = p.nextElementSibling!;
    getSelection()!.setBaseAndExtent(end, end.childNodes.length, p, 0);
  });
  await settings.click();
  await expect(direction).toHaveValue('mixed');
  await dialog.getByLabel('Space after (pt)').fill('9');
  await dialog.screenshot({ path: info.outputPath('mixed-direction.png') });
  await dialog.getByRole('button', { name: 'Apply spacing' }).click();
  for (const p of [first, second]) await expect(p).toHaveCSS('margin-block-end', '12px');
  await expect(first).toHaveCSS('direction', 'rtl');
  await expect(second).toHaveCSS('direction', 'ltr');
  await settings.click();
  await direction.selectOption('');
  await dialog.getByRole('button', { name: 'Apply changes' }).click();
  await expect(first).not.toHaveAttribute('dir');
  await expect(first).toHaveCSS('margin-block-end', '12px');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(first).toHaveCSS('direction', 'rtl');
  const original = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const originalFile = info.outputPath('mixed-original.epub');
  await (await original).saveAs(originalFile);
  const xhtml = strFromU8(unzipSync(await readFile(originalFile))[firstChapter]!);
  expect(xhtml).toMatch(/<p [^>]*dir="rtl"[^>]*>المياه<\/p>/u);
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const file = info.outputPath('mixed.epub');
  await (await download).saveAs(file);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(first).toHaveCSS('direction', 'rtl');
  await expect(second).toHaveCSS('direction', 'ltr');
});

test('edits spacing on selected passages and keeps it in the original EPUB', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const source = makeEPUB({ extraMarkup: '<p>First quote.</p><p>—</p><p>Second quote.</p><p>—</p><p>Third quote.</p>' });
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'epigraphs.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(source) });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const first = writer.locator('p').filter({ hasText: /^First quote\.$/u });
  const dash = writer.locator('p').filter({ hasText: /^—$/u });
  await expect(first).toBeVisible();
  await first.evaluate(paragraph => {
    paragraph.closest<HTMLElement>('[contenteditable]')?.focus();
    const dash = paragraph.nextElementSibling!;
    getSelection()!.setBaseAndExtent(paragraph, 0, dash, dash.childNodes.length);
  });
  const toolbarButton = page.getByRole('button', { name: 'Paragraph spacing and indents', exact: true });
  await toolbarButton.click();
  const dialog = page.getByRole('dialog', { name: 'Paragraph spacing and indents' });
  await expect(dialog).toContainText('2 paragraphs selected');
  await expect(dialog.getByLabel('Space before (pt)', { exact: true })).toBeFocused();
  await dialog.getByLabel('Space before (pt)', { exact: true }).fill('3');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(writer).toBeFocused();
  await toolbarButton.press('Enter');
  await expect(dialog).toContainText('2 paragraphs selected');
  await expect(dialog.getByLabel('Space before (pt)', { exact: true })).toHaveValue('');
  await dialog.getByLabel('Space before (pt)', { exact: true }).fill('7.5');
  await dialog.getByLabel('Space after (pt)', { exact: true }).fill('7.5');
  await dialog.getByLabel('Line height', { exact: true }).fill('Normal');
  await dialog.getByRole('button', { name: 'Apply spacing', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(writer).toBeFocused();
  const check = async (reopened = false) => {
    await expect(first).toHaveCSS(reopened ? 'padding-top' : 'margin-block-start', '10px');
    await expect(dash.first()).toHaveCSS(reopened ? 'padding-bottom' : 'margin-block-end', '10px');
    if (reopened) {
      await expect(first).toHaveCSS('margin-block-start', '0px');
      await expect(dash.first()).toHaveCSS('margin-block-end', '0px');
    }
    await expect(dash.first()).toHaveCSS('line-height', 'normal');
    await expect(dash.last()).not.toHaveAttribute('data-fountain-paragraph-layout');
  };
  await check();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(first).not.toHaveAttribute('data-fountain-paragraph-layout');
  await expect(dash.first()).not.toHaveAttribute('data-fountain-paragraph-layout');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await check();

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const path = info.outputPath('epigraphs-with-spacing.epub');
  await (await pending).saveAs(path);
  await picker.setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await check(true);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const quote = preview.getByText('First quote.', { exact: true });
  await expect(quote).toHaveCSS('padding-top', '10px');
  await quote.scrollIntoViewIfNeeded();
  await page.locator('iframe[title="Manuscript reading preview"]').screenshot({ path: info.outputPath('edited-paragraph-spacing.png') });
});

test('previews the imported and edited EPUB with packaged styling and downloads the previewed edition', async ({ page, browserName }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { mimetype, ...files } = unzipSync(makeScopedStyleEPUB());
  files['OEBPS/book.opf'] = strToU8(strFromU8(files['OEBPS/book.opf']!).replace('</manifest>',
    '<item id="extra-style" href="extra.css" media-type="text/css"/>'
    + '<item id="preview-font" href="preview.woff2" media-type="font/woff2"/></manifest>'));
  files['OEBPS/opening.css'] = strToU8('@import "extra.css";' + strFromU8(files['OEBPS/opening.css']!));
  files['OEBPS/preview.woff2'] = await readFile('node_modules/katex/dist/fonts/KaTeX_Main-Regular.woff2');
  files['OEBPS/extra.css'] = strToU8('@font-face {font-family:PreviewFont;src:url("preview.woff2") format("woff2")}'
    + '.epigraph { color:rgb(20, 80, 96);font-family:PreviewFont }'
    + '.line { background-image:url("https://epub-preview-external.invalid/background.png") }');
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</body>',
    '<script>document.body.setAttribute("data-preview-script-ran", "true")</script>'
    + '<img src="https://epub-preview-external.invalid/image.png" alt="External image"/><a href="#opening">Back to the epigraph</a></body>'));
  const original = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
  let externalRequests = 0;
  await page.route('https://epub-preview-external.invalid/**', route => {
    externalRequests++;
    return route.abort();
  });
  await page.goto('book-studio.html');
  await expect(page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ })).toBeVisible();
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'epigraphs.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(original) });
  const text = 'The river leaves a record.';
  const quote = page.getByRole('textbox', { name: 'Manuscript text', exact: true }).getByText(text, { exact: true });
  await expect(quote).toHaveCSS('text-align', 'center');
  await quote.click();
  await page.getByRole('button', { name: 'Align right', exact: true }).click();
  await expect(quote).toHaveCSS('text-align', 'right');
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();

  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  const previewQuote = frame.getByText(text, { exact: true });
  const check = async (align: string) => {
    await expect(previewQuote).toHaveCSS('text-align', align);
    await expect(previewQuote).toHaveCSS('color', 'rgb(20, 80, 96)');
    await expect.poll(() => previewQuote.evaluate(async node => {
      await node.ownerDocument.fonts.ready;
      return Array.from(node.ownerDocument.fonts).some(font => font.family === 'PreviewFont' && font.status === 'loaded');
    })).toBe(true);
    await expect(frame.getByRole('img', { name: chartAlt })).toHaveJSProperty('naturalWidth', 320);
    await expect(frame.locator('script:not([nonce])')).toHaveCount(0);
    await expect(frame.locator('body')).not.toHaveAttribute('data-preview-script-ran');
    await expect(frame.getByRole('img', { name: 'External image' })).not.toHaveAttribute('src');
  };
  await check('right');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download this EPUB', exact: true }).click();
  const saved = info.outputPath('previewed-epigraphs.epub');
  await (await pending).saveAs(saved);
  const output = unzipSync(await readFile(saved));
  expect(output[firstChapter]).not.toEqual(files[firstChapter]);
  for (const part of Object.keys(files)) {
    if (part !== firstChapter) expect(output[part], part).toEqual(files[part]);
  }
  if (browserName === 'chromium') {
    await page.screenshot({ path: info.outputPath('edited-edition.png') });
  }
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('imported');
  await check('center');
  await page.getByRole('combobox', { name: 'Reading file', exact: true }).selectOption({ label: '2. method.xhtml' });
  await expect(frame.getByRole('heading', { name: 'Sampling method', exact: true })).toBeVisible();
  const originalDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download this EPUB', exact: true }).click();
  const untouched = info.outputPath('previewed-original.epub');
  await (await originalDownload).saveAs(untouched);
  expect(await readFile(untouched)).toEqual(Buffer.from(original));
  expect(externalRequests).toBe(0);
});

for (const modern of [true, false]) {
  test(`navigates authored ${modern ? 'EPUB 3' : 'EPUB 2'} contents in the original layout preview`, async ({ page }) => {
    const { mimetype, ...files } = unzipSync(makeLegacyEPUB({ modern }));
    const chapter = strFromU8(files[firstChapter]!);
    files[firstChapter] = strToU8(chapter.replace('<h2 id="readings">',
      '<p style="margin-bottom:1300px">The next part starts farther down the page.</p><h2 id="readings">'));
    if (modern) {
      files['OEBPS/nav.xhtml'] = strToU8(strFromU8(files['OEBPS/nav.xhtml']!).replace(/<nav[\s\S]*?<\/nav>/u,
        '<nav epub:type="toc"><h1>Contents</h1><ol><li><span>Opening</span><ol>'
        + '<li><a href="Text/observations.xhtml#readings">Readings &amp; trend</a></li></ol></li>'
        + '<li><a href="Text/method.xhtml#pr%6Fcedure">Field procedure</a></li>'
        + '<li><a href="https://example.org/">External reading</a></li></ol></nav>'));
    }
    const source = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
    await page.goto('book-studio.html');
    await expect(page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ })).toBeVisible();
    await page.getByLabel('Open book project file').setInputFiles({
      name: 'reading-navigation.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(source),
    });
    await expect(page.getByRole('article', { name: 'Observations' })).toBeVisible();
    await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
    const preview = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
    const readings = preview.getByRole('heading', { name: 'Readings and trend', exact: true });
    const contents = page.getByRole('combobox', { name: 'Contents', exact: true });
    if (modern) {
      await expect(contents.getByRole('option', { name: 'Opening', exact: true })).toHaveAttribute('disabled', '');
      await expect(contents.getByRole('option', { name: 'External reading', exact: true })).toHaveCount(0);
    }
    const destination = await contents.getByRole('option', { name: 'Readings & trend', exact: true }).getAttribute('value');
    await expect(readings).not.toBeInViewport();
    await contents.selectOption(destination!);
    await expect(readings).toBeInViewport();
    await expect.poll(() => readings.evaluate(node => node.ownerDocument.location.hash)).toBe('#readings');
    await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('imported');
    await expect(readings).toBeInViewport();
    await contents.selectOption({ label: 'Field procedure' });
    const method = preview.getByRole('heading', { name: 'Sampling method', exact: true });
    await expect(method).toBeInViewport();
    await expect.poll(() => method.evaluate(node => decodeURIComponent(node.ownerDocument.location.hash))).toBe('#procedure');
    await contents.selectOption(destination!);
    await expect(readings).toBeInViewport();
    await contents.selectOption('');
    await expect(preview.getByRole('heading', { name: 'Creek discharge observations', exact: true })).toBeInViewport();
  });
}

test('deletes a full paragraph and reopens the original-layout EPUB', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  const retained = '<p class="retained" style="text-align:center"><strong>The final reading remains.</strong></p>';
  const removed = '<p class="redundant" style="text-align:right"><em>Discard the duplicate &#38; incomplete reading.</em></p>';
  const source = makeEPUB({ extraMarkup: '<p>The opening reading remains.</p>' + removed + retained });
  await chooseEPUB(page, 'paragraph-edit.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const discarded = writer.getByText('Discard the duplicate & incomplete reading.', { exact: true });
  const final = writer.getByText('The final reading remains.', { exact: true });
  await expect(discarded).toBeVisible();
  await discarded.evaluate(text => {
    const paragraph = text.closest('p')!, next = paragraph.nextElementSibling!;
    paragraph.closest<HTMLElement>('[contenteditable]')?.focus();
    getSelection()!.setBaseAndExtent(paragraph, 0, next, 0);
  });
  await page.keyboard.press('Delete');
  await expect(discarded).toHaveCount(0);
  await expect(final).toBeVisible();
  await expect(final.locator('..')).toHaveCSS('text-align', 'center');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(discarded).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(discarded).toHaveCount(0);

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const result = info.outputPath('edited-paragraph.epub');
  await (await pending).saveAs(result);
  const bytes = await readFile(result);
  const original = unzipSync(source), output = unzipSync(bytes);
  expect(Object.keys(output).sort()).toEqual(Object.keys(original).sort());
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(original[firstChapter]!).replace(removed, ''));
  for (const path of Object.keys(original)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(original[path]);
  }

  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    await expect(proof.getByText('Discard the duplicate & incomplete reading.', { exact: true })).toHaveCount(0);
    const kept = proof.locator('p.retained > strong');
    await expect(kept).toHaveText('The final reading remains.');
    if (browserName === 'chromium') {
      await kept.scrollIntoViewIfNeeded();
      await proof.screenshot({ path: info.outputPath('exported-xhtml.png') });
    }
  } finally { await proof.close(); }
  await chooseEPUB(page, 'edited-paragraph.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(discarded).toHaveCount(0);
  await expect(final).toBeVisible();
  await expect(final.locator('..')).toHaveCSS('text-align', 'center');
});

test('splits and joins styled paragraphs in the original EPUB package', async ({ page, context, browserName }, info) => {
  const splitSource = '<blockquote class="record"><p class="line" style="text-align:center"><strong>First reading.&#x20;Second &amp; last reading.</strong></p></blockquote>';
  const joinSource = '<p class="run"><em>Continuing</em></p>\n  <p class="run"><strong>&#x20;the notes.</strong></p>';
  const originalBytes = makeEPUB({ extraMarkup: splitSource + joinSource });
  await page.goto('book-studio.html');
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toBeVisible();
  await chooseEPUB(page, 'paragraph-boundaries.epub', originalBytes);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const quote = editor.locator('blockquote p');
  const joined = editor.locator('p').filter({ has: page.locator('em').filter({ hasText: /^Continuing$/u }) });
  const verify = async () => {
    await expect(quote).toHaveCount(2);
    await expect(quote.nth(0).locator('strong')).toHaveText('First reading.');
    await expect(quote.nth(1).locator('strong')).toHaveText('Second & last reading.');
    await expect(quote.nth(1)).toHaveCSS('text-align', 'center');
    await expect(joined).toHaveText('Continuing the notes.');
    await expect(joined.locator('strong')).toHaveText('the notes.');
  };
  await selectRun(quote.locator('strong'), 'First reading. ', '', 'Second & last reading.');
  await page.keyboard.press('Enter');
  await expect(quote).toHaveCount(2);
  const joinRight = editor.getByText('the notes.', { exact: true });
  await selectRun(joinRight, '', '', ' the notes.');
  await page.keyboard.press('Backspace');
  await verify();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(joined).toHaveText('Continuing');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await verify();

  const status = page.getByRole('status').filter({ hasText: /could not|supports |is ready in your downloads|did not reproduce/u });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(status).toHaveText(/is ready in your downloads/u);
  const result = info.outputPath('paragraph-boundaries.epub');
  await (await pending).saveAs(result);
  const bytes = await readFile(result);
  const original = unzipSync(originalBytes), archive = unzipSync(bytes);
  expect(Object.keys(archive).sort()).toEqual(Object.keys(original).sort());
  expect(strFromU8(archive[firstChapter]!)).toBe(strFromU8(original[firstChapter]!)
    .replace(splitSource, '<blockquote class="record"><p class="line" style="text-align:center"><strong>First reading.&#x20;</strong></p><p class="line" style="text-align:center"><strong>Second &amp; last reading.</strong></p></blockquote>')
    .replace(joinSource, '<p class="run"><em>Continuing</em><strong>&#x20;the notes.</strong></p>'));
  for (const path of Object.keys(original)) {
    if (path !== firstChapter) expect(archive[path], path).toEqual(original[path]);
  }
  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, archive);
    await expect(proof.locator('blockquote.record > p.line')).toHaveCount(2);
    await expect(proof.locator('p.run > strong')).toHaveText('the notes.');
    if (browserName === 'chromium') {
      await proof.locator('blockquote.record').scrollIntoViewIfNeeded();
      await proof.screenshot({ path: info.outputPath('exported-xhtml.png') });
    }
  } finally { await proof.close(); }
  await chooseEPUB(page, 'paragraph-boundaries-edited.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await verify();
});

test('centers a long selection and downloads the original EPUB layout', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('book-studio.html');
  const rows = Array.from({ length: 80 }, (_, i) => '<p class="verse">Verse number ' + (i + 1) + '.</p>').join('');
  const source = makeEPUB({ extraMarkup: '<p>Keep this introduction.</p>' + rows });
  await chooseEPUB(page, 'verses.epub', source);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const verses = editor.locator('p').filter({ hasText: /^Verse number /u });
  await expect(verses).toHaveCount(80);
  await verses.first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+End');
  await page.getByRole('button', { name: 'Align center', exact: true }).click();
  await expect(verses.first()).toHaveCSS('text-align', 'center');
  await expect(verses.last()).toHaveCSS('text-align', 'center');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const file = info.outputPath('centered-verses.epub');
  await (await pending).saveAs(file);
  const bytes = await readFile(file);
  const xhtml = strFromU8(unzipSync(source)[firstChapter]);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toBe(xhtml.replaceAll('<p class="verse">', '<p class="verse" style="text-align:center!important">'));
  await chooseEPUB(page, 'centered-verses.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(verses).toHaveCount(80);
  await expect(verses.nth(39)).toHaveCSS('text-align', 'center');
  await verses.nth(39).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('reopened-verses.png') });
});

test('realigns one imported quote in the original EPUB without changing its stylesheet', async ({ page, context, browserName }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('book-studio.html');
  const original = makeScopedStyleEPUB();
  await chooseEPUB(page, 'epigraphs.epub', original);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const line = 'The river leaves a record.';
  const adjacent = 'The record belongs to everyone.';
  const quote = editor.locator('blockquote p').filter({ hasText: line });
  await expect(quote).toHaveCSS('text-align', 'center');
  await quote.click();
  await page.getByRole('button', { name: 'Align right', exact: true }).click();
  await expect(quote).toHaveCSS('text-align', 'right');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(quote).toHaveCSS('text-align', 'center');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(quote).toHaveCSS('text-align', 'right');
  await expect(editor.locator('blockquote p').filter({ hasText: adjacent })).toHaveCSS('text-align', 'center');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const saved = info.outputPath('realigned-epigraphs.epub');
  await (await pending).saveAs(saved);
  const bytes = await readFile(saved);
  const source = unzipSync(original), output = unzipSync(bytes);
  expect(Object.keys(output).sort()).toEqual(Object.keys(source).sort());
  for (const path of Object.keys(source)) {
    if (path !== firstChapter) expect(output[path], path).toEqual(source[path]);
  }
  expect(strFromU8(output[firstChapter]!)).toBe(strFromU8(source[firstChapter]!)
    .replace('text-align:right">' + line, 'text-align:right;text-align:right!important">' + line));

  const proof = await context.newPage();
  try {
    await openEPUBChapter(proof, output);
    await expect(proof.getByText(line, { exact: true })).toHaveCSS('text-align', 'right');
    await expect(proof.getByText(adjacent, { exact: true })).toHaveCSS('text-align', 'center');
    if (browserName === 'chromium') {
      await proof.locator('#opening').screenshot({ path: info.outputPath('exported-xhtml.png') });
    }
  } finally {
    await proof.close();
  }
  await chooseEPUB(page, 'realigned-epigraphs.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(quote).toHaveCSS('text-align', 'right');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const reader = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(reader.getByText(line, { exact: true })).toHaveCSS('text-align', 'right');
});

test('keeps scoped EPUB quote styling in the writer, preview and reopened export', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'field-notes.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(makeScopedStyleEPUB()) });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const paragraph = editor.getByText('The river leaves a record.', { exact: true });
  await expect(editor.locator('blockquote p').filter({ hasText: 'The river leaves a record.' })).toHaveCSS('text-align', 'center');
  await expect(paragraph).toHaveCSS('font-style', 'italic');
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Read it carefully.');
  await expect(editor.getByText('The river leaves a record. Read it carefully.', { exact: true })).toBeVisible();
  await page.getByLabel('Author', { exact: true }).fill('Field team');

  const reader = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const quote = reader.locator('blockquote p').filter({ hasText: 'The river leaves a record. Read it carefully.' });
  const checkPreview = async () => {
    await page.getByRole('button', { name: 'Book preview', exact: true }).click();
    await expect(quote).toHaveCSS('text-align', 'center');
    await expect(quote).toHaveCSS('margin-inline-start', '32px');
    await expect(quote.locator('em')).toHaveText('The river leaves a record. Read it carefully.');
    await expect(reader.getByText('Ordinary text outside the opening.', { exact: true })).toHaveCSS('text-align', 'left');
  };
  await checkPreview();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const path = info.outputPath('scoped-styles.epub');
  await (await download).saveAs(path);
  await picker.setInputFiles(path);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await checkPreview();
  await quote.scrollIntoViewIfNeeded();
  await page.locator('iframe[title="Manuscript reading preview"]').screenshot({ path: info.outputPath('scoped-styles-reopened.png') });
});

test('keeps a manuscript title first and handles both paragraph boundaries without blank lines', async ({ page }) => {
  await page.goto('book-studio.html');
  const section = { id: 'arrival', title: 'Arrival', kind: 'chapter', titleFromHeading: true,
    body: { type: 'doc', content: ['Arrival', 'Wind', 'Rain'].map((text, i) => ({
      type: i ? 'paragraph' : 'heading', ...(!i && { attrs: { level: 1 } }), content: [{ type: 'text', text }],
    })) } };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Arrival.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      format: 'fountain-book', version: 1, id: 'test', title: 'Weather', author: 'Atlas', language: 'en',
      description: '', sections: [section],
    })),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const breaks = writer.locator('hr[data-fountain-page-break]');
  await writer.locator('h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Enter');
  await expect(breaks).toHaveCount(0);
  await expect(writer.locator('h1')).toHaveText('Arrival');
  await writer.locator('p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Enter');
  await expect(breaks.locator('+ p')).toHaveText('Wind');
  await page.keyboard.press('End');
  await page.keyboard.press('Meta+Enter');
  await expect(breaks.locator('+ p')).toHaveText(['Wind', 'Rain']);
  await expect(writer.locator('p')).toHaveCount(2);
});

test('starts a new page at a formatted caret in one undo step and resumes typing after the break', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const breaks = writer.locator('hr[data-fountain-page-break]');
  await writer.click();
  await button('Bold').click();
  await page.keyboard.insertText('North.South.');
  await page.keyboard.press('Home');
  for (const _ of 'North.') await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+Enter');
  await expect(writer).toHaveText('North.South.');
  await expect(breaks).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Control+Enter');
  await expect(breaks).toHaveCount(1);
  await expect(writer.locator('strong')).toHaveText(['North.', 'South.']);
  await button('Undo').click();
  await expect(breaks).toHaveCount(0);
  await expect(writer.locator('strong')).toHaveText('North.South.');
  await button('Start new page here').click();
  await expect(breaks).toHaveCount(1);
  await page.keyboard.insertText('Heading ');
  await expect(writer.locator('strong')).toHaveText(['North.', 'Heading South.']);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(breaks.locator('+ p')).toHaveText('Heading South.');
  await writer.screenshot({ path: info.outputPath('cursor-break.png') });
  await button('Page layout').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  await expect(sheets.filter({ hasText: 'North.' })).toHaveCount(1);
  await expect(sheets.filter({ hasText: 'Heading South.' })).toHaveCount(1);
  const north = Number(await sheets.filter({ hasText: 'North.' }).getAttribute('data-fountain-page'));
  await expect(sheets.filter({ hasText: 'Heading South.' })).toHaveAttribute('data-fountain-page', String(north + 1));
});

test('retains publisher styles across a cursor page break on EPUB reopen', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'readings.epub', makeEPUB({
    extraMarkup: '<p class="rule"><em>North bank. South bank.</em></p>',
  }));
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await manuscript.getByText('North bank. South bank.', { exact: true }).click();
  await page.keyboard.press('Home');
  for (const _ of 'North bank. ') await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+Enter');
  const marker = manuscript.locator('hr[data-fountain-page-break="true"]');
  await expect(marker.locator('+ p')).toHaveText('South bank.');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(' at low tide.');
  await expect(marker.locator('+ p')).toHaveText('South bank at low tide.');
  await manuscript.getByText('North bank.', { exact: true }).click();
  await page.keyboard.press('Home');
  await page.keyboard.type('Upper ');
  await expect(marker.locator('xpath=preceding-sibling::p[1]')).toHaveText('Upper North bank.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('proof.epub');
  await (await pending).saveAs(file);
  const bytes = await readFile(file);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toContain('<p class="rule"><em>South bank at low tide.</em></p>');
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toContain('<p class="rule"><em>Upper North bank. </em></p>');
  await chooseEPUB(page, 'reopened.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(marker.locator('+ p')).toHaveText('South bank at low tide.');
  await marker.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('proof.png') });
  await marker.locator('+ p').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(marker).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await expect(manuscript.locator('p').filter({ hasText: 'Upper North bank. South bank at low tide.' })).toHaveCount(1);
  const joined = info.outputPath('joined.epub');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  await (await download).saveAs(joined);
  const restored = strFromU8(unzipSync(await readFile(joined))[firstChapter]);
  expect(restored).toContain('<p class="rule"><em>Upper North bank. </em><em>South bank at low tide.</em></p>');
  expect(restored).not.toContain('data-fountain-page-break');
});

test('moves a page break in an imported book and reopens the original layout', async ({ page }, info) => {
  const marker = '<hr data-fountain-page-break="true" style="page-break-after:always"/>';
  const passage = '<p>First quote.</p>' + marker + '<p>Second quote.</p><p>Opening passage.</p>';
  const input = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'quotes.epub', input);
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const breaks = manuscript.locator('hr[data-fountain-page-break="true"]');
  await expect(breaks).toHaveCount(1);
  const second = manuscript.getByText('Second quote.', { exact: true });
  await second.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(breaks).toHaveCount(0);
  await expect(second).toHaveText('Second quote.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(breaks.locator('+ p')).toHaveText('Second quote.');
  const first = manuscript.getByText('First quote.', { exact: true });
  await first.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  await expect(breaks).toHaveCount(0);
  await expect(first).toHaveText('First quote.');
  await expect(second).toHaveText('Second quote.');
  await second.click();
  await page.getByRole('button', { name: 'Insert page break' }).click();
  await expect(breaks.locator('+ p')).toHaveText('Opening passage.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('moved.epub');
  await (await pending).saveAs(file);
  const bytes = await readFile(file);
  expect(strFromU8(unzipSync(bytes)[firstChapter])).toContain('<p>First quote.</p><p>Second quote.</p><hr');
  await chooseEPUB(page, 'moved.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(breaks).toHaveCount(1);
  await expect(breaks.locator('+ p')).toHaveText('Opening passage.');
  await breaks.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('moved.png') });
});

test('keeps imported page breaks editable and exports an authored break in the EPUB', async ({ page }, info) => {
  const { mimetype, ...files } = unzipSync(makeEPUB({
    extraMarkup: '<p>Before the boundary.</p><hr class="page-marker"/><p>After the boundary.</p><p>Final passage.</p>',
  }));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
    '<style>.page-marker { page-break-before:always; display:none }</style></head>'));
  const input = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'field-report.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(input) });
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const breaks = manuscript.locator('hr[data-fountain-page-break="true"]');
  await expect(breaks).toHaveCount(1);
  await expect(breaks.first()).toHaveAccessibleName('Page break');
  await manuscript.getByText('After the boundary.', { exact: true }).click();
  await page.getByRole('button', { name: 'Insert page break' }).click();
  await expect(breaks).toHaveCount(2);
  await expect(breaks.last().locator('+ p')).toHaveText('Final passage.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(breaks).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(breaks).toHaveCount(2);
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const previewBreaks = preview.getByRole('separator', { name: 'Page break', exact: true });
  await expect(previewBreaks).toHaveCount(2);
  await expect(previewBreaks.first()).toBeVisible();
  await expect(previewBreaks.first().locator('+ p')).toHaveText('After the boundary.');
  expect(await previewBreaks.first().evaluate(marker => getComputedStyle(marker, '::after').content)).toBe('"Page break"');
  await previewBreaks.first().scrollIntoViewIfNeeded();
  await page.locator('iframe[title="Manuscript reading preview"]').screenshot({ path: info.outputPath('stylesheet-page-break.png') });
  const originalDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const originalOutput = info.outputPath('original-page-breaks.epub');
  await (await originalDownload).saveAs(originalOutput);
  const originalChapter = strFromU8(unzipSync(await readFile(originalOutput))[firstChapter]);
  expect(originalChapter).toContain('<hr class="page-marker"/>');
  expect(originalChapter).toMatch(/After the boundary\.<\/p><hr data-fountain-page-break="true"[^>]+break-after:page"\/><p>Final passage\./u);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const output = info.outputPath('page-breaks.epub');
  await (await download).saveAs(output);
  const archive = unzipSync(await readFile(output));
  const chapter = strFromU8(archive['EPUB/chapter-2.xhtml']!);
  expect(chapter.match(/page-break-after:always;break-after:page/g)).toHaveLength(2);
  await picker.setInputFiles(output);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button')).toHaveCount(3);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(breaks).toHaveCount(2);
  await picker.setInputFiles(originalOutput);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button')).toHaveCount(4);
  await expect(breaks).toHaveCount(2);
  await expect(breaks.last().locator('+ p')).toHaveText('Final passage.');
  await breaks.last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('reopened-original-breaks.png') });
});

test('publish and reopen a long book with every chapter and contents link in order', async ({ page }, info) => {
  const sections: Book['sections'] = Array.from({ length: 586 }, (_, i) => ({
    id: 'station-' + i,
    kind: i === 0 ? 'front' : 'chapter',
    title: i === 0 ? 'Preface' : 'Station ' + i,
    body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Field record ' + i + '.' }] }] },
  }));
  const chart = unzipSync(makeEPUB())[imagePath]!;
  const chartSource = 'data:image/png;base64,' + Buffer.from(chart).toString('base64');
  const last = sections[sections.length - 1]!;
  last.body = { ...last.body, content: [...last.body.content!, {
    type: 'image_super', attrs: { src: chartSource, alt: chartAlt },
  }] };
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'coastal-records', title: 'Coastal records',
    author: 'Field editor', language: 'en', description: '', sections,
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coastal-records.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const file = info.outputPath('coastal-records.epub');
  await (await download).saveAs(file);
  const result = importEPUB(await readFile(file), createLabContext({ epubNavigation: true }).schema);
  expect(result.metadata.identifier).toBe(book.id);
  const contents = readEPUBContents(result.document);
  expect(contents?.entries.map(entry => entry.label)).toEqual(['Title page', ...sections.map(s => s.title)]);
  expect(contents?.entries.every(entry => !!entry.target)).toBe(true);
  const reading = result.document.content.slice(2); // title page and in-book contents precede the preface
  expect(reading.map(node => node.attrs.title)).toEqual(sections.map(s => s.title));
  expect(reading.map(node => node.content.find(block => block.type.name === 'paragraph')?.textContent))
    .toEqual(sections.map((_, i) => 'Field record ' + i + '.'));
  expect(reading.at(-1)?.content.find(node => node.type.name === 'image_super')?.attrs.src).toBe(chartSource);
  await page.getByLabel('Book title', { exact: true }).fill('Working draft');
  await page.getByRole('button', { name: 'Station 585', exact: true }).click();
  const body = page.locator('.sheet [contenteditable=true]').first();
  await body.getByText('Field record 585.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Private edit.');
  const transfer = await page.evaluateHandle(base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'coastal-records.epub', { type: 'application/epub+zip' }));
    return data;
  }, (await readFile(file)).toString('base64'));
  await page.getByRole('button', { name: /Drop or open manuscripts/ }).dispatchEvent('drop', { dataTransfer: transfer });
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Coastal records' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Field editor');
  await expect(page.locator('.book-outline .section-link')).toHaveCount(587); // title page, preface and 585 chapters
  await page.getByRole('button', { name: 'Station 585', exact: true }).click();
  await expect(body).toContainText('Field record 585.');
  await expect(body).not.toContainText('Private edit');
  const image = body.getByRole('img', { name: chartAlt });
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(320);
  await tabs.getByRole('button', { name: 'Working draft' }).click();
  await expect(body).toContainText('Private edit');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(body).not.toContainText('Private edit');
});

test('keeps unattached Markdown image paths off the network in Write, preview and print layout', async ({ page }) => {
  const requested: string[] = [];
  await page.route('**/*private-figure*', route => {
    requested.push(route.request().url());
    return route.abort();
  });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Field.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Field study\n\n![Private chart](figures/private-figure.png)\n\nSee ![Private inset](../private-figure-inset.png).'),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor.getByRole('img', { name: 'Private chart' })).toBeVisible();
  await expect(editor.getByRole('img', { name: 'Private inset' })).toBeVisible();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(editor.getByRole('img', { name: 'Private chart' })).toBeVisible();
  await page.getByRole('button', { name: 'Check links and images' }).click();
  await expect(page.getByText('2 images use local paths.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.getByRole('heading', { name: 'Field study' })).toBeVisible();
  await expect(preview.getByText('[Local image: Private chart]')).toBeVisible();
  await expect(preview.getByText('See [Local image: Private inset].')).toBeVisible();
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await expect(page.getByText(/2 images could not be loaded/).first()).toBeVisible();
  expect(requested).toEqual([]);
});

test('reviews web artwork before EPUB export and attaches a local copy across chapters', async ({ page }, info) => {
  const png = Buffer.from(unzipSync(makeEPUB())[imagePath]);
  const url = 'https://art.example.org/map.png?token=private';
  let requests = 0;
  await page.route('https://art.example.org/**', route => {
    requests++;
    return route.fulfill({ body: png, contentType: 'image/png' });
  });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Coast.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# River\n\n![Valley](' + url + ')\n\n# Lake\n\nSee ![Inlet](' + url + ') here.'),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const image = editor.getByRole('img', { name: 'Valley' });
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(320);
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('Field team');
  const before = requests;
  const check = page.getByRole('button', { name: 'Check links and images' });
  await check.click();
  const report = page.locator('.export-review').filter({ hasText: '2 images load from the web' });
  await expect(report).toBeVisible();
  await expect(report).not.toContainText('token');
  await expect(report.getByRole('button', { name: /^Find image/ })).toHaveCount(2);
  await expect(report.getByRole('button', { name: 'Choose local images' })).toBeDisabled();
  const match = report.getByLabel('Match web images by filename');
  await match.check();
  const choose = () => report.getByLabel('Local illustration files').setInputFiles({
    name: 'map.png', mimeType: 'image/png', buffer: png,
  });
  await choose();
  await expect(report.locator('.attachment-match')).toContainText('art.example.org/map.png (2 uses)');
  await report.screenshot({ path: info.outputPath('web-artwork.png') });
  await expect(image).toHaveAttribute('src', url);
  await match.uncheck();
  await expect(report.locator('.attachment-match')).toHaveCount(0);
  await match.check();
  await choose();
  await report.getByRole('button', { name: 'Attach matching images' }).click();
  expect(requests).toBe(before);
  await expect(image).toHaveAttribute('src', /^data:image\/png/);
  await expect(check).toBeFocused();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const files = unzipSync(await readFile(await (await pending).path()));
  const pictures = Object.keys(files).filter(path => path.endsWith('.png'));
  expect(pictures).toHaveLength(1);
  expect(Buffer.from(files[pictures[0]])).toEqual(png);
  for (const [index, alt] of [[2, 'Valley'], [3, 'Inlet']] as const) {
    const markup = strFromU8(files['EPUB/chapter-' + index + '.xhtml']);
    expect(markup).toContain('alt="' + alt + '"');
    expect(markup).not.toContain('art.example.org');
  }
  await page.getByRole('button', { name: 'Undo attached images' }).click();
  await expect(image).toHaveAttribute('src', url);
  await expect(report).toBeVisible();
});

test('attaches missing illustrations after writing and undoes the batch across chapters', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const png = Buffer.from(unzipSync(makeEPUB())[imagePath]);
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Water.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# River\n\nDraft.\n\n![Water levels](figures/chart.png)\n\n# Lake\n\nSee ![Lake levels](figures/chart.png) here.\n\n![Depth](depth.png)'),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const chart = editor.getByRole('img', { name: 'Water levels' });
  await editor.getByText('Draft.').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Revised.');
  const check = page.getByRole('button', { name: 'Check links and images', exact: true });
  await check.click();
  await expect(page.getByText(/3 images use local paths/)).toBeVisible();
  const choose = async () => {
    const pending = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose local images' }).click();
    await (await pending).setFiles({ name: 'chart.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('.attachment-match')).toContainText('figures/chart.png (2 uses)');
  };
  await choose();
  await page.locator('.export-review').filter({ hasText: 'Choose local images' }).screenshot({ path: info.outputPath('local-images.png') });
  await page.getByRole('button', { name: 'Cancel image review' }).click();
  await expect(chart).not.toHaveAttribute('src', /.+/);
  await choose();
  const apply = page.getByRole('button', { name: 'Attach matching images' });
  await apply.click();
  await expect(apply).toHaveCount(0);
  await expect(check).toBeFocused();
  await expect(page.getByText(/1 image uses a local path/)).toBeVisible();
  await expect(chart).toHaveAttribute('src', /^data:image\/png/);
  await expect(editor.getByText('Draft. Revised.')).toBeVisible();
  await outline.getByRole('button', { name: 'Lake', exact: true }).click();
  const lake = editor.getByRole('img', { name: 'Lake levels' });
  await expect(lake).toHaveAttribute('src', /^data:image\/png/);
  await page.getByRole('button', { name: 'Undo attached images' }).click();
  await expect(lake).not.toHaveAttribute('src', /.+/);
  await outline.getByRole('button', { name: 'River', exact: true }).click();
  await expect(chart).not.toHaveAttribute('src', /.+/);
  await expect(editor.getByText('Draft. Revised.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.getByText('Draft.', { exact: true })).toBeVisible();
});

test('repairs a damaged WebP companion without replacing the original draft on a failed decode', async ({ page }) => {
  const webp = await readFile('tests/fixtures/whiteboard-readiness.webp');
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await expect(picker).toHaveAttribute('accept', /\.gif,\.webp/);
  await picker.setInputFiles([
    { name: 'Repair.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes\n\n![Marsh](map.webp)') },
    { name: 'map.webp', mimeType: 'image/webp', buffer: webp.subarray(0, 12) },
  ]);
  const picture = page.getByRole('textbox', { name: 'Manuscript text', exact: true }).getByRole('img', { name: 'Marsh' });
  await expect(picture).toBeVisible();
  await expect(picture).not.toHaveAttribute('src', /.+/);
  await page.getByRole('button', { name: 'Check links and images' }).click();
  const repair = page.getByLabel('Local illustration files');
  await expect(repair).toHaveAttribute('accept', /\.gif,\.webp/);
  await repair.setInputFiles({ name: 'map.webp', mimeType: 'image/webp', buffer: webp });
  await expect(page.locator('.attachment-match')).toContainText('map.webp (1 use)');
  await expect(picture).not.toHaveAttribute('src', /.+/);
  await page.getByRole('button', { name: 'Attach matching images' }).click();
  await expect(picture).toHaveAttribute('src', 'data:image/webp;base64,' + webp.toString('base64'));
  await page.getByRole('button', { name: 'Undo attached images' }).click();
  await expect(picture).not.toHaveAttribute('src', /.+/);
});

test('keeps GIF and WebP illustrations through Markdown ZIP, EPUB export and reopening', async ({ page }) => {
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  const webp = await readFile('tests/fixtures/whiteboard-readiness.webp');
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles([
    { name: 'Atlas.md', mimeType: 'text/markdown', buffer: Buffer.from('# Estuary\n\n![Tide](tide.GIF)\n\nSee ![Marsh](art/map.webp) here.') },
    { name: 'tide.GIF', mimeType: 'image/gif', buffer: gif },
    { name: 'map.webp', mimeType: 'image/webp', buffer: webp },
  ]);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const check = async () => {
    for (const [name, type, data] of [['Tide', 'gif', gif], ['Marsh', 'webp', webp]] as const) {
      const img = editor.getByRole('img', { name });
      await expect(img).toHaveAttribute('src', 'data:image/' + type + ';base64,' + data.toString('base64'));
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    }
  };
  await check();
  const download = async (name: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    return readFile(await (await pending).path());
  };
  const zip = await download('Export Markdown');
  await picker.setInputFiles({ name: 'Marshes.zip', mimeType: 'application/zip', buffer: zip });
  await expect(editor).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Marshes', exact: true })).toBeVisible();
  await check();
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('Research team');
  const epub = await download('Export EPUB \u2193');
  const files = unzipSync(epub);
  for (const [ext, bytes] of [['gif', gif], ['webp', webp]] as const) {
    const key = Object.keys(files).find(path => path.endsWith('.' + ext));
    expect(key).toBeTruthy();
    expect(Buffer.from(files[key!])).toEqual(bytes);
  }
  await chooseEPUB(page, 'Published.epub', epub);
  await expect(tabs.getByRole('button', { name: 'Marshes', exact: true })).toHaveCount(2);
  await check();
});

test('drops the exported Markdown ZIP into a new tab without replacing the edited draft', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const png = unzipSync(makeEPUB())[imagePath];
  await page.getByLabel('Open book project file').setInputFiles([
    { name: 'River.md', mimeType: 'text/markdown', buffer: Buffer.from('# Estuary\n\nBefore sunset.\n\n![Levels](chart.png)') },
    { name: 'chart.png', mimeType: 'image/png', buffer: Buffer.from(png) },
  ]);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const image = editor.getByRole('img', { name: 'Levels' });
  await expect(image).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Markdown', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('River - Markdown.zip');
  const bytes = await readFile(await download.path());
  await editor.getByText('Before sunset.').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Private revision.');
  await expect(editor).toContainText('Private revision.');
  const transfer = await page.evaluateHandle(({ data, name }) => {
    const batch = new DataTransfer();
    batch.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name));
    return batch;
  }, { data: bytes.toString('base64'), name: download.suggestedFilename() });
  await page.locator('.manuscript-drop').dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'River', exact: true });
  await expect(tabs).toHaveCount(2);
  await expect(editor).toContainText('Before sunset.');
  await expect(editor).not.toContainText('Private revision.');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(320);
  await editor.screenshot({ path: info.outputPath('reopened-markdown-archive.png') });
  await tabs.first().click();
  await expect(editor).toContainText('Private revision.');
});

test('drops Markdown with local artwork, reopens the saved draft and exports the actual image', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const png = unzipSync(makeEPUB())[imagePath];
  const transfer = await page.evaluateHandle(bytes => {
    const batch = new DataTransfer();
    batch.items.add(new File([Uint8Array.from(bytes)], 'Water chart.png', { type: 'image/png' }));
    batch.items.add(new File(['# Measurements\n\n![Water levels](figures/Water%20chart.png)'], 'Rivers.md'));
    return batch;
  }, [...png]);
  await page.locator('.manuscript-drop').dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const chart = editor.getByRole('img', { name: 'Water levels' });
  await expect(chart).toBeVisible();
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('River team');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(chart).toBeVisible();
  await expect.poll(() => chart.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(320);
  await chart.screenshot({ path: info.outputPath('markdown-illustration.png') });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB \u2193', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const bytes = await readFile(await (await pending).path());
  const files = unzipSync(bytes);
  const picture = Object.keys(files).find(path => path.endsWith('.png'));
  expect(picture).toBeTruthy();
  expect(Buffer.from(files[picture!])).toEqual(Buffer.from(png));
  await chooseEPUB(page, 'Rivers.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Rivers' })).toHaveCount(2);
  await expect(chart).toBeVisible();
});

test('keeps Markdown subheading links working after editing and reopening an EPUB', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Survey.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Start\n\n[Details](#caf%C3%A9-notes)\n\n# Finish\n\n' + 'Observations.\n\n'.repeat(40) + '## **Café** notes\n\nEnd.'),
  });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await outline.getByRole('button', { name: 'Finish', exact: true }).click();
  await editor.getByRole('heading', { level: 2 }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' revised');
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('A. Writer');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB \u2193', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const bytes = await readFile(await (await pending).path());
  const files = unzipSync(bytes);
  const link = strFromU8(files['EPUB/chapter-2.xhtml']).match(/href="chapter-3\.xhtml#([^"]+)"/);
  expect(link).toBeTruthy();
  expect(strFromU8(files['EPUB/chapter-3.xhtml'])).toContain('id="' + link![1] + '"');
  await chooseEPUB(page, 'Survey.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Survey' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const target = preview.getByRole('heading', { name: 'Café notes revised', level: 2 });
  await expect(target).toHaveCount(1);
  await expect(target).not.toBeInViewport();
  await preview.getByRole('link', { name: 'Details', exact: true }).click();
  await expect(target).toBeInViewport();
});

test('edits Markdown chapters through the outline and publishes each heading once', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Voyage.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# **First** watch\n\n## Crew\n\nThree aboard. [Continue](#landfall)\n\n# Landfall\n\nWe arrived.'),
  });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor.getByRole('heading', { name: 'Crew', level: 2 })).toBeVisible();
  await expect(editor.locator('h1 strong')).toHaveText('First');
  await outline.getByRole('button', { name: 'Landfall', exact: true }).click();
  await editor.getByRole('heading', { name: 'Landfall' }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' at dawn');
  await expect(outline.getByRole('button', { name: 'Landfall at dawn', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Author', exact: true }).fill('A. Writer');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB \u2193', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads' })).toBeVisible();
  const bytes = await readFile(await (await pending).path());
  const files = unzipSync(bytes);
  const nav = strFromU8(files['EPUB/nav.xhtml']);
  expect(nav).toContain('>First watch</a>');
  expect(nav).toContain('>Landfall at dawn</a>');
  const link = strFromU8(files['EPUB/chapter-2.xhtml']).match(/href="chapter-3\.xhtml#([^"]+)"/);
  expect(link).toBeTruthy();
  expect(strFromU8(files['EPUB/chapter-3.xhtml'])).toContain('id="' + link![1] + '"');
  for (const item of [2, 3]) expect(strFromU8(files['EPUB/chapter-' + item + '.xhtml']).match(/<h1\b/g)).toHaveLength(1);
  await chooseEPUB(page, 'Voyage.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Voyage' })).toHaveCount(2);
  await outline.getByRole('button', { name: 'Landfall at dawn', exact: true }).click();
  await expect(editor.getByText('We arrived.', { exact: true })).toBeVisible();
});

test('keeps Markdown price ranges beside editable formulas across export and reopen', async ({ page }) => {
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  const price = 'A sample costs $5\u2013$8.';
  await picker.setInputFiles({
    name: 'Costs.md', mimeType: 'text/markdown',
    buffer: Buffer.from(price + ' Use $x^2$ for the estimate.\n\n$$\n\\sqrt{n}\n$$'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText(price);
  await expect(writer.locator('math msup')).toHaveText('x2');
  await writer.locator('[data-fountain-math=inline]').click();
  const input = writer.locator('textarea[aria-label="Edit math source"]:visible');
  await input.fill('x^3');
  await input.press('Enter');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Markdown', exact: true }).click();
  const buffer = await readFile(await (await pending).path());
  expect(buffer.toString()).toContain('$x^3$');
  await picker.setInputFiles({ name: 'Reopened.md', mimeType: 'text/markdown', buffer });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Reopened', exact: true })).toBeVisible();
  await expect(writer).toContainText(price);
  await expect(writer.locator('[data-fountain-math=inline]')).toHaveCount(1);
  await expect(writer.locator('math msup')).toHaveText('x3');
  await expect(writer.locator('math msqrt')).toHaveText('n');
});

test('downloads edited Markdown and reopens the linked manuscript in a separate tab', async ({ page }) => {
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({
    name: 'Journal.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Start\n\n[Continue](#end)\n\n# End\n\nWe arrived.'),
  });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await outline.getByRole('button', { name: 'End', exact: true }).click();
  await editor.getByRole('heading', { name: 'End' }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' of voyage');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Markdown', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.md$/);
  const buffer = await readFile(await download.path());
  expect(buffer.toString()).toContain('[Continue](#end-of-voyage)');
  await picker.setInputFiles({ name: 'Reopened.md', mimeType: 'text/markdown', buffer });
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Reopened', exact: true })).toBeVisible();
  await expect(tabs.getByRole('button', { name: 'Journal', exact: true })).toBeVisible();
  await expect(editor.locator('a')).toHaveAttribute('href', /^#fjs-chapter-/);
  await outline.getByRole('button', { name: 'End of voyage', exact: true }).click();
  await expect(editor.getByText('We arrived.', { exact: true })).toBeVisible();
});

test('open text, Markdown and Word as independent manuscripts and recover from a bad import', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const body = page.locator('.sheet [contenteditable=true]').first();
  await page.getByLabel('Book title', { exact: true }).fill('Current work');
  await body.fill('Keep my draft.');
  await picker.setInputFiles({ name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('# Literal\n\nLast paragraph') });
  await expect(body.locator('p')).toHaveCount(3);
  await expect(body.locator('p').first()).toHaveText('# Literal');
  await picker.setInputFiles({ name: 'Outline.md', mimeType: 'text/markdown', buffer: Buffer.from('# A heading\n\nA paragraph') });
  await expect(body.getByRole('heading', { name: 'A heading' })).toBeVisible();
  await picker.setInputFiles({ name: 'Damaged.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('invalid') });
  await expect(page.getByText(/Could not open Damaged.epub/)).toBeVisible();
  await expect(tabs.getByRole('button')).toHaveCount(3);
  await picker.setInputFiles('tests/fixtures/native-docx/cooling-report.docx');
  await expect(page.getByRole('button', { name: 'Experimental setup', exact: true })).toBeVisible();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close tab' }).click();
  await expect(tabs.getByRole('button', { name: 'Outline' })).toHaveAttribute('aria-current','page');
  await tabs.getByRole('button', { name: 'Current work' }).click();
  await expect(body).toHaveText('Keep my draft.');
  await body.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' More notes.');
  await expect(body).toHaveText('Keep my draft. More notes.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(body).toHaveText('Keep my draft.');
  expect(errors).toEqual([]);
});

async function compareChapterFiles(page: Page, saved: [string, string][], current: [string, string][]) {
  const file = (name: string, chapters: [string, string][]) => {
    const book: Book = {
      id: name, title: 'Station notes', author: 'Field team', format: 'fountain-book', version: 1, language: 'en', description: '',
      sections: chapters.map(([title, text], index) => ({ kind: 'chapter', id: name + index, title, body: {
        type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      } })),
    };
    return { name: name + '.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)) };
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles([
    file('old', saved),
    file('new', current),
  ]);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await tabs.getByRole('button').filter({ hasText: 'new.fbook' }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const compare = page.locator('.library-item').filter({ hasText: 'old.fbook' }).getByRole('button', { name: 'Compare with current draft' });
  await compare.click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript', exact: true });
  const chapters = dialog.locator('section');
  return { dialog, chapters, compare };
}

test('corrects swapped title matches without reusing a saved chapter', async ({ page }) => {
  const { dialog, chapters, compare } = await compareChapterFiles(page,
    [['Morning', 'Record the west sensor.'], ['Evening', 'Check the gate.']],
    [['Evening', 'Record the east sensor.'], ['Morning', 'Check the gate.']]);
  const unpair = dialog.getByRole('button', { name: 'Unpair' });
  await expect(unpair).toHaveCount(2);
  await unpair.first().click();
  await unpair.click();
  await expect(chapters).toHaveCount(4);
  const match = dialog.getByRole('button', { name: 'Match saved section' });
  const select = dialog.getByRole('combobox', { name: 'Saved section', exact: true });
  await match.first().click();
  await select.selectOption({ label: '1. Morning · Record the west sensor.' });
  await expect(chapters.first().locator('del')).toHaveText('west');
  await expect(chapters.first().locator('ins')).toHaveText('east');
  await match.click();
  await expect(select.locator('option:enabled')).toHaveCount(1);
  await select.selectOption({ label: '2. Evening · Check the gate.' });
  await expect(chapters).toHaveCount(2);
  await expect(chapters.last()).toContainText('Previously “Evening”');
  await dialog.getByRole('button', { name: 'Close comparison' }).click();
  await compare.click();
  await expect(dialog.getByText(/Matched by title with saved section/)).toHaveCount(2);
});

test('pairs renamed and repeated chapters for comparison without saving the matches', async ({ page }, info) => {
  const { dialog, chapters, compare } = await compareChapterFiles(page,
    [['Notes', 'First reading.'], ['Notes', 'Use the west sensor.']],
    [['Notes', 'First reading.'], ['Field notes', 'Use the east sensor.']]);
  const second = chapters.filter({ hasText: 'Field notes' });
  await expect(chapters).toHaveCount(4);
  await second.getByRole('button', { name: 'Match saved section' }).click();
  await second.getByRole('combobox', { name: 'Saved section', exact: true }).selectOption({ label: '2. Notes · Use the west sensor.' });
  await expect(chapters).toHaveCount(3);
  await expect(second.locator('del')).toHaveText('west');
  await expect(second.locator('ins')).toHaveText('east');
  await expect(second.getByRole('button', { name: 'Unpair' })).toBeFocused();
  await chapters.first().getByRole('button', { name: 'Match saved section' }).click();
  const remaining = chapters.first().getByRole('combobox', { name: 'Saved section', exact: true });
  await expect(remaining.locator('option:enabled')).toHaveCount(1);
  await remaining.selectOption({ index: 1 });
  await expect(chapters).toHaveCount(2);
  await expect(chapters.first()).toContainText('No section changes');
  await second.getByRole('button', { name: 'Show edits' }).click();
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('paired.png') });
  await second.getByRole('button', { name: 'Unpair' }).click();
  await expect(chapters).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Close comparison' }).click();
  await compare.click();
  await expect(chapters).toHaveCount(4);
  await expect(dialog.getByRole('button', { name: 'Unpair' })).toHaveCount(0);
});

test('compares nested contents and their destinations across EPUB editions', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const file = (name: string, contents?: string) => ({ name, mimeType: 'application/epub+zip',
    buffer: Buffer.from(makeEPUB({ contents, extraMarkup: '<h2 id="readings">Sensor readings</h2>' })) });
  await page.getByLabel('Open book project file').setInputFiles([file('old.epub'), file('new.epub', pairedContents)]);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await tabs.getByRole('button').filter({ hasText: 'new.epub' }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.locator('.library-item').filter({ hasText: 'old.epub' }).getByRole('button', { name: 'Compare with current draft' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript', exact: true });
  const toggle = dialog.getByText('Compare contents and destinations');
  await expect(dialog.locator('.outline-comparison li')).toHaveCount(0);
  await toggle.click();
  const before = dialog.getByRole('figure', { name: 'Saved outline' });
  const after = dialog.getByRole('figure', { name: 'Current outline' });
  await expect(before.locator('li')).toHaveCount(2);
  await expect(after.locator('li')).toHaveCount(3);
  await expect(after.locator('li li')).toContainText('Readings & trend');
  await expect(after.locator('li li .contents-destination')).toContainText('1. Observations / Sensor readings');
  await expect(after.locator('li').last()).toContainText('Field procedure');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('outlines.png') });
  await page.setViewportSize({ width: 375, height: 812 });
  await expect.poll(() => after.evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
    await before.evaluate(element => element.getBoundingClientRect().bottom));
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('phone.png') });
  await toggle.click();
  await expect(dialog.locator('.outline-comparison li')).toHaveCount(0);
});

test('compares two independently imported EPUB editions without changing either manuscript', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const file = (name: string, word: string) => ({ name, mimeType: 'application/epub+zip',
    buffer: Buffer.from(makeEPUB({ extraMarkup: '<p>Use the ' + word + ' sensor.</p>' })) });
  await page.getByLabel('Open book project file').setInputFiles([file('first.epub', 'west'), file('second.epub', 'east')]);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText('Use the west sensor.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await tabs.getByRole('button').filter({ hasText: 'second.epub' }).click();
  await expect(writer).toContainText('Use the east sensor.');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const compare = library.locator('.library-item').filter({ hasText: 'first.epub' }).getByRole('button', { name: 'Compare with current draft' });
  await expect(compare).toHaveAccessibleDescription(/first\.epub/u);
  await compare.click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript', exact: true });
  await expect(dialog).toContainText('Saved · first.epub');
  await expect(dialog).toContainText('Current · second.epub');
  await expect(dialog.locator('section')).toHaveCount(1);
  await expect(dialog.locator('section')).toContainText('Edited');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Show edits' }).click();
  await expect(dialog.locator('section del')).toHaveText('west');
  await expect(dialog.locator('section ins')).toHaveText('east');
  if (info.project.name === 'chromium') await dialog.screenshot({ path: info.outputPath('comparison.png') });
  await expect(dialog).toContainText('Matched by title');
  await dialog.getByRole('button', { name: 'Unpair' }).click();
  await expect(dialog.locator('section')).toHaveCount(2);
  await expect(dialog.locator('section').first()).toContainText('Added');
  await expect(dialog.locator('section').last()).toContainText('Removed');
  await dialog.getByRole('button', { name: 'Match saved section' }).click();
  await dialog.getByRole('combobox', { name: 'Saved section', exact: true }).selectOption({ index: 1 });
  await expect(dialog.locator('section del')).toHaveText('west');
  await expect(dialog.locator('section ins')).toHaveText('east');
  await page.keyboard.press('Escape');
  await expect(compare).toBeFocused();
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(writer).toContainText('Use the east sensor.');
  await tabs.getByRole('button').filter({ hasText: 'first.epub' }).click();
  await expect(writer).toContainText('Use the west sensor.');
});

test('distinguishes imported editions with the same book title after reload', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const file = (name: string, text: string) => ({ name, mimeType: 'application/epub+zip',
    buffer: Buffer.from(makeEPUB({ extraMarkup: '<p>' + text + '</p>' })) });
  await page.getByLabel('Open book project file').setInputFiles([
    file('review.epub', 'Review draft'), file('corrected.epub', 'New wording'), file('review.epub', 'Another revision'),
  ]);
  const title = 'Creek discharge field report';
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const editions = tabs.getByRole('button', { name: title, exact: true });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editions).toHaveCount(3);
  await expect(editions.first()).toHaveAccessibleDescription('1 of 2 · review.epub');
  await expect(editions.last()).toHaveAccessibleDescription('2 of 2 · review.epub');
  await expect(editions.nth(1)).toHaveAccessibleDescription('corrected.epub');
  await expect(writer).toContainText('Review draft');
  await editions.nth(1).click();
  await expect(writer).toContainText('New wording');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(writer).toContainText('New wording');
  await expect(editions.nth(1)).toHaveAttribute('aria-current', 'page');
  await expect(editions.last()).toHaveAccessibleDescription('2 of 2 · review.epub');
  if (info.project.name === 'chromium') await tabs.screenshot({ path: info.outputPath('editions.png') });
  await editions.last().click();
  await expect(writer).toContainText('Another revision');
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(title);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout', exact: true }).click();
  const archive = unzipSync(await readFile(await (await pending).path()));
  expect(strFromU8(archive['OEBPS/book.opf'])).toContain('<dc:title>' + title + '</dc:title>');
  expect(strFromU8(archive[firstChapter])).toContain('Another revision');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const project = JSON.parse(await readFile(await (await saved).path(), 'utf8'));
  expect(project.title).toBe(title);
  expect(project).not.toHaveProperty('importedFrom');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const entries = page.getByRole('region', { name: 'Manuscript library' }).locator('.library-entry');
  await expect(entries.filter({ hasText: 'review.epub' })).toHaveCount(2);
  await expect(entries.filter({ hasText: 'corrected.epub' })).toHaveCount(1);
});

test('opens mixed manuscript batches from the picker and editor drop while keeping the active draft', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Current manuscript');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.click();
  await page.keyboard.insertText('A draft still in progress.');

  const pick = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ }).click();
  const chooser = await pick;
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles([
    { name: 'First notes.txt', mimeType: 'text/plain', buffer: Buffer.from('The first note.') },
    { name: 'Second notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# The second note') },
  ]);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button')).toHaveText(['Current manuscript', 'First notes', 'Second notes']);
  await expect(tabs.getByRole('button', { name: 'First notes', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(editor).toHaveText('The first note.');
  await tabs.getByRole('button', { name: 'Second notes', exact: true }).click();
  await expect(editor.getByRole('heading', { name: 'The second note' })).toBeVisible();
  await tabs.getByRole('button', { name: 'Current manuscript', exact: true }).click();

  const input = [
    { name: 'Lost chapter.epub', type: 'application/epub+zip', bytes: [...Buffer.from('invalid')] },
    { name: 'Field guide.epub', type: 'application/epub+zip', bytes: [...makeEPUB()] },
    { name: 'review.pdf', type: 'application/pdf', bytes: [37, 80, 68, 70] },
    { name: 'maps.pdf', type: 'application/pdf', bytes: [37, 80, 68, 70] },
    { name: 'Last notes.txt', type: 'text/plain', bytes: [...Buffer.from('The last note.')] },
  ];
  const transfer = await page.evaluateHandle(files => {
    const batch = new DataTransfer();
    files.forEach(({ name, type, bytes }) => batch.items.add(new File([Uint8Array.from(bytes)], name, { type })));
    return batch;
  }, input);
  await editor.dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  await expect(tabs.getByRole('button')).toHaveText([
    'Current manuscript', 'First notes', 'Second notes', 'Creek discharge field report', 'Last notes',
  ]);
  await expect(tabs.getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText(/Could not open Lost chapter\.epub/u)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open review.pdf in PDF Studio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open maps.pdf in PDF Studio' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear maps.pdf', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open in PDF Studio', exact: true })).toBeVisible();
  await tabs.getByRole('button', { name: 'Last notes', exact: true }).click();
  await expect(editor).toHaveText('The last note.');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await tabs.getByRole('button', { name: 'Current manuscript', exact: true }).click();
  await expect(editor).toHaveText('A draft still in progress.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveText('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor).toHaveText('A draft still in progress.');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('imported-manuscripts.png') });
  await page.reload();
  await expect(editor).toHaveText('A draft still in progress.');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const library = page.getByRole('region', { name: 'Manuscript library' });
  await expect(library.getByRole('button', { name: /Last notes/u })).toBeVisible();
  await expect(library.getByRole('button', { name: /Creek discharge field report/u })).toBeVisible();
});

async function delayNotesImport(page: Page) {
  await page.addInitScript(() => {
    const originalText = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'Slow notes.txt') {
        await new Promise<void>(resolve => document.addEventListener('resume-file-read', () => resolve(), { once: true }));
      }
      return originalText.call(this);
    };
  });
}

const textFile = (name: string) => ({ name: name + '.txt', mimeType: 'text/plain', buffer: Buffer.from(name + ' body') });

test('keeps writing and open settings in the foreground when a manuscript finishes importing', async ({ page }, info) => {
  await delayNotesImport(page);
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Original draft');
  const picker = page.getByLabel('Open book project file');
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const start = async () => {
    await picker.setInputFiles(textFile('Slow notes'));
    await expect(page.getByRole('status').filter({ hasText: 'Opening Slow notes.txt' })).toBeVisible();
  };
  const finish = async (count: number) => {
    await page.evaluate(() => document.dispatchEvent(new Event('resume-file-read')));
    // An open modal makes the background navigation inert.
    await expect(page.locator('.manuscript-tabs button')).toHaveCount(count + 1);
    await expect(page.locator('.manuscript-tabs [aria-current="page"]')).toHaveText('Original draft');
  };
  await start();
  await writer.click();
  await page.keyboard.type('Still writing');
  await finish(1);
  await expect(page.getByText('Import complete. Find your book under Open manuscripts.')).toHaveCount(1);
  await expect(writer).toBeFocused();
  await page.keyboard.type(' here.');
  await expect(writer).toHaveText('Still writing here.');
  await start();
  await page.getByRole('button', { name: 'Language and direction' }).click();
  const code = page.getByLabel('Section language code');
  await code.fill('en-GB');
  await finish(2);
  await expect(code).toBeFocused();
  await expect(code).toHaveValue('en-GB');
  await page.getByRole('button', { name: 'Apply to section' }).click();
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'en-GB');
  await expect(page.getByText(/3 words here.*3 in book/u)).toBeVisible();
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('background-import.png'), fullPage: true });
  await tabs.getByRole('button', { name: 'Slow notes', exact: true }).last().click();
  await expect(writer).toHaveText('Slow notes body');
  await tabs.getByRole('button', { name: 'Original draft' }).click();
  await expect(writer).toHaveText('Still writing here.');
  await expect(page.locator('.sheet')).toHaveAttribute('lang', 'en-GB');
});

test('cancels pending manuscript imports without closing files already opened', async ({ page }) => {
  await delayNotesImport(page);
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Original draft');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles([textFile('Ready'), textFile('Slow notes'), textFile('Skipped')]);
  await expect(page.getByRole('status').filter({ hasText: 'Opening Slow notes.txt (2 of 3)' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Ready', exact: true })).toBeVisible();
  await picker.setInputFiles(textFile('Queued'));
  await expect(page.getByRole('status').filter({ hasText: 'Opening Slow notes.txt (2 of 4)' })).toBeVisible();
  await tabs.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel opening', exact: true }).click();
  await expect(page.getByRole('button', { name: /Drop or open manuscripts/u })).toBeFocused();
  await picker.setInputFiles(textFile('Retry'));
  await page.evaluate(() => document.dispatchEvent(new Event('resume-file-read')));
  await expect(tabs.getByRole('button')).toHaveText(['Original draft', 'Ready', 'Retry']);
  await expect(tabs.getByRole('button', { name: 'Retry', exact: true })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toHaveText('Ready body');
});

test('preserve EPUB and Word contents links targeting headings in one reading file', async ({ page }, info) => {
  const { mimetype, ...parts } = unzipSync(makeEPUB({
    contents: '<nav epub:type="toc"><h1>Field guide</h1><ol><li><a href="Text/observations.xhtml">The collection</a>' +
      '<ol><li><a href="Text/observations.xhtml#first">Part one</a></li>' +
      '<li><a href="Text/observations.xhtml#later">Part two</a></li></ol></li></ol></nav>',
    extraMarkup: '<h2 id="first">First entry</h2><p>Text of the first entry.</p>' +
      '<h2 id="later">Later entry</h2><p>Text of the later entry.</p>',
  }));
  parts['OEBPS/book.opf'] = strToU8(strFromU8(parts['OEBPS/book.opf']!).replace('<itemref idref="method"/>', ''));
  const source = zipSync({ mimetype: [mimetype!, { level: 0 }], ...parts });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  const input = { name: 'collection.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(source) };
  await picker.setInputFiles(input);
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await page.getByLabel('Author', { exact: true }).fill('Field editor');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText('Imported contents', { exact: true }).click();
  await page.getByRole('button', { name: 'Part two', exact: true }).press('Enter');
  const manuscript = page.locator('.sheet [contenteditable=true]').first();
  await expect(manuscript).toBeFocused();
  await expect(manuscript.getByRole('heading', { name: 'Later entry' })).toBeInViewport();
  await page.keyboard.insertText('Revised ');
  await expect(manuscript.getByRole('heading', { name: 'Revised Later entry' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(manuscript.getByRole('heading', { name: 'Later entry', exact: true })).toBeVisible();
  const verifyPreview = async () => {
    await page.getByRole('button', { name: 'Book preview' }).click();
    const preview = page.frameLocator('iframe');
    const contents = preview.getByRole('navigation', { name: 'Field guide', exact: true });
    await expect(contents.getByRole('heading')).toHaveText('Field guide');
    await expect(contents.locator('ol ol a')).toHaveText(['Part one', 'Part two']);
    await contents.getByRole('link', { name: 'Part two' }).click();
    await expect(preview.getByRole('heading', { name: 'Later entry' })).toBeInViewport();
  };
  await verifyPreview();
  const backup = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  await picker.setInputFiles({
    name: 'collection.fbook', mimeType: 'application/json', buffer: await readFile(await (await backup).path()),
  });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', {
    name: 'Creek discharge field report',
  })).toHaveCount(2);
  await verifyPreview();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const path = await (await download).path();
  const bytes = await readFile(path);
  const exported = importEPUB(bytes, createLabContext({ epubNavigation: true }).schema);
  const contents = readEPUBContents(exported.document)!;
  expect(contents.entries[0].children.map(entry => entry.label)).toEqual(['Part one', 'Part two']);
  expect(contents.entries[0].children.every(entry => !!entry.target)).toBe(true);

  const wordDownload = page.waitForEvent('download');
  const exportWord = page.getByRole('button', { name: 'Export Word document', exact: true });
  await exportWord.click();
  await expect(exportWord).toBeEnabled();
  const review = page.getByRole('button', { name: 'Download with these changes' });
  if (await review.isVisible()) await review.click();
  const wordPath = info.outputPath('linked-contents.docx');
  await (await wordDownload).saveAs(wordPath);
  const word = await readFile(wordPath);
  const xml = strFromU8(unzipSync(word)['word/document.xml']!);
  expect(xml).toContain('w:anchor=');
  const reopenedWord = importDOCX(word, createLabContext({ epubNavigation: true }).schema).document;
  const destinations = new Map<string, string>();
  const links = new Map<string, string>();
  for (const block of reopenedWord.content) {
    for (const inline of block.content) {
      if (inline.type.name === 'html_anchor') destinations.set('#' + String(inline.attrs.id), block.textContent);
      const link = inline.marks.find(mark => mark.type.name === 'link');
      if (link) links.set(inline.textContent, String(link.attrs.href));
    }
  }
  expect(destinations.get(links.get('Part one')!)).toBe('First entry');
  expect(destinations.get(links.get('Part two')!)).toBe('Later entry');
  for (const label of ['Part one', 'Part two']) {
    expect(reopenedWord.content.find(block => block.textContent === label)?.attrs.layout).toMatchObject({ indentStart: 14 });
  }
  await picker.setInputFiles({ ...input, buffer: bytes });
  await expect(page.locator('.book-outline .section-link')).toHaveCount(2); // Generated title page and the one imported section.
  await verifyPreview();
});

test('resize both sidebars and keep a usable writing area after reopening', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('book-studio.html');
  const left = page.getByRole('separator', { name: 'Resize manuscript outline' });
  const right = page.getByRole('separator', { name: 'Resize book details' });
  const width = (panel: string) => page.locator(panel).evaluate(e => e.getBoundingClientRect().width);
  const initialLeft = await width('.binder');
  const initialRight = await width('.inspector');
  for (const [divider, delta] of [[left, 90], [right, -60]] as const) {
    const box = (await divider.boundingBox())!;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(x + delta, box.y + 30, { steps: 4 });
    await page.mouse.up();
  }
  await expect.poll(() => width('.binder')).toBe(initialLeft + 90);
  await expect.poll(() => width('.inspector')).toBe(initialRight + 60);
  await right.press('ArrowRight');
  await page.reload();
  await expect.poll(() => width('.inspector')).toBe(initialRight + 44);
  await expect.poll(() => width('.binder')).toBe(initialLeft + 90);
  await page.screenshot({path: info.outputPath('resized-columns.png')});
  const toggle = (name: string) => page.getByRole('button', { name, exact: true });
  const writingWidth = await width('.writing');
  await toggle('Collapse manuscript outline').click();
  await expect(page.locator('.binder')).toBeHidden();
  await expect(page.locator('.inspector')).toBeVisible();
  expect(await width('.writing')).toBeGreaterThan(writingWidth + 250);
  await toggle('Collapse book settings').press('Enter');
  await expect(page.locator('.inspector')).toBeHidden();
  expect(await width('.writing')).toBeGreaterThan(1200);
  await page.screenshot({path: info.outputPath('collapsed-columns.png')});
  await toggle('Expand manuscript outline').click();
  await expect.poll(() => width('.binder')).toBe(initialLeft + 90);
  await toggle('Expand book settings').click();
  await expect.poll(() => width('.inspector')).toBe(initialRight + 44);
  await expect(page.locator('.inspector')).toContainText('These details describe the whole book');
  await page.setViewportSize({ width: 800, height: 800 });
  await expect.poll(() => width('.writing')).toBeGreaterThanOrEqual(320);
  const toolbar = page.locator('.sheet .fountain-toolbar');
  expect(await toolbar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(left).toBeHidden();
  await expect(right).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await left.dblclick();
  await expect.poll(() => width('.binder')).toBe(initialLeft);
  await expect.poll(() => width('.inspector')).toBe(initialRight + 44);
});

test('counts words and graphemes across manuscript bookmarks and direction spans', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[0]];
  const text = (text: string) => ({ type: 'text', text });
  book.sections[0].body = { type: 'doc', content: [{ type: 'paragraph', content: [
    text('Sun'), { type: 'html_anchor', attrs: { id: 'start' } }, text('ri'),
    { type: 'html_anchor', attrs: { id: 'end' }, content: [text('se')] },
    text(' Ca'), { type: 'inline_direction', attrs: { dir: 'ltr' }, content: [text('fe')] },
    text('\u0301'), { type: 'hard_break' }, text('Bay'),
  ] }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Sunrise.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.locator('bdi').click();
  await page.keyboard.press('Control+a');
  const count = page.locator('.sheet .manuscript-count');
  await expect(count).toHaveText('3 selected · 3 words here · 3 in book');
  await count.click();
  const dialog = page.getByRole('dialog', { name: 'Manuscript statistics' });
  for (const label of ['Selection', 'Whole book']) {
    await expect(dialog.getByRole('row', { name: new RegExp('^' + label) }).getByRole('cell')).toHaveText(['3', '15', '14']);
  }
});

test('counts a whole chapter and only the selected table column in manuscript statistics', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  book.sections[0].body = { type: 'doc', content: [paragraph('Daily tides'), {
    type: 'table', content: [
      { type: 'table_row', content: [
        { type: 'table_cell', content: [paragraph('East bay')] },
        { type: 'table_cell', attrs: { rowspan: 2 }, content: [paragraph('Rising tide'), paragraph('Falling tide')] },
      ] },
      { type: 'table_row', content: [{ type: 'table_cell', content: [paragraph('West')] }] },
    ],
  }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Tides.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const count = page.locator('.sheet .manuscript-count');
  const dialog = page.getByRole('dialog', { name: 'Manuscript statistics' });
  const selection = dialog.getByRole('row', { name: /^Selection/ }).getByRole('cell');
  await editor.getByText('Daily tides').click();
  await page.keyboard.press('Control+a');
  await expect(count).toContainText('9 selected');
  await count.click();
  await expect(selection).toHaveText(['9', '46', '42']);
  await page.keyboard.press('Escape');
  await editor.getByText('West', { exact: true }).click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(editor.locator('[data-fountain-selected-cell="true"]')).toHaveCount(2);
  await expect(count).toContainText('3 selected');
  await count.click();
  await expect(selection).toHaveText(['3', '12', '11']);
  await page.keyboard.press('Escape');
  await editor.getByText('West', { exact: true }).click();
  await editor.getByText('Rising tide', { exact: true }).click({ modifiers: ['Shift'] });
  await expect(editor.locator('[data-fountain-selected-cell="true"]')).toHaveCount(3);
  await count.click();
  await expect(selection).toHaveText(['7', '35', '32']);
});

test('reviews manuscript statistics and jumps from the breakdown to a chapter', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const title = page.getByLabel('Section title', { exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const count = page.locator('.sheet .manuscript-count');
  await title.fill('Arrival');
  await editor.fill('Early dawn');
  await button('Add chapter').click();
  await title.fill('The long road through the mountains and back again');
  await editor.fill('Cafe\u0301 🌲');
  await button('Add front matter').click();
  await title.fill('Dedication');
  await editor.fill('For Ada');
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await expect(count).toContainText('2 selected');
  await count.click();
  const dialog = page.getByRole('dialog', { name: 'Manuscript statistics' });
  const cells = (label: string) => dialog.getByRole('row').filter({ has: page.getByText(label, { exact: true }) }).getByRole('cell');
  await expect(cells('Selection')).toHaveText(['2', '7', '6']);
  await expect(cells('Whole book')).toHaveText(['5', '23', '20']);
  await expect(cells('Front matter')).toHaveText(['2', '7', '6']);
  await expect(cells('Chapters')).toHaveText(['3', '16', '14']);
  await dialog.screenshot({ path: info.outputPath('counts.png') });
  await page.keyboard.press('Escape');
  await expect(count).toBeFocused();
  await page.setViewportSize({ width: 360, height: 800 });
  await count.press('Enter');
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath('phone.png') });
  await dialog.getByRole('button', { name: '1. Arrival' }).click();
  await expect(title).toHaveValue('Arrival');
  await expect(editor).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' came');
  await count.click();
  await expect(cells('Chapters')).toHaveText(['4', '21', '18']);
  await expect(cells('Whole book')).toHaveText(['6', '28', '24']);
});

async function monitorLibrary(page: Page) {
  await page.addInitScript(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = transaction.apply(this, args);
      if (this.name === 'fountain-book-studio') Object.assign(window, { draftConnection: this });
      return tx;
    };
  });
  const disconnect = (notify: boolean) => page.evaluate(notify => {
    const db = (window as typeof window & { draftConnection: IDBDatabase }).draftConnection;
    db.close();
    if (notify) db.dispatchEvent(new Event('close'));
  }, notify);
  return disconnect;
}

test('recovers an unchanged manuscript when the local library disappears', async ({ page }) => {
  const disconnect = await monitorLibrary(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const text = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const status = page.locator('.save-state');
  await page.goto('book-studio.html');
  await text.fill('The only surviving copy');
  await expect(status).toHaveText('Saved locally');
  await disconnect(true);
  await expect(status).toHaveText('Autosave paused');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('fountain-book-studio');
    request.onsuccess = () => resolve();
    request.onblocked = () => reject(Error('Library still open'));
    request.onerror = () => reject(request.error);
  }));
  await button('Reconnect library').click();
  await expect(status).toHaveText('Local draft missing');
  await expect(text).toHaveText('The only surviving copy');
  await text.fill('Recovered and edited');
  await expect(status).toHaveText('Local draft missing');
  await button('Save as local copy').click();
  await expect(status).toHaveText('Saved locally');
  await page.reload();
  await expect(text).toHaveText('Recovered and edited');
});

test('resumes interrupted autosaves and protects a newer revision after another disconnect', async ({ page, context }) => {
  const disconnect = await monitorLibrary(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const text = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Station log');
  await text(page).fill('First observation');
  await saved(page);
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Observations.txt', mimeType: 'text/plain', buffer: Buffer.from('First readings'),
  });
  await expect(text(page)).toHaveText('First readings');
  await saved(page);
  await page.reload();
  await expect(text(page)).toHaveText('First readings');
  const inactive = page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Station log' });
  await disconnect(true);
  await expect(inactive).toBeDisabled();
  await expect(page.locator('.save-state')).toHaveText('Autosave paused');
  const reconnect = button('Reconnect library');
  await expect(reconnect).toBeVisible();
  await text(page).fill('Recovered observation');
  await expect(page.locator('.save-state')).toHaveText('Local save failed');
  await reconnect.click();
  await saved(page);
  await expect(inactive).toBeEnabled();
  await expect(text(page)).toHaveText('Recovered observation');

  const peer = await context.newPage();
  try {
    await peer.goto('book-studio.html');
    await expect(text(peer)).toHaveText('Recovered observation');
    await disconnect(false);
    await text(page).fill('My unsaved ending');
    await expect(reconnect).toBeVisible();
    await text(peer).fill('Newer ending in the other window');
    await saved(peer);
    await reconnect.click();
    await expect(page.locator('.save-state')).toHaveText('Draft conflict');
    await expect(text(page)).toHaveText('My unsaved ending');
    await button('Save as local copy').click();
    await saved(page);
    await page.reload();
    await expect(text(page)).toHaveText('My unsaved ending');
    await peer.reload();
    await expect(text(peer)).toHaveText('Newer ending in the other window');
  } finally { await peer.close(); }
});

test('reconnects the library without losing active, background or previously stored drafts', async ({ page }, info) => {
  const title = page.getByLabel('Book title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = page.locator('.save-state');
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('book-studio.html');
  await title.fill('Earlier project');
  await editor.fill('Preserve the stored edition.');
  await expect(saved).toHaveText('Saved locally');
  await page.addInitScript(() => {
    if (sessionStorage.getItem('test-open-failed')) return;
    sessionStorage.setItem('test-open-failed', 'yes');
    const open = IDBFactory.prototype.open;
    let attempts = 0;
    IDBFactory.prototype.open = function (name, ...args) {
      if (name === 'fountain-book-studio' && ++attempts <= 2) throw Error('Temporary storage error');
      return open.call(this, name, ...args);
    };
  });
  await page.reload();
  await title.fill('New field notes');
  await editor.fill('Background draft');
  await expect(saved).toHaveText('Local save failed');
  const reconnect = button('Reconnect library');
  await reconnect.click();
  await expect(page.getByText(/Could not reconnect/)).toBeVisible();
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Appendix.txt', mimeType: 'text/plain', buffer: Buffer.from('Original appendix'),
  });
  await expect(editor).toHaveText('Original appendix');
  await editor.fill('Current draft');
  await expect(saved).toHaveText('Local save failed');
  await expect(page.getByRole('alert')).toContainText('All 2 open manuscripts are unsaved');
  if (info.project.name === 'chromium') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath('disconnected.png') });
  }
  await reconnect.click();
  await expect(reconnect).toHaveCount(0);
  await expect(saved).toHaveText('Saved locally');
  await expect(button('Review unsaved draft')).toHaveCount(0);
  await expect(editor).toHaveText('Current draft');
  await button('Undo').click();
  await expect(editor).toHaveText('Original appendix');
  await button('Redo').click();
  await expect(editor).toHaveText('Current draft');
  await expect(saved).toHaveText('Saved locally');
  await page.reload();
  await expect(editor).toHaveText('Current draft');
  await tabs.getByRole('button', { name: 'New field notes' }).click();
  await expect(editor).toHaveText('Background draft');
  await button('Library').click();
  await page.getByRole('region', { name: 'Manuscript library' }).getByText('Earlier project', { exact: true }).click();
  await expect(editor).toHaveText('Preserve the stored edition.');
});

test('closes a storage-disabled tab only after checking a current project backup', async ({ page }, info) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...args) {
      if (name === 'fountain-book-studio') throw new Error('Storage unavailable');
      return open.call(this, name, ...args);
    };
  });
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.fill('Keep the first manuscript.');
  const open = page.getByLabel('Open book project file');
  await open.setInputFiles({ name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('First version') });
  await expect(editor).toHaveText('First version');
  await expect(button('Close tab')).toBeDisabled();
  const download = async () => {
    const pending = page.waitForEvent('download');
    await button('Save project file').click();
    return { name: 'Notes.fbook', mimeType: 'application/json', buffer: await readFile(await (await pending).path()) };
  };
  const verify = async (file: Awaited<ReturnType<typeof download>>) => {
    const choosing = page.waitForEvent('filechooser');
    await button('Check project backup').click();
    await (await choosing).setFiles(file);
  };
  const first = await download();
  const close = button('Close backed-up tab');
  await expect(close).toHaveCount(0);
  await verify(first);
  await expect(close).toBeVisible();
  await editor.fill('Later version');
  await expect(close).toHaveCount(0);
  await verify(first);
  await expect(page.getByText(/does not match the current draft/)).toBeVisible();
  await expect(close).toHaveCount(0);
  const latest = await download();
  await verify({ ...latest, buffer: Buffer.alloc(latest.buffer.length, 32) });
  await expect(page.getByText(/could not reopen this file/)).toBeVisible();
  await expect(close).toHaveCount(0);
  await verify(latest);
  await expect(close).toBeVisible();
  await expect(page.locator('.save-state')).toHaveText('Local save failed');
  if (info.project.name === 'chromium') await page.locator('.backup-check').screenshot({ path: info.outputPath('backup.png') });
  await close.click();
  await expect(editor).toHaveText('Keep the first manuscript.');
  await open.setInputFiles(latest);
  await expect(editor).toHaveText('Later version');
  await button('Add chapter').click();
  await editor.fill('Recover this section');
  page.once('dialog', prompt => prompt.accept());
  await button('Delete section').click();
  await expect(page.getByText(/Project files exclude the deleted section/)).toBeVisible();
  await expect(button('Check project backup')).toHaveCount(0);
  await expect(close).toHaveCount(0);
  await button('Restore section').click();
  await expect(editor).toHaveText('Recover this section');
  await expect(button('Check project backup')).toBeVisible();
});

test('shows a background save failure and returns to the affected draft for retry', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = page.locator('.save-state');
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await page.getByLabel('Book title', { exact: true }).fill('Field manual');
  await editor.fill('Original notes');
  await expect(saved).toHaveText('Saved locally');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Appendix.txt', mimeType: 'text/plain', buffer: Buffer.from('Appendix notes'),
  });
  await expect(editor).toHaveText('Appendix notes');
  await expect(saved).toHaveText('Saved locally');
  const manual = tabs.getByRole('button', { name: 'Field manual', exact: true });
  await manual.evaluate(tab => {
    if (!(tab instanceof HTMLButtonElement)) throw Error('Missing manuscript tab');
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'books' && args[0]?.book?.title === 'Appendix') {
        IDBObjectStore.prototype.put = put;
        tab.click();
        this.transaction.abort();
      }
      return request;
    };
  });
  await editor.fill('Keep this appendix change');
  await expect(editor).toHaveText('Original notes');
  await expect(saved).toHaveText('Saved locally');
  const warning = page.getByRole('alert').filter({ hasText: 'Local save failed for Appendix' });
  await expect(warning).toBeVisible();
  await editor.fill('Continue editing the manual');
  await expect(saved).toHaveText('Saved locally');
  await expect(warning).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await warning.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  if (info.project.name === 'chromium') await warning.screenshot({ path: info.outputPath('background-save.png') });
  await warning.getByRole('button', { name: 'Review unsaved draft' }).press('Enter');
  await expect(editor).toHaveText('Keep this appendix change');
  await expect(page.getByRole('button', { name: 'Close tab', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Retry local save' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(saved).toHaveText('Saved locally');
  await expect(saved).toBeFocused();
  await manual.click();
  await expect(warning).toHaveCount(0);
  await page.reload();
  await expect(editor).toHaveText('Continue editing the manual');
  await tabs.getByRole('button', { name: 'Appendix', exact: true }).click();
  await expect(editor).toHaveText('Keep this appendix change');
});

test('persists the edit arriving as the previous autosave completes', async ({ page }) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const saved = page.locator('.save-state');
  await title.fill('Starting manuscript');
  await expect(saved).toHaveText('Saved locally');
  // Run an ordinary input event in the microtask after IndexedDB reports
  // completion, before any later promise cleanup can run.
  await title.evaluate(input => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'books' && args[0]?.book?.title === 'First edit') {
        IDBObjectStore.prototype.put = put;
        const tx = this.transaction;
        const complete = tx.oncomplete!;
        tx.oncomplete = event => {
          complete.call(tx, event);
          queueMicrotask(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Last edit');
            input.dispatchEvent(new Event('input', { bubbles: true }));
          });
        };
      }
      return request;
    };
  });
  await title.fill('First edit');
  await expect(title).toHaveValue('Last edit');
  await expect(saved).toHaveText('Saved locally');
  await page.reload();
  await expect(title).toHaveValue('Last edit', { timeout: 3000 });
});

test('keeps formatted blocks and authored blanks through successive chapter autosaves', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[0]];
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  book.sections[0].body = { type: 'doc', content: [
    paragraph('Morning'), { type: 'paragraph', content: [{ type: 'text', text: 'Station', marks: [{ type: 'strong' }] }] },
    paragraph('Evening'),
  ] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Fieldwork.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('Morning').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' readings');
  await page.keyboard.press('Enter');
  await editor.getByText('Evening').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' notes');
  const verify = async () => {
    await expect(editor.locator('p')).toHaveText(['Morning readings', '', 'Station', 'Evening notes']);
    await expect(editor.locator('strong')).toHaveText('Station');
    await expect(page.locator('.save-state')).toHaveText('Saved locally');
  };
  await verify();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const saved: Book = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  await page.reload();
  await verify();
  const again = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const reopened: Book = JSON.parse(await readFile(await (await again).path(), 'utf8'));
  expect(reopened.sections).toEqual(saved.sections);
});

test('recounts only changed blocks after typing in a long chapter', async ({ page }) => {
  await page.addInitScript(() => {
    const segment = Intl.Segmenter.prototype.segment;
    const calls: string[] = [];
    Object.assign(window, { countProbes: calls });
    Intl.Segmenter.prototype.segment = function (text: string) {
      if (text.startsWith('Station report ') && this.resolvedOptions().granularity === 'word') calls.push(text);
      return segment.call(this, text);
    };
  });
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[0]];
  book.sections[0].body = { type: 'doc', content: Array.from({ length: 500 }, (_, index) => ({
    type: 'paragraph', content: [{ type: 'text', text: 'Station report ' + index }],
  })) };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Observations.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const count = page.locator('.sheet .manuscript-count');
  await expect(count).toHaveText('1,500 words here · 1,500 in book');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('Station report 250', { exact: true }).click();
  await page.keyboard.press('End');
  const probes = () => page.evaluate(() => (window as typeof window & { countProbes: string[] }).countProbes.splice(0));
  expect(new Set(await probes()).size).toBe(500);
  await page.keyboard.insertText(' revised');
  await expect(count).toHaveText('1,501 words here · 1,501 in book');
  const measured = new Set(await probes());
  expect(measured.size).toBe(1);
  expect(measured.has('Station report 250 revised')).toBe(true);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(count).toHaveText('1,500 words here · 1,500 in book');
});

test('counts manuscript words across formatting, chapters, undo and reopening', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const count = page.locator('.sheet .manuscript-count');
  await page.getByLabel('Section title', { exact: true }).fill('A separate title');
  await expect(count).toHaveText('0 words here · 0 in book');
  await editor.click();
  await page.keyboard.insertText('Moon');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.insertText('light');
  await expect(editor.locator('strong')).toHaveText('light');
  await expect(count).toHaveText('1 word here · 1 in book');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Another night.');
  await expect(count).toHaveText('3 words here · 3 in book');
  await page.keyboard.press('Control+Shift+Home');
  await expect(count).toHaveText('3 selected · 3 words here · 3 in book');
  await page.locator('.sheet').screenshot({ path: info.outputPath('selection-count.png') });
  await page.keyboard.press('ArrowLeft');
  await expect(count).toHaveText('3 words here · 3 in book');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(count).toHaveText('1 selected · 3 words here · 3 in book');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await expect(count).toHaveText('0 words here · 3 in book');
  await editor.click();
  await page.keyboard.insertText('Early dawn');
  await expect(count).toHaveText('2 words here · 5 in book');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(count).toHaveText('0 words here · 3 in book');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(count).toHaveText('2 words here · 5 in book');
  await page.locator('.sheet').screenshot({ path: info.outputPath('word-count.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(count).toBeVisible();
  expect(await count.evaluate(node => node.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
});

test('recovers the last writing position with a deleted chapter unless another edit supersedes it', async ({ page }) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Section title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const reload = async () => {
    await expect(page.locator('.save-state')).toHaveText('Saved locally');
    await page.reload();
  };
  await title.fill('Opening');
  await button('Add chapter').click();
  await title.fill('Crossing');
  await editor.fill('Tide');
  await page.keyboard.press('Home');
  await page.keyboard.insertText('High ');
  await expect(editor).toHaveText('High Tide');
  for (const newer of [false, true]) {
    page.once('dialog', dialog => dialog.accept());
    await button('Delete section').click();
    await expect(title).toHaveValue('Opening');
    await expect(button('Last edit')).toHaveCount(0);
    if (newer) {
      await editor.click();
      await page.keyboard.insertText('Dawn');
    }
    await reload();
    await button('Restore section').click();
    await expect(title).toHaveValue('Crossing');
    await reload();
    await expect(button('Last edit')).toBeVisible({ timeout: 3000 });
    await button('Last edit').click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText(newer ? '!' : 'spring ');
    await expect(editor).toHaveText(newer ? 'Dawn!' : 'High spring Tide');
  }
});

test('recovers a deleted chapter after reload without rolling back later edits or exporting the recovery copy', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Section title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = () => expect(page.locator('.save-state')).toHaveText('Saved locally');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await title.fill('Opening');
  await editor.fill('First draft.');
  await button('Add chapter').click();
  await title.fill('Crossing');
  await editor.click();
  await button('Bold').click();
  await page.keyboard.insertText('The lost chapter.');
  await expect(editor.locator('strong')).toHaveText('The lost chapter.');
  await button('Add chapter').click();
  await title.fill('Arrival');
  await button('Crossing').click();
  page.once('dialog', dialog => dialog.accept());
  await button('Delete section').click();
  await expect(button('Crossing')).toHaveCount(0);
  await expect(title).toHaveValue('Opening');
  await editor.fill('Later revision.');
  await saved();
  const download = page.waitForEvent('download');
  await button('Save project file').click();
  const file = info.outputPath('without-crossing.fbook');
  await (await download).saveAs(file);
  expect(await readFile(file, 'utf8')).not.toContain('The lost chapter.');
  await page.reload();
  await expect(button('Restore section')).toBeVisible();
  await page.locator('.section-recovery').screenshot({ path: info.outputPath('recovery.png') });
  await button('Restore section').press('Enter');
  await expect(title).toHaveValue('Crossing');
  await expect(editor.locator('strong')).toHaveText('The lost chapter.');
  await expect(page.locator('.section-link bdi')).toHaveText(['Opening', 'Crossing', 'Arrival']);
  await saved();
  await page.reload();
  await expect(title).toHaveValue('Crossing');
  await expect(button('Restore section')).toHaveCount(0);
  await button('Opening').click();
  await expect(editor).toHaveText('Later revision.');
  await button('Arrival').click();
  page.once('dialog', dialog => dialog.accept());
  await button('Delete section').click();
  page.once('dialog', dialog => dialog.accept());
  await button('Discard recovery copy').click();
  await saved();
  await page.reload();
  await expect(title).toHaveValue('Opening');
  await expect(button('Restore section')).toHaveCount(0);
  await expect(button('Arrival')).toHaveCount(0);
});

test('chooses wording from two tabs in a single bold paragraph', async ({ page, context }, info) => {
  const editor = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  await page.goto('book-studio.html');
  await editor(page).click();
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.insertText('The cold wind reached the shore at dawn.');
  await saved(page);
  const other = await context.newPage();
  await other.goto('book-studio.html');
  await expect(editor(other)).toHaveText('The cold wind reached the shore at dawn.');
  await selectRun(editor(page).locator('strong'), 'The ', 'cold', ' wind reached the shore at dawn.');
  await page.keyboard.insertText('warm');
  await saved(page);
  await selectRun(editor(other).locator('strong'), 'The cold wind reached the shore at ', 'dawn', '.');
  await other.keyboard.insertText('dusk');
  const button = (name: string) => other.getByRole('button', { name, exact: true });
  await button('Save as local copy').click();
  await saved(other);
  await button('Library').click();
  await button('Combine with original').click();
  await button('Show edits').click();
  const dialog = other.getByRole('dialog', { name: 'Compare manuscript' });
  await dialog.getByText('Choose wording (2 changes)').click();
  await dialog.getByRole('checkbox', { name: 'Replace cold with saved warm' }).check();
  await expect(dialog.locator('.block-result')).toHaveText('In the copy The warm wind reached the shore at dusk.');
  await dialog.locator('.block-result').scrollIntoViewIfNeeded();
  await dialog.screenshot({ path: info.outputPath('words.png') });
  await button('Open combined copy (1)').click();
  await expect(editor(other)).toHaveText('The warm wind reached the shore at dusk.');
  await saved(other);
  await other.reload();
  await expect(editor(other).locator('strong')).toHaveText('The warm wind reached the shore at dusk.');
  await expect(editor(page)).toHaveText('The warm wind reached the shore at dawn.');
});

test('combines formatted paragraphs from both tabs within one chapter', async ({ page, context }, info) => {
  const editor = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  await page.goto('book-studio.html');
  await editor(page).click();
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.insertText('North');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('South');
  await saved(page);
  const other = await context.newPage();
  await other.goto('book-studio.html');
  await expect(editor(other).locator('p')).toHaveText(['North', 'South']);
  await editor(page).locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' wind');
  await saved(page);
  await editor(other).locator('p').last().click();
  await other.keyboard.press('End');
  await other.keyboard.insertText(' shore');
  const button = (name: string) => other.getByRole('button', { name, exact: true });
  await button('Save as local copy').click();
  await saved(other);
  await button('Library').click();
  await button('Combine with original').click();
  const dialog = other.getByRole('dialog', { name: 'Compare manuscript' });
  await button('Show edits').click();
  const first = dialog.getByRole('checkbox', { name: 'Use saved paragraph 1' });
  await first.check();
  const whole = dialog.getByRole('checkbox', { name: 'Restore saved section Chapter 1' });
  await whole.check();
  await expect(dialog.locator('.block-result')).toHaveCount(0);
  await whole.uncheck();
  await expect(first).not.toBeChecked();
  await first.check();
  await button('Hide edits').click();
  await button('Show edits').click();
  await expect(first).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Use saved paragraph 2' })).not.toBeChecked();
  await expect(dialog.locator('.block-result')).toHaveText('In the copy North wind');
  await dialog.screenshot({ path: info.outputPath('paragraphs.png') });
  await button('Open combined copy (1)').click();
  await expect(editor(other).locator('p')).toHaveText(['North wind', 'South shore']);
  await saved(other);
  await other.reload();
  await expect(editor(other).locator('p')).toHaveText(['North wind', 'South shore']);
  await expect(editor(other).locator('p').first().locator('strong')).toHaveText('North wind');
  await expect(editor(page).locator('p')).toHaveText(['North wind', 'South']);
});

test('combines chapters from a recovery copy and its original without overwriting either', async ({ page, context }, info) => {
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  const text = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Two shores');
  await text(page).fill('Earlier north');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await text(page).fill('Earlier south');
  await saved(page);
  const other = await context.newPage();
  const button = (name: string) => other.getByRole('button', { name, exact: true });
  await other.goto('book-studio.html');
  await button('Chapter 2').click();
  await expect(text(other)).toHaveText('Earlier south');
  await page.getByRole('button', { name: 'Chapter 1', exact: true }).click();
  await text(page).fill('New north');
  await saved(page);
  await text(other).fill('New south');
  await button('Save as local copy').click();
  await saved(other);
  await other.reload();
  await button('Library').click();
  await button('Combine with original').click();
  const dialog = other.getByRole('dialog', { name: 'Compare manuscript' });
  await dialog.getByRole('checkbox', { name: 'Restore saved section Chapter 1' }).check();
  await dialog.screenshot({ path: info.outputPath('combine.png') });
  await button('Open combined copy (1)').click();
  await expect(text(other)).toHaveText('New north');
  await button('Chapter 2').click();
  await expect(text(other)).toHaveText('New south');
  await saved(other);
  await other.reload();
  await button('Library').click();
  const entries = other.locator('.library-entry').filter({ hasText: 'Two shores' });
  await expect(entries).toHaveCount(3);
  await expect(entries.filter({ hasText: 'Combined copy' })).toHaveCount(1);
  await entries.filter({ hasText: 'Recovery copy' }).click();
  await button('Chapter 1').click();
  await expect(text(other)).toHaveText('Earlier north');
  await page.reload();
  await page.getByRole('button', { name: 'Chapter 2', exact: true }).click();
  await expect(text(page)).toHaveText('Earlier south');
});

test('keeps a stale deletion and its recovery copy separate from a newer chapter', async ({ page, context }) => {
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  const text = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await page.goto('book-studio.html');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await page.getByLabel('Book title', { exact: true }).fill('Night crossing');
  await text(page).fill('scene.');
  await page.keyboard.press('Home');
  await page.keyboard.insertText('Original ');
  await expect(text(page)).toHaveText('Original scene.');
  await saved(page);
  const stale = await context.newPage();
  await stale.goto('book-studio.html');
  await stale.getByRole('button', { name: 'Chapter 2', exact: true }).click();
  await expect(text(stale)).toHaveText('Original scene.');
  await text(page).fill('Revised scene.');
  await saved(page);
  stale.once('dialog', dialog => dialog.accept());
  await stale.getByRole('button', { name: 'Delete section' }).click();
  await stale.getByRole('button', { name: 'Save as local copy' }).click();
  await saved(stale);
  await stale.reload();
  await stale.getByRole('button', { name: 'Restore section' }).click();
  await expect(text(stale)).toHaveText('Original scene.');
  await stale.getByRole('button', { name: 'Last edit', exact: true }).click();
  await stale.keyboard.insertText('opening ');
  await expect(text(stale)).toHaveText('Original opening scene.');
  await saved(stale);
  await stale.reload();
  await stale.getByRole('button', { name: 'Library', exact: true }).click();
  const library = stale.getByRole('region', { name: 'Manuscript library' });
  const entries = library.locator('.library-entry').filter({ hasText: 'Night crossing' });
  await expect(entries).toHaveCount(2);
  await expect(entries.filter({ hasText: 'Recovery copy' })).toHaveCount(1);
  await entries.filter({ hasNotText: 'Recovery copy' }).click();
  await stale.getByRole('button', { name: 'Chapter 2', exact: true }).click();
  await expect(text(stale)).toHaveText('Revised scene.');
  await stale.reload();
  const tabs = stale.getByRole('navigation', { name: 'Open manuscripts' });
  await tabs.getByRole('button', { name: 'Night crossing · Recovery copy', exact: true }).click();
  await expect(text(stale)).toHaveText('Original opening scene.');
  const download = stale.waitForEvent('download');
  await stale.getByRole('button', { name: 'Save project file' }).click();
  const project = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(project.title).toBe('Night crossing');
  expect(project).not.toHaveProperty('recoveryCopy');
  await page.reload();
  await expect(text(page)).toHaveText('Revised scene.');
  await expect(page.getByRole('button', { name: 'Restore section' })).toHaveCount(0);
});

test('retries a failed recovery copy without overwriting the newer manuscript', async ({ page, context }) => {
  const text = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Original draft');
  await text(page).fill('First version');
  await saved(page);
  const other = await context.newPage();
  await other.goto('book-studio.html');
  await expect(text(other)).toHaveText('First version');
  await text(page).fill('Newer version');
  await saved(page);
  await other.getByLabel('Book title', { exact: true }).fill('Recovery draft');
  await text(other).fill('Keep my edits');
  const copy = other.getByRole('button', { name: 'Save as local copy' });
  await expect(copy).toBeVisible();

  // Abort the actual IndexedDB transaction after the copy's write has been queued.
  await other.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'books') {
        IDBObjectStore.prototype.put = put;
        this.transaction.abort();
      }
      return request;
    };
  });
  await copy.click();
  const retry = other.getByRole('button', { name: 'Retry local save' });
  await expect(retry).toBeVisible();
  await expect(other.getByRole('alert')).toContainText('could not save');
  await expect(other.getByText(/Your edits are in a separate manuscript/)).toHaveCount(0);
  await expect(text(other)).toHaveText('Keep my edits');
  await retry.click();
  await saved(other);
  await expect(other.getByRole('alert')).toHaveCount(0);
  await expect(other.getByText(/Your edits are in a separate manuscript/)).toBeVisible();
  await other.reload();
  await expect(text(other)).toHaveText('Keep my edits');
  await other.getByRole('button', { name: 'Library', exact: true }).click();
  await other.getByRole('region', { name: 'Manuscript library' }).getByText('Original draft', { exact: true }).click();
  await expect(text(other)).toHaveText('Newer version');
});

test('compares saved and current embedded covers and chapter artwork', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const chart = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const [first, second, tide] = await page.evaluate(() => ['First edition', 'Second edition', 'Low tide'].map((edition, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = i === 2 ? 480 : 320;
    canvas.height = i === 2 ? 240 : 480;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = ['#284846', '#383256', '#285d75'][i];
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = '#fbf3e1';
    pen.font = '36px Georgia';
    pen.fillText('Tide tables', 24, 76);
    pen.font = '22px Georgia';
    pen.fillText(edition, 24, 120);
    return canvas.toDataURL('image/jpeg');
  }));
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'tides', title: 'Tide tables', author: 'Field team',
    language: 'en', description: '', coverImage: first,
    sections: [{ id: 'chart', kind: 'chapter', title: 'Measurements', body: { type: 'doc', content: [
      { type: 'image_super', attrs: { src: chart, alt: 'Tidal observations' } },
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'tides.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await show();
  await library.getByLabel('Version name').fill('Before redesign');
  await library.getByRole('button', { name: 'Save version' }).click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  const jpg = (url: string) => ({ name: 'replacement.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(url.split(',')[1], 'base64') });
  await page.getByLabel('Book cover', { exact: true }).setInputFiles(jpg(second));
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', second);
  const illustration = page.locator('.sheet img[alt="Tidal observations"]');
  await illustration.click();
  await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file', exact: true }).click();
  await (await picker).setFiles(jpg(tide));
  await expect(illustration).toHaveAttribute('src', tide);
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await show();
  await library.getByRole('button', { name: 'Compare', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript' });
  await dialog.getByRole('button', { name: 'Show edits' }).click();
  const images = dialog.locator('figure img');
  await expect(images).toHaveCount(4);
  for (const [index, src] of [first, second, chart, tide].entries()) {
    await expect(images.nth(index)).toHaveAttribute('src', src);
    await expect.poll(() => images.nth(index).evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await expect(dialog).not.toContainText('base64');
  await page.setViewportSize({ width: 1280, height: 1300 });
  await dialog.evaluate(element => { element.scrollTop = 0; });
  await dialog.screenshot({ path: info.outputPath('artwork.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  await expect.poll(() => images.evaluateAll(list => list[0].getBoundingClientRect().bottom <= list[1].getBoundingClientRect().top)).toBe(true);
  await dialog.getByRole('checkbox', { name: 'Restore saved cover' }).check();
  await dialog.getByRole('button', { name: 'Open recovered copy (1)' }).click();
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', first);
  await expect(illustration).toHaveAttribute('src', tide);
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', first);
  await expect(illustration).toHaveAttribute('src', tide);
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Tide tables', exact: true }).first().click();
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', second);
});

test('compares changed destinations and illustration descriptions as inert text', async ({ page }, info) => {
  const src = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const before = 'https://example.org/old', after = 'https://example.org/map?station=2&year=2026';
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'audit', title: 'Island survey', author: 'Field team',
    language: 'en', description: '',
    sections: [{ id: 'map', kind: 'chapter', title: 'Field map', body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Survey map', marks: [{ type: 'link', attrs: { href: before } }] }] },
      { type: 'image_super', attrs: { src, alt: 'First map' } },
    ] } }],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'survey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await show();
  await library.getByLabel('Version name').fill('Initial survey');
  await library.getByRole('button', { name: 'Save version' }).click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await selectRun(writer.getByRole('link', { name: 'Survey map' }), 'Survey', '', ' map');
  await page.getByRole('button', { name: 'Add or edit link', exact: true }).click();
  await page.getByLabel('Link URL').fill(after);
  await page.getByRole('button', { name: 'Save link', exact: true }).click();
  await writer.locator('img[alt="First map"]').click();
  await page.getByRole('button', { name: 'Edit selected image', exact: true }).click();
  await page.getByLabel('Alternative text', { exact: true }).fill('South shore at low tide');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await show();
  await library.getByRole('button', { name: 'Compare', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript' });
  await dialog.getByRole('button', { name: 'Show edits' }).click();
  await expect(dialog.locator('del')).toContainText([before, 'First map']);
  await expect(dialog.locator('ins')).toContainText([after, 'South shore at low tide']);
  await expect(dialog.locator('a, img')).toHaveCount(0);
  await expect(dialog).not.toContainText('base64');
  await dialog.screenshot({ path: info.outputPath('link-and-image.png') });
});

test('compares saved manuscripts by section identity without opening another draft', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const heading = page.getByRole('textbox', { name: 'Section title' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await title.fill('Island notes');
  await heading.fill('Arrival');
  await editor.click();
  await page.keyboard.insertText('The boat arrived at dawn.');
  await show();
  await library.getByLabel('Version name').fill('First draft');
  await library.getByRole('button', { name: 'Save version' }).click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await title.fill('Island journal');
  await heading.fill('Landing');
  await editor.fill('The boat arrived at sunset.');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await heading.fill('Crossing');
  await page.getByRole('button', { name: 'Move up', exact: true }).click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await show();
  const compare = library.getByRole('button', { name: 'Compare', exact: true });
  await compare.click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript' });
  await expect(dialog).toContainText('Island notes');
  await expect(dialog).toContainText('Island journal');
  await expect(dialog.locator('section').filter({ hasText: 'Crossing' })).toContainText('Added');
  const chapter = dialog.locator('section').filter({ hasText: 'Landing' });
  await expect(chapter).toContainText('Arrival');
  await expect(chapter).toContainText('Position 1');
  await chapter.getByRole('button', { name: 'Show edits' }).click();
  await expect(chapter).toContainText('The boat arrived at');
  await expect(chapter.locator('del')).toHaveText('dawn');
  await expect(chapter.locator('ins')).toHaveText('sunset');
  await page.screenshot({ path: info.outputPath('comparison.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(compare).toBeFocused();
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Landing' }).click();
  await expect(editor).toHaveText('The boat arrived at sunset.');
});

test('recovers a split chapter once and keeps both halves in the current manuscript', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const heading = page.getByRole('textbox', { name: 'Section title' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' }).locator('.section-link bdi');
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await button('Library').click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await page.getByLabel('Book title', { exact: true }).fill('Journey');
  await heading.fill('Forest');
  await editor.fill('ForestRiver');
  await show();
  await library.getByLabel('Version name').fill('Before split');
  await button('Save version').click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await editor.click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await button('Split chapter at cursor').click();
  await expect(editor).toHaveText('River');
  await heading.fill('River');
  await editor.fill('River with revisions.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(outline).toHaveText(['Forest', 'River']);
  await show();
  await button('Compare').click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript' });
  await dialog.getByRole('checkbox', { name: /Restore Forest.*replaces Forest.*River/ }).check();
  await page.screenshot({ path: info.outputPath('split-recovery.png') });
  await dialog.getByRole('button', { name: /Open recovered copy/ }).click();
  await expect(outline).toHaveText(['Forest']);
  await expect(editor).toHaveText('ForestRiver');
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Journey' }).first().click();
  await expect(outline).toHaveText(['Forest', 'River']);
  await expect(editor).toHaveText('River with revisions.');
});

test('recovers edited and deleted sections into a new copy while keeping other revisions', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const title = page.getByLabel('Book title', { exact: true });
  const heading = page.getByRole('textbox', { name: 'Section title' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await button('Library').click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await title.fill('Island notes');
  await heading.fill('Arrival');
  await editor.fill('First landing.');
  await button('Add chapter').click();
  await heading.fill('Crossing');
  await editor.click();
  await button('Bold').click();
  await page.keyboard.insertText('An early departure.');
  await button('Add chapter').click();
  await heading.fill('Return');
  await editor.fill('Home.');
  await show();
  await library.getByLabel('Version name').fill('Before rewrites');
  await button('Save version').click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await title.fill('Island journal');
  await editor.fill('A different ending.');
  await button('Crossing').click();
  page.once('dialog', dialog => dialog.accept());
  await button('Delete section').click();
  await expect(heading).toHaveValue('Arrival');
  await heading.fill('Landing');
  await editor.fill('New opening.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await show();
  await button('Compare').click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript' });
  const recover = dialog.getByRole('button', { name: /Open recovered copy/ });
  await expect(recover).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /Arrival/ }).check();
  await dialog.getByRole('checkbox', { name: /Crossing/ }).check();
  await expect(recover).toContainText('(2)');
  await page.screenshot({ path: info.outputPath('recover.png') });
  await recover.click();
  await expect(page.getByRole('status').filter({ hasText: 'Opened a recovered copy with selections from Before rewrites' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Island journal', exact: true });
  await expect(tabs).toHaveCount(2);
  await expect(heading).toHaveValue('Arrival');
  await expect(editor).toHaveText('First landing.');
  await button('Crossing').click();
  await expect(editor.locator('strong')).toHaveText('An early departure.');
  await button('Return').click();
  await expect(editor).toHaveText('A different ending.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(editor).toHaveText('A different ending.');
  await tabs.first().click();
  await expect(heading).toHaveValue('Landing');
  await expect(editor).toHaveText('New opening.');
  await expect(button('Crossing')).toHaveCount(0);
});

test('backs up the draft and repeated version labels as independent projects', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const versions = library.locator('details.book-versions');
  const show = async () => {
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await versions.locator('summary').click();
  };
  const saved = () => expect(page.locator('.save-state')).toHaveText('Saved locally');
  await title.fill('Coastal guide');
  for (const text of ['First draft', 'Second draft']) {
    await editor.fill(text);
    await saved();
    await show();
    await versions.getByLabel('Version name').fill('../Review');
    await versions.getByRole('button', { name: 'Save version' }).click();
    await expect(versions.getByRole('status')).toContainText('Version saved');
    await library.getByRole('button', { name: 'Close', exact: true }).click();
  }
  await editor.fill('Current draft');
  await saved();
  await show();
  const pending = page.waitForEvent('download');
  await versions.getByRole('button', { name: 'Back up draft and versions (ZIP)' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('Coastal guide - versions.zip');
  const files = unzipSync(await readFile(await download.path()));
  expect(Object.keys(files).sort()).toEqual(['current.fbook', 'index.json', 'version-0001.fbook', 'version-0002.fbook']);
  expect(JSON.parse(strFromU8(files['index.json']))).toMatchObject({
    current: 'current.fbook', versions: [
      { label: '../Review', file: 'version-0001.fbook' },
      { label: '../Review', file: 'version-0002.fbook' },
    ],
  });
  expect(strFromU8(files['current.fbook'])).toContain('Current draft');
  expect(strFromU8(files['version-0001.fbook'])).toContain('Second draft');
  await expect(versions.getByRole('status')).toContainText('Backup download started');
  await versions.screenshot({ path: info.outputPath('version-backup.png') });
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  const picker = page.getByLabel('Open book project file');
  const zip = await readFile(await download.path());
  await page.evaluate(data => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'coastal.zip'));
    document.querySelector('.studio-app')!.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer }));
  }, zip.toString('base64'));
  const dialog = page.getByRole('dialog', { name: 'Open a backup' });
  const choices = dialog.getByRole('combobox');
  await expect(choices).toHaveValue('current.fbook');
  await expect(choices.locator('option')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(editor).toHaveText('Current draft');
  const damaged = Buffer.from(zip);
  const offset = damaged.indexOf('First draft');
  expect(offset).toBeGreaterThan(0);
  damaged[offset] = 88;
  await picker.setInputFiles({ name: 'damaged.zip', mimeType: 'application/zip', buffer: damaged });
  await dialog.getByRole('button', { name: 'Restore with version history (2)' }).click();
  await expect(page.getByText(/backup checksum failed/)).toBeVisible();
  // The first version was already written when the second failed validation.
  const versionCount = () => page.evaluate(() => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio-versions');
    request.onsuccess = () => {
      const db = request.result;
      const count = db.transaction('versions').objectStore('versions').count();
      count.onsuccess = () => { db.close(); resolve(count.result); };
      count.onerror = () => reject(count.error);
    };
    request.onerror = () => reject(request.error);
  }));
  expect(await versionCount()).toBe(2);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })).toHaveCount(0);
  await picker.setInputFiles({ name: 'damaged.zip', mimeType: 'application/zip', buffer: damaged });
  await choices.selectOption('version-0002.fbook');
  await dialog.getByRole('button', { name: 'Open copy' }).click();
  await expect(page.getByText(/backup checksum failed/)).toBeVisible();
  await expect(editor).toHaveText('Current draft');
  await picker.setInputFiles({ name: 'coastal.zip', mimeType: 'application/zip', buffer: zip });
  await choices.selectOption('version-0002.fbook');
  await dialog.screenshot({ path: info.outputPath('restore-version.png') });
  await dialog.getByRole('button', { name: 'Open copy' }).click();
  await expect(editor).toHaveText('First draft');
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await expect(tabs.getByRole('button', { name: 'Coastal guide' })).toHaveCount(2);
  await tabs.getByRole('button', { name: 'Coastal guide' }).first().click();
  await expect(editor).toHaveText('Current draft');
  await picker.setInputFiles({ name: 'coastal.zip', mimeType: 'application/zip', buffer: zip });
  await dialog.getByRole('button', { name: 'Restore with version history (2)' }).click();
  await expect(page.getByText('Restored a separate manuscript with its saved versions.')).toBeVisible();
  await expect(tabs.getByRole('button', { name: 'Coastal guide' })).toHaveCount(3);
  await expect(editor).toHaveText('Current draft');
  await title.fill('Restored guide');
  await saved();
  await page.reload();
  await expect(title).toHaveValue('Restored guide');
  await show();
  await expect(versions.getByRole('listitem')).toHaveCount(2);
  const again = page.waitForEvent('download');
  await versions.getByRole('button', { name: 'Back up draft and versions (ZIP)' }).click();
  const restored = unzipSync(await readFile(await (await again).path()));
  expect(strFromU8(restored['index.json'])).toBe(strFromU8(files['index.json']));
  const originalId = JSON.parse(strFromU8(files['current.fbook'])).id;
  const restoredId = JSON.parse(strFromU8(restored['current.fbook'])).id;
  expect(restoredId).not.toBe(originalId);
  for (const file of ['version-0001.fbook', 'version-0002.fbook']) {
    expect(JSON.parse(strFromU8(restored[file]))).toEqual({
      ...JSON.parse(strFromU8(files[file])), id: restoredId, publicationId: originalId,
    });
  }
  expect(await versionCount()).toBe(4);
});

test('saves named manuscript versions and opens independent copies after reload', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const versions = library.locator('details.book-versions');
  const show = async () => {
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await versions.locator('summary').click();
  };
  const saved = () => expect(page.locator('.save-state')).toHaveText('Saved locally');
  await title.fill('First edition');
  await editor.click();
  await page.keyboard.insertText('A quiet opening.');
  await saved();
  await show();
  await versions.getByLabel('Version name').fill('Before review');
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args);
      if (this.name === 'versions') {
        IDBObjectStore.prototype.add = add;
        this.transaction.abort();
      }
      return request;
    };
  });
  await versions.getByRole('button', { name: 'Save version' }).click();
  await expect(versions.getByRole('alert')).toContainText('Your manuscript is unchanged');
  await expect(versions.getByRole('listitem')).toHaveCount(0);
  await expect(versions.getByLabel('Version name')).toHaveValue('Before review');
  await versions.getByRole('button', { name: 'Save version' }).click();
  await expect(versions.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await title.fill('Revised edition');
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' A new scene.');
  await saved();
  await page.reload();
  await expect(editor).toHaveText('A quiet opening. A new scene.');
  await show();
  const row = versions.getByRole('listitem').filter({ hasText: 'Before review' });
  await expect(row).toBeVisible();
  const [backup] = await Promise.all([
    page.waitForEvent('download'),
    row.getByRole('button', { name: 'Download .fbook' }).click(),
  ]);
  expect(backup.suggestedFilename()).toBe('First edition - Before review.fbook');
  const backupPath = info.outputPath(backup.suggestedFilename());
  await backup.saveAs(backupPath);
  await expect(versions.getByRole('status')).toContainText('Project download started for Before review');
  await expect(title).toHaveValue('Revised edition');
  await expect(editor).toHaveText('A quiet opening. A new scene.');
  await page.screenshot({ path: info.outputPath('versions.png') });
  await row.getByRole('button', { name: 'Open copy' }).click();
  await expect(title).toHaveValue('First edition');
  await expect(editor).toHaveText('A quiet opening.');
  await title.fill('Alternative ending');
  await saved();
  await show();
  await expect(versions.getByLabel('Version name')).toBeEditable();
  await expect(row).toHaveCount(0);
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await tabs.getByRole('button', { name: 'Revised edition', exact: true }).click();
  await expect(editor).toHaveText('A quiet opening. A new scene.');
  await show();
  page.once('dialog', dialog => dialog.dismiss());
  await row.getByRole('button', { name: 'Delete version' }).click();
  await expect(row).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await row.getByRole('button', { name: 'Delete version' }).click();
  await expect(versions.getByRole('status')).toContainText('Version deleted');
  await page.reload();
  await expect(editor).toHaveText('A quiet opening. A new scene.');
  await show();
  await expect(versions.getByLabel('Version name')).toBeEditable();
  await expect(row).toHaveCount(0);
  await expect(tabs.getByRole('button', { name: 'Alternative ending', exact: true })).toBeVisible();
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('Open book project file').setInputFiles(backupPath);
  await expect(title).toHaveValue('First edition');
  await expect(editor).toHaveText('A quiet opening.');
  await tabs.getByRole('button', { name: 'Revised edition', exact: true }).click();
  await expect(editor).toHaveText('A quiet opening. A new scene.');
});

test('recover edits from a stale browser tab as a separate local manuscript', async ({ page, context }) => {
  const editor = (tab: typeof page) => tab.locator('.sheet [contenteditable=true]').first();
  const saved = (tab: typeof page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Shore notes');
  await editor(page).fill('The first draft.');
  await saved(page);

  const stale = await context.newPage();
  await stale.goto('book-studio.html');
  await expect(editor(stale)).toHaveText('The first draft.');
  await editor(page).fill('The newer saved draft.');
  await saved(page);

  await editor(stale).press('End');
  await stale.keyboard.insertText(' A separate ending.');
  await expect(editor(stale)).toHaveText('The first draft. A separate ending.');
  const recover = stale.getByRole('button', { name: 'Save as local copy' });
  await expect(recover).toBeVisible();
  await expect(stale.locator('.save-state')).toHaveText('Draft conflict');
  const compare = stale.getByRole('button', { name: 'Compare drafts' });
  await compare.click();
  const dialog = stale.getByRole('dialog', { name: 'Compare manuscript' });
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByText('Open recovered copy', { exact: false })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Show edits' }).click();
  await expect(dialog.locator('ol')).toContainText('newer');
  await expect(dialog.locator('ol')).toContainText('separate ending');
  await stale.keyboard.press('Escape');
  await expect(compare).toBeFocused();
  await recover.click();
  await saved(stale);
  await expect(editor(stale)).toHaveText('The first draft. A separate ending.');
  await stale.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor(stale)).toHaveText('The first draft.');
  await stale.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor(stale)).toHaveText('The first draft. A separate ending.');
  await stale.getByLabel('Book title', { exact: true }).fill('Shore notes recovered');
  await saved(stale);

  await stale.reload();
  await expect(editor(stale)).toHaveText('The first draft. A separate ending.');
  await stale.getByRole('button', { name: 'Library', exact: true }).click();
  await stale.getByRole('region', { name: 'Manuscript library' }).getByText('Shore notes', { exact: true }).click();
  await expect(editor(stale)).toHaveText('The newer saved draft.');
  const tabs = stale.getByRole('navigation', { name: 'Open manuscripts' });
  await tabs.getByRole('button', { name: 'Shore notes recovered', exact: true }).click();
  await expect(editor(stale)).toHaveText('The first draft. A separate ending.');
});

test('detects versions added in another tab before moving a backup to a fresh profile', async ({ page, context, browser }, info) => {
  const editor = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const versions = async (tab: Page) => {
    await tab.getByRole('button', { name: 'Library', exact: true }).click();
    const list = tab.locator('details.book-versions');
    await list.locator('summary').click();
    return list;
  };
  const saveVersion = async (tab: Page, name: string) => {
    const list = await versions(tab);
    await list.getByLabel('Version name').fill(name);
    await list.getByRole('button', { name: 'Save version' }).click();
    await expect(list.getByRole('status')).toContainText('Version saved');
    return list;
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Island history');
  await editor(page).fill('Opening chapter.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  const list = await saveVersion(page, 'First pass');
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(editor(other)).toHaveText('Opening chapter.');
  await editor(other).fill('Revised opening.');
  await expect(other.locator('.save-state')).toHaveText('Saved locally');
  await saveVersion(other, 'Second pass');
  await other.getByRole('region', { name: 'Manuscript library' }).getByRole('button', { name: 'Close', exact: true }).click();
  await other.getByLabel('Book title', { exact: true }).fill('Island history revised');
  await editor(other).fill('Latest unsnapshotted text.');
  await expect(other.locator('.save-state')).toHaveText('Saved locally');
  await other.close();
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  const backup = list.getByRole('button', { name: 'Back up draft and versions (ZIP)' });
  await backup.click();
  await expect(list.getByRole('alert')).toContainText('No ZIP was downloaded');
  await expect(list.locator('li strong')).toHaveText(['Second pass', 'First pass']);
  expect(downloads).toEqual([]);
  const choice = page.getByRole('dialog', { name: 'Choose a draft to back up' });
  await backup.click();
  await expect(choice).toContainText('Island history revised');
  await choice.screenshot({ path: info.outputPath('choose-draft.png') });
  await page.keyboard.press('Escape');
  await expect(choice).toHaveCount(0);
  await expect(backup).toBeFocused();
  expect(downloads).toEqual([]);
  await backup.click();
  const [newer] = await Promise.all([page.waitForEvent('download'), choice.getByRole('button', { name: 'Back up Library draft' }).click()]);
  expect(newer.suggestedFilename()).toBe('Island history revised - versions.zip');
  const savedFiles = unzipSync(await readFile(await newer.path()));
  expect(strFromU8(savedFiles['current.fbook'])).toContain('Latest unsnapshotted text.');
  expect(strFromU8(savedFiles['version-0001.fbook'])).toContain('Revised opening.');
  await expect(editor(page)).toHaveText('Opening chapter.');
  await backup.click();
  const [file] = await Promise.all([page.waitForEvent('download'), choice.getByRole('button', { name: 'Back up this tab' }).click()]);
  expect(file.suggestedFilename()).toBe('Island history - versions.zip');
  const clean = await browser.newContext();
  try {
    const destination = await clean.newPage();
    await destination.goto(page.url());
    await destination.getByLabel('Open book project file').setInputFiles({
      name: file.suggestedFilename(), mimeType: 'application/zip', buffer: await readFile(await file.path()),
    });
    await destination.getByRole('button', { name: 'Restore with version history (2)' }).click();
    await expect(editor(destination)).toHaveText('Opening chapter.');
    await destination.reload();
    await expect(editor(destination)).toHaveText('Opening chapter.');
    const restored = await versions(destination);
    await expect(restored.locator('li strong')).toHaveText(['Second pass', 'First pass']);
    await restored.getByRole('listitem').filter({ hasText: 'Second pass' }).getByRole('button', { name: 'Open copy' }).click();
    await expect(editor(destination)).toHaveText('Revised opening.');
    await expect(editor(page)).toHaveText('Opening chapter.');
  } finally { await clean.close(); }
});

test('declines a partial backup when a listed version disappears', async ({ page }) => {
  await page.goto('book-studio.html');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.fill('Keep this text.');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const versions = page.locator('details.book-versions');
  await versions.locator('summary').click();
  await versions.getByLabel('Version name').fill('Early draft');
  await versions.getByRole('button', { name: 'Save version' }).click();
  await expect(versions.getByRole('status')).toContainText('Version saved');
  // Simulate the version being deleted in another tab after the list loaded.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio-versions');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('versions', 'readwrite');
      const store = tx.objectStore('versions');
      const keys = store.getAllKeys();
      keys.onsuccess = () => store.delete(keys.result[0]);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  }));
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await versions.getByRole('button', { name: 'Back up draft and versions (ZIP)' }).click();
  await expect(versions.getByRole('alert')).toContainText('No ZIP was downloaded');
  await expect(versions.getByRole('listitem')).toHaveCount(0);
  await expect(editor).toHaveText('Keep this text.');
  expect(downloads).toEqual([]);
});

test('rescues a named version when the latest manuscript is unreadable', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = () => page.getByRole('button', { name: 'Library', exact: true }).click();
  await title.fill('Island journal');
  await editor.fill('Safe before the storm.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await show();
  await library.getByText('Saved versions of this manuscript').click();
  await library.getByLabel('Version name').fill('Harbour');
  await library.getByRole('button', { name: 'Save version' }).click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'New manuscript' }).click();
  await title.fill('Other work');
  await editor.fill('Keep this draft.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Island journal', exact: true }).click();
  await page.getByRole('button', { name: 'Close tab', exact: true }).click();
  await expect(title).toHaveValue('Other work');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('books', 'readwrite');
      const books = tx.objectStore('books');
      const all = books.getAll();
      all.onsuccess = () => {
        const draft = all.result.find(item => item.book.title === 'Island journal');
        draft.book.sections = [];
        books.put(draft);
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  }));
  await show();
  await library.getByRole('button', { name: /^Island journal/ }).click();
  const recovery = library.locator('details').filter({ hasText: 'Recover saved versions' });
  await expect(recovery.locator('summary')).toBeFocused();
  await expect(recovery.getByText('Harbour')).toBeVisible();
  await expect(recovery.getByRole('button', { name: 'Delete version' })).toHaveCount(0);
  await expect(recovery.getByRole('button', { name: 'Download .fbook' })).toBeVisible();
  const pending = page.waitForEvent('download');
  await recovery.getByRole('button', { name: 'Back up saved versions (ZIP)' }).click();
  const backupFile = await readFile(await (await pending).path());
  const archive = unzipSync(backupFile);
  expect(Object.keys(archive).sort()).toEqual(['index.json', 'version-0001.fbook']);
  expect(JSON.parse(strFromU8(archive['index.json'])).current).toBeNull();
  expect(strFromU8(archive['version-0001.fbook'])).toContain('Safe before the storm.');
  await expect(editor).toHaveText('Keep this draft.');
  await page.screenshot({ path: info.outputPath('rescue.png') });
  await recovery.getByRole('button', { name: 'Open copy' }).click();
  await expect(title).toHaveValue('Island journal');
  await expect(editor).toHaveText('Safe before the storm.');
  await title.fill('Rescued journal');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(editor).toHaveText('Safe before the storm.');
  await show();
  await library.getByRole('button', { name: /^Island journal/ }).click();
  await expect(recovery.getByText('Harbour')).toBeVisible();
  await library.getByRole('button', { name: /^Other work/ }).click();
  await expect(editor).toHaveText('Keep this draft.');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'rescued.zip', mimeType: 'application/zip', buffer: backupFile,
  });
  const picker = page.getByRole('dialog', { name: 'Open a backup' });
  await expect(picker.locator('option')).toHaveCount(1);
  await expect(picker.getByRole('combobox')).toHaveValue('version-0001.fbook');
  await picker.getByRole('button', { name: 'Restore with version history (1)' }).click();
  await expect(editor).toHaveText('Safe before the storm.');
  await show();
  await library.getByText('Saved versions of this manuscript').click();
  await expect(library.getByText('Harbour', { exact: true })).toBeVisible();

  // The last tab can close without leaving an editor around to host recovery.
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await title.fill('Restored archive');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  const close = page.getByRole('button', { name: 'Close tab', exact: true });
  for (let i = 0; i < 3; i++) await close.click();
  const home = page.getByRole('main', { name: 'Manuscript library' });
  const damaged = home.getByRole('button', { name: /^Island journal/ });
  await damaged.click();
  const rescue = home.locator('.book-versions');
  await expect(rescue.locator('summary')).toBeFocused();
  await expect(rescue.getByText('Harbour', { exact: true })).toBeVisible();
  await expect(rescue.getByRole('button', { name: 'Delete version' })).toHaveCount(0);
  await rescue.getByRole('button', { name: 'Open copy' }).click();
  await expect(editor).toHaveText('Safe before the storm.');
  await title.fill('Recovered from library');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await close.click();
  await expect(home.getByRole('button', { name: /^Recovered from library/ })).toBeVisible();
  await damaged.click();
  await expect(rescue.getByText('Harbour', { exact: true })).toBeVisible();
});

test('recovers the local Library from an unreadable manuscript and opens the latest saved draft', async ({ page, context }, info) => {
  const text = (tab: Page) => tab.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const title = (tab: Page) => tab.getByLabel('Book title', { exact: true });
  const saved = (tab: Page) => expect(tab.locator('.save-state')).toHaveText('Saved locally');
  const openLibrary = async (tab: Page) => {
    await tab.getByRole('button', { name: 'Library', exact: true }).click();
    const library = tab.getByRole('region', { name: 'Manuscript library' });
    await expect(library).toBeVisible();
    return library;
  };
  await page.goto('book-studio.html');
  await title(page).fill('Field observations');
  await text(page).fill('The original observations.');
  await saved(page);
  const library = await openLibrary(page);
  await library.getByRole('button', { name: 'New manuscript' }).click();
  await title(page).fill('Independent notes');
  await text(page).fill('The notes from a separate manuscript.');
  await saved(page);

  const damagedId = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('fountain-book-studio', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const id = crypto.randomUUID();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('books', 'readwrite');
      tx.objectStore('books').put({
        book: { id, title: 'Unreadable project', format: 'fountain-book', version: 1, sections: [] },
        revision: 1, updated: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    sessionStorage.removeItem('book-studio-workspace');
    localStorage.setItem('book-studio-current', id);
    return id;
  });
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'A saved manuscript could not be read.' })).toBeVisible();
  await expect(title(page)).toHaveValue('Independent notes');
  await expect(text(page)).toHaveText('The notes from a separate manuscript.');
  await text(page).fill('The recovered notes can still be saved.');
  await saved(page);

  await openLibrary(page);
  await library.getByRole('button', { name: /^Unreadable project/u }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Could not open “Unreadable project”.' })).toBeVisible();
  await expect(library).toBeVisible();
  await expect(text(page)).toHaveText('The recovered notes can still be saved.');
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('library-recovery.png') });

  const writer = await context.newPage();
  try {
    await writer.goto('book-studio.html');
    const writerLibrary = await openLibrary(writer);
    await writerLibrary.getByRole('button', { name: /^Field observations/u }).click();
    await expect(text(writer)).toHaveText('The original observations.');
    await text(writer).fill('Observations updated in the second browser tab.');
    await saved(writer);
    await library.getByRole('button', { name: /^Field observations/u }).click();
    await expect(text(page)).toHaveText('Observations updated in the second browser tab.');
    await text(page).fill('The latest observations are editable here too.');
    await saved(page);
  } finally {
    await writer.close();
  }

  await page.reload();
  await expect(text(page)).toHaveText('The latest observations are editable here too.');
  const reopenedLibrary = await openLibrary(page);
  await expect(reopenedLibrary.getByRole('button', { name: /^Unreadable project/u })).toBeVisible();
  const stored = await page.evaluate(id => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open('fountain-book-studio', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction('books').objectStore('books').get(id);
      get.onerror = () => { db.close(); reject(get.error); };
      get.onsuccess = () => { db.close(); resolve(get.result.book.sections.length); };
    };
  }), damagedId);
  expect(stored).toBe(0);
});

test('closes the final manuscript to the library and reopens saved work without a blank draft', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const close = button('Close tab');
  const home = page.getByRole('main', { name: 'Manuscript library' });
  await page.getByLabel('Book title', { exact: true }).fill('A field guide');
  await editor.fill('Keep my only chapter.');
  await expect(close).toBeEnabled();
  await close.press('Enter');
  await expect(home.getByRole('heading', { name: 'Your manuscripts' })).toBeFocused();
  await expect(editor).toHaveCount(0);
  await page.reload();
  await expect(home.locator('.library-entry')).toHaveCount(1);
  const next = await page.context().newPage();
  await next.goto('book-studio.html');
  await expect(next.locator('.library-home .library-entry')).toHaveCount(1);
  await next.close();
  await page.bringToFront();
  await expect(page.getByRole('link', { name: 'PDF Studio (opens in a new tab)' })).toHaveAttribute('href', './pdf-workspace.html');
  await page.setViewportSize({ width: 390, height: 850 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('library-home.png') });
  await home.getByRole('button', { name: /A field guide/ }).click();
  await expect(editor).toHaveText('Keep my only chapter.');
  await close.click();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await chooser).setFiles({ name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Another manuscript') });
  await expect(editor).toHaveText('Another manuscript');
  await close.click();
  await expect(home.locator('.library-entry')).toHaveCount(2);
  await button('New manuscript').click();
  await expect(editor).toHaveText('');
  await expect(close).toBeEnabled();
});

test('restores manuscript tabs and their chapters on reload without loading inactive drafts', async ({ page }, info) => {
  await page.addInitScript(() => {
    const reads: string[] = [];
    Object.defineProperty(window, 'bookStudioDraftReads', { value: reads });
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'books' && typeof key === 'string') reads.push(key);
      return get.call(this, key);
    };
  });
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const chapter = page.getByRole('textbox', { name: 'Section title', exact: true });
  const text = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = () => expect(page.locator('.save-state')).toHaveText('Saved locally');
  const currentId = () => page.evaluate(() => localStorage.getItem('book-studio-current')!);
  await title.fill('Field manual');
  await chapter.fill('Overview');
  await text.fill('Record every reading.');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await chapter.fill('Methods');
  await text.fill('Calibrate the gauge before sampling.');
  await saved();
  const manualId = await currentId();

  const libraryButton = page.getByRole('button', { name: 'Library', exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  await libraryButton.click();
  await library.getByRole('button', { name: 'New manuscript' }).click();
  await title.fill('Appendix draft');
  await text.fill('Include the field measurements here.');
  await saved();
  const appendixId = await currentId();

  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  const manualTab = tabs.getByRole('button', { name: 'Field manual', exact: true });
  const appendixTab = tabs.getByRole('button', { name: 'Appendix draft', exact: true });
  await manualTab.click();
  await expect(manualTab).toHaveAttribute('aria-current', 'page');
  await expect(chapter).toHaveValue('Methods');
  // The last selection in a different browser tab should not replace this workspace's selection.
  await page.evaluate(id => localStorage.setItem('book-studio-current', id), appendixId);
  await page.reload();
  await expect(tabs.getByRole('button')).toHaveText(['Field manual', 'Appendix draft']);
  await expect(manualTab).toHaveAttribute('aria-current', 'page');
  await expect(chapter).toHaveValue('Methods');
  await expect(text).toHaveText('Calibrate the gauge before sampling.');
  const draftReads = () => page.evaluate(() => (window as Window & { bookStudioDraftReads?: string[] }).bookStudioDraftReads!);
  expect(await draftReads()).toContain(manualId);
  expect(await draftReads()).not.toContain(appendixId);
  if (info.project.name === 'chromium') await page.screenshot({ path: info.outputPath('restored-workspace.png') });

  await appendixTab.click();
  await expect(appendixTab).toHaveAttribute('aria-current', 'page');
  await expect(text).toHaveText('Include the field measurements here.');
  expect(await draftReads()).toContain(appendixId);
  await page.reload();
  await expect(appendixTab).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Close tab', exact: true }).press('Enter');
  await expect(tabs).toBeHidden();
  await expect(libraryButton).toBeFocused();
  await expect(title).toHaveValue('Field manual');
  await expect(chapter).toHaveValue('Methods');
  await expect(text).toHaveText('Calibrate the gauge before sampling.');
  if (info.project.name === 'chromium') await page.locator('.app-head').screenshot({ path: info.outputPath('library-focus-after-close.png') });

  await page.reload();
  await expect(title).toHaveValue('Field manual');
  await expect(tabs).toBeHidden();
  await libraryButton.click();
  await library.getByRole('button', { name: /^Appendix draft/u }).click();
  await expect(text).toHaveText('Include the field measurements here.');

  await page.evaluate(() => {
    const remembered = JSON.parse(sessionStorage.getItem('book-studio-workspace')!);
    remembered.tabs.push({ id: 'missing-draft', title: 'Missing draft' });
    sessionStorage.setItem('book-studio-workspace', JSON.stringify(remembered));
  });
  await page.reload();
  await tabs.getByRole('button', { name: 'Missing draft', exact: true }).press('Enter');
  const reopen = page.getByRole('status').filter({ hasText: 'Could not reopen “Missing draft”' });
  await expect(reopen).toBeVisible();
  await expect(appendixTab).toBeFocused();
  await reopen.getByRole('button', { name: 'Dismiss reopening message' }).press('Enter');
  await expect(reopen).toBeHidden();
  await expect(appendixTab).toBeFocused();
  await expect(text).toHaveText('Include the field measurements here.');
});

test('keeps unsaved edits when closing a manuscript waits for a restored tab', async ({ page, context }) => {
  const title = page.getByLabel('Book title', { exact: true });
  const manuscript = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const saved = () => expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.goto('book-studio.html');
  await title.fill('Field manual');
  await manuscript.fill('Start by calibrating the gauge.');
  await saved();
  const firstId = await page.evaluate(() => localStorage.getItem('book-studio-current')!);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'New manuscript', exact: true }).click();
  await title.fill('Appendix draft');
  await manuscript.fill('The original appendix.');
  await saved();
  await page.reload();
  await expect(title).toHaveValue('Appendix draft');

  const peer = await context.newPage();
  try {
    await peer.goto('book-studio.html');
    await expect(peer.getByLabel('Book title', { exact: true })).toHaveValue('Appendix draft');
    await peer.getByRole('textbox', { name: 'Manuscript text', exact: true }).fill('A newer saved revision.');
    await expect(peer.locator('.save-state')).toHaveText('Saved locally');
  } finally {
    await peer.close();
  }

  // Delay delivery of the neighbor's IndexedDB read after its transaction has
  // finished, allowing the active manuscript's own save attempt to proceed.
  await page.evaluate(id => {
    const get = IDBObjectStore.prototype.get;
    const setSuccess = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!.set!;
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key);
      if (this.name === 'books' && key === id && this.transaction.mode === 'readonly') {
        IDBObjectStore.prototype.get = get;
        Object.defineProperty(request, 'onsuccess', { set(handler: (event: Event) => void) {
          setSuccess.call(request, (event: Event) => {
            Object.assign(window, { releaseNeighborRead: () => handler.call(request, event) });
          });
        } });
      }
      return request;
    };
  }, firstId);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await page.getByRole('button', { name: 'Close tab', exact: true }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Opening “Field manual”' })).toBeVisible();
  await manuscript.fill('An unsaved edit in my appendix.');
  const copy = page.getByRole('button', { name: 'Save as local copy', exact: true });
  await expect(copy).toBeVisible();
  await page.evaluate(() => {
    const release = (window as Window & { releaseNeighborRead?: () => void }).releaseNeighborRead;
    if (!release) throw Error('The delayed manuscript read never completed.');
    release();
  });
  await expect(page.getByRole('status').filter({ hasText: 'Opening “Field manual”' })).toBeHidden();
  await expect(tabs.getByRole('button', { name: 'Appendix draft', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(manuscript).toHaveText('An unsaved edit in my appendix.');
  await expect(manuscript).toBeFocused();
  await tabs.getByRole('button', { name: 'Field manual', exact: true }).click();
  const conflict = page.getByRole('alert').filter({ hasText: 'Draft conflict in Appendix draft' });
  await expect(conflict).toBeVisible();
  await conflict.getByRole('button', { name: 'Review unsaved draft' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Compare drafts', exact: true })).toBeFocused();
  await expect(manuscript).toHaveText('An unsaved edit in my appendix.');
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  await page.keyboard.press('Enter');
  await saved();
  await expect(page.locator('.save-state')).toBeFocused();
  await expect(manuscript).toHaveText('An unsaved edit in my appendix.');
  await tabs.getByRole('button', { name: 'Field manual', exact: true }).press('Enter');
  await expect(manuscript).toHaveText('Start by calibrating the gauge.');
  await expect(conflict).toHaveCount(0);
});

test('keeps the previous cover when a JPEG ends inside the main scan after a complete thumbnail', async ({ page }) => {
  await page.goto('book-studio.html');
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 600;
    const ctx = canvas.getContext('2d')!;
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = 'rgb(' + i * 4 + ',100,200)';
      ctx.fillRect(0, i * 10, 400, 10);
    }
    return canvas.toDataURL('image/jpeg');
  });
  const bytes = Buffer.from(jpeg.split(',')[1], 'base64');
  const input = page.getByLabel('Book cover', { exact: true });
  const cover = page.getByRole('img', { name: 'Manuscript cover' });
  await input.setInputFiles({ name: 'saved.jpg', mimeType: 'image/jpeg', buffer: bytes });
  await expect(cover).toHaveAttribute('src', jpeg);
  const thumbnail = await readFile('tests/fixtures/whiteboard-readiness.jpg');
  const segment = Buffer.from([0xff, 0xef, 0, 0]);
  segment.writeUInt16BE(thumbnail.length + 2, 2);
  const withThumbnail = Buffer.concat([bytes.subarray(0, 2), segment, thumbnail, bytes.subarray(2)]);
  await input.setInputFiles({ name: 'damaged.jpg', mimeType: 'image/jpeg',
    buffer: withThumbnail.subarray(0, withThumbnail.length - Math.floor(bytes.length / 2)) });
  await expect(page.getByRole('alert').filter({ hasText: 'cover file is incomplete' })).toBeVisible();
  await expect(cover).toHaveAttribute('src', jpeg);
  await input.setInputFiles({ name: 'complete.jpg', mimeType: 'image/jpeg', buffer: withThumbnail });
  await expect(cover).toHaveAttribute('src', 'data:image/jpeg;base64,' + withThumbnail.toString('base64'));
  await expect(cover).toHaveJSProperty('naturalWidth', 400);
  await expect(page.getByText(/cover file is incomplete/)).toHaveCount(0);
});

test('drops cover artwork and keeps the last valid image through EPUB export', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Tidal Atlas');
  await page.getByLabel('Author', { exact: true }).fill('Field editor');
  await page.locator('.sheet [contenteditable=true]').first().fill('Evening tide.');
  const panel = page.locator('.book-cover');
  const thumbnail = panel.getByRole('img', { name: 'Manuscript cover' });
  const drop = async (mode: 'first' | 'batch' | 'invalid' | 'replace') => {
    const target = mode === 'first' ? panel.locator('.cover-drop-hint') : thumbnail;
    return target.evaluate((element, mode) => {
      const transfer = new DataTransfer();
      const canvas = document.createElement('canvas');
      canvas.width = 420; canvas.height = 660;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = mode === 'first' ? '#254739' : '#152e47';
      ctx.fillRect(0, 0, 420, 660);
      ctx.fillStyle = '#ffe5b0'; ctx.font = '56px Georgia'; ctx.fillText('Tidal Atlas', 45, 154);
      const url = canvas.toDataURL();
      const data = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
      for (let i = 0; i < (mode === 'batch' ? 2 : 1); i++)
        transfer.items.add(new File([mode === 'invalid' ? 'broken' : data], i + '.png', { type: 'image/png' }));
      for (const name of ['dragover', 'drop']) {
        if (element.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer: transfer })))
          throw Error('Unhandled file ' + name);
      }
      return url;
    }, mode);
  };
  const first = await drop('first');
  await expect(thumbnail).toHaveAttribute('src', first);
  await drop('batch');
  await expect(panel.getByRole('alert')).toContainText('one JPEG or PNG');
  await drop('invalid');
  await expect(panel.getByRole('alert')).toContainText('Choose a JPEG or PNG');
  await expect(thumbnail).toHaveAttribute('src', first);
  const replacement = await drop('replace');
  await expect(thumbnail).toHaveAttribute('src', replacement);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel).not.toHaveAttribute('data-dragging', 'true');
  await panel.screenshot({ path: info.outputPath('drop-cover.png') });
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(thumbnail).toHaveAttribute('src', replacement);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const path = info.outputPath('dropped.epub');
  await (await download).saveAs(path);
  expect(importEPUB(await readFile(path), new Schema(StarterKit.schema)).coverImage).toBe(replacement);
  await thumbnail.evaluate(element => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['# Mainland\n\nAnother manuscript.'], 'Mainland.md', { type: 'text/markdown' }));
    for (const name of ['dragover', 'drop'])
      element.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await expect(page.locator('.sheet')).toContainText('Another manuscript.');
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Tidal Atlas', exact: true }).click();
  await expect(thumbnail).toHaveAttribute('src', replacement);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel).not.toHaveAttribute('data-dragging', 'true');
});

test('drops a renamed Kindle ZIP into a separate manuscript without replacing later edits', async ({ page }) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Book title', { exact: true });
  const body = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await title.fill('River atlas');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  await body.fill('Published observations.');
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 900;
    return canvas.toDataURL('image/jpeg');
  });
  await page.locator('.book-cover input[type=file]').setInputFiles({
    name: 'cover.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(image.split(',')[1], 'base64'),
  });
  const thumbnail = page.getByRole('img', { name: 'Manuscript cover' });
  await expect(thumbnail).toHaveAttribute('src', image);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Kindle files (ZIP)' }).click();
  const bytes = await readFile(await (await pending).path());
  await title.fill('Working draft');
  await body.fill('Private changes.');
  const transfer = await page.evaluateHandle(base64 => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], 'renamed.zip', { type: 'application/zip' }));
    return data;
  }, bytes.toString('base64'));
  await page.getByRole('button', { name: /Drop or open manuscripts/ }).dispatchEvent('drop', { dataTransfer: transfer });
  await expect(title).toHaveValue('River atlas');
  await expect(body).toContainText('Published observations.');
  await expect(thumbnail).toHaveAttribute('src', image);
  const tabs = page.getByRole('navigation', { name: 'Open manuscripts' });
  await tabs.getByRole('button', { name: 'Working draft', exact: true }).click();
  await expect(body).toContainText('Private changes.');
});

test('inspects Kindle cover lettering at actual size and returns to the cover picker', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Book title', { exact: true }).fill('Night crossings');
  await page.getByLabel('Author', { exact: true }).fill('River team');
  await button('Add Kindle cover').click();
  await expect(button('Choose cover')).toBeFocused();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 960;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#173a40';
    ctx.fillRect(0, 0, 640, 960);
    ctx.fillStyle = '#fff1dc';
    ctx.font = '72px Georgia';
    ctx.fillText('Night crossings', 62, 240);
    ctx.font = '36px Georgia';
    ctx.fillText('River team', 62, 780);
    return canvas.toDataURL('image/jpeg');
  });
  await page.locator('.book-cover input[type=file]').setInputFiles({
    name: 'night.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(image.split(',')[1], 'base64'),
  });
  await expect(page.locator('.kindle-review')).toContainText('Below the recommended store size');
  await page.locator('.inspector summary').filter({ hasText: 'Book details' }).click();
  const inspect = button('Inspect Kindle cover');
  const dialog = page.getByRole('dialog', { name: 'Inspect Kindle cover' });
  const art = dialog.getByRole('img', { name: 'Kindle cover artwork' });
  await inspect.click();
  await expect(dialog).toContainText('640 × 960 px');
  await expect(dialog).toContainText('River team');
  await expect(art).toHaveAttribute('src', image);
  const expectFitted = async () => {
    await expect.poll(() => art.evaluate(img => {
      const view = img.parentElement!;
      return img.clientHeight > 0 && img.clientHeight < 960
        && Math.abs(img.clientWidth - img.clientHeight * 640 / 960) <= 1
        && view.scrollWidth === view.clientWidth && view.scrollHeight === view.clientHeight;
    })).toBe(true);
  };
  await expectFitted();
  await dialog.screenshot({ path: info.outputPath('fit.png') });
  await button('Actual size').click();
  await expect(art).toHaveCSS('width', '640px');
  await expect(art).toHaveCSS('height', '960px');
  await page.keyboard.press('Escape');
  await expect(inspect).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await inspect.click();
  await expect(button('Actual size')).toHaveAttribute('aria-pressed', 'false');
  await expectFitted();
  await button('Actual size').click();
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await expect.poll(() => dialog.locator('.cover-view').evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(200);
  await dialog.screenshot({ path: info.outputPath('mobile.png') });
  await button('Change artwork').click();
  await expect(button('Replace cover')).toBeFocused();
  await expect(page.getByRole('img', { name: 'Manuscript cover' })).toHaveAttribute('src', image);
});

test('carry the cover from authoring through project and EPUB reopening', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const cover = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 2560;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#173a40'; ctx.fillRect(0,0,1600,2560);
    ctx.fillStyle = '#fff1dc'; ctx.font = '128px Georgia'; ctx.fillText('The Tidal Atlas',120,650);
    ctx.font = '64px Georgia'; ctx.fillText('Field editor',120,2240);
    return canvas.toDataURL('image/jpeg');
  });
  await page.getByLabel('Book title', { exact: true }).fill('The Tidal Atlas');
  await page.getByLabel('Author', { exact: true }).fill('Field editor');
  await page.locator('.sheet [contenteditable=true]').first().fill('A record of the evening tide.');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose cover', exact: true }).click();
  await (await chooser).setFiles({
    name: 'atlas.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(cover.split(',')[1], 'base64'),
  });
  const thumbnail = page.getByRole('img', { name: 'Manuscript cover' });
  await expect(thumbnail).toHaveAttribute('src', cover);
  await expect(page.getByText('Saved locally', {exact:true})).toBeVisible();
  await page.reload();
  await expect(thumbnail).toHaveAttribute('src', cover);
  await page.getByRole('button', { name: 'Book preview' }).click();
  const previewCover = page.frameLocator('iframe').getByRole('img', { name: 'Book cover' });
  await expect(previewCover).toHaveAttribute('src', cover);
  await expect(previewCover).toHaveJSProperty('naturalWidth', 1600);
  await previewCover.screenshot({ path: info.outputPath('book-preview-cover.png') });
  const save = async (label: string, file: string) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', {name:label, exact:true}).click();
    const path = info.outputPath(file);
    await (await download).saveAs(path);
    return path;
  };
  await expect(page.locator('.book-cover small')).toHaveText('JPEG · 1600 × 2560 px');
  await expect(page.locator('.cover-resolution')).toHaveCount(0);
  const artwork = await save('Download cover', 'atlas.jpg');
  expect((await readFile(artwork)).toString('base64') === cover.split(',')[1]).toBe(true);
  const zip = await save('Download Kindle files (ZIP)', 'atlas.zip');
  const bundle = unzipSync(await readFile(zip));
  expect(Object.keys(bundle).sort()).toEqual(['cover.jpg', 'manuscript.epub']);
  expect(Buffer.from(bundle['cover.jpg']).equals(await readFile(artwork))).toBe(true);
  await writeFile(info.outputPath('atlas-kindle.epub'), bundle['manuscript.epub']);
  expect(strFromU8(unzipSync(bundle['manuscript.epub'])['EPUB/package.opf'])).toContain('The Tidal Atlas');
  const project = await save('Save project file', 'covered.fbook');
  const word = await save('Export Word document', 'covered.docx');
  const wordParts = unzipSync(await readFile(word));
  expect(Object.entries(wordParts).some(([path, bytes]) =>
    path.startsWith('word/media/') && Buffer.from(bytes).toString('base64') === cover.split(',')[1])).toBe(true);
  const epub = await save('Export EPUB ↓', 'covered.epub');
  const files = unzipSync(await readFile(epub));
  expect(strFromU8(files['EPUB/package.opf']).match(/properties="cover-image"/g)).toHaveLength(1);
  expect(importEPUB(await readFile(epub), new Schema(StarterKit.schema)).coverImage).toBe(cover);
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(thumbnail).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download cover' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose cover' })).toBeFocused();
  for (const path of [project, epub]) {
    await page.getByLabel('Open book project file').setInputFiles(path);
    await expect(thumbnail).toHaveAttribute('src', cover);
    await page.getByRole('button', { name: 'Remove cover' }).click();
  }
});

test('paginates uniformly styled EPUB paragraphs with their imported font metrics', async ({ page }) => {
  const { mimetype, ...files } = unzipSync(makeEPUB({ extraMarkup: `
    <p class="verse">An opening line from the source.</p>
    <p class="verse">A line with <span style="font-size: 18pt">larger type</span> within it.</p>` }));
  files[firstChapter] = strToU8(strFromU8(files[firstChapter]!).replace('</head>',
    '<style>.verse{font-family:Arial;font-size:11pt;line-height:1.15;padding:0;padding-top:12pt;padding-bottom:12pt}</style></head>'));
  const input = zipSync({ mimetype: [mimetype!, { level: 0 }], ...files });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'styled-metrics.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(input),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const line = writer.locator('p').filter({ hasText: 'An opening line from the source.' });
  await expect(line).toHaveCSS('padding-top', '16px');
  await expect(line).toHaveCSS('padding-bottom', '16px');
  await expect(line).toHaveCSS('margin-bottom', '0px');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await page.getByLabel('Paper size').selectOption('a5');
  await expect(page.getByRole('status').filter({ hasText: 'pages · A5' })).toBeVisible();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const paragraphs = frame.locator('[data-fountain-page] p');
  const uniform = paragraphs.filter({ hasText: 'An opening line from the source.' });
  await expect(uniform).toHaveCSS('padding-top', '16px');
  await expect(uniform).toHaveCSS('padding-bottom', '16px');
  await expect(uniform).toHaveCSS('font-family', 'Arial');
  expect(await uniform.evaluate(element => parseFloat(getComputedStyle(element).lineHeight))).toBeCloseTo(16.867, 2);
  const mixed = paragraphs.filter({ hasText: 'A line with larger type within it.' });
  await expect(mixed).toHaveCSS('font-size', '17px');
  await expect(mixed.getByText('larger type', { exact: true })).toBeVisible();
});

test('prints EPUB paragraphs with line spacing and indents inherited from chapter containers', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'inherited-spacing.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(makeInheritedTypographyEPUB()),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer.getByText('The river leaves a record.')).toHaveCSS('text-indent', '20px');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await page.getByLabel('Paper size').selectOption('a5');
  await expect(page.getByRole('status').filter({ hasText: 'pages · A5' })).toBeVisible();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const paragraphs = frame.locator('[data-fountain-page] p');
  const quote = paragraphs.filter({ hasText: 'The river leaves a record.' });
  const nested = paragraphs.filter({ hasText: 'The record belongs to everyone.' });
  for (const line of [quote, nested]) {
    await expect(line).toHaveCSS('text-indent', '20px');
    await expect(line).toHaveCSS('text-align', 'center');
    const ratio = await line.evaluate(element => {
      const style = getComputedStyle(element);
      return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    });
    expect(ratio).toBeCloseTo(1.25, 2);
  }
  const reset = paragraphs.filter({ hasText: 'Only this line resets the spacing.' });
  await expect(reset).toHaveCSS('text-indent', '0px');
  await expect(reset).toHaveCSS('line-height', 'normal');
  const after = paragraphs.filter({ hasText: 'Here the field notes begin.' });
  await expect(after).toHaveCSS('text-indent', '20px');
  const absolute = await after.evaluate(element => parseFloat(getComputedStyle(element).lineHeight));
  expect(Math.abs(absolute - 22 * 4 / 3)).toBeLessThan(0.02);
  const sheet = quote.locator('xpath=ancestor::*[@data-fountain-page][1]');
  await sheet.screenshot({ path: info.outputPath('inherited-epub-spacing-a5.png') });
});

test('keeps printed pages open while writing and refreshes them through undo', async ({ page }, info) => {
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.goto('book-studio.html');
  const draft: Book = {
    format: 'fountain-book', version: 1, id: 'live-pages', title: 'Editing the field guide', author: 'Field team',
    language: 'en', description: '', printSize: 'a5',
    sections: [{ id: 'field-guide', kind: 'chapter', title: 'Field notes', body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'One finding.' }] },
      { type: 'page_break' },
      { type: 'paragraph', content: [{ type: 'text', text: 'The next printed page.' }] },
    ] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'field-guide.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(draft)),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const first = writer.getByText('One finding.', { exact: true });
  await expect(first).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Show pages', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const panel = page.getByRole('complementary', { name: 'Live page preview' });
  const frame = panel.frameLocator('iframe[title="Manuscript page layout"]');
  const sheet = frame.locator('[data-fountain-page]').filter({ hasText: 'One finding.' });
  const next = frame.locator('[data-fountain-page]').filter({ hasText: 'The next printed page.' });
  const print = panel.getByRole('button', { name: 'Print / Save PDF', exact: true });
  await expect(print).toBeEnabled();
  await expect(sheet).toHaveAttribute('data-fountain-page', '3');
  await expect(next).toHaveAttribute('data-fountain-page', '4');
  expect((await panel.boundingBox())!.x).toBeGreaterThan((await writer.boundingBox())!.x);

  await first.click();
  await page.keyboard.press('End');
  await Promise.all([
    expect(print).toBeDisabled(),
    page.keyboard.insertText(' A second finding.'),
  ]);
  await expect(sheet.locator('p').filter({ hasText: 'One finding.' })).toHaveText('One finding.');
  await expect(sheet.getByText('One finding. A second finding.', { exact: true })).toBeVisible();
  await expect(print).toBeEnabled();
  await expect(writer).toBeFocused();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer.getByText('One finding.', { exact: true })).toBeVisible();
  await expect(sheet.getByText('One finding.', { exact: true })).toBeVisible();
  await expect(next).toHaveAttribute('data-fountain-page', '4');
  await expect(print).toBeEnabled();
  await page.screenshot({ path: info.outputPath('writer-with-live-pages.png') });

  const pageSize = await sheet.evaluate(element => {
    const style = (element as HTMLElement).style;
    return [style.inlineSize, style.blockSize];
  });
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const full = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page="3"]');
  await expect(full.getByText('One finding.', { exact: true })).toBeVisible();
  expect(await full.evaluate(element => {
    const style = (element as HTMLElement).style;
    return [style.inlineSize, style.blockSize];
  })).toEqual(pageSize);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await panel.boundingBox())!.y).toBeGreaterThan((await writer.boundingBox())!.y);
  await toggle.click();
  await expect(panel).toHaveCount(0);
  await expect(first).toBeVisible();
});

test('finds the exact missing print image across chapters and inserted bookmarks', async ({ page }, info) => {
  const src = './print-fixtures/lost.png';
  const alt = 'Survey chart';
  const image = Buffer.from(unzipSync(makeEPUB())[imagePath]!);
  await page.route('**/print-fixtures/lost.png', route => route.abort());
  const inline = { type: 'inline_image', attrs: { src, alt, width: 'auto', height: '1em' } };
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'print-replacement', title: 'Annual survey', author: 'Field team',
    language: 'en', description: '',
    sections: [
      { id: 'winter', kind: 'chapter', title: 'Winter', body: { type: 'doc', content: [
        { type: 'image_super', attrs: { src, alt } },
      ] } },
      { id: 'spring', kind: 'chapter', title: 'Spring', omitTitle: true, body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Before ' }, inline, { type: 'text', text: ' after ' }, inline] },
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'seasons.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const review = page.getByRole('dialog', { name: 'Review before printing' });
  const find = review.getByRole('button', { name: /^Find image/ });
  const openReview = async () => {
    await button('Page layout').click();
    await button('Print / Save PDF').click();
    await expect(review).toBeVisible();
  };
  await openReview();
  await expect(find).toHaveText(['Find image 1 in Winter', 'Find image 2 in Spring', 'Find image 3 in Spring']);
  await expect(review).toContainText('3 images failed to load');
  await expect(find.last()).toBeInViewport({ ratio: 1 });
  await review.screenshot({ path: info.outputPath('print-repair.png') });
  await find.last().press('Enter');
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Spring');
  await button('Edit selected image').click();
  const chooser = page.waitForEvent('filechooser');
  await button('Replace file').click();
  await (await chooser).setFiles({ name: 'spring.png', mimeType: 'image/png', buffer: image });
  const copies = page.locator('.sheet img[data-fountain-inline-image]');
  await expect(copies.last()).toHaveJSProperty('naturalWidth', 320);
  await expect(copies.first()).toHaveAttribute('src', src);
  await button('Save image').click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await openReview();
  await expect(find).toHaveText(['Find image 1 in Winter', 'Find image 2 in Spring']);
  await find.first().click();
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Winter');
  await button('Edit selected image').click();
  await expect(page.getByLabel('Alternative text', { exact: true })).toHaveValue(alt);
});

test('stops printing when a wide equation would be clipped by the paper', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'long.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Series\n\nEvaluate this sum.\n\n$$\n' + 'a_i+'.repeat(70) + 'b\n$$'),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('long');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const sheet = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]').filter({ hasText: 'Evaluate this sum.' });
  await expect(sheet.locator('math')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /equation.*too wide/i })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeDisabled();
});

test('fits a slightly wide display equation without changing the author source', async ({ page }) => {
  await page.goto('book-studio.html');
  const latex = 'x' + '\\quad '.repeat(39) + 'y';
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'spacing.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Series\n\nCompare these values.\n\n$$\n' + latex + '\n$$'),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('spacing');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const formula = frame.locator('[data-fountain-page] [data-fountain-math=block]');
  await expect(formula.locator('math')).toBeVisible();
  const result = await formula.evaluate(node => ({
    scale: parseFloat(node.querySelector<HTMLElement>('.fountain-math__output')!.style.fontSize),
    overflow: node.scrollWidth - node.clientWidth,
  }));
  expect(result.scale).toBeGreaterThanOrEqual(.8);
  expect(result.scale).toBeLessThan(1);
  expect(result.overflow).toBeLessThanOrEqual(1);
  await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true }).locator('[data-fountain-math=block]')).toHaveAttribute('data-latex', latex);
});

test('prints manuscript equations around a page break without source controls or clipped fractions', async ({ page, context, browserName }, info) => {
  const book = coastalNotesWithBrokenLinks();
  book.title = 'River survey';
  book.sections = [{ ...book.sections[0], title: 'Estimating discharge', body: { type: 'doc', content: [
    { type: 'paragraph', content: [
      { type: 'text', text: 'We estimate velocity from ' },
      { type: 'inline_math', attrs: { latex: '\\sqrt{2gh}' } },
      { type: 'text', text: ', where h is the measured depth.' },
    ] },
    { type: 'paragraph', content: [{ type: 'text', text: 'For a triangular channel of top width b, the flow estimate becomes' }] },
    { type: 'math_block', attrs: { latex: 'Q = \\frac{bh}{2}\\sqrt{2gh}' } },
    { type: 'page_break' },
    { type: 'math_block', attrs: { latex: '\\overline{Q}=\\frac{1}{n}\\sum_{i=1}^{n} Q_i' } },
    { type: 'paragraph', content: [{ type: 'text', text: 'We report the mean of the observations.' }] },
  ] } }];
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'survey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  const first = sheets.filter({ hasText: 'We estimate velocity' });
  const next = sheets.filter({ hasText: 'We report the mean' });
  await expect(first.locator('math mfrac')).toHaveCount(1);
  await expect(next.locator('math mfrac')).toHaveCount(1);
  await expect(first.locator('math msqrt')).toHaveCount(2);
  await expect(sheets.locator('textarea:visible')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeEnabled();
  await first.screenshot({ path: info.outputPath('equation-layout.png') });
  if (browserName !== 'chromium') return;
  const print = await context.newPage();
  try {
    await print.setContent(await frame.locator('html').evaluate(root => '<!doctype html>' + root.outerHTML));
    const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('survey.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      for (const sheet of [first, next]) {
        const printed = await pdf.getPage(Number(await sheet.getAttribute('data-fountain-page')));
        const text = (await printed.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join('');
        expect(text).not.toContain('\\frac');
        expect(text.normalize('NFKC')).toContain('Q');
        expect(text).toContain(sheet === first ? '\u221a' : '\u2211');
        expect(text).toContain(sheet === first ? 'We estimate velocity' : 'We report the mean');
      }
    } finally { await task.destroy(); }
  } finally { await print.close(); }
});

test('flags a truncated PNG with dimensions before printing and keeps its description in the PDF', async ({ page, context, browserName }, info) => {
  const png = await readFile('tests/fixtures/cross-container-figure.png');
  const book = coastalNotesWithBrokenLinks();
  book.sections = [book.sections[1]];
  book.sections[0].body = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Compare these two plates.' }] },
    { type: 'image_super', attrs: { src: 'data:image/png;base64,' + png.subarray(0, 100).toString('base64'), alt: 'Damaged plate' } },
    { type: 'image_super', attrs: { src: 'data:image/png;base64,' + png.toString('base64'), alt: 'Complete plate' } },
  ] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'plates.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Check links and images' }).click();
  await expect(page.getByText(/cannot display 1 embedded image/)).toBeVisible();
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheet = frame.locator('[data-fountain-page]').filter({ hasText: 'Compare these two plates.' });
  await expect(sheet.getByText('Image unavailable: Damaged plate')).toBeVisible();
  await expect(sheet.getByAltText('Complete plate')).toHaveJSProperty('naturalWidth', 400);
  await sheet.screenshot({ path: info.outputPath('plate-preview.png') });
  await page.getByRole('button', { name: 'Print / Save PDF', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Review before printing' });
  await expect(review).toContainText('Damaged plate');
  await expect(review).not.toContainText('Complete plate');
  if (browserName !== 'chromium') return;
  const print = await context.newPage();
  try {
    await print.setContent(await frame.locator('html').evaluate(root => '<!doctype html>' + root.outerHTML));
    const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('plates.pdf') });
    const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      const printed = await pdf.getPage(Number(await sheet.getAttribute('data-fountain-page')));
      const text = (await printed.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
      expect(text).toContain('Image unavailable: Damaged plate');
      expect((await printed.getOperatorList()).fnArray.filter(op => op === OPS.paintImageXObject)).toHaveLength(1);
    } finally { await task.destroy(); }
  } finally { await print.close(); }
});

test('retries an unavailable print illustration and restores it without changing the manuscript', async ({ page }, info) => {
  const link = './print-fixtures/field-illustration.png';
  const image = Buffer.from(unzipSync(makeEPUB())[imagePath]!);
  let ready = false;
  let finishRequest!: () => void;
  const pending = new Promise<void>(resolve => { finishRequest = resolve; });
  await page.route('**/print-fixtures/field-illustration.png', async route => {
    if (!ready) { await route.abort(); return; }
    await pending;
    await route.fulfill({ contentType: 'image/png', body: image });
  });
  try {
    const book: Book = {
      format: 'fountain-book', version: 1, id: 'print-image-retry', title: 'Water levels', author: 'Field team',
      language: 'en', description: '',
      sections: [{ id: 'readings', kind: 'chapter', title: 'Readings', body: { type: 'doc', content: [
        { type: 'image_super', attrs: { src: link, alt: 'Water level chart' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'End of the field report.' }] },
      ] } }],
    };
    await page.goto('book-studio.html');
    await page.getByLabel('Open book project file').setInputFiles({
      name: 'water-levels.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
    });
    await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
    await page.getByRole('button', { name: 'Page layout', exact: true }).click();
    const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
    const sheets = frame.locator('[data-fountain-page]');
    const retry = page.getByRole('button', { name: 'Retry missing images', exact: true });
    const print = page.getByRole('button', { name: 'Print / Save PDF', exact: true });
    await expect(page.getByRole('status').filter({ hasText: '1 image could not be loaded' })).toBeVisible();
    await expect(sheets.getByText('Image unavailable: Water level chart', { exact: true })).toBeVisible();
    await expect(print).toBeEnabled();
    const root = frame.locator('html');
    await root.evaluate(element => {
      element.ownerDocument.defaultView!.print = () => { element.dataset.printCalls = String(Number(element.dataset.printCalls ?? 0) + 1); };
    });
    await print.press('Enter');
    const review = page.getByRole('dialog', { name: 'Review before printing' });
    await expect(review).toContainText('Water level chart');
    await expect(review.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await review.screenshot({ path: info.outputPath('print-review.png') });
    await page.keyboard.press('Escape');
    await expect(print).toBeFocused();
    await expect(root).not.toHaveAttribute('data-print-calls');
    await print.click();
    await review.getByRole('button', { name: 'Print anyway' }).click();
    await expect(root).toHaveAttribute('data-print-calls', '1');
    await print.click();
    ready = true;
    await review.getByRole('button', { name: 'Retry missing images' }).press('Enter');
    await expect(print).toBeDisabled();
    finishRequest();
    await expect(sheets.getByAltText('Water level chart', { exact: true })).toHaveJSProperty('naturalWidth', 320);
    await expect(sheets.getByText('Image unavailable: Water level chart', { exact: true })).toHaveCount(0);
    await expect(sheets.last()).toContainText('End of the field report.');
    await expect(retry).toHaveCount(0);
    await expect(print).toBeFocused();
    await print.press('Enter');
    await expect(root).toHaveAttribute('data-print-calls', '2');
    await expect(review).toHaveCount(0);
  } finally {
    finishRequest();
  }
});

test('page layout previews full sheets and prints the same illustration, cover and page breaks', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  const illustration = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 2200;
    const image = canvas.getContext('2d')!;
    image.fillStyle = '#e3f0ec';
    image.fillRect(0, 0, 400, 2200);
    image.fillStyle = '#163e32';
    image.font = '30px Georgia';
    image.fillText('Surface marker', 30, 65);
    image.fillText('Bottom marker', 30, 2160);
    return canvas.toDataURL();
  });
  const cover = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'print-layout', title: 'Depth survey', author: 'Field editor',
    language: 'en', description: '', coverImage: cover,
    sections: [{
      id: 'survey', kind: 'chapter', title: 'Water column', body: { type: 'doc', content: [
        paragraph('The opening quote uses only a small part of this page.'),
        { type: 'page_break' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Introduction' }] },
        paragraph('Read the depth profile below.'),
        { type: 'image_super', attrs: { src: illustration, alt: 'Full depth profile' } },
        paragraph('The survey ends at the seabed.'),
      ] },
    }, { id: 'afterword', kind: 'chapter', title: 'Afterword to the survey',
      body: { type: 'doc', content: [paragraph('The final observations are recorded here.')] } }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'depth-survey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const layout = frame.locator('#book-page-output');
  const sheets = layout.locator('[data-fountain-page]');
  const printButton = page.getByRole('button', { name: 'Print / Save PDF', exact: true });
  const quotes = sheets.filter({ hasText: 'The opening quote uses only a small part of this page.' }).first();
  const introduction = sheets.filter({ hasText: 'Introduction' }).first();
  await expect(printButton).toBeEnabled();
  await expect(sheets.locator('img[alt="Full depth profile"]')).toHaveJSProperty('naturalHeight', 2200);
  await expect(quotes).toHaveAttribute('data-fountain-page', '4');
  await expect(introduction).toHaveAttribute('data-fountain-page', '5');
  expect(await quotes.evaluate(sheet => {
    const box = sheet.getBoundingClientRect();
    const paragraph = sheet.querySelector('p')!.getBoundingClientRect();
    return (box.bottom - paragraph.bottom) / box.height;
  })).toBeGreaterThan(.7);
  const desktop = page.viewportSize()!;
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await outline.getByRole('button', { name: /Afterword to the survey/ }).click();
  await expect(page.getByRole('button', { name: 'Page layout', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => sheets.filter({ hasText: 'The final observations are recorded here.' }).evaluate(sheet =>
    sheet.getBoundingClientRect().top)).toBeLessThan(30);
  await outline.getByRole('button', { name: /Water column/ }).click();
  const contentsLink = sheets.locator('a').filter({ hasText: /^Afterword to the survey$/u });
  await contentsLink.click();
  await expect.poll(() => sheets.last().evaluate(sheet => {
    const box = sheet.getBoundingClientRect();
    return box.top < sheet.ownerDocument.documentElement.clientHeight && box.bottom > 0;
  })).toBe(true);
  expect(await frame.locator('html').evaluate(root => root.ownerDocument.URL)).toMatch(/^about:srcdoc#/u);
  const keyboardLink = frame.getByRole('link', { name: 'Afterword to the survey', exact: true });
  await keyboardLink.press('Enter');
  await expect(frame.getByRole('heading', { name: 'Afterword to the survey', exact: true })).toBeFocused();
  await page.getByLabel('Zoom').focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => quotes.evaluate(sheet => {
    const root = sheet.ownerDocument.documentElement;
    const box = sheet.getBoundingClientRect();
    return box.width <= root.clientWidth && box.height <= root.clientHeight;
  })).toBe(true);
  await page.getByLabel('Zoom').selectOption('width');
  await expect(frame.locator('html')).toHaveAttribute('data-book-zoom', 'width');
  await page.setViewportSize(desktop);
  const printDocument = frame.locator('html');
  await printDocument.evaluate(root => {
    root.ownerDocument.defaultView!.print = () => { root.dataset.studioPrint = 'requested'; };
  });
  await printButton.click();
  await expect(printDocument).toHaveAttribute('data-studio-print', 'requested');
  if (browserName !== 'chromium') return;
  const print = await context.newPage();
  try {
    const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    for (const [size, label, width, height] of [['letter', 'Letter', 612, 792], ['a5', 'A5', 419.53, 595.28]] as const) {
      await page.getByLabel('Paper size').selectOption(size);
      await expect(page.getByRole('status').filter({ hasText: new RegExp('pages · ' + label) })).toBeVisible();
      const expectedPages = await sheets.count();
      await print.setContent(await printDocument.evaluate(root => {
        const copy = root.cloneNode(true) as HTMLElement;
        // Playwright prints a top-level document, so its own URL is the fragment base.
        copy.querySelector('base')?.remove();
        return '<!doctype html>' + copy.outerHTML;
      }));
      const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('depth-survey-' + label + '.pdf') });
      const task = getDocument({ data: new Uint8Array(bytes) });
      try {
        const pdf = await task.promise;
        expect(pdf.numPages).toBe(expectedPages);
        const text: string[] = [];
        const imagePages: number[] = [];
        const chapterDestinations: number[] = [];
        for (let number = 1; number <= pdf.numPages; number++) {
          const sheet = await pdf.getPage(number);
          expect(Math.abs(sheet.view[2] - width)).toBeLessThan(1.5);
          expect(Math.abs(sheet.view[3] - height)).toBeLessThan(1.5);
          const content = await sheet.getTextContent();
          text.push(content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ').trim());
          if (number === 3) {
            for (const link of (await sheet.getAnnotations()).filter(item => item.subtype === 'Link')) {
              const destination = typeof link.dest === 'string' ? await pdf.getDestination(link.dest) : link.dest;
              expect(destination).toBeTruthy();
              chapterDestinations.push(await pdf.getPageIndex(destination![0]) + 1);
            }
          }
          const ops = await sheet.getOperatorList();
          if (ops.fnArray.some(op => op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject)) imagePages.push(number);
        }
        expect(imagePages).toHaveLength(2);
        expect(imagePages[0]).toBe(1);
        expect(text[0]).toBe('');
        expect(text[1]).toContain('Depth survey');
        expect(text[3]).toContain('The opening quote uses only a small part of this page.');
        expect(text[4]).toContain('Introduction');
        expect(text.join(' ')).toContain('The survey ends at the seabed.');
        expect(text.at(-1)).toContain('The final observations are recorded here.');
        expect(chapterDestinations).toEqual([4, expectedPages]);
      } finally {
        await task.destroy();
      }
    }
  } finally {
    await print.close();
  }
});

test('corrects paper settings by keyboard on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Page layout').press('Enter');
  await button('Page numbers').press('Enter');
  await page.getByLabel('Add automatic page numbers').check();
  const format = page.getByLabel('Number format');
  await format.selectOption('roman-front');
  expect(await format.evaluate(el => el.clientWidth)).toBeGreaterThan(200);
  await page.keyboard.press('Escape');
  await expect(button('Page numbers')).toBeFocused();
  await button('Running headers').press('Enter');
  await button('Cancel').press('Enter');
  await expect(button('Running headers')).toBeFocused();

  const paper = page.getByRole('combobox', { name: 'Paper size', exact: true });
  await paper.selectOption('custom');
  const dialog = page.getByRole('dialog', { name: 'Custom paper' });
  const width = dialog.getByRole('spinbutton', { name: 'Width' });
  const submit = button('Apply paper settings');
  await width.fill('');
  await submit.press('Enter');
  await expect(width).toBeFocused();
  await expect(width).toHaveAccessibleDescription('Enter a number for each page dimension and margin.');
  await width.fill('210');
  await expect(width).not.toHaveAttribute('aria-invalid');
  const right = dialog.getByRole('spinbutton', { name: 'Right margin' });
  await right.fill('-1');
  await submit.press('Enter');
  await expect(right).toBeFocused();
  await expect(right).toHaveAccessibleDescription('Use zero or a positive number for each margin.');
  await right.fill('205');
  await submit.press('Enter');
  await expect(right).toBeFocused();
  await expect(right).toHaveAccessibleDescription('Leave room for text inside the margins.');
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(3);
  await right.fill('22');
  await submit.press('Enter');
  await expect(paper).toBeFocused();
  await expect(paper).toHaveValue('custom');
});

test('saves custom dimensions and facing-page margins in the project, PDF and Word', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Harbour field guide');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.click();
  await page.keyboard.type('Take one reading at each tide marker.');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const paper = page.getByRole('combobox', { name: 'Paper size', exact: true });
  await paper.selectOption('custom');
  const dialog = page.getByRole('dialog', { name: 'Custom paper' });
  await dialog.getByRole('combobox', { name: 'Units', exact: true }).selectOption('in');
  const settings = { unit: 'in', width: 8, height: 5, marginTop: .55, marginRight: .8, marginBottom: .65, marginLeft: .95 };
  for (const [label, value] of [
    ['Width', settings.width], ['Height', settings.height], ['Top margin', settings.marginTop], ['Right margin', settings.marginRight],
    ['Bottom margin', settings.marginBottom],
  ] as const) await dialog.getByRole('spinbutton', { name: label, exact: true }).fill(String(value));
  const left = dialog.getByRole('spinbutton', { name: 'Left margin', exact: true });
  await left.fill('8');
  const apply = dialog.getByRole('button', { name: 'Apply paper settings', exact: true });
  await apply.click();
  await expect(dialog.getByRole('alert')).toHaveText('Leave room for text inside the margins.');
  await expect(paper).toHaveValue('a4');
  await left.fill(String(settings.marginLeft));
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await expect(paper).toBeFocused();

  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  const printButton = page.getByRole('button', { name: 'Print / Save PDF', exact: true });
  const checkSheet = async (mirrors = false) => {
    await expect(page.getByRole('status').filter({ hasText: '3 pages · Custom 8 × 5 in' })).toBeVisible();
    await expect(printButton).toBeEnabled();
    const dimensions = await sheets.last().evaluate(sheet => {
      const style = getComputedStyle(sheet);
      return [style.width, style.height, style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat);
    });
    for (const [index, expected] of [768, 480, 52.8, 76.8, 62.4, 91.2].entries()) {
      expect(Math.abs(dimensions[index] - expected)).toBeLessThan(.1);
    }
    await expect(sheets.last()).toContainText('Take one reading at each tide marker.');
    const evenInsets = await sheets.nth(1).evaluate(sheet => {
      const style = getComputedStyle(sheet);
      return [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)];
    });
    for (const [index, expected] of (mirrors ? [76.8, 91.2] : [91.2, 76.8]).entries()) {
      expect(Math.abs(evenInsets[index] - expected)).toBeLessThan(.1);
    }
  };
  await checkSheet();
  await paper.selectOption('a5');
  await expect(page.getByRole('status').filter({ hasText: 'pages · A5' })).toBeVisible();
  await paper.selectOption('custom');
  await checkSheet();
  const edit = page.getByRole('button', { name: 'Custom paper settings', exact: true });
  await edit.click();
  await expect(left).toHaveValue('0.95');
  await left.fill('1.5');
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await checkSheet();
  await edit.click();
  const mirror = dialog.getByRole('checkbox', { name: 'Mirror margins for facing pages' });
  await mirror.check();
  await expect(dialog.getByRole('spinbutton', { name: 'Inside margin', exact: true })).toHaveValue('0.95');
  await expect(dialog.getByRole('spinbutton', { name: 'Outside margin', exact: true })).toHaveValue('0.8');
  await apply.click();
  await checkSheet(true);

  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const draft = info.outputPath('custom-trim.fbook');
  await (await saved).saveAs(draft);
  expect(JSON.parse(await readFile(draft, 'utf8'))).toMatchObject({ printSize: 'custom', customPaper: { ...settings, mirrorMargins: true } });
  await page.getByLabel('Open book project file').setInputFiles(draft);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Harbour field guide', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await checkSheet(true);
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const word = info.outputPath('custom-trim.docx');
  await (await exported).saveAs(word);
  const { document } = importDOCX(await readFile(word), bookStudioSchema);
  expect(document.attrs.pageSettings).toMatchObject({
    width: 576, height: 360, orientation: 'landscape', marginTop: 39.6, marginRight: 57.6, marginBottom: 46.8, marginLeft: 68.4,
    mirrorMargins: true,
  });

  if (browserName !== 'chromium') return;
  const print = await context.newPage();
  try {
    await print.setContent(await frame.locator('html').evaluate(root => {
      const copy = root.cloneNode(true) as HTMLElement;
      copy.querySelector('base')?.remove();
      return '<!doctype html>' + copy.outerHTML;
    }));
    const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('custom-trim.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(3);
      const pages = [['Harbour field guide', 68.4], ['Contents', 57.6], ['Take one reading', 68.4]] as const;
      for (const [index, [line, left]] of pages.entries()) {
        const sheet = await pdf.getPage(index + 1);
        expect(sheet.view[2]).toBeCloseTo(576, 0);
        expect(sheet.view[3]).toBeCloseTo(360, 0);
        const body = (await sheet.getTextContent()).items.find(item => 'str' in item && item.str.includes(line));
        expect(body && 'str' in body && body.transform[4]).toBeCloseTo(left, 0);
      }
    } finally {
      await task.destroy();
    }
  } finally {
    await print.close();
  }
});

test('keeps imported landscape Word paper and margins through preview, project and Word export', async ({ page }, info) => {
  const pageSettings = {
    unit: 'pt', width: 720, height: 504, orientation: 'landscape', marginTop: 36, marginRight: 54,
    marginBottom: 48, marginLeft: 72, headerDistance: 24, footerDistance: 27, gutter: 0, mirrorMargins: true,
  };
  const source = bookStudioSchema.nodeFromJSON({ type: 'doc', attrs: { pageSettings }, content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Harbour readings' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Readings were taken along the east harbour.' }] },
  ] });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'Landscape survey.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(source).bytes) });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Landscape survey');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const checkPaper = async () => {
    await page.getByRole('button', { name: 'Page layout', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /pages · Original Word paper/u })).toBeVisible();
    const sheet = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]').first();
    const measures = await sheet.evaluate(element => {
      const style = getComputedStyle(element);
      return [style.width, style.height, style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat);
    });
    for (const [index, expected] of [960, 672, 48, 72, 64, 96].entries()) {
      expect(Math.abs(measures[index] - expected)).toBeLessThan(0.1);
    }
  };
  await checkPaper();
  const size = page.getByRole('combobox', { name: 'Paper size', exact: true });
  await size.selectOption('a5');
  await expect(page.getByRole('status').filter({ hasText: /pages · A5/u })).toBeVisible();
  await size.selectOption('word');
  await expect(page.getByRole('status').filter({ hasText: /pages · Original Word paper/u })).toBeVisible();

  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const draft = info.outputPath('landscape-survey.fbook');
  await (await saved).saveAs(draft);
  expect(JSON.parse(await readFile(draft, 'utf8')).wordPaper).toEqual(pageSettings);
  await picker.setInputFiles(draft);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Landscape survey', exact: true })).toHaveCount(2);
  await checkPaper();

  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const word = info.outputPath('landscape-survey-reopened.docx');
  await (await exported).saveAs(word);
  const { document } = importDOCX(await readFile(word), bookStudioSchema);
  expect(document.attrs.pageSettings).toEqual(pageSettings);
  expect(document.textContent).toContain('Readings were taken along the east harbour.');
});

test('hides only page references to imported chapter openings in a rebuilt ebook', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'linked.epub', makeEPUB({
    extraMarkup: '<p><a href="method.xhtml#procedure">Method</a> - pg.14<br/>Before field work</p>'
      + '<p><a href="method.xhtml#detail">Method</a> - pg.15</p>'
      + '<p><a href="method.xhtml#procedure">Different title</a> - pg.16</p>',
    extraMethodMarkup: '<p id="detail">Detail inside the chapter</p>',
  }));
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Creek discharge field report');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  await page.getByLabel('Hide print numbers after linked titles in ebooks').check();
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('rebuilt');
  await expect(page.getByText(/Hidden print references: 1/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Contents', exact: true }).selectOption({ label: 'Observations' });
  const body = page.frameLocator('iframe[title="Published EPUB preview"]').locator('body');
  await expect(body).toContainText('Before field work');
  await expect(body).not.toContainText('pg.14');
  await expect(body).toContainText('pg.15');
  await expect(body).toContainText('pg.16');
  await page.getByLabel('Hide print numbers after linked titles in ebooks').uncheck();
  await expect(page.getByText(/Hidden print references:/)).toHaveCount(0);
  await expect(body).toContainText('pg.14');
});

test('reviews typed numbers for possible chapter starts on their own pages', async ({ page }) => {
  await page.goto('book-studio.html');
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'gap-list', title: 'Tides', author: 'Editor',
    language: 'en', description: '', omitPrintContents: true, sections: [
      { id: 'list', kind: 'front', title: 'Contents', body: { type: 'doc', content: [
        paragraph('High tide - pg.9'), paragraph('Low tide - pg.8'), paragraph('Return - pg.7'),
      ] } },
      { id: 'start', kind: 'chapter', title: '1. Departure', body: { type: 'doc', content: [
        paragraph('Travel notes'), { type: 'page_break' }, paragraph('2. High tide'), paragraph('3. Low tide'),
      ] } },
      { id: 'end', kind: 'chapter', title: '4. Return', body: { type: 'doc', content: [paragraph('Home')] } },
      { id: 'extra', kind: 'back', title: 'Low tide', body: { type: 'doc', content: [paragraph('Notes')] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'tides.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const review = page.locator('.typed-references');
  await review.locator('summary').click();
  await expect(review.locator('li span')).toHaveText([
    '9 → 4 · Possible chapter start', '8 · No unique match', '7 → 5',
  ]);
  await review.getByRole('button', { name: 'Link titles to chapters' }).click();
  await expect(review.getByRole('checkbox')).toHaveCount(2);
  await expect(review.getByRole('checkbox', { name: 'Link title for Return' })).toBeVisible();
  await review.getByRole('checkbox', { name: 'Link title for High tide' }).check();
  await review.getByRole('button', { name: 'Link selected titles (1)' }).click();
  const layout = page.frameLocator('iframe[title="Manuscript page layout"]');
  const link = layout.locator('[data-fountain-page="2"] a[href]');
  await expect(link).toHaveText('High tide');
  const id = (await link.getAttribute('href'))!.slice(1);
  await expect(layout.locator('[data-fountain-page="4"] p:has([id="' + id + '"])')).toHaveText('2. High tide');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export EPUB \u2193$/ }).click();
  const numbered = await readFile(await (await pending).path());
  await page.getByLabel('Hide print numbers after linked titles in ebooks').check();
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  await expect(page.getByText(/Hidden print references: 1/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Contents', exact: true }).selectOption({ label: 'Contents' });
  const published = page.frameLocator('iframe[title="Published EPUB preview"]');
  await expect(published.locator('body')).toContainText('Low tide - pg.8');
  await published.getByRole('link', { name: 'High tide' }).click();
  await expect(published.locator('body')).toContainText('2. High tide');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await page.getByRole('button', { name: 'Undo title links' }).click();
  await expect(layout.locator('[data-fountain-page="4"]')).toContainText('2. High tide');
  await expect(layout.locator('#' + id)).toHaveCount(0);
  await expect(link).toHaveCount(0);

  await chooseEPUB(page, 'numbered.epub', numbered);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: book.title, exact: true })).toHaveCount(2);
  await page.getByLabel('Book title', { exact: true }).fill('Tides revised');
  await page.getByLabel('Hide print numbers after linked titles in ebooks').check();
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('rebuilt');
  await expect(page.getByText(/Hidden print references: 1/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Contents', exact: true }).selectOption({ label: 'Contents' });
  await expect(published.locator('body')).toContainText('Low tide - pg.8');
  await expect(published.locator('body')).not.toContainText('pg.9');
  await published.getByRole('link', { name: 'High tide' }).click();
  await expect(published.locator('body')).toContainText('2. High tide');
});

test('keeps a renamed chapter link out of corrections for a reused title', async ({ page }) => {
  await page.goto('book-studio.html');
  const entry = (title: string, href: string) => ({ type: 'paragraph', content: [
    { type: 'text', text: title, marks: [{ type: 'link', attrs: { href } }] },
    { type: 'text', text: ' - pg.9' },
  ] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'rename', title: 'Voyages', author: 'Editor',
    language: 'en', description: '', omitPrintContents: true, sections: [
      { id: 'list', kind: 'front', title: 'Contents', body: { type: 'doc', content: [
        entry('Departure', '#fjs-chapter-first'), entry('Arrival', '#fjs-chapter-last'),
        entry('Arrival', 'https://example.com/arrival'),
        { type: 'paragraph', content: [{ type: 'text', text: 'Arrival - ' },
          { type: 'text', text: 'pg.8', marks: [{ type: 'link', attrs: { href: 'https://example.com/page' } }] }] },
      ] } },
      ...['first', 'second', 'last'].map((id, i) => ({
        id, kind: 'chapter' as const, title: ['Departure', 'Crossing', 'Arrival'][i],
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Travel notes' }] }] },
      })),
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'voyages.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Departure').click();
  await page.getByLabel('Section title', { exact: true }).fill('Setting sail');
  await button('Crossing').click();
  await page.getByLabel('Section title', { exact: true }).fill('Departure');
  await button('Page layout').click();
  const review = page.locator('.typed-references');
  await review.locator('summary').click();
  await expect(review.getByRole('checkbox')).toHaveCount(1);
  await expect(review.locator('li').first()).toContainText('Linked to Setting sail');
  await review.getByText('Select all corrections').click();
  await review.getByText('Update selected numbers (1)').click();
  const list = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page="2"] p');
  await expect(list).toHaveText(['Departure - pg.9', 'Arrival - pg.5', 'Arrival - pg.9', 'Arrival - pg.8']);
  await review.locator('summary').click();
  await review.getByRole('button', { name: 'Review link for Departure' }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Departure');
});

test('reviews typed contents numbers without guessing between repeated titles', async ({ page }) => {
  await page.goto('book-studio.html');
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'manual-list', title: 'Voyages', author: 'Editor',
    language: 'en', description: '', omitPrintContents: true, sections: [
      { id: 'list', kind: 'front', title: 'Contents', body: { type: 'doc', content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'Departure - pg.10 ', marks: [{ type: 'strong' }] },
          { type: 'hard_break' }, { type: 'text', text: 'The first voyage.' },
        ] }, paragraph('Arrival — page 4'), paragraph('Interlude ... p.9'),
        paragraph('Missing chapter - pg.8'),
      ] } },
      ...['1. Departure', 'Arrival', 'Interlude', 'Interlude'].map((title, i) => ({
        id: 'chapter-' + i, kind: 'chapter' as const, title, body: { type: 'doc', content: [paragraph('Travel notes')] },
      })),
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'voyages.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const layout = page.getByRole('button', { name: 'Page layout', exact: true });
  await layout.click();
  const review = page.locator('.typed-references');
  await review.getByText('Review typed page numbers (3 of 4 to check)').click();
  await expect(review.locator('li span')).toHaveText(['10 → 3', '4 (matches)', '9 · No unique match', '8 · No unique match']);
  await expect(review.getByRole('checkbox')).toHaveCount(1);
  await review.getByRole('button', { name: 'Select all corrections' }).click();
  await review.getByRole('button', { name: 'Update selected numbers (1)' }).press('Enter');
  await expect(review.locator('summary')).toBeFocused();
  await expect(review.locator('summary')).toContainText('2 of 4 to check');
  const list = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]').nth(1);
  await expect(list.locator('strong')).toContainText('Departure - pg.3');
  await expect(list).toContainText('The first voyage.');
  await expect(list).toContainText('Interlude ... p.9');
  await page.getByRole('button', { name: 'Undo page number updates' }).press('Enter');
  await expect(review.locator('summary')).toBeFocused();
  await expect(review.locator('summary')).toContainText('3 of 4 to check');
  await expect(list.locator('strong')).toContainText('Departure - pg.10');
  await review.locator('summary').click();
  await review.getByRole('button', { name: 'Link titles to chapters' }).click();
  await expect(review.getByRole('checkbox')).toHaveCount(2);
  await review.getByRole('checkbox', { name: 'Link title for Departure' }).check();
  await review.getByRole('button', { name: 'Link selected titles (1)' }).press('Enter');
  await expect(review.locator('summary')).toBeFocused();
  const link = list.locator('a[href]');
  await expect(link).toHaveText('Departure');
  await expect.poll(() => link.evaluate(anchor => anchor.ownerDocument.getElementById(
    anchor.getAttribute('href')!.slice(1))?.closest('[data-fountain-page]')?.getAttribute('data-fountain-page'))).toBe('3');
  await expect(list).toContainText('Departure - pg.10');
  await review.locator('summary').click();
  await review.getByRole('button', { name: 'Link titles to chapters' }).click();
  await expect(review.getByRole('checkbox')).toHaveCount(1);
  await page.getByLabel('Hide print numbers after linked titles in ebooks').check();
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  await expect(page.getByText(/Hidden print references: 1/)).toBeVisible();
  const contents = page.getByRole('combobox', { name: 'Contents', exact: true });
  await contents.selectOption({ label: 'Contents' });
  const published = page.frameLocator('iframe[title="Published EPUB preview"]');
  await expect(published.getByRole('link', { name: 'Departure' })).toBeVisible();
  await expect(published.locator('body')).not.toContainText('pg.10');
  await expect(published.locator('body')).toContainText('The first voyage.');
  await expect(published.locator('body')).toContainText('Arrival — page 4');
  await layout.click();
  await expect(list).toContainText('Departure - pg.10');
  await page.getByRole('button', { name: 'Undo title links' }).press('Enter');
  await expect(review.locator('summary')).toBeFocused();
  await expect(list.locator('strong')).toHaveText('Departure - pg.10');
  await expect(link).toHaveCount(0);
  await review.locator('summary').click();
  await review.getByRole('button', { name: 'Edit page number for Departure' }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('10');
  await page.keyboard.insertText('3');
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toContainText('Departure - pg.3');
  await layout.click();
  await expect(review.locator('summary')).toContainText('2 of 4 to check');
});

test('prints only the authored contents on request and remembers the choice', async ({ page }) => {
  await page.goto('book-studio.html');
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'author-list', title: 'The crossing', author: 'Editor',
    language: 'en', description: '', sections: [
      { id: 'list', kind: 'front', title: 'Reading order', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'The harbour, followed by the return journey.' }] },
      ] } },
      { id: 'opening', kind: 'chapter', title: 'The harbour', body: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'We sailed at dawn.' }] },
      ] } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'crossing.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const layout = page.getByRole('button', { name: 'Page layout', exact: true });
  const toggle = page.getByLabel('Add generated contents to print and PDF');
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await layout.click();
  await expect(sheets).toHaveCount(4);
  await expect(sheets.nth(1)).toContainText('Contents');
  await toggle.uncheck();
  await expect(sheets).toHaveCount(3);
  await expect(sheets.nth(1)).toContainText('The harbour, followed by the return journey.');
  await expect(sheets.last()).toContainText('We sailed at dawn.');
  await page.reload();
  await layout.click();
  await expect(toggle).not.toBeChecked();
  await expect(sheets).toHaveCount(3);
  await toggle.check();
  await expect(sheets).toHaveCount(4);
  await expect(sheets.nth(1).locator('[data-contents-page="4"]')).toContainText('The harbour');
});

test('publishes a paperback interior while keeping the ebook cover and title-page artwork', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  const cover = 'data:image/png;base64,' + Buffer.from(unzipSync(makeEPUB())[imagePath]!).toString('base64');
  const titleArt = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 288;
    const drawing = canvas.getContext('2d')!;
    drawing.fillStyle = '#1c4c45';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.fillStyle = '#f7e9ce';
    drawing.font = '72px Georgia';
    drawing.fillText('Coastal survey', 126, 162);
    return canvas.toDataURL();
  });
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'paperback-survey', title: 'Coastal survey', author: 'Field editor',
    language: 'en', description: '', coverImage: cover, printSize: '6x9',
    sections: [
      { id: 'title', kind: 'front', title: 'Title page', titlePage: true, body: { type: 'doc', content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Coastal survey' }] },
        paragraph('Field editor'), { type: 'image_super', attrs: { src: titleArt, alt: 'Coastal survey emblem' } },
      ] } },
      { id: 'survey', kind: 'chapter', title: 'Field notes', body: { type: 'doc', content:
        Array.from({ length: 22 }, (_, index) => [
          ...(index ? [{ type: 'page_break' }] : []), paragraph('Shoreline observation ' + (index + 1) + '.'),
        ]).flat() } },
    ],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'paperback-survey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const pageLayout = page.getByRole('button', { name: 'Page layout', exact: true });
  await pageLayout.click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  const select = page.getByLabel('Print contents');
  await expect(sheets).toHaveCount(25);
  await expect(sheets.first().locator('img[alt="Coastal survey cover"]')).toHaveJSProperty('naturalWidth', 320);
  await select.selectOption('interior');
  await expect(page.getByText('Margins meet KDP’s no-bleed minimums for this page count.', { exact: true })).toBeVisible();
  await expect(sheets).toHaveCount(24);
  await expect(sheets.first().locator('img[alt="Coastal survey emblem"]')).toHaveJSProperty('naturalWidth', 720);
  await expect(sheets.last()).toContainText('Shoreline observation 22.');
  await expect(sheets.locator('img[alt="Coastal survey cover"]')).toHaveCount(0);
  if (browserName === 'chromium') {
    await page.screenshot({ path: info.outputPath('paperback-layout.png') });
    const print = await context.newPage();
    try {
      await print.setContent(await frame.locator('html').evaluate(root => {
        const copy = root.cloneNode(true) as HTMLElement;
        copy.querySelector('base')?.remove();
        return '<!doctype html>' + copy.outerHTML;
      }));
      const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('paperback-interior.pdf') });
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({ data: new Uint8Array(bytes) });
      try {
        const pdf = await task.promise;
        expect(pdf.numPages).toBe(24);
        const title = await pdf.getPage(1);
        expect(title.view.slice(2)).toEqual([432, 648]);
        expect((await title.getTextContent()).items.some(item => 'str' in item && item.str === 'Coastal survey')).toBe(true);
      } finally {
        await task.destroy();
      }
    } finally {
      await print.close();
    }
  }
  const save = async (label: string, file: string) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact: true }).click();
    const path = info.outputPath(file);
    await (await download).saveAs(path);
    return readFile(path);
  };
  const word = unzipSync(await save('Export Word document', 'paperback-interior.docx'));
  const media = Object.entries(word).filter(([path]) => path.startsWith('word/media/'));
  expect(media.map(([, bytes]) => Buffer.from(bytes).toString('base64'))).toEqual([titleArt.split(',')[1]]);
  const wordBody = strFromU8(word['word/document.xml']);
  expect(wordBody).toContain('Shoreline observation 22.');
  const extent = /<wp:extent cx="(\d+)" cy="(\d+)"\/>/u.exec(wordBody);
  expect(extent).toBeTruthy();
  expect(Number(extent![1]) / 12_700).toBeCloseTo(432 - 2 * 62.35, 1);
  expect(Number(extent![1]) / Number(extent![2])).toBeCloseTo(2.5, 2);
  const epub = await save('Export EPUB ↓', 'coastal-survey.epub');
  expect(importEPUB(epub, new Schema(StarterKit.schema)).coverImage).toBe(cover);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  await expect(page.frameLocator('iframe[title="Manuscript reading preview"]').getByRole('img', { name: 'Book cover' })).toBeVisible();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await pageLayout.click();
  await expect(select).toHaveValue('interior');
  await expect(sheets).toHaveCount(24);
});

test('authors page numbers on the outside edge and exports dynamic Word fields', async ({ page, context, browserName }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('A field guide to the coast');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.click();
  await page.keyboard.type('Follow the west trail from the harbour.');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const settings = page.getByRole('button', { name: 'Page numbers', exact: true });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: 'Page numbers' });
  const enabled = dialog.getByRole('checkbox', { name: 'Add automatic page numbers' });
  await enabled.check();
  await dialog.getByRole('combobox', { name: 'Position', exact: true }).selectOption('outside');
  await dialog.getByRole('combobox', { name: 'Number format', exact: true }).selectOption('page-of-total');
  const apply = dialog.getByRole('button', { name: 'Apply page numbers' });
  await apply.click();
  await expect(settings).toBeFocused();

  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const footers = frame.locator('[data-fountain-page] .fountain-page-preview__footer');
  const expectNumbers = async () => {
    await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeEnabled();
    await expect(footers).toHaveText(['', 'Page 2 of 3', 'Page 3 of 3']);
    await expect(footers.nth(1).locator('p')).toHaveCSS('text-align', 'left');
    await expect(footers.nth(2).locator('p')).toHaveCSS('text-align', 'right');
  };
  await expectNumbers();
  const headerButton = page.getByRole('button', { name: 'Running headers', exact: true });
  await headerButton.click();
  const headerDialog = page.getByRole('dialog', { name: 'Running headers' });
  await headerDialog.getByRole('button', { name: 'Apply headers' }).click();
  await expect(headerButton).toBeFocused();
  const headers = frame.locator('[data-fountain-page] .fountain-page-preview__header');
  const expectedHeaders = ['', 'Survey team', 'A field guide to the coast'];
  await expect(headers).toHaveText(expectedHeaders);
  await expectNumbers();
  await settings.click();
  const first = dialog.getByRole('checkbox', { name: 'Show number on the first sheet' });
  await first.check();
  await apply.click();
  await expect(footers.first()).toHaveText('Page 1 of 3');
  await settings.click();
  await first.uncheck();
  await apply.click();
  await expectNumbers();

  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const project = info.outputPath('numbered-field-guide.fbook');
  await (await saved).saveAs(project);
  expect(JSON.parse(await readFile(project, 'utf8')).pageNumbering).toEqual({
    position: 'outside', format: 'page-of-total', firstPage: false,
  });
  await page.getByLabel('Open book project file').setInputFiles(project);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'A field guide to the coast', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await expectNumbers();

  await expect(headers).toHaveText(expectedHeaders);
  const exportFile = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('PAGE/NUMPAGES');
  await review.getByRole('button', { name: 'Download with these changes', exact: true }).click();
  const word = info.outputPath('numbered-field-guide.docx');
  await (await exportFile).saveAs(word);
  const { document } = importDOCX(await readFile(word), bookStudioSchema);
  const stories = document.content.filter(node => node.type.name === 'page_header');
  expect(stories.find(node => node.attrs.variant === 'first')?.textContent).toBe('');
  expect(stories.find(node => node.attrs.variant === 'even')?.textContent).toBe('Survey team');
  expect(stories.find(node => node.attrs.variant === 'default')?.textContent).toBe('A field guide to the coast');
  const variants = document.content.filter(node => node.type.name === 'page_footer');
  expect(variants.find(node => node.attrs.variant === 'first')?.textContent).toBe('');
  for (const [variant, alignment] of [['default', 'right'], ['even', 'left']]) {
    const footer = variants.find(node => node.attrs.variant === variant)!;
    expect(footer.child(0).attrs.align).toBe(alignment);
    expect(footer.child(0).content.filter(node => node.type.name === 'page_field').map(node => node.attrs.kind))
      .toEqual(['page-number', 'page-count']);
  }
  if (browserName === 'chromium') {
    const print = await context.newPage();
    try {
      await print.setContent(await frame.locator('html').evaluate(root => {
        const copy = root.cloneNode(true) as HTMLElement;
        copy.querySelector('base')?.remove();
        return '<!doctype html>' + copy.outerHTML;
      }));
      const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('numbered-field-guide.pdf') });
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({ data: new Uint8Array(bytes) });
      try {
        const pdf = await task.promise;
        expect(pdf.numPages).toBe(3);
        for (const index of [1, 2, 3]) {
          const sheet = await pdf.getPage(index);
          const words = (await sheet.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
          if (index > 1) expect(words).toContain(expectedHeaders[index - 1]);
          const number = new RegExp(`Page\\s+${index}\\s+of\\s+3`);
          if (index === 1) expect(words).not.toMatch(number);
          else expect(words).toMatch(number);
        }
      } finally {
        await task.destroy();
      }
    } finally {
      await print.close();
    }
  }
  await settings.click();
  await enabled.uncheck();
  await apply.click();
  await expect(footers).toHaveText(['', '', '']);
  await expect(headers).toHaveText(expectedHeaders);
  await headerButton.click();
  await headerDialog.getByLabel('Even pages').selectOption('none');
  await headerDialog.getByLabel('Odd pages').selectOption('author');
  await headerDialog.getByLabel('Show header on the first sheet').check();
  await headerDialog.getByRole('button', { name: 'Apply headers' }).click();
  await expect(headers).toHaveText(['Survey team', '', 'Survey team']);
  await headerButton.click();
  await headerDialog.getByRole('button', { name: 'Remove headers' }).click();
  await expect(headers).toHaveText(['', '', '']);

  await page.getByLabel('Open book project file').setInputFiles(word);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'A field guide to the coast', exact: true })).toHaveCount(3);
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Survey team');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await expectNumbers();
  await expect(headers).toHaveText(expectedHeaders);
  await expect(frame.locator('[data-fountain-page] .book-contents-entry')).toHaveCount(1);
  await settings.click();
  await expect(dialog.getByLabel('Number format')).toHaveValue('page-of-total');
  await expect(dialog.getByRole('combobox', { name: 'Position', exact: true })).toHaveValue('outside');
});

test('prints imported Word running headers, footers and page fields', async ({ page, context, browserName }, info) => {
  const pageSettings = {
    unit: 'pt', width: 612, height: 792, marginTop: 78, marginRight: 72,
    marginBottom: 72, marginLeft: 72, headerDistance: 24, footerDistance: 27, gutter: 0,
  };
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const source = bookStudioSchema.nodeFromJSON({ type: 'doc', attrs: { pageSettings }, content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Harbour readings' }] },
    paragraph('Readings were taken along the east harbour.'),
    ...[['first', 'Harbour survey | first page'], ['even', 'Harbour survey | even pages'], ['default', 'Harbour survey | field notes']]
      .map(([variant, text]) => ({ type: 'page_header', attrs: { variant }, content: [paragraph(text)] })),
    ...['first', 'even', 'default'].map(variant => ({ type: 'page_footer', attrs: { variant }, content: [{
      type: 'paragraph', attrs: { align: 'right' }, content: [
        { type: 'text', text: 'Page ' }, { type: 'page_field', attrs: { kind: 'page-number' } },
        { type: 'text', text: ' of ' }, { type: 'page_field', attrs: { kind: 'page-count' } },
      ],
    }] })),
  ] });
  await page.goto('book-studio.html');
  const picker = page.getByLabel('Open book project file');
  await picker.setInputFiles({ name: 'Harbour survey.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(source).bytes) });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Harbour survey');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const reader = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(reader.getByText('Readings were taken along the east harbour.')).toBeVisible();
  await expect(reader.locator('[data-fountain-page-header], [data-fountain-page-footer]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeEnabled();
  await expect(sheets).toHaveCount(3);
  for (const [index, variant] of ['first', 'even', 'default'].entries()) {
    const sheet = sheets.nth(index);
    await expect(sheet.locator('.fountain-page-preview__header [data-fountain-page-template]')).toHaveAttribute('data-fountain-page-template', 'header:' + variant);
    await expect(sheet.locator('.fountain-page-preview__footer')).toHaveText(`Page ${index + 1} of 3`);
    const offsets = await sheet.evaluate(element => {
      const child = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
      const sheet = element.getBoundingClientRect();
      const scale = sheet.height / 1056;
      return [
        (child('[data-fountain-page-template^="header"]').top - sheet.top) / scale,
        (child('.fountain-page-preview__body').top - sheet.top) / scale,
        (sheet.bottom - child('[data-fountain-page-template^="footer"]').bottom) / scale,
      ];
    });
    for (const [position, expected] of [32, 104, 36].entries()) expect(Math.abs(offsets[position] - expected)).toBeLessThan(1);
  }
  await page.getByRole('button', { name: 'Page numbers', exact: true }).click();
  const imported = page.getByRole('dialog', { name: 'Page numbers' });
  await expect(imported).toContainText('already has page numbers');
  await imported.getByRole('button', { name: 'Close', exact: true }).click();
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await review.getByRole('button', { name: 'Download with these changes', exact: true }).click();
  const word = info.outputPath('harbour-survey.docx');
  await (await exported).saveAs(word);
  const { document } = importDOCX(await readFile(word), bookStudioSchema);
  expect(document.attrs.pageSettings).toMatchObject(pageSettings);
  expect(document.content.filter(node => node.type.name === 'page_header').map(node => node.attrs.variant).sort())
    .toEqual(['default', 'even', 'first']);
  const footer = document.content.find(node => node.type.name === 'page_footer')!;
  expect(footer.child(0).content.filter(node => node.type.name === 'page_field').map(node => node.attrs.kind))
    .toEqual(['page-number', 'page-count']);

  if (browserName !== 'chromium') return;
  const print = await context.newPage();
  try {
    await print.setContent(await frame.locator('html').evaluate(root => {
      const copy = root.cloneNode(true) as HTMLElement;
      copy.querySelector('base')?.remove();
      return '<!doctype html>' + copy.outerHTML;
    }));
    const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('harbour-survey.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(3);
      for (const [index, label] of ['first page', 'even pages', 'field notes'].entries()) {
        const printedPage = await pdf.getPage(index + 1);
        const text = (await printedPage.getTextContent()).items.map(item => 'str' in item ? item.str : '').join(' ');
        expect(text).toMatch(new RegExp(`Harbour survey \\| ${label}`));
        expect(text).toMatch(new RegExp(`Page\\s+${index + 1}\\s+of\\s+3`));
      }
    } finally {
      await task.destroy();
    }
  } finally {
    await print.close();
  }
});

test('Last edit keeps the saved line visible deep in a different chapter', async ({ page }) => {
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const heading = (text: string) => ({ ...paragraph(text), type: 'heading', attrs: { level: 1 } });
  const doc = bookStudioSchema.nodeFromJSON({ type: 'doc', content: [
    heading('North'), paragraph('Wind report'),
    heading('South'), ...Array.from({ length: 90 }, (_, i) => paragraph('Reading ' + i)),
  ] });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({ name: 'winds.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(exportDOCX(doc).bytes) });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await outline.getByRole('button', { name: 'South', exact: true }).click();
  await editor.getByText('Reading 72', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' west');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await outline.getByRole('button', { name: 'North', exact: true }).click();
  await expect(editor).toContainText('Wind report');
  await page.getByRole('button', { name: 'Last edit', exact: true }).click();
  await expect(editor).toBeFocused();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(editor.getByText('Reading 72 west', { exact: true })).toBeInViewport();
  await page.keyboard.insertText(' today');
  await expect(editor).toContainText('Reading 72 west today');
});

test('saves an authored blank paragraph at the end of a manuscript', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'spacing.epub', makeEPUB({ extraMarkup: '<p>Last sentence.</p>' }));
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.getByText('Last sentence.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file', exact: true }).click();
  const saved = info.outputPath('spacing.fbook');
  await (await pending).saveAs(saved);
  const project: Book = JSON.parse(await readFile(saved, 'utf8'));
  const blocks = project.sections[0].body.content!;
  expect(blocks.at(-2)?.content?.[0].text).toBe('Last sentence.');
  expect(blocks.at(-1)?.type).toBe('paragraph');
  expect(blocks.at(-1)?.content?.map(node => node.text).join('') ?? '').toBe('');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('button', { name: 'Last edit', exact: true }).click({ timeout: 5000 });
  await expect(editor).toBeFocused();
  await page.keyboard.insertText('Next morning.');
  await expect(editor.locator('p').last()).toHaveText('Next morning.');
  await expect(editor.getByText('Last sentence.', { exact: true })).toBeVisible();
});

test('opens an external EPUB footnote as an editable note and republishes its links', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await expect(page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ })).toBeVisible();
  const file = page.getByLabel('Open book project file');
  const sentence = 'The sensor was calibrated on Monday.';
  const source = makeEPUB({ extraMarkup: '<p>' + sentence + '</p>' + nativeNotes.replace('</a> The sensor', '</a>The sensor') });
  await file.setInputFiles({ name: 'external-notes.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(source) });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const references = editor.locator('[data-fountain-footnote-reference]');
  const note = editor.locator('[data-fountain-footnote-definition]');
  await expect(references).toHaveCount(2);
  await expect(note).toHaveText('The sensor was calibrated on Monday.');
  await references.first().locator('a').click();
  await expect(page.getByRole('button', { name: 'Back to reference', exact: true })).toBeInViewport();
  await page.keyboard.press('End');
  await page.keyboard.type(' Recorded by the survey team.');
  await expect(note).toHaveText('The sensor was calibrated on Monday. Recorded by the survey team.');
  await expect(editor).toContainText('Manual annotation.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const originalLayout = info.outputPath('annotated-original.epub');
  await (await download).saveAs(originalLayout);
  const originalChapter = strFromU8(unzipSync(source)[firstChapter]);
  expect(strFromU8(unzipSync(await readFile(originalLayout))[firstChapter])).toBe(originalChapter
    .replace('Monday.</p></aside>', 'Monday. Recorded by the survey team.</p></aside>'));
  await file.setInputFiles(originalLayout);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(2);
  await expect(editor.getByText(sentence, { exact: true })).toBeVisible();
  await expect(note).toHaveText(sentence + ' Recorded by the survey team.');
  await references.last().locator('a').click();
  await expect(page.getByRole('button', { name: 'Back to reference', exact: true })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('note.png') });
  await expect.poll(() => note.evaluate(element => {
    const paragraph = element.querySelector('p')!.getBoundingClientRect();
    const controls = document.querySelector('.book-footnote-actions')!.getBoundingClientRect();
    return paragraph.top >= 0 && paragraph.bottom <= controls.top;
  })).toBe(true);
  await page.getByLabel('Author', { exact: true }).fill('Survey team');

  const ready = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const exportPath = info.outputPath('external-notes-edited.epub');
  await (await ready).saveAs(exportPath);
  const files = unzipSync(await readFile(exportPath));
  const chapter = Object.keys(files).filter(path => path.endsWith('.xhtml')).map(path => strFromU8(files[path]))
    .find(source => source.includes('Recorded by the survey team.'));
  expect(chapter).toContain('epub:type="footnote"');
  expect(chapter).toContain('Manual annotation.');
  expect((chapter?.match(/role="doc-backlink"/gu) ?? [])).toHaveLength(2);
  await file.setInputFiles(exportPath);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Creek discharge field report', exact: true })).toHaveCount(3);
  await expect(note).toHaveText('The sensor was calibrated on Monday. Recorded by the survey team.');
});

test('follows a cross-chapter EPUB footnote in Book Studio and returns to the original marker', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await expect(page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ })).toBeVisible();
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'cross-chapter.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(makeEPUB(crossChapterNotes)),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const references = editor.locator('[data-fountain-footnote-reference]');
  await expect(references).toHaveText(['1', '1']);
  await references.last().locator('a').click();
  const note = editor.locator('[data-fountain-footnote-definition]');
  await expect(note).toHaveAttribute('aria-label', 'Footnote 1');
  await expect(editor).toBeFocused();
  await expect(page.getByRole('button', { name: 'Back to reference', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove footnote', exact: true })).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Checked in Book Studio.');
  await expect(note).toContainText('Checked in Book Studio.');
  await page.screenshot({ path: info.outputPath('cross-chapter-note-edit.png') });
  await page.getByRole('button', { name: 'Back to reference', exact: true }).click();
  await expect(references).toHaveText(['1', '1']);
  await expect(editor).toBeFocused();
  await page.keyboard.insertText(' Second reading confirmed.');
  await expect(references.last().locator('..')).toContainText('Second reading confirmed.');
  await expect(references.first().locator('..')).not.toContainText('Second reading confirmed.');

  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓', exact: true }).click();
  const path = info.outputPath('book-studio-cross-chapter-note.epub');
  await (await download).saveAs(path);
  const files = unzipSync(await readFile(path));
  const chapter = Object.keys(files).filter(name => name.endsWith('.xhtml')).map(name => strFromU8(files[name]))
    .find(source => source.includes('Checked in Book Studio.'));
  expect(chapter).toContain('epub:type="footnote"');
  expect((chapter?.match(/role="doc-backlink"/gu) ?? [])).toHaveLength(2);
});

test('follows packaged notes and their return links in the original EPUB preview', async ({ page }, info) => {
  const source = makeEPUB({
    ...crossChapterNotes,
    extraMarkup: crossChapterNotes.extraMarkup
      + '<p><a href="method.xhtml">Start of the methods file</a></p>'
      + '<p><a href="absent.xhtml" data-fountain-epub-link="0">Unavailable chapter</a></p>'
      + '<p><a id="local-link" href="observations.xhtml#first-note-marker" onclick="document.body.id=\'event-ran\'">First marker on this page</a></p>'
      + '<script>document.body.id = "script-ran"</script>',
  });
  await page.goto('book-studio.html');
  await expect(page.getByRole('button', { name: /Drop or open manuscripts or PDFs/ })).toBeVisible();
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'reading-notes.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(source),
  });
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
  const readingFile = page.getByRole('combobox', { name: 'Reading file', exact: true });
  const hashOf = (selector: string) => frame.locator(selector).evaluate(node =>
    decodeURIComponent(node.ownerDocument.location.hash));
  const checkReference = async (marker: string) => {
    await expect(readingFile).toHaveValue('0');
    await expect(frame.locator(marker)).toBeInViewport();
    await expect.poll(() => hashOf(marker)).toBe(marker);
  };
  const checkNote = async () => {
    await expect(readingFile).toHaveValue('1');
    await expect(frame.getByText('The reference gauge was checked before recording.', { exact: true })).toBeInViewport();
    await expect.poll(() => hashOf('#cross-note')).toBe('#cross-note');
  };
  await expect(frame.getByText('USGS reference', { exact: true })).not.toHaveAttribute('href');
  await expect(frame.getByText('Unavailable chapter', { exact: true })).not.toHaveAttribute('data-fountain-epub-link');
  await expect(frame.getByText('Unavailable chapter', { exact: true })).not.toHaveAttribute('href');
  await frame.getByRole('link', { name: 'First marker on this page', exact: true }).click();
  await checkReference('#first-note-marker');
  await expect(frame.locator('body')).not.toHaveAttribute('id');
  await frame.getByRole('link', { name: '9', exact: true }).click();
  await checkNote();
  await page.screenshot({ path: info.outputPath('original-preview-note.png') });
  await frame.getByRole('link', { name: 'Return to the first reading' }).click();
  await checkReference('#first-note-marker');

  await page.getByRole('combobox', { name: 'Edition', exact: true }).selectOption('imported');
  await frame.getByRole('link', { name: '[9]', exact: true }).press('Enter');
  await checkNote();
  await frame.getByRole('link', { name: 'Return to the second reading' }).press('Enter');
  await checkReference('#second-note-marker');
  await frame.getByRole('link', { name: 'Start of the methods file' }).click();
  await expect(frame.getByRole('heading', { name: 'Sampling method' })).toBeInViewport();
  await expect.poll(() => hashOf('#procedure')).toBe('');
});

test('writes and revisits a footnote without replacing selected manuscript text', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Field notes');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.click();
  await page.keyboard.type('A measured result.');
  await page.keyboard.press('Shift+Home');
  const insert = page.getByRole('button', { name: 'Insert footnote', exact: true });
  await insert.click();
  const reference = editor.locator('[data-fountain-footnote-reference]');
  const definition = editor.locator('[data-fountain-footnote-definition]');
  await expect(reference).toHaveText('1');
  await expect(editor.locator(':scope > p').first()).toHaveText('A measured result.1');
  const back = page.getByRole('button', { name: 'Back to reference', exact: true });
  await expect(back).toBeVisible();
  await expect(editor).toBeFocused();
  await page.keyboard.type('Verified at the east station.');
  await expect(definition).toHaveText('Verified at the east station.');
  await page.screenshot({ path: info.outputPath('editing-footnote.png') });
  await back.click();
  await page.keyboard.type(' Confirmed.');
  await expect(editor.locator(':scope > p').first()).toHaveText('A measured result.1 Confirmed.');
  await reference.locator('a').click();
  await expect(back).toBeVisible();
  await back.click();
  const edit = page.getByRole('button', { name: 'Edit footnote', exact: true });
  await edit.focus();
  await expect(edit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(back).toBeVisible();
  await page.getByRole('button', { name: 'Remove footnote', exact: true }).click();
  await expect(reference).toHaveCount(0);
  await expect(definition).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(reference).toHaveText('1');
  await expect(definition).toHaveText('Verified at the east station.');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(reference).toHaveText('1');
  await expect(definition).toHaveText('Verified at the east station.');
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(sheets.filter({ hasText: 'A measured result.' }).locator('.fountain-page-preview__footnotes'))
    .toHaveText('Verified at the east station.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const confirmation = page.getByRole('button', { name: 'Download with these changes', exact: true });
  await confirmation.click();
  const path = info.outputPath('field-notes.docx');
  await (await download).saveAs(path);
  const { document } = importDOCX(await readFile(path), bookStudioSchema);
  expect(document.content.filter(node => node.type.name === 'footnote_definition').map(node => node.textContent))
    .toEqual(['Verified at the east station.']);

  const epubDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export EPUB/ }).click();
  const epubPath = info.outputPath('field-notes.epub');
  await (await epubDownload).saveAs(epubPath);
  const files = unzipSync(await readFile(epubPath));
  const chapter = Object.keys(files).find(key => key.endsWith('.xhtml') && strFromU8(files[key]).includes('Verified at the east station.'));
  expect(chapter).toBeDefined();
  const reader = await page.context().newPage();
  try {
    const base = 'https://epub-reader.invalid/';
    await reader.route(base + '**', route => {
      const file = new URL(route.request().url()).pathname.slice(1);
      const body = files[file];
      return body ? route.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : 'application/xhtml+xml', body: Buffer.from(body) })
        : route.fulfill({ status: 404 });
    });
    await reader.goto(base + chapter);
    const jump = reader.locator('a[role="doc-noteref"]');
    const note = reader.locator('aside[role="doc-footnote"]');
    const markerId = await jump.getAttribute('id');
    const noteId = await note.getAttribute('id');
    expect(markerId).toBeTruthy();
    expect(noteId).toBeTruthy();
    await jump.click();
    await expect(reader).toHaveURL(base + chapter + '#' + noteId);
    await note.getByRole('link', { name: 'Back to reference 1' }).click();
    await expect(reader).toHaveURL(base + chapter + '#' + markerId);
  } finally {
    await reader.close();
  }
  await page.getByLabel('Open book project file').setInputFiles(epubPath);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Field notes', exact: true })).toHaveCount(2);
  await expect(definition).toHaveText('Verified at the east station.');
});

test('returns from a footnote in a long chapter on a narrow screen', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto('book-studio.html');
  const longChapter: Book = {
    format: 'fountain-book', version: 1, id: 'long-field-notes', title: 'Long field notes', author: 'Survey team',
    description: '', language: 'en', sections: [{
      id: 'survey', kind: 'chapter', title: 'Survey', body: { type: 'doc', content: Array.from({ length: 45 }, (_, index) => ({
        type: 'paragraph', content: [{ type: 'text', text: 'Reading from station ' + (index + 1) + '.' }],
      })) },
    }],
  };
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'long-field-notes.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(longChapter)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(longChapter.title);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const first = editor.getByText('Reading from station 1.', { exact: true });
  await first.click();
  await page.keyboard.press('End');
  await page.getByRole('button', { name: 'Insert footnote', exact: true }).click();
  await page.keyboard.type('Verified using a second sensor.');
  const note = editor.getByText('Verified using a second sensor.', { exact: true });
  const back = page.getByRole('button', { name: 'Back to reference', exact: true });
  await expect(first).not.toBeInViewport();
  await expect(note).toBeInViewport();
  await expect(back).toBeInViewport();
  await expect.poll(async () => {
    const noteBounds = await note.boundingBox();
    const backBounds = await back.boundingBox();
    return !!(noteBounds && backBounds && noteBounds.y + noteBounds.height <= backBounds.y);
  }).toBe(true);
  await page.screenshot({ path: info.outputPath('footnote-in-long-chapter.png') });
  await back.click();
  await expect(first).toBeInViewport();
  await expect(back).toHaveCount(0);
  await expect(editor).toBeFocused();
});

test('recovers chapters with reused Word note numbers and follows their exported EPUB destinations', async ({ page }, info) => {
  const titles = ['Harbour', 'Estuary'];
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'legacy-notes', title: 'Shore readings', author: 'Survey team',
    language: 'en', description: '',
    sections: titles.map(title => ({ id: title, kind: 'chapter', title, body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: title + ' observations' }, { type: 'footnote_reference', attrs: { id: '1' } }] },
      { type: 'footnote_definition', attrs: { id: '1' }, content: [
        { type: 'paragraph', content: [{ type: 'text', text: title + ' datum.' }] },
      ] },
    ] } })),
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'shore.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await button('Library').click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await show();
  await library.getByLabel('Version name').fill('Both stations');
  await button('Save version').click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await button('Estuary').click();
  await expect(page.locator('.sheet [data-fountain-footnote-reference] a')).toHaveText('2');
  page.once('dialog', dialog => dialog.accept());
  await button('Delete section').click();
  await expect(button('Estuary')).toHaveCount(0);
  await show();
  await button('Compare').click();
  await page.getByRole('checkbox', { name: /Restore saved section Estuary/ }).check();
  await button('Open recovered copy (1)').click();
  await button('Estuary').click();
  await expect(page.locator('.sheet [data-fountain-footnote-reference] a')).toHaveText('2');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export EPUB/ }).click();
  const path = info.outputPath('recovered.epub');
  await (await pending).saveAs(path);
  const files = unzipSync(await readFile(path));
  const reader = await page.context().newPage();
  try {
    const base = 'https://epub-reader.invalid/';
    await reader.route(base + '**', route => {
      const file = new URL(route.request().url()).pathname.slice(1);
      return files[file] ? route.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : 'application/xhtml+xml',
        body: Buffer.from(files[file]) }) : route.fulfill({ status: 404 });
    });
    for (const [index, title] of titles.entries()) {
      await reader.goto(base + 'EPUB/nav.xhtml');
      await reader.getByRole('link', { name: title, exact: true }).click();
      const marker = reader.locator('a[role="doc-noteref"]');
      await expect(marker).toHaveText(String(index + 1));
      const ref = await marker.getAttribute('id');
      await marker.click();
      const note = reader.locator('aside[role="doc-footnote"]:target');
      await expect(note).toContainText(title + ' datum.');
      await reader.screenshot({ path: info.outputPath(title + '.png') });
      await note.getByRole('link', { name: /Back to reference/ }).click();
      await expect(reader.locator(':target')).toHaveAttribute('id', ref!);
    }
  } finally { await reader.close(); }
});

test('keeps Word footnotes with their chapters and separates IDs from different files', async ({ page, context, browserName }, info) => {
  const word = (name: string, chapters: [string, string, string][]) => {
    const blocks = chapters.flatMap(([heading, , id]) => [
      bookStudioSchema.node('heading', { level: 1 }, [bookStudioSchema.text(heading)]),
      bookStudioSchema.node('paragraph', {}, [bookStudioSchema.text('Survey reading'), bookStudioSchema.node('footnote_reference', { id })]),
    ]);
    for (const [, text, id] of chapters) {
      blocks.push(bookStudioSchema.node('footnote_definition', { id }, [
        bookStudioSchema.node('paragraph', {}, [bookStudioSchema.text(text)]),
      ]));
    }
    return { name, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from(exportDOCX(bookStudioSchema.node('doc', {}, blocks)).bytes) };
  };
  const fixture = [
    ['Harbour', 'The harbour datum is chart zero.', '1'], ['Offshore', 'Offshore readings use a calibrated sensor.', '2'],
    ['Estuary', 'Estuary readings were taken at high tide.', '1'],
  ] as const;
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles(word('Tidal survey.docx', [[...fixture[0]], [...fixture[1]]]));
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('Tidal survey');
  await page.getByLabel('Author', { exact: true }).fill('Survey team');
  const note = page.getByRole('textbox', { name: 'Manuscript text', exact: true }).locator('[data-fountain-footnote-definition]');
  await expect(note).toHaveText(fixture[0][1]);
  await page.getByRole('button', { name: 'Offshore', exact: true }).click();
  await expect(note).toHaveText(fixture[1][1]);

  await page.getByLabel('Word chapter file').setInputFiles(word('Estuary.docx', [[...fixture[2]]]));
  await page.getByRole('button', { name: 'Add to manuscript', exact: true }).click();
  await expect(note).toHaveText(fixture[2][1]);

  const marker = page.getByRole('textbox', { name: 'Manuscript text', exact: true })
    .locator('[data-fountain-footnote-reference] a');
  await expect(marker).toHaveText('3');
  await page.getByRole('button', { name: 'Harbour', exact: true }).click();
  await expect(marker).toHaveText('1');
  await expect(note).toHaveText(fixture[0][1]);
  await page.getByRole('button', { name: 'Estuary', exact: true }).click();
  await expect(marker).toHaveText('3');
  await expect(note).toHaveText(fixture[2][1]);

  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Print / Save PDF', exact: true })).toBeEnabled();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  await expect(sheets).toHaveCount(5);
  for (const [index, [, text]] of fixture.entries()) {
    const sheet = sheets.nth(2 + index);
    await expect(sheet.locator('.fountain-page-preview__footnotes')).toHaveText(text);
    const source = sheet.locator('[data-fountain-footnote-reference] a');
    const destination = sheet.locator('[data-fountain-footnote-definition]');
    await expect(source).toHaveText(String(index + 1));
    await expect(source).toHaveAttribute('href', '#' + await destination.getAttribute('id'));
  }
  await expect(sheets.last().locator('h1').filter({ hasText: /^Estuary$/u })).toHaveCount(1);

  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const path = info.outputPath('tidal-survey.docx');
  await (await exported).saveAs(path);
  const { document } = importDOCX(await readFile(path), bookStudioSchema);
  const notes = document.content.filter(node => node.type.name === 'footnote_definition');
  expect(notes.map(node => node.textContent)).toEqual(fixture.map(([, text]) => text));
  expect(new Set(notes.map(node => node.attrs.id)).size).toBe(3);

  if (browserName !== 'chromium') return;
  const print = await context.newPage();
  try {
    await print.setContent(await frame.locator('html').evaluate(root => {
      const copy = root.cloneNode(true) as HTMLElement;
      copy.querySelector('base')?.remove();
      return '<!doctype html>' + copy.outerHTML;
    }));
    const bytes = await print.pdf({ preferCSSPageSize: true, path: info.outputPath('tidal-survey.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(5);
      for (const [index, [, text]] of fixture.entries()) {
        const printed = await pdf.getPage(index + 3);
        const contents = (await printed.getTextContent()).items.map(item => 'str' in item ? item.str : '').join(' ');
        expect(contents).toContain(text);
        for (const [, other] of fixture.filter((_, position) => position !== index)) expect(contents).not.toContain(other);
      }
    } finally {
      await task.destroy();
    }
  } finally {
    await print.close();
  }
});

test('queues a project opened during Library startup and keeps the restored manuscript', async ({ page }) => {
  await page.goto('book-studio.html');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  // React Strict Mode replays effects in development. Only one startup
  // manuscript and one initial revision should have reached the library.
  const revisions = await page.evaluate(() => new Promise<number[]>((resolve, reject) => {
    const open = indexedDB.open('fountain-book-studio', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction('books').objectStore('books').getAll();
      read.onerror = () => reject(read.error);
      read.onsuccess = () => resolve(read.result.map(draft => draft.revision));
      db.close();
    };
  }));
  expect(revisions).toEqual([1]);
  const title = page.getByLabel('Book title', { exact: true });
  await title.fill('Saved manuscript');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args);
      if (args[0] === 'fountain-book-studio') {
        IDBFactory.prototype.open = open;
        request.addEventListener('success', event => {
          event.stopImmediatePropagation();
          Object.assign(window, { finishStartup: () => request.onsuccess?.call(request, event) });
        }, { once: true });
      }
      return request;
    };
  });
  await page.reload();
  await page.waitForFunction(() => 'finishStartup' in window);
  await expect(page.getByText('Opening your manuscript…')).toBeVisible();
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Incoming.txt', mimeType: 'text/plain', buffer: Buffer.from('Keep this early import.'),
  });
  await page.evaluate(() => (window as Window & { finishStartup?: () => void }).finishStartup!());
  const text = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(text).toHaveText('Keep this early import.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Saved manuscript' }).click();
  await expect(title).toHaveValue('Saved manuscript');
});

test('exports the selected A5 paper and chapter boundaries in Word', async ({ page }, info) => {
  const paragraph = (text: string, type = 'paragraph'): NonNullable<Book['sections'][number]['body']['content']>[number] => ({
    type, ...(type === 'heading' && { attrs: { level: 1 } }), content: [{ type: 'text', text }],
  });
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'word-page-layout', title: 'Harbour field guide', author: 'Survey team',
    language: 'en', description: '',
    sections: [
      { id: 'field-notes', kind: 'chapter', title: 'Field notes', omitTitle: true, body: { type: 'doc', content: [
        { type: 'page_break' }, paragraph('Field notes', 'heading'), paragraph('Take one reading at each tide marker.'),
      ] } },
      { id: 'observations', kind: 'chapter', title: 'Observation table', omitTitle: true, body: { type: 'doc', content: [
        { type: 'table', content: [{ type: 'table_row', content: [
          { type: 'table_header', content: [paragraph('Station')] }, { type: 'table_header', content: [paragraph('Reading')] },
        ] }, { type: 'table_row', content: [
          { type: 'table_cell', content: [paragraph('East harbour')] }, { type: 'table_cell', content: [paragraph('2.4 metres')] },
        ] }] }, paragraph('End of the observations.'),
      ] } },
    ],
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'harbour.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  await page.getByLabel('Paper size').selectOption('a5');
  await expect(page.getByRole('status').filter({ hasText: '4 pages · A5' })).toBeVisible();
  const sheets = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(sheets.nth(2)).toContainText('Take one reading at each tide marker.');
  await expect(sheets.nth(3)).toContainText('End of the observations.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Word document', exact: true }).click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await expect(review).toContainText('100% page-text-width DOCX preference');
  await expect(review).toContainText('Harbour field guide.docx');
  await review.getByRole('button', { name: 'View section 2 · Observation table' }).first().click();
  await expect(page.getByRole('article', { name: 'Observation table' })).toBeFocused();
  await expect(page.locator('.sheet table')).toContainText('East harbour');
  await review.getByRole('button', { name: 'Download with these changes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export Word document', exact: true })).toBeFocused();
  const path = info.outputPath('harbour-field-guide-a5.docx');
  await (await download).saveAs(path);
  const { document } = importDOCX(await readFile(path), bookStudioSchema);
  expect(document.attrs.pageSettings).toMatchObject({ width: 419.55, height: 595.3, marginTop: 62.35, marginRight: 62.35, marginBottom: 62.35, marginLeft: 62.35 });
  const chapter = document.content.findIndex(node => node.type.name === 'heading' && node.textContent === 'Field notes');
  const table = document.content.findIndex(node => node.type.name === 'table');
  expect(document.child(chapter - 1).type.name).toBe('page_break');
  expect(document.child(chapter - 2).textContent).toBe('Observation table');
  expect(document.child(table - 1).type.name).toBe('page_break');
  expect(document.child(table - 2).textContent).toBe('Take one reading at each tide marker.');
  const contentsLink = document.content.find(node => node.type.name === 'paragraph' && node.textContent === 'Observation table');
  const target = contentsLink?.child(0).marks.find(mark => mark.type.name === 'link')?.attrs.href;
  expect(target).toMatch(/^#/u);
  const cell = document.child(table).child(0).child(0).child(0);
  expect(cell.child(0).attrs.id).toBe(String(target).slice(1));
});

test('navigate a long manuscript without scrolling past its editor', async ({ page }, info) => {
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'coastal-survey', title: 'Coastal survey',
    author: 'Field editor', language: 'en', description: '',
    sections: Array.from({ length: 60 }, (_, i) => ({
      id: 'survey-' + i, kind: 'chapter', title: 'Survey station ' + (i + 1),
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Station notes.' }] }] },
    })),
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'survey.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const title = page.getByLabel('Section title');
  await expect(title).toHaveValue('Survey station 1');
  await expect(title).toBeInViewport();
  const outline = page.getByRole('button', { name: 'Manuscript outline' });
  await outline.click();
  await page.getByRole('button', { name: 'Survey station 60', exact: true }).click();
  await expect(outline).toHaveAttribute('aria-expanded', 'false');
  await expect(outline).toBeFocused();
  await expect(title).toHaveValue('Survey station 60');
  await expect(title).toBeInViewport();
  await page.screenshot({ path: info.outputPath('mobile-manuscript.png') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Survey station 59', exact: true }).click();
  await expect(title).toHaveValue('Survey station 59');
  await expect(title).toBeInViewport();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Survey station 59', exact: true })).toBeInViewport();
  await expect(title).toBeInViewport();

  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const station = (n: number) => page.getByRole('button', { name: 'Survey station ' + n, exact: true });
  await title.focus();
  await title.evaluate(input => (input as HTMLInputElement).setSelectionRange(15, 17, 'backward'));
  await page.keyboard.press('Alt+Shift+o');
  await expect(station(59)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(station(60)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Survey station 59');
  expect(await title.evaluate(input => {
    const field = input as HTMLInputElement;
    return [field.selectionStart, field.selectionEnd, field.selectionDirection];
  })).toEqual([15, 17, 'backward']);
  await page.keyboard.press('Alt+Shift+o');
  await page.keyboard.press('ArrowDown');
  await expect(station(60)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(station(59)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(station(1)).toBeFocused();
  await expect(station(1)).toBeInViewport();
  await expect(title).toHaveValue('Survey station 59');
  await page.keyboard.press('Enter');
  await expect(writer).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.type('First ');
  await expect(writer).toHaveText('First Station notes.');
  await page.keyboard.press('Alt+Shift+o');
  await expect(station(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(station(60)).toBeFocused();
  await expect(station(60)).toBeInViewport();
  await page.keyboard.press('Space');
  await expect(writer).toBeFocused();
  await expect(writer).toHaveText('Station notes.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Alt+Shift+o');
  await expect(outline).toHaveAttribute('aria-expanded', 'true');
  await expect(station(60)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(station(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(outline).toHaveAttribute('aria-expanded', 'false');
  await expect(writer).toBeFocused();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('.');
  await page.keyboard.type('! More');
  await expect(writer).toHaveText('Station notes! More');
  await page.keyboard.press('Alt+Shift+o');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(outline).toHaveAttribute('aria-expanded', 'false');
  await expect(writer).toBeFocused();
  await page.keyboard.type('field ');
  await expect(writer).toHaveText('First field Station notes.');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).press('Enter');
  await expect(title).toBeFocused();
  await page.keyboard.type('Afterword');
  await expect(title).toHaveValue('Afterword');
  await expect(writer).toHaveText('');
});

test('split Word chapters at Heading 1 and publish the original heading once', async ({ page }, info) => {
  const report = 'tests/fixtures/native-docx/cooling-report.docx';
  const original = importDOCX(await readFile(report), bookStudioSchema).document.toJSON();
  await page.goto('book-studio.html');
  await page.getByLabel('Author', { exact: true }).fill('Field editor');
  await page.getByLabel('Word chapter file').setInputFiles(report);
  await page.getByLabel('Split at Heading 1').check();
  await expect(page.getByLabel('Replace empty Chapter 1')).toBeChecked();
  const names = [
    'cooling-report',
    'Experimental setup',
    'Model and measurements',
    'Recorded temperatures',
    'Interpretation',
  ];
  await expect(page.getByRole('list', { name: 'Chapters to import' }).getByRole('listitem')).toHaveText(
    names
  );
  await page.getByRole('button', { name: 'Add to manuscript' }).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const projectPath = info.outputPath('split.fbook');
  await (await saved).saveAs(projectPath);
  const book: Book = JSON.parse(await readFile(projectPath, 'utf8'));
  const imported = book.sections;
  expect(imported.map((s) => s.title)).toEqual(names);
  expect(imported.flatMap((s) => s.body.content)).toEqual(original.content);
  await page.getByRole('button', { name: 'Experimental setup', exact: true }).click();
  const heading = page.locator('.sheet').getByRole('heading', { name: 'Experimental setup' });
  await heading.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' revisited');
  await expect(page.getByRole('button', { name: 'Experimental setup revisited', exact: true })).toBeVisible();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Book preview' }).click();
  const preview = page.frameLocator('iframe');
  await expect(
    preview.getByRole('heading', { name: 'Experimental setup revisited', exact: true })
  ).toHaveCount(1);
  await preview.getByRole('link', { name: 'Experimental setup revisited' }).click();
  await expect(preview.getByRole('heading', { name: 'Experimental setup revisited' })).toBeInViewport();
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const epubPath = info.outputPath('split.epub');
  await (await exported).saveAs(epubPath);
  const entries = unzipSync(await readFile(epubPath));
  const chapters = Object.entries(entries).filter(
    ([path]) => path.endsWith('.xhtml') && !path.endsWith('nav.xhtml')
  );
  expect(chapters).toHaveLength(6);
  const html = chapters
    .map(([, bytes]) => strFromU8(bytes))
    .find((source) => source.includes('starting the timer'));
  expect(html).toBeDefined();
  const h1 = await page.evaluate(
    (source) =>
      Array.from(
        new DOMParser().parseFromString(source, 'application/xhtml+xml').querySelectorAll('h1'),
        (h) => h.textContent
      ),
    html!
  );
  expect(h1).toEqual(['Experimental setup revisited']);
  const wordDownload = page.waitForEvent('download');
  const wordButton = page.getByRole('button', { name: 'Export Word document' });
  await wordButton.click();
  await expect(wordButton).toBeEnabled();
  const confirm = page.getByRole('button', { name: 'Download with these changes' });
  if (await confirm.isVisible()) await confirm.click();
  const wordPath = info.outputPath('split.docx');
  await (await wordDownload).saveAs(wordPath);
  const reopened = importDOCX(await readFile(wordPath), bookStudioSchema).document;
  const editedHeadings = reopened.content.filter(
    (node) => node.type.name === 'heading' && node.textContent === 'Experimental setup revisited'
  );
  expect(editedHeadings).toHaveLength(1);
  expect(editedHeadings[0].attrs.layout).toMatchObject({ pageBreakBefore: true });
  await page.getByRole('button', { name: 'Interpretation', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete section' }).click();
  await expect(page.getByRole('button', { name: 'Interpretation', exact: true })).toHaveCount(0);
  await expect(page.locator('.sheet')).toContainText('Cooling experiment report');
});

test('review and edit a Word chapter with embedded images in an existing book', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const body = page.locator('.sheet [contenteditable="true"]').first();
  await body.click();
  await page.keyboard.type('Opening chapter written in Studio.');
  const file = page.getByLabel('Word chapter file');
  await file.setInputFiles({
    name: 'damaged.docx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('Unusable file'),
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(body).toContainText('Opening chapter written in Studio.');
  const report = 'tests/fixtures/native-docx/cooling-report.docx';
  await file.setInputFiles(report);
  const review = page.getByRole('dialog', { name: 'Review Word import' });
  await expect(review.getByLabel('Replace empty Chapter 1')).toHaveCount(0);
  await review.getByText(/Review conversion notes/).click();
  await expect(review).toContainText(/footnote separator/i);
  await expect(review).toContainText('Reflowable EPUBs omit them');
  await review.getByRole('button', { name: 'Cancel import' }).click();
  await expect(page.getByRole('button', { name: 'cooling-report', exact: true })).toHaveCount(0);
  await file.setInputFiles(report);
  await review.getByRole('button', { name: 'Add to manuscript' }).click();
  await expect(page.getByLabel('Section title')).toHaveValue('cooling-report');
  await expect(body.getByRole('heading', { name: 'Experimental setup' })).toBeVisible();
  await expect(body.locator('table')).toHaveCount(1);
  const illustrations = body.locator('img[src^="data:image/"]');
  const wordFiles = unzipSync(await readFile(report));
  const originalImages = ['image1.png', 'image2.jpg', 'image3.png'].map(name =>
    Buffer.from(wordFiles['word/media/' + name]).toString('base64'));
  // The editable manuscript includes the running header alongside both body figures.
  const checkImages = async () => {
    await expect(illustrations).toHaveCount(originalImages.length);
    const sources = await illustrations.evaluateAll(images => images.map(img => img.getAttribute('src')!.split(',')[1]));
    expect(originalImages.map(image => sources.includes(image))).toEqual([true, true, true]);
  };
  await checkImages();
  for (const image of await illustrations.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await body.getByRole('heading', { name: 'Experimental setup' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' revisited');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(body).toContainText('Experimental setup revisited');
  await checkImages();
  await illustrations.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('imported-report.png') });
  await page.getByRole('button', { name: 'Chapter 1', exact: true }).click();
  await expect(body).toContainText('Opening chapter written in Studio.');
  await page.getByLabel('Author', { exact: true }).fill('Studio field editor');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB ↓' }).click();
  const epubPath = info.outputPath('imported-report.epub');
  await (await download).saveAs(epubPath);
  const entries = unzipSync(await readFile(epubPath));
  const rasterFiles = Object.keys(entries).filter((path) => /\.(png|jpe?g)$/i.test(path));
  expect(rasterFiles.length).toBe(2);
  const note = 'These values are generated from the stated model for conversion testing';
  expect(strFromU8(wordFiles['word/footnotes.xml']!)).toContain(note);
  const chapters = Object.entries(entries).filter(([path]) => path.endsWith('.xhtml')).map(([, bytes]) => strFromU8(bytes));
  const withNote = chapters.filter(text => text.includes(note));
  expect(withNote).toHaveLength(1);
  expect(withNote[0]).toContain('epub:type="footnote"');
  expect(withNote[0]).toContain('epub:type="noteref"');
  const exportedImages = rasterFiles.map(path => Buffer.from(entries[path]).toString('base64'));
  expect(originalImages.map(image => exportedImages.includes(image))).toEqual([false, true, true]);
  expect(chapters.join('')).not.toMatch(/fountain-page-(header|footer)/);
  expect(
    Object.entries(entries).some(
      ([path, bytes]) => path.endsWith('.xhtml') && strFromU8(bytes).includes('Experimental setup revisited')
    )
  ).toBe(true);
});

test('redirects imported contents to a bookmarked heading inside the same chapter', async ({ page }, info) => {
  const toc = '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="Text/observations.xhtml">Notes</a></li>' +
    '<li><a href="Text/method.xhtml">Method</a><ol><li><a href="Text/method.xhtml">Appendix</a></li></ol></li></ol></nav>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>',
    extraMarkup: '<p><a href="method.xhtml#details">See appendix</a></p>',
    extraMethodMarkup: '<h2 id="details">Gauge calibration</h2><p>Use the low setting.</p>' }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Edit contents labels').click();
  await button('Change destination for entry 2.1').click();
  const select = page.getByLabel('New destination for link 2.1');
  const option = select.locator('optgroup[label="Bookmarked headings"] option').filter({ hasText: 'Gauge calibration' });
  const target = await option.getAttribute('value', { timeout: 3000 });
  await select.selectOption(target!);
  await button('Save labels').click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Edit contents labels').click();
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  await expect(dialog.getByLabel(/Link 2\.1.*Method \/ Gauge calibration/)).toHaveValue('Appendix');
  await dialog.screenshot({ path: info.outputPath('saved-heading.png') });
  await button('Cancel').click();
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const link = preview.getByRole('link', { name: 'Appendix', exact: true });
  await link.click();
  await expect(preview.getByRole('heading', { name: 'Gauge calibration' })).toBeInViewport();
  const pending = page.waitForEvent('download');
  await button('Export EPUB \u2193').click();
  const file = info.outputPath('heading.epub');
  await (await pending).saveAs(file);
  const files = unzipSync(await readFile(file));
  const hrefs = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'application/xml')
    .querySelectorAll('nav#toc a'), node => node.getAttribute('href')!), strFromU8(files['EPUB/nav.xhtml']));
  const [chapter, id] = hrefs[2].split('#');
  expect(chapter).toBe(hrefs[1].split('#')[0]);
  expect(hrefs[1]).not.toBe(hrefs[2]);
  expect(id).toBe(target);
  expect(await page.evaluate(({ xml, id }) => new DOMParser().parseFromString(xml, 'application/xml')
    .getElementById(id)?.closest('h2')?.textContent, { xml: strFromU8(files['EPUB/' + chapter]), id })).toBe('Gauge calibration');
});

test('redirects a working imported contents link without changing its label or sibling', async ({ page }, info) => {
  const toc = '<nav epub:type="toc"><h1>Contents</h1><ol><li><span>Field work</span><ol>' +
    '<li><a href="Text/observations.xhtml">Notes</a></li>' +
    '<li><a href="Text/observations.xhtml">Procedure</a></li></ol></li></ol></nav>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>' }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Edit contents labels').click();
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  const destination = dialog.getByLabel('New destination for link 1.2');
  await button('Change destination for entry 1.2').click();
  await destination.selectOption({ label: '2. Method' });
  await button('Cancel destination change for entry 1.2').click();
  await button('Change destination for entry 1.2').click();
  await expect(destination).toHaveValue('');
  await expect(destination).toBeFocused();
  await expect.poll(() => destination.evaluate(select => select.getBoundingClientRect().bottom <
    select.closest('form')!.querySelector('.paragraph-spacing-actions')!.getBoundingClientRect().top)).toBe(true);
  const [target] = await destination.selectOption({ label: '2. Method' });
  await dialog.screenshot({ path: info.outputPath('redirect.png') });
  await button('Save labels').click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await preview.getByRole('link', { name: 'Procedure', exact: true }).click();
  await expect(preview.getByRole('heading', { name: 'Sampling method' })).toBeInViewport();
  const pending = page.waitForEvent('download');
  await button('Export EPUB \u2193').click();
  const file = info.outputPath('redirected.epub');
  await (await pending).saveAs(file);
  const files = unzipSync(await readFile(file));
  const links = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'application/xml')
    .querySelectorAll('nav#toc ol ol a'), node => [node.textContent, node.getAttribute('href')]), strFromU8(files['EPUB/nav.xhtml']));
  expect(links.map(item => item[0])).toEqual(['Notes', 'Procedure']);
  const [chapter, anchor] = links[1][1]!.split('#');
  expect(anchor).toBe(target);
  expect(chapter).not.toBe(links[0][1]!.split('#')[0]);
  expect(strFromU8(files['EPUB/' + chapter])).toContain('id="' + anchor + '"');
});

test('recovers one nested contents label without reverting other labels or chapter edits', async ({ page }, info) => {
  const toc = '<nav epub:type="toc"><h1>Contents</h1><ol><li><span>Field work</span><ol>' +
    '<li><a href="Text/observations.xhtml">Notes</a></li>' +
    '<li><a href="Text/method.xhtml">Notes</a></li></ol></li></ol></nav>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const show = async () => {
    await button('Library').click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  const title = page.getByLabel('Section title', { exact: true });
  await expect(title).toHaveValue('Observations');
  await show();
  await library.getByLabel('Version name').fill('Imported outline');
  await button('Save version').click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await title.fill('Latest observations');
  await button('Edit contents labels').click();
  const edit = page.getByRole('dialog', { name: 'Edit contents labels' });
  await edit.getByLabel('Contents heading').fill('Guide');
  await edit.getByLabel('Group 1').fill('Measurements');
  await edit.getByLabel('Link 1.1').fill('Site notes');
  await edit.getByLabel('Link 1.2').fill('Methods');
  await button('Save labels').click();
  await show();
  await button('Compare').click();
  const dialog = page.getByRole('dialog', { name: 'Compare manuscript' });
  await expect(dialog.locator('.contents-destination bdi')).toHaveText(['Latest observations', 'Method']);
  await dialog.getByRole('checkbox', { name: /Link 1.2/ }).check();
  await dialog.getByRole('checkbox', { name: /Contents heading/ }).check();
  await dialog.screenshot({ path: info.outputPath('labels.png') });
  await button('Open recovered copy (2)').click();
  await expect(title).toHaveValue('Latest observations');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(title).toHaveValue('Latest observations');
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const nav = preview.getByRole('navigation', { name: 'Contents' });
  await expect(nav.getByRole('heading')).toHaveText('Contents');
  await expect(nav).toContainText('Measurements');
  await expect(nav.getByRole('link')).toHaveText(['Site notes', 'Notes']);
  await nav.getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(preview.getByRole('heading', { name: 'Sampling method' })).toBeInViewport();
  const pending = page.waitForEvent('download');
  await button('Export EPUB with original layout').click();
  const files = unzipSync(await readFile(await (await pending).path()));
  expect(strFromU8(files['OEBPS/nav.xhtml'])).toContain(toc.replace('Field work', 'Measurements').replace('Notes', 'Site notes'));
});

test('updates paired navigation and follows the edited link through either reader path', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'both.epub', makeLegacyEPUB({
    modern: true,
    contents: pairedContents.replace('<em>Readings &amp; trend</em>', '<b>Chapter 1</b> \u2014 <i>Readings &amp; trend</i>'),
    ncx: legacyNCXSource.replace('Readings &amp; trend', 'Chapter 1 \u2014 Readings &amp; trend'),
  }));
  await page.getByRole('button', { name: 'Edit contents labels' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  await dialog.getByLabel('Link 1.1').fill('Part II \u2014 Tide & flow');
  await dialog.getByRole('button', { name: 'Save labels' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const bytes = await readFile(await (await download).path());
  const files = unzipSync(bytes);
  const ncx = strFromU8(files[legacyContentsPath]!);
  expect(ncx).toContain('Part II \u2014 Tide &amp; flow');
  expect(strFromU8(files['OEBPS/nav.xhtml']!)).toContain('<b>Part II</b> \u2014 <i>Tide &amp; flow</i>');
  // Use the same chapters with only the exported NCX to exercise legacy readers.
  for (const [name, book] of [['paired', bytes], ['legacy', makeLegacyEPUB({ ncx })]] as const) {
    await chooseEPUB(page, name + '.epub', book);
    await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
      .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(name === 'paired' ? 2 : 3);
    await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
    const contents = page.getByRole('combobox', { name: 'Contents', exact: true });
    const option = contents.getByRole('option', { name: 'Part II \u2014 Tide & flow', exact: true });
    await contents.selectOption((await option.getAttribute('value'))!);
    const preview = page.frameLocator('iframe[title="Original-layout EPUB preview"]');
    const readings = preview.getByRole('heading', { name: 'Readings and trend', exact: true });
    await expect(readings).toBeInViewport();
    await expect.poll(() => readings.evaluate(node => node.ownerDocument.location.hash)).toBe('#readings');
    await page.screenshot({ path: info.outputPath(name + '.png') });
    await page.getByRole('button', { name: 'Write', exact: true }).click();
  }
});

for (const keepChild of [true, false]) {
  test('removes broken contents links and ' + (keepChild ? 'preserves nested destinations' : 'returns to generated chapters'), async ({ page }, info) => {
    const child = keepChild ? '<li><a href="Text/method.xhtml">Field procedure</a></li>' : '';
    const toc = '<nav epub:type="toc"><h1>Field guide</h1><ol>' +
      '<li><span>Old group</span><ol><li><a href="Text/observations.xhtml">Old notes</a></li></ol></li>' +
      '<li><a href="Text/observations.xhtml">Research</a>' + (child ? '<ol>' + child + '</ol>' : '') + '</li></ol></nav>';
    await page.goto('book-studio.html');
    await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>' }));
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Observations');
    page.once('dialog', prompt => prompt.accept());
    await button('Delete section').click();
    await button('Check links and images').click();
    const repair = button('Repair contents links');
    const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
    const first = dialog.getByLabel('New destination for link 1.1');
    const parent = dialog.getByLabel('New destination for link 2');
    await repair.click();
    await first.selectOption({ label: 'Remove this link' });
    await parent.selectOption({ label: 'Remove this link' });
    await expect(dialog.getByText('Empty group will be removed.')).toBeVisible();
    await button('Cancel').click();
    await repair.click();
    await expect(first).toHaveValue('');
    await expect(parent).toHaveValue('');
    if (keepChild) await dialog.getByRole('textbox', { name: /Link 2\.1/ }).fill('Revised procedure');
    await parent.selectOption('remove');
    await first.selectOption('remove');
    await expect(dialog.getByLabel('Contents heading')).toBeEnabled({ enabled: keepChild });
    await dialog.screenshot({ path: info.outputPath('remove.png') });
    await expect(dialog.getByRole('status')).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('status')).toContainText(keepChild ? 'selected links' : 'last imported link');
    await button('Save labels').click();
    await expect(page.locator('.save-state')).toHaveText('Saved locally');
    await page.reload();
    await button('Check links and images').click();
    await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
    await expect(button('Edit contents labels')).toHaveCount(keepChild ? 1 : 0);
    const [file] = await Promise.all([page.waitForEvent('download'), button('Export EPUB \u2193').press('Enter')]);
    const files = unzipSync(await readFile(await file.path()));
    const nav = strFromU8(files['EPUB/nav.xhtml']!);
    expect(nav).not.toMatch(/Old group|Old notes/);
    const result = await page.evaluate(xml => {
      const contents = new DOMParser().parseFromString(xml, 'application/xml').querySelector('nav#toc')!;
      const links = Array.from(contents.querySelectorAll('a')).filter(link => link.textContent !== 'Title page');
      return { labels: links.map(link => link.textContent), href: links[0].getAttribute('href'), group: contents.querySelector('li > span')?.textContent };
    }, nav);
    expect(result.group).toBe(keepChild ? 'Research' : undefined);
    expect(result.labels).toEqual([keepChild ? 'Revised procedure' : 'Method']);
    expect(strFromU8(files['EPUB/' + result.href!.split('#')[0]]!)).toContain('Sampling method');
  });
}

test('repairs an ambiguous contents bookmark and exports only the chosen destination', async ({ page }) => {
  const book = duplicateStationBookmarks();
  const target = 'epub-bookmark-7';
  for (const section of book.sections.slice(0, 2)) section.body.content![0].content![0].attrs = { id: target };
  book.sections[2].body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Final readings' }] }] };
  book.contents = { title: 'Contents', entries: [{ label: 'Station data', target, children: [] }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'stations.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('North')).toBeVisible();
  await button('Check links and images').click();
  await button('Repair contents links').click();
  await expect(page.getByText('Destination unavailable', { exact: true })).toBeVisible();
  const destination = page.getByLabel('New destination for link 1');
  await expect(destination.locator('option[value="epub-bookmark-7"]')).toHaveCount(0);
  const [selected] = await destination.selectOption({ label: '3. South' });
  await button('Save labels').click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  await expect(preview.getByRole('link', { name: 'Station data' })).toHaveAttribute('href', '#' + selected);
  await button('Export EPUB ↓').click();
  const pending = page.waitForEvent('download');
  await button('Download with these changes').click();
  const files = unzipSync(await readFile(await (await pending).path()));
  const nav = strFromU8(files['EPUB/nav.xhtml']!);
  const href = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'application/xml')
    .querySelectorAll('nav#toc a')).find(node => node.textContent === 'Station data')?.getAttribute('href'), nav);
  expect(href).toContain('#' + selected);
  const chapter = strFromU8(files['EPUB/' + href!.split('#')[0]]!);
  expect(chapter).toContain('id="' + selected + '"');
  expect(chapter).toContain('Final readings');
});

test('repairs imported contents with a newly written chapter without resetting undo', async ({ page }) => {
  const toc = '<nav epub:type="toc"><h1>Field guide</h1><ol><li><a href="Text/observations.xhtml">Field notes</a></li></ol></nav>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>' }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Observations');
  page.once('dialog', prompt => prompt.accept());
  await button('Delete section').click();
  await button('Add chapter').click();
  await page.getByLabel('Section title', { exact: true }).fill('Winter survey');
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.click();
  await page.keyboard.insertText('Fresh snow.');
  await button('Check links and images').click();
  await button('Repair contents links').click();
  const destination = page.getByLabel('New destination for link 1');
  const [selected] = await destination.selectOption({ label: '2. Winter survey' });
  await button('Save labels').click();
  await editor.click();
  await page.keyboard.press('Control+z');
  await expect(editor).not.toContainText('Fresh snow.');
  await page.keyboard.press('Control+Shift+z');
  await expect(editor).toContainText('Fresh snow.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const link = preview.getByRole('link', { name: 'Field notes', exact: true });
  await expect(link).toHaveAttribute('href', '#' + selected);
  await link.click();
  await expect(preview.getByRole('heading', { name: 'Winter survey' })).toBeInViewport();
  const [file] = await Promise.all([page.waitForEvent('download'), button('Export EPUB \u2193').press('Enter')]);
  const files = unzipSync(await readFile(await file.path()));
  const nav = strFromU8(files['EPUB/nav.xhtml']!);
  const href = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'application/xml')
    .querySelectorAll('nav#toc a')).find(node => node.textContent === 'Field notes')?.getAttribute('href'), nav);
  expect(href).toContain('#' + selected);
  const chapter = strFromU8(files['EPUB/' + href!.split('#')[0]]!);
  expect(chapter).toContain('id="' + selected + '"');
  expect(chapter).toContain('Fresh snow.');
});

test('follows contents by keyboard in both book previews at phone width', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Section title', { exact: true }).fill('Estuary');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.click();
  await page.keyboard.insertText('At the river mouth. '.repeat(45));
  await button('Book preview').click();
  const reading = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const link = reading.getByRole('navigation').getByRole('link', { name: 'Estuary' });
  await link.press('Enter');
  await expect(reading.getByRole('main').locator('section').filter({ hasText: 'At the river mouth' })).toBeFocused();

  await button('Page layout').click();
  const pages = page.frameLocator('iframe[title="Manuscript page layout"]');
  const copy = pages.locator('.fountain-page-preview__accessible');
  const chapter = copy.getByRole('link', { name: 'Estuary' });
  await expect(chapter).toBeAttached();
  const edit = button('Edit selection');
  await expect(edit).toBeEnabled();
  await edit.press('Tab');
  // Firefox stops on the frame itself before moving to its first link.
  if (await copy.evaluate(node => node.ownerDocument.activeElement === node.ownerDocument.body)) {
    await page.keyboard.press('Tab');
  }
  await expect(chapter).toBeFocused();
  expect(await copy.evaluate(node => {
    const doc = node.ownerDocument;
    const viewport = node.getBoundingClientRect();
    return { title: doc.title, scale: getComputedStyle(doc.getElementById('book-page-output')!).transform,
      fits: doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 1,
      unclipped: viewport.top >= 0 && viewport.bottom <= doc.documentElement.clientHeight + 1 };
  })).toEqual({ title: 'Untitled manuscript — Page layout', scale: 'none', fits: true, unclipped: true });
  await page.keyboard.press('Enter');
  await expect(copy.getByRole('heading', { name: 'Estuary' })).toBeFocused();
  await expect(copy.getByRole('heading', { name: 'Estuary' })).toBeInViewport();
  await page.locator('iframe[title="Manuscript page layout"]').screenshot({ path: info.outputPath('keyboard-pages.png') });
  // Browsers may also stop on the scrolling document and its contents link.
  for (let i = 0; i < 3 && await copy.evaluate(node => node.matches(':focus-within')); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(pages.locator('[data-fountain-page="3"]')).toBeInViewport();
  await expect(pages.locator('[data-fountain-page]').first()).toBeVisible();
  await expect(edit).toBeEnabled();
});

test('keeps preview chapter IDs clear of manuscript bookmarks and repairs a missing Word link', async ({ page }) => {
  const book = coastalNotesWithBrokenLinks();
  book.sections[0].body = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'html_anchor', attrs: { id: 'section-1' } },
    { type: 'text', text: 'Northern coast' },
  ] }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coast.fbook', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(book).replaceAll('#absent', '#section-0')),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await button('Book preview').click();
  const frame = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const toc = frame.getByRole('navigation', { name: 'Contents' });
  await expect(toc.getByRole('link', { name: 'North' })).not.toHaveAttribute('href', '#section-0');
  await expect(frame.locator('[id="section-1"]')).toHaveCount(1);
  await toc.getByRole('link', { name: 'Central' }).click();
  await expect.poll(() => frame.locator('html').evaluate(root => {
    const doc = root.ownerDocument;
    return doc.getElementById(doc.location.hash.slice(1))?.textContent;
  })).toContain('Central station');
  const broken = frame.locator('section a').filter({ hasText: 'South' });
  await expect(broken).toHaveAttribute('aria-disabled', 'true');
  await expect(broken).not.toHaveAttribute('href');
  await button('Export Word document').click();
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await review.getByRole('button', { name: 'Find link · South station' }).click();
  await button('Link to chapter').click();
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  await dialog.getByLabel('Destination').selectOption({ label: '2. Central' });
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  await expect(review).toHaveCount(0);
  const [file] = await Promise.all([page.waitForEvent('download'), button('Export Word document').click()]);
  const files = unzipSync(await readFile(await file.path()));
  const targets = await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const bookmarks = [...doc.getElementsByTagNameNS('*', 'bookmarkStart')];
    return [...doc.getElementsByTagNameNS('*', 'hyperlink')].filter(node =>
      ['South', 'station'].includes(node.textContent?.trim() ?? '') && node.parentElement?.textContent?.includes('Map of'))
      .map(node => bookmarks.find(mark => mark.getAttribute('w:name') === node.getAttribute('w:anchor'))?.parentElement?.textContent);
  }, strFromU8(files['word/document.xml']!));
  expect(targets).toEqual(['Central', 'Central']);
});

test('protects broken manuscript links from generated print bookmarks and repairs the PDF destination', async ({ page, context, browserName }, info) => {
  const book = coastalNotesWithBrokenLinks();
  book.sections[0].body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start' }] }] };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'coast.fbook', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(book).replaceAll('#absent', '#book-section-1')),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  await button('Page layout').click();
  const print = button('Print / Save PDF');
  await expect(print).toBeEnabled();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const sheets = frame.locator('[data-fountain-page]');
  const south = sheets.last().locator('a').filter({ hasText: 'South' });
  await expect(south).toHaveAttribute('data-fountain-unresolved-reference', 'book-section-1');
  await print.press('Enter');
  const review = page.getByRole('dialog', { name: 'Review before printing' });
  await expect(review.getByRole('button', { name: /^Find link/ })).toHaveCount(1);
  await review.getByRole('button', { name: 'Find link in South' }).click();
  await button('Link to chapter').click();
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  await dialog.getByLabel('Destination').selectOption({ label: '2. Central' });
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  await button('Page layout').click();
  await expect(print).toBeEnabled();
  await expect(south).toHaveAttribute('href', /^#/);
  const root = frame.locator('html');
  await root.evaluate(element => { element.ownerDocument.defaultView!.print = () => { element.dataset.printed = 'yes'; }; });
  await print.click();
  await expect(root).toHaveAttribute('data-printed', 'yes');
  if (browserName !== 'chromium') return;
  const output = await context.newPage();
  try {
    await output.setContent(await root.evaluate(element => {
      const copy = element.cloneNode(true) as HTMLElement;
      copy.querySelector('base')?.remove();
      return '<!doctype html>' + copy.outerHTML;
    }));
    const bytes = await output.pdf({ preferCSSPageSize: true, path: info.outputPath('coast.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      const last = await pdf.getPage(pdf.numPages);
      const links = (await last.getAnnotations()).filter(item => item.subtype === 'Link');
      expect(links.some(link => link.url === 'https://example.org/map')).toBe(true);
      const internal = links.filter(link => link.dest);
      expect(internal.length).toBeGreaterThan(0);
      for (const link of internal) {
        const dest = typeof link.dest === 'string' ? await pdf.getDestination(link.dest) : link.dest;
        const target = await pdf.getPage(await pdf.getPageIndex(dest![0]) + 1);
        const text = (await target.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
        expect(text).toContain('Central station');
      }
    } finally { await task.destroy(); }
  } finally { await output.close(); }
});

test('repairs an omitted contents link from print review before saving a PDF', async ({ page }) => {
  const toc = '<nav epub:type="toc"><h1>Field guide</h1><ol><li><a href="Text/observations.xhtml">Site notes</a></li></ol></nav>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>' }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Observations');
  page.once('dialog', prompt => prompt.accept());
  await button('Delete section').click();
  await button('Page layout').click();
  const print = button('Print / Save PDF');
  await expect(print).toBeEnabled();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const root = frame.locator('html');
  await root.evaluate(element => {
    element.ownerDocument.defaultView!.print = () => { element.dataset.printed = 'true'; };
  });
  await print.press('Enter');
  const review = page.getByRole('dialog', { name: 'Review before printing' });
  await expect(review).toContainText('Site notes');
  await expect(root).not.toHaveAttribute('data-printed');
  await review.getByRole('button', { name: 'Repair contents links' }).click();
  const destination = page.getByLabel('New destination for link 1');
  await expect(destination).toBeFocused();
  await destination.selectOption({ label: '1. Method' });
  await button('Save labels').click();
  await expect(frame.locator('[data-fountain-page] a').filter({ hasText: 'Site notes' })).toBeVisible();
  await expect(print).toBeEnabled();
  await print.press('Enter');
  await expect(root).toHaveAttribute('data-printed', 'true');
});

test('reviews and reconnects a missing nested contents link after deleting a chapter', async ({ page }, info) => {
  const toc = '<nav epub:type="toc"><h1>Field guide</h1><ol><li><span>Research</span><ol>' +
    '<li><a href="Text/observations.xhtml">Site notes</a></li>' +
    '<li><a href="Text/method.xhtml">Procedure</a></li></ol></li></ol></nav>';
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>' }));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Observations');
  const remove = async () => {
    const pending = page.waitForEvent('dialog');
    const click = button('Delete section').click();
    const dialog = await pending;
    const message = dialog.message();
    await dialog.accept();
    await click;
    await expect(button('Restore section')).toBeVisible();
    return message;
  };
  const message = await remove();
  await button('Check links and images').click();
  await expect(page.getByText('1 missing contents link.', { exact: true })).toBeVisible();
  expect(message).toContain('table of contents');
  await button('Restore section').click();
  await button('Check links and images').click();
  await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
  await button('Observations').click();
  await remove();
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  const review = page.getByRole('group', { name: 'Review these export changes' });
  await button('Export Word document').press('Enter');
  await expect(review).toContainText('Site notes');
  await button('Cancel export').click();
  const publish = button('Export EPUB \u2193');
  await publish.press('Enter');
  await expect(review).toContainText('Site notes');
  expect(downloads).toEqual([]);
  await review.getByRole('button', { name: 'Repair contents links' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  const destination = dialog.getByLabel('New destination for link 1.1');
  await expect(destination).toBeFocused();
  await destination.selectOption({ index: 1 });
  await button('Cancel').click();
  await expect(review).toBeVisible();
  await button('Cancel export').click();
  await button('Check links and images').click();
  await button('Repair contents links').click();
  await expect(destination).toHaveValue('');
  const [selected] = await destination.selectOption({ label: '1. Method' });
  await dialog.getByRole('textbox', { name: /Link 1\.1/ }).fill('Field checklist');
  await dialog.screenshot({ path: info.outputPath('reconnect.png') });
  await button('Save labels').click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Check links and images').click();
  await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const files = unzipSync(await readFile(await file.path()));
  const nav = strFromU8(files['EPUB/nav.xhtml']!);
  const links = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'application/xml')
    .querySelectorAll('nav#toc ol ol a'), node => [node.textContent, node.getAttribute('href')]), nav);
  expect(links.map(item => item[0])).toEqual(['Field checklist', 'Procedure']);
  const [chapter, anchor] = links[0][1]!.split('#');
  expect(anchor).toBe(selected);
  expect(chapter).toBe(links[1][1]!.split('#')[0]);
  expect(strFromU8(files['EPUB/' + chapter]!)).toContain('id="' + anchor + '"');
});

test('repairs damaged imported contents without losing nested links or chapter markup', async ({ page }, info) => {
  const toc = '<nav epub:type="toc"><h1>Contents</h1><ol><li><span>Field work</span><ol>' +
    '<li><a href="Text/observations.xhtml"><i>Notes</i></a></li>' +
    '<li><a href="Text/method.xhtml">Notes</a></li></ol></li></ol></nav>';
  const source = makeEPUB({ contents: toc, layout: '<dc:creator>Field team</dc:creator>' });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', source);
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Field team');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const [saved] = await Promise.all([page.waitForEvent('download'), button('Save project file').click()]);
  const project = JSON.parse(await readFile(await saved.path(), 'utf8'));
  project.contents.title = 'Field\0guide';
  project.contents.entries[0].label = 'Field\u000bwork';
  project.contents.entries[0].children[1].label = 'Method\u0001notes';
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'field.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  const original = button('Export EPUB with original layout');
  const publish = button('Export EPUB \u2193');
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  await original.press('Enter');
  await expect(dialog.getByLabel('Contents heading')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await publish.press('Enter');
  for (const [name, code, value] of [
    ['Contents heading', '0000', 'Field guide'], ['Group 1', '000B', 'Field work'], ['Link 1.2', '0001', 'Method notes'],
  ]) {
    const input = dialog.getByLabel(name);
    await expect(input).toBeFocused();
    await expect(input).toHaveAccessibleDescription(new RegExp('U\\+' + code));
    if (code === '0001') await dialog.screenshot({ path: info.outputPath('repair.png') });
    await page.keyboard.insertText(' ');
    await expect(input).toHaveValue(value);
    await button('Save labels').click();
  }
  await expect(dialog).toBeHidden();
  expect(downloads).toEqual([]);
  const [file] = await Promise.all([page.waitForEvent('download'), original.press('Enter')]);
  const input = unzipSync(source), output = unzipSync(await readFile(await file.path()));
  const path = 'OEBPS/nav.xhtml';
  expect(strFromU8(output[path])).toBe(strFromU8(input[path]).replace('Contents</h1>', 'Field guide</h1>')
    .replace('>Notes</a>', '>Method notes</a>'));
  for (const name of Object.keys(input)) if (name !== path) expect(output[name]).toEqual(input[name]);
  const [standard] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const nav = strFromU8(unzipSync(await readFile(await standard.path()))['EPUB/nav.xhtml']!);
  expect(nav).toMatch(/Field guide[\s\S]*Field work[\s\S]*Notes[\s\S]*Method notes/);
});

test('edits imported contents labels without changing duplicate links, styles or chapter headings', async ({ page }, info) => {
  const toc = '<nav epub:type="toc"><h1>Contents</h1><ol><li><span>Field work</span><ol>' +
    '<li><a href="Text/observations.xhtml"><i>Notes</i></a></li>' +
    '<li><a href="Text/method.xhtml">Notes</a></li></ol></li></ol></nav>';
  const source = makeEPUB({ contents: toc });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'field.epub', source);
  const edit = page.getByRole('button', { name: 'Edit contents labels' });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Edit contents labels' });
  await dialog.getByLabel('Contents heading').fill('Book map');
  await dialog.getByLabel('Group 1').fill('Research');
  const first = dialog.getByLabel('Link 1.1');
  await first.fill('   ');
  await dialog.getByRole('button', { name: 'Save labels' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await first.fill('Water & weather');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.locator('.contents-destination bdi')).toHaveText(['Observations', 'Method']);
  await page.screenshot({ path: info.outputPath('labels.png') });
  await dialog.getByRole('button', { name: 'Save labels' }).click();
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Observations');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('button', { name: 'Book preview' }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const nav = preview.getByRole('navigation', { name: 'Book map', exact: true });
  await expect(nav.getByRole('heading')).toHaveText('Book map');
  await expect(nav).toContainText('Research');
  await expect(nav.getByRole('link')).toHaveText(['Water & weather', 'Notes']);
  await nav.getByRole('link', { name: 'Notes' }).click();
  await expect(preview.getByRole('heading', { name: 'Sampling method' })).toBeInViewport();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
  const file = info.outputPath('labels.epub');
  await (await download).saveAs(file);
  const input = unzipSync(source), output = unzipSync(await readFile(file));
  const path = 'OEBPS/nav.xhtml';
  expect(strFromU8(output[path])).toBe(strFromU8(input[path]).replace(toc,
    toc.replace('Contents', 'Book map').replace('Field work', 'Research').replace('Notes', 'Water &amp; weather')));
  for (const name of Object.keys(input)) if (name !== path) expect(output[name]).toEqual(input[name]);
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await edit.click();
  await expect(dialog.getByLabel('Link 1.1')).toHaveValue('Water & weather');
  await expect(dialog.getByLabel('Link 1.2')).toHaveValue('Notes');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toBeFocused();
});

test('publishes distinct subheading links in generated chapter contents and restores the setting', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Expedition.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Field work\n\n## Readings\n\nFirst pass.\n\n### **Water** & air\n\nSecond pass.\n\n## Readings\n\nLast pass.'),
  });
  await expect(page.locator('.section-link[aria-current="page"] bdi')).toHaveText('Field work');
  await page.getByLabel('Book title', { exact: true }).fill('Expedition report');
  await page.getByLabel('Author', { exact: true }).fill('Ada Vale');
  const settings = page.locator('.contents-settings');
  const toggle = settings.getByLabel('List subheadings under this chapter');
  await settings.locator('summary').click();
  await toggle.check();
  await settings.getByLabel('Contents label').fill('Field');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const nav = preview.getByRole('navigation', { name: 'Contents' });
  const labels = ['Field', 'Readings', 'Water & air', 'Readings'];
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const print = page.frameLocator('iframe[title="Manuscript page layout"]');
  const rows = print.locator('[data-fountain-page] .book-contents-entry');
  await expect(rows).toHaveText(labels);
  await print.locator('[data-fountain-page="2"]').screenshot({ path: info.outputPath('print-contents.png') });
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  await expect(nav.getByRole('link')).toHaveText(labels);
  await nav.screenshot({ path: info.outputPath('chapter-contents.png') });
  const targets = await nav.locator('ol ol a').evaluateAll(items => items.map(item => item.getAttribute('href')));
  expect(new Set(targets).size).toBe(3);
  await nav.getByRole('link', { name: 'Readings', exact: true }).last().click();
  await expect(preview.getByRole('heading', { name: 'Readings' }).last()).toBeInViewport();
  const download = async (name: string) => {
    const pending = page.waitForEvent('download', { timeout: 8000 });
    await page.getByRole('button', { name, exact: true }).click();
    return readFile(await (await pending).path());
  };
  const word = await download('Export Word document');
  const xml = strFromU8(unzipSync(word)['word/document.xml']);
  const anchors = [...xml.matchAll(/w:anchor="([^"]+)"/gu)].map(match => match[1]);
  expect(new Set(anchors).size).toBe(4);
  for (const name of anchors) expect(xml).toContain('w:name="' + name + '"');
  const bytes = await download('Export EPUB ↓');
  const files = unzipSync(bytes);
  const links = [...strFromU8(files['EPUB/nav.xhtml']).matchAll(/href="chapter-2.xhtml#([^"]+)"/gu)];
  expect(new Set(links.map(match => match[1])).size).toBe(3);
  // Two links have the same visible title. Distinct IDs alone cannot
  // detect those destinations getting swapped during publication.
  const passages = await page.evaluate(({ source, ids }) => {
    const chapter = new DOMParser().parseFromString(source, 'application/xhtml+xml');
    return ids.map(id => {
      const heading = chapter.getElementById(id)?.closest('h2,h3');
      return [heading?.textContent, heading?.nextElementSibling?.textContent];
    });
  }, { source: strFromU8(files['EPUB/chapter-2.xhtml']), ids: links.map(match => match[1]) });
  expect(passages).toEqual([['Readings', 'First pass.'], ['Water & air', 'Second pass.'], ['Readings', 'Last pass.']]);
  await writeFile(info.outputPath('expedition.epub'), bytes);
  await chooseEPUB(page, 'Expedition.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Expedition report', exact: true })).toHaveCount(2);
  await settings.locator('summary').click();
  await expect(toggle).toBeChecked();
  await expect(settings.getByLabel('Contents label')).toHaveValue('Field');
  await settings.getByLabel('Contents label').fill('Expedition');
  const revised = unzipSync(await download('Export EPUB with original layout'));
  const revisedNav = strFromU8(revised['EPUB/nav.xhtml']);
  expect(revisedNav).toContain('>Expedition</a>');
  for (const [, id] of links) expect(revisedNav).toContain('chapter-2.xhtml#' + id);
  await settings.getByLabel('Contents label').fill('Field');
  await toggle.uncheck();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  await expect(nav.getByRole('link')).toHaveText(['Field']);

  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Expedition.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word,
  });
  await expect(page.locator('.section-link bdi')).toHaveText(['Expedition report', 'Field work']);
  await page.getByRole('button', { name: 'Field work', exact: true }).click();
  await settings.locator('summary').click();
  await expect(toggle).toBeChecked();
  await expect(settings.getByLabel('Contents label')).toHaveValue('Field');
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  await expect(nav.getByRole('link')).toHaveText(labels);
  const again = strFromU8(unzipSync(await download('Export Word document'))['word/document.xml']);
  expect(again.match(/w:name="FountainBookmark_\d+"/gu)).toHaveLength(3);

  // A Word user can rename a contents link independently of the heading.
  const customized = unzipSync(word);
  const edited = xml.replace('>Readings</w:t>', '>First survey</w:t>');
  expect(edited).not.toBe(xml);
  customized['word/document.xml'] = strToU8(edited);
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Edited.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(zipSync(customized)),
  });
  await page.locator('.section-link').filter({ hasText: 'Contents' }).click();
  await expect(page.getByRole('textbox', { name: 'Manuscript text', exact: true })).toContainText('First survey');
});

test('recovers reading order without reverting newer manuscript text', async ({ page }) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Crossing.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Departure\n\nMorning.\n\n# Arrival\n\nNight.'),
  });
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const versions = async () => {
    await button('Library').click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await versions();
  await library.getByLabel('Version name').fill('First outline');
  await button('Save version').click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await button('Arrival').click();
  await button('Move up').click();
  const outline = page.locator('.section-link bdi');
  await expect(outline).toHaveText(['Arrival', 'Departure']);
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await editor.fill('We reached shore at dusk.');
  await versions();
  await button('Compare').click();
  await page.getByRole('checkbox', { name: /Restore saved reading order/ }).check();
  await button('Open recovered copy (1)').click();
  await expect(outline).toHaveText(['Departure', 'Arrival']);
  await button('Arrival').click();
  await expect(editor).toContainText('We reached shore at dusk.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await expect(outline).toHaveText(['Departure', 'Arrival']);
  await button('Arrival').click();
  await expect(editor).toContainText('We reached shore at dusk.');
});

test('recovers a chapter in place and restores a separate contents setting from version comparison', async ({ page }) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Travel.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Opening\n\n## Departure\n\nMorning.\n\n# Journey\n\nAt sea.\n\n# Arrival\n\nHome.'),
  });
  await button('Opening').click();
  const library = page.getByRole('region', { name: 'Manuscript library' });
  const versions = async () => {
    await button('Library').click();
    await library.getByText('Saved versions of this manuscript', { exact: true }).click();
  };
  await versions();
  await library.getByLabel('Version name').fill('Before moving');
  await button('Save version').click();
  await expect(library.getByRole('status')).toContainText('Version saved');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  const contents = page.locator('.contents-settings');
  await contents.locator('summary').click();
  const list = contents.getByLabel('List subheadings under this chapter');
  await list.check();
  await button('Journey').click();
  await page.locator('.section-group summary').click();
  await button('Move to back matter').click();
  const outline = page.locator('.section-link bdi');
  await expect(outline).toHaveText(['Opening', 'Arrival', 'Journey']);
  await versions();
  await button('Compare').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Chapter \u2192 Back matter');
  await expect(dialog).toContainText('Subheadings added to contents');
  await dialog.getByRole('checkbox', { name: /Restore saved section Opening/ }).check();
  await dialog.getByRole('checkbox', { name: /Restore saved section Journey/ }).check();
  await button('Open recovered copy (2)').click();
  await expect(outline).toHaveText(['Opening', 'Journey', 'Arrival']);
  await button('Opening').click();
  await expect(list).not.toBeChecked();
});

test('moves existing sections between groups without losing links or editor history', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const group = page.locator('.section-group');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Atlas.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Preface\n\nSee [the results](#results).\n\n# Appendix\n\n## Results\n\nNorth.\n\n# Journey\n\nAt sea.'),
  });
  const outline = page.locator('.section-link bdi');
  await expect(outline).toHaveText(['Preface', 'Appendix', 'Journey']);
  await button('Appendix').click();
  const contents = page.locator('.contents-settings');
  await contents.locator('summary').click();
  const list = contents.getByLabel('List subheadings under this chapter');
  await list.check();
  await writer.locator('p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' South.');
  await group.locator('summary').click();
  await expect(group).toContainText('individual contents entries');
  await button('Move to back matter').click();
  await expect(outline).toHaveText(['Preface', 'Journey', 'Appendix']);
  await expect(writer).toContainText('North. South.');
  await button('Undo group change').click();
  await expect(outline).toHaveText(['Preface', 'Appendix', 'Journey']);
  await expect(list).toBeChecked();
  await button('Move to back matter').click();
  await button('Undo').click();
  await expect(writer).not.toContainText('South.');
  await button('Redo').click();
  await expect(writer).toContainText('North. South.');
  await contents.getByLabel('Include in contents').uncheck();
  await button('Move to chapters').click();
  await expect(page.locator('.sheet .section-kind')).toContainText('Chapter 3');
  await button('Undo group change').click();
  await expect(contents.getByLabel('Include in contents')).not.toBeChecked();
  await button('Preface').click();
  await group.locator('summary').click();
  await button('Move to front matter').click();
  await group.screenshot({ path: info.outputPath('section-group.png') });
  await button('Journey').click();
  await group.locator('summary').click();
  await expect(group).toContainText('Keep at least one chapter');
  await expect(group.getByRole('button')).toHaveCount(0);
  await page.getByLabel('Author', { exact: true }).fill('Research team');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Appendix').click();
  await expect(page.locator('.sheet .section-kind')).toContainText('Back matter');
  await expect(writer).toContainText('North. South.');
  await button('Preface').click();
  await expect(page.locator('.sheet .section-kind')).toContainText('Front matter');
  const pending = page.waitForEvent('download', { timeout: 8000 });
  await button('Export EPUB ↓').click();
  const file = info.outputPath('regrouped.epub');
  await (await pending).saveAs(file);
  const files = unzipSync(await readFile(file));
  const nav = strFromU8(files['EPUB/nav.xhtml']);
  expect(nav).toContain('epub:type="bodymatter" href="chapter-3.xhtml"');
  expect(nav).toContain('epub:type="backmatter" href="chapter-4.xhtml"');
  expect(nav).not.toContain('>Appendix</a>');
  const id = strFromU8(files['EPUB/chapter-2.xhtml']).match(/href="chapter-4\.xhtml#([^"]+)"/u)?.[1];
  expect(id).toBeTruthy();
  expect(strFromU8(files['EPUB/chapter-4.xhtml'])).toContain('id="' + id + '"');
});

test('keeps back matter after later chapters across project, EPUB and Word', async ({ page }, info) => {
  test.setTimeout(60000);
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const title = page.getByLabel('Section title', { exact: true });
  const body = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const settings = page.locator('.contents-settings');
  const write = async (name: string, text: string) => {
    await title.fill(name);
    await body.fill(text);
  };
  await page.getByLabel('Book title', { exact: true }).fill('Field guide');
  await page.getByLabel('Author', { exact: true }).fill('Eve North');
  await write('Arrival', 'The tide was low.');
  await button('Add back matter').click();
  await write('Appendix A', 'Measurements in metres.');
  await button('Add back matter').click();
  await write('About the author', 'Eve is a surveyor.');
  await settings.locator('summary').click();
  await settings.getByLabel('Include in contents').uncheck();
  await button('Add chapter').click();
  await expect(title).toHaveValue('Chapter 2');
  await write('Departure', 'We left at sunset.');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  const names = ['Arrival', 'Departure', 'Appendix A', 'About the author'];
  const verify = async (wordTitle = false) => {
    await expect(outline.locator('.section-link bdi')).toHaveText(wordTitle ? ['Field guide', ...names] : names);
    await button('About the author').click();
    await expect(page.locator('.sheet .section-kind')).toContainText('Back matter');
    await expect(body).toContainText('Eve is a surveyor.');
    await button('Book preview').click();
    const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
    await expect(preview.getByRole('navigation', { name: 'Contents' }).getByRole('link')).toHaveText(names.slice(0, 3));
    await expect(preview.locator('main section').last()).toContainText('Eve is a surveyor.');
    await button('Write').click();
  };
  await verify();
  await page.setViewportSize({ width: 1420, height: 1080 });
  await page.locator('.binder').screenshot({ path: info.outputPath('back-matter.png') });
  await page.locator('.sheet .manuscript-count').click();
  const stats = page.getByRole('dialog', { name: 'Manuscript statistics' });
  await expect(stats.getByRole('row', { name: /^Back matter/ }).getByRole('cell').first()).toHaveText('7');
  await stats.getByRole('button', { name: 'Close' }).click();
  await button('Page layout').click();
  const print = page.frameLocator('iframe[title="Manuscript page layout"]');
  await expect(print.locator('[data-fountain-page]').last()).toContainText('Eve is a surveyor.');
  await expect(print.locator('[data-fountain-page] .book-contents-entry')).toHaveText(names.slice(0, 3));
  await button('Write').click();
  const download = async (action: string, file: string) => {
    const pending = page.waitForEvent('download', { timeout: 8000 });
    await button(action).click();
    const path = info.outputPath(file);
    await (await pending).saveAs(path);
    return path;
  };
  const project = await download('Save project file', 'field.fbook');
  const epub = await download('Export EPUB ↓', 'field.epub');
  const word = await download('Export Word document', 'field.docx');
  const nav = strFromU8(unzipSync(await readFile(epub))['EPUB/nav.xhtml']);
  expect(nav).toContain('epub:type="backmatter" href="chapter-4.xhtml"');
  for (const path of [project, epub, word]) {
    await page.getByLabel('Open book project file').setInputFiles(path);
    await expect(page.locator('.section-link[aria-current="page"]')).not.toContainText('About the author');
    await verify(path === word);
    if (path === epub) {
      await button('Move up').click();
      await expect(outline.locator('.section-link bdi')).toHaveText(['Arrival', 'Departure', 'About the author', 'Appendix A']);
      const revised = await download('Export EPUB with original layout', 'reordered.epub');
      const revisedNav = strFromU8(unzipSync(await readFile(revised))['EPUB/nav.xhtml']);
      expect(revisedNav).toContain('epub:type="backmatter" href="chapter-5.xhtml"');
    }
  }
});

test('localizes the generated contents heading through EPUB and Word', async ({ page }, info) => {
  test.setTimeout(60000);
  await page.goto('book-studio.html');
  const bookTitle = '2026 \u0627\u0644\u0645\u062f';
  const author = '\u0645\u064a\u0646\u0627';
  const chapter = '\u0627\u0644\u0645\u062d\u0637\u0629';
  await page.getByLabel('Language', { exact: true }).first().fill('ar');
  await page.getByLabel('Book title', { exact: true }).fill(bookTitle);
  await page.getByLabel('Author', { exact: true }).fill(author);
  await page.getByRole('textbox', { name: 'Section title' }).fill(chapter);
  await page.getByRole('textbox', { name: 'Manuscript text', exact: true }).click();
  await page.keyboard.insertText('Follow the coast.');
  const heading = page.getByRole('textbox', { name: 'Contents heading', exact: true });
  const label = '\u0627\u0644\u0641\u0647\u0631\u0633';
  await heading.fill(label);
  await page.getByRole('button', { name: 'Book preview' }).click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const title = preview.locator('nav h2');
  for (const selector of ['header h1', 'header p', 'nav li', 'section h1']) {
    await expect(preview.locator(selector)).toHaveCSS('direction', 'rtl');
  }
  const checkMarkers = async (row: Locator) => {
    await expect(row).toHaveCSS('direction', 'rtl');
    const inset = await row.evaluate(element => {
      const edge = element.closest('nav')!.getBoundingClientRect().right;
      return (edge - element.getBoundingClientRect().right) / parseFloat(getComputedStyle(element).fontSize);
    });
    expect(inset).toBeGreaterThanOrEqual(2.9);
  };
  await checkMarkers(preview.locator('nav li'));
  await expect(title).toHaveText(label);
  await expect(title).toHaveCSS('direction', 'rtl');
  await title.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('localized.png') });
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const pages = page.frameLocator('iframe[title="Manuscript page layout"]').locator('[data-fountain-page]');
  await expect(pages.nth(1)).toContainText(label);
  for (const text of [bookTitle, author, label, chapter]) {
    const block = pages.getByText(text, { exact: true }).first();
    await expect(block).toHaveCSS('direction', 'rtl');
    await expect(block).toHaveCSS('text-align', /^(right|start)$/);
  }
  const save = async (name: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    return readFile(await (await pending).path());
  };
  const word = await save('Export Word document');
  await writeFile(info.outputPath('arabic.docx'), word);
  const xml = strFromU8(unzipSync(word)['word/document.xml']!);
  for (const text of [bookTitle, author, label, chapter]) {
    expect(xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)?.find(p => p.includes(text))).toContain('<w:bidi');
  }
  const epub = await save('Export EPUB \u2193');
  const files = unzipSync(epub);
  expect(strFromU8(files['EPUB/chapter-1.xhtml']!).match(/text-align:right/g)).toHaveLength(2);
  expect(strFromU8(files['EPUB/chapter-1.xhtml']!).match(/dir="rtl"/g)).toHaveLength(2);
  expect(strFromU8(files['EPUB/nav.xhtml']!)).toContain('<li dir="rtl">');
  expect(strFromU8(files['EPUB/nav.xhtml']!).split(label)).toHaveLength(3);
  await page.getByRole('button', { name: 'EPUB preview', exact: true }).click();
  const reader = page.frameLocator('iframe[title="Published EPUB preview"]');
  await expect(reader.locator('h1')).toHaveText(bookTitle);
  await page.getByRole('button', { name: 'Next file', exact: true }).click();
  await expect(reader.locator('nav#toc a')).toHaveText([bookTitle, chapter]);
  const destination = reader.locator('nav#toc li').filter({ hasText: chapter });
  await checkMarkers(destination);
  await destination.getByRole('link').click();
  await expect(reader.locator('body')).toContainText('Follow the coast.');
  await heading.fill('Other');
  await chooseEPUB(page, 'tides.epub', epub);
  await expect(heading).toHaveValue(label);
  await heading.fill('Sommaire & "Plan"');
  const revised = await save('Export EPUB with original layout');
  await heading.fill('Other');
  await chooseEPUB(page, 'revised.epub', revised);
  await expect(heading).toHaveValue('Sommaire & "Plan"');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'tides.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word,
  });
  await expect(heading).toHaveValue(label);
});

test('customizes generated contents without removing front matter or renaming the chapter', async ({ page }, info) => {
  test.setTimeout(90000);
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Shore notes');
  await page.getByLabel('Author', { exact: true }).fill('Ada Vale');
  const title = page.getByRole('textbox', { name: 'Section title' });
  const body = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const settings = page.locator('.contents-settings');
  const label = settings.getByLabel('Contents label');
  const full = 'Where the sea meets the cliff';
  await title.fill(full);
  await body.click();
  await page.keyboard.insertText('Follow the coast.');
  await settings.locator('summary').click();
  await label.fill('Sea & cliff');
  await page.getByRole('button', { name: 'Add front matter' }).click();
  await title.fill('Dedication');
  await body.click();
  await page.keyboard.insertText('For the lighthouse keepers.');
  await settings.getByLabel('Include in contents').uncheck();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('button', { name: 'Book preview' }).click();
  const frame = page.frameLocator('iframe');
  const links = frame.getByRole('navigation').getByRole('link');
  await expect(links).toHaveText(['Sea & cliff']);
  const number = outline.getByRole('button', { name: full, exact: true }).locator('span');
  await expect(number).toHaveText('01');
  expect(await number.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  })).toBe(1);
  await links.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('contents-list.png') });
  await expect(links).toHaveAttribute('href', '#section-1');
  await expect(frame.getByText('For the lighthouse keepers.')).toBeVisible();
  await links.click();
  await expect(frame.getByRole('heading', { name: full })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('contents.png') });
  const download = async (name: string, extension: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    if (name === 'Export EPUB with original layout') await expect(page.getByRole('status').filter({ hasText: 'is ready in your downloads.' })).toBeVisible();
    const file = info.outputPath('shore.' + extension);
    await (await pending).saveAs(file);
    return file;
  };
  const word = unzipSync(await readFile(await download('Export Word document', 'docx')));
  const xml = strFromU8(word['word/document.xml']);
  expect(xml).toContain('Sea &amp; cliff');
  expect(xml.match(/Dedication/g)).toHaveLength(1);
  expect(xml).toContain(full);
  expect(xml).toContain('For the lighthouse keepers.');
  const file = await download('Export EPUB ↓', 'epub');
  const files = unzipSync(await readFile(file));
  const nav = strFromU8(files['EPUB/nav.xhtml']);
  expect(nav).not.toContain('Dedication');
  expect(nav).toContain('Sea &amp; cliff');
  expect(strFromU8(files['EPUB/chapter-2.xhtml'])).toContain('For the lighthouse keepers.');
  expect(strFromU8(files['EPUB/chapter-3.xhtml'])).toContain(full);
  const project = await download('Save project file', 'fbook');
  for (const path of [project, file]) {
    await page.getByLabel('Open book project file').setInputFiles(path);
    await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
      .getByRole('button', { name: 'Shore notes' })).toHaveCount(path === project ? 2 : 3);
    await outline.getByRole('button', { name: full, exact: true }).click();
    await settings.locator('summary').click();
    await expect(label).toHaveValue('Sea & cliff');
    await expect(body).toContainText('Follow the coast.');
    await outline.getByRole('button', { name: 'Dedication', exact: true }).click();
    await expect(settings.getByLabel('Include in contents')).not.toBeChecked();
    await expect(body).toContainText('For the lighthouse keepers.');
    await page.getByRole('button', { name: 'Book preview' }).click();
    await expect(links).toHaveText(['Sea & cliff']);
  }
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await settings.getByLabel('Include in contents').check();
  await outline.getByRole('button', { name: full, exact: true }).click();
  await label.fill('Cliffs & tides');
  const edited = await download('Export EPUB with original layout', 'updated.epub');
  const updated = unzipSync(await readFile(edited));
  const index = strFromU8(updated['EPUB/nav.xhtml']);
  expect(index).toContain('Cliffs &amp; tides');
  expect(index).toContain('Dedication');
  expect(index).toContain('href="chapter-3.xhtml">Start of text</a>');
  for (const [path, bytes] of Object.entries(files)) {
    if (path !== 'EPUB/nav.xhtml') expect(updated[path]).toEqual(bytes);
  }
  await page.getByLabel('Open book project file').setInputFiles(edited);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Shore notes' })).toHaveCount(4);
  await page.getByRole('button', { name: 'Book preview' }).click();
  await expect(links).toHaveText(['Dedication', 'Cliffs & tides']);
  await links.last().click();
  await expect(frame.getByRole('heading', { name: full })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('updated-contents.png') });
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await outline.getByRole('button', { name: 'Dedication', exact: true }).click();
  await settings.locator('summary').click();
  const privateLabel = 'For the crew (draft)';
  await label.fill(privateLabel);
  await settings.getByLabel('Include in contents').uncheck();
  await expect(settings).toContainText('project file keeps the hidden label');
  await outline.getByRole('button', { name: full, exact: true }).click();
  await label.clear();
  const restored = await download('Export EPUB with original layout', 'restored.epub');
  const restoredNav = strFromU8(unzipSync(await readFile(restored))['EPUB/nav.xhtml']);
  expect(restoredNav).not.toContain('Dedication');
  expect(restoredNav).not.toContain('Cliffs &amp; tides');
  expect(restoredNav).toContain(full);
  const rebuilt = await download('Export EPUB \u2193', 'rebuilt.epub');
  for (const path of [restored, rebuilt]) {
    const archive = unzipSync(await readFile(path));
    expect(strFromU8(archive['EPUB/chapter-2.xhtml'])).toContain('For the lighthouse keepers.');
    for (const entry of Object.values(archive)) expect(Buffer.from(entry).includes(privateLabel)).toBe(false);
  }
  const draft = await download('Save project file', 'hidden.fbook');
  await page.getByLabel('Open book project file').setInputFiles(draft);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Shore notes' })).toHaveCount(5);
  await outline.getByRole('button', { name: 'Dedication', exact: true }).click();
  await settings.locator('summary').click();
  await expect(settings.getByLabel('Include in contents')).not.toBeChecked();
  await settings.getByLabel('Include in contents').check();
  await expect(label).toHaveValue(privateLabel);
});

test('inserts a chapter title at the caret and retargets it without rewriting the label', async ({ page }) => {
  await page.goto('book-studio.html');
  const title = page.getByLabel('Section title', { exact: true });
  await title.fill('Survey');
  for (const name of ['Methods', 'Results']) {
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await title.fill(name);
  }
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Survey', exact: true }).click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.click();
  await page.keyboard.insertText('Read the ');
  const open = page.getByRole('button', { name: 'Link to chapter', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  const destination = dialog.getByLabel('Destination');
  const apply = dialog.getByRole('button', { name: 'Apply link' });
  await open.click();
  await destination.selectOption({ label: '2. Methods' });
  await apply.click();
  const link = writer.locator('a[href]');
  await expect(link).toHaveText('Methods');
  const first = (await link.getAttribute('href'))!;
  await link.click();
  await open.click();
  await expect(destination).toHaveValue(first.slice(1));
  await destination.selectOption({ label: '3. Results' });
  await apply.click();
  await expect(link).not.toHaveAttribute('href', first);
  await expect(writer).toHaveText('Read the Methods');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(link).toHaveAttribute('href', first);
});

function duplicateStationBookmarks() {
  const book = coastalNotesWithBrokenLinks();
  for (const section of book.sections.slice(0, 2)) {
    section.body = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [
      { type: 'html_anchor', attrs: { id: 'station' } }, { type: 'text', text: section.title + ' readings' },
    ] }] };
  }
  book.sections[2].body = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'See readings', marks: [{ type: 'link', attrs: { href: '#station' } }] },
  ] }] };
  return book;
}

test('omits ambiguous manuscript destinations from printed PDF links', async ({ page, context, browserName }, info) => {
  const book = duplicateStationBookmarks();
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'stations.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('North')).toBeVisible();
  await button('Page layout').click();
  const frame = page.frameLocator('iframe[title="Manuscript page layout"]');
  const link = frame.locator('[data-fountain-page] a').filter({ hasText: 'See readings' });
  await expect(link).toHaveAttribute('aria-disabled', 'true');
  await expect(link).not.toHaveAttribute('href');
  await button('Print / Save PDF').click();
  const review = page.getByRole('dialog', { name: 'Review before printing' });
  await expect(review).toContainText('multiple destinations');
  await review.getByRole('button', { name: 'Find link in South' }).click();
  await button('Link to chapter').click();
  await expect(page.getByRole('dialog')).toContainText('Several bookmarks');
  await button('Cancel').click();
  if (browserName !== 'chromium') return;
  await button('Page layout').click();
  await expect(link).toHaveAttribute('aria-disabled', 'true');
  const output = await context.newPage();
  try {
    await output.setContent(await frame.locator('html').evaluate(element => {
      const copy = element.cloneNode(true) as HTMLElement;
      copy.querySelector('base')?.remove();
      return '<!doctype html>' + copy.outerHTML;
    }));
    const bytes = await output.pdf({ preferCSSPageSize: true, path: info.outputPath('stations.pdf') });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes) });
    try {
      const pdf = await task.promise;
      const last = await pdf.getPage(pdf.numPages);
      expect((await last.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' ')).toContain('See readings');
      expect((await last.getAnnotations()).filter(annotation => annotation.subtype === 'Link')).toHaveLength(0);
      const contents = await pdf.getPage(2);
      expect((await contents.getAnnotations()).filter(annotation => annotation.dest).length).toBeGreaterThanOrEqual(3);
    } finally { await task.destroy(); }
  } finally { await output.close(); }
});

for (const location of ['heading', 'paragraph', 'quote', 'list', 'table'] as const)
test('repairs duplicate ' + location + ' bookmarks in an older project without guessing the intended link', async ({ page }, info) => {
  const kind = location === 'heading' ? 'heading' : 'paragraph';
  const book = duplicateStationBookmarks();
  if (kind === 'paragraph') for (const section of book.sections.slice(0, 2)) {
    const paragraph = { type: 'paragraph', content: section.body.content![0].content };
    const block = location === 'quote' ? { type: 'blockquote', content: [paragraph] }
      : location === 'list' ? { type: 'bullet_list', content: [{ type: 'list_item', content: [paragraph] }] }
      : location === 'table' ? { type: 'table', content: [{ type: 'table_row', content: [
        { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Station' }] }] },
        { type: 'table_cell', content: [paragraph] },
      ] }] } : paragraph;
    section.body = { type: 'doc', content: [block] };
  }
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'stations.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const check = button('Check links and images');
  await expect(button('North')).toBeVisible();
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const uncertain = preview.locator('section a').filter({ hasText: 'See readings' });
  await expect(uncertain).toHaveAttribute('aria-disabled', 'true');
  await expect(uncertain).not.toHaveAttribute('href');
  for (const name of ['Export EPUB ↓', 'Export Word document']) {
    await button(name).click();
    const review = page.getByRole('group', { name: 'Review these export changes' });
    await expect(review).toContainText('Ambiguous links are omitted');
    const pending = page.waitForEvent('download');
    await review.getByRole('button', { name: 'Download with these changes' }).click();
    const parts = unzipSync(await readFile(await (await pending).path()));
    const epub = name.includes('EPUB');
    const xml = strFromU8(parts[epub ? 'EPUB/chapter-4.xhtml' : 'word/document.xml']);
    expect(xml).toContain('See readings');
    expect(xml).not.toContain(epub ? '#station"' : 'w:anchor="station"');
    if (!epub) expect(xml).toContain('w:anchor="FountainChapter_');
    else expect(strFromU8(parts['EPUB/nav.xhtml'])).toContain('chapter-3.xhtml');
  }
  await check.click();
  await expect(button('Find link · See readings')).toBeVisible();
  await expect(button('Find ' + kind + ' · North readings')).toBeVisible();
  await button('Find ' + kind + ' · Central readings').click();
  await button('Link to chapter').click();
  if (info.project.name === 'chromium' && location === 'paragraph')
    await page.getByRole('dialog', { name: 'Link to chapter' }).screenshot({ path: info.outputPath('repair.png') });
  await button('Give this ' + kind + ' a new bookmark').click();
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const container = { heading: 'h2', paragraph: 'p', list: 'ul li p', quote: 'blockquote p', table: 'td:nth-child(2) p' }[location];
  const anchor = writer.locator(container + ' a[id]');
  await expect(anchor).toHaveCount(1);
  const id = await anchor.getAttribute('id');
  expect(id).not.toBe('station');
  await button('Undo').click();
  await expect(anchor).toHaveAttribute('id', 'station');
  await button('Redo').click();
  await expect(anchor).toHaveAttribute('id', id!);
  await check.click();
  await expect(page.getByText('No missing chapter links or blank image descriptions found.')).toBeVisible();
  await button('South').click();
  await expect(writer.locator('a[href]')).toHaveAttribute('href', '#station');
  await writer.locator('a[href]').click();
  await button('Link to chapter').click();
  const destination = page.getByRole('dialog').getByLabel('Destination');
  await expect(destination).toHaveValue('station');
  await destination.selectOption(id!);
  await button('Apply link').click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  const download = page.waitForEvent('download');
  await button('Export EPUB ↓').click();
  const files = unzipSync(await readFile(await (await download).path()));
  expect(strFromU8(files['EPUB/chapter-4.xhtml'])).toContain('chapter-3.xhtml#' + id);
  const exported = strFromU8(files['EPUB/chapter-3.xhtml']);
  expect(exported).toContain('id="' + id + '"');
  expect(await page.evaluate(({ exported, container, id }) => {
    const doc = new DOMParser().parseFromString(exported, 'application/xhtml+xml');
    return doc.querySelector(container + ' [id="' + id + '"]')?.parentElement?.textContent;
  }, { exported, container, id })).toContain('Central readings');
});

test('keeps copied heading links independent in the same manuscript', async ({ page, browserName }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Atlas.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Journey\n\nSee [the river](#river).\n\n## River\n\nHigh water.'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const links = writer.locator('a[href]');
  const anchors = writer.locator('h2 a[id]');
  const original = await anchors.first().getAttribute('id');
  const clipboard = await manuscriptClipboard(page, browserName, writer);
  await writer.locator('p').last().click();
  await page.keyboard.press('Control+a');
  await clipboard('Control+c');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await clipboard('Control+v');
  await expect(anchors).toHaveCount(2);
  const copy = await anchors.last().getAttribute('id');
  expect(copy).not.toBe(original);
  await expect(links.first()).toHaveAttribute('href', '#' + original);
  await expect(links.last()).toHaveAttribute('href', '#' + copy);
  await page.keyboard.press('Control+z');
  await expect(anchors).toHaveCount(1);
  await page.keyboard.press('Control+y');
  await expect(anchors.last()).toHaveAttribute('id', copy!);
  for (const key of ['Control+c', 'Control+x']) {
    await page.keyboard.press('Control+a');
    await clipboard(key);
    if (key === 'Control+x') await expect(anchors).toHaveCount(0);
    await clipboard('Control+v');
    await expect(anchors).toHaveCount(2);
    await expect(anchors.first()).toHaveAttribute('id', original!);
    await expect(anchors.last()).toHaveAttribute('id', copy!);
  }
  await writer.locator('p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+End');
  await clipboard('Control+c');
  await clipboard('Control+v');
  await expect(anchors).toHaveCount(2);
  await expect(anchors.first()).toHaveAttribute('id', original!);
  await expect(anchors.last()).toHaveAttribute('id', copy!);
  await page.keyboard.press('Control+a');
  await clipboard('Control+c');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await writer.click();
  await page.keyboard.press('Control+a');
  await clipboard('Control+v');
  await expect(anchors).toHaveCount(2);
  const ids = await anchors.evaluateAll(nodes => nodes.map(node => node.id));
  expect(new Set([original, copy, ...ids]).size).toBe(4);
  await expect(links.first()).toHaveAttribute('href', '#' + ids[0]);
  await expect(links.last()).toHaveAttribute('href', '#' + ids[1]);
});

test('recognises both heading and chapter links after splitting and merging the same heading', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Atlas.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Journey\n\nSee [the river](#river).\n\nChapter link here.\n\n## River\n\nHigh water.'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  const links = writer.locator('a[href]');
  const original = await links.first().getAttribute('href');
  await writer.locator('h2').click();
  await button('Start chapter with this paragraph').click();
  await button('Journey').click();
  await writer.locator('p').last().click();
  await page.keyboard.press('End');
  await button('Link to chapter').click();
  await dialog.getByLabel('Destination').selectOption({ label: '2. River' });
  await button('Apply link').click();
  const chapter = await links.nth(1).getAttribute('href');
  expect(chapter).not.toBe(original);
  await button('River').click();
  await button('Merge with previous chapter').click();
  await button('Merge chapters').click();
  await expect(writer.locator('h2 a[id]')).toHaveCount(2);
  for (const [index, href] of [original, chapter].entries()) {
    await links.nth(index).click();
    await button('Link to chapter').click();
    await expect(dialog.getByLabel('Destination')).toHaveValue(href!.slice(1));
    await expect(dialog.locator('optgroup option')).toHaveCount(1);
    await button('Apply link').click();
    await expect(links.nth(index)).toHaveAttribute('href', href!);
  }
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  const download = page.waitForEvent('download');
  await button('Export EPUB ↓').click();
  const files = unzipSync(await readFile(await (await download).path()));
  const body = strFromU8(files['EPUB/chapter-2.xhtml']);
  const targets = await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xhtml+xml');
    return Array.from(doc.querySelectorAll('a[href]'), link => {
      const url = new URL(link.getAttribute('href')!, 'https://example.org/chapter-2.xhtml');
      return [url.pathname, url.hash, doc.getElementById(url.hash.slice(1))?.closest('h2')?.textContent];
    });
  }, body);
  expect(targets).toEqual([['/chapter-2.xhtml', original, 'River'], ['/chapter-2.xhtml', chapter, 'River']]);
});

test('keeps heading bookmarks distinct when a deleted chapter is restored', async ({ page }) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'River.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Field notes\n\n## Winter\n\nFirst.\n\n# Appendix\n\n## Summer\n\nSecond.'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const options = page.getByRole('dialog', { name: 'Link to chapter' }).locator('optgroup[label="Bookmarked headings"] option');
  const bookmark = async (title: string) => {
    const heading = writer.locator('h2');
    await expect(heading).toHaveText(title);
    await heading.click();
    await button('Link to chapter').click();
    await expect(options).toHaveCount(0);
    await button('Bookmark this heading').click();
    const anchor = heading.locator('a[id]');
    await expect(anchor).toHaveCount(1);
    return anchor.getAttribute('id');
  };
  const winter = await bookmark('Winter');
  page.once('dialog', dialog => dialog.accept());
  await button('Delete section').click();
  await expect(button('Restore section')).toBeVisible();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  const summer = await bookmark('Summer');
  expect(summer).not.toBe(winter);
  await button('Restore section').click();
  await expect(writer.locator('h2')).toHaveText('Winter');
  await writer.locator('p').first().click();
  await button('Link to chapter').click();
  await expect(options).toHaveCount(2);
  await expect(options.first()).toHaveAttribute('value', winter!);
  await expect(options.last()).toHaveAttribute('value', summer!);
});

test('bookmarks a heading and links to it within and across chapters', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'River.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Field notes\n\nSee below.\n\n## Results\n\nFirst pass.\n\n## Results\n\nLast pass.\n\n# Appendix\n\nSee also.'),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const open = button('Link to chapter');
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  const heading = writer.locator('h2').last();
  await heading.click();
  await page.keyboard.press('End');
  await open.click();
  await button('Bookmark this heading').click();
  const anchor = heading.locator('a[id]');
  await expect(anchor).toHaveCount(1);
  const id = await anchor.getAttribute('id');
  await button('Undo').click();
  await expect(anchor).toHaveCount(0);
  await button('Redo').click();
  await expect(anchor).toHaveAttribute('id', id!);
  const insert = async (label: string) => {
    await writer.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' ');
    await open.click();
    await dialog.getByLabel('Destination').selectOption({ label: '1.3 ' + label + ' — Field notes' });
    await dialog.screenshot({ path: info.outputPath('heading-picker.png') });
    await button('Apply link').click();
    await expect(writer.locator('a[href]')).toHaveText(label);
    await expect(writer.locator('a[href]')).toHaveAttribute('href', '#' + id);
  };
  await insert('Results');
  await heading.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' revised');
  await button('Appendix').click();
  await insert('Results revised');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await button('Book preview').click();
  const preview = page.frameLocator('iframe[title="Manuscript reading preview"]');
  const links = preview.locator('main a[href="#' + id + '"]');
  await expect(links).toHaveText(['Results', 'Results revised']);
  await links.last().click();
  await expect(preview.locator('h2').filter({ hasText: 'Results revised' })).toBeInViewport();
  const download = page.waitForEvent('download');
  await button('Export EPUB ↓').click();
  const files = unzipSync(await readFile(await (await download).path()));
  expect(strFromU8(files['EPUB/chapter-3.xhtml'])).toContain('chapter-2.xhtml#' + id);
  expect(strFromU8(files['EPUB/chapter-2.xhtml'])).toContain('id="' + id + '"');
});

test('links selected words to a renamed and reordered chapter across preview, EPUB and Word', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('Tidal atlas');
  await page.getByLabel('Author', { exact: true }).fill('Field team');
  const title = page.getByLabel('Section title', { exact: true });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await title.fill('Methods');
  await writer.fill('See the readings');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await title.fill('Records');
  await writer.fill('Water level at dawn');
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  await outline.getByRole('button', { name: 'Methods', exact: true }).click();
  await writer.click();
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Link to chapter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Link to chapter' });
  await dialog.getByLabel('Destination').selectOption({ label: '2. Records' });
  await dialog.screenshot({ path: info.outputPath('chapter-picker.png') });
  await dialog.getByRole('button', { name: 'Apply link' }).click();
  const link = writer.locator('a[href]');
  await expect(link).toHaveText('See the readings');
  const href = (await link.getAttribute('href'))!;
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(link).toHaveAttribute('href', href);
  await outline.getByRole('button', { name: 'Records', exact: true }).click();
  await title.fill('Observations');
  await page.getByRole('button', { name: 'Move up' }).click();
  await expect(page.locator('.save-state')).toHaveText('Saved locally');
  await page.reload();
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const frame = page.frameLocator('iframe');
  await frame.getByRole('link', { name: 'See the readings' }).click();
  await expect(frame.locator(href).locator('..')).toContainText('Water level at dawn');
  await expect.poll(() => frame.locator('html').evaluate(root => root.ownerDocument.location.hash)).toBe(href);
  await page.getByRole('button', { name: 'Page layout', exact: true }).click();
  const printed = frame.locator('[data-fountain-page="4"] a').filter({ hasText: 'See the readings' });
  await printed.click();
  await expect(frame.locator('[data-fountain-page="3"]')).toBeInViewport();
  const publish = async (name: string) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    return readFile(await (await download).path());
  };
  const bytes = await publish('Export EPUB ↓');
  const epub = unzipSync(bytes);
  expect(strFromU8(epub['EPUB/chapter-3.xhtml']!)).toContain('href="chapter-2.xhtml' + href + '"');
  const destination = strFromU8(epub['EPUB/chapter-2.xhtml']!);
  expect(destination).toContain('id="' + href.slice(1) + '"');
  expect(destination).toContain('Observations');
  const word = unzipSync(await publish('Export Word document'));
  const xml = strFromU8(word['word/document.xml']!);
  const target = await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    const ref = [...doc.getElementsByTagNameNS('*', 'hyperlink')].find(a => a.textContent === 'See the readings');
    const id = ref?.getAttribute('w:anchor');
    return [...doc.getElementsByTagNameNS('*', 'bookmarkStart')].find(a => a.getAttribute('w:name') === id)?.parentElement?.textContent;
  }, xml);
  expect(target).toContain('Observations');
  await chooseEPUB(page, 'atlas.epub', bytes);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' }).getByRole('button', { name: 'Tidal atlas' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Book preview', exact: true }).click();
  const reopened = frame.getByRole('link', { name: 'See the readings' });
  await expect(reopened).toHaveAttribute('href', /^#epub-bookmark-/u);
  await reopened.click();
  const targetId = (await reopened.getAttribute('href'))!.slice(1);
  expect(await frame.locator('html').evaluate((root, id) =>
    root.ownerDocument.getElementById(id)?.closest('section')?.textContent, targetId)).toContain('Water level at dawn');
});

test('write, rearrange, resume and publish a local manuscript', async ({ page, browserName }, info) => {
  test.setTimeout(90000);
  await page.goto('book-studio.html');
  await page.getByLabel('Book title', { exact: true }).fill('The Tidal Atlas');
  await page.getByLabel('Author', { exact: true }).fill('Ada Vale');
  await page.getByLabel('Description').fill('Field notes from the coast.');
  const title = page.getByRole('textbox', { name: 'Section title' });
  const body = page.locator('.sheet [contenteditable="true"]').first();
  await title.fill('Reading the tide');
  await body.click();
  await page.keyboard.type('The water rises against the harbour wall.');
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(body.locator('strong, b').first()).toContainText('harbour wall');
  await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
  await title.fill('At the jetty');
  await body.click();
  await page.keyboard.type('We marked the line in chalk.');
  await page.getByRole('button', { name: 'Move up' }).click();
  await page.getByRole('button', { name: 'Add front matter' }).click();
  await title.fill('Preface');
  await body.click();
  await page.keyboard.type('For the harbour keeper.');
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'At the jetty', exact: true }).click();
  await expect(body).toContainText('line in chalk');
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(body).toContainText('line in chalk');
  await page.screenshot({ path: info.outputPath('writing.png') });
  await page.getByRole('button', { name: 'Book preview' }).click();
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('navigation').getByRole('link')).toHaveText([
    'Preface',
    'At the jetty',
    'Reading the tide',
  ]);
  await frame.getByRole('link', { name: 'Reading the tide' }).click();
  await expect(frame.getByText('The water rises against the harbour wall.')).toBeInViewport();
  if (browserName === 'chromium') {
    const print = await page.context().newPage();
    await print.goto((await page.locator('iframe').getAttribute('src'))!);
    await print.pdf({ path: info.outputPath('manuscript.pdf'), preferCSSPageSize: true });
    await print.close();
  }
  const download = async (action: string, extension: string) => {
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: action, exact: true }).click();
    const file = await event;
    const path = info.outputPath('manuscript.' + extension);
    await file.saveAs(path);
    return path;
  };
  const epub = unzipSync(await readFile(await download('Export EPUB ↓', 'epub')));
  const opf = strFromU8(epub['EPUB/package.opf']);
  expect(opf).toContain('Ada Vale');
  expect(opf).toContain('Field notes from the coast.');
  const nav = strFromU8(epub['EPUB/nav.xhtml']);
  expect(nav.indexOf('At the jetty')).toBeLessThan(nav.indexOf('Reading the tide'));
  const destinations = await page.evaluate((xml) => {
    const ops = 'http://www.idpf.org/2007/ops';
    const doc = new DOMParser().parseFromString(xml, 'application/xhtml+xml');
    const links = Array.from(doc.getElementsByTagName('a'));
    return {
      contents: links.find(a => a.getAttributeNS(ops, 'type') === 'toc')?.getAttribute('href'),
      firstChapter: links.find(a => a.getAttributeNS(ops, 'type') === 'bodymatter')?.getAttribute('href'),
      chapterLink: links.find(a => a.textContent === 'At the jetty')?.getAttribute('href'),
      tocType: doc.getElementById('toc')?.getAttributeNS(ops, 'type'),
    };
  }, nav);
  expect(destinations.contents).toBe('nav.xhtml#toc');
  expect(destinations.tocType).toBe('toc');
  expect(destinations.firstChapter).toBe(destinations.chapterLink);
  expect(strFromU8(epub['EPUB/' + destinations.firstChapter])).toContain('We marked the line in chalk.');
  const word = unzipSync(await readFile(await download('Export Word document', 'docx')));
  expect(strFromU8(word['word/document.xml'])).toContain('The water rises against the harbour wall.');
  expect(strFromU8(word['word/document.xml'])).toContain('w:pageBreakBefore');
  const project = await download('Save project file', 'fbook');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'New manuscript' }).click();
  await expect(title).toHaveValue('Chapter 1');
  await page.getByLabel('Open book project file').setInputFiles(project);
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue('The Tidal Atlas');
  await page.getByRole('navigation', { name: 'Manuscript sections' }).getByRole('button', { name: 'Reading the tide', exact: true }).click();
  await expect(body).toContainText('harbour wall');
});

test('navigates the quick guide on desktop and mobile without changing the draft', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await writer.fill('Arrival at the lighthouse.');
  const guide = page.getByRole('button', { name: 'Quick guide' });
  const dialog = page.getByRole('dialog', { name: 'Using Book Studio' });
  await guide.click();
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await dialog.screenshot({ path: info.outputPath('studio-guide.png') });
  await page.keyboard.press('Escape');
  await expect(guide).toBeFocused();
  await guide.click();
  await dialog.getByRole('button', { name: 'Library and backups' }).click();
  const close = page.getByRole('region', { name: 'Manuscript library' }).getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeFocused();
  await close.click();
  await guide.click();
  await dialog.getByRole('button', { name: 'Page layout' }).click();
  await expect(page.getByRole('button', { name: 'Page layout', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.setViewportSize({ width: 375, height: 720 });
  await page.getByText('Book details', { exact: true }).click();
  await guide.click();
  await expect(dialog).toBeInViewport();
  await expect.poll(() => dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath('studio-guide-mobile.png') });
  await dialog.getByRole('button', { name: 'Book details' }).click();
  await expect(page.getByLabel('Book title', { exact: true })).toBeFocused();
  await guide.click();
  await dialog.getByRole('button', { name: 'Publishing tools' }).click();
  const check = page.getByRole('button', { name: 'Check links and images' });
  await expect(check).toBeFocused();
  await expect(check).toBeInViewport();
  await expect(writer).toHaveText('Arrival at the lighthouse.');
});

test('cleans a stray space while preserving emoji and script controls in the same selection', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const text = 'ID\u200b42 👩\u200d💻 می\u200cروم \u1820\u180e\u1820 \ufeffkey';
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Authors.txt', mimeType: 'text/plain', buffer: Buffer.from(text),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toHaveJSProperty('textContent', text);
  await selectRun(writer, '', text, '');
  await page.getByRole('button', { name: 'Inspect text', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Inspect manuscript text' });
  await dialog.getByLabel('Remove zero-width spaces (U+200B)').check();
  const joiners = dialog.getByLabel('Remove zero-width joiners (U+200D)');
  await expect(joiners).not.toBeChecked();
  await expect(dialog.getByLabel('Remove zero-width non-joiners (U+200C)')).not.toBeChecked();
  await expect(dialog.getByLabel('Remove Mongolian vowel separators (U+180E)')).not.toBeChecked();
  await expect(dialog.getByLabel('Remove byte order marks (U+FEFF)')).not.toBeChecked();
  await dialog.locator('fieldset').screenshot({ path: info.outputPath('selective-cleanup.png') });
  const preview = dialog.getByRole('button', { name: 'Preview cleanup' });
  await preview.click();
  const apply = dialog.getByRole('button', { name: 'Apply reviewed cleanup' });
  await expect(apply).toBeEnabled();
  await joiners.check();
  await expect(apply).toHaveCount(0);
  await joiners.uncheck();
  await preview.click();
  await apply.click();
  await dialog.getByRole('button', { name: 'Back to writing' }).click();
  await expect(writer).toHaveJSProperty('textContent', text.replace('\u200b', ''));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(writer).toHaveJSProperty('textContent', text);
});

test('reviews a backward selection across EPUB styles and undoes cleanup together', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'mixed.epub', makeEPUB({
    extraMarkup: '<p>Read A\u200b<strong>B\u00a0</strong><em>C\u200bD</em> today.</p>',
  }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const line = writer.locator('p').filter({ hasText: 'Read A' });
  const original = 'Read A\u200bB\u00a0C\u200bD today.';
  await expect(line).toHaveText(original);
  await line.click();
  await line.evaluate(p => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const start = walker.nextNode()!;
    const end = p.querySelector('em')!.firstChild!;
    getSelection()!.setBaseAndExtent(end, 3, start, 5);
  });
  // Firefox converts NBSP to a space in Selection.toString(). Read the selected nodes.
  await expect.poll(() => page.evaluate(() => getSelection()?.getRangeAt(0).cloneContents().textContent)).toBe('A\u200bB\u00a0C\u200bD');
  await page.getByRole('button', { name: 'Inspect text', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Inspect manuscript text' });
  await expect(dialog).toContainText('ZERO WIDTH SPACE');
  await dialog.getByLabel('Remove zero-width spaces (U+200B)').check();
  await dialog.getByLabel('Replace NBSP with space').check();
  await dialog.getByRole('button', { name: 'Preview cleanup' }).click();
  const preview = dialog.getByRole('region', { name: 'Cleanup preview' });
  await expect(preview.locator(':scope > div > pre').first()).toContainText('U+00A0');
  await expect(preview.locator(':scope > div > pre').last()).toHaveText('AB·CD');
  await dialog.screenshot({ path: info.outputPath('mixed-cleanup.png') });
  await dialog.getByRole('button', { name: 'Apply reviewed cleanup' }).click();
  await dialog.getByRole('button', { name: 'Back to writing' }).click();
  await expect(writer).toBeFocused();
  await expect(line).toHaveText('Read AB CD today.');
  await expect(line.locator('strong')).toHaveJSProperty('textContent', 'B ');
  await expect(line.locator('em')).toHaveText('CD');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(line).toHaveJSProperty('textContent', original);
});

test('finds a direction override after ordinary spaces fill the inspector list', async ({ page }) => {
  await page.goto('book-studio.html');
  const passage = 'word '.repeat(51) + '🌱\u202e123';
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Passage.txt', mimeType: 'text/plain', buffer: Buffer.from(passage),
  });
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toHaveJSProperty('textContent', passage);
  await selectRun(writer, '', passage, '');
  await page.getByRole('button', { name: 'Inspect text', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Inspect manuscript text' });
  await expect(dialog).toContainText('52 invisible characters found; 1 warning.');
  await expect(dialog.getByRole('listitem')).toContainText('U+202E · UTF-16 offset 257');
  await dialog.getByLabel('Remove bidi controls').check();
  await dialog.getByRole('button', { name: 'Preview cleanup' }).click();
  await expect(dialog.getByRole('region', { name: 'Cleanup preview' })).toContainText('⟦U+202E RLO⟧123');
  await page.keyboard.press('Escape');
  await expect(writer).toBeFocused();
  await expect(writer).toHaveJSProperty('textContent', passage);
});

test('inspects imported hidden characters and undoes reviewed manuscript cleanup', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const raw = 'Part\u200bOne', original = 'Read ' + raw + ' today.';
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Opening.txt', mimeType: 'text/plain', buffer: Buffer.from(original),
  });
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toHaveText(original);
  await selectRun(editor, 'Read ', raw, ' today.');
  const inspect = page.getByRole('button', { name: 'Inspect text', exact: true });
  await inspect.click();
  const dialog = page.getByRole('dialog', { name: 'Inspect manuscript text' });
  await expect(dialog).toContainText('ZERO WIDTH SPACE');
  await dialog.getByRole('button', { name: 'Show invisibles' }).click();
  await dialog.getByLabel('Remove zero-width spaces (U+200B)').check();
  await dialog.getByRole('button', { name: 'Preview cleanup' }).click();
  const preview = dialog.getByRole('region', { name: 'Cleanup preview' });
  await expect(preview.locator(':scope > div > pre')).toHaveText(['Part⟦U+200B ZWSP⟧One', 'PartOne']);
  const apply = dialog.getByRole('button', { name: 'Apply reviewed cleanup' });
  await expect(apply).toBeInViewport({ ratio: 0.99 });
  await dialog.screenshot({ path: info.outputPath('review.png') });
  if (info.project.name === 'chromium') {
    await page.setViewportSize({ width: 375, height: 740 });
    await expect(dialog).toBeInViewport({ ratio: 0.99 });
    await expect(apply).toBeInViewport({ ratio: 0.99 });
    await dialog.screenshot({ path: info.outputPath('narrow.png') });
  }
  await apply.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Reviewed cleanup applied.');
  await expect(dialog.getByRole('button', { name: 'Preview cleanup' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Back to writing' }).click();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveText('Read PartOne today.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toHaveText(original);
  await expect(editor.locator('[data-fountain-invisible="zero-width-space"]')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(saved.sections[0].body.content[0].content).toEqual([{ type: 'text', text: original }]);
  await inspect.click();
  await dialog.getByRole('button', { name: 'Hide invisibles' }).click();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor).toHaveText('Read PartOne today.');
});

test('reviews hidden characters across EPUB chapters without removing intentional joiners', async ({ page }, info) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'invisible.epub', makeEPUB({
    extraMarkup: '<p>Before\u200bAfter and 👩\u200d💻.</p>',
    extraMethodMarkup: '<p>Keep\u200bHere.</p>',
  }));
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText('Before\u200bAfter');
  await page.getByRole('button', { name: 'Find in book', exact: true }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  const mode = search.getByLabel('Hidden characters', { exact: true });
  await search.getByLabel('Search manuscript').fill('Before');
  await search.getByLabel('Whole words').check();
  await mode.check();
  const choices = search.getByRole('combobox', { name: 'Hidden character' });
  await expect(choices).toContainText('U+200B · ZERO WIDTH SPACE (2)');
  await expect(choices).toContainText('U+200D · ZERO WIDTH JOINER (1)');
  await choices.selectOption('\u200b');
  await expect(search.getByRole('status')).toHaveText('2 matches');
  await search.getByRole('button', { name: 'Browse matches' }).click();
  const passages = page.getByRole('dialog', { name: 'Browse matches' });
  await expect(passages.locator('mark')).toHaveText('⟦ZWSP⟧');
  await passages.getByRole('button', { name: 'Next' }).click();
  await expect(passages.getByRole('list')).toContainText('Keep⟦ZWSP⟧Here.');
  await passages.getByRole('button', { name: 'Close' }).click();
  await expect(search.getByRole('status')).toHaveText('2 matches');
  await search.getByRole('button', { name: 'Next book match' }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('\u200b');
  await page.keyboard.press('F3');
  await expect(writer).toContainText('Keep\u200bHere.');
  await expect(search.getByRole('status')).toHaveText('2 of 2');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  const review = page.getByRole('dialog', { name: 'Replace in book' });
  await review.getByRole('button', { name: 'Review changes' }).click();
  await expect(review.locator('mark')).toHaveText(['⟦ZWSP⟧', '⟦ZWSP⟧']);
  await expect(review).toContainText('👩⟦ZWJ⟧💻');
  const proposed = review.getByRole('group', { name: 'Proposed text in Observations' });
  await expect(proposed.locator('p')).toHaveText('BeforeAfter and 👩⟦ZWJ⟧💻.');
  await expect(proposed.getByRole('img', { name: 'Deletion point' })).toBeVisible();
  await review.getByLabel('Include Method', { exact: true }).uncheck();
  await review.screenshot({ path: info.outputPath('hidden-review.png') });
  await review.getByRole('button', { name: 'Delete matches' }).click();
  await expect(search.getByRole('status')).toHaveText('1 match');
  await expect(choices).toContainText('ZERO WIDTH SPACE (1)');
  await expect(writer).toContainText('Keep\u200bHere.');
  await mode.uncheck();
  await expect(search.getByLabel('Search manuscript')).toHaveValue('Before');
  await expect(search.getByLabel('Whole words')).toBeChecked();
  await search.getByLabel('Whole words').uncheck();
  await search.getByRole('button', { name: 'Next book match' }).click();
  await expect(writer).toContainText('BeforeAfter and 👩\u200d💻.');
  await search.getByRole('button', { name: 'Undo replacements' }).click();
  await expect(writer).toContainText('Before\u200bAfter and 👩\u200d💻.');
  await mode.check();
  await expect(choices).toContainText('ZERO WIDTH SPACE (2)');
});

test('keeps an empty language span and linked text after EPUB inspector cleanup', async ({ page }, info) => {
  const passage = '<p>Badge <strong>A</strong><span lang="en">&#8203;</span>' +
    '<a href="https://example.org/field">B</a> 👩&#x200d;💻 می&#x200c;روم.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'badge.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  const line = writer.locator('p').filter({ hasText: 'Badge A' });
  await line.click();
  await line.evaluate(p => getSelection()!.setBaseAndExtent(p, 0, p, p.childNodes.length));
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toContain('A\u200bB');
  await page.getByRole('button', { name: 'Inspect text', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Inspect manuscript text' });
  await dialog.getByLabel('Remove zero-width spaces (U+200B)').check();
  await dialog.getByRole('button', { name: 'Preview cleanup' }).click();
  await dialog.getByRole('button', { name: 'Apply reviewed cleanup' }).click();
  await dialog.getByRole('button', { name: 'Back to writing' }).click();
  const clean = 'Badge AB 👩\u200d💻 می\u200cروم.';
  await expect(line).toHaveText(clean);
  const file = info.outputPath('badge-revised.epub');
  const download = page.waitForEvent('download', { timeout: 10000 });
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await (await download).saveAs(file);
  const output = unzipSync(await readFile(file));
  for (const [name, bytes] of Object.entries(unzipSync(source))) {
    if (name === firstChapter) expect(strFromU8(output[name])).toBe(strFromU8(bytes)
      .replace(passage, passage.replace('&#8203;', '')));
    else expect(output[name]).toEqual(bytes);
  }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  await expect(line).toHaveText(clean);
  await expect(line.locator('strong')).toHaveText('A');
  await expect(line.locator('a[href="https://example.org/field"]')).toHaveText('B');
  await line.screenshot({ path: info.outputPath('badge.png') });
});

test('exports reviewed hidden character removals in the original EPUB and reopens the publisher styles', async ({ page }, info) => {
  const passage = '<p><span class="lead">North&#8203;wind</span> &#38; <!--keep--><span class="tail">South&#x200B;wind</span> 👩&#x200D;💻.</p>';
  const source = makeEPUB({ extraMarkup: passage });
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'wind.epub', source);
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(writer).toContainText('North\u200bwind & South\u200bwind 👩\u200d💻.');
  await page.getByRole('button', { name: 'Find in book' }).click();
  const search = page.getByRole('search', { name: 'Find in book' });
  await search.getByLabel('Hidden characters', { exact: true }).check();
  await search.getByRole('combobox').selectOption('\u200b');
  await search.getByRole('button', { name: 'Replace in book…' }).click();
  const review = page.getByRole('dialog', { name: 'Replace in book' });
  await review.getByRole('button', { name: 'Review changes' }).click();
  await expect(review).toContainText('Delete 2 matches across 1 section?');
  await review.getByRole('button', { name: 'Delete matches' }).click();
  const clean = 'Northwind & Southwind 👩\u200d💻.';
  await expect(writer).toContainText(clean);
  await search.getByRole('button', { name: 'Close book search' }).click();
  const file = info.outputPath('wind-edited.epub');
  const download = page.waitForEvent('download', { timeout: 10000 });
  await page.getByRole('button', { name: 'Export EPUB with original layout' }).click();
  await (await download).saveAs(file);
  const output = unzipSync(await readFile(file));
  for (const [name, bytes] of Object.entries(unzipSync(source))) {
    if (name === firstChapter) expect(strFromU8(output[name])).toBe(strFromU8(bytes)
      .replace(passage, passage.replace('&#8203;', '').replace('&#x200B;', '')));
    else expect(output[name]).toEqual(bytes);
  }
  await page.getByLabel('Open book project file').setInputFiles(file);
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  const paragraph = writer.locator('p').filter({ hasText: 'Northwind' });
  await expect(paragraph).toHaveText(clean);
  await paragraph.screenshot({ path: info.outputPath('reopened.png') });
});

test('Book Studio selects a hidden NUL before EPUB download and exports the correction', async ({ page }, info) => {
  const book: Book = {
    format: 'fountain-book', version: 1, id: 'xml-sample', title: 'Coast', author: 'Team', language: 'en', description: '',
    sections: ['East', 'West'].map((title, index) => ({
      id: title.toLowerCase(), kind: 'chapter', title,
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: index ? 'Before \ud83c\udf31A\0B after.' : 'First' }] }] },
    })),
  };
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'sample.fbook', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(book)),
  });
  await expect(page.getByLabel('Book title', { exact: true })).toHaveValue(book.title);
  const publish = page.getByRole('button', { name: 'Export EPUB \u2193', exact: true });
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await publish.press('Enter');
  const find = page.getByRole('button', { name: 'Find character \u00b7 U+0000' });
  await expect(find).toBeVisible();
  await find.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('review.png') });
  expect(downloads).toEqual([]);
  await find.click();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toBeFocused();
  await page.keyboard.insertText(' & ');
  await expect(editor).toContainText('Before \ud83c\udf31A & B after.');
  await expect(find).toBeHidden();
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const files = unzipSync(await readFile(await file.path()));
  expect(strFromU8(files['EPUB/chapter-3.xhtml']!)).toContain('Before \ud83c\udf31A &amp; B after.');
  expect(downloads).toHaveLength(1);
});

test('original layout locates an unsupported character in a later chapter and preserves the corrected XHTML', async ({ page }) => {
  await page.goto('book-studio.html');
  await chooseEPUB(page, 'study.epub', makeEPUB({ layout: '<dc:creator>Field team</dc:creator>' }));
  await expect(page.getByLabel('Author', { exact: true })).toHaveValue('Field team');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save project file' }).click();
  const project = await readFile(await (await saved).path(), 'utf8');
  expect(project).toContain('The readings are ready for review.');
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'study.fbook', mimeType: 'application/json',
    buffer: Buffer.from(project.replace('The readings are ready', 'The readings are re\\u0000dy')),
  });
  await expect(page.getByRole('navigation', { name: 'Open manuscripts' })
    .getByRole('button', { name: 'Creek discharge field report' })).toHaveCount(2);
  const publish = page.getByRole('button', { name: 'Export EPUB with original layout', exact: true });
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await publish.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'U+0000' })).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await expect(editor).toBeFocused();
  expect(downloads).toEqual([]);
  await page.keyboard.insertText('a');
  await expect(editor).toContainText('The readings are ready for review.');
  const [file] = await Promise.all([page.waitForEvent('download'), publish.press('Enter')]);
  const files = unzipSync(await readFile(await file.path()));
  expect(strFromU8(files[secondChapter]!)).toContain('<p>The readings are ready for review.</p>');
  expect(downloads).toHaveLength(1);
});

test('checks worksheet differences without replacing the saved Word plot', async ({ page }, info) => {
  const kit = composeExtensions([CoreExtension, BarChartExtension]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins });
  expect(insertBarChart(editor, 'Monthly change', [['April', -4], ['May', 17]])).toBe(true);
  const doc = unzipSync(exportDOCX(editor.state.doc).bytes);
  const path = 'word/embeddings/chart1.xlsx';
  const sheet = 'xl/worksheets/sheet1.xml';
  const parts = unzipSync(doc[path]!);
  const original = strFromU8(parts[sheet]!);
  expect(original).toContain('<c r="B3"><v>17</v></c>');
  function file(name: string, value: string) {
    const workbook = zipSync({ ...parts, [sheet]: strToU8(original.replace('<v>17</v>', value)) });
    const buffer = Buffer.from(zipSync({ ...doc, [path]: workbook }));
    return { name, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer };
  }
  const changed = file('Changed.docx', '<v>23</v>');
  const message = 'The plot shows 17 but worksheet cell B3 contains 23.';
  await page.goto('book-studio.html');
  await page.getByLabel('Open book project file').setInputFiles(changed);
  await page.locator('.import-notes > summary').click();
  await page.locator('.import-notes').getByText('Changed.docx').click();
  await expect(page.locator('.import-notes')).toContainText(message);
  await expect(page.locator('[data-fountain-chart-plot]').first().getByText('May \u00b7 17', { exact: true })).toHaveCount(1);
  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents', { exact: true });
  await input.setInputFiles(changed);
  await expect(page.getByText(message, { exact: false }).first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download chart1.xlsx' }).click();
  const saved = info.outputPath('original.xlsx');
  await (await download).saveAs(saved);
  expect((await readFile(saved)).equals(Buffer.from(unzipSync(changed.buffer)[path]!))).toBe(true);
  await input.setInputFiles(file('Formula.docx', '<f>20+3</f><v>23</v>'));
  const formula = page.getByRole('region', { name: 'Conversion workspace: Formula.docx', exact: true });
  await expect(formula.locator('[data-fountain-chart-plot]').first()).toContainText('May');
  await expect(formula).not.toContainText('chart-worksheet-mismatch');
});
