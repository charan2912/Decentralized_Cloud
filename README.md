# Decentralized Cloud Gateway

A full-stack decentralized cloud gateway prototype combining **Web2 authentication and execution** with **IPFS content-addressed storage** and **Ethereum smart-contract anchoring**, alongside an **embedded Markovian queueing model with `(f, r)` failure-and-repair dynamics** (plus legacy `(α, β)` regression helpers and a discrete-event simulator) for availability analysis.

## Features

- **Three Authentication Methods → Unified JWT:**
  - **MetaMask / Sign-In with Ethereum (SIWE, EIP-4361)** with EIP-55 address checksumming
  - **Google OAuth 2.0**
  - **GitHub OAuth 2.0**
- **IPFS File Storage & Retrieval:** Uploads files through **Pinata** and downloads them by CID with owner access checks (`GET /files/:cid`).
- **Batched On-Chain Anchoring:** Anchors arrays of IPFS CIDs to the `DecentralizedCloud` Solidity `^0.8.28` smart contract (`postBlock`, capped at `MAX_BATCH_SIZE = 64`). Works against either a **local Hardhat node** or **Ethereum Sepolia**.
- **Email Notifications:** Sends CID + gateway download links via SMTP (`nodemailer`) after anchoring; gracefully logs emails in dev mode when SMTP is unconfigured.
- **Optional Queue Worker:** Uses Bull + Redis when available, and automatically falls back to inline background processing + an in-memory job store when Redis is not running.
- **Embedded Markovian Queueing Model & Simulator:** Includes the `(f, r)` failure-and-repair steady-state balance solver (`solveUniformizedFR` in `scripts/model/ctmc.js`, supporting throttled and open-loop ingress and stage-decomposed `(f_σ, r_σ)`), plus legacy `(α, β)` regression helpers and a Gillespie discrete-event simulator under `scripts/model/`.

---

## Project Structure

```text
Decentralized_cloud/
├── contracts/                  # Solidity ^0.8.28 contracts & Foundry unit tests (*.t.sol)
├── test/                       # Hardhat 3 + viem integration tests (*.ts)
├── ignition/                   # Hardhat Ignition deployment modules
├── scripts/
│   ├── deploy-contract.ts      # Deploys DecentralizedCloud to the configured network
│   ├── start-dev.js            # Convenience launcher (Hardhat node, Redis, backend, worker, frontend)
│   └── model/                  # Embedded Markovian (f, r) solver, legacy (α, β) helpers, simulator & tests
├── prototype/                  # Express 5 backend gateway (port 3001)
│   ├── server.js               # API routes, IPFS upload/download, inline batch anchoring
│   ├── auth.js                 # SIWE, Google/GitHub OAuth 2.0, JWT middleware
│   ├── db.js                   # SQLite persistence via better-sqlite3 (auto-created)
│   ├── ipfsService.js          # Pinata IPFS upload and gateway retrieval
│   ├── contractClient.js       # viem client for local Hardhat or Sepolia
│   ├── emailService.js         # Nodemailer SMTP notifications (dev no-op fallback)
│   ├── worker.js               # Optional Bull/Redis background worker
│   ├── lib/                    # Batching, stage gates, and backpressure admission gate
│   └── test/                   # Backend node:test suite
├── frontend/                   # Next.js 16 + React 19 dashboard & login UI (port 3000)
├── docs/                       # Additional docs (AUTH.md, FUNCTION_TOKENIZATION.md)
├── hardhat.config.ts           # Hardhat 3 configuration
└── .env.example                # Environment variable template (copy to .env)
```

---

## 1. Prerequisites — Software & Libraries to Install

Install the following before cloning and running the app:

