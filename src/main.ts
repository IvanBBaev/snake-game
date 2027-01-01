import { BOARD_SIZES, DEFAULT_SIZE_ID, INITIAL_SNAKE_LENGTH, type BoardSize } from "./boards";
import { dailyBoard, recentBoards } from "./daily";
import { createRecords, SPEEDS, tickInterval } from "./records";
import { createRun, createRunComparison, formatDuration } from "./run";
import { createMoveReview, describeMove, describeNextMove } from "./review";
import { attachSwipes } from "./swipe";
import { attachInput, attachTurnButtons, preventHeldActivation } from "./input";
import { createRenderer } from "./renderer";
import { SKINS, DEFAULT_SKIN_ID, getSkin } from "./skins";
import type { Direction, GameConfig } from "./types";
import type { Skin } from "./skins";

const SKIN_KEY = "snake.skin";
const SIZE_KEY = "snake.size";
const PAUSE_AFTER_MS = 1_000;

function getBoardSize(id: string): BoardSize {
  return BOARD_SIZES.find((s) => s.id === id) ?? BOARD_SIZES[1];
}

function configFor(size: BoardSize): Partial<GameConfig> {
  return { width: size.width, height: size.height, initialSnakeLength: INITIAL_SNAKE_LENGTH };
}

function loadSizeId(): string {
  try {
    return localStorage.getItem(SIZE_KEY) ?? DEFAULT_SIZE_ID;
  } catch {
    return DEFAULT_SIZE_ID;
  }
}

function saveSizeId(id: string): void {
  try {
    localStorage.setItem(SIZE_KEY, id);
  } catch {
    /* ignore storage failures */
  }
}

function populateSizeSelect(select: HTMLSelectElement, currentId: string): void {
  for (const size of BOARD_SIZES) {
    const option = document.createElement("option");
    option.value = size.id;
    option.textContent = size.name;
    if (size.id === currentId) option.selected = true;
    select.appendChild(option);
  }
}

function loadSkinId(): string {
  try {
    return localStorage.getItem(SKIN_KEY) ?? DEFAULT_SKIN_ID;
  } catch {
    return DEFAULT_SKIN_ID;
  }
}

function saveSkinId(id: string): void {
  try {
    localStorage.setItem(SKIN_KEY, id);
  } catch {
    /* ignore storage failures */
  }
}

function applySkinChrome(skin: Skin): void {
  document.documentElement.style.setProperty("--accent", skin.accent);
  const canvas = document.getElementById("game");
  if (canvas) {
    canvas.style.background = skin.background;
    canvas.style.borderColor = skin.grid;
  }
}

function populateSkinSelect(select: HTMLSelectElement, currentId: string): void {
  for (const skin of SKINS) {
    const option = document.createElement("option");
    option.value = skin.id;
    option.textContent = skin.name;
    if (skin.id === currentId) option.selected = true;
    select.appendChild(option);
  }
}

