/**
 * Model parameters — the CTMC defaults from the BCCA 2026 paper (§IV)
 * and helpers for the failure extension.
 *
 * All rates are aggregate (transactions per second, dimensionless TPS).
 */

export const PAPER_DEFAULTS = Object.freeze({
  lambda: 50,   // arrival rate λ
  q: 50,        // execution rate q
  qp: 70,       // tokenization rate q′
  mu: 10,       // block posting rate μ (→ N·μ = 50 TPS nominal capacity)
  N: 5,         // block capacity
  // Truncation (state-space limits); adaptive doubling refines these.
  I: 30,
  J: 30,
});

export const PAPER_FIGURE_POINTS = Object.freeze([
  // { lambda, Astar } — paper §IV.A: A† vs λ (Fig. 2)
  { lambda: 10, Astar: 0.159 },
  { lambda: 50, Astar: 0.398 },   // λ/μ = 5
  { lambda: 100, Astar: 0.459 },
]);

/** Base (failure-free) parameter set — a shallow copy, editable. */
export function baseParams(overrides = {}) {
  return { ...PAPER_DEFAULTS, ...overrides };
}

/**
 * Failure-model parameters. alpha/beta are per-stage {exec, token, post}
 * failure/repair rates. alpha_t = 0 disables failure of stage t.
 */
export function failureParams(overrides = {}) {
  return {
    ...baseParams(),
    alpha: { exec: 0, token: 0, post: 0 },
    beta: { exec: 0, token: 0, post: 0 },
    ...overrides,
    // alpha/beta are objects; merge overrides object-wise
    alpha: { exec: 0, token: 0, post: 0, ...(overrides.alpha || {}) },
    beta: { exec: 0, token: 0, post: 0, ...(overrides.beta || {}) },
  };
}

/** Stage bitmask indexes (f ∈ [0,7]); bit t set ⇒ stage t operational. */
export const STAGE = Object.freeze({
  EXEC: 0,   // bit 0
  TOKEN: 1,  // bit 1
  POST: 2,   // bit 2
  EXEC_MASK: 1,
  TOKEN_MASK: 2,
  POST_MASK: 4,
});
