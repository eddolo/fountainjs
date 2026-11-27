import { join } from 'node:path';
import { expect } from '@playwright/test';

const col = '<col style="min-width: 25px;">';
const source = '<table style="min-width: 50px;"><colgroup>' + col + col + '</colgroup><tbody>'
  + '<tr><th colspan="2" rowspan="1"><p>Delivery estimate</p></th></tr>'
  + '<tr><td colspan="1" rowspan="1"><p>Stage</p></td><td colspan="1" rowspan="1"><p>Draft</p></td></tr></tbody></table><p>Delivery notes</p>';
const edited = source.replace('Draft', 'Draft ready');

export async function checkTableGuides({ api, collection, selectInterface, openItem, out, report }) {
  const original = (await api('/settings')).custom_css;
  const setCSS = custom_css => api('/settings', { method: 'PATCH', body: JSON.stringify({ custom_css }) });
  // Exercise a real borderless project theme while leaving the stored item untouched.
  await setCSS((original ?? '') + '\n:is(.ProseMirror, .fountain-editor)[contenteditable] table :is(th, td) { border: none; }');
  const results = report.tableGuides = {};
  const options = { toolbar: ['visualaid', 'undo', 'redo'] };
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const body = async id => (await api(items + '/' + id)).body;
  try {
    for (const side of ['stock', 'fountain']) {
      const stock = side === 'stock';
      await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
      const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: source }) });
      const { editor, page, context } = await openItem(side, route(id));
      const button = (name, icon) => stock
        ? page.locator('.wysiwyg .toolbar button').filter({ has: page.locator('[data-icon="' + icon + '"]') })
        : page.getByRole('button', { name, exact: true });
      const guides = button('View invisible elements', 'border_clear');
      const undo = button('Undo', 'undo');
      const save = page.getByRole('button', { name: 'Save', exact: true });
      const cells = editor.locator('th, td');
      const borders = () => cells.evaluateAll(elements => elements.map(el => getComputedStyle(el).borderTopStyle));
      report.stage = side + ' compare normal and guided table borders without dirtying the item';
      await expect.poll(borders).toEqual(['none', 'none', 'none']);
      await editor.screenshot({ path: join(out, side + '-borderless.png') });
      await guides.focus();
      await page.keyboard.press('Space');
      await expect.poll(borders).toEqual(['dashed', 'dashed', 'dashed']);
      if (!stock) await expect(guides).toHaveAttribute('aria-pressed', 'true');
      const layout = await editor.evaluate(root => {
        const table = root.querySelector('table').getBoundingClientRect();
        const notes = root.lastElementChild.getBoundingClientRect();
        return { topInset: table.top - root.getBoundingClientRect().top, followingGap: notes.top - table.bottom };
      });
      await expect(undo).toBeDisabled();
      await expect(save).toBeDisabled();
      await editor.screenshot({ path: join(out, side + '-guides.png') });
      await guides.click();
      await expect.poll(borders).toEqual(['none', 'none', 'none']);
      await guides.click();
      report.stage = side + ' edit the final cell with guides enabled, undo, redo and save';
      await cells.last().getByText('Draft').click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' ready');
      await undo.click();
      await expect(cells.last()).toHaveText('Draft');
      await expect.poll(borders).toEqual(['dashed', 'dashed', 'dashed']);
      await button('Redo', 'redo').click();
      await expect(cells.last()).toHaveText('Draft ready');
      await page.keyboard.press('Control+s');
      await expect.poll(() => body(id)).toBe(edited);
      results[side] = { id, saved: await body(id), layout };
      await context.close();
      const fresh = await openItem(side, route(id));
      await expect(fresh.editor.locator('th')).toHaveCSS('border-top-style', 'none');
      await fresh.context.close();
    }
    expect(results.fountain.layout).toEqual(results.stock.layout);
    await selectInterface('input-rich-text-html', options);
    const stock = await openItem('stock', route(results.fountain.id));
    await expect(stock.editor.locator('th')).toHaveAttribute('colspan', '2');
    await stock.editor.getByText('Draft ready').click();
    await stock.page.keyboard.press('End');
    await stock.page.keyboard.insertText(' today');
    await stock.page.keyboard.press('Control+s');
    await expect.poll(() => body(results.fountain.id)).toBe(edited.replace('Draft ready', 'Draft ready today'));
    results.rollback = await body(results.fountain.id);
    await stock.context.close();
  } finally {
    await setCSS(original);
  }
}
