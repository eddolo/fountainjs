import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StarterKit, composeExtensions, createBubbleMenuExtension, createFloatingMenuExtension, setBlockType, toggleMark, type FountainMenuService } from 'fountainjs-editor';
import { FountainBubbleMenu, FountainEditor, FountainFloatingMenu, useFountain, type FountainEditorHandle } from 'fountainjs-editor/react';
import editorStyles from 'fountainjs-editor/styles.css?inline';

const kit = composeExtensions([...StarterKit.extensions, createBubbleMenuExtension(), createFloatingMenuExtension()]);

function EmbeddedEditor() {
  const editor = useFountain({ schema: kit.schema, plugins: kit.plugins, content: {
    type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Review this plan' }] }],
  } });
  const view = useRef<FountainEditorHandle>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useEffect(() => setAnchor(view.current?.view?.dom ?? null), [editor]);
  return <>
    <button type="button">Other work</button>
    <FountainEditor editor={editor} ariaLabel="Embedded document" ref={view} />
    <FountainBubbleMenu editor={editor} service={kit.services.bubbleMenu as FountainMenuService} anchorElement={anchor}>
      <button type="button" onClick={() => toggleMark(editor, 'strong')}>Bold selection</button>
      <button type="button" onClick={() => toggleMark(editor, 'em')}>Italic selection</button>
    </FountainBubbleMenu>
    <FountainFloatingMenu editor={editor} service={kit.services.floatingMenu as FountainMenuService} anchorElement={anchor}>
      <button type="button" onClick={() => setBlockType(editor, 'heading', { level: 2 })}>Use heading</button>
    </FountainFloatingMenu>
  </>;
}

const host = document.querySelector<HTMLElement>('#host')!;
let surface: ShadowRoot | HTMLElement;
if (location.search === '?frame') {
  const frame = document.createElement('iframe');
  frame.title = 'Embedded editor host';
  frame.width = '280';
  frame.height = '300';
  host.append(frame);
  surface = frame.contentDocument!.body;
} else {
  surface = host.attachShadow({ mode: 'open' });
}
const styles = surface.ownerDocument.createElement('style');
styles.textContent = editorStyles + `
  .fountain-editor { padding: 12px; margin: 42px 0 0 118px; min-height: 290px; background: #f7f6ff; }
  .fountain-context-menu button { white-space: nowrap; }
`;
const mount = surface.ownerDocument.createElement('div');
surface.append(styles, mount);
createRoot(mount).render(<EmbeddedEditor />);
