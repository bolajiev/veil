import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Address } from "viem";
import { explorerAddress } from "./config";
import { DemandChart } from "./DemandChart";
import {
  formatDateTime,
  formatDuration,
  formatTokens,
  formatUsd,
  parseUnits6,
  shortAddress,
} from "./format";
import { ArrowIcon, SealMark, Spinner } from "./icons";
import { useToast } from "./toast";
import type { VeilApi } from "./useVeil";

const UNIT = 1_000_000n;

function inputValue(value: bigint): string {
  return formatTokens(value, 6).replace(/,/g, "");
}

function AddressLink({ address, label }: { address: string; label?: string }) {
  return (
    <a
      className="mono address-link"
      href={explorerAddress(address)}
      target="_blank"
      rel="noreferrer"
      title={address}
    >
      {label ?? shortAddress(address)}
    </a>
  );
}

function CopyLaunchLink({ address }: { address: Address }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn ghost small"
      onClick={async () => {
        const url = new URL(window.location.href);
        url.searchParams.set("launch", address);
        url.searchParams.delete("view");
        try {
          await navigator.clipboard.writeText(url.toString());
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt("Copy this launch link", url.toString());
        }
      }}
    >
      {copied ? "Link copied" : "Copy launch link"}
    </button>
  );
}

function PhaseStamp({ phase }: { phase: string }) {
  return <span className={`stamp phase-${phase}`}>{phase}</span>;
}

