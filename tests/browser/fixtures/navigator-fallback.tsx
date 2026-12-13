import { createRoot } from 'react-dom/client';
import { createEditor, CoreSchemaSpec } from 'fountainjs-editor';
import { FountainEditor, Navigator } from 'fountainjs-editor/react';

function example(name: string) {
  const heading = { type: 'heading', content: [{ type: 'text', text: 'Notes' }] };
  const editor = createEditor({ schema: CoreSchemaSpec, content: { type: 'doc', content: [
    heading,
    ...Array.from({ length: 25 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Details' }] })),
    heading,
  ] } });
  return <section aria-label={name}>
    <Navigator editor={editor} />
    <div style={{ height: 150, overflow: 'auto' }}>
      <FountainEditor editor={editor} ariaLabel={name + ' text'} />
    </div>
  </section>;
}

const host = document.createElement('div');
document.body.prepend(host);
createRoot(host).render(<>{example('First draft')}{example('Second draft')}</>);
