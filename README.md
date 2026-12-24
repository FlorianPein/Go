# Go study

A web app for studying the board game Go (Weiqi, Baduk): [Sabaki](https://github.com/SabakiHQ/Sabaki) in the browser, with [KataGo](https://github.com/lightvector/KataGo) built in. Nothing to install, no server: everything runs in the browser.

**Status:** the trial (step 1 of [PLAN.md](PLAN.md)) works in Chromium; it still has to be tried on real computers.

- **The app:** `docs/index.html`. KataGo starts by itself and shows its moves with the score lead and the number of positions looked at
- **Test a computer:** `docs/trial.html` measures how fast KataGo runs there

To play against KataGo, right-click it in the list on the left and choose which colour it plays.

## Run it

Online, once this repository is public and GitHub Pages is on (Settings → Pages → branch `main`, folder `/docs`): <https://florianpein.github.io/Go/>

On a computer with [Node.js](https://nodejs.org), without installing anything else:

```sh
node tools/serve.js     # then open http://localhost:8000
```

Opening the file directly doesn't work, since browsers don't let KataGo run that way.

## How it is built

| Folder | What it is |
|--------|------------|
| `sabaki/` | Sabaki 0.60.3, unchanged |
| `web/` | Browser versions of what Sabaki expects from a desktop: files, menus, dialogs, starting an engine |
| `docs/` | The finished site. `docs/engine/` has KataGo and its networks ([sources](docs/engine/SOURCES.txt)) |
| `tests/` | Drives the finished site like a person would |

After a change in `web/`:

```sh
npm install --ignore-scripts
npm run build
npm test                # needs Playwright with Chromium
```

## Licences

Sabaki, its libraries and the browser build of KataGo are open source; their licences are in `sabaki/LICENSE.md`, `docs/engine/` and `docs/node_modules/`. The networks are in the public domain.
