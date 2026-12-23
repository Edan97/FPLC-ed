// Fraction areas: trapezoid integration, baseline choice, a second wavelength, flat-top detection,
// and the on-screen mass estimate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { trapezoidArea, valueAt, flatTops, fractionAreas, pathLength, uvChannels, isElutionFraction, fixed, keepElutionByDefault } from "../js/areas.js";
import { phaseSummary } from "../js/summary.js";
import { loadFixture } from "./helpers.mjs";

const curve = (name, volume, amplitude) => ({ name, volume: Float64Array.from(volume), amplitude: Float64Array.from(amplitude) });
const ramp = curve("UV 1_280", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

test("trapezoid area of a ramp, on sample points and between them", () => {
  assert.equal(trapezoidArea(ramp, 2, 5), (25 - 4) / 2);
  assert.ok(Math.abs(trapezoidArea(ramp, 2.5, 4.5) - (4.5 ** 2 - 2.5 ** 2) / 2) < 1e-12);
  assert.equal(trapezoidArea(ramp, 5, 5), 0);
});

test("a baseline is subtracted over the whole range", () => {
  assert.equal(trapezoidArea(ramp, 2, 5, 2), (25 - 4) / 2 - 2 * 3);
});

test("interpolation at and beyond the ends", () => {
  assert.equal(valueAt(ramp, 2.25), 2.25);
  assert.equal(valueAt(ramp, -1), 0);
  assert.equal(valueAt(ramp, 99), 10);
});

// A synthetic run: a quiet phase at a 5 mAU baseline, then an elution phase with one fraction over a
// peak. 280 nm tops out at 600; 214 nm is clipped flat at 3000.
function twoWavelengths() {
  const v = Array.from({ length: 201 }, (_, i) => i * 0.1); // 0..20 ml
  const peak = (x, h, c, w) => h * Math.exp(-(((x - c) / w) ** 2));
  const a280 = v.map((x) => 5 + (x >= 10 ? peak(x, 595, 14, 1.2) : 0));
  const a214 = v.map((x) => Math.min(3000, 20 + (x >= 10 ? peak(x, 4000, 14, 1.2) : 0)));
  const result = { curves: [curve("UV 1_280", v, a280), curve("UV 3_214", v, a214), curve("UV 2_0", v, v.map(() => 0))] };
  const summary = {
    phases: [{ name: "Column Wash", start: 0, end: 10 }, { name: "Elution", start: 10, end: 20 }],
    fractions: [
      { name: "1.A.1", phase: "Column Wash", start: 1, end: 9, maxA280: null },
      { name: "3.A.1", phase: "Elution", start: 12, end: 16, maxA280: null },
    ],
  };
  return { result, summary };
}

test("each recorded wavelength gets an area; a channel switched off is left out", () => {
  const { result, summary } = twoWavelengths();
  assert.deepEqual(uvChannels(result).map((c) => c.nm), [280, 214]);
  const [wash, elution] = fractionAreas(result, summary, { baseline: "phase" });
  assert.deepEqual(elution.waves.map((w) => w.nm), [280, 214]);
  // Baseline is the level at the start of the phase: 5 mAU at 280, 20 mAU at 214 (the peak starts after 10 ml).
  assert.ok(Math.abs(elution.waves[0].baseline - 5) < 0.1);
  assert.ok(Math.abs(elution.waves[1].baseline - 20) < 0.1);
  const sqrtPi = Math.sqrt(Math.PI);
  // Gaussian height 595, centre 14, width 1.2 inside 12-16 ml: about erf(1.667) of its full area.
  assert.ok(Math.abs(elution.waves[0].area - 595 * 1.2 * sqrtPi * 0.9811) < 3, `area ${elution.waves[0].area}`);
  assert.ok(elution.waves[1].area > elution.waves[0].area, "214 nm area is larger");
  // The wash fraction is flat at its phase baseline.
  assert.ok(Math.abs(wash.waves[0].area) < 0.01);
});

test("zero baseline adds back the level", () => {
  const { result, summary } = twoWavelengths();
  const a = fractionAreas(result, summary, { baseline: "phase" })[1].waves[0];
  const z = fractionAreas(result, summary, { baseline: "zero" })[1].waves[0];
  assert.equal(z.baseline, 0);
  assert.ok(Math.abs(z.area - a.area - 5 * 4) < 0.1);
});

test("a wash that starts high: negative from the start-of-phase level, not under the default baseline", () => {
  const run = loadFixture("protein-a-1ml");
  const summary = phaseSummary(run);
  const [wash] = fractionAreas(run, summary, { baseline: "phase" });
  const [washLow] = fractionAreas(run, summary, { baseline: "lowest" });
  const [washMorph] = fractionAreas(run, summary);
  assert.ok(wash.waves[0].baseline > 100 && wash.waves[0].area < 0, "from the start-of-phase level the area goes negative");
  assert.ok(washLow.waves[0].baseline < 5 && washLow.waves[0].area > 0);
  assert.ok(washMorph.waves[0].area >= 0, `morphological ${washMorph.waves[0].area}`);
});

test("a flat-topped trace is flagged on the fractions it covers, and only on that wavelength", () => {
  const { result, summary } = twoWavelengths();
  const tops = flatTops(result.curves[1]);
  assert.equal(tops.length, 1);
  assert.equal(tops[0].level, 3000);
  const [wash, elution] = fractionAreas(result, summary);
  assert.equal(elution.waves[1].saturated, true);
  assert.equal(elution.waves[0].saturated, false);
  assert.equal(elution.saturated, false, "the fraction flag follows the 280 nm trace");
  assert.equal(wash.waves[1].saturated, false);
});

test("a flat-topped 280 nm trace marks the fraction", () => {
  const { result, summary } = twoWavelengths();
  result.curves[0].amplitude = result.curves[0].amplitude.map((a) => Math.min(a, 400));
  const [, elution] = fractionAreas(result, summary);
  assert.equal(elution.saturated, true);
});

test("a rounded peak and a noisy loading plateau are not flat tops", () => {
  const { result } = twoWavelengths();
  assert.deepEqual(flatTops(result.curves[0]), []);
  const plateau = curve("UV 1_280", [0, 1, 2, 3, 4, 5, 6, 7], [100, 100.4, 99.8, 100.2, 100.1, 99.9, 100.3, 100]);
  assert.deepEqual(flatTops(plateau), [], "the maximum is touched once, not held");
});

test("mass estimate: area / 1000 * MW / (epsilon * path), from the 280 nm area only", () => {
  const { result, summary } = twoWavelengths();
  const molecule = { mw: 145000, ext: 230000 };
  const [, e] = fractionAreas(result, summary, { molecule, pathCm: 0.2 });
  assert.ok(Math.abs(e.mg - ((e.waves[0].area / 1000) * 145000) / (230000 * 0.2)) < 1e-12);
  assert.equal(fractionAreas(result, summary, { pathCm: 0.2 })[1].mg, null, "no molecule, no estimate");
  assert.equal(fractionAreas(result, summary, { molecule: { mw: 145000 }, pathCm: 0.2 })[1].mg, null);
});

test("path length comes from the export when it has the trace", () => {
  const { result } = twoWavelengths();
  assert.deepEqual(pathLength(result), { cm: 0.2, from: "default" });
  assert.deepEqual(pathLength(result, 0.5), { cm: 0.5, from: "default" });
  const run = loadFixture("protein-a-1ml");
  const p = pathLength(run);
  assert.equal(p.from, "export");
  assert.ok(Math.abs(p.cm - 0.2) < 1e-6);
});

test("on a Protein A run: areas follow the fraction ranges, max matches the table, nothing saturates", () => {
  const run = loadFixture("protein-a-1ml");
  const summary = phaseSummary(run);
  const rows = fractionAreas(run, summary, { molecule: { mw: 144000, ext: 230000 }, pathCm: pathLength(run).cm });
  assert.deepEqual(rows.map((r) => r.name), ["1.A.1", "3.A.1", "3.A.2", "3.A.3", "3.A.4", "3.A.5"]);
  assert.deepEqual(rows.map((r) => r.waves.map((w) => w.nm)).flat(), Array(6).fill([280, 214]).flat());
  for (const r of rows) {
    assert.equal(r.waves[0].maxRaw, r.maxA280);
    assert.ok(r.waves[0].max <= r.waves[0].maxRaw + 1e-9, "the maximum above the baseline is no more than the trace's own");
    assert.equal(r.saturated, false);
    assert.ok(r.name === "1.A.1" || (r.waves[0].area > -5 && r.waves[1].area > -50));
  }
  const elution = rows.filter(isElutionFraction);
  assert.equal(elution.length, 5);
  assert.equal(elution.map((r) => r.waves[0].area).indexOf(Math.max(...elution.map((r) => r.waves[0].area))), 4, "the synthetic peak sits at the 3.A.4 / 3.A.5 boundary and its larger share is in 3.A.5");
  assert.ok(elution.every((r) => r.mg !== null) && elution[4].mg > 1);
});

test("on a run without a 214 nm trace there is one wavelength", () => {
  const run = loadFixture("protein-a");
  const rows = fractionAreas(run, phaseSummary(run));
  assert.deepEqual(rows[0].waves.map((w) => w.nm), [280]);
});

test("a tiny negative number never prints as -0.000", () => {
  assert.equal(fixed(-0.0004, 3), "0.000");
  assert.equal(fixed(-0.0006, 3), "-0.001");
  assert.equal(fixed(1.23456, 3), "1.235");
});

test("a long elution (SEC) keeps nothing by default", () => {
  const many = Array.from({ length: 13 }, () => ({ phase: "Elution" }));
  assert.equal(keepElutionByDefault(many), false);
  assert.equal(keepElutionByDefault(many.slice(1)), true);
});
