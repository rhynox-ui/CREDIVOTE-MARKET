import "@fontsource-variable/montserrat";
import "@fontsource-variable/figtree";
import {lazy, Suspense, useCallback, useEffect, useMemo, useState} from "react";
import {createRoot} from "react-dom/client";
import {api, pts, store, type Home as Data, type Me} from "./api.ts";
import {How, Home, Leaders, NewsPage, Portfolio, Question} from "./pages.tsx";
import {CandidatesPage, StatesPage} from "./election.tsx";
import {connected, Ctx, Link, Logo, Sheet, useBusy, useLoad, WalletSheet, type App, type Mode} from "./ui.tsx";
import {short} from "./api.ts";
import "./style.css";
const Staff = lazy(() => import("./staff.tsx"));

function Join({close, setMe, start}: {close: () => void; setMe: (m: Me) => void; start: number}) {
  const [name, setName] = useState(""), [busy, run] = useBusy();
  return <Sheet title={`${start.toLocaleString("en")} free points`} close={close}><form onSubmit={(e) => { e.preventDefault(); void run("Joining…", async () => { store.set("cv.user", (await api<{token: string}>("join", {name})).token); setMe(await api<Me>("me")); close(); }); }}>
    <label>Pick a name for the leaderboard<span className="field"><input autoFocus maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sabi Trader" /></span></label>
    <button className="btn main wide" disabled={!!busy || name.trim().length < 3}>{busy || "Start"}</button><p className="mute">No email, no wallet, no money. Points can't be cashed out.</p></form></Sheet>;
}
const TITLES: Record<string, string> = {"/candidates": "Candidates", "/states": "States", "/news": "News", "/leaders": "Leaderboard", "/portfolio": "Portfolio", "/how": "How it works", "/staff": "Staff"};

function Root() {
  const home = useLoad(() => api<Data>("home"), [], 30_000), [me, setMe] = useState<Me | null>(null), [url, setUrl] = useState(location.pathname + location.search);
  const [saved, setSaved] = useState<Mode>(store.get("cv.mode") === "usdc" ? "usdc" : "points"), [sheet, ask] = useState<"join" | "wallet" | null>(null), [msg, setMsg] = useState<{t: string; bad?: boolean} | null>(null), [wallet, setWallet] = useState<string | null>(connected());
  useEffect(() => { const f = () => setUrl(location.pathname + location.search), w = () => setWallet(connected()); addEventListener("popstate", f); addEventListener("cv-wallet", w); return () => { removeEventListener("popstate", f); removeEventListener("cv-wallet", w); }; }, []);
  useEffect(() => { if (store.get("cv.user")) void api<Me>("me").then(setMe, (e: {status?: number}) => { if (e.status === 401) store.set("cv.user", null); }); }, []);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t); }, [msg]);
  const go = useCallback((to: string) => { history.pushState(null, "", to); setUrl(to); scrollTo(0, 0); }, []);
  const toast = useCallback((t: string, bad?: boolean) => setMsg({t, bad}), []);
  const path = url.split("?")[0]!, q = /^\/q\/(\d+)$/.exec(path), d = home.d, mode: Mode = d?.config.real ? saved : "points";
  useEffect(() => { const e = q && d?.events.find((x) => x.id === Number(q[1])); document.title = `${e ? `${e.title} | ` : TITLES[path] ? `${TITLES[path]} | ` : ""}Credivote Market`; }, [path, !!d]);
  const app = useMemo<App | null>(() => d && {...d, me, setMe, mode, setMode: (m) => { store.set("cv.mode", m); setSaved(m); }, go, path, toast, ask, reload: home.load, wallet}, [d, me, mode, path, wallet, go, toast, home.load]);
  if (!app) return <div className="boot"><img src="/logo.svg" alt="Credivote Market" width="96" height="96" /><p>{home.err || "Loading…"}</p>{home.err && <button className="btn line" onClick={home.load}>Try again</button>}</div>;
  const nav = [["/", "Home", "M4 11l8-7 8 7v9h-5v-6H9v6H4z"], ["/candidates", "Candidates", "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 10c0-5 4-7 8-7s8 2 8 7"], ["/states", "States", "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"], ["/news", "News", "M5 5h14v14H5zM8 9h8M8 13h8M8 16h5"], ["/leaders", "Leaders", "M8 4h8v5a4 4 0 0 1-8 0zM12 13v4m-4 3h8M8 6H5c0 3 1 4 3 4m8-4h3c0 3-1 4-3 4"], ["/portfolio", "Portfolio", "M4 8h16v11H4zM9 8V5h6v3"]] as const;
  return <Ctx.Provider value={app}>
    <header className="top"><Link to="/"><Logo /></Link><nav>{nav.map(([to, t]) => <Link key={to} to={to} className={path === to ? "on" : ""}>{t}</Link>)}<Link to="/how" className={path === "/how" ? "on" : ""}>How it works</Link></nav>
      <div className="acts">{app.config.real && <div className="switch" role="group" aria-label="Points or USDC">{(["points", "usdc"] as const).map((m) => <button key={m} aria-pressed={mode === m} className={mode === m ? "on" : ""} onClick={() => app.setMode(m)}>{m === "usdc" ? "USDC" : "Points"}</button>)}</div>}
        {mode === "usdc" ? wallet ? <Link to="/portfolio" className="btn soft">{short(wallet)}</Link> : <button className="btn main" onClick={() => ask("wallet")}>Connect</button> : me ? <Link to="/portfolio" className="btn soft">{pts(me.balance)} pts</Link> : <button className="btn main" onClick={() => ask("join")}>Join free</button>}</div></header>
    {app.config.real && mode === "usdc" && app.config.chainId !== 8453 && <p className="band">Test network: this USDC is not real money.</p>}
    <main>{q ? <Question key={q[1]} id={Number(q[1])} /> : path === "/candidates" ? <CandidatesPage /> : path === "/states" ? <StatesPage /> : path === "/news" ? <NewsPage /> : path === "/leaders" ? <Leaders /> : path === "/portfolio" ? <Portfolio /> : path === "/how" ? <How /> : path === "/staff" ? <Suspense fallback={<p className="empty">Loading…</p>}><Staff /></Suspense> : <Home />}</main>
    <footer className="foot"><Logo /><p>Prices show what traders think. They are not a poll or an official result. Not connected to INEC or any party.</p><p>Map: <a href="https://github.com/VictorCazanave/svg-maps" target="_blank" rel="noopener noreferrer">svg-maps</a>, CC BY 4.0, simplified.</p><p><Link to="/how">How it works</Link></p></footer>
    <nav className="bottom">{nav.filter(([to]) => to !== "/candidates").map(([to, t, i]) => <Link key={to} to={to} className={path === to ? "on" : ""}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d={i} /></svg>{t}</Link>)}</nav>
    {sheet === "join" && <Join close={() => ask(null)} setMe={setMe} start={app.config.start} />}{sheet === "wallet" && <WalletSheet close={() => ask(null)} />}
    {msg && <p className={`toast ${msg.bad ? "bad" : ""}`} role="status">{msg.t}</p>}
  </Ctx.Provider>;
}
// Accounts are kept per address, so everyone uses the one without www.
if (location.hostname.startsWith("www.")) location.replace(location.href.replace("://www.", "://"));
else createRoot(document.getElementById("root")!).render(<Root />);
