import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, firefox, webkit, expect } from '@playwright/test';

// Real public controls and saved readers, not a substitute for assistive
// technology testing. Use a pinned local oracle; never add it to runtime.
const origin = new URL(process.argv[2]);
assert.equal(origin.protocol, 'http:');
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname));
const output = path.resolve(process.argv[3]);
const axeSource = await readFile(path.resolve(process.argv[4]), 'utf8');
const engines = { chromium, firefox, webkit };
const requested = (process.argv[5] ?? 'chromium,firefox,webkit').split(',');
for (const engine of requested) assert.ok(Object.hasOwn(engines, engine));
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const panels = [
  ['link', 'link', 'Link URL'], ['search', 'search', 'Find text'],
  ['highlight', 'highlight', 'Highlight colour'], ['text-style', 'text-style', 'Font family'],
  ['image', 'image', 'Image placement'], ['insert-table', 'insert-table', 'Table rows'],
  ['media', 'media', 'Media type'], ['code-block', 'code', 'Code language'], ['table-menu', 'table-tools', null],
];
const scenarios = panels.map(([action, panel, firstLabel]) => ({
  name: `panel-${panel}`, route: '/demos/react-article.html',
  async open(page, failures) {
    const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
    await editor.locator('[data-fountain-node="paragraph"]').first().click();
    await page.keyboard.press('Home'); await page.keyboard.press('Shift+End');
    if (action === 'code-block') {
      await page.locator('button[data-fountain-toolbar-action="code-block"]').click();
      await page.locator('form.is-code').getByRole('button', { name: 'Cancel', exact: true }).click();
      await editor.locator('pre').first().click();
    } else if (action === 'table-menu') {
      await page.locator('button[data-fountain-toolbar-action="insert-table"]').click();
      const insert = page.locator('form.is-table');
      await insert.getByLabel('Table rows', { exact: true }).fill('2');
      await insert.getByLabel('Table columns', { exact: true }).fill('2');
      await insert.getByRole('button', { name: 'Insert', exact: true }).click();
      await editor.locator('td,th').first().click();
    }
    const before = await editor.textContent();
    const json = page.locator('.demo-output pre');
    await expect(json).toContainText('"type": "doc"');
    if (action === 'code-block') await expect(json).toContainText('"type": "code_block"');
    if (action === 'table-menu') await expect(json).toContainText('"type": "table"');
    const documentBefore = JSON.parse(await json.textContent());
    const trigger = page.locator(`button[data-fountain-toolbar-action="${action}"]`);
    await trigger.focus(); await trigger.press('Enter');
    const form = page.locator(`form.is-${panel === 'insert-table' ? 'table' : panel}`);
    await form.waitFor();
    if (await trigger.getAttribute('aria-expanded') !== 'true') failures.push('Trigger does not announce expanded state');
    const id = await form.getAttribute('id');
    if (!id || await trigger.getAttribute('aria-controls') !== id) failures.push('Trigger has no matching panel ownership');
    if (!await form.getAttribute('aria-label') && !await form.getAttribute('aria-labelledby')) failures.push('Open form has no accessible name');
    const firstControl = firstLabel ? form.getByLabel(firstLabel, { exact: true }) : form.getByRole('button', { name: 'Select row', exact: true });
    if (!await firstControl.evaluate(element => element === document.activeElement)) failures.push('Keyboard opening does not focus the first control');
    assert.equal(await editor.textContent(), before, 'Opening a configuration panel must not edit the document');
    assert.deepEqual(JSON.parse(await json.textContent()), documentBefore, 'Opening must preserve the complete document');
    return { surface: page, capture: form, async close() {
      if (!await firstControl.evaluate(element => element === document.activeElement)) failures.push('The active panel control lost focus during rendering or capture');
      await page.keyboard.press('Escape');
      if (await form.count()) failures.push('Escape does not close the configuration panel');
      if (!await trigger.evaluate(element => element === document.activeElement)) failures.push('Escape does not return focus to the trigger');
      assert.equal(await editor.textContent(), before, 'Cancelling a panel must not edit document text');
      assert.deepEqual(JSON.parse(await json.textContent()), documentBefore, 'Cancellation must preserve the complete document');
    } };
  },
}));
for (const [name, query, label, count] of [
  ['mention', '@a', 'Mention a person or topic', 3],
  ['emoji', ':rock', 'Choose an emoji', 1],
  ['slash', '/heading', 'Insert a block or run a command', 3],
  ['empty', '/zzz-no-such-command', 'Insert a block or run a command', 0],
]) scenarios.push({ name: `suggestion-${name}`, route: '/', async open(page, failures) {
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  await editor.locator('[data-fountain-node="paragraph"]').first().click();
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.type(query);
  const menu = page.getByRole('region', { name: label, exact: true });
  await expect(menu).toHaveAttribute('data-status', 'ready');
  const listbox = menu.getByRole('listbox', { name: label, exact: true });
  const options = menu.getByRole('option');
  await expect(options).toHaveCount(count);
  const linked = await editor.getAttribute('aria-controls');
  if (await editor.getAttribute('aria-expanded') !== null) failures.push('The multiline editor has an incompatible expanded state');
  if (count) {
    if (linked !== await listbox.getAttribute('id')) failures.push('The editor does not control the active suggestion list');
    if (count > 1) await page.keyboard.press('ArrowDown');
    const active = options.nth(count > 1 ? 1 : 0);
    await expect(active).toHaveAttribute('aria-selected', 'true');
    if (await editor.getAttribute('aria-activedescendant') !== await active.getAttribute('id')) failures.push('The selected suggestion is not the active descendant');
  } else {
    await expect(menu.getByRole('status')).toContainText('No matching suggestions.');
    if (linked || await listbox.count()) failures.push('No results should be announced without an empty listbox');
    if (await editor.getAttribute('aria-activedescendant')) failures.push('The editor points to an absent suggestion');
  }
  await expect(editor).toBeFocused();
  const text = await editor.textContent();
  return { surface: page, capture: menu, async close() {
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(editor).toBeFocused();
    if (await editor.getAttribute('aria-controls') || await editor.getAttribute('aria-activedescendant')) failures.push('Dismissal leaves a stale suggestion reference');
    assert.equal(await editor.textContent(), text, 'Dismissal must preserve the typed query');
    if (!count) {
      const output = page.getByRole('region', { name: 'Live document source', exact: true });
      await output.focus();
      await expect(output).toBeFocused();
      const scrollTop = () => output.evaluate(element => element.scrollTop);
      const before = await scrollTop();
      await page.keyboard.press('PageDown');
      await expect.poll(scrollTop).toBeGreaterThan(before);
      await page.keyboard.press('Home');
      await expect.poll(scrollTop).toBe(0);
      await page.keyboard.press('End');
      const bottom = await output.evaluate(element => element.scrollHeight - element.clientHeight);
      await expect.poll(scrollTop).toBe(bottom);
      await page.keyboard.press('PageUp');
      await expect.poll(scrollTop).toBeLessThan(bottom);
      await page.keyboard.press('Tab');
      await expect(output).not.toBeFocused();
    }
  } };
} });
for (const [name, route, readerName] of [
  ['issue-reader', '/issue-editor.html', 'Issue preview'],
  ['task-reader', '/task-workflow.html', 'Task description preview'],
]) scenarios.push({ name, route, async open(page) {
  await page.getByRole('button', { name: 'Reader preview', exact: true }).click();
  const reader = page.getByRole('textbox', { name: readerName, exact: true });
  await reader.waitFor();
  assert.equal(await reader.getAttribute('contenteditable'), 'false');
  await expect(reader).toHaveAttribute('aria-readonly', 'true');
  for (const checkbox of await reader.getByRole('checkbox').all()) await expect(checkbox).toBeDisabled();
  return { surface: page, capture: reader };
} });
for (const mode of ['new', 'reply', 'edit']) {
  scenarios.push({ name: `comment-${mode}`, route: '/conversion-lab.html', importsDocument: true,
    async open(page, failures) {
      await page.getByLabel('Choose documents').setInputFiles(path.resolve('tests/fixtures/native-docx/typography-review.docx'));
      const panel = page.getByRole('complementary', { name: 'Word comments', exact: true });
      const thread = panel.getByRole('region', { name: 'Thread by Mina Park' });
      const trigger = mode === 'new' ? panel.getByRole('button', { name: 'New comment', exact: true })
        : thread.getByRole('button', { name: mode === 'edit' ? 'Edit' : /inline stayed cold/i });
      await trigger.focus();
      await trigger.press('Enter');
      const form = panel.locator(mode === 'new' ? '.fountain-comments__composer'
        : mode === 'reply' ? '.fountain-comments__reply' : '.fountain-comments__rich-form');
      if (mode === 'reply') {
        const format = form.getByRole('button', { name: 'Format text', exact: true });
        await format.focus();
        await format.press('Enter');
      }
      const field = form.getByRole('textbox');
      await expect(field).toBeVisible();
      if (!await field.evaluate(element => element === document.activeElement)) failures.push('Keyboard opening leaves focus outside the comment field');
      if (mode === 'reply') {
        const italic = form.getByRole('button', { name: 'Italic', exact: true });
        await italic.focus();
        await italic.press('Enter');
        if (await italic.getAttribute('aria-pressed') !== 'true') failures.push('Formatting cannot be enabled in an empty reply');
        await expect(field).toBeFocused();
        await page.keyboard.insertText('Checked with the lab.');
        if (await field.locator('em').textContent({ timeout: 500 }).catch(() => '') !== 'Checked with the lab.')
          failures.push('The first text typed in an empty reply loses its chosen formatting');
      }
      if (!await form.getAttribute('aria-label') && !await form.getAttribute('aria-labelledby')) failures.push('Comment form has no accessible name');
      if (mode === 'new' && ((await trigger.getAttribute('aria-controls')) !== (await form.getAttribute('id')) || !await form.getAttribute('id')))
        failures.push('New comment trigger does not control its form');
      if (await field.evaluate(element => element.closest('[aria-live]')?.getAttribute('aria-live') === 'polite'))
        failures.push('Typing in the comment field falls inside the discussion live region');
      const geometry = await panel.evaluate(element => {
        const coarse = matchMedia('(pointer: coarse)').matches;
        const minimum = coarse ? 44 : 24;
        const small = [...element.querySelectorAll('button:not(:disabled), select:not(:disabled)')]
          .filter(target => target.checkVisibility())
          .flatMap(target => {
            const { width, height } = target.getBoundingClientRect();
            return Math.min(width, height) >= minimum ? [] : [{ label: target.getAttribute('aria-label') ?? target.textContent.trim(), width, height }];
          });
        return { coarse, minimum, small, fits: element.scrollWidth <= element.clientWidth + 1 };
      });
      if (geometry.small.length) failures.push(`Controls under ${geometry.minimum} CSS pixels: ${JSON.stringify(geometry.small)}`);
      if (!geometry.fits) failures.push('The comment panel clips horizontal content');
      return { surface: page, capture: form, axeScope: '.fountain-comments', geometry, async close() {
        if (mode === 'reply') return;
        const draft = 'Preserve this draft when I dismiss the composer.';
        if (mode === 'new') await field.fill(draft);
        await field.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true });
        await expect(field).toBeFocused();
        await field.press('Escape');
        await expect(form).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await trigger.press('Enter');
        if (mode === 'new') await expect(field).toHaveValue(draft);
        await form.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
        await expect(form).toHaveCount(0);
        await expect(trigger).toBeFocused();
      } };
    },
  });
}
scenarios.push({ name: 'board-rich-card', route: '/whiteboard.html', ready: '#stage [data-board-id]', touch: true, async open(page, failures) {
  const tile = page.getByRole('region', { name: 'Launch plan canvas' }).getByRole('button', { name: /Launch brief/ });
  await tile.press('Enter');
  const trigger = page.getByRole('button', { name: 'Format text', exact: true });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit card text', exact: true });
  const editor = dialog.getByRole('textbox', { name: 'Formatted card text' });
  await expect(editor).toBeFocused();
  const original = await tile.getAttribute('aria-label');
  await page.keyboard.insertText('Unsaved draft');
  return { surface: page, capture: dialog, axeScope: '#rich-card-dialog', async close() {
    await editor.press('Escape');
    await expect(dialog).toHaveCount(0);
    if (!await trigger.evaluate(element => element === document.activeElement)) failures.push('Escape does not restore focus to Format text');
    await trigger.press('Enter');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(dialog).toHaveCount(0);
    if (!await trigger.evaluate(element => element === document.activeElement)) failures.push('Cancel does not restore focus to Format text');
    await expect(tile).toHaveAttribute('aria-label', original);
  } };
} });
scenarios.push({ name: 'board-custom-control', route: '/whiteboard.html', ready: '#stage [data-board-id]', touch: true, async open(page, failures) {
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  await page.getByRole('button', { name: '+ Approval card', exact: true }).press('Enter');
  const tile = stage.getByRole('button', { name: 'Release approval · Pending review', exact: true });
  const camera = () => stage.locator('.fountain-board__canvas').evaluate(element => element.style.transform);
  const overview = await camera();
  await tile.press('F2');
  const approve = stage.getByRole('button', { name: 'Approve release' });
  await expect(approve).toBeFocused();
  const geometry = await approve.evaluate(button => {
    const { width, height } = button.getBoundingClientRect();
    return { width, height, coarse: matchMedia('(pointer: coarse)').matches };
  });
  const minimum = geometry.coarse ? 44 : 24;
  if (Math.min(geometry.width, geometry.height) < minimum - 0.5) failures.push(`Focused approval control measures ${geometry.width}×${geometry.height} CSS pixels, below ${minimum}`);
  const component = stage.locator('[data-custom-shape]');
  return { surface: page, capture: component, axeScope: '#stage', geometry, async close() {
    await approve.press('Enter');
    await expect(component.getByRole('status')).toHaveText('Approved');
    const reopen = component.getByRole('button', { name: 'Reopen review' });
    await expect(reopen).toBeFocused();
    await reopen.press('Escape');
    await expect(stage.getByRole('button', { name: 'Release approval · Approved', exact: true })).toBeFocused();
    await expect.poll(camera).toBe(overview);
    if (geometry.coarse) {
      const trigger = page.getByRole('button', { name: 'Open shape controls', exact: true });
      const bounds = await trigger.boundingBox();
      assert.ok(bounds && Math.min(bounds.width, bounds.height) >= 44, 'Shape controls need a 44 CSS pixel touch target outside the canvas');
      await trigger.tap();
      await expect(reopen).toBeFocused();
      await expect(reopen).toBeInViewport({ ratio: 1 });
      await reopen.tap();
      await expect(component.getByRole('status')).toHaveText('Pending review');
      await expect(component.getByRole('button', { name: 'Approve release' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expect.poll(camera).toBe(overview);
    }
  } };
} });
scenarios.push({ name: 'board-document', route: '/whiteboard.html', ready: '#stage [data-board-id]', touch: true, async open(page, failures) {
  const stage = page.getByRole('region', { name: 'Launch plan canvas' });
  await page.getByRole('button', { name: '+ Document frame', exact: true }).press('Enter');
  const frame = stage.getByRole('region', { name: 'Launch checklist', exact: true });
  const editor = frame.getByRole('textbox', { name: 'Launch checklist', exact: true });
  await expect(editor).toBeFocused();
  const outline = await editor.evaluate(element => getComputedStyle(element).outlineStyle);
  if (outline === 'none') failures.push('The focused document editor has no visible outline');
  const geometry = await frame.getByRole('group', { name: 'Document controls' }).evaluate(element => ({
    coarse: matchMedia('(pointer: coarse)').matches,
    targets: [...element.querySelectorAll('button')].map(button => {
      const { width, height } = button.getBoundingClientRect();
      return { label: button.textContent, width, height };
    }),
  }));
  if (geometry.coarse && geometry.targets.some(({ width, height }) => Math.min(width, height) < 43.95)) {
    failures.push(`A document toolbar target is smaller than 44 CSS pixels: ${JSON.stringify(geometry.targets)}`);
  }
  return { surface: page, capture: frame, axeScope: '#stage', geometry, async close() {
    await editor.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true });
    await expect(editor).toBeFocused();
    await editor.press('Escape');
    await expect(frame).toHaveCount(0);
    await expect(stage.getByRole('button', { name: 'Launch checklist', exact: true })).toBeFocused();
  } };
} });
scenarios.push({ name: 'comment-saved-reader', route: '/demos/node-markdown.html', async open(page) {
  const workshop = page.getByRole('region', { name: 'HTML comment authoring workshop' });
  await workshop.getByRole('button', { name: 'Save comment Markdown and preview', exact: true }).click();
  const iframe = workshop.locator('iframe[title="HTML comment reader snapshot"]');
  await iframe.scrollIntoViewIfNeeded();
  const frame = iframe.contentFrame();
  // Locator.contentFrame returns a FrameLocator; evaluation requires the owned
  // actual Frame after its saved document is ready.
  await expect(frame.locator('body')).toContainText('Review the rollout.');
  const owner = await iframe.elementHandle();
  const surface = await owner.contentFrame();
  assert.ok(surface);
  assert.equal(await iframe.getAttribute('sandbox'), '');
  await expect(surface.locator('script')).toHaveCount(0);
  return { surface, capture: surface.locator('body'), sandbox: 'unchanged empty sandbox; DOM/ARIA inspection only, no document script execution' };
} });

for (const [name, label, role, accessibleName] of [
  ['studio-guide', 'Quick guide', 'dialog', 'Using Book Studio'],
  ['studio-library', 'Library', 'region', 'Manuscript library'],
  ['studio-search', 'Find in book', 'search', 'Find in book'],
]) scenarios.push({
  name, route: '/book-studio.html',
  async open(page, failures) {
    const trigger = page.getByRole('button', { name: label, exact: true });
    const panel = page.getByRole(role, { name: accessibleName, exact: true });
    if (name === 'studio-search') {
      await page.getByRole('textbox', { name: 'Manuscript text', exact: true }).click();
      await page.keyboard.insertText('Low tide. High tide.');
    }
    await trigger.press('Enter');
    await expect(panel).toBeVisible();
    if (!await panel.evaluate(element => element.contains(document.activeElement))) failures.push('Focus did not enter ' + label);
    if (name === 'studio-search') {
      await page.keyboard.type('tide');
      await expect(panel.getByRole('status')).toHaveText('2 matches');
      const buttons = await Promise.all(['Previous book match', 'Next book match', 'Close book search']
        .map(text => panel.getByRole('button', { name: text }).boundingBox()));
      const width = page.viewportSize().width;
      if (buttons.some(box => !box || box.x < 0 || box.x + box.width > width || box.y !== buttons[0].y)) {
        failures.push('Match navigation is split or outside the viewport');
      }
    }
    return { surface: page, capture: panel, async close() {
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(trigger).toBeFocused();
    } };
  },
});

await mkdir(output, { recursive: true });
const selectedNames = process.argv[6]?.split(',');
if (selectedNames) for (const name of selectedNames) assert.ok(scenarios.some(scenario => scenario.name === name), `Unknown scenario ${name}`);
const selectedScenarios = selectedNames ? scenarios.filter(scenario => selectedNames.includes(scenario.name)) : scenarios;
const summary = [];
for (const engine of requested) {
  const browser = await engines[engine].launch();
  try {
    for (const scenario of selectedScenarios) for (const width of [1280, 390]) {
      const name = `${engine}-${scenario.name}-${width}`;
      const directory = path.join(output, name); await mkdir(directory, { recursive: true });
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 720 },
        hasTouch: width === 390 && (scenario.importsDocument === true || scenario.touch === true), recordVideo: { dir: directory } });
      await context.tracing.start({ screenshots: true, snapshots: true });
      const page = await context.newPage(); page.setDefaultTimeout(10000);
      const errors = []; const behaviorFailures = []; let result; let failure; let geometry;
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {
        if (response.status() >= 400 && new URL(response.url()).origin === origin.origin
          && ['document', 'script', 'stylesheet'].includes(response.request().resourceType())) errors.push(`${response.status()} ${response.url()}`);
      });
      try {
        await page.goto(new URL(scenario.route, origin).href, { waitUntil: 'domcontentloaded' });
        if (!scenario.importsDocument) await page.locator(scenario.ready ?? '[contenteditable="true"]').first().waitFor();
        const opened = await scenario.open(page, behaviorFailures);
        const { surface, capture, close, sandbox, axeScope } = opened;
        geometry = opened.geometry;
        if (!sandbox) await surface.evaluate(async () => {
          const deadline = performance.now() + 10000;
          for (;;) {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const finite = document.getAnimations().filter(animation => animation.playState === 'running'
              && Number.isFinite(animation.effect?.getComputedTiming().endTime) && animation.effect?.target?.checkVisibility());
            if (!finite.length) return;
            if (performance.now() > deadline) throw new Error('Painted transitions did not settle');
            await Promise.race([Promise.all(finite.map(animation => animation.finished.catch(() => {}))),
              new Promise((_, reject) => setTimeout(() => reject(new Error('Painted transitions timed out')), deadline - performance.now()))]);
          }
        });
        if (sandbox) {
          // Empty sandbox prohibits script callbacks. Do not weaken it to run
          // axe or mistake a driver Promise failure for a product failure.
          const metadata = await surface.evaluate(() => ({ lang: document.documentElement.lang,
            title: document.title, main: document.querySelectorAll('main,[role="main"]').length }));
          if (!metadata.lang) behaviorFailures.push('Saved reader has no document language');
          if (!metadata.title.trim()) behaviorFailures.push('Saved reader has no document title');
          if (metadata.main !== 1) behaviorFailures.push('Saved reader has no unique main landmark');
          result = { testEngine: { version: 'DOM metadata inspection only' }, violations: [],
            incomplete: [{ id: 'sandboxed-axe-coverage-unavailable', nodes: [metadata] }] };
        } else {
          await surface.evaluate(axeSource);
          result = await surface.evaluate(({ tags, axeScope }) => globalThis.axe.run(axeScope ?? document, {
            runOnly: { type: 'tag', values: tags }, iframes: false,
          }), { tags, axeScope });
        }
        await writeFile(path.join(directory, 'rules.json'), JSON.stringify({ ...result,
          coverage: { scenario: scenario.name, route: scenario.route, axeScope, nestedFrames: 'only explicitly selected saved reader', sandbox,
            screenReaderCertification: false }, errors }, null, 2));
        await writeFile(path.join(directory, 'surface.aria.txt'), await surface.locator('body').ariaSnapshot());
        if (scenario.name.startsWith('panel-')) {
          const overflow = await capture.evaluate(form => {
            const bounds = form.getBoundingClientRect();
            return [...form.querySelectorAll('input, select, textarea, button')]
              .filter(element => element.checkVisibility())
              .filter(element => {
                const box = element.getBoundingClientRect();
                return box.left < Math.max(0, bounds.left) - 1
                  || box.right > Math.min(innerWidth, bounds.right) + 1;
              }).map(element => element.getAttribute('aria-label') ?? element.textContent);
          });
          if (overflow.length) behaviorFailures.push(`Controls extend outside the configuration form: ${JSON.stringify(overflow)}`);
        }
        await capture.screenshot({ path: path.join(directory, 'active-surface.png') });
        await close?.();
      } catch (error) {
        failure = String(error.stack ?? error);
        await page.screenshot({ path: path.join(directory, 'failure.png') }).catch(() => {});
      } finally {
        await context.tracing.stop({ path: path.join(directory, 'trace.zip') }); await context.close();
        const item = { engine, browserVersion: browser.version(), scenario: scenario.name, width, version: result?.testEngine.version,
          violations: result?.violations.map(rule => ({ id: rule.id, nodes: rule.nodes.length })),
          incomplete: result?.incomplete.map(rule => ({ id: rule.id, nodes: rule.nodes.length })),
          geometry, errors, behaviorFailures, failure, passed: !failure && !errors.length && !behaviorFailures.length && result?.violations.length === 0 };
        summary.push(item); console.log(JSON.stringify(item));
        await writeFile(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2));
      }
    }
  } finally { await browser.close(); }
}
if (summary.some(item => !item.passed)) process.exitCode = 1;
