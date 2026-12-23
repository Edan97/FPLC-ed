// The reading FPLC-ed sends BDB, and the headless reader that makes the same document.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixture, matchSnapshot } from "./helpers.mjs";
import { nodeEnv } from "./tools/node-env.mjs";
import { syntheticExport } from "./tools/synthetic-export.mjs";
import { defaultReading, defaultRole, roleOf, keptField, buildReading, ROLES } from "../js/bdb/reading.js";
import { readExport } from "../bin/read-export.mjs";
import { READER } from "../js/version.js";

const { document } = nodeEnv();
const reading = (name) => {
  const run = loadFixture(name);
  run.info = { ...run.info, Name: "SYNTH run 001", BatchId: "{00000000-0000-4000-8000-00000000A001}" };
  return defaultReading(run, document);
};
// numbers to 6 significant figures, so the snapshot does not hang on the last bit of a float
// The curves' values are long: the snapshot keeps each channel's count and its first and last few
// (tests/bdb-curves.test.mjs checks the rest).
const brief = (r) => (r.curves ? { ...r, curves: { ...r.curves, channels: r.curves.channels.map((c) => ({ ...c, values: { count: c.values.length, first: c.values.slice(0, 3), last: c.values.slice(-3) } })) } } : r);
const stable = (r) => JSON.stringify(brief(r), (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v), 2);

for (const name of ["protein-a-1ml", "desalt-001"]) {
  test(`the default reading of ${name} matches its snapshot`, () => {
    matchSnapshot(`reading-${name}`, `${stable(reading(name))}\n`);
  });
}

test("the reading is in the shape BDB requires", () => {
  const r = reading("protein-a-1ml");
  assert.deepEqual(r.reader, READER);
  assert.equal(r.run.result_name, "SYNTH run 001");
  assert.equal(r.run.batch_id, "{00000000-0000-4000-8000-00000000A001}");
  assert.equal(r.run.start, "2026-01-01T09:00:00.000");
  assert.equal(r.run.kind, "protein A");
  assert.ok(Array.isArray(r.fractions) && r.fractions.length >= 4, `${r.fractions.length} fractions`);
  const names = r.fractions.map((f) => f.name);
  assert.equal(new Set(names).size, names.length, "fraction names are unique");
  for (const f of r.fractions) {
    assert.ok(f.role === null || ROLES.includes(f.role));
    assert.equal(f.role !== null, f.kept, "a role only on a kept fraction");
    for (const w of f.waves) {
      assert.ok(Number.isInteger(w.nm));
      for (const k of ["baseline", "area", "max"]) assert.equal(typeof w[k], "number");
    }
  }
  assert.deepEqual(r.uv_channels, [{ channel: 1, nm: 280 }, { channel: 3, nm: 214 }]);
  assert.equal(r.baseline_mode, "morphological");
  assert.ok(r.baseline_width_ml > 0, "the structure width goes with it");
  assert.match(r.notebook, /^1\. Purification Run\n/);
  assert.ok(r.phases.some((p) => p.programmed.length && p.ran_rows.length), "phases carry what was programmed and what ran");
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(r)));
});

test("by default the elution fractions are kept as product and the wash fractions are not kept", () => {
  const r = reading("protein-a-1ml");
  for (const f of r.fractions) {
    if (/elut/i.test(f.phase)) assert.deepEqual([f.kept, f.role], [true, "product"], f.name);
    else assert.deepEqual([f.kept, f.role], [false, null], f.name);
  }
});

test("a kept fraction's role defaults by its phase, and a chosen role wins", () => {
  assert.equal(defaultRole({ phase: "Elution 1 pH 3.4" }), "product");
  assert.equal(defaultRole({ phase: "Column Wash" }), "flow_through");
  assert.equal(defaultRole({ phase: "Sample Application" }), "flow_through");
  assert.equal(defaultRole({ phase: "Column CIP" }), "other");
  assert.equal(roleOf({ phase: "Column Wash", kept: true }), "flow_through");
  assert.equal(roleOf({ phase: "Column Wash", kept: true }, "product"), "product");
  assert.equal(roleOf({ phase: "Elution", kept: false }, "product"), null);
  assert.equal(roleOf({ phase: "Elution", kept: true }, "nonsense"), "product");
  assert.deepEqual(keptField([
    { name: "1.A.1", phase: "Column Wash", kept: true, role: "flow_through" },
    { name: "3.A.1", phase: "Elution", kept: true, role: null },
    { name: "3.A.2", phase: "Elution", kept: false, role: null },
  ]), { "1.A.1": "flow_through", "3.A.1": "product" });
});

test("a typed path length is said to be typed", () => {
  const run = loadFixture("protein-a-1ml");
  const base = defaultReading(run, document);
  assert.equal(base.path_from, "export");
  const r = buildReading({
    result: run, summary: { inlets: [] }, tables: { phases: [] }, fractions: [], form: { buffers: {} },
    baseline: "zero", pathCm: 0.5, notebook: "x",
  });
  assert.deepEqual([r.path_cm, r.path_from, r.baseline_mode], [0.5, "typed", "zero"]);
});

test("the headless reader reads a whole export to the same reading", async () => {
  const bytes = await syntheticExport("protein-a-1ml");
  const fromZip = await readExport(bytes, "synth.zip");
  const fromFixture = reading("protein-a-1ml");
  assert.equal(fromZip.run.result_name, "SYNTH run 001");
  assert.equal(fromZip.run.batch_id, "{00000000-0000-4000-8000-00000000A001}");
  assert.equal(fromZip.run.start, "2026-01-01T09:00:00.000+10:00");
  assert.deepEqual(fromZip.fractions, fromFixture.fractions);
  assert.deepEqual(fromZip.uv_channels, fromFixture.uv_channels);
  assert.deepEqual(fromZip.phases.map((p) => p.name), fromFixture.phases.map((p) => p.name));
});

test("the headless reader refuses what is not one result", async () => {
  const { JSZip } = nodeEnv();
  const empty = await new JSZip().file("x.txt", "x").generateAsync({ type: "uint8array" });
  await assert.rejects(readExport(empty, "x.zip"), /No UNICORN result/);
  const one = await syntheticExport("desalt-001");
  const two = await new JSZip().file("a.zip", one).file("b.zip", one).generateAsync({ type: "uint8array" });
  await assert.rejects(readExport(two, "two.zip"), /holds 2 results/);
  const nested = await new JSZip().file("a.zip", one).generateAsync({ type: "uint8array" });
  assert.equal((await readExport(nested, "nested.zip")).run.result_name, "SYNTH run 001");
});
