import assert from "node:assert/strict";
import {test} from "node:test";
import {badTarget} from "../src/web/chain.ts";
const me = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", other = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", usdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
test("withdraw address: only a real, different wallet is accepted", () => {
  assert.equal(badTarget(other, me, usdc), "");
  assert.equal(badTarget(other.toLowerCase(), me, usdc), "");
  assert.match(badTarget("0x7099", me), /42 characters/);
  assert.match(badTarget("ada.eth", me), /42 characters/);
  assert.match(badTarget(other.replace("C5", "c5"), me), /letter/);
  assert.match(badTarget("0x0000000000000000000000000000000000000000", me), /gone for good/);
  assert.match(badTarget("0x000000000000000000000000000000000000dEaD", me), /gone for good/);
  assert.match(badTarget(me.toLowerCase(), me), /own address/);
  assert.match(badTarget(usdc.toLowerCase(), me, usdc), /contract/);
});
