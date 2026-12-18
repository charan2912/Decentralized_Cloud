# Authentication & CID Notification System

This document describes the authentication upgrade and CID notification system for the Decentralized Cloud prototype.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Authentication Methods](#authentication-methods)
   - [SIWE (Sign-In with Ethereum)](#siwe-sign-in-with-ethereum)
   - [OAuth 2.0 (Google)](#oauth-20-google)
   - [OAuth 2.0 (GitHub)](#oauth-20-github)
3. [JWT Session Management](#jwt-session-management)
4. [Login Page & Auth Guard](#login-page--auth-guard)
5. [API Reference](#api-reference)
6. [CID-to-User Association & Email Notifications](#cid-to-user-association--email-notifications)
7. [Database Schema](#database-schema)
8. [Setup Instructions](#setup-instructions)
9. [OAuth Redirect URIs](#oauth-redirect-uris)
10. [Testing](#testing)

---

## Architecture Overview

The authentication system provides three sign-in methods that all converge on JWT-based API authentication:

```
┌─────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────┐
│  MetaMask   │────▶│   SIWE       │────▶│              │     │          │
│  (EVM Wallet)│    │  (EIP-4361)  │     │              │     │          │
├─────────────┤     ├──────────────┤     │  JWT Service │     │ Database │
│  Google     │────▶│  OAuth 2.0   │────▶│              │────▶│ (SQLite) │
│  OAuth      │     │              │     │              │     │          │
├─────────────┤     ├──────────────┤     │              │     │          │
│  GitHub     │────▶│  OAuth 2.0   │────▶│              │     │          │
│  OAuth      │     │              │     │              │     │          │
└─────────────┘     └──────────────┘     └──────────────┘     └──────────┘
       │                    │                      │                 │
       └──── Frontend ──────┘         └── Backend (prototype/) ──────┘
```

**Key modules:**

- `prototype/auth.js` — SIWE verification, OAuth 2.0 flows, JWT issuance, auth middleware
- `prototype/db.js` — SQLite database for users and file metadata (via `better-sqlite3`)
- `prototype/emailService.js` — SMTP-based email notifications via `nodemailer`
- `frontend/components/AuthProvider.tsx` — React context for auth state
- `frontend/components/WalletButton.tsx` — MetaMask / SIWE connect button
- `frontend/components/OAuthButtons.tsx` — Google / GitHub login buttons

---

## Authentication Methods

### SIWE (Sign-In with Ethereum)

SIWE (EIP-4361) lets users authenticate with their Ethereum wallet (MetaMask, etc.).

**Flow:**

```
Frontend                          Backend
   │                                │
   │  GET /auth/nonce               │
   │───────────────────────────────▶│
   │  ◀──── { nonce }              │
   │                                │
   │  wallet.signMessage(message)   │
   │  (includes nonce, address,     │
   │   domain, uri, version,        │
   │   chainId, statement)          │
   │                                │
   │  POST /auth/siwe/verify        │
   │  { message, signature }        │
   │───────────────────────────────▶│
   │                                │  Verify signature + nonce
   │                                │  Lookup or create user
   │                                │  Issue JWT
   │  ◀─── { token, user }         │
   │                                │
```

**Implementation details:**

- Nonces are tracked server-side in a `Set`, removed after verification
- Wallet addresses are **EIP-55 checksummed** on the frontend (via viem `getAddress`) before the message is built — the `siwe` library rejects non-checksummed addresses with `INVALID_ADDRESS`
- Users are auto-created on first sign-in
- **Email collection:** wallets don't carry an email, so after a successful SIWE verify the frontend prompts for one if the user has none on file. This ensures CID notifications work for wallet logins too.

### OAuth 2.0 (Google)

Users authenticate through Google's OAuth 2.0 provider.

**Flow:**

```
Frontend                          Backend                    Google
   │                                │                         │
   │  GET /auth/google/authorize    │                         │
   │───────────────────────────────▶│                         │
   │  ◀──── { url }                │                         │
   │                                │                         │
   │  redirect to Google ──────────▶──── authorization ──────▶│
   │                                │                         │
   │                                │  ◀─── auth code ───────│
   │                                │  POST /auth/google/callback?code=...
   │                                │────────────────────────▶│
   │                                │  exchange code for token│
   │                                │◀────────────────────────│
   │                                │  GET /oauth2/v2/userinfo│
   │                                │◀────────────────────────│
   │                                │  Lookup or create user  │
   │                                │  Issue JWT              │
   │  ◀── redirect /auth/callback?token=...                   │
   │                                │                         │
   │  AuthProvider detects token    │                         │
   │  saves to localStorage        │                         │
   │  redirects to /               │                         │
```

### OAuth 2.0 (GitHub)

Identical flow to Google, using GitHub's OAuth API.

**Implementation notes:**

- GitHub may return `email: null` for users with private emails. The system attempts a separate `/user/emails` API call to discover the primary verified email.
- OAuth scopes: `read:user user:email`

---

## JWT Session Management

All three auth methods produce a signed JWT token.

| Parameter | Value |
|-----------|-------|
| Algorithm | HS256 |
| Secret | `JWT_SECRET` env var (auto-generated if not set) |
| Expiry | 7 days (configurable via `JWT_EXPIRES`) |
| Payload | `{ sub: user_id, wallet, email, provider }` |

**Client-side storage:** `localStorage` key `auth_token`

**Middleware:**

- `requireAuth` — rejects with 401 if no valid Bearer token
- `optionalAuth` — attaches `req.user` if token present, continues regardless

**Protected routes:**

| Method | Path | Auth Required | Description |
|--------|------|---------------|-------------|
| GET | `/auth/me` | Yes | Current user profile |
| GET | `/auth/files` | Yes | User's uploaded files |
| POST | `/auth/email` | Yes | Save an email (for wallet users) |
| POST | `/upload-file` | Optional | Associates file with user if authenticated |
| POST | `/submit-job` | Optional | Associates job with user if authenticated |

---

## Login Page & Auth Guard

The app enforces authentication at the route level:

- **`/login`** — the sign-in page (SIWE, Google, GitHub). If already authenticated, it redirects to `/`.
- **`/`** (dashboard) — shows a loading spinner while auth resolves, then **redirects to `/login`** if there's no authenticated user.
- **`/auth/callback`** — OAuth landing page; captures the JWT from the URL and routes to the dashboard.

**Logout:** available in the dashboard header and the account modal. It clears the stored JWT (`localStorage`) and redirects to `/login`.

**Auth context (`AuthProvider.tsx`):**
- Holds `{ user, loading, login(token), logout(), isAuthenticated }`.
- Persists the JWT in `localStorage` under `auth_token`.
- Watches the URL for an OAuth `?token=` and saves it before navigation completes.
- Re-fetches `/auth/me` on mount to restore the session across reloads.

---

## API Reference

### SIWE

#### `GET /auth/nonce`

Returns a one-time nonce for SIWE message creation.

```
Response: { "nonce": "abc123..." }
```

#### `POST /auth/siwe/verify`

Verifies a signed SIWE message and returns a JWT.

**Request:**
```json
{ "message": "domain wants you to sign in...", "signature": "0x..." }
```

**Response:**
```json
{ "token": "eyJ...", "user": { "id": "...", "email": null, "name": null, "walletAddress": "0x...", "authProvider": "siwe" } }
```

### OAuth 2.0

#### `GET /auth/{provider}/authorize`

Returns the OAuth authorization URL. `provider` is `google` or `github`.

**Response:** `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?...", "state": "..." }`

#### `GET /auth/{provider}/callback`

OAuth callback endpoint. Exchanges the code for a token, looks up/creates the user, issues JWT, and redirects to the frontend.

**Redirect:** `{FRONTEND_URL}/auth/callback?token=eyJ...`

### Authenticated Endpoints

All require `Authorization: Bearer <token>` header.

#### `GET /auth/me`

Returns the current user's profile.

**Response:**
```json
{ "user": { "id": "...", "email": "user@example.com", "name": "John", "avatar": "https://...", "walletAddress": "0x...", "authProvider": "google" } }
```

#### `GET /auth/files`

Returns the user's uploaded files.

**Response:**
```json
{ "files": [{ "id": "...", "cid": "Qm...", "file_name": "...", "file_size": 1234, "tx_hash": "0x...", "uploaded_at": "..." }] }
```

#### `POST /auth/email`

Saves an email on the current user (used by wallet users so CID notifications can be sent).

**Request:**
```json
{ "email": "you@example.com" }
```

**Response:**
```json
{ "user": { "id": "...", "email": "you@example.com", "name": null, "walletAddress": "0x...", "authProvider": "siwe" } }
```

**Errors:** `400` — `{ "error": "A valid email is required" }`

### Public Endpoints

#### `POST /upload-file`

Uploads a file to IPFS via Pinata. If authenticated, associates with user and queues email.

**Request:** `multipart/form-data` with `file` field

**Response:**
```json
{ "ok": true, "cid": "Qm...", "provider": "pinata", "gatewayUrl": "https://...", "fileName": "..." }
```

#### `GET /files/:cid`

Downloads a file by CID from IPFS gateway or local cache.

#### `POST /admin/send-emails`

Manually triggers pending email notifications.

---

## CID-to-User Association & Email Notifications

When a user uploads a file while authenticated, the CID is associated with their user record in the database. The notification flow (the server processes the anchor inline; the separate worker is optional):

```
Upload ─▶ db.files (cid + userId) ─▶ submit-job ─▶ processCid() submits to contract
                                                        │
                                                        ▼
                                              Update file.tx_hash
                                                        │
                                                        ▼
                                              user.email exists?
                                              ┌────┴────┐
                                             Yes        No
                                              │         (skip)
                                              ▼
                                    Send email with CID +
                                    gateway download link
                                              │
                                              ▼
                                    Mark file.emailed = 1
```

**Important (CID ownership):** `getFileByCid()` returns the **most recent** upload of a CID (`ORDER BY rowid DESC`). If the same file (same CID) is re-uploaded by a different user, the tx-hash email goes to the **latest owner** — not the first one who uploaded it.

**Email content:** Filename, size, CID, contract address, and a download link from the IPFS gateway.

**Email template:** HTML styled inline for maximum client compatibility.

**Configuration (`.env`):**

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your@email.com
SMTP_PASS=your-app-password
SMTP_FROM="Decentralized Cloud" <noreply@yourdomain.com>
```

**Notes on recipients:**
- OAuth (Google/GitHub) users get their email auto-populated from the provider.
- SIWE (MetaMask) users are **prompted to add an email** at login (or via the account modal) so they also receive notifications.
- If a user has no email on file, the notification is skipped (logged).

---

## Database Schema

SQLite via `better-sqlite3`. Database file at `prototype/data/cloud.db` (auto-created).

### `users`

| Column | Type | Notes |
|--------|------|-------|
| id | TEXT | UUID v4, primary key |
| email | TEXT | From OAuth profile (nullable for SIWE) |
| wallet_address | TEXT | Unique, for SIWE users |
| name | TEXT | Display name |
| avatar | TEXT | Profile picture URL |
| auth_provider | TEXT | `siwe`, `google`, or `github` |
| auth_provider_id | TEXT | OAuth provider's user ID |
| created_at | TEXT | ISO datetime |
| updated_at | TEXT | ISO datetime |

### `files`

| Column | Type | Notes |
|--------|------|-------|
| id | TEXT | UUID v4, primary key |
| user_id | TEXT | FK → users.id (nullable) |
| cid | TEXT | IPFS Content Identifier |
| file_name | TEXT | Original filename |
| mime_type | TEXT | MIME type |
| file_size | INTEGER | Bytes |
| encrypted | INTEGER | 0 or 1 |
| uploaded_at | TEXT | ISO datetime |
| tx_hash | TEXT | Contract transaction hash (populated by worker) |
| contract_address | TEXT | Contract that anchored the CID |
| emailed | INTEGER | 0=pending, 1=sent |

---

## Setup Instructions

### 1. Install Dependencies

```bash
cd prototype && npm install
cd frontend && npm install
```

### 2. Configure Environment

Edit `.env` (project root) and configure:

```bash
# Required for JWT (generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
JWT_SECRET=<random 64-char hex>

# For OAuth — https://console.cloud.google.com/apis/credentials
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...

# For OAuth — https://github.com/settings/developers
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...

# URLs for OAuth redirects
FRONTEND_URL=http://localhost:3000
BASE_URL=http://localhost:3001

# For email notifications (Gmail: use an App Password from
# https://myaccount.google.com/apppasswords — 2FA must be enabled)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your@email.com
SMTP_PASS=your-16-char-app-password
```

### 3. Run

```bash
npm run dev
```

### 4. Use

- Open `http://localhost:3000` — the app routes to `/login` when unauthenticated
- Sign in with **MetaMask (SIWE)**, **Google**, or **GitHub** (wallet users are asked for an email on first login)
- Upload a file — the CID is associated with your account
- Submit the job — when the CID is anchored on-chain, an email with the CID + download link goes to the file owner
- **Sign out** from the dashboard header or the account modal — returns to `/login`

---

## OAuth Redirect URIs

When configuring OAuth providers, use these callback URLs:

| Provider | Callback URL |
|----------|-------------|
| Google | `http://localhost:3001/auth/google/callback` |
| GitHub | `http://localhost:3001/auth/github/callback` |

For production, replace `localhost:3001` with your deployed backend URL and set `FRONTEND_URL` accordingly.

### Google OAuth Setup

1. Go to https://console.cloud.google.com/apis/credentials
2. Create an OAuth 2.0 Client ID (Web application)
3. Add `http://localhost:3001/auth/google/callback` to Authorized redirect URIs
4. Copy Client ID and Client Secret to `.env`

### GitHub OAuth Setup

1. Go to https://github.com/settings/developers
2. Create a new OAuth App
3. Set Authorization callback URL to `http://localhost:3001/auth/github/callback`
4. Copy Client ID and generate Client Secret → add to `.env`

### Email (Dev Mode)

Install Mailpit for local email testing:

```bash
# macOS
brew install mailpit && mailpit

# Windows (scoop)
scoop install mailpit && mailpit

# Or use Docker
docker run -d -p 1025:1025 -p 8025:8025 axllent/mailpit
```

Mailpit UI: `http://localhost:8025`
