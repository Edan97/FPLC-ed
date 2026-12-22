// The chromatogram vectors sent with a reading: the grid, resampling, kinds, units, and what a
// share, a save and the tour's example run carry. Every run here is made up in this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCurves, curvesToSend, resample, sig6, CURVE_POINTS } from "../js/bdb/curves.js";
import { buildReading, defaultReading } from "../js/bdb/reading.js";
import { shareForm, sendShare } from "../js/bdb/share.js";
import { exampleRun } from "../js/tour/example.js";
import { loadFixture } from "./helpers.mjs";
import { nodeEnv } from "./tools/node-env.mjs";

const { document } = nodeEnv();
const range = (a, b, step) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => a + i * step);
const curve = (name, unit, volume, amplitude) => ({
  name, unit, derivedFrom: null, volume: Float64Array.from(volume), amplitude: Float64Array.from(amplitude),
});
const run = (curves, info = { ColumnVolume: 1 }) => ({ info, curves });

// UV at 0.5 ml spacing, conductivity at 2 ml spacing, pH only between 1 and 3 ml
const mixed = () => run([
  curve("UV 1_280", "mAU", range(0, 4, 0.5), range(0, 4, 0.5).map((v) => v * 10)),
  curve("Cond", "mS/cm", [0, 2, 4], [0, 20, 40]),
  curve("pH", "pH", [1, 2, 3], [7, 6, 5]),
]);

test("the grid runs from the smallest to the largest volume, one point per point of the finest channel when under 4000", () => {
  const { curves } = buildCurves(mixed());
  assert.deepEqual(curves.axis, { unit: "ml", start: 0, step: 0.5, count: 9 });
  assert.equal(curves.column_volume_ml, 1);
  for (const c of curves.channels) assert.equal(c.values.length, 9);
});

test("a run with more than 4000 points gets 4000, and the end of the axis is the last volume", () => {
  const v = range(0, 99.99, 0.01); // 10000 points
  const { curves } = buildCurves(run([curve("UV 1_280", "mAU", v, v.map(() => 1))]));
  assert.equal(CURVE_POINTS, 4000);
  assert.equal(curves.axis.count, 4000);
  assert.equal(curves.axis.start, 0);
  assert.ok(Math.abs(curves.axis.start + 3999 * curves.axis.step - v[v.length - 1]) < 1e-9);
  assert.equal(curves.channels[0].values.length, 4000);
  assert.ok(curves.channels[0].values.every((x) => x === 1), "a flat trace stays flat to the last point");
});

test("the axis starts at the smallest volume any channel records", () => {
  const { curves } = buildCurves(run([
    curve("UV 1_280", "mAU", [2, 4, 6], [1, 2, 3]),
    curve("Cond", "mS/cm", [1, 5, 9], [1, 2, 3]),
  ]));
  assert.deepEqual(curves.axis, { unit: "ml", start: 1, step: 4, count: 3 });
});

test("values are linear interpolations between a channel's own neighbours, worked by hand", () => {
  const { curves } = buildCurves(mixed());
  const by = Object.fromEntries(curves.channels.map((c) => [c.kind, c.values]));
  assert.deepEqual(by.uv, [0, 5, 10, 15, 20, 25, 30, 35, 40]);
  assert.deepEqual(by.conductivity, [0, 5, 10, 15, 20, 25, 30, 35, 40]);
  // a pH of 7 at 1 ml and 6 at 2 ml: 6.75 at 1.25, but the grid is 0.5 apart: 6.5 at 1.5
  assert.equal(by.ph[3], 6.5);
  assert.equal(resample({ v: [0, 10], y: [0, 100] }, 0, 2.5, 5)[1], 25);
});

test("a grid point outside a channel's recorded range is null, never carried forward", () => {
  const { curves } = buildCurves(mixed());
  const ph = curves.channels.find((c) => c.kind === "ph").values;
  assert.deepEqual(ph, [null, null, 7, 6.5, 6, 5.5, 5, null, null]);
});

test("channels recorded at different rates each interpolate on their own points", () => {
  const { curves } = buildCurves(run([
    curve("UV 1_280", "mAU", [0, 1, 2, 3, 4], [0, 1, 4, 9, 16]),
    curve("Cond", "mS/cm", [0, 4], [0, 8]),
  ]));
  assert.deepEqual(curves.channels[0].values, [0, 1, 4, 9, 16]);
  assert.deepEqual(curves.channels[1].values, [0, 2, 4, 6, 8]);
});

