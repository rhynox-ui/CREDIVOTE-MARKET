import assert from "node:assert/strict";
import test from "node:test";
import {keccak256, toBytes} from "viem";
import {generatePrivateKey, privateKeyToAccount} from "viem/accounts";
import site, {preview} from "../src/worker/index.ts";
const worker = {fetch: (req: never, env: Parameters<typeof site.fetch>[1]) => site.fetch(req, env, {waitUntil: () => {}} as never)};
import {link, sync, type Read} from "../src/worker/chain.ts";
import {verify} from "../src/worker/verify.ts";
import {existsSync, readFileSync} from "node:fs";
import {MAP} from "../src/web/map.ts";
import {ensureTables, now, type Env} from "../src/worker/db.ts";
import {classify, FEEDS, feedImage, match, pageImage, parseFeed, readNews} from "../src/worker/news.ts";
import {settle, dayStart, saveDay} from "../src/worker/points.ts";
import {editEvent, faces} from "../src/worker/staff.ts";
import {ELECTION, PHOTOS} from "../src/shared/questions.ts";
import {PICS} from "../src/shared/pics.ts";
import {CANDIDATES, DECLARED, governorOf, GUBER, seatOf, seatState, SITTING, sitting, loginText, refText, STATES, VOTING, type ChainState, type EventView} from "../src/shared/types.ts";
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

/** Every subject, instead of the elections only. */
const allSubjects = (db: Env["DB"]) => db.prepare("INSERT INTO settings VALUES('focus','all')").run();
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
  await x.call("staff/settings", {approvals: "2"}, x.boss);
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
  for (let i = 0; i < 30; i++) assert.equal((await x.call("join", {name: `Many ${i}`})).status, 200);
  assert.equal((await x.call("join", {name: "Many 31"})).status, 429);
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
  // Postponed on Base by five weeks: the question here follows, and so does the day the result is expected.
  const due0 = (await x.call(`event/${id}`)).event.due, shift = 35 * 86400;
  state.closeTime += shift;
  await sync(x.db, read);
  await sync(x.db, read);
  const later = (await x.call(`event/${id}`)).event;
  assert.deepEqual([later.closesAt, later.due], [closesAt + shift, due0 && due0 + shift]);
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
  const x = await app(); await allSubjects(x.db);
  await x.open({title: "Who will win the 2027 election?", keywords: "INEC, election"});
  assert.equal(parseFeed(RSS, "punchng.com", now()).length, 3);
  const get = (async () => new Response(`${RSS}<meta property="og:image" content="https://punchng.com/i.jpg">`)) as unknown as typeof fetch;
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
  assert.deepEqual([feeds[0].v, feeds[5].v, feeds[1].v], ["not answering (503)", "working", ""]);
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

