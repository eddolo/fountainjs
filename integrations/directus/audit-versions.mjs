import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { expect } from '@playwright/test';

const json = (method, body) => ({ method, body: JSON.stringify(body) });

async function createNewsDeskAuthor(api, origin, collection) {
  const policy = await api('/policies', json('POST', {name:'News desk', admin_access:false}));
  const role = await api('/roles', json('POST', {name:'Desk editor', policies:[{policy:policy.id}]}));
  for (const action of ['read','update']) {
    await api('/permissions', json('POST', {policy:policy.id, collection, action, fields:['id','body','credit']}));
  }
  const credentials = {email:'desk@example.org', password:randomBytes(24).toString('base64url')};
  const author = await api('/users', json('POST', {...credentials, role:role.id}));
  const response = await fetch(origin + '/auth/login', {...json('POST', credentials), headers:{'content-type':'application/json'}});
  assert.equal(response.status, 200);
  const {access_token} = (await response.json()).data;
  const headers = {authorization:'Bearer ' + access_token, 'content-type':'application/json'};
  return {id:author.id, async update(path, changes) {
    const result = await fetch(origin + path, {...json('PATCH', changes), headers});
    assert.equal(result.status, 200);
  }};
}

export async function checkVersions({ api, origin, collection, selectInterface, openItem, out, report }) {
  const initial = '<h2>Release calendar</h2><p><strong>Launch</strong> on Friday</p>';
  const proposed = initial.replace('Friday', 'Monday');
  const intervening = initial.replace('Friday', 'Wednesday');
  report.stage = 'enable content versioning on the disposable collection';
  await api('/collections/' + collection, json('PATCH', { meta: { versioning: true } }));
  await api('/fields/' + collection, json('POST', { field: 'credit', type: 'string', schema: {}, meta: { interface: 'input' } }));
  const item = await api('/items/' + collection, json('POST', { body: initial, credit: 'Editorial' }));
  const path = '/items/' + collection + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const otherAuthor = await createNewsDeskAuthor(api, origin, collection);
  const result = report.contentVersions = { item: item.id, otherAuthor: otherAuthor.id, initial, proposed, intervening };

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

    await otherAuthor.update(path, {credit:'News desk'});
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
    report.stage = side + ' detect a published change made after the review opened';
    await expect(base.locator('.comparison-diff--removed')).toHaveText('Friday');
    await otherAuthor.update(path, {body:intervening});
    const promotion = page.waitForResponse(res => new URL(res.url()).pathname === '/versions/' + version.id + '/promote' && res.request().method() === 'POST');
    await apply.click();
    const refused = await promotion;
    assert.equal(refused.status(), 422);
    const code = (await refused.json()).errors[0].extensions.code;
    assert.equal(code, 'VERSION_HASH_MISMATCH');
    assert.equal((await api(path)).body, intervening);
    assert.equal((await api(comparePath)).current.body, proposed);
    await expect(modal).toBeHidden();
    report.stage = side + ' reopen review against the current publication and publish';
    await publish.click();
    await expect(base.locator('.comparison-diff--removed')).toHaveText('Wednesday');
    await expect(incoming.locator('.comparison-diff--added')).toHaveText('Monday');
    await modal.screenshot({path:join(out, side + '-refreshed-version.png')});
    await apply.click();
    await expect.poll(async () => (await api(path)).body).toBe(proposed);
    const saved = await api(path);
    assert.equal(saved.credit, 'News desk');
    result[side] = { version: version.id, staleReviewStatus: refused.status(), staleReviewCode: code,
      preservedMain: intervening, preservedDraft: proposed, publishedBody: saved.body, publishedCredit: saved.credit };
    await reopened.context.close();
  }
  await selectInterface('input-rich-text-html');
  const rollback = await openItem('stock', route);
  await expect(rollback.editor.locator('strong')).toHaveText('Launch');
  await expect(rollback.editor.locator('p')).toHaveText('Launch on Monday');
  result.reopenedInStock = true;
  await rollback.context.close();
}
