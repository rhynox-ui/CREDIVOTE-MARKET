import assert from "node:assert/strict";
import test from "node:test";
import {keccak256, toBytes} from "viem";
import {generatePrivateKey, privateKeyToAccount} from "viem/accounts";
import worker from "../src/worker/index.ts";
import {link, sync, type Read} from "../src/worker/chain.ts";
import {MAP} from "../src/web/map.ts";
import {ensureTables, now, type Env} from "../src/worker/db.ts";
import {classify, match, parseFeed, readNews} from "../src/worker/news.ts";
import {settle, dayStart} from "../src/worker/points.ts";
import {loginText} from "../src/worker/staff.ts";
import {CANDIDATES, refText, STATES, VOTING, type ChainState, type EventView} from "../src/shared/types.ts";
import {fakeD1} from "./d1.ts";

const RULES = "Yes if INEC officially declares it. Later court cases don't change the result.";
async function app() {
  const owner = privateKeyToAccount(generatePrivateKey());
  const env = {DB: fakeD1(), OWNER_WALLET: owner.address} as unknown as Env;
  let ip = 1;
  const call = async (path: string, body?: object | null, headers: Record<string, string> = {}) => {
    const r = await worker.fetch(new Request(`https://x.test/api/${path}`, body ? {method: "POST", body: JSON.stringify(body), headers: {"cf-connecting-ip": `1.1.1.${ip}`, ...headers}} : {headers}) as never, env);
    return {status: r.status, ...(await r.json() as Record<string, any>)} as Record<string, any>;
  };
  const signIn = async (acc = owner) => {
    const {nonce} = await call("staff/nonce", {});
    const signature = await acc.signMessage({message: loginText("x.test", acc.address, nonce)});
    return call("staff/login", {address: acc.address, nonce, signature});
  };
  const boss = {"x-staff": (await signIn()).token as string};
  const join = async (name: string) => { ip++; return {"x-user": (await call("join", {name})).token as string}; };
  const open = (more: object = {}) => call("staff/create", {title: "Will it rain in Abuja tomorrow?", rules: RULES, source: "NiMet", category: "Politics", closesAt: now() + 86400, ...more}, boss);
  const closeNow = (id: number) => env.DB.prepare("UPDATE events SET closes_at=? WHERE id=?").bind(now() - 1, id).run();
  return {env, db: env.DB, call, signIn, boss, join, open, closeNow, owner, setIp: (n: number) => { ip = n; }};
}

test("nobody can create a question except the people the owner adds", async () => {
  const x = await app();
  const body = {title: "Will it rain in Abuja tomorrow?", rules: RULES, source: "NiMet", category: "Politics", closesAt: now() + 9999};
  assert.equal((await x.call("staff/create", body)).status, 401);
  assert.equal((await x.call("staff/create", body, await x.join("Bola"))).status, 401);
  const kemi = privateKeyToAccount(generatePrivateKey());
  assert.equal((await x.signIn(kemi)).status, 403);
  await x.call("staff/person", {address: kemi.address, name: "Kemi", creator: true, approver: false}, x.boss);
  const k = {"x-staff": (await x.signIn(kemi)).token};
  assert.equal((await x.call("staff/create", body, k)).status, 200);
  for (const p of ["staff/person", "staff/settings"]) assert.equal((await x.call(p, {}, k)).status, 403);
  assert.equal((await x.call("staff/stats", null, k)).status, 403);
  assert.equal((await x.call("staff/vote", {event: 1, answer: "yes"}, k)).status, 403);
  assert.equal((await x.call("staff/edit", {id: 1, featured: true}, k)).status, 403);
  // removed: works at once, with the old session
  await x.call("staff/person", {address: kemi.address, name: "Kemi", creator: false, approver: false}, x.boss);
  assert.equal((await x.call("staff/create", body, k)).status, 401);
});

test("staff sign-in: a code works once, and another wallet's signature is refused", async () => {
  const x = await app();
  const {nonce} = await x.call("staff/nonce", {});
  const thief = privateKeyToAccount(generatePrivateKey());
  const message = loginText("x.test", x.owner.address, nonce);
  assert.equal((await x.call("staff/login", {address: x.owner.address, nonce, signature: await thief.signMessage({message})})).status, 403);
  assert.equal((await x.call("staff/login", {address: x.owner.address, nonce, signature: await x.owner.signMessage({message})})).status, 400);
  const other = await x.call("staff/nonce", {});
  const wrongSite = await x.owner.signMessage({message: loginText("evil.test", x.owner.address, other.nonce)});
  assert.equal((await x.call("staff/login", {address: x.owner.address, nonce: other.nonce, signature: wrongSite})).status, 403);
});

