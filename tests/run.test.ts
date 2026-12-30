import { describe, expect, it } from "vitest";
import { createRun } from "../src/run";

describe("run pause", () => {
  it("preserves the board and queued turn and starts a fresh interval on resume", () => {
    const run = createRun({ random: () => 0 });
    run.frame(0, 120);
    run.frame(119, 120);
    run.move("up");
    const before = run.state;
    run.pause();
    run.pause();
    run.move("down");
    run.frame(60_000, 120);
    expect(run.state).toEqual({ ...before, status: "paused" });
    run.resumeOrRestart();
    expect(run.state).toEqual(before);
    run.frame(60_005, 120);
    run.frame(60_124, 120);
    expect(run.state).toEqual(before);
    run.frame(60_125, 120);
    expect(run.state.snake[0]).toEqual({ x: 10, y: 9 });
  });

  it("does not start advancing when a different board is chosen while paused", () => {
    const run = createRun({ width: 12, height: 12 });
    run.pause();
    run.changeBoard({ width: 30, height: 30 });
    run.frame(10_000, 120);
    expect(run.state.status).toBe("paused");
    expect(run.state.snake[0]).toEqual({ x: 15, y: 15 });
  });

  it("keeps a completed board on screen when the window loses focus", () => {
    const run = createRun({ random: () => 0 });
    run.frame(0, 120);
    run.frame(2000, 120);
    const end = run.state;
    expect(end.status).toBe("gameover");
    run.pause();
    expect(run.state).toBe(end);
  });
});
