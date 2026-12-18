'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Server, Globe, Check, Zap, Play, ExternalLink, Braces } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { api, parseJson } from '@/lib/api';
import { LedgerCard, StatusBadge, StatPill } from '@/components/ui/primitives';

type Network = 'local' | 'sepolia';

type DemoResult = {
  ok: boolean;
  network: Network;
  concept?: { description?: string; web2x?: number; web3x?: number };
  monolithic?: { x?: string | number; trace?: TraceEntry[] };
  tokenized?: {
    trace?: TraceEntry[];
    web2x?: string | number | null;
    web3x?: string | number | null;
    payment?: string | number | null;
    blockNumber?: string | number | null;
    txHash?: string | null;
    gasUsed?: string | null;
    contractAddress?: string | null;
    etherscanUrl?: string | null;
    chainError?: string;
  };
};

type TraceEntry = [string, string | number];

const STEPS = [
  { id: 'A', name: 'validateMeterData', formula: 'x = x + 5' },
  { id: 'B', name: 'computeNetExport', formula: 'x = x + 12×8' },
  { id: 'C', name: 'settleEnergyTrade', formula: 'payment = 12×15' },
  { id: 'D', name: 'applyGridServiceFee', formula: 'x = x + 10' },
  { id: 'E', name: 'applyVAT', formula: 'x = x + 5%' },
];

const NETWORKS = [
  { id: 'local', icon: Server, name: 'Local node', tag: 'Private · instant' },
  { id: 'sepolia', icon: Globe, name: 'Sepolia testnet', tag: 'Public · verifiable' },
] as const;

/* ── Web2 ledger block on the baseline ── */
function Step({ id, name }: { id: string; name: string }) {
  return (
    <div className="flex w-12 shrink-0 flex-col items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:w-24 sm:px-2">
      <span className="font-mono-data text-sm font-bold leading-none text-[var(--accent-brass)]">{id}</span>
      <span className="mt-1.5 hidden w-full text-center font-mono-data text-[7px] uppercase leading-tight text-[var(--text-muted)] [overflow-wrap:anywhere] sm:block">{name}</span>
    </div>
  );
}

/* ── C* — the tokenized function, lifted off the baseline ── */
function LiftedC() {
  return (
    <div className="flex shrink-0 flex-col items-center justify-end">
      <div className="relative flex flex-col items-center rounded-lg border-2 border-[var(--accent-seal)] bg-[var(--seal-soft)] px-3.5 py-2 shadow-[0_0_22px_var(--seal-soft)]">
        <span className="font-mono-data text-base font-bold leading-none text-[var(--accent-seal)]">C*</span>
        <span className="mt-1 font-mono-data text-[7px] uppercase tracking-[0.2em] text-[var(--accent-seal)]">tokenized</span>
      </div>
      <div className="h-6 w-px border-l-2 border-dashed border-[var(--accent-seal)]/50" />
      <span className="mb-1 h-2 w-2 rounded-full bg-[var(--accent-seal)]" />
    </div>
  );
}

