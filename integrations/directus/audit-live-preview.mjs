import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

const json = (method, data) => ({ method, body: JSON.stringify(data) });

export async function checkLivePreview({ api, reader, openItem, out, report }) {
  const collection = 'preview_briefs';
  const initial = '<h2>Release calendar</h2><p><strong>Launch</strong> on Friday.</p>';
  const edited = initial.replace('Friday.', 'Friday. Doors open at noon.');
  const items = '/items/' + collection;
  const field = '/fields/' + collection + '/body';
  const result = report.livePreview = {};
  result.readerSHA256 = {};
  for (const entry of ['fountainjs-editor', 'fountainjs-editor/html/server']) {
    result.readerSHA256[entry] = createHash('sha256').update(await readFile(new URL(import.meta.resolve(entry)))).digest('hex');
  }
  report.stage = 'configure a published reader on a disposable preview collection';
  await api('/collections', json('POST', { collection, schema: {}, meta: {
    preview_url: reader.origin + '/briefs/{{id}}?version={{$version}}',
  }, fields: [{ field: 'body', type: 'text', schema: {}, meta: { interface: 'input-rich-text-html' } }] }));
  const made = await api(items, json('POST', { body: initial }));
  const publicURL = reader.origin + '/briefs/' + made.id;
  expect((await fetch(publicURL)).status).toBe(404);
  const publicPolicy = (await api('/policies?fields=id,name')).find(p => p.name === '$t:public_label');
  expect(publicPolicy).toBeTruthy();
  // The standalone edition supports collection-level read. This fixture
  // collection is created above and contains only public sample briefs.
  expect((await api('/fields/' + collection)).map(field => field.field).sort()).toEqual(['body', 'id']);
  const grant = await api('/permissions', json('POST', { policy: publicPolicy.id, collection,
    action: 'read', fields: ['*'], permissions: {} }));
  const setInterface = name => api(field, json('PATCH', { meta: { interface: name } }));
  async function open(side, id) {
    const view = await openItem(side, '/admin/content/' + collection + '/' + id);
    await view.page.locator('button:has([data-icon="visibility"])').first().click();
    const frame = view.page.locator('iframe#frame');
    await expect(frame).toHaveAttribute('src', reader.origin + '/briefs/' + id + '?version=published');
    const projection = frame.contentFrame();
    await expect(projection.getByRole('heading', { name: 'Release calendar' })).toBeVisible();
    await expect(projection.locator('strong')).toHaveText('Launch');
    return { ...view, projection };
  }
  try {
    for (const side of ['stock', 'fountain']) {
      const { id } = side === 'stock' ? made : await api(items, json('POST', { body: initial }));
      const item = items + '/' + id;
      await setInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html');
      const view = await open(side, id);
      report.stage = side + ' keep pending edits local, then refresh the published preview on save';
      const para = view.projection.locator('p');
      await expect(para).toHaveText('Launch on Friday.');
      await view.editor.locator('p').click();
      await view.page.keyboard.press('End');
      await view.page.keyboard.insertText(' Doors open at noon.');
      await expect(view.editor.locator('p')).toHaveText('Launch on Friday. Doors open at noon.');
      expect((await api(item)).body).toBe(initial);
      await expect(para).toHaveText('Launch on Friday.');
      await view.page.keyboard.press('Control+s');
      await expect.poll(async () => (await api(item)).body).toBe(edited);
      await expect(para).toHaveText('Launch on Friday. Doors open at noon.');
      await expect(view.projection.locator('[contenteditable=true]')).toHaveCount(0);
      await view.page.screenshot({ path: join(out, side + '-published-preview.png') });
      result[side] = { id, beforeSave: initial, saved: (await api(item)).body, readerText: await para.innerText() };
      await view.context.close();
    }
    await setInterface('input-rich-text-html');
    const id = result.fountain.id;
    const back = await open('stock', id);
    report.stage = 'continue editing and refresh the same reader after restoring the stock field';
    await expect(back.projection.locator('p')).toHaveText(result.fountain.readerText);
    await back.editor.locator('p').click();
    await back.page.keyboard.press('End');
    await back.page.keyboard.insertText(' Confirmed.');
    await back.page.keyboard.press('Control+s');
    await expect(back.projection.locator('p')).toHaveText(result.fountain.readerText + ' Confirmed.');
    result.rollback = (await api(items + '/' + id)).body;
    expect(result.rollback).toBe(edited.replace('noon.', 'noon. Confirmed.'));
    expect((await fetch(publicURL + '?version=draft')).status).toBe(404);
    await back.context.close();
  } finally {
    await api('/permissions/' + grant.id, { method: 'DELETE' });
  }
  result.afterAccessRevoked = (await fetch(publicURL)).status;
  expect(result.afterAccessRevoked).toBe(404);
}
