import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { bscTestnet as bscTestnetFhe } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { createConfig as createWagmiConfig, http } from "wagmi";
import { defineChain } from "viem";
import { injected } from "wagmi/connectors";
import { DEPLOYED_QUOTE, DEPLOYED_REGISTRY, DEPLOYED_UNDERLYING } from "./deployments";

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

export const BSC_TESTNET_CHAIN_ID = 97 as const;
export const RPC_URL = "https://bsc-testnet-dataseed.bnbchain.org";
export const EXPLORER = "https://testnet.bscscan.com";

export const bscTestnet = defineChain({
  id: BSC_TESTNET_CHAIN_ID,
  name: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_URL] },
  },
  blockExplorers: {
    default: { name: "BscScan Testnet", url: EXPLORER },
  },
  testnet: true,
});

function resolveRegistryAddress(): `0x${string}` | "" {
  if (typeof window !== "undefined") {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("registry");
      if (fromUrl && ADDRESS_PATTERN.test(fromUrl)) return fromUrl as `0x${string}`;
    } catch {
      // URL parsing can fail in unusual embeds; fall through to the build value.
    }
  }
  const fromEnv = import.meta.env.VITE_REGISTRY_ADDRESS as string | undefined;
  if (fromEnv && ADDRESS_PATTERN.test(fromEnv)) return fromEnv as `0x${string}`;
  return DEPLOYED_REGISTRY as `0x${string}` | "";
}

export const REGISTRY_ADDRESS = resolveRegistryAddress();
export const QUOTE_ADDRESS = (import.meta.env.VITE_QUOTE_ADDRESS ?? DEPLOYED_QUOTE) as `0x${string}`;
export const UNDERLYING_ADDRESS = (import.meta.env.VITE_UNDERLYING_ADDRESS ??
  DEPLOYED_UNDERLYING) as `0x${string}`;
export const MAX_UINT48 = 281_474_976_710_655n;

export const wagmiConfig = createWagmiConfig({
  chains: [bscTestnet],
  connectors: [injected()],
  transports: {
    [bscTestnet.id]: http(RPC_URL),
  },
});

export const zamaConfig = createZamaConfig({
  wagmiConfig,
  chains: [bscTestnetFhe],
  relayers: {
    [bscTestnetFhe.id]: web(),
  },
});

export function explorerAddress(address: string): string {
  return `${EXPLORER}/address/${address}`;
}

export function explorerTx(hash: string): string {
  return `${EXPLORER}/tx/${hash}`;
}
