import { expect, test } from '@playwright/test';

test('scrolls the outline destination inside its own editor when a preview shares the anchor', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const outline = page.getByRole('navigation', { name: 'Document outline' });
  const entry = outline.getByRole('button', { name: 'What you can test here', exact: true });
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  const heading = editor.getByRole('heading', { name: 'What you can test here', exact: true });
  await expect(heading).toHaveAttribute('id', /^fountain-heading-/);
  await heading.evaluate(target => {
    const preview = document.createElement('aside');
    preview.setAttribute('aria-label', 'Other document preview');
    preview.style.cssText = 'position:fixed;right:12px;bottom:12px;width:190px;height:88px;overflow:auto;background:#fff;z-index:20';
    const cover = document.createElement('div');
    cover.style.height = '250px';
    cover.textContent = 'Preview cover';
    preview.append(cover, target.cloneNode(true));
    document.body.prepend(preview);
  });
  const preview = page.getByRole('complementary', { name: 'Other document preview' });
  await editor.evaluate(element => {
    element.style.height = '120px';
    element.scrollTop = 0;
  });
  await expect(heading).not.toBeInViewport();
  await entry.focus();
  await entry.press('Enter');
  await expect(entry).toHaveAttribute('aria-current', 'location');
  await expect.poll(() => preview.evaluate(element => element.scrollTop)).toBe(0);
  await expect.poll(() => editor.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(heading).toBeInViewport();
  await page.screenshot({ path: info.outputPath('outline-editor-revealed.png') });
});
