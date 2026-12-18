/**
 * Numeric steady-state solver for the Decentralized Cloud embedded Markovian queueing model.
 *
 * Canonical (f, r) Interface:
 *   `solveUniformizedFR({ lambda, q, t, mu, N, I, J, f, r, regime })` (bottom of file)
 *   solves steady-state global balance with per-stage failure-and-repair factor
 *   Phi(f, r) = 1 - f(1 - r) under throttled ingress (`regime: 'A'`) or open-loop ingress (`regime: 'B'`).
 *   (The export name `solveUniformizedFR` is kept for backwards compatibility with callers/tests.)
 *
 * Legacy (alpha, beta) Interface (deprecated; kept solely for backwards regression tests):
 *   `buildFailureGenerator`, `solveFailure`, `stabilityMargins`, `stabilityFloorN`.
 *
 * Solver: Gauss–Seidel on the sparse generator rows, renormalized each sweep,
 * convergence on the residual ‖πQ‖₁. Plain JS, no dependencies.
 */

export function enumerateStates({ I, J, N }) {
  const dimI = I + 1, dimJ = J + 1, dimK = N + 1;
  const nStates = dimI * dimJ * dimK;
  const idx = (i, j, k) => (i * dimJ + j) * dimK + k;
  const unidx = (id) => {
    const k = id % dimK;
    const rest = (id - k) / dimK;
    const j = rest % dimJ;
    const i = (rest - j) / dimJ;
    return [i, j, k];
  };
  return { nStates, idx, unidx, dimI, dimJ, dimK };
}

/**
 * @deprecated Legacy continuous-rate (alpha, beta) interface retained for regression tests.
 * For (f, r) failure-and-repair analysis use {@link solveUniformizedFR}.
 * Effective-capacity margins for the unbounded queueing model.
 */
export function stabilityMargins({ lambda, q, qp, mu, N, alpha = {}, beta = {} }) {
  const availability = (stage) => {
    const failure = alpha[stage] ?? 0;
    const repair = beta[stage] ?? 0;
    return failure === 0 ? 1 : repair / (failure + repair);
  };
  const execution = q * availability('exec');
  const tokenization = qp * availability('token');
  const posting = N * mu * availability('post');
  // For unbuffered alternating CTMC: gatedCapacity = (tokenization * posting) / (tokenization + posting)
  const gated = (tokenization * posting) / (tokenization + posting);
  return {
    execution,
    tokenization,
    posting,
    gated,
    stablePipelined: lambda < execution && lambda < tokenization && lambda < posting,
    stableGated: lambda < execution && lambda < gated,
    stable: lambda < execution && lambda < tokenization && lambda < posting,
  };
}

/**
 * @deprecated Legacy continuous-rate (alpha, beta) interface retained for regression tests.
 * For (f, r) failure-and-repair analysis use {@link solveUniformizedFR}.
 * Minimum batch capacity N required for queue stability.
 * Returns { N_pipelined, N_gated }.
 */
export function stabilityFloorN({ lambda, qp, mu, alpha = {}, beta = {} }) {
  const availability = (stage) => {
    const failure = alpha[stage] ?? 0;
    const repair = beta[stage] ?? 0;
    return failure === 0 ? 1 : repair / (failure + repair);
  };
  const tokenization = qp * availability('token');
  const muBar = mu * availability('post');
  // Decoupled pipelined architecture: lambda < N * muBar => N >= floor(lambda / muBar) + 1
  const N_pipelined = Math.floor(lambda / muBar) + 1;
  // Unbuffered alternating CTMC: lambda < (tokenization * N * muBar) / (tokenization + N * muBar)
  // => N > (lambda * tokenization) / (muBar * (tokenization - lambda))
  const N_gated = tokenization > lambda
    ? Math.floor((lambda * tokenization) / (muBar * (tokenization - lambda))) + 1
    : Infinity;
  return { N_pipelined, N_gated };
}

/**
 * Build the base generator. Returns { in, out, diag, nStates, maxDiag }.
 *   in[s]  = [[r, rate], ...]  predecessors r→s
 *   out[s] = [[t, rate], ...]  successors s→t
 *   diag[s] = -Σ out-rates (negative)
 */
