import { checkResetControls, formatFieldSuffix } from './form-formatting';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { recordMediaSelection } from './media-selection-diagnostics';

export async function angularCampaignJourney(page: Page, info: TestInfo) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demos/angular-media.html');
  const workspace = page.locator('[data-angular-campaign]');
  const editor = page.getByRole('textbox', { name: 'Angular campaign editor' });
  await expect(editor).toBeVisible();
  await expect(page.getByLabel('Editor lifecycle', { exact: true })).toHaveText('Created: 1 · Destroyed: 0');
  const attachment = editor.locator('[data-fountain-node="file_attachment"]');
  const stopRecording = await recordMediaSelection(page, info);
  try {
    await attachment.getByRole('button', { name: 'Select attachment', exact: true }).click();
    await page.getByRole('group', { name: 'Selected media attributes' }).scrollIntoViewIfNeeded();
  } finally { await stopRecording(); }
  await page.getByLabel('Media title or filename', { exact: true }).fill('Reviewed artwork.svg');
  await page.getByLabel('Media caption or description', { exact: true }).fill('Approved preview and downloadable source.');
  await expect(page.getByLabel('Media title or filename', { exact: true })).toHaveValue('Reviewed artwork.svg');
  await expect(page.getByLabel('Media caption or description', { exact: true })).toHaveValue('Approved preview and downloadable source.');
  await workspace.getByRole('button', { name: 'Update selected media', exact: true }).click();
  await expect(attachment).toContainText('Reviewed artwork.svg');
  await expect(attachment).toContainText('Approved preview and downloadable source.');
  await workspace.getByRole('button', { name: 'Delete selected media', exact: true }).click();
  await expect(attachment).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(attachment).toContainText('Reviewed artwork.svg');
  const finalParagraph = editor.locator(':scope > p').last();
  const originalParagraph = await finalParagraph.textContent();
  await finalParagraph.click();
  await page.keyboard.press('Control+End'); await page.keyboard.press('Enter');
  const note = 'Campaign approved for review.';
  await page.keyboard.type(note);
  await expect(editor.locator(':scope > p').last()).toHaveText(note);
  await expect(editor).toContainText(originalParagraph!);
  for (let index = 0; index < note.length; index++) await page.keyboard.press('Shift+ArrowLeft');
  await workspace.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(editor.locator('strong')).toContainText([note]);
  const inspector = workspace.locator('.demo-output pre');
  await expect(inspector).toContainText(note);
  const before = await inspector.textContent();
  await workspace.getByRole('button', { name: 'Hide editor', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Show editor', exact: true }).click();
  await expect(editor.locator('strong')).toContainText([note]);
  await expect(inspector).toHaveText(before!);
  await workspace.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('strong').filter({ hasText: note })).toHaveCount(0);
  await expect(editor).toContainText(note);
  await workspace.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.locator('strong')).toContainText([note]);
  await workspace.getByRole('button', { name: 'markdown', exact: true }).click();
  await expect(inspector).toContainText(`**${note}**`);
  const png = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 450;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ff6633'; context.fillRect(0, 0, 800, 450);
    context.fillStyle = '#ffffff'; context.font = '100px sans-serif'; context.fillText('My image', 120, 250);
    return canvas.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await page.getByLabel('Add local images', { exact: true }).setInputFiles({ name: 'own-image.png', mimeType: 'image/png', buffer: png });
  const ownImage = editor.getByRole('img', { name: 'own-image.png', exact: true });
  await expect(ownImage).toHaveAttribute('src', `data:image/png;base64,${png.toString('base64')}`);
  await ownImage.scrollIntoViewIfNeeded();
  await expect(ownImage).toHaveJSProperty('complete', true);
  expect(await ownImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByLabel('Add local images', { exact: true }).setInputFiles({ name: 'unsupported.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(workspace.getByRole('status', { name: 'Upload status' })).toContainText('Other files need a host URL');
  await expect(editor.getByRole('img', { name: 'unsupported.svg', exact: true })).toHaveCount(0);
  await editor.locator(':scope > p').last().scrollIntoViewIfNeeded();
  const path = info.outputPath('angular-edited-campaign.png');
  await page.screenshot({ path }); await info.attach('Angular campaign editing', { path, contentType: 'image/png' });
  for (let cycle = 2; cycle <= 4; cycle++) {
    await page.getByRole('button', { name: 'Reset campaign (discards edits)', exact: true }).click();
    await expect(page.getByLabel('Editor lifecycle', { exact: true })).toHaveText(`Created: ${cycle} · Destroyed: ${cycle - 1}`);
    await expect(editor).not.toContainText(note);
    await expect(editor.getByRole('img', { name: 'own-image.png', exact: true })).toHaveCount(0);
  }
  expect(errors).toEqual([]);
}

export async function angularBriefFormJourney(page: Page, info: TestInfo) {
  await page.goto('/demos/angular-media.html');
  const form = page.getByRole('region', { name: 'Campaign brief form' });
  const controls = form.getByRole('group', { name: 'Brief formatting' });
  const editor = form.getByRole('textbox', { name: 'Campaign brief' });
  const surface = form.locator('fountain-document-field [role="textbox"]');
  await expect(editor).toBeVisible();
  await form.getByRole('button', { name: 'Save brief', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText('Write a brief before saving.');
  await editor.click();
  await page.keyboard.type('Review launch artwork.');
  await expect(editor).toHaveText('Review launch artwork.');
  await formatFieldSuffix(editor, controls, 'Review launch artwork.');
  await expect(form.getByRole('alert')).toHaveCount(0);
  await form.getByRole('button', { name: 'Save brief', exact: true }).click();
  await expect(form.getByRole('status')).toHaveText('Brief saved for this session.');
  expect(JSON.parse((await form.getByLabel('Saved campaign brief').textContent())!).brief.content[0].content)
    .toMatchObject([{ text: 'Review launch artwork.', marks: [{ type: 'strong' }] }]);
  await form.screenshot({ path: info.outputPath('angular-brief-saved.png') });

  const mounted = await surface.elementHandle();
  const readOnly = form.getByRole('button', { name: 'Read-only brief' });
  await readOnly.click();
  await expect(controls.locator('button:disabled')).toHaveCount(3);
  await expect(editor).toHaveAttribute('aria-readonly', 'true');
  await editor.focus();
  await expect(editor).toBeFocused();
  await page.keyboard.insertText(' Cannot change this brief.');
  await expect(editor).toHaveText('Review launch artwork.');
  await expect(form.getByRole('button', { name: 'Save brief', exact: true })).toBeEnabled();
  await form.getByRole('button', { name: 'Save brief', exact: true }).click();
  await form.screenshot({ path: info.outputPath('angular-brief-read-only.png') });

  // Disable through the real Angular control without moving focus to the button first.
  await editor.focus();
  await form.getByRole('button', { name: 'Disable brief editing' }).evaluate(button => (button as HTMLElement).click());
  await expect(surface).toHaveAttribute('contenteditable', 'false');
  await expect(controls.locator('button:disabled')).toHaveCount(3);
  await expect(form.getByRole('button', { name: 'Save brief', exact: true })).toBeDisabled();
  await surface.evaluate(element => (element as HTMLElement).focus());
  await expect(surface).not.toBeFocused();
  await form.getByRole('button', { name: 'Load sample brief' }).click();
  await expect(surface).toHaveText('Review the launch artwork before Friday.');
  await form.getByRole('button', { name: 'Enable brief editing' }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await expect(editor).toHaveAttribute('aria-readonly', 'true');
  await readOnly.click();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  expect(await surface.evaluate((element, original) => element === original, mounted)).toBe(true);
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Draft.');
  await expect(editor).toContainText('Draft.');
  await form.getByRole('button', { name: 'Reset brief' }).click();
  await checkResetControls(controls);
  await editor.click();
  await page.keyboard.press('Control+z');
  await expect(editor).toHaveText('');
  await expect(form.getByLabel('Saved campaign brief')).toHaveCount(0);
}
