import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkFullscreen({ api, collection, selectInterface, openItem, out, report }) {
  const initial = '<h2>Launch review</h2><p>Owner: <strong>Ada</strong></p><p>Release Monday</p>' +
    Array.from({ length: 32 }, (_, i) => '<p>Review item ' + (i + 1) + '</p>').join('');
  const expected = initial.replace('Monday', 'Friday.');
  const items = '/items/' + collection;
  const item = await api(items, { method: 'POST', body: JSON.stringify({ body: initial }) });
  const path = items + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const receipt = report.fullscreen = {};
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['code', 'fullscreen'] });
    await api(path, { method: 'PATCH', body: JSON.stringify({ body: initial }) });
    const { page, editor, context } = await openItem(side, route);
    const field = page.locator(stock ? '.wysiwyg' : '.fountain-directus-field');
    const toggle = stock ? field.locator('.toolbar button:has([data-icon="zoom_out_map"])')
      : field.getByRole('button', { name: 'Full screen' });
    const expanded = stock ? /\bfullscreen\b/ : /\bfountain-directus-fullscreen\b/;
    report.stage = side + ' select a word and expand its item field';
    await editor.getByText('Release Monday', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    await toggle.click();
    await expect(field).toHaveClass(expanded);
    await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe('Monday');
    const viewport = page.viewportSize();
    const frame = await field.boundingBox();
    assert.deepEqual(frame, { x: 0, y: 0, ...viewport });
    await page.keyboard.insertText('Friday');
    await expect(editor.getByText('Release Friday', { exact: true })).toBeVisible();
    const scroll = field.locator(stock ? '.editor-content' : '[data-fountain-root]');
    await scroll.hover();
    await page.mouse.wheel(0, 900);
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(toggle).toBeInViewport();
    await scroll.evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: join(out, side + '-fullscreen.png') });
    report.stage = side + ' use the source drawer above the expanded field';
    const source = stock ? field.locator('.toolbar button:has([data-icon="html"])') : field.getByRole('button', { name: 'Edit HTML source' });
    await source.click();
    const drawer = page.locator('.v-drawer');
    await expect(drawer).toBeVisible();
    if (stock) await drawer.locator('.CodeMirror-lines').click();
    else await drawer.getByRole('textbox', { name: 'HTML source' }).click();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    const stayedExpanded = await field.evaluate(el => getComputedStyle(el).position === 'fixed');
    if (!stock) assert.equal(stayedExpanded, true);
    if (!stayedExpanded) await toggle.click();
    report.stage = side + ' exit with Escape and continue at the same caret';
    await editor.getByText('Release Friday', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Escape');
    await expect(field).not.toHaveClass(expanded);
    await page.keyboard.insertText('.');
    await expect(editor.getByText('Release Friday.', { exact: true })).toBeVisible();
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(field).toHaveClass(expanded);
    if (!stock) {
      await expect(editor).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(source).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(editor).toBeFocused();
    }
    await toggle.click();
    await expect(field).not.toHaveClass(expanded);
    assert.equal((await api(path)).body, initial);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await api(path)).body).toBe(expected);
    receipt[side] = { frame, drawerEscapeKeptFullscreen: stayedExpanded, saved: expected };
    await context.close();
  }
  await selectInterface('input-rich-text-html');
  const restored = await openItem('stock', route);
  await expect(restored.editor.locator('strong')).toHaveText('Ada');
  await expect(restored.editor.getByText('Release Friday.', { exact: true })).toBeVisible();
  await restored.context.close();
  receipt.reopenedInStock = true;
}
