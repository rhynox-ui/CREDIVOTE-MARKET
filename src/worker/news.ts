// Nigerian headlines from the publishers' own feeds. We keep the headline, the link and the time, never the article.
import {type Category} from "../shared/types.ts";
import {now} from "./db.ts";

export const FEEDS = [
  {name: "Premium Times", host: "premiumtimesng.com", url: "https://www.premiumtimesng.com/feed"},
  {name: "Channels TV", host: "channelstv.com", url: "https://www.channelstv.com/feed/"},
  {name: "Nairametrics", host: "nairametrics.com", url: "https://nairametrics.com/feed/"},
  {name: "BusinessDay", host: "businessday.ng", url: "https://businessday.ng/feed/"},
  {name: "Vanguard", host: "vanguardngr.com", url: "https://www.vanguardngr.com/feed/"},
  {name: "Punch", host: "punchng.com", url: "https://punchng.com/feed/"},
  {name: "TheCable", host: "thecable.ng", url: "https://www.thecable.ng/feed/"},
];

const WORDS: [Category, string][] = [
  ["Politics", "inec|election|elections|tinubu|atiku|peter obi|apc|pdp|adc|ndc|labour party|governor|governorship|senate|senator|house of reps|national assembly|presidency|president|minister|campaign|ballot|voters?|pvc|polling|tribunal|aso rock"],
  ["Sports", "super eagles|super falcons|npfl|afcon|caf|osimhen|lookman|premier league|champions league|world cup|football|coach|striker|midfielder|la liga|arsenal|chelsea|manchester|boxing|athletics"],
  ["Economy", "naira|cbn|inflation|petrol|fuel|dangote|nnpc|dollar|exchange rate|interest rate|gdp|ngx|stocks?|budget|tax|oil price|crude|electricity|tariff|nbs|subsidy|bank|banks"],
  ["Crypto", "bitcoin|btc|ethereum|crypto|cryptocurrency|stablecoin|stablecoins|usdt|blockchain|binance|token"],
  ["Culture", "headies|bbnaija|big brother|grammys?|afrobeats?|burna boy|wizkid|davido|tems|rema|asake|ayra starr|nollywood|album|singer|actress|actor"],
];
const has = (title: string, words: string) => new RegExp(`(^|[^\\p{L}\\p{N}])(${words})(?![\\p{L}\\p{N}])`, "iu").test(title);
export const classify = (title: string): Category | null => WORDS.find(([, w]) => has(title, w))?.[0] ?? null;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The question whose keywords the headline mentions most. */
export function match(title: string, events: {id: number; keywords: string}[]): number | null {
  let best: number | null = null, score = 0;
  for (const e of events) {
    const n = e.keywords.split(",").map((k) => k.trim()).filter((k) => k.length > 2 && has(title, esc(k))).length;
    if (n > score) [best, score] = [e.id, n];
  }
  return best;
}

const ENT: Record<string, string> = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " "};
const code = (n: number) => (n > 31 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
export const text = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, "")
  .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d, h, w) => (d ? code(+d) : h ? code(parseInt(h, 16)) : ENT[w.toLowerCase()] ?? all)).replace(/\s+/g, " ").trim();

export function parseFeed(xml: string, host: string, t: number) {
  const out: {title: string; url: string; at: number}[] = [];
  for (const item of xml.split(/<item[\s>]/).slice(1, 41)) {
    const pick = (tag: string) => text(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(item)?.[1] ?? "");
    const title = pick("title").slice(0, 220);
    let url: URL;
    try { url = new URL(pick("link")); } catch { continue; }
    // Only links to the publisher itself.
    if (!title || url.protocol !== "https:" || !(url.hostname === host || url.hostname.endsWith(`.${host}`))) continue;
    for (const k of [...url.searchParams.keys()]) if (k.startsWith("utm_")) url.searchParams.delete(k);
    const at = Math.floor(Date.parse(pick("pubDate")) / 1000);
    out.push({title, url: url.href, at: at > 0 ? Math.min(at, t) : t});
  }
  return out;
}

/** Reads one publisher per call, in turn, so every run stays light, and notes how it went for the staff page. */
export async function readNews(db: D1Database, turn: number, get: typeof fetch = fetch) {
  const name = FEEDS[turn % FEEDS.length]!.name;
  const say = (v: string) => db.prepare("INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(`feed.${name}`, v).run();
  try { const n = await readFeed(db, turn, get); await say("working"); return n; } catch (e) { await say("not answering"); throw e; }
}
async function readFeed(db: D1Database, turn: number, get: typeof fetch) {
  const f = FEEDS[turn % FEEDS.length]!, t = now();
  const r = await get(f.url, {headers: {accept: "application/rss+xml, application/xml, text/xml", "user-agent": "CredivoteNews/1.0"}, signal: AbortSignal.timeout(10_000)});
  if (!r.ok) throw new Error(`${f.name} ${r.status}`);
  const items = parseFeed((await r.text()).slice(0, 1_500_000), f.host, t).filter((i) => i.at > t - 3 * 86400);
  const {results: events} = await db.prepare("SELECT id, keywords FROM events WHERE hidden=0 AND done=0 AND keywords<>''").all<{id: number; keywords: string}>();
  const rows = items.flatMap((i) => {
    const event = match(i.title, events), category = classify(i.title);
    return event || category ? [db.prepare("INSERT INTO news(url,title,source,category,at,event_id) VALUES(?,?,?,?,?,?) ON CONFLICT(url) DO NOTHING").bind(i.url, i.title, f.name, category ?? "Politics", i.at, event)] : [];
  });
  rows.push(db.prepare("DELETE FROM news WHERE at<? AND pinned=0").bind(t - 30 * 86400));
  await db.batch(rows);
  return rows.length - 1;
}
