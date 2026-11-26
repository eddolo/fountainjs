import { join } from 'node:path';
import { expect } from '@playwright/test';

const initial = '<p>Send <strong>draft</strong></p><p>Inbox: pending</p><p>Archive</p>';
const edited = initial.replace('pending', '<strong>draft</strong>');

async function selectLastWord(page, paragraph, word) {
  await paragraph.click();
  await page.keyboard.press('End');
  for (let i = 0; i < word.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe(word);
}

export async function checkClipboard({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.clipboard = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html',
      { toolbar: ['cut', 'copy', 'paste', 'selectall', 'remove', 'undo'] });
    const rec = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const resource = '/items/' + collection + '/' + rec.id;
    const route = '/admin/content/' + collection + '/' + rec.id;
    const { editor, page, context } = await openItem(side, route);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    const button = (label, icon) => side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="' + icon + '"])')
      : page.getByRole('button', { name: label, exact: true });
    const paragraphs = editor.locator('p');
    const copy = button('Copy', 'content_copy');
    const cut = button('Cut', 'content_cut');
    const paste = button('Paste', 'content_paste');
    report.stage = side + ' copy a bold word into an external rich-text editor';
    await paragraphs.first().click();
    await expect(copy).toBeDisabled();
    await expect(cut).toBeDisabled();
    await selectLastWord(page, paragraphs.first(), 'draft');
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('draft');
    const external = await context.newPage();
    await external.setContent('<main aria-label="External editor" contenteditable="true"></main>');
    const externalEditor = external.getByRole('main');
    await externalEditor.click();
    await external.keyboard.press('Control+v');
    await expect(externalEditor).toHaveText('draft');
    await expect.poll(() => externalEditor.evaluate(el => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      return text && Number(getComputedStyle(text.parentElement).fontWeight);
    })).toBeGreaterThanOrEqual(600);
    await external.close();
    await page.bringToFront();

    report.stage = side + ' replace text with the rich copy in the original field';
    await selectLastWord(page, paragraphs.nth(1), 'pending');
    await paste.click();
    await expect(paragraphs.nth(1)).toHaveText('Inbox: draft');
    await expect(paragraphs.nth(1).locator('strong')).toHaveText('draft');
    report.stage = side + ' cut and paste back at the same caret';
    await selectLastWord(page, paragraphs.nth(1), 'draft');
    await cut.click();
    await expect(paragraphs.nth(1)).toHaveText('Inbox:');
    await paste.click();
    await expect(paragraphs.nth(1)).toHaveText('Inbox: draft');
    await expect(paragraphs.nth(1).locator('strong')).toHaveText('draft');
    report.stage = side + ' delete all and recover the draft';
    await button('Select all', 'select_all').click();
    await button('Delete selection', 'delete').click();
    await expect(editor).toHaveText('');
    await button('Undo', 'undo').click();
    await expect(paragraphs).toHaveText(['Send draft', 'Inbox: draft', 'Archive']);
    await expect.poll(async () => (await api(resource)).body).toBe(initial);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(edited);
    await context.close();
    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('strong')).toHaveText(['draft', 'draft']);
    await fresh.editor.screenshot({ path: join(out, side + '-clipboard.png') });
    await fresh.context.close();
    results[side] = { item: rec.id, saved: edited, externalRichPaste: 'bold draft' };
  }
  await selectInterface('input-rich-text-html');
  const id = results.fountain.item;
  const fresh = await openItem('stock', '/admin/content/' + collection + '/' + id);
  report.stage = 'continue after rolling a rich-pasted field back to stock';
  await fresh.editor.getByText('Archive', { exact: true }).click();
  await fresh.page.keyboard.press('End');
  await fresh.page.keyboard.insertText(' today');
  await fresh.page.keyboard.press('Control+s');
  const continued = edited.replace('Archive', 'Archive today');
  await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(continued);
  await fresh.context.close();
  results.rollback = { item: id, saved: continued };
}
