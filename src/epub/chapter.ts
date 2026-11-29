import type { NodeSpec } from '../core/schema';
import { defineExtension } from '../extensions/extension';

export const chapterAttribute = 'data-fountain-epub-chapter';
export const chapterNode = 'epub_chapter';
const text = (max: number) => ({ default: '', validate: (value: unknown) => typeof value === 'string'
  && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value) });

const chapter: NodeSpec = {
  group: 'block',
  content: 'block*',
  attrs: {
    title: text(512),
    language: text(64),
    direction: { default: '', validate: value => ['', 'ltr', 'rtl', 'auto'].includes(String(value)) },
  },
  parseHTML: [{
    tag: `section[${chapterAttribute}]`,
    getAttrs: element => ({ title: element.getAttribute(chapterAttribute) ?? '',
      language: element.getAttribute('lang') ?? '', direction: element.getAttribute('dir') ?? '' }),
  }],
  toDOM: node => ['section', {
    [chapterAttribute]: String(node.attrs.title),
    'aria-label': node.attrs.title || 'EPUB chapter',
    ...(node.attrs.language ? { lang: node.attrs.language } : {}),
    ...(node.attrs.direction ? { dir: node.attrs.direction } : {}),
  }, 0],
};

/** Store EPUB spine boundaries as editable, serializable document nodes. */
export const EPUBChapterExtension = defineExtension({ name: 'epub-chapters', nodes: { [chapterNode]: chapter } });
