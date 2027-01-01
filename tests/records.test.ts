import { afterEach, describe, expect, it, vi } from "vitest";
import { BOARD_SIZES } from "../src/boards";
import { dailyBoard } from "../src/daily";
import { createGame } from "../src/game";
import { createRecords, SPEEDS, speedFor, tickInterval } from "../src/records";

afterEach(() => { vi.unstubAllGlobals(); });

function storage() {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  return values;
}

describe("board and speed records", () => {
  it("keeps all nine best scores independent across visits", () => {
    const values = storage();
    values.set("snake.bestScore", "50");
    const first = createRecords();
    expect(first.previousBest).toBe(50);
    let next = 1;
    for (const speed of SPEEDS) {
      first.setSpeed(speed.id);
      for (const size of BOARD_SIZES) {
        expect(first.record(size.id, 0)).toBe(0);
        first.record(size.id, next++);
      }
    }

    const second = createRecords();
    expect(second.speed.id).toBe("fast");
    let expected = 1;
    for (const speed of SPEEDS) {
      second.setSpeed(speed.id);
      for (const size of BOARD_SIZES) {
        expect(second.record(size.id, 0)).toBe(expected++);
      }
    }
    expect(second.record("small", 19)).toBe(19);
    expect(createRecords().record("small", 2)).toBe(19);
    expect(values.get("snake.bestScore")).toBe("50");
  });

  it("retains records in memory across switches when storage fails", () => {
    const fail = () => { throw new Error("disabled"); };
    vi.stubGlobal("localStorage", { getItem: fail, setItem: fail });
    const records = createRecords();
    records.record("medium", 5);
    records.setSpeed("relaxed");
    expect(records.record("medium", 1)).toBe(1);
    records.setSpeed("normal");
    expect(records.record("medium", 0)).toBe(5);
  });

  it("ignores invalid stored values", () => {
    const values = storage();
    values.set("snake.speed", "unknown");
    for (const invalid of ["-1", "3.5", "Infinity", "not a score", "8.9999999999999999", "0x20", "1e2"]) {
      values.set("snake.bestScore.medium.normal", invalid);
      const records = createRecords();
      expect(records.speed.id).toBe("normal");
      expect(records.record("medium", 0)).toBe(0);
    }
  });

  it("never retries a rounded fractional score from a delayed storage event", () => {
    const values = storage();
    const records = createRecords();
    const day = "2026-03-19";
    const key = "snake.bestScore.daily." + day;
    records.record("medium", 8, day);

    // A malformed notification arrives after the valid score was saved.
    records.refresh("small", undefined, key, "11.0000000000000001");
    expect(records.dailyBest(day)).toBe("8");
    expect(records.pendingCount).toBe(0);
    records.retryAll("small");
    expect(values.get(key)).toBe("8");

    // A real higher score reported by the other tab can still be recovered.
    records.refresh("small", undefined, key, "11");
    expect(records.dailyBest(day)).toBe("11 (tab only)");
    records.retryAll("small");
    expect(values.get(key)).toBe("11");
  });

  it("accepts a cleared board but ignores scores requiring more cells than it has", () => {
    const values = storage();
    const records = createRecords();
    values.set("snake.bestScore", "900");
    for (const { id, width, height } of BOARD_SIZES) {
      const start = createGame({ width, height, random: () => 0 });
      const cleared = width * height - start.snake.length;
      const key = `snake.bestScore.${id}.normal`;
      values.set(key, String(cleared + 1));
      expect(records.compare(id)[1]).toBe("—");
      expect(records.record(id, cleared + 1)).toBe(0);
      expect(values.get(key)).toBe(String(cleared + 1));
      expect(records.record(id, 4)).toBe(4);
      expect(values.get(key)).toBe("4");
      expect(records.record(id, cleared)).toBe(cleared);
      expect(createRecords().compare(id)[1]).toBe(String(cleared));
    }
    expect(records.previousBest).toBe(900);
    expect(records.pendingCount).toBe(0);
  });

  it("never recovers an impossible daily score using the active standard board's size", () => {
    const values = storage();
    const records = createRecords();
    const day = dailyBoard(new Date(2026, 2, 19, 12));
    const start = createGame(day.create());
    const cleared = start.width * start.height - start.snake.length;
    const key = "snake.bestScore.daily." + day.id;
    values.set(key, "9");
    records.refresh("large", undefined, key, String(cleared + 1), [day.id]);
    expect(records.dailyBest(day.id)).toBe("9");
    records.refresh("large", undefined, key, String(cleared + 1));
    expect(records.pendingCount).toBe(0);
    records.retryAll("large");
    expect(values.get(key)).toBe("9");

    // A real clear can be recovered even while the selected board is smaller.
    records.refresh("small", undefined, key, String(cleared));
    expect(records.dailyBest(day.id)).toBe(`${cleared} (tab only)`);
    records.retryAll("small");
    expect(values.get(key)).toBe(String(cleared));
    expect(records.pendingCount).toBe(0);
  });

  it("preserves the original ramp at normal speed and a shared minimum interval", () => {
    expect(tickInterval(speedFor(null), 0)).toBe(120);
    expect(tickInterval(speedFor("normal"), 4)).toBe(120);
    expect(tickInterval(speedFor("normal"), 5)).toBe(114);
    expect(tickInterval(speedFor("relaxed"), 0)).toBe(160);
    expect(tickInterval(speedFor("fast"), 0)).toBe(90);
    for (const speed of SPEEDS) expect(tickInterval(speed, 200)).toBe(60);
  });
});

