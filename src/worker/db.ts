export interface Env { DB: D1Database; ASSETS: Fetcher; LIMITER?: RateLimit; OWNER_WALLET?: string; RPC_URL?: string }
import {DECLARED} from "../shared/types.ts";

const TABLES = [
  // Photos of answers. `label` is the answer in small letters.
  `CREATE TABLE IF NOT EXISTS faces(label TEXT PRIMARY KEY, image TEXT NOT NULL, credit TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '')`,
  // Photos staff add to questions, already made small in the browser. As base64 text.
  `CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, token TEXT NOT NULL UNIQUE, balance INTEGER NOT NULL CHECK(balance>=0), granted INTEGER NOT NULL, daily_at INTEGER NOT NULL DEFAULT 0, ip TEXT, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS users_ip ON users(ip)`,
  `CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '', rules TEXT NOT NULL, source TEXT NOT NULL, closes_at INTEGER NOT NULL, multi INTEGER NOT NULL, keywords TEXT NOT NULL DEFAULT '', featured INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS markets(id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, label TEXT NOT NULL, y INTEGER NOT NULL CHECK(y>0), n INTEGER NOT NULL CHECK(n>0), vol INTEGER NOT NULL DEFAULT 0, ver INTEGER NOT NULL DEFAULT 0, result INTEGER NOT NULL DEFAULT 0, chain_no INTEGER UNIQUE, chain TEXT)`,
  `CREATE INDEX IF NOT EXISTS markets_event ON markets(event_id)`,
  `CREATE TABLE IF NOT EXISTS positions(user_id INTEGER NOT NULL, market_id INTEGER NOT NULL, yes INTEGER NOT NULL DEFAULT 0 CHECK(yes>=0), no INTEGER NOT NULL DEFAULT 0 CHECK(no>=0), spent INTEGER NOT NULL DEFAULT 0, got INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, market_id)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS positions_market ON positions(market_id)`,
  `CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, user_id INTEGER NOT NULL, yes INTEGER NOT NULL, buy INTEGER NOT NULL, amount INTEGER NOT NULL, shares INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS trades_market ON trades(market_id, id)`,
  `CREATE INDEX IF NOT EXISTS trades_at ON trades(at)`,
  `CREATE TABLE IF NOT EXISTS prices(market_id INTEGER NOT NULL, real INTEGER NOT NULL, at INTEGER NOT NULL, p REAL NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS prices_m ON prices(market_id, real, at)`,
  `CREATE TABLE IF NOT EXISTS settled(market_id INTEGER PRIMARY KEY, result INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS votes(event_id INTEGER NOT NULL, address TEXT NOT NULL, answer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(event_id, address))`,
  `CREATE TABLE IF NOT EXISTS staff(address TEXT PRIMARY KEY, name TEXT NOT NULL, creator INTEGER NOT NULL, approver INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, address TEXT NOT NULL, ends INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY, ends INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS news(id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL, source TEXT NOT NULL, category TEXT NOT NULL, at INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, event_id INTEGER)`,
  `CREATE INDEX IF NOT EXISTS news_at ON news(at)`,
  // One more key per device, for people who sign in with a wallet.
  `CREATE TABLE IF NOT EXISTS keys(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, user_id INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS comments_event ON comments(event_id, id)`,
  `CREATE INDEX IF NOT EXISTS comments_user ON comments(user_id, at)`,
  `CREATE INDEX IF NOT EXISTS trades_user ON trades(user_id, id)`,
  // Each trader's profit at the start of each Nigerian day, for the weekly and monthly tables and the profile chart.
  `CREATE TABLE IF NOT EXISTS days(day INTEGER NOT NULL, user_id INTEGER NOT NULL, profit INTEGER NOT NULL, PRIMARY KEY(user_id, day)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, address TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL)`,
];

const ADDED = ["events ADD COLUMN image TEXT NOT NULL DEFAULT ''", "events ADD COLUMN state TEXT NOT NULL DEFAULT ''", "users ADD COLUMN wallet TEXT", "news ADD COLUMN image TEXT NOT NULL DEFAULT ''", "events ADD COLUMN paused INTEGER NOT NULL DEFAULT 0", "events ADD COLUMN due INTEGER NOT NULL DEFAULT 0"];
const ready = new WeakSet<object>();
export async function ensureTables(db: D1Database) {
  if (ready.has(db)) return;
  // One quick look instead of making everything again each time Cloudflare starts a new copy of this Worker.
  const made = `${TABLES.length + ADDED.length}:${TABLES.join().length + ADDED.join().length}`;
  if (await db.prepare("SELECT v FROM settings WHERE k='made'").first<{v: string}>().then((r) => r?.v === made, () => false)) { ready.add(db); return; }
  await db.batch(TABLES.map((t) => db.prepare(t)));
  // Added after the first version, so an older database gets it here.
  for (const add of ADDED)
    await db.prepare(`ALTER TABLE ${add}`).run()
      // The state questions that were already open get the date INEC is expected to give the result.
      .then(() => add.startsWith("events ADD COLUMN due") ? db.prepare("UPDATE events SET due=? WHERE state<>''").bind(DECLARED).run() : null)
      .catch((e: unknown) => { if (!/duplicate column/i.test(String(e))) throw e; });
  await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS users_wallet ON users(wallet) WHERE wallet IS NOT NULL").run();
  await db.prepare("INSERT INTO settings VALUES('made',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(made).run();
  ready.add(db);
}

export const DEFAULTS = {
  real: "0", paused: "0", chainId: "8453", contract: "", start: "1000", daily: "100", seed: "5000", approvals: "1", blocked: "US,CU,IR,KP,SY", front: "", focus: "election", publish: "0",
  "fee.Politics": "400", "fee.Sports": "500", "fee.Economy": "400", "fee.Crypto": "700", "fee.Culture": "500", "fee.Random": "500",
  "fee.Finance": "400", "fee.Geopolitics": "400", "fee.Tech": "400", "fee.Weather": "500",
};
export type Settings = Record<keyof typeof DEFAULTS, string>;
export async function settings(db: D1Database): Promise<Settings> {
  const {results} = await db.prepare("SELECT k, v FROM settings").all<{k: string; v: string}>();
  return {...DEFAULTS, ...Object.fromEntries(results.filter((r) => r.k in DEFAULTS).map((r) => [r.k, r.v]))};
}

export class Bad extends Error { constructor(message: string, readonly status = 400) { super(message); } }
export const now = () => Math.floor(Date.now() / 1000);
export async function sha(text: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export const random = () => [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, "0")).join("");
