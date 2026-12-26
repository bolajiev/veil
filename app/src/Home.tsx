import { useState } from "react";
import type { Address } from "viem";
import { explorerAddress, REGISTRY_ADDRESS } from "./config";
import { formatDateTime, formatDuration, formatTokens, formatUsd, shortAddress } from "./format";
import { ArrowIcon, SealMark, WaxSeal } from "./icons";
import type { VeilApi } from "./useVeil";

function shortDuration(seconds: number): string {
  return formatDuration(seconds);
}

export function Home({
  api,
  onOpenLaunch,
  onCreate,
}: {
  api: VeilApi;
  onOpenLaunch: (launch: Address) => void;
  onCreate: () => void;
}) {
  const [directAddress, setDirectAddress] = useState("");
  const [directError, setDirectError] = useState<string | null>(null);
  const { launches, launchesLoading, launchesError, now, isConnected, wrongNetwork } = api;

  const submitDirect = () => {
    const trimmed = directAddress.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
      setDirectError("Enter a 42-character launch contract address.");
      return;
    }
    setDirectError(null);
    onOpenLaunch(trimmed as Address);
  };

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-copy">
          <div className="hero-eyebrow">
            <span className="panel-kicker">BNB Chain · Zama Protocol · FHE</span>
            <span className="rule-dot" />
            <span className="mono hero-season">SEASON 06 / VEIL</span>
          </div>
          <h1 className="hero-title">
            Public price.
            <br />
            <em>Sealed</em> bids.
          </h1>
          <p className="hero-lede">
            VEIL is a confidential token launch protocol. Bidders submit encrypted quantities across public
            price tiers and escrow cUSDC as ciphertext. After close, only the aggregate demand curve and one
            uniform clearing price are revealed — individual bids, allocations, and refunds stay encrypted,
            readable only by their owner.
          </p>
          <div className="hero-actions">
            <a className="btn primary" href="#launches">
              Browse launches <ArrowIcon />
            </a>
            <button className="btn ghost" onClick={onCreate}>
              Open a launch
            </button>
            {isConnected && wrongNetwork && (
              <button className="btn accent" onClick={() => void api.switchNetwork()}>
                Switch to BNB testnet
              </button>
            )}
          </div>
          <div className="hero-notes">
            <span className="hero-note">
              <strong>Encrypted</strong> bid quantity &amp; escrow
            </span>
            <span className="hero-note">
              <strong>Revealed</strong> aggregate demand only
            </span>
            <span className="hero-note">
              <strong>Uniform</strong> clearing price
            </span>
          </div>
        </div>

        <aside className="dispatch-card">
          <div className="dispatch-top">
            <span className="panel-kicker">Dispatch / Protocol</span>
            <WaxSeal className="wax-seal" />
          </div>
          <h2 className="dispatch-title serif">How a sealed book clears</h2>
          <ol className="dispatch-steps">
            <li>
              <span className="mono dispatch-num">01</span>
              <div>
                <strong>Seal.</strong> A bidder chooses a public price tier and encrypts the quantity in their
                browser. The contract pulls confidential cUSDC escrow and adds the bid to an encrypted
                per-tier demand vector.
              </div>
            </li>
            <li>
              <span className="mono dispatch-num">02</span>
              <div>
                <strong>Close.</strong> When the window ends, each aggregate demand handle is marked
                publicly decryptable. Individual bids stay ciphertext forever.
              </div>
            </li>
            <li>
              <span className="mono dispatch-num">03</span>
              <div>
                <strong>Clear.</strong> One KMS proof over all aggregate handles is verified on-chain. The
                contract finds the highest tier where cumulative demand crosses supply and sets a single
                uniform price.
              </div>
            </li>
            <li>
              <span className="mono dispatch-num">04</span>
              <div>
                <strong>Claim.</strong> Allocation and refund are computed homomorphically per bid, then
                transferred confidentially. The issuer withdraws unsold tokens after every bid claims.
              </div>
            </li>
          </ol>
          <div className="dispatch-foot">
            <SealMark size={22} />
            <span className="mono">
              cUSDCMock quote · BSC testnet 97
            </span>
          </div>
        </aside>
      </section>

      <section className="launches-section" id="launches">
        <div className="section-head">
          <div>
            <span className="panel-kicker">The book</span>
            <h2 className="section-title">Launches on VeilRegistry</h2>
          </div>
          <div className="section-head-right">
            {api.configured && (
              <span className="mono muted registry-ref" title={REGISTRY_ADDRESS}>
                registry {shortAddress(REGISTRY_ADDRESS)}
              </span>
            )}
            <button className="btn ghost small" onClick={onCreate}>
              + New launch
            </button>
          </div>
        </div>

        {!api.configured && (
          <div className="panel empty-panel">
            <div>
              <span className="panel-kicker">Registry not configured</span>
              <h3>This build has no VeilRegistry address.</h3>
              <p className="muted">
                Deploy <code>VeilRegistry</code> and rebuild with <code>VITE_REGISTRY_ADDRESS</code>, or open
                the app with <code>?registry=0x…</code>. You can still inspect a launch directly below.
              </p>
            </div>
          </div>
        )}

        {api.configured && launchesLoading && launches.length === 0 && (
          <div className="launch-grid">
            {[0, 1, 2].map((index) => (
              <div className="launch-card skeleton-card" key={index}>
                <div className="skeleton-line short" />
                <div className="skeleton-line tall" />
                <div className="skeleton-line" />
              </div>
            ))}
          </div>
        )}

        {api.configured && launchesError && launches.length === 0 && (
          <div className="panel empty-panel">
            <div>
              <span className="panel-kicker">Registry unreachable</span>
              <h3>Could not read launches.</h3>
              <p className="muted">{launchesError}</p>
            </div>
            <button className="btn ghost small" onClick={() => api.refresh()}>
              Retry
            </button>
          </div>
        )}

        {api.configured && !launchesLoading && !launchesError && launches.length === 0 && (
          <div className="panel empty-panel empty-launches">
            <div>
              <span className="panel-kicker">No launches yet</span>
              <h3>The first sealed book is waiting to be opened.</h3>
              <p className="muted">
                Deploy a confidential sale token with a public price ladder. Bidders bring encrypted demand;
                the curve clears at one uniform price.
              </p>
            </div>
            <button className="btn primary" onClick={onCreate}>
              Open the first launch <ArrowIcon />
            </button>
          </div>
        )}

        {launches.length > 0 && (
          <div className="launch-grid">
            {launches.map((entry, index) => {
              const upcoming = now < entry.startTime;
              const live = !entry.closed && now >= entry.startTime && now < entry.endTime;
              const cardState = live ? "live" : upcoming ? "upcoming" : "closed";
              const phase = entry.settled
                ? entry.clearingPrice > 0n
                  ? "settled"
                  : "unsold"
                : entry.closed
                  ? "settling"
                  : live
                    ? "live"
                    : upcoming
                      ? "upcoming"
                      : "ended";
              const statusLabel =
                phase === "settled"
                  ? "Settled"
                  : phase === "unsold"
                    ? "Unsold"
                    : phase === "settling"
                      ? "Ready to settle"
                      : live
                        ? "Live"
                        : upcoming
                          ? "Upcoming"
                          : "Window ended";
              const timeLabel = entry.settled
                ? entry.clearingPrice > 0n
                  ? `cleared ${formatUsd(entry.clearingPrice)}`
                  : "no clearing tier"
                : phase === "settling"
                  ? "awaiting settlement"
                  : live
                    ? `${shortDuration(Number(entry.endTime - now))} left`
                    : upcoming
                      ? `opens in ${shortDuration(Number(entry.startTime - now))}`
                      : formatDateTime(entry.endTime);
              return (
                <button
                  className={`launch-card ${cardState} ${phase === "settled" ? "settled" : phase === "unsold" ? "unsold" : ""}`}
                  key={entry.launch}
                  onClick={() => onOpenLaunch(entry.launch)}
                >
                  <div className="launch-card-top">
                    <span className="mono launch-index">N° {String(launches.length - index).padStart(2, "0")}</span>
                    <span className={`stamp phase-${phase}`}>{statusLabel}</span>
                  </div>
                  <div className="launch-card-name serif">
                    {entry.name} <span className="launch-symbol">${entry.symbol}</span>
                  </div>
                  <div className="launch-card-meta mono">
                    <span>{formatTokens(entry.supply, 0)} supply</span>
                    <span>{entry.tickCount} tiers</span>
                    <span>{timeLabel}</span>
                  </div>
                  <div className="launch-card-foot">
                    <span className="mono muted">issuer {shortAddress(entry.issuer)}</span>
                    <span className="launch-card-arrow">
                      <ArrowIcon />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="direct-open">
          <div>
            <span className="panel-kicker">Direct access</span>
            <p className="muted small-copy">
              Have a launch address? Open its sealed book directly.
            </p>
          </div>
          <form
            className="direct-form"
            onSubmit={(event) => {
              event.preventDefault();
              submitDirect();
            }}
          >
            <div className="input-wrap">
              <input
                type="text"
                placeholder="0x… launch contract"
                value={directAddress}
                onChange={(event) => {
                  setDirectAddress(event.target.value);
                  if (directError) setDirectError(null);
                }}
                spellCheck={false}
              />
            </div>
            <button className="btn ghost" type="submit">
              Open
            </button>
          </form>
          {directError && <p className="hint warn">{directError}</p>}
        </div>
      </section>

      <section className="privacy-strip">
        <div className="privacy-col">
          <span className="panel-kicker">Why confidentiality matters</span>
          <h2 className="section-title">A visible order book is a front-running map.</h2>
        </div>
        <div className="privacy-copy">
          <p>
            In a public token sale, every bid reveals size, conviction, and the exact demand curve before
            clearing. Whales are watched, small bidders are squeezed out of marginal tiers, and allocation
            becomes a negotiation with the crowd.
          </p>
          <p>
            VEIL moves the book onto FHE ciphertexts. Demand is computed by the contract without ever
            decrypting a single bid. Only the aggregate curve is revealed at close — enough for anyone to
            audit the clearing price, and not enough to identify a single position.
          </p>
          <div className="privacy-links">
            <a
              className="mono address-link"
              href={explorerAddress("0xbD875FBC6048461f703691793049Da082CeF9e78")}
              target="_blank"
              rel="noreferrer"
            >
              cUSDCMock on BscScan ↗
            </a>
            <span className="mono muted">·</span>
            <span className="mono muted">chain 97 · Zama FHE coprocessor</span>
          </div>
        </div>
      </section>
    </div>
  );
}
