import {expect} from "chai";
import {ethers} from "hardhat";
import {time, loadFixture} from "@nomicfoundation/hardhat-network-helpers";

const U = (n: number) => BigInt(Math.round(n * 1e6));
const REF = ethers.id("question");
const FAR = 2n ** 60n;
const DAY = 86400;
const VAULT = require("../vendor/ConditionalTokens.json");
export const deployVault = async () => (await (await new ethers.ContractFactory(VAULT.abi, VAULT.bytecode, (await ethers.getSigners())[0])).deploy()) as any;
const code = ethers.AbiCoder.defaultAbiCoder();

async function setup() {
  const [owner, treasury, a1, a2, a3, ann, ben, stranger, late, safe] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("TestUSDC")).deploy();
  const vault = await deployVault();
  const M = await ethers.getContractFactory("CredivoteMarket");
  const m = await M.deploy(usdc, vault, owner, [a1, a2, a3], U(1_000_000), U(50));
  for (const s of [owner, ann, ben, stranger]) {
    await usdc.mint(s, U(500_000));
    await usdc.connect(s).approve(m, ethers.MaxUint256);
  }
  const close = (await time.latest()) + 10 * DAY;
  await m.create([{ref: REF, closeTime: close, feeRate: 400, seed: U(1000), start: 5000}]);
  const info = async (id = 0) => (await m.getMarkets([id])).list[0];
  const sell = async (p: any, id: number, yes: boolean, shares: bigint | number, min: bigint | number = 0, until: bigint | number = FAR) => { const i = await info(id); return vault.connect(p).safeTransferFrom(p, m, yes ? i.yesId : i.noId, shares, code.encode(["uint256", "uint256", "uint256"], [id, min, until])); };
  // What the site does: send every share that still has a value.
  const claim = async (p: any, ids: number[]) => {
    const list = await Promise.all(ids.map((id) => info(id))), held = await m.getShares(p, ids), t: bigint[] = [], v: bigint[] = [], q: number[] = [];
    list.forEach((i, k) => ([i.yesId, i.noId] as const).forEach((x, side) => { if (held[k]![side]) { t.push(x); v.push(held[k]![side]!); q.push(ids[k]!); } }));
    return vault.connect(p).safeBatchTransferFrom(p, m, t, v, code.encode(["uint256[]"], [q]));
  };
  const usd = await ethers.getContractAt("CredivoteDollar", await m.dollar());
  return {usd, owner, treasury, a1, a2, a3, ann, ben, stranger, late, safe, usdc, vault, m, M, close, info, sell, claim};
}
const decided = async (x: Awaited<ReturnType<typeof setup>>, r: number) => {
  await time.increaseTo(x.close);
  await x.m.connect(x.a1).vote([0], [r]);
  await x.m.connect(x.a2).vote([0], [r]);
};

