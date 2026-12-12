import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  getPetAlwaysOnTopLevel,
  isCursorOverInteractiveArea,
  keepPetWindowOnTop,
  macCursorPollIntervalMs,
  MousePassthroughController,
  parseInteractiveRects,
  parsePetRect,
  setPetWindowMousePassthrough,
  type PassthroughWindowAdapter,
  type PetLayerWindow
} from '../src/main/windowLayering';

function createWindowDouble(): PetLayerWindow & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    setAlwaysOnTop: (flag, level) => {
      calls.push(`top:${String(flag)}:${String(level)}`);
    },
    moveTop: () => {
      calls.push('moveTop');
    },
    setIgnoreMouseEvents: (ignore, options) => {
      calls.push(`ignore:${String(ignore)}:${options?.forward === true ? 'forward' : 'none'}`);
    }
  };
}

describe('pet window layering', () => {
  test('keeps the macOS pet below input-method candidate windows', () => {
    expect(getPetAlwaysOnTopLevel('darwin')).toBe('floating');
  });

  test('retains the high topmost level on other platforms', () => {
    expect(getPetAlwaysOnTopLevel('win32')).toBe('pop-up-menu');
    expect(getPetAlwaysOnTopLevel('linux')).toBe('pop-up-menu');
  });

  test('uses the host platform by default', () => {
    expect(getPetAlwaysOnTopLevel()).toBe(getPetAlwaysOnTopLevel(process.platform));
  });

  test.each([
    ['darwin', 'floating'],
    ['win32', 'pop-up-menu']
  ] as const)('reasserts always-on-top and z-order on %s', (platform, level) => {
    const window = createWindowDouble();

    keepPetWindowOnTop(window, platform);

    expect(window.calls).toEqual([`top:true:${level}`, 'moveTop']);
  });

  test.each([
    ['darwin', 'floating'],
    ['win32', 'pop-up-menu']
  ] as const)('preserves the %s level after changing mouse passthrough styles', (platform, level) => {
    const window = createWindowDouble();

    setPetWindowMousePassthrough(window, true, platform);
    setPetWindowMousePassthrough(window, false, platform);

    expect(window.calls).toEqual([
      'ignore:true:forward',
      `top:true:${level}`,
      'moveTop',
      'ignore:false:none',
      `top:true:${level}`,
      'moveTop'
    ]);
  });
});

describe('macOS cursor hit testing', () => {
  const rect = { x: 100, y: 200, width: 80, height: 60 };

  test('detects the cursor inside an interactive rect', () => {
    expect(isCursorOverInteractiveArea({ x: 140, y: 230 }, { x: 0, y: 0 }, [rect])).toBe(true);
    expect(isCursorOverInteractiveArea({ x: 100, y: 200 }, { x: 0, y: 0 }, [rect])).toBe(true);
    expect(isCursorOverInteractiveArea({ x: 180, y: 260 }, { x: 0, y: 0 }, [rect])).toBe(true);
  });

  test('rejects the cursor outside every interactive rect', () => {
    expect(isCursorOverInteractiveArea({ x: 99, y: 230 }, { x: 0, y: 0 }, [rect])).toBe(false);
    expect(isCursorOverInteractiveArea({ x: 181, y: 230 }, { x: 0, y: 0 }, [rect])).toBe(false);
    expect(isCursorOverInteractiveArea({ x: 140, y: 261 }, { x: 0, y: 0 }, [rect])).toBe(false);
    expect(isCursorOverInteractiveArea({ x: 140, y: 230 }, { x: 0, y: 0 }, [])).toBe(false);
  });

  test('converts screen coordinates to viewport coordinates', () => {
    expect(isCursorOverInteractiveArea({ x: 640, y: 430 }, { x: 500, y: 200 }, [rect])).toBe(true);
    expect(isCursorOverInteractiveArea({ x: 599, y: 430 }, { x: 500, y: 200 }, [rect])).toBe(false);
  });

  test('applies the renderer zoom factor before hit testing', () => {
    expect(isCursorOverInteractiveArea({ x: 280, y: 460 }, { x: 0, y: 0 }, [rect], 2)).toBe(true);
    expect(isCursorOverInteractiveArea({ x: 161, y: 230 }, { x: 0, y: 0 }, [rect], 2)).toBe(false);
  });
});

