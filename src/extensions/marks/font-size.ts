import type { MarkSpec } from '../../core';
import { stableAttribute } from '../../core/schema/attributes';
import { normalizeFontSize } from '../../text-style/values';

const styleRule = {
  tag: '[style]',
  getAttrs(element: { style: { fontSize?: string } }): { size: string } | false {
    const size = normalizeFontSize(element.style.fontSize);
    return size ? { size } : false;
  },
};

export const fontSize: MarkSpec = {
  attrs: {
    size: stableAttribute({
      default: '16px',
      validate: (value: unknown) => normalizeFontSize(value) === value,
    }),
  },
  parseHTML: [styleRule],
  parseDOM: [styleRule],
  toDOM: (mark) => ['span', { style: `font-size:${String(mark.attrs.size)}` }, 0],
};
