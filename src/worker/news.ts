// Nigerian headlines from the publishers' own feeds. We keep the headline, the link and the time, never the article.
import {STATES, type Category} from "../shared/types.ts";
import {now} from "./db.ts";

export const FEEDS: {name: string; host: string; url: string; about?: Category}[] = [
  {name: "Premium Times", host: "premiumtimesng.com", url: "https://www.premiumtimesng.com/feed"},
  {name: "Channels TV", host: "channelstv.com", url: "https://www.channelstv.com/feed/"},
  {name: "Nairametrics", host: "nairametrics.com", url: "https://nairametrics.com/feed/"},
  {name: "BusinessDay", host: "businessday.ng", url: "https://businessday.ng/feed/"},
  {name: "Vanguard", host: "vanguardngr.com", url: "https://www.vanguardngr.com/feed/"},
  {name: "Punch", host: "punchng.com", url: "https://punchng.com/feed/"},
  {name: "TheCable", host: "thecable.ng", url: "https://www.thecable.ng/feed/"},
  // Everything in these is about crypto, whatever the headline says.
  {name: "Nairametrics Crypto", host: "nairametrics.com", url: "https://nairametrics.com/category/cryptos/feed/", about: "Crypto"},
  {name: "BitKE", host: "bitcoinke.io", url: "https://bitcoinke.io/feed/", about: "Crypto"},
  {name: "Cointelegraph", host: "cointelegraph.com", url: "https://cointelegraph.com/rss", about: "Crypto"},
  {name: "CoinDesk", host: "coindesk.com", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", about: "Crypto"},
  {name: "Decrypt", host: "decrypt.co", url: "https://decrypt.co/feed", about: "Crypto"},
];

// Checked in this order, so "Obi's aide on a disputed bank account" is politics and not the economy.
const WORDS: [Category, string][] = [
  ["Economy", "british pound|exchange rate|gdp|inflation|world bank"],
  ["Weather", "nimet|rain|rainfall|rainstorm|flood|floods|flooding|heatwave|harmattan|thunderstorms?|windstorm|weather"],
  ["Geopolitics", "ecowas|african union|united nations|coup|ceasefire|sahel|foreign affairs minister|minister of foreign affairs"],
  ["Politics", "inec|election|elections|elected|electoral|electorate|tinubu|shettima|atiku|(?<!mikel )obi|(?<!mikel )obi's|kwankwaso|makinde|sandy onor|oshiomhole|wike|el-rufai|akpabio|jonathan|obasanjo|apc|pdp|adc|ndc|apm|nnpp|labour party|defects?|defectors?|governor|governors|govs?|governorship|senate|senator|senators|lawmakers?|house of reps|national assembly|presidency|president|presidential|minister|commissioner|police|campaign|rally|ballot|voters?|votes?|pvc|polling|tribunal|aso rock"],
  ["Sports", "super eagles|super falcons|npfl|afcon|wafcon|nff|caf|fifa|osimhen|lookman|iwobi|ndidi|chukwueze|mikel obi|premier league|champions league|world cup|football|footballer|coach|striker|midfielder|defender|goalkeeper|la liga|arsenal|chelsea|manchester united|manchester city|man utd|man city|liverpool|boxing(?! day)|boxer|anthony joshua|athletics|olympics|basketball|d'tigress|d'tigers"],
  ["Crypto", "bitcoin|btc|ethereum|crypto|cryptocurrency|stablecoin|stablecoins|usdt|cngn|blockchain|binance|crypto tokens?"],
  ["Tech", "artificial intelligence|ai|startup|startups|starlink|openai|chatgpt|google|whatsapp|tiktok|microsoft|broadband|5g|nitda|nin|cybersecurity|fintech|fintechs|mtn|airtel"],
  ["Finance", "ngx|stocks?|stock market|shares|shareholders|dividends?|eurobonds?|bonds?|treasury bills|investors|ipo|market capitalisation"],
  ["Economy", "naira|cbn|inflation|petrol|fuel|dangote|refinery|nnpc|nnpcl|dollar|exchange rate|interest rate|gdp|budget|tax|taxes|firs|oil price|crude|electricity|tariff|nbs|subsidy|minimum wage|bank|banks|borrowing|debt"],
  ["Culture", "headies|bbnaija|big brother|grammys?|afrobeats?|burna boy|wizkid|davido|tems|rema|asake|ayra starr|funke akindele|nollywood|box office|box-office|album|singer|actress|actor"],
];
const HOME = "n\\d[\\d.,]*|₦\\d[\\d.,]*|nigeria|nigerias?|nigerians?|nigeria's|naira|abuja|fct|inec|efcc|icpc|cbn|nnpcl?|ngx|firs|tinubu|atiku|obi|kwankwaso|shettima|makinde|wike|apc|pdp|adc|ndc|nnpp|aso rock|super eagles|super falcons|nollywood|bbnaija|dangote|" + STATES.filter((x) => x !== "FCT Abuja").join("|");
const ABROAD = "serbia|serbian|serbia's|russia|russian|ukraine|ukrainian|israel|israeli|gaza|iran|iranian|china|chinese|india|indian|pakistan|u\\.s\\.?|us|usa|america|american|trump|trump's|vance|biden|white house|uk|britain|british|starmer|france|french|macron|germany|german|italy|italian|spain|spanish|poland|turkey|japan|japanese|korea|korean|canada|canadian|australia|australian|brazil|mexico|venezuela|argentina|colombia|chile|peru|haiti|syria|lebanon|yemen|iraq|saudi|qatar|dubai|uae|egypt|egyptian|ghana|ghanaian|ghana's|kenya|kenyan|uganda|ugandan|museveni|tanzania|south africa|south african|ramaphosa|ethiopia|sudan|somalia|cameroon|senegal|mali|burkina faso|benin republic|niger republic|togo|ivory coast|guinea|gambia|liberia|sierra leone|congo|rwanda|zambia|zimbabwe|mozambique|angola|gabon|eu|nato|pope|vatican|putin|zelensky|netanyahu";
const has = (title: string, words: string) => new RegExp(`(^|[^\\p{L}\\p{N}])(${words})(?![\\p{L}\\p{N}])`, "iu").test(title);
/** The subject of a headline, or null when it isn't one of ours. Another country's politics or economy is not ours. */
export function classify(raw: string): Category | null {
  const title = raw.replace(/[\u2018\u2019]/g, "'"), c = WORDS.find(([, w]) => has(title, w))?.[0] ?? null;
  return c && c !== "Sports" && c !== "Crypto" && has(title, ABROAD) && !has(title, HOME) ? null : c;
}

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

/** A picture's address, only from a secure page. */
const picture = (u: string | undefined) => { try { const x = new URL(text(u ?? "")); return x.protocol === "https:" && x.href.length <= 500 && !/gravatar|emoji|pixel|logo/i.test(x.href) ? x.href : ""; } catch { return ""; } };
const attr = (tag: string | undefined, name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(tag ?? "")?.[1];
/** The story's own picture as the publisher's feed gives it. */
export function feedImage(item: string) {
  const media = [...item.matchAll(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi)].map((m) => m[0]).filter((m) => !/(type|medium)=["'](audio|video)/i.test(m));
  const plain = item.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
  return media.map((m) => picture(attr(m, "url"))).find(Boolean) || [...plain.matchAll(/<img\b[^>]*>/gi)].map((m) => picture(attr(m[0], "src"))).find(Boolean) || "";
}
/** The picture a story's page offers for sharing. */
export function pageImage(page: string) {
  const tag = [...page.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).find((m) => /(property|name)=["'](og:image|og:image:secure_url|twitter:image)["']/i.test(m));
  return picture(attr(tag, "content"));
}

export function parseFeed(xml: string, host: string, t: number) {
  const out: {title: string; url: string; at: number; image: string}[] = [];
  for (const item of xml.split(/<item[\s>]/).slice(1, 41)) {
    const pick = (tag: string) => text(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(item)?.[1] ?? "");
    const title = pick("title").slice(0, 220);
    let url: URL;
    try { url = new URL(pick("link")); } catch { continue; }
    // Only links to the publisher itself.
    if (!title || url.protocol !== "https:" || !(url.hostname === host || url.hostname.endsWith(`.${host}`))) continue;
    if (/sponsored|press-?release|partner-content/i.test(url.pathname)) continue;
    for (const k of [...url.searchParams.keys()]) if (k.startsWith("utm_")) url.searchParams.delete(k);
    const at = Math.floor(Date.parse(pick("pubDate")) / 1000);
    out.push({title, url: url.href, at: at > 0 ? Math.min(at, t) : t, image: feedImage(item)});
  }
  return out;
}

/** Reads one publisher per call, in turn, so every run stays light, and notes how it went for the staff page. */
export async function readNews(db: D1Database, turn: number, get: typeof fetch = fetch) {
  const name = FEEDS[turn % FEEDS.length]!.name;
  const say = (v: string) => db.prepare("INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(`feed.${name}`, v).run();
  try { const n = await readFeed(db, turn, get); await say("working"); return n; } catch (e) { await say(`not answering (${/\d{3}$/.exec(String(e))?.[0] ?? "no reply"})`); throw e; }
}
async function readFeed(db: D1Database, turn: number, get: typeof fetch) {
  const f = FEEDS[turn % FEEDS.length]!, t = now();
  const agent = {accept: "application/rss+xml, application/xml, text/xml, text/html", "user-agent": "Mozilla/5.0 (compatible; CredivoteNews/1.0)"};
  const r = await get(f.url, {headers: agent, signal: AbortSignal.timeout(10_000)});
  if (!r.ok) throw new Error(`${f.name} ${r.status}`);
  const items = parseFeed((await r.text()).slice(0, 1_500_000), f.host, t).filter((i) => i.at > t - 3 * 86400).slice(0, f.about ? 15 : 40);
  const {results: events} = await db.prepare("SELECT id, keywords FROM events WHERE hidden=0 AND done=0 AND keywords<>''").all<{id: number; keywords: string}>();
  const good = items.map((i) => ({...i, event: match(i.title, events), category: f.about ?? classify(i.title)})), keep = good.filter((i) => i.event || i.category);
  // Feeds without pictures: ask the stories' own pages, newest first, a few at a time. A story stays out of sight until it has one.
  const {results: old} = await db.prepare("SELECT url, image FROM news WHERE source=? AND at>? ORDER BY at DESC").bind(f.name, t - 3 * 86400).all<{url: string; image: string}>();
  const have = new Set(old.filter((x) => x.image).map((x) => x.url)), here = new Set(keep.map((i) => i.url));
  const ask = [...keep.filter((i) => !i.image && !have.has(i.url)), ...old.filter((x) => !x.image && !here.has(x.url))].slice(0, 10), late: {url: string; image: string}[] = [];
  await Promise.all(ask.map(async (i) => {
    try {
      const p = await get(i.url, {headers: agent, signal: AbortSignal.timeout(8000)}), to = p.url ? new URL(p.url).hostname : f.host;
      if (!p.ok || !(to === f.host || to.endsWith(`.${f.host}`))) return;
      i.image = pageImage((await p.text()).slice(0, 300_000));
      if (i.image && !here.has(i.url)) late.push(i);
    } catch { /* it is asked again next time */ }
  }));
  const rows = keep.map((i) => db.prepare("INSERT INTO news(url,title,source,category,at,event_id,image) VALUES(?,?,?,?,?,?,?) ON CONFLICT(url) DO UPDATE SET category=CASE WHEN news.source=excluded.source THEN excluded.category ELSE news.category END, image=CASE WHEN excluded.image<>'' THEN excluded.image ELSE news.image END").bind(i.url, i.title, f.name, i.category ?? "Politics", i.at, i.event, i.image));
  rows.push(...late.map((i) => db.prepare("UPDATE news SET image=? WHERE url=?").bind(i.image, i.url)));
  // Stories let in earlier that don't belong, unless staff chose to keep them.
  rows.push(...good.filter((i) => !i.event && !i.category).map((i) => db.prepare("DELETE FROM news WHERE url=? AND source=? AND pinned=0 AND event_id IS NULL").bind(i.url, f.name)));
  rows.push(db.prepare("DELETE FROM news WHERE at<? AND pinned=0").bind(t - 30 * 86400));
  await db.batch(rows);
  return keep.length;
}
