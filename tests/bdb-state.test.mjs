// The state FPLC-ed saves with a share, to reopen the run as the person left it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixture } from "./helpers.mjs";
import { nodeEnv } from "./tools/node-env.mjs";
import { initialState, stateForRun, tablesOf, fractionsOf } from "../js/ui/model.js";
import { exportState, parseState, applyState, STATE_VERSION } from "../js/bdb/state.js";

nodeEnv();
const opened = () => {
  const run = loadFixture("protein-a-1ml");
  run.info = { ...run.info, Name: "SYNTH run 001" };
  return stateForRun(initialState(), run);
};
const save = (s) => exportState(s, { tables: tablesOf(s), fractions: fractionsOf(s) });
const reopen = (raw) => {
  const fresh = opened();
  const parsed = parseState(raw);
  assert.ok(parsed.ok, parsed.message);
  return { ...applyState(fresh, parsed.state, { tables: tablesOf(fresh), fractions: fractionsOf(fresh) }), parsed };
};

test("a state round trip restores every choice", () => {
  let s = opened();
  const fr = fractionsOf(s);
  const wash = fr.findIndex((f) => /wash/i.test(f.phase));
  const elution = fr.findIndex((f) => /elut/i.test(f.phase));
  s = {
    ...s,
    ticks: { 0: false },
    kept: { [wash]: true, [elution]: false },
    roles: { [wash]: "other" },
    baseline: "lowest",
    pathCm: 0.25,
    form: { ...s.form, buffers: { A1: "a made-up buffer" }, handling: "Pooled {fractions}.", values: { storageBuffer: "x", desaltingColumn: "" } },
    overview: { ...s.overview, preset: "custom", range: [2, 9], curves: ["UV 1_280"] },
    focus: { ...s.focus, preset: "custom", range: [10, 12] },
    style: { ...s.style, layout: "stacked", showPhases: false, title: "T", size: "1600x800" },
    target: { id: 41, name: "SYNTH-001", how: "picked" },
  };
  const saved = JSON.parse(JSON.stringify(save(s)));
  assert.equal(saved.version, STATE_VERSION);
  assert.equal(saved.saved_by.name, "FPLC-ed");
  const { state: back, notes } = reopen(saved);
  assert.deepEqual(notes, []);
  assert.deepEqual(back.ticks, s.ticks);
  assert.deepEqual(back.kept, s.kept);
  assert.deepEqual(back.roles, s.roles);
  assert.equal(back.baseline, "lowest");
  assert.equal(back.pathCm, 0.25);
  assert.deepEqual(back.form.buffers, { A1: "a made-up buffer" });
  assert.equal(back.form.handling, "Pooled {fractions}.");
  assert.equal(back.form.values.storageBuffer, "x");
  assert.deepEqual(back.overview, s.overview);
  assert.deepEqual(back.focus, s.focus);
  assert.deepEqual(back.style, s.style);
  assert.deepEqual(back.target, { id: 41, name: "SYNTH-001", how: "saved" });
  assert.deepEqual(fractionsOf(back).map((f) => f.kept), fractionsOf(s).map((f) => f.kept));
});

test("an untouched run saves no overrides, and reopens as it opened", () => {
  const s = opened();
  const saved = save(s);
  assert.ok(saved.fractions.every((f) => !f.set && f.role === null));
  assert.ok(saved.phases.every((p) => !p.set));
  const { state: back } = reopen(saved);
  assert.deepEqual(back.kept, {});
  assert.deepEqual(back.ticks, {});
  assert.equal(back.target, null);
});

test("an older or partial state still opens, taking defaults for what it lacks", () => {
  const { state: back } = reopen({ version: 0, baseline: "zero", fractions: [{ name: "3.A.1", kept: false }] });
  assert.equal(back.baseline, "zero");
  const i = fractionsOf(back).findIndex((f) => f.name === "3.A.1");
  assert.equal(fractionsOf(back)[i].kept, false);
  assert.deepEqual(back.style, opened().style);
  const bare = reopen({});
  assert.equal(bare.state.baseline, opened().baseline);
});

test("what cannot be read is left out, and names the run lacks are told", () => {
  const { state: back, notes, parsed } = reopen({
    version: STATE_VERSION + 1,
    baseline: "sideways",
    path_cm: -1,
    style: { layout: "spiral", size: "<script>" },
    overview: { range: [5, 1], preset: "javascript:x", curves: ["UV 1_280", "Not a curve", 3] },
    fractions: [{ name: "9.Z.9", kept: true, role: "product" }, { name: "3.A.1", kept: true, role: "garbage" }],
    phases: [{ name: "No such phase", tick: false }],
    target: { id: "41", name: "x" },
  });
  assert.match(parsed.notes[0], /later FPLC-ed/);
  assert.equal(back.baseline, opened().baseline);
  assert.equal(back.pathCm, opened().pathCm);
  assert.equal(back.style.layout, "overlay");
  assert.equal(back.style.size, opened().style.size);
  assert.deepEqual(back.overview.range, opened().overview.range);
  assert.deepEqual(back.overview.curves, ["UV 1_280"]);
  assert.equal(back.target, null);
  assert.deepEqual(back.roles, {});
  assert.ok(notes.includes("The fraction 9.Z.9 is not in this run."));
  assert.ok(notes.includes("The phase No such phase is not in this run."));
  assert.equal(parseState(null).ok, false);
  assert.equal(parseState([1]).ok, false);
});
