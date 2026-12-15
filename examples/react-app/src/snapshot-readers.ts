import { composeExtensions, CoreExtension, createEditor, getCollaborationState, type NodeJSON } from 'fountainjs-editor';
import { createYjsCollaborationExtension, openTrustedYjsSnapshotV1 } from 'fountainjs-editor/yjs';
import * as Y from 'yjs';

export function connect(document: Y.Doc, content?: NodeJSON, changed?: () => void) {
  const kit = composeExtensions([CoreExtension, createYjsCollaborationExtension({
    document, user: { id: 'writer', name: 'Writer', color: '#5034bb' },
  })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content,
    onUpdate: (_, transaction) => { if (transaction.docChanged) changed?.(); } });
  if (getCollaborationState(editor)?.status !== 'connected') {
    editor.destroy();
    throw Error('Could not connect to the local room.');
  }
  return editor;
}

export type Check = { bytes: Uint8Array; expected: string; trustedFirst: boolean };

export type Sample = 'Plain text' | 'Bold text' | 'Mixed formatting';

function paragraph(sample: Sample, number: number): NodeJSON {
  const text = 'Paragraph ' + number;
  const bold = { type: 'text', text, marks: [{ type: 'strong' }] };
  const content = sample === 'Mixed formatting' ? [
    bold, { type: 'text', text: ' — Review the ' },
    { type: 'text', text: 'revised draft', marks: [{ type: 'em' }] },
    { type: 'text', text: ' before sharing.' },
  ] : [sample === 'Bold text' ? bold : { type: 'text', text }];
  return { type: 'paragraph', content };
}

export function seedSnapshot(sample: Sample) {
  const writer = new Y.Doc();
  try {
    const editor = connect(writer, { type: 'doc', content: Array.from({ length: 5000 }, (_, i) => paragraph(sample, i + 1)) });
    try { return Y.encodeStateAsUpdate(writer); }
    finally { editor.destroy(); }
  } finally { writer.destroy(); }
}

export function checkSnapshot({ bytes, expected, trustedFirst }: Check) {
  function read(trusted: boolean) {
    const start = performance.now();
    // The writer may still need deleted items for Undo. Both disposable
    // readers must retain them for a byte-for-byte comparison.
    const document = trusted ? openTrustedYjsSnapshotV1(bytes, { gc: false }) : new Y.Doc({ gc: false });
    let reader: ReturnType<typeof connect> | undefined;
    try {
      if (!trusted) Y.applyUpdate(document, bytes);
      const loaded = performance.now();
      reader = connect(document);
      const ready = performance.now();
      const replay = Y.encodeStateAsUpdate(document);
      if (JSON.stringify(reader.getJSON()) !== expected || replay.length !== bytes.length ||
          !bytes.every((value, i) => replay[i] === value)) {
        throw Error('The reopened document or saved bytes differed. Your editor is still open.');
      }
      return { replay: loaded - start, setup: ready - loaded, total: ready - start };
    } finally { reader?.destroy(); document.destroy(); }
  }
  const [trusted, stock] = trustedFirst ? [read(true), read(false)] : [read(false), read(true)];
  return { stock, trusted };
}
