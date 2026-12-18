"use client";

import { ChangeEvent, DragEvent, FormEvent, useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { UploadCloud, Anchor, Lock, Database, FileText, Mail } from "lucide-react";
import { api, getApiUrl, getAuthToken, parseJson, fetchMyFiles } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import AuthModal from "@/components/AuthModal";
import { LedgerCard, StatusBadge, MonoAddress, VermilionSeal, StatPill, LedgerRow } from "@/components/ui/primitives";

const API = getApiUrl();

/* ── Crypto helpers ── */
async function encryptBuffer(buf: ArrayBuffer, pw: string) {
  if (!pw.trim()) return buf;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  const aes = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, key, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, buf);
  return new Uint8Array([...salt, ...iv, ...new Uint8Array(ct)]).buffer;
}
async function decryptBuffer(buf: ArrayBuffer, pw: string) {
  if (!pw.trim()) return buf;
  const b = new Uint8Array(buf);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  const aes = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b.slice(0, 16), iterations: 250000, hash: "SHA-256" }, key, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(16, 28) }, aes, b.slice(28));
}

function stageIdx(s: string) {
  if (s === "Completed") return 4;
  if (s === "Queued" || s === "Queued in fallback mode") return 2;
  if (s === "Submitting..." || s === "Uploading...") return 1;
  return 0;
}
function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

const PIPELINE = [
  { n: '01', label: 'Ingestion', icon: UploadCloud },
  { n: '02', label: 'AES-256', icon: Lock },
  { n: '03', label: 'IPFS Pin', icon: Database },
  { n: '04', label: 'Sepolia Anchor', icon: Anchor },
];

