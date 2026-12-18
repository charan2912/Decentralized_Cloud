const express = require('express');
const Queue = require('bull');
const multer = require('multer');
const { loadEnvFile } = require('./envLoader');
const { uploadToIpfs, retrieveFromIpfs } = require('./ipfsService');
const { createContractClient, submitCidBatchToContract } = require('./contractClient');
const { formatEther } = require('viem');
const { registerRoutes, optionalAuth, requireAuth } = require('./auth');
const db = require('./db');
const emailService = require('./emailService');
const { v4: uuidv4 } = require('uuid');
const { createTelemetry } = require('./telemetry');
const { expSleepMs, createStageGates, createBatchPoster, StageDownError } = require('./lib/bench');
const { createRegimeAGate } = require('./lib/regimeGate');
const { runMonolithic, runTokenized, conceptDemo } = require('./energyApp');

loadEnvFile();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

/* ── Benchmark config (CTMC validation) ── */
const BENCH_MODE = process.env.BENCH_MODE || 'live'; // live | calibrated | baseline
const BENCH_REGIME = (process.env.BENCH_REGIME || 'B').toUpperCase() === 'A' ? 'A' : 'B';
const defaultN = BENCH_MODE === 'calibrated' ? '5' : '1';
const BENCH_N = parseInt(process.env.BENCH_N || defaultN, 10);   // block capacity
const BENCH_Q = parseFloat(process.env.BENCH_Q || '10');         // exec rate (calibrated)
const BENCH_QPRIME = parseFloat(process.env.BENCH_QPRIME || '100'); // tokenization rate (calibrated)
const BENCH_MU = parseFloat(process.env.BENCH_MU || '0.08');     // posting rate (calibrated)
const gates = createStageGates();
const regimeGate = createRegimeAGate({ regime: BENCH_REGIME, windowMs: 100 });
const tel = createTelemetry({
  file: process.env.TELEMETRY_FILE || 'data/telemetry.ndjson',
  expId: process.env.EXP_ID || `exp-${Date.now()}`,
  params: { mode: BENCH_MODE, N: BENCH_N, q: BENCH_Q, qp: BENCH_QPRIME, mu: BENCH_MU },
  seed: parseInt(process.env.BENCH_SEED || '1', 10),
});
console.log(`[bench] mode=${BENCH_MODE} N=${BENCH_N} q=${BENCH_Q} q′=${BENCH_QPRIME} μ=${BENCH_MU} telemetry=${process.env.TELEMETRY_FILE || 'data/telemetry.ndjson'}`);

const app = express();
app.use(express.json());

