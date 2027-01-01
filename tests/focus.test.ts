import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachTurnButtons } from "../src/input";
import { createMoveReview } from "../src/review";
import { createRun } from "../src/run";

const render = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer", () => ({
  createRenderer: () => ({ render }),
}));

beforeEach(() => {
  // Synthetic frame timestamps start at zero, independent of process uptime.
  vi.stubGlobal("performance", { now: () => 0 });
});

afterEach(() => {
  vi.useRealTimers();
  render.mockClear();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("requires a fresh resume action after blur, page hide or lost visibility", async () => {
  const page = new EventTarget();
  const button = Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() });
  const pause = Object.assign(new EventTarget(), { hidden: true });
  const turns = { disabled: true, querySelector: () => null };
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => {
      if (id === "game") return canvas;
      if (id === "turns") return turns;
      if (id === "resume") return button;
      if (id === "pause") return pause;
      return null;
    },
  });
  const schedule = vi.fn().mockReturnValue(7);
  const cancel = vi.fn();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", cancel);

  await import("../src/main");
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(turns.disabled).toBe(false);
  page.dispatchEvent(new Event("blur"));
  expect(turns.disabled).toBe(true);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledWith(7);
  expect(button.hidden).toBe(false);
  button.dispatchEvent(new Event("click"));
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  page.dispatchEvent(new Event("focus"));
  const press = (code: string, repeat = false) =>
    page.dispatchEvent(Object.assign(new Event("keydown"), { code, repeat }));
  press("ArrowDown");
  press("Space", true);
  expect(schedule).toHaveBeenCalledTimes(1);

  press("Enter");
  expect(turns.disabled).toBe(false);
  expect(button.hidden).toBe(true);
  expect(schedule).toHaveBeenCalledTimes(2);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(button.hidden).toBe(false);
  doc.hidden = false;
  button.dispatchEvent(new Event("click"));
  expect(button.hidden).toBe(true);
  expect(schedule).toHaveBeenCalledTimes(3);
  expect(canvas.focus).toHaveBeenCalledOnce();
  expect(pause.hidden).toBe(false);
  page.dispatchEvent(new Event("pagehide"));
  expect(button.hidden).toBe(false);
  expect(pause.hidden).toBe(true);

  press("Enter");
  pause.dispatchEvent(new Event("click"));
  expect(button.focus).toHaveBeenCalledOnce();
  expect(pause.hidden).toBe(true);
  for (const control of [button, pause]) {
    const key = (code: string, repeat: boolean) =>
      control.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code, repeat }));
    expect(key("Enter", true)).toBe(false);
    expect(key("NumpadEnter", true)).toBe(false);
    expect(key("Enter", false)).toBe(true);
    expect(key("Tab", true)).toBe(true);
  }
  press("KeyP");
  expect(schedule).toHaveBeenCalledTimes(4);
  press("Space");
  expect(pause.hidden).toBe(false);
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { isComposing: true }]) {
    page.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyP", ...modifier }));
  }
  press("KeyP", true);
  expect(pause.hidden).toBe(false);
  press("KeyP");
  expect(pause.hidden).toBe(true);
  expect(schedule).toHaveBeenCalledTimes(5);
});

it("switches to a daily board without overwriting settings or resuming a paused game", async () => {
  const page = new EventTarget();
  const control = () => Object.assign(new EventTarget(), {
    value: "", hidden: false, disabled: false, textContent: "", style: {}, blur: vi.fn(), focus: vi.fn(),
    appendChild(this: { value: string }, option: { selected?: boolean; value: string }) {
      if (option.selected) this.value = option.value;
    },
  });
  const ui = {
    game: control(), mode: control(), size: control(), speed: control(),
    dailyDate: control(), replay: control(), resume: control(), best: control(), previous: control(),
    startOver: control(),
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
    createElement: () => ({}),
  });
  const prefs = new Map([["snake.size", "small"], ["snake.speed", "fast"]]);
  const write = vi.fn();
  const schedule = vi.fn().mockReturnValue(9);
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", { getItem: (k: string) => prefs.get(k) ?? null, setItem: write });
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  await import("../src/main");
  page.dispatchEvent(new Event("blur"));
  const scoreChanged = (key: string, newValue: string) => {
    prefs.set(key, newValue);
    page.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
  };
  expect(ui.previous.hidden).toBe(true);
  scoreChanged("snake.bestScore", "41");
  expect(ui.previous.hidden).toBe(false);
  expect(ui.previous.textContent).toContain("41");
  expect(ui.best.textContent).toBe("0");
  scoreChanged("snake.bestScore.small.fast", "13");
  expect(ui.best.textContent).toBe("13");
  const pausedGame = render.mock.calls.slice(-1)[0][0];
  ui.game.dispatchEvent(new Event("contextlost"));
  for (const [select, value] of [[ui.mode, "daily"], [ui.size, "large"], [ui.speed, "normal"]] as const) {
    expect(select.disabled).toBe(true);
    select.value = value;
    select.dispatchEvent(new Event("change"));
  }
  expect([ui.mode.value, ui.size.value, ui.speed.value]).toEqual(["standard", "small", "fast"]);
  ui.game.dispatchEvent(new Event("contextrestored"));
  expect(ui.mode.disabled || ui.size.disabled || ui.speed.disabled).toBe(false);
  for (const select of [ui.mode, ui.size, ui.speed]) {
    select.dispatchEvent(new Event("change"));
    expect(render.mock.calls.slice(-1)[0][0]).toBe(pausedGame);
    select.value = "";
    select.dispatchEvent(new Event("change"));
    expect([ui.mode.value, ui.size.value, ui.speed.value]).toEqual(["standard", "small", "fast"]);
  }
  expect(write).not.toHaveBeenCalled();
  expect(render.mock.calls.slice(-1)[0][0]).toBe(pausedGame);
  Object.defineProperty(page, "localStorage", {
    configurable: true,
    get() { throw new Error("storage denied"); },
  });
  page.dispatchEvent(Object.assign(new Event("storage"), {
    storageArea: {}, key: "snake.bestScore.small.fast", newValue: "30",
  }));
  expect(ui.best.textContent).toBe("13");
  ui.mode.value = "daily";
  ui.mode.dispatchEvent(new Event("change"));
  expect(ui.dailyDate.textContent).toMatch(/^Daily board · \d{4}-\d{2}-\d{2}$/);
  expect(ui.size.value).toBe("medium");
  expect(ui.speed.value).toBe("normal");
  expect(ui.size.disabled && ui.speed.disabled).toBe(true);
  expect(ui.replay.hidden).toBe(false);
  expect(ui.startOver.hidden).toBe(true);
  const draws = render.mock.calls.length;
  ui.startOver.dispatchEvent(new Event("click"));
  expect(render).toHaveBeenCalledTimes(draws);
  expect(ui.best.textContent).toBe("0");
  scoreChanged("snake.bestScore", "42");
  expect(ui.previous.hidden).toBe(true);
  expect(ui.previous.textContent).toBe("");
  scoreChanged("snake.bestScore.small.fast", "15");
  expect(ui.best.textContent).toBe("0");
  scoreChanged("snake.bestScore.daily." + ui.dailyDate.textContent.slice(-10), "7");
  expect(ui.best.textContent).toBe("7");
  const pausedDaily = render.mock.calls.slice(-1)[0][0];
  ui.game.dispatchEvent(new Event("contextlost"));
  expect(ui.replay.disabled).toBe(true);
  ui.replay.dispatchEvent(new Event("click"));
  ui.game.dispatchEvent(new Event("contextrestored"));
  ui.mode.dispatchEvent(new Event("change"));
  expect(render.mock.calls.slice(-1)[0][0]).toBe(pausedDaily);
  ui.mode.value = "";
  ui.mode.dispatchEvent(new Event("change"));
  expect(ui.mode.value).toBe("daily");
  expect(render.mock.calls.slice(-1)[0][0]).toBe(pausedDaily);
  expect(ui.replay.disabled).toBe(false);
  expect(ui.size.disabled && ui.speed.disabled).toBe(true);
  ui.replay.dispatchEvent(new Event("click"));
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(ui.resume.textContent).toBe("Resume");
  ui.mode.value = "standard";
  ui.mode.dispatchEvent(new Event("change"));
  expect(ui.replay.hidden).toBe(true);
  expect(ui.startOver.hidden).toBe(false);
  expect(ui.dailyDate.hidden).toBe(true);
  expect(ui.size.disabled || ui.speed.disabled).toBe(false);
  expect(ui.size.value).toBe("small");
  expect(ui.speed.value).toBe("fast");
  expect(ui.best.textContent).toBe("15");
  expect(ui.previous.textContent).toContain("42");
  prefs.delete("snake.bestScore");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: "snake.bestScore", newValue: "41" }));
  expect(ui.previous.hidden).toBe(true);
  expect(ui.previous.textContent).toBe("");
  expect(ui.best.textContent).toBe("15");
  scoreChanged("snake.bestScore", "43");
  prefs.clear();
  page.dispatchEvent(Object.assign(new Event("storage"), { key: null, newValue: null }));
  expect(ui.previous.hidden).toBe(true);
  expect(ui.previous.textContent).toBe("");
  expect(ui.best.textContent).toBe("0");
  expect(write).not.toHaveBeenCalled();
  expect(schedule).toHaveBeenCalledTimes(1);
  ui.resume.dispatchEvent(new Event("click"));
  expect(schedule).toHaveBeenCalledTimes(2);
});

