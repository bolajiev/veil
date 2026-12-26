import { useCallback, useEffect, useState } from "react";
import type { Address } from "viem";
import { REGISTRY_ADDRESS, explorerAddress } from "./config";
import { CreateLaunch } from "./CreateLaunch";
import { Home } from "./Home";
import { LaunchDetail } from "./LaunchDetail";
import { shortAddress } from "./format";
import { SealMark, Spinner } from "./icons";
import { ToastProvider, useToast } from "./toast";
import { useVeil, type VeilApi } from "./useVeil";

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

type Route =
  | { view: "home" }
  | { view: "create" }
  | { view: "launch"; launch: Address };

function readRoute(): Route {
  const params = new URLSearchParams(window.location.search);
  const launch = params.get("launch");
  if (launch && ADDRESS_PATTERN.test(launch)) return { view: "launch", launch: launch as Address };
  if (params.get("view") === "create") return { view: "create" };
  return { view: "home" };
}

function routeUrl(route: Route): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("launch");
  url.searchParams.delete("view");
  if (route.view === "launch") url.searchParams.set("launch", route.launch);
  if (route.view === "create") url.searchParams.set("view", "create");
  return `${url.pathname}${url.search}${url.hash}`;
}

function Header({
  api,
  route,
  onNavigate,
  onHome,
}: {
  api: VeilApi;
  route: Route;
  onNavigate: (route: Route) => void;
  onHome: () => void;
}) {
  return (
    <header className="topbar">
      <button className="brand" onClick={onHome}>
        <SealMark size={34} />
        <span className="brand-word serif">VEIL</span>
        <span className="brand-tag mono">SEALED-BID LAUNCHES</span>
      </button>

      <nav className="topnav" aria-label="Primary">
        <button
          className={`nav-link ${route.view === "home" || route.view === "launch" ? "active" : ""}`}
          onClick={onHome}
        >
          Launches
        </button>
        <button
          className={`nav-link ${route.view === "create" ? "active" : ""}`}
          onClick={() => onNavigate({ view: "create" })}
        >
          Open a launch
        </button>
      </nav>

      <div className="topbar-right">
        {api.isConnected && (
          <button
            className={`chip network-chip ${api.wrongNetwork ? "warn" : ""}`}
            onClick={() => (api.wrongNetwork ? void api.switchNetwork() : undefined)}
            title={api.wrongNetwork ? "Switch to BNB Smart Chain Testnet" : "Connected to BNB Smart Chain Testnet"}
          >
            <span className="dot" />
            {api.wrongNetwork ? "Wrong network — switch" : "BSC Testnet 97"}
          </button>
        )}
        {api.isConnected && api.address ? (
          <div className="wallet-group">
            <span className="chip wallet-chip mono" title={api.address}>
              {shortAddress(api.address)}
            </span>
            <button className="link disconnect-link" onClick={api.disconnect}>
              disconnect
            </button>
          </div>
        ) : (
          <button className="btn primary small" onClick={() => void api.connect()} disabled={api.connecting}>
            {api.connecting ? "Connecting…" : "Connect wallet"}
          </button>
        )}
      </div>
    </header>
  );
}

function AppShell() {
  const [route, setRoute] = useState<Route>(() => readRoute());
  const selectedLaunch = route.view === "launch" ? route.launch : null;
  const api = useVeil(selectedLaunch);
  const notify = useToast();

  const navigate = useCallback((next: Route) => {
    window.history.pushState({}, "", routeUrl(next));
    setRoute(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const goHome = useCallback(() => navigate({ view: "home" }), [navigate]);

  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const handleCreated = useCallback(
    (launch: Address) => {
      navigate({ view: "launch", launch });
      notify("Launch is live on VeilRegistry.");
    },
    [navigate, notify],
  );

  return (
    <div className="app">
      <div className="paper-grain" aria-hidden="true" />

      <div className="ticker" aria-hidden="true">
        <div className="ticker-track mono">
          {[0, 1].map((copy) => (
            <div className="ticker-group" key={copy}>
              <span>SEALED-BID TOKEN LAUNCHES</span>
              <span className="ticker-sep">◆</span>
              <span>BNB SMART CHAIN TESTNET</span>
              <span className="ticker-sep">◆</span>
              <span>ZAMA FHE PROTOCOL</span>
              <span className="ticker-sep">◆</span>
              <span>INDIVIDUAL BIDS STAY ENCRYPTED</span>
              <span className="ticker-sep">◆</span>
              <span>AGGREGATE DEMAND REVEALED AT CLOSE</span>
              <span className="ticker-sep">◆</span>
              <span>UNIFORM CLEARING PRICE</span>
              <span className="ticker-sep">◆</span>
            </div>
          ))}
        </div>
      </div>

      <Header api={api} route={route} onNavigate={navigate} onHome={goHome} />

      <main>
        {api.isConnected && api.wrongNetwork && (
          <div className="notice-bar warn">
            <span>
              Your wallet is connected to chain {String(api.chainId)}. VEIL settles on BNB Smart Chain Testnet
              (chain 97).
            </span>
            <button className="btn accent small" onClick={() => void api.switchNetwork()}>
              Switch network
            </button>
          </div>
        )}

        {api.error && (
          <div className="notice-bar error" role="alert">
            <span>{api.error}</span>
            <button className="icon-btn" onClick={api.clearError} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}

        {route.view === "home" && (
          <Home
            api={api}
            onOpenLaunch={(launch) => navigate({ view: "launch", launch })}
            onCreate={() => navigate({ view: "create" })}
          />
        )}

        {route.view === "create" && <CreateLaunch api={api} onCreated={handleCreated} onBack={goHome} />}

        {route.view === "launch" && <LaunchDetail api={api} launchAddress={route.launch} onBack={goHome} />}

        {api.pending && (
          <div className="pending-ticker" role="status" aria-live="polite">
            <Spinner />
            <span className="mono">{api.pending}</span>
          </div>
        )}
      </main>

      <footer className="footer">
        <div className="footer-brand">
          <SealMark size={28} />
          <div>
            <div className="serif footer-word">VEIL</div>
            <div className="mono muted footer-tag">Confidential token launches · BNB Chain</div>
          </div>
        </div>
        <div className="footer-links mono">
          <a href="https://docs.zama.org" target="_blank" rel="noreferrer">
            Zama docs ↗
          </a>
          <a
            href={explorerAddress("0xbD875FBC6048461f703691793049Da082CeF9e78")}
            target="_blank"
            rel="noreferrer"
          >
            cUSDCMock ↗
          </a>
          {/^0x[0-9a-fA-F]{40}$/.test(REGISTRY_ADDRESS) && (
            <a href={explorerAddress(REGISTRY_ADDRESS)} target="_blank" rel="noreferrer">
              VeilRegistry ↗
            </a>
          )}
          <span className="muted">Built for Zama Season 6 · 2026</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
