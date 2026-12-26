# VEIL — sealed-bid token launches on BNB Chain

**VEIL** is a confidential token launch protocol built with Zama FHEVM on BNB Smart Chain. Issuers publish a
public price ladder and supply. Bidders submit **encrypted quantities** at public price tiers and escrow
confidential cUSDC. When the window closes, only the **aggregate demand curve** and a single **uniform clearing
price** are revealed. Individual bids, allocations, and refunds stay encrypted forever, readable only by their
owner.

> Zama Developer Program — Season 6 / BNB Privacy Hackathon · target use case: _sealed-bid allocations for token
> sales and launchpads_.

Live demo: **https://veil-bnb.vercel.app**

- **Veil Registry** (ownerless index, chain 97): [`0x81c2BB680d1BAB110a70788f2Ac60fA95b913ba9`](https://testnet.bscscan.com/address/0x81c2BB680d1BAB110a70788f2Ac60fA95b913ba9)
- **Veil Genesis** — live sealed-bid launch, 7 encrypted bids, closes 15 Jan 2027 22:00 UTC:
  [`0x1CC3e5238Cd71D6C7Cf93E916C26Cab89aeaf3f0`](https://testnet.bscscan.com/address/0x1CC3e5238Cd71D6C7Cf93E916C26Cab89aeaf3f0) ·
  [open in app](https://veil-bnb.vercel.app/?launch=0x1CC3e5238Cd71D6C7Cf93E916C26Cab89aeaf3f0)
- **Veil Anchor** — settled demo launch with six sealed bids (cleared at $0.10 with 80% marginal fill; all six
  bids claimed and unsold tokens withdrawn):
  [`0xE85b5fC78fA605932DDE3fF41e6c1174C8FC1E99`](https://testnet.bscscan.com/address/0xE85b5fC78fA605932DDE3fF41e6c1174C8FC1E99) ·
  [open in app](https://veil-bnb.vercel.app/?launch=0xE85b5fC78fA605932DDE3fF41e6c1174C8FC1E99)
- GitHub: **https://github.com/bolajiev/veil**

## Try it on BSC testnet

1. Open **https://veil-bnb.vercel.app** with MetaMask/Rabby on BNB Smart Chain Testnet (chain 97; RPC
   `https://bsc-testnet-dataseed.bnbchain.org`, explorer `https://testnet.bscscan.com`). You need a little tBNB
   for gas — see the faucet link in the bid desk panel.
2. Open **Veil Genesis** (live until 15 Jan 2027 22:00 UTC), connect your wallet, and click **Get 100 test cUSDC**
   to mint test USDCMock and wrap it into confidential cUSDC.
3. Pick a price tier, enter a quantity, and click **Seal bid**. Your browser encrypts the quantity, authorizes
   the launch as cUSDC operator, and submits the sealed bid. The block explorer shows only your address, the
   chosen tier, and the bid count.
4. Sign the permit prompt to unlock **your own** encrypted quantity, escrow, and balances. Other wallets only see
   ciphertext handles.
5. After the window ends, anyone can **close** and **settle** the launch. Visit **Veil Anchor** to see a completed
   launch with its aggregate demand curve, clearing price, and private claims.

## Why confidentiality is structural

On a public chain, a token sale order book is a front-running map. Every bid leaks size, conviction, and the
shape of the demand curve before the sale clears; whales get watched, small bidders get squeezed out of marginal
tiers, and allocations turn into a negotiation with the crowd.

VEIL moves the order book onto FHE ciphertexts:

| Item                                    | Visibility                                          |
| --------------------------------------- | --------------------------------------------------- |
| Price ladder, supply, open/close window | Public                                              |
| Bid quantity                            | Encrypted (`euint64`), readable by the bidder       |
| Bid escrow (cUSDC)                      | Encrypted, pulled with `confidentialTransferFrom`   |
| Per-tier demand while bidding is open   | Encrypted, readable only by the contract            |
| Per-tier demand after close             | Publicly decrypted in one aggregate KMS proof       |
| Clearing price and pro-rata remainder   | Public (computed on-chain from revealed aggregates) |
| Allocation and refund per bid           | Encrypted, readable by the bidder after claim       |
| Issuer proceeds                         | Encrypted, readable by the issuer                   |

The contract never decrypts an individual bid — not during bidding, not during clearing, not during claiming.
Bids run through FHE operations (`select`, `add`, `mul`, `div`) from submission to settlement.

## How a launch clears

A launch has `uint64 supply` (6-decimal sale-token units) and an increasing list of `uint64 tickPrices` (USD per
token, 6 decimals). Each price tier `k` has an encrypted demand bucket `_demand[k]`.

1. **Open** — `bid(tick, externalEuint64 qty, bytes inputProof)`:
   - `qty` is decrypted only inside FHE. Quantities larger than `supply` are zeroed with an encrypted `select`, so
     no bidder can reveal a range or break arithmetic by bidding `2^64 - 1`.
   - Escrow cost `qty * tickPrice / 1e6` is bounded to fit in `uint64` by a constructor check
     (`supply * maxPrice / 1e6 <= uint64 max`).
   - `quote.confidentialTransferFrom(msg.sender, launch, cost)` returns an encrypted success flag. If the pull
     fails (no balance / no operator approval), the bid is recorded with encrypted quantity and escrow `0`,
     indistinguishable on-chain from a valid bid.
   - The encrypted quantity is added to `_demand[tick]`.
2. **Close** — after `endTime`, anyone calls `close()`, marking every aggregate demand handle publicly decryptable.
3. **Settle** — anyone fetches the decrypted aggregate vector from the Zama KMS (with proof) and calls
   `settle(abiEncodedCleartexts, decryptionProof)`. The contract verifies the single aggregate proof with
   `FHE.checkSignatures`, then walks tiers from the highest price down. The first tier whose cumulative demand
   reaches supply is the clearing tick `t*`:

   - `clearingPrice = tickPrices[t*]`
   - `remainingAtClearing = supply - demandAbove(t*)`
   - `demandAtClearing = demand[t*]`

   If total demand is below supply, the sale ends **unsold** (`clearingTick = tickCount`, `clearingPrice = 0`) and
   every bid is refunded in full.

4. **Claim** — each bidder calls `claim(bidId)` once:
   - Bids above `t*` receive their full encrypted quantity.
   - Bids at `t*` receive `floor(qty * remainingAtClearing / demandAtClearing)` via homomorphic `euint128`
     multiplication and division — pro-rata without revealing anyone's size.
   - Bids below `t*` receive allocation `0`.
   - The encrypted charge (`alloc * clearingPrice / 1e6`) moves to the issuer in cUSDC; the encrypted remainder
     is refunded to the bidder. Allocation and refund handles are ACL-allowed to the bidder only.
   - All quote and sale-token transfers are confidential (`VeilToken` / `cUSDCMock`).
5. **Withdraw unsold** — once every bid has claimed, the issuer withdraws the remaining encrypted supply plus
   integer-rounding dust from the sale token.

## Architecture

```
contracts/
  VeilLaunch.sol              sealed-bid auction + encrypted settlement and claims
  VeilToken.sol               fixed-supply ERC-7984-style confidential sale token (6 decimals)
  VeilRegistry.sol            ownerless index of launches; issuers register their own deployments
  interfaces/IConfidentialERC20.sol
  mocks/MockConfidentialUSDC.sol   test-only faucet token (tests / local dev)
```

- `VeilRegistry` is immutable and ownerless. Issuers deploy their own `VeilLaunch` (which in turn deploys its
  `VeilToken`), then call `register(launch)`. The registry checks that the launch's quote token matches the
  registry's quote and that the caller is the launch issuer.
- On BSC testnet the quote asset is Zama's official `cUSDCMock`
  (`0xbD875FBC6048461f703691793049Da082CeF9e78`), wrapped from the public `USDCMock` faucet token
  (`0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`).
- The frontend's create flow deploys `VeilLaunch` directly from the browser using the committed ABI + bytecode,
  then registers it in the registry.

### Frontend (`app/`)

Vite + React 19 + TypeScript + wagmi/viem with `@zama-fhe/react-sdk` and `@zama-fhe/sdk`.

- **Launch ledger** — reads launches from `VeilRegistry`; can also open any launch via `?launch=0x…`.
- **Bid desk** — wrap test USDCMock → cUSDC, grant `VeilLaunch` operator approval, encrypt a bid quantity in the
  browser, submit it; shows encrypted position countdowns.
- **Reveal & settle** — fetches the public decryption proof from the Zama relayer after close and calls `settle`.
- **Claims** — bidder claims allocation + refund; issuer withdraws unsold tokens after all claims.
- **Create launch** — issuer sets token identity, supply, window, and 1–16 price tiers, deploys and registers.
- **Private view** — user decryption via an EIP-712 permit to read the bidder's own quantities, escrows,
  allocations, refunds, and balances.

## Run locally

Requirements: Node.js 22.23.4+, npm 10+.

```bash
npm install
npm run compile
npm test
```

`npm test` runs the FHEVM test suite in `test/Veil.ts` (7 end-to-end tests covering uniform clearing, failed
auction refunds, over-supply and insufficient-balance bid dropping, pro-rata marginal allocation, pre-close
decryption denial and bid privacy, and registry registration).

```bash
cd app
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production bundle in app/dist
```

## Deploy to BNB Smart Chain testnet

The Hardhat config already includes `bscTestnet` (chain id 97). Put the deployer key in the Hardhat keystore or
environment:

```bash
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
# or: export BSC_TESTNET_PRIVATE_KEY=0x...
```

Deploy the registry (uses official cUSDCMock on chain 97; override with `VEIL_QUOTE` if needed):

```bash
npx hardhat --network bscTestnet veil deploy-registry
```

The task prints JSON with `registry`, `quote`, `deployer`, and the transaction hash. Put the registry address in
`app/src/deployments.ts` (`DEPLOYED_REGISTRY`) or pass it at build time:

```bash
cd app
VITE_REGISTRY_ADDRESS=0x... npm run build
```

You can also point a build at any registry at runtime with `?registry=0x…`.

### Seed a demo launch (and run the full lifecycle from the CLI)

The `veil` tasks in `tasks/` use `@zama-fhe/sdk`'s `node()` relayer transport for encryption and public
decryption on real networks (the Hardhat plugin's FHE helpers are for dev networks only). Demo state is stored under
`deployments/` (gitignored, because seeded demo bidder keys live there).

1. Deploy a launch and place encrypted bids from freshly generated, funded demo bidder wallets:

   ```bash
   npx hardhat --network bscTestnet veil seed-demo
   ```

   Defaults: 1,000,000 supply token `VEIL`, tiers `$0.05 / $0.10 / $0.20 / $0.30`, 7-day window, six bids across
   the ladder (`0:200000,1:380000,1:220000,2:250000,2:150000,3:120000`). With those defaults the sale clears at
   `$0.10` with the marginal tier 80% filled (`remainingAtClearing = 480,000`, `demandAtClearing = 600,000`).
   Each bidder mints test `USDCMock`, approves and wraps it into official `cUSDCMock`, sets the launch as operator,
   and submits an encrypted quantity. The task prints the launch URL and writes `deployments/97.demo.json`.

   Environment overrides: `VEIL_REGISTRY`, `VEIL_NAME`, `VEIL_SYMBOL`, `VEIL_SUPPLY`, `VEIL_TICKS` (comma-separated
   USD prices), `VEIL_DURATION_SECONDS`, `VEIL_DEMO_BIDS` (comma-separated `tick:qty` pairs),
   `VEIL_BIDDER_FUNDING_TBNB` (default `0.0005` per bidder).

2. After `endTime`, close the sale, fetch the public decryption proof for all aggregate demand handles, and settle:

   ```bash
   npx hardhat --network bscTestnet veil close-settle
   # or target a specific launch: VEIL_LAUNCH=0x... npx hardhat --network bscTestnet veil close-settle
   ```

3. Claim every seeded bid confidentially (using the saved demo bidder keys) and withdraw unsold tokens once all
   bids have claimed:

   ```bash
   npx hardhat --network bscTestnet veil claim-demo
   # or target a specific launch: VEIL_LAUNCH=0x... npx hardhat --network bscTestnet veil claim-demo
   ```

Demo records are written to `deployments/97.demo.json` (latest launch) and `deployments/97.<launch>.demo.json`
(per launch), so multiple launches with their own demo bidder keys can be tracked side by side. Pass
`VEIL_LAUNCH=0x...` to `veil close-settle` or `veil claim-demo` to select a specific launch.

For a short "completed" demo launch, set e.g. `VEIL_DURATION_SECONDS=600` and `VEIL_NAME="Veil Anchor"` before
step 1, then run steps 2–3 after the ten-minute window ends. For a long-running live launch, use a window that ends
near the submission deadline; anyone can call `close()` and `settle()` after it ends.

## Security update (25 Dec 2026)

An audit found a `uint64` wrap in the original escrow/charge math: `supply * maxPrice / 1e6 <= uint64 max`
allowed the quotient to fit while the intermediate `qty * price` product wrapped before division. The fix:

- Escrow cost and claim charge now compute `euint128` products and divide by `UNIT` before narrowing to
  `euint64` (the constructor bound guarantees the quotient fits).
- Bid quantities that would overflow a tier's encrypted demand bucket are dropped homomorphically before escrow
  is pulled.
- Settlement curve sums use `uint256`.
- The regression suite in `test/OverflowPoC.ts` reproduces the reported wrapped-escrow attack and verifies it
  is neutralized, while legitimate raises whose `supply × price` exceeds `uint64` still work.

The deployed demo launches (Genesis `0x1CC3…f3f0` and Anchor `0xE85b…1E99`) predate this patch but are not
exploitable: their `supply × maxPrice` is `3 × 10^17`, far below `2^64`. New launches created through the app use
the patched `VeilLaunch` bytecode.

## Privacy and trust notes

- **FHEVM decryption model** — aggregate demand handles are made publicly decryptable at `close()`. The KMS
  returns clear values plus a single signature; `settle` verifies it with `FHE.checkSignatures` over the exact
  handle list. Individual bid handles are never marked publicly decryptable.
- **Encrypted failure is silent** — an over-balance or unapproved bid is stored with encrypted qty/escrow `0`
  rather than reverting, so observers cannot distinguish invalid bids from valid ones by transaction outcome.
  (Operator approval itself is a public precondition: `setOperator` must be called before `bid`.)
- **Bid privacy from the issuer/operator** — the contract is the only ACL principal for `_demand`, and only the
  bidder is allowed to decrypt their own bid fields (plus contract internals for computation). The deployer of
  the demo launch necessarily knows the demo bid values it seeded; real launches have no such party.
- **Bounds** — quantities, supply, prices, and per-tier demand are `uint64`. The constructor bounds the maximum
  raise: `supply * maxPrice / 1e6 <= uint64 max`. Escrow cost and claim charge multiply in `euint128` and divide
  before narrowing to `euint64`, so the intermediate product cannot wrap. Bids larger than `supply`, zero-cost
  bids, and bids that would overflow a tier's `uint64` demand bucket (detected homomorphically via the wrapped
  sum) are dropped with encrypted qty/escrow `0`. Settlement accumulates the public demand curve in `uint256`.
- **No anti-sybil / minimum bid** — any address can place an encrypted bid; a launch may add a minimum tier price
  to make spam uneconomic. Spam bids only consume the bidder's own gas and never affect clearing unless funded.
- **Integer rounding** — pro-rata allocation floors at the base unit; the issuer withdraws any dust with the
  unsold supply after all claims.
- **Mock quote asset** — BSC testnet cUSDCMock has a public hypothetical mint; it has no value.

## Repository layout

```
contracts/          Solidity sources
test/               FHEVM node:test suite
tasks/              Hardhat tasks (`veil deploy-registry`, ...)
app/                React frontend
hardhat.config.ts   Hardhat v3 + FHEVM plugin + BSC testnet network
```

## License

Contracts and app source are provided under [BSD-3-Clause-Clear](LICENSE) and the repository's existing terms.
