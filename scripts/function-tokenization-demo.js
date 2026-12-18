/**
 * Function Tokenization demo — SolarTrade P2P energy settlement.
 *
 * Shows the ABC*DE *concept* (how tokenizing a function causes state
 * divergence), then runs the REAL energy app with the settlement function
 * tokenized on-chain and prints the block-explorer tracking.
 *
 * Usage:
 *   node scripts/function-tokenization-demo.js            # local Hardhat node
 *   node scripts/function-tokenization-demo.js --sepolia  # live Sepolia (Etherscan link)
 */
import energyApp from '../prototype/energyApp.js';
const { runMonolithic, runTokenized, conceptDemo } = energyApp;

function table(rows) {
  const w = [42, 10];
  const line = '─'.repeat(w[0] + w[1] + 3);
  console.log(line);
  for (const [label, value] of rows) {
    console.log(` ${label.padEnd(w[0])}│ ${String(value).padStart(w[1] - 1)}`);
  }
  console.log(line);
}

async function main() {
  const useSepolia = process.argv.includes('--sepolia');
  console.log('\n═══ FUNCTION TOKENIZATION · SolarTrade (P2P energy settlement) ═══\n');

  console.log('STEP 1 · Pick a meaningful Web2 energy app\n  → SolarTrade: peer-to-peer solar-energy trading / settlement\n');
  console.log('STEP 2 · Select a function and tokenize it\n  → C: settleEnergyTrade  →  C* smart contract\n');

  console.log('CONCEPT · how function tokenization works (ABC*DE)\n  x=0; A:+1 B:+1 C*:-1 D:+1 E:+1');
  const cpt = conceptDemo();
  table([['Web2 (A,B,D,E share one state)', cpt.web2x], ['Web3 (C* own state)', cpt.web3x]]);

  console.log('\nSTEP 3a · Run the REAL app with C LOCAL (monolithic Web2)\n');
  const mono = runMonolithic();
  table([...mono.trace, ['FINAL settlement (Web2, C local)', mono.x]]);

  console.log(`\nSTEP 3b · Run the REAL app with C TOKENIZED (C* on-chain, ${useSepolia ? 'Sepolia' : 'local node'})\n`);
  const tok = await runTokenized(useSepolia ? { network: 'sepolia' } : { rpcUrl: 'http://127.0.0.1:8545' });
  table([
    ...tok.trace,
    ['FINAL Web2 ledger (A,B,D,E)', tok.web2x],
    ['FINAL Web3 on-chain settlement (C*)', tok.web3x],
  ]);

  console.log('\nSTEP 4 · Track the tokenized function on the block explorer\n');
  console.log(`  Contract : ${tok.contractAddress}`);
  console.log(`  Tx hash  : ${tok.txHash}`);
  console.log(`  Block    : ${tok.blockNumber?.toString()}`);
  if (tok.etherscanUrl) {
    console.log(`  Explorer : ${tok.etherscanUrl}`);
  } else {
    console.log('  Explorer : local node — re-run with --sepolia for a live Etherscan link');
  }
  console.log(`  Events   : TradeSettled(volumeKwh=12, pricePerKwh=15, payment=${tok.payment})`);

  console.log(`\nRESULT · State divergence:\n  Web2 ledger reports x = ${tok.web2x}\n  Web3 contract reports x = ${tok.web3x}\n  → The tokenized function runs in a separate, verifiable execution\n    environment; every call is an immutable, traceable on-chain transaction.\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
