// The banner at the top of the home page. Staff write its words in Staff, Home page.
import {useEffect, useState} from "react";
import type {Banner, Front} from "../shared/types.ts";
import {Link} from "./ui.tsx";

/** The last word is in light green, as in "Predict. Stake. Win." */
function Title({t}: {t: string}) {
  const i = t.trim().lastIndexOf(" ") + 1;
  return <h1 className={t.length <= 21 ? "one" : t.length > 34 ? "long" : ""}>{t.slice(0, i)}<em>{t.slice(i)}</em></h1>;
}

export function Hero({list, still = false}: {list: Banner[]; still?: boolean}) {
  const [at, setAt] = useState(0), [stop, setStop] = useState(still), now = list[Math.min(at, list.length - 1)]!;
  useEffect(() => {
    if (stop || list.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => setAt((at + 1) % list.length), 8000);
    return () => clearTimeout(t);
  }, [at, stop, list.length]);
  return <section className="hero" aria-label="Announcements" onPointerEnter={() => setStop(true)} onPointerLeave={() => setStop(still)} onFocus={() => setStop(true)}>
    <div className="rock"><img key={now.image} src={now.image || "/rock.webp"} alt={now.image ? "" : "Zuma Rock, with two Nigerian flags"} fetchPriority="high" referrerPolicy="no-referrer" onError={(e) => { if (!e.currentTarget.src.endsWith("/rock.webp")) e.currentTarget.src = "/rock.webp"; }} /></div>
    <div className="says">{list.map((b, i) => <div key={i} className="say" data-off={b !== now || undefined} inert={b !== now}>
      {b.top && <p>{b.top}</p>}<Title t={b.title} />{b.text && <p>{b.text}</p>}{b.button && <Link to={b.to} className="btn">{b.button} →</Link>}</div>)}
      {list.length > 1 && <div className="dots">{list.map((b, i) => <button key={i} aria-label={`Show: ${b.title}`} aria-current={b === now} onClick={() => { setAt(i); setStop(true); }} />)}</div>}</div>
  </section>;
}

export function Countdown({title, at, over}: {title: string; at: number; over?: string}) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.max(0, Math.floor(at - t / 1000)), two = (n: number) => String(n).padStart(2, "0");
  return <section className="count"><p>{title}</p><h2>{new Date(at * 1000).toLocaleDateString("en-GB", {day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos"})}</h2>
    {s ? <dl role="timer">{([["Days", Math.floor(s / 86400)], ["Hours", Math.floor(s / 3600) % 24], ["Minutes", Math.floor(s / 60) % 60], ["Seconds", s % 60]] as const).map(([k, v]) => <div key={k}><dd>{two(v)}</dd><dt>{k}</dt></div>)}</dl> : over && <p>{over}</p>}</section>;
}

export const Top = ({front}: {front: Front}) => {
  const count = front.count && front.count.at * 1000 > Date.now() ? front.count : null;
  return <div className={count ? "first" : "first alone"}><Hero list={front.banners} />{count && <Countdown {...count} />}</div>;
};
