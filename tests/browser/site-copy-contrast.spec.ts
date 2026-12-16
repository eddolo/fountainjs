import { expect, test, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test.use({ video: 'on', trace: 'on' });

test('copies homepage output using the native clipboard API', async ({ page, context, browserName }, info) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-write']);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  const panel = page.locator('.studio__export');
  const original = await panel.locator('pre').textContent();
  await panel.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Output copied.');
  await page.evaluate(() => {
    const receiver = document.createElement('textarea');
    receiver.setAttribute('aria-label', 'Independent plain-text receiver');
    document.body.append(receiver);
  });
  const receiver = page.getByRole('textbox', { name: 'Independent plain-text receiver' });
  await receiver.focus(); await receiver.press('ControlOrMeta+v');
  await expect(receiver).toHaveValue(original!);
  await receiver.screenshot({ path: info.outputPath('native-copy-external-receiver.png') });
  expect(errors).toEqual([]);
});

for (const mode of ['denied', 'unavailable'] as const) test(`recovers homepage copy by native manual copying when clipboard access is ${mode}`, async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(mode => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: mode === 'unavailable' ? undefined : {
      writeText: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
    } });
  }, mode);
  await page.goto('./');
  const panel = page.locator('.studio__export');
  const original = await panel.locator('pre').textContent();
  const editor = page.getByRole('textbox', { name: 'Rich text editor', exact: true });
  const documentText = await editor.textContent();
  expect(original!.length).toBeGreaterThan(100);
  await panel.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('copy it manually');
  const source = panel.getByRole('textbox', { name: 'Exported document source' });
  await expect(source).toHaveValue(original!);
  await expect(source).not.toBeEditable();
  await panel.getByRole('button', { name: 'Select output', exact: true }).click();
  await expect(source).toBeFocused();
  expect(await source.evaluate((field: HTMLTextAreaElement) => [field.selectionStart, field.selectionEnd])).toEqual([0, original!.length]);
  await source.press('ControlOrMeta+c');
  await page.evaluate(() => {
    const receiver = document.createElement('textarea');
    receiver.setAttribute('aria-label', 'Independent plain-text receiver');
    document.body.append(receiver);
  });
  const receiver = page.getByRole('textbox', { name: 'Independent plain-text receiver' });
  await receiver.focus();
  await receiver.press('ControlOrMeta+v');
  await expect(receiver).toHaveValue(original!);
  expect(await editor.textContent()).toBe(documentText);
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: info.outputPath(`copy-${mode}-manual-fallback.png`) });
  expect(errors).toEqual([]);
});

test('does not report a stale clipboard result for newly selected output', async ({ page }, info) => {
  await page.addInitScript(() => {
    const probe = { writes: [] as string[], finish: () => {} };
    (globalThis as any).copyProbe = probe;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: (text: string) => { probe.writes.push(text); return new Promise<void>(resolve => { probe.finish = resolve; }); },
    } });
  });
  await page.goto('./');
  const panel = page.locator('.studio__export');
  const first = await panel.locator('pre').textContent();
  await panel.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Copying…', exact: true })).toBeDisabled();
  await panel.getByRole('button', { name: 'json', exact: true }).click();
  const second = await panel.locator('pre').textContent();
  expect(second).not.toBe(first);
  await page.evaluate(() => (globalThis as any).copyProbe.finish());
  await expect(panel.getByRole('button', { name: 'Copy', exact: true })).toBeEnabled();
  await expect(panel.getByRole('status')).not.toContainText('Output copied');
  await panel.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.evaluate(() => (globalThis as any).copyProbe.finish());
  await expect(panel.getByRole('status')).toHaveText('Output copied.');
  expect(await page.evaluate(() => (globalThis as any).copyProbe.writes)).toEqual([first, second]);
  await panel.screenshot({ path: info.outputPath('copy-current-snapshot.png') });
});

test('keeps homepage small labels and export controls above normal-text contrast', async ({ page }, info) => {
  await page.goto('./');
  await expect(page.locator('.outline-tip')).toBeVisible();
  const selectors = ['.capabilities__heading > span', '.flow__title > span', '.architecture > div > span',
    '.section-heading > div > span', '.studio__outline .fountain-navigator__title', '.outline-tip',
    '.format-tabs button', '.export-head button', '.open-source__lead > span'];
  const observations = await measureContrast(page, selectors);
  await writeFile(info.outputPath('homepage-contrast.json'), JSON.stringify(observations, null, 2));
  for (const observation of observations) expect(observation.contrast, JSON.stringify(observation)).toBeGreaterThanOrEqual(4.5);
});

