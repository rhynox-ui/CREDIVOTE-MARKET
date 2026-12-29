// Private: only wallets on the staff list get past sign-in, and the server checks every action again.
import {useEffect, useState, type ReactNode} from "react";
import {type Banner, type Front, CANDIDATES, CATEGORIES, COURT, DECLARED, governorOf, GOVERNORS, seatOf, seatState, GUBER, OTHERS, FEE_RATES, SITTING, sitting, STATES, stateQuestion, VOTING, type Category, type EventView} from "../shared/types.ts";
import {alike, whosePhoto, type Person} from "../shared/same.ts";
import {ago, api, date, pts, short, store, usd, type Desk} from "./api.ts";
import {BannerCard, Countdown} from "./hero.tsx";
import {ELECTION} from "../shared/questions.ts";
import {Face, Ico, split, isOpen, Link, RESULT, Part, useApp, useBusy, useLoad} from "./ui.tsx";
import {deploy, forgetDeploy, halfDeployed, halfOpen, openOnBase, canPostpone, dollarOf, payUsdc, read, supplyOf, usdcOf, tokenOf, write} from "./chain.ts";
import {NETWORK, SCAN} from "./wallet.ts";

export default function Staff() {
  const {me, ask, config, addFaces} = useApp(), [tab, setTab] = useState("create"), desk = useLoad(async () => { if (!store.get("cv.staff")) throw new Error(""); return api<Desk>("staff/desk").catch((e: Error & {status?: number}) => { if (e.status === 401) { store.set("cv.staff", null); throw new Error(""); } throw e; }); }, [me], 60_000);
  useEffect(() => { if (desk.d) addFaces(desk.d.faces, true); }, [desk.d]);
  // A slow answer is not a missing sign-in: say which of the two it is.
  if (!desk.d && store.get("cv.staff")) return <><h1>Staff</h1><p className="empty">{desk.err || "Opening the staff page…"}</p>{desk.err && <button className="btn main" onClick={() => void desk.load()}>Try again</button>}</>;
  if (!desk.d) return <><h1>Staff</h1><p className="sub">Only for wallets the owner has added.</p>
    {me?.wallet && !me.staff ? <p className="note">{short(me.wallet)} is not on the staff list. Ask the owner to add it, or connect the right wallet.</p> : null}
    <button className="btn main" onClick={() => ask("wallet")}>{me?.staff ? "Sign in again" : "Connect wallet"}</button>
    <p className="mute">Signing in only proves the wallet is yours. It is free and moves nothing.</p></>;
  const d = desk.d, s = d.staff, waiting = d.events.filter((e) => !e.done && !isOpen(e)).length;
  const tabs = [s.creator && ["create", "Create"], s.creator && config.focus === "all" && ["random", "Random"], s.creator && ["questions", "Questions"], (s.approver || s.creator) && ["results", `Results${waiting ? ` (${waiting})` : ""}`], s.creator && ["news", "News"], s.creator && ["front", "Home page"], s.owner && ["money", "Withdraw & pause"], s.owner && ["dev", "Dev"]].filter(Boolean) as [string, string][];
  const now = tabs.some(([k]) => k === tab) ? tab : tabs[0]![0], p = {d, load: desk.load};
  return <><header className="h"><h1>Staff</h1><span className="mute">Signed in: {s.name}</span></header>
    <nav className="cats">{tabs.map(([k, t]) => <button key={k} className={k === now ? "on" : ""} onClick={() => setTab(k)}>{t}</button>)}</nav>
    {now === "create" ? <Create {...p} next={() => setTab("questions")} /> : now === "random" ? <Random {...p} /> : now === "questions" ? <Questions {...p} /> : now === "results" ? <Results {...p} /> : now === "news" ? <NewsDesk {...p} /> : now === "front" ? <FrontDesk {...p} /> : now === "money" ? <Money {...p} /> : <Dev {...p} money={() => { setTab("money"); scrollTo(0, 0); }} />}</>;
}
type P = {d: Desk; load: () => Promise<void>};

interface Form { title: string; icon: string; category: Category; answers: string; rules: string; source: string; closes: string; due?: string; keywords: string }
const EMPTY: Form = {title: "", icon: "", category: "Politics", answers: "", rules: "", source: "", closes: "", keywords: ""};
const local = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const sec = (v: string | undefined) => (v ? Math.floor(new Date(v).getTime() / 1000) : 0);
/** Trading stops as voting starts. INEC gives the result days later. */
const VOTE_DATES = {closes: local(new Date(VOTING * 1000).toISOString()), due: local(new Date(DECLARED * 1000).toISOString())};
const TEMPLATES: [string, Form][] = [
  ["🗳️ President 2027", {title: "Who will win the 2027 presidential election?", icon: "🗳️", category: "Politics", answers: [...CANDIDATES, ...OTHERS, "Another candidate"].join("\n"), rules: `The winner is the candidate INEC officially declares and returns as winner of the 2027 Nigerian presidential election. If there is a run-off, the winner of the run-off counts. ${COURT}`, source: "INEC's official declaration (inecnigeria.org)", ...VOTE_DATES, keywords: "INEC, Tinubu, Atiku, Peter Obi, Makinde, presidential election, presidential candidate, 2027 election"}],
  ["🔁 Run-off", {title: "Will the 2027 presidential election go to a run-off?", icon: "🔁", category: "Politics", answers: "", rules: `Yes if INEC officially declares that no candidate met the requirements to win in the first round and that a second election will be held. If INEC declares a winner after the first round, the answer is No. ${COURT}`, source: "INEC's official declaration (inecnigeria.org)", ...VOTE_DATES, keywords: "run-off, runoff, second round, presidential election"}],
  ["🗺️ States won", {title: "Will [candidate] get the most votes in [number] or more states?", icon: "🗺️", category: "Politics", answers: "", rules: `Count the states, and the FCT as one more, where [candidate] has the most valid votes in the state results INEC announces for the first round of the 2027 presidential election. Yes if the count is [number] or more. A tie for first place in a state doesn't count for anyone. ${COURT}`, source: "INEC's state results for the presidential election (inecnigeria.org)", ...VOTE_DATES, keywords: "[candidate], presidential election"}],
  ["📊 Turnout", {title: "Will turnout in the 2027 presidential election be above [number]%?", icon: "📊", category: "Politics", answers: "", rules: `Turnout is the number of accredited voters divided by the number of registered voters, both taken from the final result INEC announces for the first round. Yes if it is above [number]%. ${COURT}`, source: "INEC's final result for the presidential election (inecnigeria.org)", ...VOTE_DATES, keywords: "turnout, INEC, PVC, voters"}],
  ["⚽ Football match", {title: "Will [team] beat [team] on [date]?", icon: "⚽", category: "Sports", answers: "", rules: "Yes if [team] is ahead after 90 minutes plus added time. Extra time and penalties don't count. A draw is No. If the match isn't played within 7 days of the date, the question is void.", source: "The competition's official website", closes: "", keywords: "Super Eagles"}],
  ["💵 Naira rate", {title: "Will the official naira rate be below ₦[amount] to $1 on [date]?", icon: "💵", category: "Economy", answers: "", rules: "Yes if the closing NFEM rate the CBN publishes for [date] is below ₦[amount] for one US dollar. If nothing is published for that day, the last rate before it counts. The street rate doesn't count.", source: "Central Bank of Nigeria (cbn.gov.ng)", closes: "", keywords: "naira, CBN, exchange rate, dollar"}],
  ["₿ Bitcoin price", {title: "Will Bitcoin be above $[amount] on [date]?", icon: "₿", category: "Crypto", answers: "", rules: "Yes if the closing price of the 1 minute BTC/USDT candle on Binance at 12:00 noon Nigerian time on [date] is above $[amount].", source: "Binance BTC/USDT chart", closes: "", keywords: "Bitcoin, BTC"}],
  ["📆 When will it happen?", {title: "When will [something] happen?", icon: "📆", category: "Economy", answers: "January 2027\nFebruary 2027\nMarch 2027\nLater or never", rules: "The answer is the month in which [something] happens for the first time after this question opens, Nigerian time, as confirmed by the source below. If it hasn't happened by the end of the last month listed, the answer is Later or never.", source: "", closes: "", keywords: ""}],
  ["🌧️ Weather", {title: "Will it rain in [city] on [date]?", icon: "🌧️", category: "Weather", answers: "", rules: "Yes if the hourly history for [city] on [date] shows rain, drizzle or a thunderstorm in any hour from 00:00 to 23:59 Nigerian time. Anything else is No. If there is no record for that day, the question is void.", source: "timeanddate.com, past weather", closes: "", keywords: "rain, [city]"}],
  ["📈 Up or down", {title: "Will [Bitcoin] end higher on [date]?", icon: "📈", category: "Crypto", answers: "", rules: "Yes if the closing price for [date] is higher than the closing price of the day before. If it is the same or lower, the answer is No.", source: "", closes: "", keywords: ""}],
  ["🎵 Award", {title: "Who will win [award] at [show]?", icon: "🎵", category: "Culture", answers: "[name]\n[name]\nSomeone else", rules: "The winner is whoever the organisers announce as the winner of [award] at [show]. If two people share it, or the award isn't given by [date], the question is void.", source: "The organisers' official announcement", closes: "", keywords: ""}],
];
const governor = (state: string): Form => { const {answers, closesAt: _c, due: _d, image: _i, ...q} = ELECTION.find((x) => governorOf(x.title) === state)!; return {...q, answers: answers.join("\n"), closes: local(new Date(GUBER * 1000).toISOString()), due: local("2027-02-09T22:59:00Z")}; };

