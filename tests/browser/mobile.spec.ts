import { bookPanelJourney } from './book-panel-journey';
import { embedFocusJourney } from './embed-focus-journey';
import { expect, test } from '@playwright/test';
import { markdownCodeLabelsJourney } from './markdown-code-labels-journey';
import { workflowTaskRemovalJourney } from './workflow-task-removal-journey';

test('navigates workflow parents and restores deleted task drafts and histories on mobile', async ({ page }, info) => {
  await workflowTaskRemovalJourney(page, info);
});

test('enters code through a touch label and preserves source through a reader handoff', async ({ page }, info) => {
  await markdownCodeLabelsJourney(page, info);
});
import { webComponentFormJourney } from './web-component-form-journey';
import { explicitFocusJourney } from './explicit-focus-journey';
import { emptyHeadingHTMLJourney } from './empty-heading-html-journey';
import { preformattedBreaksJourney } from './preformatted-breaks-journey';
test('preserves physical preformatted breaks through real mobile import editing and HTML download', async ({ page }, info) => {
  await preformattedBreaksJourney(page, info);
});
test('retains an empty heading through actual HTML download reopen and native mobile editing', async ({ page }, info) => {
  await emptyHeadingHTMLJourney(page, info);
});
for (const edge of ['start', 'end'] as const) test(`focuses the ${edge} empty text source on mobile before native typing`, async ({ page }, info) => {
  await explicitFocusJourney(page, info, edge);
});
import { webComponentValidationJourney } from './web-component-validation-journey';

test('validates required documents custom errors and labels on a mobile viewport', async ({ page }, info) => {
  await webComponentValidationJourney(page, info);
});

