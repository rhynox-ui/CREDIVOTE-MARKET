import "@fontsource-variable/montserrat";
import "@fontsource-variable/figtree";
import {Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useState} from "react";
import {createRoot} from "react-dom/client";
import {api, pts, store, type Home as Data, type Me} from "./api.ts";
import {ActivityPage, Home, Leaders, NewsPage, Portfolio, ProfilePage, Question, Terms} from "./pages.tsx";
import {VoteClock} from "./hero.tsx";
import {CandidatesPage, ElectionsPage, GovernorsPage, loadSeats, SenatePage, StatesPage} from "./election.tsx";
import {AccountSheet, connected, Menu, Ctx, Link, Logo, Sheet, useApp, useBusy, useLoad, WalletSheet, type App, type Ask, type Mode} from "./ui.tsx";
import {chain, connect, disconnect, resume, sign} from "./wallet.ts";
import {loginText, type Faces} from "../shared/types.ts";
import {short} from "./api.ts";
import "./style.css";
const Staff = lazy(() => import("./staff.tsx"));
const Purse = lazy(() => import("./purse.tsx"));
const Docs = lazy(() => import("./docs.tsx"));

function Join({close, setMe, start}: {close: () => void; setMe: (m: Me) => void; start: number}) {
  const [name, setName] = useState(""), [busy, run] = useBusy();
  return <Sheet title={`${start.toLocaleString("en")} free points`} close={close}><form onSubmit={(e) => { e.preventDefault(); void run("Joining…", async () => { store.set("cv.user", (await api<{token: string}>("join", {name})).token); setMe(await api<Me>("me")); close(); }); }}>
    <label>Pick a name for the leaderboard<span className="field"><input autoFocus maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sabi Trader" /></span></label>
    <button className="btn main wide" disabled={!!busy || name.trim().length < 3}>{busy || "Start"}</button><p className="mute">No email, no wallet, no money. Points can't be cashed out. The account stays on this phone until you connect a wallet. By joining you accept the <a href="/terms">terms</a>.</p></form></Sheet>;
}
function Search({close}: {close: () => void}) {
  const {events} = useApp(), [q, setQ] = useState(""), w = q.trim().toLowerCase(), seats = useLoad(loadSeats, []).d?.events ?? [];
  const list = w ? [...events, ...seats].filter((e) => `${e.title} ${e.category} ${e.markets.map((m) => m.label).join(" ")}`.toLowerCase().includes(w)).sort((a, b) => +a.done - +b.done).slice(0, 12) : [];
  return <Sheet title="Search" close={close}><input type="search" autoFocus placeholder="Candidate, state, team…" aria-label="Search questions" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="menu">{list.map((e) => <Link key={e.id} to={`/q/${e.id}`} className="go" onClick={close}><span>{e.icon || "🗳️"} {e.title}</span></Link>)}</div>{w && !list.length && <p className="mute">No question matches that.</p>}</Sheet>;
}
const TITLES: Record<string, string> = {"/elections": "2027 elections", "/candidates": "Candidates", "/states": "States", "/governors": "Governors", "/senate": "Senate", "/news": "News", "/leaders": "Leaderboard", "/portfolio": "Portfolio", "/wallet": "Wallet", "/how": "How it works", "/staff": "Staff", "/activity": "Activity", "/terms": "Terms and privacy"};

