import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enumerateStates, buildBaseGenerator, buildFailureGenerator,
  steadyState, metrics, solveBase, solveFailure, solveUniformizedFR, stabilityMargins,
  stabilityFloorN,
} from './ctmc.js';
import { simulateReplications, simulateToEvents } from './simulator.js';
import { baseParams, failureParams } from './params.js';
import { reconstructMetrics } from './reconstruct.js';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/* Stable regime used by the paper's numerical evaluation:
  λ=30 < q=50 ≤ q′=70 and N·μ=50 > λ. */
const STABLE = baseParams({ lambda: 30, q: 50, qp: 70, I: 40, J: 40 });

test('stability margins require every effective stage capacity to exceed arrivals', () => {
  const stable = stabilityMargins({ lambda: 30, q: 50, qp: 70, mu: 10, N: 5 });
  assert.equal(stable.stable, true);
  assert.equal(stabilityMargins({ lambda: 30, q: 80, qp: 20, mu: 10, N: 5 }).stable, false);
  assert.equal(stabilityMargins({ lambda: 30, q: 80, qp: 70, mu: 5, N: 5 }).stable, false);

  // Discrete stability floor test (Flaw 2.1 fix)
  const floor = stabilityFloorN({ lambda: 30, qp: 70, mu: 10 });
  assert.equal(floor.N_pipelined, 4);
  assert.equal(floor.N_gated, 6);
  assert.equal(stabilityMargins({ lambda: 30, q: 50, qp: 70, mu: 10, N: 4 }).stableGated, false);
  assert.equal(stabilityMargins({ lambda: 30, q: 50, qp: 70, mu: 10, N: 6 }).stableGated, true);
});

test('failure solver computes ready availability, bounds truncation error, and guarantees eta <= 1', () => {
  const params = failureParams({
    lambda: 30, q: 50, qp: 70, mu: 10, N: 5, I: 15, J: 15,
    alpha: { exec: 0, token: 0, post: 0.05 },
    beta: { exec: 1, token: 1, post: 0.5 },
  });
  const result = solveFailure(params);
  assert.ok(Math.abs(result.AstarReady_exact - 0.6) < 1e-12);
  assert.ok(result.AstarReady <= result.AstarFull + 1e-12);
  assert.ok(result.eta <= 1.0);
  assert.ok(result.A_e2e > 0 && result.A_e2e <= 1.0);
  assert.ok(result.truncationError < 0.15);
  assert.ok(result.throughput > 0 && result.throughput <= 30);
});

/* ── 1. M/M/1 closed form ── */
test('M/M/1 closed form via the generic solver', () => {
  const lambda = 4, q = 6, I = 200;
  const nStates = I + 1;
  const out = Array.from({ length: nStates }, () => []);
  const in_ = Array.from({ length: nStates }, () => []);
  const add = (f, t, r) => { out[f].push([t, r]); in_[t].push([f, r]); };
  for (let i = 0; i <= I; i++) {
    if (i < I) add(i, i + 1, lambda);
    if (i > 0) add(i, i - 1, q);
  }
  const diag = new Float64Array(nStates);
  for (let s = 0; s <= I; s++) {
    let tot = 0; for (const [, r] of out[s]) tot += r;
    diag[s] = -tot;
  }
  const { pi, iterations, residual } = steadyState({ in: in_, diag, nStates }, { tol: 1e-12, minIter: 256, maxIter: 6000 });
  assert.ok(iterations < 6000, `expected early tol stopping before 6000 iters, got ${iterations}`);
  assert.ok(residual < 1e-12, `expected residual < 1e-12, got ${residual}`);
  const rho = lambda / q;
  assert.ok(Math.abs(pi[1] - (1 - rho) * rho) < 1e-9, `pi[1] ${pi[1]} vs ${(1 - rho) * rho}`);
  let L = 0;
  for (let i = 0; i <= I; i++) L += i * pi[i];
  assert.ok(Math.abs(L - rho / (1 - rho)) < 1e-6, `L ${L} vs ${rho / (1 - rho)}`);
  assert.ok(Math.abs(L / lambda - 1 / (q - lambda)) < 1e-6, `W mismatch`);
});

/* ── 3. Lossless conservation: A† = λ/(N·μ) ── */
test('lossless model satisfies A† = λ/(N·μ) (flow conservation)', () => {
  // Departures N·μ·P(k=N) must equal arrivals λ, so A† = λ/(N·μ) for stable
  // λ < N·μ. (The published paper's Fig.2 values violate this identity — see
  // benchmark/NOTES.md. Those figures imply a finite-buffer loss system with
  // unstated truncation.)
  const m = solveBase(STABLE);
  const expected = STABLE.lambda / (STABLE.N * STABLE.mu);
  assert.equal(m.Astar_exact, expected);
  assert.ok(Math.abs(m.Astar - expected) < 0.03, `truncated A† ${m.Astar.toFixed(5)} vs lossless ${expected.toFixed(5)}`);
});

/* ── 4. Failure degenerates to base as failures vanish ── */
test('failure solver reproduces base solver when failures vanish (α→0, β→∞)', () => {
  const pp = failureParams({
    lambda: 30, q: 50, qp: 70, I: 20, J: 20,
    alpha: { exec: 1e-6, token: 1e-6, post: 1e-6 },
    beta: { exec: 1, token: 1, post: 1 },
  });
  const base = solveBase(pp);
  const f = solveFailure(pp);
  assert.ok(Math.abs(f.AstarReady - base.Astar) < 0.01, `A† ${f.AstarReady} vs ${base.Astar}`);
  assert.ok(Math.abs(f.AstarReady_exact - base.Astar_exact) < 1e-12);
});

