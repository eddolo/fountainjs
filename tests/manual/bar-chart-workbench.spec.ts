import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

test('edits chart data in the public editor and exports the same data and plot', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  const chart = demo.locator('figure[data-fountain-chart="bar"]');
  const plot = chart.locator('[data-fountain-chart-plot]');
  await expect(plot).toContainText('Tuesday · -4');
  const value = chart.getByRole('row').nth(2).getByRole('cell').nth(1).locator('p');
  await value.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('-16');
  await expect(plot).toContainText('Tuesday · -16');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(plot).toContainText('Tuesday · -4');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(plot).toContainText('Tuesday · -16');
  await demo.getByRole('button', { name: 'html', exact: true }).click();
  await expect(demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' })).toContainText('Tuesday · -16');
  await chart.screenshot({ path: info.outputPath('edited-bar-chart.png') });
  const exported = await demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' }).innerText();
  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents');
  await input.setInputFiles({ name: 'review.html', mimeType: 'text/html', buffer: Buffer.from(exported) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: review.html', exact: true });
  const imported = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(imported.locator('[data-fountain-chart-plot]')).toContainText('Tuesday · -16');
  await workspace.getByRole('combobox', { name: 'Export format', exact: true }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip', exact: true }).click();
  await expect(workspace.getByText(/Word stores the chart data in an embedded Excel workbook/).first()).toBeVisible();
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const file = info.outputPath('from-editor.docx');
  await (await pending).saveAs(file);
  const xml = strFromU8(unzipSync(await readFile(file))['word/document.xml']);
  expect(xml).toContain('Change in weekly orders');
  expect(xml).toContain('Tuesday');
  const parts = unzipSync(await readFile(file));
  expect(strFromU8(parts['word/charts/chart1.xml'])).toContain('<c:barChart>');
  const workbook = unzipSync(parts['word/embeddings/chart1.xlsx']);
  expect(strFromU8(workbook['xl/worksheets/sheet1.xml'])).toContain('<c r="B3"><v>-16</v></c>');
  await input.setInputFiles({ name: 'reopened.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await readFile(file) });
  const reopened = page.getByRole('region', { name: 'Conversion workspace: reopened.docx', exact: true })
    .getByRole('textbox', { name: 'Imported document editor' });
  await expect(reopened.locator('[data-fountain-chart-plot]')).toContainText('Tuesday · -16');
  await expect(reopened.locator('table')).toHaveCount(1);
  await expect(reopened.getByRole('row').filter({ hasText: 'Tuesday' }).getByRole('cell').last()).toHaveText('-16');
});

test('plots an existing editable table, updates a value, and returns to the table', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: '▦ Table', exact: true }).click();
  const table = demo.locator('[contenteditable=true] table').last();
  const cells = table.locator('tr').filter({ has: page.locator('td') }).locator('td p');
  for (const [index, value] of ['Apples', '12', 'Pears', '9'].entries()) {
    await cells.nth(index).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.insertText(value);
  }
  await demo.getByRole('button', { name: 'Chart this table' }).click();
  const plot = demo.locator('[data-fountain-chart-plot]');
  await expect(plot).toContainText('Apples · 12');
  await expect(plot).toContainText('Pears · 9');
  await page.keyboard.press('End');
  await page.keyboard.insertText('0');
  await expect(plot).toContainText('Pears · 90');
  await plot.screenshot({ path: info.outputPath('plotted-table.png') });
  await demo.getByRole('button', { name: 'Keep as table' }).click();
  await expect(plot).toHaveCount(0);
  await expect(cells.last()).toHaveText('90');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(plot).toContainText('Pears · 90');
});

test('downloads chart images with the edited labels and signed bars', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  const value = demo.locator('[data-fountain-chart-source] tr').nth(2).locator('td p').last();
  await value.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('-24');
  const controls = demo.getByRole('group', { name: 'Chart export' });
  for (const format of ['svg', 'png', 'jpeg', 'webp']) {
    await controls.getByRole('combobox', { name: 'Chart image format' }).selectOption(format);
    const supported = format !== 'webp' || await page.evaluate(() =>
      document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'));
    if (!supported) {
      await controls.getByRole('button').click();
      await expect(controls.getByRole('status')).toContainText('cannot export WEBP');
      continue;
    }
    const pending = page.waitForEvent('download');
    await controls.getByRole('button').click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe('chart.' + format);
    const path = info.outputPath(download.suggestedFilename());
    await download.saveAs(path);
    const file = await readFile(path);
    if (format === 'svg') expect(file.toString()).toContain('Tuesday · -24');
    if (format === 'png') expect(file.subarray(1, 4).toString()).toBe('PNG');
    if (format === 'jpeg') expect(file.readUInt16BE(0)).toBe(0xffd8);
    if (format === 'webp') expect(file.subarray(8, 12).toString()).toBe('WEBP');
    const colors = await page.evaluate(async data => {
      const img = new Image();
      img.src = data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return [[120, 85], [700, 85], [120, 136], [700, 136]].map(([x,y]) => ctx.getImageData(x, y, 1, 1).data[0]);
    }, 'data:image/' + (format === 'svg' ? 'svg+xml' : format) + ';base64,' + file.toString('base64'));
    // Monday's positive bar is right of zero and Tuesday's negative bar is left.
    expect(colors[0]).toBeGreaterThan(210);
    expect(colors[1]).toBeLessThan(105);
    expect(colors[2]).toBeLessThan(105);
    expect(colors[3]).toBeGreaterThan(210);
  }
});

test('keeps positive and negative columns on opposite sides of zero through a Word export', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await demo.getByRole('combobox', { name: 'Chart type' }).selectOption('column');
  const chart = demo.locator('figure[data-fountain-chart="column"]');
  const plot = chart.locator('[data-fountain-chart-plot]');
  await expect(plot).toContainText('Tuesday · -4');
  await demo.getByText('Chart axes', { exact: true }).click();
  await expect(plot.locator('[data-axis-tick="5"]')).toBeVisible();
  await demo.getByLabel('Category axis').fill('Delivery day');
  await demo.getByLabel('Value axis').fill('Net orders');
  await demo.getByLabel('Minimum', { exact: true }).fill('20');
  await demo.getByLabel('Maximum', { exact: true }).fill('10');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  await expect(chart).not.toHaveAttribute('data-axis-min', '20');
  expect(await demo.getByLabel('Maximum', { exact: true }).evaluate(input => (input as HTMLInputElement).validity.customError)).toBe(true);
  await demo.getByLabel('Minimum', { exact: true }).fill('-20');
  await demo.getByLabel('Maximum', { exact: true }).fill('20');
  await demo.getByLabel('Tick interval').fill('10');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  await expect(plot).toContainText('Value range: -20 to 20');
  await expect(plot.getByText('Delivery day', { exact: true })).toBeVisible();
  await expect(plot.getByText('Net orders', { exact: true })).toBeVisible();
  const graph = plot.getByRole('img').locator('div[dir="ltr"]').first();
  const ticks = graph.locator('[data-axis-tick]');
  await expect(ticks).toHaveText(['-20', '-10', '0', '10', '20']);
  const tickBoxes = await ticks.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
  expect(tickBoxes[0] - tickBoxes[1]).toBeCloseTo(tickBoxes[2] - tickBoxes[3], 0);
  const geometry = await graph.locator(':scope > span').evaluateAll(elements =>
    elements.map(element => {
      const { x, y, width, height, bottom } = element.getBoundingClientRect();
      return { x, y, width, height, bottom };
    }));
  const [axis, monday, tuesday, wednesday] = geometry;
  const box = await graph.boundingBox();
  expect((axis.y - box!.y) / box!.height).toBeCloseTo(0.5, 1);
  expect(monday.height / box!.height).toBeCloseTo(0.3, 1);
  expect(geometry).toHaveLength(4);
  expect(monday.bottom).toBeCloseTo(axis.y, 0);
  expect(tuesday.y).toBeCloseTo(axis.y, 0);
  expect(wednesday.bottom).toBeCloseTo(axis.y, 0);
  expect(tuesday.x).toBeGreaterThan(monday.x + monday.width);
  expect(monday.height / tuesday.height).toBeCloseTo(3, 1);
  await chart.screenshot({ path: info.outputPath('editor-columns.png') });
  await demo.getByLabel('Chart image format').selectOption('svg');
  const imageDownload = page.waitForEvent('download');
  await demo.getByRole('button', { name: 'Download chart' }).click();
  const svgFile = info.outputPath('axis-ticks.svg');
  await (await imageDownload).saveAs(svgFile);
  const svg = await readFile(svgFile, 'utf8');
  expect([...svg.matchAll(/text-anchor="end">(-?\d+)<\/text>/g)].map(match => match[1]))
    .toEqual(['-20', '-10', '0', '10', '20']);


  await demo.getByRole('button', { name: 'html', exact: true }).click();
  const html = await demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' }).innerText();
  await demo.getByRole('button', { name: 'Use automatic scale' }).click();
  await expect(chart).not.toHaveAttribute('data-axis-min');
  await expect(chart).not.toHaveAttribute('data-axis-max');
  await expect(chart).not.toHaveAttribute('data-axis-interval');
  await expect(graph.locator('[data-axis-tick="5"]')).toBeVisible();
  const autoGeometry = await graph.locator(':scope > span').evaluateAll(markers => markers.map(marker => marker.getBoundingClientRect().height));
  const autoBox = await graph.boundingBox();
  expect(autoGeometry[1] / autoBox!.height).toBeCloseTo(12 / 16, 1);
  expect(autoGeometry[2] / autoBox!.height).toBeCloseTo(4 / 16, 1);
  await chart.screenshot({ path: info.outputPath('weekly-orders-auto.png') });

  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents');
  await input.setInputFiles({ name: 'orders.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: orders.html', exact: true });
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip' }).click();
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const wordFile = info.outputPath('orders.docx');
  await (await download).saveAs(wordFile);
  await input.setInputFiles(wordFile);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: orders.docx', exact: true });
  await expect(reopened.getByRole('textbox', { name: 'Imported document editor' })
    .locator('figure[data-fountain-chart="column"] [data-fountain-chart-plot]')).toContainText('Tuesday · -4');
  const restored = reopened.locator('figure[data-fountain-chart="column"]');
  await expect(restored).toHaveAttribute('data-category-axis-title', 'Delivery day');
  await expect(restored).toHaveAttribute('data-value-axis-title', 'Net orders');
  await expect(restored).toHaveAttribute('data-axis-min', '-20');
  await expect(restored).toHaveAttribute('data-axis-max', '20');
  await expect(restored).toHaveAttribute('data-axis-interval', '10');
  await expect(restored.locator('[data-axis-tick]')).toHaveText(['-20', '-10', '0', '10', '20']);
});

test('changes a signed line chart to a pie, fixes the data, and reopens the saved chart', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  const kind = demo.getByRole('combobox', { name: 'Chart type' });
  const figure = demo.locator('figure[data-fountain-chart]');
  const plot = figure.locator('[data-fountain-chart-plot]');
  await kind.selectOption('line');
  await expect(figure).toHaveAttribute('data-fountain-chart', 'line');
  await expect(plot).toContainText('Tuesday · -4');
  await plot.screenshot({ path: info.outputPath('weekly-line.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(kind).toHaveValue('bar');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(kind).toHaveValue('line');
  await kind.selectOption('pie');
  await expect(plot).toContainText('Pie charts need nonnegative values');
  const cell = figure.locator('tr').nth(2).locator('td p').last();
  await cell.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('4');
  await expect(plot).toContainText('Tuesday · 4');
  const preview = plot.getByRole('img').locator('div').first();
  await expect(preview).toHaveCSS('background-image', /conic-gradient/);
  await plot.screenshot({ path: info.outputPath('weekly-pie.png') });
  await demo.getByRole('combobox', { name: 'Chart image format' }).selectOption('svg');
  const pending = page.waitForEvent('download');
  await demo.getByRole('button', { name: 'Download chart' }).click();
  const file = info.outputPath('weekly-share.svg');
  await (await pending).saveAs(file);
  expect(await readFile(file, 'utf8')).toContain('A96 96');
  await demo.getByRole('button', { name: 'html', exact: true }).click();
  const html = await demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' }).innerText();
  await page.goto('conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({ name: 'share.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const reopened = page.getByRole('textbox', { name: 'Imported document editor' });
  await expect(reopened.locator('figure[data-fountain-chart="pie"] [data-fountain-chart-plot]')).toContainText('Tuesday · 4');
});


test('reopens the chart edited in LibreOffice and preserves its independently edited Word table', async ({ page }, info) => {
  // The browser export started at -16. LibreOffice saved +24 in the plotted series,
  // while the visible Word table and embedded worksheet both retained -16.
  const name = 'weekly-orders-libreoffice.docx';
  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents');
  await input.setInputFiles('tests/fixtures/native-docx/' + name);
  const workspace = page.getByRole('region', { name: 'Conversion workspace: ' + name, exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor' });
  const chart = editor.locator('figure[data-fountain-chart="bar"]');
  const plot = chart.locator('[data-fountain-chart-plot]');
  const tableValue = (table: ReturnType<typeof page.locator>) =>
    table.getByRole('row').filter({ hasText: 'Tuesday' }).getByRole('cell').last();
  await expect(plot).toContainText('Tuesday · 24');
  await expect(editor.locator('table')).toHaveCount(2);
  await expect(tableValue(editor.locator('table').first())).toHaveText('-16');
  await chart.screenshot({ path: info.outputPath('reopened-native-chart.png') });
  await tableValue(chart).locator('p').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('32');
  await expect(plot).toContainText('Tuesday · 32');
  const workbookDownload = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download chart1.xlsx', exact: true }).click();
  const originalWorkbook = info.outputPath('original-chart1.xlsx');
  await (await workbookDownload).saveAs(originalWorkbook);
  const recovered = await readFile(originalWorkbook);
  const original = unzipSync(await readFile('tests/fixtures/native-docx/' + name));
  expect(recovered.equals(Buffer.from(original['word/embeddings/chart1.xlsx']))).toBe(true);
  expect(strFromU8(unzipSync(recovered)['xl/worksheets/sheet1.xml'])).toContain('<v>-16</v>');
  await workspace.getByRole('combobox', { name: 'Export format', exact: true }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip', exact: true }).click();
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('fountain-edited.docx');
  await (await pending).saveAs(path);
  await input.setInputFiles(path);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: fountain-edited.docx', exact: true })
    .getByRole('textbox', { name: 'Imported document editor' });
  await expect(reopened.locator('table')).toHaveCount(2);
  await expect(tableValue(reopened.locator('table').first())).toHaveText('-16');
  await expect(reopened.locator('[data-fountain-chart-plot]')).toContainText('Tuesday · 32');
});


async function pasteSpreadsheetAtChartCaret(page: Page) {
  const source = await page.context().newPage();
  await source.setContent('<textarea aria-label="Spreadsheet values"></textarea>');
  await source.getByRole('textbox').fill('"North"\t30\nSouth\t-12');
  await source.keyboard.press('ControlOrMeta+a');
  await source.keyboard.press('ControlOrMeta+c');
  await page.bringToFront();
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  const chart = demo.locator('figure[data-fountain-chart="bar"]');
  const plot = chart.locator('[data-fountain-chart-plot]');
  await chart.getByRole('row').nth(1).getByRole('cell').first().locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(plot).toContainText('North · 30');
  await expect(plot).toContainText('South · -12');
  await expect(plot).toContainText('Wednesday · 8');
  return { chart, plot, source };
}

test('pastes spreadsheet text at the chart caret and undoes the entire grid edit', async ({ page }, info) => {
  const { chart, plot, source } = await pasteSpreadsheetAtChartCaret(page);
  await chart.screenshot({ path: info.outputPath('pasted-spreadsheet-data.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(plot).toContainText('Monday · 12');
  await expect(plot).toContainText('Tuesday · -4');
  await source.close();
});

test('copies the selected chart grid to an independent text editor', async ({ page }) => {
  const { source } = await pasteSpreadsheetAtChartCaret(page);
  await page.keyboard.press('ControlOrMeta+c');
  await source.bringToFront();
  const external = source.getByRole('textbox');
  await external.fill('');
  await external.focus();
  await source.keyboard.press('ControlOrMeta+v');
  // The input quoted North. Plain North proves the new copy crossed the system clipboard.
  await expect(external).toHaveValue('North\t30\nSouth\t-12');
  await source.close();
});

test('pastes planned and actual orders and edits both series through a Word round trip', async ({ page }, info) => {
  const sheet = await page.context().newPage();
  await sheet.setContent('<textarea aria-label="Order data"></textarea>');
  await sheet.getByRole('textbox').fill('Week\tPlan\tActual\nFirst\t12\t-4\nSecond\t8\t6\nThird\t15\t17');
  await sheet.keyboard.press('ControlOrMeta+a');
  await sheet.keyboard.press('ControlOrMeta+c');
  await page.bringToFront();
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  const chart = demo.locator('figure[data-fountain-chart]');
  await chart.getByRole('columnheader').first().locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(chart.getByRole('columnheader')).toHaveCount(3);
  await demo.getByRole('combobox', { name: 'Chart type' }).selectOption('column');
  const plot = chart.locator('[data-fountain-chart-plot]');
  await expect(plot).toContainText('Actual');
  await expect(plot).toContainText('Plan');
  const marks = plot.locator('div[dir="ltr"]').first().locator(':scope > span');
  await expect(marks).toHaveCount(7);
  const edit = chart.getByRole('row').nth(1).getByRole('cell').last().locator('p');
  await edit.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('-9');
  await expect(edit).toHaveText('-9');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(edit).toHaveText('-4');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(edit).toHaveText('-9');
  await chart.screenshot({ path: info.outputPath('plan-and-actual.png') });
  await demo.getByRole('button', { name: 'html', exact: true }).click();
  const html = await demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' }).innerText();
  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents');
  await input.setInputFiles({ name: 'plan.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: plan.html', exact: true });
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip' }).click();
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const file = info.outputPath('plan-versus-actual.docx');
  await (await download).saveAs(file);
  await input.setInputFiles(file);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: plan-versus-actual.docx', exact: true })
    .getByRole('textbox', { name: 'Imported document editor' }).locator('figure[data-fountain-chart="column"]');
  await expect(reopened.getByRole('columnheader')).toHaveText(['Week', 'Plan', 'Actual']);
  await expect(reopened.getByRole('row').nth(1).getByRole('cell')).toHaveText(['First', '12', '-9']);
  await expect(reopened.locator('[data-fountain-chart-plot]')).toContainText('Actual');
  await sheet.close();
});

test('imports a CSV file and refreshes a linked chart from a real HTTP feed', async ({ page }, info) => {
  let hits = 0;
  let csv = 'Region,Plan,Actual\r\n"North, Q1",0012.00,-4\r\nSouth,8,3\r\n';
  const server = createServer((_request, response) => {
    hits++;
    response.writeHead(200, { 'Content-Type': 'text/csv', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    response.end(csv);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing feed port');
    const url = 'http://127.0.0.1:' + address.port + '/orders.csv';
    await page.goto('index.html#playground');
    const demo = page.locator('#playground');
    await demo.getByText('Chart from CSV or JSON', { exact: true }).click();
    const input = demo.getByLabel('CSV file', { exact: true });
    await input.setInputFiles({ name: 'Local orders.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFF' + csv) });
    const chart = demo.locator('figure[data-fountain-chart]');
    await expect(chart).toHaveCount(1);
    await expect(chart.getByRole('cell', { name: '0012.00' })).toBeVisible();
    await expect(chart.locator('[data-fountain-chart-plot]')).toContainText('North, Q1');
    await input.setInputFiles({ name: 'Bad.csv', mimeType: 'text/csv', buffer: Buffer.from('Region,Value\nA,broken') });
    await expect(demo.getByRole('status', { name: 'Chart import status' })).toContainText('Enter a number');
    await expect(chart).toHaveCount(1);
    expect(hits).toBe(0);
    await demo.getByLabel('CSV source URL').fill(url);
    await demo.getByRole('button', { name: 'Insert linked chart' }).click();
    const linked = demo.locator('figure[data-fountain-csv-url]');
    await expect(linked).toHaveAttribute('data-fountain-csv-url', url);
    expect(hits).toBe(1);
    await linked.locator('td p').first().click();
    csv = csv.replace(',-4', ',-16');
    await demo.getByRole('button', { name: 'Refresh data' }).click();
    await expect(linked.getByRole('cell').getByText('-16', { exact: true })).toBeVisible();
    await expect(linked.locator('[title="Actual · -16"]')).toHaveCount(1);
    await linked.screenshot({ path: info.outputPath('refreshed-csv-chart.png') });
    await linked.locator('td p').first().click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(linked.getByRole('cell').getByText('-4', { exact: true })).toBeVisible();
    await demo.getByRole('button', { name: 'html', exact: true }).click();
    const exported = await demo.locator('pre').filter({ hasText: 'data-fountain-csv-url' }).innerText();
    await page.goto('conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles({ name: 'orders.html', mimeType: 'text/html', buffer: Buffer.from(exported) });
    const reopened = page.getByRole('textbox', { name: 'Imported document editor' }).locator('figure[data-fountain-csv-url]');
    await expect(reopened).toHaveAttribute('data-fountain-csv-url', url);
    await expect(reopened.getByRole('cell').getByText('-4', { exact: true })).toBeVisible();
    expect(hits).toBe(2);
  } finally {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  }
});

test('imports a JSON order report, refreshes from an API and reopens the saved snapshot offline', async ({ page }, info) => {
  let hits = 0;
  let body = JSON.stringify({ data: [{ Day: 'Monday', Shipped: 18, Returned: -2 }] });
  const server = createServer((_request, response) => {
    hits++;
    response.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    response.end(body);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing feed port');
    const url = 'http://127.0.0.1:' + address.port + '/weekly';
    await page.goto('index.html#playground');
    const demo = page.locator('#playground');
    await demo.getByText('Chart from CSV or JSON', { exact: true }).click();
    await demo.getByRole('combobox', { name: 'Data format', exact: true }).selectOption('JSON');
    await demo.getByLabel('JSON file').setInputFiles({ name: 'January.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([['Day', 'Orders'], ['Monday', '0012.50']])) });
    await expect(demo.getByRole('cell', { name: '0012.50' })).toBeVisible();
    expect(hits).toBe(0);
    await demo.getByLabel('JSON source URL').fill(url);
    await demo.getByRole('button', { name: 'Insert linked chart' }).click();
    const linked = demo.locator('figure[data-fountain-json-url]');
    await expect(linked).toHaveAttribute('data-fountain-json-url', url);
    await linked.getByRole('cell', { name: 'Monday' }).click();
    body = JSON.stringify([{ Day: 'Monday', Shipped: 19, Returned: null }]);
    await demo.getByRole('button', { name: 'Refresh data' }).click();
    await expect(demo.getByRole('status', { name: 'Chart import status' })).toContainText('JSON data row 1');
    await expect(linked.getByRole('cell').getByText('18', { exact: true })).toBeVisible();
    body = JSON.stringify({ data: [{ Day: 'Monday', Shipped: '019.00', Returned: -3 }] });
    await demo.getByRole('button', { name: 'Refresh data' }).click();
    await expect(linked.locator('[title="Shipped · 019.00"]')).toBeVisible();
    await expect(linked.locator('[title="Returned · -3"]')).toBeVisible();
    expect(hits).toBe(3);
    body = JSON.stringify({ columns: ['Day', 'Shipped', 'Returned'], rows: [['Monday', '020.00', -4]] });
    await demo.getByLabel('Refresh every (seconds)').fill('1');
    await demo.getByRole('button', { name: 'Start automatic refresh' }).click();
    const note = demo.locator('[contenteditable=true] > p').filter({ hasText: 'Select text' }).first();
    await note.click();
    await expect(linked.locator('[title="Shipped · 020.00"]')).toBeVisible();
    await page.keyboard.insertText('Weekly review. ');
    await expect(note).toContainText('Weekly review.');
    await demo.getByRole('button', { name: 'Stop automatic refresh' }).click();
    await linked.screenshot({ path: info.outputPath('json-orders.png') });
    await demo.getByRole('button', { name: 'html', exact: true }).click();
    const html = await demo.locator('pre').filter({ hasText: 'data-fountain-json-url' }).innerText();
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    const reopenRequests: string[] = [];
    page.on('request', request => { if (request.url() === url) reopenRequests.push(request.url()); });
    await page.goto('conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles({ name: 'orders.html', mimeType: 'text/html', buffer: Buffer.from(html) });
    const reopened = page.getByRole('textbox', { name: 'Imported document editor' }).locator('figure[data-fountain-json-url]');
    await expect(reopened).toHaveAttribute('data-fountain-json-url', url);
    await expect(reopened.getByRole('cell').getByText('020.00', { exact: true })).toBeVisible();
    expect(reopenRequests).toEqual([]);
  } finally {
    if (server.listening) await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  }
});

test('zooms a line chart without connecting the portions outside the visible range', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await demo.getByRole('combobox', { name: 'Chart type' }).selectOption('line');
  await demo.getByText('Chart axes', { exact: true }).click();
  await demo.getByLabel('Minimum', { exact: true }).fill('0');
  await demo.getByLabel('Maximum', { exact: true }).fill('6');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  const chart = demo.locator('figure[data-fountain-chart="line"]');
  await expect(chart.locator('[data-fountain-chart-plot]')).toContainText('Value range: 0 to 6');
  await expect(chart.locator('td').getByText('-4', { exact: true })).toBeVisible();
  await chart.screenshot({ path: info.outputPath('clipped-lines.png') });
  await demo.getByLabel('Chart image format').selectOption('svg');
  const downloaded = page.waitForEvent('download');
  await demo.getByRole('button', { name: 'Download chart' }).click();
  const file = info.outputPath('zoomed.svg');
  await (await downloaded).saveAs(file);
  const svg = await readFile(file, 'utf8');
  expect(svg.match(/<polyline /g)).toHaveLength(2);
  expect(svg).not.toContain('<circle');
  await demo.getByLabel('Minimum', { exact: true }).fill('');
  await demo.getByLabel('Maximum', { exact: true }).fill('');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  await expect(chart.locator('[data-fountain-chart-plot]')).not.toContainText('Value range:');
  await expect(chart.locator('td').getByText('-4', { exact: true })).toBeVisible();
});

test('reads a horizontal tick ruler on a phone and clears the interval without changing its bounds', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await demo.getByText('Chart axes', { exact: true }).click();
  await demo.getByLabel('Minimum', { exact: true }).fill('-20');
  await demo.getByLabel('Maximum', { exact: true }).fill('20');
  const chart = demo.locator('figure[data-fountain-chart="bar"]');
  const ticks = chart.locator('[data-axis-tick] small');
  await expect(ticks).toHaveText(['0', '5', '10']);
  await chart.screenshot({ path: info.outputPath('phone-automatic-ruler.png') });
  const interval = demo.getByLabel('Tick interval');
  await interval.fill('0');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  expect(await interval.evaluate(input => (input as HTMLInputElement).validity.customError)).toBe(true);
  const feedback = demo.getByLabel('Chart range validation');
  await expect(feedback).toHaveText('Tick interval must be positive.');
  await interval.fill('10');
  await expect(feedback).toBeEmpty();
  await demo.getByRole('button', { name: 'Apply range' }).click();
  await expect(ticks).toHaveText(['-20', '-10', '0', '10', '20']);
  const boxes = await ticks.evaluateAll(nodes => nodes.map(n => {
    const rect = n.getBoundingClientRect();
    return { left: rect.left, right: rect.right };
  }));
  boxes.forEach((box, i) => { if (i) expect(box.left).toBeGreaterThan(boxes[i - 1].right); });
  await chart.screenshot({ path: info.outputPath('phone-ticks.png') });
  await interval.fill('');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  await expect(chart).not.toHaveAttribute('data-axis-interval');
  await expect(chart).toHaveAttribute('data-axis-min', '-20');
  await expect(ticks).toHaveText(['-20', '-10', '0', '10', '20']);
  await demo.getByRole('button', { name: 'Use automatic scale' }).click();
  await expect(ticks).toHaveText(['0', '5', '10']);
});

for (const kind of ['column', 'bar'] as const) test(kind === 'bar'
  ? 'draws a vertical target inside the exported Word bar chart'
  : 'compares weekly orders with a target and reopens the downloaded Word chart', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await demo.getByRole('combobox', { name: 'Chart type' }).selectOption(kind);
  const chart = demo.locator(`figure[data-fountain-chart="${kind}"]`);
  await demo.getByText('Target line', { exact: true }).click();
  await demo.getByLabel('Target value').fill('8');
  await demo.getByLabel('Target label').fill('Weekly goal');
  await demo.getByRole('button', { name: 'Apply target' }).click();
  await expect(chart.getByRole('img')).toHaveAccessibleName(/Weekly goal · 8/);
  const marker = chart.locator('[data-chart-target-line]');
  const markerCount = kind === 'bar' ? 3 : 1;
  await expect(marker).toHaveCount(markerCount);
  await expect(marker.first()).toBeVisible();
  const fractions = await marker.evaluateAll((elements, kind) => elements.map(el => {
    const graph = el.parentElement!.getBoundingClientRect();
    if (kind === 'bar') return (el.getBoundingClientRect().left - graph.left) / graph.width;
    return (el.getBoundingClientRect().top - graph.top) / graph.height;
  }), kind);
  for (const fraction of fractions) expect(fraction).toBeCloseTo(kind === 'bar' ? .75 : .25, 2);
  await chart.screenshot({ path: info.outputPath('weekly-target.png') });
  await demo.getByRole('button', { name: 'html', exact: true }).click();
  const html = await demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' }).innerText();
  await demo.getByRole('button', { name: 'Remove target' }).click();
  await expect(marker).toHaveCount(0);
  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents');
  await input.setInputFiles({ name: 'weekly.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: weekly.html', exact: true });
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip' }).click();
  const download = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const file = info.outputPath('weekly-target.docx');
  await (await download).saveAs(file);
  if (kind === 'bar') {
    const chartXML = strFromU8(unzipSync(await readFile(file))['word/charts/chart1.xml']!);
    expect(chartXML).toContain('<a:gs pos="74750"><a:srgbClr val="983F19"/>');
  }
  await input.setInputFiles(file);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: weekly-target.docx', exact: true });
  await expect(reopened.getByRole('textbox', { name: 'Imported document editor' }).locator('[data-chart-target-line]')).toHaveCount(markerCount);
  await expect(reopened.getByRole('textbox', { name: 'Imported document editor' }).locator('table')).toHaveCount(1);
});

test('annotates weekly orders with multiple lines and a shaded range, then reopens Word', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await demo.getByRole('combobox', { name: 'Chart type' }).selectOption('column');
  const chart = demo.locator('figure[data-fountain-chart="column"]');
  const sourceTable = await chart.getByRole('table').innerText();
  await demo.getByText('Chart axes', { exact: true }).click();
  await demo.getByLabel('Minimum', { exact: true }).fill('-4');
  await demo.getByLabel('Maximum', { exact: true }).fill('12');
  await demo.getByRole('button', { name: 'Apply range' }).click();
  await demo.getByText('Reference lines and ranges', { exact: true }).click();

  for (const [index, value, label] of [[1, '0', 'Break-even'], [2, '8', 'Weekly goal']] as const) {
    await demo.getByRole('button', { name: 'Add reference line' }).click();
    const row = demo.getByRole('group', { name: `Reference line ${index}` });
    await expect(row.getByLabel('Label', { exact: true })).toBeFocused();
    await row.getByLabel('Label', { exact: true }).fill(label);
    await row.getByLabel('Value', { exact: true }).fill(value);
  }
  await demo.getByRole('button', { name: 'Add shaded range' }).click();
  const range = demo.getByRole('group', { name: 'Shaded range 3' });
  await range.getByLabel('Label', { exact: true }).fill('Planning range');
  await range.getByLabel('Lower value').fill('5');
  await range.getByLabel('Upper value').fill('14');
  await demo.getByRole('button', { name: 'Apply annotations' }).click();
  const lines = chart.locator('[data-chart-reference-line]'), band = chart.locator('[data-chart-reference-band]');
  await expect(lines).toHaveCount(2);
  await expect(band).toBeVisible();
  await expect(chart.getByRole('img')).toHaveAccessibleName(/Break-even · 0.*Weekly goal · 8.*Planning range · 5 to 14 \(partly outside axis range\)/);
  expect(await band.evaluate(element => Number.parseFloat(element.style.height))).toBeCloseTo(43.75, 3);
  expect(await chart.getByRole('table').innerText()).toBe(sourceTable);
  await demo.getByRole('button', { name: 'Apply annotations' }).click();
  await expect(demo.getByText('Annotations are unchanged.', { exact: true })).toBeVisible();
  await chart.getByRole('row').nth(1).getByRole('cell').last().click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(lines).toHaveCount(0);
  await expect(band).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(lines).toHaveCount(2);
  await expect(band).toBeVisible();
  await chart.screenshot({ path: info.outputPath('weekly-reference-editor.png') });

  for (const format of ['svg', 'png'] as const) {
    await demo.getByRole('combobox', { name: 'Chart image format' }).selectOption(format);
    const pending = page.waitForEvent('download');
    await demo.getByRole('button', { name: 'Download chart', exact: true }).click();
    const file = info.outputPath(`weekly-reference.${format}`);
    await (await pending).saveAs(file);
    const bytes = await readFile(file);
    if (format === 'svg') {
      expect(bytes.toString().match(/data-chart-reference-line/g)).toHaveLength(2);
      expect(bytes.toString()).toContain('data-chart-reference-band');
    } else expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  }
  await demo.getByRole('button', { name: 'html', exact: true }).click();
  const html = await demo.locator('pre').filter({ hasText: 'data-fountain-chart-source' }).innerText();
  await page.goto('conversion-lab.html');
  const input = page.getByLabel('Choose documents');
  await input.setInputFiles({ name: 'weekly-references.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: weekly-references.html', exact: true });
  await workspace.getByRole('combobox', { name: 'Export format' }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip' }).click();
  const pending = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const file = info.outputPath('weekly-references.docx');
  await (await pending).saveAs(file);
  const parts = unzipSync(await readFile(file));
  const native = strFromU8(parts['word/charts/chart1.xml']!);
  expect(native.match(/<a:prstDash val="dash"\/>/g)).toHaveLength(2);
  expect(native).toContain('Planning range · 5 to 14');
  expect(native).toContain('<a:gradFill>');
  expect(native).toContain('<a:gs pos="43750"><a:srgbClr val="FFFFFF"/>');
  expect(strFromU8(parts['docProps/custom.xml']!)).toContain('FountainChartV1_1_');
  await input.setInputFiles(file);
  const reopened = page.getByRole('region', { name: 'Conversion workspace: weekly-references.docx', exact: true });
  const reopenedChart = reopened.getByRole('textbox', { name: 'Imported document editor' }).locator('figure[data-fountain-chart="column"]');
  await expect(reopenedChart.locator('[data-chart-reference-line]')).toHaveCount(2);
  await expect(reopenedChart.locator('[data-chart-reference-band]')).toBeVisible();
  expect(await reopenedChart.getByRole('table').innerText()).toBe(sourceTable);
  await reopenedChart.screenshot({ path: info.outputPath('weekly-reference-reopened.png') });
});

test('pastes a spreadsheet into chart preview, corrects a value and undoes the insertion', async ({ page }, info) => {
  const source = await page.context().newPage();
  await source.setContent('<textarea aria-label="Spreadsheet rows"></textarea>');
  const rows = 'Week\tActual\tForecast\nMonday\t12\t8\nTuesday\tTBD\t8';
  await source.getByRole('textbox').click();
  await source.getByRole('textbox').fill(rows);
  await source.keyboard.press('ControlOrMeta+a');
  await source.keyboard.press('ControlOrMeta+c');
  await page.bringToFront();
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByText('Chart from text', { exact: true }).click();
  const draft = demo.getByLabel('Chart rows');
  await draft.click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(draft).toHaveValue(rows);
  await demo.getByRole('button', { name: 'Preview chart' }).click();
  await expect(demo.getByText('Enter a number in row 3, column 2 to draw the chart.')).toBeVisible();
  await expect(demo.locator('figure[data-fountain-chart]')).toHaveCount(0);
  await draft.fill(rows.replace('TBD', '-4'));
  await demo.getByLabel('Chart title', { exact: true }).fill('Weekly orders');
  await demo.getByLabel('Default chart type').selectOption('column');
  await demo.getByRole('button', { name: 'Preview chart' }).click();
  const preview = demo.getByRole('region', { name: 'Chart preview' });
  await expect(preview.getByRole('img', { name: 'Weekly orders preview' })).toBeVisible();
  await expect(preview).toContainText('2 categories · 2 series · column');
  await preview.screenshot({ path: info.outputPath('orders-preview.png') });
  await preview.getByRole('button', { name: 'Insert previewed chart' }).click();
  const chart = demo.locator('figure[data-fountain-chart="column"]');
  await expect(chart.getByRole('row').last()).toContainText('-4');
  await chart.screenshot({ path: info.outputPath('orders-inserted.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(chart).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(chart).toBeVisible();
  await source.close();
});

test('previews decimal-comma values as a single series and invalidates stale previews', async ({ page }) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByText('Chart from text', { exact: true }).click();
  await demo.getByLabel('Chart rows').fill('Revenue\n1,5\n-2,5');
  await demo.getByText('Reading options', { exact: true }).click();
  await demo.getByLabel('Column separator').selectOption('lines');
  await demo.getByLabel('Decimal separator').selectOption(',');
  await demo.getByRole('button', { name: 'Preview chart' }).click();
  const preview = demo.getByRole('region', { name: 'Chart preview' });
  await expect(preview).toContainText('2 categories · 1 series');
  await demo.getByLabel('Chart title', { exact: true }).fill('Net revenue');
  await expect(preview).toHaveCount(0);
  await demo.getByRole('button', { name: 'Preview chart' }).click();
  await preview.getByRole('button', { name: 'Insert previewed chart' }).click();
  const rows = demo.locator('figure[data-fountain-chart="bar"] tr');
  await expect(rows.nth(1).getByRole('cell').last()).toHaveText('1.5');
  await expect(rows.nth(2).getByRole('cell').last()).toHaveText('-2.5');
});

test('reopens the weekly chart as text, previews the edits and restores the original in one undo', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await demo.getByText('Target line', { exact: true }).click();
  await demo.getByLabel('Target value').fill('8');
  await demo.getByLabel('Target label').fill('Weekly goal');
  await demo.getByRole('button', { name: 'Apply target' }).click();
  await demo.getByText('Edit chart as text', { exact: true }).click();
  const source = demo.getByRole('textbox', { name: 'Chart source' });
  await expect(source).toHaveValue(/Monday,12/);
  const before = await source.inputValue();
  await source.fill(before.replace('Tuesday,-4', 'Tuesday,TBD'));
  await demo.getByRole('button', { name: 'Preview changes' }).click();
  await expect(demo.getByText(/Enter a number in row 3 to draw the chart/)).toBeVisible();
  const updated = before.replace(/^bar/, 'column').replace('Tuesday,-4', 'Tuesday,-6').replace('Wednesday,8', 'Wednesday,10');
  await source.fill(updated);
  await demo.getByRole('button', { name: 'Preview changes' }).click();
  const preview = demo.getByRole('region', { name: 'Edited chart preview' });
  await expect(preview.getByRole('img')).toBeVisible();
  await expect(demo.locator('figure[data-fountain-chart="bar"]')).toBeVisible();
  await preview.screenshot({ path: info.outputPath('source-preview.png') });
  await demo.getByRole('button', { name: 'Apply chart changes' }).click();
  const chart = demo.locator('figure[data-fountain-chart="column"]');
  await expect(chart.getByRole('img')).toHaveAccessibleName(/Weekly goal · 8/);
  await expect(chart.locator('tr').nth(2)).toContainText('-6');
  await expect(chart.locator('tr').last()).toContainText('10');
  await chart.screenshot({ path: info.outputPath('source-applied.png') });
  await page.keyboard.press('ControlOrMeta+z');
  const restored = demo.locator('figure[data-fountain-chart="bar"]');
  await expect(restored.locator('tr').nth(2)).toContainText('-4');
  await expect(restored.locator('tr').last()).toContainText('8');
  await demo.getByText('Edit chart as text', { exact: true }).click();
  await expect(source).toHaveValue(before);
  await source.fill(updated);
  await demo.getByLabel('Target value').fill('11');
  await demo.getByRole('button', { name: 'Apply target' }).click();
  await expect(demo.getByRole('button', { name: 'Preview changes' })).toBeDisabled();
  await expect(source).toHaveValue(updated);
  await demo.getByRole('button', { name: 'Reopen selected chart' }).click();
  await expect(source).toHaveValue(before);
  await demo.getByRole('button', { name: 'Cancel edit' }).click();
  await expect(restored.getByRole('img')).toHaveAccessibleName(/Weekly goal · 11/);
});

test('automatically refreshes weekly orders while writing elsewhere and keeps an edit made during the next request', async ({ page }, info) => {
  let hits = 0;
  let release: (() => void) | undefined;
  const server = createServer((_request, response) => {
    hits++;
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Content-Type', 'text/csv');
    if (hits === 2) { response.writeHead(503); response.end(); return; }
    if (hits === 4) { release = () => response.end('Day,Actual\nMonday,999'); return; }
    response.end('Day,Actual\nMonday,' + (hits === 1 ? 5 : 12));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing feed port');
    await page.goto('index.html#playground');
    const demo = page.locator('#playground');
    await demo.getByText('Chart from CSV or JSON', { exact: true }).click();
    await demo.getByLabel('CSV source URL').fill('http://127.0.0.1:' + address.port + '/orders.csv');
    await demo.getByRole('button', { name: 'Insert linked chart' }).click();
    const chart = demo.locator('figure[data-fountain-csv-url]');
    const value = chart.getByRole('row').last().getByRole('cell').last().locator('p');
    await expect(value).toHaveText('5');
    await demo.getByLabel('Refresh every (seconds)').fill('1');
    await demo.getByRole('button', { name: 'Start automatic refresh' }).click();
    const note = demo.locator('[contenteditable=true] > p').filter({ hasText: 'Select text' }).first();
    await note.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Background');
    const output = demo.getByRole('status', { name: 'Automatic refresh status' });
    await expect(output).toContainText('503');
    await expect(value).toHaveText('5');
    await expect(value).toHaveText('12');
    await page.keyboard.insertText(' check.');
    await expect(note).toContainText(' Background check.');
    await expect(demo.getByRole('button', { name: 'Stop automatic refresh' })).toBeVisible();
    await expect.poll(() => hits).toBe(4);
    await value.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.insertText('27');
    release!();
    release = undefined;
    await expect(output).toContainText('Automatic refresh stopped');
    await expect(value).toHaveText('27');
    await chart.screenshot({ path: info.outputPath('retained-order-edit.png') });
    // Advance the restarted schedule independently of how long scrolling to its controls takes.
    const start = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time: start });
    await page.clock.pauseAt(new Date(start.getTime() + 1000));
    await demo.getByRole('button', { name: 'Start automatic refresh' }).click();
    await note.click();
    await page.clock.runFor(1000);
    await expect(value).toHaveText('12');
    expect(hits).toBe(5);
    await demo.getByRole('button', { name: 'Stop automatic refresh' }).click();
    await expect(output).toHaveText('Automatic refresh stopped.');
    await page.clock.runFor(3000);
    expect(hits).toBe(5);
  } finally {
    release?.();
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  }
});

test('draws weekly orders from an inline draft and undoes back to the exact rows', async ({ page }, info) => {
  const source = await page.context().newPage();
  const rows = 'column\nDay\tOrders\nMonday\t12\nTuesday\tbad';
  await source.setContent('<textarea aria-label="Order rows"></textarea>');
  await source.getByLabel('Order rows').fill(rows);
  await source.keyboard.press('ControlOrMeta+a');
  await source.keyboard.press('ControlOrMeta+c');
  await page.bringToFront();
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  const paragraph = demo.locator('[contenteditable=true] p').filter({ hasText: 'Integrity sample:' });
  await paragraph.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(':::');
  const draft = demo.locator('pre[data-language="chart-data"] code');
  await expect(draft).toHaveCount(1);
  await page.keyboard.type('# ');
  await expect(draft).toHaveJSProperty('textContent', '# ');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => (await draft.textContent())?.replace(/\r\n?/g, '\n')).toBe(rows);
  const pasted = (await draft.textContent())!;
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(demo.getByRole('alert').filter({ hasText: 'Enter a number in row 3' })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('-4');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const chart = demo.locator('figure[data-fountain-chart="column"]');
  await expect(chart.locator('[data-fountain-chart-plot]')).toContainText('Tuesday · -4');
  await expect(draft).toHaveCount(0);
  await chart.screenshot({ path: info.outputPath('inline-orders.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(draft).toHaveJSProperty('textContent', pasted.replace('bad', '-4') + '\n');
  await demo.getByRole('button', { name: 'Draw chart or diagram' }).click();
  await expect(chart).toBeVisible();
  await expect(paragraph).toHaveCount(1);
});

test('detaches a live chart, edits the snapshot and reconnects without losing the draft on failure', async ({ page }, info) => {
  let hits = 0;
  let offline = false;
  let release: (() => void) | undefined;
  const server = createServer((_request, response) => {
    hits++;
    response.writeHead(offline ? 503 : 200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    const send = () => response.end(JSON.stringify([{ Day: 'Monday', Orders: hits === 1 ? 12 : 45 }]));
    if (hits === 2) release = send;
    else send();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing feed port');
    const url = 'http://127.0.0.1:' + address.port + '/orders';
    await page.goto('index.html#playground');
    const demo = page.locator('#playground');
    await demo.getByText('Chart from CSV or JSON', { exact: true }).click();
    await demo.getByRole('combobox', { name: 'Data format' }).selectOption('JSON');
    await demo.getByLabel('JSON source URL').fill(url);
    await demo.getByRole('button', { name: 'Insert linked chart' }).click();
    const chart = demo.locator('figure[data-fountain-json-url]');
    const value = chart.getByRole('row').last().getByRole('cell').last().locator('p');
    await expect(value).toHaveText('12');
    await demo.getByLabel('Refresh every (seconds)').fill('1');
    await demo.getByRole('button', { name: 'Start automatic refresh' }).click();
    await expect.poll(() => hits).toBe(2);
    await demo.getByRole('button', { name: 'Detach feed' }).click();
    release!();
    release = undefined;
    await expect(chart).toHaveAttribute('data-fountain-feed-detached', 'true');
    await expect(demo.getByRole('button', { name: 'Stop automatic refresh' })).toHaveCount(0);
    await expect(value).toHaveText('12');
    await value.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.insertText('27');
    await expect(chart.locator('[data-fountain-chart-plot]')).toContainText('Monday · 27');
    offline = true;
    const reconnect = demo.getByRole('button', { name: 'Reconnect and replace values' });
    await reconnect.click();
    await expect(demo.getByRole('status', { name: 'Chart import status' })).toContainText('503');
    await expect(value).toHaveText('27');
    await expect(reconnect).toBeVisible();
    offline = false;
    await reconnect.click();
    await expect(value).toHaveText('45');
    await expect(chart).not.toHaveAttribute('data-fountain-feed-detached');
    await value.click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(value).toHaveText('27');
    await expect(reconnect).toBeVisible();
    await chart.screenshot({ path: info.outputPath('detached-order-snapshot.png') });
    await demo.getByRole('button', { name: 'html', exact: true }).click();
    const html = await demo.locator('pre').filter({ hasText: 'data-fountain-feed-detached' }).innerText();
    await page.goto('conversion-lab.html');
    await page.getByLabel('Choose documents').setInputFiles({ name: 'orders.html', mimeType: 'text/html', buffer: Buffer.from(html) });
    const reopened = page.getByRole('textbox', { name: 'Imported document editor' }).locator('[data-fountain-feed-detached="true"]');
    await expect(reopened).toHaveAttribute('data-fountain-json-url', url);
    await expect(reopened.locator('[data-fountain-chart-plot]')).toContainText('Monday · 27');
    expect(hits).toBe(4);
  } finally {
    release?.();
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  }
});

test('updates a chart linked to a separate document table and exports its current values', async ({ page }, info) => {
  await page.goto('index.html#playground');
  const demo = page.locator('#playground');
  await demo.getByRole('button', { name: '▦ Table', exact: true }).click();
  const table = demo.locator('[contenteditable=true] table').last();
  const cells = table.locator('td p');
  const replace = async (index: number, value: string) => {
    await cells.nth(index).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.insertText(value);
  };
  for (const [index, value] of ['North', '12', 'South', '9'].entries()) await replace(index, value);
  await demo.getByRole('button', { name: 'Insert linked chart from table', exact: true }).click();
  const chart = demo.locator('figure[data-fountain-source-table-id]');
  const plot = chart.locator('[data-fountain-chart-plot]');
  await expect(chart).toHaveCount(1);
  await expect(chart.locator('table')).toHaveCount(0);
  await expect(plot).toContainText('South · 9');
  const id = await chart.getAttribute('data-fountain-source-table-id');
  await expect(table).toHaveAttribute('data-fountain-node-id', id!);
  const following = await chart.evaluate(figure => figure.nextElementSibling?.textContent ?? '');
  await demo.getByRole('button', { name: 'Select source table', exact: true }).click();
  await expect(table).toHaveAttribute('data-fountain-selected-node', 'true');
  await replace(3, '23');
  await expect(plot).toContainText('South · 23');
  await expect(chart).toHaveCount(1);
  expect(await chart.evaluate(figure => figure.nextElementSibling?.textContent ?? '')).toBe(following);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(plot).toContainText('South · 9');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(plot).toContainText('South · 23');
  await chart.locator('[data-fountain-chart-source] p').click();
  const controls = demo.getByRole('group', { name: 'Chart export' });
  await controls.getByRole('combobox', { name: 'Chart image format' }).selectOption('svg');
  const pending = page.waitForEvent('download');
  await controls.getByRole('button', { name: 'Download chart', exact: true }).click();
  const vector = await pending;
  const svgPath = info.outputPath('linked-chart.svg');
  await vector.saveAs(svgPath);
  expect(await readFile(svgPath, 'utf8')).toContain('South · 23');
  await demo.getByRole('button', { name: 'html', exact: true }).click();
  const html = await demo.locator('pre').filter({ hasText: 'data-fountain-source-table-id' }).innerText();
  await plot.screenshot({ path: info.outputPath('linked-table-chart.png') });

  await page.goto('conversion-lab.html');
  const choose = page.getByLabel('Choose documents');
  await choose.setInputFiles({ name: 'linked.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: linked.html', exact: true });
  const imported = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(imported.locator('figure[data-fountain-source-table-id] [data-fountain-chart-plot]')).toContainText('South · 23');
  await workspace.getByRole('combobox', { name: 'Export format', exact: true }).selectOption('docx');
  await workspace.getByRole('button', { name: 'Check round trip', exact: true }).click();
  await expect(workspace.getByText(/Word stores a chart snapshot/).first()).toBeVisible();
  const pendingWord = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download export', exact: true }).click();
  const savedWord = info.outputPath('linked-chart.docx');
  await (await pendingWord).saveAs(savedWord);
  const packageParts = unzipSync(await readFile(savedWord));
  expect(strFromU8(packageParts['word/document.xml']).match(/<w:tbl>/g)).toHaveLength(1);
  const workbook = unzipSync(packageParts['word/embeddings/chart1.xlsx']);
  expect(strFromU8(workbook['xl/worksheets/sheet1.xml'])).toContain('<c r="B3"><v>23</v></c>');
});
