// The person's own wallet: what is in it, how to add to it and how to take money out.
import {useEffect, useRef, useState} from "react";
import {formatUnits, parseUnits} from "viem";
import {renderSVG} from "uqr";
import {short, usd} from "./api.ts";
import {LOW_ETH, signLabel, useApp, useBusy, useLoad} from "./ui.tsx";
import {badTarget, ethOf, feeRoom, read, send, USDC, usdcOf} from "./chain.ts";
import {chainName, isPersonal, scan} from "./wallet.ts";

const eth = (v: bigint) => `${Number(formatUnits(v, 18)).toLocaleString("en", {maximumFractionDigits: 6})} ETH`;
const show = (t: "USDC" | "ETH", v: bigint) => (t === "USDC" ? usd(Number(v)) : eth(v));
export default function Purse() {
  const {config, wallet, me, ask, toast} = useApp(), chain = config.chainId, mine = isPersonal();
  const [tab, setTab] = useState<"in" | "out">("in"), last = useRef<{usdc: bigint; eth: bigint} | null>(null);
  const has = useLoad(async () => { if (!wallet) return null; const [usdc, e, room] = await Promise.all([usdcOf(chain, wallet), ethOf(chain, wallet), feeRoom(chain)]); return {usdc, eth: e, room}; }, [wallet, chain], 12_000);
  useEffect(() => {
    const a = last.current, b = has.d; last.current = b ?? null;
    if (a && b && b.usdc > a.usdc) toast(`${usd(Number(b.usdc - a.usdc))} arrived.`);
    else if (a && b && b.eth > a.eth) toast(`${eth(b.eth - a.eth)} arrived.`);
  }, [has.d, toast]);
  const who = useLoad(async () => (wallet && mine ? (await import("./personal.ts")).owner(config.signin) : null), [wallet, mine]);
  if (!wallet) return <><h1>Wallet</h1><p className="empty">{me?.wallet ? `Sign in again to open your wallet ${short(me.wallet)}.` : config.signin ? "Sign in with Google or email and you get your own wallet on Base for USDC and ETH." : "Connect a wallet to see your USDC and ETH on Base."}<br /><button className="btn main" onClick={() => ask("wallet")}>{signLabel(config)}</button></p></>;
  const copy = () => void navigator.clipboard.writeText(wallet).then(() => toast("Address copied."), () => toast("Press and hold the address to copy it.", true));
  const open = config.real && !config.blocked, low = !!has.d && has.d.eth < LOW_ETH;
  return <div className="purse"><header className="h"><h1>Wallet</h1>{chain !== 8453 && <span className="tag">Test network, not real money</span>}</header>
    <dl className="tiles"><div><dt>USDC</dt><dd>{has.d ? usd(Number(has.d.usdc)) : "–"}</dd></div><div><dt>ETH for network fees</dt><dd>{has.d ? eth(has.d.eth) : "–"}</dd></div></dl>
    {has.err && !has.d && <p className="mute">{has.err}</p>}
    {open && low && has.d!.usdc > 0n && <div className="note"><b>Add a little ETH.</b><p>Every trade and withdrawal pays a small network fee in ETH on Base. 0.0005 ETH usually covers many trades.</p></div>}
    {mine ? <>
      <div className="tabs" role="group" aria-label="Deposit or withdraw">{([["in", "Deposit"], ["out", "Withdraw"]] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === "in" ? open ? <Deposit address={wallet} copy={copy} chain={chain} /> : <div className="note"><b>{config.blocked ? "USDC trading is not available in your country." : "USDC trading isn't open yet."}</b><p>{config.blocked ? "Please don't send money here. If there is some in this wallet, you can withdraw it." : "Please don't send money here yet. You can play with free points now, and this page will show how to deposit when it opens."}</p></div>
        : has.d ? <Withdraw has={has.d} from={wallet} after={has.load} /> : <p className="empty">Loading…</p>}
      <details className="more"><summary>About this wallet</summary><p>This wallet belongs only to {who.d?.email ? <b>{who.d.email}</b> : "your account"}. Coinbase guards its key and signs only while you are signed in. Credivote never sees the key and can't move your money.</p><p>Sign in the same way each time. Google and an email code can open two different wallets.</p>
        <p><button className="copy" onClick={copy}>{wallet}</button><br /><a href={`${scan(chain)}/address/${wallet}`} target="_blank" rel="noopener noreferrer">See every movement on Basescan</a></p><Key address={wallet} /></details>
    </> : <div className="note"><b>This is the wallet you connected.</b><p>To add or take out money, use that wallet's own app and choose the Base network.</p><p><button className="copy" onClick={copy}>{wallet}</button><br /><a href={`${scan(chain)}/address/${wallet}`} target="_blank" rel="noopener noreferrer">See it on Basescan</a></p></div>}
  </div>;
}

function Deposit({address, copy, chain}: {address: string; copy: () => void; chain: number}) {
  return <section className="deposit"><img width="196" height="196" alt="QR code of your wallet address" src={`data:image/svg+xml,${encodeURIComponent(renderSVG(address, {border: 2}))}`} />
    <div><p>Your address on <b>{chainName(chain)}</b>, for both USDC and ETH:</p><p className="addr">{address}</p><button className="btn main" onClick={copy}>Copy address</button>
      <ol><li>In your exchange or wallet, choose to send <b>USDC</b> and paste this address.</li><li>Pick <b>Base</b> as the network. Money sent on another network may be lost.</li><li>Send a small amount first. It shows here within a minute or two.</li><li>Do the same with a little <b>ETH</b>, also on Base. It pays the network fees.</li></ol></div></section>;
}

function Withdraw({has, from, after}: {has: {usdc: bigint; eth: bigint; room: bigint}; from: string; after: () => Promise<void>}) {
  const {config, toast} = useApp(), chain = config.chainId, [busy, run] = useBusy(), [token, setToken] = useState<"USDC" | "ETH">("USDC"), [text, setText] = useState(""), [to, setTo] = useState(""), [sure, setSure] = useState(false), [paid, setPaid] = useState("");
  const vault = useLoad(async () => (config.contract ? read<string>(chain, config.contract, "vault") : ""), [chain, config.contract]);
  const places = token === "USDC" ? 6 : 18, most = token === "USDC" ? has.usdc : has.eth > has.room ? has.eth - has.room : 0n;
  const amount = /^\d{0,12}(\.\d*)?$/.test(text) && /\d/.test(text) && (text.split(".")[1] ?? "").length <= places ? parseUnits(text, places) : 0n;
  const wrong = to ? badTarget(to, from, USDC[chain]!, config.contract, vault.d ?? "") : "", poor = has.eth < LOW_ETH, ok = amount > 0n && amount <= most && to && !wrong && !poor;
  const pick = (t: "USDC" | "ETH") => { setToken(t); setText(""); setSure(false); };
  if (paid) return <div className="note"><b>Sent.</b><p><a href={`${scan(chain)}/tx/${paid}`} target="_blank" rel="noopener noreferrer">See it on Basescan</a></p><button className="btn line" onClick={() => setPaid("")}>Send more</button></div>;
  if (sure && ok) return <div className="note check"><b>Check before you send</b><dl className="facts"><dt>Amount</dt><dd>{show(token, amount)}</dd><dt>Network</dt><dd>{chainName(chain)}</dd><dt>To</dt><dd className="addr">{to}</dd></dl><p>Nobody can bring it back once it is sent. The other side must accept {token} on Base.</p>
    <div className="chips"><button className="btn main" disabled={!!busy} onClick={() => run("Sending…", async () => { const r = await send(chain, token, to, amount); setPaid(r.transactionHash); setSure(false); setText(""); toast("Sent."); await after(); })}>{busy || `Send ${show(token, amount)}`}</button><button className="btn line" disabled={!!busy} onClick={() => setSure(false)}>Go back</button></div></div>;
  return <form className="form" onSubmit={(e) => { e.preventDefault(); if (ok) setSure(true); }}>
    <div className="chips">{(["USDC", "ETH"] as const).map((t) => <button type="button" key={t} aria-pressed={t === token} className={t === token ? "on" : ""} onClick={() => pick(t)}>{t}</button>)}</div>
    <label>Amount<span className="field"><input inputMode="decimal" placeholder="0" value={text} onChange={(e) => setText(e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))} /><em>{token}</em></span></label>
    <p className="row"><span>You can send {show(token, most)}</span><button type="button" className="copy" onClick={() => setText(formatUnits(most, places))}>Max</button></p>
    <label>To this wallet address on Base<input value={to} placeholder="0x…" autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setTo(e.target.value.trim())} /></label>
    {wrong && <p className="warn">{wrong}</p>}{poor && <p className="warn">You need a little ETH in this wallet to pay the network fee.</p>}
    <button className="btn main" disabled={!ok}>{amount > most ? "Not enough" : "Check and send"}</button></form>;
}

function Key({address}: {address: string}) {
  const {config, toast} = useApp(), [on, setOn] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on || !box.current) return;
    let stop: (() => void) | undefined, gone = false;
    void import("./personal.ts").then((p) => p.keyButton(config.signin, address as `0x${string}`, box.current!, (ok) => toast(ok ? "Key copied. Keep it somewhere safe and secret." : "The key could not be copied. Sign in again and retry.", !ok))).then((f) => { if (gone) f(); else stop = f; }, () => toast("The key could not be opened. Sign in again and retry.", true));
    return () => { gone = true; stop?.(); };
  }, [on, address, config.signin, toast]);
  return on ? <><p className="warn">Whoever has this key can take everything in the wallet. Never send it to anyone, not even us.</p><div ref={box} className="keybox" /></> : <p><button className="btn line" onClick={() => setOn(true)}>Take the key to another wallet app</button></p>;
}
