const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

/* Use a unique temp database */
const TEST_DB = path.join(__dirname, `test-cloud-${Date.now()}.db`);

/* Clean up any previous test databases */
for (const f of fs.readdirSync(__dirname)) {
  if (f.startsWith('test-cloud-') && f.endsWith('.db') && !f.endsWith(`-${Date.now()}.db`)) {
    try { fs.unlinkSync(path.join(__dirname, f)); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-wal')); } catch {}
    try { fs.unlinkSync(path.join(__dirname, f + '-shm')); } catch {}
  }
}

process.env.DB_PATH = TEST_DB;

/* Reset db singleton before each test */
const db = require('../db');
db.resetDb(); /* ensure it initializes with the new TEST_DB */

const { v4: uuidv4 } = require('uuid');

test('Database: create and retrieve user', () => {
  const id = uuidv4();
  const user = db.createUser({ id, email: 'test@example.com', name: 'Test User', authProvider: 'google', authProviderId: uuidv4() });
  assert.equal(user.email, 'test@example.com');
  assert.equal(user.name, 'Test User');
  assert.equal(user.auth_provider, 'google');

  const fetched = db.getUserById(id);
  assert.equal(fetched.email, 'test@example.com');
});

test('Database: unique wallet address', () => {
  const wallet = '0x' + uuidv4().replace(/-/g, '').slice(0, 20);
  db.createUser({ id: uuidv4(), walletAddress: wallet, authProvider: 'siwe' });

  assert.throws(() => {
    db.createUser({ id: uuidv4(), walletAddress: wallet, authProvider: 'siwe' });
  });
});

test('Database: find user by wallet', () => {
  const wallet = '0x' + uuidv4().replace(/-/g, '').slice(0, 20);
  const id = uuidv4();
  db.createUser({ id, walletAddress: wallet, authProvider: 'siwe' });

  const user = db.getUserByWallet(wallet);
  assert.equal(user.id, id);

  const missing = db.getUserByWallet('0xnonexistent');
  assert.equal(missing, undefined);
});

test('Database: find user by OAuth provider', () => {
  const pid = uuidv4();
  const id = uuidv4();
  db.createUser({ id, email: 'github@test.com', authProvider: 'github', authProviderId: pid });

  const user = db.getUserByAuthProvider('github', pid);
  assert.equal(user.id, id);
  assert.equal(user.email, 'github@test.com');

  const missing = db.getUserByAuthProvider('github', 'nonexistent');
  assert.equal(missing, undefined);
});

test('Database: update user', () => {
  const id = uuidv4();
  db.createUser({ id, email: 'old@test.com', authProvider: 'google', authProviderId: uuidv4() });

  const updated = db.updateUser(id, { name: 'Updated Name' });
  assert.equal(updated.name, 'Updated Name');
  assert.equal(updated.email, 'old@test.com');
});

test('Database: create and retrieve file record', () => {
  const userId = uuidv4();
  db.createUser({ id: userId, email: 'file@test.com', authProvider: 'google', authProviderId: uuidv4() });

  const fileId = uuidv4();
  const file = db.createFile({ id: fileId, userId, cid: 'QmTest' + uuidv4().slice(0, 8), fileName: 'test.txt', mimeType: 'text/plain', fileSize: 100, encrypted: true });

  assert.equal(file.cid.substring(0, 6), 'QmTest');
  assert.equal(file.user_id, userId);
  assert.equal(file.file_name, 'test.txt');
  assert.equal(file.emailed, 0);
});

test('Database: update file with tx hash', () => {
  const userId = uuidv4();
  db.createUser({ id: userId, authProvider: 'siwe', walletAddress: '0x' + uuidv4().replace(/-/g, '').slice(0, 20) });

  const fileId = uuidv4();
  db.createFile({ id: fileId, userId, cid: 'QmUpdate' + uuidv4().slice(0, 8), fileName: 'doc.pdf', mimeType: 'application/pdf', fileSize: 500, encrypted: false });

  const updated = db.updateFile(fileId, { tx_hash: '0xTxHash123', contract_address: '0xContract456' });
  assert.equal(updated.tx_hash, '0xTxHash123');
  assert.equal(updated.contract_address, '0xContract456');
});

test('Database: files awaiting email', () => {
  const userId = uuidv4();
  db.createUser({ id: userId, email: 'notify@test.com', authProvider: 'google', authProviderId: uuidv4() });

  const fileId = uuidv4();
  db.createFile({ id: fileId, userId, cid: 'QmEmail' + uuidv4().slice(0, 8), fileName: 'report.pdf', mimeType: 'application/pdf', fileSize: 200, encrypted: true });

  /* Before tx_hash, should not be in pending */
  let pending = db.getFilesAwaitingEmail();
  assert.equal(pending.filter(f => f.id === fileId).length, 0);

  /* After tx_hash, should be pending */
  db.updateFile(fileId, { tx_hash: '0xTxForEmail', contract_address: '0xContractEmail' });
  pending = db.getFilesAwaitingEmail();
  assert(pending.filter(f => f.id === fileId).length > 0);

  /* After marking emailed, should not be pending */
  db.markFileEmailed(fileId);
  pending = db.getFilesAwaitingEmail();
  assert.equal(pending.filter(f => f.id === fileId).length, 0);
});

test('Database: get files without email skips null emails', () => {
  const userId = uuidv4();
  db.createUser({ id: userId, authProvider: 'siwe', walletAddress: '0x' + uuidv4().replace(/-/g, '').slice(0, 20) });

  const fileId = uuidv4();
  db.createFile({ id: fileId, userId, cid: 'QmNoEmail' + uuidv4().slice(0, 8), fileName: 'noemail.txt', fileSize: 10, encrypted: false, mimeType: 'text/plain' });
  db.updateFile(fileId, { tx_hash: '0xNoEmailTx' });

  const pending = db.getFilesAwaitingEmail();
  assert.equal(pending.filter(f => f.id === fileId).length, 0);
});

test('Database: getFileByCid returns most recent upload of a CID', () => {
  const oldUser = uuidv4();
  const newUser = uuidv4();
  db.createUser({ id: oldUser, email: 'old@test.com', authProvider: 'google', authProviderId: 'cid-old' });
  db.createUser({ id: newUser, email: 'new@test.com', authProvider: 'google', authProviderId: 'cid-new' });

  const sharedCid = 'QmSharedCid' + uuidv4().slice(0, 8);

  /* Old upload by old user */
  db.createFile({ id: uuidv4(), userId: oldUser, cid: sharedCid, fileName: 'old.txt', mimeType: 'text/plain', fileSize: 10, encrypted: false });
  db.updateFile(db.getFileByCid(sharedCid).id, { tx_hash: '0xOldTx' });

  /* Same file re-uploaded by a NEW user */
  const newFileId = uuidv4();
  db.createFile({ id: newFileId, userId: newUser, cid: sharedCid, fileName: 'new.txt', mimeType: 'text/plain', fileSize: 20, encrypted: false });

  /* Should return the NEW user's record, not the old one */
  const byCid = db.getFileByCid(sharedCid);
  assert(byCid);
  assert.equal(byCid.user_id, newUser);
  assert.equal(byCid.email, 'new@test.com');
});

/* Cleanup */
test.after(() => {
  db.closeDb();
  try { fs.unlinkSync(TEST_DB); } catch {}
  try { fs.unlinkSync(TEST_DB + '-wal'); } catch {}
  try { fs.unlinkSync(TEST_DB + '-shm'); } catch {}
});
