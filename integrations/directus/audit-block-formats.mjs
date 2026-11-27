import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkBlockFormats({ api, collection, selectInterface, openItem, out, report }) {
  const source = '<p class="existing" lang="en">Dispatch <strong>update</strong></p><p>For review</p>';
  const options = { toolbar: ['undo', 'redo'], customFormats: [
    { title: 'Section lead', block: 'h2', classes: 'section-lead', attributes: { title: 'Section lead' } },
    { title: 'For approval', selector: 'p,h2', attributes: { 'data-stage': 'review' } },
  ] };
  const path = '/items/' + collection;
  const body = async id => (await api(path + '/' + id)).body;
  const route = id => '/admin/content/' + collection + '/' + id;
  const results = report.blockFormats = {};
  async function apply(side, page, title) {
    if (side === 'stock') {
      await page.locator('.style-list-button').click();
      await page.locator('.style-list:visible').getByText(title, { exact: true }).click();
      await page.keyboard.press('Escape');
    } else {
      const menu = page.getByRole('combobox', { name: 'Styles' });
      const option = menu.locator('option:enabled').filter({ hasText: title });
      await menu.selectOption(await option.getAttribute('value'));
    }
  }
  for (const side of ['stock', 'fountain']) {
    const { id } = await api(path, { method: 'POST', body: JSON.stringify({ body: source }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { editor, page, context } = await openItem(side, route(id));
    report.stage = side + ' convert a paragraph to a section lead, then set approval metadata across blocks';
    await editor.locator('strong').click();
    await apply(side, page, 'Section lead');
    await expect(editor.locator('h2.section-lead strong')).toHaveText('update');
    await expect(editor.locator('h2.existing')).toHaveAttribute('lang', 'en');
    await editor.locator('h2').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Control+Shift+End');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toMatch(/Dispatch update[\s\S]+For review/);
    await apply(side, page, 'For approval');
    await expect(editor.locator('[data-stage="review"]')).toHaveCount(2);
    const history = action => side === 'stock'
      ? page.locator('.wysiwyg .toolbar button').filter({ has: page.locator('[data-icon="' + action.toLowerCase() + '"]') })
      : page.locator('.fountain-directus-toolbar').getByRole('button', { name: action, exact: true });
    await history('Undo').click();
    await expect(editor.locator('[data-stage="review"]')).toHaveCount(0);
    await history('Redo').click();
    await expect(editor.locator('[data-stage="review"]')).toHaveCount(2);
    await editor.locator('p').click();
    await editor.screenshot({ path: join(out, side + '-block-formats.png') });
    await page.keyboard.press('Control+s');
    await expect.poll(() => body(id)).toContain('data-stage="review"');
    results[side] = { id, html: await body(id) };
    await context.close();
  }
  expect(results.fountain.html).toBe(results.stock.html);
  const id = results.stock.id;
  await selectInterface('fountain-rich-text-html', options);
  const replacement = await openItem('fountain', route(id));
  report.stage = 'clear the section style while keeping heading, approval state and original metadata';
  await replacement.editor.locator('h2').click();
  await apply('fountain', replacement.page, 'Section lead');
  const heading = replacement.editor.locator('h2.existing');
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveAttribute('lang', 'en');
  await expect(heading).toHaveAttribute('data-stage', 'review');
  await expect(heading).not.toHaveAttribute('title');
  const cleared = results.stock.html.replace('existing section-lead', 'existing').replace(' title="Section lead"', '');
  await replacement.page.keyboard.press('Control+s');
  await expect.poll(() => body(id)).toBe(cleared);
  await replacement.context.close();
  await selectInterface('input-rich-text-html', options);
  const stock = await openItem('stock', route(id));
  report.stage = 'edit the formatted heading in stock after rollback';
  await stock.editor.locator('h2 strong').click();
  await stock.page.keyboard.press('Home');
  await stock.page.keyboard.insertText('Morning ');
  await stock.page.keyboard.press('Control+s');
  await expect.poll(() => body(id)).toBe(cleared.replace('Dispatch', 'Morning Dispatch'));
  results.rollback = await body(id);
  await stock.context.close();
}
