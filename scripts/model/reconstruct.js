/**
 * Reconstruction — turn a telemetry event stream back into the (i,j,k)
 * trajectory and the measured metrics (A†, W, L, throughput, rate estimates,
 * stage availability, recovery times).
 *
 * mode:
 *   'model' — j counts from exec_start until token_end (matches the CTMC, where
 *             tokenization is a departure from j). Uses exec_start + token_end.
 *   'task'  — j counts actual execution (exec_start..exec_end); a separate
 *             tInFlight tracks tokenization-in-service. L = i+j+k+tInFlight.
 */
import { readEvents, EVENTS } from './events.js';

export function reconstructMetrics(file, { mode = 'model' } = {}) {
  const { records, events } = readEvents(file);
  if (events.length === 0) throw new Error('No events to reconstruct');

  // experiment envelope — window is [exp_start, exp_end] if present,
  // else the first/last record (falls back to server uptime)
  const expStarts = records.filter(r => r.ev === EVENTS.EXP_START);
  const expEnds = records.filter(r => r.ev === EVENTS.EXP_END);
  const expStart = expStarts[expStarts.length - 1]; // last bench/start (the active window)
  const expEnd = expEnds[expEnds.length - 1];
  const params = expStart?.params || {};
  const N = params.N ?? 1;
  const t0 = expStart ? expStart.t : records[0].t;
  const t1 = expEnd ? expEnd.t : records[records.length - 1].t;
  const T = Math.max(t1 - t0, 1e-12);          // ms (dwell integrals, A†, L)
  const Tsec = T / 1000;                        // seconds (rate estimates)

  let i = 0, j = 0, k = 0, tInFlight = 0;
  let sExec = 1, sToken = 1, sPost = 1; // 1 = up
  let prevT = t0;

  // accumulators
  let LIntegral = 0, astarDwell = 0, astarReadyDwell = 0, postDwell = 0;
  let execBusyDwell = 0, tokenBusyDwell = 0, postBusyDwell = 0;
  let execUpDwell = 0, tokenUpDwell = 0, postUpDwell = 0;
  let nArrivals = 0, nExecStart = 0, nExecEnd = 0, nTokenEnd = 0, nPosts = 0;
  let totalPosted = 0;

  // W tracking
  const txArr = new Map();   // tx -> arrival time
  const blocks = new Map();  // bid -> [tx,...]
  const Ws = [];

  // recovery times
  const failStarts = {};
  const recoveries = [];

  const applyDwell = (from, to) => {
    const dt = to - from;
    if (dt <= 0) return;
    const n = mode === 'task' ? i + j + k + tInFlight : i + j + k;
    LIntegral += n * dt;
    if (k === N) {
      astarDwell += dt;
      postDwell += dt;
      if (sPost) astarReadyDwell += dt;
    }
    if (i > 0 && sExec) execBusyDwell += dt;   // buffer non-empty & exec up → q̂
    if ((mode === 'task' ? tInFlight > 0 : j > 0) && sToken) tokenBusyDwell += dt; // tokenizing → q̂′
    if (k === N && sPost) postBusyDwell += dt; // posting service → μ̂
    if (sExec) execUpDwell += dt;
    if (sToken) tokenUpDwell += dt;
    if (sPost) postUpDwell += dt;
  };

  for (const e of events) {
    /* Integrate only within [t0, t1] (warm-up excluded), but always update
       state so the window starts in a warm (steady) state. */
    applyDwell(Math.max(prevT, t0), Math.min(e.t, t1));
    prevT = e.t;
    const inWindow = e.t >= t0 && e.t <= t1;

    switch (e.ev) {
      case EVENTS.ARRIVAL:
        i++;
        if (inWindow) { nArrivals++; txArr.set(e.tx, e.t); }
        break;
      case EVENTS.EXEC_START:
        if (i > 0) { i--; j++; if (inWindow) nExecStart++; }
        break;
      case EVENTS.EXEC_END:
        if (inWindow) nExecEnd++;
        if (mode === 'task') { if (j > 0) j--; tInFlight++; }
        break;
      case EVENTS.TOKEN_START:
        /* tokenization in service — nothing changes in 'model' mode */
        break;
      case EVENTS.TOKEN_END:
        if (inWindow) nTokenEnd++;
        if (mode === 'task') { if (tInFlight > 0) tInFlight--; } else { if (j > 0) j--; }
        if (k < N) {
          k++;
          if (e.bid) {
            if (!blocks.has(e.bid)) blocks.set(e.bid, []);
            blocks.get(e.bid).push(e.tx);
          }
        }
        break;
      case EVENTS.BLOCK_POST_START:
        break;
      case EVENTS.BLOCK_POST_END:
        if (inWindow) { nPosts++; totalPosted += e.n || N; }
        k = 0;
        if (inWindow && e.bid && blocks.has(e.bid)) {
          const postT = e.t;
          for (const tx of blocks.get(e.bid)) {
            const arr = txArr.get(tx);
            if (arr !== undefined) Ws.push(postT - arr);
          }
          blocks.delete(e.bid);
        }
        break;
      case EVENTS.EXEC_FAIL:
        break;
      case EVENTS.FAIL_START:
        if (e.stage === 'exec') sExec = 0;
        if (e.stage === 'token') sToken = 0;
        if (e.stage === 'post') sPost = 0;
        failStarts[e.stage] = e.t;
        break;
      case EVENTS.FAIL_END:
        if (e.stage === 'exec') sExec = 1;
        if (e.stage === 'token') sToken = 1;
        if (e.stage === 'post') sPost = 1;
        if (failStarts[e.stage] !== undefined) {
          recoveries.push({ stage: e.stage, duration: e.t - failStarts[e.stage] });
          delete failStarts[e.stage];
        }
        break;
      default:
        break;
    }
  }
  applyDwell(Math.max(prevT, t0), t1);

  const Astar = astarDwell / T;
  const AstarReady = astarReadyDwell / T;
  const L = LIntegral / T;
  const throughput = totalPosted / Tsec;
  const lambdaHat = nArrivals / Tsec;
  const qHat = execBusyDwell > 0 ? (nExecStart / (execBusyDwell / 1000)) : (nExecStart ? Infinity : 0);
  const qpHat = tokenBusyDwell > 0 ? (nTokenEnd / (tokenBusyDwell / 1000)) : (nTokenEnd ? Infinity : 0);
  const muHat = postBusyDwell > 0 ? (nPosts / (postBusyDwell / 1000)) : (nPosts ? Infinity : 0);
  const W_direct = Ws.length ? Ws.reduce((a, b) => a + b, 0) / Ws.length : null;
  const W_little = throughput > 0 ? L / throughput : Infinity;

  const recoveryMean = recoveries.length
    ? recoveries.reduce((a, r) => a + r.duration, 0) / recoveries.length
    : null;
  const recoveryByStage = {};
  for (const r of recoveries) {
    if (!recoveryByStage[r.stage]) recoveryByStage[r.stage] = { count: 0, mean: 0 };
    const g = recoveryByStage[r.stage];
    g.count++; g.mean = (g.mean * (g.count - 1) + r.duration) / g.count;
  }

  const stageAvail = {
    exec: execUpDwell / T,
    token: tokenUpDwell / T,
    post: postUpDwell / T
  };

  return {
    file, mode, params,
    t0, t1, T,
    Astar, AstarReady, L, throughput, W_direct, W_little,
    lambdaHat, qHat, qpHat, muHat,
    stageAvailability: stageAvail,
    recovery: { count: recoveries.length, mean: recoveryMean, byStage: recoveryByStage },
    nArrivals, nPosts, nTokenized: nTokenEnd, nCompleted: Ws.length,
  };
}
