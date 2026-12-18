'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AuthCallback() {
  const router = useRouter();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    if (token) {
      /* AuthProvider watches for this and saves it */
      router.push('/');
    } else {
      router.push('/?error=auth_failed');
    }
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#020617]">
      <div className="flex items-center gap-3 text-zinc-400">
        <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-zinc-600 border-t-cyan-400" />
        <span>Signing you in…</span>
      </div>
    </div>
  );
}
