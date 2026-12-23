// BotArena Ledger — duel log hashing, JSON export and JSON import.
//
// A duel log is the complete record of a duel: seed, bots, the 30 orders,
// both playings round by round, totals and result. Its hash is taken over
// a canonical spelling of the log (sorted keys, no spaces), so the same
// seed and the same two bots always show the same hash — on the arena,
// on the replay screen, and after an export/import round trip.

/** Canonical JSON: sorted keys, no spaces — one spelling per value. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(',')}}`;
}

/** Short log hash: FNV-1a over the canonical log, as 8 hex digits. */
export function hashDuelLog(log) {
  const { hash, ...unsigned } = log;
  const text = canonicalJson(unsigned);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Return a copy of the log with its hash attached. */
export function signDuelLog(log) {
  return { ...log, hash: hashDuelLog(log) };
}

/** Export a duel log as pretty JSON text, hash included. */
export function exportDuelLogJson(log) {
  return JSON.stringify(signDuelLog(log), null, 2);
}

/**
 * Import a duel log from JSON text. Throws with a readable message when
 * the text is not a BotArena Ledger log, or when its hash does not match
 * its contents (a tampered or truncated log).
 */
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON.');
  }
  if (!log || log.app !== 'BotArena Ledger' || !Array.isArray(log.playings)) {
    throw new Error('That JSON is not a BotArena Ledger duel log.');
  }
  if (log.hash !== hashDuelLog(log)) {
    throw new Error(
      `Hash mismatch: the log says ${log.hash || '(none)'}, its contents hash to ${hashDuelLog(log)}.`,
    );
  }
  return log;
}
