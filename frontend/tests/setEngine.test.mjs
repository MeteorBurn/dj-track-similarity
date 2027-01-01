import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// What SET BUILDER promises about the tracks it picks, on a made-up library.

const COUNT = 10;

function loadEngine() {
  const source = readFileSync(new URL("../public/set/engine.js", import.meta.url), "utf8");
  const context = vm.createContext({});
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return context.Engine;
}

// Steady tracks with an onset on every beat, so seams differ by tempo and loudness only.
function library() {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return {
    tracks: Array.from({ length: 160 }, (_, i) => {
      const tempo = 118 + random() * 16, bpm = i % 8 === 0 ? tempo / 2 : tempo, lufs = -14 + random() * 8, beat = Math.round(6000 / bpm);
      const beats = Array.from({ length: Math.floor(30000 / beat) }, (_, k) => (k ? beat : 0));
      return {
        id: i + 1, a: `Artist ${i + 1}`, t: `Track ${i + 1}`, key: `${1 + (i % 12)}A`, bpm, lufs, dur: 300, s0: 0, s1: 0, ons: 1 + random() * 6,
        low: -10 + random() * 6, mid: -12, cent: 800 + random() * 3000, crestF: 8 + random() * 8, perc: random(), side: random() * 0.5,
        lc: Array.from({ length: 300 }, () => Math.round(lufs * 10)), O: beats, B: beats, W: beats.filter((_, k) => k % 4 === 0).map((v, k) => (k ? v * 4 : 0)),
      };
    }),
  };
}

const recipe = (changes = {}) => ({
  version: 1, refs: [], points: [10, 35, 90, 60, 15], count: COUNT, bpmFrom: 124, bpmTo: 128, bpmMode: "even", step: 1,
  kinship: "mid", color: "none", bars: 16, strict: 1, banned: [], pins: [], key: { mode: "off" }, ...changes,
});

const engine = loadEngine();
const build = (changes, db = engine.load(library())) => [...engine.buildNow(db, recipe(changes)).items];

test("every picked track stays within the tempo tolerance, half and double time included", () => {
  const db = engine.load(library());
  const items = build({}, db);

  items.forEach((id, i) => {
    const planned = 124 + (4 * i) / (COUNT - 1), { bpm } = db.byId.get(id);
    const off = Math.min(...[bpm, bpm * 2, bpm / 2].map((v) => Math.abs(v / planned - 1) * 100));
    assert.ok(off <= 1, `slot ${i + 1}: ${bpm.toFixed(2)} BPM is ${off.toFixed(2)}% away from ${planned.toFixed(2)}`);
  });

  // An impossible tempo is reported, not filled with the nearest track.
  assert.throws(() => build({ bpmFrom: 170, bpmTo: 170 }), /No tracks are left for slot 1/);
});

test("a set never repeats a track and never uses a removed one", () => {
  // Every slot asks for the same thing, so the best few tracks would come round again.
  const flat = { points: [50, 50], bpmFrom: 126, bpmTo: 126 };
  const first = build(flat);
  assert.equal(new Set(first).size, COUNT);

  const banned = first.slice(0, 3), second = build({ ...flat, banned });
  assert.equal(new Set(second).size, COUNT);
  assert.deepEqual(second.filter((id) => banned.includes(id)), []);
});

test("anchors and pinned tracks are placed once, where the recipe puts them", () => {
  // Taken from a built set and moved to other slots, so they would not land there on their own.
  const [a, b, c, d] = build();
  const items = build({ refs: [{ id: d, role: "start" }, { id: a, role: "end" }, { id: b, role: "in" }], pins: [{ slot: 6, id: c }] });

  assert.equal(items[0], d);
  assert.equal(items[COUNT - 1], a);
  assert.equal(items[6], c);
  assert.equal(items.filter((id) => id === b).length, 1);
  assert.equal(new Set(items).size, COUNT);

  // The tracks that open and close the set win over pins on their slots, and over their own pins elsewhere.
  const refs = [{ id: d, role: "start" }, { id: a, role: "end" }], ends = (set) => [set[0], set[COUNT - 1]];
  assert.deepEqual(ends(build({ refs, pins: [{ slot: 0, id: b }, { slot: COUNT - 1, id: c }] })), [d, a]);
  const own = build({ refs, pins: [{ slot: 4, id: d }, { slot: 5, id: a }] });
  assert.deepEqual(ends(own), [d, a]);
  assert.equal(new Set(own).size, COUNT);

  // A guide only sets the character.
  assert.ok(!build({ refs: [{ id: a, role: "guide" }] }).includes(a));
});

test("the same recipe and version always give the same set", () => {
  const db = engine.load(library());
  const first = build({}, db), other = build({ version: 2 }, db);

  assert.notDeepEqual(other, first);
  // Again on the used library with its cached seams, and on a fresh one.
  assert.deepEqual(build({}, db), first);
  assert.deepEqual(build({ version: 2 }, db), other);
  assert.deepEqual(build({ version: 2 }), other);
});

test("Stay close changes the set only when there is an anchor to stay close to", () => {
  // "Also changes" asks for a character even without anchors, and there the hidden setting used to leak in.
  const free = build({ kinship: "free", color: "bright" });
  assert.deepEqual(build({ kinship: "tight", color: "bright" }), free);

  const refs = [{ id: free[0], role: "start" }];
  assert.notDeepEqual(build({ kinship: "tight", refs }), build({ kinship: "free", refs }));
});
