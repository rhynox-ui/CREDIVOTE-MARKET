// Free points: joining, trading and paying out. Points have no money value.
import {buy, sell, price} from "../shared/math.ts";
import {NO, VOID, YES, type Act, type CommentView, type Holder, type Leader, type Me, type Position, type Profile} from "../shared/types.ts";
import {Bad, now, random, settings, sha} from "./db.ts";

function cleanName(raw: unknown) {
  const name = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N}_ .-]{3,20}$/u.test(name)) throw new Bad("Pick a name of 3 to 20 letters or numbers.");
  if (/credi\s*vote|admin|official|support|moderator|\binec\b/i.test(name)) throw new Bad("That name is reserved. Try another one.");
  return name;
}
/** Phones on one Nigerian network often share an address, so the limit is loose. Points are worth nothing. */
const PER_ADDRESS = 30;
async function make(db: D1Database, name: string, ip: string, wallet: string | null) {
  const s = await settings(db), t = now(), ipKey = (await sha(`credivote:${ip}`)).slice(0, 20);
  const today = await db.prepare("SELECT COUNT(*) n FROM users WHERE ip=? AND created_at>?").bind(ipKey, t - 86400).first<{n: number}>();
  if ((today?.n ?? 0) >= PER_ADDRESS) throw new Bad("Too many new accounts from this connection today. Try again tomorrow.", 429);
  const token = random(), start = Math.round(Number(s.start) * 1e6);
  const r = await db.prepare("INSERT INTO users(name,token,balance,granted,ip,created_at,wallet) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING").bind(name, await sha(token), start, start, ipKey, t, wallet).run();
  return r.meta.changes ? token : null;
}
export async function join(db: D1Database, rawName: unknown, ip: string) {
  const token = await make(db, cleanName(rawName), ip, null);
  if (!token) throw new Bad("That name is taken. Try another one.");
  return {token};
}

/** The wallet's own account if it has one; else the account on this device gets the wallet; else a new account. */
export async function walletIn(db: D1Database, address: string, device: string | null, ip: string) {
  const own = async () => {
    const u = await db.prepare("SELECT id FROM users WHERE wallet=?").bind(address).first<{id: number}>();
    if (!u) return null;
    const token = random();
    await db.prepare("INSERT INTO keys VALUES(?,?,?)").bind(await sha(token), u.id, now()).run();
    return {token};
  };
  const mine = await own();
  if (mine) return mine;
  const here = device ? await userId(db, device).catch(() => null) : null;
  if (here && (await db.prepare("UPDATE OR IGNORE users SET wallet=? WHERE id=? AND wallet IS NULL").bind(address, here).run()).meta.changes) return {token: device!};
  for (const n of [6, 10, 13]) {
    const token = await make(db, `Trader ${address.slice(2, 2 + n)}`, ip, address);
    if (token) return {token};
    const again = await own(); // signed in twice at the same moment
    if (again) return again;
  }
  throw new Bad("Sign-in failed. Try again.");
}
export async function signOut(db: D1Database, token: string | null) {
  if (token) await db.prepare("DELETE FROM keys WHERE token=?").bind(await sha(token)).run();
}

export async function userId(db: D1Database, token: string | null): Promise<number> {
  const h = token ? await sha(token) : "";
  const row = token ? await db.prepare("SELECT id FROM users WHERE token=? UNION ALL SELECT user_id FROM keys WHERE token=? LIMIT 1").bind(h, h).first<{id: number}>() : null;
  if (!row) throw new Bad("Join first: pick a name and get your free points.", 401);
  return row.id;
}

export async function rename(db: D1Database, id: number, raw: unknown) {
  const r = await db.prepare("UPDATE OR IGNORE users SET name=? WHERE id=?").bind(cleanName(raw), id).run();
  if (!r.meta.changes) throw new Bad("That name is taken. Try another one.");
}

export async function me(db: D1Database, id: number): Promise<Omit<Me, "staff">> {
  const u = (await db.prepare("SELECT id, name, wallet, balance, daily_at dailyAt FROM users WHERE id=?").bind(id).first<Omit<Me, "positions" | "staff">>())!;
  const {results} = await db.prepare("SELECT market_id market, yes, no, spent, got FROM positions WHERE user_id=?").bind(id).all<Position>();
  return {...u, positions: results};
}

