import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

async function openCreationRevision(page) {
  const revisions = page.locator('button.accordion-trigger:has([data-icon="change_history"])');
  if (await revisions.getAttribute('aria-expanded') !== 'true') await revisions.click();
  await page.locator('button.revision-item').filter({ has: page.locator('.dot.create') }).click();
  return page.locator('.comparison-modal');
}

async function applyRevision(modal) {
  const apply = modal.locator('[data-test="comparison-modal_apply-button"]');
  if (!(await apply.isEnabled())) await modal.locator('.select-all-container').getByText(/select all/i).click();
  await apply.click();
  await expect(modal).toBeHidden();
}

export async function checkRevisions({ api, collection, selectInterface, openItem, out, report }) {
  const earlier = '<h2>Publication schedule</h2><p>Publish on <strong>Friday</strong>.</p>';
  const latest = earlier.replace('Friday', 'Monday');
  const item = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: earlier }) });
  const legacy = '<p>Publish at <abbr title="Central European Time">CET</abbr>.</p><!-- publication timezone -->';
  const archived = await api('/items/' + collection, { method:'POST', body: JSON.stringify({ body: legacy }) });
  const archivedPath = '/items/' + collection + '/' + archived.id;
  const path = '/items/' + collection + '/' + item.id;
  const route = '/admin/content/' + collection + '/' + item.id;
  const receipt = report.revisions = { item: item.id, earlier, latest };
  for (const side of ['stock', 'fountain']) {
    await api(path, { method: 'PATCH', body: JSON.stringify({ body: latest }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html');
    const { context, page, editor } = await openItem(side, route);
    report.stage = side + ' compare the creation revision to the latest saved item';
    const modal = await openCreationRevision(page);
    const surface = side === 'stock' ? '.tiptap' : '.fountain-editor';
    const base = modal.locator('.comparison-form--base ' + surface);
    const incoming = modal.locator('.comparison-form--incoming ' + surface);
    await expect(base.locator('strong')).toHaveText('Monday');
    await expect(incoming.locator('strong')).toHaveText('Friday');
    for (const pane of [base, incoming]) {
      await expect(pane.locator('h2')).toHaveText('Publication schedule');
      await expect(pane).toHaveAttribute('contenteditable', 'false');
    }
    const highlights = {
      removed: await base.locator('.comparison-diff--removed').allTextContents(),
      added: await incoming.locator('.comparison-diff--added').allTextContents(),
    };
    assert.deepEqual(highlights, { removed: ['Monday'], added: ['Friday'] });
    await modal.screenshot({ path: join(out, side + '-revision-comparison.png') });
    await modal.locator('button').filter({hasText:'Cancel'}).click();
    assert.equal((await api(path)).body, latest);
    await expect(editor.locator('strong')).toHaveText('Monday');

    report.stage = side + ' apply the earlier body and save it';
    await openCreationRevision(page);
    await expect(modal.locator('.comparison-form--incoming ' + surface + ' strong')).toHaveText('Friday');
    await applyRevision(modal);
    await expect(editor.locator('strong')).toHaveText('Friday');
    assert.equal((await api(path)).body, latest);
    await page.getByRole('button', { name:'Save', exact:true }).click();
    await expect.poll(async () => (await api(path)).body).toBe(earlier);
    receipt[side] = { highlights, restored: (await api(path)).body };
    await context.close();
    await api(archivedPath, { method:'PATCH', body: JSON.stringify({ body: latest }) });
    const archive = await openItem(side, '/admin/content/' + collection + '/' + archived.id);
    report.stage = side + ' inspect and restore historical source including its HTML comment';
    const comparison = await openCreationRevision(archive.page);
    const source = comparison.locator('.comparison-form--incoming').locator(
      side === 'stock' ? '.CodeMirror-code' : '.fountain-directus-stored pre');
    await expect(source).toHaveText(legacy);
    await applyRevision(comparison);
    assert.equal((await api(archivedPath)).body, latest);
    await archive.page.getByRole('button', { name:'Save', exact:true }).click();
    await expect.poll(async () => (await api(archivedPath)).body).toBe(legacy);
    receipt[side].restoredSource = (await api(archivedPath)).body;
    await archive.context.close();
  }
  await selectInterface('input-rich-text-html');
  const reopened = await openItem('stock', route);
  await expect(reopened.editor.locator('strong')).toHaveText('Friday');
  receipt.reopenedInStock = true;
  await reopened.context.close();
}
