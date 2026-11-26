import { join } from 'node:path';
import { expect } from '@playwright/test';

const initial = '<h2 style="text-align: center;">Regional edition</h2><p>Editorial desk</p><p>Field notes</p>'
  + '<blockquote><ul><li><p>Projects</p><ul><li><p>القاهرة</p></li><li><p>Alexandria</p></li></ul></li>'
  + '<li><p>London</p></li></ul></blockquote><p>Owner: Ava.</p>';

export async function checkDirection({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.direction = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html',
      { toolbar: ['ltr', 'rtl', 'undo', 'redo'] });
    const rec = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const resource = '/items/' + collection + '/' + rec.id;
    const route = '/admin/content/' + collection + '/' + rec.id;
    const { editor, page, context } = await openItem(side, route);
    const button = (label, icon) => side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="' + icon + '"])')
      : page.getByRole('button', { name: label, exact: true });
    const rtl = button('Right-to-left text', 'format_textdirection_r_to_l');
    const ltr = button('Left-to-right text', 'format_textdirection_l_to_r');
    const heading = editor.locator('h2');
    report.stage = side + ' set a centered heading direction and undo';
    await heading.click();
    await rtl.click();
    await expect(heading).toHaveAttribute('dir', 'rtl');
    await expect(heading).toHaveCSS('text-align', 'center');
    await button('Undo', 'undo').click();
    await expect(heading).not.toHaveAttribute('dir');
    await button('Redo', 'redo').click();
    await expect(heading).toHaveAttribute('dir', 'rtl');

    report.stage = side + ' direct a backward selection';
    await editor.getByText('Field notes', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Shift+Home');
    for (const [dir, control] of [['rtl', rtl], ['ltr', ltr]]) {
      await control.click();
      for (const text of ['Editorial desk', 'Field notes']) {
        await expect(editor.locator('p').filter({ hasText: text })).toHaveAttribute('dir', dir);
      }
      await expect.poll(() => page.evaluate(() => {
        const selection = window.getSelection();
        return [selection.toString().trim().replace(/\s+/gu, ' '), selection.direction];
      })).toEqual(['Editorial desk Field notes', 'backward']);
      if (side === 'fountain') await expect(control).toHaveAttribute('aria-pressed', 'true');
    }

    report.stage = side + ' change direction inside a nested list and continue typing';
    const cairo = editor.getByText('القاهرة', { exact: true });
    await cairo.click();
    await page.keyboard.press('Home');
    const offset = await page.evaluate(() => window.getSelection().focusOffset);
    await rtl.click();
    await expect(cairo).toHaveCSS('direction', 'rtl');
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('١');
    const text = 'القاهرة'.slice(0, offset) + '١' + 'القاهرة'.slice(offset);
    await expect(editor.locator('ul ul p').first()).toHaveText(text);
    await expect(editor.locator('p').filter({ hasText: 'Owner: Ava.' })).not.toHaveAttribute('dir');
    await expect.poll(async () => (await api(resource)).body).toBe(initial);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toContain(text);
    const saved = (await api(resource)).body;
    results[side] = { item: rec.id, saved, caretOffset: offset };
    expect(saved).toContain('<h2 dir="rtl" style="text-align: center;">Regional edition</h2>');
    expect(saved).toContain('<p dir="ltr">Editorial desk</p><p dir="ltr">Field notes</p>');
    expect(saved).toContain('<blockquote dir="rtl">');
    if (side === 'fountain') expect(saved).toBe(results.stock.saved);
    await context.close();
    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('ul ul p').first()).toHaveCSS('direction', 'rtl');
    await expect(fresh.editor.getByText('Field notes', { exact: true })).toHaveCSS('direction', 'ltr');
    await fresh.editor.screenshot({ path: join(out, side + '-direction.png') });
    await fresh.context.close();
  }
  await selectInterface('input-rich-text-html');
  const { item, saved } = results.fountain;
  const fresh = await openItem('stock', '/admin/content/' + collection + '/' + item);
  report.stage = 'continue the bilingual brief after rollback';
  await fresh.editor.getByText('Field notes', { exact: true }).click();
  await fresh.page.keyboard.press('End');
  await fresh.page.keyboard.insertText(' updated');
  await fresh.page.keyboard.press('Control+s');
  const continued = saved.replace('Field notes', 'Field notes updated');
  await expect.poll(async () => (await api('/items/' + collection + '/' + item)).body).toBe(continued);
  await fresh.context.close();
  results.rollback = { item, saved: continued };
}
