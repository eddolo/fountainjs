import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkTables({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.tables = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['table', 'undo', 'redo'] });
    const item = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: '<p>Estimate</p><p>End</p>' }) });
    const route = '/admin/content/' + collection + '/' + item.id, resource = '/items/' + collection + '/' + item.id;
    const { editor, context, page } = await openItem(side, route);
    async function action(group, label, view = { editor, page }) {
      report.stage = side + ' ' + (label ?? 'choose table size');
      const selection = await view.editor.evaluate(el => {
        const node = el.ownerDocument.getSelection()?.anchorNode;
        const cell = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('td,th');
        return cell ? [cell.parentElement.rowIndex, cell.cellIndex] : null;
      });
      (report.cellActions ??= []).push({ side, label, selection, rows: await view.editor.locator('tr').allTextContents() });
      if (side === 'stock') {
        await view.page.locator('.wysiwyg .toolbar button:has([data-icon="table"])').click();
        if (group) await view.page.locator('.v-list-item:visible').getByText(group, { exact: true }).hover();
        if (label) await view.page.locator('.v-list-item:visible').getByText(label, { exact: true }).click();
      } else await view.page.getByLabel('Table actions').selectOption(label ?? 'insert');
    }
    report.stage = side + ' insert a 2-row, 3-column table';
    await editor.getByText('Estimate', { exact: true }).click();
    await page.keyboard.press('End');
    await action('Table');
    if (side === 'stock') await page.getByRole('gridcell', { name: '3 × 2', exact: true }).click();
    else {
      await page.getByRole('spinbutton', { name: 'Rows' }).fill('2');
      await page.getByRole('spinbutton', { name: 'Columns' }).fill('3');
      await page.getByRole('button', { name: 'Insert table', exact: true }).click();
    }
    const rows = editor.locator('tr'), cells = rows.first().locator('td,th');
    await expect(rows).toHaveCount(2);
    await expect(cells).toHaveCount(3);
    await page.keyboard.insertText('Design');
    await expect(cells.first()).toHaveText('Design');
    await rows.last().locator('td').last().click();
    await page.keyboard.insertText('42');
    await expect(rows.last().locator('td').last()).toHaveText('42');
    report.stage = side + ' add and delete rows and columns around populated cells';
    const named = (stock, fountain) => side === 'stock' ? stock : fountain;
    await action('Row', named('Add Row Below','Add row below'));
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1).locator('td').last()).toHaveText('42');
    await rows.last().locator('td p').first().click({ position: { x: 2, y: 4 } });
    await page.keyboard.insertText('Discard row');
    await expect(rows.last().locator('td').first()).toHaveText('Discard row');
    await action('Row', named('Delete Row','Delete row'));
    await expect(rows).toHaveCount(2);
    await expect(rows.last().locator('td').last()).toHaveText('42');
    await cells.last().locator('p').click({ position: { x: 2, y: 4 } });
    await action('Column', named('Add Column Right','Add column right'));
    await expect(cells).toHaveCount(4);
    await expect(cells.first()).toHaveText('Design');
    await cells.last().locator('p').click({ position: { x: 2, y: 4 } });
    await page.keyboard.insertText('Discard column');
    await expect(cells.last()).toHaveText('Discard column');
    await action('Column', named('Delete Column','Delete column'));
    await expect(cells).toHaveCount(3);
    await expect(rows.last().locator('td').last()).toHaveText('42');
    await cells.first().click();
    await action('Row', named('Toggle Header Row','Toggle header row'));
    await expect(rows.first().locator('th')).toHaveCount(3);
    await expect(rows.first().locator('th').first()).toHaveText('Design');
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toContain('42');
    const saved = (await api(resource)).body;
    results[side] = { item: item.id, saved };
    await context.close();
    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('th').first()).toHaveText('Design');
    await expect(fresh.editor.locator('td').last()).toHaveText('42');
    await fresh.editor.screenshot({ path: join(out, side + '-tables.png') });
    await fresh.editor.locator('th').first().click();
    await action(null, named('Delete Table','Delete table'), fresh);
    await expect(fresh.editor.locator('table')).toHaveCount(0);
    const undo = side === 'stock' ? fresh.page.locator('.wysiwyg .toolbar button:has([data-icon="undo"])')
      : fresh.page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect(fresh.editor.locator('th').first()).toHaveText('Design');
    await expect(fresh.editor.locator('td').last()).toHaveText('42');
    report.stage = side + ' drag a column boundary, save and measure the reopened width';
    const first = fresh.editor.locator('th').first();
    await first.getByText('Design').click();
    await first.hover();
    const before = await first.boundingBox();
    assert.ok(before);
    const x = Math.floor(before.x + before.width) - 1, y = Math.floor(before.y + before.height / 2);
    await fresh.page.mouse.move(x, y, { steps: 5 });
    const handle = fresh.editor.locator(side === 'stock' ? '.column-resize-handle' : '.fountain-table-cell__resize-handle').first();
    results[side].dragStart = { before, x, y, target: await fresh.page.evaluate(([x,y]) =>
      document.elementFromPoint(x,y)?.outerHTML.slice(0,200), [x,y]) };
    const stockPlugins = side === 'stock' ? await fresh.editor.evaluate(el => el.editor?.state.plugins.map(p => p.key) ?? null) : null;
    if (side === 'fountain') await expect(handle).toBeVisible();
    await fresh.page.mouse.down();
    await fresh.page.mouse.move(x + 46, y, { steps: 8 });
    await fresh.page.mouse.up();
    if (side === 'stock') results.stock.tablePlugins = stockPlugins?.filter(key => /table|resiz/i.test(key)) ?? null;
    if (side === 'stock' && Math.abs((await first.boundingBox()).width - before.width) < 1 && !await handle.count()) {
      results.stock.drag = 'No resize handle or geometry change at the column edge in this stock field';
      await fresh.page.mouse.move(x - 20, y);
      assert.equal((await api(resource)).body, saved);
      await fresh.context.close();
      continue;
    }
    await expect.poll(async () => (await first.boundingBox()).width - before.width).toBeGreaterThan(35);
    await fresh.page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toContain(' colwidth="');
    const resized = (await api(resource)).body;
    const width = Number(/ colwidth="(\d+)"/.exec(resized)?.[1]);
    assert.ok(width > before.width + 35);
    assert.equal(resized.split(' colwidth="' + width + '"').length - 1, 2);
    results[side].resized = resized;
    results[side].width = width;
    await fresh.context.close();
    const sized = await openItem(side, route);
    const reopened = await sized.editor.locator('th').first().boundingBox();
    assert.ok(Math.abs(reopened.width - width) < 2);
    await sized.context.close();
  }
  assert.equal(results.fountain.saved, results.stock.saved);
  report.stage = 'edit Fountain table after reverting to stock';
  await selectInterface('input-rich-text-html');
  const { item, resized } = results.fountain;
  const fresh = await openItem('stock', '/admin/content/' + collection + '/' + item);
  await fresh.editor.getByText('42', { exact: true }).click();
  await fresh.page.keyboard.press('End');
  await fresh.page.keyboard.insertText(' USD');
  await fresh.page.keyboard.press('Control+s');
  await expect.poll(async () => (await api('/items/' + collection + '/' + item)).body).toBe(resized.replace('42</p>', '42 USD</p>'));
  results.rollback = 'Stock reopened the table and saved an edit to its last cell';
  await fresh.context.close();
  // A stock drag that has not been observed is a comparison gap, even when Fountain passes.
  assert.ok(results.stock.width || (results.stock.tablePlugins?.length &&
    !results.stock.tablePlugins.some(key => /columnresiz/i.test(key))), 'Stock column drag still needs verification');
}

