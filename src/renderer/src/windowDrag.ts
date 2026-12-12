import type { PointerEvent as ReactPointerEvent } from 'react';
import { hasExceededPetWindowDragThreshold } from '../../shared/windowDrag';

type Direction = 'running-left' | 'running-right';

export function trackPetWindowDrag(
  event: ReactPointerEvent<HTMLDivElement>,
  onDirection: (direction: Direction) => void,
  onEnd: (up?: PointerEvent) => void
): () => void {
  const { currentTarget: target, pointerId, clientX, clientY } = event;
  const bridge = window.todoPet.window;
  target.setPointerCapture(pointerId);
  bridge.startDrag(event.screenX, event.screenY);

  let dragging = false;
  let finished = false;
  let lastDirection: Direction | undefined;
  let pending: PointerEvent | undefined;
  let frame: number | undefined;

  const move = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return;
    if (!dragging) {
      if (!hasExceededPetWindowDragThreshold(clientX, clientY, e.clientX, e.clientY)) return;
      dragging = true;
    }
    if (e.movementX === 0 && e.movementY === 0) return;
    const direction = e.movementX < 0 ? 'running-left' : 'running-right';
    if (direction !== lastDirection) {
      lastDirection = direction;
      onDirection(direction);
    }

    // macOS samples the cursor independently. Other platforms batch moves per frame.
    if (bridge.dragInMain) return;
    pending = e;
    if (frame === undefined) {
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        if (pending) bridge.moveDrag(pending.screenX, pending.screenY);
      });
    }
  };

  const finish = (up?: PointerEvent): void => {
    if (finished) return;
    finished = true;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', interrupted);
    target.removeEventListener('lostpointercapture', interrupted);
    window.removeEventListener('blur', cancel);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    if (up && dragging && !bridge.dragInMain) bridge.moveDrag(up.screenX, up.screenY);
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    bridge.endDrag(!up);
    onEnd(up);
  };
  const release = (e: PointerEvent): void => {
    if (e.pointerId === pointerId) finish(e);
  };
  const interrupted = (e: PointerEvent): void => {
    if (e.pointerId === pointerId) finish();
  };
  const cancel = (): void => finish();

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', interrupted);
  target.addEventListener('lostpointercapture', interrupted);
  window.addEventListener('blur', cancel);
  return cancel;
}
