const UNIT = 1_000_000n;

export function formatUnits6(value: bigint, maxDecimals = 2): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / UNIT;
  const fraction = absolute % UNIT;

  let result = whole.toLocaleString("en-US");
  if (maxDecimals > 0) {
    const digits = fraction.toString().padStart(6, "0").slice(0, maxDecimals).replace(/0+$/, "");
    if (digits.length > 0) result += `.${digits}`;
  }
  return negative ? `-${result}` : result;
}

export function formatTokens(value: bigint, maxDecimals = 2): string {
  return formatUnits6(value, maxDecimals);
}

export function formatUsd(value: bigint): string {
  const raw = formatUnits6(value, 4);
  const [whole, frac = ""] = raw.split(".");
  const padded = frac.padEnd(2, "0");
  return `$${whole}.${padded}`;
}

export function formatCompactUsd(value: bigint): string {
  const tokens = Number(value) / 1_000_000;
  if (tokens >= 1_000_000) return `$${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `$${(tokens / 1_000).toFixed(1)}K`;
  return formatUsd(value);
}

export function parseUnits6(input: string): bigint | null {
  const trimmed = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{0,6})?$/.test(trimmed)) return null;
  const [whole, frac = ""] = trimmed.split(".");
  return BigInt(whole) * UNIT + BigInt(frac.padEnd(6, "0"));
}

export function formatPercentage(numerator: bigint, denominator: bigint): string {
  if (denominator === 0n) return "0%";
  const truncated = (numerator * 10_000n) / denominator;
  const pct = Number(truncated) / 100;
  if (pct >= 100) return "100%";
  return `${pct.toFixed(pct < 10 ? 2 : 1)}%`;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const secs = seconds % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export function formatDateTime(unixSeconds: bigint): string {
  return new Date(Number(unixSeconds) * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatError(error: unknown): string {
  if (error && typeof error === "object") {
    const candidate = error as { shortMessage?: string; message?: string; cause?: unknown };
    const message = candidate.shortMessage ?? candidate.message ?? String(error);
    const lower = message.toLowerCase();
    if (lower.includes("user rejected") || lower.includes("user denied") || lower.includes("rejected the request")) {
      return "Signature request rejected in wallet.";
    }
    if (lower.includes("insufficient funds")) {
      return "Not enough tBNB for gas. Claim testnet tBNB from the BNB Chain Telegram bot or HackQuest faucet.";
    }
    if (lower.includes("veil:")) {
      const match = /VEIL:\s*[A-Za-z ]+/.exec(message);
      if (match) return `Contract check failed: ${match[0]}.`;
    }
    if (
      lower.includes("returned no data") ||
      lower.includes("is not a contract") ||
      lower.includes("contractfunctionexecutionerror")
    ) {
      return "No VeilLaunch contract found at this address on BNB Smart Chain testnet.";
    }
    if (message.length > 260) return `${message.slice(0, 260)}…`;
    return message;
  }
  return String(error);
}

export function asBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  if (typeof value === "boolean") return value ? 1n : 0n;
  if (typeof value === "string" && value.length > 0) {
    try {
      return BigInt(value);
    } catch {
      return 0n;
    }
  }
  return 0n;
}

export function clampPercentage(demand: bigint, supply: bigint): number {
  if (supply === 0n) return 0;
  const pct = Number((demand * 10_000n) / supply) / 100;
  return Math.max(0, Math.min(100, pct));
}
