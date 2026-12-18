/**
 * energyApp — "SolarTrade", a peer-to-peer solar-energy trading application.
 *
 * A settlement transaction for a P2P solar trade between a prosumer and a
 * consumer runs through five steps:
 *   A: validateMeterData    x = x + standingCharge      (Web2)
 *   B: computeNetExport     x = x + netExport·credit    (Web2)
 *   C: settleEnergyTrade    P2P payment = export·price  (Web2) ── TOKENIZED as C*
 *   D: applyGridServiceFee  x = x + gridFee             (Web2)
 *   E: applyVAT             x = x + VAT                 (Web2)
 *
 * Function C is converted to a smart contract (C*) that computes and records
 * the P2P payment on-chain with its OWN state. The ABC*DE *concept* is a
 * separate illustration (see conceptDemo): x=0;A:+1;B:+1;C*:-1;D:+1;E:+1
 * → Web2 x=4, Web3 x=1, showing state divergence.
 */
const { loadEnvFile } = require('./envLoader');
const fs = require('node:fs');
const path = require('node:path');
const { createPublicClient, createWalletClient, http } = require('viem');
const { privateKeyToAccount, mnemonicToAccount } = require('viem/accounts');

loadEnvFile();

/* ── Real energy parameters (configurable) ── */
function params(p = {}) {
  return {
    netExportKwh: BigInt(p.netExportKwh ?? 12),
    productionCredit: BigInt(p.productionCredit ?? 8),
    marketPrice: BigInt(p.marketPrice ?? 15),
    standingCharge: BigInt(p.standingCharge ?? 5),
    gridFee: BigInt(p.gridFee ?? 10),
    vatRate: BigInt(p.vatRate ?? 5),
  };
}

/* ── Web2 functions (parameterized) ── */
const A = (x, P) => x + P.standingCharge;                       // validateMeterData
const B = (x, P) => x + P.netExportKwh * P.productionCredit;    // computeNetExport
const D = (x, P) => x + P.gridFee;                              // applyGridServiceFee
const E = (x, P) => x + (x * P.vatRate) / 100n;                 // applyVAT

const STEP = (P) => ({
  A: `A · validateMeterData       +${P.standingCharge}`,
  B: `B · computeNetExport       +${P.netExportKwh}×${P.productionCredit}`,
  C: `C · settleEnergyTrade      ${P.netExportKwh}×${P.marketPrice}`,
  D: `D · applyGridServiceFee    +${P.gridFee}`,
  E: `E · applyVAT               +${P.vatRate}%`,
});

const ARTIFACT = path.resolve(__dirname, '../artifacts/contracts/EnergySettlement.sol/EnergySettlement.json');
const DEFAULT_RPC = 'http://127.0.0.1:8545';
const HARDHAT_MNEMONIC = 'test test test test test test test test test test test junk';

/* ── ABC*DE CONCEPT illustration (the professor's toy example) ── */
function conceptDemo() {
  const a = (x) => x + 1n; const b = (x) => x + 1n; const c = (x) => x - 1n;
  const d = (x) => x + 1n; const e = (x) => x + 1n;
  let web2 = 0n;
  web2 = a(web2); web2 = b(web2); web2 = d(web2); web2 = e(web2); // A,B,D,E (C* offloaded)
  const web3 = c(2n); // C* on-chain with its own state (x=2 → x-1 → 1)
  return {
    description: 'Concept: x=0; A:+1 B:+1 C*:-1 D:+1 E:+1',
    web2x: web2, // 4
    web3x: web3, // 1
  };
}

/* ── Real app: C LOCAL (monolithic Web2) ── */
function runMonolithic(p = {}) {
  const P = params(p);
  const step = STEP(P);
  let x = 0n;
  const trace = [];
  x = A(x, P); trace.push([step.A, x]);
  x = B(x, P); trace.push([step.B, x]);
  x = x + P.netExportKwh * P.marketPrice; trace.push([step.C, x]); // C local
  x = D(x, P); trace.push([step.D, x]);
  x = E(x, P); trace.push([step.E, x]);
  return { x, trace, params: { netExportKwh: P.netExportKwh.toString(), marketPrice: P.marketPrice.toString() } };
}

