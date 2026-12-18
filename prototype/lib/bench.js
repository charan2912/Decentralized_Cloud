/**
 * Benchmark helpers for the CTMC validation pipeline.
 *
 * - exponentialDelay: draw an exponential service time (calibrated mode).
 * - StageGates: per-stage up/down state implementing the Markov-modulated
 *   failure model (a down stage's service is blocked — rate → 0).
 * - BatchPoster: accumulate CIDs into a block of capacity N, post the block
 *   on-chain (or simulated), and emit telemetry for the (i,j,k) trajectory.
 */
const crypto = require('node:crypto');

/** Exponential random draw: mean 1/rate seconds → ms. */
function expSleepMs(ratePerSec, rng = Math.random) {
  const u = Math.max(rng(), 1e-12);
  const seconds = -Math.log(u) / ratePerSec;
  return new Promise(res => setTimeout(res, seconds * 1000));
}

/** Deterministic PRNG (mulberry32) for reproducible calibrated runs. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Per-stage failure gates.
 * gate.up(stage) / gate.down(stage) / gate.isUp(stage)
 * gate.withGate(stage, fn) — if stage is down, throw StageDownError.
 */
class StageDownError extends Error {
  constructor(stage) { super(`stage ${stage} is down`); this.stage = stage; }
}

function createStageGates() {
  const state = { exec: true, token: true, post: true };
  return {
    isUp: (s) => !!state[s],
    set(stage, up) {
      if (!(stage in state)) throw new Error(`unknown stage ${stage}`);
      state[stage] = !!up;
      return state[stage];
    },
    async withGate(stage, fn) {
      if (!state[stage]) throw new StageDownError(stage);
      return fn();
    },
    state: () => ({ ...state }),
  };
}

/**
 * Batched block poster — implements the model's block semantics.
 *
 * @param {object} opts
 * @param {number}  opts.N       block capacity (CIDs per postBlock)
 * @param {function} opts.submitBatch  async (cids[], {bid}) => {txHash}
 * @param {function} opts.tel          telemetry emit
 * @param {object}  opts.gates         stage gates (post gate honored on submit)
 */
function createBatchPoster({ N, submitBatch, tel, gates }) {
  const buffer = [];
  let bidSeq = 0;
  let tokensProcessed = 0;
  let posting = false;
  let lastBatch = [];
  const deferredBatches = [];

  return {
    get pending() { return buffer.length; },
    isPosting() { return posting; },
    get lastBatch() { return lastBatch; },

    async add(cid, tx, onSuccess) {
      tel.emit('token_start', { tx, cid });
      if (!gates.isUp('token')) throw new StageDownError('token');
      
      const bid = `b${Math.floor(tokensProcessed / N)}`;
      tokensProcessed++;
      
      buffer.push({ cid, tx, onSuccess });
      tel.emit('token_end', { tx, cid, bid });

      if (buffer.length >= N) {
        try {
          return await this.post();
        } catch (e) {
          if (e instanceof StageDownError) return { posted: false, deferred: true };
          throw e;
        }
      }
      return { posted: false };
    },

    async post() {
      if (posting) return { posted: false };
      
      let batchToPost;
      if (deferredBatches.length > 0) {
        batchToPost = deferredBatches.shift();
      } else {
        if (buffer.length < N) return { posted: false };
        batchToPost = {
          items: buffer.splice(0, N),
          bid: `b${bidSeq++}`
        };
      }

      posting = true;
      const { items, bid } = batchToPost;
      const cids = items.map(x => x.cid);
      tel.emit('block_post_start', { bid, batch: cids, n: cids.length });
      
      try {
        if (!gates.isUp('post')) throw new StageDownError('post');
        const { txHash, gasUsed } = await submitBatch(cids, { bid });
        tel.emit('block_post_end', { bid, txHash, n: cids.length, gasUsed });
        lastBatch = cids;
        
        for (const item of items) {
          if (item.onSuccess) item.onSuccess(txHash, gasUsed).catch(() => {});
        }
        
        return { posted: true, txHash, gasUsed };
      } catch (e) {
        deferredBatches.unshift(batchToPost);
        throw e;
      } finally {
        posting = false;
      }
    },

    async retryDeferred() {
      while (deferredBatches.length > 0 && gates.isUp('post')) {
        try { await this.post(); } catch (e) { break; }
      }
      while (buffer.length >= N && gates.isUp('post')) {
        try { await this.post(); } catch (e) { break; }
      }
    }
  };
}

module.exports = { expSleepMs, mulberry32, createStageGates, createBatchPoster, StageDownError };
