import type { XMLElement } from '../docx/xml-types';

/** Reserves a marker character that does not appear in any source text or attribute. */
export function reviewCarrier(roots: readonly XMLElement[], reserved = 0): string {
  const used = new Set<string>();
  const pending = [...roots];
  const scan = (value: string) => {
    for (const match of value.matchAll(/[\ue000-\uf8ff]/gu)) used.add(match[0]);
  };
  for (let node = pending.pop(); node; node = pending.pop()) {
    for (const value of Object.values(node.attrs)) scan(value);
    for (const child of node.children) {
      if (typeof child === 'string') scan(child);
      else pending.push(child);
    }
  }
  for (let point = 0xe000; point <= 0xf8ff; point++) {
    const candidate = String.fromCharCode(point);
    if (!used.has(candidate) && reserved-- === 0) return candidate;
  }
  return '';
}

export function reviewDate(raw: string): string | undefined {
  if (!raw || raw.length > 50) return;
  const value = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw : `${raw}Z`);
  if (Number.isFinite(value)) return new Date(value).toISOString();
}
