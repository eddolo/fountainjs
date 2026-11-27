import { join } from 'node:path';
import { expect } from '@playwright/test';

const formats = [
  ['date', 'Date', '2030-03-09'],
  ['time', 'Time', '05:06:07'],
  ['datetime', 'Date & Time', '2030-03-09 05:06:07'],
  ['locale', 'Localized'],
  ['locale', 'Localized'],
];
const template = values => values.map((value, index) =>
  '<p>' + formats[index][1].replace('&', '&amp;') + ' — <strong>' + value + '</strong>.</p>').join('');

export async function checkDateTime(context) {
  // A UK account on the browser's US locale makes using the wrong locale observable.
  const account = await context.api('/users/me?fields=language');
  const setLanguage = language => context.api('/users/me', { method: 'PATCH', body: JSON.stringify({ language }) });
  await setLanguage('en-GB');
  try {
    await compareDateTime(context);
  } finally {
    await setLanguage(account.language);
  }
}

async function compareDateTime({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.dateTime = { accountLanguage: 'en-GB' };
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const value = async id => (await api(items + '/' + id)).body;
  for (const side of ['stock', 'fountain']) {
    const values = formats.map(() => 'stamp');
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: template(values) }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html',
      { toolbar: ['insertdatetime', 'undo', 'redo'] });
    const { page, context, editor } = await openItem(side, route(id));
    const historyButton = name => side === 'stock'
      ? page.locator('.wysiwyg .toolbar button').filter({ has: page.locator('[data-icon="' + name.toLowerCase() + '"]') })
      : page.getByRole('group', { name: 'Rich text formatting' }).getByRole('button', { name, exact: true });
    for (const [index, [key, label, expected]] of formats.entries()) {
      report.stage = side + ' replace selected bold text with ' + label;
      const instant = await page.evaluate(day => new Date(2030, 2, day, 5, 6, 7).getTime(), index === 4 ? 10 : 9);
      await page.clock.setFixedTime(instant);
      const stamp = expected ?? await page.evaluate(() => new Date().toLocaleString('en-GB'));
      const slot = editor.locator('strong').nth(index);
      await slot.dblclick();
      if (side === 'stock') {
        await page.locator('.datetime-button').click();
        await page.getByText(label, { exact: true }).click();
        // Data Studio can leave the stock menu over the next paragraph.
        await page.keyboard.press('Escape');
      } else {
        const menu = page.getByRole('combobox', { name: 'Insert Date/Time' });
        await menu.selectOption(key);
        await expect(menu).toHaveValue('');
      }
      await expect(slot).toHaveText(stamp);
      if (index === 0) {
        await historyButton('Undo').click();
        await expect(slot).toHaveText('stamp');
        await historyButton('Redo').click();
        await expect(slot).toHaveText(stamp);
      }
      values[index] = stamp;
    }
    await editor.screenshot({ path: join(out, side + '-timestamps.png') });
    await page.keyboard.press('Control+s');
    await expect.poll(() => value(id)).toBe(template(values));
    results[side] = { id, saved: await value(id) };
    await context.close();
  }
  expect(results.fountain.saved).toBe(results.stock.saved);
  await selectInterface('input-rich-text-html');
  const { page, context, editor } = await openItem('stock', route(results.fountain.id));
  report.stage = 'continue editing the saved Fountain timestamps in stock';
  await expect(editor.locator('strong')).toHaveCount(formats.length);
  await editor.locator('p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Reviewed.');
  await page.keyboard.press('Control+s');
  await expect.poll(() => value(results.fountain.id)).toBe(results.fountain.saved.replace(/<\/p>$/, ' Reviewed.</p>'));
  results.rollback = await value(results.fountain.id);
  await context.close();
}
