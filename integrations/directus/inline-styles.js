import { normalizeFontFamily, normalizeFontSize, normalizeTextStyleColor } from '../../src/text-style/values';

function validInlineStyle(value) {
  return typeof value === 'string' && value.length <= 8192
    && !/[<>\\@{}\u0000-\u001f]|\/\*|(?:url|image|image-set|expression|var|attr)\s*\(|-moz-binding|behavior\s*:|(?:^|;)\s*--/i.test(value);
}

export const inlineStyle = { default: undefined, validate: value => value === undefined || validInlineStyle(value) };
export function readContainerStyle(element) {
  const source = element.getAttribute('style');
  return validInlineStyle(source) ? element.style.cssText || undefined : undefined;
}
const alignmentNames = ['left', 'center', 'right', 'justify'];
const hasMarkStyle = (property, value, style) => {
  if (property === 'font-weight') return value === 'bold' || value === 'bolder' || Number(value) >= 500;
  if (property === 'font-style') return value === 'italic';
  if (property === 'text-decoration' || property === 'text-decoration-line') return /underline|line-through/.test(value);
  if (property === 'color') return !!normalizeTextStyleColor(value);
  if (property === 'background-color' || property === 'background') return !!normalizeTextStyleColor(style.backgroundColor);
  if (property === 'font-family') return !!normalizeFontFamily(value);
  if (property === 'font-size') return !!normalizeFontSize(value);
  if (property === 'font') return style.fontStyle === 'italic' || hasMarkStyle('font-weight', style.fontWeight, style)
    || normalizeFontFamily(style.fontFamily) || normalizeFontSize(style.fontSize);
  return false;
};

export function readResidualStyle(element, ownAlignment = false) {
  const source = element.getAttribute('style');
  if (!validInlineStyle(source)) return;
  const style = element.style;
  // Keep CSSOM's shorthand serialization, including white-space in Chromium.
  // Enumerating individual declarations can expand it into browser-specific
  // longhands even when the editor owns none of those properties.
  const residual = element.ownerDocument.createElement('span').style;
  residual.cssText = style.cssText;
  for (const property of Array.from(style)) {
    const value = style.getPropertyValue(property);
    if ((ownAlignment && property === 'text-align' && alignmentNames.includes(value))
      || hasMarkStyle(property, value, style)) residual.removeProperty(property);
  }
  return residual.cssText || undefined;
}

const containerTypes = ['blockquote', 'bullet_list', 'ordered_list', 'list_item'];
export function withStyledContainers(nodes) {
  return Object.fromEntries(containerTypes.map(name => {
    const spec = nodes[name];
    return [name, {
      ...spec,
      attrs: { ...spec.attrs, directusInlineStyle: inlineStyle },
      readContainerDOMAttributes: element => ({ directusInlineStyle: readResidualStyle(element) }),
      toDOM(node, context) {
        const rendered = spec.toDOM(node, context);
        if (!node.attrs.directusInlineStyle) return rendered;
        const [tag, attrs, ...content] = rendered;
        return attrs && typeof attrs === 'object'
          ? [tag, addInlineStyle(attrs, node.attrs.directusInlineStyle), ...content]
          : [tag, addInlineStyle({}, node.attrs.directusInlineStyle), attrs, ...content];
      },
    }];
  }));
}

export function addInlineStyle(attrs, residual) {
  if (!residual || !validInlineStyle(residual)) return attrs;
  const owned = attrs.style?.trim();
  return { ...attrs, style: [owned && (owned.endsWith(';') ? owned : owned + ';'), residual].filter(Boolean).join(' ') };
}

export function withStyledTextBlock(spec, type) {
  const tags = type === 'heading' ? ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] : ['p'];
  return {
    ...spec,
    attrs: { ...spec.attrs, directusInlineStyle: inlineStyle },
    parseDOM: [
      { tag: tags.map(tag => tag + '[style]').join(','), priority: 120, getAttrs(element) {
        if (!validInlineStyle(element.getAttribute('style'))) return false;
        const bare = element.cloneNode(false);
        const align = element.style.textAlign;
        const ownsAlignment = alignmentNames.includes(align);
        if (ownsAlignment) bare.setAttribute('style', 'text-align: ' + align + ';');
        else bare.removeAttribute('style');
        let base;
        for (const rule of spec.parseDOM ?? []) {
          if (!bare.matches(rule.tag)) continue;
          const parsed = rule.getAttrs?.(bare) ?? {};
          if (parsed !== false) { base = parsed; break; }
        }
        if (!base && bare.attributes.length) return false;
        return { ...(type === 'heading' && { level: Number(element.localName[1]) }),
          ...base, directusInlineStyle: readResidualStyle(element, true) };
      } },
      ...(spec.parseDOM ?? []),
    ],
    toDOM(...args) {
      const [tag, attrs, ...content] = spec.toDOM(...args);
      return [tag, addInlineStyle(attrs, args[0].attrs.directusInlineStyle), ...content];
    },
  };
}

