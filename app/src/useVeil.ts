import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount, useChainId, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import {
  deployContract,
  getBytecode,
  readContract,
  waitForTransactionReceipt,
  writeContract,
} from "wagmi/actions";
import { useEncrypt, useGrantPermit, useHasPermit, useZamaSDK } from "@zama-fhe/react-sdk";
import type { ZamaSDK } from "@zama-fhe/sdk";
import { type Address, type Hex } from "viem";
import { veilLaunchAbi } from "./abi/launch";
import { veilLaunchBytecode } from "./abi/launchBytecode";
import { veilRegistryAbi } from "./abi/registry";
import { veilTokenAbi } from "./abi/token";
import { cusdcAbi, underlyingAbi } from "./abis";
import {
  BSC_TESTNET_CHAIN_ID,
  EXPLORER,
  MAX_UINT48,
  QUOTE_ADDRESS,
  REGISTRY_ADDRESS,
  RPC_URL,
  UNDERLYING_ADDRESS,
  wagmiConfig,
} from "./config";
import { asBigInt, formatError, formatUsd, shortAddress } from "./format";
import { useToast } from "./toast";

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const ZERO_HANDLE = `0x${"0".repeat(64)}` as const;
const UNIT = 1_000_000n;
const FAUCET_AMOUNT = 100n * UNIT;
const UINT64_MAX = 2n ** 64n - 1n;

export type RegistryLaunch = {
  launch: Address;
  issuer: Address;
  saleToken: Address;
  name: string;
  symbol: string;
  supply: bigint;
  startTime: bigint;
  endTime: bigint;
  tickCount: number;
  closed: boolean;
  settled: boolean;
  clearingPrice: bigint;
};

export type LaunchState = {
  address: Address;
  quote: Address;
  issuer: Address;
  saleToken: Address;
  name: string;
  symbol: string;
  supply: bigint;
  startTime: bigint;
  endTime: bigint;
  tickCount: number;
  tickPrices: bigint[];
  closed: boolean;
  settled: boolean;
  unsoldWithdrawn: boolean;
  clearingTick: number;
  clearingPrice: bigint;
  remainingAtClearing: bigint;
  demandAtClearing: bigint;
  unclaimedBids: bigint;
  bidCount: bigint;
};

export type BidRow = {
  id: bigint;
  bidder: Address;
  tick: number;
  qtyHandle: Hex;
  escrowHandle: Hex;
  allocationHandle: Hex;
  refundHandle: Hex;
  claimed: boolean;
};

export type CreateLaunchInput = {
  name: string;
  symbol: string;
  supply: bigint;
  startTime: bigint;
  endTime: bigint;
  ticks: bigint[];
};

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 5, delayMs = 2500): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await sleep(delayMs);
    }
  }
  throw lastError;
}

async function decryptHandle(sdk: ZamaSDK, handle: Hex, contractAddress: Address): Promise<bigint> {
  if (!handle || handle.toLowerCase() === ZERO_HANDLE) return 0n;
  const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }], {
    timeout: 30_000,
  });
  return asBigInt(clear[handle]);
}

