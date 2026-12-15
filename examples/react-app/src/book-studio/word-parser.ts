import { importDOCX } from 'fountainjs-editor/docx';
import { composeExtensions, Schema } from 'fountainjs-editor';
import { createTrackedChangesExtension } from 'fountainjs-editor/tracked-changes';
import { bookExtensions, schema } from './project';
import { wordImportLimits } from './word-limits';

export function wordReviewSchema() {
  const review = createTrackedChangesExtension({ enabled: false, user: { id: 'studio', name: 'Book Studio' } });
  return new Schema(composeExtensions([...bookExtensions, review]).schema);
}

export function parseWord(source: Uint8Array, target = schema) {
  if (target === schema) {
    try {
      return importDOCX(source, target, { ...wordImportLimits, includeChartWorkbooks: true });
    } catch {
      // Optional workbooks may exceed the media budget. Retain the ordinary
      // projection and enforce the same limits on the manuscript itself.
    }
  }
  return importDOCX(source, target, wordImportLimits);
}
