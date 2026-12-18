// The workbench's state: sections, the sheet's tabs, the folded panel, and the store they live in.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SECTIONS, SHEET_TABS, initialWorkbench, available, chooseSection, pickTab, foldPanel, afterLoad,
  sheetFor, sectionForTab, sectionAfterKey, tabAfterKey, sheetLimits, clampSheet, sheetAfterKey, SHEET_MIN, PLOT_MIN,
} from "../js/workbench.js";
import { createStore, changed } from "../js/store.js";

const loaded = () => afterLoad(initialWorkbench());

test("before a run is loaded only Run can be chosen", () => {
  const s = initialWorkbench();
  assert.deepEqual(SECTIONS.filter((x) => available(s, x)), ["run"]);
  for (const x of SECTIONS.slice(1)) assert.equal(chooseSection(s, x), s);
  assert.equal(pickTab(s, "method"), s, "a tab opens nothing before a run");
});

test("after loading, every section can be chosen and the chromatogram is open", () => {
  const s = loaded();
  assert.deepEqual(SECTIONS.filter((x) => available(s, x)), SECTIONS);
  assert.equal(s.section, "chromatogram");
  assert.equal(s.sheet, "run");
  assert.equal(afterLoad(initialWorkbench(), { several: true }).section, "run", "a zip of several runs opens on Run to pick one");
  const later = chooseSection(s, "method");
  assert.equal(afterLoad(later), later, "opening another file keeps the section");
});

test("choosing a section brings its table forward", () => {
  let s = loaded();
  s = chooseSection(s, "method");
  assert.deepEqual([s.section, s.sheet], ["method", "method"]);
  s = chooseSection(s, "fractions");
  assert.deepEqual([s.section, s.sheet], ["fractions", "fractions"]);
  s = chooseSection(s, "notebook");
  assert.equal(s.sheet, "notebook");
  s = chooseSection(s, "run");
  assert.equal(s.sheet, "run");
});

test("the figure sections leave the sheet as it was", () => {
  let s = chooseSection(loaded(), "fractions");
  s = chooseSection(s, "elution");
  assert.deepEqual([s.section, s.sheet], ["elution", "fractions"]);
  s = chooseSection(s, "chromatogram");
  assert.equal(s.sheet, "fractions");
  assert.equal(sheetFor("chromatogram"), null);
});

test("a tab clicked opens its section", () => {
  let s = loaded();
  for (const tab of SHEET_TABS) {
    s = pickTab(s, tab);
    assert.deepEqual([s.section, s.sheet], [sectionForTab(tab), tab]);
  }
  s = pickTab(chooseSection(s, "chromatogram"), "method");
  assert.equal(s.section, "method");
  assert.equal(pickTab(s, "method"), s, "the tab in front again changes nothing");
});

test("every tab has a section that brings it forward", () => {
  for (const tab of SHEET_TABS) assert.equal(sheetFor(sectionForTab(tab)), tab);
});

test("the panel folds only once a run is loaded, and comes back with a section or a tab", () => {
  assert.equal(foldPanel(initialWorkbench(), true).folded, false);
  let s = foldPanel(loaded(), true);
  assert.equal(s.folded, true);
  assert.equal(foldPanel(s, true), s);
  assert.equal(chooseSection(s, "method").folded, false);
  assert.equal(pickTab(s, "fractions").folded, false);
  assert.equal(pickTab(s, "run").folded, false, "the tab in front clicked brings the panel back too");
  assert.equal(foldPanel(s, false).folded, false);
});

test("the arrow keys move along the sections that can be chosen", () => {
  assert.equal(sectionAfterKey(initialWorkbench(), "ArrowDown"), "run");
  const s = loaded();
  assert.equal(sectionAfterKey(s, "ArrowDown"), "elution");
  assert.equal(sectionAfterKey(s, "ArrowUp"), "run");
  assert.equal(sectionAfterKey(s, "End"), "notebook");
  assert.equal(sectionAfterKey(chooseSection(s, "notebook"), "ArrowDown"), "run");
  assert.equal(sectionAfterKey(s, "x"), null);
  assert.equal(tabAfterKey("run", "ArrowLeft"), "notebook");
  assert.equal(tabAfterKey("method", "ArrowRight"), "fractions");
});

test("the sheet keeps its least height and leaves the plot its own", () => {
  const lim = sheetLimits(300, 400);
  assert.deepEqual(lim, { min: SHEET_MIN, max: 300 + 400 - PLOT_MIN });
  assert.equal(sheetLimits(200, 100).max, SHEET_MIN);
  assert.equal(clampSheet(10, lim), SHEET_MIN);
  assert.equal(sheetAfterKey("ArrowUp", 300, lim), 316);
  assert.equal(sheetAfterKey("Home", 300, lim), SHEET_MIN);
  assert.equal(sheetAfterKey("End", 300, lim), lim.max);
  assert.equal(sheetAfterKey("a", 300, lim), null);
});

test("the store tells subscribers the new state and the old, and only on a change", () => {
  const store = createStore({ a: 1, b: 2 });
  const seen = [];
  const stop = store.subscribe((s, before) => seen.push([s.a, before.a]));
  store.set({ a: 3 });
  store.set((s) => s);
  store.set((s) => ({ ...s, b: 4 }));
  stop();
  store.set({ a: 9 });
  assert.deepEqual(seen, [[3, 1], [3, 3]]);
  assert.equal(store.get().a, 9);
  assert.equal(changed({ a: 1, b: 2 }, { a: 1, b: 3 }, "a"), false);
  assert.equal(changed({ a: 1, b: 2 }, { a: 1, b: 3 }, "a", "b"), true);
});
