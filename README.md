# ochecast

A self-hosted web app for running a darts tournament on your home network: **X01, round robin**, with a scoring engine, standings and live displays on several TVs.

The server runs on one computer. TVs, phones and laptops are plain browser clients and receive every score update instantly over WebSocket. No cloud, no account, no paid services: just Node.js with `express` and `ws`.

```
             ┌─────────────── Computer (server) ────────────────┐
   Input  →  │  /control  ──commands──▶  Node server             │
             │                           engine · state.json    │
             └───────────────┬───────────────────────────────────┘
                             │ full STATE over WebSocket
         ┌───────────────────┼─────────────────────┐
         ▼                   ▼                     ▼
   /livescore           /lounge                /table
   live score     camera + score + standings  standings
                         ▲
                         └── camera feed straight from the phone (MJPEG)
```

## Pages

| URL | Purpose | Writes? |
|---|---|---|
| `/` | **Setup page** (opens by itself at startup): addresses and QR codes of all pages, camera setup with a live test | only the camera addresses |
| `/control` | **Control panel**: set up the tournament, pick matches, enter visits, undo | ✅ the only page that writes |
| `/livescore` | Large live score of the active match (remaining, legs, average, checkout) | — |
| `/lounge` | Full-screen camera feed (two cameras: board/player split screen), scoreboard block, standings as a ticker | — |
| `/table` | Standings and an overview of all matches as a separate page (TV or phone) | — |
| `/results` | **Final results** after the last match: champion and final table | — |

All displays are "dumb": they only render the game state they receive, reconnect by themselves after TV standby or Wi-Fi dropouts, and show "No connection" while disconnected. On a **180**, `/livescore` and `/lounge` show a pulsing full-screen overlay with the thrower's name for three seconds. Once the **last match is over**, `/livescore` and `/lounge` switch to the final results automatically. If the end is undone, they return to the match.

## Quick start

Requirement: **Node.js ≥ 20**.

```bash
npm install
npm start
```

On startup the server opens the **setup page** in the default browser (`http://<server-ip>:3000/`) and prints all addresses, using the first LAN IPv4 of the computer:

```
ochecast server running on port 3000
  Data:      /path/to/ochecast (config.json, state.json)
  Setup:     http://<server-ip>:3000/   <- addresses, QR codes and camera for all screens
  Control:   http://<server-ip>:3000/control
  Livescore: http://<server-ip>:3000/livescore
  …
```

`NO_BROWSER=1 npm start` skips opening the browser (handy while developing).

