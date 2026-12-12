import { hasExceededPetWindowDragThreshold } from '../shared/windowDrag';
import { constrainPetPosition, getWindowDragPosition, type Position, type Rect } from './windowBounds';

type PetWindow = {
  getBounds(): Rect;
  setPosition(x: number, y: number, animate: boolean): void;
};

type PetScreen = {
  getCursorScreenPoint(): Position;
  getDisplayNearestPoint(point: Position): { workArea: Rect; displayFrequency: number };
};

type Drag = {
  origin: Position;
  pointer: Position;
  pet: Rect;
  lastPosition: Position;
  moved: boolean;
  timer: NodeJS.Timeout;
};

/** Window positions and the local pet hit target use DIPs. Only renderer input uses CSS pixels. */
export class MacPetWindow {
  private pet?: Rect;
  private drag?: Drag;

  constructor(private readonly window: PetWindow, private readonly screen: PetScreen) {}

  updatePetRect(rect: Rect | undefined, zoom: number): void {
    // Hiding the window clears mouse hit testing, but keep the last anchor for recovery.
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    this.pet = { x: rect.x * zoom, y: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom };
    this.ensureVisible();
  }

  workAreaAt(position: Position): Rect {
    const pet = this.pet ?? { ...this.window.getBounds(), x: 0, y: 0 };
    return this.screen.getDisplayNearestPoint({
      x: Math.round(position.x + pet.x + pet.width / 2),
      y: Math.round(position.y + pet.y + pet.height / 2)
    }).workArea;
  }

  private move(current: Position, next: Position): void {
    if (next.x !== current.x || next.y !== current.y) {
      this.window.setPosition(next.x, next.y, false);
    }
  }

  ensureVisible(): void {
    this.moveBy(0, 0);
  }

  moveBy(dx: number, dy: number): void {
    if (!this.pet || this.drag) return;
    const bounds = this.window.getBounds();
    const proposed = { x: bounds.x + dx, y: bounds.y + dy };
    this.move(bounds, constrainPetPosition(proposed, this.pet, this.workAreaAt(proposed)));
  }

  recover(): void {
    this.endDrag(true);
    const area = this.screen.getDisplayNearestPoint(this.screen.getCursorScreenPoint()).workArea;
    const bounds = this.window.getBounds();
    // Center the whole window so the panel above the pet is reachable as well.
    const center = {
      x: Math.round(area.x + (area.width - bounds.width) / 2),
      y: Math.round(area.y + (area.height - bounds.height) / 2)
    };
    this.move(bounds, this.pet ? constrainPetPosition(center, this.pet, area) : center);
  }

  startDrag(): void {
    this.endDrag(true);
    if (!this.pet) return;
    const origin = this.window.getBounds();
    // Chromium screenY can be unreliable on displays above the primary display.
    const pointer = this.screen.getCursorScreenPoint();
    const { displayFrequency } = this.screen.getDisplayNearestPoint(pointer);
    const interval = Math.floor(1000 / Math.min(120, Math.max(30, displayFrequency || 60)));
    const timer = setInterval(() => this.sampleCursor(), interval);
    timer.unref();
    this.drag = { origin, pointer, pet: this.pet, lastPosition: origin, moved: false, timer };
  }

  private sampleCursor(): void {
    const drag = this.drag;
    if (!drag) return;
    const cursor = this.screen.getCursorScreenPoint();
    if (!drag.moved && !hasExceededPetWindowDragThreshold(drag.pointer.x, drag.pointer.y, cursor.x, cursor.y)) {
      return;
    }
    drag.moved = true;
    const proposed = getWindowDragPosition(drag.origin, drag.pointer, cursor);
    const area = this.screen.getDisplayNearestPoint(cursor).workArea;
    const next = constrainPetPosition(proposed, drag.pet, area);
    this.move(drag.lastPosition, next);
    drag.lastPosition = next;
  }

  endDrag(cancelled = false): void {
    if (!this.drag) return;
    clearInterval(this.drag.timer);
    if (!cancelled) this.sampleCursor();
    this.drag = undefined;
  }
}
