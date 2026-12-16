/** Resize handles own their arrow keys. Document history stays with the editor. */
export function ownsResizeEvent(event: Event): boolean {
  const key = event as KeyboardEvent;
  return !(event.type === 'keydown' && (key.ctrlKey || key.metaKey) && !key.altKey && /^[zy]$/i.test(key.key));
}

/** A second pointer must neither alter the preview nor end the owner's drag. */
export function trackResize(start: MouseEvent, move: (event: MouseEvent) => void, finish: (commit: boolean) => void) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const pointer = start.type === 'pointerdown';
  const owns = (event: MouseEvent) => !('pointerId' in start && 'pointerId' in event) || start.pointerId === event.pointerId;
  const end = (commit: boolean) => {
    listeners.abort();
    finish(commit);
  };
  const cancel = () => end(false);
  window.addEventListener(pointer ? 'pointermove' : 'mousemove', event => { if (owns(event)) move(event); }, options);
  window.addEventListener(pointer ? 'pointerup' : 'mouseup', event => { if (owns(event)) end(true); }, options);
  window.addEventListener('pointercancel', event => { if (owns(event)) cancel(); }, options);
  window.addEventListener('blur', cancel, options);
  window.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); }, options);
  return cancel;
}
