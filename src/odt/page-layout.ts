import type { DocumentPageSettings } from '../core/page-settings';
import { xmlEscape } from '../docx/opc';
import type { XMLElement } from '../docx/xml-types';
import { attr, children, kind } from './package';
import { points, type Appearance } from './styles';

const lengths = { width: 'page-width', height: 'page-height', marginTop: 'margin-top',
  marginRight: 'margin-right', marginBottom: 'margin-bottom', marginLeft: 'margin-left' } as const;

export function readPageLayout(
  parts: readonly XMLElement[], body: XMLElement, resolve: (family: string, name?: string) => Appearance,
  warn: (code: string, message: string) => void,
): DocumentPageSettings | undefined {
  const documents = parts.flatMap(part => children(part));
  const masters = documents.flatMap(doc => children(doc, 'office:master-styles')).flatMap(part => children(part, 'style:master-page'));
  if (!masters.length) return;
  const layouts = documents.flatMap(doc => children(doc, 'office:automatic-styles')).flatMap(part => children(part, 'style:page-layout'));
  const names = new Set<string>();
  let firstStyle: string | undefined;
  let first = true;
  const pending = children(body).reverse();
  while (pending.length) {
    const block = pending.pop()!;
    const type = kind(block);
    if (type === 'text:section') { pending.push(...children(block).reverse()); continue; }
    const sourceFamily = type === 'text:p' || type === 'text:h' ? 'paragraph' : type === 'table:table' ? 'table' : undefined;
    const reference = sourceFamily && resolve(sourceFamily, attr(block, sourceFamily === 'table' ? 'table' : 'text', 'style-name')).masterPage;
    if (reference) names.add(reference);
    if (first && (sourceFamily || type === 'text:list' || type === 'draw:frame')) { firstStyle = reference || undefined; first = false; }
  }
  const master = firstStyle ? masters.find(node => attr(node, 'style', 'name') === firstStyle) : masters[0];
  const current = master && attr(master, 'style', 'name');
  const following = master && attr(master, 'style', 'next-style-name');
  if (!master || [...names].some(name => name !== current) || following && following !== current) {
    warn('odt-page-style-switches', 'Multiple or unresolved Writer page styles were left in the original file.');
    return;
  }
  const layout = layouts.find(node => attr(node, 'style', 'name') === attr(master, 'style', 'page-layout-name'));
  const properties = layout && children(layout, 'style:page-layout-properties')[0];
  if (!properties) return;
  if (children(master).length) warn('odt-master-content-omitted', 'Headers, footers and other master-page content remain in the original ODT.');
  const allMargins = attr(properties, 'fo', 'margin');
  const settings = Object.fromEntries(Object.entries(lengths).flatMap(([key, attribute]) => {
    const value = points(attr(properties, 'fo', attribute) ?? (key.startsWith('margin') ? allMargins : undefined));
    return value !== undefined && (value > 0 || key.startsWith('margin')) ? [[key, value]] : [];
  }));
  const orientation = attr(properties, 'style', 'print-orientation');
  if (!Object.keys(settings).length && orientation !== 'portrait' && orientation !== 'landscape') return;
  return { unit: 'pt', ...settings, ...(orientation === 'portrait' || orientation === 'landscape' ? { orientation } : {}) };
}

export function writePageLayout(settings?: DocumentPageSettings, footnotes = false): string {
  const values = settings && Object.entries(lengths).map(([key, attribute]) => {
    const value = settings[key as keyof typeof lengths];
    return value !== undefined && value >= 0 && value <= 1500
      ? ` fo:${attribute}="${xmlEscape(Math.round(value * 1000) / 1000)}pt"` : '';
  }).join('');
  const orientation = settings?.orientation ? ` style:print-orientation="${settings.orientation}"` : '';
  const separator = footnotes ? '<style:footnote-sep style:width="0.5pt" style:distance-before-sep="3pt" style:distance-after-sep="3pt" style:line-style="solid" style:adjustment="left" style:rel-width="25%" style:color="#000000"/>' : '';
  const properties = `<style:page-layout-properties${values ?? ''}${orientation}${separator ? `>${separator}</style:page-layout-properties>` : '/>'}`;
  return `<office:automatic-styles><style:page-layout style:name="FountainPaper">${properties}</style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="FountainPaper"/></office:master-styles>`;
}
