import { useMemo, useState } from "react";
import type { Address } from "viem";
import { explorerAddress } from "./config";
import {
  formatDateLocalInput,
  formatDateTime,
  formatTokens,
  formatUsd,
  parseUnits6,
} from "./format";
import { SealMark, Spinner } from "./icons";
import type { CreateLaunchInput, VeilApi } from "./useVeil";

const UNIT = 1_000_000n;
const UINT64_MAX = 2n ** 64n - 1n;

function parseLocalDate(input: string): bigint | null {
  const timestamp = new Date(input).getTime();
  if (!Number.isFinite(timestamp)) return null;
  return BigInt(Math.floor(timestamp / 1000));
}

type Validation = {
  errors: string[];
  params: CreateLaunchInput | null;
  normalized: {
    name: string;
    symbol: string;
    supply: bigint | null;
    ticks: Array<bigint | null>;
    maxRaise: bigint | null;
    startTime: bigint | null;
    endTime: bigint | null;
  };
};

function validate(
  name: string,
  symbol: string,
  supplyInput: string,
  startInput: string,
  endInput: string,
  tickInputs: string[],
): Validation {
  const errors: string[] = [];
  const trimmedName = name.trim();
  const normalizedSymbol = symbol.trim().toUpperCase();
  if (trimmedName.length < 1) errors.push("Give the sale token a name.");
  if (trimmedName.length > 48) errors.push("Token name must be 48 characters or fewer.");
  if (!/^[A-Z0-9]{1,10}$/.test(normalizedSymbol)) {
    errors.push("Symbol must be 1–10 uppercase letters or digits.");
  }

  const supply = parseUnits6(supplyInput);
  if (supply === null || supply <= 0n) {
    errors.push("Supply must be a positive token amount (up to 6 decimals).");
  } else if (supply > UINT64_MAX) {
    errors.push("Supply is too large for the encrypted uint64 range.");
  }

  const startTime = parseLocalDate(startInput);
  const endTime = parseLocalDate(endInput);
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  if (startTime === null) errors.push("Set a valid start time.");
  if (endTime === null) errors.push("Set a valid end time.");
  if (startTime !== null && endTime !== null && endTime <= startTime) {
    errors.push("End time must be after start time.");
  }
  if (endTime !== null && endTime <= nowSeconds + 30n) {
    errors.push("End time must be at least 30 seconds in the future.");
  }

  const ticks = tickInputs.map((input) => parseUnits6(input));
  if (ticks.length < 1) errors.push("Add at least one price tier.");
  if (ticks.length > 16) errors.push("At most 16 price tiers.");
  ticks.forEach((tick, index) => {
    if (tick === null || tick <= 0n) {
      errors.push(`Tier ${index + 1} needs a positive USD price.`);
    } else if (tick > UINT64_MAX) {
      errors.push(`Tier ${index + 1} price is too large for the encrypted uint64 range.`);
    } else if (index > 0 && ticks[index - 1] !== null && tick <= (ticks[index - 1] ?? 0n)) {
      errors.push("Tier prices must be strictly increasing from lowest to highest.");
    }
  });

  const maxTick = ticks.reduce<bigint>((max, tick) => (tick !== null && tick > max ? tick : max), 0n);
  const maxRaise = supply !== null && maxTick > 0n ? (supply * maxTick) / UNIT : null;
  if (supply !== null && maxTick > 0n && supply <= UINT64_MAX && maxTick <= UINT64_MAX && (supply * maxTick) / UNIT > UINT64_MAX) {
    errors.push("Max raise (supply × highest price) exceeds the encrypted uint64 escrow range. Lower supply or price.");
  }

  const uniqueErrors = Array.from(new Set(errors));
  const params: CreateLaunchInput | null =
    uniqueErrors.length === 0 &&
    supply !== null &&
    startTime !== null &&
    endTime !== null &&
    ticks.every((tick): tick is bigint => tick !== null)
      ? {
          name: trimmedName,
          symbol: normalizedSymbol,
          supply,
          startTime,
          endTime,
          ticks,
        }
      : null;

  return {
    errors: uniqueErrors,
    params,
    normalized: {
      name: trimmedName,
      symbol: normalizedSymbol,
      supply,
      ticks,
      maxRaise,
      startTime,
      endTime,
    },
  };
}