it("turns once on activation, respects pause and preserves keyboard focus", () => {
  const keys = new Map<string, EventTarget>();
  const pad = {
    disabled: false,
    querySelector(selector: string) {
      const button = new EventTarget();
      keys.set(selector, button);
      return button;
    },
  };
  const board = { focus: vi.fn() };
  const move = vi.fn();
  attachTurnButtons(pad as unknown as HTMLFieldSetElement, board as unknown as HTMLCanvasElement, move);
  for (const direction of ["up", "left", "down", "right"]) {
    const button = keys.get(`#turn-${direction}`)!;
    button.dispatchEvent(Object.assign(new Event("click"), { detail: 0 }));
    expect(move).toHaveBeenLastCalledWith(direction);
  }
  expect(board.focus).not.toHaveBeenCalled();
  const tap = () => keys.get("#turn-left")!.dispatchEvent(Object.assign(new Event("click"), { detail: 1 }));
  pad.disabled = true;
  tap();
  expect(move).toHaveBeenCalledTimes(4);
  pad.disabled = false;
  tap();
  expect(move).toHaveBeenCalledTimes(5);
  expect(board.focus).toHaveBeenCalledOnce();
  expect(board.focus).toHaveBeenCalledWith({ preventScroll: true });
});

it("compares inactive boards without restarting and leaves native summary activation alone", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 31, 23, 55));
  const page = new EventTarget();
  const summaryFocus = vi.fn();
  const summary = Object.assign(new EventTarget(), { focus: summaryFocus });
  const comparison = Object.assign(new EventTarget(), {
    open: false, querySelector: () => summary,
  });
  const mode = Object.assign(new EventTarget(), { value: "", blur: vi.fn() });
  const resume = Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() });
  const dailyDate = { textContent: "", hidden: true };
  const canvas = Object.assign(new EventTarget(), { style: {} });
  const tables = {
    standardHeading: { replaceChildren: vi.fn() },
    standardScores: { replaceChildren: vi.fn() },
    dailyScores: { replaceChildren: vi.fn() },
  };
  const ui = {
    ...tables, game: canvas, scores: comparison, mode, dailyDate, resume,
    best: { textContent: "" },
    unsavedRecord: { hidden: true },
    pendingScores: { textContent: "" },
  };
  type Cell = EventTarget & {
    tag: string; scope?: string; textContent?: string; children: Cell[]; disabled?: boolean;
    focus(): void;
  };
  let focused: Cell | undefined;
  summaryFocus.mockImplementation(() => { focused = undefined; });
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
    createElement(tag: string) {
      const children: Cell[] = [];
      const cell = Object.assign(new EventTarget(), {
        tag, children, setAttribute: vi.fn(), appendChild: (node: Cell) => children.push(node),
        focus(): void { focused = cell; },
      });
      return cell;
    },
  });
  Object.defineProperty(doc, "activeElement", { get: () => focused });
  const scores = new Map([["snake.bestScore.small.fast", "4"]]);
  const write = vi.fn();
  const schedule = vi.fn().mockReturnValue(7);
  const cancel = vi.fn();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => scores.get(key) ?? null,
    setItem: write,
  });
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  await import("../src/main");
  expect(tables.standardScores.replaceChildren).not.toHaveBeenCalled();
  scores.set("snake.bestScore.medium.normal", "7");
  comparison.open = true;
  comparison.dispatchEvent(new Event("toggle"));
  expect(ui.best.textContent).toBe("7");
  expect(cancel).toHaveBeenCalledWith(7);
  const header = tables.standardHeading.replaceChildren.mock.calls[0][0] as Cell;
  expect(header.children.map((cell) => cell.textContent)).toEqual(["Board", "Relaxed", "Normal", "Fast"]);
  expect(header.children.every((cell) => cell.scope === "col")).toBe(true);
  const rows = () => tables.standardScores.replaceChildren.mock.calls.slice(-1)[0] as Cell[];
  expect(rows()).toHaveLength(3);
  expect(rows()[0].children[0].scope).toBe("row");
  const standard = (size: number, speed: number) => rows()[size].children[speed + 1].children[0];
  const smallFast = standard(0, 2);
  expect(smallFast.textContent).toBe("4");
  // The comparison can read a lower value before a storage event arrives.
  scores.set("snake.bestScore.small.fast", "2");
  comparison.dispatchEvent(new Event("toggle"));
  expect(smallFast.textContent).toBe("4 (tab only)");
  expect(ui.unsavedRecord.hidden).toBe(false);
  expect(ui.pendingScores.textContent).toMatch(/^1 best score /);
  scores.set("snake.bestScore.small.fast", "6");
  comparison.dispatchEvent(new Event("toggle"));
  expect(smallFast.textContent).toBe("6");
  expect(ui.unsavedRecord.hidden).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(standard(1, 1).disabled).toBe(true);
  standard(1, 1).dispatchEvent(new Event("click"));
  expect(comparison.open).toBe(true);
  expect(resume.focus).not.toHaveBeenCalled();
  const week = () => tables.dailyScores.replaceChildren.mock.calls.slice(-1)[0] as Cell[];
  expect(week()).toHaveLength(7);
  expect(week()[0].children[0].textContent).toBe("2026-12-31");
  week()[0].children[2].children[0].focus();
  vi.setSystemTime(new Date(2027, 0, 1, 0, 2));
  page.dispatchEvent(new Event("pageshow"));
  expect(week()[0].children[0].textContent).toBe("2027-01-01");
  expect(week()[6].children[0].textContent).toBe("2026-12-26");
  const refreshes = tables.dailyScores.replaceChildren.mock.calls.length;
  page.dispatchEvent(new Event("focus"));
  expect(tables.dailyScores.replaceChildren).toHaveBeenCalledTimes(refreshes);
  const choose = (index: number) => week()[index].children[2].children[0];
  const chosen = choose(1);
  expect(focused).toBe(chosen);
  canvas.dispatchEvent(new Event("contextlost"));
  expect(smallFast.disabled).toBe(true);
  expect(chosen.disabled).toBe(true);
  chosen.dispatchEvent(new Event("click"));
  smallFast.dispatchEvent(new Event("click"));
  expect(comparison.open).toBe(true);
  expect(mode.value).toBe("standard");
  expect(write).not.toHaveBeenCalled();
  canvas.dispatchEvent(new Event("contextrestored"));
  expect(chosen.disabled).toBe(false);
  expect(smallFast.disabled).toBe(false);
  expect(standard(1, 1).disabled).toBe(true);
  doc.hidden = true;
  chosen.dispatchEvent(new Event("click"));
  smallFast.dispatchEvent(new Event("click"));
  expect(comparison.open).toBe(true);
  expect(mode.value).toBe("standard");
  expect(write).not.toHaveBeenCalled();
  expect(resume.focus).not.toHaveBeenCalled();
  doc.hidden = false;
  // A higher first daily score can arrive after a lower write has already landed.
  scores.set("snake.bestScore.daily.2026-12-31", "3");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: "snake.bestScore.daily.2026-12-31", newValue: "12" }));
  expect(week()[1].children[1].textContent).toBe("12 (tab only)");
  expect(ui.unsavedRecord.hidden).toBe(false);
  expect(write).not.toHaveBeenCalled();
  scores.set("snake.bestScore.daily.2026-12-31", "14");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: "snake.bestScore.daily.2026-12-31", newValue: "14" }));
  expect(week()[1].children[1].textContent).toBe("14");
  expect(ui.unsavedRecord.hidden).toBe(true);
  expect(choose(1)).toBe(chosen);
  scores.set("snake.bestScore.small.fast", "9");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: "snake.bestScore.small.fast", newValue: "9" }));
  expect(standard(0, 2)).toBe(smallFast);
  expect(smallFast.textContent).toBe("9");
  const enter = Object.assign(new Event("keydown", { cancelable: true }), { code: "Enter" });
  Object.defineProperty(page, "closest", { value: (selector: string) => selector.includes("summary") ? page : null });
  page.dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(false);
  const expired = choose(6);
  expired.focus();
  vi.setSystemTime(new Date(2027, 0, 2, 0, 1));
  page.dispatchEvent(new Event("focus"));
  expect(summaryFocus).toHaveBeenCalledOnce();
  expect(focused).toBeUndefined();
  summaryFocus.mockClear();
  expired.dispatchEvent(new Event("click"));
  expect(summaryFocus).toHaveBeenCalledOnce();
  expect(mode.value).toBe("standard");
  expect(comparison.open).toBe(true);
  expect(week()[0].children[0].textContent).toBe("2027-01-02");
  choose(2).dispatchEvent(new Event("click"));
  expect(comparison.open).toBe(false);
  expect(mode.value).toBe("daily");
  expect(dailyDate.textContent).toBe("Daily board · 2026-12-31");
  expect(resume.focus).toHaveBeenCalledOnce();
  expect(resume.hidden).toBe(false);
  comparison.open = true;
  comparison.dispatchEvent(new Event("toggle"));
  expect(week()[2].children[2].textContent).toBe("Current");
  expect(week()[2].children[2].children).toHaveLength(0);
  expect(standard(1, 1).disabled).toBe(false);
  expect(write).not.toHaveBeenCalled();
  smallFast.dispatchEvent(new Event("click"));
  expect(mode.value).toBe("standard");
  expect(comparison.open).toBe(false);
  expect(resume.focus).toHaveBeenCalledTimes(2);
  expect(render.mock.calls.slice(-1)[0][0]).toMatchObject({ status: "paused", width: 12 });
  expect(write.mock.calls).toEqual([["snake.size", "small"], ["snake.speed", "fast"]]);
  comparison.open = true;
  comparison.dispatchEvent(new Event("toggle"));
  expect(smallFast.disabled).toBe(true);
  expect(smallFast.textContent).toBe("9 · Current");
  expect(standard(1, 1).disabled).toBe(false);

  // The new day's first score arrives before any other midnight refresh.
  vi.setSystemTime(new Date(2027, 0, 3, 0, 1));
  const todayKey = "snake.bestScore.daily.2027-01-03";
  scores.set(todayKey, "3");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: todayKey, newValue: "12" }));
  expect(week()[0].children[0].textContent).toBe("2027-01-03");
  expect(week()[0].children[1].textContent).toBe("12 (tab only)");
  expect(week()[1].children[1].textContent).toBe("—");
  expect(week()[3].children[1].textContent).toBe("14");
  expect(ui.best.textContent).toBe("9");
  expect(ui.unsavedRecord.hidden).toBe(false);
  scores.delete(todayKey);
  page.dispatchEvent(Object.assign(new Event("storage"), { key: todayKey, newValue: null }));
  expect(week()[0].children[1].textContent).toBe("—");
  expect(ui.unsavedRecord.hidden).toBe(true);

  // Yesterday's last row is no longer eligible for a first score.
  vi.setSystemTime(new Date(2027, 0, 4, 0, 1));
  const oldKey = "snake.bestScore.daily.2026-12-28";
  scores.set(oldKey, "2");
  page.dispatchEvent(Object.assign(new Event("storage"), { key: oldKey, newValue: "15" }));
  expect(week()).toHaveLength(7);
  expect(week()[6].children[0].textContent).toBe("2026-12-29");
  expect(ui.unsavedRecord.hidden).toBe(true);
  expect(write).toHaveBeenCalledTimes(2);
  summaryFocus.mockClear();
  const key = (target: EventTarget, code: string, extra = {}) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key: code, code, ...extra });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(key(summary, "Enter")).toBe(false);
  expect(key(summary, "Enter", { repeat: true })).toBe(true);
  expect(key(comparison, "Escape", { shiftKey: true })).toBe(false);
  expect(key(comparison, "Escape", { isComposing: true })).toBe(false);
  expect(comparison.open).toBe(true);
  expect(key(comparison, "Escape")).toBe(true);
  expect(comparison.open).toBe(false);
  expect(summaryFocus).toHaveBeenCalledOnce();
  expect(key(comparison, "Escape")).toBe(false);
  standard(1, 1).dispatchEvent(new Event("click"));
  expect(write).toHaveBeenCalledTimes(2);
  expect(schedule).toHaveBeenCalledTimes(1);
});

