import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { readDocumentDOMText } from './document-dom-text';

test.use({ video: 'on', trace: 'on' });
test('changes interaction mode without replacing the editor or consuming document undo', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/browser-tests.html?fixture=editability');
  const surface = page.getByRole('textbox', { name: 'Browser contract editor', exact: true });
  const paragraph = surface.locator(':scope > p').first();
  const model = page.getByLabel('Document JSON', { exact: true });
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta');
  await surface.evaluate(element => { element.setAttribute('data-mode-test-instance', 'original-view'); });
  await paragraph.click(); await page.keyboard.press('End'); await page.keyboard.type('!');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta!');
  const counter = surface.getByRole('button', { name: 'Count 0', exact: true });
  await counter.evaluate(element => { element.setAttribute('data-local-state', 'pending-preview'); });
  const edited = await model.textContent();
  await page.getByRole('button', { name: 'Switch to read-only', exact: true }).click();
  await expect(surface).toHaveAttribute('contenteditable', 'false');
  await expect(surface).toHaveAttribute('aria-readonly', 'true');
  await expect(surface).toHaveAttribute('data-mode-test-instance', 'original-view');
  await expect(surface.getByRole('checkbox')).toBeDisabled();
  await expect(counter).toBeDisabled();
  await expect(counter).toHaveAttribute('data-local-state', 'pending-preview');
  await expect(page.locator('#editor').getByRole('button', { name: 'Drag Paragraph block', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Test undo', exact: true })).toBeDisabled();
  await paragraph.click();
  await page.keyboard.type('blocked'); await page.keyboard.press('Enter'); await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await model.textContent()).toBe(edited);
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta!');
  // Preserve the caret style so screenshot capture does not mutate NodeViews.
  await page.locator('#editor').screenshot({ path: info.outputPath('read-only-mode.png'), caret: 'initial' });
  await page.getByRole('button', { name: 'Switch to editing', exact: true }).click();
  await expect(surface).toHaveAttribute('contenteditable', 'true');
  await expect(surface).not.toHaveAttribute('aria-readonly', 'true');
  await expect(surface).toHaveAttribute('data-mode-test-instance', 'original-view');
  await expect(counter).toHaveAttribute('data-local-state', 'pending-preview');
  await paragraph.click(); await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => readDocumentDOMText(paragraph)).toBe('Alpha Beta!');
  expect(await model.textContent()).toBe(edited);
  await surface.getByRole('checkbox').check();
  await expect(surface.getByRole('checkbox')).toBeChecked();
  await counter.click();
  await expect(surface.getByRole('button', { name: 'Count 1', exact: true })).toBeVisible();
  await page.locator('#editor').screenshot({ path: info.outputPath('editing-restored.png'), caret: 'initial' });
  await writeFile(info.outputPath('editability.json'), JSON.stringify({ engine: info.project.name,
    scope: 'Native keyboard use of source-served browser fixture; task/custom controls and history verified. Not real GitLab, backend authorization, physical IME or AT certification.',
    blockedEditing: true, historyRetained: true, viewRetained: true, errors }, null, 2));
  expect(errors).toEqual([]);
});

test('keeps image recovery available across resizing and switching editor mode', async ({ page }) => {
  let requests = 0;
  await page.route('**/mode-figure.png', route => ++requests === 1 ? route.abort() :
    route.fulfill({ contentType: 'image/png', path: 'tests/fixtures/cross-container-figure.png' }));
  await page.goto('/browser-tests.html?fixture=image-mode');
  const figure = page.locator('.fountain-image');
  const image = figure.locator('img');
  const retry = figure.getByRole('button', { name: 'Retry' });
  const status = figure.getByRole('status');
  const right = figure.getByRole('slider', { name: 'Resize image from right' });
  await expect(retry).toBeVisible();
  await image.evaluate(element => element.dataset.original = 'yes');
  await right.press('ArrowRight');
  await expect(right).toHaveAttribute('aria-valuetext', '250px');
  await expect(retry).toBeVisible();
  await page.getByRole('button', { name: 'Switch to read-only' }).click();
  await expect(status).toContainText('Image could not be loaded');
  await expect(retry).toBeHidden();
  await expect(right).toBeHidden();
  await expect(figure.locator('figcaption')).toContainText('First draft');
  await page.getByRole('button', { name: 'Switch to editing' }).click();
  await expect(image).toHaveAttribute('data-original', 'yes');
  await expect(figure.getByLabel('Image caption')).toHaveValue('First draft');
  await expect(retry).toBeVisible();
  expect(requests).toBe(1);
  await retry.click();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(status).toBeHidden();
  expect(requests).toBe(2);
});

