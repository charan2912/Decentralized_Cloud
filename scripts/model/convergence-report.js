import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { solveBase, solveFailure } from './ctmc.js';
import { baseParams, failureParams } from './params.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'benchmark', 'results', 'convergence.json');
const truncations = [15, 20, 25, 30];
const common = { lambda: 30, q: 50, qp: 70, mu: 10, N: 5 };
const failure = { exec: 0, token: 0, post: 0.05 };
const beta = { exec: 1, token: 1, post: 0.5 };

const rows = truncations.map((limit) => {
  const base = solveBase(baseParams({ ...common, I: limit, J: limit }));
  const extended = solveFailure(failureParams({ ...common, I: limit, J: limit, alpha: failure, beta }));
  return {
    I: limit,
    J: limit,
    base: { AstarExact: base.Astar_exact, AstarTruncated: base.Astar, L: base.L, W: base.W },
    failure: {
      AstarFull: extended.AstarFull,
      AstarReady: extended.AstarReady,
      AstarReadyExact: extended.AstarReady_exact,
      truncationError: extended.truncationError,
      L: extended.L,
      W: extended.W,
      eta: extended.eta,
      A_e2e: extended.A_e2e,
      truncationValid: extended.truncationValid,
    },
  };
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), rows }, null, 2));
console.log(`Convergence report written: ${out}`);