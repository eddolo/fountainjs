import { DecorationSet, Node, isSafeLinkHref, isSafeURL, type Attributes, type Decoration, type DOMOutputSpec, type Mark, type NodeViewLike } from '../core';
import { getNodeAtPath } from '../core/transaction/path';
import { matchesContentExpression } from '../core/schema/content-expression';
import type { VirtualBlockLayout, VirtualBlockPlan } from './virtual-layout';
import type { EditorView } from './view';
import { applySharedDirectionProjection } from './shared-direction';
import { applyParagraphSpacingProjection, clearParagraphSpacingProjection } from './paragraph-spacing';
import { reserveInlineImageGeometry } from './inline-image-loading';
import { hasContextualDOM, isolatedReplacement } from './dom-reuse';

export interface DOMRenderContext {
  /** Root model document used by context-sensitive node serializers. */
  document?: Node;
  view?: unknown;
  nodeViews?: MountedNodeView[];
  reusableNodeViews?: ReadonlyMap<string, MountedNodeView>;
  decorations?: DecorationSet;
  /** New editor mode during the reconciliation that applies it. */
  editability?: boolean;
  /** Plain projection for rows revealed from a deferred composition snapshot. */
  snapshot?: boolean;
}

export interface MountedNodeView {
  readonly nodeView: NodeViewLike;
  readonly node: Node;
  readonly path: readonly number[];
  readonly pathReference: { current: number[] };
}

export interface MountedDocumentNode {
  readonly node: Node;
  readonly dom: globalThis.Node;
  /** Current top-level document index, independent of spacer DOM children. */
  readonly index?: number;
  readonly snapshot?: boolean;
}

function pathKey(path: readonly number[]): string { return path.join('.'); }

interface AppliedDecorationState {
  readonly attributes: Map<string, string | null>;
  readonly classes: Map<string, boolean>;
  readonly styles: Map<string, { value: string; priority: string }>;
}

const appliedDecorations = new WeakMap<HTMLElement, AppliedDecorationState>();

function applyAttributes(element: HTMLElement, attrs: Attributes, linkProtocols?: readonly string[]): void {
  Object.entries(attrs).forEach(([rawName, value]) => {
    const name = rawName === 'className' ? 'class' : rawName;
    if (value === undefined || value === null || value === false || /^on/i.test(name)) return;
    if (name.toLowerCase() === 'href' && !isSafeLinkHref(value, element.localName === 'a' ? linkProtocols : undefined, true)) return;
    if (name === 'src' && !isSafeURL(value, { allowDataImage: true })) return;
    element.setAttribute(name, value === true ? '' : String(value));
  });
}

function renderSpec(spec: DOMOutputSpec, linkProtocols?: readonly string[]): { dom: HTMLElement; contentDOM?: HTMLElement } {
  const tuple = typeof spec === 'string' ? [spec] : spec;
  const [tagName] = tuple;
  if (!/^[a-z][a-z0-9-]*$/i.test(tagName)) throw new Error(`Unsafe DOM tag: ${tagName}`);
  const dom = document.createElement(tagName);
  const possibleAttrs = tuple[1];
  const hasAttrs = possibleAttrs && typeof possibleAttrs === 'object' && !Array.isArray(possibleAttrs);
  if (hasAttrs) applyAttributes(dom, possibleAttrs as Attributes, linkProtocols);
  let contentDOM: HTMLElement | undefined;

  for (const child of tuple.slice(hasAttrs ? 2 : 1)) {
    if (child === 0) {
      if (contentDOM) throw new Error('A DOM output spec may only contain one content hole.');
      contentDOM = dom;
    } else if (typeof child === 'string') {
      dom.appendChild(document.createTextNode(child));
    } else if (Array.isArray(child)) {
      const rendered = renderSpec(child, linkProtocols);
      dom.appendChild(rendered.dom);
      if (rendered.contentDOM) contentDOM = rendered.contentDOM;
    }
  }
  return { dom, contentDOM };
}

