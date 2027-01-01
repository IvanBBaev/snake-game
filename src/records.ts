import { BOARD_SIZES, DEFAULT_SIZE_ID, INITIAL_SNAKE_LENGTH } from "./boards";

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

function read(key: string): string | null | undefined {
  try {
    return localStorage.getItem(key);
  } catch {
    // An unreadable key could hold a higher score. Never overwrite it.
    return undefined;
  }
}

function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// Each point occupies one more cell. A corrupt score above a cleared board
// would otherwise be unbeatable and could overwrite a real record on retry.
const clearedScores = new Map(BOARD_SIZES.map(({ id, width, height }) =>
  [id, width * height - INITIAL_SNAKE_LENGTH] as const,
));

function possibleScore(score: number, key?: string): boolean {
  if (!Number.isSafeInteger(score) || score <= 0) return false;
  if (!key) return true; // The legacy best has no board information.
  const board = key.split(".")[2];
  const cleared = clearedScores.get(board === "daily" ? DEFAULT_SIZE_ID : board);
  return cleared === undefined || score <= cleared;
}

function scoreOf(value: string | null | undefined, key?: string): number {
  // Check the stored digits first. Number can round a fractional score to
  // an integer that a later retry would write over a real best.
  if (value == null || !/^\d+$/.test(value)) return 0;
  const score = Number(value);
  return possibleScore(score, key) ? score : 0;
}

