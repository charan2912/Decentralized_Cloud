const jwt = require('jsonwebtoken');
const { SiweMessage, generateNonce } = require('siwe');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { v4: uuidv4 } = require('uuid');

/* ── JWT config — read .env directly as fallback ── */
function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  /* Try to read from .env file directly */
  try {
    const envPath = path.resolve(__dirname, '../.env');
    const content = fs.readFileSync(envPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const sep = trimmed.indexOf('=');
      if (sep === -1) continue;
      const key = trimmed.slice(0, sep).trim();
      if (key === 'JWT_SECRET') {
        const val = trimmed.slice(sep + 1).trim().replace(/^['"]|['"]$/g, '');
        if (val) return val;
      }
    }
  } catch {}
  /* Last resort — ephemeral secret */
  const s = crypto.randomBytes(32).toString('hex');
  console.warn('⚠  JWT_SECRET not set, using ephemeral random secret (invalid on restart).');
  return s;
}

const JWT_SECRET = loadSecret();
const JWT_EXPIRES = process.env.JWT_EXPIRES || '7d';

/* ── OAuth config — read lazily so tests can set env vars before calling ── */

function getOAuthConfig() {
  return {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      userInfoUrl: 'https://www.googleapis.com/oauth2/v2/userinfo',
      scope: 'openid email profile',
    },
    github: {
      clientId: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
      authorizeUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      userInfoUrl: 'https://api.github.com/user',
      scope: 'read:user user:email',
    },
  };
}

const BASE_URL = process.env.BASE_URL || 'http://localhost:3001';

/* ── Token helpers ── */

function issueToken(user) {
  return jwt.sign(
    { sub: user.id, wallet: user.wallet_address, email: user.email, provider: user.auth_provider },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

/* ── Auth middleware ── */

function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }
  try {
    const payload = verifyToken(header.slice(7));
    const user = db.getUserById(payload.sub);
    if (!user) return res.status(401).json({ error: 'User not found' });
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function optionalAuth(req, _res, next) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    try {
      const payload = verifyToken(header.slice(7));
      req.user = db.getUserById(payload.sub);
    } catch { /* noop */ }
  }
  next();
}

/* ── SIWE (Sign-In with Ethereum) ── */

const nonces = new Set();

function siweNonce(_req, res) {
  const nonce = generateNonce();
  nonces.add(nonce);
  res.json({ nonce });
}

async function siweVerify(req, res) {
  try {
    const { message, signature } = req.body;
    if (!message || !signature) {
      return res.status(400).json({ error: 'message and signature required' });
    }

    const siwe = new SiweMessage(message);
    const fields = await siwe.verify({ signature, nonce: siwe.nonce, time: new Date() });

    nonces.delete(siwe.nonce);

    const wallet = fields.data.address.toLowerCase();
    let user = db.getUserByWallet(wallet);

    if (!user) {
      user = db.createUser({
        id: uuidv4(),
        walletAddress: wallet,
        name: fields.data.statement || null,
        authProvider: 'siwe',
      });
    }

    const token = issueToken(user);
    res.json({ token, user: sanitize(user) });
  } catch (err) {
    res.status(401).json({ error: 'SIWE verification failed: ' + err.message });
  }
}

/* ── OAuth 2.0 (Google / GitHub) ── */

function oauthAuthorize(req, res) {
  const provider = req.params.provider;
  const config = getOAuthConfig()[provider];
  if (!config || !config.clientId) {
    return res.status(400).json({ error: `OAuth provider "${provider}" not configured` });
  }

  const state = crypto.randomBytes(16).toString('hex');
  const url = new URL(config.authorizeUrl);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', `${BASE_URL}/auth/${provider}/callback`);
  url.searchParams.set('scope', config.scope);
  url.searchParams.set('state', state);
  url.searchParams.set('response_type', 'code');
  if (provider === 'google') url.searchParams.set('access_type', 'online');

  res.json({ url: url.toString(), state });
}

async function oauthCallback(req, res) {
  const provider = req.params.provider;
  const config = getOAuthConfig()[provider];
  const { code, state } = req.query;

  if (!code) return res.status(400).json({ error: 'Authorization code required' });

  try {
    /* Exchange code for token */
    const tokenRes = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: `${BASE_URL}/auth/${provider}/callback`,
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(401).json({ error: 'Failed to exchange code', detail: tokenData });
    }

    /* Fetch user info */
    const userRes = await fetch(config.userInfoUrl, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await userRes.json();

    /* Map profile to our user model */
    let email, name, avatar, providerId;
    if (provider === 'google') {
      email = profile.email;
      name = profile.name;
      avatar = profile.picture;
      providerId = profile.id;
    } else if (provider === 'github') {
      email = profile.email;
      name = profile.name || profile.login;
      avatar = profile.avatar_url;
      providerId = String(profile.id);
      /* GitHub needs separate email fetch if scope allows and no public email */
      if (!email) {
        try {
          const emailRes = await fetch('https://api.github.com/user/emails', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` },
          });
          const emails = await emailRes.json();
          const primary = Array.isArray(emails) && emails.find(e => e.primary);
          if (primary) email = primary.email;
        } catch { /* noop */ }
      }
    }

    let user = db.getUserByAuthProvider(provider, providerId);
    if (!user) {
      user = db.createUser({
        id: uuidv4(),
        email,
        name,
        avatar,
        authProvider: provider,
        authProviderId: providerId,
      });
    } else {
      user = db.updateUser(user.id, { email, name, avatar });
    }

    const token = issueToken(user);
    /* Redirect back to frontend with token */
    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/auth/callback?token=${token}`);
  } catch (err) {
    res.status(500).json({ error: 'OAuth callback failed: ' + err.message });
  }
}

/* ── User info / profile ── */

function me(req, res) {
  res.json({ user: sanitize(req.user) });
}

function listMyFiles(req, res) {
  const files = db.getUserFiles(req.user.id);
  res.json({ files });
}

/* ── Set email (for wallet users who want CID notifications) ── */

function updateEmail(req, res) {
  try {
    const { email } = req.body;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email is required' });
    }

    const user = db.updateUser(req.user.id, { email: email.trim().toLowerCase() });
    res.json({ user: sanitize(user) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

/* ── Helpers ── */

function sanitize(user) {
  if (!user) return null;
  return { id: user.id, email: user.email, name: user.name, avatar: user.avatar, walletAddress: user.wallet_address, authProvider: user.auth_provider };
}

/* ── Register routes ── */

function registerRoutes(app) {
  /* SIWE */
  app.get('/auth/nonce', siweNonce);
  app.post('/auth/siwe/verify', siweVerify);

  /* OAuth2 */
  app.get('/auth/:provider/authorize', oauthAuthorize);
  app.get('/auth/:provider/callback', oauthCallback);

  /* Protected */
  app.get('/auth/me', requireAuth, me);
  app.get('/auth/files', requireAuth, listMyFiles);
  app.post('/auth/email', requireAuth, updateEmail);
}

module.exports = {
  registerRoutes, requireAuth, optionalAuth, issueToken, verifyToken, sanitize,
  siweNonce, siweVerify, oauthAuthorize, oauthCallback, me, listMyFiles, updateEmail,
};
