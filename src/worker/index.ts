import {price} from "../shared/math.ts";
import {type Category, type ChainState, type Config, type EventView, type Faces, type NewsView, type Stats} from "../shared/types.ts";
import {link, reader, syncNow} from "./chain.ts";
import {verify} from "./verify.ts";
import {Bad, ensureTables, now, settings, type Env, type Settings} from "./db.ts";
import {FEEDS, readNews} from "./news.ts";
import * as points from "./points.ts";
import * as staff from "./staff.ts";

type Req = Request & {cf?: {country?: string}};
interface Row { id: number; title: string; category: Category; icon: string; rules: string; source: string; closes_at: number; due: number; created_at: number; multi: number; featured: number; hidden: number; done: number; paused: number; keywords: string; state: string; image: string }
interface M { id: number; event_id: number; label: string; y: number; n: number; vol: number; result: number; chain: string | null }

const configOf = (s: Settings, country = ""): Config => ({real: s.real === "1", blocked: s.blocked.split(",").includes(country), paused: s.paused === "1", chainId: Number(s.chainId), contract: s.contract, start: Number(s.start), daily: Number(s.daily), focus: s.focus});
const config = async (db: D1Database, country = "") => configOf(await settings(db), country);

export async function events(db: D1Database, where = "e.hidden=0", ...args: (number | string)[]): Promise<EventView[]> {
  const t = now() - 86400;
  const pick = `SELECT e.id FROM events e WHERE ${where} ORDER BY e.done, e.featured DESC, e.created_at DESC LIMIT 400`;
  const [es, ms, old] = await db.batch([
    db.prepare(`SELECT * FROM events e WHERE ${where} ORDER BY e.done, e.featured DESC, e.created_at DESC LIMIT 400`).bind(...args),
    db.prepare(`SELECT id, event_id, label, y, n, vol, result, chain FROM markets WHERE event_id IN (${pick}) ORDER BY id`).bind(...args),
    // The last price from before 24 hours ago, for the daily change.
    db.prepare(`SELECT market_id, real, p, MAX(at) FROM prices WHERE at<=${t} AND market_id IN (SELECT id FROM markets WHERE event_id IN (${pick})) GROUP BY market_id, real`).bind(...args),
  ]);
  const was = new Map((old!.results as {market_id: number; real: number; p: number}[]).map((r) => [`${r.market_id}:${r.real}`, r.p]));
  return (es!.results as unknown as Row[]).map((e) => {
    const mine = (ms!.results as unknown as M[]).filter((m) => m.event_id === e.id);
    const start = mine.length > 1 ? 1 / mine.length : 0.5;
    return {
      id: e.id, title: e.title, category: e.category, icon: e.icon, rules: e.rules, source: e.source, closesAt: e.closes_at, due: e.due, createdAt: e.created_at,
      multi: !!e.multi, featured: !!e.featured, hidden: !!e.hidden, done: !!e.done, paused: !!e.paused, keywords: e.keywords, state: e.state, image: e.image,
      markets: mine.map((m) => {
        const chain = m.chain ? JSON.parse(m.chain) as ChainState : null, p = price(m.y, m.n), cp = chain ? price(chain.yes, chain.no) : null;
        const cwas = was.get(`${m.id}:1`);
        return {id: m.id, label: m.label, yes: m.y, no: m.n, volume: m.vol, result: m.result, p, change: p - (was.get(`${m.id}:0`) ?? start), chain, cp, cchange: cp !== null && cwas !== undefined ? cp - cwas : 0};
      }),
    };
  });
}

