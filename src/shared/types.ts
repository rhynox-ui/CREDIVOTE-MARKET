export const CATEGORIES = ["Politics", "Sports", "Economy", "Crypto", "Culture"] as const;
export type Category = (typeof CATEGORIES)[number];
/** Fee rate in basis points: fee = shares x rate x price x (1 - price). Same model and levels as Polymarket. */
export const FEE_RATES: Record<Category, number> = {Politics: 400, Sports: 500, Economy: 400, Crypto: 700, Culture: 500};
export const YES = 1, NO = 2, VOID = 3;

export interface ChainState { id: number; yes: number; no: number; volume: number; fees: number; closeTime: number; rate: number; proposed: number; round: number; readyAt: number; result: number; held: number }
export interface MarketView {
  id: number; label: string; yes: number; no: number; volume: number; result: number;
  p: number; change: number; chain: ChainState | null; cp: number | null; cchange: number;
}
export interface EventView {
  id: number; title: string; category: Category; icon: string; rules: string; source: string;
  closesAt: number; createdAt: number; multi: boolean; featured: boolean; hidden: boolean; done: boolean;
  keywords: string; markets: MarketView[];
}
export interface NewsView { id: number; title: string; url: string; source: string; at: number; category: string; pinned: boolean; hidden?: boolean; eventId: number | null }
export interface Config { real: boolean; paused: boolean; chainId: number; contract: string; start: number; daily: number }
export interface Me { id: number; name: string; balance: number; dailyAt: number; positions: Position[] }
export interface Position { market: number; yes: number; no: number; spent: number; got: number }
export interface Staff { address: string; owner: boolean; creator: boolean; approver: boolean; name: string }
/** What the contract stores a fingerprint of, so the rules can't be changed after people have traded. */
export const refText = (title: string, label: string, rules: string) => `${title}${label ? ` | ${label}` : ""}\n\n${rules}`;
