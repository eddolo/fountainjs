import { join } from 'node:path';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

const snippet = '<pre><code class="language-js">if (a &lt; b) {\n  log("A&amp;B");\n}</code></pre>';
const initial = snippet + '<p>Run check</p><p>Appendix</p>';
const final = snippet + '<pre><code>Run check\n  done</code></pre><p>Verified</p><p>Appendix</p>';

export async function checkCodeBlocks({ api, collection, selectInterface, openItem, out, report }) {
  const results = report.codeBlocks = {};
  for (const side of ['stock','fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['customPre','undo','redo'] });
    const { id } = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const route = '/admin/content/' + collection + '/' + id, resource = '/items/' + collection + '/' + id;
    const { editor, page, context } = await openItem(side, route);
    const button = side === 'stock' ? page.locator('.wysiwyg .toolbar button:has([data-icon="code_blocks"])')
      : page.getByRole('button', { name: 'Code block', exact: true });
    report.stage = side + ' read an existing program and toggle a paragraph into code';
    await expect(editor.locator('pre')).toHaveText('if (a < b) {\n  log("A&B");\n}', { useInnerText: false });
    await editor.getByText('Run check', { exact: true }).click();
    await page.keyboard.press('End');
    await button.click();
    await expect(editor.locator('pre')).toHaveCount(2);
    await page.keyboard.press('Control+z');
    await expect(editor.locator('pre')).toHaveCount(1);
    await page.keyboard.press('Control+Shift+z');
    await expect(editor.locator('pre')).toHaveCount(2);
    await editor.locator('pre').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('  done');
    await expect.poll(() => editor.locator('pre').last().textContent()).toBe('Run check\n  done');
    report.stage = side + ' exit a code sample with Enter and continue in prose';
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
    await page.keyboard.insertText('Verified');
    await expect(editor.locator('p')).toHaveText(['Verified','Appendix']);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(final);
    await context.close();

    if (side === 'fountain') {
      // Check an actual handover while the stored document still contains both samples.
      await selectInterface('input-rich-text-html');
      const reader = await openItem('stock', route);
      await reader.editor.locator('pre').first().click();
      await reader.page.keyboard.press('Control+Home');
      await reader.page.keyboard.insertText('// ');
      await reader.page.keyboard.press('Control+s');
      await expect.poll(async () => (await api(resource)).body).toBe(final.replace('>if (a', '>// if (a'));
      await reader.context.close();
      await selectInterface('fountain-rich-text-html', { toolbar: ['customPre','undo','redo'] });
    }
    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('pre')).toHaveCount(2);
    await fresh.editor.screenshot({ path: join(out, side + '-code.png') });
    await fresh.editor.locator('pre').last().click();
    const toggle = side === 'stock' ? fresh.page.locator('.wysiwyg .toolbar button:has([data-icon="code_blocks"])')
      : fresh.page.getByRole('button', { name: 'Code block', exact: true });
    await toggle.click();
    await expect(fresh.editor.locator('pre')).toHaveCount(1);
    await fresh.page.keyboard.press('Control+s');
    const restored = (side === 'stock' ? final : final.replace('>if (a', '>// if (a'))
      .replace('<pre><code>Run check\n  done</code></pre>', '<p>Run check<br>  done</p>');
    await expect.poll(async () => (await api(resource)).body).toBe(restored);
    await fresh.context.close();
    results[side] = { id, saved: final, restored };
  }
  await selectInterface('input-rich-text-html');
  for (const side of ['stock','fountain']) {
    const { id, restored } = results[side];
    const fresh = await openItem('stock', '/admin/content/' + collection + '/' + id, { protectedSource: true });
    await expect(fresh.editor).toHaveAttribute('contenteditable', 'false');
    await fresh.editor.click();
    const warning = fresh.page.locator('.normalization-warning-dialog');
    await warning.getByText('View changes', { exact: true }).click();
    results[side].normalization = await warning.locator('.line--removed, .line--added').allTextContents();
    await warning.getByRole('button', { name: 'Edit Raw HTML' }).click();
    const source = fresh.page.locator('.wysiwyg .CodeMirror-lines');
    await source.click();
    await fresh.page.keyboard.press('Control+End');
    await fresh.page.keyboard.insertText('<p>Published</p>');
    assert.equal((await api('/items/' + collection + '/' + id)).body, restored);
    await fresh.page.keyboard.press('Control+s');
    await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(restored + '<p>Published</p>');
    await fresh.context.close();
  }
  results.rollback = 'Stock edited the Fountain code block visually. Both indented prose conversions reopened with a stock normalization warning and retained every byte in raw editing.';
}

export async function checkEmptyCode({ api, collection, selectInterface, openItem, report }) {
  const results = report.emptyCode = {};
  for (const side of ['stock','fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html', { toolbar: ['customPre','undo'] });
    const initial = '<p>Example</p><pre><code></code></pre><p>Notes</p>';
    const { id } = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const { editor, context, page } = await openItem(side, '/admin/content/' + collection + '/' + id);
    report.stage = side + ' type in a saved empty code block and use Backspace to return to prose';
    const code = editor.locator('pre');
    await code.click();
    await page.keyboard.insertText('x');
    await expect(code).toHaveText('x');
    await page.keyboard.press('Backspace');
    await expect(code).toHaveText('');
    await page.keyboard.press('Backspace');
    await expect(code).toHaveCount(0);
    await page.keyboard.insertText('Explanation');
    await expect(editor.locator('p')).toHaveText(['Example','Explanation','Notes']);
    await page.keyboard.press('Control+s');
    const saved = '<p>Example</p><p>Explanation</p><p>Notes</p>';
    await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(saved);
    results[side] = { id, saved };
    await context.close();
  }
}
