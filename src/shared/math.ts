// The same price maths as contracts/contracts/CredivoteMarket.sol, in millionths (6 decimals).
// test/math.test.ts holds both to the same numbers.
export const ONE = 1_000_000n;
const BPS = 10_000n;
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

export interface Pool { yes: bigint; no: bigint; rate: number }
export interface Fill { shares: bigint; amount: bigint; fee: bigint; yes: bigint; no: bigint }

function sqrtCeil(x: bigint): bigint {
  if (x < 2n) return x;
  let r = BigInt(Math.floor(Math.sqrt(Number(x))));
  while (r * r > x) r--;
  while ((r + 1n) * (r + 1n) <= x) r++;
  return r * r === x ? r : r + 1n;
}
const sharesFor = (mine: bigint, other: bigint, net: bigint) => mine + net - ceilDiv(mine * other, other + net);
const feeOf = (rate: number, amount: bigint, shares: bigint) => ceilDiv(amount * BigInt(rate) * (shares - amount), shares * BPS);

/** Spend `amount`, fee included. */
export function buy(p: Pool, isYes: boolean, amount: bigint): Fill {
  if (amount <= 0n) return {shares: 0n, amount: 0n, fee: 0n, yes: p.yes, no: p.no};
  const [mine, other] = isYes ? [p.yes, p.no] : [p.no, p.yes];
  const fee = feeOf(p.rate, amount, sharesFor(mine, other, amount));
  const net = amount - fee;
  const shares = sharesFor(mine, other, net);
  const [m, o] = [mine + net - shares, other + net];
  return {shares, amount, fee, yes: isYes ? m : o, no: isYes ? o : m};
}

/** Sell `shares`; `amount` is what the seller receives after the fee. */
export function sell(p: Pool, isYes: boolean, shares: bigint): Fill {
  if (shares <= 0n) return {shares: 0n, amount: 0n, fee: 0n, yes: p.yes, no: p.no};
  const [mine, other] = isYes ? [p.yes, p.no] : [p.no, p.yes];
  const b = mine + shares + other;
  const gross = (b - sqrtCeil(b * b - 4n * shares * other)) / 2n;
  const fee = gross === 0n ? 0n : feeOf(p.rate, gross, shares);
  const [m, o] = [mine + shares - gross, other - gross];
  return {shares, amount: gross - fee, fee, yes: isYes ? m : o, no: isYes ? o : m};
}

/** Price of Yes, 0 to 1. */
export const price = (yes: bigint | number, no: bigint | number) => Number(no) / (Number(yes) + Number(no));
