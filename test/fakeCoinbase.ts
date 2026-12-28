// Stands in for Coinbase's sign-in when the browser journey is tested on this machine (vite build --mode fake). Never part of the real site.
import {createWalletClient, http} from "viem";
import {generatePrivateKey, privateKeyToAccount} from "viem/accounts";
import {baseSepolia} from "viem/chains";
const get = () => JSON.parse(localStorage.getItem("fake") ?? "null") as {email: string; google: boolean} | null;
const account = () => { const k = localStorage.getItem("fake.key") ?? generatePrivateKey(); localStorage.setItem("fake.key", k); return privateKeyToAccount(k as `0x${string}`); };
let state: ((x: unknown) => void)[] = [], now: unknown = null;
export async function initialize() {
  const q = new URLSearchParams(location.search);
  if (!q.get("flow_id")) return;
  history.replaceState(null, "", location.pathname);
  if (q.get("error")) now = {status: "error"}; else { localStorage.setItem("fake", JSON.stringify({email: "ada@example.com", google: true})); now = {status: "success"}; }
  state.forEach((f) => f(now));
}
export const isSignedIn = async () => !!get();
export const signOut = async () => { localStorage.removeItem("fake"); };
export const signInWithEmail = async ({email}: {email: string}) => ({flowId: email});
export async function verifyEmailOTP({flowId, otp}: {flowId: string; otp: string}) { if (otp !== "123456") throw Object.assign(new Error("invalid otp"), {statusCode: 400}); localStorage.setItem("fake", JSON.stringify({email: flowId, google: false})); }
export async function signInWithOAuth() { location.href = `${location.pathname}?code=x&provider_type=google&flow_id=f`; await new Promise(() => {}); }
export const onOAuthStateChange = (f: (x: unknown) => void) => { state.push(f); f(now); };
export async function getCurrentUser() { const g = get()!; return {evmAccountObjects: [{address: account().address}], authenticationMethods: {[g.google ? "google" : "email"]: {email: g.email}}}; }
export const signEvmMessage = async ({message}: {message: string}) => { if (!get()) throw new Error("signed out"); return {signature: await account().signMessage({message})}; };
export async function sendEvmTransaction({transaction, network}: {transaction: Record<string, unknown>; network: string}) {
  if (!get()) throw new Error("signed out");
  if (network !== "base-sepolia") throw new Error("wrong network");
  return {transactionHash: await createWalletClient({account: account(), chain: baseSepolia, transport: http()}).sendTransaction(transaction as never)};
}
export async function createEvmKeyExportIframe({target, onStatusUpdate}: {target: HTMLElement; onStatusUpdate: (s: string) => void}) { const b = document.createElement("button"); b.textContent = "Copy private key"; b.onclick = () => onStatusUpdate("success"); target.append(b as never); return {cleanup: () => b.remove()}; }
export type OAuthFlowState = {status?: string};
