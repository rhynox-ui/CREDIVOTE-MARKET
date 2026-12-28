import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {CATEGORIES, type Act, type EventView, type Leader, type Profile} from "../shared/types.ts";
import {ago, api, date, pct, pts, store, usd, type EventPage, type Me} from "./api.ts";
import {Ico, Credits, Face, hasFaces, Card, Change, Chart, COLORS, isOpen, Link, money, Name, News, RESULT, Star, useApp, useBusy, useLoad, view} from "./ui.tsx";
import {PICS} from "../shared/pics.ts";
import {ElectionHome, StatsBar, VoteNav} from "./election.tsx";
import {Deck} from "./hero.tsx";
import {Trade} from "./trade.tsx";
import {collectUsdc, object, read, SCAN, write} from "./wallet.ts";

/** A subject picked in the menu: /?s=Politics */
const subject = () => { const s = new URLSearchParams(location.search).get("s") ?? ""; return [...CATEGORIES, "Saved"].includes(s) ? s : "All"; };
const TABS = [["top", "Trending"], ["move", "Moving"], ["new", "New"], ["soon", "Ending soon"]] as const;
type Tab = (typeof TABS)[number][0];
const WEEK = "Ends this week";
export function Home() {
  const {events, news, mode, saved, config, me, ask} = useApp(), [cat, setCat] = useState(subject), [q, setQ] = useState(""), [tab, setTab] = useState<Tab>("top"), [done, setDone] = useState(false), [topic, setTopic] = useState(""), [tools, setTools] = useState(false), [show, setShow] = useState(12);
  useEffect(() => { const f = () => { setCat(subject()); setTab("top"); setTopic(""); setTimeout(() => subject() === "All" ? document.getElementById("markets")?.scrollIntoView() : scrollTo(0, 0)); }; addEventListener("cv-cat", f); if (location.search.includes("s=")) f(); return () => removeEventListener("cv-cat", f); }, []);
  useEffect(() => setShow(12), [cat, q, tab, done, topic]);
  const row = useRef<HTMLElement>(null);
  useEffect(() => { const b = row.current?.querySelector<HTMLElement>(".on"); if (b) row.current!.scrollTo({left: b.offsetLeft - 60}); }, [cat, tab]);
  const all = events.filter((e) => mode === "points" || e.markets.some((m) => m.chain)), word = q.trim().toLowerCase();
  const vol = (e: EventView) => view(e, mode).volume, moved = (e: EventView) => Math.max(...view(e, mode).ms.map((x) => Math.abs(x.change)));
  // The 37 state questions are on the elections page; a search still finds them.
  const base = all.filter((e) => (!e.state || word || done || cat === "Saved" || topic === "Saved") && (isOpen(e) !== done || ((cat === "Saved" || topic === "Saved") && !done)));
  const inCat = (e: EventView) => cat === "All" || (cat === "Saved" ? saved.includes(e.id) : e.category === cat), week = (e: EventView) => isOpen(e) && e.closesAt * 1000 < Date.now() + 7 * 86400_000;
  const words = (e: EventView) => e.keywords.split(",").map((k) => k.trim()).filter(Boolean), on = (e: EventView, t: string) => !t || (t === WEEK ? week(e) : t === "Saved" ? saved.includes(e.id) : words(e).some((k) => k.toLowerCase() === t.toLowerCase()));
  // The buttons under the title: what the questions on show are about, the most traded first.
  const here = base.filter(inCat), hot = new Map<string, {name: string; n: number; vol: number}>();
  for (const e of here) for (const k of words(e)) { const x = hot.get(k.toLowerCase()) ?? {name: k[0]!.toUpperCase() + k.slice(1), n: 0, vol: 0}; x.n++; x.vol += vol(e); hot.set(k.toLowerCase(), x); }
  const topics = ["", ...(here.some(week) ? [WEEK] : []), ...[...hot.values()].filter((x) => x.n < here.length || here.length === 1).sort((a, b) => b.n - a.n || b.vol - a.vol).slice(0, 10).map((x) => x.name), ...(cat === "All" ? ["Saved"] : [])];
  const list = base.filter((e) => inCat(e) && on(e, topic) && (tab !== "move" || moved(e) >= 0.01) && `${e.title} ${e.markets.map((m) => m.label).join(" ")}`.toLowerCase().includes(word))
    .sort((a, b) => done ? b.closesAt - a.closesAt : tab === "soon" ? a.closesAt - b.closesAt : tab === "new" ? b.createdAt - a.createdAt : tab === "move" ? moved(b) - moved(a) : vol(b) - vol(a));
  const plain = cat === "All" && !word && !done && !topic && tab === "top", head = cat === "All" && tab === "top", stories = cat === "All" ? news : news.filter((n) => n.category === cat);
  // On the first view the random ones get their own section, so they are not listed twice.
  const random = plain ? list.filter((e) => e.category === "Random") : [], main = plain && random.length < list.length ? list.filter((e) => e.category !== "Random") : list, extra = main === list ? [] : random;
  const pick = (k: Tab, c: string) => { setTab(k); setCat(c); setTopic(""); setDone(false); scrollTo(0, 0); };
  const only = config.focus !== "all";
  if (only && cat !== "Saved") return <ElectionHome />;
  return <>
    <h1 className="hide">Credivote Market</h1>
    {only ? <VoteNav /> : <nav className="sub-top" ref={row} aria-label="Lists">{TABS.map(([k, t]) => <button key={k} aria-pressed={k === tab && cat === "All"} className={k === tab && cat === "All" ? "on" : ""} onClick={() => pick(k, "All")}>{t}</button>)}<Link to="/elections">Elections</Link>{CATEGORIES.map((c) => <button key={c} aria-pressed={c === cat} className={c === cat ? "on" : ""} onClick={() => pick("top", c)}>{c}</button>)}</nav>}
    {head && !word && !done && <Deck />}
    {!all.length ? <div className="note" id="markets"><b>The first questions open soon.</b><p>Set up your account now and you start with {config.start.toLocaleString("en")} free points.</p><span className="chips">{!me && <button className="go-in" onClick={() => ask("wallet")}>Connect wallet</button>}<Link to="/docs/start" className="btn line">Read how it works</Link></span></div> : <section className="market" id="markets">
      <header className="h"><h2>{done ? "Finished" : cat !== "All" ? cat : tab === "top" ? "All markets" : tab === "move" ? "Moving today" : tab === "new" ? "Newest" : "Ending soon"}</h2><button className={`tool ${tools ? "on" : ""}`} aria-label="Filter" aria-expanded={tools} onClick={() => { setTools(!tools); if (tools) { setQ(""); setDone(false); } }}><svg viewBox="0 0 24 24" width="25" height="25" aria-hidden="true"><path d="M3 8h9m6 0h3M3 16h3m6 0h9M15 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM9 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" /></svg></button></header>
      {tools && <div className="find"><input type="search" placeholder="Search questions" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search questions" /><select value={done ? "done" : "open"} onChange={(e) => setDone(e.target.value === "done")} aria-label="Show"><option value="open">Open</option><option value="done">Finished</option></select></div>}
      {topics.length > 1 && <nav className="cats" aria-label="Topics">{topics.map((t) => <button key={t} aria-pressed={t === topic} className={t === topic ? "on" : ""} onClick={() => setTopic(t)}>{t || "All"}</button>)}</nav>}
      {main.length ? <div className="cards">{main.slice(0, show).map((e) => <Card key={e.id} e={e} />)}</div> : <p className="empty">{cat === "Saved" || topic === "Saved" ? "Nothing saved yet. Tap the ribbon on a question to keep it here." : tab === "move" ? "No chance has moved today yet." : cat !== "All" ? `No open questions about ${cat === "Random" ? "random things" : cat.toLowerCase()} yet. New ones are added often.` : "Nothing here yet."}</p>}
      {main.length > show && <button className="btn line wide" onClick={() => setShow(show + 24)}>Show more</button>}</section>}
    {extra.length > 0 && <section><header className="h"><h2>Random</h2>{extra.length > 6 && <Link to="/?s=Random">See all {extra.length}</Link>}</header><div className="cards">{extra.slice(0, 6).map((e) => <Card key={e.id} e={e} />)}</div></section>}
    {(plain || (cat !== "All" && !word && !done && !topic)) && stories.length > 0 && <section><header className="h"><h2>{cat === "All" ? "What's happening in Nigeria" : `${cat} news`}</h2><Link to="/news">See all</Link></header><News lead list={stories.slice(0, 5)} /></section>}
  </>;
}

export function NewsPage() {
  const {events, mode} = useApp(), {d, err} = useLoad(() => api<{news: Parameters<typeof News>[0]["list"]}>("news"), [], 120_000), [cat, setCat] = useState("All"), [show, setShow] = useState(20);
  const moves = events.filter((e) => isOpen(e) && (mode === "points" || e.markets.some((m) => m.chain))).flatMap((e) => view(e, mode).ms.map((x) => ({...x, e}))).filter((x) => Math.abs(x.change) >= 0.01).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const one = moves.filter((x, i) => moves.findIndex((y) => y.e.id === x.e.id) === i).slice(0, 6), list = d?.news.filter((n) => cat === "All" || n.category === cat) ?? [];
  const only = useApp().config.focus !== "all";
  return <><h1>{only ? "Election news" : "News"}</h1><p className="sub">{only ? "Headlines about the 2027 elections from Nigerian publishers." : "Nigerian headlines and crypto news, next to what people think will happen."}</p>
    {one.length > 0 && <section><h2>Moving today</h2><ul className="moves">{one.map(({e, m, p, change}) => <li key={e.id}><Link to={`/q/${e.id}`}><span>{e.icon || "🗳️"} {e.title}{m.label && <small>{m.label}</small>}</span><b>{pct(p)}</b><Change v={change} /></Link></li>)}</ul></section>}
    <section><h2>Headlines</h2>{!only && <nav className="cats" aria-label="Subjects">{["All", ...CATEGORIES.filter((c) => d?.news.some((n) => n.category === c))].map((c) => <button key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>{c}</button>)}</nav>}
      {err ? <p className="empty">{err}</p> : !d ? <p className="empty">Loading…</p> : list.length ? <><News lead list={list.slice(0, show)} />{list.length > show && <button className="btn line wide" onClick={() => setShow(show + 20)}>Show more</button>}</> : <p className="empty">No headlines here yet. New ones come in every few minutes.</p>}</section></>;
}

/** Where the question is on its way to a result. */
function Steps({e, real}: {e: EventView; real: boolean}) {
  const now = Date.now() / 1000, c = real ? e.markets.map((m) => m.chain).filter((x) => x !== null) : [], closed = e.done || e.closesAt <= now;
  const given = e.done || (c.length > 0 && c.every((x) => x.proposed)), final = e.done || (c.length > 0 && c.every((x) => x.result)), again = c.some((x) => x.round === 1 && !x.result);
  const steps: [string, string, boolean][] = [["Trading", closed ? "Closed" : `Closes ${date(e.closesAt, true)}`, closed], ["Result checked", given ? "The result was given" : again ? "Someone objected, so it is being decided again" : e.due > now ? `Expected by ${date(e.due)}` : closed ? "We are checking the source" : "After trading closes", given],
    ...(real ? [["Time to object", final ? "Over" : given ? `Until ${date(Math.max(...c.map((x) => x.readyAt)), true)}` : "24 hours after the result", final] as [string, string, boolean]] : []), ["Paid out", final ? real ? "Winners can collect in Portfolio" : "Winners have been paid" : "Right answers pay 1 each", final]];
  const at = steps.findIndex((x) => !x[2]);
  return <ol className="steps">{steps.map(([t, s, done], i) => <li key={t} className={done ? "done" : i === at ? "now" : ""}><b>{t}</b><small>{s}</small></li>)}</ol>;
}

export function Trades({list, event = false}: {list: Act[]; event?: boolean}) {
  return <ul className="trades">{list.map((t) => <li key={t.id}><span><Name id={t.userId} name={t.name} /> {t.buy ? "bought" : "sold"} <b className={t.yes ? "up" : "down"}>{t.yes ? "Yes" : "No"}</b>{t.label && ` ${t.label}`} for {pts(t.amount)} pts</span> <small>{ago(t.at)}</small>
    {event && <Link to={`/q/${t.event}`} className="on">{t.icon || "🗳️"} {t.title}</Link>}</li>)}</ul>;
}

/** Comments, the biggest holders and the latest trades. */
function Talk({d, m}: {d: EventPage; m: EventView["markets"][number]}) {
  const {me, ask, toast} = useApp(), [tab, setTab] = useState("talk"), [text, setText] = useState(""), [busy, run] = useBusy(), [own, setOwn] = useState<EventPage["comments"] | null>(null);
  useEffect(() => setOwn(null), [d]);
  const list = own ?? d.comments, label = (id: number | null) => d.event.markets.find((x) => x.id === id)?.label ?? "", staff = !!me?.staff && !!store.get("cv.staff");
  const side = (s: "yes" | "no") => d.holders.filter((h) => h.market === m.id && h.side === s);
  return <section><nav className="tabs talk" aria-label="More">{[["talk", `Comments${list.length ? ` (${list.length}${list.length === 60 ? "+" : ""})` : ""}`], ["top", "Top holders"], ["trades", "Trades"]].map(([k, t]) => <button key={k} className={k === tab ? "on" : ""} onClick={() => setTab(k!)}>{t}</button>)}</nav>
    {tab === "talk" ? <>
      <form className="say" onSubmit={(e) => { e.preventDefault(); if (!me) return ask("wallet"); void run("Sending…", async () => { setOwn((await api<{comments: EventPage["comments"]}>("comment", {event: d.event.id, text})).comments); setText(""); }); }}>
        <textarea rows={2} maxLength={500} placeholder="What do you think, and why?" aria-label="Your comment" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn main" disabled={!!busy || (!!me && !text.trim())}>{busy || (me ? "Post" : "Sign in to comment")}</button></form>
      <p className="mute">Be respectful. Links and wallet addresses are blocked. Our team never asks for money or your recovery phrase.</p>
      {list.length ? <ul className="talks">{list.map((c) => <li key={c.id}><p><Name id={c.userId} name={c.name} />{(c.yes > 0 || c.no > 0) && <span className={`hold ${c.yes >= c.no ? "yes" : "no"}`}>{pts(Math.max(c.yes, c.no))} {c.yes >= c.no ? "Yes" : "No"}{label(c.market) && ` ${label(c.market)}`}</span>}<small>{ago(c.at)}</small></p><p className="rules">{c.text}</p>
        {(c.userId === me?.id || staff) && <button className="copy" disabled={!!busy} onClick={() => confirm("Remove this comment?") && run("…", async () => { await api(c.userId === me?.id ? "comment/delete" : "staff/comment", {id: c.id}); setOwn(list.filter((x) => x.id !== c.id)); toast("Removed."); })}>Remove</button>}</li>)}</ul> : <p className="empty">No comments yet. Say something first.</p>}</>
    : tab === "top" ? <>{m.label && <p className="mute">{m.label}</p>}<div className="two tops">{(["yes", "no"] as const).map((s) => <div key={s}><h3 className={s === "yes" ? "up" : "down"}>{s === "yes" ? "Yes" : "No"}</h3>{side(s).length ? <ol>{side(s).map((h) => <li key={h.userId}><Name id={h.userId} name={h.name} /><b>{pts(h.shares)}</b></li>)}</ol> : <p className="mute">Nobody holds this side.</p>}</div>)}</div><p className="mute">Shares held with free points.</p></>
    : d.trades.length ? <Trades list={d.trades} /> : <p className="empty">No trades yet.</p>}</section>;
}

/** On a phone the ticket sits above the answers. */
const toTicket = () => { if (innerWidth <= 860) document.querySelector(".ticket")?.scrollIntoView({block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}); };
export function Question({id}: {id: number}) {
  const {faces, addFaces, mode, config, reload, toast, wallet, ask, me, setMe, events} = useApp(), q = new URLSearchParams(location.search), [range, setRange] = useState("all");
  const [pick, setPick] = useState(Number(q.get("m")) || 0), [side, setSide] = useState(q.get("side") !== "no"), [busy, run] = useBusy();
  const {d, err, load} = useLoad(() => api<EventPage>(`event/${id}?range=${range}&real=${mode === "usdc" ? 1 : 0}`), [id, range, mode], 15_000);
  useLayoutEffect(() => { if (d?.faces) addFaces(d.faces); }, [d?.faces]);
  useEffect(() => { if (d) document.title = `${d.event.title} | Credivote Market`; }, [d?.event.title]);
  // Points paid out while the page was open.
  useEffect(() => { if (d?.event.done && me) void api<Me>("me").then(setMe, () => {}); }, [d?.event.done]);
  if (!d) return <p className="empty">{err || "Loading…"}</p>;
  const e = d.event, v = view(e, mode), pics = hasFaces(e, faces), m = e.markets.find((x) => x.id === pick) ?? v.top[0]!.m, open = isOpen(e);
  const lines = (e.multi ? v.top.slice(0, 4) : v.ms).map((x) => ({id: x.m.id, name: x.m.label || "Yes", now: x.p, color: COLORS[e.markets.indexOf(x.m) % COLORS.length]!, pts: d.history.filter((h) => h.m === x.m.id)}));
  const refresh = () => { void load(); void reload(); }, hours = Math.floor(Date.now() / 1000);
  const near = events.filter((x) => x.id !== e.id && isOpen(x) && x.category === e.category && (mode === "points" || x.markets.some((y) => y.chain))).sort((a, b) => +(!!b.state === !!e.state) - +(!!a.state === !!e.state) || view(b, mode).volume - view(a, mode).volume).slice(0, 4);
  const objectable = mode === "usdc" ? e.markets.filter((x) => x.chain && x.chain.proposed && x.chain.round === 0 && x.chain.readyAt > hours) : [];
  return <div className="q">
    <header className="qh">{e.image ? <img className="qpic" src={e.image} alt="" referrerPolicy="no-referrer" onError={(x) => { x.currentTarget.hidden = true; }} /> : <Ico e={e} />}<div><p className="tag">{e.category}</p><h1>{e.title}</h1><p className="mute">{money(mode, v.volume)} traded · {open ? `closes ${date(e.closesAt, true)}` : e.done ? "finished" : "closed, waiting for the result"}</p></div>
      <Star id={e.id} /><button className="btn line" onClick={() => { const data = {title: e.title, url: `${location.origin}/q/${e.id}`}; if (navigator.share) void navigator.share(data).catch(() => {}); else void navigator.clipboard.writeText(data.url).then(() => toast("Link copied.")); }}>Share</button></header>
    <div className="qm">
      {!e.multi && <p className="chance">{pct(v.ms[0]!.p)} <small>chance of Yes</small> <Change v={v.ms[0]!.change} /></p>}
      <Chart lines={lines} from={range === "all" ? e.createdAt : hours - {"1d": 1, "1w": 7, "1m": 30}[range]! * 86400} />
      <nav className="cats small" aria-label="Time">{[["1d", "1 day"], ["1w", "1 week"], ["1m", "1 month"], ["all", "All"]].map(([k, t]) => <button key={k} className={k === range ? "on" : ""} onClick={() => setRange(k!)}>{t}</button>)}</nav>
      {e.multi && <ul className="answers">{v.top.map(({m: x, p, change, volume}) => <li key={x.id} className={x.id === m.id ? "on" : ""}><button className="name" onClick={() => setPick(x.id)}>{pics && <Face label={x.label} />}<span><b>{x.label}</b><small>{money(mode, volume)}</small></span></button><span className="n">{e.done ? RESULT[x.result] : pct(p)}<Change v={e.done ? 0 : change} /></span>
        {open && <><button className={`mini yes ${x.id === m.id && side ? "on" : ""}`} onClick={() => { setPick(x.id); setSide(true); toTicket(); }}>Yes</button><button className={`mini no ${x.id === m.id && !side ? "on" : ""}`} onClick={() => { setPick(x.id); setSide(false); toTicket(); }}>No</button></>}</li>)}</ul>}
      {pics && <Credits labels={e.markets.map((x) => x.label)} />}{PICS[e.image] && <p className="mute credits">Picture by <a href={PICS[e.image]![1]} target="_blank" rel="noopener noreferrer">{PICS[e.image]![0]}</a></p>}
      {e.done && !e.multi && <p className="done">Result: {RESULT[e.markets[0]!.result]}</p>}
      {objectable.length > 0 && <div className="note"><b>The result given: {objectable.map((x) => `${x.label} ${RESULT[x.chain!.proposed]}`).join(", ").trim()}</b><p>It becomes final {date(objectable[0]!.chain!.readyAt, true)}. If you think it is wrong you can object with a deposit. You get the deposit back if the result changes.</p>
        {objectable.map((x) => <button key={x.id} className="btn line" disabled={!!busy} onClick={() => wallet ? run("Check your wallet…", async () => { await object(config.chainId, config.contract, x.chain!.id); toast("Your objection is in. The question will be decided again."); refresh(); }) : ask("wallet")}>{busy || `Object${x.label ? ` to ${x.label}` : ""}`}</button>)}</div>}
      <section><h2>Result</h2><Steps e={e} real={mode === "usdc"} /></section>
      <section><h2>Rules</h2><p className="rules">{e.rules}</p><p className="mute">Result comes from: {e.source}</p>
        {mode === "usdc" && <p className="mute"><a href={`${SCAN}/address/${config.contract}`} target="_blank" rel="noopener noreferrer">See the contract on Basescan</a></p>}</section>
      {d.news.length > 0 && <section><h2>Related news</h2><News list={d.news} tie={false} /></section>}
      <Talk d={d} m={m} />
      {near.length > 0 && <section><h2>Related questions</h2><div className="cards">{near.map((x) => <Card key={x.id} e={x} />)}</div></section>}
    </div>
    <Trade e={e} m={m} side={side} setSide={setSide} after={refresh} />
  </div>;
}

export function Portfolio() {
  const {me, setMe, events: shown, mode, config, ask, wallet, toast} = useApp(), [busy, run] = useBusy(), [name, setName] = useState<string | null>(null);
  // Older questions than the home page carries.
  const more = useLoad(async () => (me ? (await api<{events: EventView[]}>("portfolio")).events : []), [me?.id, me?.positions.length], 60_000), events = [...shown, ...(more.d ?? []).filter((x) => !shown.some((y) => y.id === x.id))];
  const chained = events.flatMap((e) => e.markets.filter((m) => m.chain).map((m) => ({e, m})));
  const real = useLoad(async () => {
    if (mode !== "usdc" || !wallet) return null;
    const [sh, back] = await Promise.all([chained.length ? read<[bigint, bigint][]>(config.chainId, config.contract, "getShares", [wallet, chained.map((x) => BigInt(x.m.chain!.id))]) : [], read<bigint>(config.chainId, config.contract, "refunds", [wallet])]);
    return {rows: chained.map((x, i) => ({...x, yes: Number(sh[i]![0]), no: Number(sh[i]![1])})).filter((x) => x.yes || x.no), back};
  }, [mode, wallet, chained.length], 30_000);
  const row = ({e, m, yes, no, p, extra}: {e: EventView; m: (typeof chained)[number]["m"]; yes: number; no: number; p: number; extra?: string}) => <li key={m.id}><Link to={`/q/${e.id}?m=${m.id}`}><span><b>{e.title}</b><small>{[m.label, yes > 0 && `${pts(yes)} Yes`, no > 0 && `${pts(no)} No`, extra].filter(Boolean).join(" · ")}</small></span><b>{money(mode, yes * p + no * (1 - p))}</b></Link></li>;

  if (mode === "usdc") {
    const wins = real.d?.rows.filter((x) => { const r = x.m.chain!.result; return r === 3 || (r === 1 && x.yes) || (r === 2 && x.no); }) ?? [];
    return <><header className="h"><h1>Portfolio</h1>{wallet && <Link to="/wallet" className="btn line">Your wallet</Link>}</header>{!wallet ? <p className="empty">Connect a wallet to see your shares.<br /><button className="btn main" onClick={() => ask("wallet")}>Connect wallet</button></p> : !real.d ? <p className="empty">{real.err || "Loading…"}</p> : <>
      {wins.length > 0 && <div className="note"><b>You have winnings to collect.</b><button className="btn main" disabled={!!busy} onClick={() => run("Check your wallet…", async () => { await collectUsdc(config.chainId, config.contract, wins.map((x) => x.m.chain!.id)); toast("Paid to your wallet."); await real.load(); })}>{busy || "Collect"}</button></div>}
      {real.d.back > 0n && <div className="note"><b>{usd(Number(real.d.back))} from an objection is ready.</b><button className="btn main" disabled={!!busy} onClick={() => run("Check your wallet…", async () => { await write(config.chainId, config.contract, "takeRefund", []); toast("Paid to your wallet."); await real.load(); })}>{busy || "Take it back"}</button></div>}
      {real.d.rows.length ? <ul className="list">{real.d.rows.map((x) => row({...x, p: x.m.chain!.result === 1 ? 1 : x.m.chain!.result === 2 ? 0 : x.m.cp!}))}</ul> : <p className="empty">No shares yet.</p>}</>}</>;
  }
  if (!me) return <><h1>Portfolio</h1><p className="empty">Connect a wallet or join free to start with {config.start.toLocaleString("en")} points.<br /><button className="btn main" onClick={() => ask("wallet")}>Connect wallet</button> <button className="btn line" onClick={() => ask("join")}>Join free</button></p></>;
  const mine = me.positions.flatMap((x) => { const e = events.find((y) => y.markets.some((m) => m.id === x.market)), m = e?.markets.find((y) => y.id === x.market); return e && m ? [{...x, e, m}] : []; });
  const held = mine.filter((x) => x.yes || x.no), past = mine.filter((x) => !x.yes && !x.no), worth = held.reduce((a, x) => a + x.yes * x.m.p + x.no * (1 - x.m.p), 0);
  const today = Math.floor((Date.now() / 1000 + 3600) / 86400) * 86400 - 3600, can = me.dailyAt < today;
  return <><header className="h"><h1>{me.name}</h1><span className="chips"><button onClick={() => setName(name === null ? me.name : null)}>Change name</button><Link to={`/u/${me.id}`} className="btn line">Public profile</Link></span></header>
    {name !== null && <form className="note" onSubmit={(x) => { x.preventDefault(); void run("Saving…", async () => { setMe(await api<Me>("name", {name})); setName(null); toast("Name changed."); }); }}><label>Your name on the leaderboard<input autoFocus maxLength={20} value={name} onChange={(x) => setName(x.target.value)} /></label><button className="btn main" disabled={!!busy || name.trim().length < 3}>{busy || "Save"}</button></form>}
    {!me.wallet && <div className="note"><b>This account is only on this device.</b><p>Connect a wallet to keep it and open it on any phone.</p><button className="btn main" onClick={() => ask("wallet")}>Connect wallet</button></div>}
    <dl className="tiles"><div><dt>Free to use</dt><dd>{pts(me.balance)}</dd></div><div><dt>In questions</dt><dd>{pts(worth)}</dd></div><div><dt>Total points</dt><dd>{pts(me.balance + worth)}</dd></div></dl>
    <button className="btn main" disabled={!can || !!busy} onClick={() => run("…", async () => { setMe(await api<Me>("daily", {})); toast(`+${config.daily} points. See you tomorrow.`); })}>{can ? `Take today's ${config.daily} points` : "Today's points taken. Come back tomorrow"}</button>
    <h2>Open</h2>{held.length ? <ul className="list">{held.map((x) => row({...x, p: x.m.p, extra: `paid ${pts(x.spent)}`}))}</ul> : <p className="empty">Nothing open. <Link to="/">Pick a question</Link></p>}
    {past.length > 0 && <><h2>Finished</h2><ul className="list">{past.map((x) => <li key={x.market}><Link to={`/q/${x.e.id}`}><span><b>{x.e.title}</b><small>{x.m.label}</small></span><b className={x.got >= x.spent ? "up" : "down"}>{x.got >= x.spent ? "+" : "−"}{pts(Math.abs(x.got - x.spent))}</b></Link></li>)}</ul></>}</>;
}

const signed = (n: number) => <b className={n >= 0 ? "up" : "down"}>{n >= 0 ? "+" : "−"}{pts(Math.abs(n))}</b>;
export function Leaders() {
  const {me} = useApp(), [period, setPeriod] = useState("all"), [by, setBy] = useState("profit"), {d, err} = useLoad(() => api<{leaders: Leader[]}>(`leaders?period=${period}&by=${by}`), [period, by], 60_000);
  return <div className="slim"><h1>Leaderboard</h1><p className="sub">{by === "profit" ? "Points won or lost, without the free ones we gave." : "How many points each person traded."}</p>
    <div className="picks"><nav className="cats small" aria-label="Time">{[["day", "Today"], ["week", "7 days"], ["month", "30 days"], ["all", "All time"]].map(([k, t]) => <button key={k} className={k === period ? "on" : ""} onClick={() => setPeriod(k!)}>{t}</button>)}</nav>
      <nav className="cats small" aria-label="Order">{[["profit", "Profit"], ["volume", "Traded"]].map(([k, t]) => <button key={k} className={k === by ? "on" : ""} onClick={() => setBy(k!)}>{t}</button>)}</nav></div>
    {!d ? <p className="empty">{err || "Loading…"}</p> : d.leaders.length ? <ol className="rank">{d.leaders.map((l, i) => <li key={l.id} className={l.id === me?.id ? "on" : ""}><em>{i + 1}</em><span><Name id={l.id} name={l.name} /><small>{l.questions} {l.questions === 1 ? "answer" : "answers"} traded</small></span>{by === "profit" ? signed(l.profit) : <b>{pts(l.volume)}</b>}</li>)}</ol> : <p className="empty">Nobody has traded {period === "all" ? "yet" : "in this time"}. Be the first.</p>}</div>;
}

export function ActivityPage() {
  const {d, err} = useLoad(() => api<{trades: Act[]}>("activity"), [], 10_000);
  return <div className="slim"><h1>Activity</h1><p className="sub">Every trade made with free points, newest first.</p><StatsBar />{!d ? <p className="empty">{err || "Loading…"}</p> : d.trades.length ? <Trades list={d.trades} event /> : <p className="empty">No trades yet. Be the first.</p>}</div>;
}

/** Profit day by day. The figures beside it carry the exact numbers. */
function Line({days, now}: {days: {day: number; profit: number}[]; now: number}) {
  const v = [...days.map((x) => x.profit), now], lo = Math.min(0, ...v), hi = Math.max(0, ...v), W = 600, H = 120, y = (n: number) => 8 + (1 - (n - lo) / (hi - lo || 1)) * (H - 16), first = days[0]!;
  return <figure className="line"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Profit from ${date(first.day)} to today: ${pts(first.profit)} to ${pts(now)} points`}><line x1={0} x2={W} y1={y(0)} y2={y(0)} className="grid" /><path d={v.map((n, i) => `${i ? "L" : "M"}${(i / (v.length - 1)) * W} ${y(n)}`).join("")} /></svg><figcaption className="ends"><span>{date(first.day)}: {pts(first.profit)}</span><span>Now: {pts(now)}</span></figcaption></figure>;
}
export function ProfilePage({id}: {id: number}) {
  const {me} = useApp(), {d: p, err} = useLoad(() => api<Profile>(`user/${id}`), [id], 30_000);
  if (!p) return <p className="empty">{err || "Loading…"}</p>;
  return <div className="slim"><h1>{p.name}</h1><p className="sub">Joined {date(p.joined)}{p.id === me?.id && ". This is what everyone sees."}</p>
    <dl className="tiles"><div><dt>Profit</dt><dd>{signed(p.profit)}</dd></div><div><dt>Traded</dt><dd>{pts(p.volume)}</dd></div><div><dt>Answers traded</dt><dd>{p.questions}</dd></div><div><dt>Biggest win</dt><dd>{p.best > 0 ? `+${pts(p.best)}` : "–"}</dd></div></dl>
    {p.days.length > 0 && <section><h2>Profit over time</h2><Line days={p.days} now={p.profit} /></section>}
    <h2>Open shares</h2>{p.open.length ? <ul className="list">{p.open.map((x) => <li key={x.market}><Link to={`/q/${x.event}?m=${x.market}`}><span><b>{x.icon || "🗳️"} {x.title}</b><small>{[x.label, x.yes > 0 && `${pts(x.yes)} Yes`, x.no > 0 && `${pts(x.no)} No`].filter(Boolean).join(" · ")}</small></span><b>{pts(x.worth)} pts</b></Link></li>)}</ul> : <p className="empty">Nothing open.</p>}
    <h2>Latest trades</h2>{p.trades.length ? <Trades list={p.trades} event /> : <p className="empty">No trades yet.</p>}</div>;
}

export function Terms() {
  return <article className="text"><h1>Terms and privacy</h1><p className="sub">In plain words. Last changed 28 December 2026.</p>
    <h2>Who can use it</h2><p>You must be 18 or older. You are responsible for following the law where you live. USDC trading is not offered in some countries.</p>
    <h2>Free points</h2><p>Points are for fun. They are not money, can't be bought, sold or cashed out, and can be reset if someone cheats, for example with many accounts.</p>
    <h2>USDC trading</h2><p>When it is on, you trade from your own wallet with smart contracts on Base. We can't reverse a transaction, recover a lost wallet or give refunds. In an emergency, such as a hack, the owner can move all USDC in the contract, yours included, to another wallet. Buying, selling and collecting then stop until it is back. You can lose everything you put into a question. Only use money you can afford to lose.</p>
    <h2>Results</h2><p>Each question is decided by its written rules and the source it names. The owner of the market decides it, and for USDC anyone can object for 24 hours. The final result stands even if you disagree.</p>
    <h2>Not advice</h2><p>Prices show what traders think. They are not an opinion poll, an official result or financial advice. We are not connected to INEC, any party or any candidate.</p>
    <h2>Your behaviour</h2><p>No insults, threats, hate, false news or begging in comments. We remove comments and can close accounts that break this.</p>
    <h2>What we keep</h2><p>Your chosen name, your wallet address if you connect one, your trades and your comments. Your name, trades, profit and comments are public. Your wallet address is not shown to other people. We keep a scrambled form of your internet address to stop one person making many accounts.</p>
    <h2>What we don't do</h2><p>We don't ask for your email or phone number, we don't show ads and we don't sell your data. We never ask for your recovery phrase or private key. Anyone who does is a thief.</p>
    <h2>Other sites</h2><p>News pictures load from the publishers, so they can see that a picture was opened. Stories open on their own websites. Anything you do on Base is public forever.</p></article>;
}
