// BotArena Ledger — the five screens, all driven by the real duel engine.
//
// Arena: pick two bots and a seed, play the duel order by order.
// Replay: reopen any duel from its seed and step through why each order
// was won or lost, with the seed and log hash shown large.
// Leaderboard: round-robin of all built-in bots, both seat orders.
// Versions: two bot versions against the same opponents on the same
// seeds, with every changed order listed.
// Developer: the bot interface, plus JSON export and import of a full
// duel log (import verifies the log hash).

import { runSealedBidDuel, START_CAPACITY } from './duel-engine.js';
import { REFERENCE_BOTS, botById } from './reference-bots.js';
import { signDuelLog, exportDuelLogJson, importDuelLogJson, hashDuelLog } from './duel-log.js';
import { runRoundRobinLeaderboard, compareBotVersions } from './league-and-versions.js';

const app = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const SCREENS = [
  ['arena', 'Arena'],
  ['replay', 'Replay'],
  ['leaderboard', 'Leaderboard'],
  ['versions', 'Version comparison'],
  ['developer', 'Developer'],
];

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get('shot') || 'arena',
  arena: { a: 'taktik-v2', b: 'marge', seed: params.get('seed') || 'arena-50', cursor: 0, timer: null },
  replay: { a: 'taktik-v2', b: 'marge', seed: params.get('seed') || 'arena-50', cursor: 0, log: null },
  versions: { x: 'taktik-v1', y: 'taktik-v2' },
  devStatus: '',
};
if (state.screen === 'arena') state.arena.cursor = 16;
if (state.screen === 'replay') state.replay.cursor = 46;

const esc = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);

function botOptions(selected) {
  return REFERENCE_BOTS.map(
    (bot) =>
      `<option value="${bot.id}" ${bot.id === selected ? 'selected' : ''}>${esc(bot.name)}</option>`,
  ).join('');
}

function seedBar(log, extra = '') {
  return `<div class="seedbar">
    <div><div class="label">SEED</div><div class="value">${esc(log.seed)}</div></div>
    <div><div class="label">DUEL LOG HASH</div><div class="value hash">#${log.hash}</div></div>
    <div class="verified">✓ same seed + same bots = same log</div>${extra}
  </div>`;
}

function rulesStrip() {
  return `<div class="rules">
    <span><b>30</b> orders</span><span><b>24</b> capacity each, reset per playing</span>
    <span>cost <b>3</b> pts / unit</span><span>valid bid: <b>above cost, at or below ceiling</b></span>
    <span><b>lowest</b> valid bid wins, earns bid − cost</span>
    <span>equal bids: <b>Seat 1</b> priority (fixed)</span>
    <span>no valid bid: order goes to <b>nobody</b></span>
    <span>sequence played <b>twice, seats swapped</b></span>
  </div>`;
}

/** Flatten a log's two playings into 60 rounds with their playing number. */
function flatRounds(log) {
  return log.playings.flatMap((playing) =>
    playing.rounds.map((round) => ({ ...round, playing: playing.playing, seats: playing.seats })),
  );
}

function capacityBar(left, colour) {
  let cells = '';
  for (let i = 0; i < START_CAPACITY; i++) {
    cells += `<i class="${i < left ? `full ${colour}` : ''}"></i>`;
  }
  return `<div class="capbar">${cells}</div>`;
}

function bidVerdict(round, seat) {
  if (!round) return '<span class="verdict passed">sealed…</span>';
  const bid = round.bids[seat];
  if (round.winnerSeat === seat + 1) {
    return `<span class="verdict won">WINS ORDER · +${round.profit} pts</span>`;
  }
  if (bid === null) return '<span class="verdict passed">passed</span>';
  if (round.problems[seat]) {
    return `<span class="verdict lost">invalid — ${esc(round.problems[seat])}</span>`;
  }
  return '<span class="verdict lost">outbid</span>';
}