it("does not overwrite a newer score when another tab has yet to receive its event", () => {
  const values = storage();
  const first = createRecords();
  const second = createRecords();
  first.record("medium", 4);
  second.record("medium", 12);
  expect(first.record("medium", 5)).toBe(12);
  expect(values.get("snake.bestScore.medium.normal")).toBe("12");
  const day = "2026-03-19";
  first.record("medium", 3, day);
  second.record("medium", 8, day);
  expect(first.record("medium", 5, day)).toBe(8);
  expect(values.get("snake.bestScore.daily." + day)).toBe("8");
});

it("refreshes only the visible record and respects removal or a full clear", () => {
  const values = storage();
  const records = createRecords();
  const key = "snake.bestScore.small.normal";
  records.record("small", 3);
  values.set(key, "9");
  expect(records.refresh("small", undefined, key, "9")).toBe(9);
  expect(records.refresh("small", undefined, key, "2")).toBe(9);
  expect(records.refresh("small", "2026-03-19", key, "9")).toBeUndefined();
  expect(records.refresh("small", undefined, "snake.speed", "fast")).toBeUndefined();
  expect(records.speed.id).toBe("normal");
  values.delete(key);
  expect(records.refresh("small", undefined, key, null)).toBe(0);
  expect(records.record("small", 0)).toBe(0);
  records.record("small", 6);
  values.clear();
  expect(records.refresh("small", undefined, null, null)).toBe(0);
  expect(values.size).toBe(0);
});

it("retries a failed save without needing another high score", () => {
  const values = new Map<string, string>();
  let full = true;
  const setItem = vi.fn((key: string, value: string) => {
    if (full) throw new Error("quota");
    values.set(key, value);
  });
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem });
  const first = createRecords();
  const day = "2026-03-19";
  first.record("medium", 6);
  first.record("medium", 5, day);
  expect(first.unsaved("medium")).toBe(true);
  expect(first.unsaved("medium", day)).toBe(true);
  expect(first.unsaved("small")).toBe(false);

  full = false;
  expect(first.record("medium", 0)).toBe(6);
  expect(first.unsaved("medium")).toBe(false);
  expect(createRecords().record("medium", 0)).toBe(6);
  expect(first.unsaved("medium", day)).toBe(true);
  const dailyKey = "snake.bestScore.daily." + day;
  values.set(dailyKey, "9");
  expect(first.record("medium", 0, day)).toBe(9);
  expect(first.unsaved("medium", day)).toBe(false);
  expect(setItem).toHaveBeenCalledTimes(3);
  expect(values.get(dailyKey)).toBe("9");
});

