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

// Chapter-local Word notes take precedence. A marker without a local
// definition must have exactly one destination elsewhere in the book.
export function footnoteIssues(sections: readonly BookSection[]) {
  const counts = new Map<string, number>();
  for (const section of sections) for (const id of chapterFootnotes(section).definitions) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const issues = new Map<string, Map<string, 'missing' | 'ambiguous'>>();
  for (const section of sections) {
    const { references, definitions } = chapterFootnotes(section);
    for (const id of references) {
      if (definitions.has(id) || counts.get(id) === 1) continue;
      if (!issues.has(section.id)) issues.set(section.id, new Map());
      issues.get(section.id)!.set(id, counts.has(id) ? 'ambiguous' : 'missing');
    }
  }
  return issues;
}

export function breaksFootnote(sections: readonly BookSection[], removed: BookSection) {
  const { definitions } = chapterFootnotes(removed);
  if (!definitions.size) return false;
  const remaining = sections.filter(section => section.id !== removed.id);
  for (const issues of footnoteIssues(remaining).values()) {
    for (const [id, reason] of issues) if (reason === 'missing' && definitions.has(id)) return true;
  }
  return false;
}

export function publicationFootnoteLabels(sections: readonly BookSection[], active: BookSection) {
  // Older projects may still contain independent local definitions with the
  // same ID. Mirror export order without changing their stored chapter data.
  const owners = new Map<string, BookSection>();
  for (const section of sections) for (const id of chapterFootnotes(section).definitions) {
    if (!owners.has(id)) owners.set(id, section);
  }
  const labels = new Map<string, string>();
  let number = 0;
  for (const section of sections) {
    const { references, definitions } = chapterFootnotes(section);
    for (const id of references) {
      if (definitions.has(id) && owners.get(id) !== section) {
        number++;
        if (section === active) labels.set(id, String(number));
      } else if (!labels.has(id)) labels.set(id, String(++number));
    }
  }
  return labels;
}

// Word imports are independent documents. Keep their note numbers separate
// from existing definitions, outstanding references and the undoable deletion.
export function importedFootnotes(items: BookSection[], existing: readonly BookSection[]) {
  const occupied = new Set<string>();
  for (const section of existing) {
    const { references, definitions } = chapterFootnotes(section);
    for (const id of references) occupied.add(id);
    for (const id of definitions) occupied.add(id);
  }
  return renumberFootnotes(items, items, occupied);
}

/** Separate Word files can use the same numeric ID for unrelated notes. */
export function distinctPublicationFootnotes(sections: BookSection[], reserveFrom: readonly BookSection[] = sections): BookSection[] {
  return renumberFootnotes(sections, reserveFrom, new Set());
}

// A legacy project can reuse a Word note ID in independent chapters. Once
// a split puts the marker and definition in different chapters, that local
// scope disappears. Give only those crossing pairs a shared, unused ID.
export function separateSplitFootnotes(first: BookSection, next: BookSection, others: readonly BookSection[]) {
  const left = chapterFootnotes(first), right = chapterFootnotes(next);
  const crossing = [...left.definitions].filter(id => right.references.has(id))
    .concat([...right.definitions].filter(id => left.references.has(id)));
  if (!crossing.length) return [first, next] as const;
  const occupied = new Set<string>();
  const conflicts = new Set<string>();
  for (const section of [first, next, ...others]) {
    const { references, definitions } = chapterFootnotes(section);
    for (const id of references) occupied.add(id);
    for (const id of definitions) {
      occupied.add(id);
      if (section !== first && section !== next) conflicts.add(id);
    }
  }
  const replacements = new Map<string, string>();
  let number = 1;
  for (const id of crossing) {
    if (!conflicts.has(id)) continue;
    while (occupied.has(String(number))) number++;
    replacements.set(id, String(number++));
  }
  return [rewriteNotes(first, replacements), rewriteNotes(next, replacements)] as const;
}

function renumberFootnotes(sections: BookSection[], reserveFrom: readonly BookSection[], seen: Set<string>) {
  const reserved = new Set(seen);
  const reserve = (node: NodeJSON) => {
    const id = footnoteId(node);
    if (id !== undefined) reserved.add(id);
    node.content?.forEach(reserve);
  };
  for (const section of reserveFrom) reserve(section.body);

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
    return rewriteNotes(section, replacements);
  });
}

function rewriteNotes(section: BookSection, replacements: ReadonlyMap<string, string>) {
  if (!replacements.size) return section;
  const rewrite = (node: NodeJSON): NodeJSON => {
    const id = footnoteId(node);
    const replacement = id === undefined ? undefined : replacements.get(id);
    if (replacement) return { ...node, attrs: { ...node.attrs, id: replacement } };
    return node.content ? { ...node, content: node.content.map(rewrite) } : node;
  };
  return { ...section, body: rewrite(section.body) };
}
