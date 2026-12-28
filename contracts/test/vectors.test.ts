// Holds ../test/vectors.json (used by the site's tests) to what the contract really answers.
import {expect} from "chai";
import {ethers} from "hardhat";
import {time} from "@nomicfoundation/hardhat-network-helpers";
import fs from "fs";
import path from "path";
import {deployVault} from "./CredivoteMarket.test";

it("site price vectors match the contract", async () => {
  const [o, a, b] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("TestUSDC")).deploy();
  const m = await (await ethers.getContractFactory("CredivoteMarket")).deploy(usdc, await deployVault(), o, o, [a, b], 10n ** 15n, 0);
  await usdc.mint(o, 10n ** 16n);
  await usdc.approve(m, ethers.MaxUint256);
  const close = (await time.latest()) + 9999999;
  const out: object[] = [];
  let r = 42;
  const rnd = (n: number) => (r = (r * 1103515245 + 12345) % 2147483648) % n;
  for (const rate of [0, 400, 500, 700, 1000]) {
    const id = await m.count();
    await m.create([{ref: ethers.id("x"), closeTime: close, feeRate: rate, seed: BigInt(1_000_000 + rnd(900_000_000)), start: 5000}]);
    for (let i = 0; i < 6; i++) {
      const [p] = (await m.getMarkets([id])).list, side = rnd(2) === 0;
      const amount = BigInt(1 + rnd(1_500_000_000)), q = await m.quoteBuy(id, side, amount);
      const base = {yes: String(p.yes), no: String(p.no), rate, side};
      out.push({...base, buy: true, input: String(amount), out: String(q.shares), fee: String(q.fee)});
      const s = await m.quoteSell(id, side, amount);
      out.push({...base, buy: false, input: String(amount), out: String(s.amount), fee: String(s.fee)});
      await m.buy(id, side, amount, 0, 2n ** 60n);
    }
  }
  const file = path.join(__dirname, "..", "..", "test", "vectors.json");
  if (process.env.WRITE) fs.writeFileSync(file, JSON.stringify(out, null, 1));
  expect(JSON.parse(fs.readFileSync(file, "utf8"))).to.deep.equal(out);
});
