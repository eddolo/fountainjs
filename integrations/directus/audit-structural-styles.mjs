import { join } from 'node:path';
import { expect } from '@playwright/test';

const source = '<h2>Release brief</h2>'
  + '<aside class="review" style="padding: 8px;"><p>Milestone.</p></aside>'
  + '<ul style="list-style-type: square;"><li style="margin-bottom: 4px;"><p>Approval</p></li></ul>'
  + '<blockquote style="padding-left: 8px;"><p>Review notes.</p></blockquote>'
  + '<table style="width: 100%; min-width: 25px;"><colgroup><col style="min-width: 25px;"></colgroup>'
  + '<tbody><tr style="height: 40px;"><td colspan="1" rowspan="1" style="padding: 4px;"><p>Estimate</p></td>'
  + '</tr></tbody></table><p>End.</p>';

export async function checkStructuralStyles({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const read = async id => (await api(items + '/' + id)).body;
  const options = { keepInlineStyles: true, keepWrapperElements: true, toolbar: ['undo', 'redo', 'code'] };
  const results = report.structuralStyles = { source };
  let expected = source;
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: expected }) });
    let author = await openItem(side, route(id), stock ? { protectedSource: true } : undefined);
    if (stock) {
      // Seed both editors with the syntax stock actually saves. The assertions
      // below independently verify that its spelling retains each declaration.
      const canonical = await author.editor.evaluate(element => element.editor.getHTML());
      if (canonical !== expected) {
        expected = canonical;
        await author.context.close();
        await api(items + '/' + id, { method: 'PATCH', body: JSON.stringify({ body: expected }) });
        author = await openItem(side, route(id));
      }
      results.canonicalInput = expected;
    }
    report.stage = side + ' edit text inside styled list and table';
    const { editor, page, context } = author;
    const checkStyles = async view => {
      await expect(view.locator('aside.review')).toHaveCSS('padding-left', '8px');
      await expect(view.locator('ul')).toHaveCSS('list-style-type', 'square');
      await expect(view.locator('li')).toHaveCSS('margin-bottom', '4px');
      await expect(view.locator('blockquote')).toHaveCSS('padding-left', '8px');
      await expect(view.locator('table')).toHaveCSS('min-width', '25px');
      await expect(view.locator('td')).toHaveCSS('padding-left', '4px');
    };
    await checkStyles(editor);
    for (const [text, suffix] of [['Approval', ' pending'], ['Estimate', ' confirmed']]) {
      const p = editor.locator('p').filter({ hasText: new RegExp('^' + text + '$') });
      await p.click({ position: { x: 6, y: 8 } });
      await page.keyboard.press('End');
      await page.keyboard.insertText(suffix);
      await expect(editor.getByText(text + suffix, { exact: true })).toBeVisible();
    }
    const saved = expected.replace('Approval', 'Approval pending').replace('Estimate', 'Estimate confirmed');
    expect(await read(id)).toBe(expected);
    await page.keyboard.press('Control+s');
    await expect.poll(() => read(id)).toBe(saved);
    await context.close();
    const fresh = await openItem(side, route(id));
    await checkStyles(fresh.editor);
    await fresh.editor.screenshot({ path: join(out, side + '-structural-styles.png') });
    results[side] = { id, saved: await read(id) };
    await fresh.context.close();
  }

  await selectInterface('input-rich-text-html', options);
  const { id, saved } = results.fountain;
  const rollback = await openItem('stock', route(id));
  report.stage = 'edit the migrated entry after returning to stock';
  await rollback.editor.getByText('End.', { exact: true }).click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' Reviewed.');
  await rollback.page.keyboard.press('Control+s');
  await expect.poll(() => read(id)).toBe(saved.replace('End.', 'End. Reviewed.'));
  results.rollback = { id, saved: await read(id) };
  await rollback.context.close();
}
