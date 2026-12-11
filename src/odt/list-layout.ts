import { isListLayout, type ListLayout, type ListMarkerStyle } from '../core/list-layout';
import type { XMLElement } from '../docx/xml-types';
import { attr, children, kind } from './package';
import { points } from './styles';

export const ODT_LIST_FORMATS: Partial<Record<ListMarkerStyle, string>> = {
  decimal: '1', 'lower-alpha': 'a', 'upper-alpha': 'A', 'lower-roman': 'i', 'upper-roman': 'I',
};

type Warn = (code: string, message: string) => void;

/** Writer measures list coordinates from the surrounding text area. The
 * portable list uses a start relative to its parent list's text instead. */
export function readODTListLayout(level: XMLElement, parentStart: number | null, warn: Warn): ListLayout | undefined {
  const type = kind(level);
  const ordered = type === 'text:list-level-style-number';
  const format = attr(level, 'style', 'num-format');
  const syncLetters = attr(level, 'style', 'num-letter-sync');
  let markerStyle = ordered
    ? (Object.keys(ODT_LIST_FORMATS) as ListMarkerStyle[]).find(style => ODT_LIST_FORMATS[style] === format)
    : 'literal' as const;
  if (ordered && (syncLetters === 'true' || syncLetters === '1') && markerStyle?.endsWith('alpha')) markerStyle = undefined;
  if (type === 'text:list-level-style-image' || !markerStyle || Number(attr(level, 'text', 'display-levels') ?? 1) > 1) {
    warn('odt-list-marker-normalized', 'An image, multi-level label or unsupported numbering format was simplified.');
  }
  const properties = children(level, 'style:list-level-properties')[0];
  if (!properties) return;
  if (parentStart === null) {
    warn('odt-list-layout-omitted', 'Nested list positioning was omitted because the parent list indent is unavailable.');
    return;
  }
  const modern = attr(properties, 'text', 'list-level-position-and-space-mode') === 'label-alignment';
  const alignment = modern ? children(properties, 'style:list-level-label-alignment')[0] : undefined;
  const before = points(attr(properties, 'text', 'space-before'), 1500, true);
  const width = points(attr(properties, 'text', 'min-label-width'));
  const start = modern ? alignment && points(attr(alignment, 'fo', 'margin-left'), 1500, true)
    : before === undefined || width === undefined ? undefined : before + width;
  const offset = modern ? alignment && points(attr(alignment, 'fo', 'text-indent'), 1500, true)
    : width === undefined ? undefined : -width;
  if (start === undefined || offset === undefined) {
    if (modern) warn('odt-list-layout-omitted', 'A Writer list has missing or unsupported physical label alignment.');
    return;
  }
  let firstLineIndent: number | undefined;
  if (alignment) {
    const tab = points(attr(alignment, 'text', 'list-tab-stop-position'), 1500, true);
    if (attr(alignment, 'text', 'label-followed-by') === 'listtab' && tab !== undefined && tab >= start && tab > start + offset) {
      firstLineIndent = tab - start;
    } else {
      firstLineIndent = 0;
      warn('odt-list-tab-projected', 'An unavailable or unsuitable list tab was projected to the wrapped text indent.');
    }
  }
  const align = attr(properties, 'fo', 'text-align');
  const markerAlign = align === 'end' || align === 'right' ? 'right' : align === 'center' ? 'center' : undefined;
  if (!modern && (markerAlign || points(attr(properties, 'text', 'min-label-distance')))) {
    warn('odt-list-label-box-projected', 'Variable label width and alignment within a legacy list label box were simplified.');
  }
  const geometry = {
    unit: 'pt' as const, indentStart: start - parentStart, markerOffset: offset, firstLineIndent,
    markerStyle: markerStyle ?? 'decimal', markerAlign: modern ? markerAlign : undefined,
    markerPrefix: ordered ? attr(level, 'style', 'num-prefix') : attr(level, 'text', 'bullet-char'),
    markerSuffix: ordered ? attr(level, 'style', 'num-suffix') ?? '' : undefined,
  };
  if (isListLayout(geometry)) return geometry;
  warn('odt-list-layout-omitted', 'A Writer list marker or indent exceeds the supported bounds.');
}