test('keeps the native media playhead and error status when changing editor mode', async ({ page, browserName }, info) => {
  const clip = await readFile(new URL('../fixtures/directus-motion.webm', import.meta.url));
  await page.route('**/mode-clip.webm', route => {
    const range = /^bytes=(\d+)-(\d*)$/u.exec(route.request().headers().range ?? '');
    if (!range) return route.fulfill({ contentType: 'video/webm', body: clip });
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : clip.length - 1, clip.length - 1);
    if (start > end) return route.fulfill({ status: 416, headers: { 'content-range': `bytes */${clip.length}` } });
    return route.fulfill({ status: 206, contentType: 'video/webm', body: clip.subarray(start, end + 1), headers: {
      'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${clip.length}`,
    } });
  });
  await page.route('**/unavailable-audio.mp3', route => route.abort());
  await page.goto('/browser-tests.html?fixture=media-mode');
  const surface = page.getByRole('textbox', { name: 'Browser contract editor' });
  const videoFigure = surface.locator('.fountain-media--video');
  const audioFigure = surface.locator('.fountain-media--audio');
  const video = videoFigure.locator('video');
  const audio = audioFigure.locator('audio');
  const retry = audioFigure.getByRole('button', { name: 'Retry', exact: true });
  const audioStatus = audioFigure.getByRole('status');
  const model = page.getByLabel('Document JSON', { exact: true });
  const saved = await model.textContent();
  await expect.poll(() => video.evaluate((player: HTMLVideoElement) => player.readyState >= 1 || player.error !== null)).toBe(true);
  const decodeError = await video.evaluate((player: HTMLVideoElement) => player.error?.code ?? null);
  const unavailableDecoder = browserName === 'webkit' && process.platform === 'win32' && decodeError === 4;
  if (unavailableDecoder) {
    info.annotations.push({ type: 'media backend', description: 'Windows WebKit could not decode the clip in a native player. Element identity and error state are still verified.' });
    await expect(videoFigure.getByRole('status')).toBeVisible();
  } else {
    expect(decodeError).toBeNull();
    await expect(video).toHaveJSProperty('duration', 2);
    await video.evaluate((player: HTMLVideoElement) => { player.currentTime = 0.75; });
    await expect.poll(() => video.evaluate((player: HTMLVideoElement) => player.seeking)).toBe(false);
    await expect(video).toHaveJSProperty('currentTime', 0.75);
  }
  const videoElement = await video.elementHandle();
  const audioElement = await audio.elementHandle();
  await expect(audioStatus).toBeVisible();
  await expect(retry).toBeVisible();

  await page.getByRole('button', { name: 'Switch to read-only' }).click();
  await expect(surface).toHaveAttribute('aria-readonly', 'true');
  expect(await video.evaluate((player, original) => player === original, videoElement)).toBe(true);
  expect(await audio.evaluate((player, original) => player === original, audioElement)).toBe(true);
  if (!unavailableDecoder) await expect(video).toHaveJSProperty('currentTime', 0.75);
  else await expect(videoFigure.getByRole('status')).toBeVisible();
  await expect(audioStatus).toBeVisible();
  await expect(retry).toHaveCount(0);
  await surface.screenshot({ path: info.outputPath('media-reader-mode.png'), caret: 'initial' });

  await page.getByRole('button', { name: 'Switch to editing' }).click();
  expect(await video.evaluate((player, original) => player === original, videoElement)).toBe(true);
  if (!unavailableDecoder) await expect(video).toHaveJSProperty('currentTime', 0.75);
  else await expect(videoFigure.getByRole('status')).toBeVisible();
  await expect(retry).toBeVisible();
  expect(await model.textContent()).toBe(saved);
  await writeFile(info.outputPath('media-mode.json'), JSON.stringify({ browserName, decodeError,
    nativeElementsRetained: true, playheadSeconds: unavailableDecoder ? null : 0.75, audioErrorRetained: true,
  }, null, 2));
});

