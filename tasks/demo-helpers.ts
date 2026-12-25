import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { ZamaSDK, createConfig, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as bscTestnetFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { ViemProvider } from '@zama-fhe/sdk/viem';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseUnits,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export const UNIT = 1_000_000n;
export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_TESTNET_RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-dataseed.bnbchain.org';
export const QUOTE_BY_CHAIN: Record<number, Address | undefined> = {
  97: '0xbD875FBC6048461f703691793049Da082CeF9e78',
};
export const UNDERLYING_BY_CHAIN: Record<number, Address | undefined> = {
  97: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
};

export const bscTestnetViem = defineChain({
  id: BSC_TESTNET_CHAIN_ID,
  name: 'BNB Smart Chain Testnet',
  nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
  rpcUrls: { default: { http: [BSC_TESTNET_RPC] } },
  blockExplorers: { default: { name: 'BscScan Testnet', url: 'https://testnet.bscscan.com' } },
  testnet: true,
});

export type RegistryRecord = {
  chainId: number;
  registry: Address;
  quote: Address;
  deployer: Address;
  deployerBalance?: string;
  transactionHash: Hex;
  blockNumber: string;
};

export type DemoBidder = {
  address: Address;
  privateKey: Hex;
  tick: number;
  tickPrice: string;
  qty: string;
  cost: string;
  bidId?: string;
  bidTx?: Hex;
};

export type DemoRecord = {
  chainId: number;
  registry: Address;
  quote: Address;
  underlying: Address;
  launch: Address;
  saleToken: Address;
  issuer: Address;
  name: string;
  symbol: string;
  supply: string;
  tickPrices: string[];
  startTime: string;
  endTime: string;
  deployTx: Hex;
  bidders: DemoBidder[];
};

export function deploymentsDir(): string {
  return path.resolve(process.cwd(), 'deployments');
}

export function registryRecordPath(chainId: number): string {
  return path.join(deploymentsDir(), `${String(chainId)}.json`);
}

export function demoRecordPath(chainId: number, launch?: Address): string {
  const suffix = launch ? `.${launch.toLowerCase()}` : '';
  return path.join(deploymentsDir(), `${String(chainId)}${suffix}.demo.json`);
}

export async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(filePath, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function writeJsonFile(filePath: string, value: unknown, mode?: number): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, mode === undefined ? undefined : { mode });
}

export async function saveRegistryRecord(record: RegistryRecord): Promise<void> {
  await writeJsonFile(registryRecordPath(record.chainId), record);
}

export async function saveDemoRecord(record: DemoRecord): Promise<void> {
  const payload = `${JSON.stringify(record, null, 2)}\n`;
  await mkdir(deploymentsDir(), { recursive: true });
  await writeFile(demoRecordPath(record.chainId), payload, { mode: 0o600 });
  await writeFile(demoRecordPath(record.chainId, record.launch), payload, { mode: 0o600 });
}

export async function loadDemoRecord(chainId: number, launch?: Address): Promise<DemoRecord> {
  if (launch) {
    const perLaunch = await readJsonFile<DemoRecord>(demoRecordPath(chainId, launch));
    if (perLaunch) return perLaunch;
  }
  const record = await readJsonFile<DemoRecord>(demoRecordPath(chainId));
  if (!record) {
    throw new Error(`No demo record at ${demoRecordPath(chainId)}. Run "veil seed-demo" first.`);
  }
  if (launch && record.launch.toLowerCase() !== launch.toLowerCase()) {
    throw new Error(`No saved bidders for ${launch}; the active demo record is for ${record.launch}.`);
  }
  return record;
}

export function createNodePublicClient(): PublicClient {
  return createPublicClient({ chain: bscTestnetViem, transport: http(BSC_TESTNET_RPC) });
}

export function createBidderWallet(privateKey: Hex) {
  return createWalletClient({
    account: privateKeyToAccount(privateKey),
    chain: bscTestnetViem,
    transport: http(BSC_TESTNET_RPC),
  });
}

export function createZamaNodeSdk(publicClient: PublicClient): ZamaSDK {
  const config = createConfig({
    chains: [bscTestnetFhe],
    provider: new ViemProvider({ publicClient }),
    relayers: { [bscTestnetFhe.id]: node() },
    storage: memoryStorage,
    telemetry: 'off',
  });
  return new ZamaSDK(config);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Run a CLI task and force process exit so SDK worker handles cannot keep Hardhat alive. */
export async function exitAfter(run: () => Promise<void>): Promise<never> {
  let code = 0;
  try {
    await run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    code = 1;
  }
  await sleep(120);
  process.exit(code);
}

export async function withRetry<T>(fn: () => Promise<T>, attempts = 6, delayMs = 3000): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        console.log(`  attempt ${String(attempt + 1)} failed; retrying in ${String(delayMs / 1000)}s...`);
        await sleep(delayMs);
      }
    }
  }
  throw lastError;
}

export function parsePriceToUnits(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) {
    throw new Error(`Invalid price '${value}': expected a positive USD amount with up to 6 decimals.`);
  }
  return parseUnits(trimmed, 6);
}

export function parseTokenAmount(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) {
    throw new Error(`Invalid token amount '${value}': expected a positive amount with up to 6 decimals.`);
  }
  return parseUnits(trimmed, 6);
}

export function parseBidSpec(spec: string): { tick: number; qtyWhole: string } {
  const parts = spec.split(':');
  if (parts.length !== 2) {
    throw new Error(`Invalid bid '${spec}': expected "tick:qty", e.g. "1:250000".`);
  }
  const tickRaw = parts[0];
  const qtyRaw = parts[1];
  const tick = Number(tickRaw);
  if (!Number.isInteger(tick) || tick < 0) {
    throw new Error(`Invalid tick in bid '${spec}'.`);
  }
  parseTokenAmount(qtyRaw);
  return { tick, qtyWhole: qtyRaw.trim() };
}

export function formatUsd(value: bigint): string {
  const whole = value / UNIT;
  const frac = (value % UNIT).toString().padStart(6, '0').replace(/0+$/, '');
  const wholeStr = whole.toLocaleString('en-US');
  return frac.length > 0 ? `$${wholeStr}.${frac}` : `$${wholeStr}`;
}
