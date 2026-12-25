# Go study

A web app for studying the board game Go (Weiqi, Baduk): [Sabaki](https://github.com/SabakiHQ/Sabaki) in the browser, with [KataGo](https://github.com/lightvector/KataGo) built in. Nothing to install, no server: everything runs in the browser.

**Status:** steps 1 to 4 of [PLAN.md](PLAN.md) are built: recording, library, KataGo and game review. Drills can be made, uploaded and practised.

- **The app:** `docs/index.html`. KataGo starts by itself and shows its moves with the score lead and the number of positions looked at
- **Test a computer:** `docs/trial.html` measures how fast KataGo runs there

## Your games

Everything is in the **Library** menu.

- **Record a Game:** enter the players, then only click the moves. KataGo is off meanwhile. *Undo move* takes back the last one, *Finish* asks for the result. You can stop at any time: open the game in the library to go on
- **Move a stone:** corrects one that was recorded in the wrong place, however long ago. Click the stone, then its right place. The moves after it stay
- **Add exchange:** adds two moves that were missed. Go to the position before them, then click both
- Both refuse a place where a stone is played at any time in the game. They are also in the right-click menu of the board, for finished games too
- **Shift+click** on a stone goes to the move that put it there. On an empty point it goes to the move that is played there later
- **Import SGF:** one or several files (also GIB, NGF, UGF), into a folder and with tags. Games that are already there are left out
- **Library:** folders within folders, tags, search, sorting. Tick games to move, tag or delete them, or drag them onto a folder. Files can be dropped there too
- An open library game is **saved by itself**, with variations, comments and KataGo's scores. *File → Open* only shows a file, without adding it

## Reviewing a game

**Review → Review This Game**, and say which side you played. KataGo looks at every position, then longer at your biggest mistakes. Then:

- **Biggest mistakes:** click one. The board goes to the position before it, and you look for a better move by clicking it. Every move that loses at most 1 point counts. *Show the answer* gives KataGo's moves and sequences
- **To make a drill of a mistake,** right-click the board. *Add sequence to the game* puts KataGo's line into the game as a variation
- **Report:** points lost per move in the opening, middle game and endgame, for both players
- **Colours on the stones** show how many points each move lost. The score graph in the middle fills in too

While the review is open, live analysis is off and the board shows the stored numbers: points lost against the best move. The review is kept in the library.

## Making drills

Right-click a move in the tree or anywhere on the board and choose **Create Drill from This Position**; it is in the **Drills** menu too. On an older stone, the board also offers the position when it was played. The board then shows the drill's own copy: the game isn't changed.

- **Start:** the position after the move you clicked; ◂ ▸ move it. Say which side you play, and give it a text and a tag
- **Solution:** play it on the board, your moves and the opponent's replies. Go back and play something else for an alternative. Each of your moves is *Solution*, *Also correct* or *Wrong*, and can have a note
- **I must know the answer to this** is ticked for every reply of the opponent; untick it where the answer doesn't matter
- **Tenuki:** you or the opponent play elsewhere
- **From the game:** adds the game's next move or a variation

**Try it** in the panel plays the drill before you save it. **Drills → All Drills** lists them by tag, with the day each comes back. Click one to change it.

## Uploading prepared drills

**Drills → Upload Drills** takes SGF files, one or many at once; a file can hold a whole collection. Choose a tag, and how many new ones begin each day (10 unless you change it; also at the top while practising). Your own drills don't count towards that. The same file again adds nothing.

One game tree in the file is one drill:

- **Start:** after the stones are placed. Without placed stones, before the first marked move or the first choice
- **Text:** the comment at the start. **Your side:** whoever plays first
- **What is right:** `TE` (solution), `IT` (also correct) and `BM` (wrong) on your moves. Or a comment beginning with *Correct* or *Wrong* (also RIGHT, 正解, 失敗) at the end of a line; then every variation that doesn't lead to a correct one is wrong. Without any of these, the first variation is the solution, and you are asked about the others
- **Left out:** positions without a solution, and whole games

```
(;SZ[19]AB[ab][bb][cb][db][da]AW[ac][bc][cc][dc][ec][eb][ea]C[Black to live]
  (;B[ba]TE[1])
  (;B[aa]BM[1]C[White takes the vital point];W[ba]))
```

Optional, at the beginning of a tree: `DRTG` tag, `DRNO` explanation at the end, `DRRO[1]` turn and mirror, `DRPL` your side, `DRST` how many moves after the beginning the drill starts. **Save as SGF** in the list of drills writes files like this.

## Doing drills

**Drills → Practise Drills** asks everything that is due; choose a tag at the top, or start from the list. Play your moves on the board; the opponent answers by itself, with another reply each time.

- **A wrong move** shows how it is punished. After that, or after *Show the solution*, only *Don't know* and *Barely know* are left
- **A move that isn't in the solution** doesn't count: try again, ask KataGo how many points it loses, or add it to the drill
- **At the end** say how well you knew it (keys 1 to 5); each button shows when the drill comes back: from 1 minute to a year, as in the Chinese app
- **Try** in the list plays a drill without changing its day

The library is kept in this browser. **Turn on sync (below) or make a backup now and then** (Library → Backup), since clearing the browser's data deletes it.

## Sync between computers

**Library → Sync between Computers** keeps games, reviews, drills and their days the same on all your computers, through a private repository on GitHub.

1. Once: [make a private repository](https://github.com/new?name=go-games&visibility=private), for example `go-games`. Public ones are refused, since games name your opponents
2. On each computer: [make a token](https://github.com/settings/personal-access-tokens/new?name=Go+study&contents=write). *Repository access:* only that repository. *Permissions:* Contents, read and write
3. Enter both in the app and choose **Connect**

- It syncs when the app opens, about 15 seconds after a change, every 5 minutes, and when you leave the page. The menu bar says *Synced* or *Not synced*; click it for the reason or to sync at once
- **The same game changed on two computers:** the later version stays, and the other is kept beside it with the tag *conflict*. For the same drill, the later change counts
- Deleting works on all computers. A game that was changed elsewhere in the meantime is not deleted
- In the repository the games are SGF files in your folders, and earlier versions can be found in its history. Change them in the app only
- The token stays in that browser and isn't in the backup. Settings aren't synced

To play against KataGo, right-click it in the list on the left and choose which colour it plays.

## On a phone

Open the same address in Chrome. In Chrome's menu, *Add to home screen → Install* makes it an app of its own. It has a layout for phones (`web/phone.js`); tablets get the one for computers.

- **Home screen:** practise, record, library, board, drills, sync. The back button closes what is in front, then goes home
- **Playing a move:** touch the board. While the finger is down, lines and a magnifier show the point; slide to change it, lift to play. Lifting it outside the board plays nothing
- **Drills** show only the part of the board that matters
- **KataGo** is off until *Ask KataGo* is touched, to save the battery
- **The menu ⋮ beside the board:** create a drill, review the game, move a stone, add an exchange, undo, save as SGF
- **Sync:** connect the phone once, like another computer
- **Without a connection** the app starts and works too, KataGo once it has been used online. Sync catches up later. This is so on computers as well

## Run it

Online: <https://florianpein.github.io/Go/>

On a computer with [Node.js](https://nodejs.org), without installing anything else:

```sh
node tools/serve.js     # then open http://localhost:8000
```

Opening the file directly doesn't work, since browsers don't let KataGo run that way.

## How it is built

| Folder | What it is |
|--------|------------|
| `sabaki/` | Sabaki 0.60.3, unchanged |
| `web/` | Ours: browser versions of what Sabaki expects from a desktop (files, menus, dialogs, starting an engine), and the library (`library.js`, `store.js`, `games.js`, `home.js`), the recorder with its corrections (`recorder.js`, `corrections.js`, `history.js`), the sync (`sync.js`, `merge.js`, `github.js`), the drills (`drills.js`, `drillimport.js`, `drilleditor.js`, `drillscreen.js`, `practice.js`, `schedule.js`) and the review (`review.js`, `scores.js`, `reviewpanel.js`, `katago.js`) |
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
