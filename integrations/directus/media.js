import { isSafeURL } from '../../src/index';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { insertStandaloneBlock } from './horizontal-rule';

const isDimension = value => value === null || (Number.isInteger(value) && value >= 0);
export function isMediaSource(value) {
  if (!isSafeURL(value)) return false;
  try { return ['https:', 'http:'].includes(new URL(value, 'https://directus.invalid/').protocol); }
  catch { return false; }
}

export const mediaNode = {
  group: 'block', atom: true, selectable: true,
  attrs: {
    tag: { validate: value => value === 'audio' || value === 'video' },
    src: { validate: isMediaSource },
    type: { default: null, validate: value => value === null || typeof value === 'string' },
    width: { default: null, validate: isDimension }, height: { default: null, validate: isDimension },
    controls: { default: true, validate: value => typeof value === 'boolean' },
    loop: { default: false, validate: value => typeof value === 'boolean' },
  },
  parseDOM: ['audio', 'video'].map(tag => ({
    tag: tag + ':has(> source[src]:only-child)', priority: 70,
    getAttrs: el => {
      const source = el.firstElementChild;
      const src = source.getAttribute('src');
      if (!isMediaSource(src)) return false;
      const dimension = name => el.hasAttribute(name) ? Number(el.getAttribute(name)) : null;
      return { tag, src, type: source.getAttribute('type'), width: dimension('width'), height: dimension('height'),
        controls: el.hasAttribute('controls'), loop: el.hasAttribute('loop') };
    },
  })),
  toDOM: ({attrs}) => [attrs.tag, {width:attrs.width, height:attrs.height, loop:attrs.loop ? '' : null,
    controls:attrs.controls ? '' : null}, ['source', {src:attrs.src, type:attrs.type}]],
};

export function mediaTarget(editor) {
  if (!editor?.editable) return null;
  const { doc, selection } = editor.state;
  if (selection.kind === 'node') {
    const path = selection.nodePath;
    const node = getNodeAtPath(doc, path);
    return node.type.name === 'directus_media' ? { doc, path, attrs:node.attrs } : null;
  }
  return selection.kind === 'text' ? { doc, selection } : null;
}

export function saveMedia(editor, target, attrs) {
  if (!editor?.editable || editor.state.doc !== target.doc || !isMediaSource(attrs.src) ||
      !isDimension(attrs.width) || !isDimension(attrs.height)) return false;
  const node = editor.state.schema.node('directus_media', attrs);
  if (target.path) return editor.dispatch(editor.createTransaction().setNodeAttrs(target.path, node.attrs));
  return editor.runCommandBatch(() => {
    editor.dispatch(editor.createTransaction().setSelection(target.selection));
    return insertStandaloneBlock(editor, node);
  });
}
