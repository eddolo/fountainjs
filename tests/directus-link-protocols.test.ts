// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Schema, StarterKit, isSafeLinkHref, isSafeURL } from '../src';
import { renderDOMOutputSpec } from '../src/core/exporters/html-exporter';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { createDirectusLink, fieldLinkProtocols } from '../integrations/directus/links.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { createImageNodes } from '../integrations/directus/images.js';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { inspectFieldHTML, serializeField } from '../integrations/directus/field-html.js';

function field(raw: unknown) {
  const protocols = fieldLinkProtocols(raw);
  return new Schema({ nodes: { ...StarterKit.schema.nodes, ...createImageNodes(protocols) },
    marks: { ...StarterKit.schema.marks, link: createDirectusLink(protocols) } });
}

it('round-trips configured anchor schemes on formatted text, inline images and figure images', () => {
  const configured = field([' Issue:// ', 'issue', 1]);
  const source = '<p><a href="issue:42"><strong>Review</strong></a> <a href="issue:43"><img src="/diagram.png" alt="Plan"></a></p>'
    + '<figure><a href="issue:44"><img src="/cover.png" alt="Cover"></a><figcaption>Cover</figcaption></figure>';
  const result = inspectFieldHTML(source, configured);
  expect(result.exact).toBe(true);
  expect(serializeField(configured.nodeFromJSON(result.doc.toJSON()))).toBe(source);
  const ordinary = field([]);
  expect(inspectFieldHTML(source, ordinary).exact).toBe(false);
  expect(() => ordinary.nodeFromJSON(result.doc.toJSON())).toThrow();
});

it('keeps protocol opt-ins on anchor destinations and retains built-in URL validation', () => {
  expect(fieldLinkProtocols([' Issue:// ', 'issue:', '1bad', 'bad tag'])).toEqual(['issue']);
  const protocols = ['issue', 'data', 'file', 'javascript', 'https'];
  expect(isSafeLinkHref('Issue:42', protocols)).toBe(true);
  expect(isSafeURL('issue:42')).toBe(false);
  for (const url of ['data:,hello', 'file:///tmp/a', 'javascript:', 'https:missing-host', 'issue:a\nb']) {
    expect(isSafeLinkHref(url, protocols)).toBe(false);
  }
  expect(renderDOMOutputSpec(['a', { href: 'issue:42' }, ['img', { src: 'issue:43' }]], '', protocols))
    .toBe('<a href="issue:42"><img></a>');
  expect(renderDOMOutputSpec(['div', { href: 'issue:42' }], '', protocols)).toBe('<div></div>');
});