test('restores a refused native disclosure toggle and keeps reader expansion local', async ({ page }, info) => {
  await page.goto('/browser-tests.html?fixture=details-mode');
  const surface = page.getByRole('textbox', { name: 'Browser contract editor' });
  const disclosure = surface.locator('details');
  const summary = disclosure.locator('summary');
  const body = disclosure.getByText('Confirm the rollout checklist.');
  const decision = page.getByLabel('Disclosure decision');
  const undo = page.getByRole('button', { name: 'Test undo' });
  const persistedOpen = async () => JSON.parse((await page.getByLabel('Document JSON').textContent())!).content
    .find((node: { type: string }) => node.type === 'details').attrs.open;

  await expect(summary).toHaveText('Review criteria');
  const mounted = await disclosure.elementHandle();
  await summary.click();
  await expect(decision).toHaveText('Change rejected');
  await expect(body).toBeHidden();
  await expect.poll(persistedOpen).toBe(false);
  await expect(undo).toBeDisabled();

  const permissions = page.getByRole('checkbox', { name: 'Allow disclosure changes' });
  await permissions.check();
  await summary.click();
  await expect(decision).toHaveText('Change accepted');
  await expect(body).toBeVisible();
  await expect.poll(persistedOpen).toBe(true);
  await permissions.uncheck();
  await summary.click();
  await expect(decision).toHaveText('Change rejected');
  await expect(body).toBeVisible();
  await expect.poll(persistedOpen).toBe(true);
  await permissions.check();
  await undo.click();
  await expect(body).toBeHidden();
  await expect.poll(persistedOpen).toBe(false);

  await page.getByRole('button', { name: 'Switch to read-only' }).click();
  await summary.click();
  await expect(body).toBeVisible();
  await expect.poll(persistedOpen).toBe(false);
  await surface.screenshot({ path: info.outputPath('disclosure-reader-expansion.png'), caret: 'initial' });
  await page.getByRole('button', { name: 'Switch to editing' }).click();
  await expect(body).toBeHidden();
  expect(await disclosure.evaluate((element, original) => element === original, mounted)).toBe(true);
  await expect.poll(persistedOpen).toBe(false);
  await expect(undo).toBeDisabled();
});

test('a host rejection keeps widget edits pending and preserves the native input focus', async ({ page }, info) => {
  await page.goto('/browser-tests.html?fixture=widget-host-review');
  const input = page.getByRole('textbox', { name: 'Assignee', exact: true });
  const editor = page.getByRole('textbox', { name: 'Review widget editor' });
  const save = page.getByRole('button', { name: 'Save assignee' });
  const result = page.getByLabel('Save result', { exact: true });
  const saved = page.getByLabel('Saved assignee', { exact: true });
  await input.fill('Ada');
  await save.click();
  await expect(result).toHaveText('Change rejected');
  await expect(saved).toHaveText('Mina');
  await input.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Ada');
  const draftControl = await input.elementHandle();
  await editor.screenshot({ path: info.outputPath('widget-held.png') });
  expect(await draftControl!.evaluate(element => element.isConnected)).toBe(true);
  await expect(input).toBeFocused();

  await page.getByLabel('Hold changes for review').uncheck();
  await expect(input).toHaveValue('Ada');
  await save.click();
  await expect(result).toHaveText('Saved');
  await expect(saved).toHaveText('Ada');
  await input.press('Enter');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Next: ');
  await expect(editor.locator('p')).toHaveText('Next: Follow-up');
  await editor.screenshot({ path: info.outputPath('widget-released.png') });
});

test('preserves a local image draft across peer caption and alignment updates', async ({ page }) => {
  await page.goto('/browser-tests.html');
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  await page.evaluate(() => {
    const { leftEditor: editor } = (window as any).fountainBrowserTest.collaboration;
    editor.dispatch(editor.createTransaction().replace(1, 1, [
      editor.state.schema.node('image_super', { src: '/demo-media.svg', alt: 'Diagram', caption: 'Draft' }),
    ]));
  });
  const input = left.getByLabel('Image caption');
  await expect(right.getByLabel('Image caption')).toHaveValue('Draft');
  await input.focus();
  await expect(input).toBeFocused();
  await page.evaluate(() => {
    const { rightEditor: editor } = (window as any).fountainBrowserTest.collaboration;
    editor.dispatch(editor.createTransaction().setNodeAttrs([1], { caption: 'Reviewed by Ada' }));
  });
  await expect(right.getByLabel('Image caption')).toHaveValue('Reviewed by Ada');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Reviewed by Ada');
  await input.evaluate(el => el.addEventListener('blur', () => { el.dataset.blurred = 'yes'; }));
  await input.fill('Unfinished local draft');
  await expect(input).toHaveValue('Unfinished local draft');
  await page.evaluate(() => {
    const { rightEditor: editor } = (window as any).fountainBrowserTest.collaboration;
    editor.dispatch(editor.createTransaction().setNodeAttrs([1], { align: 'right' }));
  });
  await expect(left.locator('.fountain-image')).toHaveAttribute('data-align', 'right');
  await expect(input).not.toHaveAttribute('data-blurred', 'yes');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Unfinished local draft');
  await input.press('Escape');
  for (const surface of [left, right]) {
    await expect(surface.getByLabel('Image caption')).toHaveValue('Reviewed by Ada');
    await expect(surface.locator('[data-fountain-image-caption-content]')).toBeHidden();
  }
  await input.fill('Ready to publish');
  await page.evaluate(() => {
    const { rightEditor: editor } = (window as any).fountainBrowserTest.collaboration;
    editor.dispatch(editor.createTransaction().setNodeAttrs([1], { width: '200px' }));
  });
  await expect(input).toBeFocused();
  await input.press('ControlOrMeta+Enter');
  for (const surface of [left, right]) {
    await expect(surface.locator('[data-fountain-image-caption-content]')).toHaveText('Ready to publish');
    await expect(surface.locator('.fountain-image')).toHaveCSS('width', '200px');
  }
});

