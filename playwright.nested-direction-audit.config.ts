import { defineConfig } from '@playwright/test';
import base from './playwright.input-audit.config';

// Keep repeat runs separate from the archived 2026-10-11 comparison.
export default defineConfig({
  ...base,
  testDir: './tests/manual',
  testMatch: 'nested-direction-real.spec.ts',
  outputDir: './artifacts/nested-direction-browser',
  projects: base.projects?.map(project => ({ ...project, testMatch: 'nested-direction-real.spec.ts' })),
  use: { ...base.use, viewport: { width: 1300, height: 950 } },
});
