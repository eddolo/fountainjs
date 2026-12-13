import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditor, composeExtensions, CoreExtension, HTMLAnchorExtension } from 'fountainjs-editor';
import { FountainEditor, Navigator, type FountainEditorHandle } from 'fountainjs-editor/react';

function example(name: string) {
  const heading = { type: 'heading', content: [{ type: 'text', text: 'Notes' }] };
  const ref = createRef<FountainEditorHandle>();
  const { schema } = composeExtensions([CoreExtension, HTMLAnchorExtension]);
  const editor = createEditor({ schema, content: { type: 'doc', content: [
    heading,
    ...Array.from({ length: 25 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Details' }] })),
    { ...heading, content: [{ type: 'html_anchor', attrs: { id: name.split(' ')[0] } }, ...heading.content] },
  ] } });
  return <section aria-label={name}>
    <Navigator editor={editor} />
    <button onClick={() => ref.current?.focus()}>Resume writing</button>
    <div style={{ height: 150, overflow: 'auto' }}>
      <FountainEditor ref={ref} editor={editor} ariaLabel={name + ' text'} />
    </div>
  </section>;
}

const host = document.createElement('div');
document.body.prepend(host);
createRoot(host).render(<>{example('First draft')}{example('Second draft')}</>);
