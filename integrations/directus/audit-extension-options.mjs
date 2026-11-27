import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkExtensionOptions({ api, collection, selectInterface, openItem, out, report }) {
  const extension = 'editorial-review', button = extension + ':callout';
  const settings = { extensions: [extension], toolbar: [button] };
  const extensionOptions = { [extension]: { calloutKind: 'urgent' } };
  const binding = { title: 'Review callout', button, container: 'aside',
    attributes: { 'data-editorial-callout': 'review' }, attributeOptions: { 'data-editorial-callout': 'calloutKind' } };
  const earlier = '<aside data-editorial-callout="review"><p>Earlier review</p></aside>';
  const notes = '<p>Publication notes.</p>';
  const source = earlier + '<p>Check this release.</p>' + notes;
  const expected = earlier + '<aside data-editorial-callout="urgent"><p>Check this release.</p></aside>' + notes;
  const items = '/items/' + collection;
  const field = '/fields/' + collection + '/body';
  const result = report.extensionOptions = { source, expected };

  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: source }) });
    const route = '/admin/content/' + collection + '/' + id;
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html',
      stock ? { ...settings, extensionOptions } : { ...settings, fountainMarks: [binding] });
    if (!stock) {
      const { page, context } = await openItem(side, route);
      report.stage = 'set the installed extension option in Fountain field settings';
      const url = new URL('/admin/settings/data-model/' + collection + '/body', page.url()).href;
      await page.goto(url);
      await page.getByText('Interface', { exact: true }).click();
      const option = page.locator('[data-field="extensionOptions"] [data-field="calloutKind"] input');
      await expect(option).toHaveValue('review');
      await option.fill('urgent');
      await page.locator('.v-drawer').getByRole('button', { name: 'Save', exact: true }).click();
      await expect.poll(async () => (await api(field)).meta.options.extensionOptions).toEqual(extensionOptions);
      await page.goto(url);
      await page.getByText('Interface', { exact: true }).click();
      await expect(option).toHaveValue('urgent');
      await page.locator('[data-field="extensionOptions"]').screenshot({ path: join(out, 'extension-options-settings.png') });
      await context.close();
    }

    const { editor, page, context } = await openItem(side, route);
    report.stage = side + ' create a configured callout beside an existing callout';
    await expect(editor.locator('aside[data-editorial-callout="review"]')).toHaveText('Earlier review');
    await editor.getByText('Check this release.', { exact: true }).click();
    const control = stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="campaign"])')
      : page.getByRole('button', { name: binding.title, exact: true });
    await control.click();
    await expect(editor.locator('aside[data-editorial-callout="urgent"]')).toHaveText('Check this release.');
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(items + '/' + id)).body).toBe(expected);
    await context.close();

    const reopened = await openItem(side, route);
    await expect(reopened.editor.locator('aside[data-editorial-callout="review"]')).toHaveText('Earlier review');
    await expect(reopened.editor.locator('aside[data-editorial-callout="urgent"]')).toHaveText('Check this release.');
    await reopened.editor.screenshot({ path: join(out, side + '-extension-options.png') });
    result[side] = { saved: (await api(items + '/' + id)).body, options: (await api(field)).meta.options.extensionOptions };
    await reopened.context.close();
  }
}
