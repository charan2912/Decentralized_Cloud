'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Box, Zap, Sun, Moon, Network, Server, User as UserIcon, LogOut } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/components/AuthProvider';

export default function AppHeader() {
  const pathname = usePathname();
  const { theme, toggle } = useTheme();
  const { user, logout } = useAuth();
  const router = useRouter();

  const tabs = [
    { href: '/', label: 'Data Tokenization', icon: Box },
    { href: '/function-tokenization', label: 'Function Tokenization', icon: Zap },
  ];

  const identity = user?.walletAddress
    ? `${user.walletAddress.slice(0, 6)}…${user.walletAddress.slice(-4)}`
    : user?.email || '—';

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-base)]/85 backdrop-blur-xl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex h-14 items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--accent-brass)]/50 bg-[var(--brass-soft)]">
              <Zap size={15} className="text-[var(--accent-brass)]" />
            </span>
            <span className="font-display hidden text-sm font-semibold tracking-tight text-[var(--text-primary)] sm:block">
              Decentralized Cloud
            </span>
          </div>

          {/* App switcher */}
          <nav className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            {tabs.map(t => {
              const active = pathname === t.href;
              const Icon = t.icon;
              return (
                <Link key={t.href} href={t.href}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active ? 'bg-[var(--bg-elevated)] text-[var(--accent-seal)] shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}>
                  <Icon size={13} />
                  <span className="hidden md:inline">{t.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right cluster */}
          <div className="flex items-center gap-2">
            {/* Network / RPC status */}
            <div className="hidden items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 lg:flex">
              <Network size={12} className="text-[var(--accent-mono)]" />
              <span className="font-mono-data text-[10px] uppercase tracking-widest text-[var(--text-muted)]">Sepolia · 11155111</span>
              <span className="h-3 w-px bg-[var(--border-subtle)]" />
              <span className="flex items-center gap-1 font-mono-data text-[10px] text-[var(--accent-mono)]">
                <Server size={11} /> <span className="pulse-dot">●</span> Redis
              </span>
            </div>

            {/* Theme toggle */}
            <button onClick={toggle} title="Toggle theme"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--accent-brass)] transition-colors">
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            {/* Identity */}
            {user ? (
              <div className="flex items-center gap-2">
                <button onClick={() => router.push('/')}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  {user.avatar ? (
                    <img src={user.avatar} alt="" className="h-5 w-5 rounded-full" />
                  ) : (
                    <UserIcon size={13} className="text-[var(--text-muted)]" />
                  )}
                  <span className="font-mono-data text-[11px] text-[var(--text-primary)]">{identity}</span>
                </button>
                <button onClick={() => { logout(); router.replace('/login'); }} title="Sign out"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent-seal)]/30 bg-[var(--seal-soft)] text-[var(--accent-seal)] hover:bg-[var(--accent-seal)] hover:text-white transition-colors">
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <Link href="/login" className="rounded-lg border border-[var(--accent-seal)]/40 bg-[var(--seal-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-seal)] hover:bg-[var(--accent-seal)] hover:text-white transition-colors">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
