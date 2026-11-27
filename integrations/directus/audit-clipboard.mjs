import { join } from 'node:path';
import { expect } from '@playwright/test';

const initial = '<p>Send <strong>draft</strong></p><p>Inbox: pending</p><p>Archive</p>';
const edited = initial.replace('pending', '<strong>draft</strong>');
function control(side, page, label, icon) {
  return side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="' + icon + '"])')
    : page.getByRole('button', { name: label, exact: true });
}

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
    const paragraphs = editor.locator('p');
    const copy = control(side, page, 'Copy', 'content_copy');
    const cut = control(side, page, 'Cut', 'content_cut');
    const paste = control(side, page, 'Paste', 'content_paste');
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
    const expectedParagraphs = side === 'stock' ? ['Send draft', 'Inbox:', 'draft', 'Archive'] : ['Send draft', 'Inbox: draft', 'Archive'];
    await expect(paragraphs).toHaveText(expectedParagraphs);
    const pasted = paragraphs.nth(side === 'stock' ? 2 : 1);
    await expect(pasted.locator('strong')).toHaveText('draft');
    report.stage = side + ' cut and paste back at the same caret';
    await selectLastWord(page, pasted, 'draft');
    await cut.click();
    await expect(editor.locator('strong').filter({ hasText: /^draft$/ })).toHaveCount(1);
    await expect(paragraphs.nth(1)).toHaveText('Inbox:');
    await paste.click();
    await expect(paragraphs).toHaveText(expectedParagraphs);
    await expect(pasted.locator('strong')).toHaveText('draft');
    await expect.poll(async () => (await api(resource)).body).toBe(initial);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).not.toBe(initial);
    const saved = (await api(resource)).body;
    if (side === 'fountain') expect(saved).toBe(edited);
    await context.close();
    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('strong')).toHaveText(['draft', 'draft']);
    await expect(fresh.editor.locator('p')).toHaveText(expectedParagraphs);
    report.stage = side + ' delete all and recover the reopened content';
    await fresh.editor.locator('p').last().click();
    await control(side, fresh.page, 'Select all', 'select_all').click();
    await control(side, fresh.page, 'Delete selection', 'delete').click();
    await expect(fresh.editor).toHaveText('');
    await control(side, fresh.page, 'Undo', 'undo').click();
    await expect(fresh.editor.locator('p')).toHaveText(expectedParagraphs);
    await expect(fresh.editor.locator('strong')).toHaveText(['draft', 'draft']);
    await fresh.editor.locator('p').last().click();
    await fresh.editor.screenshot({ path: join(out, side + '-clipboard.png') });
    await fresh.context.close();
    results[side] = { item: rec.id, saved, externalRichPaste: 'bold draft' };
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
