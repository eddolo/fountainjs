import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkDividers({ api, collection, selectInterface, openItem, out, report }) {
  const initial = '<p>Lead <strong>detail</strong></p><p>Opening</p><p>Closing</p>';
  const item = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
  const resource = '/items/' + collection + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const results = report.dividers = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['hr'] });
    await api(resource, { method: 'PATCH', body: JSON.stringify({ body: initial }) });
    const { page, editor, context } = await openItem(side, route);
    const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="horizontal_rule"])')
      : page.getByRole('button', { name: 'Horizontal rule', exact: true });
    const paragraphs = editor.locator('p');
    report.stage = side + ' insert a rule between plain and bold text';
    await paragraphs.first().click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 'Lead '.length; i++) await page.keyboard.press('ArrowRight');
    await button.click();
    await expect(editor.locator('hr')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(editor.locator('hr')).toHaveCount(0);
    await expect(paragraphs.first()).toHaveText('Lead detail');
    await page.keyboard.press('Control+Shift+z');
    await expect(editor.locator('hr')).toHaveCount(1);
    await expect(editor.locator('strong')).toHaveText('detail');

    report.stage = side + ' insert at the beginning of a paragraph and continue typing';
    await paragraphs.filter({ hasText: /^Opening$/ }).click();
    await page.keyboard.press('Home');
    await button.click();
    await page.keyboard.insertText('New ');
    await expect(paragraphs.filter({ hasText: 'Opening' })).toHaveText('New Opening');
    report.stage = side + ' insert at the end of the document and continue typing';
    await paragraphs.filter({ hasText: /^Closing$/ }).click();
    await page.keyboard.press('End');
    await button.click();
    await expect(editor.locator('hr')).toHaveCount(3);
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('Signed.');
    const typedIn = await paragraphs.filter({ hasText: 'Signed.' }).innerText();
    await expect(paragraphs.last()).toHaveText('Signed.');
    await expect(editor.locator('hr')).toHaveCount(3);
    const rule = editor.locator('hr').first();
    const height = await rule.evaluate(el => el.getBoundingClientRect().height);
    assert.ok(height >= 1);
    report.stage = side + ' insert with a word selected and undo';
    await paragraphs.filter({ hasText: /^New Opening$/ }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe('Opening');
    await button.click();
    await expect(editor.locator('hr')).toHaveCount(4);
    const afterSelection = await paragraphs.allTextContents();
    results[side] = { afterSelection };
    await page.keyboard.press('Control+z');
    await expect(editor.locator('hr')).toHaveCount(3);
    await expect(paragraphs.filter({ hasText: /^New Opening$/ })).toHaveCount(1);
    await editor.screenshot({ path: join(out, side + '-dividers.png') });
    assert.equal((await api(resource)).body, initial);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await api(resource)).body).toContain('Signed.');
    const saved = (await api(resource)).body;
    Object.assign(results[side], { saved, height, typedIn });
    await context.close();
  }
  assert.equal(results.stock.saved, results.fountain.saved);
  assert.deepEqual(results.stock.afterSelection, results.fountain.afterSelection);
  await selectInterface('input-rich-text-html');
  const rollback = await openItem('stock', route);
  await expect(rollback.editor.locator('hr')).toHaveCount(3);
  await expect(rollback.editor.locator('strong')).toHaveText('detail');
  await expect(rollback.editor.locator('p').last()).toHaveText('Signed.');
  await rollback.context.close();
  results.reopenedInStock = true;
}