it("does not overwrite unreadable records or restore a score after a clear", () => {
  const setItem = vi.fn();
  const values = new Map([["snake.bestScore.small.normal", "17"]]);
  let blocked = true;
  vi.stubGlobal("localStorage", {
    getItem(key: string) {
      if (blocked) throw new Error("unavailable");
      return values.get(key) ?? null;
    },
    setItem,
  });
  const records = createRecords();
  records.record("small", 2);
  records.record("large", 3);
  expect(records.unsaved("small")).toBe(true);
  expect(setItem).not.toHaveBeenCalled();
  blocked = false;
  expect(records.record("small", 0)).toBe(17);
  expect(records.unsaved("small")).toBe(false);
  expect(records.unsaved("large")).toBe(true);
  values.clear();
  records.refresh("small", undefined, null, null);
  expect(records.unsaved("large")).toBe(false);
  expect(records.record("large", 0)).toBe(0);
  expect(setItem).not.toHaveBeenCalled();
});

it("compares all speeds and dates without switching settings or writing scores", () => {
  const values = storage();
  values.set("snake.speed", "fast");
  values.set("snake.bestScore", "70");
  values.set("snake.bestScore.small.relaxed", "2");
  values.set("snake.bestScore.small.fast", "4");
  values.set("snake.bestScore.large.normal", "7");
  values.set("snake.bestScore.daily.2026-03-05", "6");
  const saved = new Map(values);
  const records = createRecords();
  expect(records.compare("small")).toEqual(["2", "—", "4"]);
  expect(records.compare("medium")).toEqual(["—", "—", "—"]);
  expect(records.compare("large")).toEqual(["—", "7", "—"]);
  expect(records.dailyBest("2026-03-05")).toBe("6");
  expect(records.dailyBest("2026-03-04")).toBe("—");
  expect(records.speed.id).toBe("fast");
  expect(values).toEqual(saved);
});

it("labels unsaved and unreadable scores without retrying a write from the table", () => {
  const write = vi.fn();
  vi.stubGlobal("localStorage", {
    getItem() { throw new Error("offline"); }, setItem: write,
  });
  const records = createRecords();
  records.record("medium", 5);
  records.record("medium", 9, "2026-03-05");
  expect(records.compare("medium")).toEqual(["Unavailable", "5 (tab only)", "Unavailable"]);
  expect(records.dailyBest("2026-03-05")).toBe("9 (tab only)");
  expect(write).not.toHaveBeenCalled();
  const values = storage();
  values.set("snake.bestScore.medium.normal", "8");
  expect(records.compare("medium")).toEqual(["—", "8", "—"]);
  expect(records.dailyBest("2026-03-05")).toBe("9 (tab only)");
  expect(values.size).toBe(1);
});

it("retries pending boards across speeds and past dates independently", () => {
  const values = new Map<string, string>();
  const fast = "snake.bestScore.medium.fast";
  const old = "snake.bestScore.daily.2020-03-19";
  const locked = "snake.bestScore.small.normal";
  const removed = "snake.bestScore.large.normal";
  let full = true;
  let unreadable = true;
  const setItem = vi.fn((key: string, value: string) => {
    if (full) throw new Error("quota");
    values.set(key, value);
  });
  vi.stubGlobal("localStorage", {
    getItem(key: string) {
      if (key === locked && unreadable) throw new Error("unavailable");
      return values.get(key) ?? null;
    },
    setItem,
  });
  const records = createRecords();
  records.record("medium", 5, "2020-03-19");
  records.record("small", 6);
  records.record("large", 3);
  records.setSpeed("fast");
  records.record("medium", 4);
  expect(records.pendingCount).toBe(4);
  records.refresh("medium", undefined, removed, null);
  values.set(fast, "11");
  full = false;
  setItem.mockClear();

  expect(records.retryAll("medium")).toBe(11);
  expect(records.pendingCount).toBe(1);
  expect(setItem.mock.calls).toEqual([[old, "5"]]);
  expect(records.speed.id).toBe("fast");
  expect(records.compare("small")[1]).toBe("6 (tab only)");
  unreadable = false;
  records.retryAll("medium");
  records.retryAll("medium");
  expect(records.pendingCount).toBe(0);
  expect(setItem.mock.calls).toEqual([[old, "5"], [locked, "6"]]);
  expect(values.has(removed)).toBe(false);
});

