/**
 * Experiment runner — drives a load experiment against the running backend,
 * applies a Markov-modulated failure schedule, then reconstructs the measured
 * metrics from telemetry and compares them with the analytic model.
 *
 * The backend must be running with benchmark env:
 *   BENCH_MODE=calibrated TELEMETRY_FILE=benchmark/telemetry/<exp>.ndjson \
 *   EXP_ID=<exp> BENCH_N=<N> BENCH_Q=<q> BENCH_QPRIME=<qp> BENCH_MU=<mu> \
 *   node prototype/server.js
 *
 * Usage:
 *   node scripts/run-experiment.js --name sweep1 --lambda 30 --duration 60 \
 *     --fail post --alpha 0.05 --beta 0.5 [--no-upload]
 */
import { spawn } from 'node:child_process';
import { reconstructMetrics } from './model/reconstruct.js';
import { solveBase, solveFailure } from './model/ctmc.js';
import { baseParams, failureParams } from './model/params.js';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const NAME = opt('name', `exp-${Date.now()}`);
const LAMBDA = parseFloat(opt('lambda', '30'));
const DURATION = parseFloat(opt('duration', '60'));
const WARMUP = parseFloat(opt('warmup', '0')); // run load before the window
const BASE = opt('base', 'http://localhost:3001');
const FAIL_STAGE = opt('fail', null);          // exec | token | post
const ALPHA = parseFloat(opt('alpha', '0.05')); // failure rate /s
const BETA = parseFloat(opt('beta', '0.5'));    // repair rate /s
const SEED = parseInt(opt('seed', '1'), 10);
const TELEMETRY_FILE = opt('telemetry', join(ROOT, 'benchmark', 'telemetry', `${NAME}.ndjson`));
const NO_UPLOAD = args.includes('--no-upload');

/* Exponential failure/repair schedule on a stage (deterministic seed). */
function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function http(method, path) {
  const r = await fetch(`${BASE}${path}`, { method });
  return r.ok;
}

async function failureInjector() {
  if (!FAIL_STAGE) return;
  const rng = mulberry32(SEED);
  const endAt = Date.now() + (WARMUP + DURATION) * 1000;
  let up = true;
  let next = Date.now() + (-Math.log(1 - rng()) / ALPHA) * 1000;
  while (Date.now() < endAt) {
    await new Promise(r => setTimeout(r, Math.max(0, next - Date.now())));
    if (up) {
      await http('POST', `/admin/fail/${FAIL_STAGE}`);
      console.log(`[fail] ${FAIL_STAGE} down @ ${((Date.now() - (endAt - DURATION * 1000)) / 1000).toFixed(1)}s`);
      next = Date.now() + (-Math.log(1 - rng()) / BETA) * 1000;
    } else {
      await http('POST', `/admin/heal/${FAIL_STAGE}`);
      console.log(`[fail] ${FAIL_STAGE} up @ ${((Date.now() - (endAt - DURATION * 1000)) / 1000).toFixed(1)}s`);
      next = Date.now() + (-Math.log(1 - rng()) / ALPHA) * 1000;
    }
    up = !up;
  }
}

