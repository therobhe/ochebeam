# Contributing to ochecast

Thanks for your interest in improving ochecast! Bug reports, ideas, documentation fixes and code are all welcome. This guide explains how to get set up, which rules the project follows, and how to get a change merged.

## Ways to contribute

- **Report a bug** — something doesn't work as described in the [README](README.md).
- **Suggest a feature** — an idea that would make tournament day easier.
- **Improve the docs** — typos, unclear steps, missing troubleshooting tips.
- **Submit code** — fix an issue or implement an agreed-upon feature.

For anything bigger than a small fix, please [open an issue](https://github.com/therobhe/ochecast/issues) first and describe what you'd like to change. That way we can agree on the approach before you spend time on it, and the change is far more likely to be merged.

## Reporting bugs

Search the [existing issues](https://github.com/therobhe/ochecast/issues) first. If it's new, open an issue and include:

- what you did, what you expected and what happened instead,
- the page involved (`/control`, `/livescore`, `/lounge`, `/table`, `/results`),
- the device and browser, especially for TVs (brand, model, browser version if known),
- your Node.js version (`node --version`),
- server output or browser console errors, if any.

Please remove private details such as IP addresses or camera URLs from logs and config snippets.

## Reporting security issues

**Do not open a public issue for security vulnerabilities.** Report them privately via GitHub's [private vulnerability reporting](https://github.com/therobhe/ochecast/security/advisories/new) instead. Please include steps to reproduce and the impact you see. You'll get a response as soon as possible.

## Development setup

Requirements: **Node.js ≥ 20** and Git.

```bash
git clone https://github.com/therobhe/ochecast.git
cd ochecast
npm install
npm test          # all tests should pass before you start
npm start         # opens the setup page, control at http://localhost:3000/control
```

`config.json` is created on the first start from the defaults (`config.default.json`: port 3000, no cameras). To try the lounge cameras, enter your stream URLs on the setup page (`http://localhost:3000/`), which opens by itself at startup; `NO_BROWSER=1 npm start` skips that.

`config.json` and `state.json` are local files and are ignored by Git — never commit them. For a clean tournament, stop the server and delete `state.json`. `npm run cmd` lets you drive the server without a browser; see [Development](README.md#development) in the README.

## Project principles

These rules keep the app small, reliable on old TV browsers and easy to run at home. Pull requests that break them won't be merged.

- **No new dependencies.** The only runtime packages are `express` and `ws`; tests use the built-in `node:test`. The only dev dependency is `@yao-pkg/pkg`, used for the release downloads. No build step for development, no cloud or paid services.
- **`/control` is the only page that writes.** The displays (`/livescore`, `/lounge`, `/table`, `/results`) only render the `STATE` they receive and never send anything. Everything calculated — averages, checkouts, standings — comes from the server.
- **The engine stays pure.** Code in `server/engine/` has no I/O and returns new objects instead of mutating its input. Invalid input throws an `EngineError` before anything is changed.
- **Every command must be undoable.** If you change the game flow, `UNDO` must still revert exactly one step.
- **Old saves must keep loading.** When you add a persisted field, give it a fallback in `normalize()` in `server/state.js` so running tournaments survive an update.
- **Frontends are classic ES2015 scripts.** No modules, no `?.` / `??`, no `fetch`, no newer browser APIs. In CSS, don't use `inset:` (enforced by `test/compat.test.js`) and use `margin` instead of flex `gap` in new code.
- **Measure, don't estimate.** TV pages use viewport units; where content has to fit the screen, size it by measuring (see `fit()` in `results.js` and `fitFont` in `table.js`).
- **Shared rendering lives in one place.** Tables, lists and formatting used by several pages belong in `public/shared/render.js` and `public/shared/styles.css`, not copied per page.
- **English everywhere.** Identifiers, comments, UI text, error messages, tests and docs are written in English.

`CLAUDE.md` describes the architecture in more detail and is worth a read before larger changes.

## Code style

There's no linter or formatter, so please match the surrounding code:

- 2-space indentation, single quotes, semicolons.
- Server code uses ES modules and modern syntax (Node ≥ 20); browser code in `public/` uses `var` and plain functions.
- Small, focused functions; comments explain *why*, not *what*.
- Error messages shown in `/control` are short, friendly sentences ("Please enter a name.").

## Tests

Every change in behaviour needs a test, and every bug fix should come with a test that fails without the fix.

```bash
npm test                                   # everything
node --test test/x01.test.js               # one file
node --test --test-name-pattern="Bull"     # by test name
```

- Engine and command logic: `test/x01.test.js`, `test/checkout.test.js`, `test/tournament.test.js`, `test/standings.test.js`, `test/commands.test.js`.
- Server and WebSocket protocol: `test/server.test.js` (starts a real server on a random port).
- Browser scripts (`render.js`, `ws-client.js`) are loaded in a `node:vm` sandbox, see `test/render.test.js` and `test/ws-client.test.js`.

For UI changes, also check the page in a browser at TV size (e.g. 1920×1080 in full screen) and, if you can, on a real TV. Screenshots in the pull request help a lot.

## Commits

- One logical change per commit; keep unrelated changes out.
- Write messages in English, in the imperative, prefixed with the area you touched:
  `Results: add a Leg Diff column between Legs and Pts`
  `Server: don't wait for open HTTP connections on shutdown`
- Use the body to explain *why* the change was made when it isn't obvious.
- Make sure `npm test` passes for every commit.

## Pull requests

1. Fork the repository and create a branch from `main` (e.g. `fix/lounge-camera-retry` or `feature/leg-diff-column`).
2. Make your change with tests, and update `README.md` if you changed behaviour, configuration or the WebSocket protocol.
3. Run `npm test` and make sure everything passes.
4. Open a pull request against `main` that explains **what** changed and **why**, links the related issue (`Closes #123`), and includes screenshots for visual changes.
5. Respond to review feedback by pushing new commits to the same branch.

A pull request is ready to merge when:

- [ ] `npm test` passes
- [ ] new behaviour is covered by tests
- [ ] no new dependencies were added
- [ ] the displays still never send commands
- [ ] browser code is still ES2015 and passes `test/compat.test.js`
- [ ] older `state.json` files still load
- [ ] docs are updated where needed

## License

ochecast is licensed under the [MIT License](LICENSE). By submitting a contribution (code, docs or anything else), you agree that it is licensed under the same terms, and you confirm that you have the right to contribute it.

## Be respectful

Please be kind and constructive in issues, reviews and discussions. Assume good intent, keep feedback about the code rather than the person, and help newcomers find their way.
