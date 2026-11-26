import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkTwoAuthors({ api, collection, selectInterface, openItem, out, report }) {
  const json = (method, value) => ({ method, body: JSON.stringify(value) });
  report.stage = 'enable Data Studio collaborative editing in the disposable host';
  const settings = await api('/settings', json('PATCH', { collaborative_editing_enabled: true }));
  assert.equal(settings.collaborative_editing_enabled, true);
  const admin = await api('/users/me?fields=id,role');
  const account = { email: 'reviewer@example.org', password: randomBytes(24).toString('base64url') };
  const reviewer = await api('/users', json('POST', { ...account, role: admin.role, first_name:'Copy', last_name:'Editor' }));
  await api('/fields/' + collection, json('POST', { field: 'section_name', type: 'string', schema: {},
    meta: { interface: 'input', options: { placeholder: 'Desk section' } } }));
  const initial = '<h2>Publication brief</h2><p><strong>Release</strong> confirmed.</p>';
  const proposed = initial.replace('confirmed.', 'confirmed. Ready for review.');
  const approved = proposed.replace('review.', 'review. Approved.');
  const record = await api('/items/' + collection, json('POST', {body:initial, section_name:'News'}));
  const path = '/items/' + collection + '/' + record.id;
  const route = '/admin/content/' + collection + '/' + record.id;
  const receipt = report.concurrentForms = { item:record.id, authors:[admin.id, reviewer.id], initial };

  for (const side of ['stock','fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html');
    await api(path, json('PATCH', {body:initial, section_name:'News'}));
    const author = await openItem(side, route);
    const peer = await openItem(side, route, {account});
    report.stage = side + ' join the same item from two signed-in browser sessions';
    for (const [view, id] of [[author, admin.id], [peer, reviewer.id]]) {
      const me = await view.page.request.get(new URL('/users/me?fields=id', view.page.url()).href);
      assert.equal((await me.json()).data.id, id);
      await expect(view.page.locator('.collab-header .v-avatar')).toHaveCount(2, {timeout:15000});
    }
    const surface = side === 'stock' ? '.tiptap.ProseMirror' : '.fountain-editor';
    const peerBody = peer.page.locator(surface);
    const section = peer.page.getByPlaceholder('Desk section');
    const initialTop = (await section.boundingBox()).y;
    report.stage = side + ' share two unsaved fields and respect the other author’s focus';
    await author.editor.locator('p').click();
    await expect(peerBody).toHaveAttribute('contenteditable','false');
    await author.page.keyboard.press('End');
    await author.page.keyboard.insertText(' Ready for review.');
    await expect(peerBody.locator('p')).toHaveText('Release confirmed. Ready for review.');
    const lockedTop = (await section.boundingBox()).y;
    assert.ok(Math.abs(initialTop - lockedTop) <= 1, `Lock shifted the section input from ${initialTop} to ${lockedTop}`);
    const bold = side === 'stock' ? peer.page.locator('.wysiwyg .toolbar button:has([data-icon="format_bold"])')
      : peer.page.getByRole('button', {name:'Bold', exact:true});
    await expect(bold).toBeVisible();
    await expect(bold).toBeDisabled();
    await section.fill('Technology');
    await expect(author.page.getByPlaceholder('Desk section')).toHaveValue('Technology');
    const beforeSave = await api(path);
    assert.equal(beforeSave.body, initial);
    assert.equal(beforeSave.section_name, 'News');
    await expect(peer.page.getByRole('button', {name:'Save', exact:true})).toBeEnabled();
    await peer.page.screenshot({ path:join(out, side + '-shared-draft.png') });

    report.stage = side + ' save both fields and hand the body to the second author';
    await author.page.getByRole('button', {name:'Save', exact:true}).click();
    await expect.poll(async () => {
      const saved = await api(path);
      return [saved.body, saved.section_name];
    }).toEqual([proposed, 'Technology']);
    await expect(peerBody).toHaveAttribute('contenteditable','true');
    await expect(bold).toBeEnabled();
    await peerBody.locator('p').click();
    await peer.page.keyboard.press('End');
    await peer.page.keyboard.insertText(' Approved.');
    await peer.page.getByRole('button', {name:'Save', exact:true}).click();
    await expect.poll(async () => (await api(path)).body).toBe(approved);
    const final = await api(path);
    assert.equal(final.section_name, 'Technology');
    receipt[side] = { peers:2, sectionTopBeforeLock:initialTop, sectionTopDuringLock:lockedTop,
      sharedDraft:proposed, firstSave:proposed, secondSave:final.body, section:final.section_name };
    await author.context.close();
    await peer.context.close();
  }
  await selectInterface('input-rich-text-html');
  const rollback = await openItem('stock', route);
  await expect(rollback.editor.locator('p')).toHaveText('Release confirmed. Ready for review. Approved.');
  await expect(rollback.page.getByPlaceholder('Desk section')).toHaveValue('Technology');
  receipt.reopenedInStock = true;
  await rollback.context.close();
}
