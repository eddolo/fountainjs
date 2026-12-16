import { useLayoutEffect, useRef, useState } from 'react';
import { selectNode, setNodeAttributes, type Editor } from 'fountainjs-editor';

// Keep controls outside contenteditable so they never enter the manuscript
// selection, clipboard, imported markup or export.
export function BookObjectHandles({ editor, activeTable }: { editor: Editor; activeTable?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HTMLTableElement>();
  const { doc, selection } = editor.state;
  const imagePath = selection.kind === 'node' && selection.nodeType === 'image_super' ? selection.nodePath : undefined;
  const tableHandle = useRef<HTMLButtonElement>(null);
  const heightHandle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const surface = host.current!.parentElement!;
    const hover = (event: PointerEvent) => {
      const target = event.target as Element;
      if (host.current?.contains(target)) return;
      const next = target.closest<HTMLTableElement>('.fountain-editor table[data-fountain-path]');
      if (next || target.closest('[data-fountain-path], .book-toolbar-dock')) setHovered(next ?? undefined);
    };
    const leave = () => setHovered(undefined);
    surface.addEventListener('pointerover', hover);
    surface.addEventListener('pointerleave', leave);
    return () => {
      surface.removeEventListener('pointerover', hover);
      surface.removeEventListener('pointerleave', leave);
    };
  }, []);
  useLayoutEffect(() => {
    const surface = host.current!.parentElement!;
    const table = hovered && surface.contains(hovered) ? hovered :
      activeTable && surface.querySelector<HTMLTableElement>('table[data-fountain-path="' + activeTable + '"]');
    const image = imagePath && surface.querySelector<HTMLElement>('.fountain-image[data-fountain-path="' + imagePath.join('.') + '"] img');
    const grip = tableHandle.current!, height = heightHandle.current!;
    const place = () => {
      const origin = surface.getBoundingClientRect();
      grip.hidden = !table;
      if (table) {
        const rect = table.getBoundingClientRect();
        grip.style.left = Math.max(0, rect.left - 30) - origin.left + 'px';
        grip.style.top = rect.top - origin.top + 'px';
        grip.dataset.path = table.dataset.fountainPath;
      }
      height.hidden = !image;
      if (image) {
        const rect = image.getBoundingClientRect();
        height.style.left = rect.left - origin.left + rect.width / 2 + 'px';
        height.style.top = rect.bottom - origin.top + 'px';
        height.title = 'Image height · ' + Math.round(rect.height) + ' px';
      }
    };
    const observer = new ResizeObserver(place);
    observer.observe(surface);
    if (table) observer.observe(table);
    if (image) observer.observe(image);
    place();
    if (!image || !imagePath) return () => observer.disconnect();
    let drag: { y: number; initial: number; css: string; id: number } | undefined;
    const size = () => image.getBoundingClientRect().height;
    const pixels = (n: number) => Math.max(16, Math.min(4000, Math.round(n))) + 'px';
    const start = (event: PointerEvent) => {
      if (event.button !== 0 || drag) return;
      event.preventDefault();
      height.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, initial: size(), y: event.clientY, css: image.style.height };
    };
    const move = (event: PointerEvent) => {
      if (drag?.id === event.pointerId) image.style.height = pixels(drag.initial + event.clientY - drag.y);
    };
    const finish = (event?: PointerEvent) => {
      if (!drag || (event && drag.id !== event.pointerId)) return;
      const { css, initial, y } = drag;
      drag = undefined;
      if (editor.state.doc !== doc) return;
      image.style.height = css;
      if (event?.type === 'pointerup' && event.clientY !== y)
        setNodeAttributes(editor, imagePath, { height: pixels(initial + event.clientY - y) });
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return finish();
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      setNodeAttributes(editor, imagePath, { height: pixels(size() + (event.key === 'ArrowUp' ? -1 : 1) * (event.shiftKey ? 10 : 1)) });
    };
    height.addEventListener('pointerdown', start);
    height.addEventListener('pointermove', move);
    height.addEventListener('pointerup', finish);
    height.addEventListener('lostpointercapture', finish);
    height.addEventListener('keydown', key);
    return () => {
      observer.disconnect();
      finish();
      height.removeEventListener('pointerdown', start);
      height.removeEventListener('pointermove', move);
      height.removeEventListener('pointerup', finish);
      height.removeEventListener('lostpointercapture', finish);
      height.removeEventListener('keydown', key);
    };
  }, [doc, imagePath, activeTable, hovered, editor]);
  return <div ref={host} className="book-object-handles" lang="en" dir="ltr">
    <button ref={tableHandle} type="button" aria-label="Select whole table" title="Select whole table"
      onMouseDown={event => event.preventDefault()}
      onClick={event => {
        const path = event.currentTarget.dataset.path;
        if (path && editor.state.doc === doc) selectNode(editor, path.split('.').map(Number));
      }}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="1" y="2" width="14" height="12" rx="1"/><path d="M1 6h14M1 10h14M6 6v8M11 6v8"/>
      </svg>
    </button>
    <button ref={heightHandle} className="book-image-height" type="button" aria-label="Resize image height"
      aria-keyshortcuts="ArrowUp ArrowDown" />
  </div>;
}
