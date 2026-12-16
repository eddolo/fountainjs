import {
  selectNode,
  type Editor,
  type Node,
  type NodeViewLike,
} from '../../core';
import { inheritBlockLineage } from '../../core/schema/block-lineage';
import { getNodeAtPath } from '../../core/transaction/path';
import { imageText } from './image-attributes';
import { ownsResizeEvent } from './resize-event';
import { imageCaptionDOMAttributes, imageMediaFrameStyle, imageParagraphDOMAttributes } from '../../core/image-caption';

import type { EditorViewOptions } from '../../view/view';

interface ImageEditorView { readonly editor: Editor; imageLabels?: EditorViewOptions['imageLabels'] }

/** Framework-neutral, accessible editing surface for block images. */
export class ImageNodeView implements NodeViewLike {
  readonly dom = document.createElement('figure');
  readonly contentDOM = document.createElement('span');
  readonly #mediaFrame = document.createElement('div');
  readonly #image = document.createElement('img');
  readonly #caption = document.createElement('figcaption');
  readonly #captionInput = document.createElement('textarea');
  readonly #captionText = document.createElement('span');
  readonly #error = document.createElement('div');
  readonly #retry = document.createElement('button');
  readonly #controls = document.createElement('div');
  readonly #handles = (['left', 'right', 'bottom'] as const).map(side => this.#createHandle(side));
  #current: Node;
  #observer?: ResizeObserver;
  #measured?: DOMRectReadOnly;
  #dragAxis?: 'width' | 'height';
  #cancelResize?: () => void;
  #sourceKey = '';
  #usingFallbackSource = false;

  constructor(node: Node, private readonly view: unknown, private readonly getPath: () => number[]) {
    this.#current = node;
    this.dom.className = 'fountain-image';
    this.dom.tabIndex = -1;
    this.dom.setAttribute('role', 'figure');
    this.#image.className = 'fountain-image__media';
    this.#image.draggable = false;
    this.#image.addEventListener('load', this.#clearError);
    this.#image.addEventListener('error', this.#onError);

    this.#caption.className = 'fountain-image__caption';
    this.contentDOM.className = 'fountain-image__caption-content';
    // The complete caption line is an editing target, including blank space
    // beside short or differently aligned text.
    this.contentDOM.dataset.fountainImageCaptionContent = '';
    this.#captionInput.className = 'fountain-image__caption-input';
    this.#captionInput.rows = 1;
    this.#captionInput.maxLength = 20_000;
    this.#captionInput.addEventListener('blur', this.#commitCaption);
    this.#captionInput.addEventListener('keydown', this.#onCaptionKeyDown);
    this.#captionText.className = 'fountain-image__caption-text';
    this.#caption.append(this.contentDOM, this.#captionInput, this.#captionText);

    this.#error.className = 'fountain-image__error';
    this.#error.contentEditable = 'false';
    this.#error.setAttribute('role', 'status');
    this.#retry.type = 'button';
    this.#retry.addEventListener('click', this.#retryImage);
    this.#error.append(' ', this.#retry);

    this.#controls.className = 'fountain-image__resize-controls';
    this.#controls.contentEditable = 'false';
    this.#mediaFrame.append(this.#image, this.#controls);
    this.dom.append(this.#mediaFrame, this.#caption, this.#error);
    this.refreshImageLabels();
    this.#render();
    if (this.#editable && typeof ResizeObserver !== 'undefined') {
      this.#observer = new ResizeObserver(([entry]) => {
        if (!entry) return;
        this.#measured = entry.contentRect;
        for (const update of this.#handles) update();
      });
      this.#observer.observe(this.#image);
    }
  }

  get #labels() { return (this.view as ImageEditorView | undefined)?.imageLabels; }

