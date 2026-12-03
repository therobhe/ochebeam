# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Self-hosted darts tournament app (X01, round robin) with live displays on TVs on the home network. **Everything in the repo is English**: identifiers, comments, UI text, error messages, tests and docs.

## Source of truth
- `claude/Technische-Spezifikation.md` is binding; if anything conflicts, the spec wins. The `claude/` folder is excluded via `.gitignore` — changes to it never end up in a commit (it is private and stays in German; "spec N" references in the code point to its sections).
- `README.md` describes operation and usage (tournament day, configuration, rules) and the WebSocket protocol.
- `ui-templates/` holds the original layouts (`control.html`, `livescore.html`, `lounge.html`, `results.html`); binding map in spec section 15.

## Rules
- Node.js ≥ 20. **Only `express` + `ws`** as runtime dependencies — no other packages, no cloud/paid services. Tests use the built-in `node:test`. The only dev dependency is `@yao-pkg/pkg` for the release binaries.
- `USER-GUIDE.md` is for non-technical users (download, first start, camera, TVs) and ships in every release zip — keep it free of jargon and update it when the setup page or the first-start flow changes.
- `/control` is the **only** page that writes game state. The displays (`/livescore`, `/lounge`, `/table`, `/results`) are "dumb": they only render the STATE they receive and never send anything. Everything calculated (averages, checkouts, standings) comes from the server. The setup page `/` only writes the camera URLs (`POST /api/config`).
- **Offline:** no CDNs or external resources in `public/` (fonts in `shared/fonts/`, QR library in `shared/vendor/`; enforced by `test/compat.test.js`).
- **UNDO** and the **finish darts prompt** are mandatory.
- Commit after every completed change with a green `npm test`.

## Commands
```bash
npm start                                   # server; port from config.json, override with: PORT=4000 STATE_FILE=/path/state.json npm start
npm test                                    # all tests (node --test, auto-discovers test/*.test.js)
node --test test/x01.test.js                # one test file
node --test --test-name-pattern="Bull"      # filter tests by name
npm run cmd -- ENTER_VISIT '{"matchId":"m1","sum":140}'   # send one command to the running server (--full = whole STATE)
curl localhost:3000/api/state               # current client STATE as JSON
NO_BROWSER=1 npm start                      # don't open the setup page in the browser
npm run build                               # pkg binaries for all targets → dist/ (Node 24 base, --no-bytecode for cross builds)
npm run release                             # build + one zip per platform (scripts/release.sh; CI: .github/workflows/release.yml on tag v*)
```
`node --test test/` (a directory as argument) does not work from Node 22 on — use files or `--test-name-pattern`. No build step for development (pkg is only for releases), no linter.

## Architecture

**Data flow:** `/control` sends `{ type, payload }` over `ws://…/ws?role=control` → `server/index.js` → `commands.applyCommand(state, command)` → `state.json` (atomic: tmp + rename) → broadcast `{ type: 'STATE', state: toClientState(state) }` to **all** clients. Errors: `EngineError` → `{ type: 'ERROR' }` to the sender only; other exceptions are logged and reported generically.

- **Write access:** only connections with `role=control` **and** from the server machine itself (loopback or one of its own interface addresses, `isOwnAddress` in `platform.js`), unless `allowRemoteControl: true` is set in `config.json`. `/control` opened on another device is rejected. If a browser sends an `Origin`, it must match the `Host` (without `allowRemoteControl`, its hostname must also be a localhost name or an own IP literal) — protection against foreign websites and DNS rebinding (`isTrustedOrigin`). `POST /api/config` uses the same check (`mayWrite`).
- **Config & data directory:** `config.json` and `state.json` live in `dataDir()` (`platform.js`): `process.cwd()`, or next to the executable in the pkg build (`process.pkg`), where the code and `public/` are a read-only snapshot. A missing `config.json` is created from `DEFAULT_SERVER_CONFIG` (`config.js`; `config.default.json` must match it, tested). The camera URLs are part of the broadcast STATE (`clientState()` in `index.js`, not `toClientState`), so `/lounge` swaps cameras live.
- **Startup:** `main()` opens the setup page on the first LAN IPv4 in the default browser (`openBrowser`; skip with `NO_BROWSER=1`).
- **Atomic commands:** `applyCommand` works on `structuredClone(state)`; handlers mutate the draft, and only on success does it become the new state. `standings` are recomputed after **every** command (derived, never edited).
- **The engine (`server/engine/`) is pure, without I/O.** The match functions in `tournament.js` (`startMatch`, `enterVisit`, `confirmCheckout`, `undo`) return a new match copy and throw `EngineError` before anything is changed.
- **Finish flow:** reaching 0 only sets `currentLeg.pendingFinish`; only `CONFIRM_CHECKOUT {dartsUsed}` records the visit, legs and average and creates the next leg or ends the match.
- **UNDO always reverts exactly one step:** pending finish → last visit → (with an empty leg or a finished match) the finish of the previous leg including the leg change/match end. For this, `match.legs` keeps the completed legs on the server.

