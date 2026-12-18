// Hit-testing the drawn chromatogram, drag-to-zoom ranges, typed ranges, and where phases ran.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "linkedom";
import { volumeAt, xOf, overPlot, dragRange, indexAt, typedRange } from "../js/hits.js";
import { methodTables } from "../js/method.js";
import { phaseSummary } from "../js/summary.js";
import { fractionAreas } from "../js/areas.js";
import { loadFixture } from "./helpers.mjs";

globalThis.DOMParser = DOMParser;

// A plot 100 units wide from x 50, showing 10 to 20 ml.
const geom = { left: 50, right: 150, top: 20, bottom: 120, xmin: 10, xmax: 20 };

test("volumes and positions convert both ways", () => {
  assert.equal(volumeAt(geom, 50), 10);
  assert.equal(volumeAt(geom, 100), 15);
  assert.equal(xOf(geom, 20), 150);
  assert.equal(xOf(geom, volumeAt(geom, 73)), 73);
});

test("over the plot, with room above it for the phase labels", () => {
  assert.ok(overPlot(geom, 60, 60));
  assert.ok(!overPlot(geom, 40, 60));
  assert.ok(!overPlot(geom, 60, 10));
  assert.ok(overPlot(geom, 60, 10, 15));
});

test("a drag sets a range in order, kept inside the plot; a short one is a click", () => {
  assert.deepEqual(dragRange(geom, 120, 70), [12, 17]);
  assert.deepEqual(dragRange(geom, 0, 100), [10, 15]);
  assert.deepEqual(dragRange(geom, 100, 999), [15, 20]);
  assert.equal(dragRange(geom, 100, 104), null);
  assert.equal(dragRange(geom, 0, 20), null, "both ends left of the plot");
});

test("the item under a volume, ends excluded and empty ones never hit", () => {
  const items = [{ start: 0, end: 1 }, { start: 1, end: 1 }, { start: 1, end: 2.5 }];
  assert.equal(indexAt(items, 0), 0);
  assert.equal(indexAt(items, 1), 2);
  assert.equal(indexAt(items, 2.49), 2);
  assert.equal(indexAt(items, 2.5), -1);
  assert.equal(indexAt(items, -1), -1);
});

test("typed ranges: blanks run to the ends, nonsense is refused", () => {
  assert.deepEqual(typedRange("2", "5.5", 30), [2, 5.5]);
  assert.deepEqual(typedRange("", "", 30), [0, 30]);
  assert.equal(typedRange("5", "2", 30), null);
  assert.equal(typedRange("a", "2", 30), null);
});

test("each phase that ran says where, so it can be found on the plot and hit", () => {
  const run = loadFixture("protein-a-1ml");
  const summary = phaseSummary(run);
  const tables = methodTables(run, summary);
  for (const p of tables.phases) {
    if (!p.ran) {
      assert.equal(p.start, null);
      continue;
    }
    const ran = summary.phases.find((q) => q.name === p.name);
    assert.deepEqual([p.start, p.end], [ran.start, ran.end]);
  }
  const elution = tables.phases.findIndex((p) => p.kind === "Elution");
  const mid = (tables.phases[elution].start + tables.phases[elution].end) / 2;
  assert.equal(indexAt(tables.phases, mid), elution);
});

test("a click in a fraction's volume range finds that fraction", () => {
  const run = loadFixture("protein-a-1ml");
  const rows = fractionAreas(run, phaseSummary(run));
  assert.ok(rows.length > 1);
  rows.forEach((f, i) => {
    if (f.end > f.start) assert.equal(indexAt(rows, (f.start + f.end) / 2), i);
  });
});
