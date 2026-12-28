// The guide. Numbers in the examples are worked out with the same maths the site trades with, so they can't drift from it.
import {useEffect, useState, type ReactNode} from "react";
import {buy, price, sell} from "../shared/math.ts";
import {CATEGORIES, FEE_RATES, type Category} from "../shared/types.ts";
import {Link, useApp} from "./ui.tsx";
import {NETWORK, SCAN} from "./wallet.ts";

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const H = ({children: t}: {children: string}) => <h2 id={slug(t)}><a href={`#${slug(t)}`}>{t}</a></h2>;
const Table = ({head, rows}: {head: string[]; rows: ReactNode[][]}) => <div className="scroll"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>;
const Code = ({children}: {children: string}) => <pre><code>{children}</code></pre>;
const Out = ({to, children}: {to: string; children: ReactNode}) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;

const poolAt = (p: number, depth: number, rate: number) => ({yes: BigInt(Math.round(depth * 1e6 * Math.sqrt((1 - p) / p))), no: BigInt(Math.round(depth * 1e6 * Math.sqrt(p / (1 - p)))), rate});
const num = (x: bigint | number, d = 2) => (Number(x) / 1e6).toLocaleString("en", {minimumFractionDigits: d, maximumFractionDigits: d});
const per = (x: number) => `${(x * 100).toFixed(1)}%`;
/** Buys Yes with `spend` in a pool of the given depth. */
const example = (spend: number, p = 0.5, depth = 5000, rate = 0) => { const pool = poolAt(p, depth, rate), f = buy(pool, true, BigInt(Math.round(spend * 1e6))); return {f, after: price(f.yes, f.no), avg: spend / (Number(f.shares) / 1e6), pool: {yes: f.yes, no: f.no, rate}}; };

/** The subjects the site shows now. */
const useSubjects = () => useApp().config.focus === "all" ? [...CATEGORIES] : CATEGORIES.filter((c) => c === "Politics");

function Calculator() {
  const subjects = useSubjects();
  const [spend, setSpend] = useState("100"), [chance, setChance] = useState(40), [cat, setCat] = useState<Category | "">("");
  const n = Math.min(Number(spend) || 0, 1e6), rate = cat ? FEE_RATES[cat] : 0, x = n > 0 ? example(n, chance / 100, 5000, rate) : null, unit = cat ? "USDC" : "points";
  return <div className="note calc"><b>Try a trade</b>
    <div className="two"><label>You spend on Yes<input inputMode="decimal" value={spend} onChange={(e) => setSpend(e.target.value.replace(/[^\d.]/g, ""))} /></label>
      <label>Trading with<select value={cat} onChange={(e) => setCat(e.target.value as Category | "")}><option value="">Free points, no fee</option>{subjects.map((c) => <option key={c} value={c}>USDC, {c === "Politics" ? "election" : c} question</option>)}</select></label></div>
    <label>Chance of Yes now: {chance}%<input type="range" min={2} max={98} value={chance} onChange={(e) => setChance(Number(e.target.value))} /></label>
    {x && <dl className="facts"><dt>Shares you get</dt><dd>{num(x.f.shares)}</dd><dt>Average price</dt><dd>{(x.avg * 100).toFixed(1)} for 100 shares</dd>{cat && <><dt>Fee, already inside</dt><dd>{num(x.f.fee)} USDC</dd></>}<dt>Chance after your trade</dt><dd>{per(x.after)}</dd><dt>Paid if Yes wins</dt><dd>{num(x.f.shares)} {unit}</dd><dt>Paid if No wins</dt><dd>0</dd></dl>}
    <small>For a pool with a depth of 5,000. Deeper pools move less.</small></div>;
}

