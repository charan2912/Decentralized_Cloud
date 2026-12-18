import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";

describe("DecentralizedCloud", async function () {
  const { viem } = await network.create();

  it("stores submitted IPFS CIDs", async function () {
    const contract = await viem.deployContract("DecentralizedCloud");

    await contract.write.postBlock([["cid-1", "cid-2"]]);

    const stored = await contract.read.getIPFSCIDs([0n, 10n]);

    assert.deepEqual(stored, ["cid-1", "cid-2"]);
  });

  it("enforces non-empty bounded batches and amortizes postBlock gas across N", async function () {
    const publicClient = await viem.getPublicClient();
    const contract = await viem.deployContract("DecentralizedCloud");

    await assert.rejects(() => contract.write.postBlock([[]]), /invalid batch size/);

    const cidTemplate = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    const gasPerTxByN: Record<number, number> = {};
    for (const batchN of [1, 5, 10, 20]) {
      const batch = Array.from({ length: batchN }, (_, idx) => `${cidTemplate.slice(0, 42)}${String(idx).padStart(4, "0")}`);
      const txHash = await contract.write.postBlock([batch]);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      gasPerTxByN[batchN] = Number(receipt.gasUsed) / batchN;
    }
    assert.ok(gasPerTxByN[5] < gasPerTxByN[1], "batching N=5 must strictly reduce gas per CID vs N=1");
    assert.ok(gasPerTxByN[20] < gasPerTxByN[5], "larger batches amortize base transaction overhead");
  });
});
