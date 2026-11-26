import { join } from 'node:path';
import { expect } from '@playwright/test';

const item = (title, children = '') => '<li><p>' + title + '</p>' + children + '</li>';
const list = (...items) => '<ul>' + items.join('') + '</ul>';
const research = item('<strong>Research</strong>');
const publish = item('Publish');
const archive = item('Archive');
const outline = (...items) => '<p>Release</p>' + list(...items) + '<p>Owner: Ava.</p>';
const initial = outline(item('Plan', list(research)), item('Review'), publish, archive);
const final = outline(item('Plan', list(research)), item('Re!view', list(publish)), archive);

export async function checkListDepth({ api, collection, selectInterface, openItem, out, report }) {
  report.listDepth = {};
  for (const side of ['stock', 'fountain']) {
    await selectInterface(side === 'stock' ? 'input-rich-text-html' : 'fountain-rich-text-html',
      { toolbar: ['indent', 'outdent', 'undo', 'redo'] });
    const record = await api('/items/' + collection, { method: 'POST', body: JSON.stringify({ body: initial }) });
    const resource = '/items/' + collection + '/' + record.id;
    const route = '/admin/content/' + collection + '/' + record.id;
    const { page, editor, context } = await openItem(side, route);
    const button = (label, icon) => side === 'stock'
      ? page.locator('.wysiwyg .toolbar button:has([data-icon="' + icon + '"])')
      : page.getByRole('button', { name: label, exact: true });
    const indent = button('Indent list items', 'format_indent_increase');
    const outdent = button('Outdent list items', 'format_indent_decrease');
    const nested = editor.locator('ul ul > li > p');

    report.stage = side + ' list depth control availability';
    await editor.getByText('Release', { exact: true }).click();
    await expect(indent).toBeDisabled();
    await expect(outdent).toBeDisabled();
    await editor.getByText('Plan', { exact: true }).click();
    await expect(indent).toBeDisabled();
    await expect(outdent).toBeEnabled();

    report.stage = side + ' indent a backward selection into an existing list';
    await editor.getByText('Publish', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Shift+Home');
    const selection = () => page.evaluate(() => {
      const s = window.getSelection();
      return { text: s.toString().trim().replace(/\s+/gu, ' '), direction: s.direction };
    });
    const expectedSelection = { text: 'Review Publish', direction: 'backward' };
    await expect.poll(selection).toEqual(expectedSelection);
    await indent.click();
    await expect(nested).toHaveText(['Research', 'Review', 'Publish']);
    await expect.poll(selection).toEqual(expectedSelection);
    const selectionAfterIndent = await selection();
    await button('Undo', 'undo').click();
    await expect(nested).toHaveText(['Research']);
    await button('Redo', 'redo').click();
    await expect(nested).toHaveText(['Research', 'Review', 'Publish']);

    report.stage = side + ' lift a middle item and continue typing at the caret';
    await editor.getByText('Review', { exact: true }).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await outdent.click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('!');
    await expect(editor.locator('li').filter({ has: page.getByText('Re!view', { exact: true }) }).locator('ul > li > p')).toHaveText('Publish');
    await expect.poll(async () => (await api(resource)).body).toBe(initial);
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await api(resource)).body).toBe(final);
    await context.close();

    const fresh = await openItem(side, route);
    await expect(fresh.editor.locator('ul ul > li > p')).toHaveText(['Research', 'Publish']);
    await expect(fresh.editor.locator('li strong')).toHaveText('Research');
    const markers = await fresh.editor.locator('li').evaluateAll(items =>
      items.map(li => getComputedStyle(li).listStyleType));
    expect(markers).toEqual(['disc', 'circle', 'disc', 'circle', 'disc']);
    await fresh.editor.screenshot({ path: join(out, side + '-list-depth.png') });
    await fresh.context.close();
    report.listDepth[side] = { item: record.id, saved: final, selectionAfterIndent, markers };
  }
  const id = report.listDepth.fountain.item;
  await selectInterface('input-rich-text-html');
  const rollback = await openItem('stock', '/admin/content/' + collection + '/' + id);
  report.stage = 'edit the Fountain outline after rollback';
  await rollback.editor.getByText('Publish', { exact: true }).click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' today');
  await rollback.page.keyboard.press('Control+s');
  const continued = final.replace('Publish', 'Publish today');
  await expect.poll(async () => (await api('/items/' + collection + '/' + id)).body).toBe(continued);
  await rollback.context.close();
  report.listDepth.rollback = { item: id, saved: continued };
}