async function fetchLaunch(address: Address): Promise<LaunchState> {
  const bytecode = await getBytecode(wagmiConfig, { address });
  if (!bytecode || bytecode === "0x") {
    throw new Error("No VeilLaunch contract found at this address on BNB Smart Chain testnet.");
  }
  const [
    quote,
    issuer,
    saleToken,
    supply,
    startTime,
    endTime,
    tickCountRaw,
    closed,
    settled,
    unsoldWithdrawn,
    clearingTickRaw,
    clearingPrice,
    remainingAtClearing,
    demandAtClearing,
    unclaimedBids,
    bidCount,
  ] = await Promise.all([
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "quote" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "issuer" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "saleToken" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "supply" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "startTime" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "endTime" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "tickCount" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "closed" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "settled" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "unsoldWithdrawn" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "clearingTick" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "clearingPrice" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "remainingAtClearing" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "demandAtClearing" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "unclaimedBids" }),
    readContract(wagmiConfig, { address, abi: veilLaunchAbi, functionName: "bidCount" }),
  ]);

  const tickCount = Number(tickCountRaw);
  const [tickPrices, name, symbol] = await Promise.all([
    Promise.all(
      Array.from({ length: tickCount }, (_, index) =>
        readContract(wagmiConfig, {
          address,
          abi: veilLaunchAbi,
          functionName: "tickPrices",
          args: [BigInt(index)],
        }),
      ),
    ),
    readContract(wagmiConfig, { address: saleToken, abi: veilTokenAbi, functionName: "name" }),
    readContract(wagmiConfig, { address: saleToken, abi: veilTokenAbi, functionName: "symbol" }),
  ]);

  return {
    address,
    quote,
    issuer,
    saleToken,
    name,
    symbol,
    supply,
    startTime,
    endTime,
    tickCount,
    tickPrices,
    closed,
    settled,
    unsoldWithdrawn,
    clearingTick: Number(clearingTickRaw),
    clearingPrice,
    remainingAtClearing,
    demandAtClearing,
    unclaimedBids,
    bidCount,
  };
}

async function fetchBidRows(launch: Address, bidder: Address): Promise<BidRow[]> {
  const ids = await readContract(wagmiConfig, {
    address: launch,
    abi: veilLaunchAbi,
    functionName: "bidIdsOf",
    args: [bidder],
  });
  if (ids.length === 0) return [];
  const rows = await Promise.all(
    ids.map(async (id) => {
      const result = await readContract(wagmiConfig, {
        address: launch,
        abi: veilLaunchAbi,
        functionName: "getBid",
        args: [id],
      });
      return {
        id,
        bidder: result[0],
        tick: Number(result[1]),
        qtyHandle: result[2],
        escrowHandle: result[3],
        allocationHandle: result[4],
        refundHandle: result[5],
        claimed: result[6],
      } satisfies BidRow;
    }),
  );
  return rows;
}

function rowsEqual(a: BidRow[], b: BidRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    const x = a[index];
    const y = b[index];
    if (
      x.id !== y.id ||
      x.claimed !== y.claimed ||
      x.qtyHandle !== y.qtyHandle ||
      x.escrowHandle !== y.escrowHandle ||
      x.allocationHandle !== y.allocationHandle ||
      x.refundHandle !== y.refundHandle
    ) {
      return false;
    }
  }
  return true;
}

