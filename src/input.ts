import type { Direction } from "./types";

/**
 * Primary mapping on KeyboardEvent.code — the *physical* key, independent of
 * the active keyboard layout. KeyW/A/S/D fire for the WASD keys even when the
 * OS layout is Cyrillic, AZERTY, Dvorak, etc. (where event.key would be в/а/с/д
 * or z/q/s/d and the letter-based map below would miss).
 */
const CODE_TO_DIRECTION: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
};

/**
 * Fallback mapping on KeyboardEvent.key, for environments that don't provide a
 * code (older browsers, synthetic events). Latin letters only, so it is
 * layout-dependent — hence secondary to CODE_TO_DIRECTION.
 */
const KEY_TO_DIRECTION: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  w: "up",
  s: "down",
  a: "left",
  d: "right",
  W: "up",
  S: "down",
  A: "left",
  D: "right",
};

const RESTART_CODES = new Set(["Space", "Enter", "NumpadEnter"]);
const RESTART_KEYS = new Set([" ", "Spacebar", "Enter"]);

/** Map a physical key code (event.code) to a Direction, or null. */
export function codeToDirection(code: string): Direction | null {
  return Object.prototype.hasOwnProperty.call(CODE_TO_DIRECTION, code) ? CODE_TO_DIRECTION[code] : null;
}

/** Pure mapping from a KeyboardEvent.key to a Direction (or null). Fallback. */
export function keyToDirection(key: string): Direction | null {
  return Object.prototype.hasOwnProperty.call(KEY_TO_DIRECTION, key) ? KEY_TO_DIRECTION[key] : null;
}

export function isRestartCode(code: string): boolean {
  return RESTART_CODES.has(code);
}

export function isRestartKey(key: string): boolean {
  return RESTART_KEYS.has(key);
}

export interface InputHandlers {
  onDirection: (dir: Direction) => void;
  onRestart: () => void;
  onPause?: () => void;
  isPlaying?: () => boolean;
}

/**
 * Attach keyboard listeners that translate key events into game commands.
 * Prefers event.code (layout-independent) and falls back to event.key.
 * Returns a disposer that removes the listener.
 */
export function attachInput(
  target: Window | HTMLElement,
  handlers: InputHandlers,
): () => void {
  const listener = (event: Event) => {
    const ke = event as KeyboardEvent;
    if (ke.defaultPrevented || ke.isComposing || ke.altKey || ke.ctrlKey || ke.metaKey) return;
    const target = ke.target as HTMLElement | null;
    const control = target?.closest?.("select, input, button, summary, textarea, a, [contenteditable]");
    // A failed save keeps focus on Retry, and a keyboard player can tab
    // through the actions during play. Enter and Space still belong to them.
    if (control && !control.matches?.("#turns button:enabled")) {
      if (!handlers.isPlaying?.() || !control.matches?.("button:is(#pause, #replay, #retryRecord):enabled")) return;
    }
    const physical = codeToDirection(ke.code);
    const pause = ke.code === "KeyP" || (!physical && (ke.key === "p" || ke.key === "P"));
    if (pause && handlers.onPause) {
      event.preventDefault();
      if (!ke.repeat) handlers.onPause();
      return;
    }
    const dir = physical ?? keyToDirection(ke.key);
    if (dir) {
      // The snake moves continuously. OS key repeat must not cancel a more
      // recent turn or turn again after a pause or restart.
      event.preventDefault();
      if (!ke.repeat) handlers.onDirection(dir);
      return;
    }
    if (!control && (isRestartCode(ke.code) || isRestartKey(ke.key))) {
      event.preventDefault();
      if (!ke.repeat) handlers.onRestart();
    }
  };
  target.addEventListener("keydown", listener);
  return () => target.removeEventListener("keydown", listener);
}

/** Moving focus from Pause to Resume must not turn a held Enter into a new click. */
export function preventHeldActivation(button: HTMLElement | null): void {
  button?.addEventListener("keydown", (event) => {
    if (event.repeat && (isRestartCode(event.code) || isRestartKey(event.key))) event.preventDefault();
  });
}

/** Native buttons also work with switch controls and keyboard activation. */
export function attachTurnButtons(
  pad: HTMLFieldSetElement,
  board: HTMLCanvasElement,
  onTurn: (dir: Direction) => void,
): void {
  for (const dir of ["left", "up", "down", "right"] as const) {
    const button = pad.querySelector<HTMLButtonElement>(`#turn-${dir}`);
    preventHeldActivation(button);
    button?.addEventListener("click", (event) => {
      if (pad.disabled) return;
      onTurn(dir);
      // A pointer player can switch to arrow keys without tabbing back.
      // Keep focus on the button after native keyboard activation.
      if (event.detail > 0) board.focus({ preventScroll: true });
    });
  }
}
