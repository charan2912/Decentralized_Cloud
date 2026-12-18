# Function Tokenization — SolarTrade (P2P energy settlement)

Demonstration of the professor's **function tokenization** assignment: pick a
meaningful Web2 energy application, select a function and convert it into a smart
contract, test it in isolation then in interaction, and track its execution on a
block explorer.

This complements the earlier **data tokenization** work (CID anchoring): there we
tokenized *data*; here we tokenize a *function*.

---

## 1. The concept — how tokenizing a function works (ABC\*DE)

A transaction may execute a mix of Web2 and Web3 functions. Suppose the sequence
`ABC*DE`, where `C*` is a tokenized function (a smart contract). Then, with
`x=0; A:x+1; B:x+1; C*:x-1; D:x+1; E:x+1`:

| Scenario | Result |
|---|---|
| **Monolithic Web2** (C runs locally) | x = 3 |
| **Web2 with C\* tokenized** | Web2 chain (A,B,D,E) = **4**; Web3 contract (C\*) = **1** |

This **state divergence** is the signature of function tokenization: the tokenized
function runs in a separate environment with its **own state**, and every call is
an immutable, on-chain, verifiable transaction.

> This is only the *concept*. The application itself uses the same idea but with
> **meaningful energy functions**, described below.

---

## 2. The energy application (STEP 1)

**App:** *SolarTrade* — peer-to-peer solar-energy trading and settlement.

A prosumer (rooftop solar) exports energy to a neighbor. Each settlement session
runs five steps on a settlement amount `x`:

| Step | Function | Layer | Operation |
|------|----------|-------|-----------|
| A | `validateMeterData` | Web2 | x = x + 5 (standing charge) |
| B | `computeNetExport` | Web2 | x = x + 12 kWh × 8 (production credit) |
| **C** | **`settleEnergyTrade`** | **Web2 → Web3 (TOKENIZED as C\*)** | **payment = 12 kWh × 15 price** |
| D | `applyGridServiceFee` | Web2 | x = x + 10 (grid fee) |
| E | `applyVAT` | Web2 | x = x + 5% |

Why tokenize the settlement step? P2P energy trades are a natural auditability
target: both parties and the grid operator want an immutable, tamper-evident
record of the volume, price, and payment. Putting this function on-chain makes
every settlement verifiable on Etherscan.

---

## 3. The tokenized function — the smart contract (STEP 2)

`contracts/EnergySettlement.sol` implements **C\***:

- `settleEnergyTrade(netExportKwh, marketPrice)` computes the payment
  (`payment = netExport × price`), accumulates it in the contract's **own state**
  (`totalSettledAmount`, `totalVolumeKwh`, `tradeCount`), and emits a
  `TradeSettled` event.
- Restricted to the `operator` (the app's signing account).

```solidity
function settleEnergyTrade(uint256 netExportKwh, uint256 marketPrice)
    external onlyOperator returns (uint256 payment)
{
    payment = netExportKwh * marketPrice;
    totalSettledAmount += payment;
    totalVolumeKwh += netExportKwh;
    tradeCount++;
    emit TradeSettled(netExportKwh, marketPrice, payment, block.timestamp);
    emit StateChanged(totalSettledAmount, totalVolumeKwh, tradeCount);
    return payment;
}
```

---

## 4. Testing (STEP 3)

### 4a. In isolation

`test/EnergySettlement.ts` deploys the contract alone and checks:
- `settleEnergyTrade(12, 15)` → payment 180, state (`totalSettledAmount`=180,
  `totalVolumeKwh`=12, `tradeCount`=1), mined transaction;
- the `TradeSettled` event carries the correct volume/price/payment;
- only the `operator` can settle.

### 4b. In interaction with the app

The same file runs the full P2P settlement with the Web2 functions (A, B, D, E)
calling C\* on-chain, and asserts the divergence:

```ts
assert.equal(xw2, 116n);                                 // Web2 ledger (A,B,D,E)
assert.equal(await c.read.totalSettledAmount(), 180n);   // Web3 on-chain state (C*)
```

It also asserts the **ABC\*DE concept** (Web2 x=4, Web3 x=1).

**Result: 5 passing tests.**

---

## 5. Tracking on the block explorer (STEP 4)

### Local node (development)

```bash
# terminal 1
npx hardhat node --port 8545

# terminal 2
node scripts/function-tokenization-demo.js        # local
```

The demo prints the contract address, transaction hash, block number, and the
`TradeSettled` event. Local transactions are not on Etherscan; the CLI notes that
you can re-run with `--sepolia` for a live link.

### Sepolia testnet (real Etherscan tracking)

```bash
node scripts/function-tokenization-demo.js --sepolia
# deploys EnergySettlement on Sepolia, prints:
#   Explorer : https://sepolia.etherscan.io/tx/<hash>
```

Or from the web app: open **Function Tokenization**, toggle **Sepolia**, and click
**Run** — the "View on Etherscan" link opens the live transaction.

---

## 6. Results

```
═══ FUNCTION TOKENIZATION · SolarTrade ═══

CONCEPT (ABC*DE)          Web2 x=4   Web3 x=1

STEP 3a · C LOCAL (monolithic Web2)
  A→5  B→101  C→281  D→291  E→305       FINAL x = 305

STEP 3b · C TOKENIZED (C* on-chain)
  A→5  B→101  C*→180 (on-chain)  D→111  E→116
  FINAL Web2 ledger (A,B,D,E)      = 116
  FINAL Web3 on-chain settlement (C*) = 180
```

The Web2 ledger and the on-chain settlement diverge because C\* runs in its own
verifiable environment. The on-chain record (volume, price, payment) is immutable
and Etherscan-verifiable.

---

## 7. Files

| File | Purpose |
|------|---------|
| `contracts/EnergySettlement.sol` | The tokenized function C\* (`settleEnergyTrade`) |
| `test/EnergySettlement.ts` | Isolation + interaction + concept tests |
| `prototype/energyApp.js` | SolarTrade Web2 app (A, B, D, E + C\* caller) |
| `scripts/function-tokenization-demo.js` | CLI demo (concept + real app + explorer) |
| `frontend/app/function-tokenization/page.tsx` | Web UI (local / Sepolia toggle) |
| `frontend/components/TokenNav.tsx` | Data vs Function tokenization navigation |

## 8. Extending to aerospace functions

The professor noted that the sequence will later be replaced with meaningful
energy and aerospace functions. The architecture supports this directly: swap the
Web2 functions in `energyApp.js` and the tokenized logic in `EnergySettlement.sol`
with domain functions, keeping the same isolation → interaction → explorer
workflow. For example, an aerospace flight-plan pipeline could tokenize the
"fuel-burn model" or "trajectory adjustment" function and verify each adjustment
on-chain.
