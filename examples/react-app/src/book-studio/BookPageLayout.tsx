import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Editor, EditorState, HTMLExporter, renderNode, Selection, TableMap, type MountedNodeView, type NodeJSON, type TextMatch } from 'fountainjs-editor';
import { createPageGeometry } from 'fountainjs-editor/pages';
import { layoutDOMPages } from 'fountainjs-editor/pages/dom';
import { renderDOMPagePreviewSteps } from 'fountainjs-editor/pages/preview';
import editorStyles from 'fountainjs-editor/styles.css?inline';
import { clipboardText, tableClipboardText } from '../../../../src/core/clipboard-text';
import { manuscriptStarts } from './chapter-starts';
import { referenceBookmarks } from './chapter-links';
import { referenceHref, referenceTargets } from './ebook-contents';
import type { Replacement } from './BookSearch';
import { replacePassages } from './replace-passages';
import { missingContentsLinks } from './book-contents';
import { importedParagraphFont, bookPrintFlow, markInvalidDestinations, printLinkTargets, type ReviewTarget } from './publication';
import { bookPaper, bookPrintSetup, originalWordPaperLabel, schema, usesBodyHeading, type Book, type BookSection, type BookPageNumbering, type BookPrintSize, type CustomBookPaper } from './project';
import { CustomPaperDialog } from './CustomPaperDialog';
import { RunningHeadersDialog } from './RunningHeadersDialog';
import { hasRunningPageNumbers, printedNumber } from './page-numbering';
import { PageNumbersDialog } from './PageNumbersDialog';
import { incompleteArtwork, previewBlock } from './book-images';
import { paperbackMarginCheck } from './paperback';

const unitsPerMillimetre = 96 / 25.4;
const previewDocument = `<!doctype html><html><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob: https: http:; media-src data: blob: https: http:">
  <base href="about:srcdoc">
  <style>${editorStyles}</style>
  <style>
    body { margin: 0; color: #202822; background: #e9ebe5; font: 17px/1.65 Georgia, serif; }
    #book-page-measure { position: absolute; left: -100000px; top: 0; visibility: hidden; }
    #book-page-measure > .fountain-editor, #book-page-output.fountain-editor {
      min-height: 0; padding: 0; color: inherit; font: inherit; box-shadow: none; overflow-wrap: anywhere;
    }
    #book-page-measure > .fountain-editor, .fountain-page-preview__content {
      display: flex; flex-direction: column; align-items: stretch; min-width: 0;
    }
    #book-page-measure > .fountain-editor > *, .fountain-page-preview__content > * { flex-shrink: 0; }
    /* Browser auto margins collapse a horizontal rule in a column flexbox. */
    :is(#book-page-measure > .fountain-editor, .fountain-page-preview__content) > hr:not([data-fountain-page-break]) {
      margin-inline: 0; border: 0; border-top: 1px solid currentColor;
    }
    /* Measure the unbroken formula itself before pagination, even when its
       display container would normally provide a horizontal scrollbar. */
    .fountain-math--display .fountain-math__output:has(math) {
      display: block; width: max-content; margin-inline: auto;
    }
    #book-page-output.fountain-editor { padding: 12px; gap: 14px; background: transparent; }
    #book-page-output .fountain-page-preview__sheet { background: white; color: inherit; box-shadow: 0 1px 12px #19251c29; }
    #book-page-output :is(.fountain-page-preview__header, .fountain-page-preview__body, .fountain-page-preview__footer) {
      font: inherit; color: inherit;
    }
    :is(#book-page-measure, #book-page-output) h1 { font-size: 2em; }
    :is(#book-page-measure, #book-page-output) :is(h1, h2, h3, h4, h5, h6) { margin-block: 0 .75em; }
    :is(#book-page-measure, #book-page-output) :is(p, ul, ol) { margin-block: 0 .75em; }
    :is(#book-page-measure, #book-page-output) :is([data-fountain-page-header], [data-fountain-page-footer]) {
      display: flow-root; margin: 0; padding: 0; border: 0; background: none;
    }
    #book-page-measure :is(.fountain-page-header, .fountain-page-footer)::before { content: none; }
    #book-page-measure :is(.fountain-page-header, .fountain-page-footer) .fountain-page-field { all: unset; }
    :is(#book-page-measure, #book-page-output) :is([data-fountain-page-header], [data-fountain-page-footer]) > :last-child {
      margin-block-end: 0;
    }
    #book-page-output .fountain-page-preview__footer { display: flex; flex-direction: column; justify-content: end; }
    #book-page-output .fountain-page-preview__footnotes { position: relative; box-shadow: none; }
    #book-page-output .fountain-page-preview__footnotes::before {
      content: ""; position: absolute; inset-block-start: 0; inset-inline-start: 0;
      inline-size: 25%; border-block-start: 1px solid currentColor;
    }
    :is(#book-page-measure, #book-page-output) a { padding-block: 0; }
    :is(#book-page-measure, #book-page-output) a[href] { color: #245947; }
    /* Reserve the number column before measurement so filling it cannot repaginate the book. */
    :is(#book-page-measure, #book-page-output) .book-contents-entry {
      position: relative; padding-inline-end: 3.5em;
    }
    /* One link covers the label and page number, including in the PDF.
       Keep the same wrapping width in the measurement and printed copies. */
    :is(#book-page-measure, #book-page-output) .book-contents-entry:has(> a:only-child) {
      padding-inline-end: 0;
    }
    :is(#book-page-measure, #book-page-output) .book-contents-entry > a:only-child {
      display: block; padding-inline-end: 3.5em;
    }
    #book-page-output .book-contents-entry[data-contents-page]::after {
      pointer-events: none;
      content: attr(data-contents-page); position: absolute; inset-inline-end: 0; inset-block-end: 0;
      font-variant-numeric: tabular-nums;
    }
    :is(#book-page-measure, #book-page-output) .book-print-text-run { white-space: pre-wrap; }
    :is(#book-page-measure, #book-page-output) table[data-fountain-table-layout='fixed'] > tbody > tr > :is(td, th)[data-colwidth] { width: auto !important; }
    :is(#book-page-measure, #book-page-output) table { max-width: 100%; overflow-wrap: anywhere; }
    :is(#book-page-measure, #book-page-output) table:has([data-colwidth]) { table-layout: fixed !important; }
    :is(#book-page-measure, #book-page-output) img {
      max-width: 100%; max-height: var(--book-image-height); object-fit: contain;
    }
    :is(#book-page-measure, #book-page-output) [data-book-page-kind="title"] img {
      width: auto !important; height: auto !important; max-height: var(--book-title-image-height);
    }
    :is(#book-page-measure, #book-page-output) [data-book-page-kind="title"][data-align="center"] img { margin-inline: auto; }
    :is(#book-page-measure, #book-page-output) [data-book-page-kind="title"][data-align="right"] img { margin-left: auto; margin-right: 0; }
    :is(#book-page-measure, #book-page-output) [data-book-page-kind="cover"] img {
      display: block; margin: auto; width: auto !important; height: auto !important;
    }
    :is(#book-page-measure, #book-page-output) :is(figure, .fountain-image) { margin-block: .7em; }
    /* The cover occupies its own sheet. Keep the measured paper dimensions
       while taking running text and the body margins off the artwork. */
    #book-page-output .fountain-page-preview__sheet:has([data-book-page-kind="cover"]) { padding: 0 !important; }
    #book-page-output .fountain-page-preview__sheet:has([data-book-page-kind="cover"]) > :not(.fountain-page-preview__body) { display: none; }
    #book-page-output .fountain-page-preview__sheet:has([data-book-page-kind="cover"]) :is(.fountain-page-preview__body, .fountain-page-preview__content, [data-book-page-kind="cover"], [data-book-page-kind="cover"] *) {
      width: 100% !important; height: 100% !important; max-height: none !important; max-width: none !important;
      margin: 0 !important; padding: 0 !important; object-fit: contain; border-radius: 0 !important;
    }
    #book-page-output [data-fountain-chart-plot] {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    /* The page column is LTR even when individual chapters read RTL. WebKit
       mirrors auto margins on a flex item whose direction differs from its parent. */
    :is(#book-page-measure > .fountain-editor, .fountain-page-preview__content) > figure[data-align] { margin-inline: 0; }
    :is(#book-page-measure > .fountain-editor, .fountain-page-preview__content) > figure[data-align="left"] { align-self: flex-start; }
    :is(#book-page-measure > .fountain-editor, .fountain-page-preview__content) > figure[data-align="center"] { align-self: center; }
    :is(#book-page-measure > .fountain-editor, .fountain-page-preview__content) > figure[data-align="right"] { align-self: flex-end; }
    :is(#book-page-measure, #book-page-output) figure img { display: block; }
    :is(#book-page-measure, #book-page-output) :is(pre, pre code) { white-space: pre-wrap; min-width: 0; }
    :is(#book-page-measure, #book-page-output) .fountain-page-break { display: none; }
    @media screen {
      /* The accessible copy is visually clipped. A one-pixel line width
         forces a browser to wrap an entire novel one word at a time. */
      #book-page-output .fountain-page-preview__accessible:not(:focus-within) {
        width: 100% !important; height: 1px !important;
      }
      /* Scale the completed sheets. CSS zoom changes line metrics in WebKit,
         moving text outside the clips measured at print size. */
      #book-page-viewport {
        --fit: var(--book-fit-page, 1);
        height: calc(var(--book-stack-height) * var(--fit)); overflow: clip;
      }
      html[data-book-zoom="width"] #book-page-viewport { --fit: var(--book-fit-width, 1); }
      #book-page-output {
        box-sizing: border-box; width: calc(100% / var(--fit));
        transform-origin: top left; transform: scale(var(--fit));
      }
      /* The keyboard reading copy reflows independently of the print sheets.
         Their measured height and scale can clip or shrink this copy. */
      #book-page-viewport:has(.fountain-page-preview__accessible:focus-within) { overflow: visible; }
      #book-page-output:has(.fountain-page-preview__accessible:focus-within) {
        width: 100%; transform: none;
      }
      .fountain-page-preview__accessible:focus-within {
        position: fixed; inset: 0; overflow: auto; padding: 12px;
        scroll-padding-block: 12px; background: white;
      }
    }
    @media print {
      body { background: white; }
      #book-page-measure { display: none; }
      #book-page-output.fountain-editor { padding: 0; }
      #book-page-output .fountain-page-preview__sheet { box-shadow: none; }
    }
  </style></head><body>
    <div id="book-page-measure" aria-hidden="true" inert></div>
    <div id="book-page-viewport"><main id="book-page-output" class="fountain-editor"></main></div>
  </body></html>`;

