export const DEFAULT_STABLE_NODE_ID_ATTRIBUTE = 'nodeId';
export const STABLE_NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

export function isStableNodeId(value: unknown): value is string {
  return typeof value === 'string' && STABLE_NODE_ID_PATTERN.test(value);
}
