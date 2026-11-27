import { highlight } from '../../src/extensions/marks/highlight';
import { textColor } from '../../src/extensions/marks/text-color';
import { normalizeTextStyleColor } from '../../src/text-style/values';

export function fieldRGB(hex) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  return 'rgb(' + channels.join(', ') + ')';
}

// The field can contain earlier Fountain <mark> or compact hex spans alongside
// stock Data Studio spans. Keep the spelling on the individual mark through edits.
function fieldMark(spec, property) {
  return {
    ...spec,
    attrs: { ...spec.attrs, fieldColor: { default: null, validate: value => value === null || !!normalizeTextStyleColor(value) } },
    parseDOM: [{ tag: 'span[style]', getAttrs: el => {
      const declaration = el.getAttribute('style').split(';').map(part => part.trim())
        .find(part => part.startsWith(property + ': '));
      const fieldColor = declaration?.slice(property.length + 2);
      const color = normalizeTextStyleColor(fieldColor);
      return color ? { color, fieldColor } : false;
    } }],
    toDOM: mark => mark.attrs.fieldColor ? ['span', { style: property + ':' + mark.attrs.color }, 0] : spec.toDOM(mark),
  };
}

export const fieldColors = {
  text_color: fieldMark(textColor, 'color'),
  highlight: fieldMark(highlight, 'background-color'),
};

export function fieldColorCSS(mark) {
  if (!mark?.attrs.fieldColor) return;
  return normalizeTextStyleColor(mark.attrs.fieldColor) === mark.attrs.color ? mark.attrs.fieldColor : fieldRGB(mark.attrs.color);
}
