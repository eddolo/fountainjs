import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkVersions({ api, collection, selectInterface, openItem, out, report }) {
  const initial = '<h2>Release calendar</h2><p><strong>Launch</strong> on Friday</p>';
  const proposed = initial.replace('Friday', 'Monday');
  const json = (method, body) => ({ method, body: JSON.stringify(body) });
  report.stage = 'enable content versioning on the disposable collection';
  await api('/collections/' + collection, json('PATCH', { meta: { versioning: true } }));
  await api('/fields/' + collection, json('POST', { field: 'credit', type: 'string', schema: {}, meta: { interface: 'input' } }));
  const item = await api('/items/' + collection, json('POST', { body: initial, credit: 'Editorial' }));
  const path = '/items/' + collection + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const result = report.contentVersions = { item: item.id, initial, proposed };

  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html');
    await api(path, json('PATCH', { body: initial, credit: 'Editorial' }));
    const view = await openItem(side, route);
    report.stage = side + ' create a named content version in Data Studio';
    await view.page.locator('.version-chip').click();
    await view.page.getByText('Create Version', { exact: true }).click();
    await view.page.getByPlaceholder('Version Name').fill('Schedule review');
    await view.page.getByPlaceholder('Version Key').fill('schedule-review');
    const created = view.page.waitForResponse(res => new URL(res.url()).pathname === '/versions' && res.request().method() === 'POST');
    await view.page.locator('.v-card').filter({has: view.page.getByPlaceholder('Version Name')}).getByRole('button', {name:'Save', exact:true}).click();
    const response = await created;
    assert.ok(response.ok(), 'Creating the named version returned HTTP ' + response.status());
    const version = (await response.json()).data;
    assert.equal(version.key, 'schedule-review');
    await expect(view.page).toHaveURL(url => url.searchParams.get('version') === version.key);
    const draftRoute = route + '?version=' + encodeURIComponent(version.key);
    report.stage = side + ' edit and autosave the draft without changing the published HTML';
    await view.editor.locator('p').click();
    await view.page.keyboard.press('End');
    await view.page.keyboard.press('Control+Shift+ArrowLeft');
    await view.page.keyboard.insertText('Monday');
    await expect(view.editor.locator('p')).toHaveText('Launch on Monday');
    const comparePath = '/versions/' + version.id + '/compare';
    await expect.poll(async () => (await api(comparePath)).current?.body, {timeout:15000}).toBe(proposed);
    assert.equal((await api(path)).body, initial);
    await view.context.close();

    await api(path, json('PATCH', {credit:'News desk'}));
    const reopened = await openItem(side, draftRoute);
    await expect(reopened.editor.locator('p')).toHaveText('Launch on Monday');
    const { page } = reopened;
    report.stage = side + ' review, cancel and publish the saved draft';
    const publish = page.getByRole('button', {name:'Publish', exact:true});
    await publish.click();
    const modal = page.locator('.comparison-modal');
    const base = modal.locator('.comparison-form--base');
    const incoming = modal.locator('.comparison-form--incoming');
    await expect(base.locator('.comparison-diff--removed')).toHaveText('Friday');
    await expect(incoming.locator('.comparison-diff--added')).toHaveText('Monday');
    await modal.screenshot({path:join(out, side + '-version-review.png')});
    await modal.locator('button').filter({hasText:'Cancel'}).click();
    assert.equal((await api(path)).body, initial);
    assert.equal((await api(comparePath)).current.body, proposed);
    await publish.click();
    const apply = modal.locator('[data-test="comparison-modal_apply-button"]');
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect.poll(async () => (await api(path)).body).toBe(proposed);
    const saved = await api(path);
    assert.equal(saved.credit, 'News desk');
    result[side] = { version: version.id, publishedBody: saved.body, publishedCredit: saved.credit };
    await reopened.context.close();
  }
  await selectInterface('input-rich-text-html');
  const rollback = await openItem('stock', route);
  await expect(rollback.editor.locator('strong')).toHaveText('Launch');
  await expect(rollback.editor.locator('p')).toHaveText('Launch on Monday');
  result.reopenedInStock = true;
  await rollback.context.close();
}
