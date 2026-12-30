import { BOARD_SIZES, DEFAULT_SIZE_ID, INITIAL_SNAKE_LENGTH } from "./boards";
import { speedFor } from "./records";
import type { GameConfig, RandomFn } from "./types";

// The seed is a calendar date. Mix adjacent dates before picking the first cell.
function dailyRandom(seed: number): RandomFn {
  let value = seed;
  function next(): number {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  }
  next();
  next();
  return next;
}

/** Pin the local day when the player joins, including for replays after midnight. */
export function dailyBoard(date: Date) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  const board = BOARD_SIZES.find((size) => size.id === DEFAULT_SIZE_ID)!;
  return {
    id: `${year}-${pad(month)}-${pad(day)}`,
    board,
    speed: speedFor("normal"),
    create(): Partial<GameConfig> {
      return {
        width: board.width,
        height: board.height,
        initialSnakeLength: INITIAL_SNAKE_LENGTH,
        random: dailyRandom(year * 10000 + month * 100 + day),
      };
    },
  };
}

/** Calendar days, not 24-hour offsets. Some local days change length. */
export function recentBoards(today: Date) {
  return Array.from({ length: 7 }, (_, offset) =>
    dailyBoard(new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset, 12)),
  );
}
