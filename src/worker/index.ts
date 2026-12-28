import {price} from "../shared/math.ts";
import {type Category, type ChainState, type Config, type EventView, type NewsView, type Stats} from "../shared/types.ts";
import {link, reader, syncNow} from "./chain.ts";
import {Bad, ensureTables, now, settings, type Env} from "./db.ts";
import {FEEDS, readNews} from "./news.ts";
import * as points from "./points.ts";
import * as staff from "./staff.ts";

interface Row { id: number; title: string; category: Category; icon: string; rules: string; source: string; closes_at: number; created_at: number; multi: number; featured: number; hidden: number; done: number; keywords: string; state: string }
interface M { id: number; event_id: number; label: string; y: number; n: number; vol: number; result: number; chain: string | null }

async function config(db: D1Database): Promise<Config> {
  const s = await settings(db);
  return {real: s.real === "1", paused: s.paused === "1", chainId: Number(s.chainId), contract: s.contract, start: Number(s.start), daily: Number(s.daily)};
}

export async function events(db: D1Database, where = "e.hidden=0", ...args: (number | string)[]): Promise<EventView[]> {
  const t = now() - 86400;
  const pick = `SELECT e.id FROM events e WHERE ${where} ORDER BY e.done, e.featured DESC, e.created_at DESC LIMIT 200`;
  const [es, ms, old] = await db.batch([
    db.prepare(`SELECT * FROM events e WHERE ${where} ORDER BY e.done, e.featured DESC, e.created_at DESC LIMIT 200`).bind(...args),
    db.prepare(`SELECT id, event_id, label, y, n, vol, result, chain FROM markets WHERE event_id IN (${pick}) ORDER BY id`).bind(...args),
    // The last price from before 24 hours ago, for the daily change.
    db.prepare(`SELECT market_id, real, p, MAX(at) FROM prices WHERE at<=${t} AND market_id IN (SELECT id FROM markets WHERE event_id IN (${pick})) GROUP BY market_id, real`).bind(...args),
  ]);
  const was = new Map((old!.results as {market_id: number; real: number; p: number}[]).map((r) => [`${r.market_id}:${r.real}`, r.p]));
  return (es!.results as unknown as Row[]).map((e) => {
    const mine = (ms!.results as unknown as M[]).filter((m) => m.event_id === e.id);
    const start = mine.length > 1 ? 1 / mine.length : 0.5;
    return {
      id: e.id, title: e.title, category: e.category, icon: e.icon, rules: e.rules, source: e.source, closesAt: e.closes_at, createdAt: e.created_at,
      multi: !!e.multi, featured: !!e.featured, hidden: !!e.hidden, done: !!e.done, keywords: e.keywords, state: e.state,
      markets: mine.map((m) => {
        const chain = m.chain ? JSON.parse(m.chain) as ChainState : null, p = price(m.y, m.n), cp = chain ? price(chain.yes, chain.no) : null;
        const cwas = was.get(`${m.id}:1`);
        return {id: m.id, label: m.label, yes: m.y, no: m.n, volume: m.vol, result: m.result, p, change: p - (was.get(`${m.id}:0`) ?? start), chain, cp, cchange: cp !== null && cwas !== undefined ? cp - cwas : 0};
      }),
    };
  });
}

const NEWS = "n.id, n.title, n.url, n.source, n.at, n.category, n.pinned, n.hidden, n.event_id eventId";
const news = async (db: D1Database, where: string, limit: number, ...args: (number | string)[]) =>
  (await db.prepare(`SELECT ${NEWS} FROM news n WHERE ${where} ORDER BY n.pinned DESC, n.at DESC LIMIT ${limit}`).bind(...args).all<NewsView>()).results.map((n) => ({...n, pinned: !!n.pinned, hidden: !!n.hidden}));

let cached: {db: D1Database; at: number; v: Stats} | null = null;
/** Counting every trader reads the whole table, so twice a minute is enough. */
async function homeStats(db: D1Database): Promise<Stats> {
  const t = now();
  if (cached?.db === db && t - cached.at < 30) return cached.v;
  const v = (await db.prepare("SELECT (SELECT COUNT(DISTINCT user_id) FROM trades) traders, (SELECT COALESCE(SUM(amount),0) FROM trades WHERE at>?) today").bind(t - 86400).first<Stats>())!;
  cached = {db, at: t, v};
  return v;
}

async function history(db: D1Database, event: number, real: number, from: number) {
  // At most about 200 points a line: the last price in each slice of time.
  const slice = Math.max(60, Math.floor((now() - from) / 200));
  const {results} = await db.prepare(`SELECT market_id m, MAX(at) t, p FROM prices WHERE real=? AND at>=? AND market_id IN (SELECT id FROM markets WHERE event_id=?) GROUP BY market_id, at/${slice} ORDER BY t`).bind(real, from, event).all<{m: number; t: number; p: number}>();
  return results;
}

