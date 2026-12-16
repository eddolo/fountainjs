import { JSONExporter, type Node, type NodeJSON } from 'fountainjs-editor';

interface Snapshot { doc: Node; body: NodeJSON }

export function manuscriptLength(doc: Node) {
  let length = doc.childCount;
  const tail = doc.content.at(-1);
  if (tail?.type.name === 'paragraph' && !tail.textContent) {
    // The exporter knows whether the final blank is an editor-only caret.
    const probe: NodeJSON = JSON.parse(JSONExporter.export(doc.copy([tail]), 0, { omitTrailingCaret: true }));
    if (!probe.content?.length) length--;
  }
  return length;
}

export function manuscriptBody(doc: Node, previous?: Snapshot): NodeJSON {
  const length = manuscriptLength(doc);
  if (!previous) return length === doc.childCount ? doc.toJSON() : doc.copy(doc.content.slice(0, length)).toJSON();

  // Keep the root's current metadata. Match immutable blocks at both ends
  // so inserting or removing a paragraph can reuse the shifted suffix.
  const body = doc.copy([]).toJSON();
  if (!length) return body;
  const old = previous.body.content ?? [];
  let prefix = 0, suffix = 0;
  const limit = Math.min(old.length, length);
  while (prefix < limit && previous.doc.content[prefix] === doc.content[prefix]) prefix++;
  while (suffix < limit - prefix &&
    previous.doc.content[old.length - suffix - 1] === doc.content[length - suffix - 1]) suffix++;
  const blocks = old.slice(0, prefix);
  for (let i = prefix; i < length - suffix; i++) blocks.push(doc.content[i].toJSON());
  for (let i = old.length - suffix; i < old.length; i++) blocks.push(old[i]);
  body.content = blocks;
  return body;
}

// One snapshot per active subscription. Studio treats draft bodies as
// immutable and replaces them on edits. Never cache a public Node.toJSON().
export function manuscriptWriter() {
  let previous: Snapshot | undefined;
  return (doc: Node) => {
    const body = manuscriptBody(doc, previous);
    previous = { doc, body };
    return body;
  };
}
