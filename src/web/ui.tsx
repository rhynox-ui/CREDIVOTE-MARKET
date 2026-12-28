import {createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode} from "react";
import {CATEGORIES, type Front} from "../shared/types.ts";
import type {Config, EventView, NewsView, Stats} from "../shared/types.ts";
import {ago, pct, pts, short, store, usd, type Me} from "./api.ts";
import {connected, isPersonal, say, wallets, type Found} from "./wallet.ts";

export type Mode = "points" | "usdc";
export const signLabel = (c: Config) => (c.signin ? "Sign in" : "Connect wallet");
/** Below this much ETH (in wei) a wallet may not be able to pay for its next transaction. */
export const LOW_ETH = 10_000_000_000_000n;
export type Ask = "join" | "wallet" | "account" | "search" | "menu" | null;
export interface App { front: Front; config: Config; stats: Stats; events: EventView[]; news: NewsView[]; me: Me | null; setMe: (m: Me | null) => void; mode: Mode; setMode: (m: Mode) => void; go: (to: string) => void; path: string; toast: (t: string, bad?: boolean) => void; ask: (what: Ask) => void; signIn: (w: Found, step: (s: string) => void) => Promise<void>; signOut: () => void; saved: number[]; save: (id: number) => void; reload: () => Promise<void>; wallet: string | null }
export const Ctx = createContext<App>(null!);
export const useApp = () => useContext(Ctx);