export function createRecords() {
  const scores = new Map<string, number>();
  // Only a best earned locally and not yet saved survives a fresh insertion.
  // A retry for an overwritten record belongs to the old key instead.
  const pending = new Map<string, "score" | "replacement">();
  // A missing key after back/forward navigation means a removal only if
  // a score was previously on disk. A first failed save has no key yet.
  const persistedKeys = new Set<string>();
  let speed = speedFor(read("snake.speed") ?? null);

  function scoreKey(boardId: string, dailyId?: string, speedId = speed.id): string {
    return dailyId
      ? `snake.bestScore.daily.${dailyId}`
      : `snake.bestScore.${boardId}.${speedId}`;
  }

  // The comparison may see a changed score before the storage event. Reconcile
  // it without changing speed or writing, just as on a back/forward visit.
  function display(key: string): string {
    const { best, unavailable } = observe(key);
    if (!best) return unavailable ? "Unavailable" : "—";
    return String(best) + (pending.has(key) ? " (tab only)" : "");
  }

  function forget(key: string): void {
    scores.delete(key);
    pending.delete(key);
    persistedKeys.delete(key);
  }

  function readRecord(key: string): string | null | undefined {
    const saved = read(key);
    if (saved === null && persistedKeys.has(key)) forget(key);
    if (saved != null) persistedKeys.add(key);
    return saved;
  }

  function observe(key: string, value?: string | null, oldValue?: string | null) {
    // A write proves the key existed even if it was removed again before
    // this event arrived. Let the current read detect that removal.
    if (value === null) forget(key);
    else if (value !== undefined) persistedKeys.add(key);
    const saved = readRecord(key);
    const stored = scoreOf(saved, key);
    const currentWrite = value != null && (saved === value || saved === undefined);
    // A matching insertion after a missed removal also supersedes a
    // previously saved best, even if the table already saw the lower value.
    const origin = pending.get(key);
    if (currentWrite && oldValue === null && origin !== "score" &&
        (saved === value || origin === "replacement")) {
      scores.delete(key);
      pending.delete(key);
    }
    // Two tabs may both read the old score before either writes. A later
    // lower write leaves the best known score in memory only. Reconcile
    // inactive boards too, without writing in response to a storage event.
    const notified = saved === null ? 0 : scoreOf(value, key);
    // A replacement may be our only notice of the previous high score.
    // Ignore its old value on removal or if the replacement is already stale.
    const replaced = currentWrite ? scoreOf(oldValue, key) : 0;
    const cached = scores.get(key) ?? 0;
    const best = Math.max(cached, notified, stored, replaced);
    if (stored >= best) pending.delete(key);
    // A replacement may be lower or unreadable as a score. If reads are
    // blocked, offer a retry for either write. A removal or a failed read
    // alone is no reason to write the score back.
    else if (saved != null || (value != null && notified < best) || pending.has(key)) {
      const local = best === cached && origin === "score";
      pending.set(key, local ? "score" : "replacement");
    }
    // Do not retain a new empty key for every day shown in the table.
    if (best || scores.has(key)) scores.set(key, best);
    return { best, unavailable: saved === undefined };
  }

  function recordScore(key: string, score: number): number {
    // A score can change in another tab before its storage event arrives.
    const stored = readRecord(key);
    const persisted = scoreOf(stored, key);
    const best = Math.max(scores.get(key) ?? 0, persisted);
    const next = score > best && possibleScore(score, key) ? score : best;
    // The next point or board change can arrive before a storage event.
    // Repair a lower score only when the key still exists and is readable.
    const regressed = stored != null && persisted < best;
    if (next > best || pending.has(key) || regressed) {
      if (persisted >= next || (stored !== undefined && write(key, String(next)))) {
        persistedKeys.add(key);
        pending.delete(key);
      } else if (score === next || !pending.has(key)) {
        // A failed repair of a stored best is not a new local score.
        pending.set(key, score === next ? "score" : "replacement");
      }
    }
    scores.set(key, next);
    return next;
  }

  return {
    compare(boardId: string): string[] {
      return SPEEDS.map(({ id }) => display(scoreKey(boardId, undefined, id)));
    },
    dailyBest(day: string): string {
      return display(scoreKey("", day));
    },
    cachedBest(boardId: string, dailyId?: string): number {
      return scores.get(scoreKey(boardId, dailyId)) ?? 0;
    },
    get speed() {
      return speed;
    },
    setSpeed(id: string): void {
      speed = speedFor(id);
      write("snake.speed", speed.id);
    },
    // The old record carries no board or speed information.
    get previousBest(): number {
      return scoreOf(read("snake.bestScore"));
    },
    unsaved(boardId: string, dailyId?: string): boolean {
      return pending.has(scoreKey(boardId, dailyId));
    },
    get pendingCount() {
      return pending.size;
    },
    record(boardId: string, score: number, dailyId?: string): number {
      return recordScore(scoreKey(boardId, dailyId), score);
    },
    retryAll(boardId: string, dailyId?: string): number {
      // Include dates outside the recent list and every speed used in this tab.
      const current = scoreKey(boardId, dailyId);
      for (const key of pending.keys()) {
        if (key !== current) recordScore(key, 0);
      }
      return recordScore(current, 0);
    },
    // A cached page can miss storage events. Refresh every visited board
    // without saving, resetting the current speed or resuming play.
    revisit(boardId: string, dailyId?: string): number {
      const current = scoreKey(boardId, dailyId);
      for (const key of [...scores.keys()]) {
        if (key !== current) observe(key);
      }
      return observe(current).best;
    },
    // Never echo a storage event back to storage or change this tab's speed.
    refresh(
      boardId: string,
      dailyId: string | undefined,
      key: string | null,
      value: string | null,
      comparisonDays?: Iterable<string>,
      oldValue?: string | null,
    ): number | undefined {
      const current = scoreKey(boardId, dailyId);
      if (key === null) {
        scores.clear();
        pending.clear();
        persistedKeys.clear();
      } else if (key !== current && !scores.has(key)) {
        // Empty comparison cells have no cache entry. A first score may
        // already have been overwritten by a lower one before its event.
        if (!comparisonDays || value === null || (!scoreOf(value, key) && !scoreOf(oldValue, key))) {
          return undefined;
        }
        const standard = BOARD_SIZES.some((board) =>
          SPEEDS.some((speed) => key === scoreKey(board.id, undefined, speed.id)),
        );
        if (!standard && ![...comparisonDays].some((day) => key === scoreKey("", day))) return undefined;
      }
      const changed = key ?? current;
      const { best } = observe(changed, value, oldValue);
      return changed === current ? best : undefined;
    },
  };
}
