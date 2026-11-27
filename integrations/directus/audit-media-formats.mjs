import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { applyFormat } from './audit-block-formats.mjs';
import { recording } from './audit-media.mjs';

export async function checkMediaFormats(context) {
  const original = (await context.api('/settings')).custom_css;
  const setCSS = custom_css => context.api('/settings', { method: 'PATCH', body: JSON.stringify({ custom_css }) });
  await setCSS((original ?? '') + '\n.richtext-content figure.release-figure { border-inline-start: 4px solid #256b51; }' +
    '\n.richtext-content figcaption[data-kind="credit"] { color: #256b51; }');
  try { await compareMedia(context); } finally { await setCSS(original); }
}

async function compareMedia({ api, collection, selectInterface, openItem, out, report }) {
  async function upload(name, type, bytes) {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type }), name);
    const file = await api('/files', { method: 'POST', body: form });
    return '/assets/' + file.id;
  }
  const fixture = name => readFile(new URL('../../tests/fixtures/' + name, import.meta.url));
  const image = await upload('legend.png', 'image/png', await fixture('cross-container-figure.png'));
  const clip = await upload('motion.webm', 'video/webm', await fixture('directus-motion.webm'));
  const audio = await upload('tone.wav', 'audio/wav', recording());
  const img = alt => '<img src="' + image + '?width=160&amp;height=24" alt="' + alt + '">';
  const source = '<p>Key ' + img('Inline legend') + '</p><figure><a href="/release">' + img('Release legend') +
    '</a><figcaption>Release <strong>legend</strong></figcaption></figure>' +
    '<video width="160" height="90" controls=""><source src="' + clip + '" type="video/webm"></video>' +
    '<audio controls=""><source src="' + audio + '" type="audio/wav"></audio>' +
    '<iframe src="' + image + '?width=160" width="180" height="60"></iframe><p>Notes</p>';
  const options = { toolbar: ['customImage', 'customMedia', 'undo', 'redo'], customFormats: [
    { title: 'Approved artwork', selector: 'img', classes: 'approved-art', attributes: { title: 'Approved artwork' } },
    { title: 'Release figure', block: 'figure', classes: 'release-figure' },
    { title: 'Credit', block: 'figcaption', attributes: { 'data-kind': 'credit' } },
    { title: 'Reviewed clip', selector: 'audio,video', classes: 'reviewed-clip' },
    { title: 'Reference', block: 'iframe', classes: 'reference', attributes: { title: 'Release key' } },
  ] };
  const path = '/items/' + collection;
  const body = async id => (await api(path + '/' + id)).body;
  const route = id => '/admin/content/' + collection + '/' + id;
  const results = report.mediaFormats = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(path, { method: 'POST', body: JSON.stringify({ body: source }) });
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' style the image, its figure and caption, and both recordings';
    for (const alt of ['Inline legend', 'Release legend']) {
      const img = editor.getByRole('img', { name: alt });
      await expect.poll(() => img.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
      await img.click();
      await applyFormat(side, page, 'Approved artwork');
    }
    for (const title of ['Release figure', 'Credit']) {
      await editor.locator('figcaption strong').click();
      await applyFormat(side, page, title);
    }
    await expect(editor.locator('figure')).toHaveCSS('border-inline-start-width', '4px');
    await expect(editor.locator('figcaption')).toHaveCSS('color', 'rgb(37, 107, 81)');
    await editor.locator('video').click({ position: { x: 2, y: 2 } });
    await applyFormat(side, page, 'Reviewed clip');
    await editor.locator(side === 'stock' ? '.media-node.audio' : '.fountain-directus-player.audio').click({ position: { x: 2, y: 2 } });
    await applyFormat(side, page, 'Reviewed clip');
    await editor.locator(side === 'stock' ? '.media-node.iframe' : '.fountain-directus-player.iframe').click();
    await applyFormat(side, page, 'Reference');
    await editor.getByText('Notes', { exact: true }).click();
    await page.keyboard.press('Control+s');
    await expect.poll(() => body(id)).toContain('class="reviewed-clip"');
    const html = await body(id);
    results[side] = { id, html };
    expect(html).toContain('<audio class="reviewed-clip"');
    expect(html).toContain('<video class="reviewed-clip"');
    expect(html).toContain('<iframe class="reference" title="Release key" src="');
    expect(html.match(/class="approved-art"/g)).toHaveLength(2);
    expect(html).toContain('<figure class="release-figure"><a href="/release">');
    expect(html).toContain('<figcaption data-kind="credit">Release <strong>legend</strong>');
    await context.close();
  }
  expect(results.fountain.html).toBe(results.stock.html);
  const id = results.stock.id;
  const session = await openItem('fountain', route(id));
  const { editor, page } = session;
  report.stage = 'change the linked artwork description without losing figure styles, rich credit or frame preview restrictions';
  await expect(editor.locator('iframe.reference')).toHaveAttribute('title', 'Release key');
  await expect(editor.locator('iframe.reference')).toHaveAttribute('sandbox', '');
  await expect(editor.locator('iframe.reference')).toHaveAttribute('referrerpolicy', 'no-referrer');
  await editor.getByRole('img', { name: 'Release legend' }).click();
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  const imageDrawer = page.locator('.v-drawer').last();
  await imageDrawer.getByRole('textbox', { name: 'Alternative Text' }).fill('Release diagram');
  await imageDrawer.getByRole('button', { name: 'Apply image', exact: true }).click();
  await expect(editor.locator('figure.release-figure a[href="/release"] img.approved-art')).toHaveAttribute('alt', 'Release diagram');
  report.stage = 'resize styled stock video, undo, redo and save';
  const video = editor.locator('video.reviewed-clip');
  await expect.poll(() => video.evaluate(el => el.duration)).toBe(2);
  await video.click({ position: { x: 2, y: 2 } });
  await page.getByRole('button', { name: 'Media', exact: true }).click();
  const drawer = page.locator('.v-drawer').last();
  await drawer.getByRole('spinbutton', { name: 'Width', exact: true }).fill('240');
  await drawer.getByRole('button', { name: 'Save Media' }).click();
  await expect(video).toHaveAttribute('width', '240');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(video).toHaveAttribute('width', '160');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(video).toHaveAttribute('width', '240');
  await editor.getByText('Notes', { exact: true }).click();
  await editor.screenshot({ path: join(out, 'fountain-media-formats.png') });
  await page.keyboard.press('Control+s');
  const resized = results.stock.html.replace('width="160"', 'width="240"').replace('alt="Release legend"', 'alt="Release diagram"');
  await expect.poll(() => body(id)).toBe(resized);
  await session.context.close();
  await selectInterface('input-rich-text-html', options);
  const stock = await openItem('stock', route(id));
  report.stage = 'play both recordings and edit the styled caption after rollback';
  for (const tag of ['audio', 'video']) {
    const player = stock.editor.locator(tag);
    await expect.poll(() => player.evaluate(el => el.duration)).toBe(tag === 'audio' ? 1 : 2);
    const box = await player.boundingBox();
    await player.click({ position: { x: 24, y: box.height - (tag === 'audio' ? 27 : 22) } });
    await expect.poll(() => player.evaluate(el => el.currentTime)).toBeGreaterThan(0);
  }
  await stock.editor.getByText('Notes', { exact: true }).click();
  await stock.editor.screenshot({ path: join(out, 'stock-media-formats.png') });
  await stock.editor.locator('figcaption strong').click();
  await stock.page.keyboard.press('Home');
  await stock.page.keyboard.insertText('Final ');
  await stock.page.keyboard.press('Control+s');
  await expect.poll(() => body(id)).toBe(resized.replace('>Release <strong>', '>Final Release <strong>'));
  results.rollback = await body(id);
  await stock.context.close();
}