/** Once a day, counted in Nigerian time (UTC+1). */
export const dayStart = (t: number) => Math.floor((t + 3600) / 86400) * 86400 - 3600;
export async function daily(db: D1Database, id: number) {
  const add = Math.round(Number((await settings(db)).daily) * 1e6), t = now();
  const r = await db.prepare("UPDATE users SET balance=balance+?, granted=granted+?, daily_at=? WHERE id=? AND daily_at<?").bind(add, add, t, id, dayStart(t)).run();
  if (!r.meta.changes) throw new Bad("You already took today's points. Come back tomorrow.");
}

export interface Order { market: number; yes: boolean; buy: boolean; amount: number; min: number }
export async function trade(db: D1Database, user: number, o: Order) {
  if (![o.market, o.amount, o.min].every((x) => Number.isSafeInteger(x) && x >= 0) || o.amount < 1 || o.amount > 1e15) throw new Bad("Check the amount.");
  if (o.buy && (await settings(db)).paused === "1") throw new Bad("Buying is paused for a moment. You can still sell.");
  for (let attempt = 0; attempt < 4; attempt++) {
    const t = now();
    const m = await db.prepare("SELECT m.y, m.n, m.ver, m.result, e.closes_at c, e.hidden h, e.paused s FROM markets m JOIN events e ON e.id=m.event_id WHERE m.id=?").bind(o.market).first<{y: number; n: number; ver: number; result: number; c: number; h: number; s: number}>();
    if (!m || m.h) throw new Bad("This question is not available.", 404);
    if (m.result || m.c <= t) throw new Bad("Trading on this question is closed.");
    if (m.s && o.buy) throw new Bad("Buying on this question is paused for a moment. You can still sell.");
    const have = await db.prepare("SELECT u.balance, COALESCE(p.yes,0) yes, COALESCE(p.no,0) no FROM users u LEFT JOIN positions p ON p.user_id=u.id AND p.market_id=? WHERE u.id=?").bind(o.market, user).first<{balance: number; yes: number; no: number}>();
    if (!have) throw new Bad("Join first.", 401);
    if (o.buy ? have.balance < o.amount : (o.yes ? have.yes : have.no) < o.amount) throw new Bad(o.buy ? "You don't have enough points." : "You don't have that many shares.");
    const pool = {yes: BigInt(m.y), no: BigInt(m.n), rate: 0};
    const f = (o.buy ? buy : sell)(pool, o.yes, BigInt(o.amount));
    const shares = Number(f.shares), amount = Number(f.amount);
    if (!shares || !amount) throw new Bad("That amount is too small.");
    if ((o.buy ? shares : amount) < o.min) throw new Bad("The price just moved. Check it and try again.", 409);
    const d = o.buy ? 1 : -1;
    try {
      // One transaction. The first line fails (NOT NULL) if anything changed since we read it, and that undoes the rest.
      await db.batch([
        db.prepare("INSERT INTO trades(market_id,user_id,yes,buy,amount,shares,at) VALUES((SELECT m.id FROM markets m JOIN events e ON e.id=m.event_id WHERE m.id=? AND m.ver=? AND m.result=0 AND e.closes_at>?),?,?,?,?,?,?)").bind(o.market, m.ver, t, user, +o.yes, +o.buy, amount, shares, t),
        db.prepare("UPDATE markets SET y=?, n=?, vol=vol+?, ver=ver+1 WHERE id=?").bind(Number(f.yes), Number(f.no), amount, o.market),
        db.prepare("UPDATE users SET balance=balance-? WHERE id=?").bind(d * amount, user),
        db.prepare("INSERT OR IGNORE INTO positions(user_id,market_id) VALUES(?,?)").bind(user, o.market),
        db.prepare(`UPDATE positions SET ${o.yes ? "yes=yes" : "no=no"}+?, spent=spent+?, got=got+? WHERE user_id=? AND market_id=?`).bind(d * shares, o.buy ? amount : 0, o.buy ? 0 : amount, user, o.market),
        db.prepare("INSERT INTO prices(market_id,real,at,p) VALUES(?,0,?,?)").bind(o.market, t, price(f.yes, f.no)),
      ]);
      return {shares, amount};
    } catch (e) {
      if (!/constraint/i.test(String(e))) throw e;
    }
  }
  throw new Bad("Many people are trading this right now. Try again.", 409);
}

