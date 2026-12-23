# BotArena Ledger

[![make.fun competition](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/nonicon/BotArenaLedger/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/nonicon/BotArenaLedger/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bot strategies bid on
delivery orders under sealed-bid rules, and every duel can be reopened
from its seed and stepped through order by order — the seed and a hash
of the duel log stay on screen while you do. Static files only, no
build step, no network requests, no tracking.

## How to open the app

Serve the `game/` folder with any static HTTP server and open it in a
desktop browser:

```sh
node serve.ts          # then open http://localhost:8080
```

(`game/index.html` is the entry page; ES modules need an HTTP origin, so
open it through the server rather than by double-clicking the file.)

## The duel rules

- A duel has exactly **30 delivery orders**. Each order needs **1 to 5
  capacity units** and pays at most its **price ceiling of 8 to 28
  points**.
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and
  their own remaining capacity. Each submits one **hidden integer bid**,
  or passes.
- A bid is valid only if it is **above the bot's cost (3 points per
  capacity unit)** and **not above the price ceiling**, and the bot has
  enough capacity left. An invalid bid counts as a pass, and the log
  records why.
- The **lowest valid bid wins** the order. On equal bids, **Seat 1 has
  fixed priority** (shown with a pin on the Seat 1 card).
- The winner spends the capacity and earns **its own bid minus its
  cost**. An order with no valid bid goes to **nobody**.
- Every order sequence is played **twice with the seats swapped**, each
  bot starting each playing again with 24 capacity. The higher total
  score wins the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause,
   step forward and back through all 60 orders (two playings), with both
   sealed bids, the winner, capacity left and running score visible.
2. **Replay** — open any finished duel from its seed and step through
   every order; each order explains why it was won or lost, and the seed
   and duel-log hash are shown large and verified against the log.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both
   seat orders), with wins, draws, losses, league points (3 per win, 1
   per draw) and average score.
4. **Version comparison** — bot version X and version Y against the same
   three opponents on the same seeds: the score difference, and every
   order where the result changed.
5. **Developer** — the bot interface, plus JSON export and import of a
   full duel log (import verifies the log hash before opening it).

## Determinism

The same seed and the same two bots always produce exactly the same duel
log: orders come from a seeded PRNG and bots that want randomness receive
a seeded stream. The replay screen shows the seed and a short hash of
the log, recomputed from the log's contents.

## Built-in bots

Six deterministic reference bots ship with the app: **Sprint** (minimum
bid, wins volume), **Marge** (ceiling − 1, bids for margin), **Taktik
v1** and **Taktik v2** (adaptive; v2 prices capacity scarcity and asks
the full ceiling once the opponent cannot fit an order), **Ledger**
(balanced) and **Zufall-fix** (seeded pseudo-random).

## The bot interface

A bot is a JavaScript object whose `bid(state)` function receives the
visible state and returns one hidden integer bid, or `null` to pass:

```js
const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  strategy: 'Asks cost + a third of the headroom.',
  bid(state) {
    // state.order { index, size, ceiling }, state.cost,
    // state.capacityLeft, state.ordersLeft, state.score,
    // state.history (past orders, bids revealed),
    // state.random (seeded PRNG stream)
    const headroom = state.order.ceiling - state.cost;
    if (headroom < 2) return null;
    return state.cost + Math.ceil(headroom / 3);
  },
};
```

## How to add a bot

Add the object to `REFERENCE_BOTS` in `game/src/reference-bots.js`. It
then appears in the arena selectors, the round-robin leaderboard and the
version comparison automatically — no other wiring.

## Layout

- `game/index.html` — the page and its styles.
- `game/src/duel-engine.js` — the sealed-bid rules and duel runner.
- `game/src/reference-bots.js` — the bot interface and built-in bots.
- `game/src/duel-log.js` — log hashing, JSON export and import.
- `game/src/league-and-versions.js` — leaderboard and version comparison.
- `game/src/arena-app.js` — the five screens.
- `main.ts` — writes `game/`, `screenshots/` and `dossier.json` to
  `/output` (Node 22, standard library only).
- `serve.ts` — local static server for `game/`.

No third-party libraries are used. The only vendored file is make.fun's
own `vendor/makefun-game.ts`, used unchanged by `main.ts` to build the
dossier, as the kit requires.

## License

MIT — see [LICENSE](LICENSE).
