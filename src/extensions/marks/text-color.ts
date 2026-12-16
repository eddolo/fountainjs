import { styleValidator } from './style-validator';
import type { MarkSpec } from '../../core';
import { stableAttribute } from '../../core/schema/attributes';
import { normalizeTextStyleColor } from '../../text-style/values';

export const textColor: MarkSpec = {
  attrs: { color: stableAttribute({ default: '#171923', validate: styleValidator(normalizeTextStyleColor) }) },
  toDOM: (mark) => ['span', { style: `color:${String(mark.attrs.color)}` }, 0],
};
