// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createEditor, EditorState, NodeSelection, Schema, Selection, StarterKit } from '../src';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { blockFormat, toggleBlockFormat } from '../integrations/directus/block-formats.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { imageNodes, imageTarget, saveImage } from '../integrations/directus/images.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { directusLink } from '../integrations/directus/links.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { mediaNode, parseMediaEmbed } from '../integrations/directus/media.js';

const schema = new Schema({ ...StarterKit.schema, marks: { ...StarterKit.schema.marks, link: directusLink },
  nodes: { ...StarterKit.schema.nodes, ...imageNodes, directus_media: mediaNode } });
const image = '<img src="/assets/key.png" alt="Key">';

it('styles the inline image reached by a text selection and leaves the adjacent one alone', () => {
  const html = '<p>A' + image + ' B ' + image + ' C</p>';
  const { doc, exact } = inspectFieldHTML(html, schema);
  expect(exact).toBe(true);
  const state = EditorState.create({ schema, doc, selection: Selection.range([0, 0], 1, [0, 2], 1) });
  const editor = createEditor({ schema: schema.spec, state });
  const format = blockFormat({ selector: 'img', attributes: { title: 'Reviewed' } });
  try {
    expect(toggleBlockFormat(editor, format)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(html.replace('<img ', '<img title="Reviewed" '));
    expect(toggleBlockFormat(editor, format)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(html);
  } finally { editor.destroy(); }
});

it('preserves metadata on all three parts of a linked figure when the image drawer edits its caption and alt text', () => {
  const html = '<figure class="plate"><a href="/notes"><img class="proof" title="Approved" src="/assets/key.png" alt="Key"></a>'
    + '<figcaption data-kind="credit">Old credit</figcaption></figure>';
  const { doc, exact } = inspectFieldHTML(html, schema);
  expect(exact).toBe(true);
  const editor = createEditor({ schema: schema.spec, state: EditorState.create({ schema, doc, selection: new NodeSelection(doc, [0, 0]) }) });
  try {
    expect(saveImage(editor, imageTarget(editor), { src: '/assets/key.png', alt: 'Legend' }, 'New credit')).toBe(true);
    const updated = serializeField(editor.state.doc);
    expect(updated).toBe(html.replace('alt="Key"', 'alt="Legend"').replace('Old credit', 'New credit'));
    expect(inspectFieldHTML(updated, schema).exact).toBe(true);
  } finally { editor.destroy(); }
});

it('retains named audio and video attributes and keeps unrepresented child tracks in source review', () => {
  for (const tag of ['audio', 'video']) {
    const html = '<' + tag + ' class="reviewed" controls=""><source src="/sample" type="' + tag + '/webm"></' + tag + '>';
    expect(inspectFieldHTML(html, schema).exact).toBe(true);
    expect(parseMediaEmbed(html).directusBlockAttrs).toEqual({ class: 'reviewed' });
    const withTrack = html.replace('</', '<track kind="captions" src="/captions.vtt"></');
    expect(parseMediaEmbed(withTrack)).toBeNull();
    expect(inspectFieldHTML(withTrack, schema).exact).toBe(false);
  }
});

it('changes a frame style independently of its embed options and reopens both existing title positions', () => {
  const original = '<iframe src="/figure" width="280" title="Original" sandbox="allow-forms"></iframe>';
  const styled = '<iframe class="reference" title="Release key" src="/figure" width="280" sandbox="allow-forms"></iframe>';
  const { exact, doc } = inspectFieldHTML(original, schema);
  expect(exact).toBe(true);
  const editor = createEditor({ schema: schema.spec, state: EditorState.create({ schema, doc, selection: new NodeSelection(doc, [0]) }) });
  const format = blockFormat({ block: 'iframe', classes: 'reference', attributes: { title: 'Release key' } });
  try {
    expect(toggleBlockFormat(editor, format)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe(styled);
    expect(inspectFieldHTML(styled, schema).exact).toBe(true);
    expect(toggleBlockFormat(editor, format)).toBe(true);
    expect(serializeField(editor.state.doc)).toBe('<iframe src="/figure" width="280" sandbox="allow-forms"></iframe>');
  } finally { editor.destroy(); }
});
