import type { DocumentPageSettings } from '../core/page-settings';
import { xmlEscape } from '../docx/opc';
import type { XMLElement } from '../docx/xml-types';
import type { PageTemplateKind, PageTemplateVariant } from '../pages/templates';
import { attr, children, kind } from './package';
import { points, type Appearance } from './styles';

const lengths = { width: 'page-width', height: 'page-height', marginTop: 'margin-top',
  marginRight: 'margin-right', marginBottom: 'margin-bottom', marginLeft: 'margin-left' } as const;
export const pageRegions = ['header', 'footer'] as const;
const regionEdges = {
  header: { distance: 'headerDistance', body: 'marginTop', gap: 'margin-bottom' },
  footer: { distance: 'footerDistance', body: 'marginBottom', gap: 'margin-top' },
} as const;
type WriterRegion = { readonly kind: PageTemplateKind; readonly variant: PageTemplateVariant; readonly source: XMLElement };
const writerVariants = [['', 'default'], ['-left', 'even'], ['-first', 'first']] as const;

interface WriterPageLayout {
  readonly settings?: DocumentPageSettings;
  readonly templates: readonly WriterRegion[];
  readonly decimalFields: boolean;
}

export function readPageLayout(
  parts: readonly XMLElement[], body: XMLElement, resolve: (family: string, name?: string) => Appearance,
  warn: (code: string, message: string) => void,
): WriterPageLayout | undefined {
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
  const templates = pageRegions.flatMap(region => writerVariants.flatMap(([suffix, variant]) => {
    const source = children(master, `style:${region}${suffix}`)[0];
    return source && !['false', '0'].includes(attr(source, 'style', 'display') ?? '') ? [{ kind: region, variant, source }] : [];
  }));
  const known = new Set(templates.map(template => template.source));
  if (children(master).some(child => !known.has(child))) warn('odt-master-content-omitted', 'Disabled regions or other master-page content remain in the original ODT.');
  const allMargins = properties && attr(properties, 'fo', 'margin');
  const geometry: Partial<Record<keyof typeof lengths | 'headerDistance' | 'footerDistance', number>> = Object.fromEntries(Object.entries(lengths).flatMap(([key, attribute]) => {
    const value = properties && points(attr(properties, 'fo', attribute) ?? (key.startsWith('margin') ? allMargins : undefined));
    return value !== undefined && (value > 0 || key.startsWith('margin')) ? [[key, value]] : [];
  }));
  for (const region of pageRegions) {
    if (!templates.some(template => template.kind === region)) continue;
    const edge = regionEdges[region];
    const margin = geometry[edge.body];
    const style = layout && children(layout, `style:${region}-style`)[0];
    const format = style && children(style, 'style:header-footer-properties')[0];
    if (margin === undefined || !format) continue;
    const fixed = points(attr(format, 'svg', 'height'));
    const height = fixed ?? points(attr(format, 'fo', 'min-height')) ?? 0;
    const gap = points(attr(format, 'fo', edge.gap) ?? attr(format, 'fo', 'margin')) ?? 0;
    geometry[edge.distance] = margin;
    geometry[edge.body] = Math.round((margin + height + gap) * 1000) / 1000;
    if (fixed === undefined || ['true', '1'].includes(attr(format, 'style', 'dynamic-spacing') ?? '')) {
      warn('odt-page-template-dynamic-geometry', 'Writer can resize a running region to its content. Its declared minimum and gap were used for editable layout.');
    }
  }
  const orient = properties && attr(properties, 'style', 'print-orientation');
  const orientation = orient === 'portrait' || orient === 'landscape' ? orient : undefined;
  const mirrorMargins = layout && attr(layout, 'style', 'page-usage') === 'mirrored';
  const numbering = properties && attr(properties, 'style', 'num-format');
  const settings: DocumentPageSettings | undefined = Object.keys(geometry).length || orientation || mirrorMargins
    ? { unit: 'pt', ...geometry, ...(orientation && { orientation }), ...(mirrorMargins && { mirrorMargins }) } : undefined;
  return { settings, templates, decimalFields: !numbering || numbering === '1' };
}

type RegionMarkup = Partial<Record<PageTemplateKind, Partial<Record<PageTemplateVariant, string>>>>;

export function writePageLayout(settings?: DocumentPageSettings, footnotes = false, templates: RegionMarkup = {}, templateStyles = ''): string {
  const pointsText = (value: number) => `${Math.round(value * 1000) / 1000}pt`;
  const paper = { ...settings };
  let templateRegions = '';
  let regionStyles = '';
  const separateFirst = pageRegions.some(region => templates[region]?.first !== undefined);
  for (const region of pageRegions) {
    const variants = templates[region];
    if (!variants) continue;
    const { default: regular, first, odd, even } = variants;
    const main = odd ?? regular ?? '<text:p/>';
    templateRegions += `<style:${region}>${main}</style:${region}>`;
    const left = even ?? (odd !== undefined ? regular ?? '<text:p/>' : undefined);
    if (left !== undefined && left !== main) templateRegions += `<style:${region}-left>${left}</style:${region}-left>`;
    // Writer shares first-page behavior across active headers and footers.
    if (separateFirst) templateRegions += `<style:${region}-first>${first ?? main}</style:${region}-first>`;
    const edge = regionEdges[region];
    const body = paper[edge.body];
    const preferred = settings?.[edge.distance];
    const distance = preferred !== undefined && preferred >= 0 && preferred <= 1500
      ? preferred : Math.max(0, (body ?? 72) - 26);
    const extent = Math.max(0, (body ?? distance + 26) - distance);
    const gap = Math.min(6, extent);
    const height = Math.max(1, extent - gap);
    paper[edge.body] = distance;
    regionStyles += `<style:${region}-style><style:header-footer-properties svg:height="${pointsText(height)}" fo:${edge.gap}="${pointsText(gap)}"/></style:${region}-style>`;
  }
  const values = Object.entries(lengths).map(([key, attribute]) => {
    const value = paper[key as keyof typeof lengths];
    return value !== undefined && value >= 0 && value <= 1500
      ? ` fo:${attribute}="${xmlEscape(pointsText(value))}"` : '';
  }).join('');
  const orientation = settings?.orientation ? ` style:print-orientation="${settings.orientation}"` : '';
  const separator = footnotes ? '<style:footnote-sep style:width="0.5pt" style:distance-before-sep="3pt" style:distance-after-sep="3pt" style:line-style="solid" style:adjustment="left" style:rel-width="25%" style:color="#000000"/>' : '';
  const properties = `<style:page-layout-properties${values}${orientation}${separator ? `>${separator}</style:page-layout-properties>` : '/>'}`;
  const master = '<style:master-page style:name="Standard" style:page-layout-name="FountainPaper"';
  const usage = settings?.mirrorMargins ? ' style:page-usage="mirrored"' : '';
  return `<office:automatic-styles>${templateStyles}<style:page-layout style:name="FountainPaper"${usage}>${properties}${regionStyles}</style:page-layout></office:automatic-styles><office:master-styles>${master}${templateRegions ? `>${templateRegions}</style:master-page>` : '/>'}</office:master-styles>`;
}
