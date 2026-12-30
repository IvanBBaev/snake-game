import { createGame, setDirection, tick } from "./game";
import type { Direction, GameConfig } from "./types";

/** Run time counts only frames in the foreground. */
export function createRun(config: Partial<GameConfig>) {
  let state = createGame(config);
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
        : createGame(config);
      resetClock();
    },

    changeBoard(next: Partial<GameConfig>): void {
      const wasPaused = state.status === "paused";
      config = next;
      state = createGame(config);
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
