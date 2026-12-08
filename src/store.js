import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { normalizeSettings } from './bots/settings.js';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    global_name TEXT,
    avatar TEXT,
    created_at INTEGER NOT NULL,
    last_login INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    app_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    avatar TEXT,
    token_enc TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bots_owner ON bots(owner_id);
  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function openStore({ dbPath, tokenSecret }) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Added after the first release: per-bot settings (sound, status, behaviour) as JSON
  if (!db.prepare('PRAGMA table_info(bots)').all().some((c) => c.name === 'settings')) {
    db.exec("ALTER TABLE bots ADD COLUMN settings TEXT NOT NULL DEFAULT '{}'");
  }
  // Added with the admin area: bans and per-user bot limits
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColumns.includes('banned')) db.exec('ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0');
  if (!userColumns.includes('bot_limit')) db.exec('ALTER TABLE users ADD COLUMN bot_limit INTEGER');

  // Bot tokens are stored encrypted (AES-256-GCM); the key is derived from TOKEN_SECRET.
  const key = createHash('sha256').update(tokenSecret).digest();
  const encrypt = (text) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
  };
  const decrypt = (stored) => {
    const [iv, tag, data] = stored.split('.').map((s) => Buffer.from(s, 'base64'));
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  };

  const q = (sql) => db.prepare(sql);
  const stmts = {
    upsertUser: q(`INSERT INTO users (id, username, global_name, avatar, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET username = excluded.username, global_name = excluded.global_name, avatar = excluded.avatar, last_login = excluded.last_login`),
    getUser: q('SELECT * FROM users WHERE id = ?'),
    addSession: q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    getSession: q('SELECT * FROM sessions WHERE token_hash = ?'),
    deleteSession: q('DELETE FROM sessions WHERE token_hash = ?'),
    pruneSessions: q('DELETE FROM sessions WHERE expires_at < ?'),
    listBots: q('SELECT * FROM bots WHERE owner_id = ? ORDER BY created_at'),
    countBots: q('SELECT COUNT(*) AS n FROM bots WHERE owner_id = ?'),
    getBot: q('SELECT * FROM bots WHERE id = ?'),
    getBotByApp: q('SELECT * FROM bots WHERE app_id = ?'),
    addBot: q('INSERT INTO bots (owner_id, app_id, name, avatar, token_enc, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'),
    setEnabled: q('UPDATE bots SET enabled = ? WHERE id = ?'),
    setProfile: q('UPDATE bots SET name = ?, avatar = ? WHERE id = ?'),
    deleteBot: q('DELETE FROM bots WHERE id = ?'),
    enabledBots: q('SELECT * FROM bots WHERE enabled = 1 ORDER BY id'),
    setSettings: q('UPDATE bots SET settings = ? WHERE id = ?'),
    getSetting: q('SELECT value FROM site_settings WHERE key = ?'),
    setSetting: q('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    deleteSetting: q('DELETE FROM site_settings WHERE key = ?'),
    listUsers: q(`SELECT u.*, COUNT(b.id) AS bot_count FROM users u LEFT JOIN bots b ON b.owner_id = u.id
      GROUP BY u.id ORDER BY u.last_login DESC`),
    allBots: q(`SELECT b.*, u.username AS owner_name, u.global_name AS owner_global_name FROM bots b
      JOIN users u ON u.id = b.owner_id ORDER BY b.created_at DESC`),
    setBanned: q('UPDATE users SET banned = ? WHERE id = ?'),
    setUserLimit: q('UPDATE users SET bot_limit = ? WHERE id = ?'),
    deleteUserSessions: q('DELETE FROM sessions WHERE user_id = ?'),
    botsOf: q('SELECT id FROM bots WHERE owner_id = ?'),
    counts: q(`SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM bots) AS bots,
      (SELECT COUNT(*) FROM bots WHERE enabled = 1) AS enabled_bots, (SELECT COUNT(*) FROM users WHERE banned = 1) AS banned,
      (SELECT COUNT(*) FROM users WHERE created_at > ?) AS new_users`),
  };

  return {
    upsertUser({ id, username, global_name, avatar }) {
      const now = Date.now();
      stmts.upsertUser.run(id, username, global_name ?? null, avatar ?? null, now, now);
      return stmts.getUser.get(id);
    },
    createSession(userId, ttl) {
      const token = randomBytes(32).toString('hex');
      stmts.pruneSessions.run(Date.now());
      stmts.addSession.run(sha256(token), userId, Date.now() + ttl);
      return token;
    },
    // Returns the user for a session token, or null when missing/expired
    sessionUser(token) {
      if (!token) return null;
      const s = stmts.getSession.get(sha256(token));
      if (!s) return null;
      if (s.expires_at < Date.now()) {
        stmts.deleteSession.run(s.token_hash);
        return null;
      }
      return stmts.getUser.get(s.user_id) ?? null;
    },
    deleteSession(token) {
      if (token) stmts.deleteSession.run(sha256(token));
    },
    listBots: (ownerId) => stmts.listBots.all(ownerId),
    countBots: (ownerId) => stmts.countBots.get(ownerId).n,
    getBot: (id) => stmts.getBot.get(id) ?? null,
    getBotByApp: (appId) => stmts.getBotByApp.get(appId) ?? null,
    addBot({ ownerId, appId, name, avatar, token }) {
      const { lastInsertRowid } = stmts.addBot.run(ownerId, appId, name, avatar ?? null, encrypt(token), Date.now());
      return stmts.getBot.get(lastInsertRowid);
    },
    setEnabled: (id, enabled) => stmts.setEnabled.run(enabled ? 1 : 0, id),
    setProfile: (id, name, avatar) => stmts.setProfile.run(name, avatar ?? null, id),
    deleteBot: (id) => stmts.deleteBot.run(id),
    enabledBots: () => stmts.enabledBots.all(),
    botToken: (bot) => decrypt(bot.token_enc),
    // Always returns complete, valid settings
    botSettings(bot) {
      let saved = {};
      try {
        saved = JSON.parse(bot.settings || '{}');
      } catch {}
      return normalizeSettings(saved);
    },
    saveSettings(id, settings) {
      stmts.setSettings.run(JSON.stringify(settings), id);
    },

    // ---- Admin area ----
    /** A saved site setting (parsed JSON), or the fallback. */
    getSetting(key, fallback = null) {
      const row = stmts.getSetting.get(key);
      if (!row) return fallback;
      try {
        return JSON.parse(row.value);
      } catch {
        return fallback;
      }
    },
    setSetting: (key, value) => stmts.setSetting.run(key, JSON.stringify(value)),
    deleteSetting: (key) => stmts.deleteSetting.run(key),
    getUser: (id) => stmts.getUser.get(id) ?? null,
    listUsers: () => stmts.listUsers.all(),
    allBots: () => stmts.allBots.all(),
    botIdsOf: (userId) => stmts.botsOf.all(userId).map((b) => b.id),
    /** Bans end every session of that user. */
    setBanned(id, banned) {
      stmts.setBanned.run(banned ? 1 : 0, id);
      if (banned) stmts.deleteUserSessions.run(id);
    },
    setUserLimit: (id, limit) => stmts.setUserLimit.run(limit, id),
    counts: () => stmts.counts.get(Date.now() - 7 * 24 * 60 * 60 * 1000),
  };
}
