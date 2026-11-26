import { join } from 'node:path';
import { expect } from '@playwright/test';

const marker = '<!-- pagebreak -->';
const initial = '<h2>Print brief</h2>' + marker + '<p>FirstSecond</p><p>End</p>';
const final = '<h2>Print brief</h2>' + marker + '<p>First</p>' + marker + '<p>Next: Second</p><p>End</p>';

export async function checkPageBreak({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.pageBreak = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html',
      { toolbar: ['pagebreak', 'undo', 'redo'] });
    const item = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const resource = '/items/' + collection + '/' + item.id;
    const route = '/admin/content/' + collection + '/' + item.id;
    const { context, page, editor } = await openItem(side, route);
    const breaks = editor.locator('[data-page-break]');
    const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="insert_page_break"])')
      : page.getByRole('button', { name: 'Page break', exact: true });
    report.stage = side + ' insert a break in a paragraph and use history';
    await expect(breaks).toHaveCount(1);
    async function splitParagraph() {
      await editor.getByText('FirstSecond', { exact: true }).click();
      await page.keyboard.press('Home');
      for (let i = 0; i < 'First'.length; i++) await page.keyboard.press('ArrowRight');
      await button.click();
    }
    await splitParagraph();
    await expect(breaks).toHaveCount(2);
    await expect(editor.locator('p')).toHaveText(['First', 'Second', 'End']);
    await page.keyboard.press('Control+z');
    await expect(breaks).toHaveCount(1);
    await expect(editor.locator('p').first()).toHaveText('FirstSecond');
    await page.keyboard.press('Control+Shift+z');
    await expect(breaks).toHaveCount(2);
    await page.keyboard.press('Control+z');
    report.stage = side + ' type immediately after inserting a page break';
    await splitParagraph();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('Next: ');
    await expect(editor.locator('p')).toHaveText(['First', 'Next: Second', 'End']);
    await expect(breaks).toHaveCount(2);
    await expect.poll(async () => (await api(resource)).body).toBe(initial);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(final);
    await context.close();

    const fresh = await openItem(side, route);
    report.stage = side + ' select and delete a stored break';
    const savedBreaks = fresh.editor.locator('[data-page-break]');
    await expect(savedBreaks).toHaveCount(2);
    await expect(savedBreaks.last()).toHaveCSS('border-top-style', 'dashed');
    await fresh.editor.screenshot({ path: join(out, side + '-page-break.png') });
    await savedBreaks.last().click();
    await fresh.page.keyboard.press('Delete');
    await expect(savedBreaks).toHaveCount(1);
    await fresh.page.keyboard.press('Control+s');
    const removed = final.replace('<p>First</p>' + marker, '<p>First</p>');
    await expect.poll(async () => (await api(resource)).body).toBe(removed);
    await fresh.context.close();
    results[side] = { item: item.id, saved: final, removed };
  }
  await selectInterface('input-rich-text-html');
  const { item, removed } = results.fountain;
  const fresh = await openItem('stock', '/admin/content/' + collection + '/' + item);
  report.stage = 'continue after rolling a page-break field back to stock';
  await expect(fresh.editor.locator('[data-page-break]')).toHaveCount(1);
  await fresh.editor.getByText('End', { exact: true }).click();
  await fresh.page.keyboard.press('End');
  await fresh.page.keyboard.insertText(' of brief');
  await fresh.page.keyboard.press('Control+s');
  const saved = removed.replace('End</p>', 'End of brief</p>');
  await expect.poll(async () => (await api('/items/' + collection + '/' + item)).body).toBe(saved);
  await fresh.context.close();
  results.rollback = { item, saved };
}
