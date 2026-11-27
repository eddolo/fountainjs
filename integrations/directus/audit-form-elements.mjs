import { join } from 'node:path';
import { expect } from '@playwright/test';

const form = '<form action="/search" method="get" class="search-form" id="site-search">'
  + '<label for="q">Search</label><input type="text" id="q" name="q" placeholder="Keywords" required="">'
  + '<select name="scope"><option value="all" selected="">All</option></select><textarea name="note" rows="3"></textarea>'
  + '<button type="submit" formaction="/search/advanced">Go</button></form>';
const original = '<p>Search guide.</p>' + form
  + '<p><label for="alias">Alias</label> <input id="alias" name="alias"></p><p>End.</p>';
const revised = original.replace('Alias', 'Short alias').replace('Search guide.', 'Updated search guide.');

export async function checkFormElements({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const read = async id => (await api(items + '/' + id)).body;
  const options = { keepFormElements: true, toolbar: ['undo', 'redo', 'code'] };
  const results = report.formElements = {};
  const liveControls = 'form,input,select,textarea,button';
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' edit a loose form label while the form stays inert';
    await expect(editor.locator(liveControls)).toHaveCount(0);
    const chips = editor.locator(stock ? '.raw-html' : '.fountain-directus-form');
    await expect(chips).toHaveCount(2);
    await expect(chips.first()).toHaveAttribute('contenteditable', 'false');
    const label = editor.locator(stock ? 'label[for=alias]' : '.fountain-directus-form-label');
    await label.click({ position: { x: 4, y: 6 } });
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('A');
    await page.keyboard.insertText('Short a');
    await expect(label).toHaveText('Short alias');
    await page.keyboard.press('Control+z');
    await expect(label).toHaveText('Alias');
    await page.keyboard.press('Control+Shift+z');
    await expect(label).toHaveText('Short alias');
    await editor.getByText('Search guide.', { exact: true }).click({ position: { x: 8, y: 8 } });
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('S');
    await page.keyboard.insertText('Updated s');

    expect(await read(id)).toBe(original);
    await page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(revised);
    await context.close();

    const fresh = await openItem(side, route(id));
    await expect(fresh.editor.locator(liveControls)).toHaveCount(0);
    await expect(fresh.editor.getByText('Short alias', { exact: true })).toBeVisible();
    await fresh.editor.screenshot({ path: join(out, side + '-form-elements.png') });
    results[side] = { id, saved: await read(id) };
    await fresh.context.close();
  }

  await selectInterface('input-rich-text-html', options);
  const { id } = results.fountain;
  const rollback = await openItem('stock', route(id));
  report.stage = 'reopen the preserved form in stock and save another text edit';
  await expect(rollback.editor.locator('.raw-html')).toHaveCount(2);
  await rollback.editor.getByText('End.', { exact: true }).click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' Reviewed.');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => read(id)).toBe(revised.replace('End.', 'End. Reviewed.'));
  results.rollback = { id, saved: await read(id) };
  await rollback.context.close();
}