export default function Home() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [cid, setCid] = useState("");
  const [status, setStatus] = useState("Idle");
  const [jobId, setJobId] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [gasUsed, setGasUsed] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [contractAddr, setContractAddr] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [retrieve, setRetrieve] = useState("");
  const [retrieveMsg, setRetrieveMsg] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [retrieving, setRetrieving] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [myFiles, setMyFiles] = useState<any[]>([]);
  const [showMyFiles, setShowMyFiles] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (user) { fetchMyFiles().then(setMyFiles).catch(() => {}); } else { setMyFiles([]); setShowMyFiles(false); }
  }, [user]);

  useEffect(() => {
    if (!jobId) return;
    const id = setInterval(async () => {
      try {
        const r = await fetch(`${API}/jobs/${jobId}`);
        const p = await parseJson(r);
        if (r.ok && p) {
          setStatus(p.state === "completed" ? "Completed" : p.state === "failed" ? "Failed" : p.state);
          if (p.data?.txHash) setTxHash(p.data.txHash);
          if (p.data?.gasUsed) setGasUsed(p.data.gasUsed);
          if (p.data?.contractAddress) setContractAddr(p.data.contractAddress);
          if (p.data?.error) setLog(prev => [`❌ ${p.data.error}`, ...prev]);
        }
      } catch {}
    }, 1000);
    return () => clearInterval(id);
  }, [jobId, API]);

  const doUpload = useCallback(async (file: File) => {
    setUploading(true); setUploadMsg("Ingesting… encrypting client-side (AES-256-GCM)…");
    try {
      const encrypted = await encryptBuffer(await file.arrayBuffer(), pw);
      const fd = new FormData();
      fd.append("file", new Blob([encrypted], { type: file.type }), file.name);
      const token = getAuthToken();
      const r = await fetch(`${API}/upload-file`, { method: "POST", body: fd, headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const p = await parseJson(r);
      if (r.ok && p.cid) {
        setCid(p.cid); setFileName(file.name);
        setUploadMsg(`✅ Pinned to IPFS — ${p.cid.slice(0, 20)}…`);
        setLog(prev => [`📤 ${file.name} pinned → ${p.cid.slice(0, 20)}…`, ...prev]);
      } else throw new Error(p?.error || "Upload failed");
    } catch (e: any) { setUploadMsg(`❌ ${e.message}`); setLog(prev => [`❌ ${e.message}`, ...prev]); }
    finally { setUploading(false); }
  }, [pw]);

  const onFilePick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) doUpload(f); };
  const onDrop = (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) doUpload(f); };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!cid.trim()) return;
    setStatus("Submitting..."); setTxHash(null);
    try {
      const r = await api("/submit-job", { method: "POST", body: JSON.stringify({ jobData: { cid } }) });
      const p = await parseJson(r);
      if (r.ok && p?.jobId) { setJobId(p.jobId); setStatus("Queued"); setLog(prev => [`📋 Job ${p.jobId} queued for Sepolia anchoring`, ...prev]); }
      else throw new Error(p?.error || "Submit failed");
    } catch (err: any) { setStatus("Failed"); setLog(prev => [`❌ ${err.message}`, ...prev]); }
  };

  const onRetrieve = async () => {
    if (!retrieve.trim()) { setRetrieveMsg("Enter a CID"); return; }
    setRetrieving(true); setRetrieveMsg("Retrieving from IPFS…");
    try {
      const token = getAuthToken();
      const r = await fetch(`${API}/files/${encodeURIComponent(retrieve)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!r.ok) throw new Error("Not found");
      const blob = await r.blob();
      const dec = await decryptBuffer(await blob.arrayBuffer(), pw);
      const url = URL.createObjectURL(new Blob([dec], { type: blob.type }));
      const a = document.createElement("a"); a.href = url; a.download = retrieve; a.click();
      a.remove(); URL.revokeObjectURL(url);
      setRetrieveMsg("✅ Downloaded");
    } catch { setRetrieveMsg("No file found"); }
    finally { setRetrieving(false); }
  };

  const sidx = stageIdx(status);

  if (loading) {
    return (
      <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center bg-[var(--bg-base)]">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-brass)]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-base)]">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Hero — ledger block bar */}
        <div className="animate-fadeIn mb-6">
          <LedgerCard>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="font-mono-data text-[10px] uppercase tracking-[0.3em] text-[var(--text-muted)]">Data Tokenization Studio</p>
                <h1 className="font-display mt-1 text-xl font-medium text-[var(--text-primary)]">IPFS → Sepolia anchoring pipeline</h1>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={status === "Completed" ? "sealed" : status === "Queued" ? "queued" : status === "Failed" ? "muted" : "pending"} label={status === "Completed" ? "Anchored" : status === "Queued" ? "Queued" : status === "Failed" ? "Failed" : "Ready"} />
              </div>
            </div>
            {/* 4-stage ledger bar */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PIPELINE.map((s, i) => {
                const active = i < sidx;
                const current = i === sidx - 1 && status !== "Completed" && status !== "Idle";
                const Icon = s.icon;
                return (
                  <div key={s.n} className={`ledger-block flex items-center gap-2.5 p-3 ${active ? 'sealed' : current ? 'pending' : ''}`}>
                    <span className="font-mono-data text-[10px] text-[var(--text-muted)]">{s.n}</span>
                    <Icon size={15} className={active ? 'text-[var(--accent-seal)]' : current ? 'text-[var(--accent-brass)]' : 'text-[var(--text-muted)]'} />
                    <span className="font-display text-[13px] font-medium text-[var(--text-primary)]">{s.label}</span>
                    {active && <span className="ml-auto text-[var(--accent-seal)]">✓</span>}
                    {current && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent-brass)] pulse-dot" />}
                  </div>
                );
              })}
            </div>
          </LedgerCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          {/* LEFT — ingestion */}
          <div className="animate-slideUp space-y-6">
            <LedgerCard>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-medium uppercase tracking-widest text-[var(--amber, var(--accent-brass))]">Ingestion</h2>
                <span className="font-mono-data text-[10px] text-[var(--text-muted)]">{fileName ?? 'no file'}</span>
              </div>

              {/* Drop zone — engraved metal plate */}
              <div
                onDrop={onDrop}
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onClick={() => fileRef.current?.click()}
                className={`mb-4 cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition-all ${
                  dragging ? 'border-[var(--accent-brass)] bg-[var(--brass-soft)] scale-[1.01]' : 'border-[var(--border-subtle)] hover:border-[var(--accent-brass)]/60'
                }`}
                style={{ backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 8px, var(--border-subtle) 8px, var(--border-subtle) 9px)', opacity: 1 }}
              >
                <input ref={fileRef} type="file" onChange={onFilePick} className="hidden" />
                <UploadCloud size={28} className="mx-auto mb-2 text-[var(--accent-brass)]" />
                <p className="text-sm font-medium text-[var(--text-primary)]">{dragging ? 'Drop it!' : 'Drop a file to certify'}</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">Client-side AES-256-GCM + PBKDF2 (250k) before it leaves the browser</p>
              </div>

              {/* Passphrase */}
              <div className="mb-3">
                <label className="font-mono-data mb-1 block text-[10px] uppercase tracking-widest text-[var(--text-muted)]">PBKDF2 passphrase (optional)</label>
                <input value={pw} onChange={e => setPw(e.target.value)} placeholder="Encryption key"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[var(--accent-brass)]" />
              </div>

              {uploadMsg && <p className={`mb-3 text-xs ${uploading ? 'text-[var(--accent-brass)]' : 'text-[var(--text-muted)]'}`}>{uploadMsg}</p>}

              {/* Submit */}
              <form onSubmit={onSubmit} className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <label className="font-mono-data mb-1 block text-[10px] uppercase tracking-widest text-[var(--text-muted)]">IPFS CID</label>
                    <input value={cid} onChange={e => setCid(e.target.value)} placeholder="Qm…"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono-data text-xs text-[var(--accent-mono)] placeholder-[var(--text-muted)] outline-none focus:border-[var(--accent-mono)]" />
                  </div>
                  <button type="submit" disabled={uploading || !cid.trim()}
                    className="mt-5 cursor-pointer rounded-lg bg-gradient-to-r from-[var(--accent-seal)] to-[#d98a3c] px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100">
                    {uploading ? 'Ingesting…' : 'Anchor on-chain'}
                  </button>
                </div>
              </form>
            </LedgerCard>

            {/* Certified files registry */}
            <LedgerCard>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-medium uppercase tracking-widest text-[var(--accent-mono)]">Certified Files Registry</h2>
                <button onClick={() => setShowMyFiles(!showMyFiles)} className="font-mono-data text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                  {showMyFiles ? 'hide' : `show (${myFiles.length})`}
                </button>
              </div>
              {myFiles.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">No certified files yet. Upload and anchor a file to begin.</p>
              ) : showMyFiles ? (
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {myFiles.map(f => (
                    <div key={f.id} className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 px-3 py-2">
                      <FileText size={14} className="shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-[var(--text-primary)]">{f.file_name || 'untitled'}</p>
                        <MonoAddress value={f.cid} />
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono-data text-[10px] text-[var(--text-muted)]">{formatSize(f.file_size || 0)}</p>
                        {f.tx_hash ? (
                          <a href={`https://sepolia.etherscan.io/tx/${f.tx_hash}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-end gap-1 text-[10px] text-[var(--accent-seal)] hover:underline cursor-pointer">
                            <VermilionSeal size={14} /> verify ↗
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">{myFiles.length} certified file(s) on record.</p>
              )}
            </LedgerCard>
          </div>

          {/* RIGHT — queue monitor, metrics, retrieve */}
          <div className="animate-slideUp space-y-6" style={{ animationDelay: '0.1s' }}>
            <LedgerCard>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-medium uppercase tracking-widest text-[var(--accent-brass)]">Orchestration</h2>
                <span className="flex items-center gap-1.5 rounded-full border border-[var(--accent-mono)]/40 bg-[var(--mono-soft)] px-2 py-0.5 font-mono-data text-[9px] uppercase tracking-widest text-[var(--accent-mono)]">
                  Bull · Redis <span className="pulse-dot">●</span>
                </span>
              </div>
              <div className="space-y-2">
                {jobId ? <LedgerRow label="Queue job">{jobId}</LedgerRow> : null}
                <LedgerRow label="Web2 response">instant (fire-and-forget)</LedgerRow>
                {txHash ? (
                  <LedgerRow label="Web3 finality">
                    <div className="flex items-center gap-3">
                      <MonoAddress value={txHash} />
                      <a href={`https://sepolia.etherscan.io/tx/${txHash}`} target="_blank" rel="noopener noreferrer" className="text-[10px] uppercase font-semibold tracking-wider text-[var(--accent-seal)] hover:underline">
                        Verify ↗
                      </a>
                    </div>
                  </LedgerRow>
                ) : (
                  <LedgerRow label="Web3 finality">
                    <span className="text-[var(--text-muted)]">waitForTransactionReceipt…</span>
                  </LedgerRow>
                )}
                {gasUsed ? <LedgerRow label="Gas Used">{gasUsed}</LedgerRow> : null}
                {contractAddr ? (
                  <LedgerRow label="Contract">
                    <div className="flex items-center gap-3">
                      <MonoAddress value={contractAddr} />
                      <a href={`https://sepolia.etherscan.io/address/${contractAddr}`} target="_blank" rel="noopener noreferrer" className="text-[10px] uppercase font-semibold tracking-wider text-[var(--accent-brass)] hover:underline">
                        View ↗
                      </a>
                    </div>
                  </LedgerRow>
                ) : null}
              </div>
            </LedgerCard>

            <div className="grid grid-cols-2 gap-3">
              <StatPill label="Queue" value={jobId ? '1' : '0'} />
              <StatPill label="Anchored" value={txHash ? '1' : '0'} mono accent="seal" />
              <StatPill label="Job ID" value={jobId ?? '—'} mono />
              <StatPill label="File" value={fileName ?? '—'} />
            </div>

            <LedgerCard>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-medium uppercase tracking-widest text-[var(--accent-mono)]">Retrieve by CID</h2>
                <Mail size={14} className="text-[var(--text-muted)]" />
              </div>
              <div className="space-y-2">
                <input value={retrieve} onChange={e => setRetrieve(e.target.value)} placeholder="Paste a CID"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono-data text-xs text-[var(--accent-mono)] placeholder-[var(--text-muted)] outline-none focus:border-[var(--accent-mono)]" />
                <input value={pw} onChange={e => setPw(e.target.value)} placeholder="Decryption key (optional)"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[var(--accent-brass)]" />
                <button onClick={onRetrieve} disabled={retrieving}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent-mono)] transition-colors">
                  {retrieving ? '⏳' : 'Retrieve'}
                </button>
                {retrieveMsg && <p className="text-xs text-[var(--text-muted)]">{retrieveMsg}</p>}
              </div>
            </LedgerCard>
          </div>
        </div>

        {/* Footer */}
        <footer className="mt-8 border-t border-[var(--border-subtle)] pt-6 text-center font-mono-data text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
          AES-256-GCM · IPFS/Pinata · Sepolia · Bull/Redis
        </footer>
      </div>

      <AuthModal open={showAuth} onClose={() => setShowAuth(false)} />
    </div>
  );
}
