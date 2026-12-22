// The guided tour: its steps, how it moves, what it puts back, the offer, and the example run.
// The page's index.html is loaded into linkedom, which has no layout: what is checked here is the
// tour's behaviour on the page's parts, not where the card lands (placeCard is checked alone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { nodeEnv } from "./tools/node-env.mjs";
import { loadFixture } from "./helpers.mjs";

nodeEnv();
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const frames = [];
const storageOf = (init = {}) => {
  const data = { ...init };
  return { data, writes: [], getItem: (k) => data[k] ?? null, setItem(k, v) { data[k] = String(v); this.writes.push(k); }, removeItem: (k) => delete data[k] };
};
let storage = storageOf();
let document;
let window;
// linkedom has no layout: every element is a zero-sized box, and scrolling does nothing
const zero = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
let fetchImpl = async () => ({ ok: false, status: 404, headers: { get: () => "" }, text: async () => "", json: async () => ({}) });

/** A new copy of the page's HTML, as the browser would load it, with the globals the page's modules use. */
function fresh() {
  ({ document, window } = parseHTML(html));
  Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => zero, scrollTo() {}, scrollIntoView() {} });
  window.innerWidth = 1280;
  let active = null; // linkedom does not follow focus
  Object.defineProperty(document, "activeElement", { get: () => active ?? document.body, configurable: true });
  window.HTMLElement.prototype.focus = function focus() { active = this; };
  Object.defineProperty(window, "localStorage", { get: () => { if (storage === null) throw new Error("refused"); return storage; } });
  Object.assign(globalThis, {
    document, window, Node: window.Node,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (f) => { frames.push(f); return frames.length; },
    ResizeObserver: class { observe() {} },
    location: new URL("http://localhost/index.html"),
    fetch: (...a) => fetchImpl(...a),
  });
}
fresh();
const flush = () => { while (frames.length) frames.shift()(); };

const { STEPS, WORDS, OFFER_KEY, MIN_WIDTH } = await import("../js/tour/steps.js");
const { exampleRun, withExample } = await import("../js/tour/example.js");
const { plan, applies, onPage, placeCard, mountTour } = await import("../js/ui/tour.js");
const { createStore } = await import("../js/store.js");
const { initialState, stateForRun, fractionsOf, tablesOf } = await import("../js/ui/model.js");
const { mountShell } = await import("../js/ui/shell.js");
const { mountRun } = await import("../js/ui/run.js");
const { mountBdb } = await import("../js/ui/bdb-section.js");
const { SECTIONS, afterLoad } = await import("../js/workbench.js");
const { UnicornResult } = await import("../js/unicorn.js");
void UnicornResult;

const $ = (id) => document.getElementById(id);
const key = (k, extra = {}) => {
  const e = new window.Event("keydown", { bubbles: true, cancelable: true });
  Object.assign(e, { key: k, ...extra });
  document.dispatchEvent(e);
  return e;
};
const card = () => document.querySelector(".tour-card");
const title = () => card()?.querySelector("h2").textContent;
const press = (label) => [...card().querySelectorAll("button")].find((b) => b.textContent === label).click();

/** The page: its store, the shell drawing it, the tour mounted. Each test gets a fresh one. */
function page({ run = false, store: given } = {}) {
  fresh();
  const own = run ? afterLoad(stateForRun(initialState(), loadFixture("protein-a-1ml"))) : initialState();
  const store = given ?? createStore(own);
  for (const mount of [mountShell, (st) => mountRun(st, { chooseFile() {}, openRun() {} })]) {
    const render = mount(store);
    store.subscribe(render);
    render(store.get(), null);
  }
  const scrolls = [];
  const tour = mountTour(store, { scrollTo: (el) => scrolls.push(el.id) });
  return { store, tour, scrolls };
}

test("the steps are well formed: one first step for no run, the rest for a run, twelve at most", () => {
  assert.ok(STEPS.length <= 12);
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length, "ids are unique");
  assert.deepEqual(STEPS.filter((s) => s.empty).map((s) => s.id), [STEPS[0].id], "only the first step is for a page with no run");
  for (const s of STEPS) {
    for (const f of ["selector", "title", "text"]) assert.ok(typeof s[f] === "string" && s[f].trim(), `${s.id} has ${f}`);
    assert.ok(SECTIONS.includes(s.view?.section), `${s.id} names a section`);
    if (s.view.runView) assert.ok(["details", "variables", "log"].includes(s.view.runView));
    assert.ok(s.title.length <= 40, `${s.id}: a short title`);
    assert.ok(s.text.split(/(?<=[.!?])\s+/).length <= 3, `${s.id}: a few sentences`);
    for (const w of [s.title, s.text, s.example ?? ""]) assert.doesNotMatch(w, /<|\*\*|&[a-z]+;/, `${s.id}: no markup, no bold`);
    assert.ok(document.querySelector(s.selector), `${s.id}: ${s.selector} is in index.html`);
    if (s.needs) assert.ok(document.querySelector(s.needs), `${s.id}: ${s.needs} is in index.html`);
  }
  assert.ok($("tour-button"), "a Tour button in the page's own controls");
});

