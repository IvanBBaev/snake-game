import { inspectMove, moveTarget } from "./game";
import { preventHeldActivation } from "./input";
import { formatDuration, type createRun } from "./run";
import type { GameState, Point } from "./types";

const RESULT = { moved: "Moved", ate: "Food collected", collision: "Collision", won: "Board cleared" };
const WALL = { up: "top", down: "bottom", left: "left", right: "right" };

function cellName({ x, y }: Point): string {
  return `column ${x + 1}, row ${y + 1}`;
}

export function describeNextMove(state: GameState): string {
  const { target, eating, hitsBody } = inspectMove(state);
  const direction = state.nextDirection;
  if (!target) return `${direction} into the ${WALL[direction]} wall`;
  if (hitsBody) return `${direction} into the body at ${cellName(target)}`;
  return `${direction} to ${cellName(target)}${eating ? " (food)" : ""}`;
}

export function describeMove(before: GameState, outcome: keyof typeof RESULT): string {
  const target = moveTarget(before);
  const cell = cellName(target ?? before.snake[0]);
  if (!target) return `Collision with the ${WALL[before.nextDirection]} wall from ${cell}`;
  if (outcome === "collision") return `Collision with the body at ${cell}`;
  return `${RESULT[outcome]} ${outcome === "moved" ? "to" : "at"} ${cell}`;
}

/** The preview only selects an existing snapshot. Game state and records always describe the final board. */
export function createMoveReview(run: Pick<ReturnType<typeof createRun>, "review">, repaint: () => void) {
  const toggle = document.getElementById("reviewMoves") as HTMLButtonElement | null;
  const panel = document.getElementById("reviewPanel");
  const slider = document.getElementById("reviewMove") as HTMLInputElement | null;
  const caption = document.getElementById("reviewCaption");
  if (!toggle || !panel || !slider || !caption) return () => undefined;

  let move: number | undefined;
  let available = false;
  let recoverFocus: HTMLButtonElement | HTMLInputElement | undefined;

  function close(): void {
    move = undefined;
    repaint();
    toggle?.focus({ preventScroll: true });
  }
  preventHeldActivation(toggle);
  toggle.addEventListener("click", () => {
    const latest = run.review();
    if (!available || !latest) return;
    if (move !== undefined) return close();
    move = latest.move;
    repaint();
    slider.focus({ preventScroll: true });
  });
  slider.addEventListener("input", () => {
    if (!available || move === undefined) return;
    const value = Number(slider.value);
    if (run.review(value)) move = value;
    repaint();
  });
  panel.addEventListener("keydown", (event) => {
    if (!available || move === undefined || event.key !== "Escape" || event.defaultPrevented ||
        event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    close();
  });

  return (ready: boolean): GameState | undefined => {
    // Disabling a focused control on canvas loss moves keyboard input to
    // the page. Remember it before the browser clears activeElement.
    if (available && !ready) {
      recoverFocus = [toggle, slider].find((control) => control === document.activeElement);
    }
    available = ready;
    const latest = run.review();
    if (!latest && toggle.hidden && move === undefined) return undefined;
    const step = move === undefined ? undefined : run.review(move);
    if (!step) move = undefined;
    toggle.hidden = !latest;
    toggle.disabled = !ready;
    toggle.setAttribute("aria-expanded", String(Boolean(step)));
    toggle.textContent = step ? "Back to result" : "Review moves";
    panel.hidden = !step;
    slider.disabled = !step || !ready;
    if (step) {
      slider.min = String(step.first);
      slider.max = String(step.last);
      slider.value = String(step.move);
      const text = `Before move ${step.move} of ${step.last} · ${formatDuration(step.atMs)} · ${step.before.nextDirection} · ${describeMove(step.before, step.outcome)}`;
      slider.setAttribute("aria-valuetext", text);
      caption.textContent = text;
    }
    if (ready && recoverFocus) {
      const control = recoverFocus;
      recoverFocus = undefined;
      if (!control.disabled && !control.hidden && document.activeElement === document.body &&
          !document.hidden && document.hasFocus()) {
        control.focus({ preventScroll: true });
      }
    }
    return step?.before;
  };
}
