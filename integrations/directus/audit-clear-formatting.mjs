import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkClearFormatting({ api, collection, selectInterface, openItem, out, report }) {
  const heading = '<h2 dir="ltr"><em>Release</em> <a href="/guide"><strong>field guide</strong></a></h2>';
  const list = '<ul><li><p>Keep this</p></li><li><p><u>Ship this</u></p></li></ul>';
  const quote = '<blockquote><p>Keep quoted</p><p><strong>Lift this</strong></p></blockquote>';
  const initial = heading + list + quote + '<p>Last paragraph</p>';
  const resource = '/items/' + collection;
  const item = await api(resource, { method: 'POST', body: JSON.stringify({ body: initial }) });
  const path = resource + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const result = report.clearFormatting = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['removeformat'] });
    await api(path, { method: 'PATCH', body: JSON.stringify({ body: initial }) });
    const { page, context, editor } = await openItem(side, route);
    const clear = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="format_clear"])')
      : page.getByRole('button', { name: 'Clear formatting', exact: true });
    report.stage = side + ' clear a formatted word in a linked heading';
    await editor.locator('h2 em').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe('guide');
    await clear.click();
    await expect(editor.locator('h2')).toHaveCount(0);
    const first = editor.locator('p').first();
    await expect(first).toHaveText('Release field guide');
    await expect(first.locator('em')).toHaveText('Release');
    await expect(first.locator('a strong')).toHaveText('field ');
    assert.equal(await first.getAttribute('dir'), null);
    await page.keyboard.press('Control+z');
    await expect(editor.locator('h2 a strong')).toHaveText('field guide');
    await expect(editor.locator('h2')).toHaveAttribute('dir', 'ltr');
    await page.keyboard.press('Control+Shift+z');
    await expect(editor.locator('h2')).toHaveCount(0);
    report.stage = side + ' clear a list item and a quote while retaining their siblings';
    for (const [text, wrapper] of [['Ship this', 'li'], ['Lift this', 'blockquote']]) {
      await editor.getByText(text, { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe(text);
      await clear.click();
      await expect(editor.locator(':scope > p').filter({ hasText: text })).toHaveText(text);
      await expect(editor.locator(wrapper + ' p')).toHaveCount(1);
      await expect(editor).toBeFocused();
      await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe(text);
    }
    await editor.screenshot({ path: join(out, side + '-clear-formatting.png') });
    await page.keyboard.insertText('Reviewed');
    await expect(editor.locator(':scope > p').filter({ hasText: /^Reviewed$/ })).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(editor.locator(':scope > p').filter({ hasText: /^Lift this$/ })).toHaveCount(1);
    assert.equal((await api(path)).body, initial);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await api(path)).body).toContain('<p>Lift this</p>');
    result[side] = (await api(path)).body;
    await context.close();
  }
  assert.equal(result.fountain, result.stock);
  await selectInterface('input-rich-text-html');
  const restored = await openItem('stock', route);
  await expect(restored.editor.locator('li')).toHaveText('Keep this');
  await expect(restored.editor.locator('blockquote')).toHaveText('Keep quoted');
  await expect(restored.editor.locator('p').first().locator('a')).toHaveAttribute('href', '/guide');
  await restored.context.close();
  result.reopenedInStock = true;
}
