import type { Node } from './schema';

// Keep the serializer independent of the editor/view instance. Preview
// documents may come from a separately built copy of the same schema.
interface TextNode<T> extends Pick<Node, 'text' | 'isText' | 'attrs' | 'textContent'> {
  readonly content: readonly T[];
  readonly type: { readonly name: string };
}

export function clipboardText<T extends TextNode<T>>(node: T, render?: (node: T, serialize: (child: T) => string) => string | undefined): string {
  const serialize = (child: T) => clipboardText(child, render);
  const custom = render?.(node, serialize);
  if (custom !== undefined) return custom;
  if (node.isText) return node.text ?? '';
  const childText = () => node.content.map(serialize).join('');
  switch (node.type.name) {
    case 'doc': return node.content.map(serialize).join('\n');
    case 'hard_break': return '\n';
    case 'horizontal_rule': return '---';
    case 'blockquote': return node.content.map(serialize).join('\n')
      .split('\n').map((line) => `> ${line}`).join('\n');
    case 'bullet_list': return node.content.map((item) => (
      `- ${item.type.name === 'task_item' ? item.attrs.checked === 'inapplicable' ? '[~] ' : item.attrs.checked ? '[x] ' : '[ ] ' : ''}${serialize(item).split('\n').join('\n  ')}`
    )).join('\n');
    case 'ordered_list': {
      const start = Number(node.attrs.start ?? 1);
      return node.content.map((item, index) => (
        `${start + index}. ${item.type.name === 'task_item' ? item.attrs.checked === 'inapplicable' ? '[~] ' : item.attrs.checked ? '[x] ' : '[ ] ' : ''}${serialize(item).split('\n').join('\n   ')}`
      )).join('\n');
    }
    case 'task_list': return node.content.map((item) => (
      `${item.type.name === 'task_item' ? item.attrs.checked === 'inapplicable' ? '[~]' : item.attrs.checked ? '[x]' : '[ ]' : '-'} ${serialize(item).split('\n').join('\n    ')}`
    )).join('\n');
    case 'list_item': case 'task_item':
    case 'definition_list': case 'definition_term': case 'definition_description': case 'html_container': case 'direction_scope':
      return node.content.map(serialize).join('\n');
    case 'table': return node.content.map(serialize).join('\n');
    case 'table_row': return node.content.map(serialize).join('\t');
    case 'table_header': case 'table_cell': return node.content.map(serialize).join('\n');
    case 'paragraph': case 'heading': case 'code_block': case 'figcaption': case 'inline_direction': return childText();
    default: return node.textContent;
  }
}

/** Keep a tab for each covered column, including continuations of vertical merges. */
export function tableClipboardText<T>(map: {
  width: number;
  height: number;
  cellAt(row: number, column: number): { row: number; column: number; node: T } | null;
}, serialize: (cell: T) => string): string {
  return Array.from({ length: map.height }, (_, row) => Array.from({ length: map.width }, (_, column) => {
    const cell = map.cellAt(row, column);
    return cell?.row === row && cell.column === column ? serialize(cell.node).replace(/[\t\r\n]+/g, ' ') : '';
  }).join('\t')).join('\n');
}
