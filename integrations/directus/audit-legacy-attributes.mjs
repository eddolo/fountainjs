import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

const table = '<table border="1" cellpadding="4" cellspacing="0" width="100%" summary="Estimates" style="min-width: 145px;">'
  + '<colgroup><col style="min-width: 25px;"><col style="width: 120px;"></colgroup><tbody>'
  + '<tr valign="top" bgcolor="#ffffff">'
  + '<th scope="col" abbr="N" width="50%" align="right" nowrap="" colspan="1" rowspan="1"><p>Estimate</p></th>'
  + '<td valign="middle" bgcolor="#e8f4ff" colspan="1" rowspan="1" colwidth="120" style="text-align: center;"><p>42 hours</p></td>'
  + '</tr></tbody></table>';

export async function checkLegacyAttributes({ api, collection, selectInterface, openItem, out, report }) {
  const upload = new FormData();
  const image = await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url));
  upload.append('file', new Blob([image], { type: 'image/png' }), 'estimate.png');
  const { id: asset } = await api('/files', { method: 'POST', body: upload });
  const frameSource = '/assets/' + asset;
  const frame = '<iframe frameborder="0" allow="fullscreen" allowfullscreen="" scrolling="no" marginwidth="0" marginheight="0"'
    + ' src="' + frameSource + '" width="280" height="100"></iframe>';
  const stockResizedFrame = '<iframe src="' + frameSource + '" width="320" height="100"></iframe>';
  const original = '<p>Estimates</p>' + table + frame + '<p>End.</p>';
  const afterTableEdit = original.replace('42 hours', '42 hours confirmed');
  const edited = afterTableEdit.replace('width="280"', 'width="320"');
  const items = '/items/' + collection;
  const read = async id => (await api(items + '/' + id)).body;
  const route = id => '/admin/content/' + collection + '/' + id;
  const options = { keepLegacyAttributes: true, toolbar: ['customMedia', 'undo', 'redo', 'code'] };
  const result = report.legacyAttributes = {};

  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
    const author = await openItem(side, route(id));
    report.stage = side + ' edit a legacy estimate cell';
    await expect(author.editor.locator('table')).toHaveAttribute('cellpadding', '4');
    await expect(author.editor.locator('th')).toHaveAttribute('align', 'right');
    await expect(author.editor.locator('td')).toHaveAttribute('bgcolor', '#e8f4ff');
    const hours = author.editor.locator('td > p, td .fountain-table-cell__content > p');
    await hours.click();
    await author.page.keyboard.press('End');
    await author.page.keyboard.insertText(' confirmed');
    await expect(hours).toHaveText('42 hours confirmed');
    expect(await read(id)).toBe(original);
    await author.page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(afterTableEdit);
    result[side] = { id, afterTableEdit: await read(id) };
    await author.context.close();

    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' resize a legacy iframe using the media drawer';
    const iframe = editor.locator('iframe');
    await expect(iframe).toHaveAttribute('width', '280');
    await expect(iframe.contentFrame().locator('img')).toBeVisible();
    if (!stock) await expect(iframe).toHaveAttribute('sandbox', '');
    await editor.locator(stock ? '.media-node.iframe' : '.fountain-directus-player.iframe').click();
    await (stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="slideshow"])')
      : page.getByRole('button', { name: 'Media', exact: true })).click();
    const dialog = page.locator('.v-drawer').last();
    const width = stock ? dialog.locator('.field').filter({ has: page.getByText('Width', { exact: true }) }).locator('input')
      : dialog.getByRole('spinbutton', { name: 'Width', exact: true });
    await expect(width).toHaveValue('280');
    await width.fill('320');
    await dialog.getByRole('button', { name: 'Save Media', exact: true }).click();
    await expect(iframe).toHaveAttribute('width', '320');
    expect(await read(id)).toBe(afterTableEdit);
    await page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(stock ? afterTableEdit.replace(frame, stockResizedFrame) : edited);
    await context.close();

    const reopened = await openItem(side, route(id));
    await expect(reopened.editor.locator('iframe')).toHaveAttribute('width', '320');
    await expect(reopened.editor.locator('iframe').contentFrame().locator('img')).toBeVisible();
    await expect(reopened.editor.locator('td')).toContainText('42 hours confirmed');
    await reopened.editor.screenshot({ path: join(out, side + '-legacy-attributes.png') });
    result[side].afterResize = await read(id);
    await reopened.context.close();
  }

  await selectInterface('input-rich-text-html', options);
  const { id } = result.fountain;
  const rollback = await openItem('stock', route(id));
  report.stage = 'reopen legacy metadata in stock and save another edit';
  await expect(rollback.editor.locator('iframe')).toHaveAttribute('width', '320');
  await rollback.editor.getByText('End.', { exact: true }).click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' Reviewed.');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => read(id)).toBe(edited.replace('End.', 'End. Reviewed.'));
  result.rollback = { id, saved: await read(id) };
  await rollback.context.close();
}