/** The shared duel view used by both the arena and the replay screen. */
function duelView(log, cursor) {
  const rounds = flatRounds(log);
  const current = cursor > 0 ? rounds[cursor - 1] : null;
  const playingIndex = current ? current.playing - 1 : 0;
  const seats = log.playings[playingIndex].seats.map(botById);
  const upcoming = rounds[Math.min(cursor, rounds.length - 1)];
  const shownOrder = current || upcoming;

  const botCard = (seat) => {
    const bot = seats[seat];
    const capacity = current ? current.capacityAfter[seat] : START_CAPACITY;
    const score = current ? current.scoreAfter[seat] : 0;
    const bid = current ? current.bids[seat] : null;
    const isWinner = current && current.winnerSeat === seat + 1;
    return `<section class="botcard seat${seat + 1} ${isWinner ? 'winner' : ''}">
      <div class="seatline"><span>SEAT ${seat + 1}</span>
        ${seat === 0 ? '<span class="pin">⚑ tie priority</span>' : '<span></span>'}</div>
      <div class="botname">${esc(bot.name)}</div>
      <div class="strategy">${esc(bot.strategy)}</div>
      <div class="scoreline"><div class="score">${score}</div>
        <div class="scorelabel">points<br>this playing</div></div>
      <div class="caplabel"><span>CAPACITY LEFT</span><span>${capacity} / ${START_CAPACITY}</span></div>
      ${capacityBar(capacity, seat === 0 ? 'amber' : 'teal')}
      <div class="bidcard"><div><div class="bidlabel">SEALED BID</div>${bidVerdict(current, seat)}</div>
        <div class="bidvalue">${current ? (bid === null ? 'pass' : bid) : '•••'}</div></div>
    </section>`;
  };

  const chips = rounds
    .map((round, i) => {
      const cls =
        round.winnerSeat === 1 ? 'seat1won' : round.winnerSeat === 2 ? 'seat2won' : 'nobody';
      const swap = i === 30 ? '<span class="swap">⇄ seats swap · capacity resets to 24</span>' : '';
      return `${swap}<span class="chip ${i < cursor ? cls : ''} ${i === cursor - 1 ? 'current' : ''}"
        data-cursor="${i + 1}" title="Playing ${round.playing}, order ${round.index + 1}">${round.index + 1}</span>`;
    })
    .join('');

  const finished = cursor >= rounds.length;
  return `
  <div class="duelgrid">
    ${botCard(0)}
    <section class="ordercard">
      <div class="playing">PLAYING ${playingIndex + 1} OF 2 ${playingIndex === 1 ? '· SEATS SWAPPED' : ''}</div>
      <div class="orderno">Order ${shownOrder.index + 1} / 30</div>
      <div class="pips">${'<i class="full"></i>'.repeat(shownOrder.size)}${'<i></i>'.repeat(5 - shownOrder.size)}</div>
      <div class="orderfacts">
        <div class="fact"><div class="k">SIZE</div><div class="v">${shownOrder.size} units</div></div>
        <div class="fact"><div class="k">PRICE CEILING</div><div class="v">${shownOrder.ceiling} pts</div></div>
        <div class="fact"><div class="k">COST (3 × SIZE)</div><div class="v">${shownOrder.cost} pts</div></div>
        <div class="fact"><div class="k">VALID BIDS</div><div class="v">${
          shownOrder.cost + 1 <= shownOrder.ceiling
            ? `${shownOrder.cost + 1}–${shownOrder.ceiling}`
            : 'none possible'
        }</div></div>
      </div>
      <p style="color:var(--muted);font-weight:650">Lowest valid bid wins and earns bid − cost.<br>
      Equal bids go to Seat 1.</p>
    </section>
    ${botCard(1)}
  </div>
  <div class="reason">${finished
    ? `🏆 Duel result: <b>${esc(log.result)}</b> over both playings (totals ${log.totals[log.bots[0]]}–${log.totals[log.bots[1]]}).`
    : current
      ? `Why: ${esc(current.reason)}`
      : 'Bids are sealed. Step or press play to reveal the first order.'}</div>
  <div class="timeline">${chips}</div>
  ${rulesStrip()}`;
}

function transportButtons(prefix, cursor, total) {
  return `<button class="action" data-act="${prefix}-back" ${cursor <= 0 ? 'disabled' : ''}>⏮ Step back</button>
    <button class="action primary" data-act="${prefix}-play">${state.arena.timer && prefix === 'arena' ? '⏸ Pause' : '▶ Play'}</button>
    <button class="action" data-act="${prefix}-step" ${cursor >= total ? 'disabled' : ''}>Step forward ⏭</button>
    <span style="color:var(--muted);font-weight:750">order ${Math.min(cursor, total)} / ${total}</span>`;
}

