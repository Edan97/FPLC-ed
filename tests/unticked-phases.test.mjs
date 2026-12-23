// The Method part shows the ticked phases only: its summary table, its per-phase tables, what
// Copy as text copies, and what a pick on a phase does when the phase is unticked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { nodeEnv } from "./tools/node-env.mjs";
import { loadFixture } from "./helpers.mjs";

nodeEnv();
const $ = (id) => document.getElementById(id);
const { document, window } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8"));
Object.assign(globalThis, {
  document, window, Node: window.Node,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: () => 0,
  location: new URL("http://localhost/index.html"),
});
// linkedom has no table sections or rows; give the summary table the parts the page reads
const table = $("summary-table");
Object.defineProperty(table, "tHead", { get: () => table.querySelector("thead") });
Object.defineProperty(table, "tBodies", { get: () => table.querySelectorAll("tbody") });
const copied = [];
Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async (t) => copied.push(t) } }, configurable: true });

const { createStore } = await import("../js/store.js");
const { initialState, stateForRun, tablesOf } = await import("../js/ui/model.js");
const { mountMethod, NONE } = await import("../js/ui/method-section.js");

const store = createStore(stateForRun(initialState(), loadFixture("protein-a-1ml")));
const render = mountMethod(store);
store.subscribe(render);
render(store.get(), null);

const names = () => [...$("phase-tables").querySelectorAll("h4")].map((h) => h.firstChild.textContent);
const rows = () => [...table.querySelectorAll("tbody tr")].map((r) => r.dataset.pick);
const ticks = () => [...$("phase-ticks").querySelectorAll("input")];
const untick = (i) => { const b = ticks()[i]; b.checked = false; b.dispatchEvent(new window.Event("change")); };
const all = tablesOf(store.get()).phases;

test("at first the Method part shows the phases that are ticked by default", () => {
  const want = all.filter((p) => p.tick).map((p) => p.name);
  assert.ok(want.length < all.length, "the fixture has an unticked phase to start with");
  assert.deepEqual(names(), want);
  assert.equal(rows().length, want.length);
  assert.equal($("phase-ticks").children.length, all.length, "the tick list keeps every phase");
});

test("unticking a phase takes it out of the tables, keeping the others' indices", () => {
  untick(2);
  assert.ok(!names().includes(all[2].name));
  assert.ok(!rows().includes("2"));
  assert.ok(rows().includes("3"), "the next phase keeps its own index");
  assert.ok($("phase-ticks").children[2].className.includes("off"));
  assert.equal($("phase-ticks").children.length, all.length);
  assert.ok(!$("phase-tables").querySelector("#phase-2"));
});

test("Copy as text copies the phases shown, and the download text stays complete", async () => {
  $("copy-method").click();
  await new Promise((r) => setTimeout(r, 0));
  const text = copied.at(-1).split("PHASES")[1]; // the fractions table names phases too
  assert.ok(text);
  assert.ok(!text.includes(all[2].name), "the unticked phase is not in the copy");
  assert.ok(text.includes(all[1].name));
  const { summaryText } = await import("../js/summary.js");
  assert.ok(summaryText(store.get().summary, {}).join("\n").split("PHASES")[1].includes(all[2].name), "the full text keeps every phase");
});

test("unticking the picked phase drops the pick; another pick is kept", () => {
  store.set({ pickedPhase: 1, pickedFrom: "method" });
  untick(3);
  assert.equal(store.get().pickedPhase, 1);
  untick(1);
  assert.deepEqual([store.get().pickedPhase, store.get().pickedFrom], [null, null]);
});

test("with every phase unticked, the part says so in one line and copies no phases", async () => {
  all.forEach((p, i) => { if (p.ran && ticks()[i] && !ticks()[i].disabled) { const b = ticks()[i]; if (b.checked) untick(i); } });
  assert.equal(rows().length, 0);
  assert.equal($("summary-table").parentElement.hidden, true);
  assert.equal($("phase-tables").textContent, NONE);
  $("copy-method").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(copied.at(-1).includes("No phases ticked."));
});
