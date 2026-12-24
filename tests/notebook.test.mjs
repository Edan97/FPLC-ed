// The notebook block: the form's defaults, what is remembered, the block's HTML and text for a
// filled form (snapshot), and that nothing typed or read from a file becomes markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser, parseHTML } from "linkedom";
import {
  newForm, columnLabel, runKind, handlingWords, loadRemembered, saveRemembered, STORAGE_KEY, DEFAULT_HANDLING, fillHandling,
  assembleModel, buildBlock, blockHtml, blockText, withoutFigures, keptTable,
} from "../js/notebook.js";
import { phaseSummary } from "../js/summary.js";
import { methodTables } from "../js/method.js";
import { fractionAreas, isElutionFraction, pathLength } from "../js/areas.js";
import { loadFixture, matchSnapshot } from "./helpers.mjs";

globalThis.DOMParser = DOMParser;
const { document: doc } = parseHTML("<!doctype html><html><body></body></html>");

// A 1x1 PNG, standing in for a chromatogram image.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const storage = (init = {}) => {
  const data = new Map(Object.entries(init));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), data };
};

function filled(buffers = { A1: "PBS pH 7.4", A2: "Milli-Q", A3: "100 mM NaOH", B1: "20 mM citric acid pH 3.4" }) {
  const result = loadFixture("protein-a-1ml");
  const summary = phaseSummary(result);
  const form = newForm(result, { desaltingColumn: "PD-10", storageBuffer: "PBS pH 7.4" });
  form.buffers = { ...buffers };
  const tables = methodTables(result, summary, form.buffers);
  const fractions = fractionAreas(result, summary, { molecule: { mw: 144652.1, ext: 229500 }, pathCm: pathLength(result).cm })
    .map((f) => ({ ...f, kept: isElutionFraction(f) && f.name !== "3.A.1" }));
  return { result, summary, form, tables, fractions, figures: { overview: PNG, focus: PNG } };
}

const pretty = (html) => html.replace(/></g, ">\n<");

test("a new form: the paragraph's words and the buffers remembered, nothing else", () => {
  const result = loadFixture("protein-a-1ml");
  const form = newForm(result, { cellLine: "old", storageBuffer: "PBS", buffers: { A1: "PBS" }, handling: "Pooled {fractions}." });
  assert.deepEqual(form.values, { storageBuffer: "PBS", desaltingColumn: "" });
  assert.deepEqual(form.buffers, { A1: "PBS" });
  assert.equal(form.handling, "Pooled {fractions}.");
  assert.equal(newForm(result).handling, DEFAULT_HANDLING);
});

test("the form asks only for the words the paragraph uses", () => {
  assert.deepEqual(handlingWords(DEFAULT_HANDLING).map((w) => w.key), ["storageBuffer", "desaltingColumn"]);
  assert.deepEqual(handlingWords("Pooled {fractions} ({elution_volume} mL)."), []);
  assert.deepEqual(handlingWords("Into {storage_buffer}.").map((w) => w.key), ["storageBuffer"]);
});

test("a desalting run names its own desalting column", () => {
  const result = loadFixture("desalt-001");
  result.methodName = "DesaltingHiPrep_BufferEx";
  assert.equal(runKind(result), "desalting");
  assert.equal(newForm(result, { desaltingColumn: "PD-10" }).values.desaltingColumn, "HiPrep 26/10 Desalting");
  assert.equal(columnLabel("HiTrap MabSelect SuRe, 5 ml (5.027 ml)"), "5 mL HiTrap MabSelect SuRe");
});

test("remembered: saved from one run, pre-filled in the next, buffers merged across runs", () => {
  const store = storage();
  assert.deepEqual(loadRemembered(store), {});
  const first = filled({ A1: "PBS pH 7.4", A3: "NaOH" });
  first.form.handling = "My wording {fractions}.";
  assert.equal(saveRemembered(store, first.form), true);
  const second = filled({ A1: "PBS", B1: "Citrate" });
  second.form.handling = "Other.";
  saveRemembered(store, second.form);
  const mem = loadRemembered(store);
  assert.deepEqual(mem.buffers, { A1: "PBS", A3: "NaOH", B1: "Citrate" });
  assert.equal(mem.handling, "Other.");
  const next = newForm(loadFixture("protein-a-1ml"), mem);
  assert.deepEqual(next.values, { desaltingColumn: "PD-10", storageBuffer: "PBS pH 7.4" });
  assert.equal(next.buffers.A3, "NaOH");
  assert.deepEqual(Object.keys(mem).sort(), ["buffers", "desaltingColumn", "handling", "storageBuffer"]);
});

test("remembered: a browser that refuses storage, or holds junk, does no harm", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  assert.deepEqual(loadRemembered(broken), {});
  assert.equal(saveRemembered(broken, filled().form), false);
  assert.deepEqual(loadRemembered(storage({ [STORAGE_KEY]: "{not json" })), {});
  assert.deepEqual(loadRemembered(undefined), {});
});

test("handling paragraph: elution volume and fraction names come from the kept fractions", () => {
  const f = filled();
  const kept = f.fractions.filter((x) => x.kept);
  assert.deepEqual(kept.map((x) => x.name), ["3.A.2", "3.A.3", "3.A.4", "3.A.5"]);
  const text = fillHandling("Pooled {fractions}: {elution_volume} mL into {storage_buffer}. {unknown}", kept, f.form.values);
  assert.equal(text, "Pooled 3.A.2, 3.A.3, 3.A.4, 3.A.5: 3.8 mL into PBS pH 7.4. {unknown}");
  assert.equal(fillHandling("{elution_volume} mL, {desalting_column}", [], { desaltingColumn: "" }), "… mL, …");
});