const NEWS = "n.id, n.title, n.url, n.source, n.at, n.category, n.pinned, n.hidden, n.event_id eventId, n.image";
/** The public only sees stories that have their picture. */
/** The newest of each subject, so no single one fills the page. */
const mixed = (each: number) => `n.id IN (SELECT id FROM (SELECT n.id, ROW_NUMBER() OVER (PARTITION BY n.category ORDER BY n.pinned DESC, n.at DESC) place FROM news n WHERE ${SEEN}) WHERE place<=${each})`;
const SEEN = "n.hidden=0 AND (n.image<>'' OR n.pinned=1)";
const news = async (db: D1Database, where: string, limit: number, ...args: (number | string)[]) =>
  (await db.prepare(`SELECT ${NEWS} FROM news n WHERE ${where} ORDER BY n.pinned DESC, n.at DESC LIMIT ${limit}`).bind(...args).all<NewsView>()).results.map((n) => ({...n, pinned: !!n.pinned, hidden: !!n.hidden}));

/** Only stories about the elections, not everything a politician does. */
const VOTE = /\b(2027|inec|elections?|electoral|electorate|campaigns?|rall(y|ies)|candidates?|candidacy|presidential|governorship|guber|running mate|pvcs?|ballots?|voters?|votes?|voting|polls?|polling|primary election|primaries|(?<!remi )tinubu|shettima|atiku|(peter )?(?<!mikel )obi|kwankwaso|makinde|sandy onor|apc|adc|ndc|apm|pdp)\b/i;
export const aboutVote = (n: {title: string; pinned?: boolean; eventId?: number | null}) => !!n.pinned || !!n.eventId || VOTE.test(n.title);
const voteNews = async (db: D1Database, limit: number) => (await news(db, `n.category='Politics' AND ${SEEN}`, 200)).filter(aboutVote).slice(0, limit);

/** The 109 Senate seats have their own page, so the home page stays light. */
const SEAT = "e.title LIKE 'Who will win the % Senate seat in 2027?'";
let cached: {db: D1Database; at: number; v: Stats} | null = null;
/** Counting every trader reads the whole table, so twice a minute is enough. */
async function homeStats(db: D1Database): Promise<Stats> {
  const t = now();
  if (cached?.db === db && t - cached.at < 30) return cached.v;
  const v = (await db.prepare(`SELECT (SELECT COUNT(DISTINCT user_id) FROM trades) traders, (SELECT COALESCE(SUM(amount),0) FROM trades WHERE at>?) today, (SELECT COUNT(*) FROM events e WHERE e.hidden=0 AND e.done=0 AND e.closes_at>? AND ${SEAT}) seats`).bind(t - 86400, t).first<Stats>())!;
  cached = {db, at: t, v};
  return v;
}

async function history(db: D1Database, event: number, real: number, from: number) {
  // At most about 200 points a line: the last price in each slice of time.
  const slice = Math.max(60, Math.floor((now() - from) / 200));
  const {results} = await db.prepare(`SELECT market_id m, MAX(at) t, p FROM prices WHERE real=? AND at>=? AND market_id IN (SELECT id FROM markets WHERE event_id=?) GROUP BY market_id, at/${slice} ORDER BY t`).bind(real, from, event).all<{m: number; t: number; p: number}>();
  return results;
}

