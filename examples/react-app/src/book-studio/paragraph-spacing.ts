import { nodeRangeAtPath, textPointToPosition, type EditorState, type Node, type ParagraphLayout } from 'fountainjs-editor';

export const spacingFields = ['spacingBefore', 'spacingAfter', 'indentStart', 'indentEnd', 'firstLineIndent', 'lineHeight'] as const;
export type SpacingFields = Record<typeof spacingFields[number], string>;

export function selectedParagraphs({ doc, selection }: EditorState) {
  if (selection.kind === 'gap') return [];
  const ranges = selection.kind === 'all' ? [{ from: 0, to: doc.nodeSize - 2 }]
    : selection.kind === 'cell' ? selection.cellPaths.map(path => nodeRangeAtPath(doc, path))
    : selection.kind === 'text' ? [{ from: textPointToPosition(doc, selection.path, selection.from),
      to: textPointToPosition(doc, selection.endPath, selection.to) }]
    : [{ from: selection.structuralFrom, to: selection.structuralTo }];
  const result: { path: number[]; node: Node; layout?: ParagraphLayout }[] = [];
  const visit = (node: Node, path: number[], before: number) => {
    const after = before + node.nodeSize - (path.length ? 0 : 2);
    if (!ranges.some(({ from, to }) => from === to ? from >= before && from <= after : from < after && to > before)) return;
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      if (ranges.some(({ from, to }) => from === to ? from > before && to < after : from < after && to > before + 1)) {
        result.push({ path, node, layout: node.attrs.layout as ParagraphLayout | undefined });
      }
      return;
    }
    if (node.type.spec.atom) return;
    let position = before + (path.length ? 1 : 0);
    node.content.forEach((child, index) => {
      visit(child, [...path, index], position);
      position += child.nodeSize;
    });
  };
  visit(doc, [], 0);
  return result;
}

export function spacingValue(layout: ParagraphLayout | undefined, field: typeof spacingFields[number]): string {
  if (field === 'lineHeight' && layout?.lineHeightRule === 'normal') return 'Normal';
  if (field === 'firstLineIndent' && layout?.hangingIndent !== undefined) return String(-layout.hangingIndent);
  const value = layout?.[field];
  return value === undefined ? '' : String(value) + (field === 'lineHeight' && layout?.lineHeightUnit === 'pt' ? ' pt' : '');
}

export function spacingChange(values: SpacingFields, initial: SpacingFields): Partial<ParagraphLayout> {
  const entered = (field: typeof spacingFields[number]) => values[field] === initial[field] ? '' : values[field].trim();
  const length = (field: Exclude<keyof SpacingFields, 'lineHeight'>, label: string, signed = false) => {
    const value = entered(field);
    if (!value) return undefined;
    if (!/^-?\d{1,4}(?:\.\d{1,4})?$/u.test(value) || !signed && value.startsWith('-')) {
      throw Error(`${label} must be between ${signed ? '-9,999.9999' : '0'} and 9,999.9999 points.`);
    }
    return Number(value);
  };
  const spacingBefore = length('spacingBefore', 'Space before');
  const spacingAfter = length('spacingAfter', 'Space after');
  const line = entered('lineHeight');
  const indentStart = length('indentStart', 'Start indent', true);
  const indentEnd = length('indentEnd', 'End indent', true);
  const first = length('firstLineIndent', 'First line', true);
  const spacing = {
    ...(spacingBefore !== undefined && { spacingBefore }), ...(spacingAfter !== undefined && { spacingAfter }),
    ...(indentStart !== undefined && { indentStart }), ...(indentEnd !== undefined && { indentEnd }),
    ...(first !== undefined && (first < 0 ? { hangingIndent: -first } : { firstLineIndent: first })),
  };
  if (!line) return spacing;
  if (/^normal$/iu.test(line)) return { ...spacing, lineHeight: undefined, lineHeightUnit: undefined, lineHeightRule: 'normal' };
  const match = /^(\d{1,4}(?:\.\d{1,4})?|\.\d{1,4})(?:\s*(pt))?$/iu.exec(line);
  const size = Number(match?.[1]);
  if (!match || size <= 0 || size >= 1_000 || match[2] && size < 1) {
    throw Error('Enter Normal, a positive multiplier below 1,000, or a line height from 1 to 999.9999 pt.');
  }
  return { ...spacing, lineHeight: size, lineHeightUnit: match[2] ? 'pt' : 'multiple', lineHeightRule: match[2] ? 'exact' : 'auto' };
}
