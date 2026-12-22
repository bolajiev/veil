import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import type { Hex } from 'viem';

const UNIT = 1_000_000n;
const TICKS = [100_000n, 200_000n, 300_000n];
const SUPPLY = 1_000n * UNIT;

void describe('VEIL confidential launch', async function () {
  const connection = await network.create();
  const { fhevm, viem, networkHelpers } = connection;

  const wallets = await viem.getWalletClients();
  const [issuer, alice, bob, carol] = wallets;
  const publicClient = await viem.getPublicClient();

  async function deployLaunch(supply = SUPPLY, ticks = TICKS) {
    const quote = await viem.deployContract('MockConfidentialUSDC');
    const block = await publicClient.getBlock();
    const now = block.timestamp;

    const launch = await viem.deployContract(
      'VeilLaunch',
      [quote.address, issuer.account.address, 'Veil Demo', 'VEIL', supply, ticks, now, now + 3600n],
      { client: { wallet: issuer } },
    );

    for (const wallet of [issuer, alice, bob, carol]) {
      const hash = await quote.write.mint([wallet.account.address, 10_000n * UNIT], {
        account: wallet.account,
      });
      await publicClient.waitForTransactionReceipt({ hash });
    }

    const until = now + 86_400n * 365n;
    for (const wallet of [alice, bob, carol]) {
      const hash = await quote.write.setOperator([launch.address, until], {
        account: wallet.account,
      });
      await publicClient.waitForTransactionReceipt({ hash });
    }

    return { quote, launch, now };
  }

  type Launch = Awaited<ReturnType<typeof deployLaunch>>['launch'];
  type Quote = Awaited<ReturnType<typeof deployLaunch>>['quote'];
  type Wallet = (typeof wallets)[number];

  async function placeBid(launch: Launch, wallet: Wallet, tick: number, wholeTokens: bigint) {
    const encrypted = await fhevm.helpers.encryptUint64({
      value: wholeTokens * UNIT,
      contractAddress: launch.address,
      userAddress: wallet.account.address,
    });
    const hash = await launch.write.bid([tick, encrypted.externalEuint64, encrypted.inputProof], {
      account: wallet.account,
    });
    await publicClient.waitForTransactionReceipt({ hash });
    return Number(await launch.read.bidCount()) - 1;
  }

  async function closeAndSettle(launch: Launch) {
    await networkHelpers.time.increase(3601);

    const closeHash = await launch.write.close();
    await publicClient.waitForTransactionReceipt({ hash: closeHash });

    const handles = (await launch.read.getDemandHandles()) as readonly Hex[];
    const result = await fhevm.client.decryptPublicValuesWithSignatures({
      encryptedValues: handles,
    });
    const values = result.clearValues.map((entry) => BigInt(entry.value));

    const settleHash = await launch.write.settle(
      [result.checkSignaturesArgs.abiEncodedCleartexts, result.checkSignaturesArgs.decryptionProof],
      { account: issuer.account },
    );
    await publicClient.waitForTransactionReceipt({ hash: settleHash });
    return values;
  }

  async function claimBid(launch: Launch, wallet: Wallet, bidId: number) {
    const hash = await launch.write.claim([BigInt(bidId)], { account: wallet.account });
    await publicClient.waitForTransactionReceipt({ hash });

    const bid = (await launch.read.getBid([BigInt(bidId)])) as readonly [string, number, Hex, Hex, Hex, Hex, boolean];

    const allocation = await fhevm.helpers.decryptUint64({
      euint64: bid[4],
      contractAddress: launch.address,
      userAddress: wallet.account.address,
    });
    const refund = await fhevm.helpers.decryptUint64({
      euint64: bid[5],
      contractAddress: launch.address,
      userAddress: wallet.account.address,
    });

    return { allocation, refund };
  }

  async function quoteBalance(quote: Quote, wallet: Wallet) {
    const handle = (await quote.read.confidentialBalanceOf([wallet.account.address])) as Hex;
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: quote.address,
      userAddress: wallet.account.address,
    });
  }

  async function saleBalance(launch: Launch, wallet: Wallet) {
    const tokenAddress = await launch.read.saleToken();
    const token = await viem.getContractAt('VeilToken', tokenAddress as `0x${string}`);
    const handle = (await token.read.confidentialBalanceOf([wallet.account.address])) as Hex;
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: tokenAddress as `0x${string}`,
      userAddress: wallet.account.address,
    });
  }

  void it('clears at the highest crossing tier and settles everyone privately', async function () {
    const { quote, launch } = await deployLaunch();

    const aliceBid = await placeBid(launch, alice, 0, 600n);
    const bobBid = await placeBid(launch, bob, 1, 500n);
    const carolBid = await placeBid(launch, carol, 2, 200n);

    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [600n * UNIT, 500n * UNIT, 200n * UNIT]);

    assert.equal(await launch.read.clearingTick(), 0);
    assert.equal(await launch.read.clearingPrice(), 100_000n);
    assert.equal(await launch.read.remainingAtClearing(), 300n * UNIT);
    assert.equal(await launch.read.demandAtClearing(), 600n * UNIT);

    const aliceResult = await claimBid(launch, alice, aliceBid);
    assert.equal(aliceResult.allocation, 300n * UNIT);
    assert.equal(aliceResult.refund, 30n * UNIT);

    const bobResult = await claimBid(launch, bob, bobBid);
    assert.equal(bobResult.allocation, 500n * UNIT);
    assert.equal(bobResult.refund, 50n * UNIT);

    const carolResult = await claimBid(launch, carol, carolBid);
    assert.equal(carolResult.allocation, 200n * UNIT);
    assert.equal(carolResult.refund, 40n * UNIT);

    assert.equal(await quoteBalance(quote, alice), 10_000n * UNIT - 60n * UNIT + 30n * UNIT);
    assert.equal(await quoteBalance(quote, bob), 10_000n * UNIT - 100n * UNIT + 50n * UNIT);
    assert.equal(await quoteBalance(quote, carol), 10_000n * UNIT - 60n * UNIT + 40n * UNIT);
    assert.equal(await quoteBalance(quote, issuer), 10_000n * UNIT + 100n * UNIT);

    assert.equal(await saleBalance(launch, alice), 300n * UNIT);
    assert.equal(await saleBalance(launch, bob), 500n * UNIT);
    assert.equal(await saleBalance(launch, carol), 200n * UNIT);

    assert.equal(await launch.read.unclaimedBids(), 0n);

    const withdrawHash = await launch.write.withdrawUnsold();
    await publicClient.waitForTransactionReceipt({ hash: withdrawHash });
    assert.equal(await saleBalance(launch, issuer), 0n);
  });

  void it('refunds every bid when demand does not reach supply', async function () {
    const { quote, launch } = await deployLaunch();
    const aliceBid = await placeBid(launch, alice, 2, 100n);

    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [0n, 0n, 100n * UNIT]);

    assert.equal(await launch.read.clearingTick(), 3);
    assert.equal(await launch.read.clearingPrice(), 0n);
    assert.equal(await launch.read.remainingAtClearing(), 0n);

    const result = await claimBid(launch, alice, aliceBid);
    assert.equal(result.allocation, 0n);
    assert.equal(result.refund, 30n * UNIT);
    assert.equal(await quoteBalance(quote, alice), 10_000n * UNIT);
    assert.equal(await quoteBalance(quote, issuer), 10_000n * UNIT);

    const withdrawHash = await launch.write.withdrawUnsold();
    await publicClient.waitForTransactionReceipt({ hash: withdrawHash });
    assert.equal(await saleBalance(launch, issuer), SUPPLY);
  });

  void it('drops a bid that exceeds the bidder balance instead of reverting', async function () {
    const bigSupply = 1_000_000n * UNIT;
    const { quote, launch } = await deployLaunch(bigSupply);
    const aliceBid = await placeBid(launch, alice, 2, 100_000n);

    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [0n, 0n, 0n]);
    assert.equal(await launch.read.clearingTick(), 3);
    assert.equal(await launch.read.clearingPrice(), 0n);

    const result = await claimBid(launch, alice, aliceBid);
    assert.equal(result.allocation, 0n);
    assert.equal(result.refund, 0n);
    assert.equal(await quoteBalance(quote, alice), 10_000n * UNIT);

    const withdrawHash = await launch.write.withdrawUnsold();
    await publicClient.waitForTransactionReceipt({ hash: withdrawHash });
    assert.equal(await saleBalance(launch, issuer), bigSupply);
  });

  void it('drops a quantity larger than the supply', async function () {
    const { quote, launch } = await deployLaunch();
    const aliceBid = await placeBid(launch, alice, 0, 2_000n);

    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [0n, 0n, 0n]);

    const result = await claimBid(launch, alice, aliceBid);
    assert.equal(result.allocation, 0n);
    assert.equal(result.refund, 0n);
    assert.equal(await quoteBalance(quote, alice), 10_000n * UNIT);
  });

  void it('allocates pro rata at the marginal tier', async function () {
    const { quote, launch } = await deployLaunch(SUPPLY, [100_000n, 200_000n]);

    const aliceBid = await placeBid(launch, alice, 0, 600n);
    const bobBid = await placeBid(launch, bob, 0, 600n);
    const carolBid = await placeBid(launch, carol, 1, 300n);

    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [1_200n * UNIT, 300n * UNIT]);

    assert.equal(await launch.read.clearingTick(), 0);
    assert.equal(await launch.read.clearingPrice(), 100_000n);
    assert.equal(await launch.read.remainingAtClearing(), 700n * UNIT);
    assert.equal(await launch.read.demandAtClearing(), 1_200n * UNIT);

    const aliceResult = await claimBid(launch, alice, aliceBid);
    assert.equal(aliceResult.allocation, 350n * UNIT);
    assert.equal(aliceResult.refund, 25n * UNIT);

    const bobResult = await claimBid(launch, bob, bobBid);
    assert.equal(bobResult.allocation, 350n * UNIT);
    assert.equal(bobResult.refund, 25n * UNIT);

    const carolResult = await claimBid(launch, carol, carolBid);
    assert.equal(carolResult.allocation, 300n * UNIT);
    assert.equal(carolResult.refund, 30n * UNIT);

    assert.equal(await quoteBalance(quote, issuer), 10_000n * UNIT + 100n * UNIT);
    assert.equal(
      (await saleBalance(launch, alice)) + (await saleBalance(launch, bob)) + (await saleBalance(launch, carol)),
      SUPPLY,
    );
  });

  void it('keeps bid quantities private until the owner chooses to share them', async function () {
    const { launch } = await deployLaunch();
    const aliceBid = await placeBid(launch, alice, 1, 250n);

    const demandHandle = (await launch.read.demandHandle([1])) as Hex;
    await assert.rejects(async () => {
      await fhevm.helpers.decryptPublicUint64({ euint64: demandHandle });
    });
    await assert.rejects(async () => {
      await fhevm.helpers.decryptUint64({
        euint64: demandHandle,
        contractAddress: launch.address,
        userAddress: bob.account.address,
      });
    });

    const bid = (await launch.read.getBid([BigInt(aliceBid)])) as readonly [
      string,
      number,
      Hex,
      Hex,
      Hex,
      Hex,
      boolean,
    ];

    const ownQty = await fhevm.helpers.decryptUint64({
      euint64: bid[2],
      contractAddress: launch.address,
      userAddress: alice.account.address,
    });
    assert.equal(ownQty, 250n * UNIT);

    await assert.rejects(async () => {
      await fhevm.helpers.decryptUint64({
        euint64: bid[2],
        contractAddress: launch.address,
        userAddress: bob.account.address,
      });
    });
  });

  void it('registers launches by their issuer only', async function () {
    const { quote, launch } = await deployLaunch();
    const registry = await viem.deployContract('VeilRegistry', [quote.address]);

    await assert.rejects(async () => {
      const hash = await registry.write.register([launch.address], { account: alice.account });
      await publicClient.waitForTransactionReceipt({ hash });
    });

    const hash = await registry.write.register([launch.address], { account: issuer.account });
    await publicClient.waitForTransactionReceipt({ hash });

    assert.equal(await registry.read.launchCount(), 1n);
    const info = (await registry.read.getLaunch([0n])) as {
      launch: string;
      issuer: string;
      saleToken: string;
      name: string;
      symbol: string;
      supply: bigint;
      startTime: bigint;
      endTime: bigint;
      tickCount: number;
    };
    assert.equal(info.launch.toLowerCase(), launch.address.toLowerCase());
    assert.equal(info.issuer.toLowerCase(), issuer.account.address.toLowerCase());
    assert.equal(info.name, 'Veil Demo');
    assert.equal(info.symbol, 'VEIL');
    assert.equal(info.supply, SUPPLY);
    assert.equal(info.tickCount, 3);

    const page = await registry.read.getLaunches([0n, 10n]);
    assert.equal((page as readonly unknown[]).length, 1);
  });
});