export function buildBaseGenerator({ lambda, q, qp, mu, I, J, N }) {
  const { nStates, idx } = enumerateStates({ I, J, N });
  const out = Array.from({ length: nStates }, () => []);
  const in_ = Array.from({ length: nStates }, () => []);
  const add = (fromId, toId, rate) => {
    if (rate <= 0) return;
    out[fromId].push([toId, rate]);
    in_[toId].push([fromId, rate]);
  };

  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      for (let k = 0; k <= N; k++) {
        const s = idx(i, j, k);
        if (i < I) add(s, idx(i + 1, j, k), lambda);        // arrival
        if (i > 0 && j < J) add(s, idx(i - 1, j + 1, k), q); // exec start
        if (j > 0 && k < N) add(s, idx(i, j - 1, k + 1), qp); // tokenize
        if (k === N) add(s, idx(i, j, 0), mu);               // block post
      }
    }
  }

  const diag = new Float64Array(nStates);
  let maxDiag = 0;
  for (let s = 0; s < nStates; s++) {
    let total = 0;
    for (const [, r] of out[s]) total += r;
    diag[s] = -total;
    if (total > maxDiag) maxDiag = total;
  }
  return { in: in_, out, diag, nStates, maxDiag };
}

/**
 * Baseline (centralized, 2-stage) generator over (i, j):
 * arrival (λ), execution start (q), and batch clear j→j−N at rate μ when j≥N.
 * A = Σ_i P(i, j≥N).
 */
export function buildBaselineGenerator({ lambda, q, mu, I, J, N }) {
  const dimI = I + 1, dimJ = J + 1;
  const nStates = dimI * dimJ;
  const idx = (i, j) => i * dimJ + j;
  const out = Array.from({ length: nStates }, () => []);
  const in_ = Array.from({ length: nStates }, () => []);
  const add = (f, t, r) => { if (r > 0) { out[f].push([t, r]); in_[t].push([f, r]); } };

  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      const s = idx(i, j);
      if (i < I) add(s, idx(i + 1, j), lambda);
      if (i > 0 && j < J) add(s, idx(i - 1, j + 1), q);
      if (j >= N) add(s, idx(i, j - N), mu);   // batch clear of N executing
    }
  }
  const diag = new Float64Array(nStates);
  let maxDiag = 0;
  for (let s = 0; s < nStates; s++) {
    let total = 0;
    for (const [, r] of out[s]) total += r;
    diag[s] = -total;
    if (total > maxDiag) maxDiag = total;
  }
  return { in: in_, out, diag, nStates, maxDiag };
}

/**
 * @deprecated Legacy (alpha, beta) 4-D generator retained for backwards tests.
 * Failure-extension generator over (i, j, k, f), f∈[0,7].
 * alpha/beta are {exec, token, post} failure/repair rates.
 */
export function buildFailureGenerator({ lambda, q, qp, mu, alpha, beta, I, J, N }) {
  const dimI = I + 1, dimJ = J + 1, dimK = N + 1, dimF = 8;
  const nStates = dimI * dimJ * dimK * dimF;
  const idx = (i, j, k, f) => (((i * dimJ + j) * dimK + k) * dimF) + f;
  const masks = [1, 2, 4]; // exec, token, post
  const stageKeys = ['exec', 'token', 'post'];
  const out = Array.from({ length: nStates }, () => []);
  const in_ = Array.from({ length: nStates }, () => []);
  const add = (fromId, toId, rate) => { if (rate > 0) { out[fromId].push([toId, rate]); in_[toId].push([fromId, rate]); } };

  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      for (let k = 0; k <= N; k++) {
        for (let f = 0; f < 8; f++) {
          const cur = idx(i, j, k, f);
          const execUp = (f & masks[0]) !== 0;
          const tokenUp = (f & masks[1]) !== 0;
          const postUp = (f & masks[2]) !== 0;

          if (i < I) add(cur, idx(i + 1, j, k, f), lambda);                       // arrival always
          if (execUp && i > 0 && j < J) add(cur, idx(i - 1, j + 1, k, f), q);      // exec start
          if (tokenUp && j > 0 && k < N) add(cur, idx(i, j - 1, k + 1, f), qp);    // tokenize
          if (postUp && k === N) add(cur, idx(i, j, 0, f), mu);                    // block post

          // stage failure / repair
          for (let t = 0; t < 3; t++) {
            const up = (f & masks[t]) !== 0;
            const a = alpha[stageKeys[t]] || 0;
            const b = beta[stageKeys[t]] || 0;
            if (up && a > 0) add(cur, idx(i, j, k, f ^ masks[t]), a);
            if (!up && b > 0) add(cur, idx(i, j, k, f ^ masks[t]), b);
          }
        }
      }
    }
  }

  const diag = new Float64Array(nStates);
  let maxDiag = 0;
  for (let s = 0; s < nStates; s++) {
    let total = 0;
    for (const [, r] of out[s]) total += r;
    diag[s] = -total;
    if (total > maxDiag) maxDiag = total;
  }
  return { in: in_, out, diag, nStates, maxDiag };
}