function applyDecorationAttributes(element: HTMLElement, decoration: Decoration): void {
  const { class: className, className: alternateClassName, style, ...attrs } = decoration.attrs;
  let applied = appliedDecorations.get(element);
  if (!applied) {
    applied = { attributes: new Map(), classes: new Map(), styles: new Map() };
    appliedDecorations.set(element, applied);
  }
  Object.keys(attrs).forEach((rawName) => {
    const name = rawName === 'className' ? 'class' : rawName;
    if (!applied!.attributes.has(name)) applied!.attributes.set(name, element.getAttribute(name));
  });
  applyAttributes(element, attrs);
  String(className ?? alternateClassName ?? '').split(/\s+/).filter(Boolean)
    .forEach((token) => {
      if (!applied!.classes.has(token)) applied!.classes.set(token, element.classList.contains(token));
      element.classList.add(token);
    });
  if (typeof style === 'string' && style.trim()) {
    const probe = document.createElement('span');
    probe.style.cssText = style;
    for (const property of probe.style) {
      if (!applied.styles.has(property)) {
        applied.styles.set(property, {
          value: element.style.getPropertyValue(property),
          priority: element.style.getPropertyPriority(property),
        });
      }
      element.style.setProperty(property, probe.style.getPropertyValue(property), probe.style.getPropertyPriority(property));
    }
  }
  const identity = decoration.spec.key ?? decoration.type;
  if (!applied.attributes.has('data-fountain-decoration')) {
    applied.attributes.set('data-fountain-decoration', element.getAttribute('data-fountain-decoration'));
  }
  const identities = new Set((element.dataset.fountainDecoration ?? '').split(' ').filter(Boolean));
  identities.add(identity);
  element.dataset.fountainDecoration = [...identities].join(' ');
}

function clearDecorationAttributes(element: HTMLElement): void {
  const applied = appliedDecorations.get(element);
  if (!applied) return;
  applied.attributes.forEach((value, name) => {
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  });
  applied.classes.forEach((present, name) => {
    if (present) element.classList.add(name);
    else element.classList.remove(name);
  });
  applied.styles.forEach(({ value, priority }, property) => {
    if (value) element.style.setProperty(property, value, priority);
    else element.style.removeProperty(property);
  });
  appliedDecorations.delete(element);
}

function renderMarks(node: Node, content: globalThis.Node, sharedLink?: Mark): globalThis.Node {
  for (const mark of node.marks) {
    if (sharedLink?.eq(mark)) continue;
    const spec = mark.type.spec.toDOM?.(mark);
    if (!spec) continue;
    const { dom, contentDOM } = renderSpec(spec, mark.type.spec.linkProtocols);
    (contentDOM ?? dom).appendChild(content);
    if (dom.tagName === 'A') {
      dom.dataset.fountainInlineLink = '';
      // A preserved whitespace-only mark is not a usable navigation target.
      // This changes only the view: JSON, source and export retain the mark.
      if (node.isText && !dom.textContent?.trim()) dom.removeAttribute('href');
    }
    content = dom;
  }
  return content;
}

function renderWidget(decoration: Decoration): globalThis.Node {
  const produced = decoration.toDOM?.() as globalThis.Node | undefined;
  if (!produced) throw new Error('A widget decoration factory must return a DOM node.');
  const dom = produced.nodeType === globalThis.Node.ELEMENT_NODE
    ? produced as HTMLElement
    : document.createElement('span');
  if (dom !== produced) dom.appendChild(produced);
  dom.dataset.fountainWidget = decoration.spec.key ?? 'widget';
  dom.contentEditable = 'false';
  return dom;
}

function contentWidget(decoration: Decoration): boolean {
  return decoration.type === 'widget' && !decoration.spec.overlay;
}

function widgetsAt(position: number, context: DOMRenderContext): readonly Decoration[] {
  if (context.snapshot) return [];
  return context.decorations?.find(position, position, contentWidget) ?? [];
}

function appendWidgets(target: globalThis.Node, position: number, context: DOMRenderContext): void {
  if (!context.decorations) return;
  widgetsAt(position, context).forEach((decoration) => target.appendChild(renderWidget(decoration)));
}

function needsLineEnd(node?: Node) {
  return node?.type.name === 'hard_break' || node?.type.isInline && node.type.spec.atom;
}

function needsCaretPlaceholder(path: readonly number[], context: DOMRenderContext): boolean {
  if (!context.document || !path.length) return true;
  let parent: Node;
  try { parent = getNodeAtPath(context.document, path.slice(0, -1)); }
  catch { return true; }
  const index = path.at(-1) as number;
  if (parent.content.every((child) => child.isText && !child.text)) return index === 0;
  // A zero-length wrapper after an uneditable inline atom has no native line
  // endpoint. Chromium's End can otherwise leave this paragraph altogether.
  return index === parent.childCount - 1 && !!needsLineEnd(parent.content[index - 1]);
}