function main(): void {
  const canvas = document.getElementById("game") as HTMLCanvasElement | null;
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const skinSelect = document.getElementById("skin") as HTMLSelectElement | null;
  const sizeSelect = document.getElementById("size") as HTMLSelectElement | null;
  if (!canvas) throw new Error("Canvas #game not found");

  const renderer = createRenderer(canvas);
  let boardAvailable = true;
  const pauseButton = document.getElementById("pause");
  const resume = document.getElementById("resume") as HTMLButtonElement | null;
  const replay = document.getElementById("replay") as HTMLButtonElement | null;
  const startOver = document.getElementById("startOver");
  const hint = document.getElementById("hint");
  const report = document.getElementById("runSummary");
  const compareFinish = createRunComparison();
  let priorResult = "";
  const defaultHint = hint?.textContent ?? "";

  let days: ReturnType<typeof recentBoards> = [];
  let daily: (typeof days)[number] | undefined;
  let boardSize = getBoardSize(loadSizeId());
  const run = createRun(configFor(boardSize), PAUSE_AFTER_MS);
  let nextFrame: number | undefined;
  // The initial draw, Resume and Restart all start a fresh waiting period,
  // even if the browser stalls before delivering the first animation frame.
  let lastCallbackAt = performance.now();
  let lastFrameAt = lastCallbackAt;
  function beginFrameWait(): void {
    lastCallbackAt = performance.now();
    lastFrameAt = lastCallbackAt;
  }
  const cancelSwipe = attachSwipes(
    canvas,
    document.getElementById("swipe") as HTMLSelectElement | null,
    canSteer,
    run.move,
  );
  function turn(direction: Direction): void {
    // A gesture begun before this command cannot steer on a later release.
    cancelSwipe();
    if (canSteer()) run.move(direction);
  }
  const turns = document.getElementById("turns") as HTMLFieldSetElement | null;
  if (turns) attachTurnButtons(turns, canvas, turn);
  const records = createRecords();
  let shownScore = -1;
  const previous = document.getElementById("previous");
  function showPrevious(): void {
    if (!previous) return;
    const best = daily ? 0 : records.previousBest;
    previous.hidden = best === 0;
    previous.textContent = best ? `Previous best across all boards: ${best}` : "";
  }
  showPrevious();
  let skin = getSkin(loadSkinId());
  const review = createMoveReview(run, paintBoard);

  applySkinChrome(skin);

  if (skinSelect) {
    populateSkinSelect(skinSelect, skin.id);
    skinSelect.addEventListener("change", () => {
      skin = getSkin(skinSelect.value);
      saveSkinId(skin.id);
      applySkinChrome(skin);
      paintBoard();
      // Return focus to the game so arrow keys keep working.
      skinSelect.blur();
    });
  }

  const unsaved = document.getElementById("unsavedRecord");
  const retryRecord = document.getElementById("retryRecord");
  preventHeldActivation(retryRecord);
  const comparison = document.getElementById("scores") as HTMLDetailsElement | null;
  const comparisonHeading = comparison?.querySelector("summary") ?? null;
  preventHeldActivation(comparisonHeading);
  let comparisonDay: string | undefined;
  let comparisonBoard: string | undefined;
  const dailyCells = new Map<string, Element>();
  const dayChoices = new Map<string, HTMLButtonElement>();
  const standardCells = new Map<string, HTMLButtonElement[]>();
  function renderComparison(week = recentBoards(new Date())): void {
    function row(name: string, values: string[], header = false): HTMLTableRowElement {
      const tr = document.createElement("tr");
      const label = document.createElement("th");
      label.scope = header ? "col" : "row";
      label.textContent = name;
      tr.appendChild(label);
      for (const value of values) {
        const cell = document.createElement(header ? "th" : "td");
        if (header) cell.scope = "col";
        cell.textContent = value;
        tr.appendChild(cell);
      }
      return tr;
    }
    // Keep focus on the same board when another tab updates a score.
    if (!standardCells.size) {
      document.getElementById("standardHeading")?.replaceChildren(
        row("Board", SPEEDS.map((speed) => speed.name), true),
      );
      document.getElementById("standardScores")?.replaceChildren(...BOARD_SIZES.map((size) => {
        const tr = row(size.name, SPEEDS.map(() => ""));
        const buttons = SPEEDS.map((speed, index) => {
          const button = document.createElement("button");
          button.type = "button";
          preventHeldActivation(button);
          button.addEventListener("click", () => chooseStandard(size, speed.id));
          tr.children[index + 1].appendChild(button);
          return button;
        });
        standardCells.set(size.id, buttons);
        return tr;
      }));
    }
    for (const size of BOARD_SIZES) {
      const values = records.compare(size.id);
      standardCells.get(size.id)?.forEach((button, index) => {
        const speed = SPEEDS[index];
        const current = !daily && boardSize.id === size.id && records.speed.id === speed.id;
        const best = values[index] === "—" ? "No score" : `Best: ${values[index]}`;
        button.textContent = current ? `${values[index]} · Current` : values[index];
        button.disabled = !boardAvailable || current;
        button.setAttribute("aria-label", `${current ? "Current" : "Choose"} ${size.name}, ${speed.name}. ${best}`);
      });
    }
    // Other tabs can update a score while a player is using a row button.
    // Keep the existing buttons, including focus, until the available days change.
    if (comparisonDay === week[0].id && comparisonBoard === daily?.id) {
      for (const [id, cell] of dailyCells) cell.textContent = records.dailyBest(id);
      for (const button of dayChoices.values()) button.disabled = !boardAvailable;
      return;
    }
    // A midnight refresh moves every date down one row. Follow the date
    // itself so a keyboard activation cannot open yesterday's neighbour.
    const focusedDay = [...dayChoices].find(([, button]) => button === document.activeElement)?.[0];
    comparisonDay = week[0].id;
    comparisonBoard = daily?.id;
    dailyCells.clear();
    dayChoices.clear();
    document.getElementById("dailyScores")?.replaceChildren(...week.map(({ id }) => {
      const current = daily?.id === id;
      const tr = row(id, [records.dailyBest(id), current ? "Current" : ""]);
      dailyCells.set(id, tr.children[1]);
      if (!current) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Choose";
        button.disabled = !boardAvailable;
        button.setAttribute("aria-label", `Choose daily board for ${id}`);
        preventHeldActivation(button);
        button.addEventListener("click", () => chooseFromScores(id));
        tr.children[2].appendChild(button);
        dayChoices.set(id, button);
      }
      return tr;
    }));
    if (focusedDay) {
      const target = dayChoices.get(focusedDay) ?? comparisonHeading;
      target?.focus({ preventScroll: true });
    }
  }
  // Two quick activations can coalesce into one closed toggle before the
  // next frame. The closing click still sees the open table.
  comparisonHeading?.addEventListener("click", () => {
    if (comparison?.open) pause();
  });
  comparison?.addEventListener("keydown", (event) => {
    if (!comparison?.open || event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    // Closing before the queued toggle must still pause the original run.
    pause();
    comparison.open = false;
    comparisonHeading?.focus();
  });
  comparison?.addEventListener("toggle", () => {
    if (!comparison?.open) return;
    pause();
    showScores();
  });

  function showScores(afterRetry = false, week?: ReturnType<typeof recentBoards>): void {
    // The table may be the first reader to notice another tab's changes.
    // Render it before the retry count and the current board's best.
    if (comparison?.open) renderComparison(week);
    const best = records.cachedBest(boardSize.id, daily?.id);
    // A clear in another tab removes the record, not this run's score.
    if (bestEl) bestEl.textContent = String(Math.max(best, run.state.score));
    const count = records.pendingCount;
    // Another tab can resolve the last pending record while the button
    // has keyboard focus. Check before hiding it resets focus to the body.
    const returnFocus = unsaved && !unsaved.hidden && count === 0 &&
      (afterRetry || (retryRecord && document.activeElement === retryRecord));
    if (unsaved) unsaved.hidden = count === 0;
    const message = document.getElementById("pendingScores");
    if (message) {
      message.textContent = count
        ? `${count} best score${count === 1 ? "" : "s"} saved in this tab only.`
        : "";
    }
    if (returnFocus) {
      const target = !boardAvailable || comparison?.open ? comparisonHeading
        : run.state.status === "playing" ? canvas : resume;
      target?.focus({ preventScroll: true });
    }
  }

  retryRecord?.addEventListener("click", () => {
    if (!records.pendingCount) return;
    records.retryAll(boardSize.id, daily?.id);
    showScores(true);
  });

  function draw(): void {
    const { state } = run;
    if (state.score !== shownScore) {
      shownScore = state.score;
      if (scoreEl) scoreEl.textContent = String(state.score);
      records.record(boardSize.id, state.score, daily?.id);
      showScores();
    }
    if (report) {
      const summary = run.summary;
      if (summary) {
        const final = run.review();
        const outcome = summary.won ? "Board cleared"
          : final ? "Game over · " + describeMove(final.before, final.outcome) : "Game over";
        report.hidden = false;
        report.textContent = `${outcome} · Food collected: ${summary.food} · Survival time: ${formatDuration(summary.activeMs)}${priorResult}`;
      } else if (state.status === "paused" && boardAvailable) {
        report.hidden = false;
        report.textContent = `Food collected: ${state.score} · Survival time: ${formatDuration(run.elapsedMs)}`
          + ` · ${intervalFor(state.score)} ms per move · Next move: ${describeNextMove(state)}`;
      } else if (!report.hidden) {
        report.hidden = true;
        report.textContent = "";
      }
    }
    const paused = state.status === "paused";
    const playing = state.status === "playing";
    if (!playing) cancelSwipe();
    if (turns && turns.disabled === playing) turns.disabled = !playing;
    if (pauseButton) pauseButton.hidden = !playing;
    if (startOver) startOver.hidden = !paused || Boolean(daily) || !boardAvailable;
    if (resume) {
      resume.hidden = playing;
      resume.disabled = !boardAvailable;
      if (!resume.hidden) resume.textContent = paused ? "Resume" : "Restart";
    }
    paintBoard();
    scheduleFrame();
  }

  function paintBoard(): void {
    const snapshot = review(boardAvailable);
    const message = !boardAvailable
      ? "The board is unavailable. Waiting for the display to recover."
      : snapshot ? "Drag the slider or use the arrow keys to review moves. Escape returns to the result."
      : run.state.status === "paused" ? "Paused. Press Space or Enter to resume." : defaultHint;
    if (hint && hint.textContent !== message) hint.textContent = message;
    if (boardAvailable) renderer.render(snapshot ?? run.state, skin);
  }

  function scheduleFrame(): void {
    if (boardAvailable && run.state.status === "playing" && nextFrame === undefined) {
      nextFrame = requestAnimationFrame(frame);
    }
  }

  function intervalFor(score: number): number {
    return tickInterval(daily?.speed ?? records.speed, score);
  }

  // Input and frames can both arrive before a pending blur or visibility event.
  function ensureActive(): boolean {
    if (!boardAvailable || run.state.status !== "playing") return false;
    // A native details element can open between two frames. Its toggle
    // notification may arrive after the next key or animation callback.
    if (document.hidden || !document.hasFocus()) pauseForBackground();
    else if (comparison?.open) pause();
    else return true;
    return false;
  }

  // Input can wake the page before the first post-sleep frame. Do not let
  // it replace the queued turn or restart the board before frame() pauses.
  function pauseIfOverdue(at = performance.now(), since = lastFrameAt): boolean {
    if (run.state.status !== "playing" || at - since < PAUSE_AFTER_MS) return false;
    pause();
    offerResumeOnReplay();
    return true;
  }

  function canSteer(): boolean {
    return ensureActive() && !pauseIfOverdue();
  }

  function frame(now: number): void {
    nextFrame = undefined;
    if (!ensureActive()) return;
    const at = performance.now();
    if (pauseIfOverdue(at, lastCallbackAt)) return;
    // A busy frame can start well before its callback runs. Check input
    // against the timestamp used by the simulation. Keep callback gaps
    // separate so a constant delivery delay never triggers an early pause.
    if (Number.isFinite(now)) {
      // The first frame can be timestamped before Resume or Restart. Never
      // count that part of the previous frame towards the new run's first tick.
      now = Math.max(lastFrameAt, now);
      lastFrameAt = Math.min(now, at);
    }
    lastCallbackAt = at;
    const before = run.state;
    run.frame(now, intervalFor);
    // Compare once per finish. A restored display may repaint it many times.
    const result = run.summary;
    if (result) {
      priorResult = compareFinish(result, boardSize.id, records.speed.id, daily?.id);
    }
    // Between steps the board is identical. Keep measuring time without
    // repainting all the cells at the display refresh rate.
    if (before === run.state) scheduleFrame();
    else {
      draw();
      if (run.state.status === "paused") offerResumeOnReplay();
    }
  }

  function pause(): void {
    if (run.state.status !== "playing") return;
    if (nextFrame !== undefined) cancelAnimationFrame(nextFrame);
    nextFrame = undefined;
    run.pause();
    draw();
  }

  // Keep the next Space or Enter from discarding a newly paused daily run.
  function offerResumeOnReplay(): void {
    if (daily && replay && boardAvailable && !comparison?.open && document.activeElement === replay) {
      resume?.focus({ preventScroll: true });
    }
  }

  // A tab switch can leave the destructive Replay action focused. Remember
  // only the pause it caused, never a button selected while already paused.
  let pausedOnReplay: typeof run.state | undefined;
  function pauseForBackground(): void {
    if (run.state.status !== "playing") return;
    pause();
    if (daily && replay && document.activeElement === replay) pausedOnReplay = run.state;
  }

  function returnToPage(): void {
    refreshDays();
    if (!pausedOnReplay || document.hidden || !document.hasFocus()) return;
    const samePause = pausedOnReplay === run.state;
    pausedOnReplay = undefined;
    if (samePause) offerResumeOnReplay();
  }

  function resumeOrRestart(): void {
    if (!boardAvailable || document.hidden || !document.hasFocus() || run.state.status === "playing") return;
    if (comparison?.open) comparison.open = false;
    beginFrameWait();
    run.resumeOrRestart();
    draw();
  }

  window.addEventListener("storage", (event) => {
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch {
      return; // Local storage access was revoked.
    }
    // Older tabs can still update the original, unscoped score. It never
    // belongs to a particular size, speed or daily board.
    if (event.key === null || event.key === "snake.bestScore") showPrevious();
    // A storage event can arrive before the first toggle or midnight refresh.
    // Reconcile and render the same local dates, independent of the old rows.
    const week = comparison?.open ? recentBoards(new Date()) : undefined;
    const best = records.refresh(
      boardSize.id, daily?.id, event.key, event.newValue, week?.map(({ id }) => id), event.oldValue,
    );
    if (best !== undefined || event.key?.startsWith("snake.bestScore.")) showScores(false, week);
  });
  canvas.addEventListener("contextlost", () => {
    if (!boardAvailable) return;
    boardAvailable = false;
    syncBoardSelectors();
    showScores();
    // Leave default restoration enabled. Keep the run in memory, even
    // when the canvas was already paused or displaying a final score.
    if (run.state.status === "playing") pause();
    else draw();
  });
  canvas.addEventListener("contextrestored", () => {
    if (boardAvailable) return;
    boardAvailable = true;
    syncBoardSelectors();
    showScores();
    draw();
  });
  window.addEventListener("blur", pauseForBackground);
  window.addEventListener("pagehide", pauseForBackground);
  // A rotation can keep the tab focused while changing the coordinate
  // system under a held swipe. A resize alone need not interrupt play.
  window.screen?.orientation?.addEventListener("change", () => {
    if (!ensureActive()) return;
    pause();
    offerResumeOnReplay();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseForBackground();
    else returnToPage();
  });
  // P can arrive with Replay focused. The next Space or Enter should
  // continue this run instead of activating Replay and discarding it.
  function pauseByPlayer(): void {
    if (!ensureActive()) return;
    pause();
    resume?.focus({ preventScroll: true });
  }
  preventHeldActivation(pauseButton);
  preventHeldActivation(resume);
  pauseButton?.addEventListener("click", pauseByPlayer);
  resume?.addEventListener("click", () => {
    resumeOrRestart();
    if (run.state.status === "playing") canvas.focus({ preventScroll: true });
  });
  attachInput(window, {
    onDirection: turn,
    onRestart: resumeOrRestart,
    onPause: pauseByPlayer,
    isPlaying: () => run.state.status === "playing",
  });

  function restartBoard(startPaused = false): void {
    shownScore = -1;
    beginFrameWait();
    cancelSwipe();
    run.changeBoard(daily?.create ?? configFor(boardSize));
    if (startPaused || comparison?.open || !boardAvailable || document.hidden || !document.hasFocus()) run.pause();
    draw();
  }

  // A queued choice can arrive before blur. Check before persisting settings
  // or replacing the run, since pausing the new board cannot restore the old one.
  function canReplaceBoard(): boolean {
    if (!boardAvailable) return false;
    if (!document.hidden && document.hasFocus()) return !pauseIfOverdue();
    pauseForBackground();
    return false;
  }

  const speedSelect = document.getElementById("speed") as HTMLSelectElement | null;
  if (speedSelect) {
    for (const speed of SPEEDS) {
      const option = document.createElement("option");
      option.value = speed.id;
      option.textContent = speed.name;
      option.selected = records.speed.id === speed.id;
      speedSelect.appendChild(option);
    }
    speedSelect.addEventListener("change", () => {
      if (!canReplaceBoard() || daily) return syncBoardSelectors();
      const selected = SPEEDS.find((speed) => speed.id === speedSelect.value);
      if (!selected) return syncBoardSelectors();
      if (selected.id === records.speed.id) return;
      records.setSpeed(selected.id);
      restartBoard();
      speedSelect.blur();
    });
  }

  if (sizeSelect) {
    populateSizeSelect(sizeSelect, boardSize.id);
    sizeSelect.addEventListener("change", () => {
      if (!canReplaceBoard() || daily) return syncBoardSelectors();
      const selected = BOARD_SIZES.find((size) => size.id === sizeSelect.value);
      if (!selected) return syncBoardSelectors();
      if (selected.id === boardSize.id) return;
      boardSize = selected;
      saveSizeId(boardSize.id);
      restartBoard();
      // Return focus to the game so arrow keys keep working.
      sizeSelect.blur();
    });
  }

  const mode = document.getElementById("mode") as HTMLSelectElement | null;
  const date = document.getElementById("dailyDate");
  const chooser = document.getElementById("dailyChooser");
  const daySelect = document.getElementById("dailyBoard") as HTMLSelectElement | null;
  function showDay(): void {
    if (daySelect) {
      const options = days.map((day) => new Option(day.id, day.id));
      // A suspended tab may hold a run older than the current week.
      if (daily && !days.some((day) => day.id === daily?.id)) {
        options.push(new Option(`${daily.id} (current)`, daily.id));
      }
      daySelect.replaceChildren(...options);
      if (daily) daySelect.value = daily.id;
    }
    if (!date) return;
    date.hidden = !daily;
    date.textContent = daily ? `Daily board · ${daily.id}` : "";
  }
  function refreshDays(): void {
    if (!daily && !comparison?.open) return;
    const today = new Date();
    const id = dailyBoard(today).id;
    if (daily && days[0]?.id !== id) {
      days = recentBoards(today);
      showDay();
    }
    if (comparison?.open && comparisonDay !== id) showScores();
  }
  window.addEventListener("focus", returnToPage);
  window.addEventListener("pageshow", (event) => {
    returnToPage();
    if (!event.persisted) return;
    showPrevious();
    records.revisit(boardSize.id, daily?.id);
    showScores();
  });
  daySelect?.addEventListener("focus", refreshDays);
  daySelect?.addEventListener("change", () => {
    if (!canReplaceBoard() || !daily) return syncBoardSelectors();
    // A native picker may stay open past midnight without another focus
    // event. Keep the requested date, not the index of its old option.
    const requested = daySelect.value;
    refreshDays();
    const selected = days.find((entry) => entry.id === requested);
    if (!selected || selected.id === daily.id) return syncBoardSelectors();
    daily = selected;
    showDay();
    restartBoard();
    canvas.focus({ preventScroll: true });
  });
  // Restoration can reset a select before its queued change arrives.
  // Only a valid, different choice should replace the current run.
  function syncBoardSelectors(): void {
    if (mode) {
      mode.disabled = !boardAvailable;
      mode.value = daily ? "daily" : "standard";
    }
    if (sizeSelect) {
      sizeSelect.disabled = !boardAvailable || Boolean(daily);
      sizeSelect.value = daily?.board.id ?? boardSize.id;
    }
    if (speedSelect) {
      speedSelect.disabled = !boardAvailable || Boolean(daily);
      speedSelect.value = daily?.speed.id ?? records.speed.id;
    }
    if (daySelect) {
      daySelect.disabled = !boardAvailable;
      if (daily) daySelect.value = daily.id;
    }
    if (replay) replay.disabled = !boardAvailable;
  }
  function applyMode(startPaused: boolean): void {
    if (chooser) chooser.hidden = !daily;
    if (replay) replay.hidden = !daily;
    showDay();
    syncBoardSelectors();
    showPrevious();
    restartBoard(startPaused);
  }
  const focusBoardStart = (): void => {
    if (resume && !resume.disabled) resume.focus();
    else canvas.focus();
  };
  function chooseStandard(size: BoardSize, speedId: string): void {
    if (!mode || !comparison?.open || !canReplaceBoard()) return;
    if (!daily && boardSize.id === size.id && records.speed.id === speedId) return;
    comparison.open = false;
    days = [];
    daily = undefined;
    mode.value = "standard";
    if (boardSize.id !== size.id) {
      boardSize = size;
      saveSizeId(size.id);
    }
    if (records.speed.id !== speedId) records.setSpeed(speedId);
    applyMode(true);
    focusBoardStart();
  }
  function chooseFromScores(id: string): void {
    if (!mode || !comparison?.open || daily?.id === id || !canReplaceBoard()) return;
    // A row can age out while the table is open. Never substitute another date.
    const week = recentBoards(new Date());
    const selected = week.find((board) => board.id === id);
    if (!selected) {
      comparisonHeading?.focus();
      showScores();
      return;
    }
    comparison.open = false;
    days = week;
    daily = selected;
    mode.value = "daily";
    applyMode(true);
    focusBoardStart();
  }
  if (mode) {
    mode.value = "standard";
    mode.addEventListener("change", () => {
      if (!canReplaceBoard()) return syncBoardSelectors();
      if (mode.value !== "standard" && mode.value !== "daily") return syncBoardSelectors();
      if (mode.value === (daily ? "daily" : "standard")) return;
      days = mode.value === "daily" ? recentBoards(new Date()) : [];
      daily = days[0];
      applyMode(false);
      mode.blur();
    });
  }
  preventHeldActivation(startOver);
  startOver?.addEventListener("click", () => {
    if (daily || run.state.status !== "paused" || !canReplaceBoard()) return;
    restartBoard(true);
    focusBoardStart();
  });
  preventHeldActivation(replay);
  replay?.addEventListener("click", () => {
    if (!daily || !canReplaceBoard()) return;
    restartBoard();
    replay.blur();
  });

  if (document.hidden || !document.hasFocus()) run.pause();
  draw();
}

main();
