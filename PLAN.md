# Plan: Go study app

**Goal:** Sabaki in the browser, with KataGo built in, extended with study features. It should open on any computer, like the [Chinese app](https://florianpein.github.io/chinese/).
**Status:** plan only, updated 2026-12-24. Nothing is built.

## 1. Decisions

| Topic | Decision |
|-------|----------|
| Look and use | Like [Sabaki](https://github.com/SabakiHQ/Sabaki), by reusing Sabaki itself |
| Game files | SGF, the Go counterpart of PGN: open, edit, save, with variations and comments |
| Computer | Any, with nothing to install: a web page, as for the Chinese app |
| KataGo | Runs inside the browser; a KataGo installed on the computer can be connected later for more speed |
| Server | None. This replaces the Python server of the first version of this plan |

## 2. Can Sabaki be reused? Yes

- **Allowed:** it has the MIT licence, so we may copy and change it if its licence text stays in.
- **Already web technology:** it is written in JavaScript with Preact and packed as a desktop program with Electron. It is maintained (0.60.3, last change December 2026).
- **Few places tied to the desktop:** most desktop functions (settings, dialogs, windows, clipboard) go through one object, `window.sabaki`, in `src/preload.js`. We write a browser version of it. About a dozen other files use Electron, files or paths directly and need small changes.
- **The old official web version is no use:** the `web` branch is marked deprecated and stopped in March 2020 at version 0.43.3. We start from the current version.

What we get without writing it: board, rules, captures, variations tree, comments, markup, SGF editing, scoring, win-rate graph, themes, analysis shown on the board.

What has to be replaced:

| In Sabaki | In our version |
|-----------|----------------|
| Files opened and saved on disk | Browser file picker and download; games also kept in the browser |
| Settings file | Browser storage |
| Desktop menu bar | A menu in the page |
| KataGo started as a program (GTP) | KataGo in a background worker of the browser, behind the same interface |

## 3. KataGo in the browser

KataGo itself has no official browser version, but several open-source ports exist:

| Project | What it is | Licence |
|---------|------------|---------|
| [web-katrain](https://github.com/Sir-Teo/web-katrain) | Complete Go study site; its engine is KataGo's C++ code compiled for the browser. Runs on GitHub Pages today | MIT |
| [katago-web](https://github.com/JuneKim0712/katago-web) | KataGo as an npm package, uses the graphics card | MIT |
| [katago-rs](https://github.com/Sagebati/katago-rs) | KataGo rewritten in Rust for the browser, uses the graphics card | to check |

**First choice:** the engine of web-katrain, because it is already shown to work on GitHub Pages and on computers without a graphics card. **Second:** katago-web. All are only months old, so step 1 tests them before anything depends on them.

**Networks:** they are downloaded once and then kept by the browser. In web-katrain they range from 3.8 MB (quick, weak) to 49 MB (strong). We start with a small one and offer the strong one as a choice.

**Expect:** speed depends on the computer. With a good graphics card it is fast; on a weak laptop use a small network and few visits.

## 4. Look at this first: web-katrain

[Web KaTrain](https://sir-teo.github.io/web-katrain/) (free, opens in the browser) says it already has: KataGo analysis, SGF, game review, practice cards from your mistakes with spaced repetition, play against human-like opponents, PNG export and phone support. It looks like KaTrain, not Sabaki.

That is most of what this project would build. Three ways to go:

| Way | Work | Good if |
|-----|------|---------|
| A. Just use Web KaTrain | none | it does what you want |
| B. Sabaki in the browser with its KataGo engine (**this plan**) | medium | you want Sabaki's look and your own study part |
| C. Copy Web KaTrain and change it | small to start | you like it but want changes |

## 5. Steps for way B

| Step | Result | Done when |
|------|--------|-----------|
| 1. Trial | KataGo analyses one position on a bare page; Sabaki's screen opens in a browser | Works on a computer with and one without a graphics card. If not: way C |
| 2. Sabaki in the browser | Play moves, variations, comments, open and save SGF, settings kept | An SGF opened and saved again matches desktop Sabaki |
| 3. KataGo connected | Best moves, win rate and score on the board, graph, play against it | Results close to desktop KataGo with the same network |
| 4. Online | Opens from a link, works offline afterwards | Tested in Chrome, Firefox, Safari and on a phone |
| 5. Study | Below | |

**Study ideas, to choose from later:** your own mistakes as flashcards on the Chinese app's schedule (`srs.js`); problems (tsumego); guess the move in professional games; opponents at your level; progress sync between devices as in the Chinese app.

## 6. Where it runs

GitHub Pages, as for the Chinese app. **This repository is private, and Pages for private repositories needs a paid GitHub plan.** Either make it public (the Chinese one is) or run it from a local copy with one command. Your own games stay in your browser in both cases, not in the repository.

## 7. Risks

- The browser ports of KataGo are new and mostly the work of single authors. We keep a fixed copy of the version that works.
- KataGo's threads need special page headers that GitHub Pages can't send. web-katrain works around this with a service worker; we do the same.
- Sabaki keeps changing. We note which version we started from and keep our changes in separate files where possible.

## 8. Open questions

1. Way A, B or C, after trying Web KaTrain?
2. May this repository be public, so that GitHub Pages works for free?
3. Your Go level? It decides the order in step 5.