/** Pays every holder once. A second call for the same question changes nothing. */
export async function settle(db: D1Database, market: number, result: number) {
  if (![YES, NO, VOID].includes(result)) throw new Bad("Choose a result.");
  const pay = result === YES ? "yes" : result === NO ? "no" : "(yes+no)/2";
  try {
    await db.batch([
      db.prepare("INSERT INTO settled(market_id,result,at) VALUES(?,?,?)").bind(market, result, now()),
      db.prepare("UPDATE markets SET result=?, ver=ver+1 WHERE id=?").bind(result, market),
      db.prepare(`UPDATE users SET balance=balance+(SELECT ${pay} FROM positions WHERE user_id=users.id AND market_id=?) WHERE id IN (SELECT user_id FROM positions WHERE market_id=?)`).bind(market, market),
      db.prepare(`UPDATE positions SET got=got+${pay}, yes=0, no=0 WHERE market_id=?`).bind(market),
    ]);
    return true;
  } catch (e) {
    if (/unique|constraint/i.test(String(e))) return false;
    throw e;
  }
}

// What a trader has won or lost so far: points in hand plus open shares at today's price, less the free ones.
const PROFIT = "CAST(u.balance-u.granted+COALESCE(SUM(p.yes*(m.n*1.0/(m.y+m.n))+p.no*(m.y*1.0/(m.y+m.n))),0) AS INTEGER)";
const HELD = "users u JOIN positions p ON p.user_id=u.id JOIN markets m ON m.id=p.market_id";
export const PERIODS: Record<string, number> = {day: 0, week: 7, month: 30};