function caretPlaceholder(): HTMLBRElement {
  const placeholder = document.createElement('br');
  placeholder.dataset.fountainCaretPlaceholder = '';
  placeholder.setAttribute('aria-hidden', 'true');
  return placeholder;
}

function renderText(node: Node, path: readonly number[], position: number, context: DOMRenderContext, sharedLink?: Mark, ownsWidgets = true): HTMLElement {
  const wrapper = document.createElement('span');
  wrapper.setAttribute('data-fountain-text-path', path.join('.'));

  const value = node.text ?? '';
  // Without content decorations a nonempty run has just one segment.
  // Empty runs still need the parent-aware caret placeholder below.
  if (value && !context.decorations) {
    wrapper.appendChild(renderMarks(node, document.createTextNode(value), sharedLink));
    return wrapper;
  }
  const end = position + value.length;
  const inline = context.decorations?.find(position, end, (decoration) => decoration.type === 'inline') ?? [];
  const widgets = ownsWidgets ? context.decorations?.find(position, end, (decoration) => (
    contentWidget(decoration) && (!value.length || decoration.from < end)
  )) ?? [] : [];
  const boundaries = [...new Set([
    0,
    value.length,
    ...inline.flatMap((decoration) => [
      Math.max(0, decoration.from - position),
      Math.min(value.length, decoration.to - position),
    ]),
    ...widgets.map((decoration) => decoration.from - position),
  ])].sort((left, right) => left - right);

  for (let index = 0; index < boundaries.length; index += 1) {
    const from = boundaries[index] as number;
    widgets.filter((decoration) => decoration.from === position + from)
      .forEach((decoration) => wrapper.appendChild(renderWidget(decoration)));
    const to = boundaries[index + 1];
    if (to === undefined || to <= from) continue;
    let content = renderMarks(node, document.createTextNode(value.slice(from, to)), sharedLink);
    inline.filter((decoration) => decoration.from < position + to && decoration.to > position + from)
      .forEach((decoration) => {
        const span = document.createElement('span');
        applyDecorationAttributes(span, decoration);
        span.appendChild(content);
        content = span;
      });
    wrapper.appendChild(content);
  }

  context.decorations?.find(position, end, (decoration) => (
    decoration.type === 'node' && decoration.from === position && decoration.to === end
  )).forEach((decoration) => applyDecorationAttributes(wrapper, decoration));
  if (value.length === 0) {
    // Empty runs still own formatting. Keep their wrappers even when a boundary
    // widget prevents shared-link grouping; the caret filler remains view-only.
    wrapper.appendChild(renderMarks(node, document.createTextNode(''), sharedLink));
    if (needsCaretPlaceholder(path, context)) {
      wrapper.appendChild(caretPlaceholder());
    }
  }
  return wrapper;
}

