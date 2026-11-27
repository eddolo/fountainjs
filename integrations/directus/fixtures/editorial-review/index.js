import { defineRichText } from '@directus/extensions-sdk';
import { Mark } from '@tiptap/core';

const editorialCheck = Mark.create({
  name: 'editorialCheck',
  priority: 200,
  parseHTML: () => [{ tag: 'span[data-editorial-check]' }],
  renderHTML: () => ['span', { 'data-editorial-check': '' }, 0],
});

export default defineRichText({
  id: 'editorial-review',
  name: 'Editorial review',
  extensions: [editorialCheck],
  buttons: [{
    key: 'checked',
    label: 'Editorial check',
    icon: 'fact_check',
    command: editor => editor.chain().focus().toggleMark('editorialCheck').run(),
    isActive: editor => editor.isActive('editorialCheck'),
  }],
});
