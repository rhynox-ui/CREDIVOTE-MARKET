// Free points: joining, trading and paying out. Points have no money value.
import {buy, sell, price} from "../shared/math.ts";
import {NO, VOID, YES, type Me, type Position} from "../shared/types.ts";
import {Bad, now, random, settings, sha} from "./db.ts";

export async function join(db: D1Database, rawName: unknown, ip: string) {
  const name = String(rawName ?? "").trim().replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N}_ .-]{3,20}$/u.test(name)) throw new Bad("Pick a name of 3 to 20 letters or numbers.");
  const s = await settings(db), t = now();
  const ipKey = (await sha(`credivote:${ip}`)).slice(0, 20);
  const today = await db.prepare("SELECT COUNT(*) n FROM users WHERE ip=? AND created_at>?").bind(ipKey, t - 86400).first<{n: number}>();
  if ((today?.n ?? 0) >= 5) throw new Bad("Too many new accounts from this connection today. Try again tomorrow.", 429);
  const token = random(), start = Math.round(Number(s.start) * 1e6);
  const r = await db.prepare("INSERT INTO users(name,token,balance,granted,ip,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING").bind(name, await sha(token), start, start, ipKey, t).run();
  if (!r.meta.changes) throw new Bad("That name is taken. Try another one.");
  return {token};
}

export async function userId(db: D1Database, token: string | null): Promise<number> {
  const row = token ? await db.prepare("SELECT id FROM users WHERE token=?").bind(await sha(token)).first<{id: number}>() : null;
  if (!row) throw new Bad("Join first: pick a name and get your free points.", 401);
  return row.id;
}

export async function me(db: D1Database, id: number): Promise<Me> {
  const u = (await db.prepare("SELECT id, name, balance, daily_at dailyAt FROM users WHERE id=?").bind(id).first<Omit<Me, "positions">>())!;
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
  if ((await settings(db)).paused === "1") throw new Bad("Trading is paused for a moment.");
  for (let attempt = 0; attempt < 4; attempt++) {
    const t = now();
    const m = await db.prepare("SELECT m.y, m.n, m.ver, m.result, e.closes_at c, e.hidden h FROM markets m JOIN events e ON e.id=m.event_id WHERE m.id=?").bind(o.market).first<{y: number; n: number; ver: number; result: number; c: number; h: number}>();
    if (!m || m.h) throw new Bad("This question is not available.", 404);
    if (m.result || m.c <= t) throw new Bad("Trading on this question is closed.");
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

export async function leaders(db: D1Database) {
  const {results} = await db.prepare(`SELECT u.name, CAST(u.balance-u.granted+COALESCE(SUM(p.yes*(m.n*1.0/(m.y+m.n))+p.no*(m.y*1.0/(m.y+m.n))),0) AS INTEGER) profit, COUNT(p.market_id) questions
    FROM users u JOIN positions p ON p.user_id=u.id JOIN markets m ON m.id=p.market_id GROUP BY u.id ORDER BY profit DESC LIMIT 50`).all<{name: string; profit: number; questions: number}>();
  return results;
}
