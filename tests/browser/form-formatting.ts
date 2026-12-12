import { expect, type Locator } from '@playwright/test';

export async function formatFieldSuffix(editor: Locator, controls: Locator, suffix: string) {
  const keyboard = editor.page().keyboard;
  const bold = controls.getByRole('button', { name: 'Bold' });
  const formatted = editor.locator('strong').filter({ hasText: suffix });
  for (const _ of suffix) await keyboard.press('Shift+ArrowLeft');
  await bold.click();
  await expect(formatted).toHaveText(suffix);
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await controls.getByRole('button', { name: 'Undo' }).click();
  await expect(formatted).toHaveCount(0);
  await expect(editor).toContainText(suffix);
  const redo = controls.getByRole('button', { name: 'Redo' });
  await redo.focus();
  await keyboard.press('Space');
  await expect(formatted).toHaveText(suffix);
  await expect(controls.getByRole('button', { name: 'Redo' })).toBeDisabled();
}

export async function checkResetControls(controls: Locator) {
  await expect(controls.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(controls.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await expect(controls.getByRole('button', { name: 'Bold' })).toBeEnabled();
}