export function renderNode(node: Node, path: readonly number[] = [], context: DOMRenderContext = {}, position = 0): globalThis.Node {
  if (node.isText) return renderText(node, path, position, context);
  const NodeView = context.snapshot ? undefined : node.type.spec.nodeView;
  let custom: NodeViewLike | undefined;
  let pathReference: { current: number[] } | undefined;
  if (NodeView) {
    const reusable = context.reusableNodeViews?.get(pathKey(path));
    if (reusable && reusable.node.type === node.type) {
      clearDecorationAttributes(reusable.nodeView.dom);
      clearParagraphSpacingProjection(reusable.nodeView.dom);
      let accepted = reusable.node.eq(node);
      if (!accepted && reusable.nodeView.update) {
        try { accepted = reusable.nodeView.update(node); }
        catch { accepted = false; }
      }
      if (accepted && context.editability !== undefined) {
        try { accepted = reusable.nodeView.updateEditable?.(context.editability) === true; }
        catch { accepted = false; }
      }
      if (accepted) {
        custom = reusable.nodeView;
        pathReference = reusable.pathReference;
        pathReference.current = [...path];
      }
    }
    if (!custom) {
      pathReference = { current: [...path] };
      custom = new NodeView(node, context.view, () => [...pathReference!.current]);
    }
    if (!pathReference) throw new Error('A mounted NodeView requires a live path reference.');
    context.nodeViews?.push({
      nodeView: custom,
      node,
      path: Object.freeze([...path]),
      pathReference,
    });
  }
  const nodeContext = context.document ? { document: context.document, path } : undefined;
  const rendered = custom ?? renderSpec(node.type.spec.toDOM?.(node, nodeContext) ?? ['div', 0], node.type.spec.linkProtocols);
  const { dom, contentDOM } = rendered;
  if (!custom && node.type.name === 'inline_image') {
    const images = dom.tagName === 'IMG' ? [dom as HTMLImageElement] : [...dom.querySelectorAll('img')];
    images.forEach(reserveInlineImageGeometry);
  }
  const key = path.join('.');
  const plain = !custom && !context.decorations && node.type.name === 'paragraph'
    && node.type.spec.paragraphFlow === 'text' && node.type.isBlock && !node.type.spec.atom
    && !node.attrs.layout && !node.attrs.directionGroup && contentDOM === dom && !dom.hasAttributes()
    && node.childCount === 1 && node.content[0];
  dom.setAttribute('data-fountain-node', node.type.name);
  dom.setAttribute('data-fountain-path', key);
  // No contextual styles, links, widgets or caret filler. Keep the serializer's
  // actual element and the same path markers as the general child traversal.
  if (plain && plain.isText && plain.text && !plain.marks.length) {
    dom.setAttribute('data-fountain-content-dom', '');
    const span = document.createElement('span');
    span.setAttribute('data-fountain-text-path', key ? key + '.0' : '0');
    span.textContent = plain.text;
    dom.appendChild(span);
    return dom;
  }
  applySharedDirectionProjection(dom, node, context.document ?? node);
  if (context.document) applyParagraphSpacingProjection(dom, node, context.document, path);
  if (node.type.spec.atom) dom.contentEditable = 'false';
  if (!custom && node.type.name === 'task_item' && (context.view as EditorView | undefined)?.editor?.editable === false) {
    const checkbox = dom.querySelector<HTMLInputElement>('input[data-fountain-task-toggle]');
    if (checkbox) checkbox.disabled = true;
  }
  context.decorations?.find(position, position + node.nodeSize, (decoration) => (
    decoration.type === 'node' && decoration.from === position && decoration.to === position + node.nodeSize
  )).forEach((decoration) => applyDecorationAttributes(dom, decoration));
  const target = contentDOM ?? dom;
  if (contentDOM) contentDOM.setAttribute('data-fountain-content-dom', '');
  if (custom && contentDOM) target.replaceChildren();
  dom.removeAttribute('data-fountain-empty-text-block');
  if (contentDOM && (node.type.isBlock || node.type.isInline && node.type.spec.code) && !node.type.spec.atom && !node.childCount
    && node.type.spec.content && matchesContentExpression([node.type.schema.text('')], node.type.spec.content)) {
    // Childless text blocks and inline code sources are valid model nodes. Give them a visible hit
    // target without inventing a text child or mutating shared document state.
    dom.dataset.fountainEmptyTextBlock = 'true';
    target.appendChild(caretPlaceholder());
  }
  let childPosition = position + 1;
  let linkedRun: { mark: Mark; dom: HTMLElement; target: HTMLElement } | undefined;
  node.content.forEach((child, index) => {
    const childPath = [...path, index];
    // Empty runs retain their marks but share a position with the next child.
    // Only the final empty run owns an otherwise unclaimed boundary widget.
    const ownsWidgets = child.text !== '' || index === node.childCount - 1;
    let link = child.isText ? child.marks.find(mark => mark.type.name === 'link') : undefined;
    if (link && context.decorations?.find(childPosition, childPosition + child.nodeSize, contentWidget).length) link = undefined;
    const linkSpec = link?.type.spec.toDOM?.(link);
    // Keep one actionable link across adjacent differently marked text runs,
    // while each leaf still owns its original DOM/model path and decorations.
    if (link && Array.isArray(linkSpec) && linkSpec[0] === 'a') {
      if (!linkedRun?.mark.eq(link)) {
        if (linkedRun && !linkedRun.dom.textContent?.trim()) linkedRun.dom.removeAttribute('href');
        const renderedLink = renderSpec(linkSpec, link.type.spec.linkProtocols);
        renderedLink.dom.dataset.fountainInlineLink = '';
        linkedRun = { mark: link, dom: renderedLink.dom, target: renderedLink.contentDOM ?? renderedLink.dom };
        target.appendChild(linkedRun.dom);
      }
      linkedRun.target.appendChild(renderText(child, childPath, childPosition, context, link, ownsWidgets));
    } else {
      if (linkedRun && !linkedRun.dom.textContent?.trim()) linkedRun.dom.removeAttribute('href');
      linkedRun = undefined;
      if (!child.isText) appendWidgets(target, childPosition, context);
      target.appendChild(child.isText
        ? renderText(child, childPath, childPosition, context, undefined, ownsWidgets)
        : renderNode(child, childPath, context, childPosition));
    }
    childPosition += child.nodeSize;
  });
  if (linkedRun && !linkedRun.dom.textContent?.trim()) linkedRun.dom.removeAttribute('href');
  const last = node.content.at(-1);
  if (!last?.isText || last.text) appendWidgets(target, childPosition, context);
  // Without a trailing text run WebKit can send Home to the previous
  // paragraph. Supply the same DOM-only endpoint as an empty final run.
  if (needsLineEnd(last)) target.appendChild(caretPlaceholder());
  return node.type.isInline && node.marks.length ? renderMarks(node, dom) : dom;
}