/**
 * Gauss–Seidel steady state for a generator with in/diag.
 * Normalized GS with a uniform initial guess. When `tol` is supplied, checks
 * residual convergence once `iterations >= minIter` (default 2000 when `maxIter`
 * permits, avoiding premature residual stopping on boundary k=N states); when
 * `tol` is omitted/null, runs exact `maxIter` sweeps.
 * Returns { pi, iterations, residual } with pi normalized to sum 1.
 */
export function steadyState(gen, { maxIter = 6000, tol = null, minIter = 2000 } = {}) {
  const { nStates, in: in_, diag } = gen;
  const pi = new Float64Array(nStates);
  const init = 1 / nStates;
  for (let s = 0; s < nStates; s++) pi[s] = init;

  const scale = 1 / (maxDiagOf(gen) || 1);
  const stopCheckMin = Math.min(minIter, maxIter);
  let residual = 0;

  for (let iterations = 1; iterations <= maxIter; iterations++) {
    for (let s = 0; s < nStates; s++) {
      if (diag[s] === 0) continue;
      let acc = 0;
      const incoming = in_[s];
      for (let e = 0; e < incoming.length; e++) {
        const [r, rate] = incoming[e];
        acc += pi[r] * rate;
      }
      pi[s] = acc / -diag[s];
    }

    // normalize (guard against zero/NaN total)
    let sum = 0;
    for (let s = 0; s < nStates; s++) sum += pi[s];
    if (!isFinite(sum) || sum <= 0) {
      for (let s = 0; s < nStates; s++) pi[s] = init;
      continue;
    }
    const inv = 1 / sum;
    for (let s = 0; s < nStates; s++) pi[s] *= inv;

    if ((iterations & 255) === 0 || iterations === maxIter) {
      residual = 0;
      for (let s = 0; s < nStates; s++) {
        let acc = pi[s] * diag[s];
        const incoming = in_[s];
        for (let e = 0; e < incoming.length; e++) {
          const [r, rate] = incoming[e];
          acc += pi[r] * rate;
        }
        const val = Math.abs(acc) * scale;
        if (val > residual) residual = val;
      }
      if (tol !== null && iterations >= stopCheckMin && residual < tol) {
        return { pi, iterations, residual };
      }
    }
  }

  return { pi, iterations: maxIter, residual };
}

function maxDiagOf(gen) {
  if (gen.maxDiag !== undefined) return gen.maxDiag;
  let m = 0;
  for (let s = 0; s < gen.nStates; s++) if (-gen.diag[s] > m) m = -gen.diag[s];
  return m;
}

function boundaryMass(pi, { I, J, N, failure = false }) {
  if (!failure) {
    const { idx } = enumerateStates({ I, J, N });
    return Array.from({ length: J + 1 }, (_, j) =>
      Array.from({ length: N + 1 }, (_, k) => pi[idx(I, j, k)])
    ).flat().reduce((sum, value) => sum + value, 0);
  }
  const dimJ = J + 1, dimK = N + 1, dimF = 8;
  let mass = 0;
  for (let j = 0; j <= J; j++) for (let k = 0; k <= N; k++) for (let f = 0; f < 8; f++) {
    mass += pi[(((I * dimJ + j) * dimK + k) * dimF) + f];
  }
  return mass;
}

/**
 * BiCGStab steady state — solves πQ = 0, Σπ = 1 fast for large sparse CTMCs
 * where Gauss–Seidel converges too slowly (e.g. block-posting coupling).
 *
 * Replaces the last balance equation with Σπ=1 and solves Ãx = b via BiCGStab,
 * where (Ãx)[s] = Σ_r π_r·Q_rs for s<n-1 and (Ãx)[n-1] = Σ_r x_r.
 */