function Start() {
  const {config} = useApp();
  return <><p className="lead-p">Credivote Market lets you trade on Nigeria's 2027 elections: who becomes president, and who gets the most votes in each state. It is a prediction market, not a real vote. If you are right, your shares pay out. If you are wrong, they are worth nothing.</p>
    <H>The idea in one example</H>
    <p>A question asks: "Will the election go to a run-off?" Yes costs 60 and No costs 40, out of 100. You think it will, so you spend 60 points and get about 100 Yes shares.</p>
    <ul><li>They win: each Yes share pays 1 point. You get 100 back, a profit of 40.</li><li>They lose or draw: Yes shares pay nothing. You lose the 60.</li><li>They score early and Yes rises to 80 before trading closes: you can sell then for about 80 and keep a profit of 20, whatever happens next.</li></ul>
    <p>The price is also a forecast. Yes at 60 means the people trading think there is about a 60% chance.</p>
    <H>Two ways to trade</H>
    <Table head={["", "Free points", "USDC"]} rows={[["Cost", "Nothing", "Your own money"], ["What you can win", "A place on the leaderboard", "USDC"], ["Wallet needed", "No, but it keeps your account safe", "Yes, on the Base network"], ["Fee", "None", <Link to="/docs/fees">See Fees</Link>], ["Where it runs", "On our site", "In smart contracts on Base"], ["Status", "Open", config.real ? "Open" : "Not open yet"]]} />
    <H>Open an account</H>
    <ol><li>Tap <b>Connect wallet</b> at the top of the page and pick your wallet. On a phone, open credivote.xyz inside the wallet app's own browser.</li><li>Sign the message your wallet shows. It names our site, your address and a one-time code. It is free and gives us no control over the wallet.</li><li>You start with {config.start.toLocaleString("en")} points. Take {config.daily.toLocaleString("en")} more every day in <Link to="/portfolio">Portfolio</Link>.</li></ol>
    <p>No wallet? Choose <b>Continue without a wallet</b> and pick a name. That account lives only in this browser. If you clear the browser's data or lose the phone, it is gone, so connect a wallet when you can. Your name and points stay the same.</p>
    <H>Make your first trade</H>
    <ol><li>Open a question from the <Link to="/">home page</Link>, a news story or the <Link to="/elections">elections page</Link>.</li><li>Read the rules. They say exactly what counts as Yes and where the result will come from.</li><li>Tap Yes or No, type an amount and check the figures. "You get if Yes" is the full payout, including what you spent.</li><li>Confirm. Your shares appear in <Link to="/portfolio">Portfolio</Link>, where you can follow or sell them.</li></ol></>;
}

function Trading() {
  const {config} = useApp(), a = example(100), b = example(1000), s = sell(a.pool, true, a.f.shares);
  return <><p className="lead-p">Prices are not set by us. Every purchase and sale moves them. This page explains how, so that no figure on the ticket is a surprise.</p>
    <H>Shares and prices</H>
    <p>Every question has two kinds of share, Yes and No. When the result is known, the right one pays 1 and the other pays 0. Until then the two prices always add up to 1, because one Yes and one No together are sure to pay exactly 1.</p>
    <p>That is why Yes at 70% and No at 30% are the same opinion seen from two sides. If you think 70% is too high, buy No.</p>
    <H>Who you trade with</H>
    <p>You trade with a pool, not with another person. The pool holds Yes and No shares and always quotes a price, so you never wait for someone to take the other side. The rule it follows is <code>Yes shares × No shares = constant</code>, and the chance shown is <code>No shares ÷ (Yes shares + No shares)</code>.</p>
    <p>When you buy Yes, the pool has fewer Yes shares left, so the next one costs more. When people sell, it goes the other way.</p>
    <H>Why a big trade costs more</H>
    <p>The price moves while your own order is being filled. In a question at 50% with a depth of 5,000 points:</p>
    <Table head={["You spend", "Shares", "Average price", "Chance after"]} rows={[10, 100, 1000].map((x) => { const e = example(x); return [x.toLocaleString("en"), num(e.f.shares), (e.avg * 100).toFixed(1), per(e.after)]; })} />
    <p>Spending {(100).toLocaleString("en")} barely moves it. Spending 1,000 pushes it to {per(b.after)}, and your average price is {(b.avg * 100).toFixed(1)} instead of 50. The ticket warns you when your average is more than 10% above the price shown.</p>
    <Calculator />
    <H>Selling before the end</H>
    <p>You can sell any time until the question closes. If you spent 100 at 50% and sold straight away with nobody trading in between, you would get {num(s.amount)} points back. If the chance has risen since you bought, you get more. If it has fallen, less.</p>
    <p>Selling is useful for taking a profit early, or for getting something back when the news turns against you.</p>
    <H>If the price moves while you confirm</H>
    <p>Someone may trade a moment before you. We accept a result up to 2% worse than the ticket showed. Beyond that the trade is refused, nothing is taken and you can look at the new price.</p>
    <H>Holding both sides</H>
    <p>Nothing stops you from holding Yes and No in the same question. Each pair will pay exactly 1, so buying both on purpose gains nothing.</p>
    <H>Closing time</H>
    <p>Trading stops at the time shown on the question, in your own time zone. Staff can stop it earlier if the answer becomes known, and the owner can move it later if the vote itself is postponed. It can't move any more once someone has given a result.{config.paused && " Buying is paused at the moment."}</p></>;
}

