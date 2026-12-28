// Everything that talks to Base. It loads only when it is needed, so the first page stays small.
import {createPublicClient, encodeAbiParameters, encodeDeployData, formatEther, parseAbi, createWalletClient, custom, erc20Abi, getAddress, keccak256, parseEventLogs, toBytes, type Abi, type Address, type Hex} from "viem";
import {base} from "viem/chains";
import artifact from "../contract/artifact.json";
import {store} from "./api.ts";
import {transport} from "../shared/rpc.ts";
import {wallet} from "./wallet.ts";
import {refText, type EventView} from "../shared/types.ts";

export const ABI = artifact.abi as Abi;
/** The vault that holds the money (Gnosis Conditional Tokens), with our contract's errors so they can be explained. */
const VAULT = [...parseAbi(["function safeTransferFrom(address from,address to,uint256 id,uint256 value,bytes data)", "function safeBatchTransferFrom(address from,address to,uint256[] ids,uint256[] values,bytes data)"]), ...ABI.filter((x) => x.type === "error")] as Abi;
export const USDC: Record<number, Address> = {8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"};
/** Base, the only network we use. */
export const chainOf = (id: number) => { if (id !== base.id) throw new Error("This works on Base only."); return base; };
export const reader = (id: number) => createPublicClient({chain: chainOf(id), transport: transport(), pollingInterval: 2000});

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
/** For steps that must never be paid twice. The transaction is written down on this device as soon as it is sent, so pressing the button again carries on with it. */
async function once(chainId: number, key: string, submit: () => Promise<Hex>) {
  let hash = store.get(key) as Hex | null;
  if (!hash) store.set(key, hash = await submit());
  try {
    const r = await reader(chainId).waitForTransactionReceipt({hash, timeout: 90_000});
    if (r.status === "success") return r;
  } catch {
    const gone = await reader(chainId).getTransaction({hash}).then(() => false, (e: Error) => e.name === "TransactionNotFoundError");
    if (!gone) throw new Error("Base hasn't confirmed it yet. Wait a minute and press the button again: it carries on from here and nothing is paid twice.");
    store.set(key, null);
    throw new Error("Base never received the transaction. Check your wallet's history, then try again.");
  }
  store.set(key, null);
  throw new Error("The transaction failed. Nothing was taken except the network fee.");
}
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Simulated first, so a mistake is caught before the wallet opens. */
async function submit(chainId: number, address: string, functionName: string, args: unknown[], abi = ABI) {
  const c = await signer(chainId);
  const {request} = await reader(chainId).simulateContract({address: address as Address, abi, functionName, args, account: c.account});
  return c.writeContract(request as never);
}
export const write = async (chainId: number, address: string, functionName: string, args: unknown[], abi = ABI) => done(chainId, await submit(chainId, address, functionName, args, abi));
export const read = <T,>(chainId: number, address: string, functionName: string, args: unknown[] = []) => reader(chainId).readContract({address: address as Address, abi: ABI, functionName, args}) as Promise<T>;
export const tokenOf = (chainId: number, token: string, who: string) => reader(chainId).readContract({address: token as Address, abi: erc20Abi, functionName: "balanceOf", args: [who as Address]});
/** Our dollar, which stands for the USDC behind the shares. The first version of the contract had none. */
export const dollarOf = (chainId: number, contract: string) => read<string>(chainId, contract, "dollar").catch((e: Error) => { if (/revert|returned no data/i.test(e.message)) return ""; throw e; });
/** The first two versions of the contract can only close a question earlier. */
export const canPostpone = (chainId: number, contract: string) => read<bigint>(chainId, contract, "MAX_POSTPONE").then(() => true, (e: Error) => { if (/revert|returned no data/i.test(e.message)) return false; throw e; });
export const supplyOf = (chainId: number, token: string) => reader(chainId).readContract({address: token as Address, abi: erc20Abi, functionName: "totalSupply"});
export const payUsdc = (chainId: number, to: string, amount: bigint) => write(chainId, USDC[chainId]!, "transfer", [to, amount], erc20Abi as unknown as typeof ABI);
export const usdcOf = (chainId: number, who: string) => reader(chainId).readContract({address: USDC[chainId]!, abi: erc20Abi, functionName: "balanceOf", args: [who as Address]});

/** Allows exactly this amount, not an unlimited one. */
async function allow(chainId: number, spender: string, amount: bigint) {
  const c = await signer(chainId), token = USDC[chainId]!;
  const has = () => reader(chainId).readContract({address: token, abi: erc20Abi, functionName: "allowance", args: [c.account.address, spender as Address]});
  if (await has() >= amount) return;
  await done(chainId, await c.writeContract({address: token, abi: erc20Abi, functionName: "approve", args: [spender as Address, amount]}));
  // Base answers from many computers. Wait until the one we ask has seen it too.
  for (let i = 0; i < 10 && await has() < amount; i++) await pause(1000);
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
export async function object(chainId: number, contract: string, id: number) {
  await allow(chainId, contract, await read<bigint>(chainId, contract, "objectionDeposit"));
  return write(chainId, contract, "object", [BigInt(id)]);
}

const opening = (contract: string, event: number) => `cv.open.${contract}.${event}`;
/** Opened on Base, but this site hasn't joined it to the question yet. */
export const halfOpen = (contract: string, event: number) => !!store.get(opening(contract, event));
/** `join` ties the new markets to the question on the site. If the phone stops in between, pressing again goes on from there. */
export async function openOnBase(chainId: number, contract: string, e: EventView, rate: number, seed: bigint, step: (s: string) => void, join: (ids: number[]) => Promise<unknown>) {
  const key = opening(contract, e.id);
  if (!store.get(key)) { step("1 of 2: allow the starting money"); await allow(chainId, contract, seed * BigInt(e.markets.length)); }
  step(store.get(key) ? "Finishing…" : "2 of 2: open the question on Base");
  const r = await once(chainId, key, () => submit(chainId, contract, "create", [e.markets.map((m) => ({ref: keccak256(toBytes(refText(e.title, m.label, e.rules))), closeTime: BigInt(e.closesAt), feeRate: rate, seed, start: Math.round(Math.min(0.98, Math.max(0.02, m.p)) * 10_000)}))]));
  const ids = (parseEventLogs({abi: ABI, logs: r.logs, eventName: "Created"}) as unknown as {args: {id: bigint}}[]).map((l) => Number(l.args.id));
  step("Checking…");
  for (let i = 0; ; i++) try { await join(ids); break; } catch (x) { if (i === 3) throw x; await pause(2000); }
  store.set(key, null);
}

/** Sends a new contract. The gas is worked out here over our own connection: some wallet apps refuse to do it for something this big. */
async function create(chainId: number, abi: Abi, bytecode: Hex, args: unknown[] = []) {
  const c = await signer(chainId), r = reader(chainId), data = encodeDeployData({abi, bytecode, args});
  const [need, price, have] = await Promise.all([r.estimateGas({account: c.account.address, data}).catch(() => 0n), r.getGasPrice().catch(() => 0n), r.getBalance({address: c.account.address}).catch(() => null)]);
  const gas = need * 115n / 100n;
  if (have !== null && gas && have < gas * price) throw new Error(`Not enough ETH on Base for the network fee. You have ${Number(formatEther(have)).toFixed(6)} and need about ${Number(formatEther(gas * price * 2n)).toFixed(6)}.`);
  return c.sendTransaction({data, ...(gas ? {gas} : {})});
}
const VAULT_TX = "cv.deploy.vault", MARKET_TX = "cv.deploy.market";
/** With `last`: the market contract itself was sent already, so nothing in the form matters any more. */
export const halfDeployed = (last = false) => !!(store.get(MARKET_TX) || (!last && store.get(VAULT_TX)));
export const forgetDeploy = () => [VAULT_TX, MARKET_TX, "cv.deploy.form"].forEach((k) => store.set(k, null));
/** `keep` saves the address on the site. Until that has worked, pressing again goes on from the last finished step. */
export async function deploy(chainId: number, approvers: string[], cap: bigint, deposit: bigint, step: (s: string) => void, keep: (contract: string) => Promise<unknown>) {
  // First the vault, exactly as Gnosis built it, then our contract on top of it.
  step("1 of 2: deploy the vault");
  const vault = (await import("../contract/vault.json")).default;
  const v = (await once(chainId, VAULT_TX, () => create(chainId, vault.abi as Abi, vault.bytecode as Hex))).contractAddress;
  if (!v) { store.set(VAULT_TX, null); throw new Error("No vault address came back. Use a normal wallet such as MetaMask to deploy."); }
  step("2 of 2: deploy the market contract");
  const r = await once(chainId, MARKET_TX, async () => create(chainId, ABI, artifact.bytecode as Hex, [USDC[chainId]!, v, (await signer(chainId)).account.address, approvers.map((a) => getAddress(a)), cap, deposit]));
  if (!r.contractAddress) { store.set(MARKET_TX, null); throw new Error("No contract address came back. Use a normal wallet such as MetaMask to deploy."); }
  step("Saving…"); await keep(r.contractAddress); forgetDeploy();
  return r.contractAddress;
}
