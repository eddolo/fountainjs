import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { recording } from './audit-media.mjs';

const post = data => ({ method: 'POST', body: JSON.stringify(data) });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function checkUploadFolder({ api, collection, openItem, out, report }) {
  const results = report.uploadFolders = {};
  const fieldPath = '/fields/' + collection + '/body';
  const setInterface = (name, options) => api(fieldPath, { method: 'PATCH', body: JSON.stringify({ meta: { interface: name, options } }) });
  const initial = '<p>Release artwork</p><p>Recorded briefing</p>';
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const uploads = [
    { action: 'Image', icon: 'image', paragraph: 'Release artwork', tag: 'img', file: 'release-figure.png',
      type: 'image/png', bytes: await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url)) },
    { action: 'Media', icon: 'slideshow', paragraph: 'Recorded briefing', tag: 'audio', file: 'briefing.wav',
      type: 'audio/wav', bytes: recording() },
  ];
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    const folder = await api('/folders', post({ name: stock ? 'Editorial intake' : 'Release assets' }));
    if (stock) await setInterface('input-rich-text-html', { toolbar: ['customImage', 'customMedia'] });
    else await setInterface('fountain-rich-text-html');
    const { id } = await api(items, post({ body: initial }));
    const admin = await openItem(side, route(id));
    report.stage = side + ' administrator sets the field upload folder in Data Model';
    await admin.page.goto(new URL('/admin/settings/data-model/' + collection + '/body', admin.page.url()).href);
    await admin.page.getByText('Interface', { exact: true }).click();
    const picker = admin.page.locator('[data-field="folder"]');
    if (!stock) await expect(picker.locator('input')).toHaveValue('Editorial intake');
    await picker.locator('.v-input').click();
    await admin.page.getByText(folder.name, { exact: true }).click();
    await expect(picker.locator('input')).toHaveValue(folder.name);
    await picker.screenshot({ path: join(out, side + '-upload-folder.png') });
    await admin.page.locator('.v-drawer').getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await api(fieldPath)).meta.options?.folder).toBe(folder.id);
    await admin.context.close();

    const author = await openItem(side, route(id));
    const files = [];
    for (const upload of uploads) {
      report.stage = side + ' author uploads ' + upload.file;
      await author.editor.getByText(upload.paragraph, { exact: true }).click();
      await author.page.keyboard.press('End');
      const button = stock ? author.page.locator('.wysiwyg .toolbar button:has([data-icon="' + upload.icon + '"])')
        : author.page.getByRole('button', { name: upload.action, exact: true });
      await button.click();
      const drawer = author.page.locator('.v-drawer').last();
      await drawer.locator('input[type=file]').setInputFiles({ name: upload.file, mimeType: upload.type, buffer: upload.bytes });
      const apply = upload.action === 'Media' ? 'Save Media' : stock ? 'Save Image' : 'Apply image';
      await drawer.getByRole('button', { name: apply, exact: true }).click();
      await expect(drawer).toHaveCount(0);
      const asset = author.editor.locator(upload.tag);
      await expect.poll(() => asset.evaluate(el => el.currentSrc)).toContain('/assets/');
      const url = new URL(await asset.evaluate(el => el.currentSrc));
      expect(url.origin).toBe(new URL(author.page.url()).origin);
      const fileId = url.pathname.match(/\/assets\/([\da-f-]{36})/i)?.[1];
      expect(fileId).toBeTruthy();
      const file = await api('/files/' + fileId + '?fields=id,folder,filename_download');
      expect(file.folder).toBe(folder.id);
      expect(file.filename_download).toBe(upload.file);
      const raw = await author.page.request.get(url.origin + '/assets/' + fileId);
      expect(raw.ok()).toBe(true);
      const sha256 = digest(await raw.body());
      expect(sha256).toBe(digest(upload.bytes));
      files.push({ ...file, sha256 });
    }
    expect((await api(items + '/' + id)).body).toBe(initial);
    await author.page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(items + '/' + id)).body).toContain(files[1].id);
    const html = (await api(items + '/' + id)).body;
    expect(html).toContain(files[0].id);
    await expect.poll(() => author.editor.locator('img').evaluate(img => img.naturalWidth)).toBe(400);
    await expect.poll(() => author.editor.locator('audio').evaluate(audio => audio.duration)).toBe(1);
    await author.editor.screenshot({ path: join(out, side + '-uploaded-brief.png') });
    results[side] = { id, folder, files, html };
    await author.context.close();
  }
  // Each upload gets a distinct ID. Compare the rest of the stored HTML exactly.
  const normalized = side => side.files.reduce((html, file, i) => html.replaceAll(file.id, '{file' + i + '}'), side.html);
  expect(normalized(results.fountain)).toBe(normalized(results.stock));
  await setInterface('input-rich-text-html');
  expect((await api(fieldPath)).meta.options.folder).toBe(results.fountain.folder.id);
  const back = await openItem('stock', route(results.fountain.id));
  await expect.poll(() => back.editor.locator('img').evaluate(img => img.naturalWidth)).toBe(400);
  await expect.poll(() => back.editor.locator('audio').evaluate(audio => audio.duration)).toBe(1);
  for (const side of [results.stock, results.fountain]) {
    for (const file of side.files) expect((await api('/files/' + file.id)).folder).toBe(side.folder.id);
  }
  await back.context.close();
}