  refreshImageLabels(): void {
    const labels = this.#labels;
    this.#captionInput.setAttribute('aria-label', labels?.caption ?? 'Image caption');
    this.#captionInput.placeholder = labels?.placeholder ?? 'Add a caption';
    this.#error.firstChild!.textContent = (labels?.error ?? 'Image could not be loaded.') + ' ';
    this.#retry.textContent = labels?.retry ?? 'Retry';
    for (const update of this.#handles) update('labels');
  }

  update(node: Node): boolean {
    if (node.type !== this.#current.type) return false;
    this.#cancelResize?.();
    this.#current = node;
    this.#render();
    return true;
  }

  selectNode(): void { this.dom.dataset.fountainImageSelected = 'true'; }
  deselectNode(): void { delete this.dom.dataset.fountainImageSelected; }

  stopEvent(event: Event): boolean {
    return (this.#controls.contains(event.target as globalThis.Node) && ownsResizeEvent(event))
      || this.#captionInput.contains(event.target as globalThis.Node)
      || this.#captionText.contains(event.target as globalThis.Node)
      || this.#error.contains(event.target as globalThis.Node);
  }

  ignoreMutation(mutation: MutationRecord): boolean {
    if (
      mutation.target === this.#image
      || mutation.target === this.#mediaFrame
      || this.#captionInput.contains(mutation.target)
      || this.#captionText.contains(mutation.target)
      || this.#controls.contains(mutation.target)
      || this.#error.contains(mutation.target)
    ) return true;
    return mutation.target === this.dom
      && ['style', 'data-fountain-image-selected', 'data-fountain-image-resizing', 'data-fountain-image-error']
        .includes(mutation.attributeName ?? '');
  }

  destroy(): void {
    this.#observer?.disconnect();
    this.#cancelResize?.();
    this.#image.removeEventListener('load', this.#clearError);
    this.#image.removeEventListener('error', this.#onError);
    this.#captionInput.removeEventListener('blur', this.#commitCaption);
    this.#captionInput.removeEventListener('keydown', this.#onCaptionKeyDown);
    this.#retry.removeEventListener('click', this.#retryImage);
  }

  get #editor(): Editor | null {
    return (this.view as Partial<ImageEditorView> | null)?.editor ?? null;
  }

  get #editable(): boolean { return this.#editor?.editable === true; }

  #render(): void {
    const attrs = this.#current.attrs;
    this.dom.dataset.align = String(attrs.align);
    this.#setWidth(String(attrs.width));
    this.dom.setAttribute('aria-label', imageText(attrs));
    this.#image.alt = String(attrs.alt);
    this.#image.title = String(attrs.title);
    this.#image.loading = attrs.loading === 'eager' ? 'eager' : 'lazy';
    this.#image.decoding = ['auto', 'sync', 'async'].includes(String(attrs.decoding))
      ? String(attrs.decoding) as 'auto' | 'sync' | 'async'
      : 'async';
    const imageAppearance = imageParagraphDOMAttributes(attrs);
    this.#image.style.cssText = `${imageAppearance.style ?? ''};width:100%;height:${String(attrs.height)}`;
    const imageLayout = imageAppearance['data-fountain-paragraph-layout'];
    if (imageLayout === undefined) this.#image.removeAttribute('data-fountain-paragraph-layout');
    else this.#image.setAttribute('data-fountain-paragraph-layout', String(imageLayout));
    const srcset = String(attrs.srcset || '');
    const sizes = String(attrs.sizes || '');
    const sourceKey = `${String(attrs.src)}\u0000${srcset}\u0000${sizes}`;
    if (sourceKey !== this.#sourceKey) {
      this.#sourceKey = sourceKey;
      this.#usingFallbackSource = false;
    }
    this.#applySource();
    const richCaption = this.#current.childCount > 0;
    const captionAppearance = imageCaptionDOMAttributes(attrs);
    this.#caption.style.cssText = String(captionAppearance.style);
    for (const name of ['data-fountain-caption-align', 'data-fountain-paragraph-layout'] as const) {
      const value = captionAppearance[name];
      if (value === undefined) this.#caption.removeAttribute(name);
      else this.#caption.setAttribute(name, String(value));
    }
    const value = String(attrs.caption || '');
    if (document.activeElement !== this.#captionInput) this.#captionInput.value = value;
    this.#captionText.textContent = value;
    this.contentDOM.hidden = !richCaption;
    this.contentDOM.style.display = richCaption ? 'block' : 'none';
    this.#captionInput.hidden = !this.#editable || richCaption;
    this.#captionText.hidden = this.#editable || richCaption || !value;
    this.#caption.hidden = richCaption ? false : !this.#editable && !value;
    this.#controls.hidden = !this.#editable;
    this.#retry.hidden = !this.#editable;
    this.#clearError();
    for (const update of this.#handles) update();
  }

  #setWidth(width: string): void {
    const { align, captionLayout } = this.#current.attrs;
    const independent = captionLayout !== undefined;
    this.dom.style.width = independent ? '' : width;
    this.dom.style.maxWidth = '100%';
    this.dom.style.marginInline = independent ? '0' : '';
    this.#mediaFrame.style.cssText = `position:relative;${independent ? imageMediaFrameStyle(align, width) : ''}`;
  }

  #createHandle(side: 'left' | 'right' | 'bottom') {
    const handle = document.createElement('span');
    const vertical = side === 'bottom';
    const axis = vertical ? 'height' : 'width';
    const coordinate = vertical ? 'clientY' : 'clientX';
    const min = vertical ? 16 : 50, max = vertical ? 4000 : 2000;
    const clamp = (value: number) => Math.max(min, Math.min(max, Math.round(value)));
    const measure = () => {
      const configured = String(this.#current.attrs[axis]);
      return clamp((vertical ? this.#image : this.#mediaFrame).getBoundingClientRect()[axis]
        || (configured.endsWith('px') && parseFloat(configured)) || min);
    };
    handle.className = 'fountain-image__resize-handle is-' + side;
    handle.contentEditable = 'false';
    handle.tabIndex = 0;
    handle.setAttribute('role', 'slider');
    handle.setAttribute('aria-valuemin', String(min));
    handle.setAttribute('aria-valuemax', String(max));
    handle.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    handle.addEventListener('focus', () => handle.setAttribute('aria-valuenow', String(measure())));
    handle.addEventListener('keydown', event => {
      const step = vertical ? (event.shiftKey ? 10 : 1) : (event.shiftKey ? 50 : 10);
      let value: number;
      if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) value = measure() - step;
      else if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) value = measure() + step;
      else if (event.key === 'Home') value = min;
      else if (event.key === 'End') value = max;
      else if (vertical && event.key === 'Enter') value = 0;
      else return;
      event.preventDefault();
      this.#commitAttrs({ [axis]: vertical && event.key === 'Enter' ? 'auto' : clamp(value) + 'px' });
    });
    const start = (event: MouseEvent) => {
      if (!this.#editable || event.button !== 0) return;
      // The editor can capture pointerup, so the browser may retarget
      // mouseup away from the slider and omit the final dblclick.
      if (event.type === 'mousedown') {
        event.preventDefault();
        if (vertical && event.detail === 2) {
          this.#cancelResize?.();
          this.#commitAttrs({ height: 'auto' });
          return;
        }
      }
      if (this.#cancelResize) return;
      selectNode(this.#editor as Editor, this.getPath());
      const initial = measure();
      let size = initial;
      const pointer = event.type === 'pointerdown';
      const move = (e: MouseEvent) => {
        if ('pointerId' in event && 'pointerId' in e && e.pointerId !== event.pointerId) return;
        size = clamp(initial + (e[coordinate] - event[coordinate]) * (side === 'left' ? -1 : 1));
        if (vertical) this.#image.style.height = size + 'px';
        else this.#setWidth(size + 'px');
        for (const update of this.#handles) update(axis, size);
      };
      const listeners = new AbortController();
      const options = { signal: listeners.signal };
      const finish = (commit: boolean) => {
        listeners.abort();
        this.#dragAxis = undefined;
        this.#cancelResize = undefined;
        delete this.dom.dataset.fountainImageResizing;
        if (!commit || initial === size || !this.#commitAttrs({ [axis]: size + 'px' })) this.#render();
      };
      const cancel = this.#cancelResize = () => finish(false);
      this.#dragAxis = axis;
      this.dom.dataset.fountainImageResizing = 'true';
      window.addEventListener(pointer ? 'pointermove' : 'mousemove', move, options);
      window.addEventListener(pointer ? 'pointerup' : 'mouseup', e => {
        if (!('pointerId' in event && 'pointerId' in e) || e.pointerId === event.pointerId) finish(true);
      }, options);
      window.addEventListener('pointercancel', cancel, options);
      window.addEventListener('blur', cancel, options);
      window.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); }, options);
    };
    handle.addEventListener('pointerdown', start);
    handle.addEventListener('mousedown', start);
    this.#controls.append(handle);
    return (preview?: string, size?: number) => {
      const labels = this.#labels;
      if (preview === 'labels') {
        handle.setAttribute('aria-label', labels?.[side] ?? (vertical ? 'Resize image height' : 'Resize image from ' + side));
        if (vertical) handle.title = labels?.resetHeight ?? 'Double-click or press Enter for automatic height';
        preview = undefined;
      }
      // Keep the live grip's pixel preview while measuring the other axis
      // (for example automatic height during a width drag).
      if (preview ? preview !== axis : this.#dragAxis === axis) return;
      // A fixed width can also be constrained by the page. Keep the
      // authored value available without forcing layout while mounting.
      const value = size ? size + 'px' : String(this.#current.attrs[axis]);
      const fixed = value.endsWith('px') ? parseFloat(value) : 0;
      const displayed = size ?? this.#measured?.[axis];
      const pixels = clamp(displayed || fixed || min);
      handle.setAttribute('aria-valuenow', String(pixels));
      handle.setAttribute('aria-valuetext', value === 'auto' ? labels?.auto?.(axis) ?? 'Automatic ' + axis
        : fixed && displayed && Math.round(displayed) !== Math.round(fixed)
          ? labels?.fitted?.(Math.round(displayed), value) ?? Math.round(displayed) + 'px displayed, ' + value + ' set' : value);
    };
  }

  #commitAttrs(attrs: Record<string, unknown>, caption?: string): boolean {
    const editor = this.#editor;
    if (!editor?.editable) return false;
    try {
      const path = this.getPath();
      const live = getNodeAtPath(editor.state.doc, path);
      if (live.type.name !== 'image_super') return false;
      const next = { ...live.attrs, ...attrs };
      const content = caption === undefined ? live.content : caption ? [editor.state.schema.text(caption)] : [];
      const replacement = live.type.create(next, content, undefined, live.marks);
      const tr = editor.state.createTransaction();
      // Promoting a caption edits the same figure. Preserve its boundaries
      // so concurrent caption edits cannot insert duplicate images.
      return editor.dispatch(caption === undefined ? tr.setNodeAttrs(path, next)
        : tr.replaceNode(path, [inheritBlockLineage(live, replacement)]));
    } catch { return false; }
  }

  #commitCaption = (): void => {
    const next = this.#captionInput.value;
    if (next !== String(this.#current.attrs.caption || '')) this.#commitAttrs({ caption: '' }, next);
  };

  #onCaptionKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.#captionInput.value = String(this.#current.attrs.caption || '');
      this.#captionInput.blur();
      this.dom.focus();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.#commitCaption();
      this.#captionInput.blur();
    }
  };

  #clearError = (): void => {
    delete this.dom.dataset.fountainImageError;
    this.#error.hidden = true;
  };

  #onError = (): void => {
    if (!this.#usingFallbackSource && this.#image.hasAttribute('srcset')) {
      this.#usingFallbackSource = true;
      this.#image.removeAttribute('src');
      this.#image.removeAttribute('srcset');
      this.#image.removeAttribute('sizes');
      this.#image.src = String(this.#current.attrs.src);
      return;
    }
    this.dom.dataset.fountainImageError = 'true';
    this.#error.hidden = false;
  };

  #retryImage = (): void => {
    this.#clearError();
    this.#usingFallbackSource = false;
    this.#image.removeAttribute('src');
    this.#applySource();
  };

  #applySource(): void {
    const attrs = this.#current.attrs;
    const srcset = String(attrs.srcset || '');
    const sizes = String(attrs.sizes || '');
    if (!this.#usingFallbackSource && srcset) this.#image.srcset = srcset;
    else this.#image.removeAttribute('srcset');
    if (!this.#usingFallbackSource && sizes) this.#image.sizes = sizes;
    else this.#image.removeAttribute('sizes');
    const src = String(attrs.src);
    if (this.#image.getAttribute('src') !== src) this.#image.src = src;
  }
}