const Questions = () => <><p className="lead-p">One rule for every question: the written rules decide, not the title and not what feels fair afterwards.</p>
  <H>Yes or No</H><p>One thing happens or it doesn't. "Will the 2027 presidential election go to a run-off?" Opens at 50%.</p>
  <H>Several answers</H>
  <p>"Who will win the 2027 presidential election?" has one line for each answer, and each line is its own Yes or No market with its own price. With six answers each opens at about 17%.</p>
  <ul><li>Buy <b>Yes</b> on a candidate if you think they will win.</li><li>Buy <b>No</b> on a candidate if you think anyone else will win. You don't have to know who.</li><li>When the result is known, Yes pays on the winner and No pays on everybody else.</li></ul>
  <p>Because the lines trade separately, their chances may add up to a little more or less than 100%. When they are far off, someone can profit by buying the cheap side, which pulls them back.</p>
  <H>State questions</H>
  <p>There is one for each of the 36 states and the FCT: which presidential candidate gets the most valid votes there, in the result INEC announces for the first round. It says nothing about who becomes president. A candidate can win your state and lose the country, and the two questions pay separately.</p>
  <p>This is only about the presidential vote. The photo beside each state is its governor today, not a candidate in the question.</p>
  <H>Governor and Senate questions</H>
  <p>28 states elect a governor on 6 February 2027. The other 8 vote in a different year. All 109 Senate seats are decided on 16 January, the same day as the presidential vote. Each question lists the candidates of the big parties by name, and the rules name everyone else on INEC's list.</p>
  <p>Some candidates are being challenged in court. If a party or a court replaces one, the line stays with the party: your shares stay as they are and we change the name.</p>
  <H>"Another candidate"</H><p>Covers every name on INEC's final list that doesn't have its own line. If one of them wins, "Another candidate" pays.</p>
  <H>How a good rule reads</H>
  <p>Before you trade, find three things in the rules: what must happen, by when, and who announces it. For the presidential election that is the candidate INEC officially declares and returns as winner. A run-off counts. Later court cases don't change the result.</p>
  <H>Who can open a question</H>
  <p>Only our team and people we have chosen. Everyone sees the same rules from the first trade to the last, because the title and rules can't be edited after a question opens. Only a replaced candidate's name can change. For USDC questions a fingerprint of the text is also stored on Base, so a change would show.</p>
  <p>Have an idea for a question? Send it to <Out to="https://x.com/Creditvote">@Creditvote on X</Out> with the source that would settle it.</p></>;

