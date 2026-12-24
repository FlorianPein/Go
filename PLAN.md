# Plan: Go study app

**Goal:** a website that runs on your own computer, with a Go board you can play moves on, connected to KataGo for analysis.
**Status:** plan only, written 2026-12-24. Nothing is built.

## 1. What the first version does

1. Shows a board (19×19, 13×13 or 9×9) in the browser
2. You click to add moves; captures, ko and illegal moves are handled
3. You step back and forward, and try other moves as variations
4. KataGo shows its best moves, the win rate and the score for the position on the board
5. You save the board as a PNG, and open and save games as SGF (the standard file format for Go games)

## 2. How it fits together

```
Browser (board, move tree)  <-- WebSocket -->  Local server (Python)  <-- JSON lines -->  KataGo
http://localhost:8000                           serves the page,                          `katago analysis`
                                                reads/writes games/
```

The Chinese app is a static page on GitHub Pages. This one can't be: KataGo is a program that has to run on a computer, so a small server is needed to start it and talk to it.

| Part | Choice | Why |
|------|--------|-----|
| Page | Plain HTML and JavaScript, no build step | Same as the Chinese app |
| Board | Drawn as SVG by our own code | Sharp at any size, easy to put KataGo's marks on, easy to turn into a PNG |
| Go rules | Own file `rules.js`, tested with Node | Same pattern as `srs.js` and `test_srs.js` |
| Server | Python with FastAPI | Python is already used for the Chinese tools; handles KataGo's asynchronous answers well |
| KataGo | Its [analysis engine](https://github.com/lightvector/KataGo/blob/master/docs/Analysis_Engine.md) (JSON), not GTP | Made for this use; can analyse a whole game in parallel |
| Storage | SGF files in `games/` | Opens in every other Go program; no database needed |

The server listens on `localhost` only, so nobody else on the network can reach it.

## 3. The screen

- **Left:** the board with coordinates, last move marked; a click plays a move, alternating black and white
- **Under the board:** first, back, forward, last, pass, undo; arrow keys do the same
- **Right:** win rate and score lead, KataGo's top moves, the move tree, a comment field
- **Top:** new game (size, komi, handicap, rules), open/save SGF, save PNG, analysis on/off

With analysis on, KataGo's candidate moves appear on the board as coloured circles with the points lost against the best move. Hovering over one shows the sequence KataGo expects.

## 4. PNG

"Display PNG" can mean different things. The plan covers them like this:

| Meaning | Plan |
|---------|------|
| Get a PNG of the board | Step 2: **Save PNG** and **Copy PNG**, with or without move numbers and KataGo's marks |
| Open a game record (PGN is the chess format; Go uses SGF) | Step 2: open and save SGF |
| Look at a PNG, e.g. a book diagram, and play on from it | Step 5: show the picture beside the board and set the stones up by hand; then recognise clean diagrams automatically and let you correct them. Photos of real boards are much harder and not planned |

The board you click on is drawn live, not a PNG file: a picture would have to be redrawn on the server after every move.

## 5. KataGo

- **Not in the repo:** the program and its networks are large and depend on your computer. `config.toml` (git-ignored) holds their paths; the README will explain the installation.
- **Version:** 1.19.0 (2026-12-17) is the latest at the time of writing.
- **Which build:** NVIDIA GPU: CUDA or TensorRT; other GPU: OpenCL; Mac: Metal, through Homebrew; no GPU: Eigen (CPU). On a CPU, KataGo's README expects about 10–20 playouts per second with smaller networks, so a strong analysis of one move takes a while.
- **Network:** a small one first (`b10c384h6nbttflrs`, or a `b18c384nbt`); `katago benchmark` then shows what your computer can manage.
- **What is sent:** moves, rules, komi, board size and a visit limit. Partial results come every fraction of a second, so numbers appear at once and improve. When you move on, the old search is cancelled.
- **Points to get right:** win rates are always shown from Black's side; the page works without KataGo and says clearly if it isn't running; results are kept per position, so going back is instant.

## 6. Steps

Each step ends with something usable.

| Step | Result | Checked by |
|------|--------|------------|
| 1. Board | Click moves, captures, ko, undo, passes, variations | Tests for the rules: captures, suicide, ko, snapback |
| 2. Files | Open/save SGF, save PNG, handicap | SGF files survive open and save unchanged in meaning |
| 3. KataGo | Live analysis on the board, start/stop, error messages | A fake KataGo for tests, then the real one |
| 4. Game review | Whole game analysed, win-rate graph, list of biggest mistakes | A real game of yours |
| 5. Study | See below | |

**Step 5 ideas, to choose from later:**

- **Learn from your mistakes:** positions from your own games where you lost many points come back as flashcards on the Chinese app's repetition schedule (`srs.js`): find a better move, KataGo judges it
- **Play against KataGo at your level:** its human-style network imitates players from 20 kyu to 9 dan
- **What players of your rank play here**, next to KataGo's best move
- **Problems (tsumego)** from SGF collections
- **Guess the next move** in professional games
- Board from a PNG (section 4)

## 7. Files

```
README.md  PLAN.md
server/    app.py  katago.py            the server; the connection to KataGo
web/       index.html  board.js  rules.js  tree.js  sgf.js
tests/     test_rules.js  test_sgf.js  test_katago.py
games/     your SGF files
config.example.toml
```

## 8. Alternatives

[KaTrain](https://github.com/sanderland/katrain) and [Sabaki](https://github.com/SabakiHQ/Sabaki) are free desktop programs that already combine a board with KataGo. They cover much of steps 1–4. An own app is worth it for the study part in step 5, for having it fit your routine, and for using it in a browser.

## 9. Open questions

1. **PNG:** which meaning in section 4 did you have in mind?
2. **Computer:** which system, and does it have a GPU? This decides the KataGo build. Default: OpenCL.
3. **Your level** (beginner, or a rank)? This decides what comes first in step 5.
4. **Phone:** should it also work from your phone at home? Then the server has to be reachable on your network, with a password. Default: no.
