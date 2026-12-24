# Plan: Go study app

**Goal:** Sabaki in the browser with KataGo built in and the best study parts of KaTrain. It records your games, reviews them, and turns your mistakes into drills. It opens on any computer, like the [Chinese app](https://florianpein.github.io/chinese/).
**Learner:** 3 kyu
**Status:** plan only, updated 2026-12-24. Nothing is built.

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
| Territory | Who is expected to own what, shown on the board |
| Teaching game | Play KataGo at a chosen level; it warns you after a bad move and lets you take it back |

## 4. The features

### 4.1 Record games

- **Play it in:** a recording mode for games over the board. Only click the moves; analysis is off, a wrong move is quickly corrected, and players, komi, rules and result are entered
- **Import:** SGF file, several at once, pasted text, or from Online-Go by link or user name (Online-Go lets web pages fetch games; checked 2026-12-24). Other servers: export the SGF there and open it here
- **Games against KataGo** in the app are recorded by themselves
- **Library:** all games in a list with date, opponent, colour, result and whether reviewed; search and filter

### 4.2 Review

1. KataGo goes through the whole game quickly, then looks longer at the moves that lost most
2. You go through the biggest mistakes. **You first try to find a better move yourself**, then KataGo shows its own and the sequence
3. For each: **Add to drills**, skip, or write a comment
4. The reviewed game is saved as SGF with the comments and variations

**Mistakes that suit 3 kyu:** not every point KataGo finds is worth learning. Its human-style network predicts what players of a given rank play. A move that 3 kyu players often miss but 1 dan players find is a good drill; one that hardly any amateur finds is not. This is a filter you can switch off.

### 4.3 Drills

- The position is shown; you play a move. KataGo's answer is prepared when the drill is made, so drills are instant and work on weak computers
- **Every good move counts:** any move that loses less than a limit (e.g. 1 point) is right. Another move can be checked with KataGo on the spot
- Afterwards: your move in the game, the best sequence, your comment
- Drills come back on the Chinese app's schedule (1, 3, 7, 14, 30 days, …) with the same five buttons; `srs.js` is taken over
- The board is randomly turned, mirrored and colours swapped, so you learn the shape and not the picture
- Labels: opening, middle game, endgame, or your own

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
- **Sync:** as in the Chinese app, with a GitHub token per device, but into a **separate private repository** (e.g. `go-games`). Games name your opponents, so they shouldn't be public
- Games are plain SGF files there, so they stay usable in any Go program

## 6. How it is built

| Part | How |
|------|-----|
| Sabaki's screen | Its desktop functions mostly go through one object, `window.sabaki`; we write a browser version. About a dozen other files use Electron or files directly and need small changes |
| KataGo | In a background worker, behind the interface Sabaki uses for engines |
| Networks | A small one at first (4–6 MB), a strong one (49 MB) as a choice, kept by the browser. The human-style network for 4.2 is a further, larger download; its host doesn't let web pages fetch it, so it needs its own solution |
| Our features | In their own files, apart from Sabaki's, so that its updates can still be taken over |
| Language | JavaScript with Preact, as in Sabaki. web-katrain is TypeScript with React: its engine and calculations can be taken over, its screens are rebuilt in Sabaki's style |

Speed depends on the computer: reviewing a game is quick with a good graphics card and can take many minutes on a weak laptop.

## 7. Steps

Each step ends with something you can use, except the trial.

| Step | Result | Done when |
|------|--------|-----------|
| 1. Trial | KataGo analyses a position on a test page; Sabaki's screen opens in a browser | Works on your computers. If Sabaki turns out too hard to move: start from web-katrain and restyle it |
| 2. Board and recording | Sabaki online: play, variations, comments, SGF, recording mode, library | You have recorded a real game |
| 3. KataGo | Candidate moves, graph, territory, play against it | Results close to desktop KataGo with the same network |
| 4. Review | Whole-game analysis, coloured moves, report, going through mistakes | You have reviewed a real game |
| 5. Drills | Add mistakes, daily session, schedule, sync | A mistake comes back on the right day, on two devices |
| 6. Opening training | Your openings, tree, repertoire; then guess the move, joseki | |
| 7. Endgame training | Finish the game, biggest move, value, counting | |
| 8. Next | You decide. Ideas: life and death problems, statistics over time, teaching games | |

## 8. Risks

- **The browser versions of KataGo are new** and mostly the work of single authors. We keep a fixed copy of the version that works
- **Page headers:** KataGo's threads need headers GitHub Pages can't send. web-katrain solves this with a service worker; we do the same
- **Browser storage can be cleared** by the browser or by accident. Sync or a regular export protects your games

## 9. Open questions

1. Where do you play: over the board, Online-Go, Fox, KGS, other? It decides which way of recording is built first
2. Which computers and browsers will you use? Step 1 tests on those
