const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const TEST_DB = path.join(__dirname, `test-int-${Date.now()}.db`);

/* Clean up old test integration databases */
for (const f of fs.readdirSync(__dirname)) {
  if (f.startsWith('test-int-') && f.endsWith('.db') && !f.endsWith(`-${Date.now()}.db`)) {
    try { fs.unlinkSync(path.join(__dirname, f)); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-wal')); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-shm')); } catch {}
  }
}

process.env.DB_PATH = TEST_DB;
process.env.JWT_SECRET = 'integration-test-jwt-secret-thirty-two!';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.BASE_URL = 'http://localhost:3001';
process.env.GOOGLE_CLIENT_ID = 'int-google-id';
process.env.GITHUB_CLIENT_ID = 'int-github-id';

const db = require('../db');
db.resetDb();
const auth = require('../auth');
const { v4: uuidv4 } = require('uuid');

function uid() { return uuidv4(); }

/* ── Tests ── */

test('Integration: SIWE nonce endpoint', () => {
  let result;
  auth.siweNonce({}, { json: (d) => { result = d; } });
  assert(result.nonce);
  assert(typeof result.nonce === 'string');
  assert(result.nonce.length >= 8);
});

test('Integration: SIWE verify with invalid signature rejects', () => {
  let status, body;
  const res = {
    status: (c) => { status = c; return res; },
    json: (d) => { body = d; },
  };
  auth.siweVerify({ body: { message: 'localhost wants you to sign in...', signature: '0xfake' } }, res);
  assert.equal(status, 401);
  assert(body.error);
});

test('Integration: OAuth authorize google', () => {
  let body;
  auth.oauthAuthorize({ params: { provider: 'google' } }, { json: (d) => { body = d; } });
  assert(body.url.includes('accounts.google.com'));
  assert(body.url.includes('int-google-id'));
  assert(body.state);
});

test('Integration: OAuth authorize github', () => {
  let body;
  auth.oauthAuthorize({ params: { provider: 'github' } }, { json: (d) => { body = d; } });
  assert(body.url.includes('github.com'));
  assert(body.url.includes('int-github-id'));
  assert(body.state);
});

test('Integration: auth/me with valid token', () => {
  const id = uid();
  db.createUser({ id, email: 'int@test.com', name: 'Integration User', authProvider: 'google', authProviderId: uid() });

  const token = auth.issueToken(db.getUserById(id));
  let body;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = { json: (d) => { body = d; } };

  auth.requireAuth(req, res, () => auth.me(req, res));
  assert(body.user);
  assert.equal(body.user.email, 'int@test.com');
  assert.equal(body.user.name, 'Integration User');
});

test('Integration: auth/me with invalid token returns 401', () => {
  let status;
  const req = { headers: { authorization: 'Bearer fake-token' } };
  const res = { status: (c) => { status = c; return { json: () => {} }; } };
  auth.requireAuth(req, res, () => {});
  assert.equal(status, 401);
});

test('Integration: auth/me without auth returns 401', () => {
  let status;
  auth.requireAuth({ headers: {} }, {
    status: (c) => { status = c; return { json: () => {} }; },
  }, () => {});
  assert.equal(status, 401);
});

test('Integration: auth/files returns user files', () => {
  const id = uid();
  db.createUser({ id, email: 'files-int@test.com', authProvider: 'google', authProviderId: uid() });
  const cid = 'QmInt' + uuidv4().slice(0, 8);
  db.createFile({ id: uid(), userId: id, cid, fileName: 'int.txt', mimeType: 'text/plain', fileSize: 100, encrypted: true });

  const token = auth.issueToken(db.getUserById(id));
  let body;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = { json: (d) => { body = d; } };

  auth.requireAuth(req, res, () => auth.listMyFiles(req, res));
  assert(body.files.length >= 1);
  assert(body.files.some(f => f.cid === cid));
});

test('Integration: auth/files without auth returns 401', () => {
  let status;
  auth.requireAuth({ headers: {} }, {
    status: (c) => { status = c; return { json: () => {} }; },
  }, () => {});
  assert.equal(status, 401);
});

test('Integration: JWT payload contains expected fields', () => {
  const id = uid();
  db.createUser({ id, email: 'payload@test.com', walletAddress: '0xpayload', authProvider: 'siwe' });

  const token = auth.issueToken(db.getUserById(id));
  const payload = auth.verifyToken(token);
  assert.equal(payload.sub, id);
  assert.equal(payload.email, 'payload@test.com');
  assert.equal(payload.wallet, '0xpayload');
  assert.equal(payload.provider, 'siwe');
});