test("a channel the run does not have is simply not there", () => {
  const { curves } = buildCurves(run([curve("UV 1_280", "mAU", [0, 1], [1, 2])]));
  assert.deepEqual(curves.channels.map((c) => c.kind), ["uv"]);
  assert.equal(buildCurves(run([curve("System flow", "ml/min", [0, 1], [1, 1])])).curves, null);
  assert.equal(buildCurves(run([])).curves, null);
});

test("kinds come from the curve names, in a stable order, and nothing else is sent", () => {
  const v = [0, 1, 2];
  const all = run([
    curve("PostC pressure", "MPa", v, [1, 1, 1]),
    curve("DeltaC pressure", "MPa", v, [0.1, 0.2, 0.3]),
    curve("pH", "pH", v, [7, 7, 7]),
    curve("Conc B", "%", v, [0, 50, 100]),
    curve("Cond", "mS/cm", v, [1, 2, 3]),
    curve("Cond temp", "°C", v, [20, 20, 20]),
    curve("% Cond", "%", v, [1, 1, 1]),
    curve("System pressure", "MPa", v, [1, 1, 1]),
    curve("PreC pressure", "MPa", v, [1, 1, 1]),
    curve("Sample flow", "ml/min", v, [1, 1, 1]),
    curve("UV 3_214", "mAU", v, [1, 2, 3]),
    curve("UV 1_280", "mAU", v, [1, 2, 3]),
    curve("UV 2_0", "mAU", v, [1, 2, 3]),
    curve("UV cell path length", "cm", v, [0.2, 0.2, 0.2]),
  ]);
  const { curves } = buildCurves(all);
  assert.deepEqual(curves.channels.map((c) => [c.kind, c.nm, c.unit]), [
    ["uv", 214, "mAU"], ["uv", 280, "mAU"], ["conductivity", undefined, "mS/cm"],
    ["conc_b", undefined, "%"], ["ph", undefined, "pH"], ["delta_column_pressure", undefined, "MPa"],
  ]);
  assert.ok(!("nm" in curves.channels[2]));
});

test("a second wavelength on the same nm is left out and said", () => {
  const v = [0, 1];
  const { curves, notes } = buildCurves(run([curve("UV 1_280", "mAU", v, [1, 2]), curve("UV 2_280", "mAU", v, [9, 9])]));
  assert.equal(curves.channels.length, 1);
  assert.deepEqual(curves.channels[0].values, [1, 2]);
  assert.match(notes[0], /UV 2_280/);
});

test("pressure in bar or psi, conductivity in uS/cm and UV in AU are converted", () => {
  const v = [0, 1];
  const pressure = (unit, a) => buildCurves(run([curve("DeltaC pressure", unit, v, a)])).curves.channels[0].values;
  assert.deepEqual(pressure("MPa", [0.5, 1]), [0.5, 1]);
  assert.deepEqual(pressure("bar", [5, 10]), [0.5, 1]);
  assert.deepEqual(pressure("kPa", [500, 1000]), [0.5, 1]);
  assert.deepEqual(pressure("psi", [100, 145.0377377]), [0.689476, 1]);
  const one = (name, unit, a) => buildCurves(run([curve(name, unit, v, a)])).curves.channels[0];
  assert.deepEqual(one("Cond", "µS/cm", [1500, 3000]).values, [1.5, 3]);
  assert.deepEqual(one("UV 1_280", "AU", [0.5, 1.5]).values, [500, 1500]);
  assert.equal(one("UV 1_280", "AU", [0.5, 1.5]).unit, "mAU");
});

test("a channel whose unit cannot be recognised is left out, with a note saying so", () => {
  const v = [0, 1];
  const { curves, notes } = buildCurves(run([curve("UV 1_280", "mAU", v, [1, 2]), curve("DeltaC pressure", "furlongs", v, [1, 2])]));
  assert.deepEqual(curves.channels.map((c) => c.kind), ["uv"]);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /DeltaC pressure/);
  assert.match(notes[0], /furlongs/);
});

test("column volume is the export's, or null when it states none", () => {
  const c = [curve("UV 1_280", "mAU", [0, 1], [1, 2])];
  assert.equal(buildCurves(run(c, { ColumnVolume: 5.027 })).curves.column_volume_ml, 5.027);
  assert.equal(buildCurves(run(c, {})).curves.column_volume_ml, null);
});

