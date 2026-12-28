// What the connected wallet holds on Base, and how to add to it. Only the person's own wallet app can move the money.
import {renderSVG} from "uqr";
import {short, usd} from "./api.ts";
import {LOW_ETH, useApp, useLoad} from "./ui.tsx";
import {ethOf, NETWORK, SCAN, usdcOf} from "./wallet.ts";

export default function Purse() {
  const {config, wallet, me, ask, toast} = useApp(), chain = config.chainId;
  const has = useLoad(async () => { if (!wallet) return null; const [usdc, wei] = await Promise.all([usdcOf(chain, wallet), ethOf(chain, wallet)]); return {usdc: Number(usdc), wei}; }, [wallet, chain], 12_000);
  if (!wallet) return <><h1>Wallet</h1><p className="empty">{me?.wallet ? `Connect ${short(me.wallet)} again to see what it holds.` : "Connect a wallet to see your USDC and ETH on Base."}<br /><button className="btn main" onClick={() => ask("wallet")}>Connect wallet</button></p></>;
  const copy = () => void navigator.clipboard.writeText(wallet).then(() => toast("Address copied."), () => toast("Press and hold the address to copy it.", true));
  return <div className="purse"><h1>Wallet</h1>
    <dl className="tiles"><div><dt>USDC</dt><dd>{has.d ? usd(has.d.usdc) : "–"}</dd></div><div><dt>ETH for network fees</dt><dd>{has.d ? (Number(has.d.wei) / 1e18).toLocaleString("en", {maximumFractionDigits: 6}) : "–"}</dd></div></dl>
    {has.err && !has.d && <p className="mute">{has.err}</p>}
    {config.real && !config.blocked && has.d && has.d.wei < LOW_ETH && <div className="note"><b>Add a little ETH.</b><p>Every trade pays a small network fee in ETH on Base. 0.0005 ETH usually covers many trades.</p></div>}
    <section className="deposit"><img width="196" height="196" alt="QR code of your wallet address" src={`data:image/svg+xml,${encodeURIComponent(renderSVG(wallet, {border: 2}))}`} />
      <div><p>Your wallet on <b>{NETWORK}</b>:</p><p className="addr">{wallet}</p><button className="btn main" onClick={copy}>Copy address</button>
        {config.blocked ? <p className="gap">USDC trading is not available in your country. You can play with free points.</p> : config.real ? <ol><li>In your exchange or other wallet, send <b>USDC</b> to this address.</li><li>Pick <b>Base</b> as the network. Money sent on another network may be lost.</li><li>Send a small amount first. It shows here within a minute or two.</li><li>Do the same with a little <b>ETH</b>, also on Base.</li></ol> : <p className="gap">USDC trading isn't open yet, so there is nothing to add for now. You can play with free points.</p>}
        <p className="gap">Only you control this wallet. To take money out, send it from your wallet app. <a href={`${SCAN}/address/${wallet}`} target="_blank" rel="noopener noreferrer">See it on Basescan</a></p></div></section></div>;
}