> **Important:** Open the control panel **on the server computer** (via the setup page, the LAN IP or `localhost`). For security reasons, commands are only accepted from the server computer itself (see [Configuration](#configuration)).

Not a developer? The [user guide](USER-GUIDE.md) explains the ready-made download that runs without Node.js.

## Configuration

`config.json` in the data directory: the directory the server is started from (`npm start`: the project directory), or the folder of the app file in the [packaged release](#releases). If it is missing, it is created with the defaults (`config.default.json`).

```json
{
  "port": 3000,
  "cameraStreamUrl": "http://<phone-ip>:8080/video",
  "playerCameraStreamUrl": "http://<player-cam-ip>:8080/video",
  "allowRemoteControl": false
}
```

| Field | Meaning |
|---|---|
| `port` | HTTP and WebSocket port. |
| `cameraStreamUrl` | **Board cam** for `/lounge`, easiest as MJPEG (e.g. from an IP webcam app on a phone). The feed goes straight from the camera to the TV, not through the server. Usually set on the **setup page**, which writes it here and sends it to the lounge right away (no restart). As long as a `<…>` placeholder is in there, the camera counts as not set up. |
| `playerCameraStreamUrl` | **Player cam** (optional), same requirements as above. If both cameras deliver a picture, the lounge shows a split screen (board cam left, player cam right). If only one does, it runs full screen; if none does, the lounge shows "Camera feed". If a camera drops out or comes back, the lounge switches automatically. |
| `allowRemoteControl` | `false` (default): only connections from the server computer itself may send commands. `true`: control from other devices on the network too, e.g. a tablet. Then anyone on the Wi-Fi can enter scores. |

Environment variables override the file: `PORT=4000` and `STATE_FILE=/path/to/state.json`. `NO_BROWSER=1` keeps the server from opening the setup page.

## On tournament day

1. **Server computer:** reserve a fixed LAN IP in your router (or use `<hostname>.local`) so the bookmarks on the TVs stay valid. Then run `npm start`; the setup page opens.
2. **Cameras:** the board cam and, optionally, the player cam must provide an MJPEG stream on the LAN (an IP camera or an IP camera app on a phone). On the setup page, enter the IP shown in the camera app (it becomes `http://<IP>:8080/video`; a full URL works too), click **Test** for a live preview and **Save**. The lounge switches over by itself.
3. **TVs:** open the addresses from the setup page once (scan the QR code or type them in), save them as the start page or a bookmark and show them in full-screen or kiosk mode. The pages are built in viewport units and are overscan-safe.
4. **Internet:** not needed. Everything, including the fonts (Anton, Hanken Grotesk, in `public/shared/fonts/`), is served by the server itself.

## Using the control panel

**Setup**
- Enter a **tournament name**. It appears on every display and in the browser tab; leave it empty for "Darts Championship".
- Choose the start score (**501 / 301 / 170**) and set the **legs per match**.
- Add players. **Double-out** can be set per player; single-out is the default. Players can be renamed or removed.
- **Start tournament** creates all pairings, split into rounds in which everyone plays at most once. After that, players and settings are fixed.

**During play**
- **Click a match** on the left (grouped by round). It is then also shown on all displays.
- For a match that hasn't started, choose **who throws first in leg 1**.
- Enter the **3-dart total** (0–180) and press **Enter**. Invalid input is flagged right away and not sent. Impossible totals such as 179 are entered anyway, with a warning.
- When a visit brings the remaining score to 0, the **finish prompt** appears: "How many darts?" with keys **1–3**. The answer only matters for the average. Impossible values are disabled (170 takes 3 darts).
- **Undo** (button, or **⌘Z / Ctrl+Z** with an empty input field) always reverts exactly one step: a pending finish, the last visit, or even a leg change or the end of a match. Press it repeatedly to go back to the start of the match.
- The **standings** are shown below the active match.
- Once the last match is over, the header reads "Tournament finished" and the displays show the **final results**. Undo still works and reopens the last match.

## Rules

- **X01:** the input is the total of the three darts of a visit. The turn passes to the opponent after every visit.
- **Bust:** scoring more than the remaining score (below 0) or, with double-out, leaving 1. The visit doesn't count, the remaining score stays and it's the opponent's turn. For the average it counts as 3 darts with 0 points.
- **Finish:** exactly 0 left. With double-out the app can't check whether the last dart was a double. **The scorer is the referee.**
- **Legs:** every match has a fixed number of legs, which are **always played in full**. With an even number, a **draw** is possible.
- **First throw:** chosen for leg 1, then strictly alternating, regardless of who won the leg.
- **3-dart average:** over the whole match, `points ÷ darts × 3`.
- **Checkout suggestion:** appears as soon as a player can check out with at most 3 darts, respecting their out rule. Fewer darts come first, then the highest first dart.
- **Standings:** win 2, draw 1, loss 0 points. Sorted by points, then leg difference, then name. Equal points and equal leg difference share a place. The **Played** column counts a player's finished matches. The **AVG** column shows a player's tournament average over all visits thrown so far, including the match in progress; it does not affect the sort order.

## New tournament

There is deliberately no reset button. For a new tournament, stop the server, delete `state.json` and start again.

The game state is saved to `state.json` after every input. If the server crashes or the computer restarts, `npm start` picks up exactly where it left off. A corrupt file is moved aside as `state.json.corrupt-<timestamp>` instead of being overwritten.

## Development

```bash
npm test          # unit and integration tests (node:test, no extra packages)
npm start         # server
npm run cmd -- <TYPE> ['<payload-json>'] [--full]   # send a single command to the running server
```

`npm run cmd` controls the server without a UI, handy for trying things out:

```bash
npm run cmd -- SETUP_TOURNAMENT '{"startScore":501,"legsPerMatch":2}'
npm run cmd -- ADD_PLAYER '{"name":"Anna","doubleOut":true}'
npm run cmd -- ADD_PLAYER '{"name":"Ben"}'
npm run cmd -- START_TOURNAMENT
npm run cmd -- SET_ACTIVE_MATCH '{"matchId":"m1"}'
npm run cmd -- START_MATCH '{"matchId":"m1"}'
npm run cmd -- ENTER_VISIT '{"matchId":"m1","sum":140}'
```

`GET /api/state` returns the current state as JSON. `GET /api/config` returns what the setup page needs (camera URLs, `allowRemoteControl`, `lanAddress`, `port`); `POST /api/config` with `{ "cameraStreamUrl"?: "…", "playerCameraStreamUrl"?: "…" }` (empty string = no camera) writes them into `config.json` and broadcasts the new STATE. It follows the same rules as `/control`: only from the server computer (unless `allowRemoteControl`) and only from pages served by this server.

### Project structure

```
server/
  index.js            Express + WebSocket, command dispatch, broadcast, persistence, setup API
  config.js           config.json: defaults, loading, saving the camera URLs
  platform.js         data directory, LAN address, opening the browser
  state.js            initial state, loading/saving state.json, client view
  commands.js         one handler per command (atomic: errors change nothing)
  engine/             pure game logic, no I/O
    x01.js            bust/finish, total validation, average
    checkout.js       checkout suggestions
    standings.js      standings
    tournament.js     pairings, leg/match flow, finish prompt, undo
public/
  control/            control panel
  livescore/          live score
  lounge/             camera + score + standings ticker
  table/              standalone standings
  results/            final results (champion + final table)
  setup/              setup page (addresses, QR codes, cameras)
  shared/             ws-client.js, render.js, effects.js, styles.css
    fonts/            Anton + Hanken Grotesk (OFL), served locally
    vendor/qrcode.js  QR code generator (Kazuhiko Arase, MIT)
scripts/send.js       CLI for npm run cmd
test/                 tests for engine, commands, server and render logic
ui-templates/         original HTML layouts of the pages
```

The frontends are vanilla HTML/CSS/JS as classic ES2015 scripts, without modules and without a build step, so they also run in older TV browsers.

### WebSocket protocol

Connection: `ws://<server>:<port>/ws?role=control` (control panel) or `?role=display` (displays).

- **Server → client:** `{ "type": "STATE", "state": … }`, the full game state, on connect and after every change. A rejected command goes back to the sender only: `{ "type": "ERROR", "message": "…" }`. Every 15 seconds there is also `{ "type": "HEARTBEAT" }`. If it stays away for 40 seconds, the pages rebuild the connection themselves, for example when a TV wakes from standby.
- **Client → server** (`/control` only): `{ "type": …, "payload": … }`
- **Write access:** only `role=control` from the server computer itself, via `localhost` or one of its own IP addresses (or from anywhere with `allowRemoteControl: true`). If the connection comes from a browser, the page must have been served by this server; another website in the same browser therefore cannot send commands.

| Command | Payload | Phase |
|---|---|---|
| `SETUP_TOURNAMENT` | `{ name?, startScore?, legsPerMatch? }` | setup |
| `ADD_PLAYER` | `{ name, doubleOut? }` | setup |
| `EDIT_PLAYER` | `{ playerId, name?, doubleOut? }` | setup |
| `REMOVE_PLAYER` | `{ playerId }` | setup |
| `START_TOURNAMENT` | `{}` | setup |
| `SET_ACTIVE_MATCH` | `{ matchId }` (`null` = none) | tournament |
| `START_MATCH` | `{ matchId, firstLegStarterId? }` | tournament |
| `ENTER_VISIT` | `{ matchId, sum }` | tournament |
| `CONFIRM_CHECKOUT` | `{ matchId, dartsUsed }` | tournament |
| `UNDO` | `{ matchId }` | tournament |

The STATE also carries the camera URLs from `config.json` (`cameraStreamUrl`, `playerCameraStreamUrl`), so `/lounge` follows a camera change without a reload. It also contains derived values so the displays don't have to calculate anything: `match.averageA/B`, `currentLeg.checkoutA/B` and `currentLeg.pendingFinish.minDarts`. The leg history `match.legs`, which the server needs for undo, is not sent. Every standings row contains `standings[].average` (tournament average, `null` without throws). Every match also carries its round `match.round` (starting at 1); older saves without this field get it on load from the order of the pairings. `phase` is `setup`, `running` or `finished`. `finished` applies as soon as all matches are over; the server re-derives it after every command, so undo gives `running` again.

## Releases

For people without Node.js there are ready-made downloads: one zip per platform with a single executable (Node.js included, built with [`@yao-pkg/pkg`](https://github.com/yao-pkg/pkg), a dev dependency only), a default `config.json`, the [user guide](USER-GUIDE.md) as `READ ME FIRST.txt` and the license. A double-click starts the server and opens the setup page. In the executable, the code and `public/` sit in a read-only snapshot; `config.json` and `state.json` are read and written next to the executable.

**Publishing:** push a tag `v*` (`git tag v1.0.0 && git push origin v1.0.0`). The workflow `.github/workflows/release.yml` runs the tests, builds all zips on a macOS runner (so the macOS binaries get the ad-hoc signature Apple silicon needs) and attaches them to the GitHub release.

**Building locally:**

```bash
npm install          # includes the dev dependency @yao-pkg/pkg
npm run build        # dist/ochecast-{macos-x64,macos-arm64,linux-x64}, dist/ochecast-win-x64.exe
npm run release      # build + dist/ochecast-v<version>-<platform>.zip (optional: sh scripts/release.sh v1.2.0)
```

The targets are Node.js 24 (`pkg.targets` in `package.json`): pkg no longer provides prebuilt Node.js 20 base binaries. The build skips V8 bytecode (`--no-bytecode`), because compiling it would have to run a Node.js of the target architecture, which fails for cross builds (arm64 on Intel and the other way round). macOS binaries are only signed when built on a Mac.

**With Node.js but without a terminal:** `start.command` (macOS) and `start.bat` (Windows) run `npm install --omit=dev` on the first start and then `npm start`.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for setup, project rules and how to open a pull request.

## Troubleshooting

| Problem | Solution |
|---|---|
| Control panel says "Only /control on the host machine may send commands" | Open it on the server computer itself (setup page → Control → Open), not on another device. Or set `allowRemoteControl: true`. |
| TV shows "No connection" | Is the server running? Same Wi-Fi? Is the IP right? The page reconnects by itself as soon as the server is reachable. |
| No camera feed in the lounge (or no split screen) | Use **Test** on the setup page. Is the camera or camera app running? Are `cameraStreamUrl` and `playerCameraStreamUrl` right? They must point straight at the MJPEG stream (e.g. `…/video/mjpeg`), not at the app's start page. Browsers silently block HTTPS with a self-signed certificate, so switch the app to HTTP. Test the URL directly in the TV's browser. The lounge retries every 5 seconds, for each camera separately. |
| Port in use | Enter a different `port` in `config.json`, or run `PORT=4000 npm start`. |

## License

ochecast is released under the [MIT License](LICENSE).
