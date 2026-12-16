import type { DefaultTreeAdapterTypes } from 'parse5';

export function nameSet(names: string): Set<string> {
  return new Set(names.split(' '));
}

export function attribute(node: DefaultTreeAdapterTypes.Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value;
}