async function api(req: Request, env: Env, url: URL): Promise<unknown> {
  const db = env.DB, path = url.pathname.slice(5), post = req.method === "POST";
  await ensureTables(db);
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  let b: Record<string, unknown> = {};
  if (post) {
    if (env.LIMITER && !(await env.LIMITER.limit({key: ip})).success) throw new Bad("Slow down a little and try again.", 429);
    if (Number(req.headers.get("content-length") ?? 0) > 20_000) throw new Bad("Too long.");
    b = await req.json<Record<string, unknown>>().catch(() => ({}));
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new Bad("Bad request.");
  } else if (req.method !== "GET") throw new Bad("Not found.", 404);
  const user = () => points.userId(db, req.headers.get("x-user"));
  const who = (need?: "owner" | "creator" | "approver") => staff.staff(env, req.headers.get("x-staff"), need);

  switch (`${req.method} ${path}`) {
    // The long texts are only needed on a question's own page.
    case "GET home": return {config: await config(db), stats: await homeStats(db), events: (await events(db)).map((e) => ({...e, rules: "", source: "", keywords: ""})), news: await news(db, "n.hidden=0", 12)};
    case "GET news": return {news: await news(db, "n.hidden=0", 80)};
    case "GET leaders": return {leaders: await points.leaders(db)};
    case "GET me": return points.me(db, await user());
    case "POST join": return points.join(db, b.name, ip);
    case "POST daily": { const id = await user(); await points.daily(db, id); return points.me(db, id); }
    case "POST trade": { const id = await user(); const f = await points.trade(db, id, {market: Number(b.market), yes: b.yes === true, buy: b.buy === true, amount: Number(b.amount), min: Number(b.min ?? 0)}); return {...f, me: await points.me(db, id)}; }

    case "POST staff/nonce": return staff.nonce(db);
    case "POST staff/login": return staff.login(env, url.host, b);
    case "GET staff/me": return who();
    case "GET staff/desk": {
      const s = await who();
      const [ev, votes, set, nw] = [await events(db, "1=1"), (await db.prepare("SELECT v.event_id event, v.address, v.answer FROM votes v JOIN events e ON e.id=v.event_id WHERE e.done=0").all()).results, await settings(db), await news(db, "1=1", 40)];
      const seen = new Map((await db.prepare("SELECT k, v FROM settings WHERE k LIKE 'feed.%'").all<{k: string; v: string}>()).results.map((r) => [r.k.slice(5), r.v]));
      return {staff: s, events: ev, votes, settings: set, news: nw, feeds: FEEDS.map((f) => ({name: f.name, v: seen.get(f.name) ?? ""}))};
    }
    case "POST staff/create": return staff.createEvent(db, await who("creator"), b);
    case "POST staff/states": return staff.createStates(db, await who("creator"));
    case "POST staff/edit": { const s = await who("creator"); if (b.featured !== undefined && !s.owner) throw new Bad("Only the owner can feature a question.", 403); await staff.editEvent(db, s, Number(b.id), b); return {ok: true}; }
    case "POST staff/link": { const s = await who("creator"), set = await settings(db); if (!set.contract) throw new Bad("Deploy the contract first."); await link(db, reader(env, set), Number(b.event), Array.isArray(b.ids) ? b.ids.map(Number) : []); await staff.note(db, s, `Opened in USDC: question ${b.event}`).run(); return {ok: true}; }
    case "POST staff/sync": await who(); return {synced: await syncNow(env)};
    case "POST staff/vote": return staff.vote(db, await who("approver"), Number(b.event), String(b.answer));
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
    case "GET staff/stats": await who("owner"); return staff.stats(db);
    case "POST staff/settings": await staff.setSettings(db, await who("owner"), b); return {ok: true};
    case "POST staff/person": await staff.setPerson(db, await who("owner"), b); return {ok: true};
  }
  const m = !post && /^event\/(\d{1,12})$/.exec(path);
  if (m) {
    const id = Number(m[1]), [e] = await events(db, "e.id=? AND e.hidden=0", id);
    if (!e) throw new Bad("Question not found.", 404);
    const days = {"1d": 1, "1w": 7, "1m": 30}[url.searchParams.get("range") ?? ""], from = days ? now() - days * 86400 : e.createdAt;
    const real = url.searchParams.get("real") === "1" ? 1 : 0;
    const {results: trades} = await db.prepare("SELECT t.id, u.name, t.market_id market, t.yes, t.buy, t.amount, t.shares, t.at FROM trades t JOIN users u ON u.id=t.user_id WHERE t.market_id IN (SELECT id FROM markets WHERE event_id=?) ORDER BY t.id DESC LIMIT 20").bind(id).all();
    return {event: e, config: await config(db), history: await history(db, id, real, from), news: await news(db, "n.hidden=0 AND n.event_id=?", 8, id), trades};
  }
  throw new Bad("Not found.", 404);
}

const HEADERS = {"content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff"};
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return new Response(JSON.stringify(await api(req as unknown as Request, env, url)), {headers: HEADERS});
    } catch (e) {
      if (!(e instanceof Bad)) console.error(e);
      return new Response(JSON.stringify({error: e instanceof Bad ? e.message : "Something went wrong. Try again."}), {status: e instanceof Bad ? e.status : 500, headers: HEADERS});
    }
  },
  async scheduled(c, env) {
    await ensureTables(env.DB);
    const minute = Math.floor(c.scheduledTime / 60_000);
    const jobs = await Promise.allSettled([syncNow(env), readNews(env.DB, minute)]);
    for (const j of jobs) if (j.status === "rejected") console.error(String(j.reason));
  },
} satisfies ExportedHandler<Env>;
