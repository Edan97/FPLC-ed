// The morphological baseline the areas are taken against by default, on synthetic traces whose
// areas are known: a peak on a flat floor, on a drift, on a decaying tail, beside a wide plateau
// and a narrow one, across a step, beside a negative dip, two peaks that overlap, a clipped peak
// and pure noise. Nothing here was measured.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fractionAreas, morphologicalBaseline, structureWidth, runStructureWidth, baselineText, BASELINES, DEFAULT_BASELINE, STRUCTURE_SHARE } from "../js/areas.js";

const DX = 0.01; // ml between samples
const peak = (x, h, c, s) => h * Math.exp(-0.5 * ((x - c) / s) ** 2);
const gaussArea = (h, s) => h * s * Math.sqrt(2 * Math.PI);

// A run of `len` ml with a 280 nm trace f(x), the phases and fractions given as [name, from, to].
function run(len, f, phases, fractions, dx = DX) {
  const n = Math.round(len / dx) + 1;
  const volume = Float64Array.from({ length: n }, (_, i) => i * dx);
  const amplitude = Float64Array.from(volume, f);
  return {
    result: { curves: [{ name: "UV 1_280", volume, amplitude }] },
    summary: {
      phases: phases.map(([name, start, end]) => ({ name, start, end })),
      fractions: fractions.map(([name, phase, start, end]) => ({ name, phase, start, end })),
    },
  };
}
const areas = (r, opts = {}) => fractionAreas(r.result, r.summary, opts).map((f) => f.waves[0]);
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got.toFixed(1)}, expected ${want.toFixed(1)} ± ${tol}`);

// Deterministic noise.
function noise(seed, sd) {
  let s = seed;
  const u = () => ((s = (s * 1103515245 + 12345) % 2147483648) + 1) / 2147483649;
  return () => sd * Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

const ELUTION = [["Wash", 0, 25], ["Elution", 25, 50]];
const PEAK = gaussArea(800, 0.5); // 1002.7 mAU ml

test("the morphological baseline is the default, and the others stay choosable", () => {
  assert.equal(DEFAULT_BASELINE, "morphological");
  assert.deepEqual(Object.keys(BASELINES), ["morphological", "zero", "phase", "lowest"]);
  const r = run(50, (x) => 5 + peak(x, 800, 30, 0.5), ELUTION, [["E1", "Elution", 27, 33]]);
  assert.equal(STRUCTURE_SHARE, 0.2);
  near(structureWidth(r.result.curves[0]), 10, 1e-9, "structure width of a 50 ml run");
  near(runStructureWidth(r.result), 10, 1e-9, "the run's structure width");
  assert.equal(baselineText("morphological", 10), "a morphological baseline, structure width 10.0 ml (a fifth of the run)");
});

test("the baseline is never above the trace and has a value for every sample", () => {
  const r = run(50, (x) => 5 + 2 * Math.sin(x) + peak(x, 800, 30, 0.5) - peak(x, 30, 20, 0.3), ELUTION, []);
  const c = r.result.curves[0];
  const b = morphologicalBaseline(c);
  assert.equal(b.length, c.amplitude.length);
  for (let i = 0; i < b.length; i++) assert.ok(b[i] <= c.amplitude[i], `at ${c.volume[i]} ml`);
});

test("a peak on a flat floor: its own area", () => {
  const [w] = areas(run(50, (x) => 5 + peak(x, 800, 30, 0.5), ELUTION, [["E1", "Elution", 27, 33]]));
  near(w.area, PEAK, 1, "area");
  near(w.baseline, 5, 0.1, "mean baseline");
  near(w.max, 800, 1, "max above the baseline");
  near(w.maxRaw, 805, 1, "the trace's own max");
});

test("a peak on a linear drift: its own area, the drift taken away", () => {
  const [w] = areas(run(50, (x) => 2 * x + peak(x, 800, 30, 0.5), ELUTION, [["E1", "Elution", 27, 33]]));
  near(w.area, PEAK, 0.02 * PEAK, "area");
});

test("a peak that starts on the decaying tail of a wash: close to its own area, not cut by the tail's height", () => {
  // The diagnosed case: the wash starts at 640 mAU and decays; the elution peak starts on it.
  const tail = (x) => (x < 10 ? 0 : x < 12 ? 640 : 640 * Math.exp(-(x - 12) / 4));
  const r = run(50, (x) => tail(x) + peak(x, 900, 18.5, 0.5), [["Load", 0, 12], ["Wash", 12, 17], ["Elution", 17, 50]],
    [["W1", "Wash", 12, 17], ["E1", "Elution", 17, 21]]);
  const own = gaussArea(900, 0.5);
  const [wash, elution] = areas(r);
  const [washPhase, elutionPhase] = areas(r, { baseline: "phase" });
  assert.ok(washPhase.area < -1000, `from the phase start the wash went to ${washPhase.area.toFixed(0)}`);
  assert.ok(wash.area >= 0, `the wash is not negative: ${wash.area.toFixed(0)}`);
  assert.ok(elutionPhase.area < 0.75 * own, "the phase-start level loses a quarter");
  near(elution.area, own, 0.12 * own, "elution area");
});

test("a flow-through plateau as wide as the structure or wider is baseline; a narrower one is counted", () => {
  const phases = [["Load", 0, 12], ["Wash", 12, 25], ["Elution", 25, 50]];
  const wide = run(50, (x) => (x > 5 && x < 20 ? 500 : 0) + peak(x, 800, 35, 0.5), phases, [["W1", "Wash", 12, 20], ["E1", "Elution", 32, 38]]);
  const [wWide, eWide] = areas(wide);
  assert.ok(wWide.area < 0.05 * 4000, `a 15 ml plateau, wider than 10 ml, is baseline: ${wWide.area.toFixed(0)}`);
  near(eWide.area, PEAK, 1, "the elution peak beside it");
  const narrow = run(50, (x) => (x > 5 && x < 9 ? 500 : 0) + peak(x, 800, 35, 0.5), phases, [["L1", "Load", 5, 9], ["E1", "Elution", 32, 38]]);
  const [wNarrow] = areas(narrow);
  near(wNarrow.area, 2000, 20, "a 4 ml plateau is counted");
});

test("a step in the trace (the start of an elution, an autozero) is baseline, not area", () => {
  const r = run(50, (x) => (x > 25 ? 50 : 0) + peak(x, 800, 30, 0.5), ELUTION, [["S", "Elution", 24, 27], ["E1", "Elution", 27, 33]]);
  const [step, e] = areas(r);
  assert.ok(Math.abs(step.area) < 5, `across the step: ${step.area.toFixed(1)}`);
  near(e.area, PEAK, 1, "the peak after the step");
  const down = run(50, (x) => (x < 25 ? 50 : 0), ELUTION, [["D", "Wash", 20, 30]]);
  assert.ok(Math.abs(areas(down)[0].area) < 5, "a step down too");
});

test("a negative dip is followed by the baseline: no negative peak", () => {
  const r = run(50, (x) => 10 - peak(x, 30, 20, 0.3) + peak(x, 800, 30, 0.5), ELUTION, [["D", "Wash", 19, 21], ["E1", "Elution", 27, 33]]);
  const [dip, e] = areas(r);
  assert.ok(Math.abs(dip.area) < 3, `the dip: ${dip.area.toFixed(1)}`);
  assert.ok(areas(r, { baseline: "zero" })[0].area < -2, "raw, the dip is negative");
  near(e.area, PEAK, 1, "the peak");
});

test("two overlapping peaks: their fractions add up to both", () => {
  const r = run(50, (x) => peak(x, 600, 29, 0.6) + peak(x, 400, 30.5, 0.6), ELUTION, [["E1", "Elution", 27, 29.8], ["E2", "Elution", 29.8, 33]]);
  const [a, b] = areas(r);
  near(a.area + b.area, gaussArea(600, 0.6) + gaussArea(400, 0.6), 0.01 * 1504, "both");
  assert.ok(a.area > b.area);
});

test("an aggregate beside a monomer on a long SEC run: both whole", () => {
  const z = noise(5, 0.3);
  const r = run(160, (x) => peak(x, 30, 50, 2) + peak(x, 400, 65, 3) + z(), [["Elution", 0, 160]], [["A", "Elution", 44, 56], ["M", "Elution", 56, 76]], 0.05);
  const [agg, mono] = areas(r);
  near(agg.area, gaussArea(30, 2), 0.06 * gaussArea(30, 2), "aggregate");
  near(mono.area, gaussArea(400, 3), 0.02 * gaussArea(400, 3), "monomer");
});

test("a clipped peak is still flagged saturated, and its area is a lower bound", () => {
  const r = run(50, (x) => Math.min(3000, peak(x, 5000, 30, 0.5)), ELUTION, [["E1", "Elution", 27, 33]]);
  const [w] = areas(r);
  assert.equal(w.saturated, true);
  assert.equal(w.withinNoise, false);
  assert.ok(w.area > 4900 && w.area < gaussArea(5000, 0.5));
});

test("pure noise: every fraction is within noise, never a small negative number", () => {
  const z = noise(11, 0.5);
  const fractions = Array.from({ length: 30 }, (_, i) => [`N${i}`, "Elution", 40 + i, 41 + i]);
  const r = run(160, () => z(), [["Elution", 0, 160]], fractions, 0.05);
  for (const w of areas(r)) {
    assert.equal(w.withinNoise, true);
    assert.equal(w.area, 0);
  }
  // A small real peak on the same noise is not.
  const z2 = noise(11, 0.5);
  const small = run(160, (x) => z2() + peak(x, 20, 45, 1), [["Elution", 0, 160]], [["P", "Elution", 42, 48]], 0.05);
  const [p] = areas(small);
  assert.equal(p.withinNoise, false);
  near(p.area, gaussArea(20, 1), 0.1 * gaussArea(20, 1), "small peak");
});

test("the baseline is taken over the whole run: the same fraction gets the same area however the phases fall", () => {
  const f = (x) => 5 + peak(x, 800, 30, 0.5);
  const one = areas(run(50, f, ELUTION, [["E1", "Elution", 27, 33]]))[0].area;
  const other = areas(run(50, f, [["Wash", 0, 29], ["Elution", 29, 50]], [["E1", "Elution", 27, 33]]))[0].area;
  near(one, other, 1e-9, "same area");
});

test("the page draws the baseline dashed under its trace; a figure without baselines has none", async () => {
  const { drawChromatogram } = await import("../js/plot.js");
  const { svgCanvas } = await import("../js/svg.js");
  const r = run(50, (x) => 5 + peak(x, 800, 30, 0.5), ELUTION, []);
  const result = { ...r.result, phases: [] };
  const curve = result.curves[0];
  const draw = (baselines) => {
    const t = svgCanvas(800, 450, (text) => text.length * 6);
    drawChromatogram(t.canvas, result, { curves: [curve], layout: "overlay", xmin: 0, xmax: 50, width: 800, height: 450, baselines });
    return t.svg();
  };
  const dashed = (svg) => (svg.match(/stroke-dasharray="6 5"/g) ?? []).length;
  assert.equal(dashed(draw([])), 0);
  assert.equal(dashed(draw([{ of: "UV 1_280", amplitude: morphologicalBaseline(curve) }])), 1);
  assert.equal(dashed(draw([{ of: "Cond", amplitude: morphologicalBaseline(curve) }])), 0, "a baseline for a curve not drawn is not drawn");
});