describe('parseInteractiveRects', () => {
  test('keeps finite rect entries and drops everything else', () => {
    expect(
      parseInteractiveRects([
        { x: 1, y: 2, width: 3, height: 4 },
        null,
        'nope',
        { x: 'a', y: 0, width: 0, height: 0 },
        { x: 5, y: 6, width: 7, height: 8 }
      ])
    ).toEqual([
      { x: 1, y: 2, width: 3, height: 4 },
      { x: 5, y: 6, width: 7, height: 8 }
    ]);
    expect(parseInteractiveRects(undefined)).toEqual([]);
    expect(parseInteractiveRects('x')).toEqual([]);
  });

  test('caps the accepted rect count', () => {
    const rects = Array.from({ length: 100 }, (_, index) => ({ x: index, y: 0, width: 1, height: 1 }));
    expect(parseInteractiveRects(rects)).toHaveLength(64);
  });
});

function createAdapter(overrides: Partial<PassthroughWindowAdapter> = {}): PassthroughWindowAdapter & { calls: string[] } {
  const window = createWindowDouble();
  return {
    calls: window.calls,
    setAlwaysOnTop: window.setAlwaysOnTop,
    moveTop: window.moveTop,
    setIgnoreMouseEvents: window.setIgnoreMouseEvents,
    getContentBounds: () => ({ x: 500, y: 200, width: 680, height: 720 }),
    getZoomFactor: () => 1,
    notifyCaptureRestored: () => {
      window.calls.push('capture-restored');
    },
    ...overrides
  };
}

