import assert from "node:assert/strict";
import {test} from "node:test";
import type {EventView} from "../src/shared/types.ts";

test("no candidate is shown before the presidential question is really open", async () => {
  // The page code asks the browser for its width as it loads.
  Object.assign(globalThis, {matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}})});
  const {rows} = await import("../src/web/election.tsx");
  assert.deepEqual(rows(undefined, "points"), []);
  const m = (id: number, label: string, p: number) => ({id, label, yes: 1, no: 1, volume: 0, result: 0, p, change: 0, chain: null, cp: null, cchange: 0});
  const e = {id: 9, title: "Who will win the 2027 presidential election?", multi: true, closesAt: 1e10, done: false, markets: [m(1, "Bola Tinubu (APC)", 0.4), m(2, "Another candidate", 0.2)]} as unknown as EventView;
  assert.deepEqual(rows(e, "points").map((c) => [c.name, c.party, c.p]), [["Bola Tinubu", "APC", 0.4]]);
});
