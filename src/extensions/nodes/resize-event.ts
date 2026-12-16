/** Resize handles own their arrow keys. Document history stays with the editor. */
export function ownsResizeEvent(event: Event): boolean {
  const key = event as KeyboardEvent;
  return !(event.type === 'keydown' && (key.ctrlKey || key.metaKey) && !key.altKey && /^[zy]$/i.test(key.key));
}

/** A second pointer must neither alter the preview nor end the owner's drag. */
export function trackResize(start: MouseEvent, move: (event: MouseEvent) => void, finish: (commit: boolean) => void,
  axis: 'clientX' | 'clientY' = 'clientX') {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const pointer = start.type === 'pointerdown';
  const { pointerId, pointerType } = start as PointerEvent;
  const owns = (event: MouseEvent) => !pointer || pointerId === (event as PointerEvent).pointerId;
  let pending = pointerType === 'touch';
  const end = (commit: boolean) => {
    listeners.abort();
    finish(commit);
  };
  const cancel = () => end(false);
  window.addEventListener(pointer ? 'pointermove' : 'mousemove', event => {
    // Ignore finger wobble until the user drags along the handle's axis.
    // Once dragging, allow precise corrections all the way back to the start.
    if (!owns(event) || (pending && Math.abs(event[axis] - start[axis]) < 4)) return;
    pending = false;
    move(event);
  }, options);
  window.addEventListener(pointer ? 'pointerup' : 'mouseup', event => { if (owns(event)) end(true); }, options);
  window.addEventListener('pointercancel', event => { if (owns(event)) cancel(); }, options);
  window.addEventListener('blur', cancel, options);
  window.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); }, options);
  return cancel;
}