const Results = () => <><p className="lead-p">What happens between the last trade and the payout, and what you can do if you think we got it wrong.</p>
  <H>Free points</H>
  <ol><li>Trading closes.</li><li>The owner of the market looks at the source named in the rules and gives the result.</li><li>Straight after that, winning shares are paid into your points. You don't have to do anything.</li></ol>
  <H>USDC</H>
  <ol><li>Trading closes at the time written in the contract.</li><li><b>The owner of the market gives the result.</b> It is a public transaction from the owner's wallet.</li><li><b>24 hours to object.</b> Nothing is paid yet, and anyone can challenge the result.</li><li><b>Collect.</b> Winners tap Collect in Portfolio and the USDC arrives in the same transaction. There is no deadline for collecting.</li></ol>
  <p>If a question is open with both USDC and points, the points side copies the result from Base.</p>
  <H>When does the result come?</H>
  <p>Not when trading closes. An election question stops trading as voting starts, and INEC needs days to count. It declared the president four days after voting in both 2019 and 2023. The question page shows the date we expect. It is an estimate: the result is given when the source publishes it, whether that is earlier or later.</p>
  <p>On a free points question, the closing time can be moved if INEC moves the election, even just after trading closed, as long as no result was given. A USDC question works the same way, but the change is a public transaction from the owner's wallet, and the contract refuses it after a result was given or for more than a year ahead. If the vote is postponed, your shares stay as they are and you can keep trading.</p>
  <H>How to object</H>
  <p>On the question's page, tap <b>Object</b> during the 24 hours and pay the deposit shown there. The question must then be decided again, and the second result is final.</p>
  <Table head={["Second result", "Your deposit"]} rows={[["Different from the first", "Comes back to you. Take it in Portfolio."], ["The same as the first", "Kept, added to the fees"]]} />
  <p>The deposit is there so that nobody delays every payout for fun. A question can be objected to once.</p>
  <H>When a question is void</H>
  <p>Some things can't be answered fairly: a match is abandoned, an election is cancelled, the source never publishes. Then the question is void and every share, Yes and No, pays 0.50. If you bought Yes at 80 you lose part of your money. If you bought it at 30 you gain. Selling early is the only way to avoid that risk.</p>
  <H>If nobody decides</H>
  <p>If a USDC question still has no result 30 days after it closed, anyone can end it by calling <code>voidStuck</code> on the contract. Every share then pays 0.50. Your money can't be locked by us doing nothing.</p>
  <H>Who decides</H>
  <p>One wallet, the owner's, using the source written in the question's rules. The contract calls it an approver, and <code>getApprovers()</code> shows the full list. The owner can add more approvers and require several to agree. A newly added one must wait 48 hours before voting.</p>
  <p>This is a trust you should weigh. One person decides, and after an objection the same person decides again. The decision is public, so everyone can compare it with the source.</p></>;

function Usdc() {
  const {config} = useApp();
  return <>{!config.real && <p className="warn">USDC trading is not open yet. This page describes how it will work, so you can check it beforehand. Never send USDC to an address that claims to be ours.</p>}
    <p className="lead-p">USDC is a digital dollar: 1 USDC is meant to be worth 1 US dollar. You trade it from your own wallet on Base, a low-cost network built on Ethereum. While it backs your shares it sits in our contract, and the owner can move it in an emergency. See <Link to="/docs/safety">Safety</Link>.</p>
    <H>What you need</H>
    <ul><li>A wallet that works with Base: MetaMask, Base app, Trust Wallet, OKX Wallet, Phantom and others.</li><li>USDC <b>on the Base network</b>.</li><li>A little ETH on Base for network fees. A trade normally costs a few cents or less.</li></ul>
    <p>Buy both in a wallet or exchange you already trust, then withdraw to your own address and choose Base as the network. Send a small amount first. USDC sent on the wrong network may not be recoverable, and we can't get it back for you.</p>
    <H>Buying</H>
    <ol><li>Switch from Points to USDC at the top of the page and connect your wallet.</li><li>Choose your side and amount. The ticket shows the fee, the average price and the payout.</li><li>Your wallet asks twice. First you allow the contract to take exactly this amount, not more. Then you confirm the trade.</li></ol>
    <p>The shares go to your own wallet. They are tokens (ERC-1155), so some wallets show them, though often without a name.</p>
    <H>Selling and collecting</H>
    <p>Both take one confirmation and no permission. Your wallet sends the shares to the market contract, and the contract pays USDC back in the same transaction. If anything is wrong, such as a price that has moved too far, the whole transaction is undone and you still have your shares.</p>
    <H>Limits</H>
    <p>Each question has a maximum amount of USDC it can hold, shown to staff and written in the contract. When it is full, buying stops until someone sells. In an emergency the owner can pause buying, on one question or on all of them, and you can still sell and collect. In a serious one, such as a hack, the owner can also move all USDC to another wallet. Then nobody can buy, sell or collect until all of it is back.</p>
    <H>If this website disappears</H>
    <p>Your shares are in your wallet and the USDC behind them is in the contract, not on our website. When a result is final, anyone can call <code>settle</code> on the market contract, and then you call <code>redeemPositions</code> on the vault and <code>cash</code> on the market with your own wallet. <Link to="/docs/contracts">Smart contracts</Link> has the exact calls.</p>
    <H>Countries</H><p>USDC trading is not offered everywhere. If it isn't available where you are, the ticket says so and you can use free points. You are responsible for knowing the law and any tax that applies to you.</p></>;
}

