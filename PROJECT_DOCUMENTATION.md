# Decentralized Cloud — Architecture & Technology Documentation

> **Project:** Decentralized Cloud (dCloud) Availability Under Single-Point-of-Failure: Embedded Markovian Queueing Model with `(f, r)` Failure-and-Repair Dynamics  
> **Stack:** Hardhat 3 · Solidity · viem · Next.js 16 · Node.js · Bull/Redis · Pinata/IPFS · SIWE · OAuth 2.0 · SQLite · SMTP  


---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [On-Chain vs Off-Chain Data Classification](#2-on-chain-vs-off-chain-data-classification)
    - 2.1 Data Storage Matrix
    - 2.2 On-Chain Storage
    - 2.3 Off-Chain Storage
    - 2.4 Why This Separation Matters
3. [System Architecture Overview](#3-system-architecture-overview)
4. [Technology Stack](#4-technology-stack)
    - 4.1 Smart Contract Layer (Web3)
    - 4.2 Backend Orchestration Layer (Web2)
    - 4.3 Frontend Layer (Web2)
    - 4.4 IPFS Storage Layer
    - 4.5 Developer Tooling
5. [Web2 vs Web3](#5-web2-vs-web3)
6. [Gas Economics — Where & When Sepolia ETH Is Consumed](#6-gas-economics--where--when-sepolia-eth-is-consumed)
    - 6.1 Transaction Lifecycle & Gas Consumption
    - 6.2 Cost Breakdown by Operation
    - 6.3 Where Exactly ETH Is Spent
    - 6.4 Wallet Balance Tracking
7. [Complete Data Flow — Exhaustive File Lifecycle](#7-complete-data-flow--exhaustive-file-lifecycle)
    - 7.1 Stage 0: Prerequisites
    - 7.2 Stage 1: File Ingestion
    - 7.3 Stage 2: Job Queuing
    - 7.4 Stage 3: Web2 → Web3 Bridge
    - 7.5 Stage 4: File Tracking & Verification
    - 7.6 Stage 5: File Retrieval & Decryption
    - 7.7 Complete End-to-End Trace
    - 7.8 File Tracking Matrix
8. [Smart Contract Specification](#8-smart-contract-specification)
9. [API Reference](#9-api-reference)
10. [Authentication & Identity](#10-authentication--identity)
11. [Deployment Pipeline](#11-deployment-pipeline)
12. [Security Considerations](#12-security-considerations)
13. [Enterprise Extensibility](#13-enterprise-extensibility)
14. [References](#14-references)

---

## 1. Executive Summary

The Decentralized Cloud prototype implements a **three-stage pipeline** that bridges traditional Web2 infrastructure with blockchain-based Web3 anchoring. Users authenticate through a **three-method auth system** (SIWE wallet login, OAuth 2.0 via Google/GitHub, and JWT sessions), upload files through a web interface, the content is stored on IPFS (InterPlanetary File System) via Pinata, and the resulting content identifier (CID) is submitted as a transaction to a Solidity smart contract on the Ethereum Sepolia testnet. On-chain anchoring triggers an **email notification** to the file owner with their CID and download link.

The system serves as a practical demonstration of how legacy cloud workflows can be augmented with blockchain guarantees — immutability, transparency, and decentralized verification — without requiring end users to interact directly with cryptocurrency wallets or smart contracts.

```
┌─────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Web App   │ ──▶ │   API Queue  │ ──▶ │ IPFS Storage │ ──▶ │   On-Chain   │
│  (Web2 UI)  │     │  (Bull/Redis)│     │   (Pinata)   │     │  (Smart      │
│             │     │              │     │              │     │   Contract)  │
│  Next.js 16 │     │  Express.js  │     │  IPFS CID    │     │  Solidity on │
│  + Tailwind │     │  + SQLite    │     │  ← returned  │     │  Sepolia     │
└─────────────┘     └──────────────┘     └──────────────┘     └──────────────┘
       │                   │                                            │
  ┌────┴────┐         ┌────┴────┐                                  ┌────┴────┐
  │ SIWE    │         │  Auth   │                                  │  Email  │
  │ OAuth2  │         │  JWT    │                                  │  CID    │
  │ (login) │         │  (users)│                                  │  notify │
  └─────────┘         └─────────┘                                  └─────────┘
```

### Recent Major Changes (v2.0)

The prototype has been significantly extended since the original v1.0 pipeline:

| Area | v1.0 | v2.0 |
|---|---|---|
| **Authentication** | None (open CORS) | SIWE (MetaMask) + OAuth 2.0 (Google/GitHub) + JWT |
| **Persistence** | In-memory `Map` (lost on restart) | SQLite via better-sqlite3 (`users` + `files` tables) |
| **CID ownership** | Files not tied to a user | Every file linked to its uploader; CID → user mapping |
| **Notifications** | None | SMTP email with CID + gateway download link on anchor |
| **Login page** | None (dashboard first) | Dedicated `/login` with 3D ledger design, auth-guarded dashboard |
| **Job processing** | Separate worker process (Bull/Redis) | Server processes inline; queue optional |
| **Frontend design** | Generic cyan/emerald dark theme | "Certified Ledger" system (vermilion seal, brass, mono data type) |

---

## 2. On-Chain vs Off-Chain Data Classification

A critical architectural decision in any decentralized application is determining which data resides **on-chain** (on the Ethereum blockchain) versus **off-chain** (on traditional servers, IPFS, or local storage). This distinction drives cost, performance, and trust properties.

### 2.1 Data Storage Matrix

| Data Element | Stored On-Chain | Stored Off-Chain | Rationale |
|---|---|---|---|
| **IPFS Content Identifier (CID)** | ✅ Yes — `ipfsCIDs[]` array in smart contract | ✅ Also in the `files` table (SQLite) for lookup + ownership | The CID is a small, fixed-size string (~46 bytes) — cheap to store on-chain. It serves as the cryptographic link between the blockchain and the actual file content. |
| **File Binary Content** | ❌ No | ✅ IPFS via Pinata | File content is too large and too expensive to store on Ethereum (gas cost scales with data size). Stored on IPFS, a content-addressed peer-to-peer network. |
| **Upload Timestamp** | ✅ Yes — embedded in the block timestamp | ✅ Also tracked by the backend | The Ethereum block timestamp is immutable and provides a decentralized time anchor. |
| **Uploader Identity (Sender Address)** | ✅ Yes — `tx.origin` / `msg.sender` | ❌ Not stored | Every Ethereum transaction carries the sender's address, which is permanently recorded in the block. |
| **Transaction Hash** | ✅ Yes — inherent in the block | ✅ Returned to frontend | The tx hash is the on-chain receipt. It can be used to look up the transaction on any block explorer (Etherscan). |
| **File Metadata (name, size, MIME type)** | ❌ No | ✅ Server-side Map | Metadata is large, variable-length, and not needed for verification. Storing it on-chain would waste gas. |
| **Encryption Passphrase** | ❌ No | ❌ Not stored anywhere | The passphrase is ephemeral — entered by the user in the browser and never transmitted to any server. If lost, the file cannot be decrypted. |
| **Job Queue State** | ❌ No | ✅ Redis / Bull Queue | Transient operational state with no long-term value. |
| **Event Logs** | ✅ Yes — `CIDPosted` event | ❌ Not stored | Events are emitted by the contract and stored in the transaction receipt's logs. They can be queried via RPC or indexed by services like Etherscan. |

### 2.2 On-Chain Storage: What Gets Written to the Blockchain

```
┌─────────────────────────────────────────────────────────────┐
│                    ETHEREUM BLOCK                           │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐    │
│  │  Transaction                                        │    │
│  │  ┌───────────────────────────────────────────────┐  │    │
│  │  │  From:    0xeb10...Df81E9                     │  │    │
│  │  │  To:      <CONTRACT_ADDRESS>                  │  │    │
│  │  │  Data:    postBlock(["QmXyz123..."])          │  │    │
│  │  │  Value:   0 ETH (no transfer, just gas)       │  │    │
│  │  │  Gas:     54,076 gas used                     │  │    │
│  │  └───────────────────────────────────────────────┘  │    │
│  │                                                     │    │
│  │  ┌───────────────────────────────────────────────┐  │    │
│  │  │  Event: CIDPosted                             │  │    │
│  │  │    cid: "QmXyz123..."                         │  │    │
│  │  └───────────────────────────────────────────────┘  │    │
│  │                                                     │    │
│  │  ┌───────────────────────────────────────────────┐  │    │
│  │  │  State Change: ipfsCIDs[] now includes CID    │  │    │
│  │  └───────────────────────────────────────────────┘  │    │
│  └─────────────────────────────────────────────────────┘    │
│                                                             │
│  Block Confirmations: ✓✓✓✓✓✓✓✓✓✓✓✓                      │
└─────────────────────────────────────────────────────────────┘
```

### 2.3 Off-Chain Storage: What Stays on Traditional Infrastructure

```
┌─────────────────────────────────────────────────────────────┐
│                    SERVER SIDE (Web2)                       │
│                                                             │
│  ┌──────────────────────┐  ┌──────────────────────────┐     │
│  │  In-Memory Map       │  │  IPFS (via Pinata)       │     │
│  │                      │  │                          │     │
│  │  cid → {             │  │  Content stored by hash: │     │
│  │    fileName,         │  │  QmXyz123... → [...bytes]│     │
│  │    mimeType,         │  │                          │     │
│  │    size,             │  │  Retrievable via:        │     │
│  │    uploadedAt,       │  │  https://gateway.pinata  │     │
│  │    provider,         │  │    .cloud/ipfs/<cid>     │     │
│  │    gatewayUrl,       │  │                          │     │
│  │    localPath         │  │  Pinned for persistence  │     │
│  │  }                   │  │                          │     │
│  └──────────────────────┘  └──────────────────────────┘     │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐    │
│  │  Bull Queue (Redis)                                 │    │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐             │    │
│  │  │ Job #23  │ │ Job #24  │ │ Job #25  │  ...        │    │
│  │  │ cid:...  │ │ cid:...  │ │ cid:...  │             │    │
│  │  └──────────┘ └──────────┘ └──────────┘             │    │
│  └─────────────────────────────────────────────────────┘    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 2.4 Why This Separation Matters

| Property | On-Chain | Off-Chain |
|---|---|---|
| **Immutability** | ✅ Once written, data cannot be altered or deleted | ❌ Server operator can modify or delete data |
| **Transparency** | ✅ Anyone can verify via a block explorer | ❌ Requires trust in the server operator |
| **Cost** | ❌ Expensive — each byte costs gas (~16 gas per byte) | ✅ Cheap — storage costs fractions of a cent |
| **Speed** | ❌ ~12 seconds per transaction (block time) | ✅ Milliseconds |
| **Capacity** | ❌ Limited — blocks have gas limits (~30M gas) | ✅ Virtually unlimited |
| **Data Availability** | ✅ Forever, as long as the network exists | ❌ Dependent on server uptime |

**The design principle:** Store only the **cryptographic fingerprint** (CID) on-chain. The actual file content lives off-chain on IPFS. The CID on the blockchain serves as a **permanent, tamper-proof pointer** to the off-chain content. This is the same pattern used by NFT metadata, decentralized storage networks (Filecoin, Arweave), and Ethereum L2 rollups.

---

## 3. System Architecture Overview

The architecture follows a **layered microservices pattern** with a clear separation between Web2 and Web3 concerns:

### Layer 1 — Presentation (Web2)
- **Next.js 16** application with React 19
- Client-side encryption using the Web Crypto API
- Communicates with the backend via RESTful HTTP

### Layer 2 — Orchestration (Web2)
- **Express.js** REST API server
- **Bull** job queue backed by **Redis**
- **Worker process** that bridges Web2 → Web3
- Decouples user-facing operations from blockchain transaction latency

### Layer 3 — Storage (Web2 / IPFS)
- **Pinata** service for IPFS pinning
- Files encrypted client-side before transmission
- Content-addressed storage via IPFS CIDs

### Layer 4 — Blockchain (Web3)
- **Solidity smart contract** on **Ethereum Sepolia**
- **viem** library for TypeScript-to-blockchain interaction
- Transactions signed using the configured wallet's private key

---

## 4. Technology Stack

### 3.1 Smart Contract Layer (Web3)

| Technology | Version | Purpose |
|---|---|---|
| **Solidity** | ^0.8.28 | Smart contract programming language |
| **Ethereum Sepolia** | Testnet (chain ID 11155111) | Target blockchain network |
| **Hardhat Ignition** | 3.1.8 | Declarative deployment system |
| **forge-std** | 1.9.4 | Solidity testing library & cheatcodes |
| **EVM** | Cancun (latest) | Execution environment |

#### Solidity Smart Contract: `DecentralizedCloud.sol`

```solidity
contract DecentralizedCloud {
    string[] public ipfsCIDs;           // On-chain CID registry
    event CIDPosted(string cid);        // Emitted per CID submitted

    function postBlock(string[] calldata _ipfsCIDs) external;
    function getIPFSCIDs() external view returns (string[] memory);
}
```

- **`postBlock()`** — Accepts an array of IPFS CIDs, appends them to the on-chain array, and emits a `CIDPosted` event. Each CID permanently recorded on the blockchain.
- **`getIPFSCIDs()`** — Read-only function returning the complete list of CIDs. Gas-free invocation via public nodes.

#### Counter Contract (Secondary)

A secondary `Counter` contract serves as a minimal deployment example and is used for Ignition-based deployment demonstrations. It implements increment operations with event emission.

#### Solidity Unit Tests (`Counter.t.sol`)

Tests use `forge-std/Test.sol`, which provides:
- **`vm.expectRevert()`** — Asserts reverts
- **Fuzz testing** — `testFuzz_Inc(uint8 x)` runs 256 random inputs
- **State assertions** — Direct state reads against expected values

---

### 3.2 Backend Orchestration Layer (Web2)

| Technology | Version | Purpose |
|---|---|---|
| **Node.js** | 24.x | JavaScript runtime |
| **Express.js** | 5.2 | HTTP API server |
| **better-sqlite3** | 11.x | Synchronous SQLite database (users + files) |
| **Bull** | 4.16 | Redis-backed job queue (optional fallback) |
| **Redis** | 7.x | In-memory data store & queue backend |
| **viem** | 2.55 | TypeScript Ethereum interaction library |
| **siwe** | 2.3 | Sign-In with Ethereum (EIP-4361) message verification |
| **jsonwebtoken** | 9.x | JWT issue/verify for sessions |
| **nodemailer** | 6.9 | SMTP email delivery for CID notifications |
| **Multer** | 2.2 | File upload handling |
| **uuid** | 11.x | UUID generation for user/file records |

#### API Server (`prototype/server.js`)
- **Port:** 3001
- **Endpoints:** `/health`, `/submit-job`, `/upload-file`, `/files/:cid`, `/jobs/:id`, plus all `/auth/*` routes
- **CORS:** Configured for local development (mirrors the requesting origin; allows `Authorization` header)
- **Queue:** Bull queue with automatic Redis fallback — when Redis is unavailable, `submit-job` still returns immediately and processes the CID inline
- **Inline processing:** `submit-job` always responds instantly and submits the CID to the contract in the background via `processCid()`. The separate worker process is now redundant; the job store is held in-memory so the frontend can poll `/jobs/:id` in both modes.

#### Database (`prototype/db.js`)
Synchronous SQLite via better-sqlite3. Database file auto-created at `prototype/data/cloud.db` (the directory is created if missing). Two tables:
- **`users`** — `id`, `email`, `wallet_address` (unique), `name`, `avatar`, `auth_provider` (`siwe` / `google` / `github`), `auth_provider_id`, timestamps
- **`files`** — `id`, `user_id` (FK → users, nullable), `cid`, `file_name`, `mime_type`, `file_size`, `encrypted`, `uploaded_at`, `tx_hash`, `contract_address`, `emailed`

Key behaviors:
- `getFileByCid()` returns the **most recent** upload of a CID (`ORDER BY rowid DESC`), so re-uploading the same file by a different user emails the latest owner.
- `getFilesAwaitingEmail()` selects files with `emailed = 0`, a `tx_hash`, and a non-null owner email.

#### Auth Module (`prototype/auth.js`)
Three-method authentication converging on JWT:
- **SIWE (EIP-4361)** — `GET /auth/nonce` issues a one-time nonce; `POST /auth/siwe/verify` verifies the wallet signature and issues a JWT. Users are auto-created on first sign-in. The message address must be EIP-55 checksummed (viem `getAddress` on the frontend).
- **OAuth 2.0** — `GET /auth/:provider/authorize` builds the provider URL (Google/GitHub); `GET /auth/:provider/callback` exchanges the code, fetches the profile, creates/updates the user, and redirects to the frontend with a JWT.
- **JWT** — `requireAuth` / `optionalAuth` middleware validate `Authorization: Bearer <token>`. Secret from `JWT_SECRET` (read directly from `.env` as a fallback); 7-day expiry.
- **Email endpoint** — `POST /auth/email` (auth-required) lets wallet users save an email for CID notifications.

#### Email Service (`prototype/emailService.js`)
- Sends an HTML notification when a file is anchored: filename, size, CID, contract address, and a gateway download link.
- Uses the SMTP config in `.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`). When no SMTP is configured, it logs a one-time notice and a `dev-noop` transport records what *would* be sent.
- `sendPendingEmails()` processes all files awaiting notification (used by `POST /admin/send-emails`).

#### Worker Process (`prototype/worker.js`)
- Kept for Redis-based operation. When Redis is available, jobs added to the queue are processed here; the server's inline path and the worker both guard against duplicate submission.
- In practice the server processes CIDs inline, so a running worker is not required.

#### Contract Client (`prototype/contractClient.js`)
- **Network configuration** — Resolves RPC URL, private key, and contract address from environment variables with cascading fallbacks
- **Key normalization** — Handles `0x`-prefixed and raw hex private keys
- **Fallback account** — Uses Hardhat's default mnemonic when no private key is configured (local development)
- **Auto-deploy** — Deploys the contract automatically if no `CONTRACT_ADDRESS` is set (development mode)

#### Environment Configuration (`prototype/envLoader.js`)
- Custom `.env` parser that:
  - Reads from the project root `.env` file
  - Preserves existing environment variables (no overwrites)
  - Strips surrounding quotes and trims values
  - Handles Windows and Unix line endings

---

### 3.3 Frontend Layer (Web2)

| Technology | Version | Purpose |
|---|---|---|
| **Next.js** | 16.2.11 | React meta-framework (App Router) |
| **React** | 19.2.4 | UI component library |
| **Tailwind CSS** | 4.x | Utility-first CSS framework |
| **TypeScript** | 5.x | Type safety |
| **framer-motion** | 12.42 | Page/hero animation (login) |
| **viem** | 2.55 | Wallet connect + `signMessage` for SIWE |
| **siwe** | 2.3 | EIP-4361 message construction in the browser |
| **Web Crypto API** | Built-in | Client-side AES-256-GCM encryption |

#### Pages
- **`/login`** — Dedicated sign-in page: SIWE (MetaMask), Google, GitHub. Auth-guarded dashboard redirects here when unauthenticated.
- **`/`** — Main dashboard with upload, status monitoring, file retrieval, "My Files" panel, and logout. Only renders for authenticated users.
- **`/auth/callback`** — Handles the OAuth redirect; captures the JWT and routes to the dashboard.

#### Design System — "The Certified Ledger"
The frontend uses a distinctive visual identity grounded in the subject (files notarized onto a chain):
- **Palette** — ledger-ink base `#0B0C09`, warm paper text, **vermilion seal** `#E0523D` (anchored/confirmed), **brass** `#E0A83C` (pending/queued)
- **Type** — Space Grotesk (display), Geist (body), JetBrains Mono (CIDs, hashes, addresses)
- **Signature** — the pipeline rendered as **ledger blocks** with registry numbers and mono status stamps; the login hero shows a three-block chain motif (upload → pin → anchor)
- `prefers-reduced-motion` disables particles/animations

#### Authentication UI
- `AuthProvider.tsx` — React context holding `user`, `loading`, `login()`, `logout()`, `isAuthenticated`. Watches the URL for an OAuth JWT, persists the token in `localStorage`.
- `WalletButton.tsx` — SIWE flow via viem: `eth_requestAccounts` → checksum the address → fetch nonce → build EIP-4361 message → `signMessage` → verify on backend. If the wallet has no email on file, prompts for one before completing login (so CID notifications work).
- `OAuthButtons.tsx` — fetches the provider authorize URL from the backend, then redirects.
- `AuthModal.tsx` — account panel: profile, email prompt for wallet users, logout.

#### Features
- **Drag-and-drop upload** — Intuitive file selection
- **Client-side encryption** — AES-256-GCM with PBKDF2 key derivation before any data leaves the browser
- **Real-time job polling** — 1-second interval to update job status
- **CID retrieval** — Download previously uploaded files via their CID
- **Activity log** — Scrollable event feed with auto-scroll
- **Chain ledger** — Visual 4-stage progress indicator rendered as ledger blocks
- **My Files** — Lists the authenticated user's uploads with anchored status
- **Logout** — Clears the JWT and returns to `/login`

---

### 3.4 IPFS Storage Layer

| Technology | Purpose |
|---|---|
| **Pinata** | IPFS pinning service |
| **IPFS** | Content-addressed, decentralized file storage |

The system supports two authentication methods for Pinata:
1. **JWT** — Bearer token authentication (preferred for production)
2. **API Key + Secret** — Legacy key-pair authentication (fallback)

Both methods are tried in sequence; if one fails with an auth error, the other is attempted automatically.

---

### 3.5 Developer Tooling

| Technology | Version | Purpose |
|---|---|---|
| **Hardhat** | 3.11.0 | Ethereum development environment |
| **TypeScript** | 6.0.3 | Programming language |
| **esbuild** | 0.28.1 | Bundler |
| **eslint** | 9.x | Code quality |
| **Node.js** | 24.x | Runtime |
| **Hardhat Toolbox (viem)** | 5.0.7 | Testing utilities |

---

## 5. Web2 vs Web3

```
                    ╔═══════════════════════════════════════╗
                    ║            WEB 2 LAYER                ║
                    ║                                       ║
  ┌─────────────┐   ║  ┌──────────┐   ┌─────────────────┐   ║
  │   Browser   │───║──│ Next.js  │   │  Express API    │   ║
  │ (React App) │   ║  │ (SSR/CSR)│   │  Port 3001      │   ║
  │ Port 3000   │   ║  └──────────┘   └────────┬────────┘   ║
  └─────────────┘   ║                          │            ║
                    ║                    ┌──────▼──────┐    ║
                    ║                    │  Bull Queue │    ║
                    ║                    │  (Redis)    │    ║
                    ║                    └──────┬──────┘    ║
                    ║                           │           ║
                    ║                    ┌──────▼──────┐    ║
                    ║                    │   Worker    │    ║
                    ║                    │  (Node.js)  │    ║
                    ║                    └──────┬──────┘    ║
                    ╚══════════════════════════╪════════════╝
                                               │
                    ╔══════════════════════════╪═══════════╗
                    ║            WEB 3 LAYER   │           ║
                    ║                    ┌──────▼──────┐   ║
                    ║                    │   viem      │   ║
                    ║                    │  (tx sign)  │   ║
                    ║                    └──────┬──────┘   ║
                    ║                           │          ║
                    ║                    ┌──────▼──────┐   ║
                    ║                    │  Ethereum   │   ║
                    ║                    │  Sepolia    │   ║
                    ║                    │  (Smart     │   ║
                    ║                    │  Contract)  │   ║
                    ║                    └─────────────┘   ║
                    ╚══════════════════════════════════════╝
```

### Separation of Concerns

| Aspect | Web2 Components | Web3 Components |
|---|---|---|
| **User Interface** | Next.js, React, Tailwind | — |
| **State Management** | React state, Redis | Blockchain state |
| **Data Storage** | Filesystem (tmp), Redis | IPFS (via Pinata) |
| **Authentication** | API keys, JWT (dev) | Private key signatures |
| **Transaction Finality** | Instant (in-memory) | ~12 seconds (block time) |
| **Hosting** | Local server / VPS | Ethereum network |
| **Data Persistence** | Process-bound (until replaced) | Immutable (forever) |
| **Cost Model** | Server / API costs | Gas fees (paid in ETH) |

### The Bridge

The **Worker process** is the critical bridge between Web2 and Web3. It:
1. Reads jobs from a traditional Redis queue (Web2 pattern)
2. Uses **viem** to construct, sign, and broadcast Ethereum transactions
3. Waits for on-chain confirmation (Web3 finality)
4. Returns the result back to the Web2 API for the frontend to display

This pattern is known as **"queue-to-chain"** and is the standard architecture for production blockchain oracles and automation systems.

---

## 6. Gas Economics — Where & When Sepolia ETH Is Consumed

One of the most important operational aspects of this system is **when and how** Ether (ETH) is spent. Since the prototype runs on Sepolia testnet, the ETH has no real monetary value, but the mechanism is identical to Ethereum mainnet.

### 5.1 Transaction Lifecycle & Gas Consumption

```
  Time ─────────────────────────────────────────────────────────▶
        │                      │                      │
        ▼                      ▼                      ▼
   ┌─────────┐          ┌────────────┐          ┌──────────┐
   │ Upload  │          │ Deploy     │          │ postBlock│
   │ File    │          │ Contract   │          │ Tx #2..N │
   │ (FREE)  │          │ (ONE-TIME  │          │ (PER CID)│
   │         │          │  COST)     │          │          │
   │ No ETH  │          │            │          │ ~$0.12   │
   │ spent   │          │ ~$0.50     │          │ in gas   │
   └─────────┘          └────────────┘          └──────────┘
        │                      │                      │
   Web2 only             Web3 tx #1             Web3 tx #2+
   (no gas)              (gas consumed)         (gas consumed)
```

### 5.2 Cost Breakdown by Operation

#### Contract Deployment (One-Time Cost)

| Parameter | Value |
|---|---|
| **Transaction** | `CREATE` — deploys `DecentralizedCloud.sol` |
| **Gas Used** | ~475,000 gas |
| **Gas Price** | ~10 gwei (typical Sepolia) |
| **Total Cost** | ~0.00475 ETH (~0.5 USD at prevailing rates) |
| **When** | During `npx hardhat run scripts/deploy-contract.ts --network sepolia` |
| **ETH Burned** | ✅ Yes — full amount consumed by the network |

#### `postBlock()` Call (Per-Batch Cost)

| Parameter | Value |
|---|---|
| **Transaction** | `CALL` — invokes `postBlock(["QmX..."])` |
| **Base Gas** | ~45,000 gas (fixed cost per transaction) |
| **Per CID** | ~5,000 gas per additional CID in the array |
| **Total (1 CID)** | ~50,000 gas |
| **Gas Price** | ~10 gwei |
| **Total Cost (1 CID)** | ~0.0005 ETH (~0.05 USD) |
| **When** | Each time the worker processes a job from the queue |
| **ETH Burned** | ✅ Yes — every time a CID is anchored on-chain |

#### Read Operations (Free)

| Operation | Gas Cost | ETH Cost |
|---|---|---|
| `getIPFSCIDs()` | 0 (view function) | 0 |
| `ipfsCIDs(index)` | 0 (view function) | 0 |
| Viewing on Etherscan | 0 | 0 |

### 5.3 Where Exactly ETH Is Spent — Step by Step

```
Worker picks up job from Bull Queue
    │
    ▼
createContractClient()          ← No ETH (JavaScript, local)
    │
    ▼
walletClient.writeContract()    ← No ETH (JavaScript, local)
    │
    ▼
viem signs the transaction      ← No ETH (local signing with private key)
    │
    ▼
Signed tx broadcast to Infura RPC endpoint
    │
    ▼
Infura forwards to Sepolia network
    │
    ▼
Sepolia validators receive the transaction
    │
    ▼
Transaction included in a block ────▶ GAS FEE DEDUCTED FROM WALLET
    │                                  │
    │                                  ├── Base fee (burned ─
    │                                  │   permanently removed
    │                                  │   from circulation)
    │                                  │
    │                                  └── Priority fee (tip ─
    │                                      to validator)
    │
    ▼
Transaction receipt returned to worker
    │
    ▼
Job marked "completed"           ← No ETH (JavaScript, local)
    │
    ▼
Frontend polls → Status = "Completed" ← No ETH
```

**Key insight:** ETH is only spent during the ~2 seconds when the signed transaction is being included in a Sepolia block. Everything before (upload, queue, signing) and after (polling, display) happens in Web2 land with zero gas cost.

### 5.4 Wallet Balance Tracking

```
Initial Balance:  0.274 ETH  (top up from Sepolia faucet)
         │
         ├── Deploy contract:     -0.00475 ETH
         │
         ├── postBlock job #1:    -0.00050 ETH
         │
         ├── postBlock job #2:    -0.00050 ETH
         │
         │   ... each job burns ~0.0005 ETH ...
         │
         └── Remaining (after 10 jobs):  ~0.268 ETH
```

At ~0.0005 ETH per CID anchoring, 0.274 ETH can sustain approximately **540 CIDs** before needing a faucet refill.

---

## 7. Complete Data Flow — Exhaustive File Lifecycle

This section traces a single file through the entire system, from the moment a user drags it into the browser to the point where it is permanently anchored on the Ethereum blockchain and can be retrieved.

### 7.1 Stage 0: Prerequisites — Environment & Wallet State

Before any file can be processed, the following must be in place:

```
┌─────────────────────────────┐
│       PRE-CHECK            │
│                            │
│ 1. Wallet has Sepolia ETH? │  ← Must be > 0.01 ETH for gas
│ 2. Contract is deployed?   │  ← Address in CONTRACT_ADDRESS
│ 3. Redis is running?       │  ← For Bull queue
│ 4. Pinata keys are valid?  │  ← For IPFS pinning
│ 5. Infura RPC is live?     │  ← For Sepolia access
└─────────────────────────────┘
```

If any prerequisite fails, the system either:
- **ETH insufficient:** Worker transaction fails with "sender doesn't have enough funds"
- **Contract not deployed:** Worker cannot locate the `postBlock` function → revert
- **Redis unavailable:** Backend falls back to in-memory queue (jobs processed but worker won't see them)
- **Pinata auth fails:** File upload returns 401 → error surfaced to user

### 7.2 Stage 1: File Ingestion (Browser → Server)

```
  USER'S BROWSER                          EXPRESS SERVER (PORT 3001)
╔══════════════════════╗                ╔══════════════════════════╗
║                      ║                ║                          ║
║  1. User drags file  ║                ║                          ║
║     to drop zone     ║                ║                          ║
║         │            ║                ║                          ║
║  2. File read as     ║                ║                          ║
║     ArrayBuffer      ║                ║                          ║
║         │            ║                ║                          ║
║  3. Encrypt with     ║                ║                          ║
║     AES-256-GCM      ║                ║                          ║
║     (if passphrase   ║                ║                          ║
║      provided)       ║                ║                          ║
║         │            ║                ║                          ║
║  4. Wrap in          ║   POST /upload ║                          ║
║     FormData ────────╫──────────────▶ ║  5. Multer parses       ║
║                      ║                ║     multipart upload     ║
║                      ║                ║         │                ║
║                      ║                ║  6. Call uploadToIpfs()  ║
║                      ║                ║         │                ║
║                      ║                ║  7. Pinata API:          ║
║                      ║                ║     POST pinFileToIPFS   ║
║                      ║                ║         │                ║
║                      ║                ║  8. Pinata returns CID   ║
║                      ║                ║     (e.g., "QmXyZ...")   ║
║                      ║                ║         │                ║
║  9. Receive          ║                ║  9. Store in server map: ║
║     { cid, ... } ◀───╫────────────────║     { cid → { fileName,  ║
║         │            ║                ║       mimeType, size,    ║
║ 10. Display CID      ║                ║       uploadedAt,        ║
║     in input field   ║                ║       provider,          ║
║                      ║                ║       gatewayUrl } }     ║
╚══════════════════════╝                ╚══════════════════════════╝
```

**Detailed Step-by-Step:**

1. **File Selection:** User drags a file onto the drop zone (or clicks to open the file picker). The `onDrop` / `onChange` event fires with a `File` object.

2. **ArrayBuffer Conversion:** `await file.arrayBuffer()` reads the entire file into a raw byte buffer in memory. For a 1 MB file, this creates a ~1 MB `ArrayBuffer`.

3. **Client-Side Encryption (Conditional):**
   - If the user entered a passphrase in the "Optional decryption passphrase" field:
     - A 128-bit salt is generated via `crypto.getRandomValues()`
     - A 96-bit initialization vector (IV) is generated
     - PBKDF2 derives a 256-bit AES key using the passphrase + salt (250,000 iterations)
     - AES-256-GCM encrypts the file buffer
     - The final payload is: `salt (16) || iv (12) || ciphertext (variable)`
   - If no passphrase: the raw `ArrayBuffer` passes through unchanged

4. **FormData Construction:** The (optionally encrypted) bytes are wrapped in a `Blob` with the original MIME type, then appended to a `FormData` object with the field name `file` and the original filename.

5. **HTTP Upload:** `fetch("http://localhost:3001/upload-file", { method: "POST", body: formData })` — the browser automatically sets `Content-Type: multipart/form-data; boundary=---...`.

6. **Multer Processing:** Express receives the request. The `multer` middleware parses the multipart body and makes the file available at `req.file` as an object with `{ buffer, originalname, mimetype, size }`.

7. **Pinata IPFS Pinning (`ipfsService.js`):**
   - Reads `PINATA_JWT` and `PINATA_API_KEY` + `PINATA_SECRET` from environment
   - Constructs a new `FormData` with the file blob
   - **Auth method 1 (JWT):** Sends `Authorization: Bearer <jwt>` header
   - **If JWT fails (401):** Falls back to API key/secret headers
   - Sends `POST https://api.pinata.cloud/pinning/pinFileToIPFS`
   - Pinata pins the file to an IPFS node and returns `{ IpfsHash, PinSize, Timestamp }`

8. **CID Generation:** The `IpfsHash` field from Pinata's response is the Content Identifier — a base58-encoded multihash (typically starting with "Qm" for CIDv0). Example: `QmYYc8xTktK6zFcU11FCcv6LPN8Lde7KEAJYrpwJ1aJvKj`.

9. **Server-Side Metadata Storage:** The server writes a file record to **SQLite** (`prototype/data/cloud.db`) keyed by CID and linked to the authenticated user (`user_id`). If the caller sent a valid Bearer token, the file is attributed to that user; otherwise `user_id` is null:
   ```json
   {
     "id": "e7df7152-...",
     "user_id": "fe52784c-...",
     "cid": "QmYYc8xTktK6zFcU11FCcv6LPN8Lde7KEAJYrpwJ1aJvKj",
     "file_name": "document.pdf",
     "mime_type": "application/pdf",
     "file_size": 1048576,
     "encrypted": 1,
     "uploaded_at": "2026-07-27T17:43:47",
     "tx_hash": null,
     "contract_address": null,
     "emailed": 0
   }
   ```

10. **Response to Frontend:** The server responds with `{ ok: true, cid, provider, gatewayUrl, fileName }`. The frontend displays the CID in the input field and logs the event in the activity feed.

### 7.3 Stage 2: Job Queuing (User Action → Redis)

```
    FRONTEND                        EXPRESS SERVER               REDIS
╔══════════════╗              ╔════════════════════╗        ╔══════════╗
║              ║              ║                    ║        ║          ║
║ User clicks  ║              ║                    ║        ║          ║
║ "Submit Job" ║              ║                    ║        ║          ║
║      │       ║              ║                    ║        ║          ║
║ POST /submit ║              ║                    ║        ║          ║
║ {jobData:   ═╫════════════▶║  Validate input    ║        ║          ║
║  {cid}}     ║              ║      │             ║        ║          ║
║      │       ║              ║  jobQueue.add()   ═╫══════▶║ LPUSH    ║
║      │       ║              ║      │             ║        ║ job-queue║
║      │       ║              ║  Return { jobId }  ║        ║          ║
║  Receive     ║              ║      │             ║        ║          ║
║  jobId ◀─────╫══════════════╝      │             ║        ║          ║
║      │       ║                     │             ║        ║          ║
║  Start       ║              ╔══════▼════════════╗║        ║          ║
║  polling     ║              ║ Frontend polls    ║║        ║          ║
║  /jobs/:id   ═╫════════════▶║ GET /jobs/:id     ═╫══════▶║ BRPOP    ║
║  every 1s    ║              ║ every 1 second    ║║        ║          ║
╚══════════════╝              ╚════════════════════╝        ╚══════════╝
```

**Status Transition Diagram:**

```
Idle ──(submit)──▶ Submitting... ──(queued)──▶ Queued
                                                  │
                                             (worker picks up)
                                                  │
                                            Processing (invisible)
                                                  │
                                         ┌────────┴────────┐
                                         ▼                  ▼
                                     Completed          failed
```

**Queue Mechanics (Bull/Redis):**

| Concept | Implementation |
|---|---|
| **Queue name** | `job-queue` |
| **Job format** | `{ cid: "QmX...", submittedAt: "2026-..." }` |
| **Persistence** | Redis List (LPUSH for adding, BRPOP for consuming) |
| **Job ID** | Auto-incremented integer (1, 2, 3...) |
| **Retries** | Bull default: 0 (must be configured for production) |
| **Backpressure** | None in prototype (single consumer) |

**Why a Queue?** Blockchain transactions have unpredictable latency (12-60 seconds depending on network congestion). If the frontend waited synchronously, the UI would hang. The queue decouples:
1. **User experience:** Instant feedback ("Job queued") while the worker processes asynchronously
2. **Fault tolerance:** If the worker crashes, the job remains in Redis and can be retried
3. **Throughput:** Multiple jobs can be queued while the worker processes them one at a time

### 7.4 Stage 3: The Web2 → Web3 Bridge (Worker Processing & ETH Burn)

This is the **critical stage** where the system transitions from traditional Web2 infrastructure to the Ethereum blockchain.

```
  WORKER (NODE.JS)                              ETHEREUM SEPOLIA
╔══════════════════════════════╗              ╔══════════════════════╗
║                              ║              ║                      ║
║  1. BLPOP from Redis queue   ║              ║                      ║
║      │                       ║              ║                      ║
║  2. Load envLoader.js        ║              ║                      ║
║     → RPC_URL                ║              ║                      ║
║     → PRIVATE_KEY            ║              ║                      ║
║     → CONTRACT_ADDRESS       ║              ║                      ║
║      │                       ║              ║                      ║
║  3. Create viem WalletClient ║              ║                      ║
║     from private key         ║              ║                      ║
║     → account: 0xeb10...    ║              ║                      ║
║      │                       ║              ║                      ║
║  4. Create viem PublicClient ║              ║                      ║
║     → transport: http(RPC)   ║              ║                      ║
║      │                       ║              ║                      ║
║  5. Read contract artifact   ║              ║                      ║
║     → DecentralizedCloud.json║              ║                      ║
║     → ABI + bytecode         ║              ║                      ║
║      │                       ║              ║                      ║
║  6. Call writeContract({     ║              ║                      ║
║       address,               ║              ║                      ║
║       abi,                   ║              ║                      ║
║       functionName:          ║              ║                      ║
║         "postBlock",         ║              ║                      ║
║       args: [[cid]]          ║              ║                      ║
║     })                       ║              ║                      ║
║      │                       ║              ║                      ║
║      │  viem internally:     ║              ║                      ║
║      │  a. Encode function   ║              ║                      ║
║      │     call (ABI encode) ║              ║                      ║
║      │  b. estimateGas()     ═╫════════════▶║ eth_estimateGas      ║
║      │  c. getGasPrice()     ═╫════════════▶║ eth_gasPrice         ║
║      │  d. getNonce()        ═╫════════════▶║ eth_getTransaction   ║
║      │  e. Sign transaction  ║              ║   Count              ║
║      │     (local, no ETH)   ║              ║                      ║
║      │  f. sendRawTx() ──────╫────────────▶║ eth_sendRawTransaction║
║      │                       ║              ║         │            ║
║      │                       ║              ║  TX INCLUDED IN BLOCK ║
║      │                       ║              ║  ┌────────────────┐  ║
║      │                       ║              ║  │ Block #11,363,414│  ║
║      │                       ║              ║  │                │  ║
║      │                       ║              ║  │ postBlock()    │  ║
║      │                       ║              ║  │   called       │  ║
║      │                       ║              ║  │                │  ║
║      │                       ║              ║  │ Gas: 50,000    │  ║
║      │                       ║              ║  │ Fee: ~0.0005   │  ║
║      │                       ║              ║  │   ETH BURNED ──│──▶ 🔥
║      │                       ║              ║  │                │  ║
║      │                       ║              ║  │ Event:         │  ║
║      │                       ║              ║  │ CIDPosted(cid) │  ║
║      │                       ║              ║  └────────────────┘  ║
║      │                       ║              ║         │            ║
║  7. waitForTxReceipt() ◀─────╫══════════════╝         │            ║
║     (blocks until mined)     ║                  Block confirmations║
║      │                       ║                  │  │  │  │  │  │  ║
║  8. Return result: {         ║                  └──┴──┴──┴──┴──┴──╝
║       hash: "0x...",         ║              ╚══════════════════════╝
║       receipt: {...}         ║
║     }                        ║
║      │                       ║
║  9. Store result in job      ║
║     → txHash                 ║
║     → contractAddress        ║
║      │                       ║
║ 10. Emit "completed" event   ║
║                              ║
╚══════════════════════════════╝
```

#### Detailed ETH Burn Mechanics

When the worker calls `walletClient.writeContract()`, viem performs these steps behind the scenes:

**Step A — ABI Encoding (Local, No Gas):**
```
Function: postBlock(string[] _ipfsCIDs)
Arguments: ["QmYYc8xTktK6zFcU11FCcv6LPN8Lde7KEAJYrpwJ1aJvKj"]

Encoded calldata: 0x3028722e0000000000000000000000...
  │
  ├── 0x3028722e = function selector (keccak256 of "postBlock(string[])")
  ├── 000...0020 = offset to array
  ├── 000...0001 = array length (1)
  └── 000...002e = string length (46)
      └── QmYYc8x... = CID in hex (92 hex chars)
```

**Step B — Gas Estimation (RPC Call, No Gas):**
```
Request:  eth_estimateGas { from, to, data }
Response: 0xc350  (= 50,000 gas)
```
This is a READ operation — it simulates execution without spending ETH.

**Step C — Gas Price Fetch (RPC Call, No Gas):**
```
Request:  eth_gasPrice
Response: 0x... (= 10 gwei)
```

**Step D — Nonce Retrieval (RPC Call, No Gas):**
```
Request:  eth_getTransactionCount { address, "pending" }
Response: 0x5  (= 5 transactions sent so far)
```

**Step E — Transaction Signing (Local, No Gas):**
The wallet client constructs the RLP-encoded transaction and signs it with the private key using ECDSA (secp256k1). This happens entirely in JavaScript — no network call, no gas.

**Step F — Broadcast (ETH SPENT HERE):**
```
Request:  eth_sendRawTransaction { signed_tx_hex }
Response: 0x<tx_hash>
         ↑ tx hash
```
The signed transaction is broadcast to the Sepolia network via Infura. From this moment:

```
┌─────────────────────────────────────────────────────────────────┐
│  ETH IS SPENT WHEN THE TRANSACTION IS INCLUDED IN A BLOCK       │
│                                                                 │
│  Wallet:      <YOUR_WALLET_ADDRESS>                            │
│                                                                 │
│  Before tx:   0.2740986828931601 ETH                            │
│  After tx:    0.2735986828931601 ETH                            │
│  Difference:  0.0005 ETH (gas fee)                              │
│                                                                 │
│  Where it goes:                                                 │
│    ├── Base fee (0.00042 ETH): BURNED — permanently destroyed   │
│    └── Priority fee (0.00008 ETH): TIP — sent to validator      │
└─────────────────────────────────────────────────────────────────┘
```

**Step G — Confirmation (Waiting, No Gas):**
```
Request:  eth_getTransactionReceipt { hash }
Response: null  (not yet mined)
... poll every 1-2 seconds ...
Response: { blockNumber: "0xad4c56", gasUsed: "0xc350", logs: [...] }
```

The worker calls `publicClient.waitForTransactionReceipt({ hash })` which polls until the receipt is available. This typically takes **12-15 seconds** (1-2 Sepolia blocks).

**Step H — Result Storage (Local, No Gas):**
```json
{
  "ok": true,
  "processedAt": "2026-07-27T17:44:05.000Z",
  "txHash": "0x<tx_hash>",
  "contractAddress": "<CONTRACT_ADDRESS>"
}
```

This result is attached to the Bull job so that the frontend's polling can pick it up.

### 7.5 Stage 4: File Tracking & Verification

Once a CID is anchored on-chain, it can be tracked and verified through **multiple independent paths**:

#### Path A: Through the Application UI

```
Frontend polls /jobs/:id → Receives { state: "completed", data.txHash }
                            ↓
                    Displays "Completed" status
                    Displays tx hash (clickable on Etherscan)
                    Displays contract address
                    Displays CID in the transaction panel
```

#### Path B: Through Etherscan (Block Explorer)

Anyone can verify the anchored CID without using the application at all:

```
1. Go to https://sepolia.etherscan.io/address/<CONTRACT_ADDRESS>
2. Click the "Events" tab
3. View all CIDPosted events

Each event shows:
   Block:    #11,363,414
   Age:      12 secs ago
   Tx:       0x<tx_hash>
   From:     0xeb10...Df81E9
   Topic 0:  CIDPosted(string)
   Data:     QmYYc8xTktK6zFcU11FCcv6LPN8Lde7KEAJYrpwJ1aJvKj
```

#### Path C: Through the Smart Contract (Read Function)

```
1. Go to Etherscan contract page
2. Click "Contract" → "Read Contract"
3. Call getIPFSCIDs() → Returns ["QmYYc8x...", ...]
4. Or call ipfsCIDs(0) → Returns first CID in the array
```

#### Path D: Through the Application (Retrieve Endpoint)

```
GET /files -> Returns all uploaded files with their metadata
GET /files/:cid -> Downloads the actual file content
```

### 7.6 Stage 5: File Retrieval & Decryption

```
USER ENTERS CID                   EXPRESS SERVER
╔══════════════════════╗          ╔═══════════════════════╗
║                      ║          ║                       ║
║  1. Paste CID        ║          ║                       ║
║     "QmYYc8x..."     ║          ║                       ║
║                      ║          ║                       ║
║  2. Click Retrieve   ║          ║                       ║
║                      ║          ║                       ║
║  3. GET /files/:cid  ═╫════════▶║  4. Look up CID in    ║
║                      ║          ║     server Map        ║
║                      ║          ║         │             ║
║                      ║          ║  ┌──────┴──────┐      ║
║                      ║          ║  │             │      ║
║                      ║          ║  │ FOUND       │ NOT  ║
║                      ║          ║  │             │FOUND ║
║                      ║          ║  ▼             ▼      ║
║                      ║          ║                404    ║
║                      ║          ║  provider:            ║
║                      ║          ║  "pinata"             ║
║                      ║          ║         │             ║
║                      ║          ║  Fetch from Pinata    ║
║                      ║          ║  gateway              ║
║                      ║          ║         │             ║
║  5. Receive blob ◀───╫══════════╝         │             ║
║      │               ║                    │             ║
║  6. Decrypt using    ║                    ▼             ║
║     passphrase       ║           gateway.pinata.cloud   ║
║     (AES-256-GCM)    ║           /ipfs/QmYYc8x...      ║
║      │               ║                                  ║
║  7. Create download  ║                                  ║
║     link & trigger   ║                                  ║
║     browser download ║                                  ║
║                      ║                                  ║
╚══════════════════════╝          ╚════════════════════════╝
```

**Retrieval Paths (Server-Side):**

| Provider | Storage Location | Retrieval Method |
|---|---|---|
| `pinata` | Pinata IPFS cluster | `fetch(gatewayUrl)` — downloads from Pinata's IPFS gateway |
| `local-fallback` | `prototype/tmp/<cid>` | `fs.readFileSync(localPath)` — reads from local disk |

**Client-Side Decryption Process:**

```
Downloaded Blob
      │
      ▼
await blob.arrayBuffer()
      │
      ▼
Uint8Array(bytes)
      │
      ├── bytes[0..15]  = salt (16 bytes)        ─┐
      │                                              │
      ├── bytes[16..27] = IV (12 bytes)           ─┤  Only present if
      │                                              │  encrypted
      └── bytes[28..]   = ciphertext               ─┘
                              │
                    PBKDF2(passphrase, salt, 250k iterations)
                              │
                         AES-256-GCM key
                              │
                    AES-GCM.decrypt(key, IV, ciphertext)
                              │
                         Decrypted ArrayBuffer
                              │
                      new Blob([...], { type })
                              │
                      Create object URL
                              │
                      Trigger download
```

### 7.7 Complete Trace — End-to-End Example

```
FILE: sample.docx (2.4 MB)
TIME: 2026-07-27 17:43:00 UTC
USER: Authenticated via GitHub OAuth (user@example.com)

TIMELINE:
═══════════════════════════════════════════════════════════════════

T+0.0s   User drags sample.docx onto the drop zone
         │ Browser reads file as ArrayBuffer (2.4 MB)
         │ No encryption passphrase → raw bytes
        
T+0.1s   FormData POST → http://localhost:3001/upload-file
         
T+0.3s   Express/Multer receives file
         │ uploadToIpfs() called
         │ Pinata JWT rejected (401) → falling back to API key/secret
         
T+1.2s   Pinata API returns:
         │ IpfsHash: QmYYc8xTktK6zFcU11FCcv6LPN8Lde7KEAJYrpwJ1aJvKj
         │ PinSize: 2400000
         │ Timestamp: 2026-07-27T17:43:01.681Z

T+1.3s   Response sent to browser:
         │ { ok: true, cid: "QmYYc8x...", provider: "pinata" }
         
T+2.0s   User clicks "Submit Job"
         │ POST /submit-job { jobData: { cid: "QmYYc8x..." } }
         
T+2.1s   Bull queue: Job #23 added to Redis
         │ Response: { ok: true, jobId: 23 }
         
T+2.2s   Frontend starts polling GET /jobs/23 every 1s
         
T+2.3s   Worker picks up Job #23 from Redis queue
         │ Loads .env → Sepolia RPC, private key, contract address
         │ Creates viem WalletClient (0xeb10...Df81E9)
         
T+2.5s   Worker calls submitCidToContract()
         │ viem encodes postBlock(["QmYYc8x..."])
         │ eth_estimateGas → 50,000 gas  ⬅ NO ETH YET
         │ eth_gasPrice → 10 gwei        ⬅ NO ETH YET
         │ eth_getTransactionCount → 5   ⬅ NO ETH YET
         
T+2.8s   Transaction signed locally       ⬅ NO ETH YET
         │ eth_sendRawTransaction → 0x<tx_hash>
         │                              ⬅ TX BROADCAST
         
T+3.0s   Transaction enters mempool
         │ Sepolia validators pick it up
         
T+5.2s   ═══ TX MINED IN BLOCK #11,363,414 ═══
         │ 🔥 0.0005 ETH BURNED FROM WALLET 🔥
         │ CID: QmYYc8x... permanently stored on-chain
         │ Event: CIDPosted emitted
         
T+5.5s   waitForTransactionReceipt returns
         │ { blockNumber: 11363414, gasUsed: 50000 }
         
T+5.6s   Job result stored:
         │ { ok: true, txHash: "0x<tx_hash>", contractAddress: "<CONTRACT_ADDRESS>" }
         
T+6.0s   Frontend polling cycle:
         │ GET /jobs/23 → { state: "completed", data.txHash: "0x<tx_hash>" }
         │ UI updates: Status = "Completed" 🟢
         │             Tx Hash displayed
         │             Pipeline = 100%
         
T+6.5s   User enters CID in retrieve field
         │ Clicks "Retrieve"
         │ GET /files/QmYYc8x... → File downloaded from Pinata gateway
         │ Browser saves as "QmYYc8x...docx"
         
═══════════════════════════════════════════════════════════════════

ON-CHAIN STATE (after this job):
  Contract: <CONTRACT_ADDRESS>
  ipfsCIDs[0] = "QmYYc8xTktK6zFcU11FCcv6LPN8Lde7KEAJYrpwJ1aJvKj"
  Events: 1 CIDPosted event

WALLET STATE (after this job):
  <YOUR_WALLET_ADDRESS>
  Balance: 0.274 ETH → 0.2735 ETH (lost 0.0005 ETH in gas)
```

### 7.8 File Tracking Matrix

| Tracking Method | What You Can See | Where | Requires |
|---|---|---|---|
| **Application UI** | Status, tx hash, CID, contract address | `http://localhost:3000` | Running app |
| **Etherscan** | Transaction details, events, state reads | `sepolia.etherscan.io` | Contract address |
| **RPC Call** | Raw transaction data, contract state | Any Ethereum RPC | RPC endpoint |
| **IPFS Gateway** | The actual file content | `gateway.pinata.cloud/ipfs/<cid>` | The CID |
| **Server API** | All uploaded files metadata | `GET /files` | Running server |
| **Server Logs** | Console output of each step | Terminal/stdout | Running app |

---

## 8. Smart Contract Specification

### `DecentralizedCloud.sol`

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract DecentralizedCloud {
    string[] public ipfsCIDs;
    event CIDPosted(string cid);

    function postBlock(string[] memory _ipfsCIDs) external {
        for (uint256 i = 0; i < _ipfsCIDs.length; i++) {
            ipfsCIDs.push(_ipfsCIDs[i]);
            emit CIDPosted(_ipfsCIDs[i]);
        }
    }

    function getIPFSCIDs() external view returns (string[] memory) {
        return ipfsCIDs;
    }
}
```

| Function | Mutability | Gas Usage | Description |
|---|---|---|---|
| `postBlock(string[])` | `external` | ~45k + 5k per CID | Appends CIDs to the on-chain array and emits events |
| `getIPFSCIDs()` | `external view` | 0 (free) | Returns the full list of anchored CIDs |
| `ipfsCIDs(uint256)` | `public view` | 0 (free) | Auto-generated getter for individual CIDs by index |

### Events

| Event | Parameters | Purpose |
|---|---|---|
| `CIDPosted(string cid)` | `cid`: The IPFS CID string | Emitted for each CID added |

### Deployment Addresses

| Network | Contract Address | Deployed |
|---|---|---|
| Sepolia | `<YOUR_DEPLOYED_CONTRACT_ADDRESS>` | Example |

---

## 9. API Reference

### Authentication

#### `GET /auth/nonce`
Returns a one-time nonce for SIWE message creation.

```json
{ "nonce": "RKc03aClw7tRqpFN7" }
```

#### `POST /auth/siwe/verify`
Verifies a signed EIP-4361 message and returns a JWT + user.

```json
// Request
{ "message": "localhost wants you to sign in...", "signature": "0x..." }

// Response
{ "token": "eyJ...", "user": { "id": "...", "email": null, "walletAddress": "0x...", "authProvider": "siwe" } }
```

#### `GET /auth/:provider/authorize`
Returns the OAuth authorization URL for `google` or `github`.

```json
{ "url": "https://accounts.google.com/o/oauth2/v2/auth?...", "state": "..." }
```

#### `GET /auth/:provider/callback`
OAuth callback — exchanges the code, creates/updates the user, issues a JWT, and redirects to `{FRONTEND_URL}/auth/callback?token=...`.

#### `POST /auth/email` (Bearer token required)
Saves an email for a wallet user so CID notifications can be sent.

```json
// Request
{ "email": "you@example.com" }
// Response
{ "user": { "id": "...", "email": "you@example.com", ... } }
```

#### `GET /auth/me` (Bearer token required)
Returns the current user's profile.

#### `GET /auth/files` (Bearer token required)
Returns the authenticated user's uploaded files.

```json
{ "files": [{ "id": "...", "cid": "QmX...", "file_name": "...", "tx_hash": "0x...", "uploaded_at": "..." }] }
```

### Upload & Pipeline

#### `GET /health`
Returns server and queue status.

```json
{ "status": "ok", "queue": "job-queue", "redis": "redis://localhost:6379", "mode": "redis" }
```

#### `POST /submit-job`
Returns immediately and anchors a CID on-chain in the background. If the caller is authenticated, the CID is associated with their user record.

```json
// Request
{ "jobData": { "cid": "QmX..." } }

// Response
{ "ok": true, "jobId": "job-1712-...", "mode": "redis", "state": "processing" }
```

#### `POST /upload-file` (optional Bearer token)
Uploads a file to IPFS via Pinata. If authenticated, the file is linked to the current user.

- **Content-Type:** `multipart/form-data`
- **Field:** `file` (the file to upload)

```json
{ "ok": true, "cid": "QmX...", "provider": "pinata", "gatewayUrl": "https://...", "fileName": "document.pdf" }
```

#### `GET /files`
Returns metadata for all uploaded files.

```json
{ "files": [{ "cid": "QmX...", "fileName": "doc.pdf", ... }] }
```

#### `GET /files/:cid`
Downloads a file by its CID.

- **200:** File content with appropriate Content-Type
- **404:** `{ "error": "file not found" }`

#### `GET /jobs/:id`
Returns the status and data of a job (from the in-memory store or Redis).

```json
{ "id": "job-1712-...", "state": "completed", "data": { "cid": "QmX...", "txHash": "0x...", "contractAddress": "0x..." } }
```

#### `POST /admin/send-emails`
Triggers pending CID-notification emails.

```json
{ "ok": true, "sent": 4 }
```

---

## 10. Authentication & Identity

The full authentication architecture — SIWE flow, OAuth 2.0 redirect flows, JWT management, the CID-to-user association, and the email-notification pipeline — is documented in **[`docs/AUTH.md`](docs/AUTH.md)**.

### Key points

- **SIWE (MetaMask):** `nonce` → user signs an EIP-4361 message → backend verifies signature + nonce → JWT. The wallet address is EIP-55 checksummed on the frontend (required by the `siwe` library). New wallet users are prompted to add an email so they receive notifications.
- **OAuth 2.0 (Google/GitHub):** redirect flow; the provider's email is stored on the user record automatically.
- **JWT sessions:** Bearer token in the `Authorization` header, 7-day expiry, stored in `localStorage`.
- **CID → user ownership:** Uploads are attributed to the authenticated user (`req.user.id`). The tx-hash email is sent to that file's owner. `getFileByCid()` returns the most recent record so re-uploads go to the latest owner.
- **Email notifications:** When the worker/server anchors a CID, the file's owner is emailed their CID + gateway download link.

---

## 11. Deployment Pipeline

### Local Development

```bash
# Start full stack (Hardhat node + Redis + Backend + Worker + Frontend)
npm run dev
```

### Sepolia Deployment

```bash
# Step 1: Deploy the smart contract
npx hardhat run scripts/deploy-contract.ts --network sepolia

# Step 2: Update .env with the deployed address
# CONTRACT_ADDRESS=0x...

# Step 3: Run services (no local node needed)
redis-server           # Terminal 1
node prototype/server.js  # Terminal 2
node prototype/worker.js  # Terminal 3
npm run dev --prefix frontend  # Terminal 4
```

### Testing

```bash
# Run all tests
npx hardhat test

# Run Solidity tests only
npx hardhat test solidity

# Run TypeScript tests only
npx hardhat test nodejs

# Type-check TypeScript
npx hardhat build && npx tsc --noEmit
```

---

## 12. Security Considerations

### In Transit
- **Client-side encryption:** Files are encrypted in the browser using AES-256-GCM before transmission, ensuring the server never sees unencrypted content.
- **PBKDF2 key derivation:** 250,000 iterations of PBKDF2-SHA256 protect against brute-force attacks on the encryption passphrase.

### Authentication & Sessions
- **Three auth methods** are implemented: SIWE (EIP-4361), OAuth 2.0 (Google/GitHub), and JWT bearer tokens. SIWE verification validates the nonce, signature, and message fields (address must be EIP-55 checksummed). OAuth callbacks validate the provider state/code.
- **JWT secret:** `JWT_SECRET` in `.env`; the auth module reads it directly from `.env` as a fallback so tokens stay valid across restarts.
- **Pinata API keys:** Stored in `.env`, never exposed to the client.
- **Ethereum private key:** Used only for transaction signing by the server/worker. Never transmitted over the network.
- **Access control:** Protected endpoints (`/auth/me`, `/auth/files`, `/auth/email`) require a valid Bearer token; uploads use `optionalAuth` so the CID is associated with the current user when present.

### Infrastructure
- **Redis security:** The prototype connects to local Redis without authentication. Production Redis requires TLS and password authentication.
- **SQLite:** Local file database (`prototype/data/cloud.db`); production should migrate to a managed DB with proper credentials.

### Smart Contract
- **No access control:** The `postBlock` function is `external` with no access modifiers. Production contracts should implement role-based access (e.g., OpenZeppelin's `AccessControl`).
- **Array growth:** The `ipfsCIDs` array can grow unbounded. Production contracts may implement pagination or limits.

---



### Contract Address Registry Pattern

For enterprise-grade contract address management, use an on-chain registry:

```solidity
contract Registry {
    mapping(bytes32 => address) public contracts;
    event Updated(bytes32 indexed name, address addr);

    function set(bytes32 name, address addr) external onlyOwner {
        contracts[name] = addr;
        emit Updated(name, addr);
    }

    function get(bytes32 name) external view returns (address) {
        return contracts[name];
    }
}
```

The backend reads the contract address from the registry at startup instead of from a config file, enabling zero-downtime contract upgrades.

---

## 14. References

### Academic
- **Modeling and Assurance of Availability in Decentralized Cloud** — prior baseline three-stage queueing model reference

### Technology Documentation
- [Hardhat 3 Documentation](https://hardhat.org/llms.txt)
- [viem Documentation](https://viem.sh/llms.txt)
- [Next.js Documentation](https://nextjs.org/docs)
- [Solidity Documentation](https://docs.soliditylang.org/)
- [Pinata API Reference](https://docs.pinata.cloud/)
- [Bull Queue Documentation](https://github.com/OptimalBits/bull)

### Tools & Libraries
- **Hardhat** — `https://hardhat.org/`
- **forge-std** — `https://github.com/foundry-rs/forge-std`
- **OpenZeppelin Contracts** — `https://www.openzeppelin.com/contracts`
- **Infura** — `https://infura.io/` (Ethereum node provider)

---

*Document generated July 2026 — Decentralized Cloud Prototype v2.0 (authentication, SQLite persistence, email notifications, dedicated login, "Certified Ledger" design system)*