function resolveExternalAddresses(root: HTMLElement, hostBase: string) {
  // Fragment links stay in the srcdoc frame. Relative document assets and
  // ordinary links continue to use the host page's address as their base.
  for (const element of root.querySelectorAll('[href], [src], [poster]')) {
    for (const name of ['href', 'src', 'poster']) {
      const value = element.getAttribute(name)?.trim();
      if (!value || value.startsWith('#') || /^[a-z][a-z\d+.-]*:/iu.test(value)) continue;
      try { element.setAttribute(name, new URL(value, hostBase).href); } catch { /* Invalid addresses stay inert. */ }
    }
  }
}

function focusReadingDestinations(output: HTMLElement) {
  const readingCopy = output.querySelector('.fountain-page-preview__accessible');
  if (!readingCopy) return;
  for (const link of readingCopy.querySelectorAll('a[href^="#"]')) {
    link.setAttribute('tabindex', '0');
    const id = link.getAttribute('href')!.slice(1);
    const bookmark = output.ownerDocument.getElementById(id);
    if (!bookmark || !readingCopy.contains(bookmark)) continue;
    const destination = bookmark.closest<HTMLElement>('h1, h2, h3, h4, h5, h6, p') ?? bookmark;
    if (!destination.id) destination.id = `${id}-reading-target`;
    if (!destination.hasAttribute('tabindex')) destination.tabIndex = -1;
    link.setAttribute('href', `#${destination.id}`);
  }
}

// Extend only a solid edge colour into the unused trim area. Never crop
// artwork or sample external URLs, and leave multicolour edges on paper.
function coverPaper(image: HTMLImageElement, landscapeGap: boolean) {
  if (!image.src.startsWith('data:image/') || !image.naturalWidth) return;
  try {
    const canvas = image.ownerDocument.createElement('canvas');
    canvas.width = canvas.height = 16;
    const context = canvas.getContext('2d');
    if (!context) return;
    const length = landscapeGap ? image.naturalWidth : image.naturalHeight;
    for (const edge of [0, length - 1]) {
      if (landscapeGap) context.drawImage(image, edge, 0, 1, image.naturalHeight, edge ? 1 : 0, 0, 1, 16);
      else context.drawImage(image, 0, edge, image.naturalWidth, 1, edge ? 1 : 0, 0, 1, 16);
    }
    const pixels = context.getImageData(0, 0, 2, 16).data;
    if (pixels[3] !== 255 || pixels.some((v, i) => Math.abs(v - pixels[i % 4]) > 8)) return;
    return 'rgb(' + pixels[0] + ',' + pixels[1] + ',' + pixels[2] + ')';
  } catch { return; }
}

async function waitForImages(root: HTMLElement, signal: AbortSignal) {
  const images = Array.from(root.querySelectorAll('img'));
  images.forEach(image => { image.loading = 'eager'; });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finish = () => {};
  const deadline = new Promise<void>(resolve => {
    finish = resolve;
    timer = setTimeout(finish, 2_500);
    signal.addEventListener('abort', finish, { once: true });
  });
  try {
    const ready = new Set<HTMLImageElement>();
    const checked = new Map<string, boolean>();
    const loads = images.map(async image => {
      const src = image.currentSrc || image.src;
      if (!checked.has(src)) checked.set(src, incompleteArtwork(src));
      if (checked.get(src)) return;
      try { await image.decode(); ready.add(image); }
      catch { /* Keep undecodable images out of the printed manuscript. */ }
    });
    await Promise.race([Promise.all([root.ownerDocument.fonts.ready, ...loads]), deadline]);
    return images.filter(image => !ready.has(image) || !image.complete || !image.naturalWidth);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', finish);
  }
}

function equationWidth(formula: HTMLElement, width: number) {
  const column = formula.dataset.fountainMath === 'block' ? formula : formula.closest<HTMLElement>('p,h1,h2,h3,h4,h5,h6,li,td,th');
  return Math.min(width, column?.clientWidth || width);
}

// Print has no horizontal scrolling. Fit modest overhangs before measuring
// lines, and leave large equations legible for the author to revise.
function fitPrintEquations(root: HTMLElement, width: number) {
  const formulas = Array.from(root.querySelectorAll<HTMLElement>('.fountain-math:has(math)'));
  const sizes = formulas.map(formula => {
    const display = formula.dataset.fountainMath === 'block';
    const output = formula.querySelector<HTMLElement>('.fountain-math__output')!;
    const available = equationWidth(formula, width);
    const needed = display ? output.scrollWidth : formula.scrollWidth;
    return { output, scale: needed > available ? (available - 2) / needed : 1 };
  });
  for (const { output, scale } of sizes) {
    if (scale < 1) output.style.fontSize = Math.max(.8, scale) + 'em';
  }
}

function wideEquationPage(pages: readonly HTMLElement[], width: number) {
  return pages.find(page => Array.from(page.querySelectorAll<HTMLElement>('.fountain-math:has(math)')).some(formula => {
    return formula.scrollWidth > equationWidth(formula, width) + 1;
  }))?.dataset.fountainPage;
}

function pageGeometryWithRunningText(rendered: HTMLElement, setup: ReturnType<typeof bookPrintSetup>,
  paper: ReturnType<typeof createPageGeometry>) {
  const region = (kind: 'header' | 'footer', margin: number, distance: number) => {
    const templates = rendered.querySelectorAll<HTMLElement>(`:scope > [data-fountain-page-${kind}]`);
    if (!templates.length) return { inset: margin, height: 0 };
    const measured = Math.max(...Array.from(templates, element => element.getBoundingClientRect().height));
    // Word measures running text from the sheet edge. Preserve the original body
    // margin when it already clears the running text, otherwise reserve more room.
    const inset = distance * 96 / 72;
    return { inset, height: Math.max(margin - inset, Math.ceil(measured)) };
  };
  const header = region('header', paper.margins.top, setup.word.headerDistance ?? 36);
  const footer = region('footer', paper.margins.bottom, setup.word.footerDistance ?? 36);
  if (!header.height && !footer.height) return paper;
  if (header.inset + header.height + footer.inset + footer.height >= paper.size.height) {
    throw Error('The document’s running headers and footers leave no room for the manuscript. Choose a larger paper size before printing.');
  }
  return createPageGeometry({
    size: setup.size,
    unitsPerMillimetre,
    margins: {
      top: header.inset / unitsPerMillimetre, bottom: footer.inset / unitsPerMillimetre,
      right: paper.margins.right / unitsPerMillimetre, left: paper.margins.left / unitsPerMillimetre,
    },
    headerHeight: header.height,
    footerHeight: footer.height,
  });
}

// A split paragraph is cloned in full on every sheet. Use only the two
// visible endpoints, since Range.toString() across clones includes hidden
// text, running headers and page numbers.
function manuscriptOffset(block: HTMLElement, node: Node, offset: number, start: boolean) {
  const clip = block.parentElement;
  const probe = block.ownerDocument.createRange();
  probe.selectNodeContents(block);
  probe.setEnd(node, offset);
  const position = probe.toString().length;
  if (!clip?.classList.contains('fountain-page-preview__clip')) return position;
  if (node.nodeType !== Node.TEXT_NODE) return;
  const index = start ? offset : offset - 1;
  if (index < 0 || index >= (node as Text).length) return;
  probe.setStart(node, index);
  probe.setEnd(node, index + 1);
  const rect = probe.getClientRects()[0];
  if (!rect || !rect.height) return;
  const bounds = clip.getBoundingClientRect();
  const center = (rect.top + rect.bottom) / 2;
  if (center < bounds.top || center >= bounds.bottom) return;
  return position;
}

// The print renderer inserts empty chapter anchors before the first text run.
// Map by UTF-16 offsets in the original paragraph, never by searching for the
// selected phrase (which may occur several times in one sentence).
function manuscriptSelection(book: Book, block: HTMLElement, range: Range): Selection | undefined {
  const body = book.sections.find(section => section.id === block.dataset.editSection)?.body;
  if (!body) return;
  const path = block.dataset.editBlock!.split('.').map(Number).slice(0, -1);
  const end = range.endContainer;
  const last = block.contains(end) ? block : (end.nodeType === Node.ELEMENT_NODE ? end as Element : end.parentElement)
    ?.closest<HTMLElement>('[data-fountain-page] [data-edit-block]');
  if (!last || last.dataset.editSection !== block.dataset.editSection) return;
  const from = manuscriptOffset(block, range.startContainer, range.startOffset, true);
  const to = manuscriptOffset(last, end, range.endOffset, false);
  if (from === undefined || to === undefined) return;
  if (last === block) return textOffsets(body, path, block, from, to);
  if (path.length !== 1) return;
  if (last.dataset.editBlock === block.dataset.editBlock) {
    if (!block.parentElement?.classList.contains('fountain-page-preview__clip')
      || !last.parentElement?.classList.contains('fountain-page-preview__clip')
      || last.dataset.fountainPageItem !== block.dataset.fountainPageItem || last.textContent !== block.textContent) return;
    return textOffsets(body, path, block, from, to);
  }
  const index = consecutiveParagraphs(body, block, last, path[0]);
  if (index === undefined) return;
  const firstPart = textOffsets(body, path, block, from, block.textContent!.length);
  const lastPart = textOffsets(body, [index], last, 0, to);
  if (!firstPart || !lastPart) return;
  return Selection.range(firstPart.path, firstPart.from, lastPart.endPath, lastPart.to);
}