test("the words around the steps are all in WORDS", () => {
  assert.equal(WORDS.offer, "New to FPLC-ed? Take a three-minute tour.");
  assert.deepEqual([WORDS.offerNo, WORDS.offerYes], ["No thanks", "Take the tour"]);
  assert.equal(WORDS.example, "Use an example run");
  assert.equal(WORDS.count(2, 9), "Step 2 of 9");
});

test("the example run reads like any run: phases, an elution to zoom on, fractions kept to start", () => {
  const s = stateForRun(initialState(), exampleRun());
  assert.deepEqual(s.summary.phases.map((p) => p.name), ["Method Settings", "Equilibration", "Sample Application", "Column Wash", "Elution"]);
  assert.equal(s.auto.phase, "Elution");
  const rows = fractionsOf(s);
  assert.equal(rows.length, 12);
  assert.ok(rows.every((f) => f.kept && f.role === "product"));
  assert.equal(rows[0].waves.length, 2, "two recorded wavelengths");
  assert.ok(tablesOf(s).phases.length >= 4);
  const text = JSON.stringify(exampleRun());
  assert.doesNotMatch(text, /FolderPath|computer|redacted/i);
  const loaded = withExample(initialState());
  assert.equal(loaded.example, true);
  assert.equal(loaded.exportFile, null, "no export to send");
  assert.equal(loaded.loaded, true);
});

test("which steps apply: a page with no run has the first only; a run loses it and gains the rest", () => {
  let { store } = page();
  assert.deepEqual(plan(store.get()).map((s) => s.id), ["load"]);
  ({ store } = page({ run: true }));
  const ids = plan(store.get()).map((s) => s.id);
  assert.ok(!ids.includes("load"));
  assert.deepEqual(ids, ["run", "overview", "curves", "elution", "method", "areas", "kept", "notebook"], "standalone, one run in the file");
});

test("a step whose part is not on the page for this run is left out", () => {
  const { store } = page({ run: true });
  const ids = () => plan(store.get()).map((s) => s.id);
  assert.ok(!ids().includes("runs") && !ids().includes("share") && !ids().includes("target"));
  $("pick").hidden = false;
  assert.ok(ids().includes("runs"));
  $("pick").hidden = true;
  // BDB answers: the share card and the target box appear
  $("bdb-actions").hidden = false;
  $("target-group").hidden = false;
  assert.deepEqual(ids().slice(-4), ["kept", "target", "notebook", "share"], "in the order a run is worked through");
  $("bdb-actions").hidden = true;
  $("target-group").hidden = true;
  assert.equal(onPage($("baseline")), true, "a panel the strip has not chosen is still on the page");
  assert.equal(onPage($("bdb-actions")), false);
  assert.equal(applies(STEPS[0], store.get()), false, "the first step is not for a page with a run");
});

test("start, next, back, close, escape and finish move as they should", () => {
  const { store, tour } = page({ run: true });
  $("pick").hidden = true;
  assert.equal(card(), null);
  $("tour-button").click();
  assert.equal(title(), "The run");
  assert.equal(card().getAttribute("role"), "dialog");
  assert.equal(card().getAttribute("aria-modal"), "true");
  assert.equal($(card().getAttribute("aria-labelledby")).textContent, "The run", "the dialog is named by its title");
  assert.equal($("tour-button").disabled, true, "the button is greyed while it runs");
  assert.ok([...card().querySelectorAll("button")].find((b) => b.textContent === "Back").disabled, "no Back on the first step");
  assert.equal(card().querySelector(".tour-count").textContent, "Step 1 of 8");
  assert.equal(document.activeElement, [...card().querySelectorAll("button")].find((b) => b.textContent === "Next"), "focus is in the card, on Next");
  press("Next");
  assert.equal(title(), "The whole run");
  assert.equal(store.get().section, "overview");
  press("Next");
  press("Back");
  assert.equal(title(), "The whole run");
  press("Close");
  assert.equal(card(), null);
  assert.equal(tour.active(), false);
  assert.equal($("tour-button").disabled, false);
  assert.equal(document.activeElement, $("tour-button"), "focus goes back to the Tour button");

  $("tour-button").click();
  key("Escape");
  assert.equal(card(), null, "Escape closes");

  $("tour-button").click();
  const seen = [title()];
  while ([...card().querySelectorAll("button")].find((b) => b.textContent === "Next")) {
    press("Next");
    seen.push(title());
  }
  assert.equal(seen.length, 8);
  assert.equal(seen.at(-1), "The notebook block");
  assert.ok([...card().querySelectorAll("button")].some((b) => b.textContent === "Finish"), "the last step has Finish");
  press("Finish");
  assert.equal(card(), null);
  assert.equal(document.querySelectorAll(".tour-dim, .tour-outline").length, 0, "the outline and dimming go with the card");
});

