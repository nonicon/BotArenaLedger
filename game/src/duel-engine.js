// BotArena Ledger — the sealed-bid duel engine.
//
// Rules implemented exactly as the brief states them:
//   * A duel is exactly 30 delivery orders. Each order needs 1 to 5 capacity
//     units and pays at most (its price ceiling) 8 to 28 points.
//   * Each bot starts each playing with 24 capacity units.
//   * On every order both bots see the order size, the price ceiling and
//     their own remaining capacity. Each submits one hidden integer bid,
//     or passes.
//   * A bid is valid only if it is above the bot's cost (3 points per
//     capacity unit) and not above the price ceiling, and the bot has
//     enough capacity left. An invalid bid counts as a pass, with the
//     reason recorded in the log.
//   * The lowest valid bid wins the order. On equal bids, Seat 1 has
//     priority — fixed, and shown in the app.
//   * The winner spends the capacity and earns its own bid minus its cost.
//   * An order on which no valid bid is made goes to nobody.
//   * Every order sequence is played twice with the seats swapped, each
//     bot starting each playing again with 24 capacity. The higher total
//     score wins the duel; equal totals are a draw.
//
// Everything is deterministic: the order sequence comes from a seeded
// PRNG, and each bot that wants randomness receives a seeded stream, so
// the same seed and the same two bots always produce the same duel log.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 1; // Seat 1 wins equal bids. Fixed.