it("pauses through a lost drawing surface and repaints the same board only when restored", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const button = Object.assign(new EventTarget(), { hidden: true, disabled: false });
  const hint = { textContent: "Controls" };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => {
      if (id === "game") return canvas;
      if (id === "resume") return button;
      if (id === "hint") return hint;
      return null;
    },
  });
  const frames: FrameRequestCallback[] = [];
  const schedule = vi.fn((callback: FrameRequestCallback) => frames.push(callback));
  const cancel = vi.fn();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", cancel);

  await import("../src/main");
  expect(render).toHaveBeenCalledOnce();
  frames[0](0);
  frames[1](40);
  frames[2](80);
  expect(render).toHaveBeenCalledOnce();
  frames[3](160);
  expect(render).toHaveBeenCalledTimes(2);
  const position = render.mock.calls[1][0].snake;
  const lost = new Event("contextlost", { cancelable: true });
  canvas.dispatchEvent(lost);
  expect(lost.defaultPrevented).toBe(false);
  canvas.dispatchEvent(new Event("contextlost"));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(button.disabled).toBe(true);
  expect(hint.textContent).toMatch(/unavailable/);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "Enter" }));
  button.dispatchEvent(new Event("click"));
  frames[4](60_000);
  expect(render).toHaveBeenCalledTimes(2);
  expect(frames).toHaveLength(5);

  canvas.dispatchEvent(new Event("contextrestored"));
  expect(render).toHaveBeenCalledTimes(3);
  expect(render.mock.calls[2][0]).toMatchObject({ status: "paused", snake: position });
  expect(button.disabled).toBe(false);
  expect(hint.textContent).toMatch(/resume/);
  expect(frames).toHaveLength(5);
  button.dispatchEvent(new Event("click"));
  expect(frames).toHaveLength(6);
  frames[5](120_000);
  expect(render.mock.calls[3][0]).toMatchObject({ status: "playing", snake: position });
  expect(render).toHaveBeenCalledTimes(4);
});

