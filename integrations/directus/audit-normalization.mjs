import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkNormalization({ api, collection, selectInterface, openItem, out, report }) {
  const original = '<marquee data-team="desk">Publish Monday.</marquee><p>Owner: <strong>Ada</strong>.</p>';
  const normalized = '<p>Publish Monday.</p><p>Owner: <strong>Ada</strong>.</p>';
  const revised = normalized.replace('Publish Monday.', 'Publish Monday. Approved.');
  const items = '/items/' + collection;
  const item = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
  const path = items + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const receipt = report.normalization = { original, normalized };
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html');
    await api(path, { method: 'PATCH', body: JSON.stringify({ body: original }) });
    const { page, editor: protectedField, context } = await openItem(side, route, { protectedSource: true });
    const openReview = () => stock ? protectedField.click()
      : page.getByRole('button', { name: 'Review visual editing changes' }).click();
    const dialog = page.locator(stock ? '.normalization-warning-dialog' : '.v-drawer');
    const accept = dialog.getByRole('button', { name: stock ? 'Edit Anyway' : 'Use visual editor' });
    report.stage = side + ' inspect the conversion and cancel';
    await openReview();
    if (stock) {
      await dialog.getByText('View changes', { exact: true }).click();
      await expect(dialog.locator('.line--removed').first()).toContainText('marquee');
    } else {
      assert.deepEqual(await dialog.locator('pre').allTextContents(), [original, normalized]);
      await expect(dialog.locator('marquee')).toHaveCount(0);
    }
    await dialog.screenshot({ path: join(out, side + '-normalization.png') });
    if (stock) await dialog.getByRole('button', { name: 'Keep Read-only' }).click();
    else await dialog.locator('.close-button').click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(stock ? '.tiptap[contenteditable=true]' : '.fountain-editor[contenteditable=true]')).toHaveCount(0);
    assert.equal((await api(path)).body, original);

    report.stage = side + ' accept visual editing, leave without editing, and reopen';
    await openReview();
    await accept.click();
    const visual = page.locator(stock ? '.tiptap.ProseMirror[contenteditable=true]' : '.fountain-editor[contenteditable=true]');
    await expect(visual.locator('p').first()).toHaveText('Publish Monday.');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await page.reload();
    await openReview();
    await accept.click();
    report.stage = side + ' edit the converted text and save';
    await visual.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Approved.');
    await expect(visual.locator('strong')).toHaveText('Ada');
    assert.equal((await api(path)).body, original);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await api(path)).body).toBe(revised);
    receipt[side] = { saved: revised };
    await context.close();
  }
  await selectInterface('input-rich-text-html');
  const restored = await openItem('stock', route);
  await expect(restored.editor.locator('p').first()).toHaveText('Publish Monday. Approved.');
  await expect(restored.editor.locator('strong')).toHaveText('Ada');
  await restored.context.close();
  receipt.reopenedInStock = true;
}
