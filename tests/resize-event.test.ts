// @vitest-environment jsdom

import { expect, it, vi } from 'vitest';
import { trackResize } from '../src/extensions/nodes/resize-event';

function pointer(type: string, x: number, y: number, pointerId = 1, pointerType = 'touch') {
  return Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId, pointerType });
}

it('starts a height drag on vertical movement from the owning finger and keeps fine corrections', () => {
  const move = vi.fn(), finish = vi.fn();
  trackResize(pointer('pointerdown', 50, 60), move, finish, 'clientY');
  window.dispatchEvent(pointer('pointermove', 50, 80, 2));
  window.dispatchEvent(pointer('pointercancel', 50, 80, 2));
  window.dispatchEvent(pointer('pointermove', 80, 62));
  expect(move).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
  window.dispatchEvent(pointer('pointermove', 80, 64));
  window.dispatchEvent(pointer('pointermove', 80, 61));
  window.dispatchEvent(pointer('pointerup', 80, 61));
  expect(move.mock.calls.map(([event]) => event.clientY)).toEqual([64, 61]);
  expect(finish).toHaveBeenCalledExactlyOnceWith(true);
});

it.each(['mouse', 'pen'])('preserves one-pixel %s movement and cancellation', pointerType => {
  const move = vi.fn(), finish = vi.fn();
  trackResize(pointer('pointerdown', 10, 10, 1, pointerType), move, finish);
  window.dispatchEvent(pointer('pointermove', 11, 10, 1, pointerType));
  window.dispatchEvent(pointer('pointercancel', 11, 10, 1, pointerType));
  expect(move).toHaveBeenCalledOnce();
  expect(finish).toHaveBeenCalledExactlyOnceWith(false);
});
