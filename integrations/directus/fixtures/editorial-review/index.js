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
  parseHTML: () => [{ tag: 'aside[data-editorial-callout]' }],
  renderHTML: () => ['aside', { 'data-editorial-callout': 'review' }, 0],
});

export default defineRichText({
  id: 'editorial-review',
  name: 'Editorial review',
  extensions: [editorialCheck, editorialCallout],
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
