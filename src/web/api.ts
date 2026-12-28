import type {Config, EventView, Me, NewsView, Staff, Stats} from "../shared/types.ts";
const store = {get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } }};
export {store};
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const u = store.get("cv.user"), s = store.get("cv.staff");
  if (u) headers["x-user"] = u;
  if (s) headers["x-staff"] = s;
  let r: Response;
  try { r = await fetch(`/api/${path}`, body === undefined ? {headers} : {method: "POST", headers: {...headers, "content-type": "application/json"}, body: JSON.stringify(body)}); } catch { throw new Error("No connection. Check your internet and try again."); }
  const d = await r.json().catch(() => ({})) as T & {error?: string};
  if (!r.ok) throw Object.assign(new Error(d.error ?? "Something went wrong. Try again."), {status: r.status});
  return d;
}
export interface Home { config: Config; stats: Stats; events: EventView[]; news: NewsView[] }
export interface TradeRow { id: number; name: string; market: number; yes: number; buy: number; amount: number; shares: number; at: number }
export interface EventPage { event: EventView; config: Config; history: {m: number; t: number; p: number}[]; news: NewsView[]; trades: TradeRow[] }
export interface Desk { staff: Staff; events: EventView[]; votes: {event: number; address: string; answer: string}[]; settings: Record<string, string>; news: NewsView[]; feeds: {name: string; v: string}[] }
export type {Me};

export const pts = (n: number) => (n / 1e6).toLocaleString("en", {maximumFractionDigits: Math.abs(n) < 1e8 ? 1 : 0});
export const usd = (n: number) => (n / 1e6).toLocaleString("en", {style: "currency", currency: "USD", maximumFractionDigits: 2});
export const pct = (p: number) => (p > 0 && p < 0.01 ? "<1%" : p < 1 && p > 0.99 ? ">99%" : `${Math.round(p * 100)}%`);
export const ago = (t: number) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
export const date = (t: number, time = false) => new Date(t * 1000).toLocaleString("en-GB", {day: "numeric", month: "short", year: "numeric", ...(time ? {hour: "2-digit", minute: "2-digit"} : {})});
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
