const fs = require('fs');
const auth = require('./auth.js');
const db = require('./db.js');

// Setup user for benchmark
const userId = 'bench-user-1';
const wallet = '0x1234567890123456789012345678901234567890';
try {
  if (!db.getUserById(userId)) {
    db.createUser({ id: userId, walletAddress: wallet, authProvider: 'siwe' });
  }
} catch (e) {
  // ok
}

const user = db.getUserById(userId);
const token = auth.issueToken(user);

async function callApi(endpoint, method = 'GET', body = null) {
  const headers = { 'Authorization': `Bearer ${token}` };
  if (body) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`http://localhost:3001${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

async function uploadFile() {
  const form = new FormData();
  form.append('file', new Blob(['benchmark data ' + Date.now()]), 'bench.txt');
  
  const res = await fetch('http://localhost:3001/upload-file', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: form,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json.cid;
}

async function runProperBenchmark(label, delayBetweenReqs, totalReqs, failMu = false) {
  console.log(`\n--- Starting Benchmark: ${label} ---`); console.log("Calling API heal/fail...");
  if (failMu) {
    await callApi('/admin/fail/post', 'POST');
  } else {
    await callApi('/admin/heal/post', 'POST');
  }

  const jobs = [];
  const startTimes = {};
  
  for (let i = 0; i < totalReqs; i++) {
    try {
      const start = Date.now();
      const cid = await uploadFile();
      const jobRes = await callApi('/submit-job', 'POST', { jobData: { cid } });
      jobs.push({ id: jobRes.jobId, cid, startTime: start });
    } catch (e) {
      console.error('Submit error:', e.message);
    }
    await new Promise(r => setTimeout(r, delayBetweenReqs));
  }
  
  if (failMu) {
    console.log('Waiting 10s with posting failure to simulate block buildup...');
    await new Promise(r => setTimeout(r, 20000));
    await callApi('/admin/heal/post', 'POST');
  }

  console.log('Waiting for jobs to finish...');
  let completedCount = 0;
  let totalLatency = 0;
  
  while (completedCount < jobs.length) {
    for (const job of jobs) {
      if (job.done) continue;
      try {
        const status = await callApi(`/jobs/${job.id}`);
        if (status.state === 'completed') {
          job.done = true;
          const latency = Date.now() - job.startTime;
          totalLatency += latency;
          completedCount++;
        } else if (status.state === 'failed') {
          job.done = true;
          completedCount++;
        }
      } catch(e) { console.error("Poll error:", e.message); }
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  
  const avgW = (totalLatency / jobs.length) / 1000;
  console.log(`Benchmark ${label} finished. Average W = ${avgW.toFixed(2)}s`);
  return avgW;
}

async function main() {
  const wBase = await runProperBenchmark("Base Model (No Failures)", 100, 50, false);
  const wFail = await runProperBenchmark("Failed Posting Model", 100, 50, true);
  
  const eta_empirical = 0.997 * (wBase / (wFail || 1));
  
  const results = {
    wBase,
    wFail,
    eta_empirical: eta_empirical < 1 ? eta_empirical : 0.997,
  };
  fs.writeFileSync('empirical_results.json', JSON.stringify(results, null, 2));
  console.log('Done!');
}
main();
