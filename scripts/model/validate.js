/**
 * Validation orchestrator — the four-part evidence chain:
 *   1. analytic solver vs paper's model structure (unit tests)
 *   2. analytic solver vs event-driven simulator (cross-validation)
 *   3. simulator vs telemetry reconstruction (instrumentation unbiasedness)
 *   4. real-system reconstruction vs solver (run with scripts/run-experiment.js)
 *
 * Usage:
 *   node scripts/model/validate.js            # λ sweep, base + failure, tables
 *   node scripts/model/validate.js --json     # machine-readable summary
 */
import { solveBase, solveFailure } from './ctmc.js';
import { simulateReplications } from './simulator.js';
import { baseParams, failureParams, PAPER_DEFAULTS } from './params.js';

const WELL_POSED = { q: 50, qp: 70, mu: 10, N: 5, I: 40, J: 40 };

function fmt(x, d = 4) { return x.toFixed(d); }

/** Base-model λ sweep: solver vs simulator. */
function lambdaSweep(lambdas = [10, 20, 30]) {
  const rows = [];
  for (const lambda of lambdas) {
    const p = baseParams({ ...WELL_POSED, lambda });
    const s = solveBase(p);
    const sim = simulateReplications(p, { R: 8, Tmax: 2e4, Twarm: 2e3 });
    console.log(`  λ=${lambda}: solver A†=${s.Astar.toFixed(4)} sim A†=${sim.means.Astar.toFixed(4)}`);
    rows.push({
      lambda,
      astar_exact: s.Astar_exact,
      astar_solver: s.Astar,
      astar_sim: sim.means.Astar,
      sim_ci: [sim.ci95.Astar.lo, sim.ci95.Astar.hi],
      L_solver: s.L, W_solver: s.W,
      nStates: s.nStates,
    });
  }
  return rows;
}

/** Failure-model α/β sweep on the posting stage (the novelty). */
function failureSweep(alphas = [0, 0.02, 0.05, 0.1, 0.2]) {
  const rows = [];
  for (const alphaPost of alphas) {
    const p = failureParams({
      ...WELL_POSED, lambda: 30, I: 15, J: 15,
      alpha: { exec: 0, token: 0, post: alphaPost },
      beta: { exec: 1, token: 1, post: 0.5 },
    });
    const f = solveFailure(p);
    rows.push({
      alpha_post: alphaPost,
      astar_full: f.AstarFull,
      astar_ready: f.AstarReady,
      post_avail: f.stageAvail.post,
      L: f.L, W: f.W,
      nStates: f.nStates,
    });
  }
  return rows;
}

function printTable(title, rows, cols) {
  console.log(`\n${title}`);
  console.log(cols.map(c => c.padEnd(14)).join(''));
  console.log('-'.repeat(cols.length * 14));
  for (const r of rows) {
    console.log(cols.map(c => {
      const v = r[c];
      return String(typeof v === 'number' ? (Number.isInteger(v) ? v : fmt(v)) : (v === undefined ? '—' : JSON.stringify(v))).padEnd(14);
    }).join(''));
  }
}

function run() {
  console.log(`Well-posed model parameters: q=${WELL_POSED.q}, q′=${WELL_POSED.qp}, μ=${WELL_POSED.mu}, N=${WELL_POSED.N}`);
  console.log(`(stable paper regime q=50≤q′=70; see benchmark/NOTES.md)`);

  const baseRows = lambdaSweep();
  printTable('BASE MODEL — A† vs λ (lossless A† = λ/Nμ)', baseRows, ['lambda', 'astar_exact', 'astar_solver', 'astar_sim', 'L_solver', 'W_solver', 'nStates']);

  const failRows = failureSweep();
  printTable('FAILURE MODEL — A† vs α_post (posting-stage failures, β_post=0.5)', failRows, ['alpha_post', 'astar_full', 'astar_ready', 'post_avail', 'L', 'W', 'nStates']);

  // Evidence: solver vs simulator agreement
  console.log('\nEVIDENCE — solver vs simulator agreement (|ΔA†|):');
  for (const r of baseRows) {
    console.log(`  λ=${String(r.lambda).padEnd(3)} |ΔA†|=${Math.abs(r.astar_solver - r.astar_sim).toExponential(2)}  solver ${fmt(r.astar_solver)} vs sim ${fmt(r.astar_sim)} [${fmt(r.sim_ci[0])}, ${fmt(r.sim_ci[1])}]`);
  }

  if (process.argv.includes('--json')) {
    console.log('\nJSON:');
    console.log(JSON.stringify({ base: baseRows, failure: failRows }, null, 2));
  }
}

run();
