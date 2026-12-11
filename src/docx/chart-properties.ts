import { OFFICE_CONTENT_TYPE, OFFICE_REL_NS, xmlEscape } from './opc';
import { expandedXMLName } from './xml-names';
import type { XMLElement } from './xml-types';

const propertiesNS = 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties';
const typesNS = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';
const propertyName = /^FountainChartV1_(\d{1,7})_(\d{1,2})_(\d{1,2})$/u;
const drawingName = /^Fountain chart (\d{1,7})$/u;
const formatId = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';
export const CHART_TARGET_EXTENSION = '{CE69F4BE-F8AD-4158-9ED4-6D3E0B80C163}';
export const CHART_PROPS_PART = 'docProps/custom.xml';
export const CHART_PROPS_REL = OFFICE_REL_NS + '/custom-properties';
export const CHART_PROPS_TYPE = OFFICE_CONTENT_TYPE + 'custom-properties+xml';

export function chartDrawingName(index: number) { return 'Fountain chart ' + index; }
export function chartDrawingIndex(name?: string) { return drawingName.exec(name ?? '')?.[1]; }

export function writeChartProperties(charts: readonly { backup?: string }[]): string {
  let pid = 2;
  const properties = charts.flatMap(({ backup }, index) => {
    // Word limits the strings to 255 UTF-16 units. Splitting by code point
    // keeps surrogate pairs together and each part below that limit.
    const parts = backup?.match(/[\s\S]{1,120}/gu) ?? [];
    return parts.map((part, i) =>
      `<property fmtid="${formatId}" pid="${pid++}" name="FountainChartV1_${index + 1}_${i + 1}_${parts.length}"><vt:lpwstr>${xmlEscape(part)}</vt:lpwstr></property>`);
  });
  return properties.length ? `<Properties xmlns="${propertiesNS}" xmlns:vt="${typesNS}">${properties.join('')}</Properties>` : '';
}

export function readChartProperties(root: XMLElement | undefined): ReadonlyMap<string, string> {
  const groups = new Map<string, { parts: Map<number, string>; total: number } | null>();
  for (const container of root?.children ?? []) {
    if (typeof container === 'string' || expandedXMLName(container) !== propertiesNS + '|Properties') continue;
    for (const entry of container.children) {
      if (typeof entry === 'string' || expandedXMLName(entry) !== propertiesNS + '|property') continue;
      const match = propertyName.exec(entry.attrs.name ?? '');
      if (!match) continue;
      const [, id, part, size] = match;
      const total = Number(size), position = Number(part);
      const item = entry.children.length === 1 && entry.children[0];
      const previous = groups.get(id!);
      if (previous === null) continue;
      const group = previous ?? { parts: new Map<number, string>(), total };
      if (total !== group.total || position < 1 || position > total || group.parts.has(position)
        || !item || typeof item === 'string' || expandedXMLName(item) !== typesNS + '|lpwstr'
        || item.children.some(value => typeof value !== 'string')) {
        groups.set(id!, null);
        continue;
      }
      const value = item.children.join('');
      if (!value.length || value.length > 255) { groups.set(id!, null); continue; }
      group.parts.set(position, value);
      groups.set(id!, group);
    }
  }
  const result = new Map<string, string>();
  for (const [id, group] of groups) {
    if (group && group.parts.size === group.total) {
      result.set(id, Array.from({ length: group.total }, (_, i) => group.parts.get(i + 1)).join(''));
    }
  }
  return result;
}
