import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkSoftLength({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.softLength = {};
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const initial = '<h2>📰 Desk</h2><p><strong>Open</strong><br>at noon</p>';
  const expected = initial.replace('at noon', 'at noon locally. 📅');
  for (const side of ['stock', 'fountain']) {
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: initial }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { softLength: 30 });
    const { context, page, editor } = await openItem(side, route(id));
    report.stage = side + ' count the formatted brief and allow a save past its soft limit';
    const counter = page.locator(side === 'stock' ? '.wysiwyg .remaining' : '.fountain-directus-remaining');
    const observations = [];
    async function check(amount, warning, danger) {
      await expect(counter).toHaveText(String(amount));
      const classes = await counter.evaluate(node => Array.from(node.classList));
      expect(classes.includes('warning')).toBe(warning);
      expect(classes.includes('danger')).toBe(danger);
      observations.push({ amount, warning, danger });
    }
    await check(11, false, false);
    await editor.locator('p').click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' locally');
    await check(3, false, false);
    await page.keyboard.insertText('.');
    await check(2, true, false);
    await page.keyboard.insertText(' ');
    await check(1, true, true);
    await page.keyboard.insertText('📅');
    await check(-1, true, true);
    await page.keyboard.press('Backspace');
    await check(1, true, true);
    await page.keyboard.insertText('📅');
    await check(-1, true, true);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(items + '/' + id)).body).toBe(expected);
    await expect(counter).toHaveText('-1');
    await expect(editor.locator('h2')).toBeVisible();
    await page.screenshot({ path: join(out, side + '-soft-limit.png') });
    await context.close();
    report.stage = side + ' delete the heading emoji from the start of its line';
    const reopened = await openItem(side, route(id));
    const heading = reopened.editor.locator('h2');
    await heading.click();
    await reopened.page.keyboard.press('Home');
    await expect.poll(() => heading.evaluate(node => {
      const sel = document.getSelection();
      return node.contains(sel.focusNode) && sel.isCollapsed && sel.focusOffset === 0 &&
        sel.focusNode.textContent.startsWith('📰') && document.activeElement.contains(node);
    })).toBe(true);
    await reopened.page.keyboard.press('Delete');
    await expect(heading).toHaveText('Desk');
    const reopenedCounter = reopened.page.locator(side === 'stock' ? '.wysiwyg .remaining' : '.fountain-directus-remaining');
    await expect(reopenedCounter).toHaveText('1');
    await reopened.page.keyboard.press('Control+z');
    await expect(heading).toHaveText('📰 Desk');
    await expect(reopenedCounter).toHaveText('-1');
    results[side] = { id, saved: expected, observations, forwardDeleteRemaining: 1, undoRemaining: -1 };
    await reopened.context.close();
  }
  const id = results.fountain.id;
  await selectInterface('input-rich-text-html', { softLength: 30 });
  const back = await openItem('stock', route(id));
  await expect(back.page.locator('.wysiwyg .remaining')).toHaveText('-1');
  await back.context.close();
  await selectInterface('fountain-rich-text-html');
  const unset = await openItem('fountain', route(id));
  await expect(unset.page.locator('.fountain-directus-remaining')).toHaveCount(0);
  await expect(unset.editor.locator('h2')).toHaveText('📰 Desk');
  results.afterDisabling = (await api(items + '/' + id)).body;
  expect(results.afterDisabling).toBe(expected);
  await unset.context.close();
}
