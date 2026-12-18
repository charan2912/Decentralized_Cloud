# Hardhat + viem project

## Project layout

```
contracts/        Solidity source files (*.sol) and unit tests (*.t.sol)
test/             TypeScript integration tests (node:test + viem)
ignition/         Hardhat Ignition deployment modules
scripts/          Standalone scripts run with `hardhat run`
prototype/        Express.js backend server, worker, IPFS service, auth system
frontend/         Next.js frontend with auth UI (login + dashboard)
docs/             Documentation (AUTH.md, etc.)
hardhat.config.ts
```

## Auth system

The project uses a three-method authentication system converging on JWT:

- **SIWE** (Sign-In with Ethereum, EIP-4361) — MetaMask wallet auth. The frontend EIP-55-checksums the address before signing (the `siwe` lib rejects non-checksummed addresses). New wallet users are prompted to add an email so CID notifications work.
- **OAuth 2.0** — Google and GitHub login. Requires client ID/secret in `.env` and matching redirect URIs (`http://localhost:3001/auth/{provider}/callback`).
- **JWT** — Bearer tokens in `Authorization` header, 7-day expiry. `JWT_SECRET` is read from `.env` directly as a fallback.

Key modules:
- `prototype/auth.js` — SIWE verify, OAuth2 redirects, JWT issue/verify, `requireAuth`/`optionalAuth` middleware, `POST /auth/email`
- `prototype/db.js` — SQLite via better-sqlite3 (users + files tables). `getFileByCid()` returns the most recent upload of a CID.
- `prototype/emailService.js` — SMTP email for CID notifications (nodemailer); dev-noop when SMTP unset.
- `frontend/components/AuthProvider.tsx` — auth context (`user`, `login`, `logout`); persists JWT in localStorage.
- `frontend/components/WalletButton.tsx` — SIWE flow via viem + email-collection step.
- `frontend/components/OAuthButtons.tsx` — Google/GitHub buttons.

All auth routes are registered in `prototype/server.js` via `registerRoutes(app)`.

## Frontend

- **`/login`** — dedicated sign-in page (SIWE + OAuth). Already-authenticated users are redirected to `/`.
- **`/`** (dashboard) — auth-guarded: redirects to `/login` when unauthenticated; shows a loading guard while auth resolves. Includes logout in the header and account modal.
- **`/auth/callback`** — OAuth landing; captures `?token=` and routes to the dashboard.
- Design system is "The Certified Ledger" (vermilion `--seal`, brass `--amber`, Space Grotesk + JetBrains Mono). Tokens live in `frontend/app/globals.css`.

## Pipeline (v2.0)

- `submit-job` returns immediately; the server anchors the CID inline via `processCid()` in the background. The Bull/Redis worker is optional — the server also works without Redis.
- Frontend polls `GET /jobs/:id` against an in-memory job store.
- On anchor, the file's owner is emailed their CID + gateway download link.

## Testing

- **Backend (44 tests, `node:test`):** `cd prototype && node --test test/db.test.js test/auth.test.js test/email.test.js test/integration.test.js`
- **Contracts (11 tests, Foundry + viem):** `npx hardhat test`
- **Embedded Markovian `(f, r)` Model, Legacy `(α, β)` Helpers & Simulator (`node:test`):** `node --test scripts/model/ctmc.test.js`
- **Cross-Validation Sweep:** `node scripts/model/validate.js`
- When writing or modifying tests, configuring `hardhat.config.ts`, or interacting with the network from TypeScript, invoke the **`hardhat`** skill. It covers Solidity and TypeScript testing, how to choose between them, `forge-std` cheatcodes, the `network.create()` API, `networkHelpers`, and the compile-then-typecheck workflow. The skill itself points to the matching `hardhat-toolbox-*` skill for toolbox-specific guidance (clients, contract interaction, assertions).

## Docs

- Hardhat 3 — https://hardhat.org/llms.txt
- viem — https://viem.sh/llms.txt
