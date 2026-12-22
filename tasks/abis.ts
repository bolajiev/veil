import { parseAbi } from 'viem';

/** Minimal human-readable ABIs used by the CLI demo tasks. */
export const launchAbi = parseAbi([
  'function bid(uint8 tick, bytes32 encryptedQty, bytes inputProof) returns (uint256)',
  'function close()',
  'function settle(bytes abiEncodedCleartexts, bytes decryptionProof)',
  'function claim(uint256 bidId)',
  'function withdrawUnsold()',
  'function issuer() view returns (address)',
  'function quote() view returns (address)',
  'function saleToken() view returns (address)',
  'function supply() view returns (uint64)',
  'function startTime() view returns (uint64)',
  'function endTime() view returns (uint64)',
  'function tickCount() view returns (uint8)',
  'function tickPrices(uint256) view returns (uint64)',
  'function closed() view returns (bool)',
  'function settled() view returns (bool)',
  'function unsoldWithdrawn() view returns (bool)',
  'function clearingTick() view returns (uint8)',
  'function clearingPrice() view returns (uint64)',
  'function remainingAtClearing() view returns (uint64)',
  'function demandAtClearing() view returns (uint64)',
  'function unclaimedBids() view returns (uint256)',
  'function bidCount() view returns (uint256)',
  'function bidIdsOf(address bidder) view returns (uint256[])',
  'function getBid(uint256 bidId) view returns (address bidder, uint8 tick, bytes32 qty, bytes32 escrow, bytes32 allocation, bytes32 refund, bool claimed)',
  'function getDemandHandles() view returns (bytes32[])',
]);

export const registryAbi = parseAbi([
  'function register(address launch)',
  'function isRegistered(address) view returns (bool)',
  'function launchCount() view returns (uint256)',
]);

export const quoteAbi = parseAbi([
  'function setOperator(address operator, uint48 until)',
  'function isOperator(address owner, address spender) view returns (bool)',
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
]);

export const underlyingAbi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

export const saleTokenAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
]);