export function renderDocument(root: HTMLElement, doc: Node, context: DOMRenderContext = {}): MountedDocumentNode[] {
  const renderContext = context.document === doc ? context : { ...context, document: doc };
  const fragment = document.createDocumentFragment();
  const mounted: MountedDocumentNode[] = [];
  let position = 0;
  doc.content.forEach((child, index) => {
    if (!child.isText) appendWidgets(fragment, position, renderContext);
    const dom = renderNode(child, [index], renderContext, position);
    fragment.appendChild(dom);
    mounted.push({ node: child, dom, index });
    position += child.nodeSize;
  });
  appendWidgets(fragment, position, renderContext);
  root.replaceChildren(fragment);
  return mounted;
}


function rebaseRenderedPath(element: HTMLElement, index: number): void {
  const prefix = String(index);
  const rebase = (target: Element, attribute: 'data-fountain-path' | 'data-fountain-text-path') => {
    const path = target.getAttribute(attribute);
    if (!path || path === prefix || path.startsWith(prefix + '.')) return;
    const separator = path.indexOf('.');
    target.setAttribute(attribute, separator < 0 ? prefix : prefix + path.slice(separator));
  };
  rebase(element, 'data-fountain-path');
  const first = element.firstElementChild;
  if (!first) return;
  // An ordinary single-run paragraph contains one span. Avoid two selector
  // walks per reused paragraph while still checking both actual DOM paths.
  if (!first.nextElementSibling && !first.firstElementChild) {
    rebase(first, 'data-fountain-path');
    rebase(first, 'data-fountain-text-path');
    return;
  }
  element.querySelectorAll('[data-fountain-path]').forEach(target => rebase(target, 'data-fountain-path'));
  element.querySelectorAll('[data-fountain-text-path]').forEach(target => rebase(target, 'data-fountain-text-path'));
}

/**
 * Reconciles an undecorated document at its top-level immutable-node boundary.
 * Unchanged blocks keep their DOM identity; changed blocks are rendered in
 * place. Decorated documents use the full renderer because absolute decoration
 * positions may alter otherwise shared nodes after an earlier edit.
 */
export function reconcileDocument(
  root: HTMLElement,
  doc: Node,
  previous: readonly MountedDocumentNode[],
  context: DOMRenderContext = {},
  onReuse?: (index: number) => void,
): MountedDocumentNode[] {
  const renderContext = context.document === doc ? context : { ...context, document: doc };
  const mounted: MountedDocumentNode[] = [];
  const replacement = isolatedReplacement(doc.content, previous);
  let reuseIndexes: (number | undefined)[] | undefined;
  if (replacement === undefined) {
    const available = new Map<Node, number[]>();
    const used = new Set<number>();
    previous.forEach((entry, index) => {
      const indexes = available.get(entry.node) ?? [];
      indexes.push(index);
      available.set(entry.node, indexes);
    });
    reuseIndexes = doc.content.map((child, index) => {
      let previousIndex = previous[index]?.node === child && !used.has(index) ? index : undefined;
      if (previousIndex === undefined) {
        previousIndex = available.get(child)?.find((candidate) => !used.has(candidate));
      }
      if (previousIndex !== undefined) used.add(previousIndex);
      return previousIndex;
    });
    previous.forEach((entry, index) => {
      if (!used.has(index) && entry.dom.parentNode === root &&
          context.reusableNodeViews?.get(String(index))?.nodeView.dom !== entry.dom) root.removeChild(entry.dom);
    });
  }
  let position = 0;

  doc.content.forEach((child, index) => {
    const previousIndex = reuseIndexes ? reuseIndexes[index] : index;
    const prior = previousIndex === undefined ? undefined : previous[previousIndex];
    const currentDOM = root.childNodes[index];
    if (previousIndex !== undefined && prior?.node === child && prior.dom.parentNode === root && !hasContextualDOM(child)) {
      if (prior.dom !== currentDOM) root.insertBefore(prior.dom, currentDOM ?? null);
      if (prior.dom.nodeType === 1) rebaseRenderedPath(prior.dom as HTMLElement, index);
      mounted.push(prior.index === index ? prior : { ...prior, index });
      onReuse?.(index);
      position += child.nodeSize;
      return;
    }

    // Updating a NodeView in place must not blur its controls. Removing it
    // before update can commit a draft against a stale path during rendering.
    const dom = renderNode(child, [index], renderContext, position);
    if (prior?.dom.parentNode === root && prior.dom !== dom) root.removeChild(prior.dom);
    if (dom !== root.childNodes[index]) root.insertBefore(dom, root.childNodes[index] ?? null);
    mounted.push({ node: child, dom, index });
    position += child.nodeSize;
  });

  while (root.childNodes.length > doc.childCount) root.lastChild?.remove();
  return mounted;
}