export function steadyStateFast(gen, { tol = 1e-10, maxIter = 2000 } = {}) {
  const { nStates, in: in_, out, diag } = gen;
  const last = nStates - 1;

  const matvec = (v, dst) => {
    // (Ãv)[s] = Σ_{r≠s} v[r]·Q[r][s] + v[s]·Q[s][s]   for s < last
    // (Ãv)[last] = Σ_r v[r]  (normalization row replaces the last equation)
    for (let s = 0; s < nStates; s++) {
      let acc = v[s] * diag[s]; // diagonal Q[s][s]
      const incoming = in_[s];
      for (let e = 0; e < incoming.length; e++) acc += v[incoming[e][0]] * incoming[e][1];
      dst[s] = acc;
    }
    dst[last] = 0;
    for (let s = 0; s < nStates; s++) dst[last] += v[s];
  };

  const x = new Float64Array(nStates);
  const init = 1 / nStates;
  for (let idx = 0; idx < nStates; idx++) x[idx] = init;

  const r = new Float64Array(nStates);
  const rhat = new Float64Array(nStates);
  const p = new Float64Array(nStates);
  const v = new Float64Array(nStates);
  const sv = new Float64Array(nStates);
  const t = new Float64Array(nStates);
  const tmp = new Float64Array(nStates);

  // r0 = b - A·x ; b = 0 except b[last] = 1
  matvec(x, tmp);
  for (let idx = 0; idx < nStates; idx++) r[idx] = (idx === last ? 1 : 0) - tmp[idx];
  for (let idx = 0; idx < nStates; idx++) rhat[idx] = r[idx];

  let rhoPrev = 1, alpha = 1, omega = 1;
  const normB = 1; // ||b|| = 1

  for (let it = 1; it <= maxIter; it++) {
    let rho = 0;
    for (let idx = 0; idx < nStates; idx++) rho += rhat[idx] * r[idx];

    const beta = (rho / rhoPrev) * (alpha / omega);
    for (let idx = 0; idx < nStates; idx++) p[idx] = r[idx] + beta * (p[idx] - omega * v[idx]);

    matvec(p, v);
    let rhatv = 0;
    for (let idx = 0; idx < nStates; idx++) rhatv += rhat[idx] * v[idx];
    if (Math.abs(rhatv) < 1e-30) break;
    alpha = rho / rhatv;

    for (let idx = 0; idx < nStates; idx++) sv[idx] = r[idx] - alpha * v[idx];

    let normS = 0;
    for (let idx = 0; idx < nStates; idx++) normS += sv[idx] * sv[idx];
    if (Math.sqrt(normS) < tol * normB) {
      for (let idx = 0; idx < nStates; idx++) x[idx] += alpha * p[idx];
      break;
    }

    matvec(sv, t);
    let ts = 0, tt = 0;
    for (let idx = 0; idx < nStates; idx++) { ts += t[idx] * sv[idx]; tt += t[idx] * t[idx]; }
    if (Math.abs(tt) < 1e-30) { for (let idx = 0; idx < nStates; idx++) x[idx] += alpha * p[idx]; break; }
    omega = ts / tt;

    for (let idx = 0; idx < nStates; idx++) {
      x[idx] += alpha * p[idx] + omega * sv[idx];
      r[idx] = sv[idx] - omega * t[idx];
    }

    let normR = 0;
    for (let idx = 0; idx < nStates; idx++) normR += r[idx] * r[idx];
    if (Math.sqrt(normR) < tol * normB) break;
    rhoPrev = rho;
  }

  // normalize
  let sum = 0;
  for (let s = 0; s < nStates; s++) sum += x[s];
  if (isFinite(sum) && sum > 0) { const inv = 1 / sum; for (let s = 0; s < nStates; s++) x[s] *= inv; }

  return { pi: x, iterations: undefined, residual: undefined, solver: 'bicgstab' };
}

/**
 * Metrics from the stationary distribution (base model).
 * A† = Σ P(i,j,N); L = Σ(i+j+k)P; γ = N·μ·A†; W = L/γ.
 */
export function metrics(pi, { I, J, N, mu }) {
  const { idx } = enumerateStates({ I, J, N });
  let Astar = 0, L = 0;
  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      const p = pi[idx(i, j, N)];
      Astar += p;
      for (let k = 0; k <= N; k++) {
        L += (i + j + k) * pi[idx(i, j, k)];
      }
    }
  }
  const throughput = N * mu * Astar;
  return { Astar, L, throughput, W: L / throughput };
}

/** Metrics for the failure model: A†_full, A†_ready, L, γ, W. */
export function failureMetrics(pi, { I, J, N, mu }) {
  const dimI = I + 1, dimJ = J + 1, dimK = N + 1, dimF = 8;
  let AstarFull = 0, AstarReady = 0, L = 0;
  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      for (let f = 0; f < 8; f++) {
        const idN = (((i * dimJ + j) * dimK + N) * dimF) + f;
        AstarFull += pi[idN];
        if ((f & 4) !== 0) AstarReady += pi[idN];
      }
      for (let k = 0; k <= N; k++) {
        for (let f = 0; f < 8; f++) {
          L += (i + j + k) * pi[(((i * dimJ + j) * dimK + k) * dimF) + f];
        }
      }
    }
  }
  const throughput = N * mu * AstarReady;
  return { AstarFull, AstarReady, L, throughput, W: L / throughput };
}