it("recovers a higher best overwritten by a racing tab on active and inactive boards", () => {
  const values = storage();
  const records = createRecords();
  const key = "snake.bestScore.medium.normal";
  const day = "2026-03-19";
  const past = "snake.bestScore.daily." + day;
  records.record("medium", 11);
  records.record("medium", 6, day);
  values.set(key, "4");
  values.set(past, "3");
  expect(records.refresh("medium", undefined, key, "4")).toBe(11);
  expect(records.refresh("medium", undefined, past, "3")).toBeUndefined();
  expect(records.pendingCount).toBe(2);
  expect(records.compare("medium")[1]).toBe("11 (tab only)");
  expect(records.dailyBest(day)).toBe("6 (tab only)");
  expect(values.get(key)).toBe("4");
  expect(values.get(past)).toBe("3");

  // A stale event alone cannot confirm a write. Re-read before retrying.
  records.refresh("medium", undefined, past, "6");
  expect(records.pendingCount).toBe(2);
  values.set(past, "12");
  expect(records.retryAll("medium")).toBe(11);
  expect(values.get(past)).toBe("12");
  expect(values.get(key)).toBe("11");
  expect(records.pendingCount).toBe(0);
});

it("keeps a racing first best for empty comparison cells without accepting unrelated keys", () => {
  const values = storage();
  const records = createRecords();
  const days = ["2026-03-19", "2026-03-18"];
  const standard = "snake.bestScore.small.fast";
  const daily = "snake.bestScore.daily." + days[1];
  const offscreen = "snake.bestScore.daily.2025-12-01";
  expect(records.compare("small")[2]).toBe("—");
  expect(records.dailyBest(days[1])).toBe("—");

  // Two other tabs both observed an empty cell. The lower write landed last.
  for (const key of [standard, daily, offscreen, "snake.bestScore.small.unknown", "snake.bestScore"]) {
    values.set(key, "3");
    records.refresh("medium", undefined, key, "12", days.values());
    records.refresh("medium", undefined, key, "3", days.values());
    expect(values.get(key)).toBe("3");
  }
  expect(records.compare("small")[2]).toBe("12 (tab only)");
  expect(records.dailyBest(days[1])).toBe("12 (tab only)");
  expect(records.pendingCount).toBe(2);

  values.delete(daily);
  records.refresh("medium", undefined, daily, null, days.values());
  records.retryAll("medium");
  expect(values.has(daily)).toBe(false);
  expect(values.get(standard)).toBe("12");
  expect(values.get(offscreen)).toBe("3");
  expect(records.pendingCount).toBe(0);
});

it("recovers a missed best from the replacing write on a visible comparison cell", () => {
  const values = storage();
  const records = createRecords();
  const days = ["2026-03-19"];
  const daily = "snake.bestScore.daily." + days[0];
  const other = "snake.bestScore.small.fast";
  // The earlier writes arrived with the comparison closed and went uncached.
  for (const key of [daily, other]) {
    values.set(key, "12");
    records.refresh("medium", undefined, key, "12");
  }
  // The comparison opens just as two other tabs replace those scores.
  values.set(daily, "3");
  values.set(other, "invalid");
  records.refresh("medium", undefined, daily, "3", days, "12");
  records.refresh("medium", undefined, other, "invalid", days, "12");
  expect(records.dailyBest(days[0])).toBe("12 (tab only)");
  expect(records.compare("small")[2]).toBe("12 (tab only)");
  expect(records.pendingCount).toBe(2);
  expect(values.get(other)).toBe("invalid");
  expect(values.get(daily)).toBe("3");
  values.set(daily, "15");
  records.retryAll("medium");
  expect(values.get(other)).toBe("12");
  expect(values.get(daily)).toBe("15");
  expect(records.pendingCount).toBe(0);
});