function renderArena() {
  const s = state.arena;
  const log = signDuelLog(runSealedBidDuel(botById(s.a), botById(s.b), s.seed));
  s.log = log;
  app.innerHTML = `
    ${seedBar(log)}
    <div class="controls">
      <div class="field"><label>BOT A (SEAT 1 FIRST)</label>
        <select id="arena-a">${botOptions(s.a)}</select></div>
      <div class="field"><label>BOT B</label>
        <select id="arena-b">${botOptions(s.b)}</select></div>
      <div class="field"><label>SEED</label>
        <input type="text" id="arena-seed" value="${esc(s.seed)}" size="14"></div>
      <button class="action primary" data-act="arena-new">New duel</button>
      ${transportButtons('arena', s.cursor, 60)}
    </div>
    ${duelView(log, s.cursor)}`;
  bindDuelControls('arena');
}

function renderReplay() {
  const s = state.replay;
  const log = s.log || signDuelLog(runSealedBidDuel(botById(s.a), botById(s.b), s.seed));
  s.log = log;
  const verified = hashDuelLog(log) === log.hash;
  const rounds = flatRounds(log);
  const rows = rounds
    .map(
      (round, i) => `<tr ${i === s.cursor - 1 ? 'style="background:#22304f"' : ''}>
        <td>P${round.playing} #${round.index + 1}</td>
        <td class="num">${round.size}</td><td class="num">${round.ceiling}</td>
        <td class="num">${round.bids[0] ?? 'pass'}</td><td class="num">${round.bids[1] ?? 'pass'}</td>
        <td>${round.winnerBot ? esc(botById(round.winnerBot).name) : 'nobody'}</td>
        <td class="num">${round.profit ? `+${round.profit}` : '—'}</td>
        <td style="color:var(--muted)">${esc(round.reason)}</td></tr>`,
    )
    .join('');
  app.innerHTML = `
    ${seedBar(log, `<div class="verified">${verified ? '✓ hash verified against log contents' : '✗ HASH MISMATCH'}</div>`)}
    <div class="controls">
      <div class="field"><label>BOT A</label><select id="replay-a">${botOptions(s.a)}</select></div>
      <div class="field"><label>BOT B</label><select id="replay-b">${botOptions(s.b)}</select></div>
      <div class="field"><label>SEED</label>
        <input type="text" id="replay-seed" value="${esc(s.seed)}" size="14"></div>
      <button class="action primary" data-act="replay-open">Open replay from seed</button>
      ${transportButtons('replay', s.cursor, 60)}
    </div>
    ${duelView(log, s.cursor)}
    <h2 style="margin:20px 0 10px">Every order, and why it went the way it did</h2>
    <div class="scrollbox"><table>
      <tr><th>Order</th><th class="num">Size</th><th class="num">Ceiling</th>
      <th class="num">Seat 1 bid</th><th class="num">Seat 2 bid</th><th>Winner</th>
      <th class="num">Profit</th><th>Why</th></tr>${rows}
    </table></div>`;
  bindDuelControls('replay');
}

function renderLeaderboard() {
  const { standings, seed } = runRoundRobinLeaderboard(REFERENCE_BOTS);
  const rows = standings
    .map(
      (row, i) => `<tr><td class="rank">${i + 1}</td>
        <td><b style="font-size:19px">${esc(row.bot.name)}</b><br>
          <span style="color:var(--muted);font-size:13.5px">${esc(row.bot.strategy)}</span></td>
        <td class="num">${row.played}</td><td class="num">${row.wins}</td>
        <td class="num">${row.draws}</td><td class="num">${row.losses}</td>
        <td class="num" style="font-size:20px;font-weight:850;color:var(--amber)">${row.points}</td>
        <td class="num">${row.averageScore.toFixed(1)}</td></tr>`,
    )
    .join('');
  app.innerHTML = `
    <h1 style="margin:8px 0 4px;font-size:36px">Leaderboard — round-robin league</h1>
    <p style="color:var(--muted);font-size:16px;margin:0 0 14px">
      Every pair of built-in bots duels in <b>both seat orders</b> (each duel plays its
      30 orders twice with seats swapped). League points: <b>3 per win, 1 per draw</b>.
      Fixed league seed <span style="font-family:var(--mono)">${seed}</span> — the table is
      identical on every load.</p>
    <table><tr><th>#</th><th>Bot</th><th class="num">Played</th><th class="num">Wins</th>
      <th class="num">Draws</th><th class="num">Losses</th><th class="num">League points</th>
      <th class="num">Average score</th></tr>${rows}</table>
    <div class="panel devstrip">
      <b>Developer:</b><span>a bot is one function —</span>
      <code>bid(state) → integer bid | null to pass</code>
      <span>with JSON export / import of the full duel log on the Developer tab.</span>
    </div>
    ${rulesStrip()}`;
}

