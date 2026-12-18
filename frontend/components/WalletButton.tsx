'use client';

import { useState } from 'react';
import { SiweMessage } from 'siwe';
import { createWalletClient, custom, getAddress } from 'viem';

import { api, parseJson, setAuthToken, updateUserEmail } from '@/lib/api';
import { useAuth } from './AuthProvider';

interface WalletButtonProps {
  onClose?: () => void;
}

export default function WalletButton({ onClose }: WalletButtonProps) {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  /* Email step — shown when a wallet has no email on file */
  const [showEmail, setShowEmail] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [pendingToken, setPendingToken] = useState('');

  const connect = async () => {
    const eth = typeof window !== 'undefined' ? (window as any).ethereum : undefined;
    if (!eth) {
      setError('Install MetaMask or another EVM wallet to continue.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      /* 1. Connect wallet — triggers MetaMask permission prompt */
      const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
      if (!accounts[0]) throw new Error('No account found in wallet');
      /* EIP-55 checksum the address — SIWE validation requires it */
      const address = getAddress(accounts[0] as `0x${string}`);

      /* 2. Current chain */
      const chainIdHex: string = await eth.request({ method: 'eth_chainId' });
      const chainId = parseInt(chainIdHex, 16);

      /* 3. Fetch one-time nonce from backend */
      const nonceRes = await api('/auth/nonce');
      const nonceData = await parseJson(nonceRes);
      if (!nonceRes.ok || !nonceData?.nonce) {
        throw new Error(nonceData?.error || `Could not reach backend (${nonceRes.status})`);
      }

      /* 4. Build EIP-4361 SIWE message */
      const siweMessage = new SiweMessage({
        domain: window.location.host,
        address,
        statement: 'Sign in to Decentralized Cloud',
        uri: window.location.origin,
        version: '1',
        chainId,
        nonce: nonceData.nonce,
      });
      const prepared = siweMessage.prepareMessage();

      /* 5. Sign with viem — handles the EIP-191 prefix correctly */
      const walletClient = createWalletClient({ transport: custom(eth) });
      const signature = await walletClient.signMessage({ account: address as `0x${string}`, message: prepared });

      /* 6. Verify on backend, get JWT */
      const verifyRes = await api('/auth/siwe/verify', {
        method: 'POST',
        body: JSON.stringify({ message: prepared, signature }),
      });
      const verifyData = await parseJson(verifyRes);

      if (verifyRes.ok && verifyData?.token) {
        if (verifyData.user?.email) {
          /* Has email — complete login */
          setAuthToken(verifyData.token);
          login(verifyData.token);
          onClose?.();
        } else {
          /* No email — collect it so CID notifications can be sent */
          setPendingToken(verifyData.token);
          setShowEmail(true);
        }
      } else {
        throw new Error(verifyData?.error || 'Signature verification failed on server');
      }
    } catch (e: any) {
      console.error('[WalletButton] SIWE error:', e);
      if (e?.code === 4001) {
        setError('Signing was cancelled in MetaMask. Try again.');
      } else {
        const detail =
          e?.message ||
          e?.shortMessage ||
          e?.details ||
          e?.reason ||
          e?.cause?.message ||
          e?.data?.message ||
          (e && typeof e === 'object' ? JSON.stringify(e).slice(0, 200) : '') ||
          'Connection failed. Check that the backend is running.';
        setError(detail);
      }
    }
    setBusy(false);
  };

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setSavingEmail(true);
    setError('');
    try {
      /* Set the token first so updateUserEmail can authenticate */
      setAuthToken(pendingToken);
      await updateUserEmail(emailInput.trim());
      login(pendingToken);
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save email');
    }
    setSavingEmail(false);
  };

  if (showEmail) {
    return (
      <form onSubmit={submitEmail} className="space-y-3">
        <div className="rounded-xl border border-[var(--accent-brass)]/40 bg-[var(--brass-soft)] p-4">
          <p className="text-xs leading-relaxed text-[var(--text-muted)] mb-3">
            Your wallet doesn't include an email. Add one to receive <span className="font-medium text-[var(--accent-brass)]">CID notifications</span> when files are anchored on-chain.
          </p>
          <input
            type="email"
            value={emailInput}
            onChange={e => setEmailInput(e.target.value)}
            placeholder="you@example.com"
            required
            autoFocus
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition-all focus:border-[var(--accent-brass)] focus:ring-2 focus:ring-[var(--brass-soft)]"
          />
          {error && (
            <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={savingEmail || !emailInput.trim()}
            className="mt-3 w-full rounded-xl bg-gradient-to-r from-[var(--accent-seal)] to-[var(--accent-brass)] px-4 py-2.5 text-sm font-semibold text-[var(--bg-base)] shadow-[0_4px_12px_var(--seal-soft)] transition-all hover:shadow-[0_6px_16px_var(--seal-soft)] hover:brightness-105 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
          >
            {savingEmail ? 'Saving…' : 'Save email & continue'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-2">
      <button
        onClick={connect}
        disabled={busy}
        className="group relative w-full overflow-hidden rounded-xl border-2 border-[var(--accent-seal)] bg-gradient-to-br from-[var(--accent-seal)] to-[var(--accent-brass)] px-5 py-3.5 text-sm font-semibold text-[var(--bg-base)] shadow-[0_8px_24px_var(--seal-soft)] transition-all hover:shadow-[0_12px_32px_var(--seal-soft)] hover:brightness-105 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 flex items-center justify-center gap-3"
      >
        {busy ? (
          <>
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--bg-base)]/30 border-t-[var(--bg-base)]" />
            <span>Connecting wallet…</span>
          </>
        ) : (
          <>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <path d="M12 6v6l4 2"/>
            </svg>
            Sign in with Ethereum
          </>
        )}
      </button>
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          {error}
        </div>
      )}
    </div>
  );
}