export function CreateLaunch({
  api,
  onCreated,
  onBack,
}: {
  api: VeilApi;
  onCreated: (launch: Address) => void;
  onBack: () => void;
}) {
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [supplyInput, setSupplyInput] = useState("1000000");
  const [startInput, setStartInput] = useState(() =>
    formatDateLocalInput(new Date(Date.now() + 5 * 60 * 1000)),
  );
  const [endInput, setEndInput] = useState(() =>
    formatDateLocalInput(new Date(Date.now() + 24 * 60 * 60 * 1000)),
  );
  const [tickInputs, setTickInputs] = useState<string[]>(["0.05", "0.10", "0.20"]);
  const [submitting, setSubmitting] = useState(false);
  const [hasEdited, setHasEdited] = useState(false);

  const validation = useMemo(
    () => validate(name, symbol, supplyInput, startInput, endInput, tickInputs),
    [name, symbol, supplyInput, startInput, endInput, tickInputs],
  );

  const { normalized, errors, params } = validation;
  const pending = api.pending;
  const nowLocal = formatDateLocalInput(new Date());

  const updateTick = (index: number, value: string) => {
    setHasEdited(true);
    setTickInputs((current) => current.map((item, itemIndex) => (itemIndex === index ? value : item)));
  };

  const removeTick = (index: number) => {
    setHasEdited(true);
    setTickInputs((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const addTick = () => {
    setHasEdited(true);
    setTickInputs((current) => {
      if (current.length >= 16) return current;
      const last = parseUnits6(current[current.length - 1] ?? "");
      if (last === null) return [...current, ""];
      const next = last + 50_000n;
      return [...current, (Number(next) / 1_000_000).toFixed(2)];
    });
  };

  const submit = async () => {
    setHasEdited(true);
    if (!params) return;
    if (!api.isConnected) {
      await api.connect();
      return;
    }
    if (api.wrongNetwork) {
      await api.switchNetwork();
      return;
    }
    setSubmitting(true);
    try {
      const launch = await api.createLaunch(params);
      if (launch) onCreated(launch);
    } finally {
      setSubmitting(false);
    }
  };

  const busy = Boolean(pending) || submitting;
  const buttonLabel = busy
    ? (pending ?? "Deploying…")
    : !api.isConnected
      ? "Connect wallet to deploy"
      : api.wrongNetwork
        ? "Switch to BNB Chain testnet"
        : "Deploy launch & register";

  return (
    <div className="create-wrap">
      <button className="back-link" onClick={onBack}>
        ← All launches
      </button>

      <div className="page-head">
        <span className="panel-kicker">Issuer desk</span>
        <h1 className="page-title">
          Open a <em>sealed-bid</em> launch.
        </h1>
        <p className="page-lede">
          Your wallet deploys a dedicated <code>VeilLaunch</code> and its confidential sale token. The price
          ladder and supply are fixed at deployment; bidders commit encrypted quantities and cUSDC escrow
          until the window closes.
        </p>
      </div>

      <div className="create-grid">
        <form
          className="panel create-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="panel-head">
            <div>
              <span className="panel-kicker">01 / Sale token</span>
              <h2 className="panel-title">Identity & supply</h2>
            </div>
            <SealMark size={28} />
          </div>

          <div className="field-row">
            <label className="field">
              <span className="field-label">Token name</span>
              <input
                type="text"
                placeholder="Vessel"
                value={name}
                onChange={(event) => {
                  setHasEdited(true);
                  setName(event.target.value);
                }}
                disabled={busy}
                maxLength={48}
              />
            </label>
            <label className="field narrow">
              <span className="field-label">Symbol</span>
              <input
                type="text"
                placeholder="VSL"
                value={symbol}
                onChange={(event) => {
                  setHasEdited(true);
                  setSymbol(event.target.value.toUpperCase());
                }}
                disabled={busy}
                maxLength={10}
              />
            </label>
          </div>

          <label className="field">
            <span className="field-label">Total supply (tokens, 6 decimals)</span>
            <div className="input-wrap">
              <input
                type="text"
                inputMode="decimal"
                value={supplyInput}
                onChange={(event) => {
                  setHasEdited(true);
                  setSupplyInput(event.target.value);
                }}
                disabled={busy}
              />
              <span className="input-suffix mono">{normalized.symbol || "TOKEN"}</span>
            </div>
          </label>

          <div className="panel-head section-head">
            <div>
              <span className="panel-kicker">02 / Window</span>
              <h2 className="panel-title">Bidding calendar</h2>
            </div>
          </div>

          <div className="field-row">
            <label className="field">
              <span className="field-label">Bidding opens</span>
              <input
                type="datetime-local"
                value={startInput}
                min={nowLocal}
                onChange={(event) => {
                  setHasEdited(true);
                  setStartInput(event.target.value);
                }}
                disabled={busy}
              />
            </label>
            <label className="field">
              <span className="field-label">Bidding closes</span>
              <input
                type="datetime-local"
                value={endInput}
                min={startInput || nowLocal}
                onChange={(event) => {
                  setHasEdited(true);
                  setEndInput(event.target.value);
                }}
                disabled={busy}
              />
            </label>
          </div>
          <p className="hint">
            Anyone can close and settle after the window ends. A start time in the past simply opens bidding
            immediately once deployed.
          </p>

          <div className="panel-head section-head">
            <div>
              <span className="panel-kicker">03 / Price ladder</span>
              <h2 className="panel-title">Public price tiers</h2>
            </div>
            <button
              type="button"
              className="btn ghost tiny-btn"
              onClick={addTick}
              disabled={busy || tickInputs.length >= 16}
            >
              + Add tier
            </button>
          </div>

          <div className="tick-editor">
            {tickInputs.map((input, index) => (
              <div className="tick-edit-row" key={index}>
                <span className="mono tier-id">t{String(index).padStart(2, "0")}</span>
                <div className="input-wrap tick-input">
                  <span className="input-prefix mono">$</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`Tier ${index + 1} price in USD per token`}
                    placeholder="0.10"
                    value={input}
                    onChange={(event) => updateTick(index, event.target.value)}
                    disabled={busy}
                  />
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => removeTick(index)}
                  disabled={busy || tickInputs.length <= 1}
                  aria-label={`Remove tier ${index + 1}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <p className="hint">
            Prices are USD per token, listed low → high. Bidders pick one tier and escrow{" "}
            <code>quantity × tier price</code> in cUSDC. After close the uniform clearing price is the highest
            tier where cumulative demand reaches supply.
          </p>

          {hasEdited && errors.length > 0 && (
            <div className="validation-box" role="alert">
              <span className="stamp small muted-stamp">Check inputs</span>
              <ul>
                {errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </div>
          )}

          {api.error && (
            <div className="validation-box error" role="alert">
              <span className="stamp small accent">Transaction failed</span>
              <p>{api.error}</p>
            </div>
          )}

          {!api.configured && (
            <div className="validation-box error" role="alert">
              <span className="stamp small accent">Registry missing</span>
              <p>
                This build does not have a VeilRegistry address configured. Add{" "}
                <code>?registry=0x…</code> or deploy the registry first.
              </p>
            </div>
          )}

          <button
            type="submit"
            className="btn primary wide deploy-btn"
            disabled={busy || !api.configured}
          >
            {busy ? (
              <>
                <Spinner /> {buttonLabel}
              </>
            ) : (
              buttonLabel
            )}
          </button>

          <p className="hint">
            First transaction deploys <code>VeilLaunch</code> + <code>VeilToken</code>; second registers the
            launch in the ownerless <code>VeilRegistry</code>. Your wallet is the issuer.
          </p>
        </form>

        <aside className="create-side">
          <section className="panel preview-panel">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">Preview</span>
                <h2 className="panel-title">Sale summary</h2>
              </div>
              <span className="stamp small muted-stamp">Draft</span>
            </div>

            <div className="preview-name serif">
              {normalized.name || "Untitled launch"}{" "}
              <span className="launch-symbol">${normalized.symbol || "TKN"}</span>
            </div>

            <dl className="preview-list">
              <div>
                <dt className="stat-label">Total supply</dt>
                <dd className="mono">
                  {normalized.supply === null ? "—" : `${formatTokens(normalized.supply, 2)} ${normalized.symbol || ""}`}
                </dd>
              </div>
              <div>
                <dt className="stat-label">Opens</dt>
                <dd className="mono">
                  {normalized.startTime === null ? "—" : formatDateTime(normalized.startTime)}
                </dd>
              </div>
              <div>
                <dt className="stat-label">Closes</dt>
                <dd className="mono">
                  {normalized.endTime === null ? "—" : formatDateTime(normalized.endTime)}
                </dd>
              </div>
              <div>
                <dt className="stat-label">Max raise (fully filled at top tier)</dt>
                <dd className="mono">
                  {normalized.maxRaise === null ? "—" : formatUsd(normalized.maxRaise)}
                </dd>
              </div>
            </dl>

            <div className="preview-ladder">
              <span className="stat-label">Price ladder</span>
              <div className="ladder-list">
                {tickInputs
                  .map((input, index) => ({ index, parsed: parseUnits6(input) }))
                  .reverse()
                  .map(({ index, parsed }) => (
                    <div className="ladder-row" key={index}>
                      <span className="mono tier-id">t{String(index).padStart(2, "0")}</span>
                      <span className="ladder-rule" />
                      <span className="mono ladder-price">
                        {parsed === null || parsed <= 0n ? "—" : formatUsd(parsed)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </section>

          <section className="panel info-panel">
            <span className="panel-kicker">Issuer notes</span>
            <ul className="audit-list">
              <li>
                The full supply is minted confidentially to the launch contract, not to your wallet.
              </li>
              <li>
                As bids claim, your cUSDC proceeds arrive confidentially — there is no plaintext raise total
                on-chain.
              </li>
              <li>
                You can withdraw unsold sale tokens only after every bid has claimed.
              </li>
              <li>
                Fee-free test environment: quote asset is the official BSC testnet{" "}
                <a
                  className="address-link mono"
                  href={explorerAddress("0xbD875FBC6048461f703691793049Da082CeF9e78")}
                  target="_blank"
                  rel="noreferrer"
                >
                  cUSDCMock
                </a>
                .
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
