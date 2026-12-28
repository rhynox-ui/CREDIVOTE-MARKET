// The wallet a person gets when they sign in with Google or email.
// Coinbase makes and guards the key and signs only for the person who is signed in. The key never reaches our page or our server.
import {createEvmKeyExportIframe, getCurrentUser, initialize, isSignedIn, onOAuthStateChange, sendEvmTransaction, signEvmMessage, signInWithEmail, signInWithOAuth, signOut, verifyEmailOTP, type OAuthFlowState} from "@coinbase/cdp-core";
import {getAddress, hexToString, isHex, toHex, type Address, type EIP1193Provider, type Hex} from "viem";
import {chainOf, reader} from "./chain.ts";
import {PERSONAL, type Found} from "./wallet.ts";

let ready: Promise<void> | null = null, project = "";
export function start(id: string) {
  if (ready && project === id) return ready;
  project = id;
  return ready = initialize({projectId: id, disableAnalytics: true, ethereum: {createOnLogin: "eoa"}}).catch((e) => { ready = null; throw e; });
}
/** What went wrong, in words a person can use. */
const plain = (e: unknown) => {
  const x = e as {errorType?: string; statusCode?: number; message?: string}, t = `${x?.errorType ?? ""} ${x?.message ?? ""}`;
  if (/otp|code/i.test(t) && /invalid|incorrect|expired|mismatch|bad.?request/i.test(t)) return new Error("That code is wrong or too old. Check the newest email or ask for another code.");
  if (x?.statusCode === 429 || /rate.?limit|too many/i.test(t)) return new Error("Too many tries. Wait a few minutes and try again.");
  if (/email/i.test(t) && /invalid|bad.?request/i.test(t)) return new Error("Check the email address.");
  if (/network|fetch|timeout/i.test(t)) return new Error("Could not reach the sign-in service. Check your internet and try again.");
  return new Error("Sign-in didn't work. Try again in a moment.");
};
const tidy = async <T,>(f: () => Promise<T>) => { try { return await f(); } catch (e) { throw plain(e); } };
/** Someone else may have used this browser before. */
const fresh = async (id: string) => { await start(id); if (await isSignedIn()) await signOut(); };
export const sendCode = (id: string, email: string) => tidy(async () => { await fresh(id); return (await signInWithEmail({email})).flowId; });
export const checkCode = (flowId: string, otp: string) => tidy(async () => { await verifyEmailOTP({flowId, otp}); });
/** Leaves for Google. The person comes back to this same page, where `finishGoogle` carries on. */
export const google = (id: string) => tidy(async () => { await fresh(id); await signInWithOAuth("google"); });
export async function finishGoogle(id: string) {
  await tidy(() => start(id));
  const s = await new Promise<OAuthFlowState | null>((done) => {
    const t = setTimeout(() => done(null), 25_000);
    onOAuthStateChange((x) => { if (x?.status === "success" || x?.status === "error") { clearTimeout(t); done(x); } });
  });
  if (s?.status !== "success") throw new Error("Google sign-in was not finished. Try again.");
}
export const leave = async (id: string) => { await start(id); if (await isSignedIn()) await signOut(); };

export interface Owner { address: Address; email: string }
/** Who is signed in, or null. A new person's wallet is made while they sign in. */
export async function owner(id: string): Promise<Owner | null> {
  await start(id);
  if (!(await isSignedIn())) return null;
  const u = await getCurrentUser(), a = u?.evmAccountObjects?.[0]?.address, m = u?.authenticationMethods as {email?: {email?: string}; google?: {email?: string}} | undefined;
  return a ? {address: getAddress(a), email: m?.google?.email ?? m?.email?.email ?? ""} : null;
}

interface Tx { to?: Address; data?: Hex; value?: Hex }
/** Speaks the same language as a browser wallet, so trading, collecting and signing in use the very same code. */
export function provider(address: Address, chainId: number): EIP1193Provider {
  let chain = chainId, last = {n: -1, chain: 0, at: 0};
  const send = async (t: Tx) => {
    const c = reader(chain), value = BigInt(t.value ?? 0);
    const p = await c.prepareTransactionRequest({account: address, chain: chainOf(chain), type: "eip1559", to: t.to, data: t.data, value} as never) as unknown as {nonce: number; gas: bigint; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint};
    // Base answers from many machines, and one may not have seen the transaction of a second ago.
    const nonce = last.chain === chain && Date.now() - last.at < 60_000 ? Math.max(p.nonce, last.n + 1) : p.nonce;
    const {transactionHash} = await sendEvmTransaction({evmAccount: address, network: chain === 8453 ? "base" : "base-sepolia", transaction: {chainId: chain, type: "eip1559", ...(t.to ? {to: t.to} : {}), ...(t.data ? {data: t.data} : {}), value, nonce, gas: p.gas * 12n / 10n, maxFeePerGas: p.maxFeePerGas, maxPriorityFeePerGas: p.maxPriorityFeePerGas}});
    last = {n: nonce, chain, at: Date.now()};
    return transactionHash;
  };
  const request = async ({method, params = []}: {method: string; params?: unknown[]}) => {
    switch (method) {
      case "eth_accounts": case "eth_requestAccounts": return [address];
      case "eth_chainId": return toHex(chain);
      case "wallet_switchEthereumChain": { const n = Number((params[0] as {chainId: string}).chainId); if (n !== 8453 && n !== 84532) throw new Error("This wallet works on Base only."); chain = n; return null; }
      case "personal_sign": { const m = params[0] as string; return (await signEvmMessage({evmAccount: address, message: isHex(m) ? hexToString(m) : m})).signature; }
      case "eth_sendTransaction": return send(params[0] as Tx);
      default: throw Object.assign(new Error(`${method} is not supported.`), {code: 4200});
    }
  };
  return {request, on: () => {}, removeListener: () => {}} as unknown as EIP1193Provider;
}
export async function found(id: string, chainId: number): Promise<Found | null> {
  const o = await owner(id);
  return o && {name: PERSONAL, provider: provider(o.address, chainId)};
}
/** A button in Coinbase's own frame that copies the key straight to the clipboard. Our page can't see it. */
export async function keyButton(id: string, address: Address, target: HTMLElement, onStatus: (ok: boolean) => void) {
  await start(id);
  return (await createEvmKeyExportIframe({address, target, projectId: id, label: "Copy private key", onStatusUpdate: (s) => { if (s === "success") onStatus(true); else if (s === "error") onStatus(false); }})).cleanup;
}