describe('MousePassthroughController', () => {
  afterEach(() => vi.useRealTimers());

  test('does not query the native cursor unless mouse capture needs restoring', () => {
    const getCursor = vi.fn(() => ({ x: 0, y: 0 }));
    const controller = new MousePassthroughController(createAdapter(), getCursor);
    expect(controller.restoreCaptureFromCursor()).toBe(false);
    controller.updateInteractiveRects([{ x: 0, y: 0, width: 100, height: 100 }]);
    expect(controller.restoreCaptureFromCursor()).toBe(false);
    controller.setPassthrough(true);
    controller.updateInteractiveRects([]);
    expect(controller.restoreCaptureFromCursor()).toBe(false);
    expect(getCursor).not.toHaveBeenCalled();
  });

  test('polls only while visible, click-through, and holding interactive rects', () => {
    vi.useFakeTimers();
    const getCursor = vi.fn(() => ({ x: 640, y: 430 }));
    const controller = new MousePassthroughController(createAdapter(), getCursor, macCursorPollIntervalMs, 'darwin');
    controller.startCursorPolling();
    controller.setPassthrough(true);
    expect(vi.getTimerCount()).toBe(0);

    controller.updateInteractiveRects([{ x: 100, y: 200, width: 80, height: 60 }]);
    controller.startCursorPolling();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(macCursorPollIntervalMs);
    expect(getCursor).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0); // Capture was restored, so polling can sleep.

    controller.setPassthrough(true);
    expect(vi.getTimerCount()).toBe(1);
    controller.stopCursorPolling(); // Hiding/minimizing disables restarts from incoming IPC.
    controller.updateInteractiveRects([{ x: 100, y: 200, width: 80, height: 60 }]);
    vi.advanceTimersByTime(1000);
    expect(getCursor).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    controller.startCursorPolling();
    expect(vi.getTimerCount()).toBe(1);
    controller.updateInteractiveRects([]);
    expect(vi.getTimerCount()).toBe(0);
    controller.stopCursorPolling();
  });

  test('avoids repeating native window mutations for unchanged passthrough', () => {
    const window = createAdapter();
    const controller = new MousePassthroughController(window, () => ({ x: 0, y: 0 }));
    controller.setPassthrough(true);
    const calls = [...window.calls];
    controller.setPassthrough(true);
    expect(window.calls).toEqual(calls);
  });
  test.each([
    ['darwin', 'floating'],
    ['win32', 'pop-up-menu']
  ] as const)('keeps the %s level when polling restores mouse capture', (platform, level) => {
    const window = createAdapter();
    const controller = new MousePassthroughController(window, () => ({ x: 640, y: 430 }), macCursorPollIntervalMs, platform);
    controller.updateInteractiveRects([{ x: 100, y: 200, width: 80, height: 60 }]);

    controller.setPassthrough(true);
    expect(controller.restoreCaptureFromCursor()).toBe(true);

    expect(window.calls).toEqual([
      'ignore:true:forward',
      `top:true:${level}`,
      'moveTop',
      'ignore:false:none',
      `top:true:${level}`,
      'moveTop',
      'capture-restored'
    ]);
  });

  test('restores capture and notifies the renderer when the cursor enters an interactive rect', () => {
    const window = createAdapter();
    const controller = new MousePassthroughController(window, () => ({ x: 0, y: 0 }));

    controller.updateInteractiveRects([{ x: 100, y: 200, width: 80, height: 60 }]);
    controller.setPassthrough(true);

    expect(controller.restoreCaptureFromCursor({ x: 640, y: 430 })).toBe(true);
    expect(window.calls).toContain('ignore:false:none');
    expect(window.calls).toContain('capture-restored');
  });

  test('keeps passthrough while the cursor stays outside interactive rects', () => {
    const window = createAdapter();
    const controller = new MousePassthroughController(window, () => ({ x: 0, y: 0 }));

    controller.updateInteractiveRects([{ x: 100, y: 200, width: 80, height: 60 }]);
    controller.setPassthrough(true);

    expect(controller.restoreCaptureFromCursor({ x: 400, y: 100 })).toBe(false);
    expect(window.calls).not.toContain('ignore:false:none');
    expect(window.calls).not.toContain('capture-restored');
  });

  test('does nothing when capture is already active or no rects were reported', () => {
    const window = createAdapter();
    const controller = new MousePassthroughController(window, () => ({ x: 0, y: 0 }));

    controller.updateInteractiveRects([{ x: 0, y: 0, width: 1000, height: 1000 }]);
    controller.setPassthrough(false);
    expect(controller.restoreCaptureFromCursor({ x: 640, y: 430 })).toBe(false);

    controller.setPassthrough(true);
    controller.updateInteractiveRects([]);
    expect(controller.restoreCaptureFromCursor({ x: 640, y: 430 })).toBe(false);
    expect(window.calls).not.toContain('capture-restored');
  });

  test('starts cursor polling on macOS only', () => {
    vi.useFakeTimers();
    const window = createAdapter();
    const darwin = new MousePassthroughController(window, () => ({ x: 0, y: 0 }), macCursorPollIntervalMs, 'darwin');
    const win32 = new MousePassthroughController(window, () => ({ x: 0, y: 0 }), macCursorPollIntervalMs, 'win32');

    for (const controller of [darwin, win32]) {
      controller.updateInteractiveRects([{ x: 0, y: 0, width: 100, height: 100 }]);
      controller.setPassthrough(true);
    }
    darwin.startCursorPolling();
    win32.startCursorPolling();
    expect(vi.getTimerCount()).toBe(1);
    darwin.stopCursorPolling();
    win32.stopCursorPolling();
    expect(vi.getTimerCount()).toBe(0);
  });
});

test('parsePetRect validates the separate pet anchor', () => {
  expect(parsePetRect({ x: 1, y: 2, width: 3, height: 4 })).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  expect(parsePetRect(null)).toBeUndefined();
  expect(parsePetRect({ x: 'a', y: 2, width: 3, height: 4 })).toBeUndefined();
});
