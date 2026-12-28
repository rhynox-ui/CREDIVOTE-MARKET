// The private side: who may create questions, who approves results, and the dev page.
import {alike} from "../shared/same.ts";
import {createPublicClient, getAddress, http, isAddress, verifyMessage, type Hex} from "viem";
import {base} from "viem/chains";
import {ELECTION, PHOTOS} from "../shared/questions.ts";
import {CANDIDATES, CATEGORIES, DECLARED, ELECTION_FRONT, loginText, FRONT, NO, STATES, stateQuestion, VOID, VOTING, YES, type Banner, type Category, type Faces, type Front, type Staff} from "../shared/types.ts";
import {Bad, DEFAULTS, now, random, settings, sha, type Env, type Settings} from "./db.ts";
import {settle} from "./points.ts";

export const owners = (env: Env) => (env.OWNER_WALLET ?? "").split(/[\s,]+/).filter((a) => isAddress(a, {strict: false})).map((a) => getAddress(a));

export async function nonce(db: D1Database) {
  const n = random(), t = now();
  await db.batch([db.prepare("DELETE FROM nonces WHERE ends<?").bind(t), db.prepare("DELETE FROM sessions WHERE ends<?").bind(t), db.prepare("INSERT INTO nonces VALUES(?,?)").bind(n, t + 600)]);
  return {nonce: n};
}

/** Who signed, or an error. A code works once. */
export async function proven(env: Env, host: string, b: {address?: string; nonce?: string; signature?: string}) {
  const address = isAddress(b.address ?? "", {strict: false}) ? getAddress(b.address!) : null;
  if (!address || typeof b.nonce !== "string" || typeof b.signature !== "string" || !/^0x[0-9a-f]+$/i.test(b.signature)) throw new Bad("Sign-in failed. Try again.");
  const used = await env.DB.prepare("DELETE FROM nonces WHERE nonce=? AND ends>?").bind(b.nonce, now()).run();
  if (!used.meta.changes) throw new Bad("That sign-in ran out of time. Try again.");
  const m = {address, message: loginText(host, address, b.nonce), signature: b.signature as Hex};
  // An ordinary wallet's signature is 65 bytes. Longer ones come from smart wallets (the Base app), which are checked on Base.
  const good = b.signature.length === 132 ? await verifyMessage(m).catch(() => false)
    : await createPublicClient({chain: base, transport: http(undefined, {timeout: 8000, retryCount: 1})}).verifyMessage(m).catch(() => false);
  if (!good) throw new Bad("The signature doesn't match this wallet.", 403);
  return address;
}
export async function session(env: Env, address: string) {
  const who = await role(env, address);
  if (!who) return null;
  const token = random();
  await env.DB.prepare("INSERT INTO sessions VALUES(?,?,?)").bind(await sha(token), address, now() + 7 * 86400).run();
  return {token, staff: who};
}
export async function login(env: Env, host: string, b: {address?: string; nonce?: string; signature?: string}) {
  const s = await session(env, await proven(env, host, b));
  if (!s) throw new Bad("This wallet is not on the staff list.", 403);
  return s;
}

export async function role(env: Env, address: string): Promise<Staff | null> {
  if (owners(env).includes(address as Hex)) return {address, name: "Owner", owner: true, creator: true, approver: true};
  const r = await env.DB.prepare("SELECT name, creator, approver FROM staff WHERE address=?").bind(address).first<{name: string; creator: number; approver: number}>();
  return r && (r.creator || r.approver) ? {address, name: r.name, owner: false, creator: !!r.creator, approver: !!r.approver} : null;
}

/** The role is read again on every request, so removing someone works at once. */
export async function staff(env: Env, token: string | null, need?: "owner" | "creator" | "approver"): Promise<Staff> {
  const s = token ? await env.DB.prepare("SELECT address FROM sessions WHERE token=? AND ends>?").bind(await sha(token), now()).first<{address: string}>() : null;
  const who = s && await role(env, s.address);
  if (!who) throw new Bad("Sign in with a staff wallet.", 401);
  if (need && !who[need]) throw new Bad("Your wallet is not allowed to do this.", 403);
  return who;
}
export const note = (db: D1Database, who: Staff, what: string) => db.prepare("INSERT INTO log(address,what,at) VALUES(?,?,?)").bind(who.address, what.slice(0, 300), now());

