// Off: the source is not published. With the setting `publish` at 1 and verify.json (contracts/export.cjs) on the site, this
// publishes the source of both contracts, so anyone can read what the code on Base does.
// Sourcify checks it and passes it on to Basescan. It is free and needs no key. The cron carries on until it is done.
import {createPublicClient, type Hex} from "viem";
import {base} from "viem/chains";
import artifact from "../contract/artifact.json" with {type: "json"};
import {transport} from "../shared/rpc.ts";
import type {Proof, Source} from "../shared/types.ts";
import {Bad, now, settings, type Env} from "./db.ts";
const API = "https://sourcify.dev/server/v2", SOLC = "0.8.28+commit.7893614a", NAME = "contracts/CredivoteMarket.sol:CredivoteMarket", TRIES = 60;

interface Job { isJobCompleted: boolean; contract?: {match?: string | null}; error?: {message?: string}; externalVerifications?: {etherscan?: {error?: string; verificationId?: string}} }
const EMPTY: Source = {ok: false, job: "", scan: "", err: ""};
const vaultOf = (env: Env) => (contract: string) => createPublicClient({chain: base, transport: transport(env.RPC_URL)}).readContract({address: contract as Hex, abi: artifact.abi, functionName: "vault"}) as Promise<string>;

async function step(s: Source, address: string, path: string, body: () => Promise<object>, get: typeof fetch): Promise<Source> {
  if (s.ok) return s;
  const ask = (u: string, init?: RequestInit) => get(`${API}/${u}`, {...init, signal: AbortSignal.timeout(15_000)});
  if (s.job) {
    const r = await ask(`verify/${s.job}`);
    if (!r.ok) return {...s, job: r.status === 404 ? "" : s.job};
    const j = await r.json() as Job, e = j.externalVerifications?.etherscan;
    if (!j.isJobCompleted) return s;
    if (!j.contract?.match) return {...EMPTY, err: (j.error?.message ?? "The code didn't match.").slice(0, 200)};
    return {ok: true, job: s.job, scan: e?.verificationId ? "sent" : "", err: (e?.error ?? "").slice(0, 200)};
  }
  const has = await ask(`contract/${base.id}/${address}`);
  if (has.ok && (await has.json() as {match?: string | null}).match) return {...EMPTY, ok: true};
  const r = await ask(`${path}/${base.id}/${address}`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(await body())});
  if (r.status === 409) return {...EMPTY, ok: true};
  const j = await r.json().catch(() => ({})) as {verificationId?: string; message?: string};
  return j.verificationId ? {...EMPTY, job: j.verificationId} : {...EMPTY, err: (j.message ?? `Sourcify answered ${r.status}.`).slice(0, 200)};
}

/** One step further each time. Finished or given up means it does nothing, unless a person asks for it (`again`). */
export async function verify(env: Env, again = false, get: typeof fetch = (...a) => fetch(...a), findVault = vaultOf(env)): Promise<Proof | null> {
  const {contract, publish} = await settings(env.DB);
  if (publish !== "1") return null;
  if (!contract) { if (again) throw new Bad("Deploy the contract first."); return null; }
  const row = await env.DB.prepare("SELECT v FROM settings WHERE k='source'").first<{v: string}>();
  let p = row ? JSON.parse(row.v) as Proof : null;
  if (p?.contract !== contract) p = {contract, vault: "", market: EMPTY, safe: EMPTY, tries: 0, at: 0};
  if ((p.market.ok && p.safe.ok) || (!again && p.tries >= TRIES)) return p;
  if (again && now() - p.at < 10) return p;
  const next: Proof = {...p, tries: again ? 0 : p.tries + 1, at: now()}, soft = (s: Source) => (e: unknown): Source => { console.error("source", e); return s; };
  if (!next.vault) next.vault = await findVault(contract).catch((e) => { console.error("source", e); return ""; });
  [next.market, next.safe] = await Promise.all([
    step(p.market, contract, "verify", async () => ({stdJsonInput: await (await env.ASSETS.fetch("https://site/verify.json")).json(), compilerVersion: SOLC, contractIdentifier: NAME}), get).catch(soft(p.market)),
    // The vault is Gnosis's own build. Its source is already public on other chains, so Sourcify finds it by its code.
    next.vault ? step(p.safe, next.vault, "verify/similarity", async () => ({}), get).catch(soft(p.safe)) : p.safe,
  ]);
  await env.DB.prepare("INSERT INTO settings VALUES('source',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify(next)).run();
  return next;
}
