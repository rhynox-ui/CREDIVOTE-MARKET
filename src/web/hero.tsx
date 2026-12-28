// The swipe row at the top of the home page: the banners staff write in Staff, Home page, then the top questions.
import {useEffect, useRef, useState, type ReactNode} from "react";
import type {Banner, EventView} from "../shared/types.ts";
import {governorOf, VOTING} from "../shared/types.ts";
import {api, date, pct, type EventPage} from "./api.ts";
import {Ico, Chart, COLORS, isOpen, Link, money, useApp, useLoad, view} from "./ui.tsx";

/** The last word is in light green, as in "Predict. Stake. Win." */
function Title({t}: {t: string}) {
  const i = t.trim().lastIndexOf(" ") + 1;
  return <h2 className={t.length > 34 ? "long" : ""}>{t.slice(0, i)}<em>{t.slice(i)}</em></h2>;
}
export const BannerCard = ({b}: {b: Banner}) => <div className="ban">
  <img src={b.image || "/rock.webp"} alt={b.image ? "" : "Zuma Rock, with two Nigerian flags"} fetchPriority="high" referrerPolicy="no-referrer" onError={(e) => { if (!e.currentTarget.src.endsWith("/rock.webp")) e.currentTarget.src = "/rock.webp"; }} />
  <div>{b.top && <p>{b.top}</p>}<Title t={b.title} />{b.text && <p>{b.text}</p>}{b.button && <Link to={b.to} className="btn">{b.button}</Link>}</div></div>;