function virtualSpacer(layout: VirtualBlockLayout, from: number, to: number): HTMLDivElement {
  const spacer = document.createElement('div');
  const height = layout.heightBetween(from, to);
  spacer.className = 'fountain-virtual-spacer';
  spacer.dataset.fountainVirtualSpacer = `${from}:${to}`;
  spacer.dataset.fountainVirtualHeight = String(height);
  spacer.contentEditable = 'false';
  spacer.setAttribute('aria-hidden', 'true');
  spacer.setAttribute('role', 'presentation');
  spacer.style.height = `${height}px`;
  spacer.style.minHeight = `${height}px`;
  return spacer;
}

/**
 * Renders only the planned top-level ranges while preserving the document's
 * estimated scroll height with inert spacers. Model positions always come
 * from the complete document, never from the reduced DOM.
 */
export function renderVirtualDocument(
  root: HTMLElement,
  doc: Node,
  plan: VirtualBlockPlan,
  layout: VirtualBlockLayout,
  previous: readonly MountedDocumentNode[] = [],
  context: DOMRenderContext = {},
  onReuse?: (index: number) => void,
  stablePositions = false,
): MountedDocumentNode[] {
  const renderContext = context.document === doc ? context : { ...context, document: doc };
  const children = new Set<globalThis.Node>();
  const addWidgets = (position: number) => {
    widgetsAt(position, renderContext).forEach(decoration => children.add(renderWidget(decoration)));
  };
  const mounted: MountedDocumentNode[] = [];
  const available = new Map<Node | number, MountedDocumentNode[]>();
  previous.forEach((entry) => {
    const key = stablePositions ? entry.index ?? -1 : entry.node;
    const entries = available.get(key) ?? [];
    entries.push(entry);
    available.set(key, entries);
  });
  const used = new Set<MountedDocumentNode>();
  let cursor = 0;

  plan.ranges.forEach((range) => {
    if (range.from > cursor) children.add(virtualSpacer(layout, cursor, range.from));
    for (let index = range.from; index < range.to; index += 1) {
      const child = doc.child(index);
      const position = layout.positionAt(index);
      addWidgets(position);
      const prior = available.get(stablePositions ? index : child)?.find((entry) => !used.has(entry));
      let dom: globalThis.Node;
      let snapshot = context.snapshot;
      if (prior && (!prior.snapshot || snapshot) && (stablePositions || !hasContextualDOM(child))) {
        used.add(prior);
        dom = prior.dom;
        snapshot = prior.snapshot;
        if (!stablePositions && dom.nodeType === 1) rebaseRenderedPath(dom as HTMLElement, index);
        onReuse?.(index);
      } else {
        dom = renderNode(child, [index], renderContext, position);
        if (snapshot && dom instanceof HTMLElement) dom.setAttribute('inert', '');
      }
      children.add(dom);
      mounted.push({ node: child, dom, index, snapshot });
    }
    cursor = range.to;
  });
  if (cursor < doc.childCount) children.add(virtualSpacer(layout, cursor, doc.childCount));
  else addWidgets(layout.positionAt(doc.childCount));
  // On a viewport refresh retained blocks keep their relative order. Remove
  // obsolete spacers and blocks first so the live composition DOM stays attached.
  for (const child of Array.from(root.childNodes)) {
    if (!children.has(child)) root.removeChild(child);
  }
  let next = root.firstChild;
  for (const child of children) {
    if (child === next) next = next.nextSibling;
    else root.insertBefore(child, next);
  }
  return mounted;
}