it("keeps the retry action available on a different board and clears it after saving", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const ui = {
    game: canvas,
    best: { textContent: "" },
    unsavedRecord: { hidden: true },
    pendingScores: { textContent: "" },
    retryRecord: new EventTarget(),
  };
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  }));
  vi.stubGlobal("requestAnimationFrame", vi.fn().mockReturnValue(7));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const values = new Map<string, string>();
  let full = true;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (full) throw new Error("quota");
      values.set(key, value);
    },
  });
  const mod = await import("../src/records");
  const records = mod.createRecords();
  records.record("small", 7);
  records.record("medium", 9, "2020-03-19");
  const factory = vi.spyOn(mod, "createRecords").mockReturnValue(records);
  try {
    await import("../src/main");
  } finally {
    factory.mockRestore();
  }
  expect(ui.unsavedRecord.hidden).toBe(false);
  expect(ui.pendingScores.textContent).toMatch(/^2 best scores /);
  const activation = (code: string, repeat: boolean) =>
    ui.retryRecord.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code, repeat }));
  expect(activation("Enter", true)).toBe(false);
  expect(activation("Space", true)).toBe(false);
  expect(activation("Enter", false)).toBe(true);
  expect(activation("Tab", true)).toBe(true);
  expect(ui.best.textContent).toBe("0");
  const key = "snake.bestScore.small.normal";
  values.set(key, "12");
  page.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: "12" }));
  expect(ui.pendingScores.textContent).toMatch(/^1 best score /);
  ui.retryRecord.dispatchEvent(new Event("click"));
  expect(canvas.focus).not.toHaveBeenCalled();
  full = false;
  ui.retryRecord.dispatchEvent(new Event("click"));
  expect(values.get("snake.bestScore.daily.2020-03-19")).toBe("9");
  expect(ui.best.textContent).toBe("0");
  expect(ui.unsavedRecord.hidden).toBe(true);
  expect(canvas.focus).toHaveBeenCalledOnce();
});

it("offers the replaced score when the tab missed the earlier write", async () => {
  const page = new EventTarget();
  const ui = {
    game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
    best: { textContent: "" },
    unsavedRecord: { hidden: true },
    retryRecord: new EventTarget(),
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const key = "snake.bestScore.medium.normal";
  const values = new Map([[key, "12"]]);
  let blocked = true;
  const setItem = vi.fn((name: string, value: string) => values.set(name, value));
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", vi.fn().mockReturnValue(7));
  vi.stubGlobal("localStorage", {
    getItem(name: string) {
      if (blocked) throw new Error("unavailable");
      return values.get(name) ?? null;
    },
    setItem,
  });
  await import("../src/main");
  expect(ui.best.textContent).toBe("0");
  values.set(key, "3");
  page.dispatchEvent(Object.assign(new Event("storage"), { key, oldValue: "12", newValue: "3" }));
  expect(ui.best.textContent).toBe("12");
  expect(ui.unsavedRecord.hidden).toBe(false);
  ui.retryRecord.dispatchEvent(new Event("click"));
  expect(setItem).not.toHaveBeenCalled();
  blocked = false;
  ui.retryRecord.dispatchEvent(new Event("click"));
  expect(setItem.mock.calls).toEqual([[key, "12"]]);
  expect(ui.unsavedRecord.hidden).toBe(true);
});

it.each([
  { focused: true, lost: false, manual: false },
  { focused: false, lost: false, manual: false },
  { focused: true, lost: true, manual: false },
  { focused: true, lost: true, manual: true },
  { focused: true, lost: false, manual: false, comparing: true },
  { focused: true, lost: false, manual: true, blocked: true },
])("keeps keyboard focus usable when the retry button disappears %o", async ({ focused, lost, manual, comparing = false, blocked = false }) => {
  const page = new EventTarget();
  const heading = Object.assign(new EventTarget(), { focus: vi.fn() });
  const ui = {
    game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
    resume: Object.assign(new EventTarget(), { hidden: true, disabled: false, focus: vi.fn() }),
    scores: Object.assign(new EventTarget(), { open: false, querySelector: () => heading }),
    unsavedRecord: { hidden: true },
    retryRecord: new EventTarget(),
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    activeElement: null as EventTarget | null,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const key = "snake.bestScore.medium.normal";
  const values = new Map([[key, "8"]]);
  function update(newValue: string): void {
    values.set(key, newValue);
    page.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
  }
  let unreadable = false;
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", vi.fn().mockReturnValue(7));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("localStorage", {
    getItem(name: string) {
      if (unreadable) throw new Error("unavailable");
      return values.get(name) ?? null;
    },
    setItem: (name: string, value: string) => values.set(name, value),
  });
  await import("../src/main");
  unreadable = blocked;
  update(blocked ? "invalid" : "4");
  expect(ui.unsavedRecord.hidden).toBe(false);
  if (blocked) {
    ui.retryRecord.dispatchEvent(new Event("click"));
    expect(ui.unsavedRecord.hidden).toBe(false);
    expect(values.get(key)).toBe("invalid");
    unreadable = false;
  }
  doc.activeElement = focused ? ui.retryRecord : heading;
  ui.scores.open = comparing;
  if (lost) ui.game.dispatchEvent(new Event("contextlost"));
  if (manual) ui.retryRecord.dispatchEvent(new Event("click"));
  else update("10");
  expect(ui.unsavedRecord.hidden).toBe(true);
  expect(values.get(key)).toBe(manual ? "8" : "10");
  expect(ui.game.focus).toHaveBeenCalledTimes(focused && !lost && !comparing ? 1 : 0);
  expect(heading.focus).toHaveBeenCalledTimes(focused && (lost || comparing) ? 1 : 0);
  expect(ui.resume.focus).not.toHaveBeenCalled();
});

it("updates the available dates without changing a paused daily board after midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
  const page = new EventTarget();
  class Choice {
    constructor(readonly text: string, readonly value: string) {}
  }
  vi.stubGlobal("Option", Choice);
  const picker = Object.assign(new EventTarget(), {
    value: "",
    replaceChildren: vi.fn((..._choices: Choice[]) => {}),
  });
  const choices = () => picker.replaceChildren.mock.calls.slice(-1)[0].map((choice) => choice.value);
  const ui = {
    game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
    mode: Object.assign(new EventTarget(), { value: "", blur: vi.fn() }),
    dailyBoard: picker,
    dailyDate: { textContent: "", hidden: true },
    best: { textContent: "" },
    resume: Object.assign(new EventTarget(), { textContent: "", hidden: true }),
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const write = vi.fn();
  const schedule = vi.fn().mockReturnValue(7);
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => key === "snake.bestScore.daily.2026-12-31" ? "8" : null,
    setItem: write,
  });
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  await import("../src/main");
  ui.mode.value = "daily";
  ui.mode.dispatchEvent(new Event("change"));
  expect(choices()[0]).toBe("2026-12-31");
  page.dispatchEvent(new Event("blur"));
  const paints = render.mock.calls.length;
  // A stale native selection arrives before window or picker focus.
  expect(choices()[6]).toBe("2026-12-25");
  vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
  picker.value = "2026-12-25";
  picker.dispatchEvent(new Event("change"));
  expect(choices()).not.toContain("2026-12-25");
  expect(picker.value).toBe("2026-12-31");
  expect(ui.dailyDate.textContent).toBe("Daily board · 2026-12-31");
  expect(render.mock.calls).toHaveLength(paints);
  expect(ui.game.focus).not.toHaveBeenCalled();
  page.dispatchEvent(new Event("focus"));
  expect(choices()).toHaveLength(7);
  expect(choices()[0]).toBe("2027-01-01");
  expect(picker.value).toBe("2026-12-31");
  picker.dispatchEvent(new Event("change"));

  vi.setSystemTime(new Date(2027, 0, 12, 12));
  doc.dispatchEvent(new Event("visibilitychange"));
  picker.dispatchEvent(new Event("focus"));
  expect(choices()).toHaveLength(8);
  expect(choices()[7]).toBe("2026-12-31");
  expect(ui.dailyDate.textContent).toBe("Daily board · 2026-12-31");
  expect(ui.best.textContent).toBe("8");
  expect(render.mock.calls).toHaveLength(paints);
  expect(ui.resume.textContent).toBe("Resume");

  doc.hidden = true;
  picker.value = "2027-01-12";
  picker.dispatchEvent(new Event("change"));
  expect(picker.value).toBe("2026-12-31");
  expect(ui.dailyDate.textContent).toBe("Daily board · 2026-12-31");
  expect(ui.game.focus).not.toHaveBeenCalled();
  doc.hidden = false;
  ui.game.dispatchEvent(new Event("contextlost"));
  picker.value = "2027-01-12";
  picker.dispatchEvent(new Event("change"));
  expect(picker.value).toBe("2026-12-31");
  ui.game.dispatchEvent(new Event("contextrestored"));
  expect(ui.dailyDate.textContent).toBe("Daily board · 2026-12-31");
  vi.setSystemTime(new Date(2027, 0, 13, 0, 1));
  picker.value = "2027-01-12";
  picker.dispatchEvent(new Event("change"));
  expect(choices()).toHaveLength(7);
  expect(choices()[0]).toBe("2027-01-13");
  expect(picker.value).toBe("2027-01-12");
  expect(choices()).not.toContain("2026-12-31");
  expect(ui.dailyDate.textContent).toBe("Daily board · 2027-01-12");
  expect(ui.best.textContent).toBe("0");
  expect(ui.resume.textContent).toBe("Resume");
  expect(schedule).toHaveBeenCalledOnce();
  expect(write).not.toHaveBeenCalled();
});