export function Countdown({title, at, over}: {title: string; at: number; over?: string}) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.max(0, Math.floor(at - t / 1000)), two = (n: number) => String(n).padStart(2, "0");
  return <div className="count"><p>{title}</p><h2>{new Date(at * 1000).toLocaleDateString("en-GB", {day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos"})}</h2>
    {s ? <dl role="timer">{([["Days", Math.floor(s / 86400)], ["Hours", Math.floor(s / 3600) % 24], ["Minutes", Math.floor(s / 60) % 60], ["Seconds", s % 60]] as const).map(([k, v]) => <div key={k}><dd>{two(v)}</dd><dt>{k}</dt></div>)}</dl> : over && <p>{over}</p>}</div>;
}

/** The small countdown to the presidential election beside the logo at the bottom of every page. */
export function VoteClock() {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.floor(VOTING - t / 1000);
  return <Link to="/elections" className="vote"><b>{s > 0 ? "Nigeria election countdown" : "Nigeria election"}</b>
    {s > 0 ? <span role="timer">{([["days", Math.floor(s / 86400)], ["hrs", Math.floor(s / 3600) % 24], ["min", Math.floor(s / 60) % 60], ["sec", s % 60]] as const).map(([k, v]) => <span key={k}><strong>{String(v).padStart(2, "0")}</strong><small>{k}</small></span>)}</span> : <small>Voting day was 16 January 2027. See the markets</small>}</Link>;
}

const WIDE = matchMedia("(min-width:861px)");
function useWide() {
  const [w, setW] = useState(WIDE.matches);
  useEffect(() => { const f = () => setW(WIDE.matches); WIDE.addEventListener("change", f); return () => WIDE.removeEventListener("change", f); }, []);
  return w;
}
function Lines({e}: {e: EventView}) {
  const {mode} = useApp(), v = view(e, mode), {d} = useLoad(() => api<EventPage>(`event/${e.id}?range=all&real=${mode === "usdc" ? 1 : 0}`), [e.id, mode], 60_000);
  return <Chart from={e.createdAt} lines={(e.multi ? v.top.slice(0, 3) : v.ms).map((x) => ({id: x.m.id, name: x.m.label || "Yes", now: x.p, color: COLORS[e.markets.indexOf(x.m) % COLORS.length]!, pts: d?.history.filter((h) => h.m === x.m.id) ?? []}))} />;
}

/** One question, big: the leading answers with a bar each, and the chart where there is room for it. */
function Spot({e, wide, near}: {e: EventView; wide: boolean; near: boolean}) {
  const {mode} = useApp(), v = view(e, mode), first = v.ms[0]!, to = `/q/${e.id}`;
  const rows = e.multi ? v.top.slice(0, wide ? 3 : 2).map(({m, p}) => ({k: m.label, p, to: `${to}?m=${m.id}&side=yes`, no: false})) : [{k: "Yes", p: first.p, to: `${to}?m=${first.m.id}&side=yes`, no: false}, {k: "No", p: 1 - first.p, to: `${to}?m=${first.m.id}&side=no`, no: true}];
  return <article className={wide ? "spot wide" : "spot"}><div>{wide && <small>{e.category} · Closes {date(e.closesAt)}</small>}<Link to={to} className={e.image ? "with" : ""}>{e.image && <Ico e={e} />}<h3>{!e.image && `${e.icon} `}{e.title}</h3></Link>
    <ul>{rows.map((r) => <li key={r.k} className={r.no ? "neg" : ""}><span>{r.k}<i style={{width: `${Math.max(1, r.p * 100)}%`}} /></span><Link to={r.to} aria-label={`${r.k}, ${pct(r.p)}`}>{pct(r.p)}</Link></li>)}</ul>
    <small>{money(mode, v.volume)} traded</small></div>{wide && <div>{near && <Lines e={e} />}</div>}</article>;
}

export function Deck() {
  const {front, events, mode, config} = useApp(), wide = useWide(), box = useRef<HTMLUListElement>(null), [at, setAt] = useState(0), [ends, setEnds] = useState(0), [stop, setStop] = useState(false);
  const top = events.filter((e) => isOpen(e) && !e.state && !(governorOf(e.title) && !view(e, mode).volume) && (mode === "points" || e.markets.some((m) => m.chain))).sort((a, b) => +b.featured - +a.featured || view(b, mode).volume - view(a, mode).volume).slice(0, 6);
  const day = front.count ?? (config.focus !== "all" ? {title: "Presidential election day", at: VOTING} : null), count = day && day.at * 1000 > Date.now() ? day : null;
  const slides: {k: string; name: string; el: (near: boolean) => ReactNode}[] = [...front.banners.map((b, i) => ({k: `b${i}`, name: b.title, el: () => <BannerCard b={b} />})), ...(count ? [{k: "count", name: count.title, el: () => <Countdown {...count} />}] : []), ...top.map((e) => ({k: `q${e.id}`, name: e.title, el: (near: boolean) => <Spot e={e} wide={wide} near={near} />}))];
  const side = (i: number, back: boolean) => slides[i] ? <button className="side" onClick={() => show(i)} aria-label={`${back ? "Previous" : "Next"}: ${slides[i].name}`}>{back && <i>‹</i>}<span>{slides[i].name}</span>{!back && <i>›</i>}</button> : <span className="side" />;
  const step = () => { const l = box.current?.children; return l && l.length > 1 ? (l[1] as HTMLElement).offsetLeft - (l[0] as HTMLElement).offsetLeft : 0; };
  const seen = () => { const b = box.current, s = step(); if (!b) return; setAt(s ? Math.round(b.scrollLeft / s) : 0); setEnds(s ? Math.ceil((b.scrollWidth - b.clientWidth) / s - 0.1) : 0); };
  const show = (i: number) => box.current?.scrollTo({left: i * step(), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  useEffect(() => { seen(); addEventListener("resize", seen); return () => removeEventListener("resize", seen); }, [slides.length, wide]);
  useEffect(() => {
    if (stop || !ends || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => !document.hidden && show(at >= ends ? 0 : at + 1), 7000);
    return () => clearTimeout(t);
  }, [at, ends, stop]);
  const mine = () => setStop(true);
  return <section className="deck" aria-label="Top questions" onPointerDown={mine} onPointerEnter={(e) => e.pointerType === "mouse" && mine()} onFocus={mine} onWheel={mine}>
    <ul ref={box} onScroll={seen}>{slides.map((s, i) => <li key={s.k}>{s.el(Math.abs(i - at) < 2)}</li>)}</ul>
    {ends > 0 && <div className="turn">{side(at - 1, true)}<div className="dots">{Array.from({length: ends + 1}, (_, i) => <button key={i} aria-label={`Show ${i + 1} of ${ends + 1}`} aria-current={i === at} onClick={() => show(i)} />)}</div>{side(at + 1, false)}</div>}</section>;
}
