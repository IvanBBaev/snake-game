export const SPEEDS = [
  { id: "relaxed", name: "Relaxed", interval: 160 },
  { id: "normal", name: "Normal", interval: 120 },
  { id: "fast", name: "Fast", interval: 90 },
] as const;

export type Speed = (typeof SPEEDS)[number];

export function speedFor(id: string | null): Speed {
  return SPEEDS.find((speed) => speed.id === id) ?? SPEEDS[1];
}

export function tickInterval(speed: Speed, score: number): number {
  return Math.max(60, speed.interval - Math.floor(score / 5) * 6);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The in-memory record still survives board and speed changes.
  }
}

function scoreOf(value: string | null): number {
  const score = Number(value);
  return Number.isSafeInteger(score) && score > 0 ? score : 0;
}

export function createRecords() {
  const scores = new Map<string, number>();
  let speed = speedFor(read("snake.speed"));

  function scoreKey(boardId: string, dailyId?: string): string {
    return dailyId
      ? `snake.bestScore.daily.${dailyId}`
      : `snake.bestScore.${boardId}.${speed.id}`;
  }

  return {
    get speed() {
      return speed;
    },
    setSpeed(id: string): void {
      speed = speedFor(id);
      write("snake.speed", speed.id);
    },
    // The old record carries no board or speed information.
    previousBest: scoreOf(read("snake.bestScore")),
    record(boardId: string, score: number, dailyId?: string): number {
      const key = scoreKey(boardId, dailyId);
      // A score can change in another tab before its storage event arrives.
      const best = Math.max(scores.get(key) ?? 0, scoreOf(read(key)));
      const next = Number.isSafeInteger(score) && score > best ? score : best;
      if (next !== best) write(key, String(next));
      scores.set(key, next);
      return next;
    },
    // Never echo a storage event back to storage or change this tab's speed.
    refresh(
      boardId: string,
      dailyId: string | undefined,
      key: string | null,
      value: string | null,
    ): number | undefined {
      const current = scoreKey(boardId, dailyId);
      if (key === null) {
        scores.clear();
      } else {
        if (value === null) scores.delete(key);
        if (key !== current) return undefined;
      }
      const best = Math.max(scores.get(current) ?? 0, scoreOf(value), scoreOf(read(current)));
      scores.set(current, best);
      return best;
    },
  };
}
