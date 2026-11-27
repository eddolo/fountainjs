import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkCustomFormats({ api, collection, selectInterface, openItem, out, report }) {
  const source = '<p>Dispatch <strong>update</strong></p><p>For review</p>';
  const customFormats = [{ title: 'Notice', inline: 'span', classes: 'notice', attributes: { title: 'Editorial notice' },
    styles: { color: '#205880', 'font-size': '20px' } },
  { title: 'Sources', items: [{ title: 'Citation', inline: 'cite', classes: 'attribution' }] }];
  const options = { toolbar: ['undo', 'redo'], customFormats };
  const path = '/items/' + collection;
  const body = async id => (await api(path + '/' + id)).body;
  const route = id => '/admin/content/' + collection + '/' + id;
  const results = report.customFormats = {};
  for (const side of ['stock', 'fountain']) {
    const { id } = await api(path, { method: 'POST', body: JSON.stringify({ body: source }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { editor, page, context } = await openItem(side, route(id));
    report.stage = side + ' apply Notice across ordinary and bold text';
    await editor.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    if (side === 'stock') {
      await page.locator('.style-list-button').click();
      await page.locator('.style-list:visible').getByText('Notice', { exact: true }).click();
      await page.keyboard.press('Escape');
    } else {
      await page.getByRole('combobox', { name: 'Styles' }).selectOption({ label: 'Notice' });
    }
    await expect(editor.locator('.notice').first()).toHaveCSS('color', 'rgb(32, 88, 128)');
    await expect(editor.locator('.notice').first()).toHaveCSS('font-size', '20px');
    await page.keyboard.press('Control+s');
    await expect.poll(() => body(id)).toContain('class="notice"');
    results[side] = { id, html: await body(id) };
    await context.close();
  }
  expect(results.fountain.html).toBe(results.stock.html);
  await selectInterface('fountain-rich-text-html', { ...options, customFormats: JSON.stringify(customFormats) });
  const item = await openItem('fountain', route(results.stock.id));
  report.stage = 'remove Notice from one word, undo, redo and apply a grouped citation';
  const styles = item.page.getByRole('combobox', { name: 'Styles' });
  const bold = item.editor.locator('strong');
  await bold.dblclick();
  await expect(styles.locator('option:checked')).toHaveText('Notice');
  await styles.selectOption('directus_format_0');
  const styledBold = item.editor.locator('.notice strong, strong.notice, strong .notice');
  await expect(styledBold).toHaveCount(0);
  await item.page.keyboard.press('Control+z');
  await expect(styledBold).toHaveCount(1);
  await item.page.keyboard.press('Control+Shift+z');
  await expect(styledBold).toHaveCount(0);
  await item.editor.getByText('For review').dblclick();
  await item.page.keyboard.press('End');
  await item.page.keyboard.press('Shift+Home');
  await styles.selectOption({ label: 'Citation' });
  await expect(item.editor.locator('cite.attribution')).toHaveText('For review');
  await item.page.keyboard.press('ArrowRight');
  await item.editor.screenshot({ path: join(out, 'fountain-custom-formats.png') });
  await item.page.keyboard.press('Control+s');
  const expected = results.stock.html.replace('<strong>update</strong></span>', '</span><strong>update</strong>')
    .replace('For review', '<cite class="attribution">For review</cite>');
  await expect.poll(() => body(results.stock.id)).toBe(expected);
  await item.context.close();
  await selectInterface('input-rich-text-html', options);
  const stock = await openItem('stock', route(results.stock.id));
  report.stage = 'reopen custom formats in the stock editor and continue editing';
  await expect(stock.editor.locator('.notice')).toHaveText('Dispatch ');
  await expect(stock.editor.locator('cite.attribution')).toHaveText('For review');
  await stock.editor.screenshot({ path: join(out, 'stock-custom-formats.png') });
  await stock.editor.locator('cite').click();
  await stock.page.keyboard.press('Home');
  await stock.page.keyboard.press('ArrowRight');
  await stock.page.keyboard.insertText('!');
  await stock.page.keyboard.press('Control+s');
  await expect.poll(() => body(results.stock.id)).toBe(expected.replace('For review', 'F!or review'));
  results.rollback = await body(results.stock.id);
  await stock.context.close();
}