/** Per-stage availability from the failure distribution. */
export function stageAvailability(pi, { I, J, N }) {
  const dimI = I + 1, dimJ = J + 1, dimK = N + 1, dimF = 8;
  const avail = [0, 0, 0];
  for (let f = 0; f < 8; f++) {
    let mass = 0;
    for (let i = 0; i <= I; i++) {
      for (let j = 0; j <= J; j++) {
        for (let k = 0; k <= N; k++) {
          mass += pi[(((i * dimJ + j) * dimK + k) * dimF) + f];
        }
      }
    }
    for (let t = 0; t < 3; t++) if ((f & (1 << t)) !== 0) avail[t] += mass;
  }
  return { exec: avail[0], token: avail[1], post: avail[2] };
}

/** Solve the base model at the given truncation (returns metrics + nStates). */
export function solveBase(params) {
  const { lambda, I, J, N, mu } = params;
  const gen = buildBaseGenerator(params);
  const { pi, iterations, residual } = steadyState(gen);
  const m = metrics(pi, { I, J, N, mu });
  // Exact lossless value (flow conservation): A† = λ/(N·μ).
  return { ...m, Astar_exact: lambda / (N * mu), arrivalBlockedRate: lambda * boundaryMass(pi, { I, J, N }), I, J, nStates: gen.nStates, iterations, residual };
}

/** Solve the centralized 2-stage baseline (no tokenization). A = P(j≥N). */
export function solveBaseline(params) {
  const { lambda, q, mu, I, J, N } = params;
  const gen = buildBaselineGenerator({ lambda, q, mu, I, J, N });
  const { pi } = steadyState(gen);
  const dimI = I + 1, dimJ = J + 1;
  let A = 0, L = 0;
  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      const id = i * dimJ + j;
      if (j >= N) A += pi[id];
      L += (i + j) * pi[id];
    }
  }
  const throughput = N * mu * A;
  return { A, L, throughput, W: L / throughput, nStates: gen.nStates };
}

/**
 * @deprecated Legacy continuous-rate (alpha, beta) solver retained for regression tests.
 * Use {@link solveUniformizedFR} for the canonical (f, r) embedded Markovian solver.
 * Solve the failure model at the given truncation (return metrics + stage availability).
 */
export function solveFailure(params) {
  const { I, J, N, mu, lambda, alpha, beta } = params;
  if (alpha.exec === 0 && alpha.token === 0 && alpha.post === 0) {
    const base = solveBase(params);
    return {
      AstarFull: base.Astar,
      AstarReady: base.Astar,
      AstarReady_exact: base.Astar_exact,
      truncationError: Math.abs(base.Astar_exact - base.Astar),
      eta: 1.0,
      A_e2e: 1.0,
      L: base.L,
      throughput: base.throughput,
      W: base.W,
      stageAvail: { exec: 1, token: 1, post: 1 },
      nStates: base.nStates,
      truncationValid: true,
      arrivalBlockedRate: base.arrivalBlockedRate,
    };
  }
  const gen = buildFailureGenerator({ ...params, I, J });
  const { pi } = gen.nStates <= 50000 ? steadyState(gen) : steadyStateFast(gen);
  const m = failureMetrics(pi, { I, J, N, mu });
  const AstarReady_exact = lambda / (N * mu);
  const truncationError = Math.abs(AstarReady_exact - m.AstarReady);
  const eta = m.AstarFull > 0 ? m.AstarReady / m.AstarFull : 0;
  const stageAvail = stageAvailability(pi, { I, J, N });
  const A_e2e = stageAvail.exec * stageAvail.token * eta;
  return {
    ...m,
    AstarReady_exact,
    truncationError,
    eta,
    A_e2e,
    truncationValid: m.AstarFull >= m.AstarReady - 1e-12,
    arrivalBlockedRate: lambda * boundaryMass(pi, { I, J, N, failure: true }),
    stageAvail,
    nStates: gen.nStates,
  };
}