test('Integration: update email for wallet user', () => {
  const id = uid();
  db.createUser({ id, authProvider: 'siwe', walletAddress: '0x' + uuidv4().replace(/-/g, '').slice(0, 20) });

  let body;
  auth.updateEmail({ user: { id }, body: { email: 'wallet@test.com' } }, { json: (d) => { body = d; } });
  assert(body.user);
  assert.equal(body.user.email, 'wallet@test.com');

  /* Persisted */
  const updated = db.getUserById(id);
  assert.equal(updated.email, 'wallet@test.com');
});

test('Integration: update email rejects invalid email', () => {
  const id = uid();
  db.createUser({ id, authProvider: 'siwe', walletAddress: '0x' + uuidv4().replace(/-/g, '').slice(0, 20) });

  let status, body;
  auth.updateEmail({ user: { id }, body: { email: 'not-an-email' } }, {
    status: (c) => { status = c; return { json: (d) => { body = d; } }; },
  });
  assert.equal(status, 400);
  assert(body.error);
});

test('Integration: update email requires email', () => {
  const id = uid();
  db.createUser({ id, authProvider: 'siwe', walletAddress: '0x' + uuidv4().replace(/-/g, '').slice(0, 20) });

  let status, body;
  auth.updateEmail({ user: { id }, body: {} }, {
    status: (c) => { status = c; return { json: (d) => { body = d; } }; },
  });
  assert.equal(status, 400);
  assert(body.error);
});

test('Regime A sliding-window gate throttles admissions proportionally to Phi(f,r)', () => {
  const { createRegimeAGate } = require('../lib/regimeGate');
  let now = 1000;
  const gateA = createRegimeAGate({ regime: 'A', windowMs: 100, minSamples: 5, now: () => now });
  for (let i = 0; i < 6; i++) gateA.recordOutcome(true);
  for (let i = 0; i < 4; i++) gateA.recordOutcome(false);
  assert.ok(Math.abs(gateA.estimatePhi() - 0.6) < 1e-9);

  let admitted = 0;
  for (let k = 0; k < 100; k++) {
    if (gateA.shouldAdmit().admitted) admitted++;
  }
  assert.equal(admitted, 60);

  const gateB = createRegimeAGate({ regime: 'B', phiOverride: 0.4 });
  let bAdmitted = 0;
  for (let k = 0; k < 50; k++) {
    if (gateB.shouldAdmit().admitted) bAdmitted++;
  }
  assert.equal(bAdmitted, 50);
});

test('Regime A EWMA damping suppresses sub-window burst oscillation vs sustained outage', () => {
  const { createRegimeAGate } = require('../lib/regimeGate');
  let now = 0;
  const rawGate = createRegimeAGate({ regime: 'A', windowMs: 100, minSamples: 5, now: () => now });
  const ewmaGate = createRegimeAGate({ regime: 'A', windowMs: 100, minSamples: 5, ewmaAlpha: 0.15, now: () => now });

  // Warm up with healthy events over 80 ms
  for (let i = 0; i < 20; i++) {
    now += 4;
    rawGate.recordOutcome(true);
    ewmaGate.recordOutcome(true);
  }
  assert.equal(rawGate.estimatePhi(), 1.0);

  // Inject a short 20 ms correlated failure burst (< windowMs=100 ms)
  for (let i = 0; i < 10; i++) {
    now += 2;
    rawGate.recordOutcome(false);
    ewmaGate.recordOutcome(false);
  }
  const rawDip = 1.0 - rawGate.estimatePhi();
  const ewmaDip = 1.0 - ewmaGate.estimatePhi();
  assert.ok(ewmaDip < rawDip * 0.85, `expected EWMA damping (${ewmaDip.toFixed(4)}) < raw (${rawDip.toFixed(4)})`);

  // Sustain total outage for 250 ms (> windowMs=100 ms): EWMA converges toward depressed reliability
  for (let i = 0; i < 25; i++) {
    now += 10;
    rawGate.recordOutcome(false);
    ewmaGate.recordOutcome(false);
  }
  assert.equal(rawGate.estimatePhi(), 0);
  assert.ok(ewmaGate.estimatePhi() < 0.05, `sustained outage should collapse ewmaPhi (<0.05), got ${ewmaGate.estimatePhi()}`);
  assert.ok(rawGate.getStats().windowSamples > 0);

  // Idle gap (> windowMs) should preserve lastKnownPhi rather than snapping back to 1.0
  now += 500;
  assert.equal(rawGate.estimatePhi(), 0);
});

/* Cleanup */
test.after(() => {
  db.closeDb();
  try { fs.unlinkSync(TEST_DB); } catch {}
  try { fs.unlinkSync(TEST_DB + '-wal'); } catch {}
  try { fs.unlinkSync(TEST_DB + '-shm'); } catch {}
});