export function LaunchDetail({
  api,
  launchAddress,
  onBack,
}: {
  api: VeilApi;
  launchAddress: Address;
  onBack: () => void;
}) {
  const notify = useToast();
  const { launch, bids, privateClear, demand, now, address, isConnected, wrongNetwork } = api;
  const [selectedTick, setSelectedTick] = useState(0);
  const [qtyInput, setQtyInput] = useState("");
  const tierRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setSelectedTick(0);
    setQtyInput("");
  }, [launchAddress]);

  useEffect(() => {
    if (launch && selectedTick >= launch.tickCount) setSelectedTick(0);
  }, [launch, selectedTick]);

  if (api.launchLoading && !launch) {
    return (
      <div className="detail-wrap">
        <button className="back-link" onClick={onBack}>
          ← All launches
        </button>
        <div className="panel loading-panel">
          <Spinner />
          <span>Reading launch contract from BNB Chain…</span>
        </div>
      </div>
    );
  }

  if (!launch) {
    return (
      <div className="detail-wrap">
        <button className="back-link" onClick={onBack}>
          ← All launches
        </button>
        <div className="panel empty-panel">
          <div>
            <span className="panel-kicker">Launch not readable</span>
            <h2>Could not load this launch.</h2>
            <p className="muted">{api.launchError ?? "Check the address and network, then try again."}</p>
          </div>
        </div>
      </div>
    );
  }

  const upcoming = now < launch.startTime;
  const live = now >= launch.startTime && now < launch.endTime && !launch.closed;
  const endedAwaitingClose = !launch.closed && now >= launch.endTime;
  const closedUnsettled = launch.closed && !launch.settled;
  const settled = launch.settled;
  const sold = settled && launch.clearingPrice > 0n;

  const phase = settled
    ? sold
      ? "settled"
      : "unsold"
    : launch.closed
      ? "settling"
      : live
        ? "live"
        : upcoming
          ? "upcoming"
          : "ended";

  const tickPrice = launch.tickPrices[selectedTick] ?? 0n;
  const parsedQty = parseUnits6(qtyInput);
  const qtyValid = parsedQty !== null && parsedQty > 0n && parsedQty <= launch.supply;
  const cost = qtyValid ? (parsedQty * tickPrice) / UNIT : null;
  const isIssuer = Boolean(address && address.toLowerCase() === launch.issuer.toLowerCase());
  const bidderOwns = bids.length > 0;
  const pending = api.pending;

  const submitBid = () => {
    if (!isConnected) {
      void api.connect();
      return;
    }
    if (wrongNetwork) {
      void api.switchNetwork();
      return;
    }
    if (!qtyValid || parsedQty === null) {
      notify("Enter a quantity between 0 and the total supply.", "error");
      return;
    }
    void api.placeBid(selectedTick, parsedQty);
  };

  const handleTierKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tickIndex: number) => {
    const order = Array.from({ length: launch.tickCount }, (_, i) => launch.tickCount - 1 - i);
    if (order.length === 0) return;
    const currentPos = order.indexOf(tickIndex);
    let nextPos: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") nextPos = (currentPos + 1) % order.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") nextPos = (currentPos - 1 + order.length) % order.length;
    else if (event.key === "Home") nextPos = 0;
    else if (event.key === "End") nextPos = order.length - 1;
    if (nextPos === null) return;
    event.preventDefault();
    const nextTick = order[nextPos];
    setSelectedTick(nextTick);
    tierRefs.current[nextTick]?.focus();
  };

  const handleCloseClick = () => {
    if (!isConnected) {
      void api.connect();
      return;
    }
    if (wrongNetwork) {
      void api.switchNetwork();
      return;
    }
    void api.closeLaunch();
  };

  const handleSettleClick = () => {
    if (!isConnected) {
      void api.connect();
      return;
    }
    if (wrongNetwork) {
      void api.switchNetwork();
      return;
    }
    void api.revealAndSettle();
  };

  return (
    <div className="detail-wrap">
      <div className="detail-topline">
        <button className="back-link" onClick={onBack}>
          ← All launches
        </button>
        <div className="detail-actions">
          <CopyLaunchLink address={launch.address} />
          <a
            className="btn ghost small"
            href={explorerAddress(launch.address)}
            target="_blank"
            rel="noreferrer"
          >
            BscScan ↗
          </a>
        </div>
      </div>

      <div className="launch-header">
        <div className="launch-title-block">
          <div className="eyebrow-row">
            <span className="panel-kicker">Confidential launch</span>
            <PhaseStamp phase={phase} />
          </div>
          <h1 className="launch-title">
            {launch.name} <span className="launch-symbol">${launch.symbol}</span>
          </h1>
          <p className="launch-sub">
            Issuer <AddressLink address={launch.issuer} /> · sale token{" "}
            <AddressLink address={launch.saleToken} /> · launch contract{" "}
            <AddressLink address={launch.address} />
          </p>
        </div>

        <div className="launch-stats">
          <div className="stat">
            <span className="stat-label">Supply</span>
            <span className="stat-value mono">{formatTokens(launch.supply, 0)}</span>
            <span className="stat-sub mono">{launch.symbol}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Price tiers</span>
            <span className="stat-value mono">{launch.tickCount}</span>
            <span className="stat-sub mono">
              {formatUsd(launch.tickPrices[0])} – {formatUsd(launch.tickPrices[launch.tickCount - 1])}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Bids</span>
            <span className="stat-value mono">{launch.bidCount.toString()}</span>
            <span className="stat-sub mono">{launch.unclaimedBids.toString()} unclaimed</span>
          </div>
          <div className="stat">
            <span className="stat-label">{settled ? "Clearing price" : "Window"}</span>
            <span className="stat-value mono">
              {sold
                ? formatUsd(launch.clearingPrice)
                : settled
                  ? "Unsold"
                  : live
                    ? formatDuration(Number(launch.endTime - now))
                    : upcoming
                      ? formatDuration(Number(launch.startTime - now))
                      : "--"}
            </span>
            <span className="stat-sub mono">
              {settled ? `tier ${String(launch.clearingTick).padStart(2, "0")}` : live ? "remaining" : "countdown"}
            </span>
          </div>
        </div>
      </div>

      <div className="detail-grid">
        <aside className="ticket-column">
          <section className="panel ticket-panel">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">Private desk</span>
                <h2 className="panel-title">
                  {live || upcoming ? "Place a sealed bid" : "Bidding closed"}
                </h2>
              </div>
              <SealMark size={28} />
            </div>

            <div className="balance-card">
              <div className="balance-row">
                <span className="stat-label">Your cUSDC</span>
                {isConnected ? (
                  api.quoteBalance === null ? (
                    api.hasPermit ? (
                      <span className="mono muted">decrypting…</span>
                    ) : (
                      <button
                        className="link"
                        onClick={() => void api.unlockPrivateView()}
                        disabled={Boolean(pending)}
                      >
                        unlock private view
                      </button>
                    )
                  ) : (
                    <span className="mono balance-value">{formatUsd(api.quoteBalance)}</span>
                  )
                ) : (
                  <span className="mono muted">not connected</span>
                )}
              </div>
              {isConnected && (
                <div className="balance-actions">
                  <button
                    className="btn ghost tiny-btn"
                    onClick={() => void api.faucet()}
                    disabled={Boolean(pending)}
                  >
                    Get 100 test cUSDC
                  </button>
                  <a
                    className="mono tiny-faucet-link"
                    href="https://www.hackquest.io/faucets"
                    target="_blank"
                    rel="noreferrer"
                  >
                    need tBNB? faucet ↗
                  </a>
                  {api.saleBalance !== null && (
                    <span className="mono tiny-balance">
                      {formatTokens(api.saleBalance, 2)} {launch.symbol}
                    </span>
                  )}
                </div>
              )}
            </div>

            {live && (
              <>
                <div className="tier-list" role="radiogroup" aria-label="Price tiers">
                  {launch.tickPrices
                    .map((price, index) => ({ price, index }))
                    .reverse()
                    .map(({ price, index }) => (
                      <button
                        key={index}
                        ref={(element) => {
                          tierRefs.current[index] = element;
                        }}
                        role="radio"
                        aria-checked={selectedTick === index}
                        tabIndex={selectedTick === index ? 0 : -1}
                        className={`tier-row ${selectedTick === index ? "selected" : ""}`}
                        onClick={() => setSelectedTick(index)}
                        onKeyDown={(event) => handleTierKeyDown(event, index)}
                        disabled={Boolean(pending)}
                      >
                        <span className="tier-id mono">t{String(index).padStart(2, "0")}</span>
                        <span className="tier-price mono">{formatUsd(price)}</span>
                        <span className="tier-radio" aria-hidden="true" />
                      </button>
                    ))}
                </div>

                <label className="field">
                  <span className="field-label">Quantity ({launch.symbol})</span>
                  <div className="input-wrap">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={qtyInput}
                      onChange={(event) => setQtyInput(event.target.value)}
                      disabled={Boolean(pending)}
                    />
                    <span className="input-suffix mono">{launch.symbol}</span>
                  </div>
                </label>

                <div className="quick-row">
                  {[100n, 500n, 1_000n].map((whole) => (
                    <button
                      key={whole.toString()}
                      className="quick-chip"
                      onClick={() => setQtyInput(inputValue(whole * UNIT))}
                      disabled={Boolean(pending)}
                    >
                      {whole.toString()}
                    </button>
                  ))}
                  <button
                    className="quick-chip"
                    onClick={() => setQtyInput(inputValue(launch.supply))}
                    disabled={Boolean(pending)}
                  >
                    Max
                  </button>
                </div>

                <div className="escrow-box">
                  <div>
                    <span className="stat-label">Encrypted escrow</span>
                    <span className="escrow-value mono">
                      {cost === null ? "—" : formatUsd(cost)}
                      <small> cUSDC</small>
                    </span>
                  </div>
                  <div className="escrow-meta mono">
                    {qtyInput.length > 0 && !qtyValid ? "invalid quantity" : `at ${formatUsd(tickPrice)} / token`}
                  </div>
                </div>

                {qtyInput.length > 0 && parsedQty !== null && parsedQty > launch.supply && (
                  <p className="hint warn">Quantity exceeds the total supply of {formatTokens(launch.supply, 0)}.</p>
                )}
                {qtyInput.length > 0 && parsedQty !== null && parsedQty <= 0n && (
                  <p className="hint warn">Enter a quantity greater than zero.</p>
                )}

                <button
                  className="btn primary wide"
                  onClick={submitBid}
                  disabled={Boolean(pending) || (isConnected && !wrongNetwork && !qtyValid)}
                >
                  {pending ? (
                    <>
                      <Spinner /> {pending}
                    </>
                  ) : !isConnected ? (
                    "Connect wallet to bid"
                  ) : wrongNetwork ? (
                    "Switch to BNB Chain testnet"
                  ) : (
                    `Seal bid · ${formatUsd(tickPrice)}`
                  )}
                </button>

                <p className="hint">
                  Your quantity is encrypted in your wallet before it leaves this page. Escrow moves as
                  confidential cUSDC; if you bid above the clearing price, the difference is refunded
                  confidentially when you claim.
                </p>
              </>
            )}

            {upcoming && (
              <div className="ticket-note">
                <span className="stamp small">Opens {formatDateTime(launch.startTime)}</span>
                <p className="hint">
                  Bidding opens in {formatDuration(Number(launch.startTime - now))}. The price ladder is fixed
                  at deployment; {launch.tickCount} sealed tiers await demand.
                </p>
                <button
                  className="btn primary wide"
                  onClick={() => {
                    if (!isConnected) void api.connect();
                    else if (wrongNetwork) void api.switchNetwork();
                    else notify("Bidding has not opened yet. Check the countdown.");
                  }}
                  disabled={Boolean(pending)}
                >
                  {!isConnected ? "Connect wallet" : wrongNetwork ? "Switch to BNB Chain testnet" : "Bidding opens soon"}
                </button>
              </div>
            )}

            {!live && !upcoming && (
              <div className="ticket-note">
                {settled ? (
                  <>
                    <span className="stamp small">{sold ? "Settled" : "Unsold"}</span>
                    <p className="hint">
                      {sold
                        ? `Uniform clearing price ${formatUsd(launch.clearingPrice)}. Claim your bid to receive encrypted ${launch.symbol} and any cUSDC refund.`
                        : "No tier cleared supply. Claim each bid to receive your full cUSDC escrow back."}
                    </p>
                  </>
                ) : (
                  <>
                    <span className="stamp small">Window ended</span>
                    <p className="hint">
                      {launch.closed
                        ? "Demand handles are public. Run settlement to verify the curve and fix the clearing price."
                        : "The bidding window has ended. Close the sale to make the aggregate demand curve publicly decryptable."}
                    </p>
                  </>
                )}
                {isConnected && (
                  <button
                    className="btn ghost wide"
                    onClick={() => void api.unlockPrivateView()}
                    disabled={Boolean(pending) || api.hasPermit}
                  >
                    {api.hasPermit ? "Private view unlocked" : "Sign once to unlock private values"}
                  </button>
                )}
              </div>
            )}
          </section>
        </aside>

        <div className="main-column">
          <section className="panel lifecycle-panel">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">Lifecycle</span>
                <h2 className="panel-title">
                  {upcoming
                    ? "Not open yet"
                    : live
                      ? "Bidding is live"
                      : endedAwaitingClose
                        ? "Ready to close"
                        : closedUnsettled
                          ? "Ready to settle"
                          : sold
                            ? "Cleared"
                            : "Ended unsold"}
                </h2>
              </div>
              <ol className="lifecycle-steps" aria-label="Launch lifecycle">
                {["Open", "Close", "Settle", "Claim"].map((step, index) => {
                  const stage = upcoming || live ? 0 : endedAwaitingClose ? 1 : closedUnsettled ? 2 : 3;
                  const activeIndex = live ? 0 : stage;
                  return (
                    <li
                      key={step}
                      className={`lifecycle-step ${index <= activeIndex ? "done" : ""} ${index === activeIndex ? "current" : ""}`}
                    >
                      <span className="mono">{String(index + 1).padStart(2, "0")}</span> {step}
                    </li>
                  );
                })}
              </ol>
            </div>

            {upcoming && (
              <div className="lifecycle-body">
                <p className="lede-line">
                  Bidding opens in <strong>{formatDuration(Number(launch.startTime - now))}</strong> and closes{" "}
                  {formatDateTime(launch.endTime)}.
                </p>
                <p className="muted small-copy">
                  Demand starts as an encrypted vector — one FHE ciphertext per price tier. Nothing about the
                  book is readable until the window closes and the sale is settled.
                </p>
              </div>
            )}

            {live && (
              <div className="lifecycle-body">
                <div className="countdown-line">
                  <span className="countdown mono">{formatDuration(Number(launch.endTime - now))}</span>
                  <span className="muted">until bidding closes · {formatDateTime(launch.endTime)}</span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          Number(((now - launch.startTime) * 10_000n) / (launch.endTime - launch.startTime)) / 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
                <p className="muted small-copy">
                  {launch.bidCount.toString()} sealed bid{launch.bidCount === 1n ? "" : "s"} so far. Aggregate
                  demand stays encrypted until close — bidders cannot front-run each other.
                </p>
              </div>
            )}

            {endedAwaitingClose && (
              <div className="lifecycle-body">
                <p className="lede-line">
                  The window ended {formatDateTime(launch.endTime)}. Anyone can close the sale to publish the
                  encrypted demand handles as publicly decryptable.
                </p>
                <p className="muted small-copy">
                  Close does not reveal individual bids or quantities — only the per-tier aggregate handles
                  become readable.
                </p>
                <button
                  className="btn accent wide-ish"
                  onClick={handleCloseClick}
                  disabled={Boolean(pending)}
                >
                  {pending ? (
                    <>
                      <Spinner /> {pending}
                    </>
                  ) : !isConnected ? (
                    "Connect wallet to close"
                  ) : wrongNetwork ? (
                    "Switch to BNB Chain testnet"
                  ) : (
                    <>
                      Close sale & publish demand handles <ArrowIcon />
                    </>
                  )}
                </button>
              </div>
            )}

            {closedUnsettled && (
              <div className="lifecycle-body">
                <p className="lede-line">
                  Demand handles are public. Settle to verify one aggregate KMS proof on-chain, emit the
                  revealed demand curve, and compute the uniform clearing price in plaintext.
                </p>
                <p className="muted small-copy">
                  Settlement does not depend on any individual bid being decrypted. The contract walks the
                  public demand curve from the highest tier down to find the first crossing.
                </p>
                <button
                  className="btn accent wide-ish"
                  onClick={handleSettleClick}
                  disabled={Boolean(pending)}
                >
                  {pending ? (
                    <>
                      <Spinner /> {pending}
                    </>
                  ) : !isConnected ? (
                    "Connect wallet to settle"
                  ) : wrongNetwork ? (
                    "Switch to BNB Chain testnet"
                  ) : (
                    <>
                      Reveal demand & settle clearing price <ArrowIcon />
                    </>
                  )}
                </button>
              </div>
            )}

            {settled && (
              <div className="lifecycle-body">
                <div className="clearing-block">
                  <div>
                    <span className="stat-label">Uniform clearing price</span>
                    <div className="clearing-price serif">
                      {sold ? formatUsd(launch.clearingPrice) : "Unsold"}
                    </div>
                  </div>
                  <div className="clearing-details mono">
                    {sold ? (
                      <>
                        <span>clearing tier t{String(launch.clearingTick).padStart(2, "0")}</span>
                        <span>
                          filled {formatTokens(launch.remainingAtClearing, 2)} / {formatTokens(launch.demandAtClearing, 2)}{" "}
                          at tier
                        </span>
                      </>
                    ) : (
                      <span>aggregate demand never reached supply</span>
                    )}
                    <span>{launch.unclaimedBids.toString()} bid(s) awaiting claim</span>
                  </div>
                </div>

                {launch.unsoldWithdrawn ? (
                  <p className="hint">
                    {isIssuer
                      ? "Unsold tokens have been withdrawn to your wallet."
                      : "Unsold tokens have been withdrawn to the issuer."}
                  </p>
                ) : isIssuer ? (
                  <div className="issuer-row">
                    {launch.unclaimedBids === 0n ? (
                      <button
                        className="btn primary"
                        onClick={() => void api.withdrawUnsold()}
                        disabled={Boolean(pending) || wrongNetwork}
                      >
                        {pending ? (
                          <>
                            <Spinner /> {pending}
                          </>
                        ) : (
                          "Withdraw unsold tokens confidentially"
                        )}
                      </button>
                    ) : (
                      <span className="hint">
                        As issuer you can withdraw unsold tokens once every bid has claimed (
                        {launch.unclaimedBids.toString()} remaining).
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="muted small-copy">
                    {launch.unclaimedBids === 0n
                      ? "All bids have claimed. The issuer can now withdraw unsold tokens."
                      : "The issuer may withdraw unsold tokens only after every bid has claimed."}
                  </p>
                )}
              </div>
            )}
          </section>

          <DemandChart
            tickPrices={launch.tickPrices}
            demand={demand}
            closed={launch.closed}
            settled={launch.settled}
            clearingTick={launch.clearingTick}
            clearingPrice={launch.clearingPrice}
            remainingAtClearing={launch.remainingAtClearing}
            demandAtClearing={launch.demandAtClearing}
            demandLoading={api.demandLoading}
            demandError={api.demandError}
          />

          <section className="panel bids-panel" aria-label="Your bids">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">02 / Your ledger</span>
                <h2 className="panel-title">Private bids & claims</h2>
              </div>
              {isConnected && (
                <span className="mono muted small-address">{shortAddress(address ?? "")}</span>
              )}
            </div>

            {!isConnected ? (
              <div className="empty-inline">
                <p className="muted">
                  Connect a wallet to see your sealed bids. Amounts are encrypted and readable only by the
                  wallet that placed them.
                </p>
                <button className="btn primary" onClick={() => void api.connect()}>
                  Connect wallet
                </button>
              </div>
            ) : !bidderOwns ? (
              <div className="empty-inline">
                <p className="muted">
                  No sealed bids from this wallet yet.
                  {live ? " Pick a tier and seal one above." : ""}
                </p>
                {!api.hasPermit && (
                  <button
                    className="btn ghost small"
                    onClick={() => void api.unlockPrivateView()}
                    disabled={Boolean(pending)}
                  >
                    Sign once to unlock private view
                  </button>
                )}
              </div>
            ) : (
              <>
                {!api.hasPermit && (
                  <div className="permit-banner">
                    <span className="muted">
                      Sealed quantities are encrypted to you. Sign one permit to decrypt them in this browser.
                    </span>
                    <button
                      className="btn ghost small"
                      onClick={() => void api.unlockPrivateView()}
                      disabled={Boolean(pending)}
                    >
                      {api.permitChecking ? "Checking permit…" : "Unlock private view"}
                    </button>
                  </div>
                )}
                <div className="bid-list">
                  {bids.map((bid) => {
                    const price = launch.tickPrices[bid.tick] ?? 0n;
                    const qty = privateClear[`${bid.id.toString()}:qty`];
                    const escrow = privateClear[`${bid.id.toString()}:escrow`];
                    const allocation = privateClear[`${bid.id.toString()}:allocation`];
                    const refund = privateClear[`${bid.id.toString()}:refund`];
                    const wasDropped = qty === 0n;
                    return (
                      <article className={`bid-card ${bid.claimed ? "claimed" : ""}`} key={bid.id.toString()}>
                        <div className="bid-head">
                          <div className="bid-title">
                            <span className="mono bid-id">Bid #{bid.id.toString()}</span>
                            <span className="stamp small">{formatUsd(price)} tier</span>
                          </div>
                          <div className="bid-status">
                            {bid.claimed ? (
                              <span className="stamp small ok">Claimed</span>
                            ) : launch.settled ? (
                              <span className="stamp small accent">Claimable</span>
                            ) : (
                              <span className="stamp small muted-stamp">Sealed</span>
                            )}
                          </div>
                        </div>

                        <div className="bid-values">
                          <div className="bid-value-cell">
                            <span className="stat-label">
                              {bid.claimed ? "Allocation" : "Sealed quantity"}
                            </span>
                            <span className="mono bid-amount">
                              {bid.claimed
                                ? allocation === undefined
                                  ? "••••••"
                                  : `${formatTokens(allocation, 2)} ${launch.symbol}`
                                : qty === undefined
                                  ? "••••••"
                                  : `${formatTokens(qty, 2)} ${launch.symbol}`}
                            </span>
                          </div>
                          <div className="bid-value-cell">
                            <span className="stat-label">{bid.claimed ? "cUSDC refund" : "cUSDC escrow"}</span>
                            <span className="mono bid-amount">
                              {bid.claimed
                                ? refund === undefined
                                  ? "••••••"
                                  : formatUsd(refund)
                                : escrow === undefined
                                  ? "••••••"
                                  : formatUsd(escrow)}
                            </span>
                          </div>
                          {!bid.claimed && (
                            <div className="bid-value-cell">
                              <span className="stat-label">Privacy</span>
                              <span className="mono bid-amount muted">only your wallet</span>
                            </div>
                          )}
                        </div>

                        {wasDropped && (
                          <p className="hint warn">
                            Not counted: quantity exceeded supply or escrow transfer failed, so nothing was
                            escrowed.{" "}
                            {bid.claimed ? "No refund is owed." : "Claim to close the bid."}
                          </p>
                        )}

                        {launch.settled && !bid.claimed && (
                          <button
                            className="btn primary small"
                            onClick={() => void api.claimBid(bid.id)}
                            disabled={Boolean(pending) || wrongNetwork}
                          >
                            {pending ? (
                              <>
                                <Spinner /> {pending}
                              </>
                            ) : (
                              "Claim allocation & refund"
                            )}
                          </button>
                        )}
                        {!launch.settled && (
                          <p className="hint">
                            {launch.closed
                              ? "Available to claim once the sale is settled."
                              : "This bid stays sealed until the sale closes and settles."}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          <section className="panel audit-panel">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">03 / Verifiable privacy</span>
                <h2 className="panel-title">What is public, what stays sealed</h2>
              </div>
            </div>
            <div className="audit-grid">
              <div>
                <span className="stamp small ok">Public</span>
                <ul className="audit-list">
                  <li>Price ladder and supply, chosen at deployment</li>
                  <li>Bid events: bidder address, tier, and bid count</li>
                  <li>Per-tier aggregate demand after close, verified by KMS proof</li>
                  <li>The single uniform clearing price</li>
                </ul>
              </div>
              <div>
                <span className="stamp small accent">Sealed</span>
                <ul className="audit-list">
                  <li>Every bid quantity, for the life of the contract</li>
                  <li>cUSDC escrow amounts and confidential balances</li>
                  <li>Each bidder&apos;s allocation and refund amounts</li>
                  <li>Who bid at which tier with how much — not derivable from totals</li>
                </ul>
              </div>
            </div>
            <p className="hint">
              Allocation math runs on FHE ciphertexts inside <code>claim</code>. Contract addresses:{" "}
              <AddressLink address={launch.address} label="launch" /> ,{" "}
              <AddressLink address={launch.saleToken} label="sale token" /> ,{" "}
              <a className="mono address-link" href={explorerAddress(launch.quote)} target="_blank" rel="noreferrer">
                cUSDCMock
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
