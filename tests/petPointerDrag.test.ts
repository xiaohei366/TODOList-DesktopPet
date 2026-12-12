// @vitest-environment jsdom
import type { PointerEvent as ReactPointerEvent } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { trackPetWindowDrag } from '../src/renderer/src/windowDrag';

function startDrag(dragInMain = true) {
  const target = document.createElement('div');
  target.setPointerCapture = vi.fn();
  target.hasPointerCapture = () => true;
  target.releasePointerCapture = vi.fn();
  const bridge = { dragInMain, startDrag: vi.fn(), moveDrag: vi.fn(), endDrag: vi.fn() };
  Object.defineProperty(window, 'todoPet', { configurable: true, value: { window: bridge } });
  const onDirection = vi.fn();
  const onEnd = vi.fn();
  const event = { currentTarget: target, pointerId: 7, clientX: 100, clientY: 200, screenX: 600, screenY: 700 };
  const cancel = trackPetWindowDrag(event as ReactPointerEvent<HTMLDivElement>, onDirection, onEnd);
  const send = (type: string, dx = 0, pointerId = 7): void => {
    const pointer = new PointerEvent(type, {
      pointerId, clientX: 100 + dx, clientY: 200, screenX: 600 + dx, screenY: 700, movementX: dx
    });
    (type === 'lostpointercapture' ? target : window).dispatchEvent(pointer);
  };
  return { target, bridge, onDirection, onEnd, cancel, send };
}

afterEach(() => {
  Reflect.deleteProperty(window, 'todoPet');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('pet pointer capture', () => {
  test('macOS reports just start and release while still animating direction changes', () => {
    const { bridge, onDirection, send } = startDrag();
    send('pointermove', -8);
    send('pointermove', -20);
    send('pointermove', 12);
    send('pointerup', 13);
    expect(onDirection.mock.calls).toEqual([['running-left'], ['running-right']]);
    expect(bridge.startDrag).toHaveBeenCalledExactlyOnceWith(600, 700);
    expect(bridge.moveDrag).not.toHaveBeenCalled();
    expect(bridge.endDrag).toHaveBeenCalledExactlyOnceWith(false);
  });

  test.each(['pointercancel', 'lostpointercapture', 'blur'])('cleans up exactly once on %s', (type) => {
    const { target, bridge, onEnd, send, cancel } = startDrag();
    send('pointerup', 8, 2);
    send('pointercancel', 8, 2);
    expect(bridge.endDrag).not.toHaveBeenCalled();
    send(type);
    expect(bridge.endDrag).toHaveBeenCalledExactlyOnceWith(true);
    send('pointerup', 35);
    cancel();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(target.releasePointerCapture).toHaveBeenCalledExactlyOnceWith(7);
  });

  test('other platforms coalesce moves and flush the release position without a trailing update', () => {
    vi.useFakeTimers();
    const { bridge, send } = startDrag(false);
    send('pointermove', 2);
    vi.advanceTimersByTime(32);
    expect(bridge.moveDrag).not.toHaveBeenCalled();
    send('pointermove', 8);
    send('pointermove', 15);
    vi.advanceTimersByTime(32);
    send('pointermove', 24);
    send('pointerup', 26);
    vi.advanceTimersByTime(32);
    expect(bridge.moveDrag.mock.calls).toEqual([[615, 700], [626, 700]]);
    expect(bridge.endDrag).toHaveBeenCalledExactlyOnceWith(false);
  });
});