test("with no owner set, nobody is the owner", async () => {
  const x = await app();
  (x.env as {OWNER_WALLET?: string}).OWNER_WALLET = undefined;
  assert.equal((await x.call("staff/stats", null, x.boss)).status, 401);
});

test("join, trade and get paid", async () => {
  const x = await app(), {id} = await x.open();
  const ada = await x.join("Ada"), ben = await x.join("Ben");
  const t = await x.call("trade", {market: 1, yes: true, buy: true, amount: 200e6}, ada);
  assert.ok(t.shares > 300e6 && t.shares < 400e6);
  assert.equal(t.me.balance, 800e6);
  await x.call("trade", {market: 1, yes: false, buy: true, amount: 100e6}, ben);
  assert.equal((await x.call("trade", {market: 1, yes: true, buy: true, amount: 900e6}, ada)).error, "You don't have enough points.");
  assert.equal((await x.call("trade", {market: 1, yes: false, buy: false, amount: 1}, ada)).error, "You don't have that many shares.");
  assert.equal((await x.call("trade", {market: 1, yes: true, buy: true, amount: 10e6, min: 1e12}, ada)).status, 409);
  await x.closeNow(id);
  assert.match((await x.call("trade", {market: 1, yes: true, buy: true, amount: 1e6}, ada)).error, /closed/);
  await x.call("staff/settings", {approvals: "1"}, x.boss);
  assert.equal((await x.call("staff/vote", {event: id, answer: "yes"}, x.boss)).decided, true);
  assert.equal((await x.call("me", null, ada)).balance, 800e6 + t.shares);
  assert.equal((await x.call("me", null, ben)).balance, 900e6);
  const l = (await x.call("leaders")).leaders;
  assert.equal(l[0].name, "Ada");
  assert.ok(l[1].profit < 0);
});

test("paying out twice changes nothing", async () => {
  const x = await app(); await x.open();
  const ada = await x.join("Ada");
  await x.call("trade", {market: 1, yes: true, buy: true, amount: 200e6}, ada);
  assert.equal(await settle(x.db, 1, 1), true);
  const {balance} = await x.call("me", null, ada);
  assert.equal(await settle(x.db, 1, 2), false);
  assert.equal((await x.call("me", null, ada)).balance, balance);
});

test("bad amounts are refused and change nothing", async () => {
  const x = await app(); await x.open();
  const ada = await x.join("Ada");
  for (const amount of [-5, 0, 1.5, 1e300, "abc", null]) assert.equal((await x.call("trade", {market: 1, yes: true, buy: true, amount}, ada)).status, 400);
  assert.equal((await x.call("me", null, ada)).balance, 1000e6);
  assert.equal((await x.call("trade", {market: 1, yes: true, buy: true, amount: 1e6})).status, 401);
});

test("results need two approvers, only after closing, and a vote can be changed", async () => {
  const x = await app(), {id} = await x.open();
  assert.match((await x.call("staff/vote", {event: id, answer: "yes"}, x.boss)).error, /Close/);
  await x.closeNow(id);
  assert.equal((await x.call("staff/vote", {event: id, answer: "yes"}, x.boss)).decided, false);
  assert.equal((await x.call("staff/vote", {event: id, answer: "yes"}, x.boss)).decided, false);
  const b = privateKeyToAccount(generatePrivateKey());
  await x.call("staff/person", {address: b.address, name: "Ife", creator: false, approver: true}, x.boss);
  const ife = {"x-staff": (await x.signIn(b)).token};
  assert.equal((await x.call("staff/vote", {event: id, answer: "no"}, ife)).decided, false);
  assert.equal((await x.call("staff/vote", {event: id, answer: "maybe"}, ife)).status, 400);
  assert.equal((await x.call("staff/vote", {event: id, answer: "yes"}, ife)).decided, true);
  assert.equal((await x.call("staff/vote", {event: id, answer: "no"}, ife)).status, 400);
});