/** Once a day: writes down everyone's profit. Safe to run again. */
export async function saveDay(db: D1Database, t = now()) {
  const day = dayStart(t);
  if (await db.prepare("SELECT 1 x FROM days WHERE day=? LIMIT 1").bind(day).first()) return;
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO days(day,user_id,profit) SELECT ?, u.id, ${PROFIT} FROM ${HELD} GROUP BY u.id`).bind(day),
    db.prepare("DELETE FROM days WHERE day<?").bind(day - 92 * 86400),
  ]);
}

export async function leaders(db: D1Database, period: string, by: string): Promise<Leader[]> {
  const from = period in PERIODS ? dayStart(now()) - PERIODS[period]! * 86400 : 0, order = by === "volume" ? "volume" : "profit";
  // A trader with no note for that day hadn't traded yet, so they start from zero.
  const {results} = await db.prepare(`WITH a AS (SELECT u.id, u.name, ${PROFIT} profit, COUNT(p.market_id) questions FROM ${HELD} GROUP BY u.id),
    v AS (SELECT user_id, SUM(amount) volume FROM trades WHERE at>=?1 GROUP BY user_id)
    SELECT a.id, a.name, a.questions, a.profit-COALESCE((SELECT profit FROM days WHERE user_id=a.id AND day=?1),0) profit, COALESCE(v.volume,0) volume
    FROM a LEFT JOIN v ON v.user_id=a.id ORDER BY ${order} DESC, a.id LIMIT 50`).bind(from).all<Leader>();
  return from ? results.filter((r) => r.profit || r.volume) : results;
}

const ACT = "SELECT t.id, u.id userId, u.name, e.id event, e.title, e.icon, m.id market, m.label, t.yes, t.buy, t.amount, t.shares, t.at FROM trades t JOIN users u ON u.id=t.user_id JOIN markets m ON m.id=t.market_id JOIN events e ON e.id=m.event_id AND e.hidden=0";
export const activity = async (db: D1Database) => (await db.prepare(`${ACT} ORDER BY t.id DESC LIMIT 60`).all<Act>()).results;
export const eventTrades = async (db: D1Database, event: number) => (await db.prepare(`${ACT} WHERE t.market_id IN (SELECT id FROM markets WHERE event_id=?) ORDER BY t.id DESC LIMIT 20`).bind(event).all<Act>()).results;

export async function profile(db: D1Database, id: number): Promise<Profile> {
  const [u, sum, days, open, trades] = await db.batch([
    db.prepare(`SELECT u.id, u.name, u.created_at joined, CAST(u.balance-u.granted+COALESCE((SELECT SUM(p.yes*(m.n*1.0/(m.y+m.n))+p.no*(m.y*1.0/(m.y+m.n))) FROM positions p JOIN markets m ON m.id=p.market_id WHERE p.user_id=u.id),0) AS INTEGER) profit FROM users u WHERE u.id=?`).bind(id),
    db.prepare("SELECT (SELECT COALESCE(SUM(amount),0) FROM trades WHERE user_id=?1) volume, COUNT(*) questions, COALESCE(MAX(CASE WHEN yes=0 AND no=0 THEN got-spent END),0) best FROM positions WHERE user_id=?1").bind(id),
    db.prepare("SELECT day, profit FROM days WHERE user_id=? ORDER BY day").bind(id),
    db.prepare("SELECT e.id event, m.id market, e.title, e.icon, m.label, p.yes, p.no, CAST(p.yes*(m.n*1.0/(m.y+m.n))+p.no*(m.y*1.0/(m.y+m.n)) AS INTEGER) worth FROM positions p JOIN markets m ON m.id=p.market_id JOIN events e ON e.id=m.event_id AND e.hidden=0 WHERE p.user_id=? AND (p.yes>0 OR p.no>0) ORDER BY worth DESC LIMIT 20").bind(id),
    db.prepare(`${ACT} WHERE t.user_id=? ORDER BY t.id DESC LIMIT 20`).bind(id),
  ]);
  if (!u!.results.length) throw new Bad("That trader was not found.", 404);
  return {...u!.results[0] as object, ...sum!.results[0] as object, days: days!.results, open: open!.results, trades: trades!.results} as Profile;
}

/** The five biggest holders on each side of each answer. */
export async function holders(db: D1Database, event: number): Promise<Holder[]> {
  const side = (s: "yes" | "no") => `SELECT p.market_id market, '${s}' side, p.user_id userId, p.${s} shares, ROW_NUMBER() OVER (PARTITION BY p.market_id ORDER BY p.${s} DESC, p.user_id) k FROM positions p JOIN markets m ON m.id=p.market_id WHERE m.event_id=?1 AND p.${s}>0`;
  return (await db.prepare(`SELECT h.market, h.side, h.userId, u.name, h.shares FROM (${side("yes")} UNION ALL ${side("no")}) h JOIN users u ON u.id=h.userId WHERE h.k<=5 ORDER BY h.shares DESC`).bind(event).all<Holder>()).results;
}

export async function comments(db: D1Database, event: number): Promise<CommentView[]> {
  const {results} = await db.prepare(`SELECT c.id, c.user_id userId, u.name, c.text, c.at,
      (SELECT json_array(p.market_id,p.yes,p.no) FROM positions p JOIN markets m ON m.id=p.market_id WHERE p.user_id=c.user_id AND m.event_id=c.event_id AND (p.yes>0 OR p.no>0) ORDER BY MAX(p.yes,p.no) DESC LIMIT 1) held
    FROM comments c JOIN users u ON u.id=c.user_id WHERE c.event_id=? AND c.hidden=0 ORDER BY c.id DESC LIMIT 60`).bind(event).all<{id: number; userId: number; name: string; text: string; at: number; held: string | null}>();
  return results.map(({held, ...c}) => { const [market, yes, no] = held ? JSON.parse(held) as [number, number, number] : [null, 0, 0]; return {...c, market, yes, no}; });
}
export async function comment(db: D1Database, user: number, event: number, raw: unknown) {
  const text = String(raw ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, "").replace(/\n{3,}/g, "\n\n").trim(), t = now();
  if (!text || text.length > 500) throw new Bad("Write 1 to 500 characters.");
  // Links and wallet addresses are how people get robbed in the comments of sites like this.
  if (/https?:|www\.|\bt\.me\b|\b0x[0-9a-f]{40}\b|[\p{L}\p{N}-]\.(com|net|org|io|xyz|app|ng|me|link|site|online|top|ly|gg|fun|vip|info|live|shop|click|bet)\b/iu.test(text)) throw new Bad("Links and wallet addresses are not allowed in comments.");
  if (!await db.prepare("SELECT 1 x FROM events WHERE id=? AND hidden=0").bind(event).first()) throw new Bad("Question not found.", 404);
  const last = await db.prepare("SELECT COUNT(*) n, MAX(at) at FROM comments WHERE user_id=? AND at>?").bind(user, t - 86400).first<{n: number; at: number | null}>();
  if (last?.at && t - last.at < 15) throw new Bad("Wait a few seconds before you write again.", 429);
  if ((last?.n ?? 0) >= 60) throw new Bad("That is enough for today. Come back tomorrow.", 429);
  await db.prepare("INSERT INTO comments(event_id,user_id,text,at) VALUES(?,?,?,?)").bind(event, user, text, t).run();
}
