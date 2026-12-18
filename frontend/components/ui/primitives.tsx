'use client';

import { ReactNode } from 'react';
import { BadgeCheck, Stamp, Check, Copy } from 'lucide-react';

/* ── LedgerCard: machined/engraved panel ── */
export function LedgerCard({ children, className = '', accent = '' }: { children: ReactNode; className?: string; accent?: 'seal' | 'brass' | 'mono' | '' }) {
  const border = accent === 'seal' ? 'border-[var(--accent-seal)]/50' : accent === 'brass' ? 'border-[var(--accent-brass)]/50' : accent === 'mono' ? 'border-[var(--accent-mono)]/50' : '';
  return <div className={`ledger-card p-5 ${border} ${className}`}>{children}</div>;
}

/* ── StatusBadge: anchored / queued / pending ── */
export function StatusBadge({ status, label }: { status: 'sealed' | 'queued' | 'pending' | 'muted'; label: string }) {
  const map = {
    sealed: { bg: 'var(--seal-soft)', fg: 'var(--accent-seal)', dot: 'var(--accent-seal)' },
    queued: { bg: 'var(--brass-soft)', fg: 'var(--accent-brass)', dot: 'var(--accent-brass)' },
    pending: { bg: 'var(--brass-soft)', fg: 'var(--accent-brass)', dot: 'var(--accent-brass)' },
    muted: { bg: 'var(--bg-surface)', fg: 'var(--text-muted)', dot: 'var(--text-muted)' },
  }[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono-data text-[10px] uppercase tracking-widest"
      style={{ background: map.bg, color: map.fg, borderColor: map.fg + '44' }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: map.dot, opacity: status === 'queued' ? 0.6 : 1 }} />
      {label}
    </span>
  );
}

/* ── MonoAddress: monospace data with one-click copy ── */
export function MonoAddress({ value, className = '' }: { value: string; className?: string }) {
  const copy = () => navigator.clipboard?.writeText(value).catch(() => {});
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono-data text-xs text-[var(--accent-mono)] ${className}`}>
      <span className="truncate max-w-[16rem]">{value}</span>
      <button onClick={copy} title="Copy" className="opacity-50 hover:opacity-100 transition-opacity"><Copy size={12} /></button>
    </span>
  );
}

/* ── VermilionSeal: the anchored/certified stamp ── */
export function VermilionSeal({ size = 40, label = 'ANCHORED' }: { size?: number; label?: string }) {
  return (
    <span className="relative inline-flex items-center justify-center" style={{ width: size, height: size }} title={`${label} · verified on-chain`}>
      <span className="absolute inset-0 rounded-full" style={{ border: `2px solid var(--accent-seal)`, boxShadow: `0 0 18px var(--seal-soft)` }} />
      <span className="absolute inset-[3px] rounded-full" style={{ border: '1px dashed var(--accent-seal)', opacity: 0.7 }} />
      <BadgeCheck size={size * 0.5} style={{ color: 'var(--accent-seal)' }} />
    </span>
  );
}

/* ── StatPill: small key-value metric ── */
export function StatPill({ label, value, mono = false, accent = '' }: { label: string; value: ReactNode; mono?: boolean; accent?: 'seal' | 'brass' | 'mono' | '' }) {
  const fg = accent === 'seal' ? 'var(--accent-seal)' : accent === 'brass' ? 'var(--accent-brass)' : accent === 'mono' ? 'var(--accent-mono)' : 'var(--text-primary)';
  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-3 py-2">
      <p className="font-mono-data text-[9px] uppercase tracking-[0.18em] text-[var(--text-muted)]">{label}</p>
      <p className={`mt-0.5 text-sm font-medium ${mono ? 'font-mono-data text-xs' : ''}`} style={{ color: fg }}>{value}</p>
    </div>
  );
}

/* ── LedgerRow: a labeled registry row ── */
export function LedgerRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 px-3 py-2 text-sm">
      <span className="font-mono-data text-[11px] uppercase tracking-widest text-[var(--text-muted)]">{label}</span>
      <span className="text-[var(--text-primary)]">{children}</span>
    </div>
  );
}

export { Check };
