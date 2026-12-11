import type { PageMargins } from 'fountainjs-editor/pages';

export function paperbackMarginCheck(sheets: number, margins: PageMargins, mirrored = false) {
  const pages = Math.ceil(sheets / 2) * 2;
  const issues: string[] = [];
  if (pages < 24) return { pages, issues: ['A KDP paperback needs at least 24 pages.'] };
  if (pages > 828) return { pages, issues: ['KDP’s published paperback margin table goes up to 828 pages.'] };

  const insideMinimum = pages <= 150 ? .375 : pages <= 300 ? .5 : pages <= 500 ? .625 : pages <= 700 ? .75 : .875;
  const smallerSide = Math.min(margins.left, margins.right);
  const checks = [
    ['Inside', mirrored ? margins.left : smallerSide, insideMinimum],
    ['Outside', mirrored ? margins.right : smallerSide, .25],
    ['Top', margins.top, .25],
    ['Bottom', margins.bottom, .25],
  ] as const;
  for (const [label, actual, minimum] of checks) {
    // Print geometry uses CSS pixels. Allow for conversion roundoff at an exact minimum.
    if (actual + 1e-6 < minimum * 96) issues.push(`${label} margin must be at least ${minimum} in.`);
  }
  return { pages, issues };
}
