// The notebook block: form defaults and derived values, what is remembered, the block's HTML and
// text for a filled form (snapshot), and that nothing typed or read from a file becomes markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser, parseHTML } from "linkedom";
import {
  HEADER_FIELDS, newForm, effectiveValues, derivedValues, suggestConstruct, columnLabel, readFromRun, runKind,
  fillFromRecord, loadRemembered, saveRemembered, STORAGE_KEY, DEFAULT_HANDLING, fillHandling, harvestMl,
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
  const form = newForm(result, { cellLine: "Expi293F", harvestVolume: "100mL", loading: "Peristaltic pump", desaltingColumn: "PD-10", storageBuffer: "PBS pH 7.4" });
  Object.assign(form.values, {
    construct: "XP000-001", pairing: "VH1/VL1", lot: "LOT-1", titre: "162", mw: "144652.1", ext: "229500",
    concentration: "2.675", volume: "3", purity: ">98% main species",
  });
  form.buffers = { ...buffers };
  const tables = methodTables(result, summary, form.buffers);
  const fractions = fractionAreas(result, summary, { molecule: { mw: 144652.1, ext: 229500 }, pathCm: pathLength(result).cm })
    .map((f) => ({ ...f, kept: isElutionFraction(f) && f.name !== "3.A.1" }));
  return { result, summary, form, tables, fractions, figures: { overview: PNG, focus: PNG } };
}

const pretty = (html) => html.replace(/></g, ">\n<");

test("the header has her fields in her order, with the typo fixed", () => {
  assert.deepEqual(HEADER_FIELDS.map((f) => f.label), [
    "Construct Name", "VH/VL pairing", "Lot Number", "Expression cell line", "Harvest Volume", "Titre (mg/L) by SPR",
    "mg in supernatant", "Purification Method", "Column used", "Loading method", "Desalting column",
    "Molecular Weight (Da)", "Extinction Coefficient (M-1 cm-1)", "E1%", "Final Concentration of the sample",
    "Volume (mL)", "Total Quantity (mg)", "Storage Buffer", "Purity by SE-HPLC",
  ]);
});

test("a new form: typed fields empty, export fields read, remembered fields pre-filled", () => {
  const result = loadFixture("protein-a-1ml");
  const form = newForm(result, { cellLine: "Expi293F", storageBuffer: "PBS", buffers: { A1: "PBS" }, handling: "Pooled {fractions}." });
  const v = form.values;
  for (const k of ["construct", "pairing", "lot", "titre", "mw", "ext", "concentration", "volume", "purity"]) assert.equal(v[k], "", k);
  assert.equal(v.method, "Protein A");
  assert.equal(v.column, "1 mL HiTrap MabSelect SuRe");
  assert.equal(v.cellLine, "Expi293F");
  assert.equal(v.storageBuffer, "PBS");
  assert.deepEqual(form.buffers, { A1: "PBS" });
  assert.equal(form.handling, "Pooled {fractions}.");
  assert.equal(newForm(result).handling, DEFAULT_HANDLING);
});

test("a desalting run fills the desalting column, not the purification method", () => {
  const result = loadFixture("desalt-001");
  result.methodName = "DesaltingHiPrep_BufferEx";
  assert.equal(runKind(result), "desalting");
  assert.deepEqual(readFromRun(result), { desaltingColumn: "HiPrep 26/10 Desalting" });
  assert.equal(columnLabel("HiTrap MabSelect SuRe, 5 ml (5.027 ml)"), "5 mL HiTrap MabSelect SuRe");
});

test("derived values follow their inputs and give way to a typed value", () => {
  const f = filled();
  assert.deepEqual(derivedValues(f.form.values), { mgSupernatant: "16.2", e1: "15.87", quantity: "8.025" });
  assert.equal(effectiveValues(f.form).mgSupernatant, "16.2");
  f.form.values.mgSupernatant = "17";
  f.form.manual.mgSupernatant = true;
  assert.equal(effectiveValues(f.form).mgSupernatant, "17");
  f.form.manual.mgSupernatant = false;
  f.form.values.titre = "";
  assert.equal(effectiveValues(f.form).mgSupernatant, "", "no titre, nothing derived");
});

test("derived values: limits, litres and text that is not a number", () => {
  const d = (o) => derivedValues({ titre: "", harvestVolume: "", mw: "", ext: "", concentration: "", volume: "", ...o });
  assert.equal(d({ titre: "<12.5", harvestVolume: "100mL" }).mgSupernatant, "<1.25");
  assert.equal(d({ titre: "162", harvestVolume: "0.2 L" }).mgSupernatant, "32.4");
  assert.equal(harvestMl("200mL"), 200);
  assert.equal(d({ concentration: "did not express", volume: "3" }).quantity, "");
  assert.equal(d({ concentration: "2 mg/mL", volume: "3" }).quantity, "6");
  assert.equal(d({ mw: "145052.7", ext: "235460" }).e1, "16.23");
});

test("the construct is suggested from a result name that carries a full code", () => {
  assert.equal(suggestConstruct("ABC1 XP002-009 Protein A 5ml"), "XP002-009");
  assert.equal(suggestConstruct("XP030_007 1ml mAb selectSuRe"), "XP030-007");
  assert.equal(suggestConstruct("XP030_B_ 1ml mAb selectSuRe"), "", "a project code alone is not a construct");
  assert.equal(suggestConstruct("XP000 example result 001"), "");
  assert.equal(suggestConstruct(undefined), "");
});

test("fillFromRecord sets only what the record names", () => {
  const f = filled();
  fillFromRecord(f.form, { construct: "BP9-1", pairing: "VH2/VL2", titre: 150, mw: 1e5, ext: 2e5, cellLine: "CHO" });
  assert.equal(f.form.values.construct, "BP9-1");
  assert.equal(f.form.values.titre, "150");
  assert.equal(f.form.values.cellLine, "CHO");
  assert.equal(f.form.values.lot, "LOT-1", "not named, not touched");
  assert.equal(effectiveValues(f.form).mgSupernatant, "15");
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
  assert.deepEqual([next.values.cellLine, next.values.harvestVolume, next.values.loading, next.values.desaltingColumn, next.values.storageBuffer],
    ["Expi293F", "100mL", "Peristaltic pump", "PD-10", "PBS pH 7.4"]);
  assert.equal(next.values.construct, "", "typed fields are never remembered");
  assert.equal(next.values.titre, "");
  assert.equal(next.buffers.A3, "NaOH");
  assert.ok(!JSON.stringify([...store.data.values()]).includes("XP000-001"));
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
  assert.equal(heads.indexOf("3. Results") > heads.indexOf("Column CIP"), true);
  const results = heads.slice(heads.indexOf("3. Results"));
  assert.deepEqual(results, ["3. Results", "A. Purification chromatogram", "Fractions kept", "B. Elution profile (zoomed in view)", "4. Desalting"]);
  const bare = filled();
  bare.form.values.desaltingColumn = "";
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
  f.form.values.construct = evil;
  f.form.values.purity = `"quoted" & <b>bold</b>`;
  f.form.buffers.A1 = evil;
  f.form.handling = `${evil} {fractions}`;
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
