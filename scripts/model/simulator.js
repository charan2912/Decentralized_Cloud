/**
 * Event-driven CTMC simulator — ground truth for the analytic solver and
 * the telemetry reconstruction.
 *
 * Simulates the model's (i, j, k) process directly (Gillespie):
 *   arrival λ, execution start q (needs i>0), tokenization q′ (needs j>0, k<N),
 *   block posting μ at k=N→0. Optional Markov-modulated failures: stage s is
 *   up/down at α/β; a down stage's service rate is omitted (memorylessness ⇒
 *   no residual-time bookkeeping needed).
 *
 * No truncation — unbounded i, j (true simulation).
 */

/** mulberry32 PRNG (deterministic, seedable). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weighted event picker from an array of {rate, fn}. */
function pickEvent(rng, events) {
  let total = 0;
  for (const e of events) total += e.rate;
  if (total <= 0) return null;
  let u = rng() * total;
  for (const e of events) {
    u -= e.rate;
    if (u <= 0) return e;
  }
  return events[events.length - 1];
}

/**
 * Simulate the CTMC and return time-averaged statistics over [Twarm, Tmax].
 *
 * @param {object} params  { lambda, q, qp, mu, N, alpha?, beta? }
 * @param {object} opts    { Tmax, Twarm, seed, withFailure, trackW }
 */
export function simulate(params, opts = {}) {
  const {
    Tmax = 1e5, Twarm = 1e3, seed = 1,
    withFailure = false,
    trackW = true,
  } = opts;
  const { lambda, q, qp, mu, N } = params;
  const alpha = withFailure ? (params.alpha || { exec: 0, token: 0, post: 0 }) : { exec: 0, token: 0, post: 0 };
  const beta = withFailure ? (params.beta || { exec: 0, token: 0, post: 0 }) : { exec: 0, token: 0, post: 0 };
  const rng = mulberry32(seed);

  let i = 0, j = 0, k = 0, f = 7; // f bitmask {exec,token,post}
  const masks = [1, 2, 4];
  let t = 0;

  // per-tx W tracking: FIFO of arrival times; current block's arrival times
  const arrivals = [];          // queue of { tx, time, inWindow } still in pipeline
  let curBlock = [];            // arrival times of txs in the current block
  const Ws = [];

  // time-averaged accumulators
  let LIntegral = 0, astarDwell = 0, postDwell = 0;
  let nArrivals = 0, nPosts = 0, nTokenized = 0;
  let stageUpDwell = { exec: 0, token: 0, post: 0 };

  while (t < Tmax) {
    const active = t >= Twarm;
    const execUp = (f & masks[0]) !== 0;
    const tokenUp = (f & masks[1]) !== 0;
    const postUp = (f & masks[2]) !== 0;

    const events = [
      { rate: lambda, fn: 'arrival' },
      { rate: execUp && i > 0 ? q : 0, fn: 'exec_start' },
      { rate: tokenUp && j > 0 && k < N ? qp : 0, fn: 'tokenize' },
      { rate: postUp && k === N ? mu : 0, fn: 'post' },
      { rate: execUp ? alpha.exec : beta.exec, fn: 'fail_toggle_exec' },
      { rate: tokenUp ? alpha.token : beta.token, fn: 'fail_toggle_token' },
      { rate: postUp ? alpha.post : beta.post, fn: 'fail_toggle_post' },
    ];

    let total = 0;
    for (const e of events) total += e.rate;
    if (total <= 0) break;

    const dt = -Math.log(1 - rng()) / total;
    t += dt;

    // accumulate dwell for interval [t-dt, t)
    if (active) {
      LIntegral += (i + j + k) * dt;
      if (k === N) { astarDwell += dt; postDwell += dt; }
      if (execUp) stageUpDwell.exec += dt;
      if (tokenUp) stageUpDwell.token += dt;
      if (postUp) stageUpDwell.post += dt;
    }

    const ev = pickEvent(rng, events);
    switch (ev.fn) {
      case 'arrival': i++; if (active) nArrivals++; if (trackW) arrivals.push({ time: t, inWindow: active }); break;
      case 'exec_start': i--; j++; break;
      case 'tokenize': {
        j--; k++; if (active) nTokenized++;
        if (trackW) curBlock.push(arrivals.shift()); // earliest arrival tokenizes
        if (k === N) { /* block full, ready to post */ }
        break;
      }
      case 'post': {
        k = 0; if (active) nPosts++;
        if (trackW) {
          const postTime = t;
          for (const arr of curBlock) {
            if (arr && arr.inWindow) {
              Ws.push(postTime - arr.time);
            }
          }
          curBlock = [];
        }
        break;
      }
      case 'fail_toggle_exec': f ^= masks[0]; break;
      case 'fail_toggle_token': f ^= masks[1]; break;
      case 'fail_toggle_post': f ^= masks[2]; break;
    }
  }

  const T = Math.max(Tmax - Twarm, 1e-12);
  const Astar = astarDwell / T;
  const L = LIntegral / T;
  const throughput = nPosts * N / T;
  const W_little = L / throughput;
  const W_direct = Ws.length ? Ws.reduce((a, b) => a + b, 0) / Ws.length : null;

  return {
    Astar, L, throughput, W_little, W_direct,
    lambda_hat: nArrivals / T,
    nArrivals, nPosts, nTokenized,
    stageAvail: { exec: stageUpDwell.exec / T, token: stageUpDwell.token / T, post: stageUpDwell.post / T },
  };
}

