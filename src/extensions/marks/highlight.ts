import { styleValidator } from './style-validator';
import type { MarkSpec } from '../../core';
import { normalizeTextStyleColor } from '../../text-style/values';

export const highlight: MarkSpec = {
  attrs: { color: { default: '#fff3a3', validate: styleValidator(normalizeTextStyleColor) } },
  toDOM: (mark) => ['mark', { style: `background-color:${String(mark.attrs.color)};color:inherit` }, 0],
};