test('submits resets and disables a native form-associated Web Component on mobile', async ({ page }, info) => {
  await webComponentFormJourney(page, info);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('uses Angular campaign controls on a touch viewport and preserves history across view remount', async ({ page }, info) => {
  await page.goto('/demos/angular-media.html');
  const editor = page.getByRole('textbox', { name: 'Angular campaign editor' });
  const workspace = page.locator('[data-angular-campaign]');
  await expect(editor).toBeVisible();
  await editor.locator(':scope > p').last().tap();
  await page.keyboard.press('Control+End'); await page.keyboard.press('Enter');
  await page.keyboard.type('Mobile campaign note.');
  await expect(editor.locator(':scope > p').last()).toHaveText('Mobile campaign note.');
  await expect(workspace.locator('.demo-output pre')).toContainText('Mobile campaign note.');
  await workspace.getByRole('button', { name: 'Hide editor', exact: true }).tap();
  await expect(editor).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Show editor', exact: true }).tap();
  await expect(editor).toContainText('Mobile campaign note.');
  await workspace.getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(editor).not.toContainText('Mobile campaign note.');
  await workspace.getByRole('button', { name: 'Redo', exact: true }).tap();
  await expect(editor).toContainText('Mobile campaign note.');
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', await page.evaluate(() => document.documentElement.clientWidth));
  await editor.locator(':scope > p').last().scrollIntoViewIfNeeded();
  const path = info.outputPath('angular-touch-campaign.png');
  await page.screenshot({ path }); await info.attach('Angular touch editing', { path, contentType: 'image/png' });
  await page.getByRole('button', { name: 'Reset campaign (discards edits)', exact: true }).tap();
  await expect(page.getByLabel('Editor lifecycle', { exact: true })).toHaveText('Created: 2 · Destroyed: 1');
  await expect(editor).not.toContainText('Mobile campaign note.');
});

test('uses the real Svelte report on a touch viewport with retained edits and history', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demos/svelte-report.html');
  const workspace = page.locator('[data-svelte-report]');
  const editor = page.getByRole('textbox', { name: 'Svelte report editor' });
  const cell = editor.locator('table tr').nth(1).locator('td').nth(1);
  await cell.tap();
  await page.keyboard.press('End'); await page.keyboard.press('Shift+Home');
  await page.keyboard.type('99.99%');
  await expect(cell).toHaveText('99.99%');
  await workspace.getByRole('button', { name: 'Hide editor', exact: true }).tap();
  await expect(editor).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Show editor', exact: true }).tap();
  await expect(cell).toHaveText('99.99%');
  await workspace.getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(cell).not.toHaveText('99.99%');
  await workspace.getByRole('button', { name: 'Redo', exact: true }).tap();
  await expect(cell).toHaveText('99.99%');
  await expect(workspace.locator('.demo-output pre')).toContainText('99.99%');
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', await page.evaluate(() => document.documentElement.clientWidth));
  await editor.scrollIntoViewIfNeeded();
  const path = info.outputPath('svelte-touch-report.png');
  await page.screenshot({ path }); await info.attach('Svelte touch report', { path, contentType: 'image/png' });
  await page.getByRole('button', { name: 'Reset report (discards edits)', exact: true }).tap();
  await expect(cell).toHaveText('99.98%');
  await expect(page.getByLabel('Editor lifecycle', { exact: true })).toHaveText('Created: 2 · Destroyed: 1');
  expect(errors).toEqual([]);
});

test('uses the real Vue runbook on a touch viewport without losing task state', async ({ page }, info) => {
  await page.goto('/demos/vue-runbook.html');
  const workspace = page.locator('[data-vue-runbook]');
  const editor = page.getByRole('textbox', { name: 'Vue runbook editor' });
  const task = editor.getByRole('checkbox').nth(1);
  await expect(task).not.toBeChecked();
  await task.tap();
  await expect(task).toBeChecked();
  await workspace.getByRole('button', { name: 'Hide editor', exact: true }).tap();
  await expect(editor).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Show editor', exact: true }).tap();
  await expect(task).toBeChecked();
  await workspace.getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(task).not.toBeChecked();
  await workspace.getByRole('button', { name: 'Redo', exact: true }).tap();
  await expect(task).toBeChecked();
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', await page.evaluate(() => document.documentElement.clientWidth));
  await editor.scrollIntoViewIfNeeded();
  const path = info.outputPath('vue-touch-runbook.png');
  await page.screenshot({ path });
  await info.attach('Vue touch runbook', { path, contentType: 'image/png' });
});

test('handles virtual-keyboard replacement, composition, deletion, and history input', async ({ page }) => {
  await page.goto('/browser-tests.html');
  await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.selectText([0, 0], 0, 5));
  await page.waitForTimeout(0);
  const events = await page.getByRole('textbox', { name: 'Browser contract editor' }).evaluate((editor) => {
    const replacement = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertReplacementText', data: 'Mobile',
    });
    editor.dispatchEvent(replacement);

    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const compositionCommit = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertCompositionText', data: '大阪',
    });
    editor.dispatchEvent(compositionCommit);
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '大阪' }));

    const deletion = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'deleteContentBackward',
    });
    editor.dispatchEvent(deletion);
    const historyUndo = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'historyUndo',
    });
    editor.dispatchEvent(historyUndo);
    return {
      replacement: replacement.defaultPrevented,
      composition: compositionCommit.defaultPrevented,
      deletion: deletion.defaultPrevented,
      history: historyUndo.defaultPrevented,
    };
  });

  expect(events).toEqual({ replacement: true, composition: true, deletion: true, history: true });
  await expect.poll(() => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.editor.state.doc.child(0).textContent
  ))).toBe('Mobile大阪 Beta');
});