describe("CredivoteMarket", () => {
  it("only listed wallets can open a question", async () => {
    const x = await loadFixture(setup);
    const n = {ref: REF, closeTime: x.close, feeRate: 400, seed: U(10), start: 5000};
    await expect(x.m.connect(x.ann).create([n])).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await x.m.setCreator(x.ann, true);
    await x.m.connect(x.ann).create([n, n]);
    expect(await x.m.count()).to.equal(3);
    await x.m.setCreator(x.ann, false);
    await expect(x.m.connect(x.ann).create([n])).to.be.revertedWithCustomError(x.m, "NotAllowed");
  });

  it("refuses bad questions: past closing, fee over 10%, no seed, over the cap", async () => {
    const {m, close} = await loadFixture(setup);
    const n = {ref: REF, closeTime: close, feeRate: 400, seed: U(10), start: 5000};
    for (const bad of [{...n, closeTime: 1}, {...n, feeRate: 1001}, {...n, seed: 0n}, {...n, ref: ethers.ZeroHash}, {...n, start: 99}, {...n, start: 9901}])
      await expect(m.create([bad])).to.be.revertedWithCustomError(m, "BadInput");
    await expect(m.create([{...n, seed: U(1_000_001)}])).to.be.revertedWithCustomError(m, "OverCap");
    await expect(m.create([])).to.be.revertedWithCustomError(m, "BadInput");
  });

  it("opens at the chance the creator picks, and the creator keeps the left over shares", async () => {
    const {m, owner, close, info} = await loadFixture(setup);
    await m.create([2000, 7500].map((start) => ({ref: REF, closeTime: close, feeRate: 400, seed: U(100), start})));
    for (const [id, p] of [[1, 0.2], [2, 0.75]] as const) {
      const i = await info(id), [[y, n]] = await m.getShares(owner, [id]);
      expect(Number(i.no) / Number(i.yes + i.no)).to.be.closeTo(p, 1e-6);
      expect([i.yes + y, i.no + n]).to.deep.equal([U(100), U(100)]);
    }
  });

  it("the fee is shares x rate x price x (1 - price), and it is the only fee", async () => {
    const {m, ann, info} = await loadFixture(setup);
    await m.connect(ann).buy(0, true, U(100), 0, FAR);
    const [[[yes]]] = [await m.getShares(ann, [0])];
    const i = await info();
    const shares = Number(yes), p = 100e6 / shares;
    expect(Number(i.fees)).to.be.closeTo(shares * 0.04 * p * (1 - p), 40_000);
    expect(i.volume).to.equal(U(100));
    expect(await m.feesReady()).to.equal(i.fees);
    // 100 USDC at about 52 cents: a little under 2 USDC
    expect(Number(i.fees) / 1e6).to.be.within(1.7, 2);
  });

  it("buying raises the price, and buying then selling never makes money", async () => {
    const {m, usdc, ann, info, sell} = await loadFixture(setup);
    const before = await usdc.balanceOf(ann);
    await m.connect(ann).buy(0, true, U(300), 0, FAR);
    const i = await info();
    expect(i.no > i.yes).to.equal(true);
    const [[yes]] = await m.getShares(ann, [0]);
    await sell(ann, 0, true, yes, 0);
    expect(await usdc.balanceOf(ann)).to.be.lessThan(before);
    expect((await m.getShares(ann, [0]))[0][0]).to.equal(0);
  });

  it("the quote is exactly what the trade gives", async () => {
    const {m, usdc, ann, sell} = await loadFixture(setup);
    const q = await m.quoteBuy(0, false, U(75));
    await m.connect(ann).buy(0, false, U(75), q.shares, FAR);
    expect((await m.getShares(ann, [0]))[0][1]).to.equal(q.shares);
    const s = await m.quoteSell(0, false, q.shares / 2n);
    await expect(sell(ann, 0, false, q.shares / 2n, s.amount)).to.changeTokenBalance(usdc, ann, s.amount);
  });

  it("protects the price, the deadline, the closing time and other people's shares", async () => {
    const x = await loadFixture(setup);
    const {m, ann, ben, close} = x;
    const q = await m.quoteBuy(0, true, U(10));
    await expect(m.connect(ann).buy(0, true, U(10), q.shares + 1n, FAR)).to.be.revertedWithCustomError(m, "Slippage");
    await expect(m.connect(ann).buy(0, true, U(10), 0, 1)).to.be.revertedWithCustomError(m, "Expired");
    await m.connect(ann).buy(0, true, U(10), 0, FAR);
    await expect(x.sell(ben, 0, true, 1, 0)).to.be.reverted;
    await time.increaseTo(close);
    await expect(m.connect(ann).buy(0, true, U(10), 0, FAR)).to.be.revertedWithCustomError(m, "Closed");
    await expect(x.sell(ann, 0, true, 1, 0)).to.be.revertedWithCustomError(m, "Closed");
  });

  it("one approver is not enough; two agree, 24 hours pass, then winners are paid 1 USDC a share", async () => {
    const x = await loadFixture(setup);
    const {m, usdc, ann, ben, a1, a2, owner, close} = x;
    await m.connect(ann).buy(0, true, U(100), 0, FAR);
    await m.connect(ben).buy(0, false, U(60), 0, FAR);
    await expect(m.connect(a1).vote([0], [1])).to.be.revertedWithCustomError(m, "NotClosed");
    await time.increaseTo(close);
    await expect(m.vote([0], [1])).to.be.revertedWithCustomError(m, "NotAllowed"); // the owner can't decide
    await m.connect(a1).vote([0], [1]);
    await m.connect(a1).vote([0], [1]); // voting twice counts once
    expect((await x.info()).proposed).to.equal(0);
    await m.connect(a2).vote([0], [1]);
    await expect(x.claim(ann, [0])).to.be.revertedWithCustomError(m, "NotFinal");
    await time.increase(DAY);
    const [[yes]] = await m.getShares(ann, [0]);
    await expect(x.claim(ann, [0])).to.changeTokenBalance(usdc, ann, yes);
    await expect(x.claim(ben, [0])).to.be.revertedWithCustomError(m, "Nothing"); // only wrong answers
    const pool = (await x.info()).yes;
    await expect(m.connect(ben).returnSeed(0, owner)).to.changeTokenBalance(usdc, owner, pool);
    await expect(m.returnSeed(0, owner)).to.be.revertedWithCustomError(m, "Nothing");
    await m.withdrawFees(owner, await m.feesReady());
    expect(await usdc.balanceOf(m)).to.equal(0); // everything is accounted for
  });

  it("an approver can change their mind before the result is set", async () => {
    const {m, a1, a2, a3, close, info} = await loadFixture(setup);
    await time.increaseTo(close);
    await m.connect(a1).vote([0], [1]);
    await m.connect(a1).vote([0], [2]);
    await m.connect(a2).vote([0], [1]);
    expect((await info()).proposed).to.equal(0);
    await m.connect(a3).vote([0], [2]);
    expect((await info()).proposed).to.equal(2);
    await expect(m.connect(a1).vote([0], [1])).to.be.revertedWithCustomError(m, "AlreadyDecided");
  });

  it("objection that is right: result changes, deposit comes back", async () => {
    const x = await loadFixture(setup);
    const {m, usdc, ann, a1, a2, a3} = x;
    await decided(x, 1);
    await expect(m.connect(ann).object(0)).to.changeTokenBalance(usdc, ann, -U(50));
    await expect(m.connect(ann).object(0)).to.be.reverted;
    await m.connect(a3).vote([0], [2]);
    await m.connect(a2).vote([0], [2]);
    expect(await m.finalResult(0)).to.equal(2);
    await expect(m.connect(ann).takeRefund()).to.changeTokenBalance(usdc, ann, U(50));
    await expect(m.connect(a1).object(0)).to.be.revertedWithCustomError(m, "AlreadyDecided");
  });

  it("objection that is wrong: deposit becomes a fee", async () => {
    const x = await loadFixture(setup);
    await decided(x, 1);
    await x.m.connect(x.ann).object(0);
    const fees = await x.m.feesReady();
    await x.m.connect(x.a1).vote([0], [1]);
    await x.m.connect(x.a2).vote([0], [1]);
    expect(await x.m.feesReady()).to.equal(fees + U(50));
    await expect(x.m.connect(x.ann).takeRefund()).to.be.revertedWithCustomError(x.m, "Nothing");
  });

  it("no objection after 24 hours", async () => {
    const x = await loadFixture(setup);
    await decided(x, 1);
    await time.increase(DAY);
    await expect(x.m.connect(x.ann).object(0)).to.be.revertedWithCustomError(x.m, "Expired");
  });

  it("void pays 0.50 a share", async () => {
    const x = await loadFixture(setup);
    await x.m.connect(x.ann).buy(0, true, U(100), 0, FAR);
    const [[yes]] = await x.m.getShares(x.ann, [0]);
    await decided(x, 3);
    await time.increase(DAY);
    await expect(x.claim(x.ann, [0])).to.changeTokenBalance(x.usdc, x.ann, yes / 2n);
    await x.m.returnSeed(0, x.owner);
  });

  it("money never gets stuck: after 30 days without a result anyone can void", async () => {
    const x = await loadFixture(setup);
    await x.m.connect(x.ann).buy(0, false, U(100), 0, FAR);
    await time.increaseTo(x.close + 29 * DAY);
    await expect(x.m.connect(x.stranger).voidStuck(0)).to.be.revertedWithCustomError(x.m, "NotClosed");
    await time.increaseTo(x.close + 30 * DAY);
    await x.m.connect(x.stranger).voidStuck(0);
    await x.claim(x.ann, [0]);
    await expect(x.m.voidStuck(0)).to.be.revertedWithCustomError(x.m, "AlreadyDecided");
  });

  it("an open objection gets its deposit back when the question is voided", async () => {
    const x = await loadFixture(setup);
    await decided(x, 1);
    await x.m.connect(x.ann).object(0);
    await time.increaseTo(x.close + 30 * DAY);
    await x.m.voidStuck(0);
    await expect(x.m.connect(x.ann).takeRefund()).to.changeTokenBalance(x.usdc, x.ann, U(50));
  });

  it("a wallet USDC blocks can't stop a result", async () => {
    const x = await loadFixture(setup);
    await decided(x, 1);
    await x.m.connect(x.ann).object(0);
    await x.usdc.setBlocked(x.ann, true);
    await x.m.connect(x.a1).vote([0], [2]);
    await x.m.connect(x.a2).vote([0], [2]);
    expect(await x.m.finalResult(0)).to.equal(2);
  });

  it("a new approver waits 48 hours; a removed one can't vote", async () => {
    const x = await loadFixture(setup);
    await time.increaseTo(x.close);
    await x.m.setApprover(x.late, true);
    await expect(x.m.connect(x.late).vote([0], [1])).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await time.increase(2 * DAY);
    await x.m.connect(x.late).vote([0], [1]);
    await x.m.setApprover(x.a1, false);
    await expect(x.m.connect(x.a1).vote([0], [1])).to.be.revertedWithCustomError(x.m, "NotAllowed");
  });

  it("pause stops buying and new questions; selling and claiming still work", async () => {
    const x = await loadFixture(setup);
    await x.m.connect(x.ann).buy(0, true, U(100), 0, FAR);
    await x.m.setPaused(true);
    await expect(x.m.connect(x.ann).buy(0, true, U(1), 0, FAR)).to.be.revertedWithCustomError(x.m, "IsPaused");
    await expect(x.m.create([{ref: REF, closeTime: x.close, feeRate: 0, seed: U(1), start: 5000}])).to.be.revertedWithCustomError(x.m, "IsPaused");
    await x.sell(x.ann, 0, true, U(10), 0);
    await decided(x, 1);
    await time.increase(DAY);
    await x.claim(x.ann, [0]);
  });

  it("the cap limits what one question can hold", async () => {
    const x = await loadFixture(setup);
    await x.m.setLimits(U(1050), U(50));
    await expect(x.m.connect(x.ann).buy(0, true, U(100), 0, FAR)).to.be.revertedWithCustomError(x.m, "OverCap");
    await x.m.connect(x.ann).buy(0, true, U(50), 0, FAR);
  });

  it("closing early: only the creator or owner, never twice", async () => {
    const x = await loadFixture(setup);
    await expect(x.m.connect(x.ann).closeEarly([0])).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await x.m.closeEarly([0]);
    await expect(x.m.connect(x.ann).buy(0, true, U(1), 0, FAR)).to.be.revertedWithCustomError(x.m, "Closed");
    await expect(x.m.closeEarly([0])).to.be.revertedWithCustomError(x.m, "Closed");
  });

  it("a postponed event: only the owner moves it, only later, and never once anyone gave an answer", async () => {
    const x = await loadFixture(setup), later = x.close + 35 * DAY;
    await x.m.setCreator(x.ann, true);
    await expect(x.m.connect(x.ann).postpone([0], later)).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    for (const bad of [x.close, x.close - DAY, (await time.latest()) + 366 * DAY]) await expect(x.m.postpone([0], bad)).to.be.revertedWithCustomError(x.m, "BadInput");
    await expect(x.m.postpone([9], later)).to.be.reverted;
    // Trading had already closed: it opens again, and what people hold is untouched.
    await x.m.connect(x.ann).buy(0, true, U(100), 0, FAR);
    const held = await x.m.getShares(x.ann, [0]);
    await time.increaseTo(x.close + 5);
    await expect(x.m.connect(x.ben).buy(0, true, U(10), 0, FAR)).to.be.revertedWithCustomError(x.m, "Closed");
    await expect(x.m.postpone([0], later)).to.emit(x.m, "Postponed").withArgs(0, later);
    expect(await x.m.getShares(x.ann, [0])).to.deep.equal(held);
    await x.m.connect(x.ben).buy(0, true, U(10), 0, FAR);
    await expect(x.m.connect(x.a1).vote([0], [1])).to.be.revertedWithCustomError(x.m, "NotClosed");
    await time.increaseTo(x.close + 31 * DAY);
    await expect(x.m.voidStuck(0)).to.be.revertedWithCustomError(x.m, "NotClosed");
    // One answer is enough to stop another postponement.
    await time.increaseTo(later);
    await x.m.connect(x.a1).vote([0], [1]);
    await expect(x.m.postpone([0], later + DAY * 9)).to.be.revertedWithCustomError(x.m, "AlreadyDecided");
    await x.m.connect(x.a2).vote([0], [1]);
    await x.m.connect(x.ben).object(0);
    await expect(x.m.postpone([0], later + DAY * 9)).to.be.revertedWithCustomError(x.m, "AlreadyDecided");
    await x.m.connect(x.a1).vote([0], [1]);
    await x.m.connect(x.a2).vote([0], [1]);
    await expect(x.m.postpone([0], later + DAY * 9)).to.be.revertedWithCustomError(x.m, "AlreadyDecided");
    await x.claim(x.ann, [0]);
  });

  it("every control is owner only, and fees go where the owner says, in parts or all", async () => {
    const x = await loadFixture(setup);
    const s = x.m.connect(x.stranger);
    for (const call of [() => s.setCreator(x.ann, true), () => s.setApprover(x.ann, true), () => s.emergencyWithdraw(x.stranger, 1), () => s.rescue(x.usdc, x.stranger, 1), () => s.setPaused(true), () => s.setLimits(1, 1)])
      await expect(call()).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    await expect(x.m.renounceOwnership()).to.be.reverted;
    await x.m.connect(x.ann).buy(0, true, U(100), 0, FAR);
    await expect(s.withdrawFees(x.stranger, 1)).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    const fees = await x.m.feesReady(), quarter = fees / 4n;
    await expect(x.m.withdrawFees(ethers.ZeroAddress, 1)).to.be.revertedWithCustomError(x.m, "BadInput"); await expect(x.m.withdrawFees(x.m, 1)).to.be.revertedWithCustomError(x.m, "BadInput");
    for (const n of [0n, fees + 1n]) await expect(x.m.withdrawFees(x.treasury, n)).to.be.revertedWithCustomError(x.m, "Nothing");
    await expect(x.m.withdrawFees(x.ben, quarter)).to.changeTokenBalance(x.usdc, x.ben, quarter); expect(await x.m.feesReady()).to.equal(fees - quarter);
    await expect(x.m.withdrawFees(x.treasury, fees - quarter)).to.changeTokenBalance(x.usdc, x.treasury, fees - quarter);
  });

  it("one question can be paused alone; its holders can still sell", async () => {
    const x = await loadFixture(setup);
    await x.m.create([{ref: REF, closeTime: x.close, feeRate: 400, seed: U(100), start: 5000}]);
    await x.m.connect(x.ann).buy(0, true, U(10), 0, FAR);
    await expect(x.m.connect(x.ann).setMarketPaused([0], true)).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    await expect(x.m.setMarketPaused([2], true)).to.be.revertedWithCustomError(x.m, "BadInput");
    await x.m.setMarketPaused([0], true);
    await expect(x.m.connect(x.ann).buy(0, true, U(10), 0, FAR)).to.be.revertedWithCustomError(x.m, "IsPaused");
    await x.m.connect(x.ann).buy(1, true, U(10), 0, FAR);
    await x.sell(x.ann, 0, true, U(5));
    await x.m.setMarketPaused([0], false);
    await x.m.connect(x.ann).buy(0, true, U(10), 0, FAR);
  });

  it("rescue: only what was sent by mistake, never anyone's money", async () => {
    const x = await loadFixture(setup), at = await x.usdc.getAddress(), all = () => x.usdc.balanceOf(x.m);
    const none = async () => { expect(await x.m.spare()).to.equal(0); await expect(x.m.rescue(at, x.owner, 1)).to.be.revertedWithCustomError(x.m, "NotAllowed"); };
    await x.m.connect(x.ann).buy(0, true, U(1000), 0, FAR); await none();                      // fees
    await x.sell(x.ann, 0, true, U(100)); await none();
    await decided(x, 1); await x.m.connect(x.ben).object(0); await none();                      // a deposit
    await x.m.connect(x.a1).vote([0], [2]); await x.m.connect(x.a2).vote([0], [2]); await none(); // a refund waiting
    await x.m.settle([0]); expect((await x.info()).seedLeft).to.be.gt(0); await none();         // a creator's pool waiting
    await x.usdc.connect(x.ben).transfer(x.m, U(7));                                          // sent by mistake
    expect(await x.m.spare()).to.equal(U(7));
    await expect(x.m.connect(x.ben).rescue(at, x.ben, U(7))).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    await expect(x.m.rescue(at, x.ben, U(7) + 1n)).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await expect(x.m.rescue(await x.vault.getAddress(), x.owner, 1)).to.be.revertedWithCustomError(x.m, "BadInput");
    await expect(x.m.rescue(at, x.ben, U(7))).to.changeTokenBalance(x.usdc, x.ben, U(7)); await none();
    await x.m.connect(x.ben).takeRefund(); await none();
    await x.m.returnSeed(0, x.owner); await none();
    await x.m.withdrawFees(x.treasury, await x.m.feesReady()); await none();
    expect(await all()).to.equal(0); expect(await x.m.owed()).to.equal(0);
    const other = await (await ethers.getContractFactory("TestUSDC")).deploy();
    await other.mint(x.m, 5); await expect(x.m.rescue(other, x.owner, 5)).to.changeTokenBalance(other, x.owner, 5);
  });

  it("one approver, the owner: decides alone, still with 24 hours to object, and can ask for two later", async () => {
    const x = await loadFixture(setup);
    await expect(x.M.deploy(x.usdc, x.vault, x.owner, [], 1, 1)).to.be.revertedWithCustomError(x.m, "BadInput");
    await expect(x.M.deploy(x.usdc, x.vault, x.owner, [x.a1, x.a1], 1, 1)).to.be.revertedWithCustomError(x.m, "BadInput");
    expect(await x.m.approvals()).to.equal(2);
    const m = await x.M.deploy(x.usdc, x.vault, x.owner, [x.owner], U(1_000_000), U(50));
    expect(await m.approvals()).to.equal(1);
    for (const p of [x.owner, x.ann, x.ben]) await x.usdc.connect(p).approve(m, ethers.MaxUint256);
    const close = (await time.latest()) + DAY;
    await m.create([0, 1].map(() => ({ref: REF, closeTime: close, feeRate: 400, seed: U(100), start: 5000})));
    await m.connect(x.ann).buy(0, true, U(20), 0, FAR);
    await expect(m.vote([0], [1])).to.be.revertedWithCustomError(x.m, "NotClosed");
    await time.increaseTo(close);
    await expect(m.connect(x.ann).vote([0], [1])).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await m.vote([0], [1]);
    await expect(m.settle([0])).to.be.reverted;            // not before the 24 hours are over
    await m.connect(x.ben).object(0); await m.vote([0], [1]); // looked at again, same answer: final
    await m.settle([0]); expect((await m.getMarkets([0])).results[0]).to.equal(1);
    await expect(m.setApprovals(2)).to.be.revertedWithCustomError(x.m, "BadInput"); // only one approver so far
    await expect(m.setApprovals(0)).to.be.revertedWithCustomError(x.m, "BadInput");
    await expect(m.connect(x.ann).setApprovals(1)).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    await m.setApprover(x.a1, true); await m.setApprovals(2); await time.increase(2 * DAY + 1);
    await m.vote([1], [2]); expect((await m.getMarkets([1])).list[0].proposed).to.equal(0);
    await m.connect(x.a1).vote([1], [2]); expect((await m.getMarkets([1])).list[0].proposed).to.equal(2);
  });

  it("ETH sent by mistake is refused by both contracts, so it never gets stuck", async () => {
    const x = await loadFixture(setup);
    for (const to of [x.m, x.vault]) for (const data of ["0x", "0x12345678"]) await expect(x.ann.sendTransaction({to, value: 1n, data})).to.be.reverted;
  });

  it("emergency: the owner moves everyone's USDC to a wallet of their choice, nobody is paid until it is back, then all are paid in full", async () => {
    const x = await loadFixture(setup), away = async (p: Promise<unknown>) => expect(p).to.be.revertedWithCustomError(x.m, "MoneyAway");
    await x.m.create([{ref: REF, closeTime: x.close, feeRate: 400, seed: U(100), start: 5000}]);
    await x.m.connect(x.ann).buy(0, true, U(500), 0, FAR); await x.m.connect(x.ben).buy(1, false, U(300), 0, FAR);
    const held = await x.usdc.balanceOf(x.m);
    for (const p of [x.ann, x.a1, x.safe, x.treasury]) await expect(x.m.connect(p).emergencyWithdraw(x.safe, 1)).to.be.revertedWithCustomError(x.m, "OwnableUnauthorizedAccount");
    await expect(x.m.emergencyWithdraw(x.safe, 0)).to.be.revertedWithCustomError(x.m, "Nothing");
    await expect(x.m.emergencyWithdraw(x.safe, held + 1n)).to.be.reverted;
    await expect(x.m.emergencyWithdraw(x.safe, held / 4n)).to.changeTokenBalance(x.usdc, x.safe, held / 4n);   // 25%
    expect(await x.m.paused()).to.equal(true); expect(await x.m.missing()).to.equal(held / 4n);
    await expect(x.m.emergencyWithdraw(x.safe, held - held / 4n)).to.changeTokenBalance(x.usdc, x.safe, held - held / 4n); // the rest
    expect(await x.usdc.balanceOf(x.m)).to.equal(0); expect(await x.m.missing()).to.equal(held);
    // Not even by switching buying on again: new money must never pay old debts.
    await x.m.setPaused(false);
    await away(x.m.connect(x.ben).buy(0, true, U(10), 0, FAR));
    await away(x.m.create([{ref: REF, closeTime: x.close, feeRate: 400, seed: U(10), start: 5000}]));
    await away(x.sell(x.ann, 0, true, U(10))); await away(x.m.withdrawFees(x.treasury, await x.m.feesReady()));
    // One missing cent of a cent still stops everything, so nobody can be first.
    await x.usdc.connect(x.safe).transfer(x.m, held - 1n);
    await away(x.sell(x.ann, 0, true, U(10)));
    expect(await x.m.spare()).to.equal(0); await expect(x.m.rescue(x.usdc, x.owner, 1)).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await x.usdc.connect(x.safe).transfer(x.m, 1n);
    expect(await x.m.missing()).to.equal(0);
    await x.sell(x.ann, 0, true, U(10)); await x.m.connect(x.ben).buy(0, true, U(10), 0, FAR);
    // Away again while results come in: collecting waits, and pays in full later.
    const all = await x.usdc.balanceOf(x.m); await x.m.emergencyWithdraw(x.safe, all);
    await time.increaseTo(x.close); for (const a of [x.a1, x.a2]) await x.m.connect(a).vote([0, 1], [1, 2]);
    await time.increase(DAY);
    await away(x.claim(x.ann, [0])); await away(x.m.returnSeed(1, x.owner));
    await x.m.settle([0]);
    const [[yes]] = await x.m.getShares(x.ann, [0]);
    await x.vault.connect(x.ann).redeemPositions(x.usd, ethers.ZeroHash, (await x.info()).conditionId, [1, 2]);
    await away(x.m.connect(x.ann).cash(yes));
    await x.usdc.connect(x.safe).transfer(x.m, all);
    await expect(x.m.connect(x.ann).cash(yes)).to.changeTokenBalance(x.usdc, x.ann, yes);
    const [[, no]] = await x.m.getShares(x.ben, [1]); await expect(x.claim(x.ben, [0, 1])).to.changeTokenBalance(x.usdc, x.ben, no + (await x.m.getShares(x.ben, [0]))[0][0]);
    await x.m.returnSeed(0, x.owner); await x.m.returnSeed(1, x.owner); await x.m.withdrawFees(x.treasury, await x.m.feesReady());
    expect(await x.usdc.balanceOf(x.m)).to.equal(await x.usd.totalSupply()); expect(await x.usd.totalSupply()).to.be.lessThan(4n);
  });

  it("emergency: any wallet, a new one each time; the creator's starting money too, but nobody else can redirect it", async () => {
    const x = await loadFixture(setup);
    for (const to of [ethers.ZeroAddress, x.m, x.vault]) await expect(x.m.emergencyWithdraw(to, 5)).to.be.revertedWithCustomError(x.m, "BadInput");
    for (const to of [x.ben, x.late]) await expect(x.m.emergencyWithdraw(to, 5)).to.changeTokenBalance(x.usdc, to, 5);
    await x.usdc.connect(x.ben).transfer(x.m, 10); await x.m.setPaused(false);
    await decided(x, 1); await time.increase(DAY); await x.m.settle([0]);
    const pool = (await x.info()).seedLeft;
    await expect(x.m.connect(x.stranger).returnSeed(0, x.stranger)).to.be.revertedWithCustomError(x.m, "NotAllowed");
    for (const to of [ethers.ZeroAddress, x.m]) await expect(x.m.returnSeed(0, to)).to.be.revertedWithCustomError(x.m, "BadInput");
    await expect(x.m.returnSeed(0, x.late)).to.changeTokenBalance(x.usdc, x.late, pool);
    await expect(x.m.rescue(x.usdc, x.m, 1)).to.be.revertedWithCustomError(x.m, "BadInput");
  });

  it("Credivote Dollars are made and destroyed only by the market", async () => {
    const x = await loadFixture(setup);
    for (const p of [x.owner, x.ann]) { await expect(x.usd.connect(p).mint(1)).to.be.reverted; await expect(x.usd.connect(p).burn(x.vault, 1)).to.be.reverted; }
    expect(await x.usd.decimals()).to.equal(6); expect(await x.usd.market()).to.equal(await x.m.getAddress());
  });

  it("the vault is Gnosis Conditional Tokens, byte for byte", async () => {
    const x = await loadFixture(setup);
    expect(await ethers.provider.getCode(x.vault)).to.equal(VAULT.deployedBytecode);
  });

  it("every share is backed by USDC here, and the shares are in people's own wallets", async () => {
    const x = await loadFixture(setup);
    await x.m.connect(x.ann).buy(0, true, U(100), 0, FAR);
    const i = await x.info(), [[yes]] = await x.m.getShares(x.ann, [0]);
    expect(await x.usd.balanceOf(x.vault)).to.equal(i.sets);
    expect(await x.usd.totalSupply()).to.equal(i.sets);
    expect(await x.usdc.balanceOf(x.m)).to.equal(i.sets + await x.m.feesReady());
    expect(await x.vault.balanceOf(x.ann, i.yesId)).to.equal(yes);
    expect(await x.vault.isApprovedForAll(x.ann, x.m)).to.equal(false);
    // shares can be sent to someone else
    await x.vault.connect(x.ann).safeTransferFrom(x.ann, x.ben, i.yesId, yes, "0x");
    expect((await x.m.getShares(x.ben, [0]))[0][0]).to.equal(yes);
  });

  it("winners can cash in at the vault itself and swap the dollars for USDC", async () => {
    const x = await loadFixture(setup);
    await x.m.connect(x.ann).buy(0, true, U(100), 0, FAR);
    await decided(x, 1);
    await time.increase(DAY);
    await x.m.connect(x.stranger).settle([0]);
    const [[yes]] = await x.m.getShares(x.ann, [0]);
    await expect(x.vault.connect(x.ann).redeemPositions(x.usd, ethers.ZeroHash, (await x.info()).conditionId, [1, 2])).to.changeTokenBalance(x.usd, x.ann, yes);
    await expect(x.m.connect(x.ann).cash(yes + 1n)).to.be.reverted;
    await expect(x.m.connect(x.ben).cash(1)).to.be.reverted;
    await expect(x.m.connect(x.ann).cash(0)).to.be.revertedWithCustomError(x.m, "Nothing");
    await expect(x.m.connect(x.ann).cash(yes)).to.changeTokenBalance(x.usdc, x.ann, yes);
    await x.m.returnSeed(0, x.owner);
  });

  it("nobody but this contract can report a result to the vault", async () => {
    const x = await loadFixture(setup);
    for (const p of [x.owner, x.a1, x.stranger]) await expect(x.vault.connect(p).reportPayouts(ethers.ZeroHash, [1, 0])).to.be.reverted;
    await expect(x.m.settle([0])).to.be.revertedWithCustomError(x.m, "NotFinal");
  });

  it("someone preparing the next question in the vault first can't block it", async () => {
    const x = await loadFixture(setup);
    await x.vault.connect(x.stranger).prepareCondition(x.m, ethers.zeroPadValue("0x01", 32), 2);
    await x.m.create([{ref: REF, closeTime: x.close, feeRate: 400, seed: U(10), start: 5000}]);
    await x.m.connect(x.ann).buy(1, true, U(5), 0, FAR);
  });

  it("refuses shares sent by mistake, of another question, or by another token", async () => {
    const x = await loadFixture(setup);
    await x.m.create([{ref: REF, closeTime: x.close, feeRate: 400, seed: U(100), start: 5000}]);
    await x.m.connect(x.ann).buy(0, true, U(10), 0, FAR);
    const a = await x.info(0), v = x.vault.connect(x.ann), enc = (id: number) => code.encode(["uint256", "uint256", "uint256"], [id, 0, FAR]);
    await expect(v.safeTransferFrom(x.ann, x.m, a.yesId, 100, "0x")).to.be.reverted;
    await expect(v.safeBatchTransferFrom(x.ann, x.m, [a.yesId], [100], "0x")).to.be.reverted;
    await expect(v.safeTransferFrom(x.ann, x.m, a.yesId, 100, enc(1))).to.be.revertedWithCustomError(x.m, "BadInput");
    await expect(x.m.connect(x.ann).onERC1155Received(x.ann, x.ann, a.yesId, U(100), enc(0))).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await expect(x.m.connect(x.ann).onERC1155BatchReceived(x.ann, x.ann, [a.yesId], [U(100)], code.encode(["uint256[]"], [[0]]))).to.be.revertedWithCustomError(x.m, "NotAllowed");
    await decided(x, 1);
    await x.m.connect(x.a1).vote([1], [1]); await x.m.connect(x.a2).vote([1], [1]);
    await time.increase(DAY);
    await expect(v.safeBatchTransferFrom(x.ann, x.m, [a.yesId], [100], code.encode(["uint256[]"], [[1]]))).to.be.revertedWithCustomError(x.m, "BadInput");
  });

  it("shares made straight in the vault can be sold, and never stop anyone else from selling", async () => {
    const x = await loadFixture(setup), i = await x.info();
    await x.m.connect(x.ben).buy(0, true, U(50), 0, FAR);
    // Dollars only come out of the vault: by joining pairs there. They can be split again.
    await x.m.connect(x.ann).buy(0, true, U(20_000), 0, FAR); await x.m.connect(x.ann).buy(0, false, U(20_000), 0, FAR);
    const [[a, b]] = await x.m.getShares(x.ann, [0]), pair = a < b ? a : b;
    await x.vault.connect(x.ann).mergePositions(x.usd, ethers.ZeroHash, i.conditionId, [1, 2], pair);
    await x.usd.connect(x.ann).approve(x.vault, ethers.MaxUint256);
    await x.vault.connect(x.ann).splitPosition(x.usd, ethers.ZeroHash, i.conditionId, [1, 2], pair);
    await x.sell(x.ann, 0, true, a);
    await x.sell(x.ann, 0, false, b);
    const [[yes]] = await x.m.getShares(x.ben, [0]);
    await x.sell(x.ben, 0, true, yes);
    expect(await x.usdc.balanceOf(x.m)).to.equal(await x.m.feesReady() + await x.usd.totalSupply());
  });

  it("the first person to collect gets exactly their own, and the pool's part stays for the creator", async () => {
    for (const r of [1, 2, 3]) {
      const x = await loadFixture(setup);
      await x.m.connect(x.ann).buy(0, true, 33_333_333, 0, FAR);
      await x.m.connect(x.ann).buy(0, false, 77_777_777, 0, FAR);
      await decided(x, r); await time.increase(DAY);
      const [[y, n]] = await x.m.getShares(x.ann, [0]), i = await x.info(), got = await x.usdc.balanceOf(x.ann), own = await x.usdc.balanceOf(x.owner);
      await x.claim(x.ann, [0]);
      const mine = r === 1 ? y : r === 2 ? n : y / 2n + n / 2n, pool = r === 1 ? i.yes : r === 2 ? i.no : i.yes / 2n + i.no / 2n;
      expect((await x.usdc.balanceOf(x.ann)) - got).to.be.within(mine, mine + 2n);
      await x.m.returnSeed(0, x.owner);
      expect((await x.usdc.balanceOf(x.owner)) - own).to.equal(pool);
      expect(await x.usdc.balanceOf(x.m)).to.equal(await x.m.feesReady() + await x.usd.totalSupply());
      expect(await x.usd.totalSupply()).to.be.lessThan(4n); // only rounding dust
    }
  });

  it("the vote of an approver who was removed no longer counts", async () => {
    const x = await loadFixture(setup);
    await time.increaseTo(x.close);
    await x.m.connect(x.a1).vote([0], [2]);
    await x.m.setApprover(x.a1, false);
    await x.m.connect(x.a2).vote([0], [2]);
    expect((await x.info()).proposed).to.equal(0);
    await x.m.connect(x.a3).vote([0], [2]);
    expect((await x.info()).proposed).to.equal(2);
    expect([...await x.m.getApprovers()]).to.have.members([x.a2.address, x.a3.address]);
  });

  for (const seed of [1, 2, 3, 4, 5, 6]) it(`random trading #${seed}: the contract always holds exactly what it owes, for every result`, async () => {
    const x = await loadFixture(setup);
    let r = seed * 7919;
    const rnd = (n: number) => (r = (r * 1103515245 + 12345) % 2147483648) % n;
    await x.m.create([{ref: REF, closeTime: x.close, feeRate: [0, 400, 700, 1000][seed % 4], seed: U(1 + rnd(50)), start: [100, 2000, 5000, 7300, 9900][seed % 5]}]);
    const people = [x.ann, x.ben, x.stranger, x.owner];
    for (let i = 0; i < 60; i++) {
      const p = people[rnd(4)], id = rnd(2), yes = rnd(2) === 0;
      if (rnd(3) > 0) await x.m.connect(p).buy(id, yes, BigInt(1 + rnd([50, 5_000, 90_000_000, 900_000_000][rnd(4)])), 0, FAR).catch(ok);
      else {
        const held = (await x.m.getShares(p, [id]))[0][yes ? 0 : 1];
        if (held > 0n) await x.sell(p, id, yes, rnd(2) ? held : held / BigInt(1 + rnd(9)) || 1n, 0).catch(ok);
      }
      for (const k of [0, 1]) {
        const s = await x.info(k);
        let yesAll = s.yes, noAll = s.no;
        for (const q of people) { const [[a, b]] = await x.m.getShares(q, [k]); yesAll += a; noAll += b; }
        expect(yesAll).to.equal(s.sets);
        expect(noAll).to.equal(s.sets);
        expect(s.yes > 0n && s.no > 0n).to.equal(true);
      }
      const backing = (await x.info(0)).sets + (await x.info(1)).sets;
      expect(await x.usd.balanceOf(x.vault)).to.equal(backing);
      expect(await x.usdc.balanceOf(x.m)).to.equal(backing + await x.m.feesReady());
      expect((await x.m.missing()) + (await x.m.spare())).to.equal(0);
      // Now and then everything is moved out and back in the middle of trading.
      if (i % 20 === 19) { const all = await x.usdc.balanceOf(x.m); await x.m.emergencyWithdraw(x.safe, all); await x.usdc.connect(x.safe).transfer(x.m, all); await x.m.setPaused(false); }
    }
    await time.increaseTo(x.close);
    const res = [1 + (seed % 3), 1 + ((seed + 1) % 3)];
    await x.m.connect(x.a1).vote([0, 1], res);
    await x.m.connect(x.a3).vote([0, 1], res);
    await time.increase(DAY);
    for (const p of people) await x.claim(p, [0, 1]).catch(ok);
    await x.m.returnSeed(0, x.owner);
    await x.m.returnSeed(1, x.owner);
    if (await x.m.feesReady()) await x.m.withdrawFees(x.treasury, await x.m.feesReady());
    expect(await x.usdc.balanceOf(x.m)).to.equal(await x.usd.totalSupply());
    expect(await x.usdc.balanceOf(x.m)).to.be.lessThan(20n); // only rounding dust
  });
});
// Tiny trades may round to nothing; anything else is a real failure.
const ok = (e: Error) => { if (!/Slippage|Nothing/.test(e.message)) throw e; };
