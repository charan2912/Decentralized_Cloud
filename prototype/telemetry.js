/**
 * Telemetry — NDJSON event emitter for the CTMC validation benchmark.
 *
 * Records the pipeline's stage transitions (arrival, execution, tokenization,
 * block posting, failures) as an append-only JSON-lines stream so the
 * (i,j,k) trajectory and availability/sojourn/throughput metrics can be
 * reconstructed offline.
 *
 * Every record carries:
 *   exp  — experiment id (envelope)
 *   t    — monotonic ms (performance.now) for durations
 *   w    — wall-clock ms (Date.now) for anchoring
 *   ev   — event type
 *   ...  — event-specific fields
 */
const { createWriteStream, mkdirSync } = require('node:fs');
const path = require('node:path');

const EVENTS = Object.freeze({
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

function ensureDir(file) {
  const dir = path.dirname(path.resolve(file));
  mkdirSync(dir, { recursive: true });
}

/**
 * Create a telemetry writer.
 *
 * @param {object} opts
 * @param {string}  opts.file          output path (append)
 * @param {string}  opts.expId         experiment id
 * @param {object}  opts.params        experiment parameters (recorded in exp_start)
 * @param {number}  opts.seed          PRNG seed for reproducibility
 * @param {number}  opts.flushEveryMs  flush interval
 * @param {number}  opts.batchSize     flush after N buffered records
 * @param {object}  opts.extraExpStart extra fields merged into exp_start
 */
function createTelemetry(opts = {}) {
  const {
    file = process.env.TELEMETRY_FILE || 'data/telemetry.ndjson',
    expId = process.env.EXP_ID || `exp-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    params = {},
    seed = 1,
    flushEveryMs = 50,
    batchSize = 512,
    extraExpStart = {},
  } = opts;

  ensureDir(file);
  const stream = createWriteStream(file, { flags: 'a' });
  let buf = [];
  let closed = false;

  const flush = () => {
    if (closed) return;
    if (buf.length) {
      stream.write(buf.join('\n') + '\n');
      buf = [];
    }
  };
  const timer = setInterval(flush, flushEveryMs);
  timer.unref?.();

  const emit = (ev, fields = {}) => {
    const rec = { exp: expId, t: performance.now(), w: Date.now(), ev, ...fields };
    buf.push(JSON.stringify(rec));
    if (buf.length >= batchSize) flush();
    return rec;
  };

  /* Envelope anchor */
  emit(EVENTS.EXP_START, { params, seed, epoch: Date.now() - performance.now(), ...extraExpStart });

  return {
    emit,
    flush,
    end() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      flush();
      stream.end();
    },
  };
}

module.exports = { createTelemetry, EVENTS };