/** Everyone asks for the home page every half minute, so one answer serves them all for five seconds. */
let front: {db: D1Database; at: number; v: object} | null = null;
async function home(db: D1Database) {
  if (front?.db === db && Date.now() - front.at < 5000) return front.v;
  // The long texts are only needed on a question's own page.
  const s = await settings(db), only = s.focus !== "all";
  const [faces, stats, list, stories] = await Promise.all([staff.faces(db), homeStats(db), events(db, `e.hidden=0 AND NOT (${SEAT})${only ? " AND e.category='Politics'" : ""}`), only ? voteNews(db, 12) : news(db, mixed(3), 30)]);
  const v = {front: staff.frontOf(s.front, s.focus), faces: facesOf(faces, list, true), stats, events: list.map((e) => ({...e, rules: "", source: "", keywords: e.state ? "" : e.keywords.split(",").slice(0, 4).join(",")})), news: stories};
  front = {db, at: Date.now(), v};
  return v;
}
/** Only the photos these questions show, and on the home page those of the governors. */
function facesOf(all: Faces, list: EventView[], states = false) {
  const need = new Set(list.flatMap((e) => e.markets.map((m) => m.label.toLowerCase())));
  return Object.fromEntries(Object.entries(all).filter(([k]) => need.has(k) || (states && k.startsWith("governor of "))));
}
let seats: {db: D1Database; at: number; v: object} | null = null;
async function senate(db: D1Database) {
  if (seats?.db === db && Date.now() - seats.at < 10_000) return seats.v;
  const [all, list] = await Promise.all([staff.faces(db), events(db, `e.hidden=0 AND ${SEAT}`)]);
  const v = {faces: facesOf(all, list), events: list.map((e) => ({...e, rules: "", source: "", keywords: ""}))};
  seats = {db, at: Date.now(), v};
  return v;
}
interface Kept { at: number; v: object; s: Settings }
const KEPT = "https://kept.credivote/home5";
/** The home page's content for the first view, from Cloudflare's nearest cache. An older copy is given at once and renewed behind it; the page asks for the newest numbers itself right after. */
async function first(env: Env, later: (p: Promise<unknown>) => void): Promise<Kept> {
  const cache = typeof caches === "undefined" ? null : (caches as unknown as {default: Cache}).default;
  const make = async () => {
    await ensureTables(env.DB);
    const [s, v] = await Promise.all([settings(env.DB), home(env.DB)]), k: Kept = {at: Date.now(), v, s};
    await cache?.put(KEPT, new Response(JSON.stringify(k), {headers: {"cache-control": "public, max-age=3600"}}));
    return k;
  };
  const old = await cache?.match(KEPT).then((r) => r?.json<Kept>(), () => undefined);
  if (!old) return make();
  if (Date.now() - old.at > 10_000) later(make().catch((e) => console.error(e)));
  return old;
}

