import { importDOCX, type DOCXReport } from 'fountainjs-editor/docx';
import { composeExtensions, Schema, type Node } from 'fountainjs-editor';
import { createTrackedChangesExtension } from 'fountainjs-editor/tracked-changes';
import { bookExtensions, schema } from './project';
import { wordImportLimits } from './word-limits';

// Studio displays unique messages and checks issue codes for revision review.
// Collapse repeated locations before structured cloning, retaining first-seen
// order and every distinct code, severity and message. The adapter stays lossless
// with respect to diagnostic locations for callers that need the full report.
export function wordImportReport(report: DOCXReport): DOCXReport {
  const seen = new Map<string, Set<string>>();
  const issues = report.issues.filter(({ code, severity, message }) => {
    const key = severity + ':' + code;
    let messages = seen.get(key);
    if (!messages) seen.set(key, messages = new Set());
    if (messages.has(message)) return false;
    messages.add(message);
    return true;
  });
  return { ...report, issues };
}

export function wordReviewSchema() {
  const review = createTrackedChangesExtension({ enabled: false, user: { id: 'studio', name: 'Book Studio' } });
  return new Schema(composeExtensions([...bookExtensions, review]).schema);
}

export function parseWord(source: Uint8Array, target = schema) {
  if (target === schema) {
    try {
      const chartSources = new WeakMap<Node, string>();
      const result = importDOCX(source, target, { ...wordImportLimits, includeChartWorkbooks: true, chartSources });
      // Worker messages cannot carry node identity. Bind the source parts to
      // their original body positions before the document crosses the boundary.
      const chartParts: [number, string][] = [];
      if (result.chartWorkbooks?.length) result.document.content.forEach((node, index) => {
        const part = chartSources.get(node);
        if (part) chartParts.push([index, part]);
      });
      return { ...result, chartParts };
    } catch {
      // Optional workbooks may exceed the media budget. Retain the ordinary
      // projection and enforce the same limits on the manuscript itself.
    }
  }
  return importDOCX(source, target, wordImportLimits);
}