it("does not simulate a late background frame before the browser delivers blur", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: vi.fn(() => true),
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  await import("../src/main");
  const snake = render.mock.calls[0][0].snake;
  frames[0](0);
  doc.hasFocus.mockReturnValue(false);
  frames[1](30_000);
  expect(render.mock.calls[1][0]).toMatchObject({ status: "paused", snake });
  doc.hasFocus.mockReturnValue(true);
  page.dispatchEvent(new Event("focus"));
  expect(frames).toHaveLength(2);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "Space" }));
  frames[2](60_000);
  doc.hidden = true;
  frames[3](90_000);
  expect(render.mock.calls[3][0]).toMatchObject({ status: "paused", snake });
  expect(frames).toHaveLength(4);
});

it("lets a fresh key cancel a held swipe without swallowing the next gesture", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, setPointerCapture: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  await import("../src/main");
  const point = (type: string, x: number, y: number) => {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y,
    }));
  };
  frames.shift()!(0);
  point("pointerdown", 50, 50);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "ArrowUp" }));
  point("pointerup", 50, 95);
  frames.shift()!(120);
  expect(render.mock.calls.slice(-1)[0][0].direction).toBe("up");

  point("pointerdown", 50, 50);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "ArrowUp", repeat: true }));
  point("pointerup", 5, 50);
  frames.shift()!(240);
  expect(render.mock.calls.slice(-1)[0][0].direction).toBe("left");
});

it("pauses a focused board after sleep without racing through missed frames", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  await import("../src/main");
  frames.shift()!(0);
  frames.shift()!(250);
  const position = render.mock.calls[1][0].snake;
  frames.shift()!(60_000);
  expect(render.mock.calls[2][0]).toMatchObject({ status: "paused", snake: position });
  expect(frames).toHaveLength(0);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "Space" }));
  frames.shift()!(90_000);
  expect(render.mock.calls[3][0]).toMatchObject({ status: "playing", snake: position });
  frames.shift()!(90_120);
  expect(render.mock.calls[4][0].snake).not.toEqual(position);
});

it.each([40, 990])("ignores the %i ms of a frame that predate Resume", async (lead) => {
  let time = 0;
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("performance", { now: () => time });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  const current = () => render.mock.calls.slice(-1)[0][0];
  const key = (code: string) => page.dispatchEvent(Object.assign(new Event("keydown"), { code }));
  const initial = current().snake;
  key("ArrowUp");
  key("KeyP");
  expect(current().status).toBe("paused");
  time = 5000;
  key("Space");
  frames.shift()!(time - lead);
  time += 119;
  frames.shift()!(time);
  expect(current()).toMatchObject({ status: "playing", snake: initial, nextDirection: "up" });
  time += 1;
  frames.shift()!(time);
  expect(current().direction).toBe("up");
  expect(current().snake).not.toEqual(initial);
});

it.each(["small", "medium", "large"])("drops wake-up turns before the next frame on %s", async (size) => {
  let time = 0;
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, setPointerCapture: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("performance", { now: () => time });
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === "snake.size" ? size : null });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  const current = () => render.mock.calls.slice(-1)[0][0];
  const key = (code: string) => page.dispatchEvent(Object.assign(new Event("keydown"), { code }));
  const point = (type: string, y: number) => canvas.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: y,
  }));
  const initial = current().snake;
  time = 1000;
  key("ArrowDown");
  expect(current()).toMatchObject({ status: "paused", snake: initial, nextDirection: "right" });
  expect(frames).toHaveLength(0);

  // The frame timestamp precedes callback delivery by 40 ms. A key
  // arriving 960 ms after delivery is already a full second past the
  // frame that the simulation uses to decide whether to pause.
  key("Space");
  time += 120;
  frames.shift()!(time - 40);
  key("ArrowUp");
  time += 960;
  key("ArrowDown");
  expect(current()).toMatchObject({ status: "paused", snake: initial, nextDirection: "up" });
  expect(frames).toHaveLength(0);

  key("Space");
  frames.shift()!(time);
  time += 999;
  key("ArrowUp");
  point("pointerdown", 10);
  time += 1;
  point("pointerup", 60);
  expect(current()).toMatchObject({ status: "paused", snake: initial, nextDirection: "up" });
  expect(frames).toHaveLength(0);

  // Resume starts a new wait. A second stall before the first frame
  // still pauses play, whether the swipe or the frame is delivered first.
  key("Space");
  point("pointerdown", 10);
  time += 1000;
  point("pointerup", 60);
  expect(current()).toMatchObject({ status: "paused", snake: initial, nextDirection: "up" });
  expect(frames).toHaveLength(0);
  key("Enter");
  time += 1000;
  frames.shift()!(time);
  expect(current()).toMatchObject({ status: "paused", snake: initial, nextDirection: "up" });
  expect(frames).toHaveLength(0);

  // Both callbacks arrive 900 ms late, but neither the frame timestamps
  // nor their delivery times are more than one tick apart.
  key("Space");
  time += 960;
  frames.shift()!(time - 900);
  time += 120;
  frames.shift()!(time - 900);
  expect(current().direction).toBe("up");
  const moved = current().snake;
  time += 60_000;
  key("ArrowLeft");
  expect(current()).toMatchObject({ status: "paused", snake: moved, nextDirection: "up" });
  expect(frames).toHaveLength(0);
  key("Enter");
  key("ArrowLeft"); // Fresh input before the first frame of the resumed run.
  frames.shift()!(time);
  time += 120;
  frames.shift()!(time);
  expect(current().direction).toBe("left");

  // Reach the left wall, then restart long after the previous run ended.
  for (let i = 0; i < 3 && frames.length; i++) {
    time += 720;
    frames.shift()!(time);
  }
  expect(current().status).toBe("gameover");
  time += 60_000;
  key("Space");
  key("ArrowUp");
  expect(current().status).toBe("playing");
  time += 1000;
  key("ArrowDown");
  expect(current()).toMatchObject({ status: "paused", snake: initial, nextDirection: "up" });
  expect(frames).toHaveLength(0);
});

