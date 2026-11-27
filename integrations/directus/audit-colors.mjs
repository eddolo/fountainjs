import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkColors({ api, collection, selectInterface, openItem, out, report }) {
  const source = '<p><span style="font-size: 24px;">Review <strong>budget</strong></span></p><p>Notes</p>';
  const path = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const body = async id => (await api(path + '/' + id)).body;
  const options = { toolbar: ['forecolor', 'backcolor', 'undo', 'redo'] };
  const results = report.colors = {};
  async function picker(side, page, foreground) {
    const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button').filter({
      has: page.locator('[data-icon="' + (foreground ? 'format_color_text' : 'format_color_fill') + '"]'),
    }) : page.getByRole('button', { name: foreground ? 'Foreground Color' : 'Background Color', exact: true });
    await button.click();
    return page.locator('.color-input:visible');
  }
  async function dismiss(page) {
    await page.keyboard.press('Escape');
    if (await page.locator('.color-input:visible').count()) await page.keyboard.press('Escape');
  }
  for (const side of ['stock', 'fountain']) {
    const { id } = await api(path, { method: 'POST', body: JSON.stringify({ body: source }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { editor, page, context } = await openItem(side, route(id));
    for (const [foreground, hex] of [[true, '#6644FF'], [false, '#FFC23B']]) {
      report.stage = side + ' set ' + (foreground ? 'foreground' : 'background') + ' on mixed bold and regular text';
      await editor.locator('p').first().click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      const control = await picker(side, page, foreground);
      const input = control.locator('input:not([type=color])');
      await input.click();
      await page.locator('.preset:visible[style*="' + hex + '" i]').click();
      await expect(editor.locator('p').first().locator(foreground ? '[style*="color"]' : '[style*="background-color"]').first()).toBeVisible();
      await dismiss(page);
    }
    await page.keyboard.press('Control+s');
    await expect.poll(() => body(id)).toContain('background-color');
    const saved = await body(id);
    results[side] = { id, saved };
    await context.close();
    const reopened = await openItem(side, route(id));
    const bold = reopened.editor.locator('strong');
    const painted = await bold.evaluate(root => {
      let element = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT).nextNode().parentElement;
      const { color, fontSize } = getComputedStyle(element);
      while (element && getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)') element = element.parentElement;
      return { color, fontSize, background: element && getComputedStyle(element).backgroundColor };
    });
    results[side].painted = painted;
    expect(painted).toEqual({ color: 'rgb(102, 68, 255)', background: 'rgb(255, 194, 59)', fontSize: '24px' });
    await reopened.editor.screenshot({ path: join(out, side + '-colors.png') });
    await reopened.context.close();
  }
  expect(results.fountain.saved).toBe(results.stock.saved);
  const changed = await openItem('fountain', route(results.stock.id));
  report.stage = 'remove only the bold word’s background in stock-authored HTML';
  await changed.editor.locator('strong').dblclick();
  const control = await picker('fountain', changed.page, false);
  await control.locator('.item-actions [data-icon]').click();
  await dismiss(changed.page);
  const history = changed.page.getByRole('group', { name: 'Rich text formatting' });
  await history.getByRole('button', { name: 'Undo' }).click();
  await expect(changed.editor.locator('[style*="background-color"]').filter({ hasText: 'budget' }).first()).toBeVisible();
  await history.getByRole('button', { name: 'Redo' }).click();
  report.stage = 'enter an exact foreground hex value with the keyboard and undo it in one step';
  const notes = changed.editor.locator('p').last();
  await notes.dblclick({ position: { x: 16, y: 8 } });
  await changed.page.keyboard.press('End');
  await changed.page.keyboard.press('Shift+Home');
  const custom = await picker('fountain', changed.page, true);
  const input = custom.locator('input:not([type=color])');
  await input.click();
  await input.pressSequentially('#264B73');
  await expect(notes.locator('span[style*=color]')).toHaveCSS('color', 'rgb(38, 75, 115)');
  await input.press('Tab');
  await dismiss(changed.page);
  await history.getByRole('button', { name: 'Undo' }).click();
  await expect(notes.locator('span[style*=color]')).toHaveCount(0);
  await history.getByRole('button', { name: 'Redo' }).click();
  await expect(notes.locator('span[style*=color]')).toHaveCSS('color', 'rgb(38, 75, 115)');
  await changed.page.keyboard.press('Control+s');
  await expect.poll(() => body(results.stock.id)).not.toBe(results.stock.saved);
  results.cleared = await body(results.stock.id);
  await changed.context.close();
  await selectInterface('input-rich-text-html', options);
  const rollback = await openItem('stock', route(results.stock.id));
  report.stage = 'check the partial removal and continue editing after rollback';
  const runs = rollback.editor.locator('p').first().locator('span[style]');
  await expect(runs).toHaveCount(2);
  await expect(runs.first()).toHaveCSS('background-color', 'rgb(255, 194, 59)');
  await expect(runs.last()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(rollback.editor.locator('strong')).toHaveCSS('color', 'rgb(102, 68, 255)');
  await expect(rollback.editor.locator('strong')).toHaveCSS('font-size', '24px');
  const stockNotes = rollback.editor.getByText('Notes', { exact: true });
  await expect(stockNotes).toHaveCSS('color', 'rgb(38, 75, 115)');
  await stockNotes.click();
  await rollback.page.keyboard.press('Home');
  for (let i = 0; i < 3; i++) await rollback.page.keyboard.press('ArrowRight');
  await rollback.page.keyboard.insertText('ic');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => body(results.stock.id)).toBe(results.cleared.replace('Notes', 'Notices'));
  results.rollback = await body(results.stock.id);
  await rollback.context.close();
}
