// The 2027 election parts of the home page, and the Candidates and States pages.
import {useEffect, useState} from "react";
import {governorOf, GUBER, seatOf, seatState, SITTING, sitting, STATES, VOTING, type EventView, type Faces} from "../shared/types.ts";
import {api, pct} from "./api.ts";
import {Countdown, Deck} from "./hero.tsx";
import {MAP} from "./map.ts";
import {Card, Change, Credits, Face, partyColor, split, isOpen, Link, money, News, useApp, useLoad, view, type Mode} from "./ui.tsx";

const shown = (e: EventView, mode: Mode) => mode === "points" || e.markets.some((m) => m.chain);
export const president = (events: EventView[], mode: Mode) => events.find((e) => !e.state && e.multi && /presidential election/i.test(e.title) && shown(e, mode));
const search = (e: EventView, q: string) => `${e.state} ${governorOf(e.title)} ${seatOf(e.title)} ${e.markets.map((m) => m.label).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase());
const inState = (events: EventView[], mode: Mode, state: string) => events.find((e) => e.state === state && shown(e, mode));
const Party = ({p}: {p: string}) => p ? <i className="party" style={{color: partyColor(p)}}>{p}</i> : null;

const ICON = {chart: "M4 19V10m5 9V5m5 14v-7m5 7V8", clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 2", people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-6 9c0-4 3-6 6-6s6 2 6 6M16 4.500a3.5 3.5 0 0 1 0 6.500m2 3.500c2 .8 3 2.8 3 5.5", layers: "M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5"};
const Icon = ({d}: {d: keyof typeof ICON}) => <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d={ICON[d]} /></svg>;

export function StatsBar() {
  const {events, stats, mode} = useApp(), list = events.filter((e) => shown(e, mode)), open = list.filter(isOpen).length + (mode === "points" ? stats.seats ?? 0 : 0);
  const rows: [keyof typeof ICON, string, string, string?][] = [["chart", mode === "usdc" ? "Total traded in USDC" : "Total points traded", money(mode, list.reduce((a, e) => a + view(e, mode).volume, 0))]];
  if (mode === "points") rows.push(["clock", "Traded in the last 24 hours", money(mode, stats.today)], ["people", "Traders", stats.traders.toLocaleString("en")]);
  rows.push(["layers", "Open questions", String(open)]);
  return <dl className="bar">{rows.map(([i, k, v, more]) => <div key={k}><Icon d={i} /><span><dt>{k}</dt><dd>{v} {more && <small>{more}</small>}</dd></span></div>)}</dl>;
}

/** Only what people can really trade. Without the question there is nobody to show. */
export function rows(e: EventView | undefined, mode: Mode) {
  return e ? view(e, mode).top.filter((x) => split(x.m.label).party).map((x) => ({...split(x.m.label), label: x.m.label, p: x.p, change: x.change, to: `/q/${e.id}?m=${x.m.id}`, open: isOpen(e)})) : [];
}
export function Candidates() {
  const {events, mode} = useApp(), e = president(events, mode);
  return <section className="panel"><header><h2>Presidential candidates</h2><Link to="/candidates">View all</Link></header>
    <ul className="cands">{rows(e, mode).slice(0, 5).map((c) => <li key={c.name}><Face label={c.label} /><span className="nm"><b>{c.name}</b><Party p={c.party} /></span><span className="n">{pct(c.p)}<Change v={c.change} /></span><Link to={c.to} className="mini yes">{c.open ? "Trade" : "View"}</Link></li>)}</ul></section>;
}

export function StateMap() {
  const {events, mode, go} = useApp(), [pick, setPick] = useState(""), e = pick ? inState(events, mode, pick) : undefined, any = events.some((x) => x.state && shown(x, mode));
  return <section className="panel map"><header><h2>Predict by state</h2></header><div className="mapin">
    <svg viewBox="0 0 744 600" role="img" aria-label="Map of Nigeria. Use the list to choose a state.">
      {MAP.map(([n, d]) => <path key={n} d={d} className={n === pick ? "on" : ""} onClick={() => setPick(n)}><title>{n}</title></path>)}
      {MAP.map(([n, , x, y, room]) => <text key={n} x={x} y={y + 4} className={`${room < 25 ? "sm" : ""} ${n === pick ? "on" : ""}`}>{n === "FCT Abuja" ? "FCT" : n}</text>)}</svg>
    <div className="pick"><div><h3>{pick || "Select a state"}</h3>
      {e ? <ul>{view(e, mode).top.slice(0, 3).map(({m, p}) => <li key={m.id}><Face label={m.label} /><span>{m.label}</span><b>{pct(p)}</b></li>)}</ul> : <p className="mute">{!pick ? "Tap the map or choose from the list." : any ? "There is no question for this state yet." : `The question for ${pick} opens soon.`}</p>}</div><div>
      <select value={pick} onChange={(x) => setPick(x.target.value)} aria-label="State"><option value="">Select a state</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select>
      <button className="btn main" disabled={!e} onClick={() => e && go(`/q/${e.id}`)}>View market →</button></div></div></div></section>;
}

/** The faces of the first few candidates, those with a photo first. */
function Pile({e}: {e: EventView}) {
  const {faces, mode} = useApp(), v = view(e, mode), all = (v.volume ? v.top : v.ms).filter((x) => split(x.m.label).party), has = (l: string) => !!faces[l.toLowerCase()];
  return <span className="pile" aria-hidden="true">{[...all].sort((a, b) => (v.volume ? 0 : +has(b.m.label) - +has(a.m.label))).slice(0, 3).map(({m}) => <Face key={m.id} label={m.label} />)}</span>;
}
/** One row a state or seat: its governor or its candidates, who leads, how sure people are, and how much was traded. */
function StateRows({list}: {list: EventView[]}) {
  const {mode} = useApp();
  return <ul className="states">{list.map((e) => { const v = view(e, mode), a = v.top[0]!, traded = v.volume > 0, names = v.ms.filter((x) => split(x.m.label).party), gov = SITTING[e.state], more = names.length - 2;
    return <li key={e.id}><Link to={`/q/${e.id}`}>{gov ? <Face label={sitting(e.state)} name={gov} /> : <Pile e={e} />}<span className="nm"><b>{e.state || governorOf(e.title) || seatOf(e.title)}</b>
      <small>{traded ? `${a.m.label} leading` : gov ? `${e.state === "FCT Abuja" ? "Minister" : "Governor"}: ${gov}` : `${names.slice(0, 2).map((x) => split(x.m.label).name).join(", ")}${more > 0 ? ` and ${more} more` : ""}`}</small></span>{traded ? <><span className="mini yes">{money(mode, v.volume)}</span><span className="mini lead">{pct(a.p)}</span></> : <span className="gt" aria-hidden="true">›</span>}</Link></li>; })}</ul>;
}
const byTrade = (mode: Mode) => (a: EventView, b: EventView) => view(b, mode).volume - view(a, mode).volume || a.state.localeCompare(b.state) || a.title.localeCompare(b.title);
export function LiveStates() {
  const {events, mode} = useApp(), list = events.filter((e) => e.state && shown(e, mode)).sort(byTrade(mode));
  return <section className="panel"><header><span><h2>Live markets</h2><small>Top states by trading</small></span></header>
    {list.length ? <><StateRows list={list.slice(0, 8)} /><Link to="/states" className="btn soft wide">View all states →</Link></> : <p className="empty">State questions open soon.</p>}</section>;
}

export function StatesPage() {
  const {events, mode} = useApp(), [q, setQ] = useState(""), all = events.filter((e) => e.state && shown(e, mode)), list = all.filter((e) => e.state.toLowerCase().includes(q.trim().toLowerCase())).sort(byTrade(mode));
  return <><h1>States</h1><p className="sub">Which candidate gets the most votes in each state? This is separate from who becomes president.</p><StateMap />
    {all.length ? <section><div className="find"><input type="search" placeholder="Search a state" aria-label="Search a state" value={q} onChange={(e) => setQ(e.target.value)} /></div><StateRows list={list} />{!list.length && <p className="empty">No state with that name.</p>}<p className="mute gap">The photos show who governs each state now. In the FCT that is the minister. They are not the candidates of these questions.</p><Credits labels={list.map((e) => sitting(e.state))} /></section> : <p className="empty">State questions open soon.</p>}</>;
}

export const governors = (events: EventView[], mode: Mode) => events.filter((e) => !e.state && governorOf(e.title) && shown(e, mode)).sort(byTrade(mode));
export function Governors() {
  const {events, mode} = useApp(), list = governors(events, mode);
  return list.length ? <section className="panel govs"><header><span><h2>Who will be governor?</h2><small>{list.length} states vote on 6 February 2027</small></span><Link to="/governors">View all</Link></header><StateRows list={list.slice(0, 6)} /></section> : null;
}
export function GovernorsPage() {
  const {events, mode} = useApp(), [q, setQ] = useState(""), all = governors(events, mode), list = all.filter((e) => search(e, q));
  return <><h1>Governors</h1><p className="sub">Who wins each state? 28 states vote on 6 February 2027. The other 8 chose their governor in a different year.</p><Countdown title="Governorship election day" at={GUBER} over="Voting day has passed. Results come from INEC." />
    {all.length ? <section><div className="find"><input type="search" placeholder="Search a state or candidate" aria-label="Search a state or candidate" value={q} onChange={(e) => setQ(e.target.value)} /></div><StateRows list={list} />{!list.length && <p className="empty">No governor question matches that.</p>}<Credits labels={list.flatMap((e) => e.markets.map((m) => m.label))} /></section> : <p className="empty">Governor questions open soon.</p>}</>;
}

export const loadSeats = () => api<{faces: Faces; events: EventView[]}>("senate");
/** The 109 seats, state by state. */
export function SenatePage() {
  const {mode, addFaces} = useApp(), [q, setQ] = useState(""), {d, err} = useLoad(loadSeats, [], 60_000);
  useEffect(() => { if (d) addFaces(d.faces); }, [d]);
  const all = d?.events.filter((e) => shown(e, mode)) ?? [], list = all.filter((e) => search(e, q) || seatState(seatOf(e.title)).toLowerCase().includes(q.trim().toLowerCase()));
  return <><h1>Senate</h1><p className="sub">Who wins each of the 109 seats? Voting is on 16 January 2027, the same day as the presidential election.</p><Countdown title="Senate election day" at={VOTING} over="Voting day has passed. Results come from INEC." />
    {all.length ? <section><div className="find"><input type="search" placeholder="Search a state, seat or candidate" aria-label="Search a state, seat or candidate" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {STATES.map((s) => { const l = list.filter((e) => seatState(seatOf(e.title)) === s).sort((a, b) => a.title.localeCompare(b.title)); return l.length ? <section key={s} className="seats"><h2>{s}</h2><StateRows list={l} /></section> : null; })}
      {!list.length && <p className="empty">No Senate question matches that.</p>}<Credits labels={list.flatMap((e) => e.markets.map((m) => m.label))} /></section> : <p className="empty">{d ? "Senate questions open soon." : err || "Loading…"}</p>}</>;
}

/** The election has its own section. Everything else on the site is about all of Nigeria. */
const Panels = () => { const {events, mode} = useApp(), any = events.some((e) => e.state && shown(e, mode)); const who = !!president(events, mode); return <div className={`three ${who ? (any ? "" : "duo") : any ? "map-first" : "solo"}`}>{who && <Candidates />}<StateMap />{any && <LiveStates />}</div>; };
export function ElectionsPage() {
  return <><h1>2027 elections</h1><p className="sub">Who becomes president, and who gets the most votes in each state. <Link to="/candidates">Candidates</Link> · <Link to="/states">States</Link></p>
    <Countdown title="Presidential election day" at={VOTING} over="Trading on the presidential election has closed. Results come from INEC." /><Panels /></>;
}
export function CandidatesPage() {
  const {events, mode} = useApp(), e = president(events, mode), st = events.filter((x) => x.state && shown(x, mode) && view(x, mode).volume > 0);
  if (!e) return <><h1>Candidates</h1><div className="note"><b>The presidential question isn't open yet.</b><p>The candidates and their chances appear here as soon as it opens. You can already predict who gets the most votes in each state.</p><Link to="/states" className="btn main">Predict by state</Link></div></>;
  return <><h1>Candidates</h1><p className="sub">The chance traders give each one to win the presidency, and the states where they lead. Everyone starts at the same chance, and trading moves it.</p>
    <ul className="cands all">{rows(e, mode).map((c) => { const ahead = st.filter((x) => split(view(x, mode).top[0]!.m.label).name === c.name).map((x) => x.state).sort();
      return <li key={c.name}><Face label={c.label} /><span className="nm"><b>{c.name}</b><Party p={c.party} /><i className="meter"><i style={{width: `${c.p * 100}%`}} /></i>{st.length > 0 && <small>{ahead.length ? `Leads in ${ahead.length}: ${ahead.join(", ")}` : "Not leading in any state yet"}</small>}</span><span className="n">{pct(c.p)}<Change v={c.change} /></span><Link to={c.to} className="btn main">{c.open ? "Trade" : "View"}</Link></li>; })}</ul><Credits labels={rows(e, mode).map((c) => c.label)} /></>;
}

export const VoteNav = () => { const {path} = useApp(); return <nav className="sub-top votes" aria-label="Elections">{[["/", "President"], ["/states", "States"], ["/governors", "Governors"], ["/senate", "Senate"], ["/candidates", "Candidates"], ["/news", "News"], ["/activity", "Live trades"], ["/leaders", "Leaders"]].map(([to, t]) => <Link key={to} to={to!} className={path === to && !location.search ? "on" : ""}>{t}</Link>)}</nav>; };
/** The home page while the site is about the elections only. */
export function ElectionHome() {
  const {events, news, mode, me, ask, config} = useApp(), p = president(events, mode);
  const more = events.filter((e) => !e.state && e !== p && !governorOf(e.title) && isOpen(e) && shown(e, mode)).sort((a, b) => +b.featured - +a.featured || view(b, mode).volume - view(a, mode).volume), done = events.filter((e) => !e.state && e !== p && !governorOf(e.title) && !isOpen(e) && shown(e, mode)).slice(0, 6);
  return <><h1 className="hide">Nigeria's 2027 elections on Credivote Market</h1><VoteNav /><Deck />
    {!me && <div className="note start"><p><b>Three steps.</b> Pick a candidate, choose Yes or No, and get paid if you're right. You start with {config.start.toLocaleString("en")} free points.</p><span className="chips"><button className="go-in" onClick={() => ask("wallet")}>Connect wallet</button><Link to="/docs/start" className="btn line">How it works</Link></span></div>}
    <Panels /><Governors />
    {more.length > 0 && <section><header className="h"><h2>More election questions</h2></header><div className="cards">{more.map((e) => <Card key={e.id} e={e} />)}</div></section>}
    {done.length > 0 && <section><header className="h"><h2>Closed</h2></header><div className="cards">{done.map((e) => <Card key={e.id} e={e} />)}</div></section>}
    <StatsBar />
    {news.length > 0 && <section><header className="h"><h2>Election news</h2><Link to="/news">See all</Link></header><News lead list={news.slice(0, 5)} /></section>}
    <p className="mute gap">This is a prediction market, not a real vote. Nothing here counts at INEC. To choose the president, vote at your polling unit.</p></>;
}
