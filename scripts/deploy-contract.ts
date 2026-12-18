import { network } from "hardhat";

async function main() {
  const { viem } = await network.create();
  const [deployer] = await viem.getWalletClients();
  const contract = await viem.deployContract("DecentralizedCloud", []);

  console.log(`Deployed to ${contract.address}`);
  console.log(`Deployer: ${deployer.account.address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
