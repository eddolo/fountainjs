import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkAssetAccess({ api, collection, selectInterface, openItem, out, report, filteredAssets = false }) {
  const post = (path, data) => api(path, { method: 'POST', body: JSON.stringify(data) });
  const png = await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url));
  async function upload(name) {
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), name + '.png');
    return api('/files', { method: 'POST', body: form });
  }
  report.stage = 'configure restricted author and two library assets';
  const allowed = await upload('public-legend');
  const privateFile = await upload('internal-legend');
  const account = {email:'author@example.org', password:randomBytes(30).toString('base64url')};
  const policy = await post('/policies', {name:'Publication author', app_access:true, admin_access:false});
  const role = await post('/roles', {name:'Authors', policies:[{policy:policy.id}]});
  const author = await post('/users', {...account, role:role.id});
  const allow = (name, action, permissions = {}) => post('/permissions', {
    policy:policy.id, collection:name, action, fields:['*'], permissions
  });
  for (const name of [collection,'directus_folders']) {
    await allow(name,'read');
  }
  let editGrant = await allow(collection,'update');
  const grantFileRead = () => allow('directus_files','read',filteredAssets ? {id:{_eq:allowed.id}} : {});
  report.stage = filteredAssets ? 'configure filtered file read' : 'grant collection-level file read';
  let grant = await grantFileRead();
  const initial = '<p>Release note.</p><img src="/assets/' + privateFile.id + '.png" alt="Internal illustration"><p>Legend:</p>';
  const record = await post('/items/' + collection, {body:initial});
  const path = '/items/' + collection + '/' + record.id;
  const route = '/admin/content/' + collection + '/' + record.id;
  const options = {toolbar:['customImage']};
  const receipt = report.assetAccess = { scope:filteredAssets ? 'per-file rule' : 'collection read and revocation',
    item:record.id, author:author.id, allowedFile:allowed.id, existingFile:privateFile.id };
  const illustration = view => view.editor.getByRole('img',{name:'Internal illustration',exact:true});
  async function checkRestricted(image) {
    const status = await image.evaluate(async el => {
      const response = await fetch(el.currentSrc, {cache:'no-store'});
      return response.status;
    });
    assert.equal(status,403);
    await expect.poll(() => image.evaluate(el => [el.complete,el.naturalWidth])).toEqual([true,0]);
    return status;
  }
  for (const side of ['stock','fountain']) {
    const stock = side === 'stock';
    await api(path,{method:'PATCH',body:JSON.stringify({body:initial})});
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const view = await openItem(side,route,{account});
    report.stage = side + ' verify author identity and open file library';
    const me = await view.page.request.get(new URL('/users/me?fields=id',view.page.url()).href);
    assert.equal(me.status(),200);
    assert.equal((await me.json()).data.id,author.id);
    if (filteredAssets) await checkRestricted(illustration(view));
    else await expect.poll(() => illustration(view).evaluate(el => el.naturalWidth)).toBe(400);
    await view.editor.locator('p').last().click();
    await view.page.keyboard.press('End');
    const imageButton = stock ? view.page.locator('.wysiwyg .toolbar button:has([data-icon="image"])')
      : view.page.getByRole('button',{name:'Image',exact:true});
    await imageButton.click();
    const drawer = view.page.locator('.v-drawer').last();
    await drawer.locator('button:has([data-icon="folder_open"])').click();
    await expect(drawer.getByText(allowed.title,{exact:true})).toBeVisible();
    if (filteredAssets) await expect(drawer.getByText(privateFile.title,{exact:true})).toHaveCount(0);
    else await expect(drawer.getByText(privateFile.title,{exact:true})).toBeVisible();
    await drawer.screenshot({path:join(out,side + '-author-library.png')});
    await drawer.getByText(allowed.title,{exact:true}).click();
    await drawer.getByRole('button',{name:'Save',exact:true}).click();
    report.stage = side + ' insert and save an allowed image beside a restricted reference';
    const alt = stock ? drawer.locator('.field').filter({has:view.page.getByText('Alternative Text',{exact:true})}).getByRole('textbox')
      : drawer.getByRole('textbox',{name:'Alternative Text',exact:true});
    await alt.fill('Published legend');
    await drawer.getByRole('button',{name:stock ? 'Save Image' : 'Apply image',exact:true}).click();
    const displayed = v => v.editor.getByRole('img',{name:'Published legend',exact:true});
    await expect.poll(() => displayed(view).evaluate(el => [el.naturalWidth,el.naturalHeight])).toEqual([400,60]);
    assert.equal((await api(path)).body,initial);
    await view.page.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(async () => (await api(path)).body).toContain('Published legend');
    const saved = (await api(path)).body;
    assert.ok(saved.includes(initial));
    assert.ok(saved.includes('/assets/' + allowed.id));
    await view.context.close();

    report.stage = side + ' reopen as the same author after file read is revoked';
    await api('/permissions/' + grant.id, {method:'DELETE'});
    const reopened = await openItem(side,route,{account});
    const deniedStatus = await checkRestricted(displayed(reopened));
    await checkRestricted(illustration(reopened));
    await reopened.editor.locator('p').first().click();
    await reopened.page.keyboard.press('End');
    await reopened.page.keyboard.insertText(' Reviewed.');
    await reopened.page.getByRole('button',{name:'Save',exact:true}).click();
    const revised = saved.replace('Release note.', 'Release note. Reviewed.');
    await expect.poll(async () => (await api(path)).body).toBe(revised);
    await reopened.context.close();
    grant = await grantFileRead();
    report.stage = side + ' reopen as a reader with restored file access';
    await api('/permissions/' + editGrant.id, {method:'DELETE'});
    const permitted = await openItem(side,route,{account,readOnly:true});
    await expect.poll(() => displayed(permitted).evaluate(el => [el.naturalWidth,el.naturalHeight])).toEqual([400,60]);
    if (filteredAssets) await checkRestricted(illustration(permitted));
    else await expect.poll(() => illustration(permitted).evaluate(el => el.naturalWidth)).toBe(400);
    await expect(permitted.editor.locator('p').first()).toHaveText('Release note. Reviewed.');
    if (!stock) await expect(permitted.page.getByRole('group', { name: 'Rich text formatting' })).toHaveCount(0);
    const paragraph = permitted.editor.locator('p').first();
    await paragraph.click({ clickCount: 3, position: { x: 12, y: 8 } });
    const selectedText = await paragraph.evaluate(el => el.ownerDocument.getSelection()?.toString().trim());
    assert.equal(selectedText, 'Release note. Reviewed.');
    await permitted.page.keyboard.type('Reader input');
    await expect(permitted.editor.locator('p').first()).toHaveText('Release note. Reviewed.');
    assert.equal((await api(path)).body,revised);
    await permitted.editor.screenshot({path:join(out,side + '-restored-access.png')});
    await permitted.context.close();
    receipt[side] = {deniedStatus, saved, revised, reopenedReadOnly:true, selectedText};
    editGrant = await allow(collection,'update');
  }
  assert.equal(receipt.stock.saved,receipt.fountain.saved);
  await selectInterface('input-rich-text-html', options);
  report.stage = 'rollback and reopen both assets as administrator';
  const restored = await openItem('stock',route);
  await expect.poll(() => restored.editor.locator('img[src]').evaluateAll(images => images.map(el=>el.naturalWidth))).toEqual([400,400]);
  await restored.editor.locator('p').first().click();
  await restored.page.keyboard.press('End');
  await restored.page.keyboard.insertText(' Approved.');
  await restored.page.getByRole('button',{name:'Save',exact:true}).click();
  receipt.rollback = receipt.fountain.revised.replace('Reviewed.', 'Reviewed. Approved.');
  await expect.poll(async () => (await api(path)).body).toBe(receipt.rollback);
  await restored.context.close();
}