function Fees() {
  const subjects = useSubjects(), pc = [10, 30, 50, 70, 90];
  return <><p className="lead-p">Free points have no fees. USDC trades have one fee, taken when you buy and when you sell. There is nothing to pay on winnings, deposits or waiting.</p>
    <H>The formula</H><Code>{"fee = shares × rate × price × (1 − price)"}</Code>
    <p>The last part makes the fee largest at 50%, where the outcome is most uncertain, and close to zero when a question is nearly decided. "Price" is what you pay for one share, from 0 to 1.</p>
    <H>Rates</H>
    <p>In USDC, for 100 shares bought at each price:</p>
    <Table head={["Subject", "Rate", ...pc.map((p) => `at ${p}¢`)]} rows={subjects.map((c) => [c === "Politics" ? "Elections" : c, `${FEE_RATES[c] / 100}%`, ...pc.map((p) => (100 * (FEE_RATES[c] / 1e4) * (p / 100) * (1 - p / 100)).toFixed(2))])} />
    <p>So 100 election shares at 50¢ cost 50 USDC, and {(100 * 0.04 * 0.25).toFixed(2)} USDC of fee. The ticket always shows the exact figure before you confirm, already included in the amount you typed.</p>
    <p>A question keeps the rate it opened with until the end. The contract refuses any rate above 10%, which is at most 2.5¢ a share.</p>
    <H>Other costs</H>
    <ul><li><b>Network fee.</b> Paid in ETH to Base, not to us.</li><li><b>Price movement.</b> A big order moves the price against itself. It isn't a fee, but it costs you. See <Link to="/docs/trading#why-a-big-trade-costs-more">Trading</Link>.</li></ul>
    <H>Where fees go</H><p>They collect in the contract and can only be sent to one public address, the treasury. They pay for running the market. Fees are counted apart from users' money, which they never touch.</p></>;
}

const Account = () => <><p className="lead-p">What the numbers on your profile mean, what other people can see, and how the leaderboard is worked out.</p>
  <H>Profit</H>
  <Code>{"profit = points you have + value of open shares now − free points we gave you"}</Code>
  <p>Open shares are counted at the current price, so profit moves even when you don't trade. Taking your daily points never raises it. "Biggest win" counts only answers you have finished: what you got back minus what you spent.</p>
  <H>Leaderboard</H>
  <p>"Today" starts at midnight in Nigeria. "7 days" and "30 days" show how much your profit changed since that many days ago, so an old lucky win doesn't keep someone on top forever. You can also sort by points traded. The top 50 are shown.</p>
  <H>What is public</H>
  <Table head={["Everyone can see", "Only you can see"]} rows={[["Name and joining date", "Your wallet address"], ["Trades and open shares", "Your points balance"], ["Profit and leaderboard place", "Saved questions"], ["Comments", ""]]} />
  <p>USDC trades are different: anything done on Base can be seen by anyone, under your wallet address.</p>
  <H>Names</H><p>3 to 20 letters or numbers, changed any time in Portfolio. Names that pretend to be Credivote, INEC, an admin or support are refused.</p>
  <H>Comments</H><p>The label beside a name shows what that person holds in the question, so you know which way they lean. Up to 500 characters. Links and wallet addresses are blocked because that is how people get robbed. You can remove your own comments, and staff remove abuse and false news.</p>
  <H>More than one device</H><p>Connect the same wallet on each one. If you played on a phone without a wallet and then connect a wallet that already has an account, that account opens. The guest account stays on the phone and comes back when you sign out.</p></>;

