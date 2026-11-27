import { expect } from '@playwright/test';
import { join } from 'node:path';

export async function checkContributedMark({ api, collection, selectInterface, openItem, out, report }) {
  const stock = 'input-rich-text-html', fountain = 'fountain-rich-text-html';
  const source = '<p>Release timing</p>';
  const marked = '<p><span data-editorial-check="">Release timing</span></p>';
  const button = 'editorial-review:checked';
  const stockOptions = { extensions: ['editorial-review'], toolbar: ['undo', 'redo', button] };
  const binding = { title: 'Editorial check', button, inline: 'span', attributes: { 'data-editorial-check': '' } };
  const options = { ...stockOptions, fountainMarks: [binding] };
  const path = '/items/' + collection;
  const item = await api(path, { method: 'POST', body: JSON.stringify({ body: source }) });
  const route = '/admin/content/' + collection + '/' + item.id;
  const saved = async () => (await api(path + '/' + item.id)).body;
  const results = report.contributedMark = { extension: 'editorial-review', button, item: item.id };
  const span = 'span[data-editorial-check]';

  for (const [side, name, settings] of [['stock', stock, stockOptions], ['fountain', fountain, options]]) {
    await selectInterface(name, settings);
    const { editor, page, context } = await openItem(side, route);
    report.stage = 'apply the contributed mark in ' + side;
    const control = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="fact_check"])') :
      page.getByRole('button', { name: 'Editorial check', exact: true });
    await editor.locator('p').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    if (side === 'fountain') {
      await expect(control).toHaveAttribute('aria-pressed', 'true');
      await control.click();
      await expect(editor.locator(span)).toHaveCount(0);
      await page.keyboard.press('Control+z');
      await expect(editor.locator(span)).toHaveText('Release timing');
      await page.keyboard.press('Control+Shift+z');
      await expect(editor.locator(span)).toHaveCount(0);
      await page.keyboard.press('Control+s');
      await expect.poll(saved).toBe(source);
      // Saving an item can remount its editing surface.
      await editor.locator('p').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
    }
    await control.click();
    await expect(editor.locator(span)).toHaveText('Release timing');
    await expect(control).toBeVisible();
    await page.locator(side === 'stock' ? '.wysiwyg' : '.fountain-directus-field').screenshot({
      path: join(out, side + '-contributed-mark.png'),
    });
    await page.keyboard.press('Control+s');
    await expect.poll(saved).toBe(marked);
    results[side] = await saved();
    await context.close();
  }
  await selectInterface(fountain, { ...options, toolbar: ['undo'] });
  const hidden = await openItem('fountain', route);
  await expect(hidden.page.getByRole('button', { name: 'Editorial check' })).toHaveCount(0);
  await expect(hidden.editor.locator(span)).toHaveText('Release timing');
  await hidden.context.close();

  await selectInterface(fountain, { ...options, extensions: [] });
  const disabled = await openItem('fountain', route, { protectedSource: true });
  await expect(disabled.page.locator('.fountain-directus-stored pre')).toHaveText(marked);
  await expect(disabled.page.getByRole('button', { name: 'Editorial check' })).toHaveCount(0);
  await disabled.context.close();
  await selectInterface(stock, options);
  const restored = await openItem('stock', route);
  await restored.editor.locator(span).click();
  await restored.page.keyboard.press('Home');
  await restored.page.keyboard.press('ArrowRight');
  await restored.page.keyboard.insertText('!');
  await restored.page.keyboard.press('Control+s');
  await expect.poll(saved).toBe(marked.replace('Release', 'R!elease'));
  results.rollback = await saved();
  await restored.context.close();
}
