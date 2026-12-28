// Which wallet is connected, and plain words for what goes wrong. The code that talks to Base is in chain.ts and loads when it is needed.
import type {Address, EIP1193Provider} from "viem";
import type * as Chain from "./chain.ts";

export const chain = () => import("./chain.ts");
export const chainName = (id: number) => (id === 8453 ? "Base" : "Base Sepolia (test network)");
export const scan = (id: number) => (id === 8453 ? "https://basescan.org" : "https://sepolia.basescan.org");
const later = <K extends "write" | "usdcOf" | "ethOf" | "buyUsdc" | "sellUsdc" | "collectUsdc" | "object" | "sign">(k: K) => (async (...a: unknown[]) => ((await chain())[k] as (...x: unknown[]) => unknown)(...a)) as unknown as typeof Chain[K];
export const write = later("write"), usdcOf = later("usdcOf"), ethOf = later("ethOf"), buyUsdc = later("buyUsdc"), sellUsdc = later("sellUsdc"), collectUsdc = later("collectUsdc"), object = later("object"), sign = later("sign");
export const read = async <T,>(...a: Parameters<typeof Chain.read>) => (await chain()).read<T>(...a);

/** The name of the wallet that comes with a Google or email account. */
export const PERSONAL = "Credivote wallet";
export interface Found { name: string; provider: EIP1193Provider }
const found = new Map<string, Found>();
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e) => { const {info, provider} = (e as CustomEvent<{info: {uuid: string; name: string}; provider: EIP1193Provider}>).detail; found.set(info.uuid, {name: info.name, provider}); });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}
export function wallets(): Found[] {
  const w = (window as {ethereum?: EIP1193Provider}).ethereum;
  return found.size ? [...found.values()] : w ? [{name: "Browser wallet", provider: w}] : [];
}
let current: {address: Address; provider: EIP1193Provider; name: string} | null = null;
export const connected = () => current?.address ?? null;
export const isPersonal = () => current?.name === PERSONAL;
const watched = new WeakSet<object>();
export async function connect(w: Found, quiet = false) {
  const [[a], {getAddress}] = await Promise.all([w.provider.request({method: quiet ? "eth_accounts" : "eth_requestAccounts"}), chain()]);
  if (!a) throw new Error("No wallet was picked.");
  current = {address: getAddress(a), provider: w.provider, name: w.name};
  if (!watched.has(w.provider)) w.provider.on?.("accountsChanged", (l) => { if (!current) return; current = l[0] ? {address: getAddress(l[0]), provider: w.provider, name: w.name} : null; window.dispatchEvent(new Event("cv-wallet")); });
  watched.add(w.provider);
  window.dispatchEvent(new Event("cv-wallet"));
  return current.address;
}
export function disconnect() { current = null; window.dispatchEvent(new Event("cv-wallet")); }
/** The connected wallet, for the code that signs. */
export const wallet = () => current;
/** After a reload: picks up the same wallet again without asking, if it still allows this site. */
export async function resume(name: string, address: string, config?: {signin: string; chainId: number}) {
  const w = name !== PERSONAL ? wallets().find((x) => x.name === name) : config?.signin ? await (await import("./personal.ts")).found(config.signin, config.chainId).catch(() => null) : null;
  if (!w || current) return;
  const a = await connect(w, true).catch(() => null);
  if (a && a !== address) disconnect();
}
const SAY: Record<string, string> = {
  Slippage: "The price just moved. Check it and try again.", Closed: "Trading on this question is closed.", IsPaused: "Buying is paused for a moment.", OverCap: "This question has reached its limit.",
  NotAllowed: "This wallet is not allowed to do that on the contract.", NotClosed: "The question is still open.", AlreadyDecided: "That was already decided.", NotFinal: "The result is not final yet.", Nothing: "There is nothing to take.",
  Expired: "It took too long. Try again.", BadInput: "The contract refused these values.", ERC20InsufficientBalance: "Not enough USDC.", OwnableUnauthorizedAccount: "Only the contract's owner wallet can do that.",
};
export function say(e: unknown): string {
  const v = e as {walk?: (f: (x: unknown) => boolean) => unknown; shortMessage?: string; message: string};
  // An error from the viem library. Checked by its shape, so that library doesn't have to load with the page.
  if (e instanceof Error && v.walk && v.shortMessage) {
    const r = v.walk((x) => (x as Error)?.name === "ContractFunctionRevertedError") as {data?: {errorName?: string}; reason?: string} | null;
    const name = r?.data?.errorName ?? r?.reason ?? "";
    if (SAY[name]) return SAY[name];
    if (/exceeds balance/i.test(name + e.message)) return "Not enough USDC.";
    if (/rejected|denied/i.test(e.message)) return "Cancelled in the wallet.";
    if (/insufficient funds/i.test(e.message)) return "Not enough ETH on Base for the network fee.";
    return v.shortMessage;
  }
  return e instanceof Error ? e.message : (e as {code?: number})?.code === 4001 ? "Cancelled in the wallet." : "Something went wrong. Try again.";
}

