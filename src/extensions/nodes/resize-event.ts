/** Resize handles own their arrow keys. Document history stays with the editor. */
export function ownsResizeEvent(event: Event): boolean {
  const key = event as KeyboardEvent;
  return !(event.type === 'keydown' && (key.ctrlKey || key.metaKey) && !key.altKey && /^[zy]$/i.test(key.key));
}
