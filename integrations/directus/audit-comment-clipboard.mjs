import { join } from 'node:path';
import { expect } from '@playwright/test';

// A separate HTML authoring surface supplies both clipboard representations on
// a real Copy gesture, including comments browsers omit from native selections.
async function copyExternal(page, html, plain) {
  const external = await page.context().newPage();
  await external.setContent('<textarea aria-label="Copy fragment">HTML fragment</textarea>');
  await external.evaluate(({ html, plain }) => {
    document.addEventListener('copy', event => {
      event.clipboardData.setData('text/html', html);
      event.clipboardData.setData('text/plain', plain);
      event.preventDefault();
    }, { once: true });
  }, { html, plain });
  await external.getByRole('textbox').focus();
  await external.keyboard.press('Control+a');
  await external.keyboard.press('Control+c');
  await external.close();
  await page.bringToFront();
}

export async function checkCommentClipboard({ api, collection, selectInterface, openItem, out, report }) {
  const items = '/items/' + collection;
  const create = body => api(items, { method: 'POST', body: JSON.stringify({ body }) });
  const route = id => '/admin/content/' + collection + '/' + id;
  const read = async id => (await api(items + '/' + id)).body;
  const original = '<p>Day<!-- print index -->one</p><p>Replace</p>';
  const sameEditor = original.replace('Replace', 'Day<!-- print index -->one');
  const results = report.commentClipboard = {};
  const options = { keepHtmlComments: true, toolbar: ['copy', 'paste', 'undo', 'redo', 'code'] };

  for (const side of ['stock', 'fountain']) {
    const stock = side === 'stock';
    await selectInterface(stock ? 'input-rich-text-html' : 'fountain-rich-text-html', options);
    const draft = await create(original);
    const second = await create('<p>Replace</p><p>Keep me</p>');
    const result = results[side] = { originalItem: draft.id, receivingItem: second.id };
    const { page, context, editor } = await openItem(side, route(draft.id));
    await context.grantPermissions(['clipboard-read','clipboard-write'], { origin: new URL(page.url()).origin });
    const selectLine = async p => {
      await p.click();
      const points = await p.evaluate(el => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const nodes = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (text.length && !text.parentElement.closest('[contenteditable="false"]')) nodes.push(text);
        }
        const point = (node, offset) => {
          const range = document.createRange();
          range.setStart(node, offset);
          range.collapse(true);
          const box = range.getBoundingClientRect();
          return { x: box.x, y: box.y + box.height / 2 };
        };
        return { start: point(nodes[0], 0), end: point(nodes.at(-1), nodes.at(-1).length), text: el.innerText };
      });
      await page.mouse.move(points.start.x + .2, points.start.y);
      await page.mouse.down();
      await page.mouse.move(points.end.x - .2, points.end.y, { steps: 10 });
      await page.mouse.up();
      await expect.poll(() => page.evaluate(() => getSelection().toString())).toBe(points.text);
    };
    const save = () => page.getByRole('button', {name:'Save', exact:true}).click();
    const first = editor.locator('p').first();
    const last = editor.locator('p').last();
    report.stage = side + ' copy a paragraph with a hidden comment into the same editor';
    await selectLine(first);
    await page.keyboard.press('Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Dayone');
    await selectLine(last);
    await page.keyboard.press('Control+v');
    await expect(last).toHaveText('Dayone', { useInnerText: true });
    await save();
    await expect.poll(() => read(draft.id)).not.toBe(original);
    result.sameEditor = await read(draft.id);
    expect(result.sameEditor).toBe(sameEditor);

    // A fresh field has its own clipboard provenance, even in the same project.
    await page.goto(new URL(route(draft.id), page.url()).href);
    await selectLine(first);
    await page.keyboard.press('Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Dayone');
    await page.goto(new URL(route(second.id), page.url()).href);
    await expect(first).toHaveText('Replace');
    await selectLine(first);
    await page.keyboard.press('Control+v');
    await expect(first).toHaveText('Dayone', { useInnerText: true });
    await save();
    await expect.poll(() => read(second.id)).toBe('<p>Dayone</p><p>Keep me</p>');
    result.otherEditor = await read(second.id);

    await page.goto(new URL(route(second.id), page.url()).href);
    await expect(last).toHaveText('Keep me');
    const mixed = '<p><strong>Ready</strong><!-- private note --></p>';
    report.stage = side + ' paste external rich content beside unrelated text';
    await copyExternal(page, mixed, 'Ready');
    await selectLine(first);
    await page.keyboard.press('Control+v');
    await expect(first.locator('strong')).toHaveText('Ready');
    const rich = '<p><strong>Ready</strong></p><p>Keep me</p>';
    await save();
    await expect.poll(() => read(second.id)).toBe(rich);
    result.external = await read(second.id);

    await page.goto(new URL(route(second.id), page.url()).href);
    report.stage = side + ' paste an external comment-only fragment over selected text';
    await copyExternal(page, '<p><!-- private note --></p>', '');
    await selectLine(last);
    await expect.poll(() => page.evaluate(() => getSelection().toString())).toBe('Keep me');
    await page.evaluate(() => {
      document.addEventListener('paste', event => {
        document.documentElement.dataset.receivedClipboard = event.clipboardData.getData('text/html');
      }, { once: true, capture: true });
    });
    await page.keyboard.press('Control+v');
    await expect(page.locator('html')).toHaveAttribute('data-received-clipboard', /<!-- private note -->/);
    result.afterCommentOnly = await last.innerText();
    result.selection = await page.evaluate(() => getSelection().toString());
    if (!stock) {
      expect(result.afterCommentOnly).toBe('Keep me');
      expect(result.selection).toBe('Keep me');
      await expect(page.getByRole('button', {name:'Save', exact:true})).toBeDisabled();
    }
    await editor.screenshot({ path: join(out, side + '-comment-paste.png') });
    await context.close();
  }
  await selectInterface('input-rich-text-html', options);
  const id = results.fountain.originalItem;
  const rollback = await openItem('stock', route(id));
  const last = rollback.editor.locator('p').last();
  await expect(last).toHaveText('Dayone', { useInnerText: true });
  await last.click();
  await rollback.page.keyboard.press('End');
  await rollback.page.keyboard.insertText(' reviewed');
  await rollback.page.keyboard.press('Control+s');
  const expected = sameEditor.replace(/one<\/p>$/, 'one reviewed</p>');
  await expect.poll(() => read(id)).toBe(expected);
  results.rollback = { item: id, saved: await read(id) };
  await rollback.context.close();
}
