import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

// One second of 440 Hz mono PCM, generated locally so playback needs no external host or codec.
export function recording() {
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
  report.media = {};
  const clips = [
    { tag:'audio', title:'Meeting Tone', filename:'meeting-tone.wav', type:'audio/wav', seconds:1, bytes:recording() },
    { tag:'video', title:'Directus Motion', filename:'directus-motion.webm', type:'video/webm', seconds:2,
      bytes:await readFile(new URL('../../tests/fixtures/directus-motion.webm', import.meta.url)) },
  ];
  for (const clip of clips) await checkClip(clip, { api, collection, selectInterface, openItem, out, report });
}

async function checkClip({ tag, title, filename, type, seconds, bytes }, { api, collection, selectInterface, openItem, out, report }) {
  const body = '<p>Meeting recording</p>';
  const result = report.media[tag] = {};
  let asset, stockHTML;
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', {toolbar:['customMedia','undo','redo']});
    const {id} = await api('/items/' + collection, {method:'POST', body:JSON.stringify({body})});
    const route = '/admin/content/' + collection + '/' + id;
    const path = '/items/' + collection + '/' + id;
    const {page, editor, context} = await openItem(side, route);
    report.stage = side + ' insert ' + filename;
    await editor.locator('p').click();
    await page.keyboard.press('End');
    const toolbar = stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="slideshow"])') : page.getByRole('button', {name:'Media', exact:true});
    await toolbar.click();
    const drawer = page.locator('.v-drawer').last();
    if (stock) {
      await drawer.locator('input[type=file]').setInputFiles({name:filename, mimeType:type, buffer:bytes});
    } else {
      await drawer.locator('button:has([data-icon="folder_open"])').click();
      await drawer.getByText(title, {exact:true}).click();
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
    await expect(editor.locator(tag)).toHaveCount(1);
    assert.equal((await api(path)).body, body);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(path)).body).toContain('<' + tag);
    const saved = (await api(path)).body;
    if (stock) stockHTML = saved;
    else assert.equal(saved, stockHTML);
    await context.close();
    const reopened = await openItem(side, route);
    report.stage = side + ' reopen and play the saved recording';
    const player = reopened.editor.locator(tag);
    await reopened.editor.getByText('Meeting recording', {exact:true}).click();
    await expect.poll(() => player.evaluate(el => el.duration)).toBe(seconds);
    const bounds = await player.boundingBox();
    assert.ok(bounds, 'Expected a visible playback control');
    await player.click({position:{x:24, y:bounds.height - (tag === 'audio' ? 27 : 22)}});
    await expect.poll(() => player.evaluate(el => el.currentTime)).toBeGreaterThan(0);
    assert.deepEqual(await (await reopened.page.request.get(asset)).body(), bytes);
    let finalHTML = saved;
    if (tag === 'video') {
      assert.deepEqual(await player.evaluate(el => [el.videoWidth, el.videoHeight]), [160,90]);
      report.stage = side + ' resize the reopened video';
      await player.click({position:{x:2,y:2}});
      const mediaButton = stock ? reopened.page.locator('.wysiwyg .toolbar button:has([data-icon="slideshow"])')
        : reopened.page.getByRole('button', {name:'Media', exact:true});
      await mediaButton.click();
      const dialog = reopened.page.locator('.v-drawer').last();
      const width = stock ? dialog.locator('.field').filter({has:reopened.page.getByText('Width', {exact:true})}).locator('input')
        : dialog.getByRole('spinbutton', {name:'Width', exact:true});
      await width.fill('240');
      await dialog.getByRole('button', {name:'Save Media', exact:true}).click();
      await expect(reopened.editor.locator('video')).toHaveCount(1);
      await expect(player).toHaveAttribute('width', '240');
      const history = name => stock ? reopened.page.locator('.wysiwyg .toolbar button:has([data-icon="' + name.toLowerCase() + '"])')
        : reopened.page.getByRole('button', {name, exact:true});
      await history('Undo').click();
      await expect(player).toHaveAttribute('width', saved.match(/<video width="(\d+)"/)[1]);
      await history('Redo').click();
      await expect(player).toHaveAttribute('width', '240');
      await reopened.page.keyboard.press('Control+s');
      finalHTML = saved.replace(/<video width="\d+"/, '<video width="240"');
      assert.notEqual(finalHTML, saved);
      await expect.poll(async () => (await api(path)).body).toBe(finalHTML);
      await expect.poll(() => player.evaluate(el => [el.offsetWidth, el.offsetHeight])).toEqual([240,135]);
    }
    await reopened.editor.screenshot({path:join(out, side + '-' + tag + '.png')});
    const layout = await player.evaluate(el => ({width:el.offsetWidth, height:el.offsetHeight, radius:getComputedStyle(el).borderRadius}));
    if (!stock) assert.deepEqual(layout, result.stock.layout);
    result[side] = { saved, finalHTML, durationSeconds:seconds, verifiedBytes:bytes.length, layout };
    await reopened.context.close();
    if (!stock) {
      await selectInterface('input-rich-text-html');
      const rollback = await openItem('stock', route);
      await expect.poll(() => rollback.editor.locator(tag).evaluate(el => el.duration)).toBe(seconds);
      assert.equal((await api(path)).body, result.stock.finalHTML);
      await rollback.context.close();
      result.reopenedInStock = true;
    }
  }
}
