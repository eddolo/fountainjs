import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkLinkedImages({ api, collection, selectInterface, openItem, out, report }) {
  const form = new FormData();
  const bytes = await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url));
  form.append('file', new Blob([bytes], { type: 'image/png' }), 'linked-legend.png');
  const file = await api('/files', { method: 'POST', body: form });
  const examples = ['Block', 'Inline', 'Figure'];
  const img = label => {
    const query = label === 'Block' ? '?width=160&amp;height=24' : '';
    return '<img src="/assets/' + file.id + '.png' + query + '" alt="' + label + '">';
  };
  const initial = img('Block') + '<p>See ' + img('Inline') + ' here.</p><figure>' + img('Figure') +
    '<figcaption>Release <strong>legend</strong></figcaption></figure><p>End.</p>';
  const options = {toolbar:['customLink','unlink','customImage','undo','redo']};
  const receipt = report.linkedImages = { assetId:file.id };
  for (const side of ['stock','fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api('/items/' + collection, {method:'POST',body:JSON.stringify({body:initial})});
    const route = '/admin/content/' + collection + '/' + id;
    const path = '/items/' + collection + '/' + id;
    const button = (view, name, icon) => stock ? view.page.locator('.wysiwyg .toolbar button:has([data-icon="' + icon + '"])')
      : view.page.getByRole('group',{name:'Rich text formatting'}).getByRole('button',{name,exact:true});
    const result = receipt[side] = { item:id };
    const first = await openItem(side,route);
    for (const label of examples) {
      report.stage = side + ' link ' + label + ' image';
      const image = first.editor.getByRole('img',{name:label,exact:true});
      await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
      await image.click();
      await button(first,'Link','link').click();
      const drawer = first.page.locator('.v-drawer');
      const fields = drawer.getByRole('textbox');
      await expect(fields).toHaveCount(2);
      await fields.first().fill('/handbook/' + label.toLowerCase());
      await fields.last().fill(label + ' guide');
      await drawer.getByRole('button',{name:stock ? 'Save Link':'Apply link',exact:true}).click();
      await expect(image.locator('xpath=ancestor::a[1]')).toHaveAttribute('href','/handbook/' + label.toLowerCase());
    }
    assert.equal((await api(path)).body,initial);
    await first.page.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(async () => (await api(path)).body).toContain('/handbook/figure');
    result.created = (await api(path)).body;
    await first.context.close();
    const next = await openItem(side,route);
    const image = next.editor.getByRole('img',{name:'Figure',exact:true});
    report.stage = side + ' edit the reopened figure destination';
    await image.click();
    await button(next,'Link','link').click();
    const drawer = next.page.locator('.v-drawer');
    const fields = drawer.getByRole('textbox');
    await expect(fields.first()).toHaveValue('/handbook/figure');
    await expect(fields.last()).toHaveValue('Figure guide');
    assert.equal(next.context.pages().length,1);
    await fields.first().fill('/release/legend');
    await drawer.getByText('New Tab',{exact:true}).click();
    await drawer.getByRole('button',{name:stock ? 'Save Link':'Apply link',exact:true}).click();
    await expect(next.editor.locator('figure a')).toHaveAttribute('href','/release/legend');
    await expect(next.editor.locator('figcaption strong')).toHaveText('legend');
    await next.page.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(async () => (await api(path)).body).toContain('/release/legend');
    result.edited = (await api(path)).body;
    await next.context.close();
    const fresh = await openItem(side,route);
    report.stage = side + ' remove the figure link and undo';
    await fresh.editor.getByRole('img',{name:'Figure',exact:true}).click();
    const selectedImage = fresh.editor.locator('figure img');
    await expect(selectedImage).toHaveCSS('outline-style','solid');
    await expect(selectedImage).toHaveCSS('outline-width','2px');
    assert.equal(fresh.context.pages().length,1);
    await fresh.editor.screenshot({path:join(out,side + '-linked-images.png')});
    await button(fresh,'Unlink','link_off').click();
    await expect(fresh.editor.locator('figure a')).toHaveCount(0);
    await expect(fresh.editor.locator('figure img')).toHaveAttribute('alt','Figure');
    await button(fresh,'Undo','undo').click();
    await expect(fresh.editor.locator('figure a')).toHaveAttribute('href','/release/legend');
    await button(fresh,'Redo','redo').click();
    await fresh.page.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(async () => (await api(path)).body).not.toContain('/release/legend');
    result.removed = (await api(path)).body;
    assert.ok(result.removed.includes('<figure>' + img('Figure') + '<figcaption>Release <strong>legend</strong></figcaption></figure>'));
    await fresh.context.close();
    for (const placement of ['inline','block']) {
      report.stage = side + ' switch the linked block image to ' + placement;
      const view = await openItem(side,route);
      await view.editor.getByRole('img',{name:'Block',exact:true}).click();
      await button(view,'Image','image').click();
      const properties = view.page.locator('.v-drawer');
      await properties.getByText('Show in the line of text',{exact:true}).click();
      await properties.getByRole('button',{name:stock ? 'Save Image' : 'Apply image',exact:true}).click();
      const link = view.editor.locator(placement === 'inline' ? 'p a[href="/handbook/block"]' : ':scope > a[href="/handbook/block"]');
      await expect(link).toHaveAttribute('rel','noopener noreferrer');
      const moved = link.getByRole('img',{name:'Block',exact:true});
      await expect(moved).toHaveAttribute('title','Block guide');
      await expect.poll(() => moved.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([160,24]);
      const before = (await api(path)).body;
      await view.page.getByRole('button',{name:'Save',exact:true}).click();
      await expect.poll(async () => (await api(path)).body).not.toBe(before);
      result[placement] = (await api(path)).body;
      await view.context.close();
    }
  }
  for (const key of ['created','edited','removed','inline','block']) assert.equal(receipt.fountain[key],receipt.stock[key],key);
  await selectInterface('input-rich-text-html', options);
  const item = receipt.fountain.item;
  const view = await openItem('stock', '/admin/content/' + collection + '/' + item);
  report.stage = 'update the Fountain-linked inline image after switching back to stock';
  await view.editor.getByRole('img',{name:'Inline',exact:true}).click();
  await view.page.locator('.wysiwyg .toolbar button:has([data-icon="link"])').click();
  const drawer = view.page.locator('.v-drawer');
  const address = drawer.getByRole('textbox').first();
  await expect(address).toHaveValue('/handbook/inline');
  await address.fill('/release/inline');
  await drawer.getByRole('button',{name:'Save Link',exact:true}).click();
  await view.page.getByRole('button',{name:'Save',exact:true}).click();
  receipt.rollback = receipt.fountain.block.replace('/handbook/inline','/release/inline');
  await expect.poll(async () => (await api('/items/' + collection + '/' + item)).body).toBe(receipt.rollback);
  await view.context.close();
}
