import { test } from "node:test";
import assert from "node:assert/strict";
import { focusRange } from "../js/focus.js";
import { phaseSummary } from "../js/summary.js";
import { loadFixture } from "./helpers.mjs";

const range = (name) => {
  const run = loadFixture(name);
  const summary = phaseSummary(run);
  return { r: focusRange(run, summary), summary };
};

test("Protein A: the elution phase, trimmed a little past the last signal", () => {
  const { r, summary } = range("protein-a-1ml");
  const el = summary.phases.find((p) => p.name === "Elution 1 pH 3.4");
  assert.equal(r.phase, el.name);
  assert.equal(r.from, el.start);
  assert.ok(r.to <= el.end && r.to > el.start + 0.9 * el.volume);
});

test("desalting: the elution phase, cut back to where the peak is", () => {
  const { r, summary } = range("desalt-001");
  const el = summary.phases.find((p) => p.name === "Elution");
  assert.equal(r.phase, "Elution");
  assert.equal(r.from, el.start);
  assert.ok(r.to < el.end - 20, `to ${r.to} of ${el.end}`);
  assert.ok(r.to > 44.54, "past the end of the collected peak (44.54 ml)");
});

test("a run with no elution phase uses the phase with the highest A280", () => {
  const run = loadFixture("desalt-001");
  const summary = phaseSummary(run);
  for (const p of summary.phases) p.name = p.name === "Elution" ? "Peak" : p.name;
  assert.equal(focusRange(run, summary).phase, "Peak");
});
