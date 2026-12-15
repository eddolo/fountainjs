import type { PageGeometry } from './layout';
import { repeatedDOMTableRows } from '../core/table-layout';
import type { PagePresentationPage, ProjectedPageTemplate } from './presentation';
import type {
  DOMPageContentPlacement,
  DOMPageFootnoteFragmentSource,
  DOMPageLayoutSnapshot,
} from './dom';

export interface DOMPagePreviewOptions {
  /** Accessible name for the complete preview region. */
  readonly ariaLabel?: string;
  /** Optional host class added alongside FountainJS preview classes. */
  readonly className?: string;
  /** Include one non-paginated screen-reader copy. Defaults to true. */
  readonly includeAccessibleDocument?: boolean;
  /** Install a named physical page rule for browser printing. Defaults to true. */
  readonly includePrintStyles?: boolean;
  /** Swap the physical left and right margins on even sheets. */
  readonly mirrorMargins?: boolean;
  /**
   * Optional trusted host projection for a body placement, useful for custom
   * NodeViews or atomic media that need deterministic print DOM. Return
   * `undefined` to use Fountain's default source clone. The returned element is
   * cloned and sanitized; the live source is never moved.
   */
  readonly renderPlacement?: DOMPagePreviewPlacementRenderer;
}

export interface DOMPagePreviewRenderContext {
  readonly document: Document;
  readonly pageNumber: number;
  readonly placement: DOMPageContentPlacement;
  /** Canonical rendered source. Treat as read-only. */
  readonly source: HTMLElement;
}

export type DOMPagePreviewPlacementRenderer = (
  context: DOMPagePreviewRenderContext,
) => HTMLElement | undefined;

export interface DOMPagePreviewResult {
  readonly root: HTMLElement;
  readonly pages: readonly HTMLElement[];
  /** Deterministic named `@page`, absent when print styles are disabled. */
  readonly printPageName?: string;
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

type RenderedBlocks = ReadonlyMap<string, HTMLElement>;

function renderedTopLevel(blocks: RenderedBlocks, path: readonly number[]): HTMLElement | undefined {
  return path.length ? blocks.get(String(path[0])) : undefined;
}

function elementsIncluding(root: HTMLElement): readonly HTMLElement[] {
  return Object.freeze([root, ...root.querySelectorAll<HTMLElement>('*')]);
}

let previewSequence = 0;

/** Per-render registry: no DOM references survive after the preview is built. */
class PreviewReferences {
  private readonly originals = new WeakMap<Element, string>();
  private readonly aliases = new Map<string, string>();
  private readonly prefix = `fountain-preview-${++previewSequence}-`;
  private sequence = 0;

  prepare(elements: readonly HTMLElement[], prefix: string): void {
    const local = new Map<string, string>();
    elements.forEach(element => {
      if (!element.id) return;
      const original = element.id;
      element.id = `${prefix}${original}`;
      this.originals.set(element, original);
      this.aliases.set(element.id, original);
      if (!local.has(original)) local.set(original, element.id);
    });
    if (local.size) this.rewrite(elements, id => local.get(id), false);
  }

  finish(roots: readonly HTMLElement[], focusableDestinations = false): void {
    const elements = roots.flatMap(elementsIncluding);
    const current = new Map<string, string>();
    const original = new Map<string, string>();
    const destinations = focusableDestinations ? new Map<string, HTMLElement>() : undefined;
    elements.forEach(element => {
      if (!element.id) return;
      const previous = element.id;
      // Numeric suffixes are URL/CSS safe, including when the source ID isn't.
      element.id = `${this.prefix}${++this.sequence}`;
      destinations?.set(element.id, element);
      if (!current.has(previous)) current.set(previous, element.id);
      const source = this.originals.get(element);
      if (source && !original.has(source)) original.set(source, element.id);
    });
    this.rewrite(elements, id => current.get(id)
      ?? original.get(this.aliases.get(id) ?? id), true, destinations);
  }