it("drops turns received after focus loss even before the blur handler runs", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, setPointerCapture: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: vi.fn(() => true),
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  const cancel = vi.fn();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", cancel);
  await import("../src/main");
  const key = (code: string) => page.dispatchEvent(Object.assign(new Event("keydown"), { code }));
  const point = (type: string, y: number) => {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerId: 7, isPrimary: true, button: 0, clientX: 50, clientY: y,
    }));
  };
  const last = () => render.mock.calls.slice(-1)[0][0];
  const initial = last();
  doc.hasFocus.mockReturnValue(false);
  key("ArrowDown");
  expect(cancel).toHaveBeenCalledWith(1);
  expect(last()).toMatchObject({ status: "paused", nextDirection: initial.direction });
  doc.hasFocus.mockReturnValue(true);
  key("Enter");
  point("pointerdown", 50);
  doc.hidden = true;
  point("pointerup", 10);
  expect(cancel).toHaveBeenCalledWith(2);
  expect(last()).toMatchObject({ status: "paused", nextDirection: initial.direction });
  doc.hidden = false;
  key("Space");
  frames[2](0);
  frames[3](120);
  expect(last()).toMatchObject({ status: "playing", direction: initial.direction });
  point("pointerdown", 50);
  point("pointerup", 10);
  frames[4](240);
  expect(last().direction).toBe("up");
});

it("keeps the active run and settings when a board selector changes after focus loss", async () => {
  const control = () => Object.assign(new EventTarget(), {
    value: "", blur: vi.fn(), appendChild: vi.fn(),
  });
  const ui = {
    game: Object.assign(new EventTarget(), { style: {} }),
    mode: control(), size: control(), speed: control(),
    runSummary: { hidden: true, textContent: "" },
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: vi.fn(() => true),
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
    createElement: () => ({}),
  });
  const frames: FrameRequestCallback[] = [];
  const write = vi.fn();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: write });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  const current = () => render.mock.calls.slice(-1)[0][0];
  frames.shift()!(0);
  frames.shift()!(120);
  const moved = current().snake;
  write.mockClear();

  doc.hasFocus.mockReturnValue(false);
  ui.size.value = "large";
  ui.size.dispatchEvent(new Event("change"));
  expect(current()).toMatchObject({ status: "paused", snake: moved });
  expect(frames).toHaveLength(0);
  doc.hasFocus.mockReturnValue(true);
  doc.hidden = true;
  ui.speed.value = "fast";
  ui.speed.dispatchEvent(new Event("change"));
  ui.mode.value = "daily";
  ui.mode.dispatchEvent(new Event("change"));
  expect([ui.mode.value, ui.size.value, ui.speed.value]).toEqual(["standard", "medium", "normal"]);
  expect(current().snake).toEqual(moved);
  expect(ui.runSummary.textContent).toContain("0:00.1");
  expect(write).not.toHaveBeenCalled();

  doc.hidden = false;
  for (const select of [ui.size, ui.speed, ui.mode]) {
    select.dispatchEvent(new Event("change"));
    expect(current()).toMatchObject({ status: "paused", snake: moved });
    expect(ui.runSummary.textContent).toContain("0:00.1");
  }
  expect(write).not.toHaveBeenCalled();
  ui.size.value = "large";
  ui.size.dispatchEvent(new Event("change"));
  expect(current()).toMatchObject({ status: "paused", width: 30 });
  expect(write).toHaveBeenCalledWith("snake.size", "large");
});

it.each(["P", "rotation", "frame gap", "late replay"])("resumes the same daily run after %s with Replay focused", async (reason) => {
  let time = 0;
  vi.stubGlobal("performance", { now: () => time });
  const replay = Object.assign(new EventTarget(), {
    hidden: true, blur: vi.fn(), matches: (selector: string) => selector.includes("#replay"),
  });
  let active: EventTarget = replay;
  const orientation = new EventTarget();
  const page = Object.assign(new EventTarget(), { closest: () => active, screen: { orientation } });
  const ui = {
    game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
    mode: Object.assign(new EventTarget(), { value: "", blur: vi.fn() }),
    replay,
    resume: Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() }),
  };
  ui.resume.focus.mockImplementation(() => { active = ui.resume; });
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: vi.fn(() => true),
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  Object.defineProperty(doc, "activeElement", { get: () => active });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  ui.mode.value = "daily";
  ui.mode.dispatchEvent(new Event("change"));
  const current = () => render.mock.calls.slice(-1)[0][0];
  frames.shift()!(0);
  frames.shift()!(120);
  const moved = current().snake;
  const key = (code: string) =>
    page.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code }));
  if (reason === "rotation") orientation.dispatchEvent(new Event("change"));
  else if (reason === "frame gap") frames.shift()!(1120);
  else if (reason === "late replay") {
    time = 1000;
    replay.dispatchEvent(new Event("click"));
  } else expect(key("KeyP")).toBe(false);
  expect(current()).toMatchObject({ status: "paused", snake: moved });
  expect(active).toBe(ui.resume);
  expect(ui.resume.focus).toHaveBeenCalledOnce();
  // Native activation goes to the focused control unless the page handled Space.
  if (key("Space")) active.dispatchEvent(new Event("click"));
  expect(current()).toMatchObject({ status: "playing", snake: moved });
  expect(replay.blur).not.toHaveBeenCalled();

  active = replay;
  doc.hasFocus.mockReturnValue(false);
  key("KeyP");
  expect(current().status).toBe("paused");
  expect(active).toBe(replay);
  doc.hasFocus.mockReturnValue(true);
  orientation.dispatchEvent(new Event("change"));
  expect(active).toBe(replay);
});

it.each(["blur", "pagehide", "visibilitychange", "late turn", "rotation"])(
  "offers Resume instead of replacing the daily board on return after %s",
  async (reason) => {
    const ui = {
      game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
      mode: Object.assign(new EventTarget(), { value: "", blur: vi.fn() }),
      replay: Object.assign(new EventTarget(), {
        hidden: true, blur: vi.fn(), matches: (selector: string) => selector.includes("#replay"),
      }),
      resume: Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() }),
    };
    const doc = Object.assign(new EventTarget(), {
      hidden: false, hasFocus: vi.fn(() => true), activeElement: ui.game as EventTarget,
      documentElement: { style: { setProperty: vi.fn() } },
      getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
    });
    const orientation = new EventTarget();
    const page = Object.assign(new EventTarget(), { closest: () => doc.activeElement, screen: { orientation } });
    ui.resume.focus.mockImplementation(() => { doc.activeElement = ui.resume; });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", page);
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
    await import("../src/main");
    ui.mode.value = "daily";
    ui.mode.dispatchEvent(new Event("change"));
    const current = () => render.mock.calls.slice(-1)[0][0];
    frames.shift()!(0);
    frames.shift()!(120);
    const moved = current().snake;
    doc.activeElement = ui.replay;
    doc.hasFocus.mockReturnValue(false);
    if (reason === "visibilitychange") {
      doc.hidden = true;
      doc.dispatchEvent(new Event(reason));
    } else if (reason === "late turn") {
      page.dispatchEvent(Object.assign(new Event("keydown"), { code: "ArrowUp" }));
    } else if (reason === "rotation") orientation.dispatchEvent(new Event("change"));
    else page.dispatchEvent(new Event(reason));
    expect(current()).toMatchObject({ status: "paused", snake: moved });
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(ui.resume.focus).not.toHaveBeenCalled();
    doc.hasFocus.mockReturnValue(true);
    page.dispatchEvent(new Event("focus"));
    expect(ui.resume.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(frames).toHaveLength(0);
    doc.activeElement.dispatchEvent(new Event("click"));
    expect(current()).toMatchObject({ status: "playing", snake: moved });
    expect(ui.replay.blur).not.toHaveBeenCalled();

    // A changed target wins, and the missed handoff is never retried.
    doc.activeElement = ui.replay;
    page.dispatchEvent(new Event("blur"));
    doc.activeElement = ui.mode;
    page.dispatchEvent(new Event("focus"));
    doc.activeElement = ui.replay;
    page.dispatchEvent(new Event("pagehide"));
    page.dispatchEvent(new Event("pageshow"));
    expect(ui.resume.focus).toHaveBeenCalledOnce();
    expect(current()).toMatchObject({ status: "paused", snake: moved });
  },
);

