// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoreExtension, Schema, composeExtensions } from '../src';
import { PagesExtension, createPageGeometry, layoutPages } from '../src/pages';
import { layoutDOMPages, projectDOMPageContent, type DOMPageFlowMeasurement } from '../src/pages/dom';
import { renderDOMPagePreview, renderDOMPagePreviewSteps } from '../src/pages/preview';
import { projectPagePresentation } from '../src/pages/presentation';

function schema() {
  return new Schema(composeExtensions([CoreExtension, PagesExtension]).schema);
}

function rectangle(top: number, height: number): DOMRect {
  return {
    x: 0, y: top, top, bottom: top + height, left: 0, right: 80,
    width: 80, height, toJSON: () => ({}),
  } as DOMRect;
}

afterEach(() => vi.restoreAllMocks());

describe('read-only DOM page preview', () => {
  it.each([true, false])('keeps cross-page HTML/SVG references inside each preview (accessible copy: %s)', includeAccessibleDocument => {
    const model = schema().nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'References' }] },
      { type: 'page_break' },
      { type: 'paragraph', content: [{ type: 'text', text: 'Equation target' }] },
    ] });
    const source = window.document.createElement('div');
    source.innerHTML = '<p data-fountain-path="0" data-height="20"><a href="#equation%20id%3A%CE%B1">Equation</a><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a href="#equation%20id%3A%CE%B1"><text>(1)</text></a><a xlink:href="#equation%20id%3A%CE%B1"><text>Legacy SVG</text></a></svg></p>'
      + '<hr data-fountain-path="1" data-height="0" data-fountain-page-break="true">'
      + '<p data-fountain-path="2" data-height="20"><svg xmlns="http://www.w3.org/2000/svg"><g id="equation id:α"><text>x = y</text></g></svg></p>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.fountainPath ?? 0) * 30, Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({ size: { width: 100, height: 100 }, margins: 10 });
    const snapshot = layoutDOMPages(source, model, geometry, { lineFragmentNodeTypes: [] });
    const before = source.outerHTML;
    const targets = [window.document.createElement('div'), window.document.createElement('div')];
    const staged = window.document.createElement('div');
    staged.textContent = 'Previous';
    const start = () => renderDOMPagePreviewSteps(source, staged, geometry, snapshot, { includeAccessibleDocument });
    expect(start().next()).toEqual({ value: 1, done: false });
    expect(staged.textContent).toBe('Previous');
    const steps = start();
    expect(steps.next()).toEqual({ value: 1, done: false });
    expect(steps.next()).toEqual({ value: 2, done: false });
    expect(staged.textContent).toBe('Previous');
    const complete = steps.next();
    if (!complete.done) throw Error('Expected the completed preview');
    targets.push(staged);
    for (const target of targets) {
      const result = target === staged ? complete.value
        : renderDOMPagePreview(source, target, geometry, snapshot, { includeAccessibleDocument });
      expect(result.pages).toHaveLength(2);
      const destination = result.pages[1].querySelector('[id]')!;
      expect(destination.hasAttribute('tabindex')).toBe(false);
      for (const link of result.pages[0].querySelectorAll('a')) {
        expect(decodeURIComponent((link.getAttribute('href') ?? link.getAttribute('xlink:href'))!.slice(1))).toBe(destination.id);
        expect(link.getAttribute('tabindex')).toBe('-1');
      }
      const accessible = target.querySelector('.fountain-page-preview__accessible');
      if (accessible) {
        const readingDestination = accessible.querySelector('[id]')!;
        expect(readingDestination.getAttribute('tabindex')).toBe('-1');
        for (const link of accessible.querySelectorAll('a')) {
          expect(decodeURIComponent((link.getAttribute('href') ?? link.getAttribute('xlink:href'))!.slice(1))).toBe(readingDestination.id);
          expect(link.getAttribute('tabindex')).toBe(link instanceof window.SVGElement ? '0' : null);
        }
      }
    }
    const allIds = [source, ...targets].flatMap(root => [...root.querySelectorAll('[id]')].map(node => node.id));
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(source.outerHTML).toBe(before);
  });

  it('retains clone-local SVG resources and accessibility IDs, and disables missing fragment targets', () => {
    const model = schema().nodeFromJSON({ type: 'doc', content: [
      { type: 'page_header', attrs: { variant: 'default' }, content: [{ type: 'paragraph' }] },
      { type: 'paragraph' }, { type: 'page_break' }, { type: 'paragraph' },
    ] });
    const source = window.document.createElement('div');
    source.innerHTML = '<header data-fountain-path="0" data-fountain-page-header="default" data-height="10">'
      + '<svg xmlns="http://www.w3.org/2000/svg" aria-labelledby="caption"><title id="caption">Diagram</title><defs><path id="shape" d="M0 0L1 1"/><clipPath id="clip"><use href="#shape"/></clipPath></defs><g clip-path="url(#clip)" style="filter:url(#missing)"><use href="#shape"/></g></svg>'
      + '<label for="field">Label</label><input id="field" aria-describedby="caption"></header>'
      + '<p data-fountain-path="1" data-height="20"><a href="#absent">Missing</a><a href="#bad%zz">Malformed</a><a href="https://example.org/#outside">External</a><svg><a href="#missing-svg"><text>Missing SVG</text></a></svg></p>'
      + '<hr data-fountain-path="2" data-fountain-page-break="true" data-height="0">'
      + '<p data-fountain-path="3" data-height="20" data-source="url(#shape)">Second page</p>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.fountainPath ?? 0) * 30, Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({ size: { width: 100, height: 100 }, margins: 10, headerHeight: 10 });
    const snapshot = layoutDOMPages(source, model, geometry, { lineFragmentNodeTypes: [] });
    const target = window.document.createElement('div');
    const before = source.outerHTML;
    const result = renderDOMPagePreview(source, target, geometry, snapshot);
    expect(result.pages).toHaveLength(2);
    for (const sheet of result.pages) {
      const header = sheet.querySelector('header')!;
      const shape = header.querySelector('path')!;
      for (const use of header.querySelectorAll('use')) expect(use.getAttribute('href')).toBe(`#${shape.id}`);
      expect(header.querySelector('g')!.getAttribute('clip-path')).toBe(`url(#${header.querySelector('clipPath')!.id})`);
      expect(header.querySelector('g')!.getAttribute('style')).toBe('filter:none');
      expect(header.querySelector('svg')!.getAttribute('aria-labelledby')).toBe(header.querySelector('title')!.id);
      expect(header.querySelector('label')!.htmlFor).toBe(header.querySelector('input')!.id);
      expect(header.querySelector('input')!.getAttribute('aria-describedby')).toBe(header.querySelector('title')!.id);
    }
    for (const group of [result.pages[0], target.querySelector('.fountain-page-preview__accessible')!]) {
      for (const name of ['absent', 'bad%zz', 'missing-svg']) {
        const link = group.querySelector(`[data-fountain-unresolved-reference="${name}"]`)!;
        expect(link.hasAttribute('href')).toBe(false);
        expect(link.getAttribute('aria-disabled')).toBe('true');
        expect(link.getAttribute('tabindex')).not.toBe('0');
      }
      expect(group.querySelector('a[href^="https"]')!.getAttribute('href')).toBe('https://example.org/#outside');
    }
    const ids = [...target.querySelectorAll('[id]')].map(element => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.pages[1].querySelector('[data-source]')!.getAttribute('data-source')).toBe('url(#shape)');
    expect(source.outerHTML).toBe(before);
  });

  it('does not link back to a source target omitted by a host print projection', () => {
    const model = schema().nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }, { type: 'paragraph' }] });
    const source = window.document.createElement('div');
    source.innerHTML = '<p data-fountain-path="0"><a href="#omitted">Figure</a> <a href="#figure-details">Details</a></p>'
      + '<p data-fountain-path="1" id="omitted">Interactive figure <a id="figure-details" href="https://example.org/">More details</a></p>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rectangle(0, 20));
    const geometry = createPageGeometry({ size: { width: 100, height: 100 }, margins: 10 });
    const snapshot = layoutDOMPages(source, model, geometry, { lineFragmentNodeTypes: [] });
    const target = window.document.createElement('div');
    const result = renderDOMPagePreview(source, target, geometry, snapshot, {
      renderPlacement: ({ source: block, document }) => block.id === 'omitted' ? document.createElement('figure') : undefined,
    });
    const visualLink = result.pages[0].querySelector('a')!;
    expect(visualLink.hasAttribute('href')).toBe(false);
    expect(visualLink.getAttribute('data-fountain-unresolved-reference')).toBe('omitted');
    const accessible = target.querySelector('.fountain-page-preview__accessible')!;
    expect(accessible.querySelector('a')!.getAttribute('href')).toBe(`#${accessible.querySelector('[id]')!.id}`);
    const details = accessible.querySelector('a[href^="https"]')!;
    expect(accessible.querySelectorAll('a')[1].getAttribute('href')).toBe(`#${details.id}`);
    expect(details.hasAttribute('tabindex')).toBe(false);
    expect(source.querySelector('a')!.getAttribute('href')).toBe('#omitted');
  });

  it('renders repeated furniture, fields, body slices, and linked footnotes without touching the editor', () => {
    const document = schema().nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'page_header', attrs: { variant: 'default' }, content: [{
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Page ' },
            { type: 'page_field', attrs: { kind: 'page-number' } },
            { type: 'text', text: ' / ' },
            { type: 'page_field', attrs: { kind: 'page-count' } },
          ],
        }] },
        { type: 'paragraph', content: [
          { type: 'text', text: 'Claim' },
          { type: 'footnote_reference', attrs: { id: 'proof' } },
        ] },
        { type: 'page_break' },
        { type: 'paragraph', content: [
          { type: 'text', text: 'After break, repeated proof' },
          { type: 'footnote_reference', attrs: { id: 'proof' } },
        ] },
        { type: 'page_footer', attrs: { variant: 'default' }, content: [{
          type: 'paragraph', content: [{ type: 'text', text: 'Confidential' }],
        }] },
        { type: 'footnote_definition', attrs: { id: 'proof' }, content: [{
          type: 'paragraph', content: [{ type: 'text', text: 'Evidence' }],
        }] },
      ],
    });
    const source = window.document.createElement('div');
    source.contentEditable = 'true';
    source.innerHTML = `
      <header data-fountain-path="0" data-fountain-page-header="default" data-height="8"><p data-fountain-path="0.0">Page <span class="fountain-page-field" data-fountain-path="0.0.1" data-fountain-page-field="page-number" data-fountain-selected-node="true">{page}</span> / <span class="fountain-page-field" data-fountain-path="0.0.3" data-fountain-page-field="page-count">{pages}</span></p></header>
      <p data-fountain-path="1" data-height="20">Claim<sup data-fountain-path="1.1" data-fountain-footnote-reference="proof"><a href="#fountain-footnote-proof">proof</a></sup></p>
      <hr data-fountain-path="2" data-fountain-page-break="true" data-height="0">
      <p data-fountain-path="3" data-height="20">After break, repeated proof<sup data-fountain-path="3.1" data-fountain-footnote-reference="proof"><a href="#fountain-footnote-proof">proof</a></sup></p>
      <footer data-fountain-path="4" data-fountain-page-footer="default" data-height="8"><p data-fountain-path="4.0">Confidential</p></footer>
      <section id="fountain-footnote-proof" data-fountain-path="5" data-fountain-footnote-definition="proof" data-height="10"><p data-fountain-path="5.0">Evidence</p></section>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.fountainPath?.split('.')[0] ?? 0) * 30, Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({
      size: { width: 100, height: 70 }, margins: 10, headerHeight: 8, footerHeight: 8,
    });
    const snapshot = layoutDOMPages(source, document, geometry, { lineFragmentNodeTypes: [] });
    const before = source.outerHTML;
    const target = window.document.createElement('div');

    const result = renderDOMPagePreview(source, target, geometry, snapshot, {
      ariaLabel: 'Report preview',
      className: 'report compact',
    });

    expect(result.pages).toHaveLength(2);
    expect(result.printPageName).toBe('fountain-preview-w100-h70');
    expect(target.querySelector('style[data-fountain-page-print-style]')?.textContent)
      .toContain('@page { size: 100px 70px; margin: 0; }');
    expect(target.querySelector('style[data-fountain-page-print-style]')?.textContent)
      .toContain('@page fountain-preview-w100-h70 { size: 100px 70px; margin: 0; }');
    expect(result.pages.every((page) => page.style.getPropertyValue('page') === result.printPageName)).toBe(true);
    expect(target.getAttribute('aria-label')).toBe('Report preview');
    expect(target.classList.contains('report')).toBe(true);
    expect(target.classList.contains('compact')).toBe(true);
    expect(target.querySelectorAll('.fountain-page-preview__accessible')).toHaveLength(1);
    expect(target.querySelectorAll('[data-fountain-page]')).toHaveLength(2);
    expect(result.pages.every((page) => page.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(result.pages[0]?.querySelector('.fountain-page-preview__header')?.textContent).toContain('Page 1 / 2');
    expect(result.pages[1]?.querySelector('.fountain-page-preview__header')?.textContent).toContain('Page 2 / 2');
    expect(result.pages.flatMap((page) => [...page.querySelectorAll('.fountain-page-field')])).toHaveLength(0);
    expect(result.pages.flatMap((page) => [...page.querySelectorAll('[data-fountain-selected-node]')])).toHaveLength(0);
    expect(result.pages[0]?.querySelector('.fountain-page-preview__footer')?.textContent).toContain('Confidential');
    expect(result.pages[0]?.querySelector('[data-fountain-page-break]')).toBeNull();
    expect(result.pages[1]?.querySelector('.fountain-page-preview__content')?.textContent).toContain('After break');
    const references = result.pages.map((page) => (
      page.querySelector<HTMLAnchorElement>('[data-fountain-footnote-reference] a')
    ));
    const definition = result.pages[0]?.querySelector<HTMLElement>('[data-fountain-footnote-definition]');
    expect(references.map((reference) => reference?.getAttribute('href'))).toEqual([
      `#${definition?.id}`,
      `#${definition?.id}`,
    ]);
    expect(references.every((reference) => reference?.getAttribute('tabindex') === '-1')).toBe(true);
    expect(target.querySelector('[contenteditable="true"]')).toBeNull();
    expect(source.outerHTML).toBe(before);
    expect(Object.isFrozen(result.pages)).toBe(true);
  });

  it('clips every long-footnote continuation to its assigned measured fragments', () => {
    const document = schema().nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'Claim' },
          { type: 'footnote_reference', attrs: { id: 'long' } },
        ] },
        { type: 'footnote_definition', attrs: { id: 'long' }, content: [{
          type: 'paragraph', content: [{ type: 'text', text: 'One two three four' }],
        }] },
      ],
    });
    const source = window.document.createElement('div');
    source.innerHTML = `
      <p data-fountain-path="0">Claim<sup data-fountain-footnote-reference="long"><a href="#fountain-footnote-long">long</a></sup></p>
      <section id="fountain-footnote-long" data-fountain-path="1" data-fountain-footnote-definition="long"><p data-fountain-path="1.0">One <strong>two</strong><span> three </span><em>four</em></p></section>
    `;
    const note = Object.freeze({
      id: 'long',
      height: 40,
      fragments: Object.freeze([1, 2, 3, 4].map((number) => Object.freeze({ id: `note-line-${number}`, height: 10 }))),
    });
    const item = Object.freeze({
      id: 'block:0:paragraph',
      fragments: Object.freeze([Object.freeze({ id: 'block:0:paragraph:whole', height: 20, footnotes: Object.freeze([note]) })]),
    });
    const measurement: DOMPageFlowMeasurement = Object.freeze({
      items: Object.freeze([item]),
      fragmentSources: Object.freeze([Object.freeze({
        itemId: item.id,
        fragmentId: 'block:0:paragraph:whole',
        fragmentIndex: 0,
        kind: 'whole' as const,
        sourcePath: Object.freeze([0]),
        partPaths: Object.freeze([]),
        clipOffset: 0,
        height: 20,
      })]),
      footnoteSources: Object.freeze([
        Object.freeze({ footnoteId: 'long', fragmentId: 'note-line-1', fragmentIndex: 0, textFrom: 0, textTo: 4 }),
        Object.freeze({ footnoteId: 'long', fragmentId: 'note-line-2', fragmentIndex: 1, textFrom: 4, textTo: 13 }),
        Object.freeze({ footnoteId: 'long', fragmentId: 'note-line-3', fragmentIndex: 2, textFrom: 13, textTo: 14 }),
        Object.freeze({ footnoteId: 'long', fragmentId: 'note-line-4', fragmentIndex: 3, textFrom: 14, textTo: 18 }),
      ]),
      templates: Object.freeze([]),
      warnings: Object.freeze([]),
      contentWidth: 80,
      measurementCount: 0,
    });
    const geometry = createPageGeometry({ size: { width: 100, height: 60 }, margins: 10 });
    const layout = layoutPages(measurement.items, geometry);
    const snapshot = Object.freeze({
      measurement,
      layout,
      content: projectDOMPageContent(measurement, layout),
      presentation: projectPagePresentation(document, layout),
    });
    const target = window.document.createElement('div');
    const before = source.outerHTML;

    const result = renderDOMPagePreview(source, target, geometry, snapshot);

    expect(result.pages).toHaveLength(2);
    const clips = [...target.querySelectorAll<HTMLElement>('.fountain-page-preview__footnote-clip')];
    expect(clips).toHaveLength(2);
    expect(clips.map((clip) => ({
      height: clip.style.blockSize,
      before: clip.dataset.fountainFootnoteContinuedBefore,
      after: clip.dataset.fountainFootnoteContinuedAfter,
      transform: clip.firstElementChild instanceof HTMLElement ? clip.firstElementChild.style.transform : '',
    }))).toEqual([
      { height: '20px', before: 'false', after: 'true', transform: 'translateY(0px)' },
      { height: '20px', before: 'true', after: 'false', transform: 'translateY(-20px)' },
    ]);
    const reference = result.pages[0]?.querySelector<HTMLAnchorElement>('[data-fountain-footnote-reference] a');
    const definition = result.pages[0]?.querySelector<HTMLElement>('[data-fountain-footnote-definition]');
    expect(reference?.getAttribute('href')).toBe(`#${definition?.id}`);
    expect(result.pages[1]?.querySelector('[data-fountain-footnote-definition]')?.id).not.toBe(definition?.id);
    const visibleFootnoteText = (page: HTMLElement) => {
      const definition = page.querySelector<HTMLElement>('[data-fountain-footnote-definition]');
      if (!definition) return '';
      const walker = window.document.createTreeWalker(definition, window.NodeFilter.SHOW_TEXT);
      const visible: string[] = [];
      let text = walker.nextNode() as Text | null;
      while (text) {
        if (!text.parentElement?.closest('[style*="visibility: hidden"]')) visible.push(text.data);
        text = walker.nextNode() as Text | null;
      }
      return visible.join('');
    };
    expect(result.pages.map(visibleFootnoteText)).toEqual(['One two three', ' four']);
    expect(result.pages.map((page) => (
      page.querySelector<HTMLElement>('.fountain-page-preview__footnote-clip')
        ?.dataset.fountainFootnoteExactTextSlice
    ))).toEqual(['true', 'true']);
    expect(source.outerHTML).toBe(before);
  });

  it('projects one canonical blockquote child per continued page', () => {
    const document = schema().nodeFromJSON({
      type: 'doc',
      content: [{
        type: 'blockquote',
        content: ['First quote block', 'Second quote block', 'Third quote block'].map((text) => ({
          type: 'paragraph', content: [{ type: 'text', text }],
        })),
      }],
    });
    const source = window.document.createElement('div');
    source.innerHTML = `
      <blockquote data-fountain-path="0" data-height="75">
        <p data-fountain-path="0.0" data-top="5" data-height="20">First quote block</p>
        <p data-fountain-path="0.1" data-top="25" data-height="20">Second quote block</p>
        <p data-fountain-path="0.2" data-top="45" data-height="20">Third quote block</p>
      </blockquote>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.top ?? 0), Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({ size: { width: 100, height: 70 }, margins: 10 });
    const snapshot = layoutDOMPages(source, document, geometry, { lineFragmentNodeTypes: [] });
    const target = window.document.createElement('div');
    const before = source.outerHTML;

    const result = renderDOMPagePreview(source, target, geometry, snapshot);

    expect(result.pages).toHaveLength(3);
    expect(result.pages.map((page) => (
      [...page.querySelectorAll('blockquote > p')].map((paragraph) => paragraph.textContent)
    ))).toEqual([
      ['First quote block'],
      ['Second quote block'],
      ['Third quote block'],
    ]);
    expect(result.pages.every((page) => page.querySelectorAll('blockquote').length === 1)).toBe(true);
    expect(source.outerHTML).toBe(before);
  });

  it('projects host-declared custom continuations with a sanitized placement renderer', () => {
    const document = schema().nodeFromJSON({
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Canonical widget' }] }],
    });
    const source = window.document.createElement('div');
    source.innerHTML = `
      <section data-fountain-path="0" data-top="0" data-height="90">
        <div data-custom-fragment="one" data-top="0" data-height="30">Live one</div>
        <div data-custom-fragment="two" data-top="30" data-height="30">Live two</div>
        <div data-custom-fragment="three" data-top="60" data-height="30">Live three</div>
      </section>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.top ?? 0), Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({ size: { width: 90, height: 50 }, margins: 5 });
    const snapshot = layoutDOMPages(source, document, geometry, {
      blockContinuation: ({ element }) => ({
        fragments: [...element.querySelectorAll<HTMLElement>('[data-custom-fragment]')],
      }),
    });
    const before = source.outerHTML;
    const target = window.document.createElement('div');
    const rendered: string[] = [];

    const result = renderDOMPagePreview(source, target, geometry, snapshot, {
      renderPlacement: ({ document: owner, placement }) => {
        const section = owner.createElement('section');
        const label = `Rendered fragments ${placement.fragmentFrom}:${placement.fragmentTo}`;
        section.textContent = label;
        section.setAttribute('contenteditable', 'true');
        rendered.push(label);
        return section;
      },
    });

    expect(result.pages).toHaveLength(3);
    expect(rendered).toEqual([
      'Rendered fragments 0:1',
      'Rendered fragments 1:2',
      'Rendered fragments 2:3',
    ]);
    expect(result.pages.map((page) => page.querySelector('.fountain-page-preview__content')?.textContent))
      .toEqual(rendered);
    expect(target.querySelector('[contenteditable="true"]')).toBeNull();
    expect(source.outerHTML).toBe(before);
  });

  it('normalizes physical page CSS and names without floating-point artifacts', () => {
    const document = schema().nodeFromJSON({
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Physical page' }] }],
    });
    const source = window.document.createElement('div');
    source.innerHTML = '<p data-fountain-path="0" data-height="10">Physical page</p>';
    let measuredWidth = 0;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      const height = Number(this.dataset.height ?? 0);
      return {
        x: 0, y: 0, top: 0, bottom: height, left: 0, right: measuredWidth,
        width: measuredWidth, height, toJSON: () => ({}),
      } as DOMRect;
    });

    for (const format of [
      {
        size: 'a4', cssWidth: '793.700787', cssHeight: '1122.519685',
        pageName: 'fountain-preview-w793p700787-h1122p519685',
      },
      {
        size: 'letter', cssWidth: '816', cssHeight: '1056',
        pageName: 'fountain-preview-w816-h1056',
      },
    ] as const) {
      const geometry = createPageGeometry({
        size: format.size, margins: 12.7, unitsPerMillimetre: 96 / 25.4,
      });
      measuredWidth = geometry.size.width - geometry.margins.left - geometry.margins.right;
      const snapshot = layoutDOMPages(source, document, geometry, { lineFragmentNodeTypes: [] });
      const target = window.document.createElement('div');
      const result = renderDOMPagePreview(source, target, geometry, snapshot);

      expect(result.printPageName).toBe(format.pageName);
      expect(target.querySelector('style[data-fountain-page-print-style]')?.textContent)
        .toContain(`@page { size: ${format.cssWidth}px ${format.cssHeight}px; margin: 0; }`);
      expect(result.pages[0]?.style.getPropertyValue('page')).toBe(format.pageName);
    }
  });

  it('uses a sanitized host print projection without moving custom source DOM', () => {
    const document = schema().nodeFromJSON({
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Live widget' }] }],
    });
    const source = window.document.createElement('div');
    source.innerHTML = '<p data-fountain-path="0" data-height="20">Live widget</p>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(0, Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({ size: { width: 100, height: 100 }, margins: 10 });
    const snapshot = layoutDOMPages(source, document, geometry, { lineFragmentNodeTypes: [] });
    const target = window.document.createElement('div');
    const projection = window.document.createElement('figure');
    projection.id = 'print-widget';
    projection.dataset.fountainPath = 'host-owned';
    projection.innerHTML = '<figcaption>Printable widget</figcaption><button type="button">Live action</button>'
      + '<details><summary>Printable details</summary>More information</details>'
      + '<video controls></video><audio controls></audio><iframe title="Embedded document"></iframe>';
    let seen: unknown;

    const result = renderDOMPagePreview(source, target, geometry, snapshot, {
      renderPlacement: (context) => {
        seen = context;
        return projection;
      },
    });

    expect(seen).toMatchObject({
      document: window.document,
      pageNumber: 1,
      source: source.firstElementChild,
      placement: snapshot.content.pages[0]?.placements[0],
    });
    expect(Object.isFrozen(seen)).toBe(true);
    const rendered = result.pages[0]?.querySelector<HTMLElement>('[data-fountain-page-item]');
    expect(rendered?.tagName).toBe('FIGURE');
    expect(rendered?.textContent).toContain('Printable widget');
    expect(rendered?.id).toMatch(/^fountain-preview-\d+-\d+$/u);
    expect(rendered?.id).not.toBe('print-widget');
    expect(rendered?.hasAttribute('data-fountain-path')).toBe(false);
    expect(rendered?.contentEditable).toBe('false');
    expect(rendered?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
    for (const selector of ['details', 'summary', 'video', 'audio', 'iframe']) {
      expect(rendered?.querySelector(selector)?.getAttribute('tabindex')).toBe('-1');
      expect(projection.querySelector(selector)?.hasAttribute('tabindex')).toBe(false);
    }
    expect(projection.id).toBe('print-widget');
    expect(projection.dataset.fountainPath).toBe('host-owned');
    expect(projection.querySelector<HTMLButtonElement>('button')?.disabled).toBe(false);
    expect(projection.isConnected).toBe(false);
    expect(source.textContent).toBe('Live widget');

    const foreign = window.document.implementation.createHTMLDocument().createElement('div');
    expect(() => renderDOMPagePreview(source, window.document.createElement('div'), geometry, snapshot, {
      renderPlacement: () => foreign,
    })).toThrow(/source-document/);
  });

  it('keeps only assigned ordered-list items and continues numbering on later pages', () => {
    const document = schema().nodeFromJSON({
      type: 'doc',
      content: [{
        type: 'ordered_list',
        content: [1, 2, 3].map((number) => ({
          type: 'list_item',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: `Item ${number}` }] }],
        })),
      }],
    });
    const source = window.document.createElement('div');
    source.innerHTML = `
      <ol data-fountain-path="0" data-height="60">
        <li data-fountain-path="0.0" data-height="20">Item 1</li>
        <li data-fountain-path="0.1" data-height="20">Item 2</li>
        <li data-fountain-path="0.2" data-height="20">Item 3</li>
      </ol>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.fountainPath?.split('.').at(-1) ?? 0) * 20, Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({ size: { width: 100, height: 60 }, margins: 10 });
    const snapshot = layoutDOMPages(source, document, geometry);
    const target = window.document.createElement('div');

    const result = renderDOMPagePreview(source, target, geometry, snapshot, {
      includeAccessibleDocument: false,
      includePrintStyles: false,
    });

    expect(result.pages).toHaveLength(2);
    expect(result.printPageName).toBeUndefined();
    expect(target.querySelector('[data-fountain-page-print-style]')).toBeNull();
    expect(result.pages[0]?.querySelectorAll('li')).toHaveLength(2);
    expect(result.pages[1]?.querySelectorAll('li')).toHaveLength(1);
    expect(result.pages[1]?.querySelector('ol')?.getAttribute('start')).toBe('3');
    expect(result.pages[1]?.textContent).toContain('Item 3');
    expect(result.pages[1]?.textContent).not.toContain('Item 1');
  });

  it.each([
    { role: 'table_header', intent: undefined, repeats: true, tag: 'th' },
    { role: 'table_cell', intent: true, repeats: true, tag: 'td' },
    { role: 'table_header', intent: false, repeats: false, tag: 'th' },
  ])('repeats only eligible table rows while retaining assigned continuation rows: $role / $intent', ({ role, intent, repeats, tag }) => {
    const paragraph = (text: string) => ({
      type: 'paragraph', content: [{ type: 'text', text }],
    });
    const document = schema().nodeFromJSON({
      type: 'doc',
      content: [{
        type: 'table',
        content: [
          { type: 'table_row', attrs: { repeatHeader: intent }, content: [{ type: role, content: [paragraph('Heading')] }] },
          { type: 'table_row', content: [{ type: 'table_cell', content: [paragraph('First')] }] },
          { type: 'table_row', content: [{ type: 'table_cell', content: [paragraph('Second')] }] },
        ],
      }],
    });
    const source = window.document.createElement('div');
    source.innerHTML = `
      <table data-fountain-path="0" data-height="40"><tbody>
        <tr data-fountain-path="0.0" data-height="10"${intent === undefined ? '' : ` data-fountain-repeat-header="${intent}"`}><${tag}>Heading</${tag}></tr>
        <tr data-fountain-path="0.1" data-height="15"><td>First</td></tr>
        <tr data-fountain-path="0.2" data-height="15"><td>Second</td></tr>
      </tbody></table>
    `;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
      return rectangle(Number(this.dataset.fountainPath?.split('.').at(-1) ?? 0) * 15, Number(this.dataset.height ?? 0));
    });
    const geometry = createPageGeometry({
      size: { width: 100, height: 45 },
      margins: { top: 5, right: 10, bottom: 5, left: 10 },
    });
    const snapshot = layoutDOMPages(source, document, geometry);
    const target = window.document.createElement('div');

    const result = renderDOMPagePreview(source, target, geometry, snapshot, { includeAccessibleDocument: false });

    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.querySelectorAll('tr')).toHaveLength(2);
    expect(result.pages[0]?.textContent).toContain('First');
    expect(result.pages[0]?.textContent).not.toContain('Second');
    expect(result.pages[1]?.querySelectorAll('tr')).toHaveLength(repeats ? 2 : 1);
    expect(result.pages[1]?.querySelector(`tr:first-child ${tag}`)?.textContent).toBe(repeats ? 'Heading' : undefined);
    expect(result.pages[1]?.textContent).toContain('Second');
    expect(result.pages[1]?.textContent).not.toContain('First');
  });

  it('rejects preview geometry that would reflow content at a different width', () => {
    const document = schema().nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] });
    const source = window.document.createElement('div');
    source.innerHTML = '<p data-fountain-path="0" data-height="10"></p>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rectangle(0, 10));
    const measuredGeometry = createPageGeometry({ size: { width: 100, height: 100 }, margins: 10 });
    const snapshot = layoutDOMPages(source, document, measuredGeometry, { lineFragmentNodeTypes: [] });
    const mismatched = createPageGeometry({ size: { width: 120, height: 100 }, margins: 10 });
    expect(() => renderDOMPagePreview(
      source,
      window.document.createElement('div'),
      mismatched,
      snapshot,
    )).toThrow(/must match the measured editor width/);
  });

  it('rejects nested source and target elements before either tree can be replaced', () => {
    const parent = window.document.createElement('div');
    const child = window.document.createElement('div');
    parent.appendChild(child);
    const geometry = createPageGeometry({ size: { width: 100, height: 100 }, margins: 10 });
    expect(() => renderDOMPagePreview(
      parent,
      child,
      geometry,
      {} as never,
    )).toThrow(/separate source and target/);
    expect(parent.contains(child)).toBe(true);
    expect(() => renderDOMPagePreview(
      child,
      parent,
      geometry,
      {} as never,
    )).toThrow(/separate source and target/);
    expect(parent.contains(child)).toBe(true);
  });
});