async function api(req: Req, env: Env, url: URL): Promise<unknown> {
  const db = env.DB, path = url.pathname.slice(5), post = req.method === "POST";
  await ensureTables(db);
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  let b: Record<string, unknown> = {};
  if (post) {
    front = null;
    if (env.LIMITER && !(await env.LIMITER.limit({key: ip})).success) throw new Bad("Slow down a little and try again.", 429);
    // Only staff may send something as big as a photo.
    const big = Number(req.headers.get("content-length") ?? 0) > 20_000;
    if (big && !(/^staff\/(create|edit|face)$/.test(path) && Number(req.headers.get("content-length")) < staff.PHOTO + 20_000 && await staff.staff(env, req.headers.get("x-staff"), "creator"))) throw new Bad("Too long.");
    b = await req.json<Record<string, unknown>>().catch(() => ({}));
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new Bad("Bad request.");
  } else if (req.method !== "GET") throw new Bad("Not found.", 404);
  const user = () => points.userId(db, req.headers.get("x-user"));
  const me = async (id: number) => { const m = await points.me(db, id); return {...m, staff: !!m.wallet && !!await staff.role(env, m.wallet)}; };
  const who = (need?: "owner" | "creator" | "approver") => staff.staff(env, req.headers.get("x-staff"), need);

  switch (`${req.method} ${path}`) {
    case "GET home": return {config: await config(db, req.cf?.country), ...await home(db)};
    case "GET senate": return senate(db);
    case "GET news": return {news: (await settings(db)).focus === "all" ? await news(db, mixed(40), 200) : await voteNews(db, 120)};
    case "GET leaders": return {leaders: await points.leaders(db, url.searchParams.get("period") ?? "", url.searchParams.get("by") ?? "")};
    case "GET activity": return {trades: await points.activity(db)};
    // Every question the person holds or held, even when it is too old for the home page.
    case "GET portfolio": { const id = await user(); return {events: await events(db, "e.hidden=0 AND e.id IN (SELECT m.event_id FROM markets m JOIN positions p ON p.market_id=m.id WHERE p.user_id=?)", id)}; }
    case "GET me": return me(await user());
    case "POST join": return points.join(db, b.name, ip);
    case "POST daily": { const id = await user(); await points.daily(db, id); return me(id); }
    case "POST name": { const id = await user(); await points.rename(db, id, b.name); return me(id); }
    case "POST comment": { const id = await user(), e = Number(b.event); await points.comment(db, id, e, b.text); return {comments: await points.comments(db, e)}; }
    case "POST comment/delete": { const id = await user(); await db.prepare("UPDATE comments SET hidden=1 WHERE id=? AND user_id=?").bind(Number(b.id), id).run(); return {ok: true}; }
    case "POST wallet/nonce": return staff.nonce(db);
    case "POST wallet/login": { const a = await staff.proven(env, url.host, b), {token} = await points.walletIn(db, a, req.headers.get("x-user"), ip); return {token, staff: (await staff.session(env, a))?.token ?? null, me: await me(await points.userId(db, token))}; }
    case "POST wallet/out": await points.signOut(db, req.headers.get("x-user")); return {ok: true};
    case "POST trade": { const id = await user(); const f = await points.trade(db, id, {market: Number(b.market), yes: b.yes === true, buy: b.buy === true, amount: Number(b.amount), min: Number(b.min ?? 0)}); return {...f, me: await me(id)}; }

    case "POST staff/nonce": return staff.nonce(db);
    case "POST staff/login": return staff.login(env, url.host, b);
    case "GET staff/me": return who();
    case "GET staff/desk": {
      const s = await who();
      const [faces, ev, votes, set, nw, feeds] = await Promise.all([staff.faces(db), events(db, "1=1"), db.prepare("SELECT v.event_id event, v.address, v.answer FROM votes v JOIN events e ON e.id=v.event_id WHERE e.done=0").all(), settings(db), news(db, "1=1", 40), db.prepare("SELECT k, v FROM settings WHERE k LIKE 'feed.%'").all<{k: string; v: string}>()]);
      const seen = new Map(feeds.results.map((r) => [r.k.slice(5), r.v]));
      return {faces, staff: s, events: ev, votes: votes.results, settings: set, news: nw, feeds: FEEDS.map((f) => ({name: f.name, v: seen.get(f.name) ?? ""}))};
    }
    case "POST staff/create": return staff.createEvent(db, await who("creator"), b);
    case "POST staff/face": await staff.saveFace(db, await who("creator"), b); return {ok: true};
    case "POST staff/election": return staff.openElection(db, await who("creator"));
    case "POST staff/states": return staff.createStates(db, await who("creator"));
    case "POST staff/edit": { const s = await who("creator"); if (b.featured !== undefined && !s.owner) throw new Bad("Only the owner can feature a question.", 403); await staff.editEvent(db, s, Number(b.id), b); return {ok: true}; }
    case "POST staff/link": { const s = await who("creator"), set = await settings(db); if (!set.contract) throw new Bad("Deploy the contract first."); await link(db, reader(env, set), Number(b.event), Array.isArray(b.ids) ? b.ids.map(Number) : []); await staff.note(db, s, `Opened in USDC: question ${b.event}`).run(); return {ok: true}; }
    case "POST staff/verify": await who("owner"); return verify(env, true);
    case "POST staff/sync": await who(); return {synced: await syncNow(env)};
    case "POST staff/vote": return staff.vote(db, await who("approver"), Number(b.event), String(b.answer), staff.owners(env));
    case "POST staff/news": {
      const s = await who("creator"), id = Number(b.id);
      await db.batch([
        ...(typeof b.hidden === "boolean" ? [db.prepare("UPDATE news SET hidden=? WHERE id=?").bind(+b.hidden, id)] : []),
        ...(typeof b.pinned === "boolean" ? [db.prepare("UPDATE news SET pinned=? WHERE id=?").bind(+b.pinned, id)] : []),
        ...(b.event !== undefined ? [db.prepare("UPDATE news SET event_id=(SELECT id FROM events WHERE id=?) WHERE id=?").bind(Number(b.event), id)] : []),
        staff.note(db, s, `News ${id} changed`),
      ]);
      return {ok: true};
    }
    case "POST staff/comment": {
      const s = await who(), hide = b.hidden !== false;
      const c = await db.prepare("SELECT u.name, c.text FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?").bind(Number(b.id)).first<{name: string; text: string}>();
      if (!c) throw new Bad("Comment not found.", 404);
      await db.batch([db.prepare("UPDATE comments SET hidden=? WHERE id=?").bind(+hide, Number(b.id)), staff.note(db, s, `${hide ? "Hid" : "Showed"} a comment by ${c.name}: ${c.text}`)]);
      return {ok: true};
    }
    case "GET staff/stats": await who("owner"); return staff.stats(db);
    case "POST staff/front": return staff.setFront(db, await who("creator"), b);
    case "POST staff/settings": await staff.setSettings(db, await who("owner"), b); return {ok: true};
    case "POST staff/person": await staff.setPerson(db, await who("owner"), b); return {ok: true};
  }
  const m = !post && /^event\/(\d{1,12})$/.exec(path);
  if (m) {
    const id = Number(m[1]), [e] = await events(db, "e.id=? AND e.hidden=0", id);
    if (!e) throw new Bad("Question not found.", 404);
    const days = {"1d": 1, "1w": 7, "1m": 30}[url.searchParams.get("range") ?? ""], from = days ? now() - days * 86400 : e.createdAt;
    const real = url.searchParams.get("real") === "1" ? 1 : 0;
    return {faces: facesOf(await staff.faces(db), [e]), event: e, config: await config(db, req.cf?.country), history: await history(db, id, real, from), news: await news(db, `${SEEN} AND n.event_id=?`, 8, id), trades: await points.eventTrades(db, id), holders: await points.holders(db, id), comments: await points.comments(db, id)};
  }
  const p = !post && /^user\/(\d{1,12})$/.exec(path);
  if (p) return points.profile(db, Number(p[1]));
  throw new Bad("Not found.", 404);
}

