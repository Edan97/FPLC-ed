// The workbench's state: sections, the folded panel, following the column, and the store.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SECTIONS, initialWorkbench, available, chooseSection, followScroll, foldPanel, afterLoad,
  sectionAfterKey, partInView, SPY_SLACK,
} from "../js/workbench.js";
import { createStore, changed } from "../js/store.js";

const loaded = () => afterLoad(initialWorkbench());

test("before a run is loaded only Run can be chosen", () => {
  const s = initialWorkbench();
  assert.deepEqual(SECTIONS.filter((x) => available(s, x)), ["run"]);
  for (const x of SECTIONS.slice(1)) {
    assert.equal(chooseSection(s, x), s);
    assert.equal(followScroll(s, x), s);
  }
});

test("after loading, every section can be chosen and the overview is open", () => {
  const s = loaded();
  assert.deepEqual(SECTIONS.filter((x) => available(s, x)), SECTIONS);
  assert.equal(s.section, "overview");
  assert.equal("sheet" in s, false, "there is no sheet to bring a table forward in");
  assert.equal(afterLoad(initialWorkbench(), { several: true }).section, "run", "a zip of several runs opens on Run to pick one");
  const later = chooseSection(s, "method");
  assert.equal(afterLoad(later), later, "opening another file keeps the section");
});

test("choosing in the strip unfolds the panel; following the column does not", () => {
  const folded = foldPanel(loaded(), true);
  assert.deepEqual([chooseSection(folded, "method").section, chooseSection(folded, "method").folded], ["method", false]);
  const followed = followScroll(folded, "fractions");
  assert.deepEqual([followed.section, followed.folded], ["fractions", true]);
  assert.equal(followScroll(followed, "fractions"), followed, "the part already chosen changes nothing");
  assert.equal(followScroll(followed, "nowhere"), followed);
});

test("the panel folds only once a run is loaded", () => {
  assert.equal(foldPanel(initialWorkbench(), true).folded, false);
  const s = foldPanel(loaded(), true);
  assert.equal(s.folded, true);
  assert.equal(foldPanel(s, true), s);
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
});

test("the part in view holds the line a third of the way down, with some slack", () => {
  const parts = [
    { section: "run", top: 0, bottom: 200 },
    { section: "overview", top: 208, bottom: 800 },
    { section: "elution", top: 808, bottom: 1400 },
    { section: "method", top: 1408, bottom: 3000 },
  ];
  const at = (top, current) => partInView(parts, { top, height: 900, scrollHeight: 3000 }, current);
  assert.equal(at(0, "method"), "run", "at the top, the first part");
  assert.equal(at(2100, "run"), "method", "at the bottom, the last part");
  assert.equal(at(100, "run"), "overview", "line at 400 is in the overview");
  assert.equal(at(600, "overview"), "elution", "line at 900 is in the elution part");
  // the line at 820 is just past the overview's end: the overview stays while within the slack
  assert.equal(at(520, "overview"), "overview");
  assert.equal(at(520 + SPY_SLACK, "overview"), "elution");
  assert.equal(at(520, "run"), "elution", "from elsewhere, the part under the line");
  assert.equal(partInView([], { top: 0, height: 9 }, "run"), null);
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