test("each step switches the page to its view, and the end puts it back", () => {
  const { store } = page({ run: true });
  store.set({ section: "method", folded: true, runView: "log" });
  $("tour-button").click();
  assert.equal(store.get().runView, "details", "the Run step shows the details");
  assert.equal(store.get().section, "run");
  press("Next"); press("Next"); press("Next"); // overview, curves, elution
  assert.equal(store.get().section, "elution");
  press("Next"); press("Next"); // method, areas
  assert.equal(title(), "Areas and baseline");
  assert.equal(store.get().section, "fractions");
  assert.equal(store.get().folded, false, "a step in the panel unfolds it");
  key("Escape");
  const s = store.get();
  assert.deepEqual([s.section, s.folded, s.runView], ["method", true, "log"]);
  assert.equal(s.run !== null && s.example, false, "the person's own run is kept, and is not the example");
});

test("the tour changes nothing the person set or marked", () => {
  const { store } = page({ run: true });
  store.set({ kept: { 2: true }, roles: { 2: "other" }, baseline: "start", pickedFraction: 3, pickedFrom: "fractions", ticks: { 1: false }, pathCm: 0.5 });
  const mark = (s) => JSON.stringify([s.kept, s.roles, s.baseline, s.pickedFraction, s.ticks, s.pathCm, s.overview, s.focus, s.style, s.form]);
  const before = mark(store.get());
  $("tour-button").click();
  for (let i = 0; i < 7; i++) press("Next");
  press("Finish");
  assert.equal(mark(store.get()), before);
});

test("with no run, the first step offers the example, which goes when the tour ends and is never kept", () => {
  const { store } = page();
  const before = store.get();
  $("tour-button").click();
  assert.equal(title(), "Load an export");
  const next = [...card().querySelectorAll("button")].find((b) => b.textContent === "Next");
  assert.equal(next.disabled, true, "nothing to go on to until a run is loaded");
  assert.equal(card().querySelector(".tour-count"), null);
  press("Use an example run");
  flush();
  assert.equal(store.get().example, true);
  assert.ok(store.get().run);
  assert.equal(title(), "The run");
  assert.equal(card().querySelector(".tour-count").textContent, "Step 1 of 8");
  key("Escape");
  assert.equal(store.get(), before, "the page is exactly as it was before the tour");
  assert.equal(store.get().run, null);
  assert.equal($("dropzone").hidden, false);
  assert.equal(storage.writes.filter((k) => k !== OFFER_KEY).length, 0, "nothing written but the offer key");
});

test("a run the person opens while the first step waits is the run the tour goes on with", () => {
  const { store } = page();
  $("tour-button").click();
  store.set((s) => afterLoad(stateForRun(s, loadFixture("protein-a-1ml"))));
  flush();
  assert.equal(title(), "The run");
  assert.equal(store.get().example, false);
  key("Escape");
  assert.ok(store.get().run, "their run stays");
});

test("the example run cannot be saved or shared, and is not offered for it", async () => {
  const calls = [];
  fetchImpl = async (url, init) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (String(url).endsWith("/purification/share/") && !init?.method) {
      return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => JSON.stringify({ user: "someone" }), json: async () => ({ user: "someone" }) };
    }
    return { ok: false, status: 404, headers: { get: () => "" }, text: async () => "", json: async () => ({}) };
  };
  const { store } = page();
  const bdb = mountBdb(store, { onStatus() {}, openBytes: async () => true });
  store.subscribe(bdb);
  $("tour-button").click();
  press("Use an example run");
  flush();
  await new Promise((r) => setTimeout(r, 20)); // BDB answers the probe
  assert.equal($("bdb-top").hidden, true, "no Share or Save in the top bar");
  assert.equal($("target-group").hidden, true, "no target box");
  assert.equal($("bdb-share").disabled && $("bdb-save").disabled, true, "the card's buttons are off");
  assert.match($("bdb-step").textContent, /example run/);
  $("bdb-share").click();
  $("bdb-save").click();
  $("bdb-share-top").click();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(calls.filter((c) => !c.startsWith("GET /purification/share/")), [], "nothing but the probe was asked of BDB");
  assert.equal(storage.writes.length, 0 + storage.writes.filter((k) => k === OFFER_KEY).length);
  // with the tour over the page has no run and no leftover note
  key("Escape");
  assert.equal(store.get().example, false);
  assert.equal($("bdb-step").textContent, "");
  fetchImpl = async () => ({ ok: false, status: 404, headers: { get: () => "" }, text: async () => "", json: async () => ({}) });
});