it("drops a recovered best when an insertion reveals a missed reset", () => {
  const values = storage();
  const records = createRecords();
  const key = "snake.bestScore.medium.normal";
  values.set(key, "3");
  expect(records.refresh("medium", undefined, key, "3", undefined, "12")).toBe(12);
  expect(records.compare("medium")[1]).toBe("12 (tab only)");
  // An older insertion notification does not match the stored value.
  expect(records.refresh("medium", undefined, key, "2", undefined, null)).toBe(12);
  expect(records.pendingCount).toBe(1);
  // The key was removed and recreated while this page was suspended.
  values.delete(key);
  values.set(key, "4");
  expect(records.refresh("medium", undefined, key, "4", undefined, null)).toBe(4);
  expect(records.pendingCount).toBe(0);
  expect(records.retryAll("medium")).toBe(4);
  expect(values.get(key)).toBe("4");
});

it.each(["event", "table", "revisit"])("respects recreated saved keys when the %s reads first", (first) => {
  const values = storage();
  const records = createRecords();
  const day = "2026-03-19";
  const active = "snake.bestScore.medium.normal";
  const daily = "snake.bestScore.daily." + day;
  records.record("medium", 12);
  records.record("medium", 15, day);
  // The page misses the removals, but receives both new insertions.
  values.clear();
  values.set(active, "4");
  values.set(daily, "3");
  if (first === "table") {
    expect(records.compare("medium")[1]).toBe("12 (tab only)");
    expect(records.dailyBest(day)).toBe("15 (tab only)");
  }
  if (first === "revisit") records.revisit("medium");
  if (first === "revisit") {
    // This insertion has already been superseded. It cannot confirm a reset.
    expect(records.refresh("medium", undefined, active, "2", undefined, null)).toBe(12);
  }
  expect(records.refresh("medium", undefined, daily, "3", undefined, null)).toBeUndefined();
  expect(records.refresh("medium", undefined, active, "4", undefined, null)).toBe(4);
  expect(records.dailyBest(day)).toBe("3");
  expect(records.pendingCount).toBe(0);
  expect(records.retryAll("medium")).toBe(4);
  expect([...values]).toEqual([[active, "4"], [daily, "3"]]);
});

it("keeps a failed repair distinct from an equally high local score on a recreated key", () => {
  const key = "snake.bestScore.medium.normal";
  for (const earned of [0, 12]) {
    const values = storage();
    const records = createRecords();
    records.record("medium", 12);
    values.delete(key);
    values.set(key, "4");
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => values.get(name) ?? null,
      setItem() { throw new Error("quota"); },
    });
    expect(records.record("medium", earned)).toBe(12);
    records.retryAll("medium");
    expect(records.refresh("medium", undefined, key, "4", undefined, null)).toBe(earned || 4);
    expect(records.pendingCount).toBe(earned ? 1 : 0);
    expect(values.get(key)).toBe("4");
  }
});

it("keeps a failed retry distinct from a best earned locally during the outage", () => {
  const key = "snake.bestScore.medium.normal";
  vi.stubGlobal("localStorage", {
    getItem() { throw new Error("offline"); },
    setItem: vi.fn(),
  });
  for (const score of [0, 12, 14]) {
    const records = createRecords();
    records.refresh("medium", undefined, key, "3", undefined, "12");
    if (score) records.record("medium", score);
    records.retryAll("medium");
    expect(records.refresh("medium", undefined, key, "4", undefined, null)).toBe(score || 4);
    expect(records.pendingCount).toBe(score ? 1 : 0);
  }
});

it("preserves a failed local score across a first insertion by another tab", () => {
  const values = new Map<string, string>();
  const key = "snake.bestScore.medium.normal";
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => values.get(name) ?? null,
    setItem() { throw new Error("quota"); },
  });
  const records = createRecords();
  records.record("medium", 9);
  values.set(key, "3");
  // The comparison may already have seen the key before its event.
  expect(records.compare("medium")[1]).toBe("9 (tab only)");
  expect(records.refresh("medium", undefined, key, "3", undefined, null)).toBe(9);
  expect(records.pendingCount).toBe(1);
  expect(values.get(key)).toBe("3");
});

