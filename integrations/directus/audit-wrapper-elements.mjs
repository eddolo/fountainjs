import { join } from 'node:path';
import { expect } from '@playwright/test';

const original = '<main class="layout" id="release"><header><h2>Editorial brief</h2></header>'
  + '<div data-role="intro">Planning <strong>brief</strong></div><aside aria-label="Notes"><p>Schedule.</p></aside>'
  + '<footer>Credits</footer></main><p>End.</p>';
const edited = original.replace('Planning ', 'Final Planning ').replace('Schedule.', 'Schedule confirmed.');

export async function checkWrapperElements({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const read = async id => (await api(items + '/' + id)).body;
  const options = { keepWrapperElements: true, toolbar: ['undo', 'redo', 'code'] };
  const result = report.layoutTags = {};

  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' edit bare and wrapped paragraphs inside legacy layout tags';
    const intro = editor.locator('main#release > div[data-role=intro] > p');
    const note = editor.locator('main#release > aside[aria-label=Notes] > p');
    await expect(intro).toHaveText('Planning brief');
    await intro.click({ position: { x: 8, y: 8 } });
    await page.keyboard.press('Home');
    await expect.poll(() => page.evaluate(() => {
      const selection = getSelection();
      return [selection?.anchorNode?.textContent, selection?.anchorOffset];
    })).toEqual(['Planning ', 0]);
    await page.keyboard.insertText('Final ');
    await expect(intro).toHaveText('Final Planning brief');
    await page.keyboard.press('Control+z');
    await expect(intro).toHaveText('Planning brief');
    await page.keyboard.press('Control+Shift+z');
    await expect(intro).toHaveText('Final Planning brief');
    await note.click({ position: { x: 8, y: 8 } });
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(' confirmed.');
    await expect(note).toHaveText('Schedule confirmed.');
    expect(await read(id)).toBe(original);
    await page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(edited);
    await context.close();

    const fresh = await openItem(side, route(id));
    await expect(fresh.editor.locator('main > header > h2')).toHaveText('Editorial brief');
    await expect(fresh.editor.locator('main > div strong')).toHaveText('brief');
    await expect(fresh.editor.locator('main > footer')).toHaveText('Credits');
    await fresh.editor.screenshot({ path: join(out, side + '-layout-tags.png') });
    result[side] = { id, saved: await read(id) };
    await fresh.context.close();
  }

  await selectInterface('input-rich-text-html', options);
  const { id } = result.fountain;
  const rollback = await openItem('stock', route(id));
  report.stage = 'continue editing the layout after returning to stock';
  await rollback.editor.locator('main > footer > p').click({ position: { x: 8, y: 8 } });
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' updated');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => read(id)).toBe(result.fountain.saved.replace('Credits', 'Credits updated'));
  result.rollback = { id, saved: await read(id) };
  await rollback.context.close();
}
