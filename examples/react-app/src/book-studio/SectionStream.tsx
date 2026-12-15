import { memo, useLayoutEffect, useRef } from 'react';
import { renderDocument, type NodeJSON } from 'fountainjs-editor';
import { caretRangeAtPoint } from '../../../../src/view/caret-range';
import { schema, usesBodyHeading, type BookSection } from './project';

// Keep measured space for distant blocks without mounting a second editor.
const Chunk = memo(function Chunk({ body, start }: { body: NodeJSON; start: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current!;
    const blocks = body.content!.slice(start, start + 32);
    const show = () => {
      if (root.childNodes.length) return;
      renderDocument(root, schema.nodeFromJSON({ ...body, content: blocks }));
      root.style.height = '';
    };
    if (typeof IntersectionObserver === 'undefined') { show(); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) show();
      else if (root.childNodes.length) {
        const height = root.offsetHeight;
        if (height) root.style.height = height + 'px';
        root.replaceChildren();
      }
    }, { rootMargin: '1200px 0px' });
    observer.observe(root);
    return () => { observer.disconnect(); root.replaceChildren(); };
  }, [body, start]);
  return <div ref={ref} inert data-start={start} style={{ height: Math.min(32, body.content!.length - start) * 54 }} />;
});

type StreamPoint = { path: number[]; offset: number; text: string; y: number };
export type StreamCaret = StreamPoint & { anchor?: StreamPoint };
type Hit = { point: StreamPoint; range: Range };

function streamCaret(chunk: HTMLElement, x: number, y: number): Hit | undefined {
  // Allow hit testing only for this synchronous read. Links and controls in
  // inactive chapters must remain inert for both pointer and keyboard input.
  chunk.inert = false;
  try {
    const range = caretRangeAtPoint(chunk.ownerDocument, x, y);
    const text = range?.startContainer;
    const run = text?.parentElement?.closest<HTMLElement>('[data-fountain-text-path]');
    if (!range || !text || text.nodeType !== Node.TEXT_NODE || !run || !chunk.contains(run)) return;
    const path = run.dataset.fountainTextPath!.split('.').map(Number);
    path[0] += Number(chunk.dataset.start);
    const prefix = range.cloneRange();
    prefix.setStart(run, 0);
    return { range, point: { path, offset: prefix.toString().length, text: run.textContent ?? '', y } };
  } finally {
    chunk.inert = true;
  }
}

export function SectionStream({ section, language, edit }: {
  section: BookSection; language: string; edit: (boundary: number, caret?: StreamCaret) => void;
}) {
  const drag = useRef<Hit | undefined>(undefined);
  const overlay = useRef<HTMLDivElement>(null);
  const clearDrag = () => {
    overlay.current?.replaceChildren();
    drag.current = undefined;
  };
  useLayoutEffect(() => clearDrag, [section.body]);
  const hitAt = (root: HTMLElement, x: number, y: number) => {
    for (const chunk of Array.from(root.children)) {
      const rect = chunk.getBoundingClientRect();
      if (y >= rect.top && y <= rect.bottom && x >= rect.left && x <= rect.right)
        return streamCaret(chunk as HTMLElement, x, y);
    }
  };
  return <article className="stream-page" lang={section.language || language} dir={section.direction}>
    <button className="stream-edit" type="button" onClick={() => edit(0)}>Edit {section.title}</button>
    {!section.omitTitle && !section.titlePage && !usesBodyHeading(section) && <h2>{section.title}</h2>}
    <div className="fountain-editor stream-body" onPointerDown={event => {
      clearDrag();
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      drag.current = hitAt(event.currentTarget, event.clientX, event.clientY);
      if (drag.current) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }} onPointerMove={event => {
      const start = drag.current;
      const layer = overlay.current;
      if (!start || !layer || !event.buttons) return;
      const end = hitAt(event.currentTarget, event.clientX, event.clientY);
      if (!end) { layer.replaceChildren(); return; }
      const [first, last] = start.range.compareBoundaryPoints(Range.START_TO_START, end.range) <= 0
        ? [start.range, end.range] : [end.range, start.range];
      const preview = first.cloneRange();
      preview.setEnd(last.startContainer, last.startOffset);
      // WebKit accepts custom highlights on inert text but does not paint them.
      // Paint the actual line fragments together so nested marks don't darken overlaps.
      const origin = layer.getBoundingClientRect();
      layer.replaceChildren(...Array.from(preview.getClientRects(), rect => {
        const mark = layer.ownerDocument.createElement('span');
        Object.assign(mark.style, { left: rect.left - origin.left + 'px', top: rect.top - origin.top + 'px',
          width: rect.width + 'px', height: rect.height + 'px' });
        return mark;
      }));
    }} onLostPointerCapture={clearDrag} onPointerCancel={clearDrag} onPointerUp={event => {
      const start = drag.current;
      clearDrag();
      if (!start || !event.currentTarget.contains(start.range.startContainer)) return;
      const end = hitAt(event.currentTarget, event.clientX, event.clientY);
      if (!end || !start.range.compareBoundaryPoints(Range.START_TO_START, end.range)) return;
      event.preventDefault();
      edit(end.point.path[0], { ...end.point, anchor: start.point });
    }} onClick={event => {
      // A captured drag released outside this chapter must not activate it.
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) return;
      for (const chunk of Array.from(event.currentTarget.children)) {
        if (chunk.getBoundingClientRect().bottom < event.clientY) continue;
        const caret = streamCaret(chunk as HTMLElement, event.clientX, event.clientY)?.point;
        if (caret) { edit(caret.path[0], caret); return; }
        const hit = Array.from(chunk.children).findIndex(child => child.getBoundingClientRect().bottom >= event.clientY);
        edit(Number(chunk.getAttribute('data-start')) + Math.max(0, hit));
        return;
      }
    }}>
      {Array.from({ length: Math.ceil((section.body.content?.length ?? 0) / 32) }, (_, index) =>
        <Chunk key={index} body={section.body} start={index * 32} />)}
    </div>
    <div className="stream-selection" ref={overlay} aria-hidden="true" />
  </article>;
}
