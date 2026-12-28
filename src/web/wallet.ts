// Browser wallets on Base. Every payment is confirmed by the person in their own wallet.
import {BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, custom, erc20Abi, getAddress, http, keccak256, parseEventLogs, toBytes, type Abi, type Address, type EIP1193Provider, type Hex} from "viem";
import {base, baseSepolia} from "viem/chains";
import artifact from "../contract/artifact.json";
import {refText, type EventView} from "../shared/types.ts";

export const ABI = artifact.abi as Abi;
export const USDC: Record<number, Address> = {8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 84532: "0x036CbD53842c5426634e7929541eC2318f3dCF7e"};
export const chainOf = (id: number) => (id === 8453 ? base : baseSepolia);
export const chainName = (id: number) => (id === 8453 ? "Base" : "Base Sepolia (test network)");
export const scan = (id: number) => (id === 8453 ? "https://basescan.org" : "https://sepolia.basescan.org");
export const reader = (id: number) => createPublicClient({chain: chainOf(id), transport: http()});

interface Found { name: string; provider: EIP1193Provider }
const found = new Map<string, Found>();
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e) => { const {info, provider} = (e as CustomEvent<{info: {uuid: string; name: string}; provider: EIP1193Provider}>).detail; found.set(info.uuid, {name: info.name, provider}); });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}
export function wallets(): Found[] {
  const w = (window as {ethereum?: EIP1193Provider}).ethereum;
  return found.size ? [...found.values()] : w ? [{name: "Browser wallet", provider: w}] : [];
}
let current: {address: Address; provider: EIP1193Provider} | null = null;
export const connected = () => current?.address ?? null;
export async function connect(w: Found) {
  const [a] = await w.provider.request({method: "eth_requestAccounts"});
  if (!a) throw new Error("No wallet was picked.");
  current = {address: getAddress(a), provider: w.provider};
  w.provider.on?.("accountsChanged", (l) => { current = l[0] ? {address: getAddress(l[0]), provider: w.provider} : null; window.dispatchEvent(new Event("cv-wallet")); });
  window.dispatchEvent(new Event("cv-wallet"));
  return current.address;
}
async function signer(chainId: number) {
  if (!current) throw new Error("Connect a wallet first.");
  const chain = chainOf(chainId), c = createWalletClient({account: current.address, chain, transport: custom(current.provider)});
  if (await c.getChainId() !== chainId) await c.switchChain({id: chainId}).catch(async () => { await c.addChain({chain}); await c.switchChain({id: chainId}); });
  return c;
}
export async function sign(message: string) {
  if (!current) throw new Error("Connect a wallet first.");
  return createWalletClient({account: current.address, transport: custom(current.provider)}).signMessage({message});
}

const SAY: Record<string, string> = {
  Slippage: "The price just moved. Check it and try again.", Closed: "Trading on this question is closed.", IsPaused: "Buying is paused for a moment.", OverCap: "This question has reached its limit.",
  NotAllowed: "This wallet is not allowed to do that on the contract.", NotClosed: "The question is still open.", AlreadyDecided: "That was already decided.", NotFinal: "The result is not final yet.", Nothing: "There is nothing to take.",
  Expired: "It took too long. Try again.", BadInput: "The contract refused these values.", ERC20InsufficientBalance: "Not enough USDC.", OwnableUnauthorizedAccount: "Only the contract's owner wallet can do that.",
};
export function say(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    const name = r instanceof ContractFunctionRevertedError ? r.data?.errorName ?? r.reason ?? "" : "";
    if (SAY[name]) return SAY[name];
    if (/exceeds balance/i.test(name + e.message)) return "Not enough USDC.";
    if (/rejected|denied/i.test(e.message)) return "Cancelled in the wallet.";
    if (/insufficient funds/i.test(e.message)) return "Not enough ETH on Base for the network fee.";
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : (e as {code?: number})?.code === 4001 ? "Cancelled in the wallet." : "Something went wrong. Try again.";
}

async function done(chainId: number, hash: Hex) {
  const r = await reader(chainId).waitForTransactionReceipt({hash});
  if (r.status !== "success") throw new Error("The transaction failed. Nothing was taken except the network fee.");
  return r;
}
/** Simulated first, so a mistake is caught before the wallet opens. */
export async function write(chainId: number, address: string, functionName: string, args: unknown[]) {
  const c = await signer(chainId), a = address as Address;
  const {request} = await reader(chainId).simulateContract({address: a, abi: ABI, functionName, args, account: c.account});
  return done(chainId, await c.writeContract(request as never));
}
export const read = <T,>(chainId: number, address: string, functionName: string, args: unknown[] = []) => reader(chainId).readContract({address: address as Address, abi: ABI, functionName, args}) as Promise<T>;
export const usdcOf = (chainId: number, who: string) => reader(chainId).readContract({address: USDC[chainId]!, abi: erc20Abi, functionName: "balanceOf", args: [who as Address]});

/** Allows exactly this amount, not an unlimited one. */
async function allow(chainId: number, spender: string, amount: bigint) {
  const c = await signer(chainId), token = USDC[chainId]!;
  const has = await reader(chainId).readContract({address: token, abi: erc20Abi, functionName: "allowance", args: [c.account.address, spender as Address]});
  if (has < amount) await done(chainId, await c.writeContract({address: token, abi: erc20Abi, functionName: "approve", args: [spender as Address, amount]}));
}
const soon = () => BigInt(Math.floor(Date.now() / 1000) + 600);
export async function buyUsdc(chainId: number, contract: string, id: number, yes: boolean, amount: bigint, min: bigint, step: (s: string) => void) {
  step("1 of 2: allow this amount in your wallet"); await allow(chainId, contract, amount);
  step("2 of 2: confirm the trade in your wallet"); return write(chainId, contract, "buy", [BigInt(id), yes, amount, min, soon()]);
}
export const sellUsdc = (chainId: number, contract: string, id: number, yes: boolean, shares: bigint, min: bigint) => write(chainId, contract, "sell", [BigInt(id), yes, shares, min, soon()]);
export async function object(chainId: number, contract: string, id: number) {
  await allow(chainId, contract, await read<bigint>(chainId, contract, "objectionDeposit"));
  return write(chainId, contract, "object", [BigInt(id)]);
}

export async function openOnBase(chainId: number, contract: string, e: EventView, rate: number, seed: bigint, step: (s: string) => void): Promise<number[]> {
  step("1 of 2: allow the starting money"); await allow(chainId, contract, seed * BigInt(e.markets.length));
  step("2 of 2: open the question on Base");
  const r = await write(chainId, contract, "create", [e.markets.map((m) => ({ref: keccak256(toBytes(refText(e.title, m.label, e.rules))), closeTime: BigInt(e.closesAt), feeRate: rate, seed, start: Math.round(Math.min(0.98, Math.max(0.02, m.p)) * 10_000)}))]);
  return (parseEventLogs({abi: ABI, logs: r.logs, eventName: "Created"}) as unknown as {args: {id: bigint}}[]).map((l) => Number(l.args.id));
}
export async function deploy(chainId: number, treasury: string, approvers: string[], cap: bigint, deposit: bigint) {
  const c = await signer(chainId);
  const r = await done(chainId, await c.deployContract({abi: ABI, bytecode: artifact.bytecode as Hex, args: [USDC[chainId]!, c.account.address, getAddress(treasury), approvers.map((a) => getAddress(a)), cap, deposit]}));
  if (!r.contractAddress) throw new Error("No contract address came back.");
  return r.contractAddress;
}