test('finishes replacing a shared image after the other editor types on both sides', async ({ page }, info) => {
  const uploaded = await readFile(new URL('../fixtures/cross-container-figure.png', import.meta.url));
  await page.route('**/host-original-figure.svg', route => route.fulfill({ contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><rect width="160" height="80" fill="#b8b6cc"/></svg>',
  }));
  await page.route('**/host-replacement-figure.png', route => route.fulfill({ contentType: 'image/png', body: uploaded }));
  await page.goto('/browser-tests.html');
  const left = page.getByRole('textbox', { name: 'Collaborative editor left' });
  const right = page.getByRole('textbox', { name: 'Collaborative editor right' });
  await expect(left.locator('p')).toHaveText('Shared collaboration');
  const resolution = await page.evaluateHandle(bytes => {
    const api = (window as any).fountainBrowserTest;
    const editor = api.collaboration.leftEditor;
    const schema = editor.state.schema;
    editor.dispatch(editor.createTransaction().replace(1, 1, [
      schema.node('image_super', { src: '/host-original-figure.svg', alt: 'Launch figure', width: '160px' }),
      schema.node('paragraph', {}, [schema.text('Next steps')]),
    ]));
    let finish!: (url: string) => void;
    const upload = new Promise<string>(resolve => { finish = resolve; });
    const task = api.startImageUpload(editor, new File([Uint8Array.from(bytes)], 'launch.png', { type: 'image/png' }), {
      replacePath: [1], upload: () => upload,
    });
    return () => { finish('/host-replacement-figure.png'); return task.completion; };
  }, [...uploaded]);
  const peerImage = right.getByRole('img', { name: 'Launch figure' });
  await expect(peerImage).toHaveAttribute('src', '/host-original-figure.svg');

  await right.locator(':scope > p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' updated.');
  await right.locator(':scope > p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' confirmed.');
  await expect(left.locator(':scope > p')).toHaveText(['Shared collaboration updated.', 'Next steps confirmed.']);
  expect(await resolution.evaluate(finish => finish())).toBe(true);
  await resolution.dispose();
  await expect(peerImage).toHaveAttribute('src', '/host-replacement-figure.png');
  const localImage = left.getByRole('img', { name: 'Launch figure' });
  await expect(localImage).toHaveAttribute('src', '/host-replacement-figure.png');
  await expect.poll(() => localImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await left.screenshot({ path: info.outputPath('collaborative-image-replacement.png'), caret: 'initial' });
});

test('transfers a table caret when a shared editor receives keyboard focus in a new view', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=shared-editor-views');
  const first = page.getByRole('textbox', { name: 'Browser contract editor', exact: true });
  const second = page.getByRole('textbox', { name: 'Second view', exact: true });
  await first.locator('td p').last().click();
  await page.keyboard.press('End');
  await second.evaluate(root => root.focus());
  await expect(second).toBeFocused();
  await page.keyboard.type('!');
  await expect(second.locator('td p')).toHaveText(['First', 'Second!']);
  await expect(first.locator('td p')).toHaveText(['First', 'Second!']);
  await first.locator('td p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.type('?');
  await expect(second.locator('td p')).toHaveText(['?First', 'Second!']);
});

test('keeps the caret and backward presence selection in the active view of a shared editor', async ({ page }) => {
  await page.goto('/browser-tests.html?fixture=shared-editor-views');
  const first = page.getByRole('textbox', { name: 'Browser contract editor', exact: true });
  const second = page.getByRole('textbox', { name: 'Second view', exact: true });
  async function typeAndSelect(active: typeof first, peer: typeof first, character: string, text: string) {
    await active.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(character);
    await expect(active).toBeFocused();
    await expect.poll(() => readDocumentDOMText(peer.locator('p').first())).toBe(text);
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(character);
    await page.getByRole('button', { name: 'Read presence selection' }).click();
    await expect(page.getByLabel('Presence selection', { exact: true })).toHaveText('backward');
  }
  await typeAndSelect(first, second, 'A', 'Alpha BetaA');
  await typeAndSelect(second, first, 'B', 'Alpha BetaAB');
  await page.getByRole('button', { name: 'Close second view' }).click();
  await expect(second).toHaveCount(0);
  await first.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('B');
  await page.getByRole('button', { name: 'Read presence selection' }).click();
  await expect(page.getByLabel('Presence selection', { exact: true })).toHaveText('backward');
});
