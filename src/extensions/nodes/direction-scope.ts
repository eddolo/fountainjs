import type { NodeSpec } from '../../core/schema';
import { isTextDirection, sharedDirectionGroupAttribute, readSharedDirectionSource } from '../../core/text-direction';

const isolatedDirection = { default: 'auto', validate: isTextDirection };

/** A neutral, shared reading-direction context. No layout or browser resolution
 * is performed by the model. Unlike independent automatic children, the whole
 * group's eligible first-strong text continues to determine its direction.
 */
export const directionScope: NodeSpec = {
  group: 'block', content: 'block+',
  attrs: { dir: isolatedDirection, directionGroup: sharedDirectionGroupAttribute },
  markdown: 'html',
  parseHTML: [{ tag: 'div[data-fountain-direction-scope]', priority: 60,
    getAttrs: element => {
      const names = element.getAttributeNames?.();
      if (!names || names.some(name => !['dir', 'data-fountain-direction-scope', 'data-fountain-direction-group', 'data-fountain-direction-origin'].includes(name))) return false;
      return readSharedDirectionSource(element) ?? { dir: element.getAttribute('dir')?.toLowerCase() ?? 'auto' };
    },
  }],
  toDOM: node => ['div', { 'data-fountain-direction-scope': '', dir: node.attrs.dir }, 0],
};

/** Keep the isolation boundary around all runs, including differently marked text. */
export const inlineDirection: NodeSpec = {
  inline: true, group: 'inline', content: 'inline*', markdown: 'html',
  attrs: { dir: isolatedDirection },
  parseHTML: [{ tag: 'bdi', getAttrs: element => {
    if (element.getAttributeNames?.().some(name => name !== 'dir')) return false;
    const dir = element.getAttribute('dir')?.toLowerCase();
    return { dir: isTextDirection(dir) ? dir : 'auto' };
  } }],
  toDOM: node => ['bdi', { dir: node.attrs.dir }, 0],
};