const Safety = () => <><p className="lead-p">Two kinds of risk: losing a trade, and being tricked. You choose the first. Nobody should face the second.</p>
  <H>Before you use real money</H>
  <ul><li>You can lose everything you put into a question. Most questions end with one side at zero.</li><li>Use only money you could lose without it hurting. Never rent, school fees or a loan.</li><li>A 90% chance still fails one time in ten.</li><li>If you are trading to win back a loss, stop for the day.</li></ul>
  <H>What could go wrong with the system</H>
  <ul><li><b>Our contract could have a mistake.</b> The vault that issues the shares is the audited Gnosis contract. Our own part, which holds the USDC and runs prices and results, has automatic tests but no outside audit yet.</li><li><b>The owner can move the USDC.</b> This is for emergencies, so the money can be saved from a hack. It also means you trust the owner: they can send all of it, yours included, to any wallet they choose, and the contract can't force them to bring it back. Every such move is public on Basescan.</li><li><b>The result could be wrong.</b> One person, the owner, decides it. You have 24 hours to object. See <Link to="/docs/results">Results</Link>.</li><li><b>USDC could lose its value or be frozen.</b> It is issued by Circle, which can block addresses.</li><li><b>The law could change.</b> Rules for prediction markets are not settled in many countries, Nigeria included.</li></ul>
  <H>How to spot a thief</H>
  <ul><li>We never ask for your recovery phrase or private key. No real service does.</li><li>We never message you first, and we have no "support agent" who needs you to verify your wallet.</li><li>We never ask you to send crypto to receive a prize or unlock an account.</li><li>Our only website is <b>credivote.xyz</b> and our only X account is <Out to="https://x.com/Creditvote">@Creditvote</Out>.</li></ul>
  <H>Check what you sign</H>
  <Table head={["What you do", "What your wallet should show"]} rows={[["Connect", "A message that starts \"Credivote Market sign-in\". No cost, no transaction."], ["Buy with USDC", "Permission for the exact amount you typed, then a transaction to the market contract"], ["Sell or collect", "One transaction that sends your shares"]]} />
  <p>If it shows a permission without a limit, or something you didn't start, refuse it.</p>
  <H>Not a poll</H><p>Chances come from people trading. They are not an opinion poll, a survey or an official result. Credivote is not connected to INEC, any party or any candidate.</p></>;

