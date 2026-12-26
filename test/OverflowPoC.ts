import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import type { Hex } from 'viem';

const UNIT = 1_000_000n;
const UINT64_MAX = 2n ** 64n - 1n;

void describe('VeilLaunch overflow safety', async function () {
  const connection = await network.create();
  const { fhevm, viem, networkHelpers } = connection;

  const wallets = await viem.getWalletClients();
  const [issuer, attacker, victim] = wallets;
  const publicClient = await viem.getPublicClient();

  async function deployFixture(supply: bigint, ticks: bigint[]) {
    const quote = await viem.deployContract('MockConfidentialUSDC');
    const block = await publicClient.getBlock();
    const now = block.timestamp;
    const launch = await viem.deployContract(
      'VeilLaunch',
      [quote.address, issuer.account.address, 'Overflow Test', 'OVF', supply, ticks, now, now + 3600n],
      { client: { wallet: issuer } },
    );
    return { quote, launch };
  }

  type Fixture = Awaited<ReturnType<typeof deployFixture>>;
  type Quote = Fixture['quote'];
  type Launch = Fixture['launch'];

  async function mintAndApprove(quote: Quote, launch: Launch, wallet: (typeof wallets)[number], amount: bigint) {
    const block = await publicClient.getBlock();
    let hash = await quote.write.mint([wallet.account.address, amount], { account: wallet.account });
    await publicClient.waitForTransactionReceipt({ hash });
    hash = await quote.write.setOperator([launch.address, block.timestamp + 86_400n], { account: wallet.account });
    await publicClient.waitForTransactionReceipt({ hash });
  }

  async function placeBid(launch: Launch, wallet: (typeof wallets)[number], tick: number, qty: bigint) {
    const encrypted = await fhevm.helpers.encryptUint64({
      value: qty,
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
    const result = await fhevm.client.decryptPublicValuesWithSignatures({ encryptedValues: handles });
    const values = result.clearValues.map((entry) => BigInt(entry.value));
    const settleHash = await launch.write.settle(
      [result.checkSignaturesArgs.abiEncodedCleartexts, result.checkSignaturesArgs.decryptionProof],
      { account: issuer.account },
    );
    await publicClient.waitForTransactionReceipt({ hash: settleHash });
    return values;
  }

  async function bidResult(launch: Launch, wallet: (typeof wallets)[number], bidId: number) {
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

  async function decryptBidQty(launch: Launch, wallet: (typeof wallets)[number], bidId: number) {
    const bid = (await launch.read.getBid([BigInt(bidId)])) as readonly [string, number, Hex, Hex, Hex, Hex, boolean];
    return fhevm.helpers.decryptUint64({
      euint64: bid[2],
      contractAddress: launch.address,
      userAddress: wallet.account.address,
    });
  }

  async function quoteBalance(quote: Quote, wallet: (typeof wallets)[number]) {
    const handle = (await quote.read.confidentialBalanceOf([wallet.account.address])) as Hex;
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: quote.address,
      userAddress: wallet.account.address,
    });
  }

  void it('neutralizes the reported wrapped-escrow exploit PoC', async function () {
    // Original PoC parameters: 1,000,000 supply; tiers $0.05 / $0.10 / $4,294.967296.
    // The top-tier product overflows uint64 before division, while the intended cost fits uint64.
    const supply = 1_000_000n * UNIT;
    const { quote, launch } = await deployFixture(supply, [50_000n, 100_000n, 4_294_967_296n]);

    await mintAndApprove(quote, launch, attacker, 10_000n * UNIT);
    await mintAndApprove(quote, launch, victim, 10_000n * UNIT);

    // Attacker's real cost is ~$4.28B, far more than their 10,000 cUSDC balance. The bid must be dropped
    // homomorphically (qty 0, escrow 0) instead of wrapping to a few thousandths of a dollar.
    const attackerBid = await placeBid(launch, attacker, 2, 996_432_412_673n);
    assert.equal(await decryptBidQty(launch, attacker, attackerBid), 0n);
    assert.equal(await quoteBalance(quote, attacker), 10_000n * UNIT);

    // Victim bids the remainder at $0.10. With the attacker's bid dropped, total demand is below supply.
    const victimBid = await placeBid(launch, victim, 1, 3_567_590_000n);
    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [0n, 3_567_590_000n, 0n]);
    assert.equal(await launch.read.clearingTick(), 3);
    assert.equal(await launch.read.clearingPrice(), 0n);

    const attackerResult = await bidResult(launch, attacker, attackerBid);
    assert.equal(attackerResult.allocation, 0n);
    assert.equal(attackerResult.refund, 0n);
    assert.equal(await quoteBalance(quote, attacker), 10_000n * UNIT);

    const victimResult = await bidResult(launch, victim, victimBid);
    assert.equal(victimResult.allocation, 0n);
    assert.equal(victimResult.refund, 356_759_000n);
    assert.equal(await quoteBalance(quote, victim), 10_000n * UNIT);

    const saleToken = await launch.read.saleToken();
    const token = await viem.getContractAt('VeilToken', saleToken as `0x${string}`);
    const attackerSaleHandle = (await token.read.confidentialBalanceOf([attacker.account.address])) as Hex;
    const attackerSaleBalance =
      attackerSaleHandle === `0x${'0'.repeat(64)}`
        ? 0n
        : await fhevm.helpers.decryptUint64({
            euint64: attackerSaleHandle,
            contractAddress: saleToken as `0x${string}`,
            userAddress: attacker.account.address,
          });
    assert.equal(attackerSaleBalance, 0n);
  });

  void it('settles a large legitimate raise whose supply x price exceeds uint64', async function () {
    // supply * maxPrice = 2^22 * > 2^64, but the intended escrow/charge quotient fits uint64.
    const supply = 1_000_000n * UNIT;
    const topPrice = 20_000n * UNIT; // $20,000 per token
    const { quote, launch } = await deployFixture(supply, [50_000n, topPrice]);

    const expectedCost = (supply * topPrice) / UNIT; // $20B in 6-decimal base units
    assert.ok(expectedCost <= UINT64_MAX);
    assert.ok(supply * topPrice > UINT64_MAX);

    const block = await publicClient.getBlock();
    let hash = await quote.write.mint([attacker.account.address, expectedCost], { account: attacker.account });
    await publicClient.waitForTransactionReceipt({ hash });
    hash = await quote.write.setOperator([launch.address, block.timestamp + 86_400n], {
      account: attacker.account,
    });
    await publicClient.waitForTransactionReceipt({ hash });

    const bidId = await placeBid(launch, attacker, 1, supply);
    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [0n, supply]);
    assert.equal(await launch.read.clearingTick(), 1);
    assert.equal(await launch.read.clearingPrice(), topPrice);

    const result = await bidResult(launch, attacker, bidId);
    assert.equal(result.allocation, supply);
    assert.equal(result.refund, 0n);
    assert.equal(await quoteBalance(quote, issuer), expectedCost);
    assert.equal(await quoteBalance(quote, attacker), 0n);
  });

  void it('drops a bid that would overflow a tier demand bucket', async function () {
    const supply = UINT64_MAX - 1_000_000n;
    const { quote, launch } = await deployFixture(supply, [UNIT]);

    // First bid takes almost the entire uint64 demand range; second bid (2 tokens) would wrap it.
    await mintAndApprove(quote, launch, attacker, supply);
    await mintAndApprove(quote, launch, victim, 10n * UNIT);

    const firstBid = await placeBid(launch, attacker, 0, supply);
    const overflowBid = await placeBid(launch, victim, 0, 2n * UNIT);
    assert.equal(await decryptBidQty(launch, victim, overflowBid), 0n);
    assert.equal(await quoteBalance(quote, victim), 10n * UNIT);

    const demands = await closeAndSettle(launch);
    assert.deepEqual(demands, [supply]);
    assert.equal(await launch.read.clearingTick(), 0);
    assert.equal(await launch.read.clearingPrice(), UNIT);
    assert.equal(await launch.read.remainingAtClearing(), supply);
    assert.equal(await launch.read.demandAtClearing(), supply);

    const firstResult = await bidResult(launch, attacker, firstBid);
    assert.equal(firstResult.allocation, supply);
    assert.equal(firstResult.refund, 0n);
    assert.equal(await quoteBalance(quote, attacker), 0n);

    const overflowResult = await bidResult(launch, victim, overflowBid);
    assert.equal(overflowResult.allocation, 0n);
    assert.equal(overflowResult.refund, 0n);
    assert.equal(await quoteBalance(quote, victim), 10n * UNIT);
    assert.equal(await quoteBalance(quote, issuer), supply);
  });

  void it('still rejects a launch whose max raise exceeds uint64', async function () {
    const quote = await viem.deployContract('MockConfidentialUSDC');
    const block = await publicClient.getBlock();
    const now = block.timestamp;
    const supply = UINT64_MAX;
    // maxPrice such that (supply * maxPrice) / UNIT > UINT64_MAX
    await assert.rejects(
      viem.deployContract(
        'VeilLaunch',
        [quote.address, issuer.account.address, 'Too Big', 'BIG', supply, [2n * UNIT], now, now + 3600n],
        { client: { wallet: issuer } },
      ),
    );
  });
});
