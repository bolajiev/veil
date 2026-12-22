import { formatTokens, formatUsd, formatPercentage } from "./format";
import { LockIcon } from "./icons";

type Props = {
  tickPrices: bigint[];
  demand: bigint[] | null;
  closed: boolean;
  settled: boolean;
  clearingTick: number;
  clearingPrice: bigint;
  remainingAtClearing: bigint;
  demandAtClearing: bigint;
  demandLoading: boolean;
  demandError: string | null;
};

export function DemandChart({
  tickPrices,
  demand,
  closed,
  settled,
  clearingTick,
  clearingPrice,
  remainingAtClearing,
  demandAtClearing,
  demandLoading,
  demandError,
}: Props) {
  const sold = settled && clearingPrice > 0n;
  const values = demand ?? [];
  let maxDemand = 1n;
  for (const value of values) {
    if (value > maxDemand) maxDemand = value;
  }
  const revealed = Boolean(demand && demand.length === tickPrices.length);
  const proRata =
    sold && demandAtClearing > 0n
      ? formatPercentage(remainingAtClearing, demandAtClearing)
      : null;

  return (
    <section className="panel chart-panel" aria-label="Aggregate demand curve">
      <div className="panel-head">
        <div>
          <span className="panel-kicker">01 / Demand curve</span>
          <h2 className="panel-title">Aggregate demand by tier</h2>
        </div>
        <span className={`chart-state ${closed ? "revealed" : "sealed"}`}>
          {closed ? "Publicly decryptable" : "Sealed until close"}
        </span>
      </div>

      {!closed && (
        <div className="chart-sealed">
          <div className="chart-bars" role="img" aria-label="Sealed demand chart">
            {tickPrices.map((price, index) => (
              <div className="chart-col" key={index}>
                <div className="chart-value muted">
                  <LockIcon size={10} /> sealed
                </div>
                <div className="chart-track">
                  <div
                    className="chart-bar sealed-bar"
                    style={{ height: `${34 + ((index * 17) % 38)}%` }}
                  />
                </div>
                <div className="chart-price mono">{formatUsd(price)}</div>
              </div>
            ))}
          </div>
          <p className="chart-note">
            Each bid quantity is encrypted on-chain. Before close, every tier holds an FHE ciphertext — even
            the contract cannot read individual bids. After close only these per-tier totals are revealed;
            nobody ever sees who bid what.
          </p>
        </div>
      )}

      {closed && !revealed && (
        <div className="chart-waiting">
          {demandLoading ? (
            <>
              <div className="chart-bars skeleton-bars" aria-hidden="true">
                {tickPrices.map((price, index) => (
                  <div className="chart-col" key={index}>
                    <div className="chart-value muted">•••</div>
                    <div className="chart-track">
                      <div className="chart-bar skeleton-bar" style={{ height: `${30 + ((index * 23) % 45)}%` }} />
                    </div>
                    <div className="chart-price mono">{formatUsd(price)}</div>
                  </div>
                ))}
              </div>
              <p className="chart-note">Decrypting the aggregate demand curve with the Zama KMS…</p>
            </>
          ) : (
            <p className="chart-note">
              {demandError
                ? "The public decryption relayer has not finished propagating these handles yet. Retry settle in a moment."
                : "Demand handles are public. Settle the sale to reveal the clearing price."}
            </p>
          )}
        </div>
      )}

      {revealed && (
        <>
          <div className="chart-bars" role="img" aria-label="Demand by price tier">
            {tickPrices.map((price, index) => {
              const value = values[index] ?? 0n;
              const heightPct = value === 0n ? 0 : Math.max(3, Number((value * 1000n) / maxDemand) / 10);
              const isClearing = sold && index === clearingTick;
              return (
                <div className={`chart-col ${isClearing ? "clearing" : ""}`} key={index}>
                  <div className="chart-value mono">
                    {value === 0n ? "0" : `${formatTokens(value, 0)}`}
                  </div>
                  <div className="chart-track">
                    <div className="chart-bar" style={{ height: `${heightPct}%` }}>
                      {isClearing && <span className="chart-flag">clearing</span>}
                    </div>
                  </div>
                  <div className="chart-price mono">{formatUsd(price)}</div>
                  <div className="chart-tier mono">t{String(index).padStart(2, "0")}</div>
                </div>
              );
            })}
          </div>
          <div className="chart-summary">
            {sold ? (
              <>
                <span className="stamp small">Cleared at {formatUsd(clearingPrice)}</span>
                <span className="mono muted">
                  {formatTokens(remainingAtClearing, 2)} of {formatTokens(demandAtClearing, 2)} tokens filled at the
                  marginal tier{proRata ? ` · ${proRata} fill` : ""}
                </span>
              </>
            ) : settled ? (
              <span className="stamp small">Unsold — no clearing tier reached</span>
            ) : (
              <span className="mono muted">Demand curve revealed · awaiting settlement</span>
            )}
          </div>
          <p className="chart-note">
            Values are aggregate token demand per price tier. Bids above the clearing tier fill in full; the
            clearing tier fills pro-rata. Individual bids are not derivable from these totals.
          </p>
        </>
      )}
    </section>
  );
}