export function Link({to, children, className, onClick}: {to: string; children: ReactNode; className?: string; onClick?: () => void}) {
  const {go} = useApp();
  return <a href={to} className={className} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onClick?.(); go(to); }}>{children}</a>;
}
export function Logo() {
  return <span className="logo"><img src="/logo.svg" alt="" width="42" height="42" /><span><b>CREDI<i>VOTE</i></b><small>MARKET</small></span></span>;
}
/** A Google or email wallet signs without a pop-up, so there is nothing to confirm elsewhere. */
const words = (t: string) => (isPersonal() && /wallet/.test(t) ? `${/^\d of \d: /.exec(t)?.[0] ?? ""}Sending…` : t);
/** Runs one action at a time and shows what went wrong in plain words. */
export function useBusy() {
  const {toast} = useApp(), [busy, setBusy] = useState(""), live = useRef(false);
  const run = useCallback(async (label: string, f: (step: (s: string) => void) => Promise<unknown>) => {
    if (live.current) return;
    live.current = true; setBusy(words(label));
    try { await f((t) => setBusy(words(t))); } catch (e) { toast(say(e), true); } finally { live.current = false; setBusy(""); }
  }, [toast]);
  return [busy, run] as const;
}
export function useLoad<T>(f: () => Promise<T>, deps: unknown[], every = 0, start: T | null = null) {
  const [d, setD] = useState<T | null>(start), [err, setErr] = useState(""), n = useRef(0);
  const load = useCallback(async () => { const k = ++n.current; try { const r = await f(); if (k === n.current) { setD(r); setErr(""); } } catch (e) { if (k === n.current) setErr(say(e)); } }, deps);
  useEffect(() => { void load(); const t = every ? setInterval(() => { if (!document.hidden) void load(); }, every) : 0; return () => { n.current++; clearInterval(t); }; }, [load, every]);
  return {d, err, load};
}
export function Sheet({title, close, children, side = false}: {title: string; close: () => void; children: ReactNode; side?: boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={side ? "sheet drawer" : "sheet"} onClose={close} onClick={(e) => { if (e.target === ref.current) close(); }}><div><header><h2>{title}</h2><button className="x" onClick={close} aria-label="Close">×</button></header>{children}</div></dialog>;
}
/** Wallets that have their own browser, for a phone where no wallet is found on the page. */
const APPS = (): [string, string][] => { const u = encodeURIComponent(location.href), here = location.host + location.pathname; return [
  ["MetaMask", `https://metamask.app.link/dapp/${here}`], ["Base app", `https://go.cb-w.com/dapp?cb_url=${u}`], ["Trust Wallet", `https://link.trustwallet.com/open_url?coin_id=60&url=${u}`],
  ["OKX Wallet", `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${u}`)}`], ["Phantom", `https://phantom.app/ul/browse/${u}?ref=${encodeURIComponent(location.origin)}`]]; };
/** Apps that open links in their own small browser. Google refuses to sign people in there. */
const INSIDE = /; wv\)|FBAN|FBAV|Instagram|Twitter|Line\/|TikTok|Telegram|Snapchat/i;
/** Sign in with Google or an email code. The person gets a wallet of their own with it. */
function EasySign({busy, run, done}: {busy: string; run: ReturnType<typeof useBusy>[1]; done: () => void}) {
  const {config, signIn} = useApp(), [email, setEmail] = useState(""), [flow, setFlow] = useState(""), [code, setCode] = useState("");
  const ask = () => run("Sending the code…", async () => { setFlow(await (await import("./personal.ts")).sendCode(config.signin, email.trim())); setCode(""); });
  if (flow) return <form onSubmit={(e) => { e.preventDefault(); void run("Checking…", async (step) => { const p = await import("./personal.ts"); await p.checkCode(flow, code); await enter(config, signIn, step); done(); }); }}>
    <label>We sent a 6-digit code to {email.trim()}<input className="code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></label>
    <button className="btn main wide" disabled={!!busy || code.length !== 6}>{busy || "Sign in"}</button>
    <p className="row"><button type="button" className="copy" disabled={!!busy} onClick={() => setFlow("")}>Change email</button><button type="button" className="copy" disabled={!!busy} onClick={ask}>Send a new code</button></p><p className="mute">Nothing yet? Look in spam too. Never give this code to anyone.</p></form>;
  return <><button className="btn line wide google" disabled={!!busy} onClick={() => run("Opening Google…", async () => { store.set("cv.google", "1"); try { await (await import("./personal.ts")).google(config.signin); } catch (e) { store.set("cv.google", null); throw e; } })}>
      <svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true"><path fill="#4285F4" d="M45 24.500c0-1.600-.1-2.700-.4-4H24v7.400h12c-.2 2-1.500 4.900-4.400 6.900l6.800 5.300c4.100-3.800 6.600-9.300 6.600-15.600z" /><path fill="#34A853" d="M24 46c5.900 0 10.900-2 14.500-5.300l-6.900-5.300c-1.900 1.300-4.300 2.200-7.600 2.200-5.800 0-10.700-3.800-12.500-9.100l-7.100 5.500C8 41.100 15.400 46 24 46z" /><path fill="#FBBC05" d="M11.500 28.500a13.600 13.600 0 0 1 0-8.900l-7.100-5.500a22 22 0 0 0 0 19.900z" /><path fill="#EA4335" d="M24 10.500c4.100 0 6.900 1.800 8.500 3.300l6.200-6C34.900 4.200 29.900 2 24 2 15.400 2 8 6.900 4.400 14.100l7.100 5.500c1.800-5.300 6.700-9.100 12.500-9.100z" /></svg>Continue with Google</button>
    {INSIDE.test(navigator.userAgent) && <p className="mute">If Google refuses to open inside this app, use your email or open credivote.xyz in Chrome or Safari.</p>}
    <form className="mailin" onSubmit={(e) => { e.preventDefault(); void ask(); }}><input type="email" required autoComplete="email" aria-label="Email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn main" disabled={!!busy || !/^\S+@\S+\.\S+$/.test(email.trim())}>{busy || "Continue with email"}</button></form></>;
}
/** After Google or the code: opens the account that belongs to this person's own wallet. */
export async function enter(config: Config, signIn: App["signIn"], step: (s: string) => void) {
  step("Opening your account…");
  const w = await (await import("./personal.ts")).found(config.signin, config.chainId);
  if (!w) throw new Error("Your wallet is still being made. Wait a few seconds and sign in again.");
  await signIn(w, step);
}
export function WalletSheet({close}: {close: () => void}) {
  const {signIn, me, ask, config} = useApp(), [busy, run] = useBusy(), [list, setList] = useState(wallets());
  // Some wallets say hello a moment after the page loads.
  useEffect(() => { const t = setInterval(() => setList(wallets()), 700); return () => clearInterval(t); }, []);
  return <Sheet title={config.signin ? "Sign in to start trading" : "Connect a wallet"} close={close}>
    <p>{me && !me.wallet ? `This keeps ${me.name} and your points safe, on any phone.` : config.signin ? "Google or email gives you a wallet of your own on Base. Or use one you already have." : "Your account opens on any phone with the same wallet."}</p>
    {config.signin && <><EasySign busy={busy} run={run} done={close} /><p className="or"><span>or connect a wallet</span></p></>}
    {list.map((w) => <button key={w.name} className="btn line wide" disabled={!!busy} onClick={() => run(w.name, async (step) => { await signIn(w, step); close(); })}>{busy ? busy === w.name ? "Check your wallet…" : busy : w.name}</button>)}
    {!list.length && <><p className="gap">Open Credivote inside your wallet app:</p><div className="apps">{APPS().map(([n, u]) => <a key={n} className="btn line" href={u}>{n}</a>)}</div></>}
    {!me && <button className="btn soft wide" onClick={() => ask("join")}>Continue without a wallet</button>}
    <p className="mute">With your own wallet you sign a free message to prove the wallet is yours. It moves nothing. We never ask for your recovery phrase or private key.{!config.real && " Trading uses free points for now."}</p>
  </Sheet>;
}
const leave = (safe: boolean) => safe || confirm("This account is only on this device. If you sign out now, it is gone for good. Sign out?");
export function AccountSheet({close}: {close: () => void}) {
  const {me, signOut, ask, wallet, mode, toast, config} = useApp();
  if (!me) return null;
  const row = (to: string, t: string) => <Link to={to} className="go" onClick={close}>{t}<span aria-hidden="true">›</span></Link>;
  return <Sheet title={me.name} close={close}>
    <p>{pts(me.balance)} points{me.wallet && <> · <button className="copy" onClick={() => void navigator.clipboard.writeText(me.wallet!).then(() => toast("Address copied."))}>{short(me.wallet)}</button></>}{mode === "usdc" && !wallet && " · wallet not connected"}</p>
    {!me.wallet && <button className="btn main wide" onClick={() => ask("wallet")}>{signLabel(config)} to keep this account</button>}
    <div className="menu">{row("/portfolio", "Portfolio")}{(me.wallet || wallet) && row("/wallet", config.real ? "Wallet: deposit and withdraw" : "Wallet")}{row(`/u/${me.id}`, "My public profile")}{me.staff && row("/staff", "Staff")}
      <button className="go" onClick={() => { if (leave(!!me.wallet)) { signOut(); close(); } }}>Sign out</button></div>
  </Sheet>;
}
const ICONS: Record<string, string> = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", people: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 10c0-5 4-7 8-7s8 2 8 7", map: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", news: "M5 5h14v14H5zM8 9h8M8 13h8M8 16h5", cup: "M8 4h8v5a4 4 0 0 1-8 0zM12 13v4m-4 3h8M8 6H5c0 3 1 4 3 4m8-4h3c0 3-1 4-3 4",
  wallet: "M4 7h13a3 3 0 0 1 3 3v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7l11-3v3M16 13h.1", bag: "M4 8h16v11H4zM9 8V5h6v3", pulse: "M3 12h4l3-8 4 16 3-8h4", book: "M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6", shield: "M12 3l7 3v6c0 5-3 8-7 9-4-1-7-4-7-9V6zM9 12l2 2 4-4", help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.300-1 .8-1 1.700M12 16.500v.1", page: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5", save: "M6 4h12v16l-6-4.500L6 20z", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-4 3-6 7-6s7 2 7 6", key: "M14 10a4 4 0 1 0-3.500 4L12 15.500V18h2.500v2.500H18V17z", x: "M5 4l14 16M19 4L5 20", percent: "M6 18L18 6M8 9.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zm8 8a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z"};
export const Icon = ({n}: {n: string}) => <svg className="i" viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d={ICONS[n]} /></svg>;
export function Menu({close}: {close: () => void}) {
  const {me, ask, signOut, path, config, mode, setMode} = useApp();
  const row = (to: string, t: string, i: string, more?: string) => <Link to={to} className={`it ${path === to ? "on" : ""}`} onClick={close}><Icon n={i} />{t}{more && <small>{more}</small>}</Link>;
  return <Sheet title="Menu" side close={close}>
    {me ? <div className="mecard"><Link to="/portfolio" onClick={close}><b>{me.name}</b><small>{pts(me.balance)} points{me.wallet ? ` · ${short(me.wallet)}` : ""}</small></Link>{!me.wallet && <button className="btn main" onClick={() => ask("wallet")}>{signLabel(config)}</button>}</div>
      : <div className="mecard"><small>Start with {config.start.toLocaleString("en")} free points.</small><button className="btn main" onClick={() => ask("wallet")}>{signLabel(config)}</button><button className="btn line" onClick={() => ask("join")}>Join without a wallet</button></div>}
    {config.real && <div className="switch wide" role="group" aria-label="Points or USDC">{(["points", "usdc"] as const).map((m) => <button key={m} aria-pressed={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{m === "usdc" ? "USDC" : "Free points"}</button>)}</div>}
    <nav className="items"><button className="it" onClick={() => ask("search")}><svg className="i" viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12l5 5" /></svg>Search</button>
      <h3>Markets</h3>{row("/", "All questions", "home")}
      <div className="subj">{CATEGORIES.map((c) => <Link key={c} to={`/?s=${c}`} onClick={close}>{c}</Link>)}</div>
      
      {row("/news", "News", "news")}{row("/activity", "Live activity", "pulse")}{row("/leaders", "Leaderboard", "cup")}
      <h3>2027 elections</h3>{row("/elections", "Overview", "page")}{row("/candidates", "Candidates", "people")}{row("/states", "States", "map", "36 + FCT")}
      <h3>You</h3>{row("/portfolio", "Portfolio", "bag", me ? undefined : "Daily points")}{me?.wallet && row("/wallet", "Wallet", "wallet", config.real ? "Deposit, withdraw" : undefined)}{row("/?s=Saved", "Saved questions", "save")}{me && row(`/u/${me.id}`, "Public profile", "user")}{me?.staff && row("/staff", "Staff", "key")}
      <h3>Learn</h3>{row("/docs/start", "How it works", "help")}{row("/docs", "Full guide", "book")}{row("/docs/fees", "Fees", "percent")}{row("/docs/safety", "Safety and risks", "shield")}{row("/docs/help", "Problems and answers", "help")}{row("/terms", "Terms and privacy", "page")}
      <a className="it" href="https://x.com/Creditvote" target="_blank" rel="noopener noreferrer"><Icon n="x" />Follow @Creditvote</a>
      {me && <button className="it" onClick={() => { if (leave(!!me.wallet)) { signOut(); close(); } }}><svg className="i" viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" /></svg>Sign out</button>}</nav>
  </Sheet>;
}
export {connected};

export const money = (mode: Mode, n: number) => (mode === "usdc" ? usd(n) : `${pts(n)} pts`);
/** The numbers for the side of the site being looked at. */
export function view(e: EventView, mode: Mode) {
  const real = mode === "usdc";
  const ms = e.markets.map((m) => ({m, p: real ? m.cp ?? 0 : m.p, change: real ? m.cchange : m.change, volume: real ? m.chain?.volume ?? 0 : m.volume}));
  return {ms, volume: ms.reduce((a, b) => a + b.volume, 0), top: [...ms].sort((a, b) => b.p - a.p)};
}
export const isOpen = (e: EventView) => !e.done && e.closesAt > Date.now() / 1000;
export function Change({v}: {v: number}) {
  const n = Math.round(v * 100);
  return n ? <span className={n > 0 ? "up" : "down"}>{n > 0 ? "▲" : "▼"} {Math.abs(n)}%</span> : null;
}
export const RESULT = ["", "Yes", "No", "Void"];

/** How likely Yes is, as a dial. */
const Dial = ({p}: {p: number}) => <span className="dial"><svg viewBox="0 0 64 36" width="64" height="36" aria-hidden="true"><path d="M5 33a27 27 0 0 1 54 0" pathLength="100" /><path d="M5 33a27 27 0 0 1 54 0" pathLength="100" strokeDasharray={`${Math.max(1, p * 100)} 200`} className="v" /></svg><b>{pct(p)}</b><small>chance</small></span>;
export function Card({e}: {e: EventView}) {
  const {mode} = useApp(), v = view(e, mode), first = v.ms[0]!, to = `/q/${e.id}`;
  return <article className="card">
    <Link to={to} className="card-t"><span className="ico">{e.icon || "🗳️"}</span><h3>{e.title}</h3>{!e.multi && <Dial p={first.p} />}</Link>
    {e.multi ? <ul>{v.top.slice(0, 2).map(({m, p}) => <li key={m.id}><span>{m.label}{m.result === 1 && " ✓"}</span><b>{pct(p)}</b>{isOpen(e) && <><Link to={`${to}?m=${m.id}&side=yes`} className="mini yes">Yes</Link><Link to={`${to}?m=${m.id}&side=no`} className="mini no">No</Link></>}</li>)}</ul>
      : e.done ? <p className="result">Result: {RESULT[first.m.result]}</p> : isOpen(e) ? <div className="pair"><Link to={`${to}?m=${first.m.id}&side=yes`} className="btn yes">Yes {pct(first.p)}</Link><Link to={`${to}?m=${first.m.id}&side=no`} className="btn no">No {pct(1 - first.p)}</Link></div> : <p className="result">Waiting for the result</p>}
    <footer><span>{money(mode, v.volume)} traded</span><span>{e.category}</span>{!e.multi && <Change v={first.change} />}<Star id={e.id} /></footer>
  </article>;
}
/** The publisher's own picture, loaded from the publisher. If it doesn't load, Zuma Rock. */
const Pic = ({n}: {n: NewsView}) => <span className="pic"><img src={n.image || "/rock.webp"} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { const i = e.currentTarget; if (!i.src.endsWith("/rock.webp")) i.src = "/rock.webp"; }} /></span>;
export function News({list, tie = true, lead = false}: {list: NewsView[]; tie?: boolean; lead?: boolean}) {
  const {events, mode} = useApp();
  return <ul className="news">{list.map((n, i) => {
    const e = events.find((x) => x.id === n.eventId), top = e && view(e, mode).top[0];
    return <li key={n.id} className={lead && i === 0 ? "lead" : ""}><a href={n.url} target="_blank" rel="noopener noreferrer"><Pic n={n} /><span><h3>{n.title}</h3>
      <small>{n.pinned && <b>Pinned</b>}<em>{n.source}</em><span>{ago(n.at)}</span><span>{n.category}</span></small></span></a>
      {tie && e && top && <Link to={`/q/${e.id}`} className="tie"><span>{e.icon || "🗳️"} {e.title}</span><b>{e.multi ? `${top.m.label} ` : ""}{pct(top.p)}</b></Link>}</li>;
  })}</ul>;
}
export function Star({id}: {id: number}) {
  const {saved, save} = useApp(), on = saved.includes(id);
  return <button className={`star ${on ? "on" : ""}`} aria-pressed={on} aria-label={on ? "Remove from saved" : "Save this question"} onClick={() => save(id)}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 4h12v16l-6-4.500L6 20z" /></svg></button>;
}
export const Name = ({id, name}: {id: number; name: string}) => <Link to={`/u/${id}`} className="who-l">{name}</Link>;
export const COLORS = ["#1b8a0c", "#6a4ce2", "#f47230", "#257de0", "#f2a600", "#ee7fac", "#00b894", "#ec4647"];
/** Chance over time. One line per answer, four at most; the list beside it shows every number. */
export function Chart({lines, from}: {lines: {id: number; name: string; pts: {t: number; p: number}[]; now: number; color: string}[]; from: number}) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(600), [at, setAt] = useState<number | null>(null);
  useEffect(() => { const o = new ResizeObserver(([x]) => setW(Math.max(260, x!.contentRect.width))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const H = 220, R = 40, end = Date.now() / 1000, start = Math.min(from, end - 60), W = w - R;
  const full = lines.map((l) => ({...l, pts: [...(l.pts.length ? l.pts : [{t: start, p: l.now}]), {t: end, p: l.now}]}));
  const max = Math.min(1, Math.ceil((Math.max(...full.flatMap((l) => l.pts.map((x) => x.p)), 0.2) + 0.05) * 5) / 5);
  const x = (t: number) => ((t - start) / (end - start)) * W, y = (p: number) => 10 + (1 - p / max) * (H - 34);
  const value = (l: (typeof full)[number], t: number) => (l.pts.findLast((q) => q.t <= t) ?? l.pts[0]!).p;
  const t = at === null ? null : start + (at / W) * (end - start);
  return <div className="chart" ref={box}>
    {lines.length > 1 && <p className="legend">{full.map((l) => <span key={l.id}><i style={{background: l.color}} />{l.name}</span>)}</p>}
    <svg width={w} height={H} role="img" aria-label={`Chance over time. ${full.map((l) => `${l.name} ${pct(l.now)}`).join(", ")}`} onPointerMove={(e) => setAt(Math.max(0, Math.min(W, e.nativeEvent.offsetX)))} onPointerLeave={() => setAt(null)}>
      {[0, max / 2, max].map((p) => <g key={p}><line x1={0} x2={W} y1={y(p)} y2={y(p)} className="grid" /><text x={w} y={y(p) + 4} textAnchor="end">{Math.round(p * 100)}%</text></g>)}
      <text x={0} y={H - 4}>{new Date(start * 1000).toLocaleDateString("en-GB", {day: "numeric", month: "short"})}</text><text x={W} y={H - 4} textAnchor="end">Now</text>
      {full.map((l) => <path key={l.id} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" d={l.pts.map((q, k) => `${k ? `H${x(Math.max(q.t, start))}V${y(q.p)}` : `M${x(Math.max(q.t, start))} ${y(q.p)}`}`).join("")} />)}
      {t !== null && <><line x1={at!} x2={at!} y1={10} y2={H - 24} className="cross" />{full.map((l) => <circle key={l.id} cx={at!} cy={y(value(l, t))} r={5} fill={l.color} stroke="#fff" strokeWidth={2} />)}</>}
    </svg>
    {t !== null && <div className="tip" style={at! > W / 2 ? {right: w - at! + 12} : {left: at! + 12}}><small>{new Date(t * 1000).toLocaleString("en-GB", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})}</small>{full.map((l) => <p key={l.id}><i style={{background: l.color}} />{l.name}<b>{pct(value(l, t))}</b></p>)}</div>}
  </div>;
}