async function measureContrast(page: Page, selectors: string[]) {
  return page.evaluate(selectors => {
    const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number);
    const luminance = (color: number[]) => color.slice(0, 3).map(value => {
      const s = value / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    return selectors.flatMap(selector => {
      const elements = [...document.querySelectorAll<Element>(selector)];
      if (!elements.length) throw new Error(`Missing contrast target ${selector}`);
      return elements.map(element => {
        const style = getComputedStyle(element);
        const foreground = element instanceof SVGElement ? style.fill : style.color;
        let background = 'rgb(255,255,255)';
        for (let parent: Element | null = element; parent; parent = parent.parentElement) {
          const value = getComputedStyle(parent).backgroundColor, channels = rgb(value);
          if (channels.length === 3 || channels[3] === 1) { background = value; break; }
          if (channels[3] !== 0) throw new Error(`Translucent contrast target ${selector}`);
        }
        const a = luminance(rgb(foreground)), b = luminance(rgb(background));
        return { selector, text: element.textContent, foreground, background, contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
      });
    });
  }, selectors);
}

test('checks Book Studio outline labels, toolbar icons and Quick guide text contrast', async ({ page }, info) => {
  await page.goto('book-studio.html');
  const outline = page.getByRole('navigation', { name: 'Manuscript sections' });
  const guide = page.getByRole('button', { name: 'Quick guide' });
  const dialog = page.getByRole('dialog', { name: 'Using Book Studio' });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    const toggle = page.getByRole('checkbox', { name: 'Show title as heading' });
    await expect(toggle).toBeChecked();
    await toggle.press('Space');
    await expect(toggle).toBeFocused();
    await expect(page.getByLabel('Section title', { exact: true })).toHaveAccessibleDescription(/Outline label/);
    const heading = page.locator('.sheet .section-kind');
    expect(await heading.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('outline-label-' + width + '.png') });
    const titleControls = await measureContrast(page, ['.section-heading-switch', '.chapter-title[data-label-only]', '.section-label-note']);
    await toggle.check();
    if (width === 390) await page.getByRole('button', { name: 'Manuscript outline' }).click();
    await expect(outline.getByRole('button', { name: 'Title page', exact: true })).toBeVisible();
    for (const name of ['Add front matter', 'Add back matter']) {
      const button = outline.getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveText('Add');
      expect(await button.evaluate(node => {
        const bounds = node.getBoundingClientRect(), list = node.closest('nav')!.getBoundingClientRect();
        return bounds.top >= list.top && bounds.bottom <= list.bottom;
      })).toBe(true);
    }
    expect(await outline.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await outline.screenshot({ path: info.outputPath('outline-' + width + '.png') });
    const style = page.locator('[data-fountain-toolbar-action="text-style"]');
    await expect(style).toHaveAccessibleName(/^A .*Text styles/);
    const labels = await measureContrast(page, [
      '.binder-label button', '.title-page span', '.fountain-toolbar button:enabled svg text',
      ...(width === 390 ? ['.outline-toggle span'] : []),
    ]);
    await guide.click();
    await expect(dialog).toBeVisible();
    await page.mouse.move(0, 0);
    const help = await measureContrast(page, [
      '.studio-guide h2', '.studio-guide button', '.studio-guide p', '.studio-guide strong', '.studio-guide button span',
    ]);
    await page.keyboard.press('Escape');
    await expect(guide).toBeFocused();
    const observations = [...titleControls, ...labels, ...help];
    await writeFile(info.outputPath('studio-contrast-' + width + '.json'), JSON.stringify(observations, null, 2));
    for (const item of observations) expect(item.contrast, JSON.stringify(item)).toBeGreaterThanOrEqual(4.5);
  }
  await outline.getByRole('button', { name: 'Add front matter' }).press('Enter');
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Preface');
  await page.getByRole('button', { name: 'Manuscript outline' }).click();
  await outline.getByRole('button', { name: 'Add back matter' }).press('Enter');
  await expect(page.getByLabel('Section title', { exact: true })).toHaveValue('Appendix');
});