  private rewrite(
    elements: readonly HTMLElement[],
    resolve: (id: string) => string | undefined,
    final: boolean,
    destinations?: ReadonlyMap<string, HTMLElement>,
  ): void {
    elements.forEach(element => {
      // Walk backwards so removals never skip an attribute, and avoid
      // materializing unrelated values such as embedded image data.
      const attributes = element.attributes;
      for (let i = attributes.length - 1; i >= 0; i--) {
        const attribute = attributes[i];
        if (attribute.localName === 'href' && attribute.value.startsWith('#')) {
          let id = attribute.value.slice(1);
          try { id = decodeURIComponent(id); } catch { /* Literal malformed escape. */ }
          const replacement = resolve(id);
          if (replacement) {
            attribute.value = `#${encodeURIComponent(replacement)}`;
            // Native fragment navigation keeps keyboard focus in the reading copy.
            const destination = element.localName === 'a' ? destinations?.get(replacement) : undefined;
            if (destination && destination.tabIndex < 0) destination.setAttribute('tabindex', '-1');
          } else if (final) {
            element.removeAttributeNode(attribute);
            element.setAttribute('data-fountain-unresolved-reference', id);
            if (element.localName === 'a') element.setAttribute('aria-disabled', 'true');
          }
        } else if (['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'headers', 'for'].includes(attribute.name)) {
          attribute.value = attribute.value.split(/\s+/u).map(id => resolve(id) ?? (final ? '' : id)).filter(Boolean).join(' ');
        } else if (['style', 'fill', 'stroke', 'filter', 'clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end', 'cursor'].includes(attribute.name) && attribute.value.includes('url(')) {
          // Local SVG paint/clip resources and inline CSS, not external URLs.
          attribute.value = attribute.value.replace(/url\(\s*(['"]?)#([^'"\s)]+)\1\s*\)/gu, (match, _quote, id: string) => {
            const replacement = resolve(id);
            return replacement ? `url(#${replacement})` : final ? 'none' : match;
          });
        }
      }
    });
  }
}

const editorAttributes = new Set([
  'contenteditable', 'aria-selected', 'tabindex',
  'data-fountain-selected-node',
  'data-fountain-selected-cell',
  'data-fountain-gap',
  'data-fountain-block-reorderable',
  'data-fountain-block-active',
  'data-fountain-block-handle-active',
  'data-fountain-block-grabbed',
  'data-fountain-drop-position',
  'data-fountain-dragging',
  'data-fountain-image-selected',
  'data-fountain-image-resizing',
  'data-fountain-media-selected',
  'data-fountain-math-selected',
  'data-fountain-resizing',
  'draggable',
]);

function prepareClone(
  clone: HTMLElement,
  pageNumber: number,
  cloneIndex: number,
  references: PreviewReferences,
  visualOnly = true,
): HTMLElement {
  const prefix = `fountain-preview-${pageNumber}-${cloneIndex}-`;
  const elements = elementsIncluding(clone);
  references.prepare(elements, prefix);
  elements.forEach((element) => {
    const path = element.dataset.fountainPath;
    if (path !== undefined) {
      element.dataset.fountainSourcePath = path;
      delete element.dataset.fountainPath;
    }
    delete element.dataset.fountainTextPath;
    for (const name of element.getAttributeNames()) {
      if (editorAttributes.has(name)) element.removeAttribute(name);
    }
    if (['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(element.tagName)) {
      (element as HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement).disabled = true;
    }
    if (visualOnly && element.matches('a, area, summary, details, audio[controls], video[controls], iframe, embed, object')) {
      element.setAttribute('tabindex', '-1');
    }
  });
  clone.contentEditable = 'false';
  return clone;
}

function maskTextOutsideRange(root: HTMLElement, from: number, to: number): void {
  const view = root.ownerDocument.defaultView;
  if (!view || from < 0 || to < from) return;
  const walker = root.ownerDocument.createTreeWalker(root, view.NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode() as Text | null;
  while (current) {
    nodes.push(current);
    current = walker.nextNode() as Text | null;
  }
  let cursor = 0;
  nodes.forEach((node) => {
    const start = cursor;
    const end = start + node.data.length;
    cursor = end;
    if (end <= from || start >= to) {
      const hidden = root.ownerDocument.createElement('span');
      hidden.style.visibility = 'hidden';
      hidden.textContent = node.data;
      node.replaceWith(hidden);
      return;
    }
    const visibleFrom = Math.max(start, from);
    const visibleTo = Math.min(end, to);
    if (visibleFrom <= start && visibleTo >= end) return;
    const fragment = root.ownerDocument.createDocumentFragment();
    const append = (text: string, visible: boolean) => {
      if (!text) return;
      if (visible) fragment.append(text);
      else {
        const hidden = root.ownerDocument.createElement('span');
        hidden.style.visibility = 'hidden';
        hidden.textContent = text;
        fragment.append(hidden);
      }
    };
    append(node.data.slice(0, Math.max(0, visibleFrom - start)), false);
    append(node.data.slice(Math.max(0, visibleFrom - start), Math.max(0, visibleTo - start)), true);
    append(node.data.slice(Math.max(0, visibleTo - start)), false);
    node.replaceWith(fragment);
  });
}

function sourcePathKey(path: readonly number[]): string {
  return path.join('.');
}

function directListItems(element: HTMLElement): readonly HTMLElement[] {
  return Object.freeze(Array.from(element.children).filter((child): child is HTMLElement => child.tagName === 'LI'));
}

function tableRows(element: HTMLElement): readonly HTMLTableRowElement[] {
  return Object.freeze(Array.from(element.querySelectorAll<HTMLTableRowElement>('tr')).filter((row) => (
    row.closest('table') === element
  )));
}

function structuralClone(
  clone: HTMLElement,
  placement: DOMPageContentPlacement,
): HTMLElement {
  const retained = new Set(placement.sources.flatMap((source) => source.partPaths.map(sourcePathKey)));
  const kind = placement.sources[0]?.kind;
  if (kind === 'list-item') {
    const items = directListItems(clone);
    const firstIndex = items.findIndex((item) => retained.has(item.dataset.fountainSourcePath ?? ''));
    items.forEach((item) => {
      if (!retained.has(item.dataset.fountainSourcePath ?? '')) item.remove();
    });
    if (clone.tagName === 'OL' && firstIndex > 0) {
      const originalStart = Number.parseInt(clone.getAttribute('start') ?? '1', 10);
      clone.setAttribute('start', String((Number.isSafeInteger(originalStart) ? originalStart : 1) + firstIndex));
    }
  } else if (kind === 'block-child') {
    Array.from(clone.children).forEach((child) => {
      const element = child as HTMLElement;
      if (!retained.has(element.dataset.fountainSourcePath ?? '')) element.remove();
    });
  } else if (kind === 'table-row-group') {
    const headers = new Set(repeatedDOMTableRows(tableRows(clone)));
    tableRows(clone).forEach((row) => {
      const repeatHeader = placement.continuedBefore && headers.has(row);
      if (!repeatHeader && !retained.has(row.dataset.fountainSourcePath ?? '')) row.remove();
    });
  }
  return clone;
}

function clonedPlacement(
  blocks: RenderedBlocks,
  placement: DOMPageContentPlacement,
  fragmentCounts: ReadonlyMap<string, number>,
  pageNumber: number,
  cloneIndex: number,
  references: PreviewReferences,
  renderPlacement?: DOMPagePreviewPlacementRenderer,
): HTMLElement | null {
  const first = placement.sources[0];
  if (!first || first.kind === 'manual-break') return null;
  const source = renderedTopLevel(blocks, first.sourcePath);
  if (!source) throw new Error(`No rendered source exists for page placement ${placement.itemId}.`);
  const rendered = renderPlacement?.(Object.freeze({
    document: source.ownerDocument,
    pageNumber,
    placement,
    source,
  }));
  if (rendered !== undefined && (rendered.nodeType !== 1 || rendered.ownerDocument !== source.ownerDocument)) {
    throw new TypeError('renderPlacement must return a source-document HTMLElement.');
  }
  const copy = (rendered ?? source).cloneNode(true) as HTMLElement;
  const complete = placement.fragmentFrom === 0 && placement.fragmentTo === fragmentCounts.get(placement.itemId);
  // Text clips repeat the whole paragraph. Give each bookmark to the sheet
  // showing its first line before resolving cross-page links and local aliases.
  if (!rendered && !complete && first.kind === 'text-line' && source.querySelector('a[id]')) {
    const margin = source.ownerDocument.defaultView?.getComputedStyle(source).marginBlockStart;
    const top = source.getBoundingClientRect().top - (parseFloat(margin ?? '') || 0) + first.clipOffset;
    const anchors = copy.querySelectorAll('a[id]');
    source.querySelectorAll('a[id]').forEach((anchor, index) => {
      const rect = anchor.getClientRects()[0];
      if (!rect) return;
      const center = (rect.top + rect.bottom) / 2;
      if (center < top || center >= top + placement.contentHeight) anchors[index]?.removeAttribute('id');
    });
  }
  const clone = prepareClone(copy, pageNumber, cloneIndex, references);
  clone.dataset.fountainPageItem = placement.itemId;
  if (rendered !== undefined) return clone;
  if (first.kind === 'list-item' || first.kind === 'block-child' || first.kind === 'table-row-group') {
    return structuralClone(clone, placement);
  }
  if (!['text-line', 'custom'].includes(first.kind) || complete) return clone;

  const clip = source.ownerDocument.createElement('div');
  clip.className = 'fountain-page-preview__clip';
  clip.dataset.fountainPageItem = placement.itemId;
  clip.style.display = 'flow-root';
  clip.style.blockSize = `${placement.contentHeight}px`;
  clip.style.overflow = 'hidden';
  clone.style.transform = `translateY(${-first.clipOffset}px)`;
  clone.style.transformOrigin = 'top left';
  clip.appendChild(clone);
  return clip;
}

function clonedTemplate(
  blocks: RenderedBlocks,
  template: ProjectedPageTemplate | undefined,
  pageNumber: number,
  cloneIndex: number,
  references: PreviewReferences,
): HTMLElement | null {
  if (!template) return null;
  const source = renderedTopLevel(blocks, template.sourcePath);
  if (!source) throw new Error(`No rendered source exists for the ${template.kind} ${template.variant} template.`);
  const clone = prepareClone(source.cloneNode(true) as HTMLElement, pageNumber, cloneIndex, references);
  clone.classList.remove(`fountain-page-${template.kind}`);
  clone.dataset.fountainPageTemplate = `${template.kind}:${template.variant}`;
  clone.querySelectorAll<HTMLElement>('[data-fountain-page-field]').forEach((field) => {
    const projected = template.fields.find((candidate) => candidate.kind === field.dataset.fountainPageField);
    if (projected) {
      field.textContent = projected.value;
      field.classList.remove('fountain-page-field');
    }
  });
  return clone;
}

function wireFootnotes(
  page: HTMLElement,
  pageNumber: number,
  destinationPages: ReadonlyMap<string, number>,
): void {
  const anchor = (id: string) => `fountain-preview-${pageNumber}-footnote-${encodeURIComponent(id)}`;
  page.querySelectorAll<HTMLElement>('[data-fountain-footnote-definition]').forEach((definition) => {
    const id = definition.dataset.fountainFootnoteDefinition;
    if (id) definition.id = anchor(id);
  });
  page.querySelectorAll<HTMLElement>('[data-fountain-footnote-reference]').forEach((reference) => {
    const id = reference.dataset.fountainFootnoteReference;
    if (!id) return;
    const destinationPage = destinationPages.get(id) ?? pageNumber;
    reference.querySelectorAll<HTMLAnchorElement>('a').forEach((link) => link.setAttribute(
      'href',
      `#${encodeURIComponent(`fountain-preview-${destinationPage}-footnote-${encodeURIComponent(id)}`)}`,
    ));
  });
}

function footnoteDestinationPages(
  pages: readonly PagePresentationPage[],
): ReadonlyMap<string, number> {
  const destinations = new Map<string, number>();
  pages.forEach((page) => page.footnotes.forEach((footnote) => {
    if (!destinations.has(footnote.id)) destinations.set(footnote.id, page.number);
  }));
  return destinations;
}

function appendFootnotes(
  blocks: RenderedBlocks,
  page: PagePresentationPage,
  target: HTMLElement,
  cloneIndex: () => number,
  fragmentSources: readonly DOMPageFootnoteFragmentSource[],
  references: PreviewReferences,
): void {
  if (!page.footnotes.length) return;
  const footnotes = target.ownerDocument.createElement('section');
  footnotes.className = 'fountain-page-preview__footnotes';
  footnotes.setAttribute('aria-label', `Footnotes for page ${page.number}`);
  page.footnotes.forEach((footnote) => {
    const source = renderedTopLevel(blocks, footnote.sourcePath);
    if (!source) throw new Error(`No rendered source exists for footnote ${footnote.id}.`);
    const sourceClone = source.cloneNode(true) as HTMLElement;
    const complete = footnote.fragmentFrom === undefined
      || (footnote.fragmentFrom === 0 && footnote.fragmentTo === footnote.fragmentCount);
    let exactTextSlice = false;
    if (!complete) {
      const sources = fragmentSources
        .filter((candidate) => candidate.footnoteId === footnote.id)
        .sort((left, right) => left.fragmentIndex - right.fragmentIndex)
        .slice(footnote.fragmentFrom, footnote.fragmentTo);
      if (sources.length === Number(footnote.fragmentTo) - Number(footnote.fragmentFrom)) {
        const first = sources[0];
        const last = sources.at(-1);
        if (first && last) {
          maskTextOutsideRange(sourceClone, first.textFrom, last.textTo);
          exactTextSlice = true;
        }
      }
    }
    const clone = prepareClone(sourceClone, page.number, cloneIndex(), references);
    if (complete) {
      footnotes.appendChild(clone);
      return;
    }
    const clip = target.ownerDocument.createElement('div');
    clip.className = 'fountain-page-preview__footnote-clip';
    clip.dataset.fountainPageFootnote = footnote.id;
    clip.dataset.fountainFootnoteContinuedBefore = String(Boolean(footnote.continuedBefore));
    clip.dataset.fountainFootnoteContinuedAfter = String(Boolean(footnote.continuedAfter));
    clip.dataset.fountainFootnoteExactTextSlice = String(exactTextSlice);
    clip.style.display = 'flow-root';
    clip.style.blockSize = `${footnote.height}px`;
    clip.style.overflow = exactTextSlice ? 'visible' : 'hidden';
    clone.style.transform = `translateY(${-Number(footnote.clipOffset ?? 0)}px)`;
    clone.style.transformOrigin = 'top left';
    clip.appendChild(clone);
    footnotes.appendChild(clip);
  });
  target.appendChild(footnotes);
}

function pageRegion(owner: Document, className: string, height: number): HTMLElement {
  const region = owner.createElement('div');
  region.className = `${className} fountain-editor`;
  region.style.boxSizing = 'border-box';
  region.style.blockSize = `${height}px`;
  region.style.minBlockSize = `${height}px`;
  region.style.minHeight = '0';
  region.style.padding = '0';
  return region;
}

function cssNumber(value: number): string {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function cssNumberToken(value: number): string {
  return cssNumber(value).replaceAll('-', 'm').replaceAll('.', 'p').replaceAll('+', 'p');
}

function physicalPageName(geometry: PageGeometry): string {
  return `fountain-preview-w${cssNumberToken(geometry.size.width)}-h${cssNumberToken(geometry.size.height)}`;
}

function physicalPageStyle(owner: Document, pageName: string, geometry: PageGeometry): HTMLStyleElement {
  const style = owner.createElement('style');
  style.media = 'print';
  style.dataset.fountainPagePrintStyle = pageName;
  const declaration = `size: ${cssNumber(geometry.size.width)}px ${cssNumber(geometry.size.height)}px; margin: 0;`;
  style.textContent = `@page { ${declaration} }\n@page ${pageName} { ${declaration} }`;
  return style;
}

/**
 * Renders a separate read-only paged preview from one measured editor snapshot.
 * The editable source DOM is only cloned and is never moved or annotated.
 */
export function renderDOMPagePreview(
  sourceRoot: HTMLElement,
  target: HTMLElement,
  geometry: PageGeometry,
  snapshot: DOMPageLayoutSnapshot,
  options: DOMPagePreviewOptions = {},
): DOMPagePreviewResult {
  const steps = renderDOMPagePreviewSteps(sourceRoot, target, geometry, snapshot, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * Yield the number of prepared sheets after each sheet. Keep source and
 * snapshot stable between steps. Stop iterating to discard the detached
 * preview. Only the final next() replaces the target and returns the result.
 */
export function* renderDOMPagePreviewSteps(
  sourceRoot: HTMLElement,
  target: HTMLElement,
  geometry: PageGeometry,
  snapshot: DOMPageLayoutSnapshot,
  options: DOMPagePreviewOptions = {},
): Generator<number, DOMPagePreviewResult> {
  if (
    !sourceRoot?.ownerDocument
    || !target?.ownerDocument
    || sourceRoot === target
    || target.contains(sourceRoot)
    || sourceRoot.contains(target)
  ) {
    throw new TypeError('renderDOMPagePreview requires separate source and target elements.');
  }
  if (
    !geometry
    || !finitePositive(geometry.size?.width)
    || !finitePositive(geometry.size?.height)
    || !finitePositive(geometry.bodyHeight)
    || snapshot?.content?.pages.length !== snapshot?.presentation?.pages.length
    || snapshot?.presentation?.pageCount !== snapshot?.presentation?.pages.length
  ) throw new TypeError('renderDOMPagePreview requires valid geometry and a complete page snapshot.');
  const extraClasses = options.className?.trim().split(/\s+/u).filter(Boolean) ?? [];
  const bodyWidth = geometry.size.width - geometry.margins.left - geometry.margins.right;
  if (!finitePositive(bodyWidth) || Math.abs(snapshot.measurement.contentWidth - bodyWidth) > 0.5) {
    throw new TypeError(
      `The preview body width (${bodyWidth}) must match the measured editor width `
      + `(${snapshot.measurement.contentWidth}).`,
    );
  }

  const owner = target.ownerDocument;
  const fragment = owner.createDocumentFragment();
  const pages: HTMLElement[] = [];
  const blocks = new Map<string, HTMLElement>();
  for (const child of sourceRoot.children) {
    const element = child as HTMLElement;
    const path = element.dataset.fountainPath;
    if (path !== undefined && !blocks.has(path)) blocks.set(path, element);
  }
  const fragmentCounts = new Map<string, number>();
  for (const { itemId } of snapshot.measurement.fragmentSources) {
    fragmentCounts.set(itemId, (fragmentCounts.get(itemId) ?? 0) + 1);
  }
  const printPageName = options.includePrintStyles === false ? undefined : physicalPageName(geometry);
  const footnoteDestinations = footnoteDestinationPages(snapshot.presentation.pages);
  const references = new PreviewReferences();
  let cloneCount = 0;
  for (const [pageIndex, contentPage] of snapshot.content.pages.entries()) {
    const presentation = snapshot.presentation.pages[pageIndex];
    if (!presentation || presentation.number !== contentPage.number) {
      throw new TypeError('Page content and presentation numbers must match.');
    }
    const sheet = owner.createElement('article');
    sheet.className = 'fountain-page-preview__sheet';
    sheet.dataset.fountainPage = String(contentPage.number);
    sheet.setAttribute('aria-hidden', 'true');
    sheet.style.boxSizing = 'border-box';
    sheet.style.inlineSize = `${geometry.size.width}px`;
    sheet.style.blockSize = `${geometry.size.height}px`;
    const { top, right, bottom, left } = geometry.margins;
    const mirrored = options.mirrorMargins && contentPage.number % 2 === 0;
    sheet.style.padding = `${top}px ${mirrored ? left : right}px ${bottom}px ${mirrored ? right : left}px`;
    if (printPageName) sheet.style.setProperty('page', printPageName);

    const header = pageRegion(owner, 'fountain-page-preview__header', geometry.headerHeight);
    const projectedHeader = clonedTemplate(blocks, presentation.header, presentation.number, ++cloneCount, references);
    if (projectedHeader) header.appendChild(projectedHeader);
    sheet.appendChild(header);

    const body = pageRegion(owner, 'fountain-page-preview__body', geometry.bodyHeight);
    const content = owner.createElement('div');
    content.className = 'fountain-page-preview__content';
    contentPage.placements.forEach((placement) => {
      const clone = clonedPlacement(
        blocks,
        placement,
        fragmentCounts,
        presentation.number,
        ++cloneCount,
        references,
        options.renderPlacement,
      );
      if (clone) content.appendChild(clone);
    });
    body.appendChild(content);
    appendFootnotes(
      blocks,
      presentation,
      body,
      () => ++cloneCount,
      snapshot.measurement.footnoteSources,
      references,
    );
    sheet.appendChild(body);

    const footer = pageRegion(owner, 'fountain-page-preview__footer', geometry.footerHeight);
    const projectedFooter = clonedTemplate(blocks, presentation.footer, presentation.number, ++cloneCount, references);
    if (projectedFooter) footer.appendChild(projectedFooter);
    sheet.appendChild(footer);
    if (presentation.usedHeight > presentation.availableHeight) sheet.dataset.fountainPageOverflow = 'true';
    wireFootnotes(sheet, presentation.number, footnoteDestinations);
    fragment.appendChild(sheet);
    pages.push(sheet);
    yield pages.length;
  }

  // Resolve across all visual pages, then independently inside the accessible
  // copy. Never let a preview reference escape into the live editor.
  references.finish(pages);
  if (options.includeAccessibleDocument !== false) {
    const accessible = prepareClone(sourceRoot.cloneNode(true) as HTMLElement, 0, 0, references, false);
    references.finish([accessible], true);
    accessible.querySelectorAll('svg a[href], svg a[xlink\\:href]').forEach(link => link.setAttribute('tabindex', '0'));
    accessible.className = 'fountain-page-preview__accessible';
    accessible.setAttribute('role', 'document');
    accessible.setAttribute('aria-label', options.ariaLabel ?? 'Document content');
    fragment.prepend(accessible);
  }
  if (printPageName) fragment.prepend(physicalPageStyle(owner, printPageName, geometry));
  target.replaceChildren(fragment);
  target.classList.add('fountain-page-preview');
  if (extraClasses.length) target.classList.add(...extraClasses);
  target.setAttribute('role', 'region');
  target.setAttribute('aria-label', options.ariaLabel ?? 'Document page preview');
  if (options.includeAccessibleDocument === false) target.setAttribute('aria-hidden', 'true');
  else target.removeAttribute('aria-hidden');
  return Object.freeze({
    root: target,
    pages: Object.freeze(pages),
    ...(printPageName ? { printPageName } : {}),
  });
}
