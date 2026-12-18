/**
 * generate-paper-data — full numerical data for the expanded journal paper.
 * Outputs benchmark/results/paper-data.json with every series the .tex needs:
 *   - A†/L/W/throughput vs λ (lossless exact + solver)
 *   - centralized baseline A vs λ (price of trust)
 *   - sensitivity: A† vs q, vs q′, vs μ
 *   - failure extension: A†_full / A†_ready / stage availability vs α_post
 *
 * Usage: node scripts/analysis/generate-paper-data.js
 */
import { writeFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { solveBase, solveFailure, solveBaseline } from '../model/ctmc.js';
import { baseParams, failureParams } from '../model/params.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const OUT = join(ROOT, 'benchmark', 'results', 'paper-data.json');

const P = { q: 50, qp: 70, mu: 10, N: 5, I: 60, J: 60 };

function lambdaSweep(lambdas) {
  return lambdas.map((lambda) => {
    const p = baseParams({ ...P, lambda });
    const s = solveBase(p);
    const b = solveBaseline({ ...p, I: 40, J: 40 });
    return {
      lambda,
      astar_exact: s.Astar_exact,
      astar_solver: s.Astar,
      L: s.L, W: s.W, throughput: s.throughput,
      baseline_A: b.A, baseline_L: b.L, baseline_W: b.W,
      nStates: s.nStates,
    };
  });
}

function sensitivity({ rate, key, values }) {
  return values.map((v) => {
    const p = baseParams({ ...P, lambda: 30, [key]: v });
    const s = solveBase(p);
    return { [rate]: v, astar: s.Astar, astar_exact: s.Astar_exact, L: s.L, W: s.W };
  });
}

function failureSweep(alphas) {
  return alphas.map((a) => {
    const p = failureParams({ ...P, lambda: 30, I: 20, J: 20, alpha: { exec: 0, token: 0, post: a }, beta: { exec: 1, token: 1, post: 0.5 } });
    const f = solveFailure(p);
    return {
      alpha_post: a,
      astar_full: f.AstarFull,
      astar_ready: f.AstarReady,
      eta: f.eta,
      A_e2e: f.A_e2e,
      truncation_valid: f.truncationValid,
      post_avail: f.stageAvail.post,
      exec_avail: f.stageAvail.exec,
      token_avail: f.stageAvail.token,
      L: f.L, W: f.W,
    };
  });
}

function loadMeasuredResults() {
  const dir = join(ROOT, 'benchmark', 'results');
  return readdirSync(dir)
    .filter((name) => /^paper-.*\.json$/.test(name))
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')))
    .filter((row) => row.measured && Number.isFinite(row.measured.lambdaHat))
    .map((row) => ({
      source: row.measured.file || `benchmark/results/${row.name}.json`,
      name: row.name,
      lambda: row.params.lambda,
      astar: row.measured.Astar,
      astarReady: row.measured.AstarReady,
      lambdaHat: row.measured.lambdaHat,
      throughput: row.measured.throughput,
      W_ms: row.measured.W_direct,
      model: row.model?.Astar ?? null,
    }));
}

function main() {
  const lambdas = [5, 10, 15, 20, 25, 30, 35, 40, 45];
  const alphas = [0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1.0];

  const data = {
    generated_at: new Date().toISOString(),
    model_params: P,
    lambda_sweep: lambdaSweep(lambdas),
    sensitivity: {
      q: sensitivity({ rate: 'q', key: 'q', values: [40, 50, 60, 70, 80, 90, 100] }),
      qp: sensitivity({ rate: 'qp', key: 'qp', values: [60, 70, 80, 90, 100, 120] }),
      mu: sensitivity({ rate: 'mu', key: 'mu', values: [4, 6, 8, 10, 12, 15] }),
    },
    failure_sweep: failureSweep(alphas),
    recovery_expected: { beta: 0.5, mean: 1 / 0.5 },
    measured: loadMeasuredResults(),
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(data, null, 2));
  console.log(`Paper data written: ${OUT}`);
  console.log(`  λ points: ${data.lambda_sweep.length}, α points: ${data.failure_sweep.length}, sensitivity: ${data.sensitivity.q.length}+${data.sensitivity.qp.length}+${data.sensitivity.mu.length}`);
}

main();
