"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import WalletButton from "@/components/WalletButton";
import OAuthButtons from "@/components/OAuthButtons";
import { VermilionSeal } from "@/components/ui/primitives";
import { motion } from "framer-motion";

export default function LoginPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    // Ensure dark theme is set
    document.documentElement.setAttribute('data-theme', 'dark');
  }, []);

  // Redirect to dashboard if already authenticated
  useEffect(() => {
    if (!loading && user) {
      router.replace("/");
    }
  }, [user, loading, router]);

  if (loading || user || !mounted) {
    return (
      <div className="min-h-screen bg-[var(--bg-base)] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-[var(--accent-seal)] border-t-transparent" />
          <p className="font-mono-data text-xs uppercase tracking-widest text-[var(--accent-seal)] animate-pulse">Initializing</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[var(--bg-base)] selection:bg-[var(--accent-seal)] selection:text-[var(--text-primary)]">
      
      {/* Left Pane - Branding & Philosophy */}
      <div className="relative w-full lg:w-[45%] xl:w-[50%] p-8 lg:p-16 xl:p-24 flex flex-col justify-between overflow-hidden border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        
        {/* Subtle Background Glow & Grid */}
        <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
          <div className="absolute -top-[20%] -left-[20%] w-[140%] h-[140%] bg-[radial-gradient(ellipse_at_center,_var(--seal-soft)_0%,_transparent_60%)] opacity-30 blur-[100px]" />
          <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'linear-gradient(var(--text-muted) 1px, transparent 1px), linear-gradient(90deg, var(--text-muted) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="relative z-10 flex items-center gap-4"
        >
          <VermilionSeal size={40} label="SYSTEM" />
          <div className="h-px w-8 bg-[var(--border-subtle)]" />
          <span className="font-mono-data text-[10px] uppercase tracking-[0.2em] text-[var(--accent-brass)]">
            Decentralized Architecture
          </span>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.2, ease: "easeOut" }}
          className="relative z-10 my-16 lg:my-0 max-w-lg"
        >
          <h1 className="text-4xl lg:text-5xl xl:text-6xl font-display font-medium text-[var(--text-primary)] leading-[1.1] tracking-tight mb-8">
            Anchor your digital assets with <span className="italic text-[var(--accent-brass)]">cryptographic certainty.</span>
          </h1>
          <p className="text-[var(--text-muted)] text-base lg:text-lg font-light leading-relaxed mb-8">
            The Certified Ledger provides unforgeable execution environments for your most critical workloads. Function tokenization mapped immutably on-chain.
          </p>
          
          <div className="flex flex-col gap-4">
            {[
              { label: "Encryption", value: "AES-256-GCM" },
              { label: "Storage", value: "IPFS / Pinata" },
              { label: "Network", value: "Ethereum Sepolia" },
            ].map((stat, i) => (
              <div key={i} className="flex items-center gap-4 border-b border-[var(--border-subtle)]/50 pb-4">
                <span className="w-24 text-[10px] font-mono-data uppercase tracking-widest text-[var(--text-muted)]">{stat.label}</span>
                <span className="text-sm font-mono-data text-[var(--text-primary)]">{stat.value}</span>
              </div>
            ))}
          </div>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 0.6 }}
          className="relative z-10 flex items-end justify-between font-mono-data text-[9px] uppercase tracking-[0.2em] text-[var(--text-muted)]"
        >
          <p>Version 2.0.4</p>
          <p>© 2026 THE CERTIFIED LEDGER</p>
        </motion.div>
      </div>

      {/* Right Pane - Authentication */}
      <div className="relative w-full lg:w-[55%] xl:w-[50%] flex items-center justify-center p-8 lg:p-16">
        
        {/* Abstract floating element to replace the 3D */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none flex items-center justify-center">
           <motion.div 
             initial={{ rotate: 0, opacity: 0 }}
             animate={{ rotate: 360, opacity: 0.02 }}
             transition={{ duration: 120, repeat: Infinity, ease: "linear" }}
             className="w-[800px] h-[800px] border border-[var(--text-primary)] rounded-full border-dashed"
           />
           <motion.div 
             initial={{ rotate: 360, opacity: 0 }}
             animate={{ rotate: 0, opacity: 0.03 }}
             transition={{ duration: 160, repeat: Infinity, ease: "linear" }}
             className="absolute w-[600px] h-[600px] border border-[var(--text-primary)] rounded-full"
           />
        </div>

        <motion.div 
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-20 w-full max-w-md bg-[var(--bg-surface)]/80 backdrop-blur-xl border border-[var(--border-subtle)] rounded-2xl p-8 lg:p-10 shadow-2xl shadow-black/50"
        >
          <div className="text-center mb-10">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mb-6 shadow-inner">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-seal)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
              </svg>
            </div>
            <h2 className="font-display text-2xl text-[var(--text-primary)] mb-2 tracking-tight">Authenticate</h2>
            <p className="font-mono-data text-xs uppercase tracking-widest text-[var(--text-muted)]">
              Secure your session
            </p>
          </div>

          <div className="space-y-6">
            <WalletButton />

            <div className="relative py-4">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[var(--border-subtle)]" />
              </div>
              <div className="relative flex justify-center text-[10px]">
                <span className="bg-[var(--bg-surface)] px-4 text-[var(--text-muted)] font-mono-data uppercase tracking-[0.2em] italic">or continue with</span>
              </div>
            </div>

            <OAuthButtons />
          </div>
        </motion.div>
      </div>

    </div>
  );
}