it("keeps daily progress when a delayed replay arrives outside the foreground", async () => {
  const page = new EventTarget();
  const ui = {
    game: Object.assign(new EventTarget(), { style: {} }),
    mode: Object.assign(new EventTarget(), { value: "", blur: vi.fn() }),
    replay: Object.assign(new EventTarget(), { hidden: true, blur: vi.fn() }),
    runSummary: { hidden: true, textContent: "" },
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: vi.fn(() => true),
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  ui.mode.value = "daily";
  ui.mode.dispatchEvent(new Event("change"));
  const current = () => render.mock.calls.slice(-1)[0][0];
  const initial = current().snake;
  frames.shift()!(0);
  frames.shift()!(120);
  const moved = current().snake;
  expect(moved).not.toEqual(initial);

  doc.hasFocus.mockReturnValue(false);
  ui.replay.dispatchEvent(new Event("click"));
  expect(current()).toMatchObject({ status: "paused", snake: moved });
  expect(ui.runSummary.textContent).toContain("0:00.1");
  expect(frames).toHaveLength(0);

  page.dispatchEvent(new Event("blur"));
  doc.hasFocus.mockReturnValue(true);
  doc.hidden = true;
  ui.replay.dispatchEvent(new Event("click"));
  expect(current().snake).toEqual(moved);
  expect(ui.replay.blur).not.toHaveBeenCalled();

  doc.hidden = false;
  ui.replay.dispatchEvent(new Event("click"));
  expect(current()).toMatchObject({ status: "paused", snake: initial });
  expect(ui.runSummary.textContent).toContain("0:00.0");
  expect(ui.replay.blur).toHaveBeenCalledOnce();
  expect(frames).toHaveLength(0);
});

it("replaces a paused standard run only on a deliberate foreground action", async () => {
  const page = new EventTarget();
  const ui = {
    game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
    resume: Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() }),
    startOver: Object.assign(new EventTarget(), { hidden: true }),
    best: { textContent: "" },
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: vi.fn(() => true),
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const prefs = new Map([
    ["snake.size", "small"], ["snake.speed", "fast"], ["snake.bestScore.small.fast", "13"],
  ]);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("localStorage", { getItem: (key: string) => prefs.get(key) ?? null, setItem: vi.fn() });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  const current = () => render.mock.calls.slice(-1)[0][0];
  const initial = current().snake;
  expect(ui.startOver.hidden).toBe(true);
  frames.shift()!(0);
  frames.shift()!(90);
  const moved = current().snake;
  expect(moved).not.toEqual(initial);
  ui.startOver.dispatchEvent(new Event("click"));
  expect(current().snake).toEqual(moved);
  page.dispatchEvent(new Event("blur"));
  expect(ui.startOver.hidden).toBe(false);
  doc.hasFocus.mockReturnValue(false);
  ui.startOver.dispatchEvent(new Event("click"));
  expect(current().snake).toEqual(moved);
  doc.hasFocus.mockReturnValue(true);
  ui.startOver.dispatchEvent(new Event("click"));
  expect(current()).toMatchObject({ status: "paused", score: 0, snake: initial });
  expect(ui.best.textContent).toBe("13");
  expect(ui.resume.focus).toHaveBeenCalledOnce();
  expect(frames).toHaveLength(0);
  ui.resume.dispatchEvent(new Event("click"));
  expect(ui.startOver.hidden).toBe(true);
  frames.shift()!(3_000);
  frames.shift()!(3_090);
  expect(current().snake[0]).toEqual(moved[0]);
});

it("shows the next move, cadence and active time on pause, then resets on start over", async () => {
  const page = new EventTarget();
  const ui = {
    game: Object.assign(new EventTarget(), { style: {}, focus: vi.fn() }),
    runSummary: { hidden: true, textContent: "" },
    startOver: Object.assign(new EventTarget(), { hidden: true }),
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => key === "snake.speed" ? "relaxed" : null, setItem: vi.fn(),
  });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => frames.pop());
  await import("../src/main");
  frames.shift()!(0);
  frames.shift()!(130);
  expect(ui.runSummary.hidden).toBe(true);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "ArrowUp" }));
  page.dispatchEvent(new Event("blur"));
  expect(ui.runSummary.hidden).toBe(false);
  expect(ui.runSummary.textContent).toContain(
    "Food collected: 0 · Survival time: 0:00.1 · 160 ms per move · Next move: up to column 11, row 10",
  );
  const pausedSummary = ui.runSummary.textContent;
  ui.game.dispatchEvent(new Event("contextlost"));
  expect(ui.runSummary.hidden).toBe(true);
  ui.game.dispatchEvent(new Event("contextrestored"));
  expect(ui.runSummary.textContent).toBe(pausedSummary);
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "Space" }));
  expect(ui.runSummary).toEqual({ hidden: true, textContent: "" });
  frames.shift()!(60_000);
  frames.shift()!(60_140);
  page.dispatchEvent(new Event("blur"));
  expect(ui.runSummary.textContent).toContain("0:00.2");
  ui.startOver.dispatchEvent(new Event("click"));
  expect(ui.runSummary.textContent).toContain("0:00.0");
  expect(ui.runSummary.textContent).toContain("Next move: right to column 12, row 11");
});

it("updates both records when a suspended page returns and leaves the board paused", async () => {
  const page = new EventTarget();
  const game = Object.assign(new EventTarget(), { style: {} });
  const best = { textContent: "" };
  const previous = { textContent: "", hidden: true };
  const resume = Object.assign(new EventTarget(), { hidden: true });
  const ui = { game, best, previous, resume };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const key = "snake.bestScore.medium.normal";
  const scores = new Map([[key, "6"], ["snake.bestScore", "8"]]);
  const setItem = vi.fn();
  const schedule = vi.fn().mockReturnValue(3);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("localStorage", { getItem: (id: string) => scores.get(id) ?? null, setItem });
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  await import("../src/main");
  expect(best.textContent).toBe("6");
  expect(previous.hidden).toBe(false);
  page.dispatchEvent(new Event("pagehide"));
  scores.set(key, "12");
  scores.delete("snake.bestScore");
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  expect(best.textContent).toBe("12");
  expect(previous.hidden).toBe(true);
  scores.clear();
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  expect(best.textContent).toBe("0");
  expect(resume.hidden).toBe(false);
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(setItem).not.toHaveBeenCalled();
});

it("freezes the comparison before a delayed toggle and closes it only on an explicit return", async () => {
  const page = new EventTarget();
  const canvas = Object.assign(new EventTarget(), { style: {}, focus: vi.fn() });
  const heading = Object.assign(new EventTarget(), { focus: vi.fn() });
  const scores = Object.assign(new EventTarget(), { open: false, querySelector: () => heading });
  const resume = Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() });
  const ui = { game: canvas, scores, resume };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  await import("../src/main");
  frames.shift()!(0);
  const initial = render.mock.calls[0][0];
  scores.open = true;
  frames.shift()!(400);
  expect(frames).toHaveLength(0);
  expect(render.mock.calls.slice(-1)[0][0]).toEqual({ ...initial, status: "paused" });
  expect(scores.open).toBe(true);
  resume.dispatchEvent(new Event("click"));
  expect(scores.open).toBe(false);
  scores.dispatchEvent(new Event("toggle"));
  expect(canvas.focus).toHaveBeenCalledOnce();
  expect(frames).toHaveLength(1);
  scores.open = true;
  const escape = Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" });
  scores.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(heading.focus).toHaveBeenCalledOnce();
  expect(scores.open).toBe(false);
  expect(resume.hidden).toBe(false);
});

