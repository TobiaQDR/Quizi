# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Quizi is a self-hosted Kahoot alternative: a Windows app that runs on the host's PC while players join by link or QR code, also from outside the WLAN through a Cloudflare Quick Tunnel. UI texts, code comments and docs are in German (informal "du").

## Commands

Node 24 or newer. There is no lint script.

| Command | Purpose |
|---|---|
| `npm run check` | Type check (the only static check) |
| `npm test` | Vitest |
| `npx vitest run tests/game.test.ts -t "Podest"` | Single file / single test |
| `npm run tools` | Downloads cloudflared and Inno Setup (both pinned by SHA-256) plus licence texts into `tools/` |
| `npm run build` | Both frontends and the server into `dist/` |
| `npm start` | Runs `dist/server.cjs` |
| `npm run package` | tools + build + `release/Quizi-Setup.exe`; Windows x64 only |
| `node scripts/e2e.ts [screenshot-dir]` | Full game in real Edge, in both display modes |
| `node scripts/e2e-types.ts`, `e2e-stats.ts`, `e2e-search.ts`, `e2e-app.ts`, `e2e-wlan.ts` | Typed answers, pins, polls, word clouds and slides; statistics after the podium; image search with mocked services; app window, quitting and `.quiz` files; fallback from tunnel to WLAN |
| `npm run loadtest -- --local` | 50 simulated players; without `--local` through the real tunnel |

- There is no dev server. The e2e scripts, the load test and `npm start` all run `dist/`, so run `npm run build` after every change.
- Scripts run directly with `node file.ts`. That requires erasable TypeScript only (no enums or parameter properties) and `.ts` extensions in imports.
- The e2e scripts select elements by German UI text and labels, so changing a text means changing them too.
- Raise `version` in `package.json` before building an installer to hand out.
- After editing `AVATARS` in `shared/avatars.ts` run `node scripts/avatars.ts`; after editing `web/common/icon.svg` run `node scripts/icon.ts`.

Environment variables for isolated runs: `QUIZI_DATA`, `QUIZI_PORT` (the player port is the next one), `QUIZI_NO_OPEN`, `QUIZI_NO_TUNNEL`, `QUIZI_CLOUDFLARED`, `QUIZI_APP` (app window mode, quits after the last window closes). The user's own Quizi may be running on 3000/3001, so use another port and data folder for tests.

## Architecture

### Two servers, one trust boundary

`server/index.ts` starts two Express + Socket.IO servers in one process:

- **Host, port 3000**, bound to 127.0.0.1 and checking `Host` and `Origin`: library, editor, game control, `/api`. Serves `web/host`.
- **Player, port 3001**, reachable through the tunnel and optionally the WLAN: joining and answering only. Serves `web/player`.

Tunnel requests reach the server as local requests, so an IP check protects nothing. Host functions must never be added to the player server.

### Game state

`server/game.ts` holds the single running game in memory as a state machine:

`lobby → [slide] → [media] → intro → answering → reveal → leaderboard → … → podium`

`media` only occurs for questions with `mediaFirst`. A question of type `slide` is a single `slide` phase without scoring; it keeps its place in `questionIndex` but is left out of `questionNumber`/`questionCount`. `poll` and `cloud` count as questions but are not scored either (`isScored()` in `types.ts`): they produce no player result, keep the streak and go straight on without a leaderboard. If nothing scored follows, the leaderboard is skipped and the rank withheld so they do not spoil the podium. After each change the server pushes a complete state, and the clients just render it:

- `hostState()` contains everything.
- `playerState()` is filtered per player and is where secrets are kept. Solutions are absent before `reveal`, question text and media only go out in `full` mode (`classic` phones show coloured tiles), text is withheld during `media`, and the rank is withheld after the last scored question so phones do not spoil the podium.

Other points that span files:

- Host actions carry the phase and question index the host saw, so double clicks and late events are ignored.
- Players get question media under random per-question tokens (`/media/:token`), never under the real file name.
- Players' own avatar pictures exist only in `Game`'s memory and disappear with the game.
- `playable()` strips leftovers of other question types (choices, accepted answers, pin areas) before a game starts. A `pin` question sends its image to phones even in `classic` mode, because players tap on it; the correct area only ever goes to the host.
- Points are pure functions in `server/scoring.ts`; the rules are described in the README.

`shared/types.ts` defines all socket messages and states. `shared/schema.ts` holds the zod schemas, from which the quiz types are inferred. The quiz schema is deliberately lenient because the editor autosaves unfinished questions; whether a quiz can be played is decided by `questionProblems()` in `types.ts`. `types.ts` may import `schema.ts` only as types, otherwise zod ends up in the player bundle; shared constants such as `MAX_TYPED` therefore live in `types.ts`.