**Extensions of the spec's data model (section 7):** `match.legs`, `currentLeg.pendingFinish`, `match.round` (round from `roundRobin`), `config.name` (tournament name, default "Darts Championship"), `standings[].average` (tournament average over all throws including the match in progress, `null` without throws), `phase: 'finished'` (all matches over).
- **The phase is derived:** after every command `applyCommand` sets `phase = tournamentPhase(...)` (like `standings`), so undoing the last finish leads back to `'running'`. Match commands check `requireStarted` (running **or** finished), setup commands `requireSetup`. Frontends distinguish `phase === 'setup'` vs. started, not `=== 'running'`.
- `toClientState` (in `state.js`) adds only for the broadcast: `match.averageA/B`, `currentLeg.checkoutA/B`, `currentLeg.pendingFinish.minDarts`; `match.legs` is **not** sent.
- **Migration:** `normalize()` in `state.js` fills in missing fields of older `state.json` files on load (e.g. `round` from the pairing order, default name) and recomputes `standings`. Give new persisted fields a fallback there so running tournaments stay loadable.

**Frontends (`public/`):** vanilla HTML/CSS/JS, **classic ES2015 scripts** (no modules, no `?.`/`??`, no newer APIs) — they run on older TV browsers. Shared code hangs off global objects:
- `setup/` → the start page `/` (served by `app.get('/')`): addresses + QR codes (`shared/vendor/qrcode.js`) of all pages, camera input with test/save. Talks to the server via XHR only (`GET`/`POST /api/config`), no WebSocket.
- `shared/ws-client.js` → `DartsWS.connect({ role, onState, onError, onStatus })` with auto-reconnect; shows/hides `#offline`. Watchdog: the server sends `{ type: 'HEARTBEAT' }` every 15 s; if nothing arrives for 40 s (`STALE_MS`), the connection is replaced (TVs otherwise keep a dead socket OPEN after standby). Anything that reads server messages itself (e.g. `scripts/send.js`) must ignore `HEARTBEAT`.
- `shared/render.js` → `DartsRender`: all bindings/formatting shared by several pages (`sideView`, `places` with shared places, `renderStandingsRows`, `renderMatchList` by round, `renderCheckout` with `dartLabel` — the engine notation stays `D25`, the display says "Bull"), plus `create180Detector` (detects new 180s by comparing with the previous STATE).
- `shared/effects.js` → `DartsEffects.show180` and `showResults(visible)`: when `phase === 'finished'`, `/livescore` and `/lounge` lay `/results` over the page as a full-screen iframe (markup/rendering exist only once, in `public/results/`; `resultsView` in `render.js`); `shared/styles.css` → design variables and shared components (`.standings`, `.matches`, `.max180`); pages only set sizes.
- Change shared tables/lists in `render.js`/`styles.css` first, don't duplicate them per page.
- **CSS compatibility:** no `inset:` (enforced by `test/compat.test.js` — older TV browsers ignore it), and in new code spacing via `margin` instead of flex `gap`.
- TV pages are built in viewport units (overscan-safe). `/table` also adjusts font size and column count by measurement so everything fits without scrolling (`fitFont`/`fitMatches` in `table.js`) — don't estimate. `/results` likewise: all heights are `calc(X*var(--rs))`, and `fit()` in `results.js` shrinks `--rs`.
- `/control` only holds input UI state; the `awaiting` pattern clears input fields only when the next STATE arrives (on ERROR the input stays).

**Tests:** `render.js` is a browser script and is loaded in the tests via a `node:vm` sandbox (`{ window: {} }`). `test/server.test.js` starts a real server on port 0 with a temporary `state.json` and talks to it via `ws`.