it("keeps the run paused when two quick score clicks produce only a closed toggle", async () => {
  const page = new EventTarget();
  const heading = new EventTarget();
  const scores = Object.assign(new EventTarget(), { open: false, querySelector: () => heading });
  const game = Object.assign(new EventTarget(), { style: {} });
  const ui = { game, scores };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const schedule = vi.fn().mockReturnValue(7);
  const cancel = vi.fn();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  await import("../src/main");
  const initial = render.mock.calls[0][0];
  // Native summary activation flips open after each click, before the queued toggle.
  for (const open of [true, false]) {
    expect(heading.dispatchEvent(new Event("click", { cancelable: true }))).toBe(true);
    scores.open = open;
  }
  scores.dispatchEvent(new Event("toggle"));
  expect(cancel).toHaveBeenCalledWith(7);
  expect(render.mock.calls.slice(-1)[0][0]).toEqual({ ...initial, status: "paused" });
  expect(schedule).toHaveBeenCalledOnce();
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "Enter" }));
  expect(schedule).toHaveBeenCalledTimes(2);
  expect(render.mock.calls.slice(-1)[0][0]).toEqual(initial);
});

it("pauses on screen rotation, discards the old gesture and waits for a new action", async () => {
  const orientation = new EventTarget();
  const page = Object.assign(new EventTarget(), { screen: { orientation } });
  const canvas = Object.assign(new EventTarget(), { style: {}, setPointerCapture: vi.fn() });
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => id === "game" ? canvas : null,
  });
  const frames: FrameRequestCallback[] = [];
  const cancel = vi.fn();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", page);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", cancel);
  await import("../src/main");
  const point = (type: string, y: number) => {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerId: 7, isPrimary: true, button: 0, clientX: 50, clientY: y,
    }));
  };
  const last = () => render.mock.calls.slice(-1)[0][0];
  const initial = last();
  page.dispatchEvent(new Event("resize"));
  expect(last()).toBe(initial);
  point("pointerdown", 50);
  orientation.dispatchEvent(new Event("change"));
  orientation.dispatchEvent(new Event("change"));
  page.dispatchEvent(new Event("focus"));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(last()).toEqual({ ...initial, status: "paused" });
  page.dispatchEvent(Object.assign(new Event("keydown"), { code: "Enter" }));
  point("pointerup", 5);
  frames[1](1000);
  frames[2](1120);
  expect(last()).toMatchObject({ status: "playing", direction: initial.direction });
  point("pointerdown", 50);
  point("pointerup", 100);
  frames[3](1240);
  expect(last().direction).toBe("down");
});

it.each([
  { control: "reviewMove", restore: true },
  { control: "reviewMoves", restore: true },
  { control: "reviewMove", restore: false, other: true },
  { control: "reviewMoves", restore: false, hidden: true },
  { control: "reviewMove", restore: false, blurred: true },
] as const)("recovers review focus once after canvas loss %o", (scenario) => {
  const element = () => Object.assign(new EventTarget(), {
    hidden: false, disabled: false, focus: vi.fn(), setAttribute: vi.fn(),
  });
  const ui = {
    reviewMoves: element(), reviewMove: element(), reviewPanel: element(), reviewCaption: element(),
  };
  const body = new EventTarget();
  let active: ReturnType<typeof element> | undefined;
  const doc = {
    body, hidden: false, hasFocus: () => !("blurred" in scenario),
    get activeElement() {
      if (active?.disabled) active = undefined;
      return active ?? body;
    },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  };
  vi.stubGlobal("document", doc);
  const run = createRun({ random: () => 0 });
  run.frame(0, 120);
  run.frame(1200, 120);
  const review = createMoveReview(run, () => { review(true); });
  review(true);
  if (scenario.control === "reviewMove") ui.reviewMoves.dispatchEvent(new Event("click"));
  const control = ui[scenario.control];
  control.focus.mockClear();
  active = control;
  review(false);
  expect(doc.activeElement).toBe(body);
  review(false);
  if ("other" in scenario) active = element();
  doc.hidden = "hidden" in scenario;
  review(true);
  expect(control.focus).toHaveBeenCalledTimes(scenario.restore ? 1 : 0);
  if (scenario.restore) expect(control.focus).toHaveBeenCalledWith({ preventScroll: true });
  active = undefined;
  doc.hidden = false;
  review(true);
  expect(control.focus).toHaveBeenCalledTimes(scenario.restore ? 1 : 0);
});

it("reviews a completed run without replaying it, changing records or losing the selected move", async () => {
  vi.stubGlobal("Math", Object.assign(Object.create(Math), { random: () => 0 }));
  const page = new EventTarget();
  const element = () => Object.assign(new EventTarget(), {
    hidden: true, disabled: false, value: "", min: "", max: "", textContent: "",
    setAttribute: vi.fn(), focus: vi.fn(),
  });
  const canvas = Object.assign(element(), { style: {} });
  const ui = {
    game: canvas, reviewMoves: element(), reviewPanel: element(), reviewMove: element(),
    reviewCaption: element(), runSummary: element(), resume: element(), hint: element(),
  };
  const doc = Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => ui[id as keyof typeof ui] ?? null,
  });
  const storage = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("localStorage", storage);
  await import("../src/main");

  const latest = () => render.mock.calls[render.mock.calls.length - 1][0];
  const initial = latest();
  expect(ui.reviewMoves.hidden).toBe(true);
  frames[0](0);
  frames[1](600);
  frames[2](1200);
  const end = latest();
  const summary = ui.runSummary.textContent;
  expect(end.status).toBe("gameover");
  expect(ui.reviewMoves.hidden).toBe(false);
  storage.setItem.mockClear();

  ui.reviewMoves.dispatchEvent(new Event("click"));
  expect(ui.reviewPanel.hidden).toBe(false);
  expect(ui.reviewMove.focus).toHaveBeenCalledOnce();
  expect([ui.reviewMove.min, ui.reviewMove.max, ui.reviewMove.value]).toEqual(["1", "10", "10"]);
  expect(ui.reviewCaption.textContent).toMatch(/Before move 10 of 10 .*right .*Collision/);
  expect(summary).toContain("Collision with the right wall from column 20, row 11");
  expect(ui.reviewCaption.textContent).toContain("Collision with the right wall from column 20, row 11");
  expect(latest().snake[0].x).toBe(19);
  ui.reviewMove.value = "1";
  ui.reviewMove.dispatchEvent(new Event("input"));
  expect(latest()).toBe(initial);
  expect(ui.reviewCaption.textContent).toContain("column 12, row 11");
  expect(ui.reviewMove.setAttribute).toHaveBeenCalledWith("aria-valuetext", ui.reviewCaption.textContent);

  canvas.dispatchEvent(new Event("contextlost"));
  expect(ui.reviewMove.disabled).toBe(true);
  ui.reviewMove.value = "4";
  ui.reviewMove.dispatchEvent(new Event("input"));
  canvas.dispatchEvent(new Event("contextrestored"));
  expect(ui.reviewMove.value).toBe("1");
  expect(latest()).toBe(initial);
  ui.reviewPanel.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  expect(latest()).toBe(end);
  expect(ui.reviewPanel.hidden).toBe(true);
  expect(ui.reviewMoves.focus).toHaveBeenCalledOnce();
  expect(ui.runSummary.textContent).toBe(summary);
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(frames).toHaveLength(3);

  ui.reviewMoves.dispatchEvent(new Event("click"));
  ui.resume.dispatchEvent(new Event("click"));
  expect(ui.reviewPanel.hidden).toBe(true);
  expect(ui.reviewMoves.hidden).toBe(true);
  expect(latest().status).toBe("playing");
  expect(frames).toHaveLength(4);
  expect(summary).not.toContain("previous finish");
  frames[3](2000);
  frames[4](2600);
  frames[5](3200);
  expect(latest().status).toBe("gameover");
  expect(ui.runSummary.textContent).toBe(summary + " · Change from previous finish: 0 food, 0 s");
  expect(storage.setItem).not.toHaveBeenCalled();
});
