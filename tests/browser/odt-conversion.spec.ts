import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test('edits a LibreOffice ODT and reopens both Writer and Word exports', async ({ page }, info) => {
  const source = await readFile(resolve('tests/fixtures/native-odt/creek-monitoring.odt'));
  await page.goto('/conversion-lab.html');
  await page.getByLabel('Choose documents').setInputFiles({
    name: 'creek-monitoring.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: source,
  });
  const workspace = page.getByRole('region', { name: 'Conversion workspace: creek-monitoring.odt', exact: true });
  const editor = workspace.getByRole('textbox', { name: 'Imported document editor', exact: true });
  await expect(editor.getByRole('heading', { name: 'Sampling protocol' })).toBeVisible();
  await expect(editor.locator('strong').filter({ hasText: 'upstream station' })).toHaveText('upstream station');
  await expect(editor.locator('ol')).toHaveAttribute('start', '3');
  await expect(editor.getByRole('columnheader', { name: 'Sampling observations' })).toHaveAttribute('colspan', '2');
  const image = editor.getByRole('img', { name: 'Discharge rose over five readings' });
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveJSProperty('naturalWidth', 320);
  await editor.screenshot({ path: info.outputPath('02-imported-editor.png') });

  const text = editor.locator('p').filter({ hasText: 'The readings are ready for review.' });
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Checked by Mina.');
  await expect(text).toHaveText('The readings are ready for review. Checked by Mina.');
  const format = workspace.getByRole('combobox', { name: 'Export format' });
  await expect(format).toHaveValue('odt');
  const original = page.waitForEvent('download');
  await workspace.getByRole('button', { name: 'Download untouched original' }).click();
  expect(await readFile((await (await original).path())!)).toEqual(source);
  const preview = workspace.getByRole('textbox', { name: 'Reopened export preview', exact: true });
  for (const extension of ['odt', 'docx']) {
    await format.selectOption(extension);
    const download = page.waitForEvent('download');
    await workspace.getByRole('button', { name: 'Download export' }).click();
    await (await download).saveAs(info.outputPath(`creek-monitoring.converted.${extension}`));
    await expect(preview).toContainText('The readings are ready for review. Checked by Mina.');
    await expect(preview.locator('ol')).toHaveAttribute('start', '3');
    await expect(preview.locator('sup')).toHaveText('2');
    await expect(preview.getByRole('columnheader', { name: 'Sampling observations' })).toHaveAttribute('colspan', '2');
    const reopenedImage = preview.getByRole('img', { name: 'Discharge rose over five readings' });
    await reopenedImage.scrollIntoViewIfNeeded();
    await expect(reopenedImage).toHaveJSProperty('naturalWidth', 320);
    await preview.screenshot({ path: info.outputPath(`03-reopened-${extension}.png`) });
  }
});
