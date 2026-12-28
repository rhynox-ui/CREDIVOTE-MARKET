// Everything that talks to Base. It loads only when it is needed, so the first page stays small.
import {createPublicClient, encodeAbiParameters, parseAbi, createWalletClient, custom, erc20Abi, getAddress, http, isAddress, keccak256, parseEventLogs, toBytes, type Abi, type Address, type Hex} from "viem";
import {base} from "viem/chains";
import artifact from "../contract/artifact.json";
import {wallet} from "./wallet.ts";
import {refText, type EventView} from "../shared/types.ts";

export const ABI = artifact.abi as Abi;
/** The vault that holds the money (Gnosis Conditional Tokens), with our contract's errors so they can be explained. */
const VAULT = [...parseAbi(["function safeTransferFrom(address from,address to,uint256 id,uint256 value,bytes data)", "function safeBatchTransferFrom(address from,address to,uint256[] ids,uint256[] values,bytes data)"]), ...ABI.filter((x) => x.type === "error")] as Abi;
export const USDC: Record<number, Address> = {8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"};
/** Base, the only network we use. */
export const chainOf = (id: number) => { if (id !== base.id) throw new Error("This works on Base only."); return base; };
export const reader = (id: number) => createPublicClient({chain: chainOf(id), transport: http()});

export {getAddress};
async function signer(chainId: number) {
  const me = wallet();
  if (!me) throw new Error("Connect a wallet first.");
  const chain = chainOf(chainId), c = createWalletClient({account: me.address, chain, transport: custom(me.provider)});
  if (await c.getChainId() !== chainId) await c.switchChain({id: chainId}).catch(async () => { await c.addChain({chain}); await c.switchChain({id: chainId}); });
  return c;
}
export async function sign(message: string) {
  const me = wallet();
  if (!me) throw new Error("Connect a wallet first.");
  return createWalletClient({account: me.address, transport: custom(me.provider)}).signMessage({message});
}

async function done(chainId: number, hash: Hex) {
  const r = await reader(chainId).waitForTransactionReceipt({hash});
  if (r.status !== "success") throw new Error("The transaction failed. Nothing was taken except the network fee.");
  return r;
}
/** Simulated first, so a mistake is caught before the wallet opens. */
export async function write(chainId: number, address: string, functionName: string, args: unknown[], abi = ABI) {
  const c = await signer(chainId), a = address as Address;
  const {request} = await reader(chainId).simulateContract({address: a, abi, functionName, args, account: c.account});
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
const tokens = async (chainId: number, contract: string, ids: number[]) => {
  const [vault, [list]] = await Promise.all([read<string>(chainId, contract, "vault"), read<[{yesId: bigint; noId: bigint}[]]>(chainId, contract, "getMarkets", [ids.map(BigInt)])]);
  return {vault, list};
};
/** Sends the shares from the person's wallet to the pool, which pays USDC back in the same transaction. No permission is given. */
export async function sellUsdc(chainId: number, contract: string, id: number, yes: boolean, shares: bigint, min: bigint) {
  const me = wallet();
  if (!me) throw new Error("Connect a wallet first.");
  const {vault, list} = await tokens(chainId, contract, [id]);
  return write(chainId, vault, "safeTransferFrom", [me.address, contract, yes ? list[0]!.yesId : list[0]!.noId, shares, encodeAbiParameters([{type: "uint256"}, {type: "uint256"}, {type: "uint256"}], [BigInt(id), min, soon()])], VAULT);
}
/** Turns every finished share into USDC in one transaction. */
export async function collectUsdc(chainId: number, contract: string, ids: number[]) {
  const me = wallet();
  if (!me) throw new Error("Connect a wallet first.");
  const who = me.address, [{vault, list}, held] = await Promise.all([tokens(chainId, contract, ids), read<[bigint, bigint][]>(chainId, contract, "getShares", [who, ids.map(BigInt)])]);
  const all = ids.flatMap((id, i) => [{id, t: list[i]!.yesId, v: held[i]![0]}, {id, t: list[i]!.noId, v: held[i]![1]}]).filter((x) => x.v > 0n);
  return write(chainId, vault, "safeBatchTransferFrom", [who, contract, all.map((x) => x.t), all.map((x) => x.v), encodeAbiParameters([{type: "uint256[]"}], [all.map((x) => BigInt(x.id))])], VAULT);
}
export const ethOf = (chainId: number, who: string) => reader(chainId).getBalance({address: who as Address});
/** ETH kept back so that sending everything still leaves the network fee. */
export const feeRoom = async (chainId: number) => 20_000_000_000_000n + 60_000n * (await reader(chainId).estimateFeesPerGas()).maxFeePerGas;
/** Why this address can't be used, or nothing if it is fine. */
export function badTarget(to: string, from: string, ...ours: string[]): string {
  if (!isAddress(to, {strict: false})) return "That is not a full wallet address. It starts with 0x and has 42 characters.";
  if (!isAddress(to)) return "One letter of that address looks wrong. Copy it again.";
  const t = to.toLowerCase();
  if (/^0x0{36}/.test(t)) return "Money sent to that address is gone for good.";
  if (t === from.toLowerCase()) return "That is this wallet's own address.";
  if (ours.some((x) => x && x.toLowerCase() === t)) return "That is a contract, not a wallet. Money sent there is gone for good.";
  return "";
}
/** Sends USDC or ETH out of the connected wallet. */
export async function send(chainId: number, token: "USDC" | "ETH", to: string, amount: bigint) {
  const c = await signer(chainId), bad = badTarget(to, c.account.address, USDC[chainId]!);
  if (bad) throw new Error(bad);
  if (amount <= 0n) throw new Error("Type an amount.");
  if (token === "USDC") return write(chainId, USDC[chainId]!, "transfer", [to, amount], erc20Abi as unknown as Abi);
  return done(chainId, await c.sendTransaction({to: to as Address, value: amount}));
}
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
export async function deploy(chainId: number, treasury: string, approvers: string[], cap: bigint, deposit: bigint, step: (s: string) => void) {
  const c = await signer(chainId), vault = (await import("../contract/vault.json")).default;
  // First the vault, exactly as Gnosis built it, then our contract on top of it.
  step("1 of 2: deploy the vault");
  const v = (await done(chainId, await c.deployContract({abi: vault.abi as Abi, bytecode: vault.bytecode as Hex}))).contractAddress;
  if (!v) throw new Error("No vault address came back.");
  step("2 of 2: deploy the market contract");
  const r = await done(chainId, await c.deployContract({abi: ABI, bytecode: artifact.bytecode as Hex, args: [USDC[chainId]!, v, c.account.address, getAddress(treasury), approvers.map((a) => getAddress(a)), cap, deposit]}));
  if (!r.contractAddress) throw new Error("No contract address came back.");
  return r.contractAddress;
}
