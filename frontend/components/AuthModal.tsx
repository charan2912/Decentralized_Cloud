'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import WalletButton from '@/components/WalletButton';
import OAuthButtons from '@/components/OAuthButtons';
import { updateUserEmail } from '@/lib/api';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

export default function AuthModal({ open, onClose }: AuthModalProps) {
  const { user, login: authLogin, logout: authLogout } = useAuth();
  const router = useRouter();
  const [newEmail, setNewEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');

  if (!open) return null;

  const saveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setEmailBusy(true);
    setEmailMsg('');
    try {
      await updateUserEmail(newEmail.trim());
      setEmailMsg('✅ Email saved — you\'ll get CID notifications.');
      setNewEmail('');
      /* Refresh user so AuthProvider reflects the new email */
      authLogin(localStorage.getItem('auth_token') || '');
    } catch (err) {
      setEmailMsg('❌ ' + (err instanceof Error ? err.message : 'Failed to save'));
    }
    setEmailBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn" onClick={onClose}>
      <div className="relative w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">
              {user ? 'Account' : 'Sign in'}
            </h2>
            <button onClick={onClose} className="rounded-lg border border-zinc-800 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-500 hover:text-zinc-300">&times;</button>
          </div>

          {user ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4">
                {user.avatar && <img src={user.avatar} alt="" className="h-10 w-10 rounded-full" />}
                <div>
                  <p className="text-sm font-medium text-white">{user.name || user.email || 'User'}</p>
                  <p className="text-xs text-zinc-500">{user.email || `${user.walletAddress?.slice(0, 6)}…${user.walletAddress?.slice(-4)}`}</p>
                </div>
              </div>
              <div className="text-xs text-zinc-600 flex items-center gap-2">
                <span className="rounded-full border border-[--seal] bg-[--seal-soft] px-2 py-0.5 text-[--seal]">{user.authProvider}</span>
                <span>Signed in</span>
              </div>

              {/* Email prompt — wallet users need an email for CID notifications */}
              {!user.email && (
                <form onSubmit={saveEmail} className="rounded-xl border border-[--line] bg-[--amber-soft] p-3 space-y-2">
                  <p className="text-xs text-zinc-400">
                    Add your email to get <span className="text-[--amber]">CID notifications</span> when files are anchored.
                  </p>
                  <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="you@example.com" required
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-[--amber]" />
                  {emailMsg && <p className="text-xs text-zinc-400">{emailMsg}</p>}
                  <button type="submit" disabled={emailBusy || !newEmail.trim()}
                    className="w-full rounded-lg bg-gradient-to-r from-[--seal] to-[#d98a3c] px-3 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-40"
                  >{emailBusy ? 'Saving…' : 'Save email'}</button>
                </form>
              )}

              <button
                onClick={() => { authLogout(); onClose(); router.replace('/login'); }}
                className="w-full rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-2.5 text-sm font-medium text-red-400 transition-all hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 flex items-center justify-center gap-2"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                Sign out
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">Choose how to sign in:</p>
              <WalletButton onClose={onClose} />
              <div className="relative">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-zinc-800" /></div>
                <div className="relative flex justify-center text-xs"><span className="bg-zinc-900 px-2 text-zinc-600">or</span></div>
              </div>
              <OAuthButtons onClose={onClose} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
