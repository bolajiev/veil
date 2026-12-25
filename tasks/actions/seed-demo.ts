import { generatePrivateKey } from 'viem/accounts';
import { getAddress, parseEther, type Address, type Hex } from 'viem';
import type { NewTaskActionFunction } from 'hardhat/types/tasks';

import { launchAbi, quoteAbi, registryAbi, saleTokenAbi, underlyingAbi } from '../abis.js';
import {
  BSC_TESTNET_CHAIN_ID,
  QUOTE_BY_CHAIN,
  UNDERLYING_BY_CHAIN,
  UNIT,
  createBidderWallet,
  createZamaNodeSdk,
  demoRecordPath,
  exitAfter,
  formatUsd,
  parseBidSpec,
  parsePriceToUnits,
  parseTokenAmount,
  readJsonFile,
  registryRecordPath,
  saveDemoRecord,
  type DemoBidder,
  type DemoRecord,
  type RegistryRecord,
} from '../demo-helpers.js';

const UINT64_MAX = 2n ** 64n - 1n;
const MAX_UINT48 = 281_474_976_710_655n;
const DEFAULT_TICKS = '0.05,0.10,0.20,0.30';
const DEFAULT_BIDS = '0:200000,1:380000,1:220000,2:250000,2:150000,3:120000';
const DEFAULT_DURATION = String(7 * 24 * 60 * 60);

