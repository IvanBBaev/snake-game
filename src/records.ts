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

function scoreOf(value: string | null | undefined): number {
  const score = Number(value);
  return Number.isSafeInteger(score) && score > 0 ? score : 0;
}

export function createRecords() {
  const scores = new Map<string, number>();
  const pending = new Set<string>();
  // A missing key after back/forward navigation means a removal only if
  // a score was previously on disk. A first failed save has no key yet.
  const persistedKeys = new Set<string>();
  let speed = speedFor(read("snake.speed") ?? null);

  function scoreKey(boardId: string, dailyId?: string, speedId = speed.id): string {
    return dailyId
      ? `snake.bestScore.daily.${dailyId}`
      : `snake.bestScore.${boardId}.${speedId}`;
  }

  // Opening the comparison must not change speed or retry pending writes.
  function display(key: string): string {
    const saved = read(key);
    if (saved === null && persistedKeys.has(key)) return "—";
    // The table may see another tab's first save before its event arrives.
    if (saved != null && pending.has(key)) persistedKeys.add(key);
    const persisted = scoreOf(saved);
    const score = Math.max(persisted, scores.get(key) ?? 0);
    if (!score) return saved === undefined ? "Unavailable" : "—";
    const tabOnly = score > persisted && (pending.has(key) || saved != null);
    return String(score) + (tabOnly ? " (tab only)" : "");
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

  function observe(key: string, value?: string | null): number {
    if (value === null) forget(key);
    const saved = readRecord(key);
    // A write event proves the key existed even if the current read failed.
    if (saved === undefined && value != null) persistedKeys.add(key);
    const stored = scoreOf(saved);
    // Two tabs may both read the old score before either writes. A later
    // lower write leaves the best known score in memory only. Reconcile
    // inactive boards too, without writing in response to a storage event.
    const notified = saved === null ? 0 : scoreOf(value);
    const best = Math.max(scores.get(key) ?? 0, notified, stored);
    if (stored >= best) pending.delete(key);
    else if (saved != null) pending.add(key);
    scores.set(key, best);
    return best;
  }

  function recordScore(key: string, score: number): number {
    // A score can change in another tab before its storage event arrives.
    const stored = readRecord(key);
    const persisted = scoreOf(stored);
    const best = Math.max(scores.get(key) ?? 0, persisted);
    const next = Number.isSafeInteger(score) && score > best ? score : best;
    // The next point or board change can arrive before a storage event.
    // Repair a lower score only when the key still exists and is readable.
    const regressed = stored != null && persisted < best;
    if (next > best || pending.has(key) || regressed) {
      if (persisted >= next || (stored !== undefined && write(key, String(next)))) {
        persistedKeys.add(key);
        pending.delete(key);
      } else {
        pending.add(key);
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
      for (const key of pending) {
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
      return observe(current);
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
        pending.clear();
        persistedKeys.clear();
      } else if (key !== current && !scores.has(key)) {
        return undefined;
      }
      const changed = key ?? current;
      const best = observe(changed, value);
      return changed === current ? best : undefined;
    },
  };
}