// Follow body placements only. A page turn can repeat a clipped paragraph,
// but every other placement must advance by exactly one source paragraph.
// A missing source index can represent a manual break or omitted object.
function consecutiveParagraphs(body: NodeJSON, first: HTMLElement, last: HTMLElement, index: number) {
  let placement: Element | null | undefined = first.closest('.fountain-page-preview__clip') ?? first;
  let previousClip: Element | undefined;
  while (placement?.parentElement?.classList.contains('fountain-page-preview__content')) {
    const clipped = placement.classList.contains('fountain-page-preview__clip');
    const item = clipped ? placement.firstElementChild : placement;
    if (!item || item.getAttribute('data-edit-section') !== first.dataset.editSection) return;
    if (item !== first && !(clipped && previousClip
      && previousClip.getAttribute('data-fountain-page-item') === item.getAttribute('data-fountain-page-item'))) index++;
    const paragraph = body.content?.[index];
    if (item.getAttribute('data-edit-block') !== `${index}.0`
      || paragraph?.type !== 'paragraph' || !paragraph.content?.length
      || paragraph.content.some(child => child.type !== 'text')
      || item.textContent !== paragraph.content.map(child => child.text).join('')) return;
    if (item === last) return index;
    previousClip = clipped ? item : undefined;
    placement = placement.nextElementSibling ?? placement.closest('[data-fountain-page]')?.nextElementSibling
      ?.querySelector(':scope > .fountain-page-preview__body > .fountain-page-preview__content')?.firstElementChild;
  }
}

function textOffsets(body: NodeJSON, path: number[], block: HTMLElement, from: number, to: number) {
  let node: NodeJSON | undefined = body;
  for (const index of path) node = node?.content?.[index];
  const children = node?.content;
  if (!children || from >= to || block.textContent !== children.map(child => child.text ?? '').join('')) return;
  let offset = 0;
  let start: { path: number[]; offset: number } | undefined;
  for (const [index, child] of children.entries()) {
    if (child.type !== 'text') {
      // Do not replace inline objects or bookmarks between the endpoints.
      if (start) return;
      continue;
    }
    const end = offset + (child.text?.length ?? 0);
    if (!start && from < end) start = { path: [...path, index], offset: from - offset };
    if (start && to <= end) return Selection.range(start.path, start.offset, [...path, index], to - offset);
    offset = end;
  }
}

// Printed references in an authored list are ordinary prose. Offer a selection
// for review without rewriting text or trusting an ambiguous chapter title.
function typedReferences(book: Book, pages: readonly HTMLElement[], sections: Map<string, BookSection>) {
  const normalize = (title: string) => title.trim().replace(/\s+/gu, ' ').toLowerCase();
  type Destination = { page: string; chapter: string; paragraph?: number };
  const destinations = new Map<string, Map<string, Destination>>();
  function register(title: string, id: string, destination: Destination) {
    const full = normalize(title);
    for (const key of [full, full.replace(/^\d+[.)]\s+/u, '')]) {
      const matches = destinations.get(key) ?? new Map<string, Destination>();
      if (!matches.has(id)) matches.set(id, destination);
      destinations.set(key, matches);
    }
  }
  // Imported chapter starts can still be paragraphs. Use their own printed
  // pages, never a link to the enclosing chapter's first page.
  const starts = new Map<string, string>();
  for (const { section, index, title } of manuscriptStarts(book)) starts.set(section.id + ':' + index, title);
  for (const page of pages) {
    const number = page.dataset.printedNumber ?? page.dataset.fountainPage!;
    for (const element of page.querySelectorAll<HTMLElement>('[data-book-print-section]')) {
      const section = sections.get(element.dataset.bookPrintSection!);
      if (section) register(section.title, 'chapter:' + section.id, { page: number, chapter: section.id });
    }
    if (starts.size) for (const block of page.querySelectorAll<HTMLElement>('p[data-edit-block]')) {
      const path = block.dataset.editBlock!.split('.');
      if (path.length !== 2) continue;
      const key = block.dataset.editSection + ':' + path[0];
      const title = starts.get(key);
      if (title) register(title, 'paragraph:' + key, { page: number, chapter: block.dataset.editSection!, paragraph: Number(path[0]) });
    }
  }

  let bookmarks: ReturnType<typeof referenceBookmarks> | undefined;
  let targets: ReturnType<typeof referenceTargets> | undefined;
  const entries = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const block of page.querySelectorAll<HTMLElement>('[data-edit-block]')) {
      const section = sections.get(block.dataset.editSection!);
      if (!section || !/pg?\.|page/iu.test(block.textContent ?? '')) continue;
      const id = section.id + ':' + block.dataset.editBlock;
      if (seen.has(id)) continue;
      seen.add(id);
      const path = block.dataset.editBlock!.split('.').map(Number).slice(0, -1);
      let node: NodeJSON | undefined = section.body;
      for (const index of path) node = node?.content?.[index];
      // A list item can put the synopsis after a hard break. Like DOM textContent,
      // textOffsets counts only text runs, so breaks add no units to the offset.
      let offset = 0;
      const lines = [''];
      for (const child of node?.content ?? []) {
        if (child.type === 'hard_break') lines.push('');
        else lines[lines.length - 1] += child.text ?? '';
      }
      for (const text of lines) {
        const start = offset;
        offset += text.length;
        const match = /(?<=[\s.–—-])(?:pg?\.\s*|page\s+)(\d{1,6}|[ivxlcdm]{1,12})\s*$/iu.exec(text);
        if (!match) continue;
        const title = text.slice(0, match.index).trim().replace(/(?:[-–—]|\.{2,})$/u, '').trimEnd();
        if (!title) continue;
        const matches = destinations.get(normalize(title));
        const destination = matches?.size === 1 ? matches.values().next().value : undefined;

        const end = start + text.trimEnd().length;
        const selection = textOffsets(section.body, path, block, end - match[1].length, end);
        const target = destination?.chapter;
        const from = start + text.indexOf(title);
        const paragraph = destination?.paragraph;
        const label = textOffsets(section.body, path, block, from, from + title.length);
        const runs = label && node?.content?.slice(label.path.at(-1)!, label.endPath.at(-1)! + 1);
        const suffix = label && selection && node?.content?.slice(label.endPath.at(-1)! + 1, selection.endPath.at(-1)! + 1);
        const linkedSuffix = suffix?.find(run => referenceHref(run) !== undefined);
        let link;
        let warning;
        // A reused title can match a different chapter after renaming. Never
        // offer its page for a citation or for a link to another destination.
        if (linkedSuffix) warning = 'Check linked page reference';
        else if (runs?.some(run => run.marks?.some(mark => mark.type === 'link'))) {
          bookmarks ??= referenceBookmarks(book);
          targets ??= referenceTargets(book, bookmarks.destinations, bookmarks.duplicates);
          const href = referenceHref(runs[0]);
          const linked = href && runs.every(run => referenceHref(run) === href) ? targets.get(href) : undefined;
          if (!linked) warning = 'Check link destination';
          else if (linked.chapter !== target || linked.paragraph !== paragraph) warning = 'Linked to ' + linked.title;
        } else if (label && target && (paragraph !== undefined || target !== section.id)) {
          if (paragraph !== undefined) link = { label, target, paragraph };
          else {
            bookmarks ??= referenceBookmarks(book);
            const bookmark = bookmarks.destinations.get(target);
            if (bookmark) link = { label, bookmark };
          }
        }
        const expected = warning || !label ? undefined : destination?.page;
        entries.push({ key: id + ':' + end, title, section: section.id, selection, written: match[1], expected, warning, label: linkedSuffix ? selection : label, possible: !warning && paragraph !== undefined, link });
      }
    }
  }
  return entries;
}

type Reference = ReturnType<typeof typedReferences>[number];

function linkReviewedTitles(book: Book, entries: Reference[]): Replacement[] {
  const changes: Replacement[] = [];
  // Allocate once per selected paragraph, including repeated references.
  const anchors = new Map<string, Map<number, string>>();
  for (const { link } of entries) {
    if (!link || link.paragraph === undefined) continue;
    const blocks = anchors.get(link.target) ?? new Map<number, string>();
    if (!blocks.has(link.paragraph)) blocks.set(link.paragraph, 'fjs-start-' + crypto.randomUUID());
    anchors.set(link.target, blocks);
  }
  for (const before of book.sections) {
    const labels = entries.filter(entry => entry.section === before.id);
    const blocks = anchors.get(before.id);
    if (!labels.length && !blocks) continue;
    const doc = schema.nodeFromJSON(before.body);
    const tr = EditorState.create({ schema, doc }).createTransaction();
    // Mark from the end so splitting a styled run leaves earlier paths intact.
    for (const { link, title } of labels.reverse()) {
      if (!link) throw Error('No chapter destination.');
      const { path, endPath, from, to } = link.label;
      const parent = path.slice(0, -1);
      const block = parent.reduce((node, index) => node.child(index), doc);
      const bookmark = link.paragraph === undefined ? link.bookmark : anchors.get(link.target)?.get(link.paragraph);
      if (!bookmark) throw Error('Missing destination.');
      const mark = schema.mark('link', { href: '#' + bookmark, target: '_self' });
      let actual = '';
      for (let i = endPath.at(-1)!; i >= path.at(-1)!; i--) {
        const run = block.child(i);
        if (!run.text || run.marks.some(item => item.type.name === 'link')) throw Error('Title changed.');
        const start = i === path.at(-1) ? from : 0;
        const end = i === endPath.at(-1) ? to : run.text.length;
        actual = run.text.slice(start, end) + actual;
        tr.addMark([...parent, i], start, end, mark);
      }
      if (actual !== title) throw Error('Title changed.');
    }
    // Add destinations after marking so the original text paths remain valid.
    let body = tr.doc.toJSON();
    if (blocks) {
      const content = [...(body.content ?? [])];
      for (const [index, id] of blocks) {
        const block = content[index];
        if (block?.type !== 'paragraph') throw Error('Chapter start changed.');
        content[index] = { ...block, content: [{ type: 'html_anchor', attrs: { id } }, ...(block.content ?? [])] };
      }
      body = { ...body, content };
    }
    schema.validate(schema.nodeFromJSON(body));
    changes.push({ before, after: { ...before, body }, count: labels.length });
  }
  return changes;
}

