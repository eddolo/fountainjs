import { defineConfig } from '@playwright/test';
import base from './playwright.production.config';

// Run the combined development checkpoint against the production subpath.
// Keep routine, feature-specific test selections independent.
const cases = [
  'identifies every built public page',
  'keeps preview and framework descriptions',
  'localizes live counts',
  'keeps current Writer',
  'authors section language',
  'corrects chapter settings',
  'repairs omitted Word images',
  'repairs omitted EPUB images',
];

export default defineConfig({
  ...base,
  grep: new RegExp(cases.join('|')),
  projects: base.projects!.map(project => ({
    ...project,
    testMatch: [
      '**/browser/book-studio.spec.ts',
      '**/browser/site-identity-production.spec.ts',
      '**/browser/starter-downloads.spec.ts',
      '**/manual/production-conversion.spec.ts',
    ],
  })),
  outputDir: './artifacts/production-qualification',
});