test("the offer shows once on a first visit, only with no run, and is remembered in one key", () => {
  storage = storageOf();
  page();
  const offer = () => document.querySelector(".tour-offer");
  assert.equal(offer().hidden, false);
  assert.equal(offer().textContent.includes(WORDS.offer), true);
  assert.deepEqual(storage.writes, [OFFER_KEY], "the one key, written when it was offered");
  assert.equal(card(), null, "the offer does not start the tour");
  const [no, yes] = offer().querySelectorAll("button");
  assert.deepEqual([no.textContent, yes.textContent], ["No thanks", "Take the tour"]);
  no.click();
  assert.equal(offer().hidden, true);
  page();
  assert.equal(offer().hidden, true, "not offered again on the next visit");
  // Take the tour starts it
  storage = storageOf();
  page();
  offer().querySelectorAll("button")[1].click();
  assert.equal(title(), "Load an export");
  assert.equal(offer().hidden, true);
  key("Escape");
  // a run loaded takes the offer away for the visit; with a run present at the start it is not shown
  storage = storageOf();
  const { store } = page();
  store.set((s) => afterLoad(stateForRun(s, loadFixture("protein-a-1ml"))));
  assert.equal(offer().hidden, true);
  storage = storageOf();
  page({ run: true });
  assert.equal(offer().hidden, true);
});

test("a browser that refuses storage is offered the tour on every visit", () => {
  storage = null;
  page();
  assert.equal(document.querySelector(".tour-offer").hidden, false);
  page();
  assert.equal(document.querySelector(".tour-offer").hidden, false);
  storage = storageOf();
});

test("no tour in a window narrower than the layout can show a part beside its card", () => {
  storage = storageOf({ [OFFER_KEY]: "1" });
  const { tour } = page({ run: true });
  window.innerWidth = MIN_WIDTH - 1;
  $("tour-button").click();
  assert.equal(card(), null);
  window.innerWidth = MIN_WIDTH;
  $("tour-button").click();
  assert.ok(card());
  window.innerWidth = MIN_WIDTH - 1;
  const e = new window.Event("resize");
  window.dispatchEvent(e);
  assert.equal(tour.active(), false, "the tour ends quietly when the window goes under the width");
  window.innerWidth = 1280;
});

test("Tab stays within the card and the outlined part", () => {
  storage = storageOf({ [OFFER_KEY]: "1" });
  page({ run: true });
  $("tour-button").click();
  press("Next"); press("Next"); // the curves step outlines the whole panel
  assert.equal(title(), "Curves and layout");
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    key("Tab");
    const a = document.activeElement;
    assert.ok(card().contains(a) || $("panel").contains(a), `focus stays in the card or the panel (${a.id || a.tagName})`);
    seen.add(card().contains(a) ? "card" : "panel");
  }
  assert.deepEqual([...seen].sort(), ["card", "panel"]);
  key("Tab", { shiftKey: true });
  assert.ok(card().contains(document.activeElement) || $("panel").contains(document.activeElement));
  key("Escape");
});

test("the card is placed beside the part, or over its corner when the part fills the column", () => {
  const bounds = { left: 0, top: 0, right: 1280, bottom: 800 };
  const size = { width: 320, height: 200 };
  const panel = { left: 72, top: 56, right: 392, bottom: 792 };
  assert.deepEqual(placeCard(panel, size, bounds), { left: 404, top: 56 }, "to the right of the panel");
  const column = { left: 400, top: 56, right: 1272, bottom: 792 };
  const at = placeCard(column, size, bounds);
  assert.ok(at.left + 320 <= 400 || at.top >= 792, "to the left of a part filling the column");
  const wide = { left: 8, top: 56, right: 1272, bottom: 792 };
  const over = placeCard(wide, size, bounds);
  assert.ok(over.left >= 0 && over.left + 320 <= 1280 && over.top >= 0 && over.top + 200 <= 800, "never off the frame");
  const small = { left: 84, top: 108, right: 380, bottom: 269 };
  assert.ok(placeCard(small, size, bounds).left >= 380);
});
