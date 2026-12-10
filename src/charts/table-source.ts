import type { Node } from '../core/schema';
import { isStableNodeId } from '../core/schema/stable-node-id';

interface ChartTableSource {
  readonly node: Node;
  readonly path: readonly number[];
}

// Share the lookup between charts using the same immutable document snapshot.
const sources = new WeakMap<Node, Map<string, ChartTableSource | null>>();

export function findChartTableSource(document: Node, id: string): ChartTableSource | null | undefined {
  let index = sources.get(document);
  if (!index) {
    const tables = new Map<string, ChartTableSource | null>();
    document.descendants((node, path) => {
      const nodeId = node.attrs.nodeId;
      if (node.type.name === 'table' && isStableNodeId(nodeId)) {
        tables.set(nodeId, tables.has(nodeId) ? null : { node, path });
      }
    });
    sources.set(document, index = tables);
  }
  return index.get(id);
}

export function resolveChartTable(chart: Node, document?: Node): Node | undefined {
  const id = chart.attrs.sourceTableId;
  return isStableNodeId(id) ? (document && findChartTableSource(document, id)?.node)
    : chart.content.find(child => child.type.name === 'table');
}
