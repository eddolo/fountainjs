import { defineRichText } from '@directus/extensions-sdk';
import { Mark, Node } from '@tiptap/core';

const editorialCheck = Mark.create({
  name: 'editorialCheck',
  priority: 200,
  parseHTML: () => [{ tag: 'span[data-editorial-check]' }],
  renderHTML: () => ['span', { 'data-editorial-check': '' }, 0],
});

const editorialCallout = Node.create({
  name: 'editorialCallout',
  group: 'block',
  content: 'block+',
  defining: true,
  addOptions: () => ({ calloutKind: 'review' }),
  addAttributes() {
    return {
      'data-editorial-callout': {
        default: this.options.calloutKind,
        parseHTML: el => el.getAttribute('data-editorial-callout'),
      },
    };
  },
  parseHTML: () => [{ tag: 'aside[data-editorial-callout]' }],
  renderHTML: ({ HTMLAttributes }) => ['aside', HTMLAttributes, 0],
});

export default defineRichText({
  id: 'editorial-review',
  name: 'Editorial review',
  options: [{ field: 'calloutKind', name: 'Callout kind', type: 'string', schema: { default_value: 'review' },
    meta: { interface: 'input' } }],
  extensions: ({ calloutKind }) => [editorialCheck, editorialCallout.configure({ calloutKind })],
  buttons: [{
    key: 'checked',
    label: 'Editorial check',
    icon: 'fact_check',
    command: editor => editor.chain().focus().toggleMark('editorialCheck').run(),
    isActive: editor => editor.isActive('editorialCheck'),
  }, {
    key: 'callout',
    label: 'Review callout',
    icon: 'campaign',
    command: editor => editor.chain().focus().toggleWrap('editorialCallout').run(),
    isActive: editor => editor.isActive('editorialCallout'),
  }],
});
