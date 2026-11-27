import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkLegacyEmphasis({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const body = async id => (await api(items + '/' + id)).body;
  const source = '<p><b>Release</b> notes</p><p><i>Morning</i> edition</p><p><strong>Desk</strong> <em>copy</em></p><p>Reviewed</p>';
  const expected = '<p><b>Release notes</b></p><p><i>Morning edition</i></p><p><strong>Desk</strong> <em>copy</em></p><p><strong>Reviewed</strong></p>';
  const options = { keepLegacyEmphasisTags: true, toolbar: ['bold', 'italic', 'undo', 'redo'] };
  const results = report.legacyEmphasis = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: source }) });
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' extend imported emphasis and apply bold to fresh text';
    await expect(editor.locator('b')).toHaveText('Release');
    await expect(editor.locator('i')).toHaveText('Morning');
    for (const [index, action, tag, text] of [[0, 'Bold', 'b', 'Release notes'], [1, 'Italic', 'i', 'Morning edition'], [3, 'Bold', 'strong', 'Reviewed']]) {
      const paragraph = editor.locator('p').nth(index);
      await paragraph.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      await expect.poll(() => page.evaluate(() => document.getSelection().toString())).toBe(text);
      const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="format_' + action.toLowerCase() + '"])')
        : page.locator('.fountain-directus-toolbar').getByRole('button', { name: action, exact: true });
      await button.click();
      try {
        await expect.poll(() => paragraph.locator(tag).allTextContents().then(runs => runs.join(''))).toBe(text);
      } catch (error) {
        results.observed = await paragraph.innerHTML();
        throw error;
      }
    }
    await expect(editor.locator('p').last().locator('strong')).toHaveText('Reviewed');
    // Formatting can finish before the toolbar returns focus to the editor.
    await expect(editor).toBeFocused();
    await editor.press('Control+z');
    await expect(editor.locator('p').last().locator('strong')).toHaveCount(0);
    await editor.press('Control+Shift+z');
    await expect(editor.locator('p').last().locator('strong')).toHaveText('Reviewed');
    await page.keyboard.press('Control+s');
    await expect.poll(() => body(id)).toBe(expected);
    await expect(editor.locator('p').nth(1)).toHaveText('Morning edition');
    await editor.screenshot({ path: join(out, side + '-legacy-emphasis.png') });
    results[side] = { id, saved: await body(id) };
    await context.close();
  }
  const id = results.fountain.id;
  await selectInterface('input-rich-text-html', options);
  const back = await openItem('stock', route(id));
  report.stage = 'reopen Fountain markup in stock and edit inside the original italic run';
  await back.editor.locator('i').click();
  await back.page.keyboard.press('Home');
  await back.page.keyboard.press('ArrowRight');
  await back.page.keyboard.insertText('!');
  await back.page.keyboard.press('Control+s');
  await expect.poll(() => body(id)).toBe(expected.replace('Morning edition', 'M!orning edition'));
  results.rollback = await body(id);
  await back.context.close();
  await selectInterface('fountain-rich-text-html', { ...options, keepLegacyEmphasisTags: false });
  const guarded = await openItem('fountain', route(id), { protectedSource: true });
  await expect(guarded.page.getByRole('button', { name: 'Review visual editing changes' })).toBeVisible();
  await expect(guarded.editor.locator('pre')).toHaveText(results.rollback);
  expect(await body(id)).toBe(results.rollback);
  await guarded.context.close();
}
