export type ChartAnnotation =
  | { readonly kind: 'line'; readonly value: number; readonly label: string }
  | { readonly kind: 'band'; readonly from: number; readonly to: number; readonly label: string };

export const CHART_ANNOTATION_LIMIT = 6;
const emptyAnnotations: readonly ChartAnnotation[] = Object.freeze([]);

export function validChartAnnotations(value: unknown): value is readonly ChartAnnotation[] {
  if (!Array.isArray(value) || value.length > CHART_ANNOTATION_LIMIT) return false;
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.label !== 'string' || item.label.length > 120) return false;
    const keys = Object.keys(item);
    if (item.kind === 'line') {
      if (keys.length !== 3 || !Object.hasOwn(item, 'value') || !Number.isFinite(item.value)) return false;
    } else if (item.kind === 'band') {
      if (keys.length !== 4 || !Object.hasOwn(item, 'from') || !Object.hasOwn(item, 'to') ||
        !Number.isFinite(item.from) || !Number.isFinite(item.to) || item.from >= item.to) return false;
    } else return false;
    if (!Object.hasOwn(item, 'kind') || !Object.hasOwn(item, 'label')) return false;
  }
  return true;
}

export function chartAnnotations(value: unknown): readonly ChartAnnotation[] {
  return validChartAnnotations(value) ? value : emptyAnnotations;
}

export function parseChartAnnotations(source: string | null | undefined): readonly ChartAnnotation[] {
  if (!source || source.length > 8192) return emptyAnnotations;
  try { return chartAnnotations(JSON.parse(source)); } catch { return emptyAnnotations; }
}

export function annotationCaption(annotation: ChartAnnotation) {
  return annotation.kind === 'line' ? (annotation.label || 'Reference') + ' · ' + annotation.value
    : (annotation.label || 'Range') + ' · ' + annotation.from + ' to ' + annotation.to;
}

export function referenceColor(index: number) {
  return ['#365d95', '#a13967', '#007768'][index % 3]!;
}

export const WORD_ANNOTATION_EXTENSION = '{9F8D2460-239B-4CB2-91E9-88B04E193BCD}';

/** Value labels carried in Word chart titles, including shaded range labels. */
export function wordAnnotationSuffix(kind: string, annotations: readonly ChartAnnotation[]) {
  if (kind === 'pie') return '';
  return annotations.filter(item => kind === 'bar' || item.kind === 'band').map(item => '\n' + annotationCaption(item)).join('');
}