/* ── Network selector — two clearly distinct radio cards ── */
function NetworkSelector({ value, onChange }: { value: Network; onChange: (n: Network) => void }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" role="radiogroup" aria-label="Network">
      {NETWORKS.map(n => {
        const active = value === n.id;
        const Icon = n.icon;
        return (
          <button
            key={n.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(n.id)}
            className={`relative flex flex-col items-start gap-3 rounded-2xl border px-4 py-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-seal)] focus-visible:outline-[var(--accent-brass)] ${
              active
                ? 'border-[var(--accent-seal)] border-2 bg-[var(--seal-soft)]/80 shadow-[0_0_20px_var(--seal-soft)] shadow-[0_0_0px_1px_var(--seal-soft)] transform scale-[1.02]'
                : 'border-[var(--border-subtle)] border bg-[var(--bg-surface)]/50 hover:border-[var(--accent-brass)]/50 hover:bg-[var(--brass-soft)]/20'
            }`}
          >
            {active && (
              <span className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-seal)]/90 text-[var(--bg-base)] shadow-[0_0_8px_var(--seal-soft)]">
                <Check size={14} strokeWidth={3} />
              </span>
            )}
            <span className="flex items-center gap-3">
              <Icon size={18} className={active ? 'text-[var(--accent-seal)]' : 'text-[var(--text-muted)]/80'} />
              <div className="flex flex-col items-start">
                <span className={`text-base font-medium ${active ? 'text-[var(--accent-seal)]' : 'text-[var(--text-primary)]'}`}>{n.name}</span>
                <span className="font-mono-data text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">{n.tag}</span>
              </div>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ── Trace row for result ledgers ── */
function TraceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 px-3 py-1.5 font-mono-data text-[11px]">
      <span className="truncate text-[var(--text-muted)]">{label}</span>
      <span className="shrink-0 text-[var(--text-primary)]">{value}</span>
    </div>
  );
}

export default function FunctionTokenizationPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [result, setResult] = useState<DemoResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [network, setNetwork] = useState<Network>('local');

  /* Auth guard — redirect to login if not signed in */
  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  const runDemo = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/function-tokenization/demo', { method: 'POST', body: JSON.stringify({ network }) });
      const data = await parseJson(res);
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Demo failed');
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Demo failed');
    }
    setBusy(false);
  };

  return (
    <div className="relative min-h-[calc(100vh-3.5rem)] overflow-x-hidden bg-[var(--bg-base)]">
      {/* Soft seal glow — no grid */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_100%_at_50%_0%,var(--seal-soft),transparent_70%)]" />

      <div className="relative z-10 mx-auto max-w-5xl px-6 py-6">
        {/* ── Header ── */}
        <header className="ledger-card mb-6 animate-fadeIn p-6 sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 font-mono-data text-[11px] uppercase tracking-[0.3em] text-[var(--accent-brass)]">
                <Zap size={12} /> Function Tokenization
              </p>
              <h1 className="font-display mt-2 text-2xl font-medium leading-tight text-[var(--text-primary)] sm:text-3xl">
                SolarTrade · <span className="seal-text">P2P solar settlement</span>
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--text-muted)]">
                A Web2 energy app whose settlement step <span className="font-mono-data text-[var(--accent-brass)]">C</span> is lifted
                into a smart contract — <span className="font-mono-data text-[var(--accent-seal)]">C*</span> — with its own
                verifiable on-chain state.
              </p>
            </div>
            {user && (
              <button
                onClick={() => { logout(); router.replace('/login'); }}
                className="self-start rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/20 sm:self-auto"
              >
                Sign out
              </button>
            )}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
            <StatusBadge status="queued" label="4 Web2 functions" />
            <StatusBadge status="sealed" label="1 tokenized · C*" />
          </div>
        </header>

        {/* ── ABC*DE pipeline signature ── */}
        <section className="ledger-card mb-6 p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono-data text-[11px] uppercase tracking-[0.25em] text-[var(--text-muted)]">The tokenization — ABC*DE pipeline</h2>
            <span className="font-mono-data text-[10px] tracking-widest text-[var(--text-muted)]">x=0 · A:+1 · B:+1 · C*:−1 · D:+1 · E:+1</span>
          </div>

          <div className="flex items-end justify-center gap-3 sm:gap-6">
            <Step id="A" name="validateMeterData" />
            <Step id="B" name="computeNetExport" />
            <LiftedC />
            <Step id="D" name="applyGridServiceFee" />
            <Step id="E" name="applyVAT" />
          </div>

          <div className="mt-2 h-px w-full bg-[var(--border-subtle)]" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-mono-data text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-brass)]" /> Web2 — one shared ledger state
            </span>
            <span className="flex items-center gap-1.5 font-mono-data text-[10px] uppercase tracking-widest text-[var(--accent-seal)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-seal)]" /> Web3 — C* keeps its own state
            </span>
          </div>
        </section>

        {/* ── Workspace: energy app + run controls ── */}
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          {/* Energy app pipeline */}
          <LedgerCard>
            <h2 className="mb-4 flex items-center gap-2 font-mono-data text-[11px] uppercase tracking-[0.25em] text-[var(--accent-brass)]">
              <Braces size={13} /> The energy app — settlement pipeline
            </h2>
            <div>
              {STEPS.map((s, i) => {
                const isC = s.id === 'C';
                return (
                  <div key={s.id} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < STEPS.length - 1 && <div className="absolute left-[13px] top-7 h-full w-px bg-[var(--border-subtle)]" />}
                    <span className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-mono-data text-xs font-bold ${
                      isC ? 'border-[var(--accent-seal)] bg-[var(--seal-soft)] text-[var(--accent-seal)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-brass)]'
                    }`}>
                      {isC ? 'C*' : s.id}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-mono-data text-xs text-[var(--text-primary)]">{s.name}</span>
                        <span className="font-mono-data text-[10px] text-[var(--text-muted)]">{s.formula}</span>
                      </div>
                      <span className={`font-mono-data text-[9px] uppercase tracking-widest ${isC ? 'text-[var(--accent-seal)]' : 'text-[var(--text-muted)]'}`}>
                        {isC ? '→ tokenized as C* · on-chain' : 'Web2'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </LedgerCard>

          {/* Run controls */}
          <LedgerCard>
            <h2 className="mb-4 flex items-center gap-2 font-mono-data text-[11px] uppercase tracking-[0.25em] text-[var(--accent-brass)]">
              <Play size={13} /> Run the settlement
            </h2>

            <p className="mb-3 font-mono-data text-[10px] uppercase tracking-widest text-[var(--text-muted)]">Choose a network</p>
            <NetworkSelector value={network} onChange={setNetwork} />

            <button
              onClick={runDemo}
              disabled={busy}
              className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[var(--accent-seal)] to-[var(--accent-brass)] px-4 py-3 text-sm font-semibold text-[var(--bg-base)] shadow-[0_8px_24px_var(--seal-soft)] transition-all hover:scale-105 active:scale-[0.99] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
            >
              {busy ? <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Zap size={15} />}
              {busy ? 'Running demo…' : `Run settlement on ${network === 'sepolia' ? 'Sepolia' : 'local node'}`}
            </button>

            <p className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 px-3 py-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
              {network === 'local' ? (
                <>Local mode needs <span className="font-mono-data text-[var(--text-primary)]">npx hardhat node --port 8545</span> running.</>
              ) : (
                <>Sepolia mode broadcasts a real transaction — proof of settlement is <span className="text-[var(--accent-seal)]">Etherscan-verifiable</span>.</>
              )}
            </p>

            {error && (
              <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>
            )}
          </LedgerCard>
        </div>

        {/* ── Results ── */}
        {result && (
          <div className="animate-slideUp space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Monolithic Web2 */}
              <LedgerCard>
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h3 className="font-mono-data text-[11px] uppercase tracking-[0.25em] text-[var(--accent-brass)]">Monolithic — C stays local</h3>
                  <StatusBadge status="queued" label="Web2" />
                </div>
                <div className="space-y-2">
                  {result.monolithic?.trace?.map(([label, v]: TraceEntry, i: number) => (
                    <TraceRow key={i} label={label} value={v.toString()} />
                  ))}
                  <div className="pt-1">
                    <TraceRow label="FINAL settlement (Web2)" value={result.monolithic?.x?.toString() ?? '—'} />
                  </div>
                </div>
              </LedgerCard>

              {/* Tokenized C* */}
              <LedgerCard accent="seal">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h3 className="font-mono-data text-[11px] uppercase tracking-[0.25em] text-[var(--accent-seal)]">Tokenized — C* on-chain</h3>
                  <StatusBadge status="sealed" label="Web3" />
                </div>
                <div className="space-y-2">
                  {result.tokenized?.trace?.map(([label, v]: TraceEntry, i: number) => (
                    <TraceRow key={i} label={label} value={v.toString()} />
                  ))}
                  <div className="space-y-2 pt-1">
                    <TraceRow label="Web2 ledger (A,B,D,E)" value={result.tokenized?.web2x?.toString() ?? '—'} />
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--accent-seal)]/40 bg-[var(--seal-soft)] px-3 py-1.5 font-mono-data text-[11px]">
                      <span className="truncate text-[var(--accent-seal)]">Web3 on-chain settlement (C*)</span>
                      <span className="shrink-0 font-bold text-[var(--accent-seal)]">{result.tokenized?.web3x?.toString() ?? '—'}</span>
                    </div>
                  </div>
                  {result.tokenized?.chainError && (
                    <p className="mt-3 rounded-lg border border-[var(--accent-brass)]/40 bg-[var(--brass-soft)] px-3 py-2 text-[11px] leading-relaxed text-[var(--accent-brass)]">
                      {result.tokenized.chainError}
                    </p>
                  )}
                </div>
              </LedgerCard>
            </div>

            {/* Explorer tracking */}
            <LedgerCard accent="mono">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-mono-data text-[11px] uppercase tracking-[0.25em] text-[var(--accent-mono)]">Block-explorer tracking of C*</h3>
                {result.tokenized?.etherscanUrl ? (
                  <a
                    href={result.tokenized.etherscanUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-seal)] bg-[var(--seal-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-seal)] transition-colors hover:bg-[var(--accent-seal)] hover:text-[var(--bg-base)]"
                  >
                    View on Etherscan <ExternalLink size={12} />
                  </a>
                ) : result.tokenized?.txHash ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Local transaction — switch to <span className="text-[var(--accent-seal)]">Sepolia</span> and re-run for a live Etherscan link.
                  </p>
                ) : null}
              </div>

              {result.tokenized?.contractAddress || result.tokenized?.txHash ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {result.tokenized?.contractAddress && (
                    <StatPill label="Contract" mono accent="mono" value={<span className="block truncate">{result.tokenized.contractAddress}</span>} />
                  )}
                  {result.tokenized?.txHash && (
                    <StatPill label="Tx hash" mono accent="mono" value={<span className="block truncate">{result.tokenized.txHash}</span>} />
                  )}
                  {result.tokenized?.blockNumber && (
                    <StatPill label="Block" mono accent="brass" value={result.tokenized.blockNumber.toString()} />
                  )}
                  {result.tokenized?.gasUsed && (
                    <StatPill label="Gas Used" mono accent="brass" value={result.tokenized.gasUsed.toString()} />
                  )}
                  {result.tokenized?.payment != null && (
                    <StatPill label="P2P payment" mono accent="seal" value={result.tokenized.payment.toString()} />
                  )}
                </div>
              ) : (
                <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 px-3 py-2 text-[11px] text-[var(--text-muted)]">
                  No chain data yet — the tokenized run did not reach the chain.
                </p>
              )}
            </LedgerCard>
          </div>
        )}

        <footer className="mt-8 border-t border-[var(--border-subtle)] pt-6 text-center font-mono-data text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
          SolarTrade · P2P energy · Web2 ↔ Web3 function tokenization
        </footer>
      </div>
    </div>
  );
}
