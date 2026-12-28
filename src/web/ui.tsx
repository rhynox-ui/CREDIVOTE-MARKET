import {createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode} from "react";
import type {Config, EventView, NewsView, Stats} from "../shared/types.ts";
import {ago, pct, pts, short, usd, type Me} from "./api.ts";
import {connected, say, wallets, type Found} from "./wallet.ts";

export type Mode = "points" | "usdc";
export type Ask = "join" | "wallet" | "account" | "search" | "menu" | null;
export interface App { config: Config; stats: Stats; events: EventView[]; news: NewsView[]; me: Me | null; setMe: (m: Me | null) => void; mode: Mode; setMode: (m: Mode) => void; go: (to: string) => void; path: string; toast: (t: string, bad?: boolean) => void; ask: (what: Ask) => void; signIn: (w: Found, step: (s: string) => void) => Promise<void>; signOut: () => void; saved: number[]; save: (id: number) => void; reload: () => Promise<void>; wallet: string | null }
export const Ctx = createContext<App>(null!);
export const useApp = () => useContext(Ctx);

export function Link({to, children, className, onClick}: {to: string; children: ReactNode; className?: string; onClick?: () => void}) {
  const {go} = useApp();
  return <a href={to} className={className} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onClick?.(); go(to); }}>{children}</a>;
}
export function Logo() {
  return <span className="logo"><img src="/logo.svg" alt="" width="42" height="42" /><span><b>CREDI<i>VOTE</i></b><small>MARKET</small></span></span>;
}
/** Runs one action at a time and shows what went wrong in plain words. */
export function useBusy() {
  const {toast} = useApp(), [busy, setBusy] = useState(""), live = useRef(false);
  const run = useCallback(async (label: string, f: (step: (s: string) => void) => Promise<unknown>) => {
    if (live.current) return;
    live.current = true; setBusy(label);
    try { await f(setBusy); } catch (e) { toast(say(e), true); } finally { live.current = false; setBusy(""); }
  }, [toast]);
  return [busy, run] as const;
}
export function useLoad<T>(f: () => Promise<T>, deps: unknown[], every = 0) {
  const [d, setD] = useState<T | null>(null), [err, setErr] = useState(""), n = useRef(0);
  const load = useCallback(async () => { const k = ++n.current; try { const r = await f(); if (k === n.current) { setD(r); setErr(""); } } catch (e) { if (k === n.current) setErr(say(e)); } }, deps);
  useEffect(() => { void load(); const t = every ? setInterval(() => { if (!document.hidden) void load(); }, every) : 0; return () => { n.current++; clearInterval(t); }; }, [load, every]);
  return {d, err, load};
}
export function Sheet({title, close, children}: {title: string; close: () => void; children: ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="sheet" onClose={close} onClick={(e) => { if (e.target === ref.current) close(); }}><div><header><h2>{title}</h2><button className="x" onClick={close} aria-label="Close">×</button></header>{children}</div></dialog>;
}
/** Wallets that have their own browser, for a phone where no wallet is found on the page. */
const APPS = (): [string, string][] => { const u = encodeURIComponent(location.href), here = location.host + location.pathname; return [
  ["MetaMask", `https://metamask.app.link/dapp/${here}`], ["Base app", `https://go.cb-w.com/dapp?cb_url=${u}`], ["Trust Wallet", `https://link.trustwallet.com/open_url?coin_id=60&url=${u}`],
  ["OKX Wallet", `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${u}`)}`], ["Phantom", `https://phantom.app/ul/browse/${u}?ref=${encodeURIComponent(location.origin)}`]]; };
export function WalletSheet({close}: {close: () => void}) {
  const {signIn, me, ask, config} = useApp(), [busy, run] = useBusy(), [list, setList] = useState(wallets());
  // Some wallets say hello a moment after the page loads.
  useEffect(() => { const t = setInterval(() => setList(wallets()), 700); return () => clearInterval(t); }, []);
  return <Sheet title="Connect a wallet" close={close}>
    <p>{me && !me.wallet ? `This keeps ${me.name} and your points safe, on any phone.` : "Your account opens on any phone with the same wallet."}</p>
    {list.map((w) => <button key={w.name} className="btn line wide" disabled={!!busy} onClick={() => run(w.name, async (step) => { await signIn(w, step); close(); })}>{busy ? busy === w.name ? "Check your wallet…" : busy : w.name}</button>)}
    {!list.length && <><p className="gap">Open Credivote inside your wallet app:</p><div className="apps">{APPS().map(([n, u]) => <a key={n} className="btn line" href={u}>{n}</a>)}</div></>}
    {!me && <button className="btn soft wide" onClick={() => ask("join")}>Continue without a wallet</button>}
    <p className="mute">You sign a free message to prove the wallet is yours. It moves nothing. We never ask for your recovery phrase or private key.{!config.real && " Trading uses free points for now."}</p>
  </Sheet>;
}
export function AccountSheet({close}: {close: () => void}) {
  const {me, signOut, ask, wallet, mode, toast} = useApp();
  if (!me) return null;
  const row = (to: string, t: string) => <Link to={to} className="go" onClick={close}>{t}<span aria-hidden="true">›</span></Link>;
  return <Sheet title={me.name} close={close}>
    <p>{pts(me.balance)} points{me.wallet && <> · <button className="copy" onClick={() => void navigator.clipboard.writeText(me.wallet!).then(() => toast("Address copied."))}>{short(me.wallet)}</button></>}{mode === "usdc" && !wallet && " · wallet not connected"}</p>
    {!me.wallet && <button className="btn main wide" onClick={() => ask("wallet")}>Connect wallet to keep this account</button>}
    <div className="menu">{row("/portfolio", "Portfolio")}{row(`/u/${me.id}`, "My public profile")}{me.staff && row("/staff", "Staff")}
      <button className="go" onClick={() => { if (me.wallet || confirm("This account is only on this device. If you sign out without a wallet, it is gone for good. Sign out?")) { signOut(); close(); } }}>Sign out</button></div>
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

export function Card({e}: {e: EventView}) {
  const {mode} = useApp(), v = view(e, mode), first = v.ms[0]!, to = `/q/${e.id}`;
  return <article className="card">
    <Link to={to} className="card-t"><span className="ico">{e.icon || "🗳️"}</span><h3>{e.title}</h3>{!e.multi && <span className="big">{pct(first.p)}<small>chance</small></span>}</Link>
    {e.multi ? <ul>{v.top.slice(0, 3).map(({m, p}) => <li key={m.id}><span>{m.label}{m.result === 1 && " ✓"}</span><b>{pct(p)}</b>{isOpen(e) && <><Link to={`${to}?m=${m.id}&side=yes`} className="mini yes">Yes</Link><Link to={`${to}?m=${m.id}&side=no`} className="mini no">No</Link></>}</li>)}</ul>
      : e.done ? <p className="result">Result: {RESULT[first.m.result]}</p> : isOpen(e) ? <div className="pair"><Link to={`${to}?m=${first.m.id}&side=yes`} className="btn yes">Yes {pct(first.p)}</Link><Link to={`${to}?m=${first.m.id}&side=no`} className="btn no">No {pct(1 - first.p)}</Link></div> : <p className="result">Waiting for the result</p>}
    <footer><span>{money(mode, v.volume)} traded</span><span>{e.category}</span>{!e.multi && <Change v={first.change} />}<Star id={e.id} /></footer>
  </article>;
}
/** The publisher's own picture, loaded from the publisher. With none, a plain tile with its name. */
const Pic = ({n}: {n: NewsView}) => <span className="pic"><b>{n.source}</b>{n.image && <img src={n.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => e.currentTarget.remove()} />}</span>;
export function News({list, tie = true, lead = false}: {list: NewsView[]; tie?: boolean; lead?: boolean}) {
  const {events, mode} = useApp();
  return <ul className="news">{list.map((n, i) => {
    const e = events.find((x) => x.id === n.eventId), top = e && view(e, mode).top[0];
    return <li key={n.id} className={lead && i === 0 && n.image ? "lead" : ""}><a href={n.url} target="_blank" rel="noopener noreferrer"><Pic n={n} /><span><h3>{n.title}</h3>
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
