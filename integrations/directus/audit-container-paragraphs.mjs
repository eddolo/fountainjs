import { join } from 'node:path';
import { expect } from '@playwright/test';

const table = '<table style="min-width: 50px;"><colgroup><col style="min-width: 25px;"><col style="min-width: 25px;"></colgroup><tbody><tr>'
  + '<th colspan="1" rowspan="1">Column</th><td colspan="1" rowspan="1">Cell</td></tr></tbody></table>';
const original = '<ul><li>Bare <strong>item</strong></li><li><p>Wrapped</p></li></ul>'
  + '<blockquote>Bare quote<p>Second paragraph.</p></blockquote>' + table + '<p>End.</p>';
const edited = original.replace('<p>Wrapped</p></li>', '<p>Wrapped</p></li><li>Follow-up</li>')
  .replace('Bare quote', 'Bare quote amended').replace('>Cell</td>', '>Cell verified</td>');

export async function checkContainerParagraphs({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const read = async id => (await api(items + '/' + id)).body;
  const options = { noContainerParagraphs: true, toolbar: ['undo', 'redo', 'code'] };
  const results = report.containerParagraphs = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: original }) });
    const { page, editor, context } = await openItem(side, route(id));
    report.stage = side + ' split an explicitly wrapped list item';
    await expect(editor.locator('li')).toHaveText(['Bare item', 'Wrapped']);
    async function append(target, text) {
      await target.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(text);
    }
    await editor.getByText('Wrapped', { exact:true }).click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('End');
    await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('li')?.textContent)).toBe('Wrapped');
    if (side === 'stock') {
      await expect.poll(() => editor.evaluate(element => {
        const head = element.editor?.state.selection.$head;
        return head && [head.parent.textContent, head.parentOffset];
      })).toEqual(['Wrapped', 'Wrapped'.length]);
    }
    await page.keyboard.press('Enter');
    await expect(editor.locator('li')).toHaveCount(3);
    await page.keyboard.insertText('Follow-up');
    await expect(editor.locator('li')).toHaveText(['Bare item', 'Wrapped', 'Follow-up']);
    report.stage = side + ' edit the bare quote and table cell';
    await append(editor.locator('blockquote > p').first(), ' amended');
    await append(editor.locator('td p'), ' verified');
    expect(await read(id)).toBe(original);
    await page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(edited);
    await context.close();

    const reopened = await openItem(side, route(id));
    await expect(reopened.editor.locator('li')).toHaveText(['Bare item', 'Wrapped', 'Follow-up']);
    await expect(reopened.editor.locator('blockquote > p')).toHaveText(['Bare quote amended', 'Second paragraph.']);
    await expect(reopened.editor.locator('td')).toHaveText('Cell verified');
    await reopened.editor.screenshot({ path: join(out, side + '-container-paragraphs.png') });
    await reopened.context.close();
    results[side] = { id, saved: await read(id) };
  }

  await selectInterface('input-rich-text-html', options);
  const { id } = results.fountain;
  const rollback = await openItem('stock', route(id));
  report.stage = 'continue editing the migrated publication brief after rollback';
  await rollback.editor.getByText('Follow-up', { exact:true }).click({ position: { x: 12, y: 8 } });
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' complete');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => read(id)).toBe(edited.replace('Follow-up', 'Follow-up complete'));
  results.rollback = { id, saved: await read(id) };
  await rollback.context.close();
}
