import { join } from 'node:path';
import { expect } from '@playwright/test';

const choices = ['left', 'center', 'right', 'justify', 'none'];
const html = (dirHeading, bodyAlignment) => '<h2 ' + dirHeading + '>نشرة</h2>'
  + '<p' + bodyAlignment + '>Morning edition</p><p' + bodyAlignment + '>Field notes</p><p>Owner: Ava.</p>';
const initial = html('style="text-align: left;" dir="rtl"', '');
const final = html('dir="rtl"', ' style="text-align: center;"');

export async function checkAlignment({ api, collection, selectInterface, openItem, out, report }) {
  report.alignment = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html',
      { toolbar: [...choices.map(value => 'align' + value), 'undo', 'redo'] });
    const record = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const resource = '/items/' + collection + '/' + record.id;
    const route = '/admin/content/' + collection + '/' + record.id;
    const { page, editor, context } = await openItem(side, route);
    const heading = editor.locator('h2');
    const focusAfterChoice = [];
    async function choose(value) {
      if (side === 'stock') {
        const items = page.locator('.toolbar-popover-items:visible');
        await page.locator('.wysiwyg .toolbar .toolbar-popover button').click();
        const buttons = items.getByRole('button');
        await expect(buttons).toHaveCount(choices.length);
        await buttons.nth(choices.indexOf(value)).click();
        if (await items.count()) await page.keyboard.press('Escape');
        await expect(items).toHaveCount(0);
      } else {
        const select = page.getByRole('combobox', { name: 'Text alignment' });
        await select.focus();
        await select.selectOption('align' + value);
      }
      if (side === 'fountain') await expect(editor).toBeFocused();
      focusAfterChoice.push({ value, editorFocused: await editor.evaluate(el => el === document.activeElement) });
    }
    report.stage = side + ' clear explicit left alignment on an RTL heading';
    await heading.click();
    await expect(heading).toHaveCSS('text-align', 'left');
    await choose('none');
    await expect(heading).toHaveAttribute('dir', 'rtl');
    await expect(heading).toHaveCSS('text-align', 'start');
    report.stage = side + ' align selected paragraphs';
    await editor.getByText('Field notes', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Shift+Home');
    const selection = () => page.evaluate(() => {
      const s = window.getSelection();
      return [s.toString().trim().replace(/\s+/gu, ' '), s.direction];
    });
    for (const value of ['left', 'right', 'justify', 'none', 'center']) {
      await choose(value);
      for (const p of [editor.locator('p').nth(0), editor.locator('p').nth(1)]) {
        await expect(p).toHaveCSS('text-align', value === 'none' ? 'start' : value);
      }
      await expect.poll(selection).toEqual(['Morning edition Field notes', 'backward']);
    }
    await editor.getByText('Field notes', { exact: true }).click();
    for (const [action, aligned] of [['Undo', false], ['Redo', true]]) {
      const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="' + action.toLowerCase() + '"])')
        : page.getByRole('button', { name: action, exact: true });
      await button.click();
      await expect(editor.locator('p').first()).toHaveCSS('text-align', aligned ? 'center' : 'start');
    }
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(final);
    await context.close();
    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('p').first()).toHaveCSS('text-align', 'center');
    await expect(fresh.editor.locator('h2')).toHaveCSS('direction', 'rtl');
    await fresh.editor.screenshot({ path: join(out, side + '-alignment.png') });
    await fresh.context.close();
    report.alignment[side] = { item: record.id, saved: final, focusAfterChoice };
  }
  await selectInterface('input-rich-text-html');
  const id = report.alignment.fountain.item;
  const fresh = await openItem('stock', '/admin/content/' + collection + '/' + id);
  report.stage = 'continue editing aligned text after rollback';
  await fresh.editor.getByText('Field notes', { exact: true }).click();
  await fresh.page.keyboard.press('End');
  await fresh.page.keyboard.insertText(' updated');
  await fresh.page.keyboard.press('Control+s');
  const saved = final.replace('Field notes', 'Field notes updated');
  await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(saved);
  await fresh.context.close();
  report.alignment.rollback = { item: id, saved };
}
