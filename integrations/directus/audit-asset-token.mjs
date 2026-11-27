import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { recording } from './audit-media.mjs';

export async function checkAssetToken({ api, collection, selectInterface, openItem, report }) {
  // The versions workflows can leave autosave enabled on the shared collection.
  // This workflow compares the two editors' explicit saves to the published item.
  const updated = await api('/collections/' + collection, {
    method: 'PATCH', body: JSON.stringify({ meta: { versioning: false } }),
  });
  assert.equal(updated.meta.versioning, false);
  const token = randomBytes(24).toString('hex');
  report.assetToken = {};
  const post = (path, data) => api(path, { method: 'POST', body: JSON.stringify(data) });
  const policy = await post('/policies', { name: 'Read the audit assets' });
  const role = await post('/roles', { name: 'Audit asset reader', policies: [{ policy: policy.id }] });
  await post('/permissions', { policy: policy.id, collection: 'directus_files', action: 'read', fields: ['*'] });
  await post('/users', { email: 'audit-asset-reader@example.org', role: role.id, status: 'active', token });

  async function upload(filename, type, bytes) {
    const body = new FormData();
    body.append('file', new Blob([bytes], { type }), filename);
    return api('/files', { method: 'POST', body });
  }
  const image = await upload('token-figure.png', 'image/png',
    await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url)));
  const audio = await upload('token-recording.wav', 'audio/wav', recording());
  const entries = [
    { file: image, title: 'Image', icon: 'image', paragraph: 'Figure:', preview: 'img[src*="access_token="]' },
    { file: audio, title: 'Media', icon: 'slideshow', paragraph: 'Recording:', preview: 'audio, video' },
  ];
  const items = '/items/' + collection;
  const options = { toolbar: ['customImage', 'customMedia'], imageToken: token };
  let stockHTML;
  try {
    for (const side of ['stock', 'fountain']) {
      const stock = side === 'stock';
      await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
      const { id } = await post(items, { body: '<p>Figure:</p><p>Recording:</p>' });
      const path = items + '/' + id;
      const { editor, page, context } = await openItem(side, '/admin/content/' + collection + '/' + id);
      try {
        for (const { file, title, icon, paragraph, preview } of entries) {
          report.stage = side + ' insert a private ' + title.toLowerCase() + ' from the file library';
          await editor.getByText(paragraph, { exact: true }).click();
          await page.keyboard.press('End');
          const button = stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="' + icon + '"])')
            : page.getByRole('button', { name: title, exact: true });
          await button.click();
          const drawer = page.locator('.v-drawer').last();
          await drawer.locator('button:has([data-icon="folder_open"])').click();
          await drawer.getByText(file.title, { exact: true }).click();
          await drawer.getByRole('button', { name: 'Save', exact: true }).click();
          await expect.poll(async () => {
            const player = drawer.locator(preview).last();
            if (!await player.count()) return false;
            const src = await player.evaluate(el => el.currentSrc || el.src || el.querySelector('source')?.src);
            return src && new URL(src).searchParams.get('access_token') === token;
          }).toBe(true);
          await drawer.getByRole('button', {
            name: title === 'Media' ? 'Save Media' : stock ? 'Save Image' : 'Apply image', exact: true,
          }).click();
          await expect(drawer).toBeHidden();
        }
        report.stage = side + ' save and verify both stored asset URLs as an anonymous client';
        await page.keyboard.press('Control+s');
        const read = async () => (await api(path)).body;
        await expect.poll(async () => (await read()).includes('<audio')).toBe(true);
        const html = await read();
        const sources = await page.evaluate(source => Array.from(
          new DOMParser().parseFromString(source, 'text/html').querySelectorAll('img[src], audio source[src]'),
          el => el.getAttribute('src')), html);
        assert.equal(sources.length, 2);
        for (const [index, source] of sources.entries()) {
          const url = new URL(source);
          assert.equal(url.origin, new URL(page.url()).origin);
          assert.ok(url.pathname.includes(entries[index].file.id), 'Stored URL must point to the selected file');
          assert.ok(url.searchParams.get('access_token') === token, 'Expected the configured token in stored HTML');
          const permitted = await fetch(url, { redirect: 'error' });
          await permitted.body?.cancel();
          url.searchParams.delete('access_token');
          const anonymous = await fetch(url, { redirect: 'error' });
          await anonymous.body?.cancel();
          assert.equal(permitted.status, 200);
          assert.equal(anonymous.status, 403);
        }
        if (stock) stockHTML = html;
        else assert.ok(html === stockHTML, 'Expected identical saved HTML for both editors');
        report.assetToken[side] = { drawerPreviews: 2, savedAssets: 2, withToken: 200, withoutToken: 403 };
      } finally {
        await context.close();
      }
    }
  } catch (error) {
    throw new Error(String(error).replaceAll(token, '[fixture token]'));
  }
}