export function useVeil(selectedLaunch: Address | null) {
  const notify = useToast();
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connectAsync, connectors, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync } = useSwitchChain();
  const sdk = useZamaSDK();
  const encrypt = useEncrypt();
  const grantPermit = useGrantPermit();

  const configured = ADDRESS_PATTERN.test(REGISTRY_ADDRESS);
  const wrongNetwork = isConnected && chainId !== BSC_TESTNET_CHAIN_ID;

  const [launches, setLaunches] = useState<RegistryLaunch[]>([]);
  const [launchesLoading, setLaunchesLoading] = useState(true);
  const [launchesError, setLaunchesError] = useState<string | null>(null);

  const [launch, setLaunch] = useState<LaunchState | null>(null);
  const [launchLoading, setLaunchLoading] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const [bids, setBids] = useState<BidRow[]>([]);
  const [privateClear, setPrivateClear] = useState<Record<string, bigint>>({});
  const [demand, setDemand] = useState<bigint[] | null>(null);
  const [demandLoading, setDemandLoading] = useState(false);
  const [demandError, setDemandError] = useState<string | null>(null);

  const [quoteHandle, setQuoteHandle] = useState<Hex | null>(null);
  const [saleHandle, setSaleHandle] = useState<Hex | null>(null);
  const [quoteBalance, setQuoteBalance] = useState<bigint | null>(null);
  const [saleBalance, setSaleBalance] = useState<bigint | null>(null);

  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const bump = useCallback(() => setRefreshNonce((value) => value + 1), []);

  const permitAddresses = useMemo(() => {
    const addresses: Address[] = [QUOTE_ADDRESS];
    if (selectedLaunch) addresses.push(selectedLaunch);
    if (launch?.saleToken) addresses.push(launch.saleToken);
    return Array.from(new Set(addresses));
  }, [selectedLaunch, launch?.saleToken]);

  const permit = useHasPermit({ contractAddresses: permitAddresses });
  const hasPermit = Boolean(address && permit.data);

  const reportError = useCallback(
    (caught: unknown) => {
      const message = formatError(caught);
      setError(message);
      notify(message, "error");
    },
    [notify],
  );

  // Clock tick for countdowns.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshLaunches = useCallback(async () => {
    if (!configured) {
      setLaunches([]);
      setLaunchesLoading(false);
      return;
    }
    setLaunchesError(null);
    try {
      const registry = REGISTRY_ADDRESS as Address;
      const count = await readContract(wagmiConfig, {
        address: registry,
        abi: veilRegistryAbi,
        functionName: "launchCount",
      });
      if (count === 0n) {
        setLaunches([]);
        return;
      }
      const page = await readContract(wagmiConfig, {
        address: registry,
        abi: veilRegistryAbi,
        functionName: "getLaunches",
        args: [0n, count],
      });
      const mapped = await Promise.all(
        page.map(async (entry) => {
          const [closed, settled, clearingPrice] = await Promise.all([
            readContract(wagmiConfig, {
              address: entry.launch,
              abi: veilLaunchAbi,
              functionName: "closed",
            }),
            readContract(wagmiConfig, {
              address: entry.launch,
              abi: veilLaunchAbi,
              functionName: "settled",
            }),
            readContract(wagmiConfig, {
              address: entry.launch,
              abi: veilLaunchAbi,
              functionName: "clearingPrice",
            }),
          ]);
          return {
            launch: entry.launch,
            issuer: entry.issuer,
            saleToken: entry.saleToken,
            name: entry.name,
            symbol: entry.symbol,
            supply: entry.supply,
            startTime: entry.startTime,
            endTime: entry.endTime,
            tickCount: Number(entry.tickCount),
            closed,
            settled,
            clearingPrice,
          };
        }),
      );
      setLaunches(mapped.reverse());
    } catch (caught) {
      setLaunchesError(formatError(caught));
    } finally {
      setLaunchesLoading(false);
    }
  }, [configured]);

  useEffect(() => {
    setLaunchesLoading(true);
    void refreshLaunches();
  }, [refreshLaunches, refreshNonce]);

  // Reset per-launch view state when the selected launch changes.
  useEffect(() => {
    setLaunch(null);
    setLaunchError(null);
    setLaunchLoading(Boolean(selectedLaunch));
    setBids([]);
    setPrivateClear({});
    setDemand(null);
    setDemandError(null);
    setSaleBalance(null);
    setSaleHandle(null);
  }, [selectedLaunch]);

  // Reset per-wallet view state when the wallet account changes.
  useEffect(() => {
    setBids([]);
    setPrivateClear({});
    setQuoteHandle(null);
    setSaleHandle(null);
    setQuoteBalance(null);
    setSaleBalance(null);
  }, [address]);

  // Load launch state.
  useEffect(() => {
    if (!selectedLaunch) return;
    let cancelled = false;
    setLaunchLoading(true);
    fetchLaunch(selectedLaunch)
      .then((state) => {
        if (cancelled) return;
        setLaunch(state);
        setLaunchError(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setLaunchError(formatError(caught));
      })
      .finally(() => {
        if (!cancelled) setLaunchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedLaunch, refreshNonce]);

  // Light polling keeps countdowns, statuses, and bid counts fresh across wallets.
  useEffect(() => {
    if (!selectedLaunch) return;
    const timer = window.setInterval(() => {
      fetchLaunch(selectedLaunch)
        .then((state) => setLaunch(state))
        .catch(() => {});
      if (address) {
        fetchBidRows(selectedLaunch, address)
          .then((rows) => setBids((current) => (rowsEqual(current, rows) ? current : rows)))
          .catch(() => {});
      }
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [selectedLaunch, address]);

  // Load the connected wallet's bids for this launch.
  useEffect(() => {
    if (!selectedLaunch || !address) return;
    let cancelled = false;
    fetchBidRows(selectedLaunch, address)
      .then((rows) => {
        if (!cancelled) setBids(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedLaunch, address, refreshNonce]);

  // Read confidential balance handles (quote + sale token).
  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    (async () => {
      try {
        const handle = await readContract(wagmiConfig, {
          address: QUOTE_ADDRESS,
          abi: cusdcAbi,
          functionName: "confidentialBalanceOf",
          args: [address],
        });
        if (!cancelled) setQuoteHandle(handle);
      } catch {
        // Leave the previous handle in place.
      }
      const token = launch?.saleToken;
      if (!token) return;
      try {
        const handle = await readContract(wagmiConfig, {
          address: token,
          abi: veilTokenAbi,
          functionName: "confidentialBalanceOf",
          args: [address],
        });
        if (!cancelled) setSaleHandle(handle);
      } catch {
        // Leave the previous handle in place.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address, launch?.saleToken, refreshNonce]);

  // Decrypt the wallet's cUSDC balance when a permit is available.
  useEffect(() => {
    if (!address || !quoteHandle) return;
    if (quoteHandle.toLowerCase() === ZERO_HANDLE) {
      setQuoteBalance(0n);
      return;
    }
    if (!hasPermit) return;
    let cancelled = false;
    decryptHandle(sdk, quoteHandle, QUOTE_ADDRESS)
      .then((value) => {
        if (!cancelled) setQuoteBalance(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [address, quoteHandle, hasPermit, sdk, refreshNonce]);

  // Decrypt the wallet's sale-token balance when a permit is available.
  useEffect(() => {
    if (!address || !saleHandle || !launch?.saleToken) return;
    if (saleHandle.toLowerCase() === ZERO_HANDLE) {
      setSaleBalance(0n);
      return;
    }
    if (!hasPermit) return;
    let cancelled = false;
    decryptHandle(sdk, saleHandle, launch.saleToken)
      .then((value) => {
        if (!cancelled) setSaleBalance(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [address, saleHandle, launch?.saleToken, hasPermit, sdk, refreshNonce]);

  // Decrypt the wallet's own bid amounts (qty / escrow, plus allocation / refund once claimed).
  useEffect(() => {
    if (!selectedLaunch || !hasPermit || bids.length === 0) return;
    const entries: Array<{ key: string; encryptedValue: Hex; contractAddress: Address }> = [];
    for (const bid of bids) {
      entries.push({ key: `${bid.id.toString()}:qty`, encryptedValue: bid.qtyHandle, contractAddress: selectedLaunch });
      entries.push({ key: `${bid.id.toString()}:escrow`, encryptedValue: bid.escrowHandle, contractAddress: selectedLaunch });
      if (bid.claimed) {
        entries.push({
          key: `${bid.id.toString()}:allocation`,
          encryptedValue: bid.allocationHandle,
          contractAddress: selectedLaunch,
        });
        entries.push({
          key: `${bid.id.toString()}:refund`,
          encryptedValue: bid.refundHandle,
          contractAddress: selectedLaunch,
        });
      }
    }
    let cancelled = false;
    (async () => {
      const merged: Record<string, bigint> = {};
      const pendingEntries: Array<{ key: string; encryptedValue: Hex; contractAddress: Address }> = [];
      for (const entry of entries) {
        if (entry.encryptedValue.toLowerCase() === ZERO_HANDLE) merged[entry.key] = 0n;
        else pendingEntries.push(entry);
      }
      if (pendingEntries.length > 0) {
        try {
          const clear = await sdk.decryption.decryptValues(
            pendingEntries.map(({ encryptedValue, contractAddress }) => ({ encryptedValue, contractAddress })),
          );
          for (const entry of pendingEntries) {
            const value = clear[entry.encryptedValue];
            if (value !== undefined) merged[entry.key] = asBigInt(value);
          }
        } catch {
          // A partial or expired permit should not break the rest of the page.
        }
      }
      if (!cancelled) setPrivateClear((current) => ({ ...current, ...merged }));
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedLaunch, bids, hasPermit, sdk]);

  // After close, aggregate demand handles are publicly decryptable.
  useEffect(() => {
    if (!selectedLaunch || !launch?.closed) {
      setDemand(null);
      setDemandError(null);
      setDemandLoading(false);
      return;
    }
    let cancelled = false;
    setDemandLoading(true);
    (async () => {
      try {
        const handles = await readContract(wagmiConfig, {
          address: selectedLaunch,
          abi: veilLaunchAbi,
          functionName: "getDemandHandles",
        });
        const clear = await withRetry(
          () => sdk.decryption.decryptPublicValues([...handles], { proof: false }),
          4,
          2200,
        );
        if (cancelled) return;
        setDemand(
          handles.map((handle) => (handle.toLowerCase() === ZERO_HANDLE ? 0n : asBigInt(clear[handle] ?? 0n))),
        );
        setDemandError(null);
      } catch (caught) {
        if (!cancelled) setDemandError(formatError(caught));
      } finally {
        if (!cancelled) setDemandLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedLaunch, launch?.closed, launch?.settled, refreshNonce, sdk]);

  const ensurePermit = useCallback(async () => {
    if (!address) throw new Error("Connect a wallet first.");
    if (!permit.data) {
      await grantPermit.mutateAsync(permitAddresses);
      permit.refetch().catch(() => {});
    }
  }, [address, grantPermit, permit, permitAddresses]);

  const connect = useCallback(async () => {
    setError(null);
    const connector = connectors[0];
    if (!connector) {
      const message = "No injected wallet found. Install MetaMask or Rabby and refresh.";
      setError(message);
      notify(message, "error");
      return;
    }
    try {
      await connectAsync({ connector });
    } catch (caught) {
      reportError(caught);
    }
  }, [connectAsync, connectors, notify, reportError]);

  const disconnectWallet = useCallback(() => {
    disconnect();
    setError(null);
  }, [disconnect]);

  const switchNetwork = useCallback(async () => {
    setError(null);
    try {
      await switchChainAsync({ chainId: BSC_TESTNET_CHAIN_ID });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (/4902|unrecognized|unknown chain|not added/i.test(message)) {
        try {
          const injected = (
            window as unknown as {
              ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
            }
          ).ethereum;
          if (!injected) throw new Error("No injected wallet found.");
          await injected.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: `0x${BSC_TESTNET_CHAIN_ID.toString(16)}`,
                chainName: "BNB Smart Chain Testnet",
                nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
                rpcUrls: [RPC_URL],
                blockExplorerUrls: [EXPLORER],
              },
            ],
          });
          await switchChainAsync({ chainId: BSC_TESTNET_CHAIN_ID });
        } catch (addCaught) {
          reportError(addCaught);
        }
      } else {
        reportError(caught);
      }
    }
  }, [reportError, switchChainAsync]);

  const unlockPrivateView = useCallback(async () => {
    setError(null);
    try {
      setPending("Sign once to authorize private decryption…");
      await ensurePermit();
      bump();
    } catch (caught) {
      reportError(caught);
    } finally {
      setPending(null);
    }
  }, [bump, ensurePermit, reportError]);

  const faucet = useCallback(async () => {
    if (!address) return;
    if (wrongNetwork) {
      await switchNetwork();
      return;
    }
    setError(null);
    try {
      setPending("Preparing your private dashboard…");
      await ensurePermit();
      let hash = await writeContract(wagmiConfig, {
        address: UNDERLYING_ADDRESS,
        abi: underlyingAbi,
        functionName: "mint",
        args: [address, FAUCET_AMOUNT],
        chainId: BSC_TESTNET_CHAIN_ID,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash });
      setPending("Approving USDCMock for wrapping…");
      hash = await writeContract(wagmiConfig, {
        address: UNDERLYING_ADDRESS,
        abi: underlyingAbi,
        functionName: "approve",
        args: [QUOTE_ADDRESS, FAUCET_AMOUNT],
        chainId: BSC_TESTNET_CHAIN_ID,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash });
      setPending("Wrapping into confidential cUSDC…");
      hash = await writeContract(wagmiConfig, {
        address: QUOTE_ADDRESS,
        abi: cusdcAbi,
        functionName: "wrap",
        args: [address, FAUCET_AMOUNT],
        chainId: BSC_TESTNET_CHAIN_ID,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash });
      const handle = await readContract(wagmiConfig, {
        address: QUOTE_ADDRESS,
        abi: cusdcAbi,
        functionName: "confidentialBalanceOf",
        args: [address],
      });
      setQuoteHandle(handle);
      notify("100 test cUSDC added to your confidential balance.");
      bump();
      // Decryption is asynchronous and must not hold the pending state or block bidding.
      void decryptHandle(sdk, handle, QUOTE_ADDRESS)
        .then((value) => setQuoteBalance(value))
        .catch(() => {
          // The handle decrypt effect retries once the permit/relayer is ready.
        });
    } catch (caught) {
      reportError(caught);
    } finally {
      setPending(null);
    }
  }, [address, bump, ensurePermit, notify, reportError, sdk, switchNetwork, wrongNetwork]);

  const placeBid = useCallback(
    async (tick: number, qty: bigint) => {
      if (!address || !launch || !selectedLaunch) return;
      if (wrongNetwork) {
        await switchNetwork();
        return;
      }
      if (qty <= 0n) {
        setError("Enter a quantity greater than zero.");
        return;
      }
      if (qty > launch.supply) {
        setError("Quantity cannot exceed the total sale supply.");
        return;
      }
      if (tick < 0 || tick >= launch.tickCount) {
        setError("Select a price tier.");
        return;
      }
      const price = launch.tickPrices[tick];
      const cost = (qty * price) / UNIT;
      if (cost <= 0n) {
        setError("Bid cost rounds to zero. Increase the quantity.");
        return;
      }
      if (quoteBalance !== null && quoteBalance < cost) {
        setError("Not enough cUSDC for this bid. Claim test cUSDC from the faucet, then try again.");
        return;
      }
      setError(null);
      try {
        await ensurePermit();
        const operator = await readContract(wagmiConfig, {
          address: QUOTE_ADDRESS,
          abi: cusdcAbi,
          functionName: "isOperator",
          args: [address, selectedLaunch],
        });
        if (!operator) {
          setPending("Authorizing the launch to escrow your cUSDC…");
          const approveHash = await writeContract(wagmiConfig, {
            address: QUOTE_ADDRESS,
            abi: cusdcAbi,
            functionName: "setOperator",
            args: [selectedLaunch, Number(MAX_UINT48)],
            chainId: BSC_TESTNET_CHAIN_ID,
          });
          await waitForTransactionReceipt(wagmiConfig, { hash: approveHash });
        }
        setPending("Encrypting your bid quantity…");
        const encrypted = await encrypt.mutateAsync({
          values: [{ value: qty, type: "euint64" }],
          contractAddress: selectedLaunch,
          userAddress: address,
        });
        setPending("Sealing your bid on BNB Chain…");
        const hash = await writeContract(wagmiConfig, {
          address: selectedLaunch,
          abi: veilLaunchAbi,
          functionName: "bid",
          args: [tick, encrypted.encryptedValues[0], encrypted.inputProof],
          chainId: BSC_TESTNET_CHAIN_ID,
          gas: 3_000_000n,
        });
        await waitForTransactionReceipt(wagmiConfig, { hash });
        notify(`Sealed bid placed at ${formatUsd(price)} — your quantity stays encrypted.`);
        setQuoteBalance((current) => (current !== null ? current - cost : current));
        bump();
      } catch (caught) {
        reportError(caught);
      } finally {
        setPending(null);
      }
    },
    [
      address,
      bump,
      encrypt,
      ensurePermit,
      launch,
      notify,
      quoteBalance,
      reportError,
      selectedLaunch,
      switchNetwork,
      wrongNetwork,
    ],
  );

  const closeLaunch = useCallback(async () => {
    if (!selectedLaunch || !launch) return;
    if (!address) {
      setError("Connect a wallet first.");
      return;
    }
    if (wrongNetwork) {
      await switchNetwork();
      return;
    }
    if (now < launch.endTime) {
      setError("The bidding window has not ended yet.");
      return;
    }
    setError(null);
    try {
      setPending("Closing the sale and publishing demand handles…");
      const hash = await writeContract(wagmiConfig, {
        address: selectedLaunch,
        abi: veilLaunchAbi,
        functionName: "close",
        chainId: BSC_TESTNET_CHAIN_ID,
        gas: 500_000n,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash });
      notify("Sale closed. Aggregate demand is now publicly decryptable.");
      bump();
    } catch (caught) {
      reportError(caught);
    } finally {
      setPending(null);
    }
  }, [address, bump, launch, notify, now, reportError, selectedLaunch, switchNetwork, wrongNetwork]);

  const revealAndSettle = useCallback(async () => {
    if (!selectedLaunch || !launch) return;
    if (!address) {
      setError("Connect a wallet first.");
      return;
    }
    if (wrongNetwork) {
      await switchNetwork();
      return;
    }
    setError(null);
    try {
      const handles = await readContract(wagmiConfig, {
        address: selectedLaunch,
        abi: veilLaunchAbi,
        functionName: "getDemandHandles",
      });
      setPending("Requesting public decryption proof from the Zama KMS…");
      const result = await withRetry(
        () => sdk.decryption.decryptPublicValues([...handles]),
        6,
        2800,
      );
      const values = handles.map((handle) =>
        handle.toLowerCase() === ZERO_HANDLE ? 0n : asBigInt(result.clearValues[handle] ?? 0n),
      );
      setDemand(values);
      setPending("Verifying the demand curve and computing clearing on-chain…");
      const hash = await writeContract(wagmiConfig, {
        address: selectedLaunch,
        abi: veilLaunchAbi,
        functionName: "settle",
        args: [result.abiEncodedClearValues, result.decryptionProof],
        chainId: BSC_TESTNET_CHAIN_ID,
        gas: 1_000_000n,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash });
      const state = await fetchLaunch(selectedLaunch);
      setLaunch(state);
      if (state.clearingPrice === 0n) {
        notify("No clearing price found — the sale ended unsold. Every bid can claim a full refund.");
      } else {
        notify(`Cleared at ${formatUsd(state.clearingPrice)}. Bids can now be claimed confidentially.`);
      }
      bump();
    } catch (caught) {
      reportError(caught);
    } finally {
      setPending(null);
    }
  }, [address, bump, launch, notify, reportError, sdk, selectedLaunch, switchNetwork, wrongNetwork]);

  const claimBid = useCallback(
    async (bidId: bigint) => {
      if (!selectedLaunch) return;
      if (!address) {
        setError("Connect a wallet first.");
        return;
      }
      if (wrongNetwork) {
        await switchNetwork();
        return;
      }
      setError(null);
      try {
        setPending(`Claiming bid #${bidId.toString()} confidentially…`);
        const hash = await writeContract(wagmiConfig, {
          address: selectedLaunch,
          abi: veilLaunchAbi,
          functionName: "claim",
          args: [bidId],
          chainId: BSC_TESTNET_CHAIN_ID,
          gas: 1_500_000n,
        });
        await waitForTransactionReceipt(wagmiConfig, { hash });
        notify("Claimed. Allocation and refund were transferred as ciphertext.");
        bump();
      } catch (caught) {
        reportError(caught);
      } finally {
        setPending(null);
      }
    },
    [address, bump, notify, reportError, selectedLaunch, switchNetwork, wrongNetwork],
  );

  const withdrawUnsold = useCallback(async () => {
    if (!selectedLaunch) return;
    if (!address) {
      setError("Connect a wallet first.");
      return;
    }
    if (wrongNetwork) {
      await switchNetwork();
      return;
    }
    setError(null);
    try {
      setPending("Withdrawing unsold tokens confidentially…");
      const hash = await writeContract(wagmiConfig, {
        address: selectedLaunch,
        abi: veilLaunchAbi,
        functionName: "withdrawUnsold",
        chainId: BSC_TESTNET_CHAIN_ID,
        gas: 1_000_000n,
      });
      await waitForTransactionReceipt(wagmiConfig, { hash });
      notify("Unsold tokens withdrawn to the issuer.");
      bump();
    } catch (caught) {
      reportError(caught);
    } finally {
      setPending(null);
    }
  }, [address, bump, notify, reportError, selectedLaunch, switchNetwork, wrongNetwork]);

  const createLaunch = useCallback(
    async (input: CreateLaunchInput): Promise<Address | null> => {
      if (!address) {
        setError("Connect a wallet first.");
        return null;
      }
      if (!configured) {
        setError("Registry address is not configured in this build.");
        return null;
      }
      if (wrongNetwork) {
        setError("Switch to BNB Smart Chain Testnet before deploying.");
        return null;
      }
      if (input.ticks.length === 0 || input.ticks.length > 16) {
        setError("Set between 1 and 16 price tiers.");
        return null;
      }
      for (let index = 0; index < input.ticks.length; index++) {
        if (input.ticks[index] <= 0n) {
          setError("Every price tier must be greater than zero.");
          return null;
        }
        if (index > 0 && input.ticks[index] <= input.ticks[index - 1]) {
          setError("Price tiers must be strictly increasing.");
          return null;
        }
      }
      const maxPrice = input.ticks[input.ticks.length - 1];
      if ((input.supply * maxPrice) / UNIT > UINT64_MAX) {
        setError("Supply × highest price overflows the encrypted uint64 range. Lower supply or price.");
        return null;
      }
      setError(null);
      try {
        setPending("Deploying VeilLaunch and its confidential sale token…");
        const hash = await deployContract(wagmiConfig, {
          abi: veilLaunchAbi,
          bytecode: veilLaunchBytecode,
          args: [
            QUOTE_ADDRESS,
            address,
            input.name.trim(),
            input.symbol.trim().toUpperCase(),
            input.supply,
            input.ticks,
            input.startTime,
            input.endTime,
          ],
          chainId: BSC_TESTNET_CHAIN_ID,
          gas: 6_000_000n,
        });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash });
        const launchAddress = receipt.contractAddress;
        if (!launchAddress) throw new Error("Deployment did not return a contract address.");
        setPending("Registering the launch in VeilRegistry…");
        const registerHash = await writeContract(wagmiConfig, {
          address: REGISTRY_ADDRESS as Address,
          abi: veilRegistryAbi,
          functionName: "register",
          args: [launchAddress],
          chainId: BSC_TESTNET_CHAIN_ID,
          gas: 500_000n,
        });
        await waitForTransactionReceipt(wagmiConfig, { hash: registerHash });
        notify(`Launch deployed and registered at ${shortAddress(launchAddress)}.`);
        bump();
        return launchAddress;
      } catch (caught) {
        reportError(caught);
        return null;
      } finally {
        setPending(null);
      }
    },
    [address, bump, configured, notify, reportError, wrongNetwork],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    configured,
    launches,
    launchesLoading,
    launchesError,
    launch,
    launchLoading,
    launchError,
    bids,
    privateClear,
    demand,
    demandLoading,
    demandError,
    quoteBalance,
    saleBalance,
    now,
    address,
    isConnected,
    chainId,
    wrongNetwork,
    connecting,
    pending,
    error,
    hasPermit,
    permitChecking: permit.isLoading,
    connect,
    disconnect: disconnectWallet,
    switchNetwork,
    ensurePermit,
    unlockPrivateView,
    refresh: bump,
    clearError,
    faucet,
    placeBid,
    closeLaunch,
    revealAndSettle,
    claimBid,
    withdrawUnsold,
    createLaunch,
  };
}

export type VeilApi = ReturnType<typeof useVeil>;
