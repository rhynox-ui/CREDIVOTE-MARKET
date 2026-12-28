import {useEffect, useState} from "react";
import {CATEGORIES} from "../shared/types.ts";
import {ago, api, date, pct, pts, usd, type EventPage, type Me} from "./api.ts";
import {Card, Change, Chart, COLORS, isOpen, Link, money, News, RESULT, useApp, useBusy, useLoad, view} from "./ui.tsx";
import {Candidates, Countdown, LiveStates, StateMap, StatsBar, Why} from "./election.tsx";
import {Trade} from "./trade.tsx";
import {object, read, scan, write} from "./wallet.ts";

export function Home() {
  const {events, news, mode} = useApp(), [cat, setCat] = useState("All"), [q, setQ] = useState(""), [sort, setSort] = useState("top");
  const all = events.filter((e) => mode === "points" || e.markets.some((m) => m.chain));
  const vol = (e: (typeof all)[number]) => view(e, mode).volume;
  // State questions have their own section; a search still finds them.
  const list = all.filter((e) => (!e.state || q.trim() || sort === "done") && (sort === "done" ? !isOpen(e) : isOpen(e)) && (cat === "All" || e.category === cat) && `${e.title} ${e.markets.map((m) => m.label).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => sort === "soon" ? a.closesAt - b.closesAt : sort === "new" ? b.createdAt - a.createdAt : sort === "done" ? b.closesAt - a.closesAt : vol(b) - vol(a));
  const plain = cat === "All" && !q && sort === "top";
  const explore = () => { const t = document.getElementById("markets"); t?.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}); };
  return <>
    {plain && <><div className="first"><section className="hero">
      <div className="rock"><img src="/rock.webp" alt="Zuma Rock, with two Nigerian flags" width="1500" height="533" fetchPriority="high" /></div>
      <div className="say"><p>Nigeria 2027 presidential election</p><h1>Predict. Stake. <em>Win.</em></h1>
        <p>Back your candidate{all.some((e) => e.state) && " in any state"} and {mode === "usdc" ? "earn" : "win points"} if your prediction is correct.</p>
        <button className="btn" onClick={explore}>Explore markets →</button></div>
    </section><Countdown /></div>
    <StatsBar /><div className="three"><Candidates /><StateMap /><LiveStates /></div><Why /></>}
    <nav className="cats" id="markets" aria-label="Subjects">{["All", ...CATEGORIES].map((c) => <button key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>{c}</button>)}</nav>
    <div className="find"><input type="search" placeholder="Search questions" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search questions" />
      <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Order"><option value="top">Most traded</option><option value="new">Newest</option><option value="soon">Closing soon</option><option value="done">Finished</option></select></div>
    {list.length ? <div className="cards">{list.map((e) => <Card key={e.id} e={e} />)}</div> : <p className="empty">{all.length ? "Nothing here yet." : "The first questions are coming soon."}</p>}
    {plain && news.length > 0 && <section><header className="h"><h2>Nigerian news</h2><Link to="/news">See all</Link></header><News list={news.slice(0, 4)} /></section>}
  </>;
}

export function NewsPage() {
  const {events, mode} = useApp(), {d, err} = useLoad(() => api<{news: Parameters<typeof News>[0]["list"]}>("news"), [], 120_000), [cat, setCat] = useState("All");
  const moves = events.filter((e) => isOpen(e) && (mode === "points" || e.markets.some((m) => m.chain))).flatMap((e) => view(e, mode).ms.map((x) => ({...x, e}))).filter((x) => Math.abs(x.change) >= 0.01).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const one = moves.filter((x, i) => moves.findIndex((y) => y.e.id === x.e.id) === i).slice(0, 6), list = d?.news.filter((n) => cat === "All" || n.category === cat) ?? [];
  return <><h1>News</h1><p className="sub">Nigerian headlines, next to what people think will happen.</p>
    {one.length > 0 && <section><h2>Moving today</h2><ul className="moves">{one.map(({e, m, p, change}) => <li key={e.id}><Link to={`/q/${e.id}`}><span>{e.icon || "🗳️"} {e.title}{m.label && <small>{m.label}</small>}</span><b>{pct(p)}</b><Change v={change} /></Link></li>)}</ul></section>}
    <section><h2>Headlines</h2><nav className="cats" aria-label="Subjects">{["All", ...CATEGORIES].map((c) => <button key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>{c}</button>)}</nav>
      {err ? <p className="empty">{err}</p> : !d ? <p className="empty">Loading…</p> : list.length ? <News list={list} /> : <p className="empty">No headlines here yet. New ones come in every few minutes.</p>}</section></>;
}

/** On a phone the ticket sits above the answers. */
const toTicket = () => { if (innerWidth <= 860) document.querySelector(".ticket")?.scrollIntoView({block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}); };
export function Question({id}: {id: number}) {
  const {mode, config, reload, toast, wallet, ask, me, setMe} = useApp(), q = new URLSearchParams(location.search), [range, setRange] = useState("all");
  const [pick, setPick] = useState(Number(q.get("m")) || 0), [side, setSide] = useState(q.get("side") !== "no"), [busy, run] = useBusy();
  const {d, err, load} = useLoad(() => api<EventPage>(`event/${id}?range=${range}&real=${mode === "usdc" ? 1 : 0}`), [id, range, mode], 15_000);
  // Points paid out while the page was open.
  useEffect(() => { if (d?.event.done && me) void api<Me>("me").then(setMe, () => {}); }, [d?.event.done]);
  if (!d) return <p className="empty">{err || "Loading…"}</p>;
  const e = d.event, v = view(e, mode), m = e.markets.find((x) => x.id === pick) ?? v.top[0]!.m, open = isOpen(e);
  const lines = (e.multi ? v.top.slice(0, 4) : v.ms).map((x) => ({id: x.m.id, name: x.m.label || "Yes", now: x.p, color: COLORS[e.markets.indexOf(x.m) % COLORS.length]!, pts: d.history.filter((h) => h.m === x.m.id)}));
  const refresh = () => { void load(); void reload(); }, hours = Math.floor(Date.now() / 1000);
  const objectable = mode === "usdc" ? e.markets.filter((x) => x.chain && x.chain.proposed && x.chain.round === 0 && x.chain.readyAt > hours) : [];
  return <div className="q">
    <header className="qh"><span className="ico">{e.icon || "🗳️"}</span><div><p className="tag">{e.category}</p><h1>{e.title}</h1><p className="mute">{money(mode, v.volume)} traded · {open ? `closes ${date(e.closesAt, true)}` : e.done ? "finished" : "closed, waiting for the result"}</p></div>
      <button className="btn line" onClick={() => { const data = {title: e.title, url: `${location.origin}/q/${e.id}`}; if (navigator.share) void navigator.share(data).catch(() => {}); else void navigator.clipboard.writeText(data.url).then(() => toast("Link copied.")); }}>Share</button></header>
    <div className="qm">
      {!e.multi && <p className="chance">{pct(v.ms[0]!.p)} <small>chance of Yes</small> <Change v={v.ms[0]!.change} /></p>}
      <Chart lines={lines} from={range === "all" ? e.createdAt : hours - {"1d": 1, "1w": 7, "1m": 30}[range]! * 86400} />
      <nav className="cats small" aria-label="Time">{[["1d", "1 day"], ["1w", "1 week"], ["1m", "1 month"], ["all", "All"]].map(([k, t]) => <button key={k} className={k === range ? "on" : ""} onClick={() => setRange(k!)}>{t}</button>)}</nav>
      {e.multi && <ul className="answers">{v.top.map(({m: x, p, change, volume}) => <li key={x.id} className={x.id === m.id ? "on" : ""}><button className="name" onClick={() => setPick(x.id)}><b>{x.label}</b><small>{money(mode, volume)}</small></button><span className="n">{e.done ? RESULT[x.result] : pct(p)}<Change v={e.done ? 0 : change} /></span>
        {open && <><button className={`mini yes ${x.id === m.id && side ? "on" : ""}`} onClick={() => { setPick(x.id); setSide(true); toTicket(); }}>Yes</button><button className={`mini no ${x.id === m.id && !side ? "on" : ""}`} onClick={() => { setPick(x.id); setSide(false); toTicket(); }}>No</button></>}</li>)}</ul>}
      {e.done && !e.multi && <p className="done">Result: {RESULT[e.markets[0]!.result]}</p>}
      {objectable.length > 0 && <div className="note"><b>The approvers gave a result: {objectable.map((x) => `${x.label} ${RESULT[x.chain!.proposed]}`).join(", ").trim()}</b><p>It becomes final {date(objectable[0]!.chain!.readyAt, true)}. If you think it is wrong you can object with a deposit. You get the deposit back if the result changes.</p>
        {objectable.map((x) => <button key={x.id} className="btn line" disabled={!!busy} onClick={() => wallet ? run("Check your wallet…", async () => { await object(config.chainId, config.contract, x.chain!.id); toast("Your objection is in. The approvers will decide again."); refresh(); }) : ask("wallet")}>{busy || `Object${x.label ? ` to ${x.label}` : ""}`}</button>)}</div>}
      <section><h2>Rules</h2><p className="rules">{e.rules}</p><p className="mute">Result comes from: {e.source}</p>
        {mode === "usdc" && <p className="mute"><a href={`${scan(config.chainId)}/address/${config.contract}`} target="_blank" rel="noopener noreferrer">See the contract that holds the money</a></p>}</section>
      {d.news.length > 0 && <section><h2>Related news</h2><News list={d.news} tie={false} /></section>}
      {mode === "points" && d.trades.length > 0 && <section><h2>Latest trades</h2><ul className="trades">{d.trades.map((t) => <li key={t.id}><b>{t.name}</b> {t.buy ? "bought" : "sold"} <span className={t.yes ? "up" : "down"}>{t.yes ? "Yes" : "No"}</span> {e.multi && e.markets.find((x) => x.id === t.market)?.label} for {pts(t.amount)} pts <small>{ago(t.at)}</small></li>)}</ul></section>}
    </div>
    <Trade e={e} m={m} side={side} setSide={setSide} after={refresh} />
  </div>;
}

export function Portfolio() {
  const {me, setMe, events, mode, config, ask, wallet, toast} = useApp(), [busy, run] = useBusy();
  const chained = events.flatMap((e) => e.markets.filter((m) => m.chain).map((m) => ({e, m})));
  const real = useLoad(async () => {
    if (mode !== "usdc" || !wallet) return null;
    const [sh, back] = await Promise.all([chained.length ? read<[bigint, bigint][]>(config.chainId, config.contract, "getShares", [wallet, chained.map((x) => BigInt(x.m.chain!.id))]) : [], read<bigint>(config.chainId, config.contract, "refunds", [wallet])]);
    return {rows: chained.map((x, i) => ({...x, yes: Number(sh[i]![0]), no: Number(sh[i]![1])})).filter((x) => x.yes || x.no), back};
  }, [mode, wallet, chained.length], 30_000);
  const row = ({e, m, yes, no, p, extra}: {e: (typeof events)[number]; m: (typeof chained)[number]["m"]; yes: number; no: number; p: number; extra?: string}) => <li key={m.id}><Link to={`/q/${e.id}?m=${m.id}`}><span><b>{e.title}</b><small>{[m.label, yes > 0 && `${pts(yes)} Yes`, no > 0 && `${pts(no)} No`, extra].filter(Boolean).join(" · ")}</small></span><b>{money(mode, yes * p + no * (1 - p))}</b></Link></li>;

  if (mode === "usdc") {
    const wins = real.d?.rows.filter((x) => { const r = x.m.chain!.result; return r === 3 || (r === 1 && x.yes) || (r === 2 && x.no); }) ?? [];
    return <><h1>Portfolio</h1>{!wallet ? <p className="empty">Connect a wallet to see your shares.<br /><button className="btn main" onClick={() => ask("wallet")}>Connect wallet</button></p> : !real.d ? <p className="empty">{real.err || "Loading…"}</p> : <>
      {wins.length > 0 && <div className="note"><b>You have winnings to collect.</b><button className="btn main" disabled={!!busy} onClick={() => run("Check your wallet…", async () => { await write(config.chainId, config.contract, "claim", [wins.map((x) => BigInt(x.m.chain!.id))]); toast("Paid to your wallet."); await real.load(); })}>{busy || "Collect"}</button></div>}
      {real.d.back > 0n && <div className="note"><b>{usd(Number(real.d.back))} from an objection is ready.</b><button className="btn main" disabled={!!busy} onClick={() => run("Check your wallet…", async () => { await write(config.chainId, config.contract, "takeRefund", []); toast("Paid to your wallet."); await real.load(); })}>{busy || "Take it back"}</button></div>}
      {real.d.rows.length ? <ul className="list">{real.d.rows.map((x) => row({...x, p: x.m.chain!.result === 1 ? 1 : x.m.chain!.result === 2 ? 0 : x.m.cp!}))}</ul> : <p className="empty">No shares yet.</p>}</>}</>;
  }
  if (!me) return <><h1>Portfolio</h1><p className="empty">Join free to start.<br /><button className="btn main" onClick={() => ask("join")}>Get {config.start.toLocaleString("en")} free points</button></p></>;
  const mine = me.positions.flatMap((x) => { const e = events.find((y) => y.markets.some((m) => m.id === x.market)), m = e?.markets.find((y) => y.id === x.market); return e && m ? [{...x, e, m}] : []; });
  const held = mine.filter((x) => x.yes || x.no), past = mine.filter((x) => !x.yes && !x.no), worth = held.reduce((a, x) => a + x.yes * x.m.p + x.no * (1 - x.m.p), 0);
  const today = Math.floor((Date.now() / 1000 + 3600) / 86400) * 86400 - 3600, can = me.dailyAt < today;
  return <><h1>{me.name}</h1><dl className="tiles"><div><dt>Free to use</dt><dd>{pts(me.balance)}</dd></div><div><dt>In questions</dt><dd>{pts(worth)}</dd></div><div><dt>Total points</dt><dd>{pts(me.balance + worth)}</dd></div></dl>
    <button className="btn main" disabled={!can || !!busy} onClick={() => run("…", async () => { setMe(await api<Me>("daily", {})); toast(`+${config.daily} points. See you tomorrow.`); })}>{can ? `Take today's ${config.daily} points` : "Today's points taken. Come back tomorrow"}</button>
    <h2>Open</h2>{held.length ? <ul className="list">{held.map((x) => row({...x, p: x.m.p, extra: `paid ${pts(x.spent)}`}))}</ul> : <p className="empty">Nothing open. <Link to="/">Pick a question</Link></p>}
    {past.length > 0 && <><h2>Finished</h2><ul className="list">{past.map((x) => <li key={x.market}><Link to={`/q/${x.e.id}`}><span><b>{x.e.title}</b><small>{x.m.label}</small></span><b className={x.got >= x.spent ? "up" : "down"}>{x.got >= x.spent ? "+" : "−"}{pts(Math.abs(x.got - x.spent))}</b></Link></li>)}</ul></>}
    <p className="mute">Your account lives on this device. Clearing the browser's data removes it.</p></>;
}

export function Leaders() {
  const {d, err} = useLoad(() => api<{leaders: {name: string; profit: number; questions: number}[]}>("leaders"), [], 60_000), {me} = useApp();
  return <><h1>Leaderboard</h1><p className="sub">Points won or lost, without the free ones we gave.</p>
    {!d ? <p className="empty">{err || "Loading…"}</p> : d.leaders.length ? <ol className="rank">{d.leaders.map((l, i) => <li key={l.name} className={l.name === me?.name ? "on" : ""}><em>{i + 1}</em><span><b>{l.name}</b><small>{l.questions} {l.questions === 1 ? "answer" : "answers"} traded</small></span><b className={l.profit >= 0 ? "up" : "down"}>{l.profit >= 0 ? "+" : "−"}{pts(Math.abs(l.profit))}</b></li>)}</ol> : <p className="empty">Nobody has traded yet. Be the first.</p>}</>;
}

export function How() {
  const {config} = useApp();
  return <article className="text"><h1>How it works</h1>
    <h2>The price is the chance</h2><p>Each question has Yes and No shares. If Yes costs 70, people think there is about a 70% chance. When people buy Yes, its price goes up and No goes down.</p>
    <h2>If you are right</h2><p>Every share of the right answer pays {config.real ? "1 USDC (or 1 point)" : "1 point"}. Shares of the wrong answer pay nothing. You can sell before a question closes.</p>
    <h2>Free points</h2><p>You start with {config.start.toLocaleString("en")} points and can take {config.daily} more each day. Points are for fun and the leaderboard. They have no money value and can't be cashed out.</p>
    {config.real && <><h2>USDC on Base</h2><p>A smart contract holds the money, not us. One Yes and one No share are always backed by exactly 1 USDC. Nobody, including our team, can withdraw users' money. You can lose everything you put into a question. You must be 18 or older.</p>
      <h2>Fees</h2><p>There is one fee, paid when you buy or sell: shares × rate × price × (1 − price). It is highest at 50% and close to zero near 0% or 100%. There is no fee on winnings. Each question keeps the rate it opened with, and the ticket shows the exact fee before you trade.</p></>}
    <h2>Who opens questions</h2><p>Only our team and people we choose. Each question's rules and the source of the result are written before trading starts and can't be changed.</p>
    <h2>How a result is decided</h2><p>Trading stops first. Then our approvers check the source named in the rules, and more than one of them has to agree. If a question can't be decided fairly it is void and each share pays half.{config.real && " For USDC, two approvers must agree, then anyone has 24 hours to object with a deposit before winners collect. If there is no result 30 days after closing, anyone can void the question."}</p>
    <h2>Not a poll</h2><p>These numbers come from people trading. They are not an opinion poll and not an official result. We are not connected to INEC or any party.</p></article>;
}