const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]!);
const ABOUT = "Who will win Nigeria's 2027 elections? Back your candidate, state by state, and see what everyone else thinks. A prediction market, not a real vote.";
/** The site's page with the question's own title, so a link sent on WhatsApp or X shows what it is about. */
export async function preview(page: string, env: Env, url: URL) {
  let share = `${url.origin}/share.jpg`, size = `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`;
  let title = "Credivote Market", about = ABOUT;
  const id = Number(/^\/q\/(\d{1,12})$/.exec(url.pathname)?.[1]);
  if (id) {
    await ensureTables(env.DB);
    const [e] = await events(env.DB, "e.id=? AND e.hidden=0", id);
    if (e) {
      const top = [...e.markets].sort((a, b) => b.p - a.p), say = (m: (typeof top)[number]) => `${m.label || "Yes"} ${Math.round(m.p * 100)}%`;
      title = e.title;
      if (e.image) { share = e.image.startsWith("/") ? url.origin + e.image : e.image; size = ""; }
      about = e.done ? `Result: ${e.multi ? e.markets.find((m) => m.result === 1)?.label ?? "void" : ["", "Yes", "No", "Void"][e.markets[0]!.result]}.` : `${top.slice(0, 3).map(say).join(" · ")}. What do you think? Trade with free points on Credivote Market.`;
    }
  }
  const tag = `<meta property="og:title" content="${html(title)}"><meta property="og:description" content="${html(about)}"><meta name="twitter:site" content="@Creditvote"><meta property="og:type" content="website"><meta property="og:url" content="${html(url.origin + url.pathname)}"><meta property="og:image" content="${html(share)}">${size}<meta name="twitter:card" content="summary_large_image">`;
  return page.replace(/<title>[^<]*<\/title>/, () => `<title>${html(title)}${id && title !== "Credivote Market" ? " | Credivote Market" : ""}</title>`).replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${html(about)}">`).replace("<!--share-->", () => tag);
}

