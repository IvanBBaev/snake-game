import { createGame, setDirection, tick } from "./game";
import type { Direction, GameConfig } from "./types";

// A factory restarts a seeded board at the beginning of its food sequence.
type RunConfig = Partial<GameConfig> | (() => Partial<GameConfig>);

/** Run time counts only frames in the foreground. */
export function createRun(config: RunConfig) {
  const fresh = () => createGame(typeof config === "function" ? config() : config);
  let state = fresh();
  let last: number | undefined;
  let elapsed = 0;

  function resetClock(): void {
    last = undefined;
    elapsed = 0;
  }

  return {
    get state() {
      return state;
    },

    move(direction: Direction): void {
      state = setDirection(state, direction);
    },

    pause(): void {
      if (state.status !== "playing") return;
      state = { ...state, status: "paused" };
      resetClock();
    },

    resumeOrRestart(): void {
      if (state.status === "playing") return;
      state = state.status === "paused"
        ? { ...state, status: "playing" }
        : fresh();
      resetClock();
    },

    changeBoard(next: RunConfig): void {
      const wasPaused = state.status === "paused";
      config = next;
      state = fresh();
      if (wasPaused && state.status === "playing") {
        state = { ...state, status: "paused" };
      }
      resetClock();
    },

    frame(now: number, interval: number): void {
      if (state.status !== "playing") return;
      if (last !== undefined) elapsed += Math.max(0, now - last);
      last = now;
      while (elapsed >= interval && state.status === "playing") {
        elapsed -= interval;
        state = tick(state);
      }
    },
  };
}
