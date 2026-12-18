const fs = require('fs');
const path = require('path');
const { loadEnvFile } = require('./envLoader');
const { createPublicClient, createWalletClient, http } = require('viem');

loadEnvFile();
const { mnemonicToAccount, privateKeyToAccount } = require('viem/accounts');

const DEFAULT_RPC_URL = 'http://127.0.0.1:8545';
const HARDHAT_MNEMONIC = 'test test test test test test test test test test test junk';
const CONTRACT_ARTIFACT_PATH = path.resolve(__dirname, '../artifacts/contracts/DecentralizedCloud.sol/DecentralizedCloud.json');

function getNetworkConfig(options = {}) {
  const rpcUrl = options.rpcUrl || process.env.RPC_URL || process.env.SEPOLIA_RPC_URL || DEFAULT_RPC_URL;
  const privateKey = options.privateKey || process.env.PRIVATE_KEY || process.env.SEPOLIA_PRIVATE_KEY;
  const contractAddress = options.contractAddress || process.env.CONTRACT_ADDRESS;
  const networkName = options.networkName || process.env.NETWORK_NAME || process.env.ETH_NETWORK || 'local';

  return { rpcUrl, privateKey, contractAddress, networkName };
}

function getArtifact() {
  if (!fs.existsSync(CONTRACT_ARTIFACT_PATH)) {
    throw new Error(`Contract artifact not found at ${CONTRACT_ARTIFACT_PATH}. Run \"npx hardhat compile\" first.`);
  }

  return JSON.parse(fs.readFileSync(CONTRACT_ARTIFACT_PATH, 'utf8'));
}

function normalizePrivateKey(value) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const normalized = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;

  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error('Invalid private key format (expected 64 hex characters).');
  }

  return normalized;
}

async function createContractClient(options = {}) {
  const { rpcUrl, privateKey, contractAddress, networkName } = getNetworkConfig(options);
  const artifact = getArtifact();

  let account;
  try {
    const normalizedPrivateKey = normalizePrivateKey(privateKey);
    if (normalizedPrivateKey) {
      account = privateKeyToAccount(normalizedPrivateKey);
    }
  } catch (error) {
    if (!privateKey) {
      console.warn('No valid PRIVATE_KEY provided; falling back to the local Hardhat account.');
    } else {
      console.warn('Invalid PRIVATE_KEY provided; falling back to the local Hardhat account.', error.message);
    }
  }

  if (!account) {
    account = mnemonicToAccount(HARDHAT_MNEMONIC, { index: 0 });
  }

  const publicClient = createPublicClient({ transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, transport: http(rpcUrl) });

  let resolvedAddress = contractAddress;
  if (!resolvedAddress) {
    const deploymentHash = await walletClient.deployContract({
      abi: artifact.abi,
      account,
      bytecode: artifact.bytecode,
      args: [],
    });

    const receipt = await publicClient.waitForTransactionReceipt({ hash: deploymentHash });
    resolvedAddress = receipt.contractAddress;
  }

  return {
    publicClient,
    walletClient,
    artifact,
    contractAddress: resolvedAddress,
    networkName,
  };
}

async function submitCidToContract(client, cid) {
  return submitCidBatchToContract(client, [cid]);
}

/* Post a whole block of CIDs in one transaction (the contract accepts arrays). */
async function submitCidBatchToContract(client, cids) {
  const hash = await client.walletClient.writeContract({
    address: client.contractAddress,
    abi: client.artifact.abi,
    functionName: 'postBlock',
    args: [cids],
  });

  const receipt = await client.publicClient.waitForTransactionReceipt({ hash });

  return { hash, receipt };
}

module.exports = {
  createContractClient,
  submitCidToContract,
  submitCidBatchToContract,
};
