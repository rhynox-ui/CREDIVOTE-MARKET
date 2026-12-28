import assert from "node:assert/strict";
import test from "node:test";
import {buy, sell, price} from "../src/shared/math.ts";

// Numbers printed by the contract itself (contracts/test/vectors.test.ts keeps them true).
import vectors from "./vectors.json" with {type: "json"};
test("the site quotes exactly what the contract gives", () => {
  assert.ok(vectors.length >= 40);
  for (const v of vectors) {
    const p = {yes: BigInt(v.yes), no: BigInt(v.no), rate: v.rate};
    const f = (v.buy ? buy : sell)(p, v.side, BigInt(v.input));
    assert.equal(String(v.buy ? f.shares : f.amount), v.out);
    assert.equal(String(f.fee), v.fee);
  }
});
test("buying then selling never makes points, even with no fee", () => {
  for (const a of [1n, 7n, 1_000_000n, 333_333_333n, 9_999_999_999n]) for (const y of [1n, 5_000n, 5_000_000_000n]) {
    const p = {yes: y, no: 5_000_000_000n, rate: 0}, b = buy(p, true, a);
    if (!b.shares) continue;
    const s = sell({yes: b.yes, no: b.no, rate: 0}, true, b.shares);
    assert.ok(s.amount <= a);
    assert.ok(price(b.yes, b.no) >= price(p.yes, p.no));
  }
});
