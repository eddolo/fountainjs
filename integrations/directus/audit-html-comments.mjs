import { join } from 'node:path';
import { expect } from '@playwright/test';

export async function checkHtmlComments({ api, collection, selectInterface, openItem, out, report }) {
  const options = { keepHtmlComments: true, toolbar: ['undo', 'redo', 'code'] };
  const initial = '<!-- print edition --><p>Alpha<!-- index anchor -->Beta</p><!-- chapter boundary --><p>Gamma</p><p>End.</p>';
  const ordinary = initial.replace('End.', 'End. Ready.');
  const edited = ordinary.replace('Alpha', 'Alph').replace('Beta</p><!-- chapter boundary --><p>Gamma</p>',
    'BetaGamma</p><!-- chapter boundary -->');
  const items = '/items/' + collection;
  const route = id => '/admin/content/' + collection + '/' + id;
  const body = async id => (await api(items + '/' + id)).body;
  const results = report.htmlComments = {};
  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const { id } = await api(items, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const firstOpen = await openItem(side, route(id));
    await firstOpen.editor.getByText('End.', { exact: true }).click();
    await firstOpen.page.keyboard.press('End');
    await firstOpen.page.keyboard.insertText(' Ready.');
    await firstOpen.page.getByRole('button', {name:'Save',exact:true}).click();
    await expect.poll(() => body(id)).toBe(ordinary);
    await firstOpen.context.close();
    const { page, context, editor } = await openItem(side, route(id));
    report.stage = side + ' reveal stored HTML comments without changing the item';
    const comments = editor.locator(stock ? '.html-comment' : '.directus-html-comment');
    const reveal = stock ? page.locator('.wysiwyg .toolbar button:has([data-icon="comment"])')
      : page.getByRole('button', { name: 'Show HTML comments', exact: true });
    await expect(comments).toHaveCount(3);
    await expect(comments.first()).toBeHidden();
    await reveal.click();
    await expect(comments.first()).toBeVisible();
    await expect(comments).toHaveText(['<!-- print edition -->','<!-- index anchor -->','<!-- chapter boundary -->']);
    await editor.screenshot({ path: join(out, side + '-html-comments.png') });
    await reveal.click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    report.stage = side + ' backspace across an inline comment and join across a standalone comment';
    const first = editor.locator('p').first();
    await first.click();
    await page.keyboard.press('End');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    await expect(first).toHaveText('AlphBeta', { useInnerText: true });
    results[side] = { id, inlineAfterBackspace: await first.innerHTML() };
    await editor.getByText('Gamma', {exact:true}).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(first).toHaveText('AlphBetaGamma', { useInnerText: true });
    await page.keyboard.press('Control+z');
    await expect(editor.getByText('Gamma', {exact:true})).toBeVisible();
    await page.keyboard.press('Control+Shift+z');
    await expect(first).toHaveText('AlphBetaGamma', { useInnerText: true });
    expect(await body(id)).toBe(ordinary);
    await page.getByRole('button', {name:'Save',exact:true}).click();
    await expect.poll(() => body(id)).not.toBe(ordinary);
    results[side].saved = await body(id);
    results[side].ordinary = ordinary;
    results[side].retainedAfterDeletion = results[side].saved === edited;
    if (!stock) expect(results[side].saved).toBe(edited);
    else {
      // Record upstream fidelity independently; the editable text must still match.
      expect(await page.evaluate(html => new DOMParser().parseFromString(html, 'text/html').body.textContent, results[side].saved))
        .toBe('AlphBetaGammaEnd. Ready.');
    }
    await context.close();
  }
  await selectInterface('input-rich-text-html', options);
  const id = results.fountain.id;
  const restored = await openItem('stock', route(id));
  report.stage = 'stock reopens and edits the Fountain item with comments retained';
  await restored.editor.locator('p').first().click();
  await restored.page.keyboard.press('End');
  await restored.page.keyboard.insertText(' reviewed');
  await restored.page.getByRole('button', {name:'Save',exact:true}).click();
  await expect.poll(() => body(id)).toBe(edited.replace('BetaGamma', 'BetaGamma reviewed'));
  results.rollback = await body(id);
  await restored.context.close();
}
