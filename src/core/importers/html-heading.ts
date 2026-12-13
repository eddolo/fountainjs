import type { Attributes, Node, Schema } from '../schema';

// Some XHTML publishers put a thematic rule *inside* the heading. Rules
// are block nodes, so an inline-only walk silently loses them. Keep the
// heading attributes on each run without turning indentation into a heading.
export function headingWithRules<T, E extends T>(
  children: ArrayLike<T>, schema: Schema, attrs: Attributes,
  isRule: (child: T) => child is E, inline: (run: T[]) => Node[], block: (rule: E) => Node[],
): Node[] | undefined {
  if (!schema.nodes.horizontal_rule) return;
  let start = 0;
  const result: Node[] = [];
  function flush(end: number) {
    if (end === start) return;
    const content = inline(Array.prototype.slice.call(children, start, end));
    if (content.some(node => !node.isText || node.marks.length || /[^\t\n\f\r ]/.test(node.text ?? ''))) {
      result.push(schema.node('heading', attrs, content));
    }
  }
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (!isRule(child)) continue;
    flush(i);
    result.push(...block(child));
    start = i + 1;
  }
  if (!start) return;
  flush(children.length);
  return result;
}
