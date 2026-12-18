/**
 * Event schema — the telemetry event vocabulary and the NDJSON reader used
 * by reconstruction. Mirrors prototype/telemetry.js (which emits these).
 */
import { readFileSync } from 'node:fs';

export const EVENTS = Object.freeze({
  EXP_START: 'exp_start',
  EXP_END: 'exp_end',
  ARRIVAL: 'arrival',
  EXEC_START: 'exec_start',
  EXEC_END: 'exec_end',
  EXEC_FAIL: 'exec_fail',
  TOKEN_START: 'token_start',
  TOKEN_END: 'token_end',
  BLOCK_POST_START: 'block_post_start',
  BLOCK_POST_END: 'block_post_end',
  FAIL_START: 'fail_start',
  FAIL_END: 'fail_end',
});

/** Validate a parsed record's required fields by event type. */
export function validateRecord(rec) {
  if (!rec || typeof rec !== 'object') return 'not-an-object';
  if (typeof rec.t !== 'number') return 'missing-t';
  if (typeof rec.ev !== 'string') return 'missing-ev';
  switch (rec.ev) {
    case EVENTS.ARRIVAL:
    case EVENTS.EXEC_START:
      return typeof rec.tx === 'string' ? null : 'missing-tx';
    case EVENTS.EXEC_END:
      return typeof rec.tx === 'string' && typeof rec.cid === 'string' ? null : 'missing-tx-or-cid';
    case EVENTS.EXEC_FAIL:
      return typeof rec.tx === 'string' ? null : 'missing-tx';
    case EVENTS.TOKEN_START:
      return typeof rec.tx === 'string' && typeof rec.cid === 'string' ? null : 'missing-tx-or-cid';
    case EVENTS.TOKEN_END:
      return typeof rec.tx === 'string' && typeof rec.cid === 'string' && typeof rec.bid === 'string'
        ? null : 'missing-tx-cid-bid';
    case EVENTS.BLOCK_POST_START:
      return typeof rec.bid === 'string' && typeof rec.n === 'number' ? null : 'missing-bid-or-n';
    case EVENTS.BLOCK_POST_END:
      return typeof rec.bid === 'string' && typeof rec.n === 'number' ? null : 'missing-bid-or-n';
    case EVENTS.FAIL_START:
    case EVENTS.FAIL_END:
      return typeof rec.stage === 'string' ? null : 'missing-stage';
    default:
      return null; // exp_start / exp_end / unknown → accept
  }
}

/**
 * Read an NDJSON telemetry file into an ordered array of records.
 * Drops malformed lines and a trailing partial line (crash-safe append).
 * @param {string} file
 * @returns {{ records: object[], events: object[] }} events = records with ev not exp_*
 */
export function readEvents(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(`Cannot read telemetry file ${file}: ${e.message}`);
  }
  const records = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const rec = JSON.parse(trimmed);
      if (validateRecord(rec) === null) records.push(rec);
    } catch { /* partial/malformed line → drop */ }
  }
  records.sort((a, b) => a.t - b.t);
  return { records, events: records.filter(r => r.ev !== EVENTS.EXP_START && r.ev !== EVENTS.EXP_END) };
}