// Exercise a click into an untouched empty row separately from typing in it.
// Both editors open the same saved, mixed-width table before selecting cells.
export async function checkTableSelection({ api, collection, selectInterface, openItem, out, report }) {
  const cell = (value, sized) => '<td colspan="1" rowspan="1"' + (sized ? ' colwidth="223"' : '') + '><p>' + value + '</p></td>';
  const html = '<p>Estimate</p><table style="min-width: 248px;"><colgroup><col style="width: 223px;"><col style="min-width: 25px;"></colgroup><tbody>'
    + '<tr>' + cell('Design', true) + cell('Cost', false) + '</tr><tr>' + cell('Testing', true) + cell('42', false) + '</tr></tbody></table><p>End</p>';
  report.tableSelection = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['table'] });
    const { id } = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: html }) });
    const resource = '/items/' + collection + '/' + id, route = '/admin/content/' + collection + '/' + id;
    const { page, editor, context } = await openItem(side, route);
    const rows = editor.locator('tr');
    const observation = report.tableSelection[side] = {};
    const width = (await rows.first().locator('td').first().boundingBox()).width;
    assert.ok(Math.abs(width - 223) < 2, 'Reopened column should measure 223px');
    observation.width = width;
    async function action(group, stockLabel, fountainLabel) {
      if (side === 'stock') {
        await page.locator('.wysiwyg .toolbar button:has([data-icon="table"])').click();
        await page.locator('.v-list-item:visible').getByText(group, { exact: true }).hover();
        await page.locator('.v-list-item:visible').getByText(stockLabel, { exact: true }).click();
      } else await page.getByLabel('Table actions').selectOption(fountainLabel);
    }
    report.stage = side + ' remove an untouched blank row after the estimates';
    await rows.last().getByText('42').click();
    await action('Row', 'Add Row Below', 'Add row below');
    await expect(rows).toHaveCount(3);
    await rows.last().locator('td p').first().click({ position: { x: 2, y: 4 } });
    await action('Row', 'Delete Row', 'Delete row');
    await expect(rows).toHaveCount(2);
    observation.afterRowDelete = await rows.allTextContents();
    if (side === 'stock' && observation.afterRowDelete[1] === '') {
      assert.deepEqual(observation.afterRowDelete, ['DesignCost', '']);
      await editor.screenshot({ path: join(out, 'stock-empty-row.png') });
      // Discard the unsaved stock result. Leave the original data available for recovery.
      assert.equal((await api(resource)).body, html);
      await context.close();
      continue;
    }
    assert.deepEqual(observation.afterRowDelete, ['DesignCost', 'Testing42']);
    report.stage = side + ' merge two cells containing text, inspect and split them';
    const first = rows.first().locator('td').first();
    await first.getByText('Design').click();
    await rows.first().getByText('Cost').click({ modifiers: ['Shift'] });
    await expect(editor.locator(side === 'stock' ? '.selectedCell' : '[data-fountain-selected-cell="true"]')).toHaveCount(2);
    await action('Cell', 'Merge Cells', 'Merge cells');
    await expect(first).toHaveAttribute('colspan','2');
    await expect(first.locator('p')).toHaveText(['Design','Cost']);
    await editor.screenshot({ path: join(out, side + '-merged.png') });
    await first.getByText('Design').click();
    await action('Cell', 'Split Cell', 'Split cell');
    await expect(rows.first().locator('td')).toHaveCount(2);
    await expect(first.locator('p')).toHaveText(['Design','Cost']);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toContain('<p>Design</p><p>Cost</p>');
    observation.split = (await api(resource)).body;
    await context.close();
  }
}
