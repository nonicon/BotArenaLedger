// BotArena Ledger — the bot interface and the built-in reference bots.
//
// A bot is a plain object with an id, a name, a one-line strategy note and
// a `bid(state)` function. The engine calls `bid` once per order, before
// either bid is revealed. The state a bot may use is exactly what the
// rules let it see:
//
//   state.botId, seat   who the bot is and which seat it holds (1 or 2)
//   state.order         { index, size, ceiling } — the order on the table
//   state.cost          3 points per capacity unit, times the size
//   state.capacityLeft  the bot's own remaining capacity (starts at 24)
//   state.ordersLeft    orders still to play, including this one
//   state.score         the bot's own score so far in this playing
//   state.history       past orders of this playing, bids revealed
//   state.random        a seeded PRNG stream: the only randomness a bot
//                       may use, so replays stay deterministic
//
// `bid` returns one hidden integer bid, or null to pass. A bid is valid
// only above cost, at or below the ceiling, with enough capacity left;
// anything else counts as a pass and the log says why.
//
// To add a bot: write an object like the ones below and add it to
// REFERENCE_BOTS. It then appears in the arena, the leaderboard and the
// version comparison automatically.

/** Clamp a wanted bid into the valid range, or pass if none exists. */
function validBidOrPass(wanted, state) {
  const lowest = state.cost + 1;
  if (state.order.size > state.capacityLeft) return null;
  if (lowest > state.order.ceiling) return null;
  return Math.min(state.order.ceiling, Math.max(lowest, Math.round(wanted)));
}

/** Headroom: how much profit the ceiling leaves above cost. */
function headroom(state) {
  return state.order.ceiling - state.cost;
}

export const REFERENCE_BOTS = [
  {
    id: 'sprint',
    name: 'Sprint',
    strategy: 'Bids the minimum, cost + 1, to win volume while capacity lasts.',
    bid(state) {
      return validBidOrPass(state.cost + 1, state);
    },
  },
  {
    id: 'marge',
    name: 'Marge',
    strategy: 'Bids for margin: ceiling − 1, and only when the headroom is at least 6.',
    bid(state) {
      if (headroom(state) < 6) return null;
      return validBidOrPass(state.order.ceiling - 1, state);
    },
  },
  {
    id: 'taktik-v1',
    name: 'Taktik v1',
    strategy: 'Adaptive, first version: asks cost + 45% of the headroom, whatever the order.',
    bid(state) {
      return validBidOrPass(state.cost + Math.max(1, headroom(state) * 0.45), state);
    },
  },
  {
    id: 'taktik-v2',
    name: 'Taktik v2',
    strategy:
      'Adaptive, second version: prices capacity scarcity — cheaper bids when capacity is plentiful, passes thin orders early to save room.',
    bid(state) {
      const room = headroom(state);
      if (room < 2) return null;
      // The revealed history shows what the opponent has spent: once it
      // cannot fit this order, there is no rival bid to beat, so ask the
      // full ceiling instead of discounting against nobody.
      const opponentSpent = state.history
        .filter((round) => round.winnerBot && round.winnerBot !== state.botId)
        .reduce((sum, round) => sum + round.size, 0);
      if (24 - opponentSpent < state.order.size) {
        return validBidOrPass(state.order.ceiling, state);
      }
      const capacityShare = state.capacityLeft / 24;
      const lateGame = state.ordersLeft <= 8;
      // Thin profit per unit is not worth scarce capacity early on.
      if (!lateGame && room / state.order.size < 1.2 && capacityShare < 0.6) {
        return null;
      }
      const share = lateGame ? 0.35 : 0.55 + 0.25 * (1 - capacityShare);
      return validBidOrPass(state.cost + Math.max(1, room * share), state);
    },
  },
  {
    id: 'ledger',
    name: 'Ledger',
    strategy: 'Balanced bookkeeper: cost + a third of the headroom, passes headroom under 2.',
    bid(state) {
      if (headroom(state) < 2) return null;
      return validBidOrPass(state.cost + Math.ceil(headroom(state) / 3), state);
    },
  },
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    strategy: 'Seeded pseudo-random: uniform valid bid, passes about one order in seven.',
    bid(state) {
      const lowest = state.cost + 1;
      if (state.order.size > state.capacityLeft) return null;
      if (lowest > state.order.ceiling) return null;
      if (state.random() < 0.14) return null;
      const span = state.order.ceiling - lowest + 1;
      return lowest + Math.floor(state.random() * span);
    },
  },
];

export function botById(id) {
  return REFERENCE_BOTS.find((bot) => bot.id === id) || REFERENCE_BOTS[0];
}
