export function indentDeclarations(start: string, end: string, direction?: string, priority = '!important') {
  const logical = 'margin-inline-start:' + start + priority + ';margin-inline-end:' + end + priority;
  if (direction === 'auto') return logical;
  const [left, right] = direction === 'rtl' ? [end, start] : [start, end];
  return 'margin-left:' + left + priority + ';margin-right:' + right + priority + ';' + logical;
}

// Recognize the declaration sequence written by both Studio export paths.
// Keep publisher declarations outside the sequence byte-for-byte intact.
export function refreshIndents(css: string, direction?: string) {
  return css.replace(
    /(^|["';])(?:margin-left:-?[0-9.]+pt(?:!important)?;margin-right:-?[0-9.]+pt(?:!important)?;)?margin-inline-start:(-?[0-9.]+pt)(!important|);margin-inline-end:(-?[0-9.]+pt)\3(?=[;"']|$)/g,
    (_, prefix, start, priority, end) => prefix + indentDeclarations(start, end, direction, priority),
  );
}

export function addReaderMargins(page: Document) {
  for (const node of page.querySelectorAll('[data-fountain-paragraph-layout][style]')) {
    const direction = node.closest('[dir]')?.getAttribute('dir')?.toLowerCase();
    const style = node.getAttribute('style')!;
    const css = refreshIndents(style, direction).replace(
      /(^|;)margin-block-(start|end):([0-9.]+pt)(?=;|$)/g,
      (rule, prefix, edge, length) => prefix + (edge === 'start' ? 'margin-top:' : 'margin-bottom:') + length + ';' + rule.slice(prefix.length),
    );
    if (css !== style) node.setAttribute('style', css);
  }
}
