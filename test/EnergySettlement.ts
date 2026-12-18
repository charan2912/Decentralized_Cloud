import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";

/* SolarTrade — P2P solar-energy trading. Parameters mirroring the app. */
const NET_EXPORT_KWH = 12n;
const PRODUCTION_CREDIT = 8n;
const MARKET_PRICE = 15n;
const STANDING_CHARGE = 5n;
const GRID_FEE = 10n;
const VAT_RATE = 5n;

/* Web2 functions (A, B, D, E) */
const A = (x: bigint) => x + STANDING_CHARGE;
const B = (x: bigint) => x + NET_EXPORT_KWH * PRODUCTION_CREDIT;
const D = (x: bigint) => x + GRID_FEE;
const E = (x: bigint) => x + (x * VAT_RATE) / 100n;

describe("EnergySettlement", async function () {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();

  it("[ISOLATION] tokenized C* settles a trade and maintains on-chain state", async function () {
    const c = await viem.deployContract("EnergySettlement");
    assert.equal(await c.read.totalSettledAmount(), 0n);
    assert.equal(await c.read.tradeCount(), 0n);

    const tx = await c.write.settleEnergyTrade([NET_EXPORT_KWH, MARKET_PRICE]);
    const receipt = await publicClient.getTransactionReceipt({ hash: tx });

    /* payment = 12 × 15 = 180 */
    assert.equal(await c.read.totalSettledAmount(), 180n);
    assert.equal(await c.read.totalVolumeKwh(), 12n);
    assert.equal(await c.read.tradeCount(), 1n);
    assert.ok(receipt.blockNumber > 0n);
  });

  it("[ISOLATION] C* emits a TradeSettled event with correct payment", async function () {
    const c = await viem.deployContract("EnergySettlement");
    await c.write.settleEnergyTrade([NET_EXPORT_KWH, MARKET_PRICE]);
    const events = await publicClient.getContractEvents({
      address: c.address as `0x${string}`,
      abi: c.abi,
      eventName: "TradeSettled",
    });
    assert.ok(events.length >= 1);
    assert.equal(events[0].args.payment, 180n);
    assert.equal(events[0].args.volumeKwh, 12n);
  });

  it("[ISOLATION] only the operator can settle", async function () {
    const c = await viem.deployContract("EnergySettlement");
    const [, other] = await viem.getWalletClients();
    await assert.rejects(() => other.writeContract({
      address: c.address as `0x${string}`, abi: c.abi, functionName: "settleEnergyTrade", args: [12n, 15n],
    }));
  });

  it("[INTEGRATION] P2P settlement: Web2 ledger and Web3 on-chain state", async function () {
    const c = await viem.deployContract("EnergySettlement");

    /* Web2 chain (A, B, D, E) — C* runs on-chain with its own state */
    let xw2 = 0n;
    xw2 = A(xw2);       // 5
    xw2 = B(xw2);       // 5 + 96 = 101
    await c.write.settleEnergyTrade([NET_EXPORT_KWH, MARKET_PRICE]); // C* on-chain → 180
    xw2 = D(xw2);       // 111
    xw2 = E(xw2);       // 111 + 5.55 → 116 (integer division: +5)
    assert.equal(xw2, 116n, "Web2 ledger (A,B,D,E)");

    assert.equal(await c.read.totalSettledAmount(), 180n, "Web3 on-chain settlement state (C*)");
    assert.equal(await c.read.tradeCount(), 1n);
  });

  it("[CONCEPT] ABC*DE example: Web2 x=4, Web3 x=1", async function () {
    const c = await viem.deployContract("EnergySettlement");
    let web2 = 0n;
    web2 += 1n; web2 += 1n; web2 += 1n; web2 += 1n; // A,B,D,E (+1 each)
    const web3 = 2n - 1n;                            // C*: x-1 with own state x=2
    assert.equal(web2, 4n);
    assert.equal(web3, 1n);
  });
});