/* ── CORS ── */
app.use((req, res, next) => {
  const origin = req.headers.origin || '*';
  res.header('Access-Control-Allow-Origin', origin);
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.header('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

/* ── Queue (optional — fallback to inline if Redis unavailable) ── */
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
let jobQueue;
let queueMode = 'redis';

/* In-memory job store — always available for frontend polling */
const jobs = new Map();

async function createQueue() {
  try {
    jobQueue = new Queue('job-queue', redisUrl);
    await jobQueue.isReady();
    queueMode = 'redis';
    console.log('Queue connected to Redis');
  } catch (error) {
    console.warn('Redis unavailable, falling back to inline processing.', error.message);
    queueMode = 'memory';
  }
}

createQueue();

/* ── Auth routes ── */
registerRoutes(app);

/* ── Process CID: tokenize into a block, then post on-chain ── */
const contractClientPromise = (async () => {
  try { return await createContractClient(); }
  catch (e) { console.warn('Contract client unavailable:', e.message); return null; }
})();

/* The on-chain (or simulated) block post. */
async function submitBatch(cids) {
  if (BENCH_MODE === 'baseline') {
    await expSleepMs(1); // nominal
    return { txHash: `baseline-${cids.length}` };
  }
  if (BENCH_MODE === 'calibrated') {
    await expSleepMs(BENCH_MU); // posting service time at rate μ
    return { txHash: `sim-${Date.now()}` };
  }
  const client = await contractClientPromise;
  if (!client) throw new Error('No contract client (live mode)');
  const result = await submitCidBatchToContract(client, cids);
  const costEth = formatEther(result.receipt.gasUsed * result.receipt.effectiveGasPrice);
  return { txHash: result.hash, gasUsed: costEth + ' SepoliaETH' };
}

const batchPoster = createBatchPoster({ N: BENCH_N, submitBatch, tel, gates });

/* Map CID → arrival tx id so W (arrival→post) can be tracked across stages. */
const txByCid = new Map();

/* Serialize processCid so the batch fills deterministically (single tokenizer). */
let cidChain = Promise.resolve();
const deferredCids = [];
async function processCid(cid, userId, jobId = null) {
  const run = async () => {
    if (jobId) jobs.set(jobId, { state: 'processing', cid });
    try {
      /* Tokenization service (q′): gate + optional exponential delay */
      await gates.withGate('token', () => expSleepMs(BENCH_QPRIME));
      const tx = txByCid.get(cid) || cid;
      
      await batchPoster.add(cid, tx, async (txHash, gasUsed) => {
        regimeGate.recordOutcome(true);
        if (jobId) jobs.set(jobId, { state: 'completed', cid, txHash, gasUsed, contractAddress: (await contractClientPromise)?.contractAddress });

        /* Update the newest file record for the posted CIDs (best-effort) */
        const fileRecord = db.getFileByCid(cid);
        if (fileRecord) {
          db.updateFile(fileRecord.id, { tx_hash: txHash, contract_address: (await contractClientPromise)?.contractAddress || null });
          const user = db.getUserById(fileRecord.user_id);
          if (user?.email) {
            const updated = db.getFileByCid(cid);
            emailService.sendCidEmail(updated).catch(() => {});
          }
        }
      });
      
      return { ok: true, batched: true };
    } catch (error) {
      regimeGate.recordOutcome(false);
      if (error instanceof StageDownError) {
        console.warn(`processCid: ${error.message} - tx ${cid} waits for repair`);
        if (jobId) jobs.set(jobId, { state: 'processing', cid });
        deferredCids.push({cid, userId, jobId, failedStage: error.stage});
        return { ok: true, deferred: true };
      }
      console.error(`processCid failed for ${cid}:`, error.message);
      if (jobId) jobs.set(jobId, { state: 'failed', cid, error: error.message });
      throw error;
    }
  };
  /* Queue so adds are serialized */
  const result = cidChain.then(run);
  cidChain = result.catch(() => {});
  return result;
}

/* ── Health ── */
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', queue: 'job-queue', redis: redisUrl, mode: queueMode });
});

/* ── Failure injection (Markov-modulated stage availability) ── */
app.post('/admin/fail/:stage', requireAuth, (req, res) => {
  const stage = req.params.stage;
  try {
    gates.set(stage, false);
    tel.emit('fail_start', { stage });
    res.json({ ok: true, stage, up: false });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/admin/heal/:stage', requireAuth, (req, res) => {
  const stage = req.params.stage;
  try {
    gates.set(stage, true);
    tel.emit('fail_end', { stage });
    res.json({ ok: true, stage, up: true });
    if (stage === 'post') {
      batchPoster.retryDeferred().catch(()=>{});
    }
    const toProcess = [...deferredCids];
    deferredCids.length = 0;
    for (const item of toProcess) {
        processCid(item.cid, item.userId, item.jobId).catch(()=>{});
    }
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.get('/admin/stages', requireAuth, (_req, res) => res.json(gates.state()));

app.get('/admin/regime', requireAuth, (_req, res) => {
  res.json({ regime: regimeGate.regime, phi: regimeGate.estimatePhi(), N: BENCH_N });
});
app.post('/admin/regime', requireAuth, (req, res) => {
  const { phi } = req.body || {};
  regimeGate.setPhiOverride(phi === undefined ? null : phi);
  res.json({ ok: true, regime: regimeGate.regime, phi: regimeGate.estimatePhi() });
});

/* ── Experiment boundaries (telemetry window) ── */
app.post('/bench/start', requireAuth, (_req, res) => {
  tel.emit('exp_start', {
    params: { mode: BENCH_MODE, N: BENCH_N, q: BENCH_Q, qp: BENCH_QPRIME, mu: BENCH_MU },
    seed: parseInt(process.env.BENCH_SEED || '1', 10),
  });
  res.json({ ok: true, started: true });
});

app.post('/bench/end', requireAuth, (_req, res) => {
  tel.emit('exp_end', { note: 'clean' });
  tel.flush();
  res.json({ ok: true, ended: true });
});

/* ── Function Tokenization demo (ABC*DE) ── */
function jsonSafe(v) {
  if (typeof v === 'bigint') return v.toString();
  if (Array.isArray(v)) return v.map(jsonSafe);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = jsonSafe(v[k]); return o; }
  return v;
}

app.post('/api/function-tokenization/demo', requireAuth, async (req, res) => {
  const network = req.body?.network === 'sepolia' ? 'sepolia' : 'local';
  const userParams = req.body?.params || {};
  try {
    const monolithic = runMonolithic(userParams);
    const concept = conceptDemo();
    let tokenized;
    try {
      tokenized = await runTokenized({ network: network === 'sepolia' ? 'sepolia' : 'local', rpcUrl: network === 'sepolia' ? undefined : 'http://127.0.0.1:8545', params: userParams });
    } catch (chainErr) {
      tokenized = {
        chainError: chainErr.shortMessage || chainErr.message,
        web2x: null, web3x: null, txHash: null, contractAddress: null, etherscanUrl: null,
        trace: [['C* · (chain unreachable — for local, start `npx hardhat node`; for Sepolia, select the network) ', '—']],
      };
    }
    res.json({ ok: true, network, concept: jsonSafe(concept), monolithic: jsonSafe(monolithic), tokenized: jsonSafe(tokenized) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/* ── Upload file (arrival + execution stage) ── */
app.post('/upload-file', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file is required' });

    const tx = `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    tel.emit('arrival', { tx });

    /* Execution stage (q): real Pinata pin, or calibrated exponential delay */
    tel.emit('exec_start', { tx });
    let storageResult;
    try {
      storageResult = await gates.withGate('exec', () => BENCH_MODE === 'calibrated'
        ? (async () => { await expSleepMs(BENCH_Q); return { cid: `Qm${Math.random().toString(16).slice(2, 44)}`, provider: 'sim', gatewayUrl: '' }; })()
        : uploadToIpfs(req.file.buffer, req.file.originalname, req.file.mimetype));
    } catch (e) {
      tel.emit('exec_fail', { tx, error: e.message });
      throw e;
    }
    tel.emit('exec_end', { tx, cid: storageResult.cid });
    txByCid.set(storageResult.cid, tx);

    const fileRecord = db.createFile({
      id: uuidv4(),
      userId: req.user?.id || null,
      cid: storageResult.cid,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
      encrypted: true,
    });

    res.status(201).json({
      ok: true,
      cid: storageResult.cid,
      provider: storageResult.provider,
      gatewayUrl: storageResult.gatewayUrl,
      fileName: req.file.originalname,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* ── Submit job — always returns immediately, processes in background ── */
app.post('/submit-job', requireAuth, async (req, res) => {
  const { jobData } = req.body;
  if (!jobData) return res.status(400).json({ error: 'jobData is required' });

  const cid = jobData.cid;
  
  const fileRecord = db.getFileByCid(cid);
  if (!fileRecord || fileRecord.user_id !== req.user.id) {
    return res.status(403).json({ error: 'CID not found or not owned by user' });
  }

  const gateDecision = regimeGate.shouldAdmit();
  if (!gateDecision.admitted) {
    tel.emit('admission_drop', { cid, phi: gateDecision.phi, regime: gateDecision.regime });
    return res.status(429).json({ error: 'Regime A backpressure shedding', phi: gateDecision.phi });
  }

  const jobId = `job-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;

  /* Track job in memory so the frontend can poll it */
  jobs.set(jobId, { state: 'processing', cid });

  /* Return immediately — don't wait for the Sepolia transaction */
  res.status(201).json({ ok: true, jobId, mode: queueMode, state: 'processing' });

  /* Submit exactly once, inline. The separate worker/queue is redundant
     and causes duplicate transactions ("already known") when both run. */
  processCid(cid, req.user.id, jobId).catch(() => {});
});

/* ── Download file by CID ── */
app.get('/files/:cid', requireAuth, async (req, res) => {
  try {
    const fileRecord = db.getFileByCid(req.params.cid);
    if (!fileRecord || fileRecord.user_id !== req.user.id) return res.status(403).json({ error: 'file not found or access denied' });

    const metadata = {
      cid: fileRecord.cid, fileName: fileRecord.file_name, mimeType: fileRecord.mime_type,
      gatewayUrl: `${process.env.PINATA_GATEWAY_URL || 'https://gateway.pinata.cloud/ipfs'}/${fileRecord.cid}`,
    };
    const result = await retrieveFromIpfs(metadata);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(result.fileName)}"`);
    res.send(result.buffer);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* ── Job status ── */
app.get('/jobs/:id', async (req, res) => {
  /* Always check the in-memory store first — works in both modes */
  const tracked = jobs.get(req.params.id);
  if (tracked) {
    return res.json({ id: req.params.id, state: tracked.state, data: { cid: tracked.cid, txHash: tracked.txHash, gasUsed: tracked.gasUsed, contractAddress: tracked.contractAddress, error: tracked.error } });
  }

  /* Fallback to Redis job */
  try {
    const job = await jobQueue.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'job not found' });
    const state = await job.getState();
    res.json({ id: job.id, state, data: { ...job.data, ...((await job.returnvalue) || {}) } });
  } catch {
    res.status(404).json({ error: 'job not found' });
  }
});

/* ── Trigger pending emails ── */
app.post('/admin/send-emails', requireAuth, async (_req, res) => {
  const count = await emailService.sendPendingEmails();
  res.json({ ok: true, sent: count });
});

app.listen(3001, () => {
  console.log('Server is running on port 3001');
});
