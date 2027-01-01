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
  // A second finger can land outside the canvas. Pointer capture follows
  // only the first finger, and a two-finger gesture need not trigger zoom.
  function otherContact(event: PointerEvent): void {
    if (start && event.pointerType === "touch" && event.pointerId !== start.id) cancel();
  }
  function cancel(): void {
    if (start) canvas.ownerDocument?.removeEventListener("pointerdown", otherContact, { capture: true });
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
      // The focused picker owns arrows and P. Return steering to a live
      // board only if the player has not already moved to another control.
      if (select.ownerDocument.activeElement === select && active()) {
        canvas.focus({ preventScroll: true });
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
    if (event.pointerType === "touch") {
      canvas.ownerDocument?.addEventListener("pointerdown", otherContact, { capture: true });
    }
  });
  const abort = (event: PointerEvent) => {
    if (event.pointerId === start?.id) cancel();
  };
  // Mouse and pen button chords arrive as pointermove. A held barrel
  // button can even keep a pen pointer active after its tip lifts.
  canvas.addEventListener("pointermove", (event) => {
    if ((event.pointerType === "mouse" || event.pointerType === "pen") && event.buttons !== 1) abort(event);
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
