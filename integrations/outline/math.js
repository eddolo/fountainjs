import katex from 'katex';
import { createKaTeXRenderer, createMathExtension } from '../../src/extensions/math';

export const outlineMath = createMathExtension({
  renderer: createKaTeXRenderer(katex, { maxExpand: 1000, maxSize: 20 }),
  inputRules: false,
  pasteRules: false,
}).nodes;

export const isOutlineMath = node => ['inline_math', 'math_block'].includes(node?.type.name);