const HEADERS = {"content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff"};
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) {
      // Every page is the same file. Cloudflare keeps a copy of it for each address and can go on giving out the one from before
      // an update, so ask for it by one address that is new each minute.
      const file = /\.\w+$/.test(url.pathname) || req.method !== "GET", r = await env.ASSETS.fetch(file ? req : new Request(`${url.origin}/?m=${Math.floor(Date.now() / 60_000)}`) as unknown as typeof req);
      // A file that isn't here (yet) must say so. Otherwise a phone keeps the page itself as that script, for a year, and stays blank.
      if (file && r.headers.get("content-type")?.includes("text/html")) return new Response("Not found", {status: 404, headers: {"cache-control": "no-store"}});
      if (!r.headers.get("content-type")?.includes("text/html") || req.method !== "GET" || r.status !== 200) return r;
      const page = await r.text(), headers = new Headers(r.headers);
      headers.delete("etag"); headers.delete("content-length");
      const data = first(env, (p) => ctx?.waitUntil(p)).then((k) => JSON.stringify({config: configOf(k.s, (req as Req).cf?.country), ...k.v}).replace(/</g, "\\u003c"), (e) => { console.error(e); return ""; });
      const text = await preview(page, env, url).catch((e) => { console.error(e); return page; }), cut = text.lastIndexOf("</body>"), {readable, writable} = new TransformStream<Uint8Array, Uint8Array>();
      // The page goes out at once, so its files download while the content is being read. The content follows in the same answer.
      const out = writable.getWriter(), put = (t: string) => out.write(new TextEncoder().encode(t));
      const work = (async () => { await put(text.slice(0, cut)); const d = await data; if (d) await put(`<script id="home" type="application/json">${d}</script>`); await put(text.slice(cut)); await out.close(); })().catch((e) => console.error(e));
      ctx?.waitUntil(work);
      headers.set("cache-control", "no-cache");
      return new Response(readable, {headers});
    }
    const shot = /^\/api\/photo\/([0-9a-f]{48})$/.exec(url.pathname)?.[1];
    if (shot && req.method === "GET") {
      const p = await env.DB.prepare("SELECT type, data FROM photos WHERE id=?").bind(shot).first<{type: string; data: string}>().catch(() => null);
      if (!p) return new Response("Not found", {status: 404, headers: {"cache-control": "no-store"}});
      return new Response(Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0)), {headers: {"content-type": p.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'"}});
    }
    try {
      return new Response(JSON.stringify(await api(req as unknown as Req, env, url)), {headers: HEADERS});
    } catch (e) {
      if (!(e instanceof Bad)) console.error(e);
      return new Response(JSON.stringify({error: e instanceof Bad ? e.message : /D1|overload|timed? ?out|connection/i.test(String(e)) ? "The server was slow just now. Nothing was lost. Try again in a moment." : "Something went wrong. Try again."}), {status: e instanceof Bad ? e.status : 500, headers: HEADERS});
    }
  },
  async scheduled(c, env) {
    await ensureTables(env.DB);
    // Set by hand in the database when the owner asks for the election questions to be opened for them.
    const [owner] = staff.owners(env);
    if (owner && (await env.DB.prepare("DELETE FROM settings WHERE k='open' RETURNING v").first<{v: string}>())?.v === "election") await staff.openElection(env.DB, {address: owner, owner: true, creator: true, approver: true, name: "Owner"});
    const minute = Math.floor(c.scheduledTime / 60_000);
    const jobs = await Promise.allSettled([syncNow(env), verify(env), readNews(env.DB, minute), points.saveDay(env.DB)]);
    for (const j of jobs) if (j.status === "rejected") console.error(String(j.reason));
  },
} satisfies ExportedHandler<Env>;