function Contracts() {
  const {config} = useApp();
  return <><p className="lead-p">For developers, and for anyone who wants to check our claims. Three contracts do everything on the USDC side.</p>
    <Table head={["Contract", "Job"]} rows={[["ConditionalTokens (vault)", <>Issues the shares. Published by <Out to="https://github.com/gnosis/conditional-tokens-contracts">Gnosis</Out>, also used by Polymarket, deployed unchanged.</>], ["CredivoteMarket", "Holds the USDC. Runs prices, results and fees. Written by us."], ["CredivoteDollar", "Stands for USDC inside the vault. One is made for each USDC that backs shares, and destroyed when it is paid out."]]} />
    <p>{config.contract ? <>CredivoteMarket on {NETWORK}: <Out to={`${SCAN}/address/${config.contract}`}><code>{config.contract}</code></Out>. Its <code>vault()</code> and <code>dollar()</code> functions give the addresses of the others.</> : "They are not deployed yet. The addresses will appear here."} The source code of our own part is not published.</p>
    <H>Where the money is</H>
    <p>The USDC is in CredivoteMarket. Each USDC behind shares makes one Yes and one No, and that is the only way shares come into being. <code>missing()</code> tells you how much is away because of an emergency withdrawal: 0 means every share is backed in full. The pool is funded by whoever opens the question, and that seed is at risk like any trader's money.</p>
    <H>Calls</H>
    <Table head={["To do this", "Call"]} rows={[
      ["Get a price", <code>quoteBuy(id, yes, amount)</code>], ["", <code>quoteSell(id, yes, shares)</code>],
      ["Buy", <code>buy(id, yes, amount, minShares, deadline)</code>],
      ["Sell", <><code>vault.safeTransferFrom(you, market, token, shares, data)</code> with data = <code>abi.encode(id, minAmount, deadline)</code></>],
      ["Read questions", <code>getMarkets(ids)</code>], ["Read shares", <code>getShares(user, ids)</code>],
      ["Object", <code>object(id)</code>], ["Collect through us", <><code>vault.safeBatchTransferFrom(you, market, tokens, amounts, data)</code> with data = <code>abi.encode(uint256[] ids)</code>, one id for each token</>],
      ["End a stuck question", <code>voidStuck(id)</code>]]} />
    <p>USDC and shares both have 6 decimals. Results are 1 for Yes, 2 for No and 3 for void. Sending shares to the market without valid data is refused, so they can't be lost that way.</p>
    <H>Collect without our website</H>
    <ol><li>Call <code>settle([id])</code> on CredivoteMarket. Anyone can, once the result is final.</li><li>Read <code>conditionId</code> from <code>getMarkets([id])</code>.</li><li>Call this on the vault from the wallet that holds the shares:</li></ol>
    <Code>{`redeemPositions(
  dollar,        // market.dollar()
  0x00…00,       // 32 zero bytes
  conditionId,
  [1, 2]         // both sides; the losing one pays 0
)`}</Code>
    <p>You receive Credivote Dollars. Call <code>cash(amount)</code> on CredivoteMarket to swap them for the same amount of USDC. This works unless an emergency withdrawal is out.</p>
    <H>What the owner can do</H>
    <Table head={["Can", "Can't"]} rows={[["Move all USDC, users' money included, to any wallet in an emergency (emergencyWithdraw). Everyone's payments stop until it is back", "Take shares out of anyone's wallet"], ["List who may open questions", "Pay some people while money is missing: it is all or nobody"], ["Decide results, and choose who else may (48-hour wait)", "Pay out before the 24 hours to object are over"], ["Pause buying, on one question or all", "Pause selling or collecting, except by an emergency withdrawal"], ["Send back tokens that reached the market contract by mistake (rescue)", "Use rescue on USDC that belongs to anyone: fees, deposits, refunds or a creator's starting money"], ["Set the limit for each question and the deposit", "Change the rules or fee rate of an open question"], ["Move the closing time later, up to a year ahead, if the vote is postponed (postpone)", "Move it once a result was given"], ["Withdraw fees to any wallet", "Upgrade or replace the contract's code"]]} />
    <H>Fixed numbers</H>
    <Table head={["Rule", "Value"]} rows={[["Approvers who must agree", <code>approvals()</code>], ["Time to object", "24 hours"], ["Wait for a new approver", "48 hours"], ["Anyone can void after", "30 days without a result"], ["Highest fee rate", "10%"]]} />
    <H>Audits</H>
    <p>The vault code was reviewed by <Out to="https://www.chainsecurity.com/security-audit/polymarket-conditional-tokens">ChainSecurity</Out> for Polymarket. We test CredivoteMarket ourselves, including random trading checked to the last unit. It has had no outside audit, and its source is not public, and the owner can move the money, so you are trusting us on that part.</p></>;
}

