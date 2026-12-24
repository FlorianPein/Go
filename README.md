# Go study

A web app for studying the board game Go (Weiqi, Baduk): [Sabaki](https://github.com/SabakiHQ/Sabaki) in the browser, with [KataGo](https://github.com/lightvector/KataGo) built in. Nothing to install, no server: everything runs in the browser.

**Status:** steps 1 (trial) and 2 (recording and library) of [PLAN.md](PLAN.md) work in Chromium; they still have to be tried on real computers.

- **The app:** `docs/index.html`. KataGo starts by itself and shows its moves with the score lead and the number of positions looked at
- **Test a computer:** `docs/trial.html` measures how fast KataGo runs there

## Your games

Everything is in the **Library** menu.

- **Record a Game:** enter the players, then only click the moves. KataGo is off meanwhile. *Undo move* takes back the last one, *Finish* asks for the result. You can stop at any time: open the game in the library to go on
- **Import SGF:** one or several files (also GIB, NGF, UGF), into a folder and with tags. Games that are already there are left out
- **Library:** folders within folders, tags, search, sorting. Tick games to move, tag or delete them, or drag them onto a folder. Files can be dropped there too
- An open library game is **saved by itself**, with variations, comments and KataGo's scores. *File → Open* only shows a file, without adding it

The library is kept in this browser on this computer only. **Make a backup now and then** (Library → Backup), since clearing the browser's data deletes it.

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
| `web/` | Ours: browser versions of what Sabaki expects from a desktop (files, menus, dialogs, starting an engine), and the library (`library.js`, `store.js`, `games.js`, `home.js`) and recorder (`recorder.js`) |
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
