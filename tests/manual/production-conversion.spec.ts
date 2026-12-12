import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

test('keeps current Writer and Markdown conversions independent in the production website', async ({ page }, info) => {
  const writerName = 'aligned-checklist.odt', htmlName = 'release-tables.html';
  await page.goto('conversion-lab.html');
  await page.getByRole('checkbox', { name: 'Preserve supported HTML structure', exact: true }).check();
  await page.getByLabel('Choose documents').setInputFiles([
    { name: writerName, mimeType: 'application/vnd.oasis.opendocument.text', buffer: await readFile(resolve('tests/fixtures/native-odt', writerName)) },
    { name: htmlName, mimeType: 'text/html', buffer: Buffer.from('<table><tr><th scope="row">Review</th><td>Ada</td></tr><tr><td colspan="2"><p>Check text.</p><p>Check images.</p></td></tr></table><p>Totals</p><table><tr><th>State</th><th>Count</th></tr><tr><td>Open</td><td>3</td></tr></table>') },
  ]);
  const workspace = (name: string) => page.getByRole('region', { name: `Conversion workspace: ${name}`, exact: true });
  const editorial = (name: string) => workspace(name).getByRole('textbox', { name: 'Imported document editor', exact: true });
  const tab = (name: string) => page.getByRole('navigation', { name: 'Imported files' }).getByRole('button', { name, exact: true });
  await tab(writerName).click();
  const draft = editorial(writerName);
  await draft.getByText('Sort spare labels.', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Ready for audit.');
  await expect(draft.locator('ol').first()).toHaveAttribute('start', '4');
  await expect(draft.locator('ol ol')).toHaveAttribute('start', '2');
  await workspace(writerName).getByRole('button', { name: 'Check round trip' }).click();
  await expect(workspace(writerName).getByRole('textbox', { name: 'Reopened export preview' })).toContainText('Ready for audit.');

  await tab(htmlName).click();
  const tables = workspace(htmlName);
  await tables.getByLabel('Export format').selectOption('markdown');
  await tables.getByLabel('Markdown table export').selectOption('auto');
  const pending = page.waitForEvent('download');
  await tables.getByRole('button', { name: 'Download export', exact: true }).click();
  const path = info.outputPath('combined-prod-table-export.md');
  await (await pending).saveAs(path);
  const markdown = await readFile(path, 'utf8');
  expect(markdown.match(/<table\b/gu)).toHaveLength(1);
  expect(markdown).toContain('| State | Count |');
  const preview = tables.getByRole('textbox', { name: 'Reopened export preview' });
  await expect(preview.locator('td[colspan="2"] p')).toHaveText(['Check text.', 'Check images.']);
  await tab(writerName).click();
  await expect(draft).toContainText('Ready for audit.');
  await expect(draft.locator('ol ol')).toHaveAttribute('start', '2');
  await draft.screenshot({ path: info.outputPath('production-writer-selection.png') });
});
