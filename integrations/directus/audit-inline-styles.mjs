import { join } from 'node:path';
import { expect } from '@playwright/test';

const css = 'p { color: red; }';
const original = '<style media="print">' + css + '</style>'
  + '<h2 style="letter-spacing: 2px;">Release brief</h2>'
  + '<p style="text-align: center; margin-left: 40px;">Review notes.</p>'
  + '<p><span style="color: rgb(255, 0, 0); white-space: pre-wrap;">Budget</span></p><p>End.</p>';
const revised = original.replace('text-align: center', 'text-align: right').replace('Review notes.', 'Review notes confirmed.');
const choices = ['left', 'center', 'right', 'justify', 'none'];

export async function checkInlineStyles({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const read = async id => (await api(items + '/' + id)).body;
  const options = { keepInlineStyles: true, toolbar: [...choices.map(value => 'align' + value), 'undo', 'redo', 'code'] };
  const results = report.inlineStyles = {};
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' align a styled paragraph without losing its indentation';
    await expect(editor.locator('style')).toHaveCount(0);
    await expect(editor.locator(stock ? '[data-style-tag] pre' : '.fountain-directus-stylesheet pre')).toHaveText(css);
    await expect(editor.locator('h2')).toHaveCSS('letter-spacing', '2px');
    const notes = editor.locator('p').filter({ hasText: /^Review notes(?: confirmed)?\.$/ });
    await expect(notes).toHaveCSS('margin-left', '40px');
    await notes.click();
    if (stock) {
      await page.locator('.wysiwyg .toolbar .toolbar-popover button').click();
      await page.locator('.toolbar-popover-items:visible').getByRole('button').nth(choices.indexOf('right')).click();
    } else {
      await page.getByRole('combobox', { name: 'Text alignment' }).selectOption('alignright');
    }
    await expect(notes).toHaveCSS('text-align', 'right');
    await expect(notes).toHaveCSS('margin-left', '40px');
    await notes.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(' confirmed.');
    expect(await read(id)).toBe(original);
    await page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(revised);
    await context.close();

    const reopened = await openItem(side, route(id));
    await expect(reopened.editor.locator('p').filter({ hasText: /^Review notes confirmed\.$/ })).toHaveCSS('margin-left', '40px');
    await expect(reopened.editor.getByText('Budget', { exact: true })).toHaveCSS('white-space', 'pre-wrap');
    await reopened.editor.screenshot({ path: join(out, side + '-inline-styles.png') });
    results[side] = { id, saved: await read(id) };
    await reopened.context.close();
  }
  await selectInterface('input-rich-text-html', options);
  const { id } = results.fountain;
  const rollback = await openItem('stock', route(id));
  report.stage = 'continued editing after rollback retains stylesheet and text formatting';
  await rollback.editor.getByText('End.', { exact: true }).click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' Reviewed.');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => read(id)).toBe(revised.replace('End.', 'End. Reviewed.'));
  results.rollback = { id, saved: await read(id) };
  await rollback.context.close();
}