function renderVersions() {
  const s = state.versions;
  const opponents = ['sprint', 'marge', 'zufall-fix'].map(botById);
  const report = compareBotVersions(botById(s.x), botById(s.y), opponents);
  const xName = botById(s.x).name;
  const yName = botById(s.y).name;
  const rows = report.rows
    .map(
      (row) => `<tr><td><b>${esc(row.opponent.name)}</b></td>
        <td style="font-family:var(--mono)">${esc(row.seed)}</td>
        <td class="num">${row.scoreX} (${row.resultX})</td>
        <td class="num">${row.scoreY} (${row.resultY})</td>
        <td class="num" style="font-weight:850;color:${row.scoreY >= row.scoreX ? 'var(--green)' : 'var(--red)'}">
          ${row.scoreY - row.scoreX >= 0 ? '+' : ''}${row.scoreY - row.scoreX}</td></tr>`,
    )
    .join('');
  const changed = report.changedOrders
    .slice(0, 40)
    .map(
      (change) => `<tr><td>${esc(change.opponent)}</td><td>${change.order}</td>
        <td class="num">${change.size}</td><td class="num">${change.ceiling}</td>
        <td class="num">${change.bidX ?? 'pass'}</td><td class="num">${change.bidY ?? 'pass'}</td>
        <td>${change.outcomeX}</td><td><b>${change.outcomeY}</b></td></tr>`,
    )
    .join('');
  app.innerHTML = `
    <h1 style="margin:8px 0 4px;font-size:36px">Version comparison — same opponents, same seeds</h1>
    <p style="color:var(--muted);font-size:16px;margin:0 0 14px">
      Version X and version Y each face the same three opponents on identical seeds,
      so every point of difference is the version change, not the draw.</p>
    <div class="controls">
      <div class="field"><label>VERSION X</label><select id="ver-x">${botOptions(s.x)}</select></div>
      <div class="field"><label>VERSION Y</label><select id="ver-y">${botOptions(s.y)}</select></div>
      <div class="field"><label>OPPONENTS (SAME SEEDS)</label>
        <span style="font-weight:750;padding:9px 0">Sprint · Marge · Zufall-fix</span></div>
    </div>
    <div class="cols">
      <div class="panel"><h2>${esc(yName)} vs ${esc(xName)}</h2>
        <div class="bigdiff" style="color:${report.difference >= 0 ? 'var(--green)' : 'var(--red)'}">
          ${report.difference >= 0 ? '+' : ''}${report.difference} pts</div>
        <p>Total over the three duels: ${esc(xName)} <b>${report.totalX}</b> →
          ${esc(yName)} <b>${report.totalY}</b>.
          ${report.changedOrders.length} orders changed result between the versions.</p>
        <table><tr><th>Opponent</th><th>Seed</th><th class="num">${esc(xName)}</th>
          <th class="num">${esc(yName)}</th><th class="num">Difference</th></tr>${rows}</table>
      </div>
      <div class="panel"><h2>Orders where the result changed</h2>
        <div class="scrollbox"><table>
          <tr><th>Vs</th><th>Order</th><th class="num">Size</th><th class="num">Ceiling</th>
          <th class="num">Bid X</th><th class="num">Bid Y</th><th>X outcome</th><th>Y outcome</th></tr>
          ${changed}</table></div>
      </div>
    </div>
    ${rulesStrip()}`;
  document.getElementById('ver-x').addEventListener('change', (e) => {
    s.x = e.target.value; render();
  });
  document.getElementById('ver-y').addEventListener('change', (e) => {
    s.y = e.target.value; render();
  });
}

