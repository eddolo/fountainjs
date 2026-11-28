import { test } from '@playwright/test';
import { svelteReportFormJourney, svelteReportJourney } from '../browser/svelte-report-journey';
test('records a real Svelte report and editor lifecycle journey', async ({ page }, info) => {
  await svelteReportJourney(page, info);
});
test('submits and resets Svelte document form values', async ({ page }, info) => {
  await svelteReportFormJourney(page, info);
});