/** Hash any seed (number or string) to a 32-bit integer. */
export function hashSeed(seed) {
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small deterministic PRNG stream from a 32-bit seed. */
export function seededRandom(seed) {
  let state = hashSeed(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 orders for a seed: size 1..5, ceiling 8..28, in fixed order. */
export function generateOrders(seed) {
  const random = seededRandom(`orders:${seed}`);
  const orders = [];
  for (let index = 0; index < ORDERS_PER_DUEL; index++) {
    orders.push({
      index,
      size: 1 + Math.floor(random() * 5),
      ceiling: 8 + Math.floor(random() * 21),
    });
  }
  return orders;
}

/**
 * Why a bid is invalid, or null when it is valid. A pass (null, undefined
 * or the string "pass") is not invalid; it is reported separately.
 */
export function bidProblem(bid, order, capacityLeft) {
  if (bid === null || bid === undefined || bid === 'pass') return null;
  if (!Number.isInteger(bid)) return 'not an integer bid';
  if (order.size > capacityLeft) return 'not enough capacity left';
  if (bid <= COST_PER_UNIT * order.size) {
    return `not above cost (${COST_PER_UNIT * order.size})`;
  }
  if (bid > order.ceiling) return `above the ceiling (${order.ceiling})`;
  return null;
}

function isPass(bid) {
  return bid === null || bid === undefined || bid === 'pass';
}

/**
 * Play one order. `seatBots` is [seat1Bot, seat2Bot]; `state` carries each
 * seat's capacity and score. Returns the log entry for the order and
 * mutates `state`. Both bots are asked before either bid is revealed:
 * the bids are sealed.
 */
function playOrder(order, seatBots, state, history, randomForSeat) {
  const cost = COST_PER_UNIT * order.size;
  const bids = seatBots.map((bot, seat) =>
    bot.bid({
      botId: bot.id,
      seat: seat + 1,
      order: { index: order.index, size: order.size, ceiling: order.ceiling },
      cost,
      capacityLeft: state[seat].capacityLeft,
      ordersLeft: ORDERS_PER_DUEL - order.index,
      score: state[seat].score,
      history: history.slice(),
      random: randomForSeat[seat],
    }),
  );

  const problems = bids.map((bid, seat) =>
    bidProblem(bid, order, state[seat].capacityLeft),
  );
  const valid = bids.map((bid, seat) => !isPass(bid) && problems[seat] === null);

  let winnerSeat = null;
  let reason;
  if (valid[0] && valid[1]) {
    if (bids[0] < bids[1]) {
      winnerSeat = 0;
      reason = `Seat 1 bid lower (${bids[0]} < ${bids[1]}), so Seat 1 wins.`;
    } else if (bids[1] < bids[0]) {
      winnerSeat = 1;
      reason = `Seat 2 bid lower (${bids[1]} < ${bids[0]}), so Seat 2 wins.`;
    } else {
      winnerSeat = TIE_PRIORITY_SEAT - 1;
      reason = `Equal bids (${bids[0]}): Seat ${TIE_PRIORITY_SEAT} has fixed tie priority, so Seat ${TIE_PRIORITY_SEAT} wins.`;
    }
  } else if (valid[0] || valid[1]) {
    winnerSeat = valid[0] ? 0 : 1;
    const loser = 1 - winnerSeat;
    const why = isPass(bids[loser])
      ? `Seat ${loser + 1} passed`
      : `Seat ${loser + 1}'s bid was invalid (${problems[loser]})`;
    reason = `${why}; Seat ${winnerSeat + 1}'s valid bid of ${bids[winnerSeat]} wins unopposed.`;
  } else {
    const describe = (seat) =>
      isPass(bids[seat])
        ? `Seat ${seat + 1} passed`
        : `Seat ${seat + 1}'s bid was invalid (${problems[seat]})`;
    reason = `No valid bid (${describe(0)}; ${describe(1)}), so the order goes to nobody.`;
  }

  let profit = 0;
  if (winnerSeat !== null) {
    profit = bids[winnerSeat] - cost;
    state[winnerSeat].capacityLeft -= order.size;
    state[winnerSeat].score += profit;
  }

  return {
    index: order.index,
    size: order.size,
    ceiling: order.ceiling,
    cost,
    bids: bids.map((bid) => (isPass(bid) ? null : bid)),
    problems,
    winnerSeat: winnerSeat === null ? null : winnerSeat + 1,
    winnerBot: winnerSeat === null ? null : seatBots[winnerSeat].id,
    profit,
    capacityAfter: state.map((s) => s.capacityLeft),
    scoreAfter: state.map((s) => s.score),
    reason,
  };
}

/**
 * Run a full duel: the seed's 30 orders played twice, seats swapped for
 * the second playing, 24 capacity each at the start of each playing.
 * `botA` sits in Seat 1 for the first playing. Returns the duel log
 * (without its hash; see duel-log.js).
 */
export function runSealedBidDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const playings = [];
  const totals = { [botA.id]: 0, [botB.id]: 0 };

  for (let playing = 0; playing < 2; playing++) {
    const seatBots = playing === 0 ? [botA, botB] : [botB, botA];
    const state = seatBots.map(() => ({
      capacityLeft: START_CAPACITY,
      score: 0,
    }));
    const randomForSeat = seatBots.map((bot) =>
      seededRandom(`bot:${seed}:${playing}:${bot.id}`),
    );
    const rounds = [];
    for (const order of orders) {
      rounds.push(playOrder(order, seatBots, state, rounds, randomForSeat));
    }
    const scores = {
      [seatBots[0].id]: state[0].score,
      [seatBots[1].id]: state[1].score,
    };
    totals[botA.id] += scores[botA.id];
    totals[botB.id] += scores[botB.id];
    playings.push({
      playing: playing + 1,
      seats: seatBots.map((bot) => bot.id),
      startCapacity: START_CAPACITY,
      rounds,
      scores,
    });
  }

  const winner =
    totals[botA.id] === totals[botB.id]
      ? null
      : totals[botA.id] > totals[botB.id]
        ? botA.id
        : botB.id;

  return {
    app: 'BotArena Ledger',
    logVersion: 1,
    seed: String(seed),
    bots: [botA.id, botB.id],
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    orders,
    playings,
    totals,
    winner,
    result:
      winner === null
        ? `Draw, ${totals[botA.id]}–${totals[botB.id]}`
        : `${winner === botA.id ? botA.name : botB.name} wins ${totals[winner]}–${totals[winner === botA.id ? botB.id : botA.id]}`,
  };
}
