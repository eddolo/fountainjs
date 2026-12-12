import type { NodeJSON } from 'fountainjs-editor';
import type { BookSection } from './project';

export function isFootnoteDefinition(node: NodeJSON) {
  return node.type === 'footnote_definition';
}

function footnoteId(node: NodeJSON) {
  return isFootnoteDefinition(node) || node.type === 'footnote_reference' ? String(node.attrs?.id) : undefined;
}

const chapterIndex = new WeakMap<NodeJSON, { references: ReadonlySet<string>; definitions: ReadonlySet<string> }>();

export function chapterFootnotes(section: BookSection) {
  const cached = chapterIndex.get(section.body);
  if (cached) return cached;
  const references = new Set<string>(), definitions = new Set<string>();
  const visit = (node: NodeJSON) => {
    const id = footnoteId(node);
    if (id !== undefined) (isFootnoteDefinition(node) ? definitions : references).add(id);
    node.content?.forEach(visit);
  };
  visit(section.body);
  const index = { references, definitions };
  chapterIndex.set(section.body, index);
  return index;
}

export function publicationFootnoteLabels(sections: readonly BookSection[]) {
  const labels = new Map<string, string>();
  for (const section of sections) for (const id of chapterFootnotes(section).references) {
    if (!labels.has(id)) labels.set(id, String(labels.size + 1));
  }
  return labels;
}

/** Separate Word files can use the same numeric ID for unrelated notes. */
export function distinctPublicationFootnotes(sections: BookSection[], reserveFrom: readonly BookSection[] = sections): BookSection[] {
  const reserved = new Set<string>();
  const reserve = (node: NodeJSON) => {
    const id = footnoteId(node);
    if (id !== undefined) reserved.add(id);
    node.content?.forEach(reserve);
  };
  for (const section of reserveFrom) reserve(section.body);

  const seen = new Set<string>();
  let next = 1;
  return sections.map(section => {
    const local = new Set(section.body.content?.filter(isFootnoteDefinition).map(node => footnoteId(node)!));
    const replacements = new Map<string, string>();
    for (const id of local) {
      if (seen.has(id)) {
        while (reserved.has(String(next))) next++;
        const replacement = String(next++);
        replacements.set(id, replacement);
        reserved.add(replacement);
      }
      seen.add(id);
    }
    if (!replacements.size) return section;
    const rewrite = (node: NodeJSON): NodeJSON => {
      const id = footnoteId(node);
      const replacement = id === undefined ? undefined : replacements.get(id);
      if (replacement) return { ...node, attrs: { ...node.attrs, id: replacement } };
      return node.content ? { ...node, content: node.content.map(rewrite) } : node;
    };
    return { ...section, body: rewrite(section.body) };
  });
}
