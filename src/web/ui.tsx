import {createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode} from "react";
import type {Config, EventView, NewsView, Stats} from "../shared/types.ts";
import {ago, pct, pts, usd, type Me} from "./api.ts";
import {connect, connected, say, wallets} from "./wallet.ts";

export type Mode = "points" | "usdc";
export interface App { config: Config; stats: Stats; events: EventView[]; news: NewsView[]; me: Me | null; setMe: (m: Me | null) => void; mode: Mode; setMode: (m: Mode) => void; go: (to: string) => void; path: string; toast: (t: string, bad?: boolean) => void; ask: (what: "join" | "wallet") => void; reload: () => Promise<void>; wallet: string | null }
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
export function WalletSheet({close}: {close: () => void}) {
  const [busy, run] = useBusy(), list = wallets(), here = location.host + location.pathname;
  return <Sheet title="Connect a wallet" close={close}>
    {list.map((w) => <button key={w.name} className="btn line wide" disabled={!!busy} onClick={() => run(w.name, async () => { await connect(w); close(); })}>{busy === w.name ? "Check your wallet…" : w.name}</button>)}
    {!list.length && <><p>Open this site inside your wallet's own browser. Tap one:</p>
      <a className="btn line wide" href={`https://metamask.app.link/dapp/${here}`}>MetaMask</a>
      <a className="btn line wide" href={`https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(location.href)}`}>Coinbase / Base app</a>
      <a className="btn line wide" href={`https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(location.href)}`}>Trust Wallet</a></>}
    <p className="mute">We never ask for your recovery phrase or private key.</p>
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
    <footer><span>{money(mode, v.volume)} traded</span><span>{e.category}</span>{!e.multi && <Change v={first.change} />}</footer>
  </article>;
}
export function News({list, tie = true}: {list: NewsView[]; tie?: boolean}) {
  const {events, mode} = useApp();
  return <ul className="news">{list.map((n) => {
    const e = events.find((x) => x.id === n.eventId), top = e && view(e, mode).top[0];
    return <li key={n.id}><a href={n.url} target="_blank" rel="noopener noreferrer"><h3>{n.title}</h3></a>
      <p>{n.pinned && <b>Pinned</b>}<span>{n.source}</span><span>{ago(n.at)}</span><span>{n.category}</span></p>
      {tie && e && top && <Link to={`/q/${e.id}`} className="tie"><span>{e.icon || "🗳️"} {e.title}</span><b>{e.multi ? `${top.m.label} ` : ""}{pct(top.p)}</b></Link>}</li>;
  })}</ul>;
}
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