/** What the page can show before the server answers: the content that came inside the page, or what this browser saw last time. */
const BUILD = import.meta.url, OLD = 12 * 3600_000;
const inPage = (): Data | null => { try { return JSON.parse(document.getElementById("home")!.textContent!) as Data; } catch { return null; } };
const lastTime = (): Data | null => { try { const x = JSON.parse(store.get("cv.home")!) as {build: string; at: number; d: Data}; return x.build === BUILD && Date.now() - x.at < OLD ? x.d : null; } catch { return null; } };
const parsed = () => new Promise<void>((done) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", () => done(), {once: true}) : done()));
let first: Data | null = null, shell = "";

/** If a part of the site can't be loaded or breaks, say so with a way out. Never a blank page. */
class Safe extends Component<{children: ReactNode}, {bad: boolean}> {
  state = {bad: false};
  static getDerivedStateFromError() { return {bad: true}; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() { return this.state.bad ? <div className="oops"><h1>This page didn't load</h1><p>Check your connection, then refresh.</p><button className="btn main" onClick={() => location.reload()}>Refresh</button></div> : this.props.children; }
}
/** Wallet browsers keep a page open for days. When someone comes back to it, see if there is a newer one. */
function Newer() {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    let last = Date.now();
    const look = async () => {
      if (document.hidden || Date.now() - last < 60_000) return;
      last = Date.now();
      const now = /assets\/index-[\w-]+\.js/.exec(await fetch("/", {cache: "no-store"}).then((r) => r.text(), () => ""))?.[0];
      if (now && !BUILD.includes(now)) setYes(true);
    };
    const t = setInterval(() => void look(), 300_000), f = () => void look();
    document.addEventListener("visibilitychange", f);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", f); };
  }, []);
  return yes ? <button className="newer" onClick={() => location.reload()}>A new version is ready. <b>Refresh</b></button> : null;
}
function Root() {
  const home = useLoad(() => api<Data>("home"), [], 30_000, first), [me, setMe] = useState<Me | null>(null), [url, setUrl] = useState(location.pathname + location.search);
  const [saved, setSaved] = useState<Mode>(store.get("cv.mode") === "usdc" ? "usdc" : "points"), [sheet, ask] = useState<Ask>(null), [saved_, setMine] = useState<number[]>(() => { try { const x = JSON.parse(store.get("cv.saved") ?? "[]"); return Array.isArray(x) ? x.filter(Number.isInteger) : []; } catch { return []; } }), [msg, setMsg] = useState<{t: string; bad?: boolean} | null>(null), [wallet, setWallet] = useState<string | null>(connected());
  useEffect(() => { const f = () => setUrl(location.pathname + location.search), w = () => setWallet(connected()); addEventListener("popstate", f); addEventListener("cv-wallet", w); return () => { removeEventListener("popstate", f); removeEventListener("cv-wallet", w); }; }, []);
  useEffect(() => { if (store.get("cv.user")) void api<Me>("me").then(setMe, (e: {status?: number}) => { if (e.status === 401) store.set("cv.user", null); }); }, []);
  useEffect(() => { if (home.d) store.set("cv.home", JSON.stringify({build: BUILD, at: Date.now(), d: home.d})); }, [home.d]);
  // After a reload the same wallet comes back by itself.
  useEffect(() => { const n = store.get("cv.wallet"), a = me?.wallet; if (a && n && !connected()) { const t = setTimeout(() => void resume(n, a), 400); return () => clearTimeout(t); } }, [me?.wallet]);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t); }, [msg]);
  const go = useCallback((to: string) => { history.pushState(null, "", to); setUrl(to); scrollTo(0, 0); if (to.startsWith("/?s=")) setTimeout(() => dispatchEvent(new Event("cv-cat")), 60); }, []);
  const toast = useCallback((t: string, bad?: boolean) => setMsg({t, bad}), []);
  const signIn = useCallback<App["signIn"]>(async (w, step) => {
    const address = await connect(w), old = store.get("cv.user"), staffPage = location.pathname === "/staff";
    store.set("cv.wallet", w.name);
    // Already signed in with this wallet: connecting was all it needed.
    if (me?.wallet === address && !((staffPage || me.staff) && !store.get("cv.staff"))) return;
    step("Now sign the free message…");
    const {nonce} = await api<{nonce: string}>("wallet/nonce", {}), signature = await sign(loginText(location.host, address, nonce));
    const r = await api<{token: string; staff: string | null; me: Me}>("wallet/login", {address, nonce, signature});
    // The wallet had its own account: the one that was only on this device is kept for later.
    if (old && me && !me.wallet && r.me.id !== me.id) store.set("cv.guest", old);
    store.set("cv.user", r.token); store.set("cv.staff", r.staff); setMe(r.me);
    setMsg({t: `Welcome, ${r.me.name}.`});
  }, [me]);
  const signOut = useCallback(() => {
    void api("wallet/out", {}).catch(() => {});
    const guest = store.get("cv.guest");
    for (const k of ["cv.staff", "cv.wallet", "cv.guest"]) store.set(k, null);
    store.set("cv.user", guest); disconnect(); setMe(null);
    if (guest) void api<Me>("me").then(setMe, () => store.set("cv.user", null));
  }, []);
  const save = useCallback((id: number) => setMine((l) => { const n = l.includes(id) ? l.filter((x) => x !== id) : [id, ...l].slice(0, 200); store.set("cv.saved", JSON.stringify(n)); return n; }), []);
  const [more, setMore] = useState<Faces>({}), addFaces = useCallback((f: Faces, all = false) => setMore((m) => (all ? f : Object.keys(f).every((k) => m[k]?.image === f[k]!.image) ? m : {...m, ...f})), []);
  const path = url.split(/[?#]/)[0]!, q = /^\/q\/(\d+)$/.exec(path), u = /^\/u\/(\d+)$/.exec(path), d = home.d, mode: Mode = d?.config.real ? saved : "points";
  useEffect(() => { const e = q && d?.events.find((x) => x.id === Number(q[1])); document.title = `${e ? `${e.title} | ` : TITLES[path] ? `${TITLES[path]} | ` : ""}Credivote Market`; }, [path, !!d]);
  const app = useMemo<App | null>(() => d && {...d, faces: {...more, ...d.faces}, addFaces, me, setMe, mode, setMode: (m) => { store.set("cv.mode", m); setSaved(m); }, go, path, toast, ask, reload: home.load, wallet, signIn, signOut, saved: saved_, save}, [d, more, me, mode, path, wallet, go, toast, home.load, signIn, signOut, saved_, save]);
  if (!app && !home.err) return <div dangerouslySetInnerHTML={{__html: shell}} />;
  if (!app) return <div className="boot"><img src="/logo.svg" alt="Credivote Market" width="96" height="96" /><p>{home.err}</p><button className="btn line" onClick={home.load}>Try again</button></div>;
  const nav = [["/", "Home", "M4 11l8-7 8 7v9h-5v-6H9v6H4z"], ["/news", "News", "M5 5h14v14H5zM8 9h8M8 13h8M8 16h5"], ["/activity", "Activity", "M3 12h4l3-8 4 16 3-8h4"], ["/elections", "Elections", "M4 12h16v8H4zM8 12V4h8v8M10 8l2 2 3-4"], ["/leaders", "Leaders", "M8 4h8v5a4 4 0 0 1-8 0zM12 13v4m-4 3h8M8 6H5c0 3 1 4 3 4m8-4h3c0 3-1 4-3 4"], ["/portfolio", "Portfolio", "M4 8h16v11H4zM9 8V5h6v3"]] as const;
  return <Ctx.Provider value={app}>
    <header className="top"><Link to="/"><Logo /></Link><nav>{(app.config.focus === "all" ? nav.filter(([to]) => to !== "/elections") : [nav[0], ["/states", "States"], ["/governors", "Governors"], ["/senate", "Senate"], ["/candidates", "Candidates"], nav[1], nav[4], nav[5]] as const).map(([to, t]) => <Link key={to} to={to} className={path === to ? "on" : ""}>{t}</Link>)}<Link to="/docs" className={path.startsWith("/docs") ? "on" : ""}>Guide</Link></nav>
      <div className="acts">{app.config.real && <div className="switch" role="group" aria-label="Points or USDC">{(["points", "usdc"] as const).map((m) => <button key={m} aria-pressed={mode === m} className={mode === m ? "on" : ""} onClick={() => app.setMode(m)}>{m === "usdc" ? "USDC" : "Points"}</button>)}</div>}
        <button className="tool up-top" aria-label="Search" onClick={() => ask("search")}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12l5 5" /></svg></button>
        {me && <button className="btn soft" onClick={() => ask("account")}>{(mode === "usdc" || path === "/staff") && wallet ? short(wallet) : path === "/staff" ? me.name : `${pts(me.balance)} pts`}</button>}
        {!me && <button className="btn line free" onClick={() => ask("join")}>Join free</button>}
        {(!me?.wallet || (mode === "usdc" && !wallet)) && <button className="btn main" onClick={() => ask("wallet")}>Connect<span className="long">&nbsp;wallet</span></button>}
        <button className="tool up-top" aria-label="Menu" onClick={() => ask("menu")}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button></div></header>
    <main><Safe key={path}>{q ? <Question key={q[1]} id={Number(q[1])} /> : path === "/elections" ? <ElectionsPage /> : path === "/candidates" ? <CandidatesPage /> : path === "/states" ? <StatesPage /> : path === "/governors" ? <GovernorsPage /> : path === "/senate" ? <SenatePage /> : path === "/news" ? <NewsPage /> : path === "/leaders" ? <Leaders /> : path === "/portfolio" ? <Portfolio /> : path === "/wallet" ? <Suspense fallback={<p className="empty">Loading…</p>}><Purse key={wallet} /></Suspense> : path === "/how" || /^\/docs(\/|$)/.test(path) ? <Suspense fallback={<p className="empty">Loading…</p>}><Docs /></Suspense> : u ? <ProfilePage key={u[1]} id={Number(u[1])} /> : path === "/activity" ? <ActivityPage /> : path === "/terms" ? <Terms /> : path === "/staff" ? <Suspense fallback={<p className="empty">Loading…</p>}><Staff /></Suspense> : <Home />}</Safe></main>
    <footer className="foot"><div className="cols"><div><div className="brand"><Logo /><VoteClock /></div><p>{app.config.focus === "all" ? "Nigeria's prediction market." : "The prediction market for Nigeria's 2027 elections."} Prices show what traders think. They are not a poll, a vote or an official result, and we are not connected to INEC or any party.</p></div>
      {([["Markets", app.config.focus === "all" ? [["/", "All questions"], ["/news", "News"], ["/activity", "Live activity"], ["/elections", "2027 elections"]] : [["/", "President 2027"], ["/states", "States"], ["/governors", "Governors"], ["/senate", "Senate"], ["/candidates", "Candidates"], ["/news", "Election news"]]], ["Learn", [["/docs/start", "How it works"], ["/docs", "Full guide"], ["/docs/fees", "Fees"], ["/docs/results", "Results"], ["/docs/contracts", "Smart contracts"]]], ["Help", [["/docs/help", "Problems and answers"], ["/docs/safety", "Safety and risks"], ["/terms", "Terms and privacy"]]]] as [string, [string, string][]][]).map(([h, l]) => <nav key={h} aria-label={h}><h3>{h}</h3>{l.map(([to, t]) => <Link key={to} to={to}>{t}</Link>)}{h === "Help" && <a href="https://x.com/Creditvote" target="_blank" rel="noopener noreferrer">@Creditvote on X</a>}</nav>)}</div>
      <p className="fine"><span>18+ only. Free points have no money value.</span><span>Map: <a href="https://github.com/VictorCazanave/svg-maps" target="_blank" rel="noopener noreferrer">svg-maps</a>, CC BY 4.0, simplified.</span></p></footer>
    <Newer />
    <nav className="bottom">{([nav[0], nav[1], "search", nav[5], "menu"] as const).map((x) => { const [to, t, d] = x === "search" ? ["", "Search", "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12l5 5"] : x === "menu" ? ["", "Menu", "M4 7h16M4 12h16M4 17h16"] : x, i = <><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={d} /></svg>{t}</>;
      return typeof x === "string" ? <button key={t} onClick={() => ask(x)}>{i}</button> : <Link key={t} to={to} className={path === to ? "on" : ""}>{i}</Link>; })}</nav>
    {sheet === "join" && <Join close={() => ask((x) => x === "join" ? null : x)} setMe={setMe} start={app.config.start} />}{sheet === "wallet" && <WalletSheet close={() => ask((x) => x === "wallet" ? null : x)} />}{sheet === "account" && <AccountSheet close={() => ask((x) => x === "account" ? null : x)} />}{sheet === "search" && <Search close={() => ask(null)} />}
    {sheet === "menu" && <Menu close={() => ask((x) => x === "menu" ? null : x)} />}
    {msg && <p className={`toast ${msg.bad ? "bad" : ""}`} role="status">{msg.t}</p>}
  </Ctx.Provider>;
}
// Accounts are kept per address, so everyone uses the one without www.
if (location.hostname.startsWith("www.")) location.replace(location.href.replace("://www.", "://"));
else {
  // A page left open during an update asks for files that no longer exist: a fresh page has the new ones.
  addEventListener("vite:preloadError", () => { if (Date.now() - Number(store.get("cv.again")) > 60_000) { store.set("cv.again", String(Date.now())); location.reload(); } });
  const open = () => { const root = document.getElementById("root")!; shell = root.innerHTML; createRoot(root).render(<Safe><Root /></Safe>); };
  first = inPage() ?? lastTime();
  if (first && document.getElementById("root")) open();
  else void parsed().then(() => { first = inPage(); open(); });
  // The wallet code is fetched quietly afterwards, so it is there when someone taps Buy.
  setTimeout(() => void chain().catch(() => {}), 4000);
}
