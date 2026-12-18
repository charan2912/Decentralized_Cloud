/* Verifies journal.tex structure: balanced environments, balanced braces,
   and citation <-> bibitem match. Usage: node scripts/analysis/check-tex.js */
import { readFileSync } from 'node:fs';
const tex = readFileSync(new URL('../../journal.tex', import.meta.url), 'utf8');

const begins = [...tex.matchAll(/\\begin\{([a-zA-Z*]+)\}/g)].map(m => ({ t: m.index, e: 'begin', n: m[1] }));
const ends = [...tex.matchAll(/\\end\{([a-zA-Z*]+)\}/g)].map(m => ({ t: m.index, e: 'end', n: m[1] }));
const seq = [...begins, ...ends].sort((a, b) => a.t - b.t);
const stack = [];
const issues = [];
for (const x of seq) {
  if (x.e === 'begin') stack.push(x.n);
  else { const top = stack.pop(); if (top !== x.n) issues.push(`\`\\end{${x.n}}\` but top is \`${top ?? '∅'}\``); }
}
if (stack.length) issues.push(`unclosed: ${stack.join(', ')}`);
const ok = begins.length === ends.length && issues.length === 0;
console.log(`environments: ${begins.length} begin / ${ends.length} end → ${ok ? 'BALANCED' : 'MISMATCH'}`);
if (!ok) issues.forEach(i => console.log(`  • ${i}`));

let depth = 0;
for (const c of tex) { if (c === '{') depth++; else if (c === '}') depth--; }
console.log(`braces: depth=${depth} → ${depth === 0 ? 'OK' : 'IMBALANCED'}`);

const cites = new Set([...tex.matchAll(/\\cite\{([^}]+)\}/g)].flatMap(m => m[1].split(',').map(s => s.trim())));
const bibs = new Set([...tex.matchAll(/\\bibitem\{([^}]+)\}/g)].map(m => m[1]));
const missing = [...cites].filter(c => !bibs.has(c));
const unused = [...bibs].filter(b => !cites.has(b));
console.log(`citations: ${cites.size} in-text, ${bibs.size} in bibliography`);
console.log(`cited but no bibitem: ${missing.length ? missing.join(', ') : 'none'}`);
console.log(`bibitem never cited: ${unused.length ? unused.join(', ') : 'none'}`);
