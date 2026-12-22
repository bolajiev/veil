import type { NewTaskActionFunction } from 'hardhat/types/tasks';
import { getAddress } from 'viem';

import { QUOTE_BY_CHAIN, saveRegistryRecord } from '../demo-helpers.js';

const deployRegistry: NewTaskActionFunction = async (_args, hre) => {
  const connection = await hre.network.create();
  const publicClient = await connection.viem.getPublicClient();
  const chainId = await publicClient.getChainId();
  const wallet = (await connection.viem.getWalletClients()).at(0);
  if (!wallet) throw new Error('No deployer account configured for this network.');
  const quoteRaw = process.env.VEIL_QUOTE ?? QUOTE_BY_CHAIN[chainId];
  if (!quoteRaw) throw new Error(`No default quote token for chain ${String(chainId)}; set VEIL_QUOTE.`);
  const quote = getAddress(quoteRaw);

  console.log(`Deploying VeilRegistry on chain ${String(chainId)} with quote ${quote}...`);
  const { contract: registry, deploymentTransaction } = await connection.viem.sendDeploymentTransaction(
    'VeilRegistry',
    [quote],
  );
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: deploymentTransaction.hash,
    confirmations: 2,
  });
  const record = {
    chainId,
    registry: registry.address,
    quote,
    deployer: wallet.account.address,
    deployerBalance: (await publicClient.getBalance({ address: wallet.account.address })).toString(),
    blockNumber: receipt.blockNumber.toString(),
    transactionHash: deploymentTransaction.hash,
  };
  await saveRegistryRecord(record);
  console.log(JSON.stringify(record, null, 2));
};

export default deployRegistry;
