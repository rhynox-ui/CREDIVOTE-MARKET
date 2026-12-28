// Reads the USDC questions from the contract on Base. The Worker holds no key and never sends a transaction.
import {createPublicClient, keccak256, toBytes, type Hex} from "viem";
import {base} from "viem/chains";
import artifact from "../contract/artifact.json" with {type: "json"};
import {transport} from "../shared/rpc.ts";
import {price} from "../shared/math.ts";
import {refText, type ChainState} from "../shared/types.ts";
import {Bad, now, settings, type Env, type Settings} from "./db.ts";
import {settle} from "./points.ts";

export type Read = (ids: number[]) => Promise<(ChainState & {ref: string})[]>;
interface Raw { ref: string; yes: bigint; no: bigint; volume: bigint; fees: bigint; sets: bigint; closeTime: bigint; feeRate: number; proposed: number; round: number; readyAt: bigint; settled: boolean; seedLeft: bigint }

export function reader(env: Env, s: Settings): Read {
  const c = createPublicClient({chain: base, transport: transport(env.RPC_URL)});
  return async (ids) => {
    const [list, results] = await c.readContract({address: s.contract as Hex, abi: artifact.abi, functionName: "getMarkets", args: [ids.map(BigInt)]}) as [Raw[], number[]];
    return list.map((m, i) => ({
      id: ids[i]!, ref: m.ref, yes: Number(m.yes), no: Number(m.no), volume: Number(m.volume), fees: Number(m.fees), held: m.settled && !m.seedLeft ? 0 : Number(m.sets),
      closeTime: Number(m.closeTime), rate: m.feeRate, proposed: m.proposed, round: m.round, readyAt: Number(m.readyAt), result: results[i]!,
    }));
  };
}

const json = ({ref: _ref, ...c}: ChainState & {ref: string}) => JSON.stringify(c);

/** Joins a question on the site to the ones just opened on Base, after checking they are the same question. */
export async function link(db: D1Database, read: Read, event: number, ids: number[]) {
  const e = await db.prepare("SELECT title, rules, closes_at FROM events WHERE id=?").bind(event).first<{title: string; rules: string; closes_at: number}>();
  const {results: ms} = await db.prepare("SELECT id, label, chain_no FROM markets WHERE event_id=? ORDER BY id").bind(event).all<{id: number; label: string; chain_no: number | null}>();
  if (!e || !ms.length || ids.length !== ms.length || !ids.every((x) => Number.isSafeInteger(x) && x >= 0)) throw new Bad("These don't match the question.");
  if (ms.some((m) => m.chain_no !== null)) throw new Bad("This question is already open in USDC.");
  const states = await read(ids);
  ms.forEach((m, i) => {
    if (states[i]!.ref !== keccak256(toBytes(refText(e.title, m.label, e.rules))) || states[i]!.closeTime !== e.closes_at) throw new Bad("The question on Base is not the same as this one.");
  });
  await db.batch(ms.map((m, i) => db.prepare("UPDATE markets SET chain_no=?, chain=? WHERE id=?").bind(ids[i]!, json(states[i]!), m.id)));
}

export async function sync(db: D1Database, read: Read) {
  const {results: ms} = await db.prepare("SELECT id, event_id e, chain_no no, chain, result FROM markets WHERE chain_no IS NOT NULL AND (result=0 OR json_extract(chain,'$.held')>0) ORDER BY id DESC LIMIT 150").all<{id: number; e: number; no: number; chain: string; result: number}>();
  if (!ms.length) return 0;
  const states = await read(ms.map((m) => m.no)), t = now(), out: D1PreparedStatement[] = [];
  ms.forEach((m, i) => {
    const s = states[i]!, was = JSON.parse(m.chain) as ChainState, next = json(s);
    if (next !== m.chain) out.push(db.prepare("UPDATE markets SET chain=? WHERE id=?").bind(next, m.id));
    if (s.yes !== was.yes || s.no !== was.no) out.push(db.prepare("INSERT INTO prices(market_id,real,at,p) VALUES(?,1,?,?)").bind(m.id, t, price(s.yes, s.no)));
    // Closed early on Base: close the points side too.
    if (s.closeTime < was.closeTime) out.push(db.prepare("UPDATE events SET closes_at=MIN(closes_at,?) WHERE id=?").bind(Math.min(s.closeTime, t), m.e));
    // Postponed on Base: the points side follows, and the result is expected later by as much.
    if (s.closeTime > was.closeTime) out.push(db.prepare("UPDATE events SET due=CASE WHEN due=0 THEN 0 ELSE due+?1-?2 END, closes_at=?1 WHERE id=?3 AND closes_at<>?1").bind(s.closeTime, was.closeTime, m.e));
  });
  if (out.length) await db.batch(out);
  // The result on Base also decides the points side.
  for (const [i, m] of ms.entries()) if (!m.result && states[i]!.result) await settle(db, m.id, states[i]!.result);
  await db.prepare("UPDATE events SET done=1 WHERE done=0 AND NOT EXISTS(SELECT 1 FROM markets WHERE event_id=events.id AND result=0)").run();
  return ms.length;
}

export async function syncNow(env: Env) {
  const s = await settings(env.DB);
  return /^0x[0-9a-f]{40}$/i.test(s.contract) ? sync(env.DB, reader(env, s)) : 0;
}
