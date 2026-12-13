import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import type { BookSection } from './project';

type Move = (section: BookSection, destination: BookSection) => void;

export function SectionOrder({ peers, active, move }: { peers: BookSection[]; active: BookSection; move: Move }) {
  const position = peers.indexOf(active);
  const [input, setInput] = useState('');
  useEffect(() => setInput(''), [position]);
  const id = useId();
  const target = input ? Number(input) - 1 : position;
  const destination = peers[target];
  const label = active.kind === 'chapter' ? 'Chapter position' : active.kind === 'back' ? 'Back matter position' : 'Front matter position';
  return <>
    <div className="controls">
      <button disabled={!position} onClick={() => move(active, peers[position - 1])}>Move up</button>
      <button disabled={position === peers.length - 1} onClick={() => move(active, peers[position + 1])}>Move down</button>
    </div>
    {peers.length > 2 && <form className="section-position" onSubmit={event => {
      event.preventDefault();
      if (destination && destination !== active) move(active, destination);
    }}>
      <label htmlFor={id}>{label} · {position + 1} of {peers.length}</label>
      <div className="controls">
        <input id={id} type="number" inputMode="numeric" min={1} max={peers.length} step={1}
          placeholder={String(position + 1)} value={input} onChange={event => setInput(event.target.value)}
          aria-describedby={id + '-hint'} />
        <button disabled={!destination || destination === active}>Move</button>
      </div>
      <small id={id + '-hint'} aria-live="polite">{destination && destination !== active
        ? <>{target < position ? 'Before' : 'After'} “<bdi>{destination.title || 'Untitled section'}</bdi>”</>
        : input && !destination ? 'Enter a position from 1 to ' + peers.length + '.' : ''}</small>
    </form>}
  </>;
}

// The source belongs to this outline. WebKit can strip custom drag types
// on drop, so never use transferred text or IDs to decide what to move.
export function useSectionDrag(move: (section: BookSection, destination: BookSection, after: boolean) => void) {
  const source = useRef<{ section: BookSection; button: HTMLButtonElement } | null>(null);
  const indicator = useRef<HTMLButtonElement | null>(null);
  const clearIndicator = () => {
    if (indicator.current) delete indicator.current.dataset.dropEdge;
    indicator.current = null;
  };
  const end = () => {
    clearIndicator();
    if (source.current) delete source.current.button.dataset.moving;
    source.current = null;
  };
  return (section: BookSection) => ({
    draggable: !section.titlePage,
    title: section.titlePage ? undefined : 'Drag to reorder or use Section settings',
    onDragStart(event: DragEvent<HTMLButtonElement>) {
      if (section.titlePage) return event.preventDefault();
      source.current = { section, button: event.currentTarget };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-fountain-book-section', 'move');
      event.currentTarget.dataset.moving = 'true';
    },
    onDragOver(event: DragEvent<HTMLButtonElement>) {
      const item = source.current?.section;
      if (!item) return;
      event.preventDefault();
      if (section.titlePage || item.kind !== section.kind || item.id === section.id) {
        clearIndicator();
        return;
      }
      event.dataTransfer.dropEffect = 'move';
      const button = event.currentTarget;
      if (indicator.current !== button) clearIndicator();
      indicator.current = button;
      const bounds = button.getBoundingClientRect();
      button.dataset.dropEdge = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
    },
    onDragLeave(event: DragEvent<HTMLButtonElement>) {
      if (indicator.current === event.currentTarget && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) clearIndicator();
    },
    onDrop(event: DragEvent<HTMLButtonElement>) {
      const item = source.current?.section;
      if (!item || event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (indicator.current !== event.currentTarget) return end();
      const after = indicator.current.dataset.dropEdge === 'after';
      end();
      move(item, section, after);
    },
    onDragEnd: end,
  });
}
