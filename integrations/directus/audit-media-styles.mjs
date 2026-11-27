import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkMediaStyles({ api, collection, selectInterface, openItem, out, report }) {
  const upload = new FormData();
  const image = await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url));
  upload.append('file', new Blob([image], { type: 'image/png' }), 'release-figure.png');
  const file = await api('/files', { method: 'POST', body: upload });
  const source = '<h2>Release brief</h2><figure style="margin: 12px;">'
    + '<img style="width: 160px; border-radius: 6px;" src="/assets/' + file.id + '" alt="Release figure">'
    + '<figcaption style="letter-spacing: 1px;">Figure 1</figcaption></figure>'
    + '<iframe style="border: 2px solid; margin-left: 8px;" src="about:blank" width="140" height="60"></iframe>'
    + '<p>Ready for review.</p>';
  const results = report.mediaStyles = { source };
  const options = { keepInlineStyles: true, toolbar: ['customMedia', 'image', 'code'] };
  let expected = source;
  for (const side of ['stock', 'fountain']) {
    report.stage = side + ' edit and reopen a document with styled media';
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const items = '/items/' + collection;
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: expected }) });
    const route = '/admin/content/' + collection + '/' + id, path = items + '/' + id;
    let author = await openItem(side, route, stock ? { protectedSource: true } : undefined);
    if (stock) {
      const canonical = await author.editor.evaluate(element => element.editor.getHTML());
      if (canonical !== expected) {
        expected = canonical;
        await author.context.close();
        await api(path, { method: 'PATCH', body: JSON.stringify({ body: expected }) });
        author = await openItem(side, route);
      }
      results.canonicalInput = expected;
    }
    const verify = async editor => {
      await expect(editor.locator('figure')).toHaveCSS('margin-left', '12px');
      const image = editor.locator('figure img');
      await expect(image).toHaveCSS('width', '160px');
      await expect(image).toHaveCSS('border-top-left-radius', '6px');
      await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBe(400);
      await expect(editor.locator('figcaption')).toHaveCSS('letter-spacing', '1px');
      // The stock NodeView stores style in HTML but does not apply it to its live iframe.
      if (!stock) {
        await expect(editor.locator('iframe')).toHaveCSS('border-top-width', '2px');
        await expect(editor.locator('iframe')).toHaveAttribute('sandbox', '');
      }
    };
    const { editor, page, context } = author;
    await verify(editor);
    await editor.getByText('Ready for review.', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Approved.');
    const saved = expected.replace('Ready for review.', 'Ready for review. Approved.');
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(path)).body).toBe(saved);
    await context.close();

    const fresh = await openItem(side, route);
    await verify(fresh.editor);
    const liveFrameStyle = await fresh.editor.locator('iframe').getAttribute('style');
    if (!stock) {
      report.stage = 'Resize the Fountain iframe through its Media drawer';
      await fresh.editor.locator('.fountain-directus-player.iframe').click();
      await fresh.page.getByRole('button', { name: 'Media', exact: true }).click();
      const drawer = fresh.page.locator('.v-drawer').last();
      await drawer.getByRole('spinbutton', { name: 'Width', exact: true }).fill('180');
      await drawer.getByRole('button', { name: 'Save Media', exact: true }).click();
      await expect(fresh.editor.locator('iframe')).toHaveAttribute('width', '180');
      await verify(fresh.editor);
      await fresh.page.keyboard.press('Control+s');
      await expect.poll(async () => (await api(path)).body).toBe(saved.replace('width="140"', 'width="180"'));
    }
    await fresh.editor.screenshot({ path: join(out, side + '-media-styles.png') });
    results[side] = { saved, liveFrameStyle, afterDrawer: stock ? undefined : (await api(path)).body };
    await fresh.context.close();
  }
}
