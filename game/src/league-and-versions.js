// BotArena Ledger — the round-robin leaderboard and version comparison.
//
// Leaderboard: every pair of built-in bots duels in both seat orders
// (each duel itself plays the order sequence twice with seats swapped).
// League points are 3 per win, 1 per draw; average score is the mean
// duel total. Seeds are fixed, so the table is the same on every load.
//
// Version comparison: bot version X and version Y each face the same
// three opponents on the same seeds. The report shows the score
// difference per opponent and lists every order whose result changed
// between the two versions.

import { runSealedBidDuel } from './duel-engine.js';

export const LEAGUE_SEED = 'league-2026';
export const VERSION_SEEDS = ['compare-1', 'compare-2', 'compare-3'];

/** Run the full round-robin and return sorted standings plus the matrix. */
export function runRoundRobinLeaderboard(bots, seed = LEAGUE_SEED) {
  const table = new Map(
    bots.map((bot) => [
      bot.id,
      { bot, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0 },
    ]),
  );
  const matrix = {};
  for (const a of bots) matrix[a.id] = {};
  const record = (bot, log) => {
    const row = table.get(bot.id);
    row.played += 1;
    row.scoreFor += log.totals[bot.id];
    if (log.winner === bot.id) {
      row.wins += 1;
      row.points += 3;
    } else if (log.winner === null) {
      row.draws += 1;
      row.points += 1;
    } else {
      row.losses += 1;
    }
  };
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const a = bots[i];
      const b = bots[j];
      // Both seat orders: a starts in Seat 1 in one duel, b in the other.
      for (const [first, second] of [
        [a, b],
        [b, a],
      ]) {
        const log = runSealedBidDuel(first, second, `${seed}:${first.id}-vs-${second.id}`);
        matrix[first.id][second.id] = log;
        record(a, log);
        record(b, log);
      }
    }
  }
  const standings = [...table.values()]
    .map((row) => ({ ...row, averageScore: row.scoreFor / row.played }))
    .sort(
      (x, y) =>
        y.points - x.points ||
        y.averageScore - x.averageScore ||
        x.bot.name.localeCompare(y.bot.name),
    );
  return { standings, matrix, seed };
}

function orderKey(playing, round) {
  return `P${playing} #${round.index + 1}`;
}

/**
 * Compare two bot versions against the same opponents on the same seeds.
 * Returns per-opponent totals for both versions, the overall difference,
 * and the list of orders whose winner or profit changed.
 */
export function compareBotVersions(versionX, versionY, opponents, seeds = VERSION_SEEDS) {
  const rows = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;

  opponents.forEach((opponent, i) => {
    const seed = seeds[i % seeds.length];
    const logX = runSealedBidDuel(versionX, opponent, seed);
    const logY = runSealedBidDuel(versionY, opponent, seed);
    totalX += logX.totals[versionX.id];
    totalY += logY.totals[versionY.id];
    rows.push({
      opponent,
      seed,
      scoreX: logX.totals[versionX.id],
      scoreY: logY.totals[versionY.id],
      opponentScoreX: logX.totals[opponent.id],
      opponentScoreY: logY.totals[opponent.id],
      resultX: logX.winner === versionX.id ? 'Win' : logX.winner === null ? 'Draw' : 'Loss',
      resultY: logY.winner === versionY.id ? 'Win' : logY.winner === null ? 'Draw' : 'Loss',
    });

    // The version bot sits in Seat 1 in playing 1 and Seat 2 in playing 2
    // in both duels, so rounds line up order by order.
    for (let p = 0; p < 2; p++) {
      const roundsX = logX.playings[p].rounds;
      const roundsY = logY.playings[p].rounds;
      for (let r = 0; r < roundsX.length; r++) {
        const x = roundsX[r];
        const y = roundsY[r];
        const xWon = x.winnerBot === versionX.id;
        const yWon = y.winnerBot === versionY.id;
        const xProfit = xWon ? x.profit : 0;
        const yProfit = yWon ? y.profit : 0;
        if (xWon !== yWon || xProfit !== yProfit) {
          changedOrders.push({
            opponent: opponent.name,
            seed,
            order: orderKey(p + 1, x),
            size: x.size,
            ceiling: x.ceiling,
            bidX: x.bids[p === 0 ? 0 : 1],
            bidY: y.bids[p === 0 ? 0 : 1],
            outcomeX: xWon ? `won +${xProfit}` : x.winnerBot ? 'lost' : 'nobody',
            outcomeY: yWon ? `won +${yProfit}` : y.winnerBot ? 'lost' : 'nobody',
          });
        }
      }
    }
  });

  return { rows, changedOrders, totalX, totalY, difference: totalY - totalX };
}