test("every value is a finite number or null, to 6 significant figures", () => {
  const v = range(0, 20, 0.003);
  const amp = v.map((x, i) => (i % 97 === 0 ? NaN : Math.sin(x) * 123.456789123 + 1 / 3));
  const { curves } = buildCurves(run([curve("UV 1_280", "mAU", v, amp), curve("pH", "pH", [5, 6], [7.123456789, 8.987654321])]));
  for (const c of curves.channels) {
    assert.equal(c.values.length, curves.axis.count);
    for (const x of c.values) {
      assert.ok(x === null || (Number.isFinite(x) && x === Number(x.toPrecision(6))), String(x));
    }
  }
  assert.equal(sig6(1 / 3), 0.333333);
  assert.equal(sig6(-0.0000001), -1e-7);
  assert.ok(Object.is(sig6(-0), 0));
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(curves)));
});

test("the same export gives byte-identical curves, whatever else was set", () => {
  const a = JSON.stringify(buildCurves(mixed()).curves);
  assert.equal(JSON.stringify(buildCurves(mixed()).curves), a);
  const fixture = loadFixture("protein-a-1ml");
  assert.equal(JSON.stringify(buildCurves(fixture).curves), JSON.stringify(buildCurves(loadFixture("protein-a-1ml")).curves));
});

test("a real-shaped fixture gives a 4000-point axis and UV channels only", () => {
  const { curves } = buildCurves(loadFixture("protein-a-1ml"));
  assert.equal(curves.axis.count, 4000);
  assert.deepEqual(curves.channels.map((c) => [c.kind, c.nm]), [["uv", 214], ["uv", 280]]);
  assert.equal(curves.column_volume_ml, 0.962);
});

test("the default reading carries curves; a reading built with none has no curves member", () => {
  const r = defaultReading(loadFixture("protein-a-1ml"), document);
  assert.equal(r.curves.axis.count, 4000);
  const bare = JSON.parse(JSON.stringify(r));
  delete bare.curves;
  assert.ok(!("curves" in buildReading({ result: loadFixture("protein-a-1ml"), summary: { inlets: [] }, tables: { phases: [] }, fractions: [], form: {}, baseline: "phase", pathCm: 0.2, notebook: "" })));
});

test("both a share and a save post the curves; the tour's example run sends none", () => {
  const run1 = loadFixture("protein-a-1ml");
  const { curves } = curvesToSend({ run: run1, example: false });
  assert.ok(curves);
  for (const draft of [false, true]) {
    const reading = { ...defaultReading(run1, document) };
    const form = shareForm({ exportFile: new File(["x"], "x.zip"), reading, state: {}, overview: null, elution: null, draft, target: null, kept: {} });
    assert.deepEqual(JSON.parse(form.get("reading")).curves, curves);
  }
  assert.deepEqual(curvesToSend({ run: exampleRun(), example: true }), { curves: null, notes: [] });
  assert.deepEqual(curvesToSend({ run: null, example: false }), { curves: null, notes: [] });
});

test("a BDB that refuses the curves is named as the cause, and nothing is retried", async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(url);
    return new Response(JSON.stringify({ error: "reading: unexpected member curves" }), { status: 400, headers: { "Content-Type": "application/json" } });
  };
  const form = shareForm({ exportFile: new File(["x"], "x.zip"), reading: { run: {}, curves: { axis: {} } }, state: {}, overview: null, elution: null, draft: false, target: null, kept: {} });
  const out = await sendShare(fetch, "/", form, { token: "t", back: "/fplc/", origin: "https://bdb.example" });
  assert.equal(out.kind, "error");
  assert.match(out.message, /chromatogram vectors/);
  assert.match(out.message, /older/);
  assert.match(out.message, /unexpected member curves/);
  assert.equal(calls.length, 1);
  // a refusal that is not about curves keeps BDB's own words
  const plain = async () => new Response(JSON.stringify({ error: "No export." }), { status: 400, headers: { "Content-Type": "application/json" } });
  assert.equal((await sendShare(plain, "/", form, { token: "t", back: "/", origin: "https://bdb.example" })).message, "No export.");
});

test("the largest reading built is the full six channels at 4000 points, and its size is modest", () => {
  const v = range(0, 99.99, 0.01);
  const noisy = (k) => v.map((x, i) => Math.sin(x * k) * 1000 * Math.cos(i * 0.37) + 1 / 7);
  const { curves } = buildCurves(run([
    curve("UV 1_280", "mAU", v, noisy(1)), curve("UV 3_214", "mAU", v, noisy(2)), curve("Cond", "mS/cm", v, noisy(3)),
    curve("Conc B", "%", v, noisy(4)), curve("pH", "pH", v, noisy(5)), curve("DeltaC pressure", "MPa", v, noisy(6)),
  ]));
  const size = JSON.stringify(curves).length;
  console.log(`curves member, 6 channels x 4000 points of noise: ${size} bytes`);
  assert.equal(curves.channels.length, 6);
  assert.ok(size < 300_000, String(size));
});
