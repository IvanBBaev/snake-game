import { describe, expect, it } from "vitest";
import { createRun, createRunComparison, formatDuration } from "../src/run";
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

  it("compares identical finishes consistently across fractional and whole frame times", () => {
    const compare = createRunComparison();
    const run = createRun({ random: () => 0 });
    for (const start of [0.09, 2000]) {
      run.resumeOrRestart();
      run.frame(start, 120);
      for (let i = 0; i <= 8; i++) run.frame(Math.floor(start) + 250 + 120 * i, 120);
      expect(run.review()?.atMs).toBe(1200);
      expect(run.elapsedMs).toBe(1200);
      expect(formatDuration(run.elapsedMs)).toBe("0:01.2");
      const summary = run.summary;
      if (!summary) throw new Error("Expected the tenth move to hit the wall");
      const change = compare(summary, "medium", "normal");
      if (start === 2000) expect(change).toContain("0 food, 0 s");
    }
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

describe("finished run review", () => {
  it("keeps the most recent 32 moves in order and releases them on restart", () => {
    const run = createRun({ width: 80, height: 1, initialSnakeLength: 3, random: () => 0 });
    run.frame(0, 100);
    run.frame(3900, 100);
    expect(run.review()).toBeUndefined();
    run.frame(4200, 100);
    expect(run.review()).toMatchObject({ first: 9, last: 40, move: 40, atMs: 4000, outcome: "collision" });
    for (const move of [0, 8, 41, NaN, 9.5]) expect(run.review(move)).toBeUndefined();
    for (let move = 9; move <= 40; move++) {
      const step = run.review(move)!;
      expect(step.before.snake[0]).toEqual({ x: 39 + move, y: 0 });
      expect(step.atMs).toBe(move * 100);
    }
    run.resumeOrRestart();
    expect(run.review()).toBeUndefined();
    run.move("up");
    run.frame(5000, 100);
    run.frame(5100, 100);
    expect(run.review()).toMatchObject({ first: 1, last: 1, before: { nextDirection: "up" } });
    expect(run.review(9)).toBeUndefined();
  });

  it("keeps food and time per step across a speed change without calling random on review", () => {
    let calls = 0;
    const run = createRun({ width: 5, height: 1, initialSnakeLength: 3, random: () => { calls++; return 0; } });
    const cadence = (score: number) => score ? 90 : 120;
    run.frame(0, cadence);
    run.frame(50, cadence);
    run.pause();
    expect(run.review()).toBeUndefined();
    run.resumeOrRestart();
    run.frame(8000, cadence);
    run.frame(8400, cadence);
    const won = run.state;
    const samples = calls;
    expect(run.review(1)).toMatchObject({
      atMs: 170, outcome: "ate", before: { score: 0, food: { x: 3, y: 0 } },
    });
    expect(run.review()).toMatchObject({
      atMs: 260, outcome: "won", before: { score: 1, food: { x: 4, y: 0 } },
    });
    expect(run.summary).toEqual({ food: 2, activeMs: 260, won: true });
    expect(calls).toBe(samples);
    expect(run.state).toBe(won);
    run.changeBoard({ width: 2, height: 1, initialSnakeLength: 2 });
    expect(run.review()).toBeUndefined();
  });
});

describe("consecutive finish comparison", () => {
  it("compares visible time and food on the same size and speed only", () => {
    const finish = createRunComparison();
    const first = { food: 1, activeMs: 1299 };
    expect(finish(first, "small", "normal")).toBe("");
    first.food = 99;
    expect(finish({ food: 3, activeMs: 1301 }, "small", "normal")).toContain("+2 food, +0.1 s");
    expect(finish({ food: 1, activeMs: 199 }, "small", "normal")).toContain("-2 food, -1.2 s");
    expect(finish(first, "medium", "normal")).toBe("");
    expect(finish(first, "medium", "fast")).toBe("");
    expect(createRunComparison()(first, "medium", "fast")).toBe("");
  });

  it("isolates daily dates even when the standard settings are identical", () => {
    const finish = createRunComparison();
    const sample = { food: 1, activeMs: 1200 };
    expect(finish(sample, "small", "normal")).toBe("");
    expect(finish(sample, "small", "normal", "2026-01-02")).toBe("");
    expect(finish(sample, "large", "fast", "2026-01-02")).toContain("0 food, 0 s");
    expect(finish(sample, "large", "fast", "2026-01-03")).toBe("");
    expect(finish(sample, "large", "fast")).toBe("");
  });
});
