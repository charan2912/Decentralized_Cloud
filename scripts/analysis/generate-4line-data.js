import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { solveBase, solveFailure } from '../model/ctmc.js';
import { simulateReplications } from '../model/simulator.js';
import { baseParams, failureParams } from '../model/params.js';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(resolve(__dirname, '..', '..'), 'benchmark', 'results');
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
const OUT = join(outDir, '4line_data.json');

const WELL_POSED = { q: 50, qp: 70, mu: 10, N: 5, I: 20, J: 20 };
const lambdas = [5, 10, 15, 20, 25]; // Cap at 25 to avoid truncation instability at boundary I=40

const alpha_post = 0.05;
const beta_post = 0.5;

const results = [];
for (const lambda of lambdas) {
    console.log('Processing lambda=' + lambda + '...');
    const pBase = baseParams({ ...WELL_POSED, lambda });
    
    // CORRECTLY CONSTRUCTING ALPHA AND BETA OBJECTS
    const pFail = failureParams({ 
        ...WELL_POSED, 
        lambda, 
        alpha: { exec: 0, token: 0, post: alpha_post },
        beta: { exec: 0.1, token: 0.2, post: beta_post }
    });

    const aBase = solveBase(pBase);
    const aFail = solveFailure(pFail);

    const sBase = simulateReplications(pBase, { R: 20, Tmax: 50000, Twarm: 5000, withFailure: false });
    const sFail = simulateReplications(pFail, { R: 20, Tmax: 50000, Twarm: 5000, withFailure: true });

    results.push({
        lambda,
        base_ana: { W: aBase.W, L: aBase.L, A: aBase.Astar_exact },
        fail_ana: { W: aFail.W, L: aFail.L, A: aFail.Astar_ready },
        base_sim: { W: sBase.means.W_little, L: sBase.means.L, A: sBase.means.Astar, W_ci: sBase.ci95.W_little, L_ci: sBase.ci95.L },
        fail_sim: { W: sFail.means.W_little, L: sFail.means.L, A: sFail.means.Astar, W_ci: sFail.ci95.W_little, L_ci: sFail.ci95.L }
    });
}

writeFileSync(OUT, JSON.stringify(results, null, 2));
console.log('Saved 4line_data.json');
