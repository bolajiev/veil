import { getAddress, type Address, type Hex } from 'viem';
import type { NewTaskActionFunction } from 'hardhat/types/tasks';

import { launchAbi } from '../abis.js';
import {
  BSC_TESTNET_CHAIN_ID,
  createZamaNodeSdk,
  exitAfter,
  formatUsd,
  loadDemoRecord,
  withRetry,
} from '../demo-helpers.js';

function toBigIntValue(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(value);
  if (typeof value === 'string') return BigInt(value);
  return 0n;
}

const run: NewTaskActionFunction = async (_args, hre) => {
  const connection = await hre.network.create();
  const publicClient = await connection.viem.getPublicClient();
  const chainId = await publicClient.getChainId();
  if (chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`veil close-settle targets BSC testnet (chain 97); connected to chain ${String(chainId)}.`);
  }

  const issuerWallet = (await connection.viem.getWalletClients()).at(0);
  if (!issuerWallet) throw new Error('No deployer account configured for this network.');

  const launchRaw = process.env.VEIL_LAUNCH;
  let launch: Address;
  if (launchRaw) {
    launch = getAddress(launchRaw);
  } else {
    const demo = await loadDemoRecord(chainId).catch(() => null);
    if (!demo) throw new Error('Set VEIL_LAUNCH=0x... or run "veil seed-demo" first.');
    launch = demo.launch;
  }

  const closed = await publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'closed' });
  const settled = await publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'settled' });
  if (!settled) {
    if (!closed) {
      const endTime = await publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'endTime' });
      const block = await publicClient.getBlock();
      if (block.timestamp < endTime) {
        const remaining = endTime - block.timestamp;
        throw new Error(
          `Bidding window is still open (${remaining.toString()}s left, ends ${new Date(
            Number(endTime) * 1000,
          ).toISOString()}). Wait for endTime before closing.`,
        );
      }
      console.log(`Closing ${launch} and making aggregate demand handles publicly decryptable...`);
      const closeHash = await issuerWallet.writeContract({
        address: launch,
        abi: launchAbi,
        functionName: 'close',
        account: issuerWallet.account,
        gas: 500_000n,
      });
      const closeReceipt = await publicClient.waitForTransactionReceipt({ hash: closeHash });
      if (closeReceipt.status !== 'success') throw new Error(`close() reverted: ${closeHash}`);
      console.log(`  close tx: ${closeHash}`);
    }

    const handles = await publicClient.readContract({
      address: launch,
      abi: launchAbi,
      functionName: 'getDemandHandles',
    });

    console.log('Requesting public decryption proof for aggregate demand from the Zama KMS...');
    const sdk = createZamaNodeSdk(publicClient);
    try {
      const result = await withRetry(
        () => sdk.decryption.decryptPublicValues([...handles], { timeout: 60_000 }),
        4,
        5000,
      );
      const values = handles.map((handle: Hex) => {
        const key = handle.toLowerCase() as Hex;
        const exact = result.clearValues[handle] ?? result.clearValues[key];
        return toBigIntValue(exact);
      });

      console.log('Encrypted aggregate demand:', values.map((value) => value.toString()).join(', '));
      console.log('Settling on-chain with the aggregate KMS proof...');
      const settleHash = await issuerWallet.writeContract({
        address: launch,
        abi: launchAbi,
        functionName: 'settle',
        args: [result.abiEncodedClearValues, result.decryptionProof],
        account: issuerWallet.account,
        gas: 1_000_000n,
      });
      const settleReceipt = await publicClient.waitForTransactionReceipt({ hash: settleHash });
      if (settleReceipt.status !== 'success') throw new Error(`settle() reverted: ${settleHash}`);
      console.log(`  settle tx: ${settleHash}`);
    } finally {
      sdk.terminate();
    }
  }

  const [clearingTick, clearingPrice, remainingAtClearing, demandAtClearing, unclaimedBids, tickCount, handles] =
    await Promise.all([
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'clearingTick' }),
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'clearingPrice' }),
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'remainingAtClearing' }),
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'demandAtClearing' }),
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'unclaimedBids' }),
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'tickCount' }),
      publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'getDemandHandles' }),
    ]);

  const sold = clearingTick < tickCount;
  console.log('\nSettlement summary:');
  console.log(
    JSON.stringify(
      {
        launch,
        sold,
        clearingTick,
        clearingPrice: clearingPrice.toString(),
        clearingPriceUsd: formatUsd(clearingPrice),
        remainingAtClearing: remainingAtClearing.toString(),
        demandAtClearing: demandAtClearing.toString(),
        unclaimedBids: unclaimedBids.toString(),
        demandHandles: handles,
      },
      null,
      2,
    ),
  );
  if (!sold) {
    console.log('Sale ended unsold: every bid can claim a full refund.');
  }
  console.log('\nNext: claim every bid privately (uses saved demo bidder keys):');
  console.log('  npx hardhat --network bscTestnet veil claim-demo');
};

const closeSettle: NewTaskActionFunction = async (args, hre) => {
  await exitAfter(async () => {
    await run(args, hre);
  });
};

export default closeSettle;