const str = (v: unknown, min: number, max: number, what: string) => {
  const s = String(v ?? "").replace(/\r/g, "").trim();
  if (s.length < min || s.length > max) throw new Bad(`${what}: write ${min} to ${max} characters.`);
  return s;
};

export const PHOTO = 450_000;
/** Takes the photo a staff member sent: a small picture as data, or a link. Gives the address to show and what to save with the question. */
export function photo(db: D1Database, v: unknown): {image: string; save: D1PreparedStatement[]} {
  const s = String(v ?? "").trim();
  if (!s) return {image: "", save: []};
  if (/^https:\/\/[^\s"'<>]{4,495}$/.test(s)) return {image: s, save: []};
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(s);
  if (!m) throw new Bad("That photo can't be used. Choose a JPG, PNG or WebP picture.");
  if (m[1]!.length > PHOTO) throw new Bad("That photo is too big.");
  // What the file really is, whatever it says it is.
  const d = m[1]!, type = d.startsWith("/9j/") ? "image/jpeg" : d.startsWith("iVBORw0KGgo") ? "image/png" : /^UklGR.{6}XRUJQ/.test(d) ? "image/webp" : "";
  if (!type) throw new Bad("That file is not a photo.");
  const id = random();
  return {image: `/api/photo/${id}`, save: [db.prepare("INSERT INTO photos VALUES(?,?,?,?)").bind(id, type, d, now())]};
}

/** With several answers each starts at an equal chance instead of 50%. */
async function pool(db: D1Database, answers: number) {
  const seed = Math.round(Number((await settings(db)).seed) * 1e6), p = answers ? 1 / answers : 0.5;
  return {y: Math.round(seed * Math.sqrt((1 - p) / p)), n: Math.round(seed * Math.sqrt(p / (1 - p)))};
}

/** The presidential vote in every state: opens the ones that aren't there yet. All or nothing, and safe to press twice. */
export async function createStates(db: D1Database, who: Staff) {
  const t = now(), answers = [...CANDIDATES, "Another candidate"], {y, n} = await pool(db, answers.length);
  if (VOTING < t + 600) throw new Bad("Voting day has come, so these can't be opened any more.");
  const all = JSON.stringify(STATES.map((state) => ({state, ...stateQuestion(state)})));
  const [made] = await db.batch([
    db.prepare(`INSERT INTO events(title,category,icon,rules,source,closes_at,multi,keywords,created_by,created_at,state,due,image)
      SELECT json_extract(value,'$.title'),'Politics','🗳️',json_extract(value,'$.rules'),json_extract(value,'$.source'),?,1,json_extract(value,'$.keywords'),?,?,json_extract(value,'$.state'),?,'/pics/queue.webp' FROM json_each(?)
      WHERE json_extract(value,'$.state') NOT IN (SELECT state FROM events)`).bind(VOTING, who.address, t, DECLARED, all),
    db.prepare("INSERT INTO markets(event_id,label,y,n) SELECT e.id, a.value, ?, ? FROM events e, json_each(?) a WHERE e.state<>'' AND NOT EXISTS (SELECT 1 FROM markets WHERE event_id=e.id) ORDER BY e.id, a.key").bind(y, n, JSON.stringify(answers)),
    db.prepare("INSERT INTO prices(market_id,real,at,p) SELECT m.id,0,?,m.n*1.0/(m.y+m.n) FROM markets m JOIN events e ON e.id=m.event_id WHERE e.state<>'' AND NOT EXISTS (SELECT 1 FROM prices WHERE market_id=m.id)").bind(t),
    note(db, who, "Opened the state questions"),
  ]);
  return {made: made!.meta.changes};
}

/** The photo of one answer, on every question that has it. Empty takes it off. */
export async function saveFace(db: D1Database, who: Staff, b: Record<string, unknown>) {
  const label = str(b.label, 1, 60, "Answer").toLowerCase(), pic = photo(db, b.photo), credit = String(b.credit ?? "").trim().slice(0, 160), link = String(b.link ?? "").trim();
  if (link && !/^https:\/\/[^\s"'<>]{4,495}$/.test(link)) throw new Bad("The link must start with https://");
  await db.batch([
    db.prepare("DELETE FROM photos WHERE '/api/photo/'||id=(SELECT image FROM faces WHERE label=?)").bind(label), ...pic.save,
    pic.image ? db.prepare("INSERT INTO faces VALUES(?,?,?,?) ON CONFLICT(label) DO UPDATE SET image=excluded.image, credit=excluded.credit, link=excluded.link").bind(label, pic.image, credit, link) : db.prepare("DELETE FROM faces WHERE label=?").bind(label),
    note(db, who, `${pic.image ? "New photo" : "Photo removed"}: ${label}`),
  ]);
}
export async function faces(db: D1Database): Promise<Faces> {
  const {results} = await db.prepare("SELECT * FROM faces LIMIT 2000").all<{label: string; image: string; credit: string; link: string}>();
  return Object.fromEntries(results.map(({label, ...f}) => [label, f]));
}

/** Checks the two dates of a question. The result can't be expected before trading closes. */
function dates(closes: number, due: number, t: number) {
  if (!Number.isSafeInteger(closes) || closes < t + 600 || closes > t + 3 * 365 * 86400) throw new Bad("Pick a closing time at least 10 minutes from now.");
  dueAfter(closes, due);
}
function dueAfter(closes: number, due: number) {
  if (due && (!Number.isSafeInteger(due) || due < closes || due > closes + 2 * 365 * 86400)) throw new Bad("The result can't be expected before trading closes. Change one of the two dates.");
}

/** Opens every ready election question that isn't there yet, all or nothing, and gives candidates without a photo the ready one. Safe to run twice. */
export async function openElection(db: D1Database, who: Staff) {
  const t = now(), ready = ELECTION.filter((q) => q.closesAt > t + 600);
  const sizes = [...new Set(ready.map((q) => q.answers.length))], start = new Map(await Promise.all(sizes.map(async (n) => [n, await pool(db, n)] as const)));
  const all = JSON.stringify(ready.map((q) => ({...q, image: q.image ?? "", answers: q.answers.length ? q.answers : [""], multi: +(q.answers.length > 0), top: +(q === ELECTION[0]), ...start.get(q.answers.length)!})));
  const v = (k: string) => `json_extract(q.value,'$.${k}')`, fresh = "e.created_at=?2 AND NOT EXISTS (SELECT 1 FROM markets WHERE event_id=e.id)";
  const [made] = await db.batch([
    db.prepare(`INSERT INTO events(title,category,icon,rules,source,closes_at,due,multi,keywords,image,featured,created_by,created_at)
      SELECT ${["title", "category", "icon", "rules", "source", "closesAt", "due", "multi", "keywords", "image", "top"].map(v).join()},?3,?2 FROM json_each(?1) q
      WHERE NOT EXISTS (SELECT 1 FROM events WHERE title=${v("title")} COLLATE NOCASE AND done=0 AND hidden=0) ORDER BY q.key DESC`).bind(all, t, who.address),
    db.prepare(`INSERT INTO markets(event_id,label,y,n) SELECT e.id, a.value, ${v("y")}, ${v("n")} FROM json_each(?1) q JOIN events e ON e.title=${v("title")}, json_each(${v("answers")}) a WHERE ${fresh} ORDER BY e.id, a.key`).bind(all, t),
    db.prepare("INSERT INTO prices(market_id,real,at,p) SELECT m.id,0,?1,m.n*1.0/(m.y+m.n) FROM markets m JOIN events e ON e.id=m.event_id WHERE e.created_at=?1 AND NOT EXISTS (SELECT 1 FROM prices WHERE market_id=m.id)").bind(t),
    db.prepare("INSERT INTO faces SELECT json_extract(value,'$.label'),json_extract(value,'$.image'),json_extract(value,'$.credit'),json_extract(value,'$.link') FROM json_each(?) WHERE 1 ON CONFLICT DO NOTHING").bind(JSON.stringify(PHOTOS)),
    note(db, who, "Opened the election questions"),
  ]);
  return {made: made!.meta.changes};
}

export async function createEvent(db: D1Database, who: Staff, b: Record<string, unknown>) {
  const title = str(b.title, 10, 140, "Question"), rules = str(b.rules, 40, 3000, "Rules"), source = str(b.source, 3, 200, "Where the result comes from");
  const category = b.category as Category, closes = Number(b.closesAt), t = now();
  if (!CATEGORIES.includes(category)) throw new Bad("Pick a category.");
  const due = Number(b.due) || 0;
  dates(closes, due, t);
  const labels = (Array.isArray(b.answers) ? b.answers : []).map((x) => String(x).trim()).filter(Boolean);
  if (labels.length === 1 || labels.length > 20 || labels.some((l) => l.length > 60) || new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) throw new Bad("Write 2 to 20 different answers, or none for a Yes or No question.");
  // No question twice: every one that is open or still waits for its result is compared.
  const {results: live} = await db.prepare("SELECT title FROM events WHERE done=0 AND hidden=0").all<{title: string}>();
  const twin = live.find((x) => alike(x.title, title) === "same");
  if (twin) throw new Bad(`This question is already posted: "${twin.title}"`);
  const near = b.sure === true ? undefined : live.find((x) => alike(x.title, title) === "near");
  if (near) throw new Bad(`This looks like one that is already posted: "${near.title}"`, 409);
  const pic = photo(db, b.photo), multi = labels.length > 0, {y, n} = await pool(db, labels.length);
  const e = await db.prepare(`INSERT INTO events(title,category,icon,rules,source,closes_at,multi,keywords,created_by,created_at,image,due) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12
    WHERE NOT EXISTS (SELECT 1 FROM events WHERE title=?1 COLLATE NOCASE AND done=0 AND hidden=0) RETURNING id`)
    .bind(title, category, String(b.icon ?? "").trim().slice(0, 8), rules, source, closes, +multi, String(b.keywords ?? "").slice(0, 400), who.address, t, pic.image, due).first<{id: number}>();
  // Two people pressed Publish at the same moment.
  if (!e) throw new Bad("This question is already posted.");
  await db.batch([
    ...pic.save,
    ...(multi ? labels : [""]).map((l) => db.prepare("INSERT INTO markets(event_id,label,y,n) VALUES(?,?,?,?)").bind(e!.id, l, y, n)),
    db.prepare("INSERT INTO prices(market_id,real,at,p) SELECT id,0,?,n*1.0/(y+n) FROM markets WHERE event_id=?").bind(t, e!.id),
    note(db, who, `Opened: ${title}`),
  ]);
  return {id: e!.id};
}

/** Only things that don't change what people traded on. */
export async function editEvent(db: D1Database, who: Staff, id: number, b: Record<string, unknown>) {
  const e = await db.prepare("SELECT title, done, closes_at, due, (SELECT COUNT(*) FROM markets WHERE event_id=events.id AND chain_no IS NOT NULL) chain FROM events WHERE id=?").bind(id).first<{title: string; done: number; closes_at: number; due: number; chain: number}>();
  if (!e) throw new Bad("Question not found.", 404);
  const q: D1PreparedStatement[] = [];
  if (typeof b.featured === "boolean") q.push(db.prepare("UPDATE events SET featured=? WHERE id=?").bind(+b.featured, id));
  if (typeof b.hidden === "boolean") q.push(db.prepare("UPDATE events SET hidden=? WHERE id=?").bind(+b.hidden, id));
  if (typeof b.paused === "boolean") {
    if (e.chain && !who.owner) throw new Bad("This one is open in USDC. Only the owner can pause it.", 403);
    q.push(db.prepare("UPDATE events SET paused=? WHERE id=?").bind(+b.paused, id));
  }
  if (typeof b.photo === "string") {
    const pic = photo(db, b.photo);
    q.push(db.prepare("DELETE FROM photos WHERE '/api/photo/'||id=(SELECT image FROM events WHERE id=?)").bind(id), ...pic.save, db.prepare("UPDATE events SET image=? WHERE id=?").bind(pic.image, id));
    b = {...b, photo: pic.image ? "new" : "removed"};
  }
  if (b.names && typeof b.names === "object") {
    // A party or a court can replace a candidate. The party stays the same, and so does what people traded on.
    if (e.chain) throw new Bad("This one is open in USDC, where the answers can't change.");
    if (e.done) throw new Bad("This question already has a result.");
    const {results: ms} = await db.prepare("SELECT id, label FROM markets WHERE event_id=?").bind(id).all<{id: number; label: string}>(), party = (l: string) => / \((\w+)\)$/.exec(l)?.[1];
    for (const [k, v] of Object.entries(b.names as Record<string, unknown>)) {
      const m = ms.find((x) => x.id === Number(k)), label = str(v, 3, 60, "Name");
      if (!m || !party(m.label) || party(label) !== party(m.label)) throw new Bad("Only the candidate's name can change. The party stays the same.");
      m.label = label;
      q.push(db.prepare("UPDATE markets SET label=? WHERE id=?").bind(label, m.id));
    }
    if (new Set(ms.map((x) => x.label.toLowerCase())).size !== ms.length) throw new Bad("Two answers would have the same name.");
  }
  if (typeof b.keywords === "string") q.push(db.prepare("UPDATE events SET keywords=? WHERE id=?").bind(b.keywords.slice(0, 400), id));
  if (b.closesAt !== undefined || b.due !== undefined) {
    const t = now(), due = Number(b.due) || 0, closes = b.closesAt === undefined ? e.closes_at : Number(b.closesAt), moved = closes !== e.closes_at;
    if (e.done) throw new Bad("This question already has a result.");
    if (moved && e.closes_at <= t) {
      if (!who.owner) throw new Bad("Trading has closed. Only the owner can open it again.", 403);
      if (await db.prepare("SELECT 1 FROM votes WHERE event_id=? LIMIT 1").bind(id).first()) throw new Bad("Someone already chose a result, so this can't be opened again.");
    }
    if (moved && e.chain) throw new Bad("This one is open in USDC, where the contract holds the closing time. You can still change when the result is expected.");
    if (moved) dates(closes, due, t); else dueAfter(closes, due);
    // A postponed election moves every question that was going to close at the same moment. The others keep their own distance to the result.
    if (b.group === true)
      q.push(db.prepare(`UPDATE events SET closes_at=?1, due=CASE WHEN due=0 THEN 0 WHEN due=?2 THEN ?3 ELSE due+?1-?4 END WHERE closes_at=?4 AND done=0 AND id<>?5
        AND id NOT IN (SELECT event_id FROM votes) AND id NOT IN (SELECT event_id FROM markets WHERE chain_no IS NOT NULL)`).bind(closes, e.due, due, e.closes_at, id));
    q.push(db.prepare("UPDATE events SET closes_at=?, due=? WHERE id=?").bind(closes, due, id));
  }
  if (b.close === true) {
    if (e.chain) throw new Bad("This one is open in USDC. Close it on Base and the points side follows.");
    q.push(db.prepare("UPDATE events SET closes_at=MIN(closes_at,?) WHERE id=?").bind(now(), id));
  }
  if (!q.length) throw new Bad("Nothing to change.");
  await db.batch([...q, note(db, who, `Changed ${JSON.stringify(b).slice(0, 80)}: ${e.title}`)]);
}

/** answer: "yes", "no", "void", or the id of the winning answer. */
export async function vote(db: D1Database, who: Staff, id: number, answer: string, own: string[]) {
  const e = await db.prepare("SELECT title, closes_at, multi, done FROM events WHERE id=?").bind(id).first<{title: string; closes_at: number; multi: number; done: number}>();
  const {results: ms} = await db.prepare("SELECT id, chain_no FROM markets WHERE event_id=?").bind(id).all<{id: number; chain_no: number | null}>();
  if (!e || !ms.length) throw new Bad("Question not found.", 404);
  if (e.done) throw new Bad("This question already has a result.");
  if (e.closes_at > now()) throw new Bad("Close the question first.");
  if (ms.some((m) => m.chain_no !== null)) throw new Bad("This one is decided on Base. The points side copies that result.");
  const allowed = e.multi ? [...ms.map((m) => String(m.id)), "void"] : ["yes", "no", "void"];
  if (!allowed.includes(answer)) throw new Bad("Choose a result.");
  await db.batch([db.prepare("INSERT INTO votes VALUES(?,?,?,?) ON CONFLICT(event_id,address) DO UPDATE SET answer=excluded.answer, at=excluded.at").bind(id, who.address, answer, now()), note(db, who, `Voted ${answer}: ${e.title}`)]);
  // The vote of someone who has since been removed is worth nothing.
  const {results: votes} = await db.prepare(`SELECT address FROM votes WHERE event_id=? AND answer=? AND (address IN (SELECT address FROM staff WHERE approver=1) OR address IN (SELECT value FROM json_each(?)))`).bind(id, answer, JSON.stringify(own)).all<{address: string}>();
  const need = Math.max(1, Number((await settings(db)).approvals));
  if (votes.length < need) return {decided: false, votes: votes.length, need};
  for (const m of ms) await settle(db, m.id, answer === "void" ? VOID : e.multi ? (String(m.id) === answer ? YES : NO) : answer === "yes" ? YES : NO);
  await db.prepare("UPDATE events SET done=1 WHERE id=?").bind(id).run();
  return {decided: true, votes: votes.length, need};
}

const RULE: Partial<Record<keyof Settings, (v: string) => boolean>> = {
  real: (v) => /^[01]$/.test(v), paused: (v) => /^[01]$/.test(v), chainId: (v) => v === "8453",
  contract: (v) => v === "" || isAddress(v, {strict: false}), approvals: (v) => /^[1-5]$/.test(v),
  front: () => false, focus: (v) => v === "election" || v === "all", start: (v) => +v >= 1 && +v <= 1e6, daily: (v) => +v >= 0 && +v <= 1e5, blocked: (v) => v === "" || /^[A-Z]{2}(,[A-Z]{2})*$/.test(v), seed: (v) => +v >= 10 && +v <= 1e7,
};
export async function setSettings(db: D1Database, who: Staff, b: Record<string, unknown>) {
  const entries = Object.entries(b).map(([k, v]) => [k, String(v).trim()] as [keyof Settings, string]);
  const cur = await settings(db);
  for (const [k, v] of entries) {
    const good = k in DEFAULTS && (k.startsWith("fee.") ? /^\d{1,4}$/.test(v) && +v <= 1000 : RULE[k]!(v));
    if (!good) throw new Bad(`Check the value for ${k}.`);
  }
  const next = {...cur, ...Object.fromEntries(entries)};
  if (next.contract !== cur.contract || next.chainId !== cur.chainId) {
    const n = await db.prepare("SELECT COUNT(*) n FROM markets WHERE chain_no IS NOT NULL").first<{n: number}>();
    if (n?.n) throw new Bad("Questions are already open on this contract, so it can't be swapped.");
  }
  if (next.real === "1" && !next.contract) throw new Bad("Deploy the contract first.");
  if (entries.length) await db.batch([...entries.map(([k, v]) => db.prepare("INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, v)), note(db, who, `Settings: ${entries.map((e) => e.join("=")).join(", ")}`)]);
}

export const frontOf = (raw: string, focus: string): Front => { const plain = focus === "all" ? FRONT : ELECTION_FRONT; try { const f = JSON.parse(raw) as Front; return f.banners.length ? f : {...plain, count: f.count}; } catch { return plain; } };
/** The banners and countdown on the home page. An empty list brings back the standard banner. */
export async function setFront(db: D1Database, who: Staff, b: Record<string, unknown>) {
  if (!Array.isArray(b.banners) || b.banners.length > 5) throw new Bad("You can have up to 5 banners.");
  const banners = b.banners.map((x: Record<string, unknown>, i): Banner => {
    const n = `Banner ${i + 1}`, line = (k: string, what: string, min: number, max: number) => str(String(x?.[k] ?? "").replace(/\s+/g, " "), min, max, `${n}, ${what}`);
    const v = {top: line("top", "small line", 0, 60), title: line("title", "headline", 3, 60), text: line("text", "text", 0, 160), button: line("button", "button", 0, 28), to: line("to", "link", 0, 200), image: line("image", "picture", 0, 500)};
    // Only pages of this site, so a banner can't send people somewhere else.
    if (v.button && !/^\/(?![/\\])[\w\-/?=&#%.]*$/.test(v.to)) throw new Bad(`${n}: choose where the button goes.`);
    if (v.image && !/^https:\/\/[^\s"'<>]+$/.test(v.image)) throw new Bad(`${n}: the picture link must start with https://`);
    return v;
  });
  const c = b.count as {title?: unknown; at?: unknown} | null, count = c ? {title: str(c.title, 3, 40, "Countdown"), at: Number(c.at)} : null;
  if (count && (!Number.isSafeInteger(count.at) || count.at < now() || count.at > now() + 3 * 365 * 86400)) throw new Bad("Pick a countdown date that is still to come.");
  await db.batch([db.prepare("INSERT INTO settings VALUES('front',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify({banners, count})), note(db, who, `Home page: ${banners.map((x) => x.title).join(" | ") || "standard banner"}`)]);
  return {front: frontOf(JSON.stringify({banners, count}), (await settings(db)).focus)};
}

export async function setPerson(db: D1Database, who: Staff, b: Record<string, unknown>) {
  if (!isAddress(String(b.address ?? ""), {strict: false})) throw new Bad("Paste a wallet address (0x...).");
  const address = getAddress(String(b.address)), name = str(b.name, 1, 40, "Name");
  await db.batch([
    db.prepare("INSERT INTO staff VALUES(?,?,?,?) ON CONFLICT(address) DO UPDATE SET name=excluded.name, creator=excluded.creator, approver=excluded.approver").bind(address, name, +!!b.creator, +!!b.approver),
    ...(b.approver ? [] : [db.prepare("DELETE FROM votes WHERE address=? AND event_id IN (SELECT id FROM events WHERE done=0)").bind(address)]),
    note(db, who, `Staff ${name} ${address}: creator ${!!b.creator}, approver ${!!b.approver}`),
  ]);
}

export async function stats(db: D1Database) {
  const t = now(), from = t - 14 * 86400;
  const [a, days, joins, cats, top, people, log] = await db.batch([
    db.prepare(`SELECT (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM users WHERE created_at>?1-86400) newToday, (SELECT COUNT(DISTINCT user_id) FROM trades WHERE at>?1-86400) active1, (SELECT COUNT(DISTINCT user_id) FROM trades WHERE at>?1-604800) active7,
      (SELECT COUNT(*) FROM trades) trades, (SELECT COALESCE(SUM(vol),0) FROM markets) volume, (SELECT COUNT(*) FROM events WHERE done=0 AND closes_at>?1) open, (SELECT COUNT(*) FROM events WHERE done=0 AND closes_at<=?1) waiting, (SELECT COUNT(*) FROM events WHERE done=1) done,
      (SELECT COALESCE(SUM(json_extract(chain,'$.volume')),0) FROM markets) cVolume, (SELECT COALESCE(SUM(json_extract(chain,'$.fees')),0) FROM markets) cFees, (SELECT COALESCE(SUM(json_extract(chain,'$.held')),0) FROM markets) cHeld, (SELECT COUNT(*) FROM markets WHERE chain_no IS NOT NULL) cMarkets`).bind(t),
    db.prepare("SELECT (at+3600)/86400 d, COUNT(*) trades, SUM(amount) volume, COUNT(DISTINCT user_id) people FROM trades WHERE at>? GROUP BY d").bind(from),
    db.prepare("SELECT (created_at+3600)/86400 d, COUNT(*) n FROM users WHERE created_at>? GROUP BY d").bind(from),
    db.prepare("SELECT e.category, COUNT(DISTINCT e.id) questions, SUM(m.vol) volume, SUM(COALESCE(json_extract(m.chain,'$.volume'),0)) cVolume, SUM(COALESCE(json_extract(m.chain,'$.fees'),0)) cFees FROM events e JOIN markets m ON m.event_id=e.id GROUP BY e.category ORDER BY volume DESC"),
    db.prepare("SELECT e.id, e.title, SUM(m.vol) volume, SUM(COALESCE(json_extract(m.chain,'$.volume'),0)) cVolume, SUM(COALESCE(json_extract(m.chain,'$.fees'),0)) cFees FROM events e JOIN markets m ON m.event_id=e.id GROUP BY e.id ORDER BY cVolume DESC, volume DESC LIMIT 10"),
    db.prepare("SELECT address, name, creator, approver FROM staff ORDER BY name"),
    db.prepare("SELECT address, what, at FROM log ORDER BY id DESC LIMIT 40"),
  ]);
  const by = new Map((days!.results as {d: number; trades: number; volume: number; people: number}[]).map((r) => [r.d, r]));
  const jb = new Map((joins!.results as {d: number; n: number}[]).map((r) => [r.d, r.n]));
  const last = Math.floor((t + 3600) / 86400);
  const series = Array.from({length: 14}, (_, i) => last - 13 + i).map((d) => ({day: d * 86400, trades: by.get(d)?.trades ?? 0, volume: by.get(d)?.volume ?? 0, people: by.get(d)?.people ?? 0, joined: jb.get(d) ?? 0}));
  return {total: a!.results[0], series, categories: cats!.results, top: top!.results, people: people!.results, log: log!.results, settings: await settings(db)};
}
