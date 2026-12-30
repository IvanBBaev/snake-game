import { createGame, setDirection, tick } from "./game";
import type { Direction, GameConfig } from "./types";

// A factory restarts a seeded board at the beginning of its food sequence.
type RunConfig = Partial<GameConfig> | (() => Partial<GameConfig>);

/** Run time counts only frames in the foreground. */
export function createRun(config: RunConfig, pauseAfterMs = Infinity) {
  const fresh = () => createGame(typeof config === "function" ? config() : config);
  let state = fresh();
  let last: number | undefined;
  let elapsed = 0;
  let activeMs = 0;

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

    move(direction: Direction): void {
      state = setDirection(state, direction);
    },

    pause,

    resumeOrRestart(): void {
      if (state.status === "playing") return;
      if (state.status === "paused") {
        state = { ...state, status: "playing" };
      } else {
        state = fresh();
        activeMs = 0;
      }
      resetClock();
    },

    changeBoard(next: RunConfig): void {
      const wasPaused = state.status === "paused";
      config = next;
      state = fresh();
      activeMs = 0;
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
        const previous = state.score;
        state = tick(state);
        // A slow frame can cross a speed boundary. Charge the next step at
        // its new rate even when both steps are rendered together.
        if (typeof cadence === "function" && previous !== state.score && state.status === "playing") {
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