const walletIn = async (x: Awaited<ReturnType<typeof app>>, acc: ReturnType<typeof privateKeyToAccount>, headers = {}) => {
  const {nonce} = await x.call("wallet/nonce", {});
  return x.call("wallet/login", {address: acc.address, nonce, signature: await acc.signMessage({message: loginText("x.test", acc.address, nonce)})}, headers);
};
test("wallet sign-in: opens an account, finds it again on another phone, and keeps a guest's points", async () => {
  const x = await app(), acc = privateKeyToAccount(generatePrivateKey());
  const a = await walletIn(x, acc);
  assert.equal(a.me.balance, 1000e6); assert.equal(a.me.wallet, acc.address); assert.equal(a.staff, null); assert.equal(a.me.staff, false);
  const again = await walletIn(x, acc);
  assert.equal(again.me.id, a.me.id); assert.notEqual(again.token, a.token);
  await x.call("daily", {}, {"x-user": a.token});
  assert.equal((await x.call("me", null, {"x-user": again.token})).balance, 1100e6);
  // Signing out ends that device only.
  await x.call("wallet/out", {}, {"x-user": again.token});
  assert.equal((await x.call("me", null, {"x-user": again.token})).status, 401);
  assert.equal((await x.call("me", null, {"x-user": a.token})).status, 200);
  // A guest who connects keeps name and points, and the wallet opens that account elsewhere.
  const ada = await x.join("Ada"), w = privateKeyToAccount(generatePrivateKey());
  await x.call("daily", {}, ada);
  assert.equal((await walletIn(x, w, ada)).me.name, "Ada");
  const phone2 = await walletIn(x, w);
  assert.deepEqual([phone2.me.name, phone2.me.balance], ["Ada", 1100e6]);
  // A second wallet can't take over an account that already has one.
  const thief = await walletIn(x, privateKeyToAccount(generatePrivateKey()), ada);
  assert.notEqual(thief.me.name, "Ada");
});
test("wallet sign-in: someone else's signature, a used code and another site are refused", async () => {
  const x = await app(), acc = privateKeyToAccount(generatePrivateKey()), other = privateKeyToAccount(generatePrivateKey());
  const {nonce} = await x.call("wallet/nonce", {}), good = await acc.signMessage({message: loginText("x.test", acc.address, nonce)});
  assert.equal((await x.call("wallet/login", {address: other.address, nonce, signature: good})).status, 403);
  assert.equal((await x.call("wallet/login", {address: acc.address, nonce, signature: good})).status, 400);
  const n2 = (await x.call("wallet/nonce", {})).nonce;
  assert.equal((await x.call("wallet/login", {address: acc.address, nonce: n2, signature: await acc.signMessage({message: loginText("evil.test", acc.address, n2)})})).status, 403);
});
test("the owner's wallet opens the staff side in the same sign-in", async () => {
  const x = await app(), r = await walletIn(x, x.owner);
  assert.equal(r.me.staff, true);
  assert.equal((await x.call("staff/desk", null, {"x-staff": r.staff})).status, 200);
});
test("names can be changed, but not to one that is taken or pretends to be us", async () => {
  const x = await app(), ada = await x.join("Ada"); await x.join("Ben");
  assert.equal((await x.call("name", {name: "Ada Two"}, ada)).name, "Ada Two");
  for (const name of ["ben", "Credivote Help", "INEC", "Admin1", "<i>a</i>"]) assert.equal((await x.call("name", {name}, ada)).status, 400, name);
});
test("comments: need an account, no links or addresses, not too fast, and can be removed", async () => {
  const x = await app(), {id} = await x.open(), ada = await x.join("Ada"), ben = await x.join("Ben");
  await x.call("trade", {market: 1, yes: true, buy: true, amount: 50e6}, ada);
  assert.equal((await x.call("comment", {event: id, text: "Hi"})).status, 401);
  for (const text of ["", "x".repeat(501), "see https://a.b", "join t.me/x", "go to free-usdc.xyz now", `send to 0x${"a".repeat(40)}`]) assert.equal((await x.call("comment", {event: id, text}, ada)).status, 400, text);
  const r = await x.call("comment", {event: id, text: "Rain is sure. No be lie, I dey watch the sky!"}, ada);
  assert.equal(r.comments[0].name, "Ada"); assert.ok(r.comments[0].yes > 0);
  assert.equal((await x.call("comment", {event: id, text: "Again"}, ada)).status, 429);
  const cid = r.comments[0].id;
  await x.call("comment/delete", {id: cid}, ben);
  assert.equal((await x.call(`event/${id}`)).comments.length, 1);
  assert.equal((await x.call("staff/comment", {id: cid}, ada)).status, 401);
  await x.call("staff/comment", {id: cid}, x.boss);
  assert.equal((await x.call(`event/${id}`)).comments.length, 0);
});
test("top holders, activity, profile and the weekly table", async () => {
  const x = await app(), {id} = await x.open(), hid = await x.open({title: "A question that gets hidden"});
  const ada = await x.join("Ada"), ben = await x.join("Ben");
  await x.call("trade", {market: 1, yes: true, buy: true, amount: 100e6}, ada);
  await x.call("trade", {market: 1, yes: false, buy: true, amount: 40e6}, ben);
  await x.call("trade", {market: 2, yes: false, buy: true, amount: 40e6}, ben);
  await x.call("staff/edit", {id: hid.id, hidden: true}, x.boss);
  const e = await x.call(`event/${id}`);
  assert.deepEqual(e.holders.map((h: any) => [h.name, h.side]), [["Ada", "yes"], ["Ben", "no"]]);
  assert.equal((await x.call("activity")).trades.length, 2);
  const benId = e.holders[1].userId, p = await x.call(`user/${benId}`);
  assert.deepEqual([p.name, p.volume, p.open.length, p.trades.length], ["Ben", 80e6, 1, 1]);
  assert.equal(p.token, undefined); assert.equal(p.wallet, undefined); assert.equal(p.ip, undefined);
  assert.equal((await x.call("user/999")).status, 404);
  assert.equal((await x.call("portfolio", null, ben)).events.length, 1);
  // Profit from before the week doesn't count in the week.
  await saveDay(x.db, now() - 7 * 86400); await saveDay(x.db, now() - 7 * 86400);
  const all = (await x.call("leaders")).leaders, week = (await x.call("leaders?period=week")).leaders;
  assert.notEqual(all[0].profit, 0);
  assert.ok(week.every((l: any) => l.profit === 0 && l.volume > 0));
  assert.equal((await x.call("leaders?by=volume")).leaders[0].name, "Ada");
  assert.equal(p.days.length, 0); assert.equal((await x.call(`user/${benId}`)).days.length, 1);
});
test("USDC is not offered in blocked countries", async () => {
  const x = await app(), ask = async (country: string) => (await (await worker.fetch(Object.assign(new Request("https://x.test/api/home"), {cf: {country}}) as never, x.env)).json() as any).config.blocked;
  assert.equal(await ask("US"), true); assert.equal(await ask("NG"), false);
  assert.equal((await x.call("staff/settings", {blocked: "USA"}, x.boss)).status, 400);
  await x.call("staff/settings", {blocked: ""}, x.boss);
  assert.equal(await ask("US"), false);
});
test("a shared link shows the question, safely", async () => {
  const x = await app(), {id} = await x.open({title: 'Will "A&B" <script> win $& today?'});
  const page = '<title>Credivote Market</title><meta name="description" content="x"><!--share-->', out = await preview(page, x.env, new URL(`https://x.test/q/${id}`));
  assert.match(out, /<title>Will &quot;A&amp;B&quot; &lt;script&gt; win \$&amp; today\? \| Credivote Market<\/title>/);
  assert.match(out, /og:description" content="Yes 50%/); assert.ok(!out.includes("<script>"));
  assert.match(await preview(page, x.env, new URL("https://x.test/q/999")), /og:title" content="Credivote Market"/);
});
test("news: Nigerian stories in the right place, other countries' politics left out", () => {
  const say: [string, string | null][] = [
    ["Meet chemistry professor elected Serbia\u2019s president", null], ["Trump signs new tariff order", null],
    ["Obi\u2019s aide releases Fidelity letter on disputed bank account", "Politics"], ["Benue commissioner escapes Boxing Day assassination attempt, sister shot", "Politics"],
    ["Stampedes: Ex-humanitarian affairs director proposes token system for food distribution", null], ["British pound holds near N1,787 following President Trump\u2019s Cuba strike", "Economy"],
    ["CAF to announce 2028 AFCON host before February ends", "Sports"], ["Anthony Joshua returns to boxing", "Sports"], ["Tinubu meets French president in Abuja", "Politics"],
    ["Bitcoin falls as US stocks slide", "Crypto"], ["Funke Akindele\u2019s \u2018The Four\u2019 grosses N1.23 billion, sets new Nollywood box-office records", "Culture"],
    ["2027: Atiku, ADC dismiss claims of phone ban at polling units", "Politics"], ["Mikel Obi speaks on Super Eagles", "Sports"], ["NiMet predicts three days of rain in Lagos", "Weather"], ["ECOWAS leaders meet in Abuja", "Geopolitics"], ["Starlink raises prices in Nigeria", "Tech"], ["NGX gains N300bn as investors buy bank stocks", "Finance"], ["Google opens new US office", null], ["FG tests new petrol in Lagos, Abuja", "Economy"]];
  for (const [t, c] of say) assert.equal(classify(t), c, t);
});
test("news pictures: from the feed, else from the story's page, never unsafe", async () => {
  assert.equal(feedImage('<media:content url="https://a.ng/1.jpg?x=1&amp;y=2" medium="image"/>'), "https://a.ng/1.jpg?x=1&y=2");
  assert.equal(feedImage("<description><![CDATA[<img width=\"9\" src='https://a.ng/2.jpg'/>Hi]]></description>"), "https://a.ng/2.jpg");
  assert.equal(feedImage('<description>&lt;img src=&quot;https://a.ng/3.jpg&quot;&gt;</description>'), "https://a.ng/3.jpg");
  for (const bad of ['<media:content url="http://a.ng/1.jpg"/>', '<media:content url="javascript:alert(1)"/>', '<enclosure url="https://a.ng/a.mp3" type="audio/mpeg"/>', ""]) assert.equal(feedImage(bad), "");
  assert.equal(pageImage('<meta content="https://a.ng/4.jpg" property="og:image" />'), "https://a.ng/4.jpg");
  const x = await app(), feed = (extra = "") => `<rss><item><title>INEC speaks</title><link>https://punchng.com/a</link>${extra}</item><item><title>Serbia elects president</title><link>https://punchng.com/b</link></item></rss>`;
  await x.db.prepare("INSERT INTO news(url,title,source,category,at) VALUES('https://punchng.com/b','Serbia elects president','Punch','Politics',?)").bind(now()).run();
  const asked: string[] = [];
  const get = (async (u: string) => { asked.push(u); return new Response(u.endsWith("/feed/") ? feed() : '<meta property="og:image" content="https://punchng.com/i.jpg">'); }) as unknown as typeof fetch;
  await readNews(x.db, 5, get); await readNews(x.db, 5, get);
  const {news} = await x.call("news");
  assert.deepEqual(news.map((n: any) => [n.title, n.image]), [["INEC speaks", "https://punchng.com/i.jpg"]]);
  assert.equal(asked.filter((u) => u === "https://punchng.com/a").length, 1);
  // No picture yet: kept out of sight, and asked for again even after the feed has dropped it.
  await x.db.prepare("INSERT INTO news(url,title,source,category,at) VALUES('https://punchng.com/c','INEC trains staff','Punch','Politics',?)").bind(now() - 60).run();
  assert.equal((await x.call("news")).news.length, 1); assert.equal((await x.call("home")).news.length, 1);
  await readNews(x.db, 5, get);
  assert.ok((await x.call("news")).news.every((n: any) => n.image)); assert.equal((await x.call("news")).news.length, 2);
});
test("a removed approver's vote no longer counts for points", async () => {
  const x = await app(), {id} = await x.open(), acc = privateKeyToAccount(generatePrivateKey());
  await x.call("staff/settings", {approvals: "2"}, x.boss);
  await x.call("staff/person", {address: acc.address, name: "Two", creator: false, approver: true}, x.boss);
  const {staff} = await walletIn(x, acc);
  await x.db.prepare("UPDATE events SET closes_at=? WHERE id=?").bind(now() - 1, id).run();
  assert.equal((await x.call("staff/vote", {event: id, answer: "void"}, {"x-staff": staff})).decided, false);
  await x.call("staff/person", {address: acc.address, name: "Two", creator: false, approver: false}, x.boss);
  assert.equal((await x.call("staff/vote", {event: id, answer: "void"}, x.boss)).decided, false);
});

test("random questions: their own subject, only from people on the list", async () => {
  const x = await app(), ada = await x.join("Ada"); await allSubjects(x.db);
  const q = {title: "Will it rain in Lagos on Friday?", icon: "🌧️", category: "Random", answers: [], rules: "Yes if the hourly history shows rain in any hour. Otherwise No.", source: "timeanddate.com", closesAt: now() + 86400, keywords: ""};
  assert.equal((await x.call("staff/create", q, ada)).status, 401);
  const {id} = await x.call("staff/create", q, x.boss);
  assert.equal((await x.call("home")).events.find((e: any) => e.id === id).category, "Random");
  assert.equal((await x.call("staff/create", q, x.boss)).status, 400);
  assert.equal((await x.call("staff/desk", null, x.boss)).settings["fee.Random"], "500");
  assert.equal((await x.call("trade", {market: 1, yes: true, buy: true, amount: 10e6}, ada)).me.positions.length, 1);
});

test("the banner on the home page is written by staff, and only links inside the site", async () => {
  const x = await app(), ada = await x.join("Ada"), b = {top: "Saturday, 5pm", title: "Super Eagles v Ghana", text: "Will they win?", button: "Trade now", to: "/q/1", image: ""}; await allSubjects(x.db);
  assert.equal((await x.call("home")).front.banners[0].title, "Predict. Stake. Win.");
  assert.equal((await x.call("staff/front", {banners: [b], count: null}, ada)).status, 401);
  const at = now() + 86400;
  await x.call("staff/front", {banners: [b, {...b, title: "New music Friday", to: "/?s=Culture"}], count: {title: "Kick-off", at}}, x.boss);
  const {front} = await x.call("home");
  assert.deepEqual(front.banners.map((y: any) => y.title), ["Super Eagles v Ghana", "New music Friday"]); assert.deepEqual(front.count, {title: "Kick-off", at});
  for (const bad of [{to: "https://evil.test"}, {to: "//evil.test"}, {to: "/\\evil.test"}, {to: "javascript:alert(1)"}, {to: ""}, {title: ""}, {title: "x".repeat(61)}, {image: "http://a.ng/1.jpg"}])
    assert.equal((await x.call("staff/front", {banners: [{...b, ...bad}], count: null}, x.boss)).status, 400, JSON.stringify(bad));
  assert.equal((await x.call("staff/front", {banners: Array(6).fill(b), count: null}, x.boss)).status, 400);
  assert.equal((await x.call("staff/front", {banners: [b], count: {title: "Old", at: now() - 5}}, x.boss)).status, 400);
  assert.equal((await x.call("staff/settings", {front: "{}"}, x.boss)).status, 400);
  await x.call("staff/front", {banners: [], count: null}, x.boss);
  assert.equal((await x.call("home")).front.banners[0].title, "Predict. Stake. Win.");
});

test("crypto news: every story of a crypto site counts, adverts don't, and it never crowds out the rest", async () => {
  const x = await app(), at = (n: string) => FEEDS.findIndex((f) => f.name === n), item = (t: string, u: string) => `<item><title>${t}</title><link>${u}</link><enclosure url="https://p.ng/1.jpg" type="image/jpeg"/></item>`; await allSubjects(x.db);
  const feed = (xml: string) => (async () => new Response(`<rss>${xml}</rss>`)) as unknown as typeof fetch;
  await readNews(x.db, at("Punch"), feed(item("INEC speaks", "https://punchng.com/a")));
  await readNews(x.db, at("Cointelegraph"), feed(item("Ad", "https://cointelegraph.com/sponsored/x") + Array.from({length: 30}, (_, i) => item(`Solana story ${i}`, `https://cointelegraph.com/news/${i}`)).join("")));
  const all = (await x.call("news")).news, home = (await x.call("home")).news, crypto = (l: any[]) => l.filter((n) => n.category === "Crypto").length;
  assert.deepEqual([crypto(all), all.length, crypto(home), home.length], [15, 16, 3, 4]);
  assert.equal((await x.call("staff/desk", null, x.boss)).settings["fee.Weather"], "500");
  // The same story in the paper's main feed must not take it out of Crypto or delete it.
  const same = item("Quidax gets its licence", "https://nairametrics.com/q");
  await readNews(x.db, at("Nairametrics Crypto"), feed(same)); await readNews(x.db, at("Nairametrics"), feed(same));
  assert.equal((await x.call("news")).news.find((n: any) => n.url.endsWith("/q")).category, "Crypto");
});

test("the page brings its own content, safely, and still opens when the database is down", async () => {
  const x = await app(), page = '<!doctype html><title>Credivote Market</title><meta name="description" content="x"><!--share--><body><div id="root"></div></body></html>';
  await x.open({title: "Will </script><b>it</b> rain in Abuja tomorrow?"});
  const env = {...x.env, ASSETS: {fetch: async () => new Response(page, {headers: {"content-type": "text/html"}})}} as never;
  const get = async (e: never) => (await worker.fetch(Object.assign(new Request("https://x.test/"), {cf: {country: "US"}}) as never, e)).text();
  const out = await get(env), json = /<script id="home" type="application\/json">(.*?)<\/script>/s.exec(out)![1]!;
  assert.match(out, /<\/script><\/body><\/html>$/);
  const d = JSON.parse(json);
  assert.equal(d.config.blocked, true);
  assert.equal(d.events.length, 1);
  assert.ok(!json.includes("<"));
  assert.deepEqual(Object.keys(d).sort(), Object.keys(await x.call("home")).filter((k) => k !== "status").sort());
  const broken = {...(env as object), DB: {prepare: () => { throw new Error("down"); }, batch: async () => { throw new Error("down"); }}} as never;
  assert.match(await get(broken), /id="root"><\/div><\/body>/);
});
test("tables are made once, and a newer version of the site adds what is missing", async () => {
  const x = await app(), {ensureTables} = await import("../src/worker/db.ts"), again = {...x.db, batch: () => { throw new Error("made twice"); }} as never;
  await ensureTables(again);
  await x.db.prepare("UPDATE settings SET v='old' WHERE k='made'").run();
  await assert.rejects(async () => ensureTables({...x.db, batch: async () => { throw new Error("made twice"); }} as never), /made twice/);
});

test("staff can post as many questions as they like without points, but never the same one twice", async () => {
  const x = await app();
  assert.equal((await x.open({title: "Will the naira be below ₦1,400 on 3 January 2027?"})).status, 200);
  for (const title of ["will the Naira be below N1400 on 3 January 2027", "Will the naira be  below ₦1,400, on 3 January 2027 ?"]) {
    const r = await x.open({title}); assert.equal(r.status, title.includes("N1400") ? 409 : 400, title);
  }
  assert.equal((await x.open({title: "Will the naira be below ₦1,500 on 3 January 2027?"})).status, 200);
  assert.equal((await x.open({title: "Will the naira be below ₦1,400 on 4 January 2027?"})).status, 200);
  assert.equal((await x.open({title: "Will Arsenal beat Chelsea on 3 January 2027?"})).status, 200);
  assert.equal((await x.open({title: "Will Chelsea beat Arsenal on 3 January 2027?"})).status, 409);
  assert.equal((await x.open({title: "Will Chelsea beat Arsenal on 3 January 2027?", sure: true})).status, 200);
  assert.equal((await x.open({title: "WILL CHELSEA BEAT ARSENAL on 3 January 2027?", sure: true})).status, 400);
  const both = await Promise.all([1, 2].map(() => x.open({title: "Will Burna Boy release an album before March 2027?"})));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
  for (let i = 0; i < 40; i++) assert.equal((await x.open({title: `Will question number ${i} be answered with Yes?`})).status, 200);
});

test("the source is published once, with a file explorers accept", async () => {
  const x = await app(), at = new URL("../contracts/verify.json", import.meta.url), file = existsSync(at) ? readFileSync(at, "utf8") : JSON.stringify({language: "Solidity", sources: {"contracts/CredivoteMarket.sol": {content: "contract CredivoteMarket"}}, settings: {}}), input = JSON.parse(file);
  // Nothing is sent anywhere unless the owner's setting says so.
  await x.db.prepare("INSERT INTO settings VALUES('contract','0x00000000000000000000000000000000000000cc')").run();
  assert.equal(await verify(x.env, true, (() => { throw new Error("must not be called"); }) as never), null);
  await x.db.prepare("DELETE FROM settings WHERE k='contract'").run(); await x.db.prepare("INSERT INTO settings VALUES('publish','1')").run();
  assert.deepEqual(Object.keys(input).sort(), ["language", "settings", "sources"]);
  assert.ok(input.sources["contracts/CredivoteMarket.sol"].content.includes("contract CredivoteMarket"));
  assert.equal((await x.call("staff/verify", {}, {})).status, 401);
  assert.equal(await verify(x.env), null);
  await assert.rejects(verify(x.env, true), /Deploy/);
  const contract = "0x" + "ab".repeat(20), vault = "0x" + "cd".repeat(20);
  assert.equal((await x.call("staff/settings", {contract}, x.boss)).status, 200);
  const env = {...x.env, ASSETS: {fetch: async () => new Response(file)} as never}, posts: string[] = [];
  let done = false, late = true;
  const net = (async (u: string, i?: RequestInit) => {
    const path = u.replace("https://sourcify.dev/server/v2/", ""), out = (b: object, status = 200) => new Response(JSON.stringify(b), {status});
    if (path.startsWith("contract/")) return out({match: null}, 404);
    if (i?.method === "POST") {
      posts.push(path); const b = JSON.parse(i.body as string);
      if (path.startsWith("verify/similarity")) return out({verificationId: "v-job"}, 202);
      assert.equal(b.stdJsonInput.language, "Solidity"); assert.equal(b.contractIdentifier, "contracts/CredivoteMarket.sol:CredivoteMarket");
      if (late) { late = false; return out({message: "Contract not found on chain yet"}, 400); }
      return out({verificationId: "m-job"}, 202);
    }
    return out(done ? {isJobCompleted: true, contract: {match: "exact_match"}, externalVerifications: {etherscan: {verificationId: "e1"}}} : {isJobCompleted: false, contract: {match: null}});
  }) as typeof fetch, go = () => verify(env, false, net, async () => vault);
  assert.match((await go())!.market.err, /not found/);            // too early: tried again by the cron
  assert.equal((await go())!.market.job, "m-job");
  assert.deepEqual([(await go())!.market.ok, posts.length], [false, 3]);
  done = true;
  const p = (await go())!;
  assert.deepEqual([p.market.ok, p.market.scan, p.safe.ok, p.vault], [true, "sent", true, vault]);
  await go();
  assert.deepEqual(posts.sort(), [`verify/8453/${contract}`, `verify/8453/${contract}`, `verify/similarity/8453/${vault}`]);
  const down = (async () => { throw new Error("offline"); }) as typeof fetch;
  assert.equal((await x.call("staff/settings", {contract: vault}, x.boss)).status, 200);
  assert.equal((await verify(env, false, down, async () => { throw new Error("offline"); }))!.market.ok, false);
  assert.ok(!JSON.stringify(await x.call("home")).includes("sourc" + "e\":{"));
});

test("elections only: other subjects and other news are hidden, never deleted, and one switch brings them back", async () => {
  const x = await app();
  await x.open({title: "Will the 2027 presidential election go to a run-off?", category: "Politics"});
  await x.open({title: "Will the Super Eagles win on 3 January 2027?", category: "Sports"});
  const add = (id: number, title: string, category: string) => x.db.prepare("INSERT INTO news(id,url,title,source,category,at,image) VALUES(?,?,?,'Punch',?,?,'https://punchng.com/a.jpg')").bind(id, `https://punchng.com/${id}`, title, category, now()).run();
  await add(1, "INEC releases final list of candidates", "Politics"); await add(2, "Police arrest two over stolen goats", "Politics"); await add(3, "Bitcoin falls below $80,000", "Crypto");
  await add(4, "Remi Tinubu visits a school", "Politics"); await add(5, "2027: Atiku challenges Tinubu to debate", "Politics");
  const h = await x.call("home");
  assert.equal(h.config.focus, "election");
  assert.deepEqual(h.events.map((e: EventView) => e.category), ["Politics"]);
  assert.deepEqual(h.news.map((n: {id: number}) => n.id).sort(), [1, 5]);
  assert.deepEqual((await x.call("news")).news.map((n: {id: number}) => n.id).sort(), [1, 5]);
  assert.match(h.front.banners[0].top, /decides/);
  assert.equal((await x.call("staff/settings", {focus: "sports"}, x.boss)).status, 400);
  assert.equal((await x.call("staff/settings", {focus: "all"})).status, 401);
  assert.equal((await x.call("staff/settings", {focus: "all"}, x.boss)).status, 200);
  const all = await x.call("home"); // three stories a subject at most
  assert.deepEqual([all.events.length, all.news.length], [2, 4]);
});

test("one question can be paused: buying stops, selling works, and it can be resumed", async () => {
  const x = await app(), id = (await x.open({title: "Will the election go to a run-off?", category: "Politics"})).id as number;
  const q = async () => (await x.call("home")).events.find((e: EventView) => e.id === id) as EventView, m = (await q()).markets[0]!.id;
  const ann = await x.join("Ann"), o = (buy: boolean, amount: number) => x.call("trade", {market: m, yes: true, buy, amount, min: 0}, ann);
  assert.equal((await o(true, 50e6)).status, 200);
  assert.equal((await x.call("staff/edit", {id, paused: true}, ann)).status, 401);
  assert.equal((await x.call("staff/edit", {id, paused: true}, x.boss)).status, 200);
  assert.equal((await q()).paused, true);
  assert.equal((await o(true, 50e6)).status, 400);
  assert.equal((await o(false, 10e6)).status, 200);
  await x.call("staff/edit", {id, paused: false}, x.boss);
  assert.equal((await o(true, 50e6)).status, 200);
  // Everything at once.
  assert.equal((await x.call("staff/settings", {paused: "1"}, x.boss)).status, 200);
  assert.deepEqual([(await o(true, 50e6)).status, (await o(false, 10e6)).status], [400, 200]);
  await x.call("staff/settings", {paused: "0"}, x.boss);
  assert.equal((await o(true, 50e6)).status, 200);
});

test("every page asks for the newest file, never the copy kept for its own address", async () => {
  const x = await app(), asked: string[] = [];
  const env = {...x.env, ASSETS: {fetch: async (r: Request) => { asked.push(new URL(r.url).pathname + new URL(r.url).search.replace(/\d+/, "N")); return new Response("<html><head><title>x</title></head><body></body></html>", {headers: {"content-type": "text/html"}}); }}} as never;
  for (const p of ["/", "/staff", "/news", "/docs/fees", "/q/5"]) {
    const r = await worker.fetch(new Request(`https://x.test${p}`) as never, env);
    await r.text(); assert.equal(r.headers.get("cache-control"), "no-cache", p);
  }
  assert.deepEqual(asked, Array(5).fill("/?m=N"));
  // A script that isn't there is an error nobody keeps, never the page under the script's name.
  const gone = await worker.fetch(new Request("https://x.test/assets/index-old.js") as never, env);
  assert.deepEqual([gone.status, gone.headers.get("cache-control")], [404, "no-store"]);
});

test("by default the owner alone decides a result, and nobody else can", async () => {
  const x = await app(), {id} = await x.open(), ada = await x.join("Ada");
  await x.closeNow(id);
  assert.equal((await x.call("staff/vote", {event: id, answer: "yes"}, ada)).status, 401);
  assert.equal((await x.call("staff/vote", {event: id, answer: "yes"}, x.boss)).decided, true);
});

test("a wallet app whose own connection refuses says so in plain words", async () => {
  const {say} = await import("../src/web/wallet.ts"), {UnknownRpcError} = await import("viem");
  const raw = "Invalid response received: 403; <html><body><h1>403 Forbidden</h1></body></html>";
  for (const e of [new UnknownRpcError(new Error(raw)), new Error(raw), {code: -32603, message: raw}]) assert.match(say(e), /wallet app's own connection/);
  assert.equal(say(new Error("Join first.")), "Join first.");
});

test("a database that doesn't answer gives a clear message, and the page can try again", async () => {
  const x = await app();
  const bad = {...x.env, DB: {prepare: () => { throw new Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long."); }, batch: async () => { throw new Error("D1_ERROR: Network connection lost."); }}} as unknown as Env;
  const r = await worker.fetch(new Request("https://x.test/api/home") as never, bad);
  assert.equal(r.status, 500);
  assert.match((await r.json() as {error: string}).error, /server was slow/);
});

test("photos: staff can add, change and remove one; nothing but a real picture gets in", async () => {
  const x = await app(), boss = await x.boss, jpg = "/9j/" + "A".repeat(200), data = (t: string, d: string) => `data:image/${t};base64,${d}`;
  const q = (title: string, photo?: string) => x.call("staff/create", {title, rules: RULES, source: "INEC", category: "Politics", closesAt: now() + 9999, photo}, boss);
  const get = (path: string) => worker.fetch(new Request(`https://x.test${path}`) as never, x.env);
  const image = async (id: number) => (await x.call(`event/${id}?range=all&real=0`)).event.image as string;
  for (const bad of [data("svg+xml", btoa("<svg onload=alert(1)>")), data("jpeg", btoa("<html><script>x</script>")), "http://a.test/x.jpg", "javascript:alert(1)", data("jpeg", "/9j/" + "A".repeat(450_001))]) assert.equal((await q("Will the bad photo be refused today?", bad)).status, 400, bad.slice(0, 30));
  const {id} = await q("Will the photo show on the question?", data("jpeg", jpg)), one = await image(id);
  assert.match(one, /^\/api\/photo\/[0-9a-f]{48}$/);
  const r = await get(one);
  assert.deepEqual([r.status, r.headers.get("content-type"), r.headers.get("x-content-type-options"), (await r.arrayBuffer()).byteLength], [200, "image/jpeg", "nosniff", 153]);
  const page = await preview("<title>x</title><!--share-->", x.env, new URL(`https://x.test/q/${id}`));
  assert.ok(page.includes(`og:image" content="https://x.test${one}"`));
  // Changed: the old one is gone, and the log holds no picture data.
  await x.call("staff/edit", {id, photo: data("jpeg", jpg)}, boss);
  const two = await image(id);
  assert.notEqual(two, one);
  assert.equal((await get(one)).status, 404);
  assert.equal((await get(two)).status, 200);
  assert.ok(!JSON.stringify(await x.db.prepare("SELECT what FROM log").all()).includes("base64"));
  await x.call("staff/edit", {id, photo: "https://pic.test/a.jpg"}, boss);
  assert.equal(await image(id), "https://pic.test/a.jpg");
  await x.call("staff/edit", {id, photo: ""}, boss);
  assert.equal(await image(id), "");
  assert.equal((await x.db.prepare("SELECT COUNT(*) n FROM photos").first<{n: number}>())!.n, 0);
  assert.equal(await image((await q("Is a question without a photo still fine?")).id), "");
  // Only staff may send something that big, and only to these two places.
  const send = (path: string, h: Record<string, string>) => worker.fetch(new Request(`https://x.test/api/${path}`, {method: "POST", body: "{}", headers: {"content-length": "300000", ...h}}) as never, x.env);
  assert.equal((await send("staff/edit", {})).status, 401);
  assert.equal((await (await send("comment", boss)).json() as {error: string}).error, "Too long.");
});

test("dates: staff can move them while trading is open, and the result is expected after voting day", async () => {
  const x = await app(), boss = await x.boss, t = now(), day = 86400;
  const ev = async (id: number) => { const {event: e} = await x.call(`event/${id}?range=all&real=0`); return [e.closesAt, e.due]; };
  const make = (title: string, closesAt: number, due?: number) => x.call("staff/create", {title, rules: RULES, source: "INEC", category: "Politics", closesAt, due}, boss);
  assert.equal((await make("Will the result come before the vote?", t + 5 * day, t + 4 * day)).status, 400);
  const {id} = await make("Will the dates of this question move?", t + 5 * day, t + 9 * day);
  assert.deepEqual(await ev(id), [t + 5 * day, t + 9 * day]);
  assert.equal((await x.call("staff/edit", {id, closesAt: t + 6 * day, due: t + 10 * day})).status, 401);
  await x.call("staff/edit", {id, closesAt: t + 6 * day, due: t + 10 * day}, boss);
  assert.deepEqual(await ev(id), [t + 6 * day, t + 10 * day]);
  for (const bad of [{closesAt: t - 5, due: 0}, {closesAt: t + 11 * day, due: t + 10 * day}, {closesAt: "soon"}, {due: t + 5 * day}]) assert.equal((await x.call("staff/edit", {id, ...bad}, boss)).status, 400, JSON.stringify(bad));
  await x.call("staff/edit", {id, due: 0}, boss);
  assert.deepEqual(await ev(id), [t + 6 * day, 0]);
  // Open in USDC: the contract holds the closing time. Closed: it can't come back to life.
  await x.db.prepare("UPDATE markets SET chain_no=1 WHERE event_id=?").bind(id).run();
  assert.equal((await x.call("staff/edit", {id, closesAt: t + 7 * day, due: 0}, boss)).status, 400);
  await x.db.prepare("UPDATE markets SET chain_no=NULL WHERE event_id=?").bind(id).run();
  await x.call("staff/edit", {id, close: true}, boss);
  // Voting was postponed after trading closed: the owner can open it again, unless a result was chosen.
  await x.call("staff/edit", {id, closesAt: t + 7 * day, due: t + 8 * day}, boss);
  assert.deepEqual(await ev(id), [t + 7 * day, t + 8 * day]);
  await x.call("staff/edit", {id, close: true}, boss);
  await x.db.prepare("INSERT INTO votes VALUES(?,?,?,?)").bind(id, "0x1", "yes", t).run();
  assert.equal((await x.call("staff/edit", {id, closesAt: t + 7 * day, due: 0}, boss)).status, 400);
  await assert.rejects(editEvent(x.db, {address: "0x2", name: "", creator: true, approver: false, owner: false} as never, id, {closesAt: t + 7 * day}), /Only the owner/);
  // All state questions together, and no other question.
  await x.call("staff/states", {}, boss);
  const st = async () => (await x.db.prepare("SELECT DISTINCT closes_at c, due d FROM events WHERE state<>''").all<{c: number; d: number}>()).results.map((r) => [r.c, r.d]);
  assert.deepEqual(await st(), [[VOTING, DECLARED]]);
  assert.ok(DECLARED > VOTING + 4 * day);
  const one = (await x.db.prepare("SELECT id FROM events WHERE state='Lagos'").first<{id: number}>())!.id;
  await x.call("staff/edit", {id: one, closesAt: VOTING + day, due: DECLARED + 2 * day, group: true}, boss);
  assert.deepEqual(await st(), [[VOTING + day, DECLARED + 2 * day]]);
  await x.call("staff/edit", {id: one, closesAt: VOTING, due: DECLARED}, boss);
  assert.equal((await st()).length, 2);
  assert.equal((await ev(id))[1], t + 8 * day);
});

test("dates: state questions opened before the result date existed get it once", async () => {
  const x = await app();
  await x.call("staff/states", {}, await x.boss);
  await x.db.prepare("ALTER TABLE events DROP COLUMN due").run();
  await x.db.prepare("DELETE FROM settings WHERE k='made'").run();
  const db = new Proxy(x.db, {get: (o, k) => { const v = Reflect.get(o, k); return typeof v === "function" ? v.bind(o) : v; }});
  await ensureTables(db);
  assert.equal((await x.db.prepare("SELECT COUNT(*) n FROM events WHERE due=?").bind(DECLARED).first<{n: number}>())!.n, 37);
});

test("the ready election questions are all accepted by the same checks as a hand-written one", async () => {
  const x = await app(), boss = await x.boss;
  await x.call("staff/states", {}, boss);
  for (const q of ELECTION) assert.ok((await x.call("staff/create", {...q, sure: true}, boss)).id, q.title);
  assert.equal(ELECTION.filter((q) => governorOf(q.title)).length, 28);
  const seats = ELECTION.filter((q) => seatOf(q.title));
  assert.deepEqual([seats.length, new Set(seats.map((q) => seatState(seatOf(q.title)))).size], [109, 37]);
  for (const q of ELECTION) assert.ok(q.image && existsSync(`public${q.image}`) && (PICS[q.image] || PHOTOS.some((p) => p.image === q.image)), q.title);
  const h = await x.call("home"), top = h.events.find((e: EventView) => /Who will win the 2027 presidential/.test(e.title)) as EventView;
  assert.equal(h.events.length, 37 + ELECTION.length - 109);
  assert.equal((await x.call("senate")).events.length, 109);
  assert.equal(top.markets.length, 19);
  assert.ok(Math.abs(top.markets.reduce((a, m) => a + m.p, 0) - 1) < 0.01);
  assert.ok(h.events.every((e: EventView) => e.due > e.closesAt));
  // INEC postpones the election by five weeks: one change moves all questions about that voting day, and no governor question.
  const shift = 35 * 86400, senate = h.events.find((e: EventView) => /seats in the Senate/.test(e.title)) as EventView;
  await x.call("staff/edit", {id: top.id, closesAt: VOTING + shift, due: DECLARED + shift, group: true}, boss);
  const after = (await x.call("home")).events as EventView[];
  assert.equal(after.filter((e) => e.closesAt === VOTING + shift).length, h.events.length - 30);
  assert.ok((await x.db.prepare("SELECT COUNT(*) n FROM events WHERE title LIKE '%Senate seat%' AND closes_at=?").bind(VOTING + shift).first<{n: number}>())!.n === 109);
  assert.equal(after.find((e) => e.id === senate.id)!.due, senate.due + shift);
  assert.equal(after.filter((e) => e.closesAt === GUBER).length, 30);
});

test("photos of answers: staff only, one for every question with that answer, with the photographer's name", async () => {
  const x = await app(), boss = await x.boss, jpg = "data:image/jpeg;base64,/9j/" + "A".repeat(200), label = "Peter Obi (NDC)";
  assert.equal((await x.call("staff/face", {label, photo: jpg})).status, 401);
  assert.equal((await x.call("staff/face", {label, photo: "data:image/svg+xml;base64,AAAA"}, boss)).status, 400);
  assert.equal((await x.call("staff/face", {label, photo: jpg, link: "javascript:alert(1)"}, boss)).status, 400);
  await x.call("staff/face", {label, photo: jpg, credit: "A. Name, CC BY 4.0"}, boss);
  const f = await faces(x.db);
  assert.deepEqual([Object.keys(f), f["peter obi (ndc)"]!.credit], [["peter obi (ndc)"], "A. Name, CC BY 4.0"]);
  await x.call("staff/face", {label, photo: jpg}, boss);
  assert.equal((await x.db.prepare("SELECT COUNT(*) n FROM photos").first<{n: number}>())!.n, 1);
  await x.call("staff/face", {label, photo: ""}, boss);
  assert.deepEqual(await faces(x.db), {});
  assert.equal((await x.db.prepare("SELECT COUNT(*) n FROM photos").first<{n: number}>())!.n, 0);
});

test("the election questions open together, once, and also when the owner asked for it", async () => {
  const x = await app(), boss = await x.boss;
  assert.equal((await x.call("staff/election", {})).status, 401);
  await x.call("staff/create", {title: "Will the 2027 presidential election go to a run-off?", rules: RULES, source: "INEC", category: "Politics", closesAt: now() + 9999}, boss);
  await x.db.prepare("INSERT INTO settings VALUES('open','election')").run();
  const cron = () => (site as unknown as {scheduled: (c: object, e: Env) => Promise<void>}).scheduled({scheduledTime: Date.now()}, x.env);
  await cron();
  const front = await x.call("home"), senate = await x.call("senate"), h = [...front.events, ...senate.events] as EventView[];
  assert.deepEqual([h.length, senate.events.length, front.stats.seats], [ELECTION.length, 109, 109]);
  // Each page gets only the photos it shows.
  assert.ok(front.faces["governor of lagos"] && front.faces["bola tinubu (apc)"] && !front.faces["godswill akpabio (apc)"]);
  assert.ok(senate.faces["godswill akpabio (apc)"] && !senate.faces["governor of lagos"]);
  for (const q of ELECTION.filter((q) => !/run-off/.test(q.title))) {
    const e = h.find((y) => y.title === q.title)!;
    assert.deepEqual(e.markets.map((m) => m.label), q.answers.length ? q.answers : [""], q.title);
    assert.ok(Math.abs(e.markets.reduce((a, m) => a + m.p, 0) - (q.answers.length ? 1 : 0.5)) < 0.01, q.title);
    assert.deepEqual([e.closesAt, e.due], [q.closesAt, q.due]);
  }
  assert.equal(h[0]!.title, ELECTION[0]!.title);
  assert.equal((await x.db.prepare("SELECT COUNT(*) n FROM markets WHERE id NOT IN (SELECT market_id FROM prices)").first<{n: number}>())!.n, 0);
  for (const p of PHOTOS) assert.ok((await faces(x.db))[p.label] && existsSync(`public${p.image}`), p.label);
  await cron();
  assert.equal((await x.call("staff/election", {}, boss)).made, 0);
  assert.equal((await x.call("home")).events.length, ELECTION.length - 109);
});

test("every photo belongs to a governor or to an answer of a ready question", () => {
  const all = new Set(ELECTION.flatMap((q) => q.answers.map((a) => a.toLowerCase())));
  for (const p of PHOTOS) assert.ok(all.has(p.label) || STATES.some((s) => sitting(s) === p.label && SITTING[s]), p.label);
  assert.equal(new Set(PHOTOS.map((p) => p.label)).size, PHOTOS.length);
  for (const p of PHOTOS) if (p.label !== "sandy onor (pdp)") assert.ok(p.credit && /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(p.link), p.label);
});

test("a replaced candidate: staff change the name, never the party", async () => {
  const x = await app(), boss = await x.boss;
  const {id} = await x.call("staff/create", {title: "Who will win the 2027 Kwara governorship election?", rules: RULES, source: "INEC", category: "Politics", closesAt: now() + 9999, answers: ["Ada Obi (APC)", "Ade Bello (PDP)", "Another candidate"]}, boss);
  const ms = async () => ((await x.call(`event/${id}`)).event as EventView).markets, [a, b, c] = await ms();
  const edit = async (names: object, who: Record<string, string> | undefined = boss) => (await x.call("staff/edit", {id, names}, who)).status ?? 200;
  assert.equal(await edit({[a!.id]: "Eze Musa (APC)"}, {}), 401);
  assert.equal(await edit({[a!.id]: "Eze Musa (PDP)"}), 400);
  assert.equal(await edit({[a!.id]: "Eze Musa"}), 400);
  assert.equal(await edit({[c!.id]: "Eze Musa (LP)"}), 400);
  assert.equal(await edit({[b!.id + 100]: "Eze Musa (PDP)"}), 400);
  assert.equal(await edit({[a!.id]: "Eze Musa (APC)"}), 200);
  assert.deepEqual((await ms()).map((m) => m.label), ["Eze Musa (APC)", "Ade Bello (PDP)", "Another candidate"]);
  await x.db.prepare("UPDATE markets SET chain_no=1 WHERE id=?").bind(a!.id).run();
  assert.equal(await edit({[a!.id]: "Ada Obi (APC)"}), 400);
});
