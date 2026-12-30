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
  let start: { id: number; x: number; y: number } | undefined;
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
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  const abort = (event: PointerEvent) => {
    if (event.pointerId === start?.id) cancel();
  };
  canvas.addEventListener("pointercancel", abort);
  canvas.addEventListener("lostpointercapture", abort);
  canvas.addEventListener("pointerup", (event) => {
    if (!start || event.pointerId !== start.id) return;
    const { x, y } = start;
    cancel();
    if (!active()) return;
    const dir = swipeDirection(event.clientX - x, event.clientY - y, distance);
    if (dir) move(dir);
  });
  return cancel;
}
