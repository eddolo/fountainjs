import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';

// One second of 440 Hz mono PCM, generated locally so playback needs no external host or codec.
function recording() {
  const rate = 8000;
  const bytes = Buffer.alloc(44 + rate * 2);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(rate * 2, 40);
  for (let i = 0; i < rate; i++) bytes.writeInt16LE(Math.round(2000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  return bytes;
}

export async function checkMedia({ api, collection, selectInterface, openItem, out, report }) {
  const body = '<p>Meeting recording</p>';
  const bytes = recording();
  const result = report.media = {};
  let asset, stockHTML;
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', {toolbar:['customMedia']});
    const {id} = await api('/items/' + collection, {method:'POST', body:JSON.stringify({body})});
    const route = '/admin/content/' + collection + '/' + id;
    const path = '/items/' + collection + '/' + id;
    const {page, editor, context} = await openItem(side, route);
    report.stage = side + ' insert a recorded audio file';
    await editor.locator('p').click();
    await page.keyboard.press('End');
    const toolbar = stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="slideshow"])') : page.getByRole('button', {name:'Media', exact:true});
    await toolbar.click();
    const drawer = page.locator('.v-drawer').last();
    if (stock) {
      await drawer.locator('input[type=file]').setInputFiles({name:'meeting-tone.wav', mimeType:'audio/wav', buffer:bytes});
    } else {
      await drawer.locator('button:has([data-icon="folder_open"])').click();
      await drawer.getByText('Meeting Tone', {exact:true}).click();
      await drawer.getByRole('button', {name:'Save', exact:true}).click();
    }
    const url = stock ? drawer.locator('.field').filter({has:page.getByText('Source', {exact:true})}).getByRole('textbox')
      : drawer.getByRole('textbox', {name:'Source', exact:true});
    await expect(url).toHaveValue(/\/assets\//);
    const src = await url.inputValue();
    assert.equal(new URL(src).origin, new URL(page.url()).origin);
    if (stock) asset = src;
    else assert.equal(src, asset);
    await drawer.getByRole('button', {name: 'Save Media', exact:true}).click();
    await expect(editor.locator('audio')).toHaveCount(1);
    assert.equal((await api(path)).body, body);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(path)).body).toContain('<audio');
    const saved = (await api(path)).body;
    if (stock) stockHTML = saved;
    else assert.equal(saved, stockHTML);
    await context.close();
    const reopened = await openItem(side, route);
    report.stage = side + ' reopen and play the saved recording';
    const player = reopened.editor.locator('audio');
    await reopened.editor.getByText('Meeting recording', {exact:true}).click();
    await expect.poll(() => player.evaluate(el => el.duration)).toBe(1);
    await player.evaluate(el => el.play());
    await expect.poll(() => player.evaluate(el => el.currentTime)).toBeGreaterThan(0);
    assert.deepEqual(await (await reopened.page.request.get(asset)).body(), bytes);
    await reopened.editor.screenshot({path:join(out, side + '-recording.png')});
    result[side] = { saved, durationSeconds:1, verifiedBytes:bytes.length };
    await reopened.context.close();
    if (!stock) {
      await selectInterface('input-rich-text-html');
      const rollback = await openItem('stock', route);
      await expect.poll(() => rollback.editor.locator('audio').evaluate(el => el.duration)).toBe(1);
      assert.equal((await api(path)).body, stockHTML);
      await rollback.context.close();
      result.reopenedInStock = true;
    }
  }
}