A new question type touches: the enum in `schema.ts`; `TYPE_NAMES`, `playable()`, `questionProblems()` and `isScored()` in `types.ts`; `scoreAnswer()`; `toOriginal()`, `reveal()` and `solution()` in `game.ts`; `kahootImport.ts`; an icon of the same name in `web/common/ui.tsx`; `withType()` and `Canvas` in `Editor.tsx`; `QuestionStage` in `Play.tsx`; `answerKey()`, `single()` and `findMistake()` in `stats.ts`; `Answers.tsx`; `scripts/e2e-types.ts`. Older versions cannot open quizzes that use it.

### Award ceremony timing

`shared/ceremony.ts` computes when each bar stops. `web/host/Podium.tsx` (animation), `web/host/ceremonySound.ts` (WebAudio, generated without audio files) and `web/player/App.tsx` (delay before showing the own rank) all depend on it. The total length must depend only on the number of players, because that is all a phone knows.

### Statistics after the ceremony

`finishQuestion()` records a `Round` per played question (skipped questions and slides are not recorded). `server/stats.ts` turns the rounds into `stats`, which is only part of the state in `podium`: the host gets everything (cached, since comparing all pairs of players is not free), a phone only its own values. `web/host/recapPages.ts` decides which pages a game yields and drops those without a clear statement (everyone tied, a single player); each page has a level, compared with the size chosen in the lobby (`RecapSize`; `none` withholds `stats` from phones too); `Recap.tsx` renders them. Paging is local to the host window, there is no server phase for it. Only the content (`recap-page`) slides between pages, the coloured background cross-fades. `recapSound.ts` generates the endless background music bar by bar (WebAudio, no audio files); `startMusic()` in `sounds.ts` is the shared channel that the mute button controls.

### Storage

Quizzes are plain files in `%APPDATA%\Quizi\quizzes\<id>\` (`quiz.json` + `media\`), separate from the program. A `.quiz` export is a ZIP of that folder. `settings.json` holds the Pixabay and KLIPY keys and must never be exported or packaged. Throw `UserError` (in `server/storage.ts`) for messages the user may see; any other error becomes a generic text.

### Frontends

`web/host` and `web/player` are separate React apps built by separate Vite configs; `web/common` is shared.

- Motion goes through `web/common/motion.ts`: `smoothly()` wraps state changes in a View Transition and queues them. The easing curves exist both there and as `--glide`/`--spring` in `base.css`. Answer tiles must be tappable immediately, so entering `answering` skips the transition.
- `web/common/Youtube.tsx` hides video titles by making the iframe taller than its clipped 16:9 box and covering it whenever the video is not playing. The box must stay exactly 16:9, otherwise the title bar becomes visible.
- The editor never scrolls as a page. The question list stays on the left at every width and only the canvas scrolls; answers switch to one column by container query. Up to 900 px wide the settings `aside` is a popover that slides in; above that CSS shows the same closed popover as the third column.
- CSS is global per app: class names must be unique, and short ones are taken (`.top` is the host header, `.bar` the player header and the podium columns).

### External services

- KLIPY forbids storing or proxying its GIFs, so a quiz stores only the URL (`kind: 'gif'`) and every device loads it directly. Pixabay images are downloaded through the server.
- The Kahoot import uses an unofficial API; unsupported question types are skipped and reported to the user.

### Installer

`scripts/package.ts` bundles `node.exe`, `dist/`, cloudflared and licence texts, compiles the launcher `installer/Start.cs` with the .NET Framework `csc.exe`, and builds the setup with Inno Setup (`installer/setup.iss`, per-user install). Third-party assets added to the app need their licence text added there.

## Design conventions

- Light and dark theme: all colours are variables in `base.css`, switched by `data-theme` on `<html>` (`web/common/theme.ts`, plus an inline script in both `index.html` against flashing). Never write `#fff` or `--ink` out of habit: surfaces are `--canvas`, text on yellow or white is `--night`, backgrounds under white text are `--good-fill`/`--bad-fill`, text on `--ink` is `--on-ink`.
- Minimal and colourful, without explanatory texts in the UI. No Kahoot logo, name or music.
- Host screens must fit without scrolling on a projector, and also work over a user-supplied background picture (`.photo` in `web/host/style.css`). Player input of any length must fit too; `Cloud.tsx` and `Typed` in `Play.tsx` shrink their text for that.