it("ignores invalid, removed, superseded and unrelated replacement history", () => {
  const values = storage();
  const records = createRecords();
  const active = "snake.bestScore.small.normal";
  values.set(active, "6");
  for (const invalid of ["999", "11.2", "0", ""]) {
    expect(records.refresh("small", undefined, active, "6", undefined, invalid)).toBe(6);
  }
  expect(records.refresh("small", undefined, active, "3", undefined, "19")).toBe(6);
  values.delete(active);
  expect(records.refresh("small", undefined, active, null, undefined, "6")).toBe(0);
  expect(records.refresh("small", undefined, active, "4", undefined, "13")).toBe(0);
  const other = "snake.bestScore.daily.2025-01-01";
  values.set(other, "0");
  records.refresh("small", undefined, other, "0", ["2026-03-19"], "14");
  expect(records.pendingCount).toBe(0);
  expect(records.retryAll("small")).toBe(0);
  expect([...values]).toEqual([[other, "0"]]);
});

it("respects a removal after a conflict, including an older delayed notification", () => {
  const values = storage();
  const records = createRecords();
  const key = "snake.bestScore.medium.normal";
  records.record("medium", 11);
  values.set(key, "4");
  records.refresh("medium", undefined, key, "4");
  expect(records.pendingCount).toBe(1);
  values.delete(key);
  expect(records.refresh("medium", undefined, key, null)).toBe(0);
  expect(records.refresh("medium", undefined, key, "11")).toBe(0);
  expect(records.retryAll("medium")).toBe(0);
  expect(records.pendingCount).toBe(0);
  expect(values.has(key)).toBe(false);
});

it("reconciles missed changes on every visited board without writing or adopting another speed", () => {
  const values = storage();
  const records = createRecords();
  const day = "2026-03-19";
  const old = "snake.bestScore.daily." + day;
  const small = "snake.bestScore.small.normal";
  const medium = "snake.bestScore.medium.normal";
  records.record("medium", 5);
  records.record("medium", 7, day);
  records.record("small", 3);
  values.set(medium, "11");
  values.set("snake.speed", "fast");
  values.delete(old);
  values.set(small, "2");
  const before = [...values];
  expect(records.revisit("medium")).toBe(11);
  expect(records.speed.id).toBe("normal");
  expect(records.dailyBest(day)).toBe("—");
  expect(records.compare("small")[1]).toBe("3 (tab only)");
  expect(records.pendingCount).toBe(1);
  expect([...values]).toEqual(before);
  values.delete(small);
  records.revisit("medium");
  expect(records.pendingCount).toBe(0);
  records.retryAll("medium");
  expect(values.has(small)).toBe(false);
  expect(values.has(old)).toBe(false);
});

it("keeps a first failed save but respects removal of a previously stored score", () => {
  const values = new Map([["snake.bestScore.small.normal", "3"]]);
  let full = true;
  const setItem = vi.fn((key: string, value: string) => {
    if (full) throw new Error("quota");
    values.set(key, value);
  });
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem });
  const records = createRecords();
  records.record("small", 8);
  records.record("medium", 7);
  expect(records.pendingCount).toBe(2);
  values.clear();
  full = false;
  setItem.mockClear();
  expect(records.revisit("small")).toBe(0);
  expect(records.revisit("medium")).toBe(7);
  expect(records.pendingCount).toBe(1);
  expect(setItem).not.toHaveBeenCalled();
  records.retryAll("medium");
  expect(setItem.mock.calls).toEqual([["snake.bestScore.medium.normal", "7"]]);
});

it("does not restore a removed daily score first seen in the comparison table", () => {
  const day = "2026-03-19";
  const key = "snake.bestScore.daily." + day;
  vi.stubGlobal("localStorage", { getItem() { throw new Error("offline"); } });
  const records = createRecords();
  records.record("medium", 8, day);
  records.record("small", 3);

  const values = storage();
  values.set(key, "5");
  expect(records.dailyBest(day)).toBe("8 (tab only)");
  expect(values.get(key)).toBe("5");
  values.delete(key);
  expect(records.dailyBest(day)).toBe("—");
  expect(records.retryAll("small")).toBe(3);
  expect([...values]).toEqual([["snake.bestScore.small.normal", "3"]]);
  expect(records.pendingCount).toBe(0);
});

