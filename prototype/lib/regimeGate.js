/**
 * Sliding-window Regime A Coordinated Backpressure Gate.
 *
 * Tracks recent downstream ACK/timeout outcomes over a sliding window (default 100 ms)
 * to estimate effective advancing reliability Phi(f, r) in [0, 1] and rate-limits
 * external admissions proportionally under Regime A (leaving Regime B open-loop).
 *
 * Optional EWMA damping (opts.ewmaAlpha in (0, 1]) suppresses sub-window oscillation
 * under correlated micro-bursts (< windowMs) while converging smoothly across
 * sustained outages (> windowMs).
 */
function createRegimeAGate(opts = {}) {
  const regime = (opts.regime || 'B').toUpperCase() === 'A' ? 'A' : 'B';
  const windowMs = Number.isFinite(opts.windowMs) && opts.windowMs > 0 ? opts.windowMs : 100;
  const minSamples = Number.isFinite(opts.minSamples) && opts.minSamples >= 1 ? opts.minSamples : 5;
  const ewmaAlpha = (Number.isFinite(opts.ewmaAlpha) && opts.ewmaAlpha > 0 && opts.ewmaAlpha <= 1)
    ? opts.ewmaAlpha
    : null;
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  let phiOverride = opts.phiOverride ?? null;
  let outcomes = []; // { ts, ok }
  let bucket = 1.0;
  let ewmaPhi = null;
  let lastKnownPhi = 1.0;
  let calibrated = false;
  let totalAdmitted = 0;
  let totalShed = 0;

  function prune(now) {
    const cutoff = now - windowMs;
    let firstValid = 0;
    while (firstValid < outcomes.length && outcomes[firstValid].ts < cutoff) {
      firstValid++;
    }
    if (firstValid > 0) outcomes = outcomes.slice(firstValid);
  }

  function rawWindowPhi() {
    if (outcomes.length < minSamples) return calibrated ? lastKnownPhi : 1.0;
    let okCount = 0;
    for (const ev of outcomes) if (ev.ok) okCount++;
    const phi = okCount / outcomes.length;
    lastKnownPhi = phi;
    calibrated = true;
    return phi;
  }

  function recordOutcome(ok) {
    const now = nowFn();
    prune(now);
    outcomes.push({ ts: now, ok: !!ok });
    if (ewmaAlpha !== null) {
      const samplePhi = rawWindowPhi();
      ewmaPhi = ewmaPhi === null ? samplePhi : (ewmaAlpha * samplePhi + (1 - ewmaAlpha) * ewmaPhi);
    }
  }

  function estimatePhi() {
    if (phiOverride !== null && Number.isFinite(phiOverride)) {
      return Math.max(0, Math.min(1, phiOverride));
    }
    const now = nowFn();
    prune(now);
    const raw = rawWindowPhi();
    if (ewmaAlpha !== null && ewmaPhi !== null) {
      return Math.max(0, Math.min(1, ewmaPhi));
    }
    return raw;
  }

  function setPhiOverride(phi) {
    phiOverride = phi === null || phi === undefined ? null : Math.max(0, Math.min(1, Number(phi)));
  }

  function shouldAdmit() {
    const phi = estimatePhi();
    if (regime !== 'A') {
      totalAdmitted++;
      return { admitted: true, phi, regime };
    }
    if (phi <= 0) {
      totalShed++;
      return { admitted: false, phi: 0, regime };
    }
    if (phi >= 1) {
      totalAdmitted++;
      return { admitted: true, phi: 1, regime };
    }
    if (opts.stochastic) {
      const ok = rng() < phi;
      if (ok) totalAdmitted++; else totalShed++;
      return { admitted: ok, phi, regime };
    }
    // Deterministic stride token-bucket accumulator for low-variance rate-limiting
    bucket += phi;
    if (bucket >= 1.0) {
      bucket -= 1.0;
      totalAdmitted++;
      return { admitted: true, phi, regime };
    }
    totalShed++;
    return { admitted: false, phi, regime };
  }

  function reset() {
    outcomes = [];
    bucket = 1.0;
    ewmaPhi = null;
    lastKnownPhi = 1.0;
    calibrated = false;
    totalAdmitted = 0;
    totalShed = 0;
  }

  function getStats() {
    const now = nowFn();
    prune(now);
    return {
      regime,
      windowMs,
      ewmaAlpha,
      rawPhi: rawWindowPhi(),
      phi: estimatePhi(),
      windowSamples: outcomes.length,
      totalAdmitted,
      totalShed,
    };
  }

  return {
    regime,
    windowMs,
    ewmaAlpha,
    recordOutcome,
    estimatePhi,
    setPhiOverride,
    shouldAdmit,
    reset,
    getStats,
  };
}

module.exports = { createRegimeAGate };
