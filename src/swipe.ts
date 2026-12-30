import type { Direction } from "./types";

export const DEFAULT_DISTANCE = 24;
const DISTANCE_KEY = "snake.swipeDistance";

export function swipeDistance(value: string | null): number {
  return value === "12" || value === "48" ? Number(value) : DEFAULT_DISTANCE;
}

export function swipeDirection(dx: number, dy: number, distance: number): Direction | null {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  if (x === y || Math.max(x, y) < distance) return null;
  if (x > y) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

/** One turn per completed gesture, measured in CSS pixels. */
export function attachSwipes(
  canvas: HTMLCanvasElement,
  select: HTMLSelectElement | null,
  active: () => boolean,
  move: (direction: Direction) => void,
): () => void {
  let distance = DEFAULT_DISTANCE;
  try {
    distance = swipeDistance(localStorage.getItem(DISTANCE_KEY));
  } catch {
    // Storage can be disabled.
  }
  let start: { id: number; x: number; y: number; captured: boolean } | undefined;
  function cancel(): void {
    start = undefined;
  }
  if (select) {
    select.value = String(distance);
    select.addEventListener("change", () => {
      cancel();
      distance = swipeDistance(select.value);
      try {
        localStorage.setItem(DISTANCE_KEY, String(distance));
      } catch {
        // Keep the new threshold for this session.
      }
    });
  }
  canvas.addEventListener("pointerdown", (event) => {
    if (!active() || !event.isPrimary || start || event.button !== 0) {
      cancel();
      return;
    }
    const id = event.pointerId;
    let captured = false;
    try {
      if (typeof canvas.setPointerCapture === "function") {
        canvas.setPointerCapture(id);
        captured = true;
      }
    } catch {
      // Capture can fail after a device disconnects. Only accept an
      // uncaptured gesture while its pointer stays over the board.
    }
    start = { id, x: event.clientX, y: event.clientY, captured };
  });
  const abort = (event: PointerEvent) => {
    if (event.pointerId === start?.id) cancel();
  };
  // A mouse reports a second button through pointermove, not another
  // pointerdown. Only an uninterrupted primary drag counts as a swipe.
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" && event.buttons !== 1) abort(event);
  });
  canvas.addEventListener("pointerleave", (event) => {
    if (!start?.captured) abort(event);
  });
  canvas.addEventListener("pointercancel", abort);
  canvas.addEventListener("lostpointercapture", abort);
  canvas.addEventListener("pointerup", (event) => {
    if (!start || event.pointerId !== start.id) return;
    const { x, y } = start;
    cancel();
    if (!active() || event.button !== 0) return;
    const dir = swipeDirection(event.clientX - x, event.clientY - y, distance);
    if (dir) move(dir);
  });
  return cancel;
}
