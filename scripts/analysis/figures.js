/**
 * Figures — generates a self-contained HTML/SVG report of the model results
 * and measured overlays. No external deps (numpy/matplotlib not required).
 *
 * Usage:
 *   node scripts/analysis/figures.js               # model curves + any measured results
 *   node scripts/analysis/figures.js --results benchmark/results/*.json
 *
 * Produces benchmark/figures/report.html.
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { solveBase, solveFailure } from '../model/ctmc.js';
import { baseParams, failureParams } from '../model/params.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const OUT = join(ROOT, 'benchmark', 'figures', 'report.html');

const WELL_POSED = { q: 50, qp: 70, mu: 10, N: 5, I: 60, J: 60 };

/* ── tiny SVG chart helpers ── */
function lineChart({ w = 620, h = 360, title, xLabel, yLabel, series }) {
  const padL = 56, padB = 44, padT = 40, padR = 20;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const s of series) for (const [x, y] of s.pts) {
    if (x < xMin) xMin = x; if (x > xMax) xMax = x;
    if (y < yMin) yMin = y; if (y > yMax) yMax = y;
  }
  if (yMin === yMax) { yMin -= 1; yMax += 1; }
  const X = x => padL + ((x - xMin) / (xMax - xMin || 1)) * plotW;
  const Y = y => padT + (1 - (y - yMin) / (yMax - yMin || 1)) * plotH;
  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const gx = padL + (i / 4) * plotW, gy = padT + (i / 4) * plotH;
    grid += `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="#262a1f" stroke-width="1"/>`;
    grid += `<text x="${padL - 8}" y="${gy + 4}" text-anchor="end" font-size="11" fill="#8b8474">${(yMin + (i / 4) * (yMax - yMin)).toFixed(2)}</text>`;
    if (i < 4) grid += `<line x1="${gx}" y1="${padT}" x2="${gx}" y2="${h - padB}" stroke="#262a1f" stroke-width="1"/>`;
  }
  let paths = '', marks = '';
  for (const s of series) {
    const d = s.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ');
    paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" opacity="${s.opacity || 1}"/>`;
    if (s.marks) for (const [x, y] of s.pts) marks += `<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="4" fill="${s.color}"/>`;
  }
  return `
  <div class="chart">
    <h4>${title}</h4>
    <svg viewBox="0 0 ${w} ${h}" width="100%">
      <text x="${w / 2}" y="20" text-anchor="middle" font-size="13" fill="#e7e2d0" font-family="Space Grotesk, sans-serif"></text>
      ${grid}${paths}${marks}
      <text x="${padL + plotW / 2}" y="${h - 10}" text-anchor="middle" font-size="12" fill="#8b8474">${xLabel}</text>
      <text x="14" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" fill="#8b8474" transform="rotate(-90 14 ${padT + plotH / 2})">${yLabel}</text>
    </svg>
    <div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>
  </div>`;
}

/* ── Model data ── */
function astarVsLambda() {
  const series = [];
  const lambdas = [];
  for (let λ = 5; λ <= 45; λ += 5) lambdas.push(λ);
  const lossless = lambdas.map(λ => [λ, λ / (WELL_POSED.N * WELL_POSED.mu)]);
  const solver = lambdas.map(λ => { const m = solveBase(baseParams({ ...WELL_POSED, lambda: λ })); return [λ, m.Astar]; });
  series.push({ name: 'lossless A† = λ/Nμ', pts: lossless, color: '#e0523d', width: 2.5 });
  series.push({ name: 'solver (truncation)', pts: solver, color: '#e0a83c', width: 2, marks: true });
  return lineChart({ title: 'Fig. A — Trustworthy availability A† vs arrival rate λ', xLabel: 'arrival rate λ (TPS)', yLabel: 'A†', series });
}

function astarVsFailure() {
  const alphas = [0, 0.02, 0.05, 0.1, 0.2, 0.5];
  const ready = alphas.map(a => { const m = solveFailure(failureParams({ ...WELL_POSED, lambda: 30, I: 20, J: 20, alpha: { exec: 0, token: 0, post: a }, beta: { exec: 1, token: 1, post: 0.5 } })); return [a, m.AstarReady]; });
  const full = alphas.map(a => { const m = solveFailure(failureParams({ ...WELL_POSED, lambda: 30, I: 20, J: 20, alpha: { exec: 0, token: 0, post: a }, beta: { exec: 1, token: 1, post: 0.5 } })); return [a, m.AstarFull]; });
  return lineChart({
    title: 'Fig. B — Failure extension: A† vs posting-failure rate α_post (β_post=0.5)',
    xLabel: 'α_post (failures/sec)', yLabel: 'A†',
    series: [
      { name: 'A†_ready (post up)', pts: ready, color: '#e0523d', width: 2.5, marks: true },
      { name: 'A†_full (block full)', pts: full, color: '#e0a83c', width: 2, marks: true },
    ],
  });
}

function loadMeasured(resultsFiles) {
  const rows = [];
  for (const f of resultsFiles) {
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      rows.push({ name: basename(f), astarMeasured: j.measured.Astar, astarModel: j.model.Astar, lambdaHat: j.measured.lambdaHat });
    } catch { /* skip */ }
  }
  return rows;
}

function main() {
  const resultsIdx = process.argv.indexOf('--results');
  const resultsFiles = resultsIdx >= 0 ? process.argv.slice(resultsIdx + 1) : [];
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Decentralized Cloud — CTMC Validation Report</title>
<style>
  body { background:#0b0c09; color:#e7e2d0; font-family: 'Space Grotesk', sans-serif; margin:0; padding:32px; }
  h1 { font-size:22px; letter-spacing:0.02em; }
  h1 .seal { color:#e0523d; } h2 { color:#8b8474; font-size:12px; letter-spacing:0.25em; text-transform:uppercase; font-weight:500; margin-top:36px; }
  h4 { margin:0 0 8px; font-size:14px; font-weight:500; color:#e7e2d0; }
  .chart { background:#141610; border:1px solid #262a1f; border-radius:4px; padding:16px; margin:12px 0; }
  .legend span { font-size:11px; color:#8b8474; margin-right:16px; } .legend i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:6px; }
  table { border-collapse:collapse; font-size:12px; margin:12px 0; } th,td { border:1px solid #262a1f; padding:6px 12px; text-align:left; }
  th { color:#8b8474; font-weight:500; } td { color:#e7e2d0; font-family:monospace; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
</style></head><body>
<h1>Decentralized Cloud — <span class="seal">CTMC Validation Report</span></h1>
<p style="color:#8b8474;font-size:13px">Stable model: q=50, q′=70, μ=10, N=5. Lossless A† = λ/Nμ exactly.</p>
<div class="grid">${astarVsLambda()}${astarVsFailure()}</div>
<h2>Measured vs model (from experiments)</h2>
${loadMeasured(resultsFiles).length
  ? `<table><tr><th>experiment</th><th>A† measured</th><th>A† model</th><th>λ̂</th></tr>${loadMeasured(resultsFiles).map(r => `<tr><td>${r.name}</td><td>${r.astarMeasured.toFixed(4)}</td><td>${r.astarModel.toFixed(4)}</td><td>${r.lambdaHat.toFixed(2)}</td></tr>`).join('')}</table>`
  : '<p style="color:#8b8474;font-size:13px">No measured results yet — pass <code>--results benchmark/results/*.json</code>.</p>'}
</body></html>`;
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html);
  console.log(`Report written: ${OUT}`);
}

main();