const run: NewTaskActionFunction = async (_args, hre) => {
  const connection = await hre.network.create();
  const publicClient = await connection.viem.getPublicClient();
  const chainId = await publicClient.getChainId();
  if (chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`veil seed-demo targets BSC testnet (chain 97); connected to chain ${String(chainId)}.`);
  }

  const issuerWallet = (await connection.viem.getWalletClients()).at(0);
  if (!issuerWallet) throw new Error('No deployer account configured for this network.');
  const issuer = issuerWallet.account.address;

  const registryRaw = process.env.VEIL_REGISTRY;
  let registry: Address;
  if (registryRaw) {
    registry = getAddress(registryRaw);
  } else {
    const record = await readJsonFile<RegistryRecord>(registryRecordPath(chainId));
    if (!record) {
      throw new Error(
        `No registry record at ${registryRecordPath(chainId)}. Run "veil deploy-registry" or set VEIL_REGISTRY.`,
      );
    }
    registry = record.registry;
  }

  const quoteRaw = process.env.VEIL_QUOTE ?? QUOTE_BY_CHAIN[chainId];
  const underlyingRaw = process.env.VEIL_UNDERLYING ?? UNDERLYING_BY_CHAIN[chainId];
  if (!quoteRaw || !underlyingRaw) {
    throw new Error('No default quote token for this chain; set VEIL_QUOTE and VEIL_UNDERLYING.');
  }
  const quote = getAddress(quoteRaw);
  const underlying = getAddress(underlyingRaw);

  const name = (process.env.VEIL_NAME ?? 'Veil Genesis').trim();
  const symbol = (process.env.VEIL_SYMBOL ?? 'VEIL').trim().toUpperCase();
  const supply = parseTokenAmount(process.env.VEIL_SUPPLY ?? '1000000');
  const ticks = (process.env.VEIL_TICKS ?? DEFAULT_TICKS).split(',').map(parsePriceToUnits);
  if (ticks.length === 0 || ticks.length > 16) throw new Error('VEIL_TICKS must contain 1-16 prices.');
  for (let i = 0; i < ticks.length; i++) {
    if (ticks[i] === 0n) throw new Error('Every tick price must be greater than zero.');
    if (i > 0 && ticks[i] <= ticks[i - 1]) throw new Error('VEIL_TICKS must be strictly increasing.');
  }
  const maxPrice = ticks[ticks.length - 1];
  if ((supply * maxPrice) / UNIT > UINT64_MAX) {
    throw new Error('supply * maxPrice overflows uint64; lower supply or prices.');
  }

  const duration = BigInt(process.env.VEIL_DURATION_SECONDS ?? DEFAULT_DURATION);
  if (duration <= 0n) throw new Error('VEIL_DURATION_SECONDS must be positive.');

  const bidSpecs = (process.env.VEIL_DEMO_BIDS ?? DEFAULT_BIDS)
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map(parseBidSpec);
  if (bidSpecs.length === 0) throw new Error('VEIL_DEMO_BIDS is empty.');
  for (const spec of bidSpecs) {
    if (spec.tick >= ticks.length) {
      throw new Error(`Bid tick ${String(spec.tick)} is outside the ${String(ticks.length)} configured tiers.`);
    }
  }

  const fundingPerBidder = parseEther(process.env.VEIL_BIDDER_FUNDING_TBNB ?? '0.0005');
  const balance = await publicClient.getBalance({ address: issuer });
  const minGasReserve = parseEther('0.001');
  const needed = fundingPerBidder * BigInt(bidSpecs.length) + minGasReserve;
  if (balance < needed) {
    throw new Error(
      `Deployer ${issuer} has ${(Number(balance) / 1e18).toFixed(4)} tBNB; needs ~${(Number(needed) / 1e18).toFixed(
        4,
      )} tBNB to fund ${String(bidSpecs.length)} demo bidders. Claim tBNB from the BNB Chain faucet.`,
    );
  }

  const block = await publicClient.getBlock();
  const startTime = block.timestamp;
  const endTime = startTime + duration;

  console.log(`Deploying ${name} (${symbol}) with ${String(ticks.length)} tiers on chain ${String(chainId)}...`);
  console.log(`  registry: ${registry}`);
  console.log(`  issuer:   ${issuer}`);

  const { contract: launchContract, deploymentTransaction } = await connection.viem.sendDeploymentTransaction(
    'VeilLaunch',
    [quote, issuer, name, symbol, supply, ticks, startTime, endTime],
    { gas: 6_000_000n },
  );
  const launch = launchContract.address;
  const deployTx = deploymentTransaction.hash;
  const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployTx });
  if (deployReceipt.status !== 'success') throw new Error(`Launch deployment reverted: ${deployTx}`);
  console.log(`  launch:   ${launch} (tx ${deployTx})`);

  const saleToken = await publicClient.readContract({
    address: launch,
    abi: launchAbi,
    functionName: 'saleToken',
  });
  const tokenName = await publicClient.readContract({ address: saleToken, abi: saleTokenAbi, functionName: 'name' });
  const tokenSymbol = await publicClient.readContract({
    address: saleToken,
    abi: saleTokenAbi,
    functionName: 'symbol',
  });
  console.log(`  token:    ${tokenName} (${tokenSymbol}) at ${saleToken}`);

  console.log('Registering the launch in VeilRegistry...');
  const registerHash = await issuerWallet.writeContract({
    address: registry,
    abi: registryAbi,
    functionName: 'register',
    args: [launch],
    account: issuerWallet.account,
    gas: 500_000n,
  });
  const registerReceipt = await publicClient.waitForTransactionReceipt({ hash: registerHash });
  if (registerReceipt.status !== 'success') throw new Error(`Registration reverted: ${registerHash}`);

  const record: DemoRecord = {
    chainId,
    registry,
    quote,
    underlying,
    launch,
    saleToken,
    issuer,
    name,
    symbol,
    supply: supply.toString(),
    tickPrices: ticks.map((price) => price.toString()),
    startTime: startTime.toString(),
    endTime: endTime.toString(),
    deployTx,
    bidders: [],
  };
  await saveDemoRecord(record);

  console.log(`Seeding ${String(bidSpecs.length)} encrypted bids (first encryption fetches FHE keys/CRS)...`);
  const sdk = createZamaNodeSdk(publicClient);
  try {
    for (let index = 0; index < bidSpecs.length; index++) {
      const spec = bidSpecs[index];
      const tick = spec.tick;
      const qty = parseTokenAmount(spec.qtyWhole);
      const price = ticks[tick];
      const cost = (qty * price) / UNIT;
      if (cost <= 0n) throw new Error(`Bid ${String(index)} has zero escrow cost.`);

      const privateKey: Hex = generatePrivateKey();
      const bidderWallet = createBidderWallet(privateKey);
      const bidderAccount = bidderWallet.account;
      const bidder: Address = bidderAccount.address;
      console.log(
        `\n[${String(index + 1)}/${String(bidSpecs.length)}] bidder ${bidder} -> tick ${String(tick)} (${formatUsd(
          price,
        )}), qty ${spec.qtyWhole}, escrow ${formatUsd(cost)}`,
      );

      const fundHash = await issuerWallet.sendTransaction({
        to: bidder,
        value: fundingPerBidder,
        account: issuerWallet.account,
      });
      const fundReceipt = await publicClient.waitForTransactionReceipt({ hash: fundHash });
      if (fundReceipt.status !== 'success') throw new Error(`Funding tx reverted: ${fundHash}`);

      const mintHash = await bidderWallet.writeContract({
        address: underlying,
        abi: underlyingAbi,
        functionName: 'mint',
        args: [bidder, cost],
        account: bidderAccount,
        gas: 150_000n,
      });
      await publicClient.waitForTransactionReceipt({ hash: mintHash });

      const approveHash = await bidderWallet.writeContract({
        address: underlying,
        abi: underlyingAbi,
        functionName: 'approve',
        args: [quote, cost],
        account: bidderAccount,
        gas: 100_000n,
      });
      await publicClient.waitForTransactionReceipt({ hash: approveHash });

      const wrapHash = await bidderWallet.writeContract({
        address: quote,
        abi: quoteAbi,
        functionName: 'wrap',
        args: [bidder, cost],
        account: bidderAccount,
        gas: 800_000n,
      });
      const wrapReceipt = await publicClient.waitForTransactionReceipt({ hash: wrapHash });
      if (wrapReceipt.status !== 'success') throw new Error(`Wrap reverting: ${wrapHash}`);

      const operatorHash = await bidderWallet.writeContract({
        address: quote,
        abi: quoteAbi,
        functionName: 'setOperator',
        args: [launch, Number(MAX_UINT48)],
        account: bidderAccount,
        gas: 100_000n,
      });
      await publicClient.waitForTransactionReceipt({ hash: operatorHash });

      console.log('  encrypting quantity...');
      const encrypted = await sdk.encrypt({
        values: [{ type: 'euint64', value: qty } as const],
        contractAddress: launch,
        userAddress: bidder,
      });
      const encryptedQty = encrypted.encryptedValues[0];

      console.log('  submitting sealed bid...');
      const bidHash = await bidderWallet.writeContract({
        address: launch,
        abi: launchAbi,
        functionName: 'bid',
        args: [tick, encryptedQty, encrypted.inputProof],
        account: bidderAccount,
        gas: 2_500_000n,
      });
      const bidReceipt = await publicClient.waitForTransactionReceipt({ hash: bidHash });
      if (bidReceipt.status !== 'success') throw new Error(`Bid reverted: ${bidHash}`);

      const bidCount = await publicClient.readContract({ address: launch, abi: launchAbi, functionName: 'bidCount' });
      const bidId = bidCount - 1n;
      console.log(`  bid #${bidId.toString()} sealed in ${bidHash}`);

      const entry: DemoBidder = {
        address: bidder,
        privateKey,
        tick,
        tickPrice: price.toString(),
        qty: qty.toString(),
        cost: cost.toString(),
        bidId: bidId.toString(),
        bidTx: bidHash,
      };
      record.bidders.push(entry);
      await saveDemoRecord(record);
    }
  } finally {
    sdk.terminate();
  }

  const afterBlock = await publicClient.getBlock();
  console.log('\nDemo launch seeded.');
  console.log(
    JSON.stringify(
      {
        chainId,
        registry,
        launch,
        saleToken,
        name,
        symbol,
        tickPrices: ticks.map(formatUsd),
        startTime: new Date(Number(startTime) * 1000).toISOString(),
        endTime: new Date(Number(endTime) * 1000).toISOString(),
        blockTimestamp: new Date(Number(afterBlock.timestamp) * 1000).toISOString(),
        bids: record.bidders.map((bidder) => ({
          address: bidder.address,
          bidId: bidder.bidId,
          tick: bidder.tick,
          price: formatUsd(BigInt(bidder.tickPrice)),
          qty: bidder.qty,
          cost: bidder.cost,
        })),
        demoRecord: demoRecordPath(chainId),
        launchUrl: `?launch=${launch}`,
      },
      null,
      2,
    ),
  );
  console.log('\nNext: when the window ends, run:');
  console.log('  npx hardhat --network bscTestnet veil close-settle');
  console.log('  npx hardhat --network bscTestnet veil claim-demo');
};

const seedDemo: NewTaskActionFunction = async (args, hre) => {
  await exitAfter(async () => {
    await run(args, hre);
  });
};

export default seedDemo;
