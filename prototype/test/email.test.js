const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const TEST_DB = path.join(__dirname, `test-email-${Date.now()}.db`);

/* Clean up old test databases */
for (const f of fs.readdirSync(__dirname)) {
  if (f.startsWith('test-email-') && f.endsWith('.db') && !f.endsWith(`-${Date.now()}.db`)) {
    try { fs.unlinkSync(path.join(__dirname, f)); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-wal')); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-shm')); } catch {}
  }
}

process.env.DB_PATH = TEST_DB;

const db = require('../db');
db.resetDb();

const emailService = require('../emailService');
const { v4: uuidv4 } = require('uuid');

function uid() { return uuidv4(); }

test('email: files awaiting email require tx_hash and email', () => {
  const userId = uid();
  db.createUser({ id: userId, email: 'test@example.com', authProvider: 'google', authProviderId: uid() });

  const fileId = uid();
  db.createFile({
    id: fileId, userId, cid: 'QmEmailSize', fileName: 'test.txt',
    mimeType: 'text/plain', fileSize: 1024 * 1024, encrypted: true,
  });

  db.updateFile(fileId, { tx_hash: '0xEmailTx' });
  const pending = db.getFilesAwaitingEmail();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].file_size, 1024 * 1024);
});

test('email: no pending email without tx_hash', () => {
  const userId = uid();
  db.createUser({ id: userId, email: 'notx@test.com', authProvider: 'google', authProviderId: uid() });

  db.createFile({
    id: uid(), userId, cid: 'QmNoTxYet', fileName: 'pending.txt',
    mimeType: 'text/plain', fileSize: 5, encrypted: false,
  });

  const pending = db.getFilesAwaitingEmail();
  assert.equal(pending.filter(f => f.cid === 'QmNoTxYet').length, 0);
});

test('email: no pending email without user email', () => {
  const userId = uid();
  db.createUser({ id: userId, authProvider: 'siwe', walletAddress: '0x' + uuidv4().replace(/-/g, '').slice(0, 20) });

  const fileId = uid();
  db.createFile({
    id: fileId, userId, cid: 'QmNoUserEmail', fileName: 'siwe.txt',
    mimeType: 'text/plain', fileSize: 5, encrypted: true,
  });

  db.updateFile(fileId, { tx_hash: '0xSiweTx' });
  const pending = db.getFilesAwaitingEmail();
  assert.equal(pending.filter(f => f.cid === 'QmNoUserEmail').length, 0);
});

test('email: markFileEmailed prevents re-send', () => {
  const userId = uid();
  db.createUser({ id: userId, email: 'resend@test.com', authProvider: 'google', authProviderId: uid() });

  const fileId = uid();
  db.createFile({
    id: fileId, userId, cid: 'QmResend', fileName: 'resend.txt',
    mimeType: 'text/plain', fileSize: 100, encrypted: true,
  });

  db.updateFile(fileId, { tx_hash: '0xResendTx' });
  assert.equal(db.getFilesAwaitingEmail().filter(f => f.id === fileId).length, 1);

  db.markFileEmailed(fileId);
  assert.equal(db.getFilesAwaitingEmail().filter(f => f.id === fileId).length, 0);
});

/* Cleanup */
test.after(() => {
  db.closeDb();
  try { fs.unlinkSync(TEST_DB); } catch {}
  try { fs.unlinkSync(TEST_DB + '-wal'); } catch {}
  try { fs.unlinkSync(TEST_DB + '-shm'); } catch {}
});