/* ── Real app: C TOKENIZED (C* on-chain) ── */
async function runTokenized(opts = {}) {
  const P = params(opts.params);
  const step = STEP(P);
  const isSepolia = opts.network === 'sepolia' || (opts.rpcUrl && opts.rpcUrl.includes('sepolia'));
  const rpcUrl = opts.rpcUrl || (isSepolia ? process.env.RPC_URL : DEFAULT_RPC);
  const artifact = JSON.parse(fs.readFileSync(ARTIFACT, 'utf8'));

  const isLocal = rpcUrl.includes('127.0.0.1') || rpcUrl.includes('localhost');
  let account;
  const key = opts.privateKey || (!isLocal ? process.env.PRIVATE_KEY : undefined);
  if (key) {
    const k = key.trim().startsWith('0x') ? key.trim() : `0x${key.trim()}`;
    account = privateKeyToAccount(k);
  } else {
    account = mnemonicToAccount(HARDHAT_MNEMONIC, { index: 0 });
  }

  const publicClient = createPublicClient({ transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, transport: http(rpcUrl) });

  /* Deploy a fresh EnergySettlement contract (the tokenized C*) */
  const deployment = await walletClient.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [] });
  const depReceipt = await publicClient.waitForTransactionReceipt({ hash: deployment });
  const contractAddress = depReceipt.contractAddress;

  /* Web2 chain: A, B, D, E (C* is offloaded to Web3) */
  let xw2 = 0n;
  const trace = [];
  xw2 = A(xw2, P); trace.push([step.A, xw2]);
  xw2 = B(xw2, P); trace.push([step.B, xw2]);

  /* C* — the tokenized P2P settlement, on-chain */
  const hash = await walletClient.writeContract({
    address: contractAddress, abi: artifact.abi, functionName: 'settleEnergyTrade',
    args: [P.netExportKwh, P.marketPrice],
  });
  const txReceipt = await publicClient.waitForTransactionReceipt({ hash });
  const payment = await publicClient.readContract({ address: contractAddress, abi: artifact.abi, functionName: 'totalSettledAmount' });
  const volume = await publicClient.readContract({ address: contractAddress, abi: artifact.abi, functionName: 'totalVolumeKwh' });
  const trades = await publicClient.readContract({ address: contractAddress, abi: artifact.abi, functionName: 'tradeCount' });
  trace.push([`C* · settleEnergyTrade → payment ${payment} (on-chain)`, payment]);

  xw2 = D(xw2, P); trace.push([step.D, xw2]);
  xw2 = E(xw2, P); trace.push([step.E, xw2]);

  return {
    netExportKwh: P.netExportKwh.toString(),
    marketPrice: P.marketPrice.toString(),
    payment: payment.toString(),
    totalVolumeKwh: volume.toString(),
    tradeCount: trades.toString(),
    web2x: xw2,                                   // Web2 ledger
    web3x: payment,                               // Web3 on-chain settlement state
    txHash: hash,
    gasUsed: formatEther(txReceipt.gasUsed * txReceipt.effectiveGasPrice) + ' SepoliaETH',
    blockNumber: txReceipt.blockNumber,
    contractAddress,
    etherscanUrl: etherscanUrl(hash, isSepolia),
    isSepolia,
    trace,
  };
}

function etherscanUrl(txHash, isSepolia) {
  if (isSepolia) return `https://sepolia.etherscan.io/tx/${txHash}`;
  return null; // local: no Etherscan — caller shows the tx hash + a note
}

module.exports = { runMonolithic, runTokenized, conceptDemo, params };
