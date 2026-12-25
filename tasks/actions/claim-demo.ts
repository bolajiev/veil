import { getAddress, parseEther, type Address } from 'viem';
import type { NewTaskActionFunction } from 'hardhat/types/tasks';

import { launchAbi } from '../abis.js';
import { BSC_TESTNET_CHAIN_ID, createBidderWallet, exitAfter, loadDemoRecord } from '../demo-helpers.js';

const run: NewTaskActionFunction = async (_args, hre) => {
  const connection = await hre.network.create();
  const publicClient = await connection.viem.getPublicClient();
  const chainId = await publicClient.getChainId();
  if (chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`veil claim-demo targets BSC testnet (chain 97); connected to chain ${String(chainId)}.`);
  }

  const issuerWallet = (await connection.viem.getWalletClients()).at(0);
  if (!issuerWallet) throw new Error('No deployer account configured for this network.');
  const launchRaw = process.env.VEIL_LAUNCH;
  const launchArg = launchRaw ? getAddress(launchRaw) : undefined;
  const record = await loadDemoRecord(chainId, launchArg);
  const launch: Address = launchArg ?? record.launch;

  const settled = await publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'settled' });
  if (!settled) {
    throw new Error('Launch is not settled yet. Run "veil close-settle" after the window ends.');
  }

  const claims: { bidder: Address; bidId: string; tx: string }[] = [];
  const topUpTarget = parseEther('0.0002');
  for (const entry of record.bidders) {
    const wallet = createBidderWallet(entry.privateKey);
    const account = wallet.account;
    const bidder = account.address;

    const ids = await publicClient.readContract({
      address: launch,
      abi: launchAbi,
      functionName: 'bidIdsOf',
      args: [bidder],
    });

    for (const bidId of ids) {
      const bid = await publicClient.readContract({
        address: launch,
        abi: launchAbi,
        functionName: 'getBid',
        args: [bidId],
      });
      // getBid returns a tuple: [bidder, tick, qty, escrow, allocation, refund, claimed]
      if (bid[6]) continue;

      const balance = await publicClient.getBalance({ address: bidder });
      if (balance < topUpTarget) {
        const topUp = topUpTarget - balance;
        console.log(`Topping up ${bidder} for claim gas...`);
        const fundHash = await issuerWallet.sendTransaction({
          to: bidder,
          value: topUp,
          account: issuerWallet.account,
        });
        await publicClient.waitForTransactionReceipt({ hash: fundHash });
      }

      console.log(`Claiming bid #${bidId.toString()} for ${bidder} (tick ${String(bid[1])})...`);
      const claimHash = await wallet.writeContract({
        address: launch,
        abi: launchAbi,
        functionName: 'claim',
        args: [bidId],
        account,
        gas: 1_500_000n,
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash: claimHash });
      if (receipt.status !== 'success') throw new Error(`claim(${bidId.toString()}) reverted: ${claimHash}`);
      console.log(`  claim tx: ${claimHash}`);
      claims.push({ bidder, bidId: bidId.toString(), tx: claimHash });
    }
  }

  const unclaimedBids = await publicClient.readContract({
    address: launch,
    abi: launchAbi,
    functionName: 'unclaimedBids',
  });
  let unsoldWithdrawn = await publicClient.readContract({
    address: launch,
    abi: launchAbi,
    functionName: 'unsoldWithdrawn',
  });
  let withdrawTx: string | null = null;

  if (unclaimedBids === 0n && !unsoldWithdrawn) {
    console.log('All bids claimed. Issuer is withdrawing unsold tokens confidentially...');
    const withdrawHash = await issuerWallet.writeContract({
      address: launch,
      abi: launchAbi,
      functionName: 'withdrawUnsold',
      account: issuerWallet.account,
      gas: 1_000_000n,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: withdrawHash });
    if (receipt.status !== 'success') throw new Error(`withdrawUnsold() reverted: ${withdrawHash}`);
    unsoldWithdrawn = true;
    withdrawTx = withdrawHash;
    console.log(`  withdraw tx: ${withdrawHash}`);
  }

  console.log('\nDemo claims complete:');
  console.log(
    JSON.stringify(
      {
        launch,
        claims,
        unclaimedBids: unclaimedBids.toString(),
        unsoldWithdrawn,
        withdrawTx,
      },
      null,
      2,
    ),
  );
};

const claimDemo: NewTaskActionFunction = async (args, hre) => {
  await exitAfter(async () => {
    await run(args, hre);
  });
};

export default claimDemo;
