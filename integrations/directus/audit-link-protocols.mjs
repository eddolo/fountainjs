import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkLinkProtocols({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const body = async id => (await api(items + '/' + id)).body;
  const options = { toolbar: ['customLink', 'unlink', 'undo', 'redo'], linkProtocols: ['issue'] };
  const form = new FormData();
  const bytes = await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url));
  form.append('file', new Blob([bytes], { type: 'image/png' }), 'review-legend.png');
  const asset = await api('/files', { method: 'POST', body: form });
  const image = '<img src="/assets/' + asset.id + '.png" alt="Severity legend">';
  const original = '<p>Review ticket</p><figure>' + image + '<figcaption>Severity</figcaption></figure><p>End.</p>';
  const expected = '<p>Review <a href="issue:42">ticket</a></p><figure><a href="issue:43">' + image + '</a><figcaption>Severity</figcaption></figure><p>End.</p>';
  const results = report.linkProtocols = {};
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', stock ? options : { ...options, linkProtocols: [] });
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
    if (!stock) {
      const admin = await openItem(side, route(id));
      report.stage = 'administrator enables the issue protocol on this field';
      await admin.page.goto(new URL('/admin/settings/data-model/' + collection + '/body', admin.page.url()).href);
      await admin.page.getByText('Interface', { exact: true }).click();
      const input = admin.page.locator('[data-field="linkProtocols"] input');
      await input.fill('Issue://');
      await input.press('Enter');
      await admin.page.locator('.v-drawer').getByRole('button', { name: 'Save', exact: true }).click();
      await expect.poll(async () => (await api('/fields/' + collection + '/body')).meta.options?.linkProtocols).toEqual(['issue']);
      await admin.context.close();
    }
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' apply field-specific ticket links to text and an image';
    await editor.getByText('Review ticket', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    for (const [selector, href] of [['p a', 'issue:42'], ['figure a', 'issue:43']]) {
      if (selector === 'figure a') {
        const legend = editor.getByRole('img', { name: 'Severity legend' });
        await expect.poll(() => legend.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        await legend.click();
      }
      const button = stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="link"])')
        : page.getByRole('button', { name: 'Link', exact: true });
      await button.click();
      const drawer = page.locator('.v-drawer');
      const url = drawer.getByRole('textbox').first();
      const apply = drawer.getByRole('button', { name: stock ? 'Save Link' : 'Apply link', exact: true });
      await url.fill('unconfigured:42');
      await expect(apply).toBeDisabled();
      await url.fill(href);
      await drawer.getByText('New Tab', { exact: true }).click();
      await apply.click();
      await expect(editor.locator(selector)).toHaveAttribute('href', href);
    }
    expect(await body(id)).toBe(original);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => body(id)).toBe(expected);
    await context.close();
    const fresh = await openItem(side, route(id));
    await expect(fresh.editor.locator('p a')).toHaveAttribute('href', 'issue:42');
    await expect(fresh.editor.locator('figure a')).toHaveAttribute('href', 'issue:43');
    await fresh.editor.screenshot({ path: join(out, side + '-ticket-links.png') });
    results[side] = { id, saved: await body(id) };
    await fresh.context.close();
  }
  const id = results.fountain.id;
  await selectInterface('fountain-rich-text-html', { ...options, linkProtocols: [] });
  const guarded = await openItem('fountain', route(id), { protectedSource: true });
  await expect(guarded.page.getByRole('button', { name: 'Review visual editing changes' })).toBeVisible();
  await expect(guarded.editor.locator('pre')).toHaveText(expected);
  results.afterDisabling = await body(id);
  expect(results.afterDisabling).toBe(expected);
  await guarded.context.close();
  await selectInterface('input-rich-text-html', options);
  const back = await openItem('stock', route(id));
  await back.editor.locator('p a').click();
  await back.page.locator('.wysiwyg .toolbar button:has([data-icon="link"])').click();
  const drawer = back.page.locator('.v-drawer');
  await expect(drawer.getByRole('textbox').first()).toHaveValue('issue:42');
  await drawer.getByRole('textbox').first().fill('issue:202');
  await drawer.getByRole('button', { name: 'Save Link', exact: true }).click();
  await back.page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => body(id)).toBe(expected.replace('issue:42', 'issue:202'));
  results.rollback = await body(id);
  await back.context.close();
}
