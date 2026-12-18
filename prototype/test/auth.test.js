const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

/* Use a unique temp database */
const TEST_DB = path.join(__dirname, `test-auth-${Date.now()}.db`);

/* Clean up any previous test-auth databases */
for (const f of fs.readdirSync(__dirname)) {
  if (f.startsWith('test-auth-') && f.endsWith('.db') && !f.endsWith(`-${Date.now()}.db`)) {
    try { fs.unlinkSync(path.join(__dirname, f)); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-wal')); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-shm')); } catch {}
  }
}

process.env.DB_PATH = TEST_DB;
process.env.JWT_SECRET = 'test-jwt-secret-thirty-two-chars-minimum!!';
process.env.GOOGLE_CLIENT_ID = 'test-google-id';
process.env.GITHUB_CLIENT_ID = 'test-github-id';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.BASE_URL = 'http://localhost:3001';

const db = require('../db');
db.resetDb();

const auth = require('../auth');
const { v4: uuidv4 } = require('uuid');

function uniqueWallet() { return '0x' + uuidv4().replace(/-/g, '').slice(0, 20); }
function uid() { return uuidv4(); }

/* ── JWT tests ── */

test('JWT: issue and verify token', () => {
  const id = uid();
  db.createUser({ id, email: 'jwt@test.com', authProvider: 'google', authProviderId: uid() });

  const user = db.getUserById(id);
  const token = auth.issueToken(user);
  assert(typeof token === 'string');
  assert(token.split('.').length === 3);

  const payload = auth.verifyToken(token);
  assert.equal(payload.sub, id);
  assert.equal(payload.email, 'jwt@test.com');
  assert.equal(payload.provider, 'google');
});

test('JWT: reject invalid token', () => {
  assert.throws(() => {
    auth.verifyToken('fake-token');
  });
});

test('JWT: reject expired token', () => {
  const id = uid();
  db.createUser({ id, authProvider: 'siwe', walletAddress: uniqueWallet() });
  const user = db.getUserById(id);

  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '0s' });

  assert.throws(() => { auth.verifyToken(token); });
});

/* ── Auth middleware tests ── */

test('requireAuth: reject missing header', () => {
  let called = false;
  auth.requireAuth({ headers: {} }, {
    status: (c) => { assert.equal(c, 401); return { json: (d) => { assert(d.error); called = true; } }; },
  }, () => { throw new Error('should not call next'); });
  assert(called);
});

test('requireAuth: reject invalid header', () => {
  let called = false;
  auth.requireAuth({ headers: { authorization: 'Bearer invalid-token' } }, {
    status: (c) => { assert.equal(c, 401); return { json: (d) => { assert(d.error); called = true; } }; },
  }, () => { throw new Error('should not call next'); });
  assert(called);
});

test('requireAuth: accept valid token', () => {
  const id = uid();
  db.createUser({ id, email: 'auth-test@test.com', authProvider: 'github', authProviderId: uid() });
  const token = auth.issueToken(db.getUserById(id));

  let calledNext = false;
  const req = { headers: { authorization: `Bearer ${token}` } };
  auth.requireAuth(req, {}, () => { calledNext = true; });
  assert(calledNext);
  assert.equal(req.user.id, id);
});

test('optionalAuth: works without token', () => {
  let calledNext = false;
  const req = { headers: {} };
  auth.optionalAuth(req, {}, () => { calledNext = true; });
  assert(calledNext);
  assert.equal(req.user, undefined);
});

test('optionalAuth: attaches user with valid token', () => {
  const id = uid();
  db.createUser({ id, authProvider: 'siwe', walletAddress: uniqueWallet() });
  const token = auth.issueToken(db.getUserById(id));

  let calledNext = false;
  const req = { headers: { authorization: `Bearer ${token}` } };
  auth.optionalAuth(req, {}, () => { calledNext = true; });
  assert(calledNext);
  assert.equal(req.user.id, id);
});

/* ── SIWE nonce tests ── */

test('SIWE: generate nonce', () => {
  let result;
  auth.siweNonce({}, { json: (d) => { result = d; } });
  assert(result.nonce);
  assert(typeof result.nonce === 'string');
});

/* ── OAuth authorize tests ── */

test('OAuth: google authorize returns URL', () => {
  let result;
  auth.oauthAuthorize({ params: { provider: 'google' } }, { json: (d) => { result = d; } });
  assert(result.url);
  assert(result.url.includes('accounts.google.com'));
  assert(result.url.includes('test-google-id'));
  assert(result.state);
});

test('OAuth: github authorize returns URL', () => {
  let result;
  auth.oauthAuthorize({ params: { provider: 'github' } }, { json: (d) => { result = d; } });
  assert(result.url);
  assert(result.url.includes('github.com'));
  assert(result.url.includes('test-github-id'));
  assert(result.state);
});

test('OAuth: unknown provider returns 400', () => {
  let statusCode, errorMsg;
  auth.oauthAuthorize({ params: { provider: 'unknown' } }, {
    status: (c) => { statusCode = c; return { json: (d) => { errorMsg = d.error; } }; },
  });
  assert.equal(statusCode, 400);
  assert(errorMsg);
});

test('OAuth: unconfigured provider returns 400', () => {
  let statusCode, errorMsg;
  auth.oauthAuthorize({ params: { provider: 'twitter' } }, {
    status: (c) => { statusCode = c; return { json: (d) => { errorMsg = d.error; } }; },
  });
  assert.equal(statusCode, 400);
  assert(errorMsg);
});

/* ── Sanitize tests ── */

test('sanitize: removes sensitive fields', () => {
  const user = { id: 'abc', email: 'test@test.com', name: 'Tester', avatar: 'https://pic', wallet_address: '0x123', auth_provider: 'google', auth_provider_id: 'secret', created_at: 'now' };
  const result = auth.sanitize(user);
  assert.equal(result.id, 'abc');
  assert.equal(result.email, 'test@test.com');
  assert.equal(result.authProvider, 'google');
  assert.equal(result.walletAddress, '0x123');
  assert.equal(result.auth_provider_id, undefined);
  assert.equal(result.created_at, undefined);
});

test('sanitize: handles null', () => {
  assert.equal(auth.sanitize(null), null);
});

/* ── Me endpoint ── */

test('me: returns user', () => {
  let result;
  auth.me({ user: { id: 'me1', email: 'me@test.com', name: 'Me', auth_provider: 'google', auth_provider_id: '1', wallet_address: '0xme' } },
    { json: (d) => { result = d; } });
  assert(result.user);
  assert.equal(result.user.email, 'me@test.com');
});

test('listMyFiles: returns user files', () => {
  const userId = uid();
  db.createUser({ id: userId, email: 'files@test.com', authProvider: 'google', authProviderId: uid() });

  const cid = 'QmMyFile' + uuidv4().slice(0, 8);
  db.createFile({ id: uid(), userId, cid, fileName: 'myfile.txt', mimeType: 'text/plain', fileSize: 50, encrypted: true });

  let result;
  auth.listMyFiles({ user: { id: userId } }, { json: (d) => { result = d; } });
  assert(Array.isArray(result.files));
  assert(result.files.some(f => f.cid === cid));
});

/* Cleanup */
test.after(() => {
  db.closeDb();
  try { fs.unlinkSync(TEST_DB); } catch {}
  try { fs.unlinkSync(TEST_DB + '-wal'); } catch {}
  try { fs.unlinkSync(TEST_DB + '-shm'); } catch {}
});
