import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkAutoDraft({ api, collection, selectInterface, openItem, out, report }) {
  await api('/collections/' + collection, { method: 'PATCH', body: JSON.stringify({ meta: { versioning: true } }) });
  const initial = '<h2>Release note</h2><p>Ship <strong>Friday</strong>.</p>';
  const originalRaw = '<marquee data-team="news">Hold.</marquee>';
  const updatedRaw = originalRaw.replace('Hold.', 'Ready.');
  const collectionPath = '/items/' + collection;
  async function record(body) {
    const item = await api(collectionPath, { method: 'POST', body: JSON.stringify({ body }) });
    return { id: item.id, path: collectionPath + '/' + item.id, route: '/admin/content/' + collection + '/' + item.id };
  }
  async function waitForDraft(item, expected) {
    const query = new URLSearchParams({ 'filter[collection][_eq]': collection,
      'filter[item][_eq]': String(item.id), 'filter[key][_eq]': 'draft', fields: 'id' });
    // Data Studio can enter the draft route before the first autosave creates its version.
    await expect.poll(async () => (await api('/versions?' + query)).length, {timeout:15000}).toBe(1);
    await expect.poll(async () => (await api(item.path + '?version=draft')).body, {timeout:15000}).toBe(expected);
  }
  const receipt = report.autoDraft = { initial, originalRaw };
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html');
    const item = await record(initial);
    const { page, context, editor } = await openItem(side, item.route);
    report.stage = side + ' start a draft with one keystroke in a published paragraph';
    await editor.locator('p').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('!');
    await expect(page).toHaveURL(url => url.searchParams.get('version') === 'draft');
    await expect(editor.locator('p')).toHaveText('S!hip Friday.');
    const firstEdit = initial.replace('Ship', 'S!hip');
    await waitForDraft(item, firstEdit);
    assert.equal((await api(item.path)).body, initial);
    const caret = await editor.evaluate(el => {
      const s = el.ownerDocument.getSelection();
      return { focused: el === el.ownerDocument.activeElement, inside: el.contains(s.focusNode), offset: s.focusOffset };
    });
    assert.ok(caret.focused && caret.inside, side + ' lost the typing position on entering the draft');
    await page.keyboard.insertText('?');
    const continued = initial.replace('Ship', 'S!?hip');
    await waitForDraft(item, continued);
    await page.screenshot({path:join(out,side + '-automatic-draft.png')});
    await context.close();
    const reopened = await openItem(side, item.route + '?version=draft');
    await expect(reopened.editor.locator('p')).toHaveText('S!?hip Friday.');
    await reopened.page.getByRole('button', {name:'Publish', exact:true}).click();
    assert.equal((await api(item.path)).body, initial);
    await reopened.page.locator('[data-test="comparison-modal_apply-button"]').click();
    await expect.poll(async () => (await api(item.path)).body).toBe(continued);
    await reopened.context.close();

    report.stage = side + ' open protected HTML directly into a draft';
    const raw = await record(originalRaw);
    const source = await openItem(side, raw.route, {protectedSource:true});
    if (stock) {
      await source.editor.click();
      await source.page.getByRole('button', {name:'Edit Raw HTML'}).click();
    } else await source.page.getByRole('button', {name:'Edit HTML source'}).click();
    await expect(source.page).toHaveURL(url => url.searchParams.get('version') === 'draft');
    assert.equal((await api(raw.path)).body, originalRaw);
    if (stock) {
      await source.page.locator('.wysiwyg .CodeMirror-lines').click();
      await source.page.keyboard.press('Control+a');
      await source.page.keyboard.insertText(updatedRaw);
    } else {
      const input = source.page.getByRole('textbox', {name:'HTML source'});
      await expect(input).toHaveValue(originalRaw);
      await input.fill(updatedRaw);
      await source.page.getByRole('button', {name:'Apply source'}).click();
    }
    await waitForDraft(raw, updatedRaw);
    assert.equal((await api(raw.path)).body, originalRaw);
    await source.context.close();
    receipt[side] = { firstEdit, caret, continued, rawDraft:updatedRaw, publishedRaw:originalRaw };
    if (!stock) {
      await selectInterface('input-rich-text-html');
      const rollback = await openItem('stock', raw.route + '?version=draft', {protectedSource:true});
      await rollback.editor.click();
      await rollback.page.getByRole('button', {name:'Edit Raw HTML'}).click();
      await expect(rollback.page.locator('.wysiwyg .CodeMirror-code')).toContainText(updatedRaw);
      await rollback.context.close();
      receipt.reopenedInStock = true;
    }
  }
}