test("a question with several answers: chances start equal and one winner pays", async () => {
  const x = await app(), {id} = await x.open({title: "Who will win the election?", answers: ["Ann", "Ben", "Chidi", "Other"]});
  const e = (await x.call(`event/${id}`)).event;
  assert.equal(e.markets.length, 4);
  for (const m of e.markets) { assert.ok(Math.abs(m.p - 0.25) < 1e-6); assert.ok(Math.abs(m.change) < 1e-6); }
  const ada = await x.join("Ada"), t = await x.call("trade", {market: 2, yes: true, buy: true, amount: 100e6}, ada);
  await x.closeNow(id);
  await x.call("staff/settings", {approvals: "1"}, x.boss);
  await x.call("staff/vote", {event: id, answer: "2"}, x.boss);
  assert.equal((await x.call("me", null, ada)).balance, 900e6 + t.shares);
  assert.deepEqual((await x.call(`event/${id}`)).event.markets.map((m: any) => m.result), [2, 1, 2, 2]);
  assert.equal((await x.open({answers: ["One"]})).status, 400);
  assert.equal((await x.open({answers: ["Same", "same"]})).status, 400);
});

test("daily points once a day, names are unique, and one connection can't make many accounts", async () => {
  const x = await app(), ada = await x.join("Ada");
  assert.equal((await x.call("daily", {}, ada)).balance, 1100e6);
  assert.equal((await x.call("daily", {}, ada)).status, 400);
  assert.equal(dayStart(1_800_000_000) % 86400, 82800); // midnight in Nigeria is 23:00 UTC
  x.setIp(99);
  assert.match((await x.call("join", {name: "ada"})).error, /taken/);
  assert.equal((await x.call("join", {name: "<b>x</b>"})).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await x.call("join", {name: `Many ${i}`})).status, 200);
  assert.equal((await x.call("join", {name: "Many 6"})).status, 429);
});

test("hidden questions can't be seen or traded", async () => {
  const x = await app(), {id} = await x.open(), ada = await x.join("Ada");
  await x.call("staff/edit", {id, hidden: true}, x.boss);
  assert.equal((await x.call(`event/${id}`)).status, 404);
  assert.equal((await x.call("home")).events.length, 0);
  assert.equal((await x.call("trade", {market: 1, yes: true, buy: true, amount: 1e6}, ada)).status, 404);
});

test("settings: wrong values refused, USDC needs a contract, fee never above 10%", async () => {
  const x = await app();
  for (const s of [{"fee.Politics": "1001"}, {real: "1"}, {approvals: "0"}, {chainId: "1"}, {nope: "1"}, {contract: "abc"}]) assert.equal((await x.call("staff/settings", s, x.boss)).status, 400, JSON.stringify(s));
  assert.equal((await x.call("staff/settings", {"fee.Politics": "300", paused: "1"}, x.boss)).status, 200);
  assert.equal((await x.call("home")).config.paused, true);
  assert.equal((await x.call("staff/stats", null, x.boss)).settings["fee.Politics"], "300");
});

test("USDC: only the same question can be joined, and the result on Base pays the points side too", async () => {
  const x = await app(), closesAt = now() + 5000, title = "Will it rain in Abuja tomorrow?", {id} = await x.open({closesAt});
  const state: ChainState & {ref: string} = {id: 7, ref: keccak256(toBytes(refText(title, "", RULES))), yes: 1e9, no: 1e9, volume: 0, fees: 0, held: 1e9, closeTime: closesAt, rate: 400, proposed: 0, round: 0, readyAt: 0, result: 0};
  const read: Read = async () => [{...state}];
  await assert.rejects(link(x.db, async () => [{...state, ref: "0x12"}], id, [7]), /not the same/);
  await assert.rejects(link(x.db, async () => [{...state, closeTime: closesAt + 60}], id, [7]), /not the same/);
  await assert.rejects(link(x.db, read, id, [7, 8]), /match/);
  await link(x.db, read, id, [7]);
  await assert.rejects(link(x.db, read, id, [7]), /already/);
  const ada = await x.join("Ada"), t = await x.call("trade", {market: 1, yes: true, buy: true, amount: 100e6}, ada);
  Object.assign(state, {yes: 5e8, no: 2e9, volume: 5e8, fees: 1e7});
  await sync(x.db, read);
  const e = (await x.call(`event/${id}?real=1`));
  assert.equal(e.event.markets[0].cp, 0.8);
  assert.equal(e.history.length, 1);
  // Closed early on Base, by a clock a little ahead of ours: closed here at once too.
  state.closeTime = now() + 20;
  await sync(x.db, read);
  assert.ok((await x.call(`event/${id}`)).event.closesAt <= now());
  assert.match((await x.call("staff/vote", {event: id, answer: "no"}, x.boss)).error, /Base/);
  state.result = 1;
  await sync(x.db, read);
  assert.equal((await x.call("me", null, ada)).balance, 900e6 + t.shares);
  assert.equal((await x.call("home")).events[0].done, true);
  assert.equal((await x.call("staff/stats", null, x.boss)).total.cFees, 1e7);
});

