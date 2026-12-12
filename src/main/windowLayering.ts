import type { InteractiveRect } from '../shared/types';

type PetAlwaysOnTopLevel = 'floating' | 'pop-up-menu';

export function getPetAlwaysOnTopLevel(platform: NodeJS.Platform = process.platform): PetAlwaysOnTopLevel {
  // macOS 输入法候选窗应位于桌宠之上；菜单弹窗层级会遮挡候选窗。
  return platform === 'darwin' ? 'floating' : 'pop-up-menu';
}

export const macCursorPollIntervalMs = 80;

export type PetLayerWindow = {
  setAlwaysOnTop(flag: boolean, level?: PetAlwaysOnTopLevel): void;
  moveTop(): void;
  setIgnoreMouseEvents(ignore: boolean, options?: { forward?: boolean }): void;
};

export function keepPetWindowOnTop(
  window: Pick<PetLayerWindow, 'setAlwaysOnTop' | 'moveTop'>,
  platform: NodeJS.Platform = process.platform
): void {
  window.setAlwaysOnTop(true, getPetAlwaysOnTopLevel(platform));
  window.moveTop();
}

export function setPetWindowMousePassthrough(
  window: PetLayerWindow,
  ignore: boolean,
  platform: NodeJS.Platform = process.platform
): void {
  if (ignore) {
    window.setIgnoreMouseEvents(true, { forward: true });
  } else {
    window.setIgnoreMouseEvents(false);
  }
  keepPetWindowOnTop(window, platform);
}

export function isCursorOverInteractiveArea(
  cursor: { x: number; y: number },
  contentBounds: { x: number; y: number },
  rects: InteractiveRect[],
  zoomFactor = 1
): boolean {
  const localX = (cursor.x - contentBounds.x) / zoomFactor;
  const localY = (cursor.y - contentBounds.y) / zoomFactor;
  return rects.some(
    (rect) =>
      localX >= rect.x &&
      localX <= rect.x + rect.width &&
      localY >= rect.y &&
      localY <= rect.y + rect.height
  );
}

export function parseInteractiveRects(value: unknown): InteractiveRect[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const rects: InteractiveRect[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || rects.length >= 64) {
      continue;
    }
    const candidate = raw as Record<string, unknown>;
    const x = Number(candidate.x);
    const y = Number(candidate.y);
    const width = Number(candidate.width);
    const height = Number(candidate.height);
    if ([x, y, width, height].every(Number.isFinite)) {
      rects.push({ x, y, width, height });
    }
  }
  return rects;
}

export function parsePetRect(value: unknown): InteractiveRect | undefined {
  return parseInteractiveRects([value])[0];
}

export type PassthroughWindowAdapter = PetLayerWindow & {
  getContentBounds(): { x: number; y: number };
  getZoomFactor(): number;
  notifyCaptureRestored(): void;
};

/**
 * Owns the pet window's mouse-passthrough state. On Windows the renderer keeps
 * receiving forwarded mousemove events while ignoring mouse input, so it can
 * toggle passthrough itself. On macOS a click-through transparent window cannot
 * rely on receiving pointer events, so the main process polls the cursor and
 * restores capture when it enters an interactive region reported by the renderer.
 */
export class MousePassthroughController {
  private ignoring = false;
  private rects: InteractiveRect[] = [];
  private pollTimer: NodeJS.Timeout | undefined;
  private pollingEnabled = false;

  constructor(
    private readonly window: PassthroughWindowAdapter,
    private readonly getCursor: () => { x: number; y: number },
    private readonly intervalMs = macCursorPollIntervalMs,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  setPassthrough(ignore: boolean): void {
    if (this.ignoring === ignore) {
      return;
    }
    this.ignoring = ignore;
    setPetWindowMousePassthrough(this.window, ignore, this.platform);
    this.updateCursorPolling();
  }

  updateInteractiveRects(rects: InteractiveRect[]): void {
    this.rects = rects;
    this.updateCursorPolling();
  }

  startCursorPolling(): void {
    this.pollingEnabled = true;
    this.updateCursorPolling();
  }

  private updateCursorPolling(): void {
    if (this.platform !== 'darwin' || !this.pollingEnabled || !this.ignoring || this.rects.length === 0) {
      this.clearCursorPolling();
      return;
    }
    if (this.pollTimer) {
      return;
    }
    this.pollTimer = setInterval(() => {
      this.restoreCaptureFromCursor();
    }, this.intervalMs);
    this.pollTimer.unref();
  }

  stopCursorPolling(): void {
    this.pollingEnabled = false;
    this.clearCursorPolling();
  }

  private clearCursorPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  restoreCaptureFromCursor(cursor?: { x: number; y: number }): boolean {
    if (!this.ignoring || this.rects.length === 0) {
      return false;
    }
    if (
      !isCursorOverInteractiveArea(cursor ?? this.getCursor(), this.window.getContentBounds(), this.rects, this.window.getZoomFactor())
    ) {
      return false;
    }
    this.setPassthrough(false);
    this.window.notifyCaptureRestored();
    return true;
  }
}
