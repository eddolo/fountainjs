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

// Compact chapters may carry layout in the CSS alone. Share repeated
// vertical and symmetric margins, which are independent of direction.
// Unequal indents stay inline for later direction changes.
export const readerMarginMarker = 'data-fountain-reader-margins';

export function addReaderMargins(page: Document) {
  const rules = new Map<string, string>();
  const occupied = new Set(Array.from(page.querySelectorAll('[class]')).flatMap(node => Array.from(node.classList)));
  let next = 0;
  for (const node of page.querySelectorAll('p[style],h1[style],h2[style],h3[style],h4[style],h5[style],h6[style]')) {
    const direction = node.closest('[dir]')?.getAttribute('dir')?.toLowerCase();
    const style = node.getAttribute('style')!;
    if (!style.includes('margin-block-') && !style.includes('margin-inline-')) continue;
    page.documentElement.setAttribute(readerMarginMarker, 'true');
    const css = refreshIndents(style, direction).replace(
      /(^|;)margin-block-(start|end):([0-9.]+pt)(?=;|$)/g,
      (rule, prefix, edge, length) => prefix + (edge === 'start' ? 'margin-top:' : 'margin-bottom:') + length + ';' + rule.slice(prefix.length),
    );
    if (node.hasAttribute('data-fountain-paragraph-layout')) {
      if (css !== style) node.setAttribute('style', css);
      continue;
    }
    const symmetric = /(?:^|;)margin-left:(-?[0-9.]+pt);margin-right:\1(?:;|$)/.test(css);
    const shared: string[] = [], inline: string[] = [];
    for (const declaration of css.split(';')) {
      const vertical = /^margin-(top|bottom|block-start|block-end):[0-9.]+pt$/.test(declaration);
      const horizontal = symmetric && /^margin-(left|right|inline-start|inline-end):-?[0-9.]+pt$/.test(declaration);
      (vertical || horizontal ? shared : inline).push(declaration);
    }
    const key = shared.join(';');
    if (key && !rules.has(key) && rules.size < 512) {
      while (occupied.has('fjm' + next)) next++;
      rules.set(key, 'fjm' + next++);
    }
    const name = rules.get(key);
    if (name) node.classList.add(name);
    node.setAttribute('style', name ? inline.join(';') : css);
  }
  if (rules.size) {
    const sheet = page.createElementNS(page.documentElement.namespaceURI, 'style');
    sheet.textContent = Array.from(rules, ([css, name]) => '.' + name + '{' + css + '}').join('\n');
    page.getElementsByTagName('head')[0].append(sheet);
  }
}
