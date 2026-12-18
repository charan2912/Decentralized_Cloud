const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

let db;

function getDb() {
  if (db) return db;
  const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'cloud.db');
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initSchema();
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT,
      wallet_address TEXT UNIQUE,
      name TEXT,
      avatar TEXT,
      auth_provider TEXT NOT NULL DEFAULT 'siwe',
      auth_provider_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      cid TEXT NOT NULL,
      file_name TEXT,
      mime_type TEXT,
      file_size INTEGER,
      encrypted INTEGER NOT NULL DEFAULT 1,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      tx_hash TEXT,
      contract_address TEXT,
      emailed INTEGER NOT NULL DEFAULT 0
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_wallet ON users(wallet_address);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth ON users(auth_provider, auth_provider_id);
    CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id);
    CREATE INDEX IF NOT EXISTS idx_files_cid ON files(cid);
  `);
}

function createUser({ id, email, walletAddress, name, avatar, authProvider, authProviderId }) {
  const stmt = getDb().prepare(`
    INSERT INTO users (id, email, wallet_address, name, avatar, auth_provider, auth_provider_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, email || null, walletAddress || null, name || null, avatar || null, authProvider, authProviderId || null);
  return getUserById(id);
}

function getUserById(id) {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function getUserByWallet(wallet) {
  return getDb().prepare('SELECT * FROM users WHERE wallet_address = ?').get(wallet);
}

function getUserByAuthProvider(provider, providerId) {
  return getDb().prepare('SELECT * FROM users WHERE auth_provider = ? AND auth_provider_id = ?').get(provider, providerId);
}

function getUserByEmail(email) {
  return getDb().prepare('SELECT * FROM users WHERE email = ?').get(email);
}

function updateUser(id, fields) {
  const allowed = ['email', 'wallet_address', 'name', 'avatar', 'auth_provider', 'auth_provider_id'];
  const keys = Object.keys(fields).filter(k => allowed.includes(k));
  if (keys.length === 0) return getUserById(id);
  const sets = keys.map(k => `${k} = ?`).join(', ');
  const vals = keys.map(k => fields[k]);
  getDb().prepare(`UPDATE users SET ${sets}, updated_at = datetime('now') WHERE id = ?`).run(...vals, id);
  return getUserById(id);
}

function createFile({ id, userId, cid, fileName, mimeType, fileSize, encrypted }) {
  getDb().prepare(`
    INSERT INTO files (id, user_id, cid, file_name, mime_type, file_size, encrypted)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, cid, fileName || null, mimeType || null, fileSize || null, encrypted ? 1 : 0);
  return getFileById(id);
}

function getFileById(id) {
  return getDb().prepare('SELECT * FROM files WHERE id = ?').get(id);
}

function getFileByCid(cid) {
  /* Return the most recent upload of a CID — when the same file is re-uploaded
     by a different user, the email must go to the latest owner. */
  return getDb().prepare(
    'SELECT f.*, u.email, u.name FROM files f JOIN users u ON u.id = f.user_id WHERE f.cid = ? ORDER BY f.rowid DESC LIMIT 1'
  ).get(cid);
}

function getUserFiles(userId) {
  return getDb().prepare('SELECT * FROM files WHERE user_id = ? ORDER BY uploaded_at DESC').all(userId);
}

function updateFile(id, fields) {
  const allowed = ['user_id', 'cid', 'file_name', 'mime_type', 'file_size', 'encrypted', 'tx_hash', 'contract_address', 'emailed'];
  const keys = Object.keys(fields).filter(k => allowed.includes(k));
  if (keys.length === 0) return getFileById(id);
  const sets = keys.map(k => `${k} = ?`).join(', ');
  const vals = keys.map(k => fields[k]);
  getDb().prepare(`UPDATE files SET ${sets} WHERE id = ?`).run(...vals, id);
  return getFileById(id);
}

function getFilesAwaitingEmail() {
  return getDb().prepare("SELECT f.*, u.email, u.name FROM files f JOIN users u ON u.id = f.user_id WHERE f.emailed = 0 AND f.tx_hash IS NOT NULL AND u.email IS NOT NULL").all();
}

function markFileEmailed(id) {
  getDb().prepare("UPDATE files SET emailed = 1 WHERE id = ?").run(id);
}

function closeDb() {
  if (db) { db.close(); db = null; }
}

/* For tests — reset the singleton so a new DB_PATH takes effect */
function resetDb() {
  closeDb();
  db = null;
  /* Reset module-level state for re-init */
}

module.exports = {
  getDb, createUser, getUserById, getUserByWallet, getUserByAuthProvider, getUserByEmail,
  updateUser, createFile, getFileById, getFileByCid, getUserFiles, updateFile,
  getFilesAwaitingEmail, markFileEmailed, closeDb, resetDb,
};
