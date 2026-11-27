import { expect } from '@playwright/test';
import { join } from 'node:path';

export async function checkContributedBlock({ api, collection, selectInterface, openItem, out, report }) {
  const body = '<p>Review steps</p><p>Read the <strong>brief</strong>.</p><p>Contact the owner.</p>';
  const outside = '<p>Publication notes</p>';
  const open = '<aside data-editorial-callout="review">';
  const styled = open + body + '</aside>' + outside;
  const key = 'editorial-review:callout';
  const stockOptions = { extensions: ['editorial-review'], toolbar: ['undo', 'redo', key] };
  const binding = { title: 'Review callout', button: key, container: 'aside', attributes: { 'data-editorial-callout': 'review' } };
  const options = { ...stockOptions, fountainMarks: [binding] };
  const route = id => '/admin/content/' + collection + '/' + id;
  const items = '/items/' + collection;
  const saved = async id => (await api(items + '/' + id)).body;
  const results = report.contributedBlock = {};
  const theme = (await api('/settings')).custom_css;
  const writeCSS = custom_css => api('/settings', { method: 'PATCH', body: JSON.stringify({ custom_css }) });
  try {
    await writeCSS((theme ?? '') + '\n.richtext-content aside[data-editorial-callout="review"] { border-inline-start: 4px solid #276b60; padding-inline-start: 14px; }');
    for (const side of ['stock', 'fountain']) {
      await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', side === 'stock' ? stockOptions : options);
      const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: body + outside }) });
      const { page, editor, context } = await openItem(side, route(id));
      report.stage = side + ' wrap three paragraphs with the contributed callout';
      const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="campaign"])') :
        page.getByRole('button', { name: binding.title, exact: true });
      await editor.locator('p').first().click();
      await page.keyboard.press('Home');
      await editor.locator('p').nth(2).click({ modifiers: ['Shift'], position: { x: 30, y: 10 } });
      await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toContain('Read the brief.');
      await button.click();
      const wrapper = editor.locator('aside[data-editorial-callout="review"]');
      await expect(wrapper.locator(':scope > p')).toHaveCount(3);
      await expect(wrapper.locator('strong')).toHaveText('brief');
      await expect(wrapper).toHaveCSS('border-inline-start-color', 'rgb(39, 107, 96)');
      await editor.screenshot({ path: join(out, side + '-contributed-block.png') });
      await page.keyboard.press('Control+s');
      await expect.poll(() => saved(id)).toBe(styled);
      results[side] = { id, html: await saved(id) };
      await context.close();
    }

    const id = results.stock.id;
    const { editor, page, context } = await openItem('fountain', route(id));
    const button = page.getByRole('button', { name: binding.title, exact: true });
    report.stage = 'read the button state for a selection spanning the callout boundary';
    await editor.locator('aside strong').click();
    await editor.getByText('Publication notes', { exact: true }).click({ modifiers: ['Shift'], position: { x: 32, y: 10 } });
    await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toContain('Contact the owner.');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    report.stage = 'lift a middle paragraph, undo, redo, and edit inside the remaining callout';
    await editor.locator('aside strong').click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await button.click();
    await expect(editor.locator(':scope > aside')).toHaveCount(2);
    await expect(editor.locator(':scope > p strong')).toHaveText('brief');
    await page.keyboard.press('Control+z');
    await expect(editor.locator('aside p')).toHaveCount(3);
    await page.keyboard.press('Control+Shift+z');
    await expect(editor.locator(':scope > aside')).toHaveCount(2);
    await editor.locator('aside p').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Confirm approval.');
    const final = open + '<p>Review steps</p></aside><p>Read the <strong>brief</strong>.</p>' +
      open + '<p>Contact the owner.</p><p>Confirm approval.</p></aside>' + outside;
    await page.keyboard.press('Control+s');
    await expect.poll(() => saved(id)).toBe(final);
    results.edited = await saved(id);
    await context.close();

    await selectInterface('input-rich-text-html', stockOptions);
    const stock = await openItem('stock', route(id));
    report.stage = 'continue editing the Fountain callouts with the original extension';
    await expect(stock.editor.locator('aside')).toHaveCount(2);
    await stock.editor.getByText('Confirm approval.', { exact: true }).click();
    await stock.page.keyboard.press('End');
    await stock.page.keyboard.insertText(' Done.');
    await stock.page.keyboard.press('Control+s');
    await expect.poll(() => saved(id)).toBe(final.replace('Confirm approval.', 'Confirm approval. Done.'));
    results.rollback = await saved(id);
    await stock.context.close();
  } finally {
    await writeCSS(theme);
  }
}
