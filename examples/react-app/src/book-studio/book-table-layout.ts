import { getActiveTableCell, type Editor } from 'fountainjs-editor';

type Table = NonNullable<ReturnType<typeof getActiveTableCell>>;

export function compactRows(editor: Editor, target: Table) {
  const tr = editor.createTransaction();
  target.table.content.forEach((row, index) => {
    if (row.attrs.rowHeight) tr.setNodeAttrs([...target.tablePath, index], { ...row.attrs, rowHeight: undefined });
  });
  for (const { path, node } of target.map.cells) {
    const appearance = node.attrs.appearance as { padding?: object } | undefined;
    tr.setNodeAttrs(path, { ...node.attrs, appearance: { unit: 'pt', ...appearance,
      padding: { ...(!appearance && !target.table.attrs.appearance ? { left: 9, right: 9 } : {}), ...appearance?.padding, top: 1, bottom: 1 } } });
  }
  editor.dispatch(tr);
}
