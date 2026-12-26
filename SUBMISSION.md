# VEIL — Season 6 submission kit

Everything needed to submit VEIL to the Zama Developer Program Season 6 (BNB Privacy Hackathon) before
**15 January 2027, 23:59 UTC**. Fill the placeholders once the BSC testnet deployment and Vercel build are live.

## 1. Links

| Item                                          | Value                                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Live app                                      | https://veil-bnb.vercel.app                                                                                                          |
| GitHub                                        | https://github.com/bolajiev/veil                                                                                                     |
| VeilRegistry (BSC testnet 97)                 | `0x81c2BB680d1BAB110a70788f2Ac60fA95b913ba9`                                                                                         |
| Veil Anchor (settled demo launch)             | `0xE85b5fC78fA605932DDE3fF41e6c1174C8FC1E99` · [app](https://veil-bnb.vercel.app/?launch=0xE85b5fC78fA605932DDE3fF41e6c1174C8FC1E99) |
| Veil Genesis (live demo launch)               | `0x1CC3e5238Cd71D6C7Cf93E916C26Cab89aeaf3f0` · [app](https://veil-bnb.vercel.app/?launch=0x1CC3e5238Cd71D6C7Cf93E916C26Cab89aeaf3f0) |
| Demo video (≤ 3 min, real person, real voice) | _add YouTube/Loom URL_                                                                                                               |
| X thread / article                            | _add URL_                                                                                                                            |
| HackQuest submission                          | _add URL after submitting_                                                                                                           |

Official quote asset: Zama `cUSDCMock` on BSC testnet — `0xbD875FBC6048461f703691793049Da082CeF9e78`
(underlying `USDCMock`: `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`).

## 2. X thread (publish, then pin)

1. Token launches on public chains leak the whole order book before the sale clears. Whales get front-run,
   small bidders get pushed out of marginal tiers, and the “demand curve” is just a map for insiders.

   VEIL fixes this with FHE on @zama_fhe + @BNBChain. 🧵

2. VEIL is a sealed-bid token launch. Issuers publish a public price ladder and supply. Bidders submit an
   **encrypted quantity** at a public price tier and escrow confidential cUSDC. While the window is open,
   nobody — not even the contract — can read a single bid.

3. When the window closes, only the **aggregate demand per tier** is marked publicly decryptable. One KMS proof
   is verified on-chain; the contract walks from the highest tier down to find where cumulative demand crosses
   supply. That single tier is the uniform clearing price for everyone.

4. Claims stay private end to end. Above the clearing price? Fully filled. At the marginal tier? Pro-rata via
   homomorphic `euint128` math (`qty * remaining / demandAtClearing`). Below? Full refund. Allocation, charge,
   and refund are ciphertexts, readable only by the bidder.

5. The escrow is confidential cUSDC (ERC-7984) and the sale token is a fixed-supply confidential ERC-7984 token
   deployed per launch. If a bid is larger than supply or the confidential pull fails, the contract drops it
   homomorphically with an encrypted `select` instead of reverting — invalid bids stay indistinguishable.

6. Try the live app on BNB Smart Chain testnet: connect a wallet, claim 100 test cUSDC, seal a bid, and claim
   privately after settlement. Every launch is registered in an ownerless on-chain registry.

   Demo: veil-bnb.vercel.app · Code: github.com/bolajiev/veil

   Built for Zama Season 6. #Zama #FHE #BNBChain

## 3. Three-minute video script

Requirements: a real person on camera with their real voice; no AI narration, no AI avatar; ≤ 3 minutes.
Record with OBS/Loom (screen + webcam overlay) or phone + screen recording. Light cuts are fine.

### 0:00–0:20 — Hook (face + app home)

> “This is VEIL, a token launch where every bid is encrypted. The price ladder is public, the supply is
> public — but nobody can see how much anyone bid until the sale closes. And even then, only the totals are
> revealed. Let me show you why that changes how launches work.”

Show the home page and the “How a sealed book clears” card.

### 0:20–0:50 — The problem + the design (screen)

> “On a normal launch, the order book is public. If I bid a big size at the top tier, everyone sees it before
> the sale clears. They can front-run me or pile into the same tier and dilute me. VEIL puts bid quantities,
> escrow, allocations, and refunds on FHE ciphertexts. The contract does the clearing math homomorphically.”

### 0:50–1:30 — Completed launch (screen: Veil Anchor)

Open the settled **Veil Anchor** launch.

> “This is a completed launch. Before close, every tier showed a locked ciphertext. After close, anyone can
> decrypt the aggregate demand curve and the single clearing price — here it cleared at ten cents, with the
> marginal tier eighty percent filled. But look at the bid list: each bid is still an encrypted handle. Nobody
> can see which wallet bid how much. The bidders can unlock only their own allocation and refund.”

Click **Unlock private view** if connected as a demo bidder (optional) and show a private allocation/refund.

### 1:30–2:25 — Live sealed bid (screen + face)

Open the live **Veil Genesis** launch and connect the test wallet on BNB Smart Chain testnet.

> “Now let me bid in the live launch. First I get test cUSDC from the faucet — it mints test USDCMock and wraps
> it into confidential cUSDC, a regular ERC-7984 token.”

Click **Get 100 test cUSDC**. Pick the `$0.10` tier and enter a quantity. Click **Place sealed bid**; show the
wallet confirmation, the encryption step, and the transaction.

> “The quantity was encrypted in my browser before the transaction was sent. On-chain, the event only says my
> address bid at tier one — the amount is a ciphertext. Even if someone watches the mempool or the block
> explorer, the size is hidden.”

Show the bid row and unlock private view to reveal the bidder’s own quantity. Optionally open the explorer
transaction showing the `BidPlaced` event with no quantity.

### 2:25–2:50 — Clearing + privacy (screen)

Scroll back to Veil Anchor’s demand chart, then the Create Launch page briefly.

> “Closing is permissionless: anyone marks the aggregate handles publicly decryptable, fetches one KMS proof
> across all tiers, and calls settle. The contract verifies that proof on-chain, computes the uniform clearing
> price, and each bidder claims a confidential allocation and refund. Any issuer can deploy a launch and
> register it in the ownerless registry.”

### 2:50–3:00 — Close (face)

> “A transparent launch tells the crowd exactly how to trade against you. VEIL only works because Zama keeps
> every bid encrypted end to end. Links to the live app and code are below.”

### Recording checklist

- [ ] Real person visible and lit; real voice; no AI voice/avatar.
- [ ] 1080p, browser zoom 100–110%, no private keys or other private tabs visible.
- [ ] Show the completed launch’s revealed demand curve + one live encrypted bid.
- [ ] Show the explorer or contract address once (registry + launch).
- [ ] Keep under 3:00; export MP4; upload unlisted/public to YouTube or Loom.
- [ ] Watch once with sound before submitting.

## 4. HackQuest / form answers

**Project name:** VEIL

**One-line description:** Sealed-bid confidential token launches on BNB Chain: encrypted bid quantities and
cUSDC escrow, aggregate-only demand reveal, uniform clearing price, and private on-chain allocations and
refunds using Zama FHEVM.

**Track:** Zama / BNB Privacy Hackathon — BNB Chain (sealed-bid allocations for token sales and launchpads)

**What did you build?**
VEIL is a full confidential token launch protocol deployed on BNB Smart Chain testnet. An ownerless
`VeilRegistry` indexes launches. Each issuer deploys a `VeilLaunch`, which creates its own fixed-supply
ERC-7984-style confidential sale token. Bidders choose a public price tier and submit an encrypted `euint64`
quantity with confidential cUSDC escrow. Per-tier demand buckets are summed homomorphically. After the window
ends, anyone can call `close()` to mark the aggregate demand handles publicly decryptable, then `settle()` with
one KMS proof verified via `FHE.checkSignatures`; the contract computes the uniform clearing tick and pro-rata
remainder in plaintext from the revealed aggregates only. Each bidder then calls `claim()`: allocation
(upper tiers full, marginal tier pro-rata via `euint128` multiplication/division, lower tiers zero), charge, and
refund are computed homomorphically and transferred confidentially; handles are ACL-allowed to the bidder.
Once every bid claims, the issuer withdraws unsold tokens. The React/Vite frontend supports browsing launches,
wrapping test USDCMock into cUSDC, browser-side encrypted bidding, countdown/close, public decrypt + settle,
private claim/refund, issuer withdrawal, and creating/registering new launches. Demo launches and CLI tasks
(`veil deploy-registry`, `seed-demo`, `close-settle`, `claim-demo`) exercise the entire lifecycle on chain 97.

**Why does it need Zama/FHE?**
A transparent order book breaks sealed-bid auctions: bid sizes reveal conviction and the exact demand curve
before clearing, enabling front-running and marginal-tier squeezing. VEIL needs quantities, escrow, per-tier
demand during bidding, allocations, and refunds encrypted at all times; only aggregate tier totals become
publicly decryptable at close. The contract never learns an individual bidder's size, so it can reject
over-supply and underfunded bids via encrypted `select`, compute pro-rata fills via homomorphic division, and
settle without exposing positions. Without FHE the product would reveal exactly the information it exists to
hide.

**Tech stack:** Solidity 0.8.27, Zama FHEVM 0.14.9 (`@fhevm/solidity`, `@fhevm/hardhat-plugin-v3`), Hardhat v3,
viem, `@zama-fhe/sdk` 3.10, `@zama-fhe/react-sdk` 3.10, React 19, Vite, TypeScript, BNB Smart Chain testnet
(chain 97), official `cUSDCMock`/`USDCMock` quote asset.

**Contract addresses (BSC testnet 97):**

- VeilRegistry: `0x81c2BB680d1BAB110a70788f2Ac60fA95b913ba9`
- Veil Anchor (completed): launch `0xE85b5fC78fA605932DDE3fF41e6c1174C8FC1E99`, token `0x0Bb9CDa1Aff5578d4F84daa169D12a8A700C9aF0`
- Veil Genesis (live): launch `0x1CC3e5238Cd71D6C7Cf93E916C26Cab89aeaf3f0`, token `0x2C66260839124436AA3D77AfF279B114026b9593`
- Quote asset: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`

**Frontend URL:** https://veil-bnb.vercel.app

**Video URL:** _add_

**X post URL:** _add_

**GitHub:** https://github.com/bolajiev/veil

## 5. Testing evidence

- `npm test` — 11 FHEVM end-to-end tests: 7 lifecycle/privacy tests in `test/Veil.ts` (uniform clearing +
  private settlement, full refunds on failed auction, encrypted dropping of over-balance and over-supply bids,
  pro-rata marginal allocation, pre-close/third-party decryption denial + bid privacy, issuer-only registry
  registration) and 4 overflow regression tests in `test/OverflowPoC.ts` (reported wrapped-escrow PoC
  neutralized, large valid raise via 128-bit intermediates, tier-demand overflow bid dropped, over-range max
  raise rejected).
- Live BSC testnet transactions:
  - Active VeilRegistry deploy: `0x0f287c1836415413bea5d6b42e40c9489aa79f9a6c9cffd92aa204afb52a0135`
  - Genesis registration: `0x3ff6b87a2eedff1a444b1008159e800b090101044c177335601238f27988368e`
  - Anchor registration: `0x5a3e02c9216bca7998cd0e92eb61ac6ade8699c9a8b118d104cd4023e183e9ca`
  - Legacy registry deploy (archived, replaced to clear abandoned test launches):
    `0xfee68962eb9b6c4693e72959a93a632b5a53e9756532184e95ec95587a590c44`
  - Veil Genesis deploy: `0x8308c544c730ad63eed3821c8cce30c4472d00473221f63385a630dae8609982`
  - Veil Genesis sealed bids (6 CLI + 1 browser UI bid): `0x9e2ccbae…`, `0x380d1eb3…`, `0xc5d47378…`,
    `0xd21242e6…`, `0x556e44a0…`, `0x1eae754b…`, UI bid `0xe2338a0c9a23f6c25b93e7bee1dec6fbab4807636a1792053f893756ce43bf4b`
  - Veil Anchor deploy: `0xa26896cc5c4e24830cf2507b4939ea6b77d8809d46c1c92a621bf8915df61dea`
  - Veil Anchor sealed bids 0–5: `0x8fbee900…`, `0x29b17649…`, `0x4b569144…`, `0xf75563ac…`,
    `0x536c0629…`, `0x44e1ec44…`
  - Veil Anchor close: `0x3fa89b2e27de1385abc84c584bc7bcedf38809e90b0bbd3cbcbd613c9a54b583`
  - Veil Anchor settle: `0x8be13183dbd0789db7d18029cf7d567ab9773d578d94cf55861ba65e881e848b`
    (clearing tick 1, $0.10, 480,000 / 600,000 filled at the marginal tier)
  - Veil Anchor claims (bids 0–5): `0x44febd6a93c4abaacd7b4afffc1ca7c06d07f3d4c6ddec8ae2420716b85bd05a`,
    `0xee5da248918f1649589698fefd08660ad881b303915011023fefc254db1c9eb9`,
    `0xe526828d8ed45c2f6e5b4c13abdd9614cf00509f7a35e12445238e21f2167629`,
    `0x94a5a82abeaad9265de005fbf3f0680164c37bd029f0ca37e6a1d6b69e0dfda7`,
    `0x9272ca99c6ab10c651389076072a5e73ea1493d994e00a5017b9a052bbd23d8f`,
    `0x8914d235f0c81598708f9138fd0ed7523658e1e3492a046cfe25c04dd22b5a6c`
  - Veil Anchor unsold withdrawal: `0x5ec23b6cba2e604cccaf421f710d71648508a726f8027189eb7dd4f1e9c71fbd`
  - Browser UI bid on Veil Genesis (faucet → permit → setOperator → encrypted bid): `0xe2338a0c9a23f6c25b93e7bee1dec6fbab4807636a1792053f893756ce43bf4b`