const FAQ: [string, ReactNode][] = [
  ["My wallet doesn't show up", <>On a phone, normal browsers like Chrome can't see your wallet app. Tap Connect wallet and choose your wallet from the list, or open credivote.xyz inside the wallet's own browser. On a computer, check that the wallet extension is on and refresh the page.</>],
  ["I signed, but nothing happened", "The sign-in code lasts a few minutes. Tap Connect wallet again and sign the new message. If the wallet shows an old request, reject it first."],
  ["My deposit hasn't arrived", <>Look for your address on Basescan from the <Link to="/wallet">Wallet</Link> page. If the money isn't there, ask the app you sent it from for the transaction and check that the network was Base.</>],
  ["My points are gone", "You are probably in another browser or on another phone. An account without a wallet stays where it was made. Open the site in that browser and connect a wallet there, and it will follow you from then on."],
  ["\"The price just moved\"", "Someone traded before you and the price changed by more than 2%. Nothing was taken. Check the new figure and try again."],
  ["Why did I get fewer shares than amount ÷ price?", <>Your own order moved the price while it was being filled, and with USDC the fee is inside the amount. <Link to="/docs/trading">Trading</Link> has an example.</>],
  ["The event has happened. Why am I not paid?", <>Points are paid when the result is given. USDC waits another 24 hours for objections, and then you collect it yourself in Portfolio. The question's page shows which step it is at.</>],
  ["Can I turn points into money?", "No. Points can't be bought, sold, sent or cashed out. Anyone offering to do it is cheating you."],
  ["Can I pay with naira or a card?", "Not at the moment. USDC trading takes only USDC on Base."],
  ["Is there an app?", "No. Any app in a store with our name is not ours. You can add the website to your phone's home screen from the browser menu."],
  ["A news story is wrong", "Headlines come from Nigerian publishers and open on their websites. We don't write them. Tell us on X if one is linked to the wrong question."],
  ["How do I delete my account?", "There is no button for it yet. Write to @Creditvote on X with your account name. Trades made on Base can't be deleted by anyone."]];
const Help = () => <><p className="lead-p">Short answers to the things people run into. If yours isn't here, write to <Out to="https://x.com/Creditvote">@Creditvote on X</Out>. Never put your recovery phrase in a message.</p>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</>;

const GUIDES: [string, string, string, () => ReactNode][] = [
  ["start", "Start here", "What this is, opening an account, your first trade", Start], ["trading", "Trading", "How prices move, with real examples and a calculator", Trading], ["questions", "Questions", "Yes or No, several answers, the state questions", Questions],
  ["results", "Results", "Who decides, how to object, what void means", Results], ["usdc", "USDC on Base", "Getting USDC, buying, selling and collecting", Usdc], ["fees", "Fees", "The one fee, by subject and price", Fees],
  ["account", "Account and leaderboard", "Profit, privacy, names and comments", Account], ["safety", "Safety and risks", "What can go wrong and how to avoid thieves", Safety], ["contracts", "Smart contracts", "Functions, limits and what the owner can't do", Contracts], ["help", "Problems and answers", "Wallet, points, payouts", Help]];

export default function Docs() {
  const {path} = useApp(), at = Math.max(0, GUIDES.findIndex((g) => path === `/docs/${g[0]}`)), index = path === "/docs", [id, title, , Page] = GUIDES[at]!, next = GUIDES[at + 1], prev = GUIDES[at - 1];
  useEffect(() => { document.title = `${index ? "Guide" : title} | Credivote Market`; if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [path]);
  return <div className="docs"><nav className="side" aria-label="Guide">{GUIDES.map(([g, t]) => <Link key={g} to={`/docs/${g}`} className={!index && g === id ? "on" : ""}>{t}</Link>)}</nav>
    {index ? <div><h1>Guide</h1><p className="sub">Everything about how Credivote Market works, in plain words. New here? Read the first page. It takes about three minutes.</p><div className="guides">{GUIDES.map(([g, t, s]) => <Link key={g} to={`/docs/${g}`}><b>{t}</b><small>{s}</small></Link>)}</div></div>
      : <article className="text"><p className="crumb"><Link to="/docs">Guide</Link></p><h1>{title}</h1><Page />
        <nav className="turn">{prev && <Link to={`/docs/${prev[0]}`}><small>Previous</small><b>{prev[1]}</b></Link>}{next && <Link to={`/docs/${next[0]}`} className="nx"><small>Next</small><b>{next[1]}</b></Link>}</nav></article>}</div>;
}
