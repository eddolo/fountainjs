import { scanInvisibleCharacters, type TextIntegrityReport } from '../integrity';

export function visibleText(report: TextIntegrityReport): string {
  // Escape literal delimiters so a typed marker stays distinct from a finding.
  const literal = (text: string) => text.replaceAll('⟦', '⟦⟦').replaceAll('⟧', '⟧⟧');
  let text = report.text, findings = report.invisibleCharacters, result = '';
  while (findings.length) {
    let start = 0;
    for (const finding of findings) {
      result += literal(text.slice(start, finding.index));
      const code = finding.codePoints.join(' ');
      const label = finding.marker.includes(code) ? finding.marker : code + ' ' + finding.marker;
      result += finding.kind === 'space' ? '·' : '⟦' + label + '⟧';
      if (finding.kind === 'line-feed' || finding.kind === 'crlf') result += '\n';
      start = finding.index + finding.length;
    }
    text = text.slice(start);
    // A capped findings list must never let raw direction overrides through.
    if (!report.truncated || !text) break;
    findings = scanInvisibleCharacters(text);
  }
  return result + literal(text) || '⟦empty⟧';
}
