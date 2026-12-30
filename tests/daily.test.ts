import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyBoard, recentBoards } from "../src/daily";
import { createRecords } from "../src/records";
import { createRun } from "../src/run";

afterEach(() => { vi.unstubAllGlobals(); });

describe("local daily board", () => {
  const before = new Date(2026, 11, 31, 23, 59, 59);
  const day = dailyBoard(before);
  const next = dailyBoard(new Date(2027, 0, 1, 0, 0));

  it("uses the local date and a fresh reproducible sequence", () => {
    const morning = dailyBoard(new Date(2026, 11, 31, 0, 0));
    expect(day.id).toBe("2026-12-31");
    expect(next.id).toBe("2027-01-01");
    expect(day.board).toMatchObject({ width: 20, height: 20 });
    expect(day.speed.id).toBe("normal");
    function sample(board: typeof day) {
      const random = board.create().random!;
      return Array.from({ length: 64 }, () => random());
    }
    const draws = sample(day);
    expect(draws.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(sample(day)).toEqual(draws);
    expect(sample(morning)).toEqual(draws);
    expect(sample(next)).not.toEqual(draws);
  });

  it("restarts the sequence on replay, never on resume", () => {
    const run = createRun(day.create);
    const start = run.state.food;
    const draws = day.create().random!;
    draws(); // The first food already consumed the first draw.
    expect(run.state.random()).toBe(draws());
    run.pause();
    run.resumeOrRestart();
    expect(run.state.random()).toBe(draws());
    run.frame(0, 120);
    run.frame(3000, 120);
    expect(run.state.status).toBe("gameover");
    run.resumeOrRestart();
    expect(run.state.food).toEqual(start);
    const replay = createRun(day.create);
    expect(run.state.random()).toBe(replay.state.random());
    run.changeBoard(next.create);
    expect(run.state.food).toEqual(createRun(next.create).state.food);
    run.changeBoard(day.create);
    expect(run.state.food).toEqual(start);
  });

  it("matches the same daily route in a single frame and across separate review steps", () => {
    const run = createRun(day.create);
    const replay = createRun(day.create);
    run.move("up");
    replay.move("up");
    run.frame(0, 120);
    replay.frame(0, 120);
    run.frame(2000, 120);
    // Starting on row 10, ten moves reach the upper edge. The next one ends the run.
    for (let move = 1; move <= 11; move++) replay.frame(move * 120, 120);
    expect(run.review()).toMatchObject({ first: 1, last: 11, outcome: "collision" });
    for (let move = 11; move >= 1; move--) {
      const actual = run.review(move)!;
      const expected = replay.review(move)!;
      expect(actual.before.nextDirection).toBe("up");
      expect(actual.before.snake[0]?.y).toBe(11 - move);
      expect(actual.before.snake).toEqual(expected.before.snake);
      expect(actual.before.food).toEqual(expected.before.food);
      expect(actual.atMs).toBe(expected.atMs);
      expect(actual.outcome).toBe(expected.outcome);
    }
    expect(run.summary).toEqual(replay.summary);
    run.resumeOrRestart();
    expect(run.review()).toBeUndefined();
    expect(run.state.food).toEqual(replay.review(1)?.before.food);
  });

  it("keeps daily records independent of the standard speed and board", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const first = createRecords();
    first.setSpeed("fast");
    expect(first.record("large", 5)).toBe(5);
    expect(first.record("large", 2, day.id)).toBe(2);
    expect(first.record("large", 1, next.id)).toBe(1);
    expect(first.record("large", 0)).toBe(5);
    const again = createRecords();
    expect(again.speed.id).toBe("fast");
    again.setSpeed("normal");
    expect(again.record("medium", 0, day.id)).toBe(2);
    expect(again.record("medium", 0)).toBe(0);
    expect(again.record("medium", 0, next.id)).toBe(1);
  });
});

describe("recent daily boards", () => {
  it("uses the last seven local dates across leap days and the new year", () => {
    const start = new Date(2024, 2, 1, 0, 5);
    const original = start.getTime();
    expect(recentBoards(start).map((day) => day.id)).toEqual([
      "2024-03-01", "2024-02-29", "2024-02-28", "2024-02-27", "2024-02-26", "2024-02-25", "2024-02-24",
    ]);
    expect(start.getTime()).toBe(original);
    const week = recentBoards(new Date(2027, 0, 1, 23, 55));
    expect(week[0]!.id).toBe("2027-01-01");
    expect(week[1]!.id).toBe("2026-12-31");
    expect(week[6]!.id).toBe("2026-12-26");
  });

  it("restores the original board on a prior date while staying paused", () => {
    const [today, yesterday] = recentBoards(new Date(2026, 2, 30, 0, 5));
    const prior = dailyBoard(new Date(2026, 2, 29, 21));
    expect(yesterday!.id).toBe(prior.id);
    const run = createRun(today!.create);
    run.pause();
    run.changeBoard(yesterday!.create);
    expect(run.state.status).toBe("paused");
    const original = createRun(prior.create);
    expect(run.state.food).toEqual(original.state.food);
    expect(run.state.random()).toBe(original.state.random());
    run.changeBoard(today!.create);
    expect(run.state.food).toEqual(createRun(today!.create).state.food);
  });
});
