import { describe, expect, it } from "vitest";
import { BOARD_SIZES } from "../src/boards";
import { createRun } from "../src/run";
import { describeNextMove } from "../src/review";
import { attachInput } from "../src/input";

describe.each(BOARD_SIZES)("rapid input on $id", ({ width, height }) => {
  const x = Math.floor(width / 2);
  const y = Math.floor(height / 2);
  const setup = () => createRun({ width, height, random: () => 0 });

  it("previews the accepted turn and takes that step on resume", () => {
    const run = setup();
    run.frame(0, 120);
    run.frame(110, 120);
    run.move("up");
    run.move("left"); // Illegal reversal of the committed direction.
    run.pause();
    run.move("down");
    expect(describeNextMove(run.state)).toBe(`up to column ${x + 1}, row ${y}`);
    run.resumeOrRestart();
    run.frame(200, 120);
    run.frame(320, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y - 1 });
  });

  it("rejects a reversal even when a perpendicular turn is queued", () => {
    const run = setup();
    run.frame(0, 120);
    run.move("up");
    run.move("up");
    run.move("left");
    run.frame(120, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y - 1 });
    run.move("left");
    run.move("down");
    run.frame(240, 120);
    expect(run.state.snake[0]).toEqual({ x: x - 1, y: y - 1 });
    expect(run.state.status).toBe("playing");
  });

  it("keeps keyboard steering on the turn pad without intercepting native clicks", () => {
    const run = setup();
    let enabled = true;
    const restart = () => { throw new Error("a focused button owns Enter and Space"); };
    const control = { matches: (selector: string) => enabled && selector === "#turns button:enabled" };
    const page = Object.assign(new EventTarget(), { closest: () => control });
    const detach = attachInput(page as unknown as Window, {
      onDirection: run.move, onRestart: restart, onPause: run.pause,
    });
    const key = (code: string, extra = {}) => {
      const event = new Event("keydown", { cancelable: true });
      page.dispatchEvent(Object.assign(event, { code, key: code }, extra));
      return event.defaultPrevented;
    };

    run.frame(0, 120);
    expect(key("ArrowUp")).toBe(true);
    expect(key("KeyS", { repeat: true })).toBe(true);
    expect(key("KeyP", { ctrlKey: true })).toBe(false);
    expect(key("Enter")).toBe(false);
    expect(key("Space")).toBe(false);
    run.frame(120, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y - 1 });
    expect(key("KeyA", { key: "\u0444" })).toBe(true);
    run.frame(240, 120);
    expect(run.state.snake[0]).toEqual({ x: x - 1, y: y - 1 });
    expect(key("KeyP")).toBe(true);
    expect(run.state.status).toBe("paused");
    enabled = false;
    expect(key("ArrowUp")).toBe(false);
    expect(key("Enter")).toBe(false);
    detach();
    enabled = true;
    expect(key("ArrowDown")).toBe(false);
  });

  it("keeps steering and pause available after a failed retry without taking over native clicks", () => {
    const run = setup();
    let focused = "#retryRecord";
    const control = {
      matches: (selector: string) => selector.startsWith("button:is(") && selector.includes(focused),
    };
    const page = Object.assign(new EventTarget(), { closest: () => control });
    const detach = attachInput(page as unknown as Window, {
      onDirection: run.move,
      onRestart: () => { throw new Error("use the focused button"); },
      onPause: run.pause,
      isPlaying: () => run.state.status === "playing",
    });
    const key = (code: string) => {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { code });
      page.dispatchEvent(event);
      return event.defaultPrevented;
    };
    run.frame(0, 120);
    expect(key("ArrowUp")).toBe(true);
    expect(key("Space")).toBe(false);
    expect(key("Enter")).toBe(false);
    run.frame(120, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y - 1 });
    focused = "#speed";
    expect(key("ArrowDown")).toBe(false);
    focused = "#replay";
    expect(key("KeyA")).toBe(true);
    run.frame(240, 120);
    expect(run.state.snake[0]).toEqual({ x: x - 1, y: y - 1 });
    focused = "#pause";
    expect(key("KeyP")).toBe(true);
    expect(run.state.status).toBe("paused");
    focused = "#retryRecord";
    expect(key("ArrowRight")).toBe(false);
    expect(key("Enter")).toBe(false);
    detach();
  });

  it("does not undo a new turn when an earlier key repeats", () => {
    const run = setup();
    const page = new EventTarget();
    const detach = attachInput(page as Window, {
      onDirection: run.move, onRestart: run.resumeOrRestart, onPause: run.pause,
    });
    const key = (code: string, value: string, repeat = false) => {
      const event = new Event("keydown", { cancelable: true });
      page.dispatchEvent(Object.assign(event, { code, key: value, repeat }));
      return event.defaultPrevented;
    };

    run.frame(0, 120);
    expect(key("ArrowRight", "ArrowRight")).toBe(true);
    expect(key("KeyW", "p")).toBe(true); // Physical movement beats a layout-specific shortcut.
    expect(key("ArrowRight", "ArrowRight", true)).toBe(true);
    run.frame(120, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y - 1 });
    key("KeyP", "p");
    key("Space", " ");
    run.frame(200, 120);
    key("", "d", true);
    run.frame(320, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y - 2 });
    expect(key("constructor", "toString")).toBe(false);
    expect(key("", "d")).toBe(true);
    run.frame(440, 120);
    expect(run.state.snake[0]).toEqual({ x: x + 1, y: y - 2 });
    detach();
    expect(key("ArrowUp", "ArrowUp")).toBe(false);
  });

  it("applies the last legal turn once per tick", () => {
    const run = setup();
    run.frame(0, 120);
    run.move("up");
    run.move("down");
    run.move("left");
    run.frame(119, 120);
    expect(run.state.snake[0]).toEqual({ x, y });
    run.frame(120, 120);
    expect(run.state.snake[0]).toEqual({ x, y: y + 1 });
  });

  it("restarts once with a fresh clock, food and direction on the same board", () => {
    const run = setup();
    run.frame(0, 120);
    run.move("up");
    run.frame(5000, 120);
    expect(run.state.status).toBe("gameover");
    run.move("left");
    run.resumeOrRestart();
    const restarted = run.state;
    expect(restarted).toMatchObject({
      width,
      height,
      direction: "right",
      nextDirection: "right",
      status: "playing",
      score: 0,
      food: { x: 0, y: 0 },
    });
    expect(restarted.snake[0]).toEqual({ x, y });
    run.frame(6000, 120);
    run.resumeOrRestart();
    run.frame(6119, 120);
    expect(run.state).toBe(restarted);
    run.frame(6120, 120);
    expect(run.state.snake[0]).toEqual({ x: x + 1, y });
  });
});