function runHarness(duration) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('node', [
      join(__dirname, 'benchmark', 'load-harness.js'),
      '--lambda', String(LAMBDA), '--duration', String(duration), '--base', BASE, '--seed', String(SEED),
      ...(NO_UPLOAD ? ['--no-upload'] : []),
    ], { stdio: ['ignore', 'inherit', 'inherit'], shell: process.platform === 'win32' });
    child.on('exit', (code) => code === 0 ? resolvePromise() : reject(new Error(`harness exit ${code}`)));
    child.on('error', reject);
  });
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  mkdirSync(dirname(TELEMETRY_FILE), { recursive: true });

  console.log(`[exp] ${NAME} λ=${LAMBDA} duration=${DURATION}s fail=${FAIL_STAGE ?? 'none'} α=${ALPHA} β=${BETA}`);
  if (!existsSync(TELEMETRY_FILE)) {
    console.warn(`[exp] WARNING: ${TELEMETRY_FILE} does not exist — the backend must be running with TELEMETRY_FILE pointing here.`);
  }

  /* Warm-up (steady-state) then mark the measurement window and run */
  const harness = runHarness(WARMUP + DURATION);
  const injector = failureInjector();
  await sleep(WARMUP * 1000);
  await http('POST', '/bench/start');
  const t0 = Date.now();
  await Promise.all([harness, injector]);
  await http('POST', '/bench/end');
  console.log(`[exp] done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  /* Reconstruct measured metrics */
  const measured = reconstructMetrics(TELEMETRY_FILE);
  console.log('\nMEASURED (from telemetry):');
  console.log(`  A†_measured  = ${measured.Astar.toFixed(4)}`);
  console.log(`  A†_ready     = ${measured.AstarReady.toFixed(4)}`);
  console.log(`  λ̂ = ${measured.lambdaHat.toFixed(2)}  q̂ = ${measured.qHat.toFixed(2)}  q̂′ = ${measured.qpHat.toFixed(2)}  μ̂ = ${measured.muHat.toFixed(3)}`);
  console.log(`  L = ${measured.L.toFixed(2)}  W_direct = ${(measured.W_direct ?? 0).toFixed(3)}  throughput = ${measured.throughput.toFixed(2)}`);
  console.log(`  recovery = ${measured.recovery.count} outages, mean ${(measured.recovery.mean ?? 0).toFixed(2)}s`);

  /* Model prediction. In calibrated mode the server's exp_start params are the
     ground-truth rates (q, q′, μ, N) — prefer those over the noisy busy-time
     estimates, which are unreliable at low utilization. Fall back to measured
     rates (λ̂, μ̂) for live mode. */
  const conf = measured.params || {};
  const lambdaFit = conf.lambda || measured.lambdaHat || LAMBDA;
  const qFit = conf.q || (measured.qHat && isFinite(measured.qHat) ? measured.qHat : 50);
  const qpFit = conf.qp || (measured.qpHat && isFinite(measured.qpHat) ? measured.qpHat : 70);
  const muFit = conf.mu || (measured.muHat && isFinite(measured.muHat) ? measured.muHat : 0.08);
  const Nfit = conf.N || parseInt(opt('N', '1'), 10);

  const model = FAIL_STAGE
    ? solveFailure(failureParams({ lambda: lambdaFit, q: qFit, qp: qpFit, mu: muFit, N: Nfit, I: 20, J: 20, alpha: { exec: FAIL_STAGE === 'exec' ? ALPHA : 0, token: FAIL_STAGE === 'token' ? ALPHA : 0, post: FAIL_STAGE === 'post' ? ALPHA : 0 }, beta: { exec: FAIL_STAGE === 'exec' ? BETA : 1, token: FAIL_STAGE === 'token' ? BETA : 1, post: FAIL_STAGE === 'post' ? BETA : 1 } }))
    : solveBase(baseParams({ lambda: lambdaFit, q: qFit, qp: qpFit, mu: muFit, N: Nfit, I: 40, J: 40 }));

  const predictedAstar = FAIL_STAGE ? model.AstarReady : model.Astar;
  const measuredAstar = FAIL_STAGE ? (measured.AstarReady || measured.Astar) : measured.Astar;
  console.log(`\nMODEL at fitted (λ̂,q̂,q̂′,μ̂):`);
  console.log(`  A†_model = ${predictedAstar.toFixed(4)}   |ΔA†| = ${Math.abs(measuredAstar - predictedAstar).toFixed(4)}`);

  /* Save results */
  const results = { name: NAME, params: { lambda: LAMBDA, duration: DURATION, fail: FAIL_STAGE, alpha: ALPHA, beta: BETA, N: parseInt(opt('N', '1'), 10) }, measured, model: { Astar: predictedAstar } };
  const outFile = join(ROOT, 'benchmark', 'results', `${NAME}.json`);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(results, null, 2));
  console.log(`\n[exp] results saved: ${outFile}`);
}

main().catch(e => { console.error(e); process.exit(1); });