| Software | Version | Required? | Purpose / Notes |
|---|---|---|---|
| **Git** | Latest | Required | Clone the repository |
| **Node.js** | `>= 18.0.0` (tested on `v24.18.0`) | Required | Runs Hardhat, backend API, tests, and Next.js frontend |
| **npm** | `>= 9.0.0` (tested on `11.16.0`) | Required | Comes bundled with Node.js |
| **MetaMask browser extension** | Latest | Required for SIWE wallet login | Install from [metamask.io](https://metamask.io/download/) |
| **C/C++ build tools + Python 3** | Platform default | Conditional | Only needed if `better-sqlite3` has no prebuilt binary for your Node version (Windows: Visual Studio Build Tools "Desktop development with C++"; macOS: `xcode-select --install`; Ubuntu/Debian: `sudo apt install build-essential python3`) |
| **Redis** | `>= 6` | Optional | Enables Bull queue + `prototype/worker.js`. Without Redis, `prototype/server.js` falls back automatically to inline processing. |
| **Mailpit** | Latest | Optional | Local SMTP sink on port `1025` for testing email notifications without Gmail |

All JavaScript/TypeScript packages (`hardhat`, `viem`, `express`, `better-sqlite3`, `siwe`, `jsonwebtoken`, `nodemailer`, `bull`, `next`, `react`, `tailwindcss`, etc.) are installed automatically via `npm install` in Step 4.

---

## 2. Accounts to Create & API Keys Needed

You can run the project in **Local-Only Mode** (minimal setup) or **Full Live Mode** (Pinata IPFS + Sepolia + OAuth + Email).

| Service | Required? | Account / Setup Steps | `.env` Variable(s) |
|---|---|---|---|
| **JWT Secret** *(local)* | **Required** | No account needed. Generate a random secret:<br>`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | `JWT_SECRET` |
| **Pinata** *(IPFS)* | **Required for file upload & download** | 1. Create a free account at [pinata.cloud](https://app.pinata.cloud/)<br>2. Go to **API Keys → New Key** (grant `pinFileToIPFS` permission)<br>3. Copy the **JWT** *(recommended)* or both **API Key** and **API Secret** | `PINATA_JWT` *(or `PINATA_API_KEY` + `PINATA_SECRET`)*, `PINATA_GATEWAY_URL` |
| **Infura** or **Alchemy** *(Ethereum RPC)* | Optional *(only for Sepolia testnet)* | 1. Create a free account at [infura.io](https://www.infura.io/) or [alchemy.com](https://www.alchemy.com/)<br>2. Create an app on **Ethereum Sepolia**<br>3. Copy the HTTPS RPC URL | `RPC_URL`, `SEPOLIA_RPC_URL` |
| **Test Wallet + Sepolia ETH** | Optional *(only for Sepolia testnet)* | 1. Create a **dedicated throwaway test wallet** in MetaMask (never use a wallet holding real funds!)<br>2. Export its private key for `.env` only<br>3. Fund it with free test ETH from a Sepolia faucet (e.g., [cloud.google.com/application/web3/faucet/ethereum/sepolia](https://cloud.google.com/application/web3/faucet/ethereum/sepolia) or [sepoliafaucet.com](https://sepoliafaucet.com/)) | `PRIVATE_KEY`, `SEPOLIA_PRIVATE_KEY` |
| **GitHub OAuth App** | Optional *(for GitHub login)* | 1. Go to **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**<br>2. **Homepage URL:** `http://localhost:3000`<br>3. **Authorization callback URL:** `http://localhost:3001/auth/github/callback`<br>4. Copy the Client ID and generate a Client Secret | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| **Google Cloud OAuth 2.0** | Optional *(for Google login)* | 1. Open [console.cloud.google.com](https://console.cloud.google.com/) → create/select a project<br>2. Configure **OAuth consent screen** (External, add your test email)<br>3. Go to **Credentials → Create Credentials → OAuth client ID → Web application**<br>4. **Authorized JavaScript origin:** `http://localhost:3000`<br>5. **Authorized redirect URI:** `http://localhost:3001/auth/google/callback`<br>6. Copy Client ID and Client Secret | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| **SMTP Email (e.g., Gmail)** | Optional *(for CID notification emails)* | 1. Turn on 2-Step Verification in your Google account<br>2. Create an App Password at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)<br>3. Use `smtp.gmail.com`, port `587`, `SMTP_SECURE=false` *(if omitted, emails are logged to the console)* | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` |

> **Local-only quick option:** To explore the UI, SIWE wallet login, smart contract anchoring, and test suites **without** Infura, Sepolia ETH, OAuth apps, SMTP, or Redis, you only need Node.js, MetaMask, and `JWT_SECRET` in `.env` (add `PINATA_JWT` whenever you want to upload/download real files on IPFS).

---

## 3. Clone the Repository

```bash
git clone https://github.com/charan2912/Decentralized_Cloud.git
cd Decentralized_Cloud
```

---

## 4. Install Dependencies

This repository has **three** separate `package.json` files (root Hardhat/tooling, backend `prototype/`, and Next.js `frontend/`). Install all three:

```bash
# 1. Root dependencies (Hardhat, viem, scripts)
npm install

# 2. Backend gateway dependencies
cd prototype
npm install
cd ..

# 3. Frontend dashboard dependencies
cd frontend
npm install
cd ..
```

---

## 5. Configure Environment Variables (`.env`)

Copy `.env.example` to `.env` in the **repository root**:

```bash
# macOS / Linux / Git Bash
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

Open `.env` and fill in the values you need:

```env
# ── Option A: Local Hardhat Network (default, no test ETH needed) ──
RPC_URL=http://127.0.0.1:8545
PRIVATE_KEY=
CONTRACT_ADDRESS=
NETWORK_NAME=local

# ── Option B: Sepolia Testnet (comment out Option A if using Sepolia) ──
# RPC_URL=https://sepolia.infura.io/v3/YOUR_INFURA_PROJECT_ID
# PRIVATE_KEY=YOUR_DEDICATED_TEST_WALLET_PRIVATE_KEY
# CONTRACT_ADDRESS=YOUR_DEPLOYED_CONTRACT_ADDRESS
# NETWORK_NAME=sepolia

# ── Used by `npm run deploy:sepolia` (hardhat.config.ts) ──
SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/YOUR_INFURA_PROJECT_ID
SEPOLIA_PRIVATE_KEY=YOUR_DEDICATED_TEST_WALLET_PRIVATE_KEY

# ── Pinata (IPFS file storage) ──
PINATA_JWT=YOUR_PINATA_JWT
PINATA_API_KEY=
PINATA_SECRET=
PINATA_GATEWAY_URL=https://gateway.pinata.cloud/ipfs

# ── JWT Session Secret (REQUIRED) ──
JWT_SECRET=PASTE_64_HEX_CHAR_RANDOM_SECRET_HERE
JWT_EXPIRES=7d

# ── OAuth 2.0 (Optional) ──
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# ── URLs ──
FRONTEND_URL=http://localhost:3000
BASE_URL=http://localhost:3001

# ── SMTP Email (Optional — leave SMTP_HOST empty for console no-op) ──
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM="Decentralized Cloud" <noreply@example.com>
```

> **Important:** `.env` is listed in `.gitignore`. Never commit `.env`, private keys, API keys, OAuth secrets, or `prototype/data/cloud.db`.

---

## 6. Compile & Deploy the Smart Contract

### Step 6a — Compile Contracts (Required for both local and Sepolia)

```bash
npx hardhat compile
```

This generates the contract ABI/bytecode artifact under `artifacts/contracts/DecentralizedCloud.sol/DecentralizedCloud.json`, which `prototype/contractClient.js` requires.

### Step 6b — Choose Local Hardhat Node **OR** Sepolia Testnet

#### Option A: Local Hardhat Node *(easiest for development)*
Start a local Ethereum node in its own terminal and leave it running:

```bash
npx hardhat node
```

When `RPC_URL=http://127.0.0.1:8545` and both `PRIVATE_KEY` and `CONTRACT_ADDRESS` are blank, the backend automatically uses Hardhat test account #0 and deploys `DecentralizedCloud` on startup.

#### Option B: Ethereum Sepolia Testnet
Ensure `SEPOLIA_RPC_URL` and `SEPOLIA_PRIVATE_KEY` are set in `.env` and that your test wallet has Sepolia ETH, then run:

```bash
npm run deploy:sepolia
```

Copy the printed address (`Deployed to 0x...`) into `CONTRACT_ADDRESS` in `.env`, and set `RPC_URL`, `PRIVATE_KEY`, and `NETWORK_NAME=sepolia`.

---

## 7. Run the Application

### Recommended: Run Backend + Frontend Manually (Works without Redis)

Open separate terminals from the repository root:

```bash
# Terminal 1 (only if using Option A local Hardhat node)
npx hardhat node

# Terminal 2: Backend Gateway (http://localhost:3001)
cd prototype
node server.js

# Terminal 3: Next.js Frontend (http://localhost:3000)
cd frontend
npm run dev
```

*(Note: `prototype/server.js` processes CID anchoring inline, so you do **not** need to run Redis or `prototype/worker.js` for normal local usage.)*

### Alternative: One-Command Launcher (Requires Redis on PATH)

```bash
npm run dev
```

`scripts/start-dev.js` compiles contracts, starts a local Hardhat node (if port `8545` is free), starts `redis-server` (if port `6379` is free), and launches the backend, worker, and frontend together.

> **Heads up:** Running both inline processing in `server.js` and `worker.js` against the same live wallet simultaneously can produce duplicate nonce/transaction warnings. For reliable live Sepolia testing, use the manual 2-terminal flow above.

---

## 8. Verify Everything Works

1. Open **http://localhost:3000** — you should be redirected to `/login`.
2. Sign in using:
   - **MetaMask (SIWE):** Works immediately with no OAuth setup. New wallet users are prompted for an email address for CID notifications.
   - **Google / GitHub OAuth:** Works once the corresponding Client ID, Secret, and callback URI are configured in Step 2.
3. Upload a file on the dashboard (`POST /upload-file` → Pinata IPFS → CID returned).
4. Wait for on-chain anchoring (frontend polls `GET /jobs/:id`; check console logs for tx hash and contract address).
5. Retrieve your file via the dashboard (`GET /files/:cid`).
6. If SMTP is configured, verify receipt of the confirmation email; otherwise check Terminal 2 logs for `Would send email to ...`.

---

## 9. Running Tests & Analytical Model Scripts

All automated tests run locally with temporary/mocked resources and do **not** require live Pinata, OAuth, SMTP, or Sepolia credentials:

```bash
# 1. Smart contract unit & integration tests (Hardhat 3 + Foundry + viem)
npx hardhat test

# 2. Backend gateway, DB, auth, email & admission-gate tests (node:test)
cd prototype
node --test test/db.test.js test/auth.test.js test/email.test.js test/integration.test.js
cd ..

# 3. Embedded Markovian (f, r) solver, legacy (α, β) helpers & DES tests
npm run test:model

# 4. Cross-validation sweep comparing solver vs. simulation
node scripts/model/validate.js

# 5. Frontend lint check
cd frontend
npm run lint
cd ..
```

---

## 10. Troubleshooting

| Issue | Fix |
|---|---|
| `Contract artifact not found ... Run "npx hardhat compile" first` | Run `npx hardhat compile` from the repository root before starting `prototype/server.js`. |
| `better-sqlite3` fails during `npm install` in `prototype/` | Install C/C++ build tools + Python 3 (see Step 1) and retry `npm install`. |
| `OAuth provider "google"/"github" not configured` | Add the matching `*_CLIENT_ID` and `*_CLIENT_SECRET` to the **root** `.env` and restart `node server.js`. |
| OAuth `redirect_uri_mismatch` | Verify callback URLs exactly match `http://localhost:3001/auth/google/callback` and `http://localhost:3001/auth/github/callback`. |
| `Redis unavailable, falling back to inline processing` | Normal when Redis isn't installed — uploads and anchoring still work via the in-memory store. |
| `No Pinata credentials configured` | Set `PINATA_JWT` (or `PINATA_API_KEY` + `PINATA_SECRET`) in `.env` and restart `node server.js`. |
| `SIWE verification failed` / `INVALID_ADDRESS` | Ensure MetaMask is unlocked and connected; the frontend EIP-55-checksums addresses automatically. |
| Sepolia deploy fails with missing `SEPOLIA_RPC_URL` / `SEPOLIA_PRIVATE_KEY` | Hardhat 3 reads `SEPOLIA_RPC_URL` and `SEPOLIA_PRIVATE_KEY` specifically (not `RPC_URL` / `PRIVATE_KEY`). Set both in `.env`. |
| `EMAIL: SMTP not configured` | Expected in local dev when `SMTP_HOST` is blank — emails are printed to the backend console instead. |

---

## 11. Security Notes

- Always use a **dedicated test wallet** with only Sepolia faucet ETH — never put a mainnet private key in `.env`.
- Do **not** commit `.env`, `*.db` / `*.sqlite*`, `*.pem`, `*.key`, or `prototype/data/`.
- `JWT_SECRET` should be a cryptographically random value (at least 32 bytes / 64 hex chars). If unset, the backend generates an ephemeral secret on startup and invalidates existing sessions on restart.
- The `DecentralizedCloud` contract records immutable CID provenance only; off-chain computation correctness is orthogonal to ledger anchoring.
- Further architectural details: [docs/AUTH.md](docs/AUTH.md) and [docs/FUNCTION_TOKENIZATION.md](docs/FUNCTION_TOKENIZATION.md).
