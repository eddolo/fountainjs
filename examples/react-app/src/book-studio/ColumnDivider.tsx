import { useLayoutEffect, useRef, useState } from 'react';

type Side = 'left' | 'right';
const variable = (side: Side) => '--studio-' + side + '-width';
const key = (side: Side) => 'book-studio-column-' + side;
const minWidth = { left: 160, right: 180 };

export function restoreColumnWidths() {
  for (const side of ['left', 'right'] as const) {
    try {
      const width = Number(localStorage.getItem(key(side)));
      if (Number.isFinite(width) && width >= minWidth[side]) {
        document.documentElement.style.setProperty(variable(side), Math.min(520, width) + 'px');
      }
    } catch { /* Local preferences are optional. */ }
  }
}

export function ColumnDivider({ side, controls, collapsed, onToggle }: {
  side: Side; controls: string; collapsed: boolean; onToggle: () => void;
}) {
  const divider = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; width: number; before: string } | null>(null);
  const [size, setSize] = useState({ value: minWidth[side], max: 520 });
  const style = document.documentElement.style;
  const name = variable(side);
  const panel = () => (side === 'left' ? divider.current?.parentElement?.previousElementSibling : divider.current?.parentElement?.nextElementSibling);
  // The same cap in both columns reserves space for at least 320 px of manuscript.
  const maxWidth = () => Math.min(520, Math.floor(((divider.current?.parentElement?.parentElement?.clientWidth ?? 0) - 336) / 2));
  const resize = (width: number) => style.setProperty(name, Math.max(minWidth[side], Math.min(maxWidth(), Math.round(width))) + 'px');
  const persist = () => {
    try {
      const width = style.getPropertyValue(name);
      if (width) localStorage.setItem(key(side), String(parseInt(width, 10)));
      else localStorage.removeItem(key(side));
    } catch { /* Resizing still works in memory. */ }
  };
  useLayoutEffect(() => {
    const element = panel();
    if (!element || !divider.current?.parentElement?.parentElement) return;
    const observer = new ResizeObserver(() => {
      if (divider.current?.clientWidth) setSize({ value: Math.round(element.getBoundingClientRect().width), max: maxWidth() });
    });
    observer.observe(element);
    observer.observe(divider.current.parentElement.parentElement);
    return () => observer.disconnect();
  }, [side]);
  const label = side === 'left' ? 'Resize manuscript outline' : 'Resize book details';
  const action = (collapsed ? 'Expand ' : 'Collapse ') + (side === 'left' ? 'manuscript outline' : 'book settings');
  return <div className="column-rail" data-side={side}>
    <button type="button" className="column-toggle" aria-expanded={!collapsed} aria-controls={controls}
      title={action} aria-label={action} onClick={onToggle}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d={(side === 'left') === collapsed ? 'M7 4l6 6-6 6' : 'M13 4l-6 6 6 6'} />
      </svg>
      {collapsed && <span>{side === 'left' ? 'Outline' : 'Book settings'}</span>}
    </button>
    <div ref={divider} className="column-divider" role="separator" tabIndex={0}
    aria-label={label} aria-controls={controls} aria-orientation="vertical"
    aria-valuemin={minWidth[side]} aria-valuemax={size.max} aria-valuenow={size.value} aria-valuetext={size.value + ' pixels'}
    title={label + ' · Drag or use arrow keys. Double-click to reset.'}
    onPointerDown={e => {
      if (e.button !== 0 || drag.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { pointer: e.pointerId, x: e.clientX, width: panel()!.getBoundingClientRect().width, before: style.getPropertyValue(name) };
    }}
    onPointerMove={e => {
      const start = drag.current;
      if (start?.pointer === e.pointerId) resize(start.width + (e.clientX - start.x) * (side === 'left' ? 1 : -1));
    }}
    onPointerUp={e => {
      if (drag.current?.pointer !== e.pointerId) return;
      drag.current = null;
      persist();
    }}
    onLostPointerCapture={() => {
      if (drag.current) style.setProperty(name, drag.current.before);
      drag.current = null;
    }}
    onDoubleClick={() => { style.removeProperty(name); persist(); }}
    onKeyDown={e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Home') resize(minWidth[side]);
      else if (e.key === 'End') resize(maxWidth());
      else resize(panel()!.getBoundingClientRect().width + ((e.key === 'ArrowRight') === (side === 'left') ? 16 : -16));
      persist();
    }}
    />
  </div>;
}