/* ── 5. Stage availability closed form β/(α+β) ── */
test('per-stage availability = β/(α+β)', () => {
  const alpha = { exec: 0.02, token: 0.01, post: 0.05 };
  const beta = { exec: 0.1, token: 0.2, post: 0.3 };
  const f = solveFailure(failureParams({ lambda: 30, q: 50, qp: 70, I: 20, J: 20, alpha, beta }));
  for (const st of ['exec', 'token', 'post']) {
    const expected = beta[st] / (alpha[st] + beta[st]);
    assert.ok(Math.abs(f.stageAvail[st] - expected) < 0.01, `${st} ${f.stageAvail[st]} vs ${expected}`);
  }
});

/* ── 6. Simulator agrees with solver (truncation error disclosed) ── */
test('simulator steady-state agrees with solver within truncation error', () => {
  const solver = solveBase(STABLE);
  const sim = simulateReplications(STABLE, { R: 15, Tmax: 2e4, Twarm: 2e3 });
  // Finite truncation (I=J=40) loses a small tail, so the solver's A† sits ~1%
  // below the true (conservation) value; the unbounded simulator gives the true
  // value. They must agree within 1.5%.
  assert.ok(
    Math.abs(solver.Astar - sim.means.Astar) < 0.015,
    `A† solver ${solver.Astar.toFixed(4)} vs sim ${sim.means.Astar.toFixed(4)}`
  );
  // W: direct vs Little should be close (FIFO service-discipline artifact
  // inflates direct W slightly; bound at 15%)
  assert.ok(Math.abs(sim.means.W_direct - sim.means.W_little) / sim.means.W_little < 0.15,
    `W_direct ${sim.means.W_direct} vs W_little ${sim.means.W_little}`);
});

/* ── 7. Reconstruction round-trip: reconstruct(simulateToEvents) ≈ simulate ── */
test('reconstruction of a simulated event log recovers the true metrics', () => {
  const p = baseParams({ lambda: 30, q: 50, qp: 70 });
  const { events, stats } = simulateToEvents(p, { Tmax: 3e4, seed: 7 });
  const dir = mkdtempSync(join(tmpdir(), 'tel-'));
  const file = join(dir, 'ev.ndjson');
  const expStart = { exp: 'roundtrip', t: events[0].t, w: Date.now(), ev: 'exp_start', params: p, seed: 7 };
  writeFileSync(file, [JSON.stringify(expStart), ...events.map(e => JSON.stringify(e))].join('\n') + '\n');
  const m = reconstructMetrics(file);
  assert.ok(Math.abs(m.Astar - stats.Astar) < 0.02, `A† recon ${m.Astar} vs sim ${stats.Astar}`);
  assert.ok(Math.abs(m.L - stats.L) < 0.5, `L recon ${m.L} vs sim ${stats.L}`);
  assert.ok(Math.abs(m.throughput - stats.throughput) < stats.throughput * 0.02, 'throughput');
});

/* ── 9. Embedded Markovian (f, r) solver preserves backlog L under throttled ingress ── */
test('solveUniformizedFR preserves backlog L under Regime A across failure rates', () => {
  const base = solveUniformizedFR({ lambda: 25, q: 80, t: 70, mu: 10, N: 5, I: 25, J: 25, f: 0.0, r: 0.2, regime: 'A' });
  const fault = solveUniformizedFR({ lambda: 25, q: 80, t: 70, mu: 10, N: 5, I: 25, J: 25, f: 0.6, r: 0.2, regime: 'A' });
  const regB = solveUniformizedFR({ lambda: 25, q: 80, t: 70, mu: 10, N: 5, I: 25, J: 25, f: 0.6, r: 0.2, regime: 'B' });
  assert.ok(Math.abs(base.L - 11.78) < 0.02);
  assert.ok(Math.abs(base.L - fault.L) < 1e-8);
  assert.ok(Math.abs(fault.W - base.W / fault.phi) < 1e-6);
  assert.ok(Math.abs(regB.L - 51.04) < 0.05);
  assert.ok(Math.abs(regB.pLossInt - 0.3933) < 0.001);
});

/* ── 10. Stage-decomposed (f_sigma, r_sigma) parity with Table III Cols. 9-11 & degenerate edges ── */
test('solveUniformizedFR supports stage-decomposed (f_sigma, r_sigma) and zero-reliability limits', () => {
  const sq = solveUniformizedFR({ lambda: 25, q: 80, t: 70, mu: 10, N: 5, I: 25, J: 25, f: 0, r: 1, regime: 'B', f_q: 0.8, r_q: 0.2 });
  const st = solveUniformizedFR({ lambda: 25, q: 80, t: 70, mu: 10, N: 5, I: 25, J: 25, f: 0, r: 1, regime: 'B', f_t: 0.8, r_t: 0.2 });
  const sm = solveUniformizedFR({ lambda: 25, q: 80, t: 70, mu: 10, N: 5, I: 25, J: 25, f: 0, r: 1, regime: 'B', f_mu: 0.8, r_mu: 0.2 });
  assert.ok(Math.abs(sq.aTau - 0.4967) < 5e-4, `Comp-only ${sq.aTau}`);
  assert.ok(Math.abs(st.aTau - 0.3351) < 5e-4, `IPFS-only ${st.aTau}`);
  assert.ok(Math.abs(sm.aTau - 0.2864) < 5e-4, `Posting-only ${sm.aTau}`);

  const zeroA = solveUniformizedFR({ f: 1, r: 0, regime: 'A' });
  const zeroB = solveUniformizedFR({ f: 1, r: 0, regime: 'B', I: 25, J: 25, N: 5 });
  assert.equal(zeroA.aTau, 0);
  assert.equal(zeroA.L, 0);
  assert.equal(zeroB.aTau, 0);
  assert.equal(zeroB.L, 25);
});
