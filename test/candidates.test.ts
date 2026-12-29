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

test("many photos at once: a file goes to the person it names, and only when one person fits", async () => {
  Object.assign(globalThis, {matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}})});
  const {people} = await import("../src/web/staff.tsx"), {whosePhoto} = await import("../src/shared/same.ts"), {ELECTION} = await import("../src/shared/questions.ts");
  const all = people(ELECTION.map((q, id) => ({id, title: q.title, multi: q.answers.length > 0, done: false, markets: q.answers.map((label, i) => ({id: i, label}))})) as unknown as EventView[]);
  const who = (f: string) => { const p = whosePhoto(f, all); return p && [p.name, p.party]; };
  assert.deepEqual(who("Eric Opah.jpg"), ["Eric Opah", "APC"]);
  assert.deepEqual(who("sandy_onor (1).PNG"), ["Sandy Onor", "PDP"]);
  assert.deepEqual(who("Sen-Dan\u2019iya Manir APC.jpeg"), null);
  assert.deepEqual(who("Hon. OtuaroKingley.webp"), ["Otuaro Kingley Burutu", "PDP"]);
  for (const f of ["IMG_20261229.jpg", "Opah.jpg", "Mohammed Abdullahi.jpg", "Eric Opah PDP.jpg", "WhatsApp Image.jpg", "Eric Opah and friend.jpg"]) assert.equal(who(f), null, f);
  // Named in full, everybody can be found, and never as somebody else.
  for (const p of all) { const w = whosePhoto(`${p.name} ${p.party}.jpg`, all); assert.ok(!w || w.name.split(" ").sort().join() === p.name.split(" ").sort().join(), `${p.name} became ${w?.name}`); }
  assert.ok(all.filter((p) => whosePhoto(`${p.name} ${p.party}.jpg`, all) === p).length > all.length * 0.97);
  // The governor in office who stands again needs one photo, not two. The same name in another state stays apart.
  assert.deepEqual(all.find((p) => p.name === "Umo Eno")!.labels, ["umo eno (apc)", "governor of akwa ibom"]);
  assert.equal(new Set(all.flatMap((p) => p.labels)).size, all.flatMap((p) => p.labels).length);
});