it("does not restore a removed score when another tab's first write notification arrives late", () => {
  const day = "2026-03-19";
  const key = "snake.bestScore.daily." + day;
  const values = new Map<string, string>();
  const save = vi.fn(() => { throw new Error("quota"); });
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: save,
  });
  const records = createRecords();
  records.record("medium", 5, day);
  records.record("small", 3);
  expect(records.pendingCount).toBe(2);

  // The key was written and removed elsewhere before either event was delivered.
  values.set(key, "9");
  values.delete(key);
  records.refresh("small", undefined, key, "9");
  expect(records.dailyBest(day)).toBe("—");
  expect(records.pendingCount).toBe(1);
  expect(save).toHaveBeenCalledTimes(2);

  const restored = storage();
  expect(records.retryAll("small")).toBe(3);
  expect([...restored]).toEqual([["snake.bestScore.small.normal", "3"]]);
  expect(records.pendingCount).toBe(0);
});

it("honors a missed removal after a write event arrived during a read failure", () => {
  const key = "snake.bestScore.medium.normal";
  vi.stubGlobal("localStorage", { getItem() { throw new Error("offline"); } });
  const records = createRecords();
  records.record("medium", 5);
  expect(records.refresh("medium", undefined, key, "9")).toBe(9);
  expect(records.pendingCount).toBe(1);

  // Storage is readable again, but the key was removed while suspended.
  const values = storage();
  expect(records.revisit("medium")).toBe(0);
  expect(records.pendingCount).toBe(0);
  expect(records.retryAll("medium")).toBe(0);
  expect(values.has(key)).toBe(false);
});

it("offers recovery for lower writes received while reads are blocked and verifies each before saving", () => {
  const values = storage();
  const records = createRecords();
  const day = "2026-03-19";
  const active = "snake.bestScore.medium.normal";
  const past = "snake.bestScore.daily." + day;
  const removed = "snake.bestScore.small.normal";
  records.record("medium", 11);
  records.record("medium", 7, day);
  records.record("small", 6);
  const setItem = vi.fn((key: string, value: string) => values.set(key, value));
  let blocked = true;
  vi.stubGlobal("localStorage", {
    getItem(key: string) {
      if (blocked) throw new Error("unavailable");
      return values.get(key) ?? null;
    },
    setItem,
  });
  // An unavailable read alone gives no evidence that a score was lost.
  records.revisit("medium");
  expect(records.pendingCount).toBe(0);
  for (const key of [active, past, removed]) {
    values.set(key, "3");
    records.refresh("medium", undefined, key, "3");
  }
  expect(records.pendingCount).toBe(3);
  expect(records.dailyBest(day)).toBe("7 (tab only)");
  expect(records.retryAll("medium")).toBe(11);
  expect(setItem).not.toHaveBeenCalled();

  values.set(past, "15");
  values.delete(removed);
  blocked = false;
  expect(records.retryAll("medium")).toBe(11);
  expect(setItem.mock.calls).toEqual([[active, "11"]]);
  expect(records.dailyBest(day)).toBe("15");
  expect(records.cachedBest("small")).toBe(0);
  expect(records.pendingCount).toBe(0);
});

it.each(["", "0", "9.0000000000000001", "999"])(
  "offers to recover known scores replaced with %j while reads are blocked",
  (replacement) => {
    const values = storage();
    const records = createRecords();
    const day = "2026-03-19";
    const daily = "snake.bestScore.daily." + day;
    const active = "snake.bestScore.small.normal";
    records.record("small", 8);
    records.record("medium", 6, day);
    let blocked = true;
    const setItem = vi.fn((key: string, value: string) => values.set(key, value));
    vi.stubGlobal("localStorage", {
      getItem(key: string) {
        if (blocked) throw new Error("unavailable");
        return values.get(key) ?? null;
      },
      setItem,
    });

    for (const key of [active, daily]) {
      values.set(key, replacement);
      records.refresh("small", undefined, key, replacement);
    }
    expect(records.pendingCount).toBe(2);
    expect(records.dailyBest(day)).toBe("6 (tab only)");
    expect(records.retryAll("small")).toBe(8);
    expect(setItem).not.toHaveBeenCalled();

    // A higher daily score arrives before the retry can read storage.
    values.set(daily, "12");
    blocked = false;
    expect(records.retryAll("small")).toBe(8);
    expect(setItem.mock.calls).toEqual([[active, "8"]]);
    expect(records.dailyBest(day)).toBe("12");
    expect(records.pendingCount).toBe(0);
  },
);

