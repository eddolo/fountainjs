import { expect } from '@playwright/test';
import { join } from 'node:path';

async function configureMarkInStudio({ page, api, collection, binding, out, report }) {
  const fieldPath = '/fields/' + collection + '/body';
  const settingsURL = new URL('/admin/settings/data-model/' + collection + '/body', page.url()).href;
  async function openSettings() {
    await page.goto(settingsURL);
    await page.getByText('Interface', { exact: true }).click();
  }
  await openSettings();
  report.stage = 'enter extension ID and mark definition in field settings';
  const ids = page.locator('[data-field="extensions"]');
  await ids.locator('input').fill('editorial-review');
  await ids.locator('input').press('Enter');
  await expect(ids.locator('.tag')).toHaveText('editorial-review');
  const definition = page.locator('[data-field="fountainMarks"] .CodeMirror');
  await expect(definition).toBeVisible();
  await definition.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(JSON.stringify([binding], null, 2));
  const toolbar = page.locator('[data-field="toolbar"]');
  await toolbar.locator('.v-input').click();
  await page.getByText(binding.title, { exact: true }).click();
  await page.locator('.v-drawer .sidebar').click({ position: { x: 4, y: 4 } });
  const save = page.locator('.v-drawer').getByRole('button', { name: 'Save', exact: true });
  await save.click();
  const expected = { extensions: ['editorial-review'], toolbar: ['undo', 'redo', binding.button], fountainMarks: [binding] };
  await expect.poll(async () => (await api(fieldPath)).meta.options).toMatchObject(expected);

  report.stage = 'reopen and inspect persisted extension field settings';
  await openSettings();
  await expect(ids.locator('.tag')).toHaveText('editorial-review');
  await expect(definition.locator('.CodeMirror-code')).toContainText(binding.button);
  await toolbar.locator('.v-input').click();
  await expect(page.getByText(binding.title, { exact: true })).toBeVisible();
  await page.locator('.v-drawer .sidebar').click({ position: { x: 4, y: 4 } });
  await page.locator('[data-field="fountainMarks"]').screenshot({ path: join(out, 'extension-mark-settings.png') });
  return expected;
}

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
    if (side === 'stock') {
      await selectInterface(name, settings);
    } else {
      await selectInterface(name, { toolbar: ['undo', 'redo'] });
      const admin = await openItem(side, route, { protectedSource: true });
      results.adminConfiguration = await configureMarkInStudio({ page: admin.page, api, collection, binding, out, report });
      await admin.context.close();
    }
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
