import {useEffect, useState} from "react";
import {buy, sell} from "../shared/math.ts";
import type {EventView, MarketView} from "../shared/types.ts";
import {api, pct, store, type Me} from "./api.ts";
import {isOpen, Link, LOW_ETH, money, Part, useApp, useBusy, useLoad} from "./ui.tsx";
import {buyUsdc, ethOf, read, sellUsdc, usdcOf} from "./wallet.ts";

export function Trade({e, m, side, setSide, after}: {e: EventView; m: MarketView; side: boolean; setSide: (y: boolean) => void; after: () => void}) {
  const {config, me, setMe, mode, ask, wallet, toast} = useApp(), real = mode === "usdc";
  const [buying, setBuying] = useState(true), [text, setText] = useState(""), [busy, run] = useBusy(), [adult, setAdult] = useState(store.get("cv.18") === "1");
  const chain = useLoad(async () => {
    if (!real || !wallet || !m.chain) return null;
    const [away, bal, wei, [sh]] = await Promise.all([read<bigint>(config.chainId, config.contract, "missing").catch(() => 0n), usdcOf(config.chainId, wallet), ethOf(config.chainId, wallet), read<[bigint, bigint][]>(config.chainId, config.contract, "getShares", [wallet, [BigInt(m.chain.id)]])]);
    return {away: away > 0n, bal: Number(bal), low: wei < LOW_ETH, yes: Number(sh![0]), no: Number(sh![1])};
  }, [real, wallet, m.id, config.contract], 20_000);
  useEffect(() => setText(""), [m.id, buying, mode]);
  if (!isOpen(e)) return null;
  if (real && config.blocked) return <aside className="ticket"><b>USDC trading is not available in your country.</b><p>You can still play with free points.</p></aside>;
  if (real && !m.chain) return <aside className="ticket"><p>This question is only open with free points for now.</p></aside>;

  const pos = me?.positions.find((x) => x.market === m.id);
  const have = real ? {cash: chain.d?.bal ?? 0, yes: chain.d?.yes ?? 0, no: chain.d?.no ?? 0} : {cash: me?.balance ?? 0, yes: pos?.yes ?? 0, no: pos?.no ?? 0};
  const most = buying ? have.cash : side ? have.yes : have.no;
  const n = Number(text), amount = text && Number.isFinite(n) && n > 0 && n < 1e9 ? Math.min(Math.round(n * 1e6), Number.MAX_SAFE_INTEGER) : 0;
  const pool = real ? {yes: BigInt(m.chain!.yes), no: BigInt(m.chain!.no), rate: m.chain!.rate} : {yes: BigInt(m.yes), no: BigInt(m.no), rate: 0};
  const f = (buying ? buy : sell)(pool, side, BigInt(amount)), get = Number(buying ? f.shares : f.amount);
  const avg = buying ? amount / get : (get + Number(f.fee)) / amount, p = real ? m.cp! : m.p, now = side ? p : 1 - p;
  const min = Math.floor(get * 0.98), signedIn = real ? !!wallet : !!me, halt = e.paused || config.paused, away = real && !!chain.d?.away, stopped = away || (halt && buying);
  const go = () => run("Sending…", async (step) => {
    if (real) {
      store.set("cv.18", "1");
      if (buying) await buyUsdc(config.chainId, config.contract, m.chain!.id, side, BigInt(amount), BigInt(min), step);
      else { step("Confirm in your wallet"); await sellUsdc(config.chainId, config.contract, m.chain!.id, side, BigInt(amount), BigInt(min)); }
      await chain.load();
    } else setMe((await api<{me: Me}>("trade", {market: m.id, yes: side, buy: buying, amount, min})).me);
    toast(buying ? "Done. Your shares are in Portfolio." : "Sold."); setText(""); after();
  });
  return <aside className="ticket">
    {away && <p className="warn"><b>USDC trading is stopped.</b> The money was moved to safety in an emergency. Buying, selling and collecting open again when it is back. Your shares stay in your wallet.</p>}
    {halt && !away && <p className="warn">Buying is paused {config.paused ? "on all questions" : "on this question"} for a moment. You can still sell.</p>}
    {e.multi && <p className="who">{m.label}</p>}
    <div className="tabs">{[true, false].map((b) => <button key={String(b)} className={buying === b ? "on" : ""} onClick={() => setBuying(b)}>{b ? "Buy" : "Sell"}</button>)}</div>
    <div className="pair"><button className={`btn yes ${side ? "on" : ""}`} aria-pressed={side} onClick={() => setSide(true)}>Yes {pct(p)}</button><button className={`btn no ${side ? "" : "on"}`} aria-pressed={!side} onClick={() => setSide(false)}>No {pct(1 - p)}</button></div>
    <label>{buying ? "Amount" : "Shares to sell"}<span className="field"><input inputMode="decimal" placeholder="0" value={text} onChange={(x) => setText(x.target.value.replace(",", ".").replace(/[^\d.]/g, ""))} /><em>{buying ? (real ? "USDC" : "pts") : "shares"}</em></span></label>
    <div className="chips">{(buying && !signedIn ? [10, 50, 100] : []).map((x) => <button key={x} onClick={() => setText(String(x))}>{x}</button>)}{signedIn && <Part all={most} set={setText} />}</div>
    {signedIn && <p className="row"><span>You have</span><b>{buying ? money(mode, most) : `${(most / 1e6).toLocaleString("en", {maximumFractionDigits: 2})} shares`}</b></p>}
    {amount > 0 && get > 0 && <>
      <p className="row"><span>Average price</span><b>{(avg * 100).toFixed(1)}{real ? "¢" : " / 100"}</b></p>
      {real && <p className="row"><span>Fee</span><b>{money(mode, Number(f.fee))}</b></p>}
      <p className="row main"><span>{buying ? `You get if ${side ? "Yes" : "No"}` : "You receive"}</span><b>{money(mode, get)}</b></p>
      {avg > now * 1.1 && buying && <p className="warn">Your trade is big for this question and moves the price. A smaller one gets a better price.</p>}
    </>}
    {real && buying && signedIn && <label className="tick"><input type="checkbox" checked={adult} onChange={(x) => setAdult(x.target.checked)} />I am 18 or older and I understand I can lose this money.</label>}
    {!signedIn ? <button className="btn main wide" onClick={() => ask("wallet")}>{real ? "Connect wallet" : "Connect wallet to trade"}</button>
      : <button className="btn main wide" disabled={!!busy || stopped || !get || amount > most || (real && buying && !adult)} onClick={go}>{busy || (amount > most ? (buying ? "Not enough" : "Not that many shares") : `${buying ? "Buy" : "Sell"} ${side ? "Yes" : "No"}`)}</button>}
    {real && signedIn && chain.d && (amount > most && buying || chain.d.low) && <Link to="/wallet" className="btn line wide">{amount > most && buying ? "Add USDC" : "Add a little ETH for the network fee"}</Link>}
    {!signedIn && !real && <button className="btn soft wide" onClick={() => ask("join")}>Or join free with {config.start.toLocaleString("en")} points</button>}
    <p className="mute">{real ? "Real USDC on Base. Only use what you can afford to lose." : "Free points. They have no money value and can't be cashed out."}</p>
  </aside>;
}
