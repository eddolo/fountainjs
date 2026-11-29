import type { Node } from '../core/schema';
import { normalizeTrackedChangeList, TRACKED_CHANGE_MARK, TRACKED_NODE_ATTRIBUTE, type TrackedChangeRecord, type TrackedChangesUser } from './model';

export function nativeRevisionDateMissing(user: TrackedChangesUser): boolean {
  return user.metadata?.nativeRevisionDateMissing === true;
}

export function nativeParagraphRevision(node: Node): TrackedChangeRecord | undefined {
  if (node.type.name !== 'paragraph' || node.attrs[TRACKED_NODE_ATTRIBUTE] === undefined) return;
  const records = normalizeTrackedChangeList(node.attrs[TRACKED_NODE_ATTRIBUTE]);
  return records.find(record => record.component === 'paragraphSplit' || record.component === 'paragraphJoin')
    ?? records.find(record => record.component === 'paragraphBoundaryEnd');
}

export function sameParagraphPresentation(left: Node, right: Node): boolean {
  if ((left.attrs.layout as { pageBreakBefore?: boolean } | undefined)?.pageBreakBefore) return false;
  const presentation = (node: Node) => JSON.stringify([node.attrs.align, node.attrs.dir, node.attrs.layout]);
  return presentation(left) === presentation(right);
}

export function nativeTextRevision(node: Node, unsupported: () => never, allowFormatting = false): TrackedChangeRecord | undefined {
  const mark = node.marks.find(mark => mark.type.name === TRACKED_CHANGE_MARK);
  const records = (mark?.attrs.changes ?? []) as readonly TrackedChangeRecord[];
  const nodeChanges = node.attrs[TRACKED_NODE_ATTRIBUTE];
  if (node.type.name === 'hard_break' && nodeChanges !== undefined) {
    const [record, extra] = normalizeTrackedChangeList(nodeChanges);
    if (record) {
      if (extra || records.length || (record.component !== 'nodeInsertion' && record.component !== 'nodeDeletion')) return unsupported();
      return { ...record, component: record.component === 'nodeDeletion' ? 'delete' : 'insert' };
    }
  }
  if ((node.attrs[TRACKED_NODE_ATTRIBUTE] as readonly unknown[] | undefined)?.length || records.length > 1) unsupported();
  const record = records[0];
  if (record && (!node.isText || !['insert', 'delete', 'replacementInsertion', 'replacementDeletion'].includes(record.component)
    && !(allowFormatting && record.component === 'markChange'))) unsupported();
  return record;
}

export function nativeReviewLineBreak(node: Node, record: TrackedChangeRecord): Node {
  return node.withAttrs({ ...node.attrs, [TRACKED_NODE_ATTRIBUTE]: [{
    ...record, component: nativeRevisionIsDeletion(record) ? 'nodeDeletion' : 'nodeInsertion',
  }] });
}

export function nativeRevisionIsDeletion(record: TrackedChangeRecord | undefined): boolean {
  return record?.component === 'delete' || record?.component === 'replacementDeletion';
}

/** Preserve one review decision over adjacent styled leaves in the same paragraph. */
export function renderNativeRevisionRuns(children: readonly Node[],
  lookup: (node: Node, index: number) => TrackedChangeRecord | undefined,
  render: (node: Node, index: number, deleted: boolean, record?: TrackedChangeRecord) => string,
  wrap: (record: TrackedChangeRecord, content: string) => string,
): string {
  let output = '';
  let active: TrackedChangeRecord | undefined;
  let content = '';
  const flush = () => { output += active ? wrap(active, content) : content; };
  for (const [index, node] of children.entries()) {
    const record = lookup(node, index);
    if (record?.id !== active?.id || record?.component !== active?.component) {
      flush();
      content = '';
      active = record;
    }
    content += render(node, index, nativeRevisionIsDeletion(record), record);
  }
  flush();
  return output;
}