function renderDeveloper() {
  const log = state.arena.log ||
    signDuelLog(runSealedBidDuel(botById(state.arena.a), botById(state.arena.b), state.arena.seed));
  app.innerHTML = `
    <h1 style="margin:8px 0 4px;font-size:36px">Developer — write a bot, move a log</h1>
    <p style="color:var(--muted);font-size:16px;margin:0 0 14px">
      A bot is a JavaScript function that receives the visible state and returns
      one hidden integer bid, or <code>null</code> to pass.</p>
    <div class="cols">
      <div class="panel"><h2>The bot interface</h2>
<pre>// state.order        { index, size, ceiling }
// state.cost         3 points per capacity unit × size
// state.capacityLeft your remaining capacity (starts 24)
// state.ordersLeft   orders to play, including this one
// state.score        your score in this playing
// state.history      past orders, bids revealed
// state.random       seeded PRNG — the only randomness
//                    a bot may use (keeps replays exact)
//
// Return an integer bid, or null to pass. Valid bids
// are above cost, at or below the ceiling, and need
// enough capacity left; anything else counts as a pass.

const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  strategy: 'Asks cost + a third of the headroom.',
  bid(state) {
    const headroom = state.order.ceiling - state.cost;
    if (headroom &lt; 2) return null;
    return state.cost + Math.ceil(headroom / 3);
  },
};
// Add myBot to REFERENCE_BOTS in src/reference-bots.js
// and it joins the arena, league and comparison.</pre>
      </div>
      <div class="panel"><h2>Duel log — JSON export / import</h2>
        <p>Export the current arena duel (seed <b>${esc(log.seed)}</b>, hash
          <b style="font-family:var(--mono)">#${log.hash}</b>), or paste a log and
          import it: the hash is verified before it opens in the replay.</p>
        <textarea id="log-json" aria-label="Duel log JSON"></textarea>
        <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
          <button class="action primary" data-act="dev-export">Export duel log JSON</button>
          <button class="action" data-act="dev-download">Download .json</button>
          <button class="action" data-act="dev-import">Import &amp; open in replay</button>
        </div>
        <div class="status">${esc(state.devStatus)}</div>
      </div>
    </div>
    ${rulesStrip()}`;
  app.querySelector('[data-act="dev-export"]').addEventListener('click', () => {
    document.getElementById('log-json').value = exportDuelLogJson(log);
    state.devStatus = 'Exported. The hash travels with the log.';
    renderDeveloperStatusOnly();
  });
  app.querySelector('[data-act="dev-download"]').addEventListener('click', () => {
    const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `botarena-duel-${log.seed}-${log.hash}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  });
  app.querySelector('[data-act="dev-import"]').addEventListener('click', () => {
    try {
      const imported = importDuelLogJson(document.getElementById('log-json').value);
      state.replay.log = imported;
      state.replay.seed = imported.seed;
      state.replay.a = imported.bots[0];
      state.replay.b = imported.bots[1];
      state.replay.cursor = 60;
      state.devStatus = `Imported and hash-verified (#${imported.hash}).`;
      state.screen = 'replay';
      render();
    } catch (error) {
      state.devStatus = `Import refused: ${error.message}`;
      renderDeveloperStatusOnly();
    }
  });
}

function renderDeveloperStatusOnly() {
  const el = app.querySelector('.status');
  if (el) el.textContent = state.devStatus;
}

function stopTimer() {
  if (state.arena.timer) {
    clearInterval(state.arena.timer);
    state.arena.timer = null;
  }
}

function bindDuelControls(prefix) {
  const s = state[prefix];
  app.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      s.cursor = Number(chip.dataset.cursor);
      render();
    });
  });
  const on = (act, handler) => {
    const el = app.querySelector(`[data-act="${act}"]`);
    if (el) el.addEventListener('click', handler);
  };
  on(`${prefix}-step`, () => { s.cursor = Math.min(60, s.cursor + 1); render(); });
  on(`${prefix}-back`, () => { s.cursor = Math.max(0, s.cursor - 1); render(); });
  on(`${prefix}-play`, () => {
    if (state.arena.timer) { stopTimer(); render(); return; }
    if (s.cursor >= 60) s.cursor = 0;
    state.arena.timer = setInterval(() => {
      s.cursor += 1;
      if (s.cursor >= 60) stopTimer();
      render();
    }, 750);
    render();
  });
  const applySetup = () => {
    stopTimer();
    s.a = document.getElementById(`${prefix}-a`).value;
    s.b = document.getElementById(`${prefix}-b`).value;
    s.seed = document.getElementById(`${prefix}-seed`).value.trim() || 'arena-42';
    s.cursor = 0;
    if (prefix === 'replay') s.log = null;
    render();
  };
  on(`${prefix}-new`, applySetup);
  on(`${prefix}-open`, applySetup);
}

function render() {
  tabsEl.innerHTML = SCREENS.map(
    ([id, label]) =>
      `<button data-screen="${id}" class="${state.screen === id ? 'active' : ''}">${label}</button>`,
  ).join('');
  tabsEl.querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => {
      stopTimer();
      state.screen = button.dataset.screen;
      render();
    });
  });
  if (state.screen === 'replay') renderReplay();
  else if (state.screen === 'leaderboard') renderLeaderboard();
  else if (state.screen === 'versions') renderVersions();
  else if (state.screen === 'developer') renderDeveloper();
  else renderArena();
}

render();
