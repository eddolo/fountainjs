import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect } from '@playwright/test';

export async function bookPanelJourney(page: Page, info: TestInfo, touch: boolean) {
  const activate = (control: Locator) => touch ? control.tap() : control.click();
  await page.goto('book-studio.html');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const files = button('Files & outline');
  const settings = button('Book settings');
  const writer = page.getByRole('textbox', { name: 'Manuscript text', exact: true });
  await page.getByLabel('Open book project file').setInputFiles({
    name: 'Survey.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Survey\n\n' + Array.from({ length: 80 }, (_, i) => 'Survey point ' + i).join('\n\n')),
  });
  await expect(writer).toContainText('Survey point 79');
  await activate(files);
  await expect(page.locator('.binder')).toBeHidden();
  await expect(files).toHaveAttribute('aria-expanded', 'false');
  await activate(settings);
  await expect(button('Hide settings')).toBeFocused();
  const title = page.getByLabel('Book title', { exact: true });
  await expect(title).toBeInViewport();
  await title.fill('Coastal survey');
  if (touch) await button('Hide settings').tap();
  else await button('Hide settings').press('Enter');
  await expect(page.locator('.inspector')).toBeHidden();
  await activate(button('Manuscript'));
  await expect(page.getByRole('region', { name: 'Manuscript', exact: true })).toBeFocused();
  await expect(button('Write')).toBeInViewport();
  await expect(writer).toContainText('Survey point 79');
  await activate(settings);
  await expect(title).toBeInViewport();
  await expect(title).toHaveValue('Coastal survey');
  await page.screenshot({ path: info.outputPath('phone-book-settings.png') });
  await activate(files);
  await expect(page.locator('.binder h1')).toHaveText('Coastal survey');
  await page.screenshot({ path: info.outputPath('phone-book-outline.png') });
}
