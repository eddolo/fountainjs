import {
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { Editor } from '../core';
import { isCompositionKey } from '../core/composition-key';
import {
  type FountainMenuService,
  type FountainMenuSnapshot,
} from '../extensions/floating-menu';
import {
  getEditorMenuAnchorRect,
  placeEditorMenu,
  type EditorMenuPlacementOptions,
} from '../view/menu-position';
import { focusToolbarControl, isToolbarField } from './toolbar-keyboard';

export interface FountainContextMenuProps {
  editor: Editor;
  service: FountainMenuService;
  anchorElement?: HTMLElement | null;
  label: string;
  className?: string;
  /** Defaults to true so an eligible menu appears only while its editor or menu has focus. */
  requireFocus?: boolean;
  placementOptions?: EditorMenuPlacementOptions;
  getReferenceRect?: (snapshot: FountainMenuSnapshot, anchorElement: HTMLElement) => DOMRectReadOnly | null;
  children: ReactNode | ((snapshot: FountainMenuSnapshot) => ReactNode);
}

function containsFocus(element: HTMLElement | null | undefined): boolean {
  if (!element) return false;
  const active = (element.getRootNode() as Document | ShadowRoot).activeElement;
  return Boolean(active && element.contains(active));
}

function useSurfaceFocus(anchor: HTMLElement | null | undefined, menu: HTMLElement | null) {
  const [focused, setFocused] = useState(() => containsFocus(anchor));
  useLayoutEffect(() => {
    let mounted = true;
    const readFocus = () => {
      if (mounted) setFocused(containsFocus(anchor) || containsFocus(menu));
    };
    const update = () => queueMicrotask(readFocus);
    const surfaces = [anchor, menu];
    for (const surface of surfaces) {
      surface?.addEventListener('focusin', update);
      surface?.addEventListener('focusout', update);
    }
    readFocus();
    return () => {
      mounted = false;
      for (const surface of surfaces) {
        surface?.removeEventListener('focusin', update);
        surface?.removeEventListener('focusout', update);
      }
    };
  }, [anchor, menu]);
  return focused;
}

function FountainContextMenu({
  editor,
  service,
  anchorElement,
  label,
  className,
  requireFocus = true,
  placementOptions,
  getReferenceRect,
  children,
}: FountainContextMenuProps) {
  const controller = service.getController(editor);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const focused = useSurfaceFocus(anchorElement, menu);
  const visible = snapshot.open && (!requireFocus || focused);
  const [style, setStyle] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden' });
  const [side, setSide] = useState<'top' | 'bottom'>('bottom');

  useLayoutEffect(() => {
    if (!visible || !anchorElement || !menu) return;
    const owner = anchorElement.ownerDocument;
    const viewport = owner.defaultView;
    if (!viewport || owner !== menu.ownerDocument) return;
    const update = () => {
      const reference = getReferenceRect
        ? getReferenceRect(snapshot, anchorElement)
        : getEditorMenuAnchorRect(anchorElement, snapshot);
      if (!reference) {
        setStyle({ position: 'fixed', visibility: 'hidden' });
        return;
      }
      const placement = placeEditorMenu(reference, menu.getBoundingClientRect(), snapshot.kind, {
        viewportWidth: owner.documentElement.clientWidth || viewport.innerWidth,
        viewportHeight: owner.documentElement.clientHeight || viewport.innerHeight,
        ...placementOptions,
      });
      setSide(placement.side);
      setStyle({ position: 'fixed', left: placement.left, top: placement.top });
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update, true);
    const observer = viewport.ResizeObserver ? new viewport.ResizeObserver(update) : null;
    observer?.observe(anchorElement);
    observer?.observe(menu);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update, true);
      observer?.disconnect();
    };
  }, [anchorElement, getReferenceRect, menu, placementOptions, snapshot, visible]);

  useEffect(() => {
    if (!visible || !anchorElement) return;
    const handleEditorKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isCompositionKey(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        controller.dismiss();
      } else if (event.key === 'F10' && event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey
        && event.composedPath()[0] === anchorElement && menu
        && focusToolbarControl(menu, 'Home', true)) {
        event.preventDefault();
      }
    };
    anchorElement.addEventListener('keydown', handleEditorKey);
    return () => anchorElement.removeEventListener('keydown', handleEditorKey);
  }, [anchorElement, controller, menu, visible]);

  if (!visible) return null;
  return <div
    ref={setMenu}
    className={['fountain-context-menu', `fountain-${snapshot.kind}-menu`, className].filter(Boolean).join(' ')}
    role="toolbar"
    aria-label={label}
    aria-orientation="horizontal"
    aria-keyshortcuts="Alt+F10"
    data-side={side}
    style={style}
    onKeyDown={(event) => {
      if (event.defaultPrevented || isCompositionKey(event.nativeEvent)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        controller.dismiss();
        anchorElement?.focus();
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || isToolbarField(event.target)) return;
      if (focusToolbarControl(event.currentTarget, event.key, true)) event.preventDefault();
    }}
  >
    {typeof children === 'function' ? children(snapshot) : children}
  </div>;
}

export type FountainBubbleMenuProps = Omit<FountainContextMenuProps, 'label'> & { label?: string };
export type FountainFloatingMenuProps = Omit<FountainContextMenuProps, 'label'> & { label?: string };

/** Accessible React surface for a framework-neutral bubble-menu controller. */
export function FountainBubbleMenu({ label = 'Selection actions', ...props }: FountainBubbleMenuProps) {
  if (props.service.kind !== 'bubble') throw new TypeError('FountainBubbleMenu requires a bubble-menu service.');
  return <FountainContextMenu {...props} label={label} />;
}

/** Accessible React surface for a framework-neutral floating-menu controller. */
export function FountainFloatingMenu({ label = 'Empty block actions', ...props }: FountainFloatingMenuProps) {
  if (props.service.kind !== 'floating') throw new TypeError('FountainFloatingMenu requires a floating-menu service.');
  return <FountainContextMenu {...props} label={label} />;
}
