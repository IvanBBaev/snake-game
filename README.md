# Snake

<!-- badges:start -->
| [![node](https://img.shields.io/badge/node-%3E%3D18-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org) | [![license](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE) | [![CI](https://img.shields.io/github/actions/workflow/status/IvanBBaev/snake-game/deploy.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/IvanBBaev/snake-game/actions/workflows/deploy.yml) | [![last commit](https://img.shields.io/github/last-commit/IvanBBaev/snake-game?style=flat-square&logo=git&logoColor=white&label=last-commit)](https://github.com/IvanBBaev/snake-game/commits/main) | [![built with TypeScript](https://img.shields.io/badge/built%20with-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org) |
| :--: | :--: | :--: | :--: | :--: |
<!-- badges:end -->


Classic Snake game built with **TypeScript**, **HTML5 Canvas** and **Vite**.
Game logic is fully decoupled from rendering, so it is unit-testable without a DOM.

**▶ Play:** https://ivanbbaev.github.io/snake-game/

## Getting started

Requires **Node 18+** (`.nvmrc` pins 22 — run `nvm use` if you use nvm).

```bash
npm install
npm run dev      # start the Vite dev server (open the printed URL)
npm run build    # type-check + production build into dist/
npm run preview  # serve the production build
npm test         # run the Vitest suite
```

## How to play

- **Move** with the four direction buttons below the board, the arrow keys,
  **WASD** or a swipe. Tap a direction once per turn. The buttons are disabled
  while paused and after the game ends. For swipes, choose a minimum
  distance of 12, 24 or 48 pixels. Only a completed swipe turns the snake.
  A direction key or button cancels any swipe still in progress.
  Holding a key cannot override a later turn. During play, arrows, WASD
  and P still work when a direction button, **Pause**, **Replay daily
  board** or **Try saving all** has focus. Enter and Space activate the
  focused button once.
- **Pause** with **P** or the Pause button. Pressing P again keeps the board paused.
  Focus moves to **Resume** so the next Space or Enter continues the same run.
  Check the food collected, active time and current milliseconds per move
  without ending the run. A lower number means a faster snake.
  The pause summary shows where the next move will take you, including a
  turn queued just before pausing. It flags food and warns if the move
  would hit a wall or the snake's body.
- **Resume** with **Space**, **Enter**, or the Resume button. Leaving the tab or
  window pauses the run until you choose to continue. A key press or
  swipe that arrives after focus is lost cannot steer the resumed game.
  When the browser reports a screen rotation, the game pauses and drops
  the unfinished swipe. Resizing the window alone keeps the game running.
  A gap of a second or more between frames, such as waking a laptop, also pauses the game
  before the snake moves. A turn, swipe release or board change that arrives
  before the first frame after that gap leaves the run paused with its
  previous turn intact. This also applies while waiting for the first
  frame after starting, resuming or restarting a game. The gap does not
  count towards survival time.
  If the browser loses the drawing surface, play also stops. Board changes
  and replay are unavailable until it returns, including from the score table.
  Resume explicitly from the same position. Between moves the game
  keeps time without repainting the same board.
- After a loss or a cleared board, review the food collected and survival time
  in minutes, seconds and tenths. The clock stops while the game is paused.
- On a paused standard board, choose **Start over** to discard the current run.
  The new board keeps the same size, speed and best score. Press **Resume** to play.
- **Restart** with **Space** or **Enter** after game over.
- Eat the food to grow and score. Avoid the walls and your own tail.
  Every fifth piece speeds up the next move by 6 ms, down to 60 ms per move.
  The timing stays the same when several moves fall in one animation frame.
- A 180° reverse turn is ignored, so you can't instantly fold onto yourself.
- Changing **Board** or **Speed** starts a fresh game. The **Best** score belongs
  to that combination. Each speed gets faster every five points.
  If a board, speed, mode or date selection arrives after the tab loses focus,
  the game pauses and keeps the current run and settings. Selecting the
  current board, speed, mode or day again also keeps your progress.
  A higher best on the same board updates in other open tabs, even while paused.
  Returning with Back or Forward also refreshes visited boards, including
  records removed while the page was suspended. Your run stays paused.
- Choose one of six **skins**. The browser remembers the settings and best scores
  locally. An older score without a board or speed appears separately
  in Standard mode. Updating or clearing it in an older tab also updates
  that label without assigning the score to any individual board.
  If a new best cannot be saved, it stays in this tab. Choose **Try saving all**
  before closing the tab to retry every pending board, speed and daily date,
  including dates outside the recent list. A higher score from another tab wins.
  Only scores that still need saving remain in the count. If simultaneous
  saves leave a lower record in storage, the higher score is marked **tab only**
  for retry. A replacement notice can also recover a higher score this tab
  missed while the comparison was closed or storage was unavailable.
  If another tab replaces a best score with an invalid value while
  storage is unreadable, you can retry once access returns. The game checks
  for a higher score first. Removing a score or clearing storage discards
  that pending record. If the tab missed a removal, a confirmed new entry
  for that board replaces the old saved best. A score earned here that
  could not be saved still qualifies for retry.
- Open **Compare best scores** to see all nine size and speed combinations
  and the last seven daily records. The dates follow your local calendar when
  you return to the tab, including in Standard mode. Keyboard focus follows
  the chosen date after midnight. If it leaves the list, focus returns to
  the comparison heading. Opening the tables pauses a live run.
  **Escape** closes the tables and returns to their heading with the run
  paused. **Resume** closes them and continues play. Choose a score in the
  standard table to set that size and speed, or **Choose** in the daily
  table to open that date. Both replace the current run, focus **Resume**
  and wait for you to start. The current board is marked and cannot be
  reset from its score. Scores marked **tab only**
  are still waiting to be saved.

## Review a finished run

Choose **Review moves** after a collision or a win. The slider starts at the
final move. Use the arrow keys or drag to see the position just before each of
the last 32 moves, the direction taken and the outcome. The time shown is when
the move took place. Columns start at 1 on the left and rows at 1 at the top.
The result shows the wall and last safe cell, or the body cell hit. The slider
announces the destination for each move, including food and the final bite.
Press **Escape** on the slider or choose **Back to result**
to see the final board. The score and food sequence stay unchanged.
The review stays in this tab until you restart, change boards or reload.

After two consecutive finishes at the same size and speed, the summary also
shows the change in food and survival time. Daily runs compare only with the
same date. A pause or abandoned run does not count as a finish. Only the last
result is kept for comparison in this tab. Reloading clears it.

## Daily board

Choose **Daily** to play the same 20×20 board at normal speed for your local calendar day.
**Replay daily board** resets the food sequence. Repeating the same moves yields the
same placements because food is picked from the currently free cells. Pausing keeps the
sequence. If a replay click arrives after the tab loses focus, the current attempt
stays paused with its position and time intact. **Choose day** starts a fresh
attempt on any of the seven most recent local dates. If you leave the tab
during play with **Replay daily board** focused, focus moves to **Resume**
when you return unless you have selected another control. A rotation or a gap
between frames that pauses play with **Replay daily board** focused also moves
focus to **Resume**. After midnight the list
refreshes when you return to the tab
or use the day picker. If the picker was open at midnight, choosing a date
that just left the list keeps the current board. The run keeps its date, food sequence and
score, even after more than a week. Pick a different date to switch boards.
Each date has its own best score. **Standard**
restores your board and speed.
No account or network request is needed.

## Deployment

Pushing to `main` triggers [the Pages workflow](.github/workflows/deploy.yml),
which type-checks, tests, builds, and publishes `dist/` to GitHub Pages. The Vite
`base` is set to `/snake-game/` to match the repo name.

## Project structure

```
src/
  main.ts      # entry point: wires logic + renderer + input, runs the loop
  game.ts      # pure, deterministic game logic (no DOM)
  run.ts       # active time, pause, resume and restart
  daily.ts     # local date and repeatable food sequence
  renderer.ts  # draws GameState to the canvas (never mutates state)
  input.ts     # keyboard events -> direction / restart commands
  swipe.ts     # pointer gestures and distance setting
  records.ts   # speed presets and best scores by board and speed
  skins.ts     # selectable color themes
  types.ts     # shared types
tests/
  game.test.ts # unit tests for the pure logic
```

## Architecture

`game.ts` exposes a pure, deterministic core:

- `createGame(config)` → initial `GameState`
- `tick(state)` → next `GameState` (immutable; returns a new object)
- `setDirection(state, dir)` → `GameState` with the turn queued for the next tick
- `spawnFood(width, height, snake, random)` → a free cell, never on the snake

Randomness is injected (a `RandomFn` passed via config), so food spawns are
reproducible in tests. The renderer and input layer never own game state.

## Support

This game is built and maintained in my own time. If you enjoyed it, please
consider supporting further tinkering — every tip is genuinely appreciated.

- **[GitHub Sponsors](https://github.com/sponsors/IvanBBaev)** — one-off or
  recurring, with no platform fee taken out (the preferred option).
- **[Ko-fi](https://ko-fi.com/ivanbbaev)** — quick one-off support; it also
  accepts **PayPal**, so it's the fallback for anyone without a GitHub account.
- **[Donate (Donatree)](https://donatr.ee/ivanbbaev/)** — a no-account donation
  page (card, PayPal and more) for a one-off tip.

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?style=flat-square&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/IvanBBaev)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support-ff5e5b?style=flat-square&logo=kofi&logoColor=white)](https://ko-fi.com/ivanbbaev)
[![Donate via Donatree](https://img.shields.io/badge/Donate-Donatree-22c55e?style=flat-square&logo=liberapay&logoColor=white)](https://donatr.ee/ivanbbaev/)