test("block HTML for a filled form matches the snapshot", () => {
  const f = filled();
  const html = blockHtml(buildBlock(doc, assembleModel(f)));
  matchSnapshot("notebook-protein-a-html", pretty(html));
});

test("block text for a filled form matches the snapshot", () => {
  matchSnapshot("notebook-protein-a-text", blockText(buildBlock(doc, assembleModel(filled()))));
});

test("the block uses only simple elements and no classes or styles", () => {
  const html = blockHtml(buildBlock(doc, assembleModel(filled())));
  const { document: d } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const tags = new Set([...d.body.querySelectorAll("*")].map((e) => e.tagName.toLowerCase()));
  assert.deepEqual([...tags].sort(), ["h2", "h3", "img", "p", "table", "td", "th", "tr"]);
  const attrs = new Set([...d.body.querySelectorAll("*")].flatMap((e) => e.getAttributeNames()));
  assert.deepEqual([...attrs].sort(), ["alt", "border", "src", "width"]);
  assert.equal(d.body.querySelectorAll("img").length, 2);
});

test("sections come in her order and numbering", () => {
  const html = blockHtml(buildBlock(doc, assembleModel(filled())));
  const heads = [...html.matchAll(/<h[23]>(.*?)<\/h[23]>/g)].map((m) => m[1]);
  assert.deepEqual(heads.slice(0, 3), ["1. Purification Run", "2. Purification Method", "Inlets used"]);
  assert.ok(html.startsWith("<h2>1. Purification Run</h2>"), "no header table above the run");
  assert.equal(heads.indexOf("3. Results") > heads.indexOf("Column CIP"), true);
  const results = heads.slice(heads.indexOf("3. Results"));
  assert.deepEqual(results, ["3. Results", "A. Purification chromatogram", "Fractions retained", "B. Elution profile (zoomed in view)", "4. Desalting"]);
  const bare = filled();
  bare.form.handling = "Pooled {fractions}.";
  const bareHeads = [...blockHtml(buildBlock(doc, assembleModel(bare))).matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]);
  assert.equal(bareHeads.at(-1), "4. Handling after purification");
  assert.ok(!heads.includes("Equilibration"), "an unticked phase is left out");
  assert.ok(heads.includes("Method Settings") && heads.includes("MQW wash"));
});

test("only kept fractions are in the results table; a saturated area says so", () => {
  const f = filled();
  f.fractions[3].waves[0].saturated = true;
  const model = assembleModel(f);
  assert.deepEqual(model.kept.rows.map((r) => r[0]), ["3.A.2", "3.A.3", "3.A.4", "3.A.5"]);
  assert.deepEqual(model.kept.head.slice(5), ["Max A280 (mAU)", "A280 area (mAU·ml)", "A214 area (mAU·ml)"]);
  assert.match(model.kept.rows[1][6], /\(saturated\)$/);
  assert.equal(model.kept.rows[0][4], "B1 (20 mM citric acid pH 3.4)");
  assert.equal(keptTable([]).rows.length, 0);
});

test("copy without images leaves a line saying where to paste them", () => {
  const model = withoutFigures(assembleModel(filled()));
  const html = blockHtml(buildBlock(doc, model));
  assert.ok(!html.includes("<img"));
  assert.match(html, /\[Chromatogram of the whole run: paste the image here\]/);
  assert.match(blockText(buildBlock(doc, model)), /\[Chromatogram zoomed on the elution: paste the image here\]/);
});

test("anything typed or read from a file is escaped, never markup", () => {
  const f = filled();
  const evil = `<script>alert(1)</script><img src=x onerror=alert(2)>`;
  f.form.values.storageBuffer = `"quoted" & <b>bold</b>`;
  f.form.buffers.A1 = evil;
  f.form.handling = `${evil} {fractions} {storage_buffer}`;
  f.result.info.Name = evil;
  f.result.info.FolderPath = "</p><h2>injected</h2>";
  f.result.info.ColumnInformation = "<i>column</i> (1 ml)";
  f.tables = methodTables(f.result, f.summary, f.form.buffers);
  f.tables.phases[1].name = "<u>phase</u>";
  const html = blockHtml(buildBlock(doc, assembleModel(f)));
  const { document: d } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  for (const tag of ["script", "b", "i", "u"]) assert.equal(d.body.querySelectorAll(tag).length, 0, tag);
  assert.equal(d.body.querySelectorAll("img").length, 2, "only the two figures");
  assert.equal(d.body.querySelectorAll("img[onerror]").length, 0);
  assert.equal(d.body.querySelectorAll("h2").length, 4, "no heading smuggled in through the folder name");
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("&quot;quoted&quot;") || html.includes('"quoted"'));
  assert.ok(html.includes("&amp; &lt;b&gt;bold&lt;/b&gt;"));
  // The text version is plain text, so the same strings appear as typed.
  assert.ok(blockText(buildBlock(doc, assembleModel(f))).includes(evil));
});

test("a figure that is not a PNG data URL is not put in an image", () => {
  const f = filled();
  f.figures = { overview: "javascript:alert(1)", focus: 'data:image/png;base64,AAAA" onerror="x' };
  const html = blockHtml(buildBlock(doc, assembleModel(f)));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("javascript:"));
  assert.match(html, /not available/);
});