/** Run R independent replications; return mean, SE, 95% CI. */
export function simulateReplications(params, opts = {}) {
  const { R = 30, Tmax = 2e4, Twarm = 2e3, withFailure = false, trackW = true } = opts;
  const keys = ['Astar', 'L', 'throughput', 'W_little', 'W_direct', 'lambda_hat'];
  const sums = {};
  const sumsq = {};
  const reps = [];
  for (let r = 0; r < R; r++) {
    const res = simulate(params, { Tmax, Twarm, seed: 1000 + r, withFailure, trackW });
    reps.push(res);
    for (const k of keys) {
      sums[k] = (sums[k] || 0) + res[k];
      sumsq[k] = (sumsq[k] || 0) + res[k] * res[k];
    }
  }
  const means = {}, ses = {}, ci95 = {};
  for (const k of keys) {
    const mean = sums[k] / R;
    const var_ = Math.max(0, sumsq[k] / R - mean * mean);
    const se = Math.sqrt(var_ / R);
    means[k] = mean; ses[k] = se;
    ci95[k] = { lo: mean - 1.96 * se, hi: mean + 1.96 * se };
  }
  return { means, ses, ci95, reps };
}

/**
 * Emit a telemetry event log in the §schema for a simulation run, so the
 * reconstruction pipeline can be validated without the real system.
 * Returns { events, stats }.
 */
export function simulateToEvents(params, opts = {}) {
  const { Tmax = 2e4, seed = 1, withFailure = false } = opts;
  const { lambda, q, qp, mu, N } = params;
  const alpha = withFailure ? (params.alpha || { exec: 0, token: 0, post: 0 }) : { exec: 0, token: 0, post: 0 };
  const beta = withFailure ? (params.beta || { exec: 0, token: 0, post: 0 }) : { exec: 0, token: 0, post: 0 };
  const rng = mulberry32(seed);
  let i = 0, j = 0, k = 0, t = 0, f = 7;
  const masks = [1, 2, 4];
  let txSeq = 0, bidSeq = 0;
  const waiting = [], executing = [];
  let curBid = null;
  const events = [{ t: 0, ev: 'exp_start', params, seed }];
  /* Emit t in milliseconds to match the real server's performance.now() clock. */
  const ev = (name, fields = {}) => events.push({ t: t * 1000, ev: name, ...fields });

  while (t < Tmax) {
    const execUp = (f & masks[0]) !== 0;
    const tokenUp = (f & masks[1]) !== 0;
    const postUp = (f & masks[2]) !== 0;
    const rates = {
      arrival: lambda,
      exec_start: execUp && i > 0 ? q : 0,
      tokenize: tokenUp && j > 0 && k < N ? qp : 0,
      post: postUp && k === N ? mu : 0,
      ft_exec: execUp ? alpha.exec : beta.exec,
      ft_token: tokenUp ? alpha.token : beta.token,
      ft_post: postUp ? alpha.post : beta.post,
    };
    let total = 0; for (const r of Object.values(rates)) total += r;
    if (total <= 0) break;
    const dt = -Math.log(1 - rng()) / total;
    t += dt;
    let u = rng() * total;
    let chosen = Object.keys(rates)[0];
    for (const [name, r] of Object.entries(rates)) { u -= r; if (u <= 0) { chosen = name; break; } }

    if (chosen === 'arrival') {
      txSeq++; const tx = `t${txSeq}`; i++; waiting.push(tx); ev('arrival', { tx });
    }
    else if (chosen === 'exec_start') {
      i--; j++; const tx = waiting.shift(); executing.push(tx); ev('exec_start', { tx });
    }
    else if (chosen === 'tokenize') {
      j--; k++; const tx = executing.shift();
      if (!curBid) curBid = `b${++bidSeq}`;
      ev('token_end', { tx, cid: `cid-${tx}`, bid: curBid });
      if (k === N) ev('block_post_start', { bid: curBid, n: N });
    } else if (chosen === 'post') {
      k = 0;
      ev('block_post_end', { bid: curBid, txHash: `0xsim${bidSeq}`, n: N });
      curBid = null;
    } else if (chosen === 'ft_exec') {
      const wasUp = (f & masks[0]) !== 0; f ^= masks[0]; ev(wasUp ? 'fail_start' : 'fail_end', { stage: 'exec' });
    } else if (chosen === 'ft_token') {
      const wasUp = (f & masks[1]) !== 0; f ^= masks[1]; ev(wasUp ? 'fail_start' : 'fail_end', { stage: 'token' });
    } else if (chosen === 'ft_post') {
      const wasUp = (f & masks[2]) !== 0; f ^= masks[2]; ev(wasUp ? 'fail_start' : 'fail_end', { stage: 'post' });
    }
  }
  events.push({ t: t * 1000, ev: 'exp_end' });
  return { events, stats: simulate(params, { Tmax, Twarm: 0, seed, withFailure }) };
}