test('shows every empty line created and removed by repeated mobile Enter and Backspace', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const blocks = editor.locator(':scope > [data-fountain-path]');
  const before = await blocks.count();
  const initialPlaceholders = await editor.locator('[data-fountain-caret-placeholder]').count();
  const wrapper = editor.locator(':scope > [data-fountain-node="paragraph"]', { hasText: /\S/ }).last().locator('[data-fountain-text-path]').last();
  await wrapper.evaluate((element) => {
    const text = element.lastChild;
    if (!text || text.nodeType !== Node.TEXT_NODE) throw new Error('Expected final text node.');
    const selection = document.getSelection();
    selection?.setBaseAndExtent(text, text.textContent?.length ?? 0, text, text.textContent?.length ?? 0);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(blocks).toHaveCount(before + 3);
  const emptyLines = blocks.filter({ has: page.locator('[data-fountain-caret-placeholder]') });
  await expect(emptyLines).toHaveCount(initialPlaceholders + 3);
  expect(await emptyLines.evaluateAll((items) => items.every((item) => item.getBoundingClientRect().height >= 16))).toBe(true);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(blocks).toHaveCount(before);
});

test('inserts and updates native math from the phone controls', async ({ page }) => {
  await page.goto('/demos/go-docs-service.html');
  const math = page.locator('[data-fountain-math]');
  const before = await math.count();
  const input = page.getByLabel('Math source', { exact: true });
  await expect(input).toBeVisible();
  await page.getByRole('button', { name: '+ New Math' }).tap();
  await expect(math).toHaveCount(before + 1);
  await input.fill('x^4 + y^4');
  await page.getByRole('button', { name: 'Update selected' }).tap();
  await expect(math.filter({ hasText: 'x^4 + y^4' })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps Word export and re-import understandable on a phone viewport', async ({ page }) => {
  await page.goto('/demos/node-markdown.html');
  const source = page.getByLabel('Markdown input');
  await source.fill('# Mobile handoff\n\n- Open the file\n- Review the result');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as Word DOCX' }).tap();
  const stream = await (await downloadPromise).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  await page.getByRole('button', { name: 'Word DOCX', exact: true }).tap();
  await page.getByLabel('Import Word DOCX').setInputFiles({
    name: 'mobile-handoff.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.concat(chunks),
  });
  await expect(page.getByText('mobile-handoff.docx', { exact: true })).toBeVisible();
  const status = page.getByRole('status', { name: 'Document import status', exact: true });
  await expect(status).toHaveText(/Valid document · 2 top-level blocks · bounded DOCX import/);
  await expect(status).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.demo-output pre')).toContainText('bullet_list');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps editable page content continuous on a narrow screen', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=editable-pages');
  const region = page.getByLabel('Editable pages browser contract');
  const editor = page.getByRole('textbox', { name: 'Editable page canvas editor' });
  await expect(region.locator('.fountain-editable-pages__shells')).toBeHidden();
  await expect(editor).toContainText('First editable page');
  await expect(editor).toContainText('Second editable page');
  expect(await editor.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    parentWidth: element.parentElement?.getBoundingClientRect().width ?? 0,
    translations: [...element.children].map((child) => getComputedStyle(child).translate),
    paths: [...element.children].map((child) => child.getAttribute('data-fountain-path')),
  }))).toMatchObject({
    translations: ['none', 'none', 'none', 'none'],
    paths: ['0', '1', '2', '3'],
  });
  const sizes = await editor.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    parentWidth: element.parentElement?.getBoundingClientRect().width ?? 0,
  }));
  expect(sizes.width).toBeLessThanOrEqual(sizes.parentWidth);
});

