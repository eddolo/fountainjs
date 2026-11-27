export const tableLegacyNames = new Set(['border', 'cellpadding', 'cellspacing', 'width', 'height', 'align', 'bgcolor', 'summary', 'frame', 'rules']);
export const rowLegacyNames = new Set(['align', 'valign', 'bgcolor', 'height']);
export const cellLegacyNames = new Set(['align', 'valign', 'bgcolor', 'width', 'height', 'nowrap', 'scope', 'abbr', 'headers']);
export const frameLegacyNames = new Set(['frameborder', 'allow', 'allowfullscreen', 'scrolling', 'marginwidth', 'marginheight']);

export function legacyAttribute(names) {
  return { default: undefined, validate: value => value === undefined
    || (value && typeof value === 'object' && !Array.isArray(value)
      && Object.entries(value).every(([name, text]) => names.has(name) && typeof text === 'string')) };
}

export function readLegacyAttributes(element, names) {
  const entries = Array.from(element.attributes, ({ name, value }) => [name, value])
    .filter(([name]) => names.has(name));
  return entries.length ? { directusLegacyAttrs: Object.fromEntries(entries) } : {};
}
