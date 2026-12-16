import type { Node } from './schema';
import { TableMap } from './table-map';

// Private, relative geometry is shared by the views of one immutable table.
// Announcing every handle must not rebuild/scan the whole grid for every cell.
// Weak keys release old projections with the document/history that owns them.
const projections = new WeakMap<Node, { map: TableMap; widths: readonly (number | null)[] }>();

export function tableProjection(table: Node): { map: TableMap; widths: readonly (number | null)[] } {
  let projection = projections.get(table);
  if (!projection) {
    const map = TableMap.create(table);
    projection = { map, widths: Array.from({ length: map.width }, (_, column) => map.columnWidth(column)) };
    projections.set(table, projection);
  }
  return projection;
}
