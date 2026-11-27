import { isSafeURL } from '../../src/core';

const mentionKinds = ['user', 'document', 'collection', 'group', 'issue', 'pull_request', 'project', 'url', 'date'];
const textOrNull = value => value == null || typeof value === 'string';
const title = node => (node.attrs.type === 'user' ? '@' : '') + node.attrs.label;

function mentionHref({ type, modelId, anchorId, href }) {
  if ((type === 'document' || type === 'collection') && /^[a-z0-9_-]+$/i.test(modelId)) {
    const path = (type === 'document' ? '/doc/' : '/collection/') + modelId;
    return type === 'document' && anchorId ? path + '#' + encodeURIComponent(anchorId.toWellFormed()) : path;
  }
  if (['issue', 'pull_request', 'project', 'url'].includes(type) && /^https?:\/\//i.test(href?.trim() ?? '') && isSafeURL(href))
    return href;
}

export const outlineMention = {
  group: 'inline', inline: true, atom: true, selectable: true,
  attrs: {
    type: { default: 'user', validate: value => mentionKinds.includes(value) },
    label: { required: true, validate: value => typeof value === 'string' },
    modelId: { required: true, validate: value => typeof value === 'string' },
    actorId: { default: undefined, validate: textOrNull },
    id: { default: undefined, validate: textOrNull },
    anchorId: { default: undefined, validate: textOrNull },
    href: { default: undefined, validate: textOrNull },
    unfurl: { default: undefined, validate: value => value == null || typeof value === 'object' && !Array.isArray(value) },
    display: { default: undefined, validate: textOrNull },
  },
  validate: node => !node.marks.length,
  toText: title,
  toDOM(node) {
    const href = mentionHref(node.attrs);
    return [href ? 'a' : 'span', { class: 'fountain-outline-mention', href, 'data-outline-mention-kind': node.attrs.type }, title(node)];
  },
};
