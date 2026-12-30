import { describe, expect, it } from "vitest";
import { createRun, formatDuration } from "../src/run";
import { SPEEDS, tickInterval } from "../src/records";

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
    expect(run.elapsedMs).toBe(119);
    expect(run.summary).toBeNull();
    run.resumeOrRestart();
    expect(run.state).toEqual(before);
    run.frame(60_005, 120);
    run.frame(60_124, 120);
    expect(run.state).toEqual(before);
    run.frame(60_125, 120);
    expect(run.elapsedMs).toBe(239);
    expect(run.state.snake[0]).toEqual({ x: 10, y: 9 });
  });

  it("excludes suspended time and requires resume before the next tick", () => {
    const run = createRun({ width: 12, height: 12, random: () => 0 }, 1_000);
    run.frame(0, 120);
    run.frame(250, 120);
    const before = run.state;
    expect(before.snake[0].x).toBe(8);
    run.frame(1_250, 120);
    expect(run.state).toEqual({ ...before, status: "paused" });
    run.frame(60_000, 120);
    expect(run.summary).toBeNull();
    run.resumeOrRestart();
    run.frame(60_100, 120);
    expect(run.state).toEqual(before);
    run.frame(60_580, 120);
    expect(run.summary).toEqual({ won: false, food: 0, activeMs: 730 });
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

describe("run summary", () => {
  it("reports food and the winning tick, excluding the rest of the last frame", () => {
    const run = createRun({ width: 3, height: 1, initialSnakeLength: 2, random: () => 0 });
    expect(run.summary).toBeNull();
    run.frame(10, 120);
    run.frame(5000, 120);
    expect(run.summary).toEqual({ won: true, food: 1, activeMs: 120 });
    run.frame(9000, 120);
    expect(run.summary?.activeMs).toBe(120);
    run.resumeOrRestart();
    expect(run.summary).toBeNull();
    run.frame(10_000, 120);
    run.frame(10_120, 120);
    expect(run.summary).toEqual({ won: true, food: 1, activeMs: 120 });
  });

  it("counts partial foreground time, excluding pauses and backward timestamps", () => {
    const run = createRun({ width: 12, height: 12, random: () => 0 });
    run.frame(0, 120);
    run.frame(250, 120); // Two steps and ten milliseconds before pausing.
    run.pause();
    run.frame(5000, 120);
    expect(run.summary).toBeNull();
    run.resumeOrRestart();
    run.frame(5100, 120);
    run.frame(5000, 120);
    run.frame(5579, 120);
    expect(run.summary).toBeNull();
    run.frame(6010, 120);
    expect(run.summary).toEqual({ won: false, food: 0, activeMs: 730 });
    run.changeBoard({ width: 12, height: 12, random: () => 0 });
    expect(run.summary).toBeNull();
    run.frame(7010, 120);
    run.frame(7730, 120);
    expect(run.summary?.activeMs).toBe(720);
  });

  it("formats subsecond rounds and long sessions without wrapping minutes", () => {
    expect(formatDuration(90)).toBe("0:00.0");
    expect(formatDuration(735)).toBe("0:00.7");
    expect(formatDuration(59_999)).toBe("0:59.9");
    expect(formatDuration(60_000)).toBe("1:00.0");
    expect(formatDuration(3_662_800)).toBe("61:02.8");
  });
});

describe("speed changes during a delayed frame", () => {
  for (const speed of SPEEDS) {
    it(`finishes at the same instant at ${speed.id} speed regardless of frame spacing`, () => {
      // The starting body covers cells 0..6. Each of the next six steps eats.
      const board = { width: 13, height: 1, initialSnakeLength: 7, random: () => 0 };
      const interval = (score: number) => tickInterval(speed, score);
      const finish = speed.interval * 5 + speed.interval - 6;
      const smooth = createRun(board);
      const delayed = createRun(board);
      const late = createRun(board);
      for (const run of [smooth, delayed, late]) run.frame(0, interval);
      for (let i = 1; i <= 5; i++) smooth.frame(i * speed.interval, interval);
      delayed.frame(finish - 1, interval);
      expect(delayed.state).toEqual(smooth.state);
      expect(delayed.summary).toBeNull();
      smooth.frame(finish, interval);
      delayed.frame(finish, interval);
      late.frame(finish + 1000, interval);
      expect(smooth.summary).toEqual({ won: true, food: 6, activeMs: finish });
      expect(delayed.summary).toEqual(smooth.summary);
      expect(late.summary).toEqual(smooth.summary);
    });
  }

  it("stops catching up if a new interval becomes invalid", () => {
    const run = createRun({ width: 5, height: 1, initialSnakeLength: 3, random: () => 0 });
    run.frame(0, 120);
    run.frame(240, (score) => score ? 0 : 120);
    expect(run.state.score).toBe(1);
    expect(run.summary).toBeNull();
    run.frame(240, 120);
    expect(run.summary).toEqual({ won: true, food: 2, activeMs: 240 });
  });
});
