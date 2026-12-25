# Plan: Go study app

**Goal:** Sabaki in the browser with KataGo built in and the best study parts of KaTrain. It records your games, reviews them, and turns your mistakes into drills. It opens on any computer, like the [Chinese app](https://florianpein.github.io/chinese/).
**Learner:** 3 kyu
**Status:** steps 1 to 4 (trial, recording and library, KataGo, review) and parts 1 and 2 of the drills (making and doing them) built on 2026-12-24. Next: uploading prepared drills.

## 1. Decisions

| Topic | Decision |
|-------|----------|
| Base | [Sabaki](https://github.com/SabakiHQ/Sabaki) (MIT licence), moved into the browser: board, variations, comments, SGF editing, look |
| From KaTrain | Section 3. Where possible taken from [web-katrain](https://github.com/Sir-Teo/web-katrain) (MIT licence), a KaTrain-style site |
| KataGo | Runs in the browser, with web-katrain's engine; no server and nothing to install |
| Hosting | GitHub Pages; this repository is public |
| Your games | **Not** in this repository. In your browser, and synced to a separate private repository (section 5) |
| Order | Record, review, drills, then opening training, then endgame training. You decide what follows |

## 2. The main loop

```
Record a game  ->  KataGo reviews it  ->  you pick mistakes  ->  drills  ->  they come back until you know them
```

Everything else is built around this. Opening and endgame training use the same drills, with other positions.

## 3. What comes from KaTrain

| Part | What it does |
|------|--------------|
| Points lost per move | Coloured dot on each stone: green for good, red for a big mistake |
| Candidate moves | KataGo's moves on the board with the points each one costs; hover to see the sequence |
| Game report | Accuracy and points lost for you and your opponent, split into opening, middle game and endgame |
| Score graph | Score and win rate over the game; click to jump there |
| Teaching game | Play KataGo at a chosen level; it warns you after a bad move and lets you take it back |

## 4. The features

### 4.1 Record games (built)

Two ways in, decided 2026-12-24:

- **Record by hand:** enter players, date, board, komi, handicap, rules, folder and tags, then only click the moves. KataGo is off, each move is saved at once, and a recording can be continued later. A stone can be moved and a missed exchange added at any point, unless a stone is ever played at the new place. Shift+click on a stone goes to its move
- **Import SGF:** one or several files at once; games already in the library are left out

**Library:** folders (also within folders) and tags; search, sorting, several games at once; backup and restore as one file. Games against KataGo are added with *Add This Game to the Library*.

### 4.2 Review (built, except the filter for your level)

1. KataGo goes through the whole game quickly, then looks longer at the moves that lost most
2. You go through the biggest mistakes. **You first try to find a better move yourself**, then KataGo shows its own and the sequence
3. For each: make a drill by right-clicking the board, skip, or write a comment
4. The reviewed game is saved as SGF with the comments and variations

**Mistakes that suit 3 kyu:** not every point KataGo finds is worth learning. Its human-style network predicts what players of a given rank play. A move that 3 kyu players often miss but 1 dan players find is a good drill; one that hardly any amateur finds is not. This is a filter you can switch off. **Not built yet:** it needs KataGo's human-style network, about 100 MB in its original form, on our site.

### 4.3 Drills (planned again 2026-12-24; parts 1 and 2 built)

**Making one (built):** right-click a move in the tree or the board, then *Create Drill from This Position*

- Entered: the start (movable), which side you play, a text, one tag (tsumego, opening, middle game, endgame, or your own), an explanation, and whether the position may be turned and mirrored (on for tsumego, otherwise off)
- The solution is played on the board. Each of your moves is *Solution*, *Also correct* or *Wrong*; a reply of the opponent is *must know* unless unticked. *Tenuki* is always possible, for both sides
- Moves and variations of the game are offered

**Storing (built):** each drill is its own small SGF, independent of the game, with the marks other Go programs know (TE, IT, BM, HO). Progress is kept apart from it. Drills are in the backup

**Doing them (built):** on a screen of their own, without KataGo's hints

- All drills or one tag. The opponent's replies come by themselves: another one each time, *must know* ones first
- There is always a *Tenuki* button
- A wrong move shows its refutation or note. A move that isn't in the solution doesn't count as wrong: try again, or ask KataGo and add it. Showing the solution counts as not known
- The Chinese app's five buttons and intervals; after a wrong first try only *Don't know* and *Barely know*. Drills aren't set aside after two *Don't know*
- After a mistake the same replies come again
- New drills come after the due ones, all of them on the same day. Uploaded collections (part 3) will need a limit per day

| Part | Content |
|------|---------|
| 1 (built) | Menu entry, panel, storage, list |
| 2 (built) | Drill sessions with schedule and tags, *Try it* in the panel, next date in the list |
| 3 | Uploading prepared drills (format to be discussed) |

### 4.4 Opening training (first training part)

- **Your openings:** the opening mistakes from your games, collected. Positions you reach often come first
- **Opening tree:** all your games merged; at each point which moves you played, how often, and how many points each lost
- **Your repertoire:** choose lines you want to play; the app plays the opponent and tells you when you leave them
- **Guess the move:** the first 50 or so moves of professional games
- **Joseki:** corner sequences you add, with KataGo's judgement on the whole board

**Where positions come from:** your own games and KataGo first. Public collections of professional games and joseki exist (Kogo's dictionary, for example, forbids commercial use), but their terms must be checked before any goes into a public repository.

### 4.5 Endgame training (second training part)

- **Finish the game:** start from move 150 or so of one of your games, play on against KataGo, and see how many points you lost against best play
- **Biggest move:** an endgame position with 3–4 marked moves; put them in order of size
- **How big is it?** Estimate what a move is worth; KataGo's value is compared, by playing it and by passing instead
- **Count the score:** estimate the score of a position, then compare
- Your endgame mistakes from reviews come here too

KataGo is well suited to this, since it judges in points. For small endgame moves (under 1 point) its numbers are noisy, so such positions need more search or are left out.

## 5. Your data

- Games, reviews and drills are kept in the browser and can be exported as a file
- **Sync (built 2026-12-25):** as in the Chinese app, with a GitHub token per device, but into a **separate private repository** (e.g. `go-games`). Games name your opponents, so they shouldn't be public; the app refuses a public one. Each sync compares this computer, the repository and the state after the last sync, so deletions are carried over, and a game changed on two computers is kept twice
- Games are plain SGF files there, so they stay usable in any Go program

## 6. How it is built

| Part | How |
|------|-----|
| Sabaki's screen | Its code is unchanged. The desktop modules it asks for (Electron, files, starting programs) are replaced by browser versions in `web/` when the site is built |
| KataGo | In a background worker, behind the interface Sabaki uses for engines |
| Networks | A 10-block one as standard (11 MB) and a 6-block one that is faster (4 MB). The strong 18-block one is an option for later: without a graphics card it is about 25 times slower. The human-style network for 4.2 is a further, larger download; its host doesn't let web pages fetch it, so it needs its own solution |
| Our features | In their own files, apart from Sabaki's, so that its updates can still be taken over |
| Language | JavaScript with Preact, as in Sabaki. web-katrain is TypeScript with React: its engine and calculations can be taken over, its screens are rebuilt in Sabaki's style |

Speed depends on the computer: reviewing a game is quick with a good graphics card and can take many minutes on a weak laptop.

## 7. Steps

Each step ends with something you can use. **Steps 6 and 7 will be planned again together when we get there;** sections 4.4 and 4.5 are first ideas.

| Step | Result | Done when |
|------|--------|-----------|
| 1. Trial (built) | KataGo analyses a position on a test page; Sabaki's screen opens in a browser | Works on your computers |
| 2. Board and recording (built) | Sabaki online: play, variations, comments, SGF, recording by hand, SGF import, library with folders and tags | You have recorded a real game |
| 3. KataGo (built) | Candidate moves, graph, play against it. No territory display (decided 2026-12-24) | Results close to desktop KataGo with the same network |
| 4. Review (built) | Whole-game analysis, coloured moves, report, going through mistakes | You have reviewed a real game |
| 5. Drills (parts 1 and 2 and sync built, see 4.3) | Add mistakes, daily session, schedule, sync | A mistake comes back on the right day, on two devices |
| 6. Opening training (to be replanned) | Your openings, tree, repertoire; then guess the move, joseki | |
| 7. Endgame training (to be replanned) | Finish the game, biggest move, value, counting | |
| 8. Next | You decide. Ideas: life and death problems, statistics over time, teaching games | |

**Results of the trial**

- Sabaki runs in the browser without changes to its code, connected to KataGo: moves, captures, variations, comments, opening and saving SGF (also old Chinese files), playing against KataGo, settings kept
- Speed on a 4-core machine without a graphics card: 84 positions per second with the 10-block network, 216 with the 6-block one. At 84, a game of 250 moves with 100 positions per move takes about 5 minutes
- KataGo uses the processor only for now. Using the graphics card is possible (web-katrain does it as an experiment) and would be needed for the strong network
- Analysis of one position stops after 100,000 positions, to stay within the browser's memory
- Speed on an 8-core Windows computer with Firefox: 175 positions per second with the 10-block network, 541 with the 6-block one. The same game takes about 2.5 minutes. Its graphics card can be used by the browser, so a stronger network is possible later
- Not tried yet: Safari, phones. The screen isn't made for phones yet

## 8. Risks

- **The browser versions of KataGo are new** and mostly the work of single authors. We keep a fixed copy of the version that works
- **Page headers:** KataGo's threads need headers GitHub Pages can't send. web-katrain solves this with a service worker; we do the same
- **Browser storage can be cleared** by the browser or by accident. Sync or a regular export protects your games

## 9. Open questions

1. Which computers and browsers will you use? Step 1 tests on those