export const residualStyleMark = {
  attrs: { css: { validate: validInlineStyle } },
  parseDOM: [{ tag: 'span[style]', getAttrs(element) {
    const css = readResidualStyle(element);
    return css ? { css } : false;
  } }],
  toDOM: mark => ['span', { style: mark.attrs.css }, 0],
};

const semanticTags = { strong: 'strong,b', em: 'em,i', underline: 'u', strike: 's,del', link: 'a[href]' };
export function withInlineStyleMarks(marks) {
  const styledMarks = Object.fromEntries(Object.entries(semanticTags).map(([name, tags]) => {
    const spec = marks[name];
    const styleRule = {
      tag: ':is(' + tags + ')[style]', priority: 110,
      getAttrs(element) {
        const css = readResidualStyle(element);
        if (!css) return false;
        const rule = spec.parseDOM?.find(candidate => element.matches(candidate.tag));
        const attrs = rule?.getAttrs?.(element) ?? {};
        return attrs === false ? false : { ...attrs, directusInlineStyle: css };
      },
    };
    const decorate = render => mark => {
      const rendered = render(mark);
      if (!mark.attrs.directusInlineStyle) return rendered;
      const [tag, attributes, ...content] = rendered;
      return typeof attributes === 'object'
        ? [tag, { ...addInlineStyle({}, mark.attrs.directusInlineStyle), ...attributes }, ...content]
        : [tag, addInlineStyle({}, mark.attrs.directusInlineStyle), attributes, ...content];
    };
    return [name, { ...spec, attrs: { ...spec.attrs, directusInlineStyle: inlineStyle },
      parseDOM: [styleRule, ...(spec.parseDOM ?? [])],
      toDOM: decorate(spec.toDOM), toHTML: decorate(spec.toHTML ?? spec.toDOM) }];
  }));
  // Directus has no commands for these properties. Their original declaration
  // belongs to the paragraph/heading or residual span, not a new inner mark.
  for (const name of ['letter_spacing', 'line_height']) {
    if (marks[name]) styledMarks[name] = { ...marks[name], parseHTML: [], parseDOM: [] };
  }
  return { ...styledMarks, directus_residual_style: residualStyleMark };
}

const styleNames = new Set(['type', 'media', 'class', 'id', 'title', 'lang']);
const safeStyleAttributes = value => value && typeof value === 'object' && !Array.isArray(value)
  && Object.entries(value).every(([name, text]) => styleNames.has(name) && typeof text === 'string');
const safeStylesheet = value => typeof value === 'string' && value.length <= 1_000_000 && !/<\/style|\u0000/i.test(value);

export const styleTagNode = {
  group: 'block', atom: true, selectable: true,
  attrs: { css: { validate: safeStylesheet }, html: { default: {}, validate: safeStyleAttributes } },
  parseDOM: [{ tag: 'style', getAttrs(element) {
    const html = Object.fromEntries(Array.from(element.attributes, ({ name, value }) => [name, value]));
    return safeStyleAttributes(html) ? { css: element.textContent, html } : false;
  } }],
  toDOM: node => ['div', { class: 'fountain-directus-stylesheet', contenteditable: 'false' }, ['pre', node.attrs.css]],
};

export function writeStyleTag(node) {
  const { css, html } = node.attrs;
  if (!safeStylesheet(css) || !safeStyleAttributes(html)) return '';
  const element = document.createElement('style');
  for (const [name, value] of Object.entries(html)) element.setAttribute(name, value);
  element.textContent = css;
  return element.outerHTML;
}
