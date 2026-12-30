import { describe, expect, it } from "vitest";
import { BOARD_SIZES } from "../src/boards";
import { createRun } from "../src/run";

describe.each(BOARD_SIZES)("rapid input on $id", ({ width, height }) => {
  const x = Math.floor(width / 2);
  const y = Math.floor(height / 2);
  const setup = () => createRun({ width, height, random: () => 0 });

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
