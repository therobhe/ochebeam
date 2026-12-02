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

On startup the server prints all addresses, including the LAN IP for the TVs:

```
ochecast server running on port 3000 (state: …/state.json)
  Control:   http://localhost:3000/control
  Livescore: http://<server-ip>:3000/livescore
  Lounge:    http://<server-ip>:3000/lounge
  Table:     http://<server-ip>:3000/table
  Results:   http://<server-ip>:3000/results
```

> **Important:** Open the control panel on the server computer via **`localhost`**. For security reasons, commands are only accepted from there (see [Configuration](#configuration)).

## Configuration

`config.json` in the project directory:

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
| `cameraStreamUrl` | **Board cam** for `/lounge`, easiest as MJPEG (e.g. from an IP webcam app on a phone). The feed goes straight from the camera to the TV, not through the server. As long as the `<…>` placeholder is in there, the camera counts as not set up. |
| `playerCameraStreamUrl` | **Player cam** (optional), same requirements as above. If both cameras deliver a picture, the lounge shows a split screen (board cam left, player cam right). If only one does, it runs full screen; if none does, the lounge shows "Camera feed". If a camera drops out or comes back, the lounge switches automatically. |
| `allowRemoteControl` | `false` (default): only connections from the server computer itself may send commands. `true`: control from other devices on the network too, e.g. a tablet. Then anyone on the Wi-Fi can enter scores. |

Environment variables override the file: `PORT=4000` and `STATE_FILE=/path/to/state.json`.

## On tournament day

1. **Server computer:** reserve a fixed LAN IP in your router (or use `<hostname>.local`) so the bookmarks on the TVs stay valid. Then run `npm start`.
2. **Cameras:** the board cam and, optionally, the player cam must provide an MJPEG stream on the LAN (an IP camera or an IP camera app on a phone); enter the URLs as `cameraStreamUrl` and `playerCameraStreamUrl`. `config.json` is only read at startup: restart the server after changes.
3. **TVs:** open `http://<server-ip>:3000/livescore` or `/lounge` once, save it as the start page or a bookmark and show it in full-screen or kiosk mode. The pages are built in viewport units and are overscan-safe.
4. **Internet:** the fonts (Anton, Hanken Grotesk) come from Google Fonts. Everything works without internet, but looks different with system fonts.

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

`GET /api/state` returns the current state as JSON.

### Project structure

```
server/
  index.js            Express + WebSocket, command dispatch, broadcast, persistence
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
  shared/             ws-client.js, render.js, effects.js, styles.css
scripts/send.js       CLI for npm run cmd
test/                 tests for engine, commands, server and render logic
ui-templates/         original HTML layouts of the pages
```

The frontends are vanilla HTML/CSS/JS as classic ES2015 scripts, without modules and without a build step, so they also run in older TV browsers.

### WebSocket protocol

Connection: `ws://<server>:<port>/ws?role=control` (control panel) or `?role=display` (displays).

- **Server → client:** `{ "type": "STATE", "state": … }`, the full game state, on connect and after every change. A rejected command goes back to the sender only: `{ "type": "ERROR", "message": "…" }`. Every 15 seconds there is also `{ "type": "HEARTBEAT" }`. If it stays away for 40 seconds, the pages rebuild the connection themselves, for example when a TV wakes from standby.
- **Client → server** (`/control` only): `{ "type": …, "payload": … }`
- **Write access:** only `role=control` from the server computer itself (or from anywhere with `allowRemoteControl: true`). If the connection comes from a browser, the page must have been served by this server; another website in the same browser therefore cannot send commands.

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

The state that is sent also contains derived values so the displays don't have to calculate anything: `match.averageA/B`, `currentLeg.checkoutA/B` and `currentLeg.pendingFinish.minDarts`. The leg history `match.legs`, which the server needs for undo, is not sent. Every standings row contains `standings[].average` (tournament average, `null` without throws). Every match also carries its round `match.round` (starting at 1); older saves without this field get it on load from the order of the pairings. `phase` is `setup`, `running` or `finished`. `finished` applies as soon as all matches are over; the server re-derives it after every command, so undo gives `running` again.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for setup, project rules and how to open a pull request.

## Troubleshooting

| Problem | Solution |
|---|---|
| Control panel says "Only /control on the host machine may send commands" | Open it via `http://localhost:<port>/control`, not via the LAN IP. Or set `allowRemoteControl: true`. |
| TV shows "No connection" | Is the server running? Same Wi-Fi? Is the IP right? The page reconnects by itself as soon as the server is reachable. |
| No camera feed in the lounge (or no split screen) | Is the camera or camera app running? Are `cameraStreamUrl` and `playerCameraStreamUrl` right? They must point straight at the MJPEG stream (e.g. `…/video/mjpeg`), not at the app's start page. Browsers silently block HTTPS with a self-signed certificate, so switch the app to HTTP. Test the URL directly in the TV's browser. The lounge retries every 5 seconds, for each camera separately. |
| Port in use | Enter a different `port` in `config.json`, or run `PORT=4000 npm start`. |
| Fonts look different | No internet access for Google Fonts. No functional impact. |

## License

ochecast is released under the [MIT License](LICENSE).
