import { INITIAL_SNAKE_LENGTH } from "./boards";
import type {
  Direction,
  GameConfig,
  GameState,
  Point,
  RandomFn,
} from "./types";

const DEFAULT_CONFIG: GameConfig = {
  width: 20,
  height: 20,
  initialSnakeLength: INITIAL_SNAKE_LENGTH,
  tickIntervalMs: 120,
  random: Math.random,
};

const DELTAS: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE: Record<Direction, Direction> = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
};

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function occupies(snake: readonly Point[], p: Point): boolean {
  return snake.some((s) => samePoint(s, p));
}

/**
 * Pick a food cell uniformly from the free cells, using the provided random
 * function. Never lands on the snake. Returns null when the board is full.
 */
export function spawnFood(
  width: number,
  height: number,
  snake: readonly Point[],
  random: RandomFn,
): Point | null {
  // Keep the row-major rank used by seeded replays, with one random draw
  // even when a single square is free. Do not retry random occupied cells.
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    return null;
  }
  const occupied = new Uint8Array(width * height);
  let free = occupied.length;
  for (const { x, y } of snake) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= width || y < 0 || y >= height) continue;
    const index = y * width + x;
    if (occupied[index]) continue;
    occupied[index] = 1;
    free--;
  }
  if (free === 0) return null;
  let rank = Math.floor(random() * free);
  for (let index = 0; index < occupied.length; index++) {
    if (occupied[index]) continue;
    if (rank === 0) return { x: index % width, y: Math.floor(index / width) };
    rank--;
  }
  return null;
}

export function createGame(config: Partial<GameConfig> = {}): GameState {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const { width, height, initialSnakeLength, random } = cfg;

  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);

  // Head first, body trailing to the left; moving right.
  const snake: Point[] = [];
  for (let i = 0; i < initialSnakeLength; i++) {
    snake.push({ x: cx - i, y: cy });
  }

  const food = spawnFood(width, height, snake, random);

  return {
    width,
    height,
    snake,
    direction: "right",
    nextDirection: "right",
    food,
    score: 0,
    status: food === null ? "won" : "playing",
    random,
  };
}

/**
 * Queue a direction change for the next tick. A 180° reversal of the committed
 * direction is ignored so the snake can't instantly fold onto itself. The
 * change is queued (not applied now) so two quick turns in one frame can't
 * combine into a reversal.
 */
export function setDirection(state: GameState, dir: Direction): GameState {
  if (state.status !== "playing") return state;
  if (dir === OPPOSITE[state.direction]) return state;
  if (dir === state.nextDirection) return state;
  return { ...state, nextDirection: dir };
}

/** Destination of the queued move, or null when it crosses a wall.
 * Reviewing a recorded position must never sample the food generator. */
export function moveTarget(state: GameState): Point | null {
  const head = state.snake[0];
  const delta = DELTAS[state.nextDirection];
  const x = head.x + delta.x;
  const y = head.y + delta.y;
  return x < 0 || y < 0 || x >= state.width || y >= state.height ? null : { x, y };
}

/** Resolve the queued move without advancing the board or drawing the next food. */
export function inspectMove(state: GameState) {
  const target = moveTarget(state);
  const eating = target !== null && state.food !== null && samePoint(target, state.food);

  // When not eating, the tail vacates its cell this step, so moving into it is
  // allowed. When eating, the whole body stays put.
  const body = eating ? state.snake : state.snake.slice(0, -1);
  return { target, eating, body, hitsBody: target !== null && occupies(body, target) };
}

/** Advance the game by one step. Pure: returns a new state. */
export function tick(state: GameState): GameState {
  if (state.status !== "playing") return state;
  const direction = state.nextDirection;
  const { target: newHead, eating, body, hitsBody } = inspectMove(state);
  if (!newHead || hitsBody) {
    return { ...state, direction, status: "gameover" };
  }

  const newSnake: Point[] = [newHead, ...body];

  if (!eating) {
    return { ...state, snake: newSnake, direction };
  }

  const food = spawnFood(state.width, state.height, newSnake, state.random);
  return {
    ...state,
    snake: newSnake,
    direction,
    food,
    score: state.score + 1,
    status: food === null ? "won" : "playing",
  };
}
