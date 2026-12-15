import { StarterKit, composeExtensions } from 'fountainjs-editor';
import { createStableNodeIdsExtension } from 'fountainjs-editor/node-ids';
import { defineStructuredAttribute } from 'fountainjs-editor/structured-attributes';
import { createYjsCollaborationExtension, type YjsCollaborationExtensionOptions } from 'fountainjs-editor/yjs';

const layout = defineStructuredAttribute({
  nodeType: 'paragraph', attribute: 'layout', root: 'object',
  atomicGroups: [
    ['firstLineIndent', 'hangingIndent'],
    ['lineHeight', 'lineHeightRule', 'lineHeightUnit'],
  ],
});

export function sharedParagraphs(options: Omit<YjsCollaborationExtensionOptions, 'structuredAttributes'>) {
  const kit = composeExtensions([
    ...StarterKit.extensions.filter(extension => extension.name !== 'history'),
    // Repair split and copied IDs before sending the edit to the peer.
    createStableNodeIdsExtension({
      types: ['paragraph'], generateId: () => 'p-' + crypto.randomUUID(),
    }),
    createYjsCollaborationExtension({
      ...options, structuredAttributes: { definitions: [layout] },
    }),
  ]);

  // Imported HTML can include paragraphs without any layout settings.
  const { nodes } = kit.schema;
  const paragraph = nodes.paragraph;
  const attrs = {
    ...paragraph.attrs,
    layout: { ...paragraph.attrs!.layout, default: Object.freeze({ unit: 'pt' }) },
  };
  return {
    schema: { ...kit.schema, nodes: { ...nodes, paragraph: { ...paragraph, attrs } } },
    plugins: kit.plugins,
  };
}