const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** Our own calendar: the browser inside a wallet app often doesn't open the phone's. `value` is local time, as in 2027-01-16T08:00. */
function When({label, hint, value, set, time = true, quick = []}: {label: string; hint: string; value: string; set: (v: string) => void; time?: boolean; quick?: [string, string][]}) {
  const now = new Date(), cur = value ? new Date(value) : null, [open, setOpen] = useState(false), [month, setMonth] = useState(now);
  const y = month.getFullYear(), m = month.getMonth(), days = new Date(y, m + 1, 0).getDate(), before = (new Date(y, m, 1).getDay() + 6) % 7, today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const put = (d: Date) => { set(local(d.toISOString())); setMonth(d); };
  const day = (n: number) => put(new Date(y, m, n, time ? cur?.getHours() ?? 8 : 23, time ? cur?.getMinutes() ?? 0 : 59));
  const step = (min: number) => cur && put(new Date(cur.getTime() + min * 60_000));
  return <div className="when" role="group" aria-label={label}><b>{label}</b><small>{hint}</small>
    <button type="button" className="when-b" aria-expanded={open} onClick={() => { setMonth(cur ?? now); setOpen(!open); }}><span>{cur ? cur.toLocaleString("en-GB", {weekday: "short", day: "numeric", month: "long", year: "numeric", ...(time && {hour: "numeric", minute: "2-digit", hour12: true})}) : "Choose a date"}</span><i>{open ? "Done" : "Change"}</i></button>
    {quick.length > 0 && <div className="chips">{quick.map(([t, v]) => <button type="button" key={t} className={v === value ? "on" : ""} onClick={() => { set(v); if (v) setMonth(new Date(v)); }}>{t}</button>)}</div>}
    {open && <div className="cal"><header><button type="button" aria-label="Month before" disabled={new Date(y, m, 1) <= today} onClick={() => setMonth(new Date(y, m - 1, 1))}>‹</button><b>{month.toLocaleString("en-GB", {month: "long", year: "numeric"})}</b><button type="button" aria-label="Next month" onClick={() => setMonth(new Date(y, m + 1, 1))}>›</button></header>
      <div className="days">{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <small key={d}>{d}</small>)}{Array.from({length: days}, (_, i) => { const d = new Date(y, m, i + 1); return <button type="button" key={i} style={i ? undefined : {gridColumnStart: before + 1}} aria-label={d.toLocaleDateString("en-GB", {day: "numeric", month: "long", year: "numeric"})} aria-pressed={!!cur && same(d, cur)} disabled={d < today} onClick={() => day(i + 1)}>{i + 1}</button>; })}</div>
      {time && cur && <div className="clock">{([["Hour", 60, cur.toLocaleString("en-GB", {hour: "numeric", hour12: true})], ["Minutes", 5, String(cur.getMinutes()).padStart(2, "0")]] as const).map(([n, by, v]) => <span key={n}><small>{n}</small><button type="button" aria-label={`${n} earlier`} onClick={() => step(-by)}>−</button><b>{v}</b><button type="button" aria-label={`${n} later`} onClick={() => step(by)}>+</button></span>)}</div>}</div>}</div>;
}
/** When trading stops, and when people can expect the result. */
function Dates({closes, due, set, vote = false, fixed = false}: {closes: string; due: string; set: (v: {closes: string; due: string}) => void; vote?: boolean; fixed?: boolean}) {
  const c = sec(closes), d = sec(due), after = (n: number) => { const x = new Date(closes); return local(new Date(x.getFullYear(), x.getMonth(), x.getDate() + n, 23, 59).toISOString()); };
  return <>{!fixed && <When label="Trading closes" hint="Your local time. Close before the result can be known, so nobody trades on it early." value={closes} set={(v) => set({closes: v, due: d && c && v ? at((d + sec(v) - c) * 1000) : due})} quick={vote && VOTING * 1000 > Date.now() ? [["Voting day, 8am", VOTE_DATES.closes]] : []} />}
    {vote && c > VOTING && !fixed && <p className="warn">That is after {date(VOTING)}, the voting day. Only choose this if INEC moved the election: someone who sees early results can win from everyone else.</p>}
    <When label="Result expected" hint={vote ? "Not on voting day: INEC took four days in 2019 and in 2023. People see this date on the question." : "People see this date on the question. You still give the result yourself."} time={false} value={due} set={(v) => set({closes, due: v})} quick={[...(closes ? ([["1 day after", 1], ["4 days after", 4], ["1 week after", 7]] as const).map(([t, n]): [string, string] => [t, after(n)]) : []), ["No date", ""]]} />
    {d > 0 && d < c && <p className="warn">The result can't be expected before trading closes. Change one of the two dates.</p>}</>;
}

/** Makes a photo small enough to load fast. Drawing it again also leaves out where it was taken. */
async function shrink(file: File, small = false): Promise<string> {
  const b = await createImageBitmap(file).catch(() => { throw new Error("This photo can't be opened. Choose a JPG or PNG picture."); });
  for (const [side, q] of small ? [[400, 0.82]] as const : [[1200, 0.82], [1000, 0.72], [800, 0.6], [600, 0.5]] as const) {
    const k = Math.min(1, side / Math.max(b.width, b.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
    const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
    const s = c.toDataURL("image/jpeg", q);
    if (s.length < 420_000) return s;
  }
  throw new Error("This photo is too big. Choose another one.");
}
function Photo({value, set}: {value: string; set: (v: string) => void}) {
  const [busy, run] = useBusy();
  return <div className="photo"><b>Photo</b><small>Shown on the question, on its card and when someone shares the link. Only use photos you are allowed to use.</small>
    {value && <img src={value} alt="Your photo" referrerPolicy="no-referrer" />}
    <div className="chips"><label className="pick-photo">{busy || (value ? "Choose another photo" : "Choose a photo")}<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run("Preparing…", async () => set(await shrink(f))); }} /></label>{value && <button type="button" onClick={() => set("")}>Remove photo</button>}</div>
    {!value.startsWith("data:") && <label>Or paste a picture link<input type="url" value={value} onChange={(e) => set(e.target.value.trim())} maxLength={500} placeholder="https://" /></label>}</div>;
}
/** One photo for each answer. Saved at once, and used on every question with the same answer. */
function AnswerPhotos({labels, title = "Photos of the answers", names, after}: {labels: string[]; title?: string; names?: (l: string) => string | undefined; after?: () => Promise<unknown>}) {
  const {faces, reload, toast} = useApp(), [busy, run] = useBusy(), [at, setAt] = useState(""), [link, setLink] = useState(""), [credit, setCredit] = useState("");
  const save = (label: string, photo: string, by = "") => run("Saving…", async () => { await api("staff/face", {label, photo, credit: by}); await Promise.all([reload(), after?.()]); setAt(""); setLink(""); setCredit(""); toast(photo ? `The photo of ${names?.(label) ?? split(label).name} is on.` : "The photo is gone."); });
  return <details className="faces"><summary>{title} ({labels.filter((l) => faces[l.toLowerCase()]).length} of {labels.length})</summary><p className="mute">Saved at once, and used on every question with the same answer. Only use photos you are allowed to use.</p>
    <ul>{labels.map((l) => { const has = faces[l.toLowerCase()]; return <li key={l}><Face label={l} name={names?.(l)} /><b>{names?.(l) ?? l}{names && <small>{l.replace(/^governor of /i, "")}</small>}</b><button type="button" onClick={() => { setAt(at === l ? "" : l); setLink(""); setCredit(has?.credit ?? ""); }}>{has ? "Change" : "Add"}</button>
      {at === l && <div className="photo"><label>Photo by<small>Leave empty if the photo is yours.</small><input value={credit} onChange={(e) => setCredit(e.target.value)} maxLength={160} placeholder="Name of the photographer, licence" /></label><div className="chips"><label className="pick-photo">{busy || "Choose a photo"}<input type="file" accept="image/*" aria-label={`Photo of ${l}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void shrink(f, true).then((s) => save(l, s, credit), (x: Error) => toast(x.message, true)); }} /></label>{has && <button type="button" disabled={!!busy} onClick={() => save(l, "")}>Remove photo</button>}</div>
        <label>Or paste a picture link<input type="url" value={link} onChange={(e) => setLink(e.target.value.trim())} maxLength={500} placeholder="https://" /></label>{link && <button type="button" className="btn line" disabled={!!busy} onClick={() => save(l, link, credit)}>Use this link</button>}</div>}</li>; })}</ul></details>;
}
/** Everyone who should have a photo. The governor in office is joined to the candidate with the same name in the same state. */
export function people(events: EventView[]): Person[] {
  const list = new Map<string, Person & {states: Set<string>}>();
  for (const e of events) if (e.multi && !e.done) for (const m of e.markets) {
    const {name, party} = split(m.label), k = m.label.toLowerCase(), state = governorOf(e.title) || seatState(seatOf(e.title)), was = list.get(k);
    if (!party) continue;
    if (was) was.states.add(state); else list.set(k, {name, party, where: seatOf(e.title) || (state ? `${state} governor` : /presidential/i.test(e.title) ? "President" : ""), labels: [k], states: new Set([state])});
  }
  const all = [...list.values()];
  for (const s of STATES) if (SITTING[s]) {
    const same = all.find((p) => p.name === SITTING[s] && p.states.has(s));
    if (same) same.labels.push(sitting(s)); else all.push({name: SITTING[s]!, party: "", where: `Governor of ${s} today`, labels: [sitting(s)], states: new Set([s])});
  }
  return all.map(({states: _, ...p}) => p);
}
interface Pick { id: number; file: string; src: string; who: Person | null; find: string; err: string }
let picks = 0;
/** Many photos in one go. The file name says whose photo it is, and staff check every match before saving. */
function ManyPhotos({d, after}: {d: Desk; after: () => Promise<unknown>}) {
  const {faces, reload, toast} = useApp(), [busy, run] = useBusy(), [list, setList] = useState<Pick[]>([]), [credit, setCredit] = useState("");
  const all = people(d.events), missing = all.filter((p) => p.labels.some((l) => !faces[l])), ready = list.filter((x) => x.who);
  const change = (id: number, v: Partial<Pick>) => setList((o) => o.map((x) => x.id === id ? {...x, ...v} : x));
  const say = (p: Person) => `${p.name}${p.party && ` (${p.party})`}`, twice = (x: Pick) => !!x.who && list.some((y) => y.id < x.id && y.who?.labels[0] === x.who!.labels[0]);
  const add = (files: File[]) => run("Preparing…", async (step) => {
    for (const [i, f] of files.entries()) {
      step(`Preparing ${i + 1} of ${files.length}…`);
      const src = await shrink(f, true).catch(() => ""), x = {id: ++picks, file: f.name, src, who: src ? whosePhoto(f.name, all) : null, find: "", err: src ? "" : "This photo can't be opened."};
      setList((o) => [...o, x]);
    }
  });
  const save = () => run("Saving…", async (step) => {
    let n = 0;
    for (const [i, x] of ready.entries()) {
      step(`Saving ${i + 1} of ${ready.length}…`);
      try {
        for (const label of x.who!.labels) for (let t = 0; ; t++) try { await api("staff/face", {label, photo: x.src, credit}); break; } catch (e) {
          if ((e as {status?: number}).status !== 429 || t > 7) throw e;
          await new Promise((r) => setTimeout(r, 8000));
        }
        n++; setList((o) => o.filter((y) => y.id !== x.id));
      } catch (e) { change(x.id, {err: (e as Error).message}); }
    }
    await Promise.all([reload(), after()]); toast(n === ready.length ? `${n} ${n === 1 ? "photo is" : "photos are"} on.` : `${n} of ${ready.length} photos are on. Try the others again.`, n !== ready.length);
  });
  return <details className="faces many"><summary>Add many photos at once ({missing.length} people have none)</summary>
    <p className="mute">Name each file after the person, such as <b>Eric Opah.jpg</b>. If two people share a name, add the party: <b>Eric Opah APC.jpg</b>. Pick as many as you like, check whose photo each one is, then save. Only use photos you are allowed to use.</p>
    <div className="photo"><div className="chips"><label className="pick-photo">{busy || "Choose photos"}<input type="file" accept="image/*" multiple disabled={!!busy} aria-label="Choose photos" onChange={(e) => { const f = [...e.target.files ?? []]; e.target.value = ""; if (f.length) void add(f); }} /></label>
      <button type="button" disabled={!missing.length} onClick={() => navigator.clipboard.writeText(missing.map((p) => `${say(p)}, ${p.where}`).join("\n")).then(() => toast("The list is copied. Paste it where you want."), () => toast("This browser can't copy.", true))}>Copy the names without a photo</button></div>
      {list.length > 0 && <label>Photos by<small>Used for all of them. Leave empty if the photos are yours.</small><input value={credit} onChange={(e) => setCredit(e.target.value)} maxLength={160} placeholder="Name of the photographer, licence" /></label>}</div>
    {list.length > 0 && <><ul>{list.map((x) => { const q = x.find.trim().toLowerCase(), hits = q.length < 2 ? [] : all.filter((p) => `${say(p)} ${p.where}`.toLowerCase().includes(q)).slice(0, 6); return <li key={x.id}>{x.src ? <img className="face" src={x.src} alt="" /> : <span className="face" />}
      <b>{x.who ? say(x.who) : "Whose photo is this?"}<small>{x.who ? x.who.where : x.file}</small>{x.who?.labels.some((l) => faces[l]) && <small>Replaces the photo there now</small>}{twice(x) && <small className="bad">You picked two photos of this person. The last one is used.</small>}{x.err && <small className="bad">{x.err}</small>}</b>
      <button type="button" disabled={!!busy} onClick={() => x.who ? change(x.id, {who: null}) : setList(list.filter((y) => y.id !== x.id))}>{x.who ? "Change" : "Remove"}</button>
      {!x.who && x.src && <div className="photo"><input type="search" value={x.find} onChange={(e) => change(x.id, {find: e.target.value})} placeholder="Type a name or a state" aria-label={`Whose photo is ${x.file}?`} /><div className="chips">{hits.map((p) => <button type="button" key={p.labels[0]} onClick={() => change(x.id, {who: p, find: "", err: ""})}>{say(p)}{p.where && ` · ${p.where}`}</button>)}</div></div>}</li>; })}</ul>
      <button type="button" className="btn main" disabled={!!busy || !ready.length} onClick={save}>{busy || `Save ${ready.length} ${ready.length === 1 ? "photo" : "photos"}`}</button>{ready.length < list.length && <p className="mute">{list.length - ready.length} without a name will not be saved.</p>}</>}</details>;
}
/** For when a party or a court replaces a candidate. The party can't change. */
function Names({e, save, busy}: {e: EventView; save: (names: Record<number, string>) => void; busy: boolean}) {
  const list = e.markets.filter((m) => split(m.label).party), [v, setV] = useState<Record<number, string>>({});
  const now = Object.fromEntries(list.filter((m) => v[m.id]?.trim() && v[m.id]!.trim() !== split(m.label).name).map((m) => [m.id, `${v[m.id]!.trim()} (${split(m.label).party})`])), n = Object.keys(now).length;
  return !list.length ? null : <details className="faces"><summary>Names of the candidates</summary><p className="mute">Change a name when a party or a court replaces a candidate. Trades stay with the party. A photo belongs to one name, so add one for the new candidate.</p>
    {list.map((m) => <label key={m.id}>{split(m.label).party}<input value={v[m.id] ?? split(m.label).name} maxLength={50} onChange={(x) => setV({...v, [m.id]: x.target.value})} /></label>)}<button type="button" className="btn line" disabled={busy || !n} onClick={() => confirm(`Change ${Object.values(now).join(", ")}?`) && save(now)}>Save names</button></details>;
}
/** Asks once more when the server finds a very similar question. */
async function publish(body: object) {
  try { await api("staff/create", body); } catch (e) {
    if ((e as {status?: number}).status !== 409) throw e;
    if (!confirm(`${(e as Error).message}\n\nIs yours a different question? Press OK to post it anyway.`)) throw new Error("Not posted.");
    await api("staff/create", {...body, sure: true});
  }
}
/** Says so while typing, before the rest of the form is filled in. */
function Twin({d, title}: {d: Desk; title: string}) {
  const live = d.events.filter((e) => !e.done && !e.hidden), same = live.find((e) => alike(e.title, title) === "same"), near = same ?? live.find((e) => alike(e.title, title) === "near");
  return near ? <p className="warn">{same ? "Already posted: " : "Looks like one already posted: "}<Link to={`/q/${near.id}`}>{near.title}</Link></p> : null;
}
function Create({d, load, next}: P & {next: () => void}) {
  const {toast, reload} = useApp(), [f, setF] = useState(EMPTY), [photo, setPhoto] = useState(""), [busy, run] = useBusy();
  const set = (k: keyof Form) => (e: {target: {value: string}}) => setF({...f, [k]: e.target.value});
  const gaps = Object.values(f).some((v) => /\[[^\]]*\]/.test(v)), answers = f.answers.split("\n").map((x) => x.trim()).filter(Boolean);
  const only = useApp().config.focus !== "all";
  const missing = STATES.filter((x) => !d.events.some((e) => e.state === x)), example = stateQuestion("Lagos");
  const ready = ELECTION.filter((q) => q.closesAt * 1000 > Date.now() && !d.events.some((e) => alike(e.title, q.title) === "same" && !e.done && !e.hidden));
  return <>{ready.length > 0 && <div className="note"><b>{ready.length} ready election question{ready.length > 1 && "s"}</b><p>The president, the Senate, the House of Representatives and the governors. Their rules can't be changed later.</p>
    <details><summary>Read the questions and rules</summary>{ready.map((q) => <p key={q.title}><b>{q.title}</b><br />{q.rules}</p>)}</details>
    <button className="btn main" disabled={!!busy} onClick={() => confirm(`Open ${ready.length} question${ready.length > 1 ? "s" : ""}? Their rules can't be changed later.`) && run("Opening…", async () => { const {made} = await api<{made: number}>("staff/election", {}); toast(`${made} election questions are open.`); await Promise.all([load(), reload()]); })}>{busy || "Open them all"}</button></div>}
  {missing.length > 0 && VOTING * 1000 > Date.now() && <div className="note"><b>State map: {missing.length === 37 ? "open all 37 questions" : `${missing.length} missing`}</b>
    <p>One question for each state and the FCT: which candidate gets the most votes there. They close on voting day at 8am.</p>
    <details><summary>Read the rules they will have</summary><p><b>{example.title}</b></p><p>{example.rules}</p><p>Answers: {[...CANDIDATES, "Another candidate"].join(", ")}</p></details>
    <button className="btn main" disabled={!!busy} onClick={() => confirm(`Open ${missing.length} state questions? Their rules can't be changed later.`) && run("Opening…", async () => { const {made} = await api<{made: number}>("staff/states", {}); toast(`${made} state questions are open.`); await Promise.all([load(), reload()]); })}>{busy || "Open the state questions"}</button></div>}
  <form className="form" id="write" onSubmit={(e) => { e.preventDefault(); void run("Publishing…", async () => { await publish({...f, photo, answers, closesAt: sec(f.closes), due: sec(f.due)}); toast("The question is live."); setF(EMPTY); setPhoto(""); await Promise.all([load(), reload()]); next(); }); }}>
    <p>Start from a ready question, or write your own.</p>
    <div className="chips">{TEMPLATES.filter(([, t]) => !only || t.category === "Politics").map(([n, t]) => <button type="button" key={n} onClick={() => setF(t)}>{n}</button>)}<select value="" aria-label="Governor question" onChange={(e) => e.target.value && setF(governor(e.target.value))}><option value="">🏛️ Governor 2027…</option>{GOVERNORS.map((s) => <option key={s}>{s}</option>)}</select></div>
    <label>Question<input value={f.title} onChange={set("title")} maxLength={140} required /></label><Twin d={d} title={f.title} />
    <div className="two">{!only && <label>Subject<select value={f.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>}<label>Emoji<input value={f.icon} onChange={set("icon")} maxLength={8} /></label></div>
    <Photo value={photo} set={setPhoto} />
    <label>Answers, one per line<small>Leave empty for a Yes or No question. Always add "Another…" so every result is covered.</small><textarea rows={5} value={f.answers} onChange={set("answers")} /></label>
    {answers.length > 1 && <AnswerPhotos labels={[...new Set(answers)].slice(0, 20)} />}
    <label>Rules<small>Say exactly what makes it Yes, and what happens if it is cancelled. They can't be changed later.</small><textarea rows={6} value={f.rules} onChange={set("rules")} minLength={40} required /></label>
    <label>Where the result comes from<input value={f.source} onChange={set("source")} required /></label>
    <Dates closes={f.closes} due={f.due ?? ""} vote={/presidential|2027 president/i.test(f.title)} set={(v) => setF({...f, ...v})} />
    <label>News words<small>Headlines with these words are shown under the question. Separate with commas.</small><input value={f.keywords} onChange={set("keywords")} /></label>
    {gaps && <p className="warn">Fill in everything in [brackets] first.</p>}
    <button className="btn main" disabled={!!busy || gaps}>{busy || "Publish question"}</button>
    <p className="mute">Posting costs you nothing, and there is no limit. The same question can't be posted twice. {d.settings.contract ? "After this you can open it in USDC too, from Questions." : "It can be opened in USDC later, once the contract is deployed."}</p></form></>;
}

/** Ready to publish as they are: each one is dated `d`, and closes before anyone can know the answer. */
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", {weekday: "long", day: "numeric", month: "long", year: "numeric"});
const midnight = (days: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); };
interface Quick { title: string; icon: string; yes: string; source: string; closes: string; answers: string }
const at = (t: number) => local(new Date(t).toISOString());
const IDEAS: ((d: number) => Quick)[] = [
  (d) => ({title: `Will it rain in Lagos on ${day(d)}?`, icon: "🌧️", yes: `Yes if the hourly history for Lagos on ${day(d)} shows rain, drizzle or a thunderstorm in any hour from 00:00 to 23:59 Nigerian time. Anything else is No.`, source: "timeanddate.com, past weather in Lagos", closes: at(d), answers: ""}),
  (d) => ({title: `Will the national grid collapse before ${day(d)}?`, icon: "💡", yes: `Yes if the grid operator (NISO) confirms a full or partial collapse of the national grid that happened after this question opened and before ${day(d)}, 00:00 Nigerian time. Otherwise No.`, source: "Statements by NISO, the grid operator", closes: at(d), answers: ""}),
  (d) => ({title: `Will Maiduguri reach 38°C on ${day(d)}?`, icon: "🌡️", yes: `Yes if the highest temperature recorded for Maiduguri on ${day(d)} is 38°C or more. Otherwise No.`, source: "timeanddate.com, past weather in Maiduguri", closes: at(d), answers: ""}),
  (d) => ({title: `Will the Federal Government declare an extra public holiday before ${day(d)}?`, icon: "📅", yes: `Yes if the Ministry of Interior announces, after this question opened and before ${day(d)}, 00:00 Nigerian time, a national public holiday that was not already on the official calendar. A day added for a religious or yearly holiday counts. A holiday in only some states doesn't.`, source: "Federal Ministry of Interior", closes: at(d), answers: ""}),
  (d) => ({title: `Which city will be hottest on ${day(d)}?`, icon: "☀️", yes: `The answer is the city with the highest temperature recorded on ${day(d)}. If two or more share the highest figure, the question is void.`, source: "timeanddate.com, past weather for each city", closes: at(d), answers: "Lagos\nAbuja\nKano\nMaiduguri\nPort Harcourt\nSokoto"}),
];
const UNDECIDED = "If this source can't settle it within 7 days after trading closes, the question is void.";

const BLANK = (): Quick => ({title: "", icon: "🎲", yes: "", source: "", closes: at(midnight(7)), answers: ""});
function Random({d, load}: P) {
  const {toast, reload} = useApp(), [f, setF] = useState(BLANK), [due, setDue] = useState(""), [photo, setPhoto] = useState(""), [several, setSeveral] = useState(false), [idea, setIdea] = useState(0), [busy, run] = useBusy();
  const set = (k: keyof Quick) => (e: {target: {value: string}}) => setF({...f, [k]: e.target.value});
  const answers = several ? f.answers.split("\n").map((x) => x.trim()).filter(Boolean) : [], open = d.events.filter((e) => e.category === "Random" && isOpen(e) && !e.hidden).length;
  const give = () => { const q = IDEAS[idea % IDEAS.length]!(midnight(3 + (idea % 5))); setF(q); setSeveral(!!q.answers); setIdea(idea + 1); };
  return <form className="form" onSubmit={(e) => { e.preventDefault(); void run("Publishing…", async () => {
      await publish({title: f.title, icon: f.icon, photo, category: "Random", answers, rules: `${f.yes.trim()} ${UNDECIDED}`, source: f.source, closesAt: sec(f.closes), due: sec(due), keywords: ""});
      toast("Published in Random."); setF(BLANK()); setDue(""); setPhoto(""); setSeveral(false); await Promise.all([load(), reload()]); }); }}>
    <div><p>Ask about anything. It appears in the Random section of the home page{open > 0 && `, next to ${open} open now`}. To close, hide or open one in USDC, go to Questions.</p>
      <div className="chips"><button type="button" onClick={give}>🎲 {idea ? "Another idea" : "Give me an idea"}</button></div></div>
    <div className="qrow"><label>Emoji<input value={f.icon} onChange={set("icon")} maxLength={8} /></label><label>Question<input value={f.title} onChange={set("title")} minLength={10} maxLength={140} placeholder="Will it rain in Lagos on Friday?" required /></label></div><Twin d={d} title={f.title} />
    <Photo value={photo} set={setPhoto} />
    <div className="chips" role="group" aria-label="Kind of question"><button type="button" aria-pressed={!several} className={several ? "" : "on"} onClick={() => setSeveral(false)}>Yes or No</button><button type="button" aria-pressed={several} className={several ? "on" : ""} onClick={() => setSeveral(true)}>Several answers</button></div>
    {several && <label>Answers, one per line<small>If something not on the list could happen, add "Something else".</small><textarea rows={5} value={f.answers} onChange={set("answers")} required /></label>}
    <label>{several ? "How is the right answer decided?" : "What makes it Yes?"}<small>Be exact, so two people reading it would never disagree. It can't be changed later.</small><textarea rows={4} value={f.yes} onChange={set("yes")} minLength={20} maxLength={2800} required /></label>
    <p className="mute">Added for you: "{UNDECIDED}"</p>
    <label>Where the result comes from<input value={f.source} onChange={set("source")} minLength={3} maxLength={200} placeholder="A website or office anyone can check" required /></label>
    <Dates closes={f.closes} due={due} set={(v) => { setF({...f, closes: v.closes}); setDue(v.due); }} />
    <div className="chips">{([["Tomorrow", 1], ["3 days", 3], ["1 week", 7], ["1 month", 30]] as const).map(([t, n]) => <button type="button" key={t} onClick={() => setF({...f, closes: at(midnight(n))})}>{t}</button>)}</div>
    <p className="mute">Don't ask about someone dying, being hurt or arrested, or about private people.</p>
    <button className="btn main" disabled={!!busy || (several && answers.length < 2)}>{busy || "Publish question"}</button></form>;
}

const PAGES: [string, string][] = [["/?s=All", "All open questions"], ["/docs/start", "How it works"], ["/news", "News"], ["/elections", "2027 elections"], ["/candidates", "Candidates"], ["/states", "States"], ["/governors", "Governors"], ["/senate", "Senate"], ["/leaders", "Leaderboard"], ["/portfolio", "Portfolio"], ...CATEGORIES.map((c): [string, string] => [`/?s=${c}`, `Subject: ${c}`])];
const NEW: Banner = {top: "", title: "", text: "", button: "Trade now", to: "/elections", image: ""};
/** The words at the top of the home page. */
function FrontDesk({d}: P) {
  const {front, toast, reload, config} = useApp(), [list, setList] = useState(front.banners), [count, setCount] = useState(front.count ? {title: front.count.title, at: at(front.count.at * 1000)} : null), [i, setI] = useState(0), [busy, run] = useBusy();
  const n = Math.min(i, list.length - 1), b = list[n]!, set = (k: keyof Banner) => (e: {target: {value: string}}) => setList(list.map((x, j) => (j === n ? {...x, [k]: e.target.value} : x)));
  const open = d.events.filter((e) => isOpen(e) && !e.hidden && !e.state), known = [...PAGES.map((p) => p[0]), ...open.map((e) => `/q/${e.id}`)], to = count ? sec(count.at) : 0;
  const move = (by: number) => { const l = [...list], [x] = l.splice(n, 1); l.splice(n + by, 0, x!); setList(l); setI(n + by); };
  const save = (body: {banners: Banner[]; count: Front["count"]}, t: string) => run("Saving…", async () => { const r = await api<{front: Front}>("staff/front", body); setList(r.front.banners); setI(0); if (!r.front.count) setCount(null); await reload(); toast(t); });
  return <form className="form wide" onSubmit={(e) => { e.preventDefault(); void save({banners: list, count: count && {title: count.title, at: to}}, "The home page is updated."); }}>
    <p>Write what people see first. They are the first cards people swipe through, before the top questions.</p>
    <div className="chips" role="group" aria-label="Banners">{list.map((x, j) => <button type="button" key={j} className={j === n ? "on" : ""} onClick={() => setI(j)}>{j + 1}. {x.title.slice(0, 22) || "New"}</button>)}{list.length < 5 && <button type="button" onClick={() => { setList([...list, NEW]); setI(list.length); }}>+ Add a banner</button>}</div>
    <div className="preview"><small>Preview</small><BannerCard key={n + b.image} b={{...b, title: b.title || "Your headline here"}} /></div>
    <div className="two"><label>Small line on top<input value={b.top} onChange={set("top")} maxLength={60} placeholder="Nigeria decides 2027" /></label><label>Headline<small>Keep it short. The last word is light green.</small><input value={b.title} onChange={set("title")} maxLength={60} required /></label></div>
    <label>Text<input value={b.text} onChange={set("text")} maxLength={160} placeholder="Back your candidate before voting day." /></label>
    <div className="two"><label>Button<small>Leave empty for no button</small><input value={b.button} onChange={set("button")} maxLength={28} /></label>
      <label>The button opens<select value={b.to} onChange={set("to")}>{!known.includes(b.to) && <option value={b.to}>{b.to}</option>}{open.length > 0 && <optgroup label="Open questions">{open.map((e) => <option key={e.id} value={`/q/${e.id}`}>{e.icon} {e.title}</option>)}</optgroup>}<optgroup label="Pages">{PAGES.filter(([to]) => config.focus === "all" || !to.startsWith("/?s=")).map(([to, t]) => <option key={to} value={to}>{t}</option>)}</optgroup></select></label></div>
    <label>Picture link, if you want another picture<small>Leave empty for Zuma Rock. Only use pictures you are allowed to use.</small><input type="url" value={b.image} onChange={set("image")} maxLength={500} placeholder="https://" /></label>
    <div className="chips"><button type="button" disabled={n === 0} onClick={() => move(-1)}>Move earlier</button><button type="button" disabled={n === list.length - 1} onClick={() => move(1)}>Move later</button><button type="button" disabled={list.length < 2} onClick={() => { setList(list.filter((_, j) => j !== n)); setI(Math.max(0, n - 1)); }}>Remove this banner</button></div>
    <label className="tick"><input type="checkbox" checked={!!count} onChange={(e) => setCount(e.target.checked ? {title: "", at: at(midnight(7))} : null)} />Add a countdown card</label>
    {count && <><div className="two"><label>Counting down to<input value={count.title} onChange={(e) => setCount({...count, title: e.target.value})} minLength={3} maxLength={40} placeholder="Governorship election day" required /></label></div><When label="Date and time" hint="Your local time" value={count.at} set={(v) => setCount({...count, at: v})} />{to > 0 && <Countdown title={count.title || "Counting down to"} at={to} />}</>}
    <div className="chips"><button className="go-in" disabled={!!busy}>{busy || "Save the home page"}</button><button type="button" disabled={!!busy} onClick={() => confirm("Bring back the standard banner? Yours will be removed.") && save({banners: [], count: null}, "The standard banner is back.")}>Bring back the standard one</button></div></form>;
}

function Questions({d, load}: P) {
  const {config, toast, wallet, ask, reload} = useApp(), [find, setFind] = useState(""), [show, setShow] = useState(30), [busy, run] = useBusy(), [seed, setSeed] = useState("50"), [form, setForm] = useState(0), [pic, setPic] = useState<{id: number; v: string} | null>(null), [when, setWhen] = useState<{id: number; closes: string; due: string; group: boolean} | null>(null);
  const done = async (t: string) => { toast(t); await Promise.all([load(), reload()]); };
  const edit = (e: EventView, b: object, t: string) => run("Saving…", async () => { await api("staff/edit", {id: e.id, ...b}); await done(t); });
  const onBase = (e: EventView) => e.markets.some((m) => m.chain);
  const later = useLoad(async () => !!config.contract && d.events.some(onBase) && await canPostpone(config.chainId, config.contract), [config.contract, config.chainId, d.events.some(onBase)], 0).d ?? false;
  /** A question whose closing time this person can still change. On Base only the owner can, and only to a later time. */
  const movable = (e: EventView) => !e.done && (onBase(e) ? d.staff.owner && later && e.markets.every((m) => !m.chain!.proposed && !m.chain!.round) : isOpen(e) || (d.staff.owner && !d.votes.some((v) => v.event === e.id)));
  /** Others that close at the same moment, such as every question about one voting day. */
  const friends = (e: EventView) => d.events.filter((x) => x.id !== e.id && x.closesAt === e.closesAt && movable(x) && onBase(x) === onBase(e)).length;
  const move = (e: EventView, w: {closes: string; due: string; group: boolean}) => {
    const closesAt = sec(w.closes), moved = w.closes !== at(e.closesAt * 1000), n = w.group ? friends(e) + 1 : 1;
    if (moved && onBase(e) && closesAt < e.closesAt) return toast("In USDC the closing time can only move later. Use Close now to stop trading early.", true);
    if (moved && !confirm(`Trading${n > 1 ? ` on ${n} questions` : ""} will close ${date(closesAt, true)}. People who already traded will see the new time. Change it?`)) return;
    if (!moved || !onBase(e)) return void edit(e, {...(moved && {closesAt}), due: sec(w.due), group: w.group}, "The dates are changed.").then(() => setWhen(null));
    if (!wallet) return ask("wallet");
    const all = d.events.filter((x) => x.id === e.id || (w.group && x.closesAt === e.closesAt && onBase(x) && movable(x)));
    void run("Check your wallet…", async () => {
      await write(config.chainId, config.contract, "postpone", [all.flatMap((x) => x.markets.map((m) => BigInt(m.chain!.id))), BigInt(closesAt)]);
      await api("staff/sync", {}); await api("staff/edit", {id: e.id, due: sec(w.due)}); setWhen(null); await done("The dates are changed.");
    });
  };
  if (!d.events.length) return <p className="empty">No questions yet. Make the first one in Create.</p>;
  const found = d.events.filter((e) => `${e.title} ${e.markets.map((m) => m.label).join(" ")}`.toLowerCase().includes(find.trim().toLowerCase()));
  return <><ManyPhotos d={d} after={load} /><AnswerPhotos title="Photos of the governors, on the States page" labels={STATES.map(sitting)} names={(l) => SITTING[STATES.find((s) => sitting(s) === l)!]} after={load} />
    <div className="find"><input type="search" placeholder={`Search ${d.events.length} questions or candidates`} aria-label="Search questions" value={find} onChange={(e) => { setFind(e.target.value); setShow(30); }} /></div><ul className="desk">{found.slice(0, show).map((e) => { const linked = e.markets.some((m) => m.chain), n = e.markets.length, money = Number(seed);
    return <li key={e.id}><Link to={`/q/${e.id}`} className="with">{e.image && <Ico e={e} />}<b>{!e.image && `${e.icon} `}{e.title}</b></Link><p className="mute">{e.done ? "Finished" : isOpen(e) ? `Closes ${date(e.closesAt, true)}` : "Closed"}{!e.done && e.due > 0 && ` · result expected by ${date(e.due)}`} · {pts(e.markets.reduce((a, m) => a + m.volume, 0))} pts{linked && ` · ${usd(e.markets.reduce((a, m) => a + (m.chain?.volume ?? 0), 0))} USDC`}{e.paused && !e.done && " · paused"}{e.hidden && " · hidden"}</p>
      <div className="chips">{d.staff.owner && <button disabled={!!busy} onClick={() => edit(e, {featured: !e.featured}, e.featured ? "Taken off the top." : "Now at the top of the home page.")}>{e.featured ? "★ On top" : "☆ Put on top"}</button>}
        <button disabled={!!busy} onClick={() => edit(e, {hidden: !e.hidden}, e.hidden ? "Visible again." : "Hidden.")}>{e.hidden ? "Show" : "Hide"}</button>
        {isOpen(e) && (!linked || d.staff.owner) && <button disabled={!!busy} onClick={() => { const b = {paused: !e.paused}, t = e.paused ? "Buying is on again." : "Buying is paused. People can still sell."; if (!linked) return edit(e, b, t); return wallet ? run("Check your wallet…", async () => { await write(config.chainId, config.contract, "setMarketPaused", [e.markets.map((m) => BigInt(m.chain!.id)), !e.paused]); await api("staff/edit", {id: e.id, ...b}); await done(t); }) : ask("wallet"); }}>{e.paused ? "Resume" : "Pause"}</button>}
        {isOpen(e) && <button disabled={!!busy} onClick={() => confirm(`Close trading now for "${e.title}"?`) && (linked ? wallet ? run("Check your wallet…", async () => { await write(config.chainId, config.contract, "closeEarly", [e.markets.map((m) => BigInt(m.chain!.id))]); await api("staff/sync", {}); await done("Closed."); }) : ask("wallet") : edit(e, {close: true}, "Closed."))}>Close now</button>}
        {isOpen(e) && !linked && config.contract && <button onClick={() => setForm(form === e.id ? 0 : e.id)}>Open in USDC</button>}
        {!e.done && !halfOpen(config.contract, e.id) && <button disabled={!!busy} onClick={() => setWhen(when?.id === e.id ? null : {id: e.id, closes: at(e.closesAt * 1000), due: e.due ? at(e.due * 1000) : "", group: friends(e) > 0})}>Change dates</button>}
        <button disabled={!!busy} onClick={() => setPic(pic?.id === e.id ? null : {id: e.id, v: e.image.startsWith("/") ? "" : e.image})}>{e.image ? "Change photo" : "Add photo"}</button>
        {linked && e.done && <button disabled={!!busy} onClick={() => { if (!wallet) return ask("wallet"); const to = prompt("Wallet to send it to (0x…)", wallet)?.trim(); if (!to) return; if (!/^0x[0-9a-f]{40}$/i.test(to)) return toast("That is not a wallet address.", true); void run("Check your wallet…", async () => { for (const m of e.markets) await write(config.chainId, config.contract, "returnSeed", [BigInt(m.chain!.id), to]); await done("The starting money was sent."); }); }}>Return starting money</button>}</div>
      {e.multi && <AnswerPhotos labels={e.markets.map((m) => m.label)} after={load} />}{e.multi && !e.done && !linked && <Names e={e} busy={!!busy} save={(names) => void edit(e, {names}, "The names are changed.")} />}
      {when?.id === e.id && <div className="note dates"><Dates closes={when.closes} due={when.due} vote={!!e.state || /presidential/i.test(e.title)} fixed={!movable(e)} set={(v) => setWhen({...when, ...v})} />
        {linked && <p>{movable(e) ? "In USDC the closing time can only move later. Your wallet sends it to the contract." : !d.staff.owner ? "This one is open in USDC, so only the owner can move the closing time." : later ? "A result was already given, so the closing time can't change." : "The contract deployed now can't move closing times. Deploy the new one in Dev before you open more questions."}</p>}
        {friends(e) > 0 && <label className="tick"><input type="checkbox" checked={when.group} onChange={(x) => setWhen({...when, group: x.target.checked})} />Also move the other {friends(e) > 1 ? `${friends(e)} questions that close` : "question that closes"} at the same time</label>}
        {!isOpen(e) && movable(e) && <p>Trading has closed. A new closing time opens it again. Only do this if voting was postponed and nobody can know the result.</p>}
        <button className="btn main" disabled={!!busy || !when.closes || (!!when.due && sec(when.due) < sec(when.closes))} onClick={() => move(e, when)}>{busy || "Save dates"}</button></div>}
      {pic?.id === e.id && <div className="note"><Photo value={pic.v} set={(v) => setPic({id: e.id, v})} /><div className="chips"><button className="go-in" disabled={!!busy || !pic.v} onClick={() => run("Saving…", async () => { await api("staff/edit", {id: e.id, photo: pic.v}); setPic(null); await done("The photo is on."); })}>{busy || "Save photo"}</button>{e.image && <button disabled={!!busy} onClick={() => run("Saving…", async () => { await api("staff/edit", {id: e.id, photo: ""}); setPic(null); await done("The photo is gone."); })}>Take the photo off</button>}</div></div>}
      {form === e.id && <div className="note"><label>Starting money for each answer (USDC)<input inputMode="decimal" value={seed} onChange={(x) => setSeed(x.target.value)} /></label>
        <p>You pay {usd(money * n * 1e6 || 0)} in total{n > 1 && ` (${n} answers)`}. It lets people trade from the first minute. <b>It is at risk:</b> it pays the people who are right, and you can lose most of it. What is left comes back at the end. It opens at the chance people have given it with points so far. You may get some shares of your own, shown in your Portfolio. Fee rate: {Number(d.settings[`fee.${e.category}`]) / 100}%.</p>
        <button className="btn main" disabled={!!busy || !(money >= 1)} onClick={() => wallet ? run("Check your wallet…", async (step) => { await openOnBase(config.chainId, config.contract, e, Number(d.settings[`fee.${e.category}`]), BigInt(Math.round(money * 1e6)), step, (ids) => api("staff/link", {event: e.id, ids})); setForm(0); await done("Open in USDC."); }) : ask("wallet")}>{busy || (!wallet ? "Connect wallet" : halfOpen(config.contract, e.id) ? "Finish opening (already paid)" : `Open on ${NETWORK}`)}</button></div>}</li>; })}</ul>{found.length > show && <button className="btn line wide" onClick={() => setShow(show + 30)}>Show more ({found.length - show})</button>}{!found.length && <p className="empty">No question matches that.</p>}</>;
}

function Results({d, load}: P) {
  const {config, wallet, ask, toast, reload} = useApp(), [busy, run] = useBusy(), list = d.events.filter((e) => !e.done && !isOpen(e));
  if (!list.length) return <p className="empty">No question is waiting for a result.</p>;
  return <><p>Check the source named in the rules, then choose. {d.settings.approvals === "1" ? "Points are paid at once and can't be taken back." : `${d.settings.approvals} approvers must choose the same answer.`}{config.contract && " USDC is paid 24 hours later, if nobody objects."}</p><ul className="desk">{list.map((e) => { const linked = e.markets.some((m) => m.chain), votes = d.votes.filter((v) => v.event === e.id), options: [string, string][] = [...(e.multi ? e.markets.map((m) => [String(m.id), m.label] as [string, string]) : [["yes", "Yes"], ["no", "No"]] as [string, string][]), ["void", "Void"]];
    const proposed = linked && e.markets.every((m) => m.chain?.proposed);
    const choose = (k: string, name: string) => { if (!confirm(`${e.due > Date.now() / 1000 ? `The result isn't expected until ${date(e.due)}. Is it really official? ` : ""}Result of "${e.title}": ${name}. ${linked ? "People can object for 24 hours, then it is final." : "This can't be undone."} Are you sure?`)) return; if (linked && !wallet) return ask("wallet");
      void run("Sending…", async (step) => {
        if (linked) { step("Check your wallet…"); await write(config.chainId, config.contract, "vote", [e.markets.map((m) => BigInt(m.chain!.id)), e.markets.map((m) => k === "void" ? 3 : e.multi ? (String(m.id) === k ? 1 : 2) : k === "yes" ? 1 : 2)]); await api("staff/sync", {}); toast("Your answer is on Base."); }
        else { const r = await api<{decided: boolean; votes: number; need: number}>("staff/vote", {event: e.id, answer: k}); toast(r.decided ? "Decided. Everyone who was right has been paid." : `Saved. ${r.votes} of ${r.need} agree so far.`); }
        await Promise.all([load(), reload()]); }); };
    return <li key={e.id}><b>{e.icon} {e.title}</b><p className="rules">{e.rules}</p><p className="mute">Source: {e.source}{linked && " · decided on Base"}</p>
      {votes.length > 0 && <p className="mute">{votes.map((v) => `${short(v.address)}: ${options.find(([k]) => k === v.answer)?.[1]}`).join(" · ")}</p>}
      {proposed ? <p>Result given: {e.markets.map((m) => `${m.label} ${RESULT[m.chain!.proposed]}`).join(", ")}. Final {date(Math.max(...e.markets.map((m) => m.chain!.readyAt)), true)}, unless someone objects.</p>
        : d.staff.approver && <div className="chips">{options.map(([k, n]) => <button key={k} disabled={!!busy} onClick={() => choose(k, n)}>{n}</button>)}</div>}</li>; })}</ul></>;
}

function NewsDesk({d, load}: P) {
  const {reload} = useApp(), [busy, run] = useBusy(), set = (id: number, b: object) => run("…", async () => { await api("staff/news", {id, ...b}); await Promise.all([load(), reload()]); });
  if (!d.news.length) return <p className="empty">No headlines yet. They are read from Nigerian publishers every few minutes.<br />{d.feeds.map((f) => `${f.name}: ${f.v ? f.v : "not read yet"}`).join(" · ")}</p>;
  return <><p>Headlines come in on their own. Pin the important ones, hide the wrong ones, or tie one to a question.</p><p className="mute">{d.feeds.map((f) => `${f.name}: ${f.v ? f.v : "not read yet"}`).join(" · ")}</p><ul className="desk">{d.news.map((n) => <li key={n.id}><a href={n.url} target="_blank" rel="noopener noreferrer"><b>{n.title}</b></a><p className="mute">{n.source} · {ago(n.at)}{n.hidden && " · hidden"}</p><div className="chips"><button disabled={!!busy} onClick={() => set(n.id, {pinned: !n.pinned})}>{n.pinned ? "Unpin" : "Pin"}</button><button disabled={!!busy} onClick={() => set(n.id, {hidden: !n.hidden})}>{n.hidden ? "Show" : "Hide"}</button>
    <select value={n.eventId ?? 0} aria-label="Question" onChange={(e) => void set(n.id, {event: Number(e.target.value)})}><option value={0}>No question</option>{d.events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></div></li>)}</ul></>;
}

interface Stats { total: Record<string, number>; series: {day: number; trades: number; volume: number; people: number; joined: number}[]; categories: {category: string; questions: number; volume: number; cVolume: number; cFees: number}[]; top: {id: number; title: string; volume: number; cVolume: number; cFees: number}[]; people: {address: string; name: string; creator: number; approver: number}[]; log: {address: string; what: string; at: number}[]; settings: Record<string, string> }
const Tile = ({t, v, s}: {t: string; v: ReactNode; s?: string}) => <div><dt>{t}</dt><dd>{v}</dd>{s && <small>{s}</small>}</div>;

function Bars({s}: {s: Stats["series"]}) {
  const [k, setK] = useState<"people" | "trades" | "joined" | "volume">("people"), [at, setAt] = useState(-1), v = s.map((x) => (k === "volume" ? x.volume / 1e6 : x[k])), max = Math.max(...v, 1), day = (d: number) => new Date(d * 1000).toLocaleDateString("en-GB", {day: "numeric", month: "short", timeZone: "UTC"});
  return <div className="bars"><nav className="cats small">{([["people", "People trading"], ["trades", "Trades"], ["joined", "New people"], ["volume", "Points traded"]] as const).map(([x, t]) => <button key={x} className={x === k ? "on" : ""} onClick={() => setK(x)}>{t}</button>)}</nav>
    <p className="mute">{at < 0 ? `Last 14 days. Highest day: ${max === 1 && !Math.max(...v) ? 0 : max.toLocaleString("en", {maximumFractionDigits: 0})}` : `${day(s[at]!.day)}: ${v[at]!.toLocaleString("en", {maximumFractionDigits: 0})}`}</p>
    <div className="plot" onPointerLeave={() => setAt(-1)}>{v.map((x, i) => <button key={i} aria-label={`${day(s[i]!.day)}: ${Math.round(x)}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)}><i style={{height: `${(x / max) * 100}%`}} className={at === i ? "on" : ""} /></button>)}</div>
    <p className="ends"><span>{day(s[0]!.day)}</span><span>{day(s.at(-1)!.day)}</span></p></div>;
}

function Dev({load, money}: P & {money: () => void}) {
  const {config, wallet, ask, toast, reload} = useApp(), [busy, run] = useBusy(), st = useLoad(() => api<Stats>("staff/stats"), [], 60_000), [v, setV] = useState<Record<string, string>>({}), [who, setWho] = useState({address: "", name: "", creator: true, approver: false});
  const c = useLoad(async () => { if (!config.contract) return null; const r = <T,>(f: string) => read<T>(config.chainId, config.contract, f); const [later, vault, owner, dollar, paused, cap, deposit, fees, need, judges] = await Promise.all([canPostpone(config.chainId, config.contract).catch(() => true), r<string>("vault"), r<string>("owner"), dollarOf(config.chainId, config.contract), r<boolean>("paused"), r<bigint>("marketCap"), r<bigint>("objectionDeposit"), r<bigint>("feesReady"), r<bigint>("approvals"), r<string[]>("getApprovers")]); return {later, need: Number(need), judges, vault, owner, old: !dollar, paused, cap, deposit, fees, held: await usdcOf(config.chainId, dollar ? config.contract : vault)}; }, [config.contract, config.chainId], 30_000);
  if (!st.d) return <p className="empty">{st.err || "Loading…"}</p>;
  const {total: t, settings: s} = st.d, val = (k: string) => v[k] ?? s[k]!, dirty = Object.keys(v).filter((k) => v[k] !== s[k]);
  const all = async (m: string) => { toast(m); await Promise.all([st.load(), load(), reload(), c.load()]); };
  const save = (b: Record<string, string>, m = "Saved.") => run("Saving…", async () => { await api("staff/settings", b); setV({}); await all(m); });
  const tx = (f: string, a: unknown[], m: string) => wallet ? run("Check your wallet…", async () => { await write(config.chainId, config.contract, f, a); await all(m); }) : ask("wallet");
  const input = (k: string, label: string, hint?: string) => <label key={k}>{label}{hint && <small>{hint}</small>}<input inputMode="decimal" value={val(k)} onChange={(e) => setV({...v, [k]: e.target.value})} /></label>;
  return <div className="dev">
    <section><h2>People</h2><dl className="tiles"><Tile t="Joined" v={t.users!.toLocaleString("en")} s={`${t.newToday} in the last day`} /><Tile t="Traded, last day" v={t.active1} s={`${t.active7} in the last week`} /><Tile t="Trades" v={t.trades!.toLocaleString("en")} s={`${pts(t.volume!)} points`} /><Tile t="Questions open" v={t.open} s={`${t.waiting} waiting, ${t.done} finished`} /></dl><Bars s={st.d.series} /></section>
    <section><h2>USDC and fees</h2><dl className="tiles"><Tile t="Fees earned" v={usd(t.cFees!)} s="all time" /><Tile t="Fees to collect" v={c.d ? usd(Number(c.d.fees)) : "–"} /><Tile t="Traded" v={usd(t.cVolume!)} /><Tile t="Held for users" v={usd(t.cHeld!)} s={`${t.cMarkets} on Base`} /></dl>
      <div className="scroll"><table><thead><tr><th>Subject</th><th>Questions</th><th>Points</th><th>USDC</th><th>Fees</th></tr></thead><tbody>{st.d.categories.map((x) => <tr key={x.category}><td>{x.category}</td><td>{x.questions}</td><td>{pts(x.volume)}</td><td>{usd(x.cVolume)}</td><td>{usd(x.cFees)}</td></tr>)}</tbody></table></div>
      <h3>Biggest questions</h3><div className="scroll"><table><thead><tr><th>Question</th><th>Points</th><th>USDC</th><th>Fees</th></tr></thead><tbody>{st.d.top.map((x) => <tr key={x.id}><td><Link to={`/q/${x.id}`}>{x.title}</Link></td><td>{pts(x.volume)}</td><td>{usd(x.cVolume)}</td><td>{usd(x.cFees)}</td></tr>)}</tbody></table></div></section>
    <section><h2>Fee rates for new USDC questions</h2><p className="mute">In basis points: 400 = 4%. Fee = shares × rate × price × (1 − price), so 4% means at most 1¢ on a 50¢ share. Open questions keep their rate. The highest allowed is 1000.</p>
      <div className="two">{CATEGORIES.filter((k) => s.focus === "all" || k === "Politics").map((k) => { const r = Number(val(`fee.${k}`)) || 0; return input(`fee.${k}`, k, `Highest: ${(r / 400).toFixed(2)}¢ a share. Standard: ${FEE_RATES[k]}`); })}</div></section>
    <section><h2>Free points</h2><div className="two">{input("start", "Points when joining")}{input("daily", "Points each day")}{input("seed", "Depth of new questions", "Higher: prices move less with each trade")}{input("approvals", "Approvers who must agree", "For points. For USDC use the button under USDC contract")}{input("blocked", "Countries without USDC", "Two-letter codes with commas, no spaces. Ask your lawyer")}</div>
      {dirty.length > 0 && <button className="btn main" disabled={!!busy} onClick={() => save(Object.fromEntries(dirty.map((k) => [k, v[k]!])))}>{busy || "Save changes"}</button>}
</section>
    <section><h2>What the site is about</h2><div className="chips">{([["election", "Elections only"], ["all", "All of Nigeria"]] as const).map(([k, t]) => <button key={k} disabled={!!busy} aria-pressed={s.focus === k} className={s.focus === k ? "on" : ""} onClick={() => s.focus !== k && void save({focus: k}, k === "all" ? "All subjects are shown again." : "The site is about the elections only.")}>{t}</button>)}</div>
      <p className="mute">Elections only hides sports, crypto, weather and the other subjects everywhere. Nothing is deleted.</p></section>
    <section><h2>Staff</h2><p className="mute">Creators can open questions. Approvers decide results. For USDC they must also be added on the contract, which asks for your wallet.</p>
      <ul className="desk">{st.d.people.map((p) => <li key={p.address}><b>{p.name}</b> <span className="mute">{short(p.address)} · {[p.creator && "creator", p.approver && "approver"].filter(Boolean).join(", ") || "removed"}</span><div className="chips"><button onClick={() => setWho({address: p.address, name: p.name, creator: !!p.creator, approver: !!p.approver})}>Change</button>
        {config.contract && <><button disabled={!!busy} onClick={() => tx("setCreator", [p.address, !!p.creator], p.creator ? "Can open USDC questions." : "Can no longer open USDC questions.")}>{p.creator ? "Allow" : "Remove"} creator on Base</button><button disabled={!!busy} onClick={() => tx("setApprover", [p.address, !!p.approver], p.approver ? "Approver in 48 hours." : "No longer an approver on Base.")}>{p.approver ? "Add" : "Remove"} approver on Base</button></>}</div></li>)}</ul>
      <form className="note" onSubmit={(e) => { e.preventDefault(); void run("Saving…", async () => { await api("staff/person", who); setWho({address: "", name: "", creator: true, approver: false}); await all("Saved."); }); }}><div className="two"><label>Name<input value={who.name} onChange={(e) => setWho({...who, name: e.target.value})} required /></label><label>Wallet address<input value={who.address} onChange={(e) => setWho({...who, address: e.target.value.trim()})} placeholder="0x…" required /></label></div>
        <label className="tick"><input type="checkbox" checked={who.creator} onChange={(e) => setWho({...who, creator: e.target.checked})} />Can create questions</label><label className="tick"><input type="checkbox" checked={who.approver} onChange={(e) => setWho({...who, approver: e.target.checked})} />Can approve results</label><button className="btn main" disabled={!!busy}>{busy || "Save person"}</button></form></section>
    <section><h2>USDC contract</h2>{!config.contract ? <Deploy saved={() => all("Contract deployed and saved.")} chainId={Number(s.chainId)} /> : <>
      <p><a href={`${SCAN}/address/${config.contract}`} target="_blank" rel="noopener noreferrer">{config.contract}</a><br /><span className="mute">{NETWORK}</span></p>
      {c.d?.old && !t.cMarkets && <><p className="warn"><b>This is the first version. It has no emergency withdrawal.</b> No question is open on it, so nothing is lost by replacing it. Deploy the new one here, before you open a question.</p>
        <Deploy again saved={() => all("The new contract is deployed and saved.")} chainId={Number(s.chainId)} /></>}
      {c.d && !c.d.old && !c.d.later && !t.cMarkets && <details className="note"><summary><b>A newer contract is ready</b></summary><p>It can also move a closing time later when an election is postponed. The one deployed now can't. No question is open on it, so you can replace it now. If you sent it any USDC or ETH, take that out first in Withdraw &amp; pause.</p>
        <Deploy again saved={() => all("The new contract is deployed and saved.")} chainId={Number(s.chainId)} /></details>}
      {c.d?.old && !t.cMarkets ? null : c.d ? <><dl className="facts"><dt>Owner</dt><dd>{short(c.d.owner)}</dd><dt>Decides results</dt><dd>{c.d.judges.map(short).join(", ")}{c.d.judges.length > 1 && ` (${c.d.need} must agree)`}</dd><dt>Most money per question</dt><dd>{usd(Number(c.d.cap))}</dd><dt>Objection deposit</dt><dd>{usd(Number(c.d.deposit))}</dd><dt>USDC held now</dt><dd>{usd(Number(c.d.held))}</dd><dt>Vault</dt><dd><a href={`${SCAN}/address/${c.d.vault}`} target="_blank" rel="noopener noreferrer">{short(c.d.vault)}</a></dd></dl>
        <div className="chips"><button disabled={!!busy} onClick={() => { const a = prompt("Most USDC one question may hold", String(Number(c.d!.cap) / 1e6)), b = a && prompt("Objection deposit in USDC", String(Number(c.d!.deposit) / 1e6)); if (a && b && Number(a) > 0 && Number(b) >= 0) void tx("setLimits", [BigInt(Math.round(Number(a) * 1e6)), BigInt(Math.round(Number(b) * 1e6))], "Limits saved."); }}>Change limits</button>
          {c.d.judges.length > 1 && <button disabled={!!busy} onClick={() => { const n = Number(prompt("How many approvers must agree?", String(c.d!.need))); if (Number.isInteger(n) && n > 0 && n <= c.d!.judges.length) void tx("setApprovals", [BigInt(n)], "Saved."); }}>Approvers who must agree</button>}</div>
        <p><button className="btn main" onClick={money}>Withdraw or pause</button></p></> : <p className="mute">{c.err || "Reading the contract…"}</p>}
      <p><button className={s.real === "1" ? "btn line" : "btn main"} disabled={!!busy || (s.real !== "1" && !!c.d?.old)} onClick={() => (s.real === "1" || confirm("This shows REAL MONEY trading to everyone. Has a lawyer cleared it and has the contract been checked by an outside auditor?")) && void save({real: s.real === "1" ? "0" : "1"}, s.real === "1" ? "The USDC side is hidden." : "The USDC side is live.")}>{s.real === "1" ? "Hide the USDC side" : "Show the USDC side to everyone"}</button></p>
      <p className="mute">The source code is not published. Basescan shows only the compiled code.</p></>}</section>
    <section><h2>What staff did</h2><ul className="log">{st.d.log.map((l, i) => <li key={i}>{l.what} <small>{short(l.address)} · {ago(l.at)}</small></li>)}</ul></section>
  </div>;
}

/** Where to, how much, and a button. The wallet is typed or pasted each time; nothing is fixed. */
function Out({all, label, note, busy, danger, send}: {all: number; label: string; note?: string; busy: string; danger?: boolean; send: (to: string, amount: bigint) => Promise<unknown> | void}) {
  const {wallet} = useApp(), [to, setTo] = useState(""), [text, setText] = useState(""), n = Math.round((Number(text) || 0) * 1e6), good = /^0x[0-9a-f]{40}$/i.test(to);
  return <form className="note" onSubmit={(e) => { e.preventDefault(); void Promise.resolve(send(to, BigInt(n))).then(() => setText("")); }}>
    <label>Send to<input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x… any wallet you choose" /></label>
    {wallet && to.toLowerCase() !== wallet.toLowerCase() && <button type="button" className="copy" onClick={() => setTo(wallet)}>Use my connected wallet {short(wallet)}</button>}
    <label>Amount in USDC<input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder="0" /></label>
    <div className="chips"><Part all={all} set={setText} /></div>
    {to && !good && <p className="mute">That is not a wallet address yet.</p>}{n > all && <p className="mute">There is only {usd(all)}.</p>}{note && <p className="mute">{note}</p>}
    <button className={danger ? "btn main red" : "btn main"} disabled={!!busy || !good || n <= 0 || n > all}>{busy || label}</button></form>;
}

/** Withdrawals and the emergency stop. Everything here is a call the contract allows only its owner to make. */
function Money({d, load}: P) {
  const {config, wallet, ask, toast, reload} = useApp(), [busy, run] = useBusy(), [f, setF] = useState({to: "", amount: "", token: ""});
  const ended = d.events.filter((e) => e.done && e.markets.some((m) => m.chain)), ids = ended.flatMap((e) => e.markets.filter((m) => m.chain).map((m) => m.chain!.id));
  const c = useLoad(async () => {
    if (!config.contract) return null;
    const r = <T,>(n: string, a: unknown[] = []) => read<T>(config.chainId, config.contract, n, a);
    const dollar = await dollarOf(config.chainId, config.contract);
    const [vault, owner, paused, fees, spare, list] = await Promise.all([r<string>("vault"), r<string>("owner"), r<boolean>("paused"), r<bigint>("feesReady"), r<bigint>("spare"), r<[{seedLeft: bigint; creator: string; settled: boolean}[], number[]]>("getMarkets", [ids.map(BigInt)])]);
    const [held, users, missing] = await Promise.all([usdcOf(config.chainId, dollar ? config.contract : vault), dollar ? supplyOf(config.chainId, dollar) : 0n, dollar ? r<bigint>("missing") : 0n]);
    return {old: !dollar, owner, paused, fees: Number(fees), spare, users: Number(users), missing, seeds: new Map(ids.map((id, i) => [id, {left: Number(list[0][i]!.seedLeft), settled: list[0][i]!.settled, by: list[0][i]!.creator}])), held: Number(held)};
  }, [config.contract, config.chainId, ids.join()], 30_000);
  const tx = (n: string, a: unknown[], t: string) => wallet ? run("Check your wallet…", async () => { await write(config.chainId, config.contract, n, a); toast(t); await Promise.all([c.load(), load(), reload()]); }) : ask("wallet");
  const pausedHere = config.paused, halt = (on: boolean) => c.d && !wallet ? ask("wallet") : run("Pausing…", async (step) => {
    // The site first, because it is instant. Then Base, where the wallet has to agree.
    if (pausedHere !== on) { await api("staff/settings", {paused: on ? "1" : "0"}); await reload(); }
    if (c.d && c.d.paused !== on) { step("Check your wallet…"); await write(config.chainId, config.contract, "setPaused", [on]); await c.load(); }
    toast(on ? "Everything is paused." : "Trading is on again.");
  });
  const good = (a: string) => /^0x[0-9a-f]{40}$/i.test(a), raw = BigInt(Math.round((Number(f.amount) || 0) * 1e6)), x = c.d, notOwner = !!x && !!wallet && wallet.toLowerCase() !== x.owner.toLowerCase();
  const all = config.paused && (!config.contract || !!x?.paused), any = config.paused || !!x?.paused;
  const back = ended.map((e) => ({e, list: e.markets.flatMap((m) => { const s = m.chain && x?.seeds.get(m.chain.id); return s && (s.left > 0 || !s.settled) ? [{id: m.chain!.id, ...s}] : []; })})).filter((r) => r.list.length);
  return <div className="dev">
    <section><h2>Pause everything</h2><p>{all ? <b>Buying is paused on every question.</b> : any ? <b>Only half paused. Press Pause everything to finish.</b> : "Trading is on."}</p>
      <p className="mute">One press stops buying on all questions, {x ? "points and USDC. Your wallet asks once, because USDC is paused on Base itself" : "for everyone"}. {x?.missing ? "Selling and collecting are stopped too, until the emergency money is back." : "People can still sell and collect."} To pause one question only, use Questions.</p><div className="chips">
      {!all && <button disabled={!!busy || (!!config.contract && !x)} onClick={() => confirm("Pause buying on every question?") && void halt(true)}>{busy || "Pause everything"}</button>}
      {any && <button disabled={!!busy || !!x?.missing} onClick={() => void halt(false)}>{busy || "Resume everything"}</button>}</div></section>
    {!config.contract ? <section><h2>Withdraw</h2><p className="empty">Withdrawals open here once the contract is deployed. You do that in Dev.</p></section> : !x ? <p className="empty">{c.err || "Reading the contract…"}</p> : <>
      {notOwner && <p className="warn">Connect the owner wallet {short(x.owner)} to withdraw.</p>}
      <section><h2>Emergency withdrawal</h2>{x.old ? <p className="warn">The contract deployed now is the first version and can't do this. Open Dev and deploy the new one.</p> : <>
        <p><b className="big">{usd(x.held)}</b> in the contract now. {usd(x.users)} is needed to back all shares.</p>
        <p className="mute">For a hack or a serious fault only. It moves the USDC, users' money included, to the wallet you choose, and pauses everything. Until all of it is back, nobody can buy, sell or collect, so nobody loses their place. Users see a notice.</p>
        {x.missing > 0n && <div className="warn"><p><b>{usd(Number(x.missing))} is away.</b> Send it back to open the market again. You can do it here from the connected wallet, or send USDC on Base to the contract address from any wallet.</p>
          <div className="chips"><button disabled={!!busy} onClick={() => wallet ? run("Check your wallet…", async () => { const mine = await usdcOf(config.chainId, wallet); if (!mine) throw new Error("The connected wallet holds no USDC. Connect the wallet that has it."); await payUsdc(config.chainId, config.contract, mine < x.missing ? mine : x.missing); toast(mine < x.missing ? "Part of it is back." : "All of it is back. Press Resume everything."); await c.load(); }) : ask("wallet")}>{busy || "Send it back"}</button><button onClick={() => void navigator.clipboard.writeText(config.contract).then(() => toast("Contract address copied."))}>Copy contract address</button></div></div>}
        <Out all={x.held} label="Withdraw now" danger busy={busy} note="Check every letter of the address. A transfer can't be undone." send={(to, amount) => { if (!wallet) return ask("wallet"); if (!confirm(`EMERGENCY: move ${usd(Number(amount))} to ${to}? Everything is paused, and users can't sell or collect until it is back.`)) return; return run("Check your wallet…", async () => {
          await write(config.chainId, config.contract, "emergencyWithdraw", [to, amount]); toast("Withdrawn. Everything is paused."); await api("staff/settings", {paused: "1"}); await Promise.all([c.load(), load(), reload()]); }); }} /></>}</section>
      <section><h2>Fees</h2><p><b className="big">{usd(x.fees)}</b> ready.</p>
        {!x.old && <Out all={x.fees} label="Withdraw fees" busy={busy} send={(to, amount) => tx("withdrawFees", [to, amount], "Fees sent.")} />}</section>
      <section><h2>Starting money</h2><p className="mute">What is left of the money that opened a question. After the question ends, the wallet that put it in can send it to any wallet.</p>
        {back.length ? <ul className="desk">{back.map(({e, list}) => <li key={e.id}><b>{e.icon} {e.title}</b><p className="mute">{list.every((s) => s.settled) ? usd(list.reduce((a, s) => a + s.left, 0)) : "Worked out when you withdraw."} Put in by {short(list[0]!.by)}</p><div className="chips"><button disabled={!!busy} onClick={() => { if (!wallet) return ask("wallet"); const to = prompt("Wallet to send it to (0x…)", list[0]!.by)?.trim(); if (!to) return; if (!good(to)) return toast("That is not a wallet address.", true); void run("Check your wallet…", async () => { for (const s of list) await write(config.chainId, config.contract, "returnSeed", [BigInt(s.id), to]); toast("The starting money was sent."); await c.load(); }); }}>Withdraw</button></div></li>)}</ul> : <p className="empty">Nothing to withdraw yet.</p>}</section>
      <section><h2>Sent by mistake</h2><p>{x.spare ? <><b>{usd(Number(x.spare))}</b> USDC reached the contract and belongs to nobody.</> : "No stray USDC in the contract."} If someone sent money or another token to the contract address by accident, send it back from here.</p>
        <p className="mute">ETH can't get stuck here. The contract refuses it, so it stays with the person who tried to send it. Wrapped ETH (WETH) is a token: use its address below.</p>
        <form className="note" onSubmit={(e) => { e.preventDefault(); if (!wallet) return ask("wallet"); void run("Check your wallet…", async () => {
          const token = f.token || await read<string>(config.chainId, config.contract, "usdc"), amount = f.token ? await tokenOf(config.chainId, f.token, config.contract) : raw;
          if (!amount) throw new Error("There is none of that token in the contract.");
          await write(config.chainId, config.contract, "rescue", [token, f.to, amount]); setF({to: "", amount: "", token: ""}); toast("Sent."); await c.load(); }); }}>
          <label>Send to<input value={f.to} onChange={(e) => setF({...f, to: e.target.value.trim()})} placeholder="0x…" /></label>
          <div className="two"><label>Amount in USDC<input inputMode="decimal" value={f.amount} disabled={!!f.token} onChange={(e) => setF({...f, amount: e.target.value})} placeholder={String(Number(x.spare) / 1e6)} /></label><label>Or another token's address<input value={f.token} onChange={(e) => setF({...f, token: e.target.value.trim()})} placeholder="0x… sends all of it" /></label></div>
          <div className="chips"><Part all={Number(x.spare)} off={!!f.token} set={(amount) => setF({...f, amount})} /></div>
          <button className="btn main" disabled={!!busy || !good(f.to) || (f.token ? !good(f.token) : raw <= 0n || raw > x.spare)}>{busy || "Send"}</button></form></section>
</>}
  </div>;
}

function Deploy({saved, chainId, again}: {saved: () => Promise<void>; chainId: number; again?: boolean}) {
  const {wallet, ask, toast} = useApp(), [busy, run] = useBusy(), [g, setG] = useState(() => { const kept = {cap: "1000", deposit: "20"}; try { return {...kept, ...JSON.parse(store.get("cv.deploy.form") ?? "{}") as typeof kept}; } catch { return kept; } });
  // Kept on this device, so a reload in the middle doesn't lose what was typed.
  const f = g, setF = (x: typeof g) => { setG(x); store.set("cv.deploy.form", JSON.stringify(x)); };
  const ok = Number(f.cap) >= 1 && Number(f.deposit) >= 0;
  // Say what is missing, instead of only a grey button.
  const need = halfDeployed(true) ? [] : [!(Number(f.cap) >= 1) && "The most one question may hold must be 1 USDC or more.", !(Number(f.deposit) >= 0) && "Check the objection deposit."].filter(Boolean) as string[];
  return <div className="form"><p>{!again && "Not deployed yet. "}It goes on Base, and your wallet pays a small network fee in ETH.</p>
    <p className="warn">Real money. The vault that issues the shares has been audited. Our own part, which holds the USDC, is tested, but no outside auditor has checked it yet. Start with a low limit per question.</p>
    <p><b>Only your wallet{wallet && ` ${short(wallet)}`} decides the results.</b> <span className="mute">It also becomes the owner, and is the only one that can withdraw fees or make an emergency withdrawal, to any wallet you choose. Keep it safe: whoever controls it controls all the money.</span></p>
    <div className="two"><label>Most USDC one question may hold<input inputMode="decimal" value={f.cap} onChange={(e) => setF({...f, cap: e.target.value})} /></label><label>Objection deposit (USDC)<input inputMode="decimal" value={f.deposit} onChange={(e) => setF({...f, deposit: e.target.value})} /></label></div>
    <p className="mute">Your wallet asks twice: once for the vault that issues the shares (Gnosis Conditional Tokens, the same open and audited contract Polymarket uses, unchanged) and once for our market contract.</p>
    {!!wallet && need.length > 0 && <div className="warn"><b>Before you can deploy:</b><ul>{need.map((x) => <li key={x}>{x}</li>)}</ul></div>}
    <button className="btn main" disabled={!!busy || (!!wallet && !ok && !halfDeployed(true))} onClick={() => wallet ? run("Check your wallet…", async (step) => { const contract = await deploy(chainId, [wallet], BigInt(Math.round(Number(f.cap) * 1e6)), BigInt(Math.round(Number(f.deposit) * 1e6)), step, (x) => api("staff/settings", {contract: x, chainId: String(chainId)})); await saved(); toast(`Deployed at ${contract}`); }) : ask("wallet")}>{busy || (!wallet ? "Connect wallet" : halfDeployed() ? "Continue the deployment" : `Deploy on ${NETWORK}`)}</button>
    {!busy && halfDeployed() && <p className="mute">Your last deployment stopped halfway. Continue goes on from there, without paying again. <button type="button" className="copy" onClick={() => { if (confirm("Forget the half-finished deployment and start again? You pay the network fee again.")) { forgetDeploy(); setF({...f}); } }}>Start again</button></p>}</div>;
}