test('preserves split-paragraph selection and composition through mobile page fallback', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto('/browser-tests.html?fixture=editable-split-pages');
  const region = page.getByLabel('Editable pages browser contract');
  const host = region.locator('.fountain-editable-pages');
  const editor = page.getByRole('textbox', { name: 'Split paragraph page editor' });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  // Page geometry can legitimately place an earlier boundary between whole
  // blocks. This journey specifically needs the injected split-text widget.
  const initialText = await page.evaluate(() => {
    const document = (globalThis as any).fountainBrowserTest.pages.editable.summary().document;
    return document.content[0]?.content?.map((node: any) => node.text ?? '').join('') ?? '';
  });
  let boundary: number | null = null;
  await expect.poll(async () => {
    boundary = await editor.evaluate((root) => {
      const element = root.querySelector<HTMLElement>('[data-fountain-text-path] [data-fountain-editable-page-break]');
      if (!element) return null;
      const wrapper = element.closest<HTMLElement>('[data-fountain-text-path]');
      if (!wrapper) return null;
      const range = document.createRange();
      range.selectNodeContents(wrapper);
      range.setEndBefore(element);
      const fragment = range.cloneContents();
      fragment.querySelectorAll('[data-fountain-widget]').forEach((widget) => widget.remove());
      const parent = element.parentNode;
      if (!parent) return null;
      const index = Array.prototype.indexOf.call(parent.childNodes, element) as number;
      const caret = document.createRange();
      caret.setStart(parent, index + 1);
      caret.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(caret);
      document.dispatchEvent(new Event('selectionchange'));
      return fragment.textContent?.length ?? 0;
    });
    return boundary;
  }).not.toBeNull();
  if (boundary === null) throw new Error('Expected a stable split-text page gap.');
  /* The query, boundary read, and caret placement above are deliberately one
     browser task. Reflow may replace page widgets between separate locator
     operations while leaving the canonical document and selection intact. */
  const selection = () => page.evaluate(() => (
    (globalThis as any).fountainBrowserTest.pages.editable.summary().selection
  ));
  await expect.poll(selection).toMatchObject({
    type: 'text', path: [0, 0], from: boundary, endPath: [0, 0], to: boundary,
  });
  const compositionPrevented = await editor.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const input = new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertCompositionText', data: '携',
    });
    element.dispatchEvent(input);
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '携' }));
    return input.defaultPrevented;
  });
  expect(compositionPrevented).toBe(true);
  await expect(editor).toHaveText(`${initialText.slice(0, boundary)}携${initialText.slice(boundary)}`);
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.pages.editable.undo())).toBe(true);
  await expect(editor).toHaveText(initialText);
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'paged');
  await expect.poll(() => editor.evaluate((root) => Boolean(
    root.querySelector('[data-fountain-text-path] [data-fountain-editable-page-break]'),
  ))).toBe(true);

  const selectAcrossCurrentGap = () => editor.evaluate((root) => {
    const pageGap = root.querySelector<HTMLElement>('[data-fountain-text-path] [data-fountain-editable-page-break]');
    if (!pageGap) return false;
    const wrapper = pageGap.closest<HTMLElement>('[data-fountain-text-path]');
    if (!wrapper) return false;
    const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.parentElement?.closest('[data-fountain-widget]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    });
    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      if (current.textContent) textNodes.push(current as Text);
      current = walker.nextNode();
    }
    const before = textNodes.filter((node) => (
      Boolean(node.compareDocumentPosition(pageGap) & Node.DOCUMENT_POSITION_FOLLOWING)
    )).at(-1);
    const after = textNodes.find((node) => (
      Boolean(pageGap.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    ));
    if (!before || !after) return false;
    const range = document.createRange();
    range.setStart(before, before.data.length - 1);
    range.setEnd(after, 1);
    const domSelection = document.getSelection();
    domSelection?.removeAllRanges();
    domSelection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    return true;
  });
  await expect.poll(selectAcrossCurrentGap).toBe(true);
  await expect.poll(selection).toMatchObject({ from: boundary - 1, to: boundary + 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(host).toHaveAttribute('data-fountain-editable-pages-mode', 'continuous');
  await expect(editor.locator('[data-fountain-editable-page-break]')).toHaveCount(0);
  await expect.poll(selection).toMatchObject({ from: boundary - 1, to: boundary + 1 });
  await expect(editor).toHaveText(initialText);
});

test('keeps the public editor usable without horizontal overflow at a phone viewport', async ({ page }) => {
  await page.goto('/');
  const primary = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(primary.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await expect(primary.getByRole('link', { name: 'Demos', exact: true })).toBeVisible();
  await expect(primary.getByRole('link', { name: 'Developers', exact: true })).toBeVisible();
  const heading = page.getByRole('heading', { name: 'Build a rich-text editor. Use any framework. Extend every layer.' });
  await expect(heading).toBeVisible();
  const heroLines = await heading.locator(':scope > *').evaluateAll((lines) => lines.map((line) => (
    line.getBoundingClientRect().top
  )));
  expect(heroLines).toHaveLength(3);
  expect(heroLines[1]).toBeGreaterThan(heroLines[0]);
  expect(heroLines[2]).toBeGreaterThan(heroLines[1]);
  await expect(page.getByRole('textbox', { name: 'Rich text editor' })).toBeVisible();
  await page.getByRole('button', { name: 'Insert image from URL' }).click();
  await expect(page.getByLabel('Image URL')).toBeVisible();
  await page.getByText('Responsive sources', { exact: true }).click();
  await expect(page.getByLabel('Image source set')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps the closing promise in four intentional mobile phrases', async ({ page }) => {
  await page.goto('/');
  const heading = page.getByRole('heading', {
    name: 'Build the editor your product needs. Nothing more. Nothing locked in.',
  });
  await heading.scrollIntoViewIfNeeded();
  const phrases = heading.locator('.closing__phrase');
  await expect(phrases).toHaveText([
    'Build the editor',
    'your product needs.',
    'Nothing more.',
    'Nothing locked in.',
  ]);
  const layout = await phrases.evaluateAll((items) => items.map((item) => {
    const range = document.createRange();
    range.selectNodeContents(item);
    const box = item.getBoundingClientRect();
    return {
      display: getComputedStyle(item).display,
      top: box.top,
      textLines: range.getClientRects().length,
      insideHeading: box.width <= (item.parentElement?.parentElement?.getBoundingClientRect().width ?? 0) + 1,
    };
  }));
  expect(layout.map((phrase) => phrase.display)).toEqual(['block', 'block', 'block', 'block']);
  expect(layout.map((phrase) => phrase.textLines)).toEqual([1, 1, 1, 1]);
  expect(layout.every((phrase) => phrase.insideHeading)).toBe(true);
  expect(layout[1].top).toBeGreaterThan(layout[0].top);
  expect(layout[2].top).toBeGreaterThan(layout[1].top);
  expect(layout[3].top).toBeGreaterThan(layout[2].top);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps tracked review complete and touch-operable on a phone viewport', async ({ page }) => {
  await page.goto('/');
  const workspace = page.locator('.tracked-demo__workspace');
  await workspace.scrollIntoViewIfNeeded();
  const panel = workspace.getByRole('region', { name: 'Review suggestions' });
  await expect(panel).toBeVisible();
  const replacement = panel.locator('.fountain-tracked-change-card').filter({ hasText: 'Replacement' });
  await expect(replacement.locator('.fountain-tracked-change-card__summary')).toContainText('product → team');
  await replacement.locator('.fountain-tracked-change-card__focus').tap();
  await expect(replacement).toHaveClass(/is-selected/);
  const reject = replacement.getByRole('button', { name: 'Reject', exact: true });
  const box = await reject.boundingBox();
  expect(box).not.toBeNull();
  await reject.tap();
  await expect(workspace.getByRole('textbox', { name: 'Tracked changes demo editor' })).toContainText('Every product deserves');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps complete version names and guarded restore touch-operable on a phone', async ({ page }, info) => {
  await page.goto('/');
  const workspace = page.locator('.versions-demo__workspace');
  await workspace.scrollIntoViewIfNeeded();
  const panel = workspace.getByRole('region', { name: 'Saved versions' });
  await expect(panel).toContainText('First complete draft — nothing hidden after an ellipsis');
  const first = panel.locator('.fountain-version-card').filter({ hasText: 'First complete draft — nothing hidden after an ellipsis' });
  const restore = first.getByRole('button', { name: 'Restore', exact: true });
  const box = await restore.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await restore.tap();
  const dialog = page.getByRole('alertdialog', { name: 'Restore saved version' });
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  const confirmRestore = dialog.getByRole('button', { name: 'Confirm restore' });
  for (const button of [cancel, confirmRestore]) {
    await expect(button).toBeVisible();
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  if (info.project.name === 'mobile-safari') await page.screenshot({ path: info.outputPath('mobile-restore-confirmation.png') });
  await cancel.tap();
  await expect(dialog).toHaveCount(0);
  await expect(workspace.getByRole('textbox', { name: 'Version history demo editor' })).toContainText('The current working draft');
  await restore.tap();
  await confirmRestore.tap();
  await expect(workspace.getByRole('textbox', { name: 'Version history demo editor' })).toContainText('The first complete draft explains the launch in plain language.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps native collapsible details readable and touch-operable on a phone', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const disclosure = editor.locator('details').first();
  const summary = disclosure.locator('summary');
  await expect(summary).toHaveText('Open this collapsible section');
  const target = await summary.boundingBox();
  expect(target).not.toBeNull();
  expect(target?.height ?? 0).toBeGreaterThanOrEqual(44);
  await summary.tap();
  await expect(disclosure).toHaveAttribute('open', '');
  await expect(disclosure).toContainText('editable document content');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps ruby annotation editing touch-operable and inside the phone viewport', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const annotation = editor.locator('ruby rt').first();
  const target = await annotation.boundingBox();
  expect(target).not.toBeNull();
  expect(target?.width ?? 0).toBeGreaterThanOrEqual(24);
  await annotation.tap();

  const dialog = page.getByRole('dialog', { name: 'Edit ruby annotation' });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole('textbox', { name: 'Ruby annotation' });
  await input.fill('Tokyo');
  const save = dialog.getByRole('button', { name: 'Save' });
  const saveTarget = await save.boundingBox();
  expect(saveTarget?.height ?? 0).toBeGreaterThanOrEqual(44);
  await save.tap();
  await expect(editor.locator('ruby rt').first()).toHaveText('Tokyo');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps the suggestion picker visible and touch-selectable on a phone viewport', async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstParagraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await firstParagraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(':');

  const menu = page.locator('.fountain-suggestion-menu[aria-label="Choose an emoji"]');
  await expect(menu).toBeVisible();
  const emojiOptions = menu.getByRole('option');
  await expect(emojiOptions).toHaveCount(24);
  const menuBox = await menu.boundingBox();
  const viewport = page.viewportSize();
  expect(menuBox).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect((menuBox?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((menuBox?.x ?? 0) + (menuBox?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect((menuBox?.y ?? -1)).toBeGreaterThanOrEqual(0);
  expect((menuBox?.y ?? 0) + (menuBox?.height ?? 0)).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  await page.keyboard.press('ArrowUp');
  await expect(emojiOptions.last()).toHaveAttribute('aria-selected', 'true');
  await expect(emojiOptions.last()).toBeInViewport({ ratio: 0.98 });
  await menu.screenshot({ path: info.outputPath('emoji-last-option-visible.png') });

  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(':rock');
  await expect(menu.getByRole('option')).toHaveCount(1);
  await menu.getByRole('option').tap();
  await expect(menu).toHaveCount(0);
  await expect(editor.locator('[data-fountain-emoji="true"]').last()).toContainText('🚀');

  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  const slashMenu = page.locator('.fountain-slash-command-menu');
  await expect(slashMenu).toBeVisible();
  await expect(slashMenu.getByRole('option')).toHaveCount(12);
  await expect(slashMenu.getByRole('group')).toHaveCount(5);
  const slashBox = await slashMenu.boundingBox();
  expect(slashBox).not.toBeNull();
  expect((slashBox?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((slashBox?.x ?? 0) + (slashBox?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect((slashBox?.y ?? -1)).toBeGreaterThanOrEqual(0);
  expect((slashBox?.y ?? 0) + (slashBox?.height ?? 0)).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  await page.keyboard.type('callout');
  await slashMenu.getByRole('option').tap();
  await expect(editor.locator('.demo-callout').last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps contextual menus reachable and touch-selectable on a phone viewport', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstText = editor.locator('[data-fountain-text-path]').first();
  await firstText.click();
  await firstText.evaluate((wrapper) => {
    const text = wrapper.firstChild;
    if (!text) throw new Error('Expected editor text.');
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, Math.min(8, text.textContent?.length ?? 0));
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  const bubble = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(bubble).toBeVisible();
  const viewport = page.viewportSize();
  const bubbleBox = await bubble.boundingBox();
  expect(bubbleBox).not.toBeNull();
  expect((bubbleBox?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((bubbleBox?.x ?? 0) + (bubbleBox?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  await bubble.getByRole('button', { name: 'Underline selection' }).click();
  await expect(editor.locator('u').first()).toBeAttached();

  const paragraph = editor.locator('[data-fountain-node="paragraph"]').first();
  await paragraph.click();
  await paragraph.locator('[data-fountain-text-path]').last().evaluate((wrapper) => {
    const range = document.createRange();
    range.selectNodeContents(wrapper);
    range.collapse(false);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Enter');
  const floating = page.getByRole('toolbar', { name: 'Empty block actions' });
  await expect(floating).toBeVisible();
  const floatingBox = await floating.boundingBox();
  expect(floatingBox).not.toBeNull();
  expect((floatingBox?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((floatingBox?.x ?? 0) + (floatingBox?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  await floating.getByRole('button', { name: 'Use heading 1' }).click();
  await expect(editor.locator('h1').last()).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps a composed icon toolbar reachable and touch-operable on a phone viewport', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Use compact toolbar' }).tap();
  const toolbar = page.getByRole('toolbar', { name: 'Compact writing toolbar' });
  await expect(toolbar).toBeVisible();
  const viewport = page.viewportSize();
  const box = await toolbar.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  const overflow = await toolbar.evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }));
  expect(overflow.scroll).toBeGreaterThan(overflow.client);

  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const firstText = editor.locator('[data-fountain-text-path]').first();
  await firstText.tap();
  const strong = toolbar.getByRole('button', { name: 'Strong emphasis' });
  await strong.tap();
  await expect(strong).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps the complete text-style panel usable without mobile page overflow', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  await editor.locator('[data-fountain-text-path]').first().tap();
  const styles = page.getByRole('button', { name: 'Text styles' });
  await styles.scrollIntoViewIfNeeded();
  await styles.tap();
  const panel = page.locator('.fountain-toolbar__popover.is-text-style');
  await expect(panel).toBeVisible();
  await expect(page.getByLabel('Font family')).toBeVisible();
  await expect(page.getByLabel('Font size')).toBeVisible();
  await expect(page.getByLabel('Line height')).toBeVisible();
  await page.getByLabel('Line height').fill('1.7');
  await page.getByRole('button', { name: 'Apply line height' }).tap();
  const viewport = page.viewportSize();
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? -1)).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('exposes touch-sized block movement controls without page overflow', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  await editor.locator('[data-fountain-path="0"]').tap();
  const controls = page.getByRole('toolbar', { name: 'Heading block controls' });
  await expect(controls).toBeVisible();
  const moveAfter = controls.getByRole('button', { name: 'Move Heading block after' });
  const box = await moveAfter.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await moveAfter.tap();
  await expect(editor.locator(':scope > [data-fountain-path="0"]')).toContainText('Select text, type across paragraphs');
  await expect(controls).toHaveAttribute('data-fountain-block-path', '1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('keeps a 100,000-block virtual document bounded on mobile engines', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/browser-tests.html');
  const metrics = await page.evaluate(() => (globalThis as typeof globalThis & {
    fountainBrowserTest: { virtualizationBudget(blockCount: number): Promise<{
      initialMounted: number;
      scrolledMounted: number;
      selectedMounted: boolean;
      composedText: string;
      copyMiddleDuring: boolean;
      copyRichMiddleDuring: boolean;
      copyHandled: boolean;
      copySelectionComplete: boolean;
      copyRichSelectionComplete: boolean;
      copyMiddleAfter: boolean;
      finalMounted: number;
      remainingDOM: number;
      printMounted: number;
      printRestored: boolean;
    }> };
  }).fountainBrowserTest.virtualizationBudget(100_000));

  expect(metrics.initialMounted).toBeLessThan(100);
  expect(metrics.scrolledMounted).toBeLessThan(100);
  expect(metrics.finalMounted).toBeLessThan(100);
  expect(metrics.selectedMounted).toBe(true);
  expect(metrics.composedText).toBe('東京Virtual browser block 75000');
  expect(metrics.copyMiddleDuring).toBe(false);
  expect(metrics.copyRichMiddleDuring).toBe(false);
  expect(metrics.copyHandled).toBe(true);
  expect(metrics.copySelectionComplete).toBe(true);
  expect(metrics.copyRichSelectionComplete).toBe(true);
  expect(metrics.copyMiddleAfter).toBe(false);
  expect(metrics.remainingDOM).toBe(0);
  expect(metrics.printMounted).toBe(300);
  expect(metrics.printRestored).toBe(true);
});


test('protects touch authoring from embedded provider focus requests while allowing explicit interaction', async ({ page }, info) => {
  await embedFocusJourney(page, info);
});

test('touch table grips distinguish taps, slight finger movement and deliberate column drags', async ({ page, browserName }) => {
  await page.goto('/browser-tests.html');
  await page.evaluate(() => {
    const { editor } = (globalThis as any).fountainBrowserTest;
    const { schema } = editor.state;
    const row = schema.node('table_row', {}, ['Term', 'Meaning'].map(text =>
      schema.node('table_cell', { colwidth: [120] }, [schema.node('paragraph', {}, [schema.text(text)])])));
    const table = schema.node('table', { layout: 'fixed', preferredWidth: { unit: 'percent', value: 90 } }, [row]);
    editor.dispatch(editor.state.createTransaction().replace(0, editor.state.doc.childCount, [table]));
  });
  const table = page.locator('table[data-fountain-path="0"]');
  const first = table.locator('td').first();
  const divider = first.locator('.fountain-table-cell__resize-handle');
  const snapshot = () => page.evaluate(() => (globalThis as any).fountainBrowserTest.editor.state.doc.toJSON());
  const original = await snapshot();
  await first.locator('p').tap();
  await expect(first).not.toHaveAttribute('data-fountain-resizing', 'true');
  await divider.tap();
  await expect(first).not.toHaveAttribute('data-fountain-resizing', 'true');
  expect(await snapshot()).toEqual(original);
  const before = (await first.boundingBox())!.width;
  const width = (await table.boundingBox())!.width;
  const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined;
  const drag = async (delta: number) => {
    const box = (await divider.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (session) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + delta, y }] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      // WebKit automation supports taps, but has no native touch-drag command.
      const point = { pointerType: 'touch', pointerId: 12, clientX: x, clientY: y, button: 0 };
      await divider.dispatchEvent('pointerdown', point);
      await divider.dispatchEvent('pointermove', { ...point, clientX: x + delta });
      await divider.dispatchEvent('pointerup', { ...point, clientX: x + delta });
    }
    await expect(first).not.toHaveAttribute('data-fountain-resizing', 'true');
  };
  await drag(-2);
  expect(await snapshot()).toEqual(original);
  await drag(-24);
  expect((await first.boundingBox())!.width).toBeCloseTo(before - 24, 0);
  expect((await table.boundingBox())!.width).toBeCloseTo(width, 0);
  await divider.press('ControlOrMeta+z');
  expect(await snapshot()).toEqual(original);
});

test('touch resize grips extend into the selected image without covering its caption', async ({ page }, info) => {
  await page.goto('/browser-tests.html');
  expect(await page.evaluate(() => (globalThis as any).fountainBrowserTest.commands.commands.insertImage({
    src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
    alt: 'Ramen diagram', width: '180px', height: '120px', align: 'center',
  }))).toBe(true);
  const figure = page.locator('.fountain-image');
  const image = figure.locator('img');
  await image.tap();
  await expect(figure).toHaveAttribute('data-fountain-image-selected', 'true');
  await page.evaluate(() => document.addEventListener('pointerdown', event => {
    document.body.dataset.hit = (event.target as Element).getAttribute('aria-label') ?? '';
  }, true));
  await page.screenshot({ path: info.outputPath('touch-image.png') });
  for (const [name, x, y] of [
    ['Resize image from left', 18, 60],
    ['Resize image from right', 162, 60],
    ['Resize image height', 90, 102],
  ] as const) {
    const box = (await image.boundingBox())!;
    await page.touchscreen.tap(box.x + x, box.y + y);
    await expect(page.locator('body')).toHaveAttribute('data-hit', name);
    await expect(figure).not.toHaveAttribute('data-fountain-image-resizing', 'true');
  }
  const caption = figure.getByRole('textbox', { name: 'Image caption' });
  await caption.tap();
  await expect(caption).toBeFocused();
  await page.keyboard.insertText('Stock and tare');
  await expect(caption).toHaveValue('Stock and tare');
  await caption.press('Control+Enter');
  await expect(figure.locator('[data-fountain-image-caption-content]')).toHaveText('Stock and tare');
  await expect(image).toHaveCSS('width', '180px');
  await expect(image).toHaveCSS('height', '120px');
});

test('toggle manuscript panels by touch without losing edits', async ({ page }, info) => {
  await bookPanelJourney(page, info, true);
});
