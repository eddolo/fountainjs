import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkFonts({ api, collection, selectInterface, openItem, out, report }) {
  const source = '<p>Quarterly <strong>report</strong></p><p>Notes</p>';
  const path = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const body = async id => (await api(path + '/' + id)).body;
  const results = report.fonts = {};
  const options = { font: 'serif', toolbar: ['fontfamily', 'fontsize', 'undo', 'redo'] };
  for (const side of ['stock', 'fountain']) {
    const { id } = await api(path, { method: 'POST', body: JSON.stringify({ body: source }) });
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { editor, page, context } = await openItem(side, route(id));
    const fieldFont = await editor.evaluate(root => getComputedStyle(root).fontFamily);
    const themeFont = await editor.evaluate(root => {
      const sample = root.ownerDocument.createElement('span');
      sample.style.fontFamily = 'var(--theme--fonts--serif--font-family)';
      root.parentElement.append(sample);
      try { return getComputedStyle(sample).fontFamily; } finally { sample.remove(); }
    });
    expect(fieldFont).toBe(themeFont);
    const paragraph = editor.locator('p').first();
    async function font(key, label) {
      if (side === 'stock') {
        await page.locator('.style-list-button').nth(key === 'fontfamily' ? 0 : 1).click();
        await page.locator('.style-list:visible').getByText(label, { exact: true }).click();
        await page.keyboard.press('Escape');
      } else {
        await page.getByRole('combobox', { name: key === 'fontfamily' ? 'Select Font' : 'Select Font Size', exact: true })
          .selectOption({ label });
      }
    }
    report.stage = side + ' apply the same family and size across regular and bold text';
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await font('fontfamily', 'Courier New');
    await font('fontsize', '24');
    const bold = paragraph.locator('strong');
    await expect(bold).toHaveCSS('font-size', '24px');
    await expect(bold).toHaveCSS('font-family', /Courier New/);
    await editor.screenshot({ path: join(out, side + '-fonts.png') });
    await page.keyboard.press('Control+s');
    await expect.poll(() => body(id)).toContain('24px');
    const saved = await body(id);
    results[side] = { id, saved, fieldFont };
    await context.close();
  }
  expect(results.fountain.saved).toBe(results.stock.saved);
  await selectInterface('fountain-rich-text-html', { ...options, toolbar: [...options.toolbar, 'fullscreen'] });
  const reopened = await openItem('fountain', route(results.stock.id));
  report.stage = 'resize only the bold word in a stock-authored formatted paragraph';
  const bold = reopened.editor.locator('strong');
  // Changing one mark can move the size span inside the semantic bold wrapper.
  const paintedSize = () => bold.evaluate(root => {
    const text = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT).nextNode();
    return getComputedStyle(text.parentElement).fontSize;
  });
  await bold.dblclick();
  const size = reopened.page.getByRole('combobox', { name: 'Select Font Size' });
  const family = reopened.page.getByRole('combobox', { name: 'Select Font', exact: true });
  await expect(size.locator('option:checked')).toHaveText('24');
  await size.selectOption({ label: '16' });
  await expect.poll(paintedSize).toBe('16px');
  await reopened.page.keyboard.press('Control+z');
  await expect.poll(paintedSize).toBe('24px');
  await reopened.page.keyboard.press('Control+Shift+z');
  await expect.poll(paintedSize).toBe('16px');
  await bold.dblclick();
  await family.selectOption({ label: 'Default font' });
  await expect.poll(() => bold.innerText()).toBe('report');
  await expect.poll(() => bold.evaluate(root => getComputedStyle(root.querySelector(':last-child') ?? root).fontFamily)).not.toContain('Courier New');
  await reopened.page.keyboard.press('Control+z');
  await expect(family.locator('option:checked')).toHaveText('Courier New');
  await reopened.page.getByRole('button', { name: 'Full screen' }).click();
  await expect(reopened.editor).toBeFocused();
  await reopened.page.keyboard.press('Tab');
  await expect(family).toBeFocused();
  await reopened.page.keyboard.press('Shift+Tab');
  await expect(reopened.editor).toBeFocused();
  await reopened.page.keyboard.press('Escape');
  await reopened.page.keyboard.press('Control+s');
  await expect.poll(() => body(results.stock.id)).toContain('16px');
  results.resized = await body(results.stock.id);
  expect(results.resized).toBe(results.stock.saved.replace('<strong>report</strong>',
    '</span><span style="font-family: &quot;Courier New&quot;, Courier, monospace; font-size: 16px;"><strong>report</strong>'));
  await reopened.context.close();
  await selectInterface('input-rich-text-html', options);
  const stock = await openItem('stock', route(results.stock.id));
  await expect(stock.editor.locator('strong')).toHaveCSS('font-size', '16px');
  await expect(stock.editor.locator('strong')).toHaveCSS('font-family', /Courier New/);
  await stock.editor.getByText('Notes').click();
  await stock.page.keyboard.press('End');
  await stock.page.keyboard.insertText(' approved');
  await stock.page.keyboard.press('Control+s');
  await expect.poll(() => body(results.stock.id)).toBe(results.resized.replace('Notes', 'Notes approved'));
  results.rollback = await body(results.stock.id);
  await stock.context.close();
}
