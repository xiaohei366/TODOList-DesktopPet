export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Position = {
  x: number;
  y: number;
};

export const minVisibleWindowPixels = 80;
export const petWorkAreaMargin = 12;

/** The frameless window can extend off screen. Keep its actual pet hit target inside. */
export function constrainPetPosition(position: Position, pet: Rect, workArea: Rect): Position {
  function constrainAxis(value: number, offset: number, size: number, start: number, span: number): number {
    const min = Math.ceil(start + petWorkAreaMargin - offset);
    const max = Math.floor(start + span - petWorkAreaMargin - size - offset);
    // A very small work area may not have room for both margins.
    return min <= max ? clamp(Math.round(value), min, max) : Math.round(start + (span - size) / 2 - offset);
  }
  return {
    x: constrainAxis(position.x, pet.x, pet.width, workArea.x, workArea.width),
    y: constrainAxis(position.y, pet.y, pet.height, workArea.y, workArea.height)
  };
}

export function constrainWindowPosition(position: Position, windowSize: Rect, workArea: Rect): Position {
  return {
    x: clamp(
      position.x,
      workArea.x - windowSize.width + minVisibleWindowPixels,
      workArea.x + workArea.width - minVisibleWindowPixels
    ),
    y: clamp(
      position.y,
      workArea.y - windowSize.height + minVisibleWindowPixels,
      workArea.y + workArea.height - minVisibleWindowPixels
    )
  };
}

export function getWindowDragPosition(startWindow: Position, startPointer: Position, currentPointer: Position): Position {
  return {
    x: Math.round(startWindow.x + currentPointer.x - startPointer.x),
    y: Math.round(startWindow.y + currentPointer.y - startPointer.y)
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
