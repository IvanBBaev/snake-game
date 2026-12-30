import { createGame, setDirection, tick } from "./game";
import type { Direction, GameConfig, GameState } from "./types";

// A factory restarts a seeded board at the beginning of its food sequence.
type RunConfig = Partial<GameConfig> | (() => Partial<GameConfig>);

// Snapshots share the immutable board just before each move. Keep a bounded
// window even for a run that spends a long time circling an empty board.
const REVIEW_LIMIT = 32;
interface Step {
  readonly before: GameState;
  readonly atMs: number;
  readonly outcome: "moved" | "ate" | "collision" | "won";
}

/** Run time counts only frames in the foreground. */
export function createRun(config: RunConfig, pauseAfterMs = Infinity) {
  const fresh = () => createGame(typeof config === "function" ? config() : config);
  let state = fresh();
  let last: number | undefined;
  let elapsed = 0;
  let activeMs = 0;
  let moves = 0;
  const recent: Step[] = [];

  function restart(): void {
    state = fresh();
    activeMs = 0;
    moves = 0;
    recent.length = 0;
  }

  function resetClock(): void {
    last = undefined;
    elapsed = 0;
  }

  function pause(): void {
    if (state.status !== "playing") return;
    state = { ...state, status: "paused" };
    resetClock();
  }

  return {
    get state() {
      return state;
    },

    get elapsedMs() {
      return activeMs;
    },

    get summary() {
      if (state.status !== "won" && state.status !== "gameover") return null;
      return { food: state.score, activeMs, won: state.status === "won" };
    },

    /** One-based move number. Inspecting a position never advances the food generator. */
    review(move = moves) {
      if (state.status !== "won" && state.status !== "gameover") return undefined;
      const first = moves - recent.length + 1;
      if (!Number.isInteger(move) || move < first || move > moves) return undefined;
      return { ...recent[(move - 1) % REVIEW_LIMIT], move, first, last: moves };
    },

    move(direction: Direction): void {
      state = setDirection(state, direction);
    },

    pause,

    resumeOrRestart(): void {
      if (state.status === "playing") return;
      if (state.status === "paused") {
        state = { ...state, status: "playing" };
      } else {
        restart();
      }
      resetClock();
    },

    changeBoard(next: RunConfig): void {
      const wasPaused = state.status === "paused";
      config = next;
      restart();
      if (wasPaused && state.status === "playing") {
        state = { ...state, status: "paused" };
      }
      resetClock();
    },

    frame(now: number, cadence: number | ((score: number) => number)): void {
      if (state.status !== "playing") return;
      let interval = typeof cadence === "number" ? cadence : cadence(state.score);
      if (!Number.isFinite(now) || !Number.isFinite(interval) || interval <= 0) return;
      if (last !== undefined && now < last) return;
      const delta = last === undefined ? 0 : now - last;
      // A focused window can also stop receiving frames during system sleep.
      if (delta >= pauseAfterMs) return pause();
      activeMs += delta;
      elapsed += delta;
      last = now;
      while (elapsed >= interval && state.status === "playing") {
        elapsed -= interval;
        const before = state;
        state = tick(state);
        const ate = before.score !== state.score;
        recent[moves % REVIEW_LIMIT] = {
          before,
          atMs: activeMs - elapsed,
          outcome: state.status === "won" ? "won" : state.status === "gameover" ? "collision" : ate ? "ate" : "moved",
        };
        moves++;
        // A slow frame can cross a speed boundary. Charge the next step at
        // its new rate even when both steps are rendered together.
        if (typeof cadence === "function" && ate && state.status === "playing") {
          interval = cadence(state.score);
          if (!Number.isFinite(interval) || interval <= 0) break;
        }
      }
      // A late frame may span the finish. Stop the clock at the last simulated tick.
      if (state.status !== "playing") activeMs -= elapsed;
    },
  };
}

export function formatDuration(ms: number): string {
  const tenths = Math.floor(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, "0");
  return `${minutes}:${seconds}.${tenths % 10}`;
}