function ReferenceReview({ book, entries, apply, editText, summaryRef }: {
  summaryRef: React.Ref<HTMLElement>;
  book: Book; entries: Reference[]; apply: (source: Book, changes: Replacement[], kind: 'title-links' | 'numbers') => boolean;
  editText: (section: string, selection: Selection) => void;
}) {
  const [linking, setLinking] = useState(false);
  const [selected, setSelected] = useState(new Set<string>());
  const [error, setError] = useState('');
  // Keep numbers split across distinct styles available for manual editing.
  const eligible = new Set(entries.filter(({ selection, expected, written, link }) => linking ? !!link : expected && expected !== written
    && selection && selection.path.join('.') === selection.endPath.join('.')).map(item => item.key));
  const update = () => {
    try {
      if (linking) {
        const changes = linkReviewedTitles(book, entries.filter(entry => selected.has(entry.key)));
        if (changes.length && apply(book, changes, 'title-links')) return;
        throw Error('Layout changed.');
      }
      const groups = new Map<string, Map<TextMatch, string>>();
      for (const { section, selection, expected, written, key } of entries) {
        if (!selected.has(key) || !eligible.has(key) || !selection || !expected) continue;
        const hits = groups.get(section) ?? new Map<TextMatch, string>();
        const { path, endPath, from, to } = selection;
        hits.set({ path, endPath, from, to, text: written }, expected);
        groups.set(section, hits);
      }
      const changes: Replacement[] = [];
      for (const before of book.sections) {
        const hits = groups.get(before.id);
        if (!hits) continue;
        const doc = schema.nodeFromJSON(before.body);
        const revised = replacePassages(doc, [...hits.keys()], hit => {
          const run = hit.path.reduce((node, index) => node.child(index), doc);
          if (run.text?.slice(hit.from, hit.to) !== hit.text) throw Error('Page reference changed.');
          return hits.get(hit)!;
        });
        schema.validate(revised);
        const after = { ...before, body: revised.toJSON() };
        if (usesBodyHeading(before)) after.title = revised.child(0).textContent.trim();
        changes.push({ before, after, count: hits.size });
      }
      if (changes.length && apply(book, changes, 'numbers')) return;
    } catch {
      // Nothing is committed until all selected runs and sections validate.
    }
    setError('Could not apply these changes. Review the layout again or edit the entries individually.');
  };
  return <details className="preview-note typed-references">
    <summary ref={summaryRef}>Review typed page numbers ({entries.filter(item => item.expected !== item.written).length} of {entries.length} to check)</summary>
    <p>Compare each title with its printed page. Select corrections to change the manuscript, or choose Edit to open the number in Write.</p>
    {entries.some(entry => entry.link) && <button onClick={() => {
      setLinking(!linking);
      setSelected(new Set());
      setError('');
    }}>{linking ? 'Back to page numbers' : 'Link titles to chapters'}</button>}
    {linking && <p>Choose titles to link in the manuscript and its exports. Possible chapter starts get a bookmark at the paragraph. Existing links and ambiguous titles are skipped. Printed numbers stay as written.</p>}
    {!!eligible.size && <div className="reference-actions">
      <button onClick={() => setSelected(selected.size === eligible.size ? new Set() : eligible)}>
        {selected.size === eligible.size ? 'Clear selection' : linking ? 'Select all unlinked titles' : 'Select all corrections'}</button>
      <button className="primary" disabled={!selected.size} onClick={update}>{linking ? 'Link selected titles' : 'Update selected numbers'} ({selected.size})</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <ul>{entries.map(({ key, title, written, expected, warning, label, possible, section, selection }) => <li key={key}>
      {eligible.has(key) && <input type="checkbox" aria-label={(linking ? 'Link title for ' : 'Update page number for ') + title}
        checked={selected.has(key)} onChange={event => {
          const next = new Set(selected);
          if (event.currentTarget.checked) next.add(key);
          else next.delete(key);
          setSelected(next);
        }} />}
      <bdi>{title}</bdi>
      <span>{written} {warning ? '· ' + warning : expected === written ? '(matches)' : expected ? '→ ' + expected : '· No unique match'}{possible && ' · Possible chapter start'}</span>
      {warning && label && <button aria-label={'Review link for ' + title}
        onClick={() => editText(section, label)}>Review link</button>}
      {selection && <button aria-label={'Edit page number for ' + title}
        onClick={() => editText(section, selection)}>Edit</button>}
    </li>)}</ul>
  </details>;
}

type PrintFlow = ReturnType<typeof bookPrintFlow>['flow'];

interface PrintPoint {
  index: number;
  position: number;
  nested?: number[];
  cell?: { row: number; column: number; paragraph: number; table: HTMLTableElement };
}

function printPoint(flow: PrintFlow, node: Node, offset: number, start: boolean): PrintPoint | undefined {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  const block = element?.closest<HTMLElement>('[data-fountain-source-path]');
  const path = block?.dataset.fountainSourcePath;
  if (!block || !path || !/^\d+(?:\.\d+)*$/.test(path)
    || !block.closest('[data-fountain-page] .fountain-page-preview__content')) return;
  const [index, ...steps] = path.split('.').map(Number);
  const [row, column, paragraph] = steps;
  const root = flow[index]?.node;
  const table = block.closest('table');
  const cell = steps.length === 3 && root?.type === 'table' && table ? { row, column, paragraph, table } : undefined;
  let source: NodeJSON | undefined = root;
  for (const step of steps) {
    if (!source || (!cell && !['blockquote', 'bullet_list', 'ordered_list', 'task_list', 'list_item', 'task_item'].includes(source.type))) return;
    source = source.content?.[step];
  }
  if (!source || (source.type !== 'paragraph' && source.type !== 'heading')
    || block.textContent !== (source.content ?? []).map(run => run.text).join('')) return;
  const position = manuscriptOffset(block, node, offset, start);
  if (position !== undefined) return { index, position, cell, nested: !cell && steps.length ? steps : undefined };
}

// Trim only the two branches containing the selection boundaries. Keep
// intervening items intact, including task state and ordered list numbers.
function clippedBranch(node: NodeJSON, start?: PrintPoint, end?: PrintPoint, depth = 0): NodeJSON | undefined {
  const left = start?.nested?.[depth], right = end?.nested?.[depth];
  if (left === undefined && right === undefined) return clippedText(node, start?.position, end?.position);
  const content: NodeJSON[] = [];
  const first = left ?? 0;
  for (const [i, child] of (node.content ?? []).entries()) {
    if (i < first || (right !== undefined && i > right)) continue;
    const part = i === left || i === right
      ? clippedBranch(child, i === left ? start : undefined, i === right ? end : undefined, depth + 1)
      : child;
    if (!part) return;
    if (part.content?.length || (i !== left && i !== right)) content.push(part);
  }
  const attrs = first && node.type === 'ordered_list'
    ? { ...node.attrs, start: Number(node.attrs?.start ?? 1) + first } : node.attrs;
  return { ...node, attrs, content };
}

function clippedText(node: NodeJSON, from = 0, to = Infinity): NodeJSON | undefined {
  const content: NodeJSON[] = [];
  let offset = 0;
  for (const run of node.content ?? []) {
    if (run.type === 'html_anchor' && !run.content?.length) continue;
    if (run.type !== 'text' || run.text === undefined) return;
    const text = run.text.slice(Math.max(0, from - offset), Math.max(0, to - offset));
    if (text) content.push({ ...run, text });
    offset += run.text.length;
  }
  return { ...node, content };
}

// Read visible rows in order so starting at a repeated header never pulls
// in the earlier pages. Keep the grid but omit unselected cell contents.
function selectedTable(node: NodeJSON, range: Range, first?: PrintPoint, last?: PrintPoint): NodeJSON | undefined {
  const table = first?.cell?.table ?? last?.cell?.table;
  const index = first?.index ?? last?.index;
  const output = table?.closest('#book-page-output');
  if (!output || index === undefined) return;
  const rows: NodeJSON[] = [];
  const indices: number[] = [];
  let previous = -1;
  const selector = '[data-fountain-page] table[data-fountain-source-path="' + index + '"]';
  for (const part of output.querySelectorAll<HTMLTableElement>(selector)) {
    if (!range.intersectsNode(part)) continue;
    for (const tr of part.rows) {
      if (!range.intersectsNode(tr)) continue;
      const row = Number(tr.dataset.fountainSourcePath?.split('.')[1]);
      const source = node.content?.[row];
      if (!source?.content) return;
      // A continuation can show a header from before the selected start.
      // Source row numbers otherwise increase throughout the range.
      if (row <= previous) continue;
      previous = row;
      const start = first?.cell?.table === part && first.cell.row === row ? first.cell : undefined;
      const end = last?.cell?.table === part && last.cell.row === row ? last.cell : undefined;
      const content: NodeJSON[] = [];
      for (const [column, cell] of source.content.entries()) {
        if ((start && column < start.column) || (end && column > end.column)) {
          content.push({ type: cell.type, attrs: { colspan: cell.attrs?.colspan ?? 1, rowspan: cell.attrs?.rowspan ?? 1 },
            content: [{ type: 'paragraph' }] });
          continue;
        }
        const blocks: NodeJSON[] = [];
        for (const [i, block] of (cell.content ?? []).entries()) {
          if ((start?.column === column && i < start.paragraph) || (end?.column === column && i > end.paragraph)) continue;
          const from = start?.column === column && i === start.paragraph ? first?.position : undefined;
          const to = end?.column === column && i === end.paragraph ? last?.position : undefined;
          const selected = from !== undefined || to !== undefined ? clippedText(block, from, to) : block;
          if (!selected) return;
          blocks.push(selected);
        }
        content.push({ ...cell, content: blocks });
      }
      indices.push(row);
      rows.push({ ...source, content });
    }
  }
  if (!rows.length) return;
  const grid = TableMap.create(schema.nodeFromJSON(node));
  if (!grid.valid) return;
  // Clip spans to the selected rows. A cell starting above the selection
  // still occupies columns here, but its text must stay out of the clipboard.
  const clipped = rows.map((row, i) => {
    const content: NodeJSON[] = [];
    for (let column = 0; column < grid.width; column++) {
      const cell = grid.cellAt(indices[i], column)!;
      if (cell.column !== column || (i && grid.cellAt(indices[i - 1], column) === cell)) continue;
      let rowspan = 1;
      while (i + rowspan < indices.length && indices[i + rowspan] < cell.row + cell.rowspan) rowspan++;
      if (cell.row < indices[i]) {
        content.push({ type: cell.node.type.name, attrs: { colspan: cell.colspan, rowspan }, content: [{ type: 'paragraph' }] });
      } else {
        const selected = row.content![cell.path[1]];
        content.push(rowspan === cell.rowspan ? selected : { ...selected, attrs: { ...selected.attrs, rowspan } });
      }
    }
    return { ...row, content };
  });
  const result = previewBlock({ ...node, content: clipped });
  const slice = TableMap.create(schema.nodeFromJSON(result));
  if (slice.valid && slice.width === grid.width) return result;
}

// Copying can cross a manual break or a generated chapter title.
function clipboardBlock(node: NodeJSON): NodeJSON | undefined {
  if (!['paragraph', 'heading', 'table', 'image_super', 'blockquote', 'bullet_list',
    'ordered_list', 'task_list', 'code_block', 'horizontal_rule'].includes(node.type)) return;
  // Pasting back into this book must not duplicate print bookmark IDs.
  const block = previewBlock(node);
  return block.content ? { ...block, content: block.content.filter(run => run.type !== 'html_anchor') } : block;
}

function printedPassage(flow: PrintFlow, range: Range) {
  const first = printPoint(flow, range.startContainer, range.startOffset, true);
  const last = printPoint(flow, range.endContainer, range.endOffset, false);
  if (!first || !last || first.index > last.index) return;
  if (first.index === last.index && first.nested?.join('.') === last.nested?.join('.') && (!first.cell || !last.cell
    || (first.cell.table === last.cell.table && first.cell.row === last.cell.row && first.cell.column === last.cell.column))) return;
  const blocks: NodeJSON[] = [];
  for (let i = first.index; i <= last.index; i++) {
    const { node } = flow[i];
    if (node.type === 'page_break') continue;
    if (i > first.index && i < last.index) {
      // Complete blocks come from the reading order. A table may have many
      // sheet fragments and repeated header rows, but only one source node.
      const block = clipboardBlock(node);
      if (!block) return;
      blocks.push(block);
      continue;
    }
    const start = i === first.index ? first : undefined;
    const end = i === last.index ? last : undefined;
    const selected = node.type === 'table' ? selectedTable(node, range, start, end)
      : clippedBranch(node, start, end);
    if (!selected) return;
    if (selected.content?.length) blocks.push(previewBlock(selected));
  }
  return blocks.length ? blocks : undefined;
}

function selectedRuns(body: NodeJSON, target: Selection) {
  // The verified endpoints share a paragraph container, including inside
  // a quote, list item or cell. Leave its siblings and wrapper out of the copy.
  let container = body;
  for (const index of target.path.slice(0, -2)) container = container.content![index];
  const [first, startRun] = target.path.slice(-2), [last, endRun] = target.endPath.slice(-2);
  return container.content!.slice(first, last + 1).map((paragraph, index) => {
    const left = index === 0, right = first + index === last;
    const runs = paragraph.content!.slice(left ? startRun : 0, right ? endRun + 1 : undefined);
    return { ...paragraph, content: runs.map((run, i) => ({
      ...run, text: run.text!.slice(left && i === 0 ? target.from : 0, right && i === runs.length - 1 ? target.to : undefined),
    })) };
  });
}

function passageText(fragment: ReturnType<typeof schema.nodeFromJSON>) {
  return clipboardText(fragment, (node, serialize) => {
    if (node.type.name === 'table') return tableClipboardText(TableMap.create(node), serialize);
    if (node.type.name === 'image_super') {
      const alt = String(node.attrs.alt ?? '').trim();
      const caption = (node.content.map(serialize).join('') || String(node.attrs.caption ?? '')).trim();
      if (alt && caption && caption !== alt) return node.textContent + '\n' + caption;
    }
  });
}

function manuscriptBlocks(reading: HTMLElement, flow: PrintFlow, until?: PrintPoint) {
  const blocks: NodeJSON[] = [];
  // Only include sources present in the continuous reading copy. Detached
  // running stories can also exist in flow, outside the printed body.
  for (const child of reading.children) {
    const path = child.getAttribute('data-fountain-source-path');
    const node = path && /^\d+$/.test(path) ? flow[Number(path)]?.node : undefined;
    if (!node) return;
    if (node.type === 'page_break') continue;
    if (until && Number(path) === until.index) {
      if (until.cell) return;
      const tail = clippedBranch(node, undefined, until);
      if (!tail) return;
      if (tail.content?.length) blocks.push(previewBlock(tail));
      return blocks.length ? blocks : undefined;
    }
    const block = clipboardBlock(node);
    if (!block) return;
    blocks.push(block);
  }
  return !until && blocks.length ? blocks : undefined;
}

function manuscriptText(reading: HTMLElement, flow: PrintFlow) {
  // innerText omits generated list markers and collapses merged cells. Keep
  // rendered text for other blocks, including generated references and notes.
  const parts: string[] = [];
  for (const block of reading.children) {
    const path = block.getAttribute('data-fountain-source-path');
    const node = path && /^\d+$/.test(path) ? flow[Number(path)]?.node : undefined;
    if (node?.type === 'page_break') continue;
    if (node && ['ordered_list', 'bullet_list', 'task_list', 'blockquote', 'table', 'image_super'].includes(node.type)) {
      const text = passageText(schema.nodeFromJSON(previewBlock(node)));
      if (text) {
        parts.push(text);
        continue;
      }
    }
    const text = (block as HTMLElement).innerText;
    if (text) parts.push(text);
  }
  return parts.join('\n\n');
}

// A native cross-sheet copy includes clipped lines and running text. Only
// serialize the verified source runs, leaving the user's selection untouched.
async function copyPassage(owner: Document, book: Book, flow: PrintFlow, notice: (message: string) => void, destination: ClipboardEvent | 'text' | 'formatted') {
  const event = typeof destination === 'string' ? undefined : destination;
  const selection = owner.getSelection();
  if (event?.defaultPrevented) return;
  if (!selection?.rangeCount || selection.isCollapsed) {
    if (!event) notice('Select manuscript text on the page first.');
    return;
  }
  const range = selection.getRangeAt(0);
  const element = (node: Node) => node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  const start = element(range.startContainer), end = element(range.endContainer);
  const sheet = start?.closest('[data-fountain-page]');
  const output = owner.getElementById('book-page-output');
  const reading = output?.querySelector<HTMLElement>('.fountain-page-preview__accessible');
  // Select all spans both the reflowing copy and the visual sheets. Copy
  // the continuous text once, without headers, footers or clipped repeats.
  const lastSheet = output?.lastElementChild;
  const spansViews = reading && range.intersectsNode(reading) && !reading.contains(range.endContainer);
  // Select All followed by Shift+Left still intersects the final sheet.
  // Check the actual endpoints before copying any unselected source text.
  const edge = owner.createRange();
  let fromStart = false, toEnd = false;
  if (spansViews && lastSheet?.hasAttribute('data-fountain-page')) {
    edge.selectNodeContents(reading);
    edge.setEnd(range.startContainer, range.startOffset);
    fromStart = !edge.toString();
    if (range.intersectsNode(lastSheet)) {
      edge.selectNodeContents(lastSheet);
      edge.setStart(range.endContainer, range.endOffset);
      toEnd = !edge.toString();
    }
  }
  const whole = reading && fromStart && toEnd;
  const sameSheet = sheet && sheet === end?.closest('[data-fountain-page]');
  const visibleBody = sameSheet && start?.closest('.fountain-page-preview__content')?.contains(range.endContainer)
    && !Array.from(sheet.querySelectorAll('.fountain-page-preview__clip')).some(clip => range.intersectsNode(clip));
  let passage: NodeJSON[] | undefined;
  try {
    if (spansViews && !whole) {
      const until = fromStart && printPoint(flow, range.endContainer, range.endOffset, false);
      if (until) passage = manuscriptBlocks(reading, flow, until);
      if (!passage) {
        event?.preventDefault();
        notice('Copy stopped. Select a passage on the printed pages or select the entire manuscript.');
        return;
      }
    } else if (whole && destination !== 'text') passage = manuscriptBlocks(reading, flow);
    else if (sheet) passage = printedPassage(flow, range);
  } catch {
    event?.preventDefault();
    notice('Unable to copy this selection safely. Copy it from Write instead.');
    return;
  }
  if (!passage && destination === 'formatted' && (whole || reading?.contains(range.commonAncestorContainer))) {
    notice('Use Copy text for this selection. To keep formatting, select a passage on the pages.');
    return;
  }
  if (!passage && (whole || (destination === 'text' && (visibleBody || reading?.contains(range.commonAncestorContainer))))) {
    event?.preventDefault();
    try {
      const text = whole ? manuscriptText(reading, flow) : selection.toString();
      if (!text.trim()) throw Error();
      if (event) {
        if (!event.clipboardData) throw Error();
        event.clipboardData.setData('text/plain', text);
      } else await navigator.clipboard.writeText(text);
      notice(whole ? 'Manuscript text copied once, without running headers or page numbers.' : 'Selected text copied.');
    } catch {
      notice('Unable to copy this passage from the preview. Copy it from Write instead.');
    }
    return;
  }
  if (!passage && event && (sameSheet || reading?.contains(range.commonAncestorContainer))) return;
  if (!passage && !output?.contains(range.commonAncestorContainer)) return;
  event?.preventDefault();
  const block = start?.closest<HTMLElement>('[data-fountain-page] [data-edit-block]');
  const target = !passage && block && manuscriptSelection(book, block, range);
  const section = target && book.sections.find(item => item.id === block?.dataset.editSection);
  const content = passage ?? (section && target ? selectedRuns(section.body, target) : undefined);
  if (!content) {
    notice('Copy stopped. Start and end in body text, or copy this selection from Write.');
    return;
  }
  try {
    const fragment = schema.nodeFromJSON({ type: 'doc', content });
    const text = whole ? manuscriptText(reading, flow) : passageText(fragment);
    if (destination === 'formatted') {
      const html = HTMLExporter.export(fragment, { document: false });
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
      notice(whole ? 'Manuscript copied with formatting.' : 'Selected passage copied with formatting.');
    } else if (!event) {
      await navigator.clipboard.writeText(text);
      notice('Selected text copied.');
    } else {
      if (!event.clipboardData) throw new Error('Clipboard unavailable');
      event.clipboardData.setData('text/plain', text);
      event.clipboardData.setData('text/html', HTMLExporter.export(fragment, { document: false }));
      notice('');
    }
  } catch {
    notice(destination === 'formatted' ? 'Formatted copy unavailable. Try Copy text or copy from Write.'
      : 'Unable to copy this passage from the preview. Copy it from Write instead.');
  }
}

interface MissingPrintImage {
  alt: string;
  source?: { section: string; title: string; path: number[] };
}

// Print inserts headings and opening bookmarks. Follow the rendered path
// back to the original image, never a matching URL or alternative text.
function missingPrintImage(image: HTMLImageElement, flow: ReturnType<typeof bookPrintFlow>['flow'],
  sections: Map<string, Book['sections'][number]>): MissingPrintImage {
  const alt = image.alt.trim() || 'Image without alternative text';
  const key = image.closest<HTMLElement>('[data-fountain-path]')?.dataset.fountainPath;
  if (!key) return { alt };
  const [index, ...nested] = key.split('.').map(Number);
  const item = flow[index];
  const edit = item?.edit;
  const section = edit && sections.get(edit.section);
  if (!edit || !section) return { alt };
  const path = [edit.boundary];
  let printed: NodeJSON | undefined = item.node;
  let original = section.body.content?.[edit.boundary];
  for (const child of nested) {
    if (!printed?.content || !original?.content) return { alt };
    // withBookmark only prepends anchors to paragraphs and headings.
    const offset = printed.content.length - original.content.length;
    if (offset < 0 || child < offset) return { alt };
    path.push(child - offset);
    printed = printed.content[child];
    original = original.content[child - offset];
  }
  if (!original || original !== printed || !['image_super', 'inline_image'].includes(original.type)) return { alt };
  return { alt, source: { section: section.id, title: section.title || 'Untitled', path } };
}

export function BookPageLayout({ book, repairContents, editTarget, editText, activeSection, changePaper, changeHeaders, changeNumbering, changePrintScope, changePrintContents, applyReferences, undoReferences, undoTitleLinks, live = false }: {
  repairContents: () => void;
  editTarget: (section: string, target: ReviewTarget) => void;
  editText: (section: string, selection: Selection) => void;
  book: Book; activeSection: string; changePaper: (size?: BookPrintSize, custom?: CustomBookPaper) => void;
  changeHeaders: (headers?: Book['runningHeaders']) => void;
  changeNumbering: (numbering?: BookPageNumbering) => void;
  applyReferences?: (source: Book, changes: Replacement[], kind: 'title-links' | 'numbers') => boolean;
  undoTitleLinks?: boolean;
  undoReferences?: () => boolean;
  changePrintContents: (include: boolean) => void;
  changePrintScope: (scope: Book['printScope']) => void; live?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const printButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const restoreRetryFocus = useRef(false);
  const referenceSummary = useRef<HTMLElement>(null);
  const restoreReviewFocus = useRef(false);
  // The review and its Undo button can disappear while repaginating. Keep a
  // stable keyboard position until the new summary is ready or the user leaves.
  const finishReview = (changed: boolean) => {
    if (changed) {
      status.current?.focus({ preventScroll: true });
      restoreReviewFocus.current = true;
    }
    return changed;
  };
  const [settings, setSettings] = useState<{ kind: 'paper' | 'numbers' | 'headers'; trigger: HTMLElement }>();
  const [owner, setOwner] = useState<Document>();
  const [zoom, setZoom] = useState('page');
  const [attempt, setAttempt] = useState(0);
  const [settledBook, setSettledBook] = useState(book);
  const lastJump = useRef<{ owner: Document; section: string } | undefined>(undefined);
  const [phase, setPhase] = useState<{ label: string; completed?: number; total?: number; sheets?: boolean }>({ label: 'Preparing manuscript…' });
  const [result, setResult] = useState<{
    book: Book; owner: Document; flow: PrintFlow; attempt: number; pages: number; notice: string; canPrint: boolean; missingImages: MissingPrintImage[];
    references?: ReturnType<typeof typedReferences>;
    paperback?: ReturnType<typeof paperbackMarginCheck>;
  }>();
  const layoutBook = live ? settledBook : book;
  const size = book.printSize ?? (book.wordPaper ? 'word' : 'a4');
  const shown = result?.owner === owner ? result : undefined;
  const current = shown?.book === book && shown.attempt === attempt ? shown : undefined;
  useLayoutEffect(() => {
    if (!current || !restoreReviewFocus.current) return;
    restoreReviewFocus.current = false;
    if (status.current && status.current.ownerDocument.activeElement === status.current) {
      referenceSummary.current?.focus();
    }
  }, [current]);
  const canRetry = shown?.book === book && shown.missingImages.length > 0;
  const [visibleText, setVisibleText] = useState<HTMLElement>();
  const [editNotice, setEditNotice] = useState('');
  const [needsCopyButtons, setNeedsCopyButtons] = useState(false);
  useEffect(() => {
    if (!owner) return;
    // Some browsers suppress even parent-installed listeners inside the
    // script-free print frame. Never relax the sandbox to enable shortcuts.
    let delivered = false;
    const probe = () => { delivered = true; };
    owner.addEventListener('fountain-copy-probe', probe);
    owner.dispatchEvent(new Event('fountain-copy-probe'));
    owner.removeEventListener('fountain-copy-probe', probe);
    setNeedsCopyButtons(!delivered);
  }, [owner]);
  useEffect(() => {
    setEditNotice('');
    if (!current?.pages) return;
    const output = current.owner.getElementById('book-page-output')!;
    const visible = new Set<HTMLElement>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const block = entry.target as HTMLElement;
        if (entry.intersectionRect.height > 0) visible.add(block);
        else visible.delete(block);
      }
      setVisibleText([...visible].sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)[0]);
    }, { root: current.owner });
    output.querySelectorAll('[data-fountain-page] [data-edit-block]').forEach(block => observer.observe(block));
    return () => { observer.disconnect(); setVisibleText(undefined); };
  }, [current]);
  useEffect(() => {
    if (!owner) return;
    const copy = (event: ClipboardEvent) => {
      if (current?.pages) void copyPassage(owner, book, current.flow, setEditNotice, event);
      else event.preventDefault();
    };
    owner.addEventListener('copy', copy);
    return () => owner.removeEventListener('copy', copy);
  }, [owner, current, book]);
  const editParagraph = (exact: boolean) => {
    const selection = current?.owner.getSelection();
    const start = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).startContainer : null;
    const element = start?.nodeType === Node.ELEMENT_NODE ? start as Element : start?.parentElement;
    const selected = element?.closest<HTMLElement>('[data-fountain-page] [data-edit-block]');
    if (start && !selected) {
      setEditNotice('This selection has no editable paragraph. Select manuscript text or clear the selection.');
      return;
    }
    const block = selected ?? visibleText;
    if (!block || !current?.owner.getElementById('book-page-output')?.contains(block)) return;
    const target = exact
      ? selection && start && manuscriptSelection(book, block, selection.getRangeAt(0))
      : Selection.cursor(block.dataset.editBlock!.split('.').map(Number), 0);
    if (!target) {
      setEditNotice('Select text within one paragraph, or consecutive body paragraphs in one section. Avoid manual breaks and embedded objects.');
      return;
    }
    setEditNotice('');
    editText(block.dataset.editSection!, target);
  };
  useEffect(() => {
    if (!live || book === settledBook) return;
    const timer = setTimeout(() => setSettledBook(book), 350);
    return () => clearTimeout(timer);
  }, [book, live, settledBook]);
  useEffect(() => {
    if (owner) owner.documentElement.dataset.bookZoom = zoom;
  }, [owner, zoom]);
  useEffect(() => {
    if (!current || !restoreRetryFocus.current) return;
    restoreRetryFocus.current = false;
    const focus = status.current?.ownerDocument.activeElement;
    if (focus !== status.current?.ownerDocument.body && focus !== retryButton.current) return;
    const next = current.missingImages.length ? retryButton.current : current.canPrint ? printButton.current : status.current;
    next?.focus({ preventScroll: true });
  }, [current]);
  useEffect(() => {
    if (!shown?.pages || (live && lastJump.current?.owner === shown.owner && lastJump.current.section === activeSection)) return;
    const win = shown.owner.defaultView;
    const start = shown.owner.querySelector(`[data-fountain-page] [data-book-print-section="${CSS.escape(activeSection)}"]`);
    const sheet = start?.closest('[data-fountain-page]');
    if (win && sheet) {
      win.scrollTo({ top: win.scrollY + sheet.getBoundingClientRect().top - 8 });
      lastJump.current = { owner: shown.owner, section: activeSection };
    }
  }, [shown, activeSection, live]);

  useEffect(() => {
    const source = owner?.getElementById('book-page-measure');
    const target = owner?.getElementById('book-page-output');
    const iframe = frame.current;
    if (!owner || !source || !target || !iframe) return;
    const controller = new AbortController();
    const { signal } = controller;
    const setup = bookPrintSetup(layoutBook);
    const paper = createPageGeometry({ size: setup.size, margins: setup.margins, unitsPerMillimetre });
    const width = paper.size.width - paper.margins.left - paper.margins.right;
    owner.documentElement.lang = layoutBook.language || 'en';
    owner.title = (layoutBook.title.trim() || 'Untitled manuscript') + ' — Page layout';
    owner.body.style.setProperty('--book-image-height', `${paper.bodyHeight - 44}px`);
    owner.body.style.setProperty('--book-title-image-height', `${paper.bodyHeight * .56}px`);
    source.style.width = `${width}px`;
    const viewport = target.parentElement!;
    const fit = () => {
      const widthScale = Math.max(.1, Math.min(1, (iframe.clientWidth - 40) / paper.size.width));
      const heightScale = Math.max(.1, (iframe.clientHeight - 32) / paper.size.height);
      viewport.style.setProperty('--book-fit-width', String(widthScale));
      viewport.style.setProperty('--book-fit-page', String(Math.min(widthScale, heightScale)));
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(iframe);

    void (async () => {
      try {
        const yieldForPaint = async (message: string) => {
          setPhase({ label: message });
          await new Promise(resolve => setTimeout(resolve, 40));
          signal.throwIfAborted();
        };
        await yieldForPaint('Preparing manuscript…');
        const { document, flow } = bookPrintFlow(layoutBook);
        // Page measurement only needs a static tree. Render into a detached
        // root so progress updates never force layout of a partial manuscript.
        // Keep document-wide paths and context for references and styles.
        const rendered = iframe.ownerDocument.createElement('div');
        rendered.className = 'fountain-editor';
        // Use Studio's read-only NodeViews. In particular, table cell wrappers
        // and image sizing must match Write when computing page breaks.
        const editor = new Editor(EditorState.create({ schema, doc: document }), undefined, false);
        const nodeViews: MountedNodeView[] = [];
        const context = { document, view: { editor }, nodeViews };
        try {
          let position = 0;
          let batchStart = performance.now();
          let lastProgress = batchStart - 200;
          for (const [index, node] of document.content.entries()) {
            rendered.appendChild(renderNode(node, [index], context, position));
            position += node.nodeSize;
            const now = performance.now();
            if (now - batchStart >= 40) {
              if (now - lastProgress >= 200) {
                setPhase({ label: 'Preparing manuscript…', completed: index + 1, total: document.childCount });
                lastProgress = now;
              }
              await new Promise(resolve => setTimeout(resolve, 0));
              signal.throwIfAborted();
              batchStart = performance.now();
            }
          }
        } finally {
          for (const { nodeView } of nodeViews) nodeView.destroy?.();
          nodeViews.length = 0;
          editor.destroy();
        }
        resolveExternalAddresses(rendered, iframe.ownerDocument.baseURI);
        for (const textRun of rendered.querySelectorAll('[data-fountain-text-path]')) {
          if (!textRun.closest('[data-fountain-html-flow]')) textRun.classList.add('book-print-text-run');
        }
        for (const child of rendered.children) {
          const block = child as HTMLElement;
          const item = flow[Number(block.dataset.fountainPath ?? -1)];
          if (item?.kind) block.dataset.bookPageKind = item.kind;
          if (item?.kind === 'contents' && block.querySelector('a[href^="#"]')) block.classList.add('book-contents-entry');
          if (item?.section) block.dataset.bookPrintSection = item.section;
          if (item?.lang && !block.lang) block.lang = item.lang;
          if (item?.dir && !block.dir) block.dir = item.dir;
          if (item && layoutBook.originalEPUB) Object.assign(block.style, importedParagraphFont(item.node));
        }
        markInvalidDestinations(rendered, true);
        // Page clones retain the source path even when earlier rows or list items
        // are removed. Resolve the text leaf in the draft before synthetic bookmarks.
        const sections = new Map(layoutBook.sections.map(section => [section.id, section]));
        for (const block of rendered.querySelectorAll<HTMLElement>(':is(p,h1,h2,h3,h4,h5,h6)[data-fountain-path]')) {
          const [index, ...nested] = block.dataset.fountainPath!.split('.').map(Number);
          const edit = flow[index]?.edit;
          if (!edit) continue;
          const path = [edit.boundary, ...nested];
          let node: NodeJSON | undefined = sections.get(edit.section)?.body;
          for (const child of path) node = node?.content?.[child];
          if (node?.type !== 'paragraph' && node?.type !== 'heading') continue;
          const text = node.content?.findIndex(child => child.type === 'text') ?? -1;
          if (text < 0) continue;
          block.dataset.editSection = edit.section;
          block.dataset.editBlock = [...path, text].join('.');
        }
        source.replaceChildren(rendered);
        await yieldForPaint('Loading illustrations and fonts…');
        const unavailable = await waitForImages(rendered, signal);
        const artwork = rendered.querySelector<HTMLImageElement>('[data-book-page-kind="cover"] img');
        const colour = artwork && coverPaper(artwork, paper.size.width / paper.size.height > artwork.naturalWidth / artwork.naturalHeight);
        if (colour) {
          artwork.style.backgroundColor = colour;
          artwork.style.printColorAdjust = 'exact';
        }
        if (signal.aborted) return;
        const missingImages = unavailable.map(image => missingPrintImage(image, flow, sections));
        for (const image of unavailable) {
          const fallback = owner.createElement('span');
          fallback.textContent = image.alt ? `Image unavailable: ${image.alt}` : 'Image unavailable';
          image.replaceWith(fallback);
        }
        fitPrintEquations(rendered, width);
        const geometry = pageGeometryWithRunningText(rendered, setup, paper);
        await yieldForPaint('Measuring text and arranging pages…');
        const layout = layoutDOMPages(rendered, document, geometry, { omitTrailingCaret: true });
        const win = owner.defaultView;
        const priorScroll = win?.scrollY ?? 0;
        await yieldForPaint('Drawing printed sheets…');
        const sheets = renderDOMPagePreviewSteps(rendered, target, geometry, layout, {
          ariaLabel: 'Printed book pages', mirrorMargins: setup.word.mirrorMargins,
        });
        const total = layout.presentation.pageCount;
        let started = performance.now();
        let step = sheets.next();
        while (!step.done) {
          if (performance.now() - started >= 40 || (step.value === total && total > 20)) {
            if (step.value === total) {
              await yieldForPaint('Finishing links and reading view…');
            } else {
              setPhase({ label: 'Drawing printed sheets…', completed: step.value, total, sheets: true });
              await new Promise(resolve => setTimeout(resolve, 0));
              signal.throwIfAborted();
            }
            started = performance.now();
          }
          step = sheets.next();
        }
        const preview = step.value;
        if (total > 20) {
          source.replaceChildren();
          await yieldForPaint('Checking page references…');
        }
        // Resolve the chapter boundary after text, images and footnotes have flowed.
        // Keep the physical page attributes intact for navigation and print geometry.
        if (layoutBook.pageNumbering?.format === 'roman-front' && !hasRunningPageNumbers(layoutBook)) {
          const start = preview.pages.findIndex(sheet => Array.from(sheet.querySelectorAll<HTMLElement>('[data-book-print-section]'))
            .some(block => sections.get(block.dataset.bookPrintSection!)?.kind === 'chapter'));
          if (start < 0) throw Error('Could not locate the first chapter. Check its contents or choose continuous page numbers.');
          preview.pages.forEach((sheet, index) => {
            const label = printedNumber(index + 1, start + 1);
            sheet.dataset.printedNumber = label;
            for (const field of sheet.querySelectorAll('.fountain-page-preview__footer [data-fountain-page-field="page-number"]')) {
              field.textContent = label;
            }
          });
        }
        // The preview has now resolved internal links to the actual sheet clones.
        for (const entry of target.querySelectorAll<HTMLElement>('[data-fountain-page] .book-contents-entry')) {
          const id = entry.querySelector('a[href^="#"]')?.getAttribute('href')?.slice(1);
          const sheet = id && owner.getElementById(id)?.closest<HTMLElement>('[data-fountain-page]');
          if (sheet && sheet.dataset.fountainPage) entry.dataset.contentsPage = sheet.dataset.printedNumber ?? sheet.dataset.fountainPage;
        }
        focusReadingDestinations(target);
        viewport.style.setProperty('--book-stack-height', target.offsetHeight + 'px');
        if (live && priorScroll) win?.scrollTo({ top: priorScroll });
        const invalidTemplates = layout.presentation.warnings.find(warning => warning.code === 'invalid-template-contract');
        const incomplete = preview.pages.some(page => page.dataset.fountainPageOverflow === 'true') || layout.measurement.warnings.length > 0;
        const widePage = wideEquationPage(preview.pages, width);
        const rawMathPage = preview.pages.find(page => page.querySelector('[data-fountain-math-error]'))?.dataset.fountainPage;
        const canPrint = !incomplete && !invalidTemplates && !widePage;
        const paperback = canPrint && layoutBook.printScope === 'interior'
          ? paperbackMarginCheck(preview.pages.length, geometry.margins, setup.word.mirrorMargins) : undefined;
        const notice = [
          rawMathPage && `An equation on page ${rawMathPage} will print as LaTeX source. Review it before printing.`,
          widePage && `An equation on page ${widePage} is too wide to print. Split it into shorter equations or choose wider paper.`,
          invalidTemplates && `The page templates need attention. ${invalidTemplates.detail}`,
          incomplete && 'Some content could not fit on the selected paper. Choose a larger size or revise the affected content before printing.',
          unavailable.length > 0 && `${unavailable.length} ${unavailable.length === 1 ? 'image' : 'images'} could not be loaded. The pages show the available alternative text.`,
        ].filter(Boolean).join(' ');
        setResult({ book: layoutBook, owner, flow, attempt, pages: preview.pages.length, notice,
          canPrint, paperback, missingImages,
          references: canPrint && !live ? typedReferences(layoutBook, preview.pages, sections) : undefined });
      } catch (error) {
        if (!signal.aborted) {
          target.replaceChildren();
          lastJump.current = undefined;
          setResult({ book: layoutBook, owner, flow: [], attempt, pages: 0, canPrint: false, missingImages: [],
            notice: error instanceof Error ? error.message : 'Could not lay out this manuscript.' });
        }
      } finally {
        if (!signal.aborted) source.replaceChildren();
      }
    })();
    return () => {
      controller.abort();
      resize.disconnect();
      source.replaceChildren();
    };
  }, [layoutBook, owner, live, attempt]);

  const review = useRef<HTMLDialogElement>(null);
  const reviewTitle = useId();
  const [pending, setPending] = useState<{ layout: NonNullable<typeof current>; links: string[]; ambiguous: boolean; references: ReturnType<typeof printLinkTargets> }>();
  useLayoutEffect(() => {
    if (!pending) return;
    if (current !== pending.layout) {
      review.current?.close();
      setPending(undefined);
    } else {
      review.current?.showModal();
      review.current?.querySelector<HTMLButtonElement>('[data-print-cancel]')?.focus({ preventScroll: true });
    }
  }, [current, pending]);
  const retryImages = (restoreFocus: boolean) => {
    restoreRetryFocus.current = restoreFocus;
    setAttempt(previous => previous + 1);
  };
  const requestPrint = () => {
    if (!current?.canPrint) return;
    const links = current.book.omitPrintContents ? [] : missingContentsLinks(current.book);
    const unresolved = new Set(Array.from(current.owner.querySelectorAll(
      '[data-fountain-page] a[data-fountain-unresolved-reference]'), item => item.getAttribute('data-fountain-unresolved-reference')!));
    const conflicts = current.owner.querySelectorAll('[data-fountain-page] a[data-book-ambiguous-reference]');
    for (const item of conflicts) unresolved.add(item.getAttribute('data-book-ambiguous-reference')!);
    const references = printLinkTargets(current.book, unresolved);
    if (!conflicts.length && !links.length && !references.length && !current.missingImages.length) return frame.current?.contentWindow?.print();
    printButton.current?.focus({ preventScroll: true });
    setPending({ layout: current, links, references, ambiguous: !!conflicts.length });
  };
  const closeSettings = () => {
    setSettings(undefined);
    settings?.trigger.focus({ preventScroll: true });
  };
  return <>
    <div className="print-layout-controls">
      <label>Paper size <select value={size} onChange={event => {
        const selected = event.currentTarget.value;
        if (selected === 'custom' && !book.customPaper) setSettings({ kind: 'paper', trigger: event.currentTarget });
        else changePaper(selected === 'word' ? undefined : selected as BookPrintSize);
      }}>
        {book.wordPaper && <option value="word">{originalWordPaperLabel}</option>}
        {Object.entries(bookPaper).map(([key, paper]) => <option key={key} value={key}>{paper.label}</option>)}
        <option value="custom">{book.customPaper ? 'Custom' : 'Custom…'}</option>
      </select></label>
      {size === 'custom' && <button aria-haspopup="dialog" onClick={event =>
        setSettings({ kind: 'paper', trigger: event.currentTarget })}>Custom paper settings</button>}
      <button aria-haspopup="dialog" onClick={event => setSettings({ kind: 'numbers', trigger: event.currentTarget })}>Page numbers</button>
      <button aria-haspopup="dialog" onClick={event => setSettings({ kind: 'headers', trigger: event.currentTarget })}>Running headers</button>
      <label>Print contents <select value={book.printScope ?? 'with-cover'} onChange={event =>
        changePrintScope(event.currentTarget.value === 'interior' ? 'interior' : undefined)}>
        <option value="with-cover">Book with cover</option>
        <option value="interior">Paperback interior (no bleed)</option>
      </select></label>
      <label><input type="checkbox" checked={!book.omitPrintContents}
        onChange={event => changePrintContents(event.currentTarget.checked)} />Add generated contents to print and PDF</label>
      <label>Zoom <select value={zoom} onChange={event => setZoom(event.target.value)}>
        <option value="page">Fit page</option>
        <option value="width">Fit width</option>
      </select></label>
      <button ref={printButton} disabled={!current?.canPrint} onClick={requestPrint}>Print / Save PDF</button>
      {canRetry && <button ref={retryButton} disabled={!current} onClick={event =>
        retryImages(event.currentTarget.ownerDocument.activeElement === event.currentTarget)}>Retry missing images</button>}
    </div>
    <dialog className="paper-settings-dialog print-review" aria-labelledby={reviewTitle} ref={review}
      onClose={() => setPending(undefined)}>
      <h2 id={reviewTitle}>Review before printing</h2>
      {pending && pending.layout === current && <>
        {!!current.missingImages.length && <>
          <p>{current.missingImages.length === 1 ? '1 image' : current.missingImages.length + ' images'} failed to load.
            Printed pages and PDFs will show text instead.</p>
          <ul>{current.missingImages.map(({ alt, source }, i) => <li key={i}>
            <bdi>{alt}</bdi>
            {source && <button onClick={() => {
              review.current?.close();
              editTarget(source.section, { kind: 'image', path: source.path, label: alt });
            }}>Find image {i + 1} in <bdi>{source.title}</bdi></button>}
          </li>)}</ul>
        </>}
        {pending.ambiguous ? <p>Some links have multiple destinations or no destination. The PDF will keep their text or images without a clickable link.
          Choose Check links and images to locate the duplicate bookmarks.</p>
          : !!pending.references.length && <p>These manuscript links have no destination in the PDF. Their text or images will still appear.</p>}
        {!!pending.references.length && <>
          <ul>{pending.references.map(({ section, title, target }, index) => <li key={index}>
            <bdi>{target.label.slice(0, 100)}</bdi>
            <button onClick={() => {
              review.current?.close();
              editTarget(section, target);
            }}>Find link in <bdi>{title}</bdi></button>
          </li>)}</ul>
        </>}
        {!!pending.links.length && <>
          <p>The printed contents will omit {pending.links.length === 1 ? '1 link' : pending.links.length + ' links'} with missing destinations.</p>
          <ul>{pending.links.map((label, i) => <li key={i}><bdi>{label}</bdi></li>)}</ul>
        </>}
        <div className="paragraph-spacing-actions">
          <button data-print-cancel onClick={() => review.current?.close()}>Cancel</button>
          {!!current.missingImages.length && <button className="primary" onClick={() => {
            review.current?.close();
            retryButton.current?.focus({ preventScroll: true });
            retryImages(true);
          }}>Retry missing images</button>}
          {!!pending.links.length && <button className="primary" onClick={() => {
            review.current?.close();
            repairContents();
          }}>Repair contents links</button>}
          <button onClick={() => {
            review.current?.close();
            frame.current?.contentWindow?.print();
          }}>Print anyway</button>
        </div>
      </>}
    </dialog>
    {settings?.kind === 'paper' && <CustomPaperDialog book={book} apply={custom => changePaper('custom', custom)} close={closeSettings} />}
    {settings?.kind === 'headers' && <RunningHeadersDialog book={book} apply={changeHeaders} close={closeSettings} />}
    {settings?.kind === 'numbers' && <PageNumbersDialog book={book} apply={changeNumbering} close={closeSettings} />}
    <div className="preview-note print-navigation">
      <p role="status" ref={status} tabIndex={-1} onBlur={() => { restoreReviewFocus.current = false; }}>{current
      ? [current.pages ? `${current.pages} ${current.pages === 1 ? 'page' : 'pages'} · ${bookPrintSetup(book).label}` : '', current.notice,
          book.omitPrintContents && 'Check any page numbers you typed in your contents. They stay as written.', editNotice].filter(Boolean).join('. ')
      : canRetry ? 'Retrying missing images…' : shown?.pages ? 'Updating pages…' : 'Laying out pages…'}</p>
      <div role="group" aria-label="Edit in Write">
        <button disabled={!current || !visibleText} title="Edit the selected paragraph or the first visible text on the page"
          onMouseDown={event => event.preventDefault()} onClick={() => editParagraph(false)}>Edit paragraph</button>
        <button disabled={!current || !visibleText} title="Open the highlighted text in Write"
          onMouseDown={event => event.preventDefault()} onClick={() => editParagraph(true)}>Edit selection</button>
      </div>
      <div role="group" aria-label="Copy from preview">
        <button disabled={!current?.pages} title="Select the entire print preview for copying"
          onClick={() => {
            const output = current?.owner.getElementById('book-page-output');
            const selection = current?.owner.getSelection();
            if (!output || !selection) return;
            selection.selectAllChildren(output);
            setEditNotice(selection.isCollapsed ? 'Unable to select the manuscript.' :
              'Manuscript selected. Choose Copy text or Copy formatted.');
          }}>Select manuscript</button>
        <button disabled={!current?.pages} title="Copy the selected manuscript text without page numbers or running headers"
          onMouseDown={event => event.preventDefault()} onClick={() => current && void copyPassage(current.owner, book, current.flow, setEditNotice, 'text')}>Copy text</button>
        <button disabled={!current?.pages} title="Copy selected body text with formatting across pages"
          onMouseDown={event => event.preventDefault()} onClick={() => current && void copyPassage(current.owner, book, current.flow, setEditNotice, 'formatted')}>Copy formatted</button>
      </div>
    </div>
    {needsCopyButtons && <p className="preview-note">Use the copy buttons above. Keyboard shortcuts can repeat text across pages in this browser.</p>}
    {undoReferences && <div className="preview-note"><button onClick={() => finishReview(undoReferences())}>{undoTitleLinks ? 'Undo title links' : 'Undo page number updates'}</button></div>}
    {!!current?.references?.length && applyReferences && <ReferenceReview book={book} entries={current.references}
      summaryRef={referenceSummary} apply={(...args) => finishReview(applyReferences(...args))} editText={editText} />}
    {book.printScope === 'interior' && <div className="preview-note paperback-check">
      <p>The separate cover sheet is excluded from the PDF and Word export.</p>
      <div aria-live="polite">{current?.paperback && <>
        <p><strong>KDP no-bleed margin check</strong> · {current.paperback.pages} pages for KDP</p>
        {current.paperback.issues.length > 0
          ? <ul>{current.paperback.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
          : <p>Margins meet KDP’s no-bleed minimums for this page count.</p>}
      </>}</div>
      <a href="https://kdp.amazon.com/en_US/help/topic/G201857950" target="_blank" rel="noreferrer">KDP paperback guidelines ↗</a>
    </div>}
    {!current && <div className="studio-loading">
      <progress aria-label={phase.label} max={phase.total} value={phase.completed} />
      <span role="status">{phase.label}</span>
      {phase.total && phase.completed !== undefined && <span aria-hidden="true">
        {phase.sheets ? phase.completed + ' of ' + phase.total : Math.floor(phase.completed * 100 / phase.total) + '%'}
      </span>}
    </div>}
    <iframe ref={frame} className="preview" title="Manuscript page layout" sandbox="allow-same-origin allow-modals"
      srcDoc={previewDocument} onLoad={event => setOwner(event.currentTarget.contentDocument ?? undefined)} />
  </>;
}
