import { join } from 'node:path';
import { expect } from '@playwright/test';

const wording = `Mina's "A&B" weighs 12\u00a0kg. <draft> literally &quot;.`;
const encoded = `Mina's "A&amp;B" weighs 12&nbsp;kg. &lt;draft&gt; literally &amp;quot;.`;
const expected = '<p>Editorial note</p><p><strong>' + encoded + '</strong></p>';

export async function checkTextEntities({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.textEntities = {};
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const value = async id => (await api(items + '/' + id)).body;
  const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: '<p>Editorial note</p><p>Draft</p>' }) });
  await selectInterface('input-rich-text-html', { toolbar: ['bold'] });
  const stock = await openItem('stock', route(id));
  report.stage = 'author punctuation, markup examples and a nonbreaking space in stock Data Studio';
  await stock.editor.getByText('Draft', { exact: true }).click();
  await stock.page.keyboard.press('End');
  await stock.page.keyboard.press('Shift+Home');
  await stock.page.keyboard.press('Control+b');
  await stock.page.keyboard.insertText(wording);
  await stock.page.keyboard.press('Control+s');
  await expect.poll(() => value(id)).toBe(expected);
  results.stock = await value(id);
  await stock.context.close();
  await selectInterface('fountain-rich-text-html', { toolbar: ['bold','undo','redo'] });
  const older = expected.replaceAll("'", '&#39;').replaceAll('"', '&quot;').replace('&nbsp;', '\u00a0');
  const oldItem = await api(items, { method: 'POST', body: JSON.stringify({ body: older }) });
  for (const [key, item, original] of [['stockHandover', id, expected], ['legacyFountain', oldItem.id, older]]) {
    const fresh = await openItem('fountain', route(item));
    report.stage = key + ' edit the heading and undo without rewriting the bold quotation';
    const strong = fresh.editor.locator('strong');
    await expect.poll(() => strong.textContent()).toBe(wording);
    await fresh.editor.getByText('Editorial note', { exact: true }).click();
    await fresh.page.keyboard.press('End');
    await fresh.page.keyboard.insertText(' approved');
    await fresh.page.keyboard.press('Control+z');
    await expect(fresh.editor.locator('p').first()).toHaveText('Editorial note');
    await fresh.page.keyboard.press('Control+Shift+z');
    await expect(fresh.editor.locator('p').first()).toHaveText('Editorial note approved');
    await fresh.page.keyboard.press('Control+s');
    const saved = original.replace('Editorial note', 'Editorial note approved');
    await expect.poll(() => value(item)).toBe(saved);
    results[key] = { item, saved };
    await fresh.context.close();
  }
  await selectInterface('input-rich-text-html');
  const rollback = await openItem('stock', route(id));
  report.stage = 'reopen in stock and edit within the quoted passage';
  await expect.poll(() => rollback.editor.locator('strong').textContent()).toBe(wording);
  await rollback.editor.screenshot({ path: join(out, 'stock-reopened-quotation.png') });
  await rollback.editor.locator('strong').click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' OK');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => value(id)).toBe(results.stockHandover.saved.replace('</strong>', ' OK</strong>'));
  results.rollback = await value(id);
  await rollback.context.close();
}
