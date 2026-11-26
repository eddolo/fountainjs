import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { recording } from './audit-media.mjs';

export async function checkMediaEmbed({api, collection, selectInterface, openItem, out, report}) {
  async function asset(filename, type, bytes) {
    const data = new FormData();
    data.append('file', new Blob([bytes], {type}), filename);
    const file = await api('/files', {method:'POST', body:data});
    return '/assets/' + file.id;
  }
  const audio = await asset('briefing.wav', 'audio/wav', recording());
  const video = await asset('briefing.webm', 'video/webm', await readFile(new URL('../../tests/fixtures/directus-motion.webm', import.meta.url)));
  const figure = await asset('briefing.png', 'image/png', await readFile(new URL('../../tests/fixtures/cross-container-figure.png', import.meta.url)));
  const initial = '<p><strong>Briefing</strong> media</p>';
  const canonical = [
    '<audio controls=""><source src="' + audio + '"></audio>',
    '<video width="160" height="90" controls=""><source src="' + video + '" type="video/webm"></video>',
    '<iframe src="' + figure + '?v=1&amp;view=figure" width="280" height="100"></iframe>',
  ];
  const markup = ['<audio controls src="' + audio + '"></audio>', '<div>' + canonical[1] + '</div>', canonical[2]];
  const saved = initial + canonical.join('') + '<p></p>';
  const edited = saved.replace('width="280"', 'width="320"');
  const results = report.embed = {};
  for (const side of ['stock','fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', {toolbar:['customMedia','undo','redo']});
    const collectionPath = '/items/' + collection;
    const {id} = await api(collectionPath, {method:'POST', body:JSON.stringify({body:initial})});
    const path = collectionPath + '/' + id, route = '/admin/content/' + collection + '/' + id;
    const session = await openItem(side, route);
    const {editor, page} = session;
    const toolbar = pg => stock ? pg.locator('.wysiwyg .toolbar button:has([data-icon="slideshow"])')
      : pg.getByRole('button', {name:'Media', exact:true});
    const dialog = pg => pg.locator('.v-drawer').last();
    const apply = pg => dialog(pg).getByRole('button', {name:'Save Media', exact:true}).click();
    for (const [index, tag] of ['audio','video','iframe'].entries()) {
      report.stage = side + ' insert pasted ' + tag;
      await editor.locator('p').last().click();
      await page.keyboard.press('End');
      await toolbar(page).click();
      await dialog(page).getByText('Embed', {exact:true}).first().click();
      const input = dialog(page).locator('textarea:visible');
      if (!index) {
        await input.fill('<p>Briefing</p>');
        await apply(page);
        await expect(input).toBeVisible();
        await expect(editor.locator('audio, video, iframe')).toHaveCount(0);
      }
      await input.fill(markup[index]);
      await apply(page);
      await expect(editor.locator(tag)).toHaveCount(1);
      await expect(dialog(page)).toBeHidden();
    }
    assert.equal((await api(path)).body, initial);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(path)).body).toBe(saved);
    await session.context.close();
    const fresh = await openItem(side, route);
    report.stage = side + ' reopen all three pasted media types and resize the frame';
    for (const [tag, seconds] of [['audio',1], ['video',2]]) {
      await expect.poll(() => fresh.editor.locator(tag).evaluate(el => el.duration)).toBe(seconds);
    }
    const frame = fresh.editor.locator('iframe');
    await expect(frame).toHaveAttribute('src', figure + '?v=1&view=figure');
    await expect.poll(() => frame.contentFrame().locator('img').evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([400,60]);
    if (!stock) await expect(frame).toHaveAttribute('sandbox','');
    const wrapper = fresh.editor.locator(stock ? '.media-node.iframe' : '.fountain-directus-player.iframe');
    await wrapper.click();
    await toolbar(fresh.page).click();
    const width = stock ? dialog(fresh.page).locator('.field').filter({has:fresh.page.getByText('Width',{exact:true})}).locator('input')
      : dialog(fresh.page).getByRole('spinbutton',{name:'Width',exact:true});
    await expect(width).toHaveValue('280');
    await width.fill('320');
    await apply(fresh.page);
    await expect(frame).toHaveAttribute('width','320');
    const history = name => stock ? fresh.page.locator('.wysiwyg .toolbar button:has([data-icon="' + name.toLowerCase() + '"])')
      : fresh.page.getByRole('button', {name, exact:true});
    await history('Undo').click();
    await expect(frame).toHaveAttribute('width','280');
    await history('Redo').click();
    await expect(frame).toHaveAttribute('width','320');
    await fresh.page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(path)).body).toBe(edited);
    await fresh.editor.screenshot({path:join(out, side + '-embeds.png')});
    results[side] = {saved, edited};
    await fresh.context.close();
    if (!stock) {
      await selectInterface('input-rich-text-html');
      const rollback = await openItem('stock', route);
      await expect(rollback.editor.locator('iframe')).toHaveAttribute('width','320');
      await expect(rollback.editor.locator('audio,video,iframe')).toHaveCount(3);
      assert.equal((await api(path)).body, edited);
      await rollback.context.close();
      results.reopenedInStock = true;
    }
  }
  await selectInterface('fountain-rich-text-html', {toolbar:['customMedia']});
  const custom = '<iframe src="' + figure + '" width="280" title="Report &amp; figures" sandbox="allow-forms" referrerpolicy="no-referrer"></iframe>';
  const {id} = await api('/items/' + collection, {method:'POST', body:JSON.stringify({body:initial})});
  const path = '/items/' + collection + '/' + id, route = '/admin/content/' + collection + '/' + id;
  const author = await openItem('fountain', route);
  report.stage = 'keep caption tracks in source and preserve authored frame options';
  await author.editor.locator('p').click();
  await author.page.keyboard.press('End');
  await author.page.getByRole('button', {name:'Media', exact:true}).click();
  await author.page.getByRole('button', {name:'Embed', exact:true}).click();
  const input = author.page.getByRole('textbox', {name:'Embed markup'});
  await input.fill('<video src="' + video + '"><track kind="captions" src="briefing.vtt"></video>');
  await author.page.getByRole('button', {name:'Save Media'}).click();
  await expect(author.page.getByRole('alert').filter({hasText:'captions'})).toBeVisible();
  await expect(author.editor.locator('video')).toHaveCount(0);
  await input.fill(custom);
  await author.page.locator('.v-drawer').last().screenshot({path:join(out,'fountain-embed-drawer.png')});
  await author.page.getByRole('button', {name:'Save Media'}).click();
  await expect(author.editor.locator('iframe')).toHaveAttribute('title','Report & figures');
  await author.page.keyboard.press('Control+s');
  const withOptions = initial + custom + '<p></p>';
  await expect.poll(async () => (await api(path)).body).toBe(withOptions);
  await author.context.close();
  const next = await openItem('fountain', route);
  const preview = next.editor.locator('iframe');
  await expect(preview).toHaveAttribute('sandbox','');
  await expect(preview).toHaveAttribute('referrerpolicy','no-referrer');
  await next.editor.locator('.fountain-directus-player.iframe').click();
  await next.page.getByRole('button',{name:'Media', exact:true}).click();
  await next.page.getByRole('spinbutton',{name:'Width',exact:true}).fill('320');
  await next.page.getByRole('button',{name:'Save Media'}).click();
  await expect(preview).toHaveAttribute('width','320');
  await next.page.keyboard.press('Control+s');
  const resized = withOptions.replace('width="280"', 'width="320"');
  await expect.poll(async () => (await api(path)).body).toBe(resized);
  await next.context.close();
  results.fountainFrameOptions = {saved:withOptions, resized};
  await selectInterface('input-rich-text-html');
}