it("spots a lower write or a cleared record even before the storage event arrives", () => {
  const values = storage();
  const records = createRecords();
  const day = "2026-03-20";
  const standard = "snake.bestScore.medium.normal";
  const daily = "snake.bestScore.daily." + day;
  records.record("medium", 11);
  records.record("medium", 9, day);
  values.set(standard, "4");
  values.set(daily, "3");
  expect(records.compare("medium")[1]).toBe("11 (tab only)");
  expect(records.dailyBest(day)).toBe("9 (tab only)");
  expect(values.get(standard)).toBe("4");
  expect(values.get(daily)).toBe("3");

  expect(records.record("medium", 1)).toBe(11);
  expect(records.record("medium", 0, day)).toBe(9);
  expect(values.get(standard)).toBe("11");
  expect(values.get(daily)).toBe("9");
  expect(records.pendingCount).toBe(0);
  values.clear();
  expect(records.compare("medium")[1]).toBe("—");
  expect(records.dailyBest(day)).toBe("—");
  expect(records.record("medium", 0)).toBe(0);
  expect(records.record("medium", 0, day)).toBe(0);
  expect(values.size).toBe(0);
});

it("keeps a failed repair pending until a confirmed higher score arrives", () => {
  const values = storage();
  const key = "snake.bestScore.small.normal";
  const records = createRecords();
  records.record("small", 8);
  values.set(key, "2");
  const save = vi.fn(() => { throw new Error("quota"); });
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: save,
  });
  expect(records.record("small", 3)).toBe(8);
  expect(save).toHaveBeenCalledWith(key, "8");
  expect(records.pendingCount).toBe(1);
  values.set(key, "12");
  expect(records.retryAll("small")).toBe(12);
  expect(records.pendingCount).toBe(0);
  expect(save).toHaveBeenCalledTimes(1);
});

it("offers a retry for an inactive record the table sees drop before its event", () => {
  const values = storage();
  const key = "snake.bestScore.small.fast";
  const records = createRecords();
  values.set(key, "12");
  expect(records.compare("small")[2]).toBe("12");
  expect(records.pendingCount).toBe(0);
  values.set(key, "4");
  expect(records.compare("small")[2]).toBe("12 (tab only)");
  expect(records.pendingCount).toBe(1);
  expect(values.get(key)).toBe("4");
  expect(records.speed.id).toBe("normal");
  records.retryAll("medium");
  expect(records.pendingCount).toBe(0);
  expect([...values]).toEqual([[key, "12"]]);
});

it("discards a removed daily record before another tab recreates the key", () => {
  const values = storage();
  const records = createRecords();
  const day = "2026-03-19";
  const key = "snake.bestScore.daily." + day;
  records.record("medium", 11, day);
  values.set(key, "3");
  records.refresh("medium", undefined, key, "3");
  expect(records.pendingCount).toBe(1);
  values.delete(key);
  expect(records.dailyBest(day)).toBe("—");
  expect(records.pendingCount).toBe(0);
  values.set(key, "2");
  expect(records.retryAll("medium", day)).toBe(2);
  expect(values.get(key)).toBe("2");
});

it("a confirmed higher score seen by the table supersedes a failed save", () => {
  const key = "snake.bestScore.medium.normal";
  const getItem = vi.fn((): string | null => null);
  const setItem = vi.fn(() => { throw new Error("quota"); });
  vi.stubGlobal("localStorage", { getItem, setItem });
  const records = createRecords();
  records.record("medium", 8);
  expect(records.pendingCount).toBe(1);
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => name === key ? "10" : null,
    setItem,
  });
  expect(records.compare("medium")[1]).toBe("10");
  expect(records.cachedBest("medium")).toBe(10);
  expect(records.pendingCount).toBe(0);
  expect(setItem).toHaveBeenCalledOnce();
});