function generatorMaxResidual(gen, pi) {
  const { nStates, in: in_, diag } = gen;
  const scale = 1 / (maxDiagOf(gen) || 1);
  let residual = 0;
  let minVal = Infinity;
  for (let s = 0; s < nStates; s++) {
    if (pi[s] < minVal) minVal = pi[s];
    let acc = pi[s] * diag[s];
    const incoming = in_[s];
    for (let e = 0; e < incoming.length; e++) {
      acc += pi[incoming[e][0]] * incoming[e][1];
    }
    const val = Math.abs(acc) * scale;
    if (val > residual) residual = val;
  }
  return { residual, minVal };
}

/**
 * Embedded Markovian queueing solver for the (f, r) failure-and-repair formulation.
 * Solves steady-state global balance under throttled ingress (`regime: 'A'`, lambda_eff = lambda * Phi)
 * or open-loop ingress (`regime: 'B'`, lambda_eff = lambda), supporting both uniform (f, r)
 * and stage-decomposed (f_q, r_q, f_t, r_t, f_mu, r_mu).
 * (Function name and `Lambda` field are retained for backwards compatibility.)
 */
export function solveUniformizedFR({
  lambda = 25,
  q = 80,
  t = 70,
  mu = 10,
  N = 5,
  I = 25,
  J = 25,
  f = 0,
  r = 0,
  f_q = f,
  r_q = r,
  f_t = f,
  r_t = r,
  f_mu = f,
  r_mu = r,
  regime = 'A',
} = {}) {
  const phi = 1 - f * (1 - r);
  const phiQ = 1 - f_q * (1 - r_q);
  const phiT = 1 - f_t * (1 - r_t);
  const phiMu = 1 - f_mu * (1 - r_mu);
  const phiIn = regime === 'A' ? phi : 1;
  const lambdaIn = lambda * phiIn;
  const Lambda = lambda + q + t + mu;
  const { nStates, idx } = enumerateStates({ I, J, N });

  if (phiIn <= 0 || phiQ <= 0 || phiT <= 0 || phiMu <= 0) {
    let blockedL = 0;
    if (phiIn > 0) {
      if (phiQ <= 0) blockedL = I;
      else if (phiT <= 0) blockedL = I + J;
      else blockedL = I + J + N;
    }
    return {
      phi,
      psi: 1 - phi,
      phiStages: { in: phiIn, q: phiQ, t: phiT, mu: phiMu },
      Lambda,
      pFull: phiIn > 0 && phiQ > 0 && phiT > 0 && phiMu <= 0 ? 1 : 0,
      aTau: 0,
      pLossInt: phiIn > 0 ? 1 : 0,
      pDropTot: 1,
      L: blockedL,
      throughput: 0,
      W: Infinity,
      iterations: 0,
      residual: 0,
      nStates,
    };
  }

  const gen = buildBaseGenerator({ lambda: lambdaIn, q: q * phiQ, qp: t * phiT, mu: mu * phiMu, I, J, N });
  let { pi, iterations, residual } = steadyStateFast(gen, { tol: 1e-12, maxIter: 5000 });
  const fastCheck = generatorMaxResidual(gen, pi);
  residual = fastCheck.residual;
  if (!isFinite(residual) || residual > 1e-9 || fastCheck.minVal < -1e-9) {
    ({ pi, iterations, residual } = steadyState(gen, { tol: 1e-11, maxIter: 50000 }));
  } else if (fastCheck.minVal < 0) {
    let sum = 0;
    for (let s = 0; s < nStates; s++) {
      if (pi[s] < 0) pi[s] = 0;
      sum += pi[s];
    }
    if (sum > 0) for (let s = 0; s < nStates; s++) pi[s] /= sum;
  }

  let pFull = 0, pLossInt = 0, L = 0;
  for (let i = 0; i <= I; i++) {
    for (let j = 0; j <= J; j++) {
      pFull += pi[idx(i, j, N)];
      for (let k = 0; k <= N; k++) {
        const p = pi[idx(i, j, k)];
        if (i === I) pLossInt += p;
        L += (i + j + k) * p;
      }
    }
  }
  const aTau = phiMu * pFull;
  const throughput = lambdaIn * (1 - pLossInt);
  const W = throughput > 0 ? L / throughput : Infinity;
  const pDropTot = 1 - phiIn * (1 - pLossInt);

  return {
    phi,
    psi: 1 - phi,
    phiStages: { in: phiIn, q: phiQ, t: phiT, mu: phiMu },
    Lambda,
    pFull,
    aTau,
    pLossInt,
    pDropTot,
    L,
    throughput,
    W,
    iterations,
    residual,
    nStates: gen.nStates,
  };
}