const RSS = `<rss><channel><title>Feed</title><item><title><![CDATA[INEC announces new date for Lagos rerun &#8211; official]]></title><link>https://punchng.com/a?utm_source=rss&x=1</link><pubDate>${new Date().toUTCString()}</pubDate></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item><item><title>Tinubu elsewhere</title><link>https://evil.com/a</link></item>
<item><title>Ten ways to cook rice</title><link>https://punchng.com/rice</link></item><item><title>Naira gains against dollar &amp; pound</title><link>https://www.punchng.com/naira</link></item></channel></rss>`;
test("news: only the publisher's links, only our subjects, tied to the right question, never twice", async () => {
  const x = await app();
  await x.open({title: "Who will win the 2027 election?", keywords: "INEC, election"});
  assert.equal(parseFeed(RSS, "punchng.com", now()).length, 3);
  const get = (async () => new Response(RSS)) as unknown as typeof fetch;
  await readNews(x.db, 5, get); await readNews(x.db, 5, get);
  const {news} = await x.call("news");
  assert.equal(news.length, 2);
  const inec = news.find((n: any) => n.title.startsWith("INEC"));
  assert.equal(inec.title, "INEC announces new date for Lagos rerun – official");
  assert.equal(inec.url, "https://punchng.com/a?x=1");
  assert.equal(inec.eventId, 1);
  assert.equal(news.find((n: any) => n.title.startsWith("Naira")).category, "Economy");
  await x.call("staff/news", {id: inec.id, hidden: true}, x.boss);
  assert.equal((await x.call("news")).news.length, 1);
  await assert.rejects(readNews(x.db, 0, (async () => new Response("", {status: 503})) as unknown as typeof fetch));
  const {feeds} = await x.call("staff/desk", null, x.boss);
  assert.deepEqual([feeds[0].v, feeds[5].v, feeds[1].v], ["not answering", "working", ""]);
});
test("news words match whole words only", () => {
  assert.equal(classify("Capcom releases a game"), null);
  assert.equal(classify("Super Eagles beat Ghana"), "Sports");
  assert.equal(match("Obiageli speaks", [{id: 1, keywords: "Obi"}]), null);
  assert.equal(match("Peter Obi speaks in Kano (live)", [{id: 1, keywords: "Kano"}, {id: 2, keywords: "Peter Obi, Kano (live)"}]), 2);
});

test("state questions: one for every state, once, and an older database gets the new column", async () => {
  const x = await app();
  assert.equal((await x.call("staff/states", {})).status, 401);
  assert.equal((await x.call("staff/states", {}, x.boss)).made, 37);
  assert.equal((await x.call("staff/states", {}, x.boss)).made, 0);
  const {events} = await x.call("home"), mine = events.filter((e: EventView) => e.state);
  assert.deepEqual(mine.map((e: EventView) => e.state).sort(), [...STATES].sort());
  for (const e of mine) {
    assert.equal(e.markets.length, 6);
    assert.equal(e.closesAt, VOTING);
    assert.ok(e.markets.every((m: {p: number; change: number}) => Math.abs(m.p - 1 / 6) < 0.001 && Math.abs(m.change) < 0.001));
  }
  const lagos = (await x.call(`event/${mine.find((e: EventView) => e.state === "Lagos").id}`)).event;
  assert.match(lagos.rules, /Lagos State/);
  assert.equal(lagos.markets[0].label, CANDIDATES[0]);
  assert.equal((await x.call("trade", {market: lagos.markets[0].id, yes: true, buy: true, amount: 5e6}, await x.join("Tunde"))).status, 200);

  const db = fakeD1();
  await db.prepare("CREATE TABLE events(id INTEGER PRIMARY KEY, title TEXT)").run();
  await ensureTables(db);
  assert.equal((await db.prepare("SELECT COUNT(state) n FROM events").first<{n: number}>())?.n, 0);
});

test("the map has the same states as the questions", () => assert.deepEqual(MAP.map((s) => s[0]), STATES));
