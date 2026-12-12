import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MacPetWindow } from '../src/main/macPetWindow';
import { constrainPetPosition, type Position, type Rect } from '../src/main/windowBounds';

const primary = { x: 0, y: 33, width: 1470, height: 863 };
const above = { x: -130, y: -1410, width: 1920, height: 1390 };
const pet = { x: 292, y: 578, width: 96, height: 104 };
const initial = { x: 395, y: 118, width: 680, height: 720 };

function makeWindow() {
  const bounds = { ...initial };
  const screen = {
    cursor: { x: 735, y: 748 },
    aboveConnected: true,
    primary: { ...primary },
    getCursorScreenPoint: vi.fn(() => ({ ...screen.cursor })),
    getDisplayNearestPoint: vi.fn((point: Position) => ({
      workArea: screen.aboveConnected && point.y < 0 ? above : screen.primary,
      displayFrequency: 60
    }))
  };
  const setPosition = vi.fn((x: number, y: number) => { Object.assign(bounds, { x, y }); });
  const controller = new MacPetWindow({ getBounds: () => ({ ...bounds }), setPosition }, screen);
  controller.updatePetRect(pet, 1);
  return { controller, bounds, screen, setPosition };
}

describe('macOS pet work area', () => {
  test.each([
    primary,
    { x: 76, y: 33, width: 1394, height: 923 },
    { x: 0, y: 33, width: 1394, height: 923 },
    { x: -1920, y: -120, width: 1920, height: 1080 },
    above
  ])('keeps the scaled hit target inside every edge of $x, $y', (area: Rect) => {
    for (const scale of [0.65, 1, 1.25, 1.7, 2]) {
      const width = pet.width * scale;
      const height = pet.height * scale;
      const anchor = { x: (680 - width) / 2, y: 720 - 38 - height, width, height };
      for (const x of [-5000, 5000]) {
        for (const y of [-5000, 5000]) {
          const position = constrainPetPosition({ x, y }, anchor, area);
          expect(position.x + anchor.x).toBeGreaterThanOrEqual(area.x + 12);
          expect(position.y + anchor.y).toBeGreaterThanOrEqual(area.y + 12);
          expect(position.x + (anchor.x + width)).toBeLessThanOrEqual(area.x + area.width - 12);
          expect(position.y + (anchor.y + height)).toBeLessThanOrEqual(area.y + area.height - 12);
          expect(constrainPetPosition(position, anchor, area)).toEqual(position);
        }
      }
    }
  });

  test('uses renderer zoom once, without applying the display scale again', () => {
    const { controller, bounds } = makeWindow();
    controller.updatePetRect({ x: 146, y: 289, width: 48, height: 52 }, 2);
    controller.moveBy(-5000, 5000);
    expect(bounds).toEqual({ ...initial, x: -280, y: 202 });
  });

  test('rechecks the actual pet when scaled near the top left corner', () => {
    const { controller, bounds } = makeWindow();
    controller.moveBy(-4000, -748);
    expect(bounds).toMatchObject({ x: -280, y: -533 });
    controller.updatePetRect({ x: 244, y: 474, width: 192, height: 208 }, 1);
    expect(bounds).toMatchObject({ x: -232, y: -429 });
  });

  test('rechecks changed work areas using the pet center even when the window origin is on another screen', () => {
    const { controller, bounds, screen, setPosition } = makeWindow();
    bounds.y = -400;
    controller.ensureVisible();
    expect(setPosition).not.toHaveBeenCalled();
    expect(screen.getDisplayNearestPoint).toHaveBeenLastCalledWith({ x: 735, y: 230 });
    bounds.y = -1400;
    screen.aboveConnected = false;
    controller.ensureVisible();
    expect(bounds.y).toBe(-533);
    screen.primary.x = 400;
    controller.ensureVisible();
    expect(bounds.x).toBe(initial.x);
    screen.primary.x = 700;
    controller.ensureVisible();
    expect(bounds.x).toBe(420);
  });
});

describe('macOS native drag', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('ignores click jitter, samples without renderer moves and avoids duplicate position writes', () => {
    const { controller, bounds, screen, setPosition } = makeWindow();
    expect(vi.getTimerCount()).toBe(0);
    controller.startDrag();
    screen.cursor.x += 3;
    vi.advanceTimersByTime(40);
    expect(setPosition).not.toHaveBeenCalled();
    screen.cursor.x += 17;
    vi.advanceTimersByTime(90);
    expect(setPosition).toHaveBeenCalledExactlyOnceWith(initial.x + 20, initial.y, false);
    screen.cursor.x += 23;
    controller.endDrag();
    expect(bounds).toEqual({ ...initial, x: initial.x + 43 });
    expect(vi.getTimerCount()).toBe(0);
  });

  test('keeps the original grab point across reversals, release, layout reports and a second drag', () => {
    const { controller, screen, bounds, setPosition } = makeWindow();
    screen.cursor = { x: 700, y: 708 }; // press 13 px from the left and 12 px from the top
    controller.startDrag();
    screen.cursor.y = 950;
    vi.advanceTimersByTime(30);
    expect(bounds.y + pet.y + pet.height).toBe(884);
    screen.cursor.y = 160;
    vi.advanceTimersByTime(30);
    expect(bounds.y + pet.y).toBe(148);
    controller.updatePetRect(pet, 1);
    controller.endDrag();
    controller.updatePetRect(pet, 1);
    expect(setPosition).toHaveBeenCalledTimes(2);
    controller.startDrag();
    screen.cursor.y += 80;
    controller.endDrag();
    expect(bounds).toEqual({ ...initial, y: -350 });
  });

  test('uses the display under the cursor for both axes, including negative Y', () => {
    const { controller, screen, bounds } = makeWindow();
    controller.startDrag();
    screen.cursor = { x: -120, y: -1415 };
    vi.advanceTimersByTime(30);
    expect(bounds).toMatchObject({ x: above.x + 12 - pet.x, y: above.y + 12 - pet.y });
    controller.endDrag();
    controller.ensureVisible();
    expect(bounds.y).toBe(above.y + 12 - pet.y);
    controller.startDrag();
    screen.cursor = { x: 400, y: 10 };
    controller.endDrag();
    expect(bounds.y).toBe(primary.y + 12 - pet.y);
  });

  test('cancels without sampling a late cursor or leaving a timer behind', () => {
    const { controller, screen, bounds } = makeWindow();
    controller.startDrag();
    controller.startDrag();
    expect(vi.getTimerCount()).toBe(1);
    screen.cursor = { x: 0, y: 0 };
    controller.endDrag(true);
    controller.endDrag();
    vi.advanceTimersByTime(500);
    expect(bounds).toEqual(initial);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('recovery interrupts an active drag and centers the hidden window on the cursor display', () => {
    const { controller, bounds, screen } = makeWindow();
    controller.startDrag();
    controller.updatePetRect(undefined, 1);
    screen.cursor = { x: 900, y: -45 };
    controller.recover();
    expect(vi.getTimerCount()).toBe(0);
    expect(bounds).toEqual({ ...initial, x: 490, y: -1075 });
    screen.cursor.y = 400;
    controller.endDrag();
    controller.ensureVisible();
    expect(bounds.y).toBe(-1075);
  });
});
