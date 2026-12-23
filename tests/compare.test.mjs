// Compare mode: the data handling (colours, the cap, alignment, range, the address), the requests it
// makes of BDB, and the figure it draws, read back as SVG. Every run here is made up in this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RUN_COLOURS } from "../js/plot.js";
import {
  MAX_RUNS, addRun, removeRun, setLabel, setOffset, emptyCompare, defaultLabel, alignAvailable, availableAligns,
  effectiveAlign, shiftOf, seriesOf, fullRange, viewRange, pickChannels, toQuery, fromQuery, restore, yTransform, ALIGNS,
} from "../js/compare/model.js";
import { searchRuns, runsByIds, createVectors, readRun, paths } from "../js/compare/bdb.js";
import { compareSvg, figureOptions } from "../js/compare/figure.js";
import { nodeEnv } from "./tools/node-env.mjs";

const { document } = nodeEnv();
const meta = (run, over = {}) => ({
  run, result_name: `SYNTH result name number ${run} that is long`, performed_on: "2026-11-02", column: "A made-up column",
  target: `BP900-00${run}`, projects: ["BP900"], cultures: [`BP900-00${run}-e01`], lots: [], page: `/purification/${run}/`,
  marks: { injection: 1, elution: 20 + run }, ...over,
});
const withRuns = (n, over = {}) => Array.from({ length: n }).reduce((s, _, i) => addRun(s, meta(i + 1, over)).state, emptyCompare());
// a run's vectors as BDB holds them: 0 to 39 ml in 0.5 ml steps
const vectors = (scale = 1, cond = true) => ({
  axis: { start: 0, step: 0.5, count: 80 },
  a280: Array.from({ length: 80 }, (_, i) => i * scale),
  conductivity: cond ? Array.from({ length: 80 }, (_, i) => (i < 2 ? null : 10 + i)) : null,
});

test("each run gets the next colour of FPLC-ed's palette, and keeps it while others come and go", () => {
  let s = withRuns(3);
  assert.deepEqual(s.runs.map((r) => r.colour), RUN_COLOURS.slice(0, 3));
  s = removeRun(s, 1);
  assert.deepEqual(s.runs.map((r) => r.colour), [RUN_COLOURS[1], RUN_COLOURS[2]]);
  s = addRun(s, meta(9)).state;
  assert.equal(s.runs.at(-1).colour, RUN_COLOURS[0], "the freed colour is the next one given");
  assert.equal(new Set(s.runs.map((r) => r.colour)).size, s.runs.length);
});

test("a ninth run is refused with a plain line, and a run twice likewise; the state is unchanged", () => {
  const full = withRuns(MAX_RUNS);
  assert.equal(MAX_RUNS, 8);
  const ninth = addRun(full, meta(99));
  assert.equal(ninth.state, full);
  assert.match(ninth.error, /at most 8 runs/);
  const again = addRun(full, meta(3));
  assert.equal(again.state, full);
  assert.match(again.error, /already in the comparison/);
});

test("the legend name is what the run purified and its batch code where BDB knows one, else the result name", () => {
  assert.equal(defaultLabel(meta(1, { lots: ["AR900-001-01"] })), "BP900-001 AR900-001-01");
  assert.equal(defaultLabel(meta(1)), "BP900-001 BP900-001-e01");
  assert.equal(defaultLabel(meta(1, { cultures: [] })), "BP900-001");
  assert.equal(defaultLabel(meta(1, { target: null })), meta(1).result_name);
});

test("a typed label is kept as typed, and an empty one puts the default back", () => {
  let s = withRuns(1);
  s = setLabel(s, 1, "  Protein A  ");
  assert.equal(s.runs[0].label, "Protein A");
  assert.equal(s.runs[0].labelEdited, true);
  s = setLabel(s, 1, "");
  assert.equal(s.runs[0].label, defaultLabel(meta(1)));
  assert.equal(s.runs[0].labelEdited, false);
});

test("Align at offers a choice only when every run has its mark", () => {
  let s = withRuns(2);
  assert.deepEqual(availableAligns(s), ["run", "injection", "elution"]);
  s = addRun(s, meta(3, { marks: { injection: null, elution: 22 } })).state;
  assert.deepEqual(availableAligns(s), ["run", "elution"]);
  assert.equal(alignAvailable(s, "injection"), false);
  s = { ...s, align: "injection" };
  assert.equal(effectiveAlign(s), "run", "a choice a later run cannot honour falls back to as run");
  assert.equal(shiftOf(s, s.runs[0]), 0);
});

test("aligning shifts each run back by its own mark; a manual offset is added to that", () => {
  let s = { ...withRuns(2), align: "elution" };
  assert.equal(shiftOf(s, s.runs[0]), -21);
  assert.equal(shiftOf(s, s.runs[1]), -22);
  s = setOffset(s, 2, "1.5");
  assert.equal(shiftOf(s, s.runs[1]), -20.5);
  s = { ...s, align: "run" };
  assert.equal(shiftOf(s, s.runs[0]), 0);
  assert.equal(shiftOf(s, s.runs[1]), 1.5, "as run, the offset alone moves it");
  assert.equal(setOffset(s, 2, "abc").runs[1].offset, 0, "not a number is no offset");
});

test("the curves are the run's own vectors on the shifted axis, with a gap where BDB has none", () => {
  const s = { ...withRuns(1), align: "elution", conductivity: true };
  const data = new Map([[1, vectors()]]);
  const [a, c] = seriesOf(s, data);
  assert.equal(a.volume[0], -21);
  assert.equal(a.volume[2] - a.volume[1], 0.5);
  assert.equal(a.amplitude[10], 10);
  assert.equal(a.color, RUN_COLOURS[0]);
  assert.equal(c.color, RUN_COLOURS[0], "conductivity is in its run's colour");
  assert.deepEqual(c.dash, [10, 7]);
  assert.ok(c.lineWidth < a.lineWidth, "and thinner, so it reads as secondary");
  assert.ok(Number.isNaN(c.amplitude[0]) && c.amplitude[2] === 12);
  assert.notEqual(c.group, a.group, "conductivity has an axis of its own");
});

test("A280 only by default, one line per run; conductivity only when asked", () => {
  const s = withRuns(3);
  const data = new Map([1, 2, 3].map((id) => [id, vectors(id)]));
  assert.equal(seriesOf(s, data).length, 3);
  assert.equal(seriesOf({ ...s, conductivity: true }, data).length, 6);
  const lines = seriesOf(s, data);
  assert.equal(lines[0].group, lines[2].group, "the runs share the one A280 axis");
});

test("a run not loaded, or with no A280, draws nothing and the others still do", () => {
  const s = withRuns(3);
  const data = new Map([[1, vectors()], [3, { ...vectors(), a280: null }]]);
  assert.equal(seriesOf(s, data).length, 1);
});

test("the range is the whole of the overlaid runs, narrowed by what is typed, and a nonsense range is the whole", () => {
  const s = { ...withRuns(2), align: "elution" };
  const data = new Map([[1, vectors()], [2, vectors()]]);
  const full = fullRange(seriesOf(s, data));
  assert.deepEqual(full, [-22, 18.5]);
  assert.deepEqual(viewRange(s, full), full);
  assert.deepEqual(viewRange({ ...s, from: 0, to: 10 }, full), [0, 10]);
  assert.deepEqual(viewRange({ ...s, from: 5 }, full), [5, 18.5]);
  assert.deepEqual(viewRange({ ...s, from: 10, to: 5 }, full), full);
  assert.equal(viewRange(s, null), null);
  assert.equal(fullRange([]), null);
});

test("absorbance goes through one function before it is drawn, which today changes nothing", () => {
  const v = [1, 2, 3];
  assert.equal(yTransform(v, {}), v);
});

test("the pick of channels takes A280 and conductivity only", () => {
  const got = pickChannels({
    axis: { unit: "ml", start: 0, step: 0.5, count: 2 },
    channels: [{ kind: "uv", nm: 254, values: [9, 9] }, { kind: "uv", nm: 280, values: [1, 2] }, { kind: "conductivity", values: [3, null] }, { kind: "ph", values: [7, 7] }],
  });
  assert.deepEqual(got.a280, [1, 2]);
  assert.deepEqual(got.conductivity, [3, null]);
  assert.equal(pickChannels({ axis: null, channels: [], message: "none" }), null);
});

test("the address round trips the runs, alignment, offsets, range, conductivity and typed labels", () => {
  let s = { ...withRuns(3), align: "elution", conductivity: true, from: -2, to: 15.5 };
  s = setOffset(setOffset(s, 2, 1.5), 3, -0.25);
  s = setLabel(s, 2, "Protein A, pH 3");
  const q = toQuery(s);
  const back = fromQuery(`?x=1&${q}`);
  assert.deepEqual(back.ids, [1, 2, 3]);
  const metas = [1, 2, 3].map((i) => meta(i));
  const again = restore(back, metas);
  assert.deepEqual(again.runs.map((r) => [r.id, r.label, r.offset, r.colour]), s.runs.map((r) => [r.id, r.label, r.offset, r.colour]));
  assert.deepEqual([again.align, again.conductivity, again.from, again.to], ["elution", true, -2, 15.5]);
  assert.equal(toQuery(again), q);
});

test("an address that holds nothing, or rubbish, is no comparison; a run BDB no longer shows is dropped", () => {
  assert.equal(fromQuery(""), null);
  assert.equal(fromQuery("?compare=abc"), null);
  assert.equal(toQuery(emptyCompare()), "");
  const a = fromQuery("?compare=1,2,3,4,5,6,7,8,9,10&align=sideways&from=x");
  assert.equal(a.ids.length, MAX_RUNS);
  assert.equal(a.align, "run");
  assert.equal(a.from, null);
  assert.deepEqual(restore(fromQuery("?compare=1,2"), [meta(2)]).runs.map((r) => r.id), [2]);
});

// ------------------------------------------------------------------ BDB

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const where = { back: "/fplc/?compare=1", origin: "https://bdb.example" };

test("the run search asks BDB's runs.json with the text typed, and reads the runs checked", async () => {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push([url, init.credentials]);
    return reply(200, { runs: [meta(1), { nonsense: true }, { ...meta(2), marks: { injection: "x" } }] });
  };
  const got = await searchRuns(fetch, "/", "bp900 prot", where);
  assert.equal(asked[0][0], "/purification/runs.json?q=bp900+prot");
  assert.equal(asked[0][1], "same-origin");
  assert.deepEqual(got.runs.map((r) => r.run), [1, 2]);
  assert.deepEqual(got.runs[1].marks, { injection: null, elution: null });
  assert.equal((await runsByIds(fetch, "/", [3, 4], where)).ok, true);
  assert.equal(asked[1][0], "/purification/runs.json?ids=3%2C4");
});

test("signed out, BDB's answer becomes a sign-in link that returns here, and nothing is read", async () => {
  const got = await searchRuns(async () => reply(403, { login: "/accounts/login/?next=/fplc/" }), "/", "x", where);
  assert.equal(got.ok, false);
  assert.match(got.login, /^\/accounts\/login\//);
  assert.match(got.message, /Sign in to BDB/);
  const v = createVectors(async () => reply(403, { login: "/accounts/login/" }), "/", where);
  assert.equal((await v.load(1)).ok, false);
  assert.equal(v.cache.size, 0);
  assert.equal((await searchRuns(async () => { throw new Error("offline"); }, "/", "x", where)).ok, false);
});

test("a run's vectors are fetched once, A280 and conductivity only, and kept for the session", async () => {
  let calls = 0;
  const urls = [];
  const fetch = async (url) => {
    calls++;
    urls.push(url);
    return reply(200, { axis: { unit: "ml", start: 0, step: 0.5, count: 2 }, channels: [{ kind: "uv", nm: 280, values: [1, 2] }] });
  };
  const v = createVectors(fetch, "/", where);
  const [a, b] = await Promise.all([v.load(5), v.load(5)]);
  await v.load(5);
  assert.equal(calls, 1);
  assert.equal(urls[0], paths("/").curves(5));
  assert.match(urls[0], /\/purification\/5\/curves\.json\?kinds=uv,conductivity$/);
  assert.deepEqual(a.data.a280, [1, 2]);
  assert.equal(a.data, b.data);
});

test("a run BDB holds no chromatogram for says so in BDB's words", async () => {
  const v = createVectors(async () => reply(200, { axis: null, channels: [], message: "No chromatogram is stored for this run yet." }), "/", where);
  const got = await v.load(1);
  assert.equal(got.ok, false);
  assert.match(got.message, /No chromatogram is stored/);
  assert.equal(readRun({ run: "x" }), null);
});

// ------------------------------------------------------------------ the figure

const measure = (text, font) => text.length * parseFloat(/([\d.]+)px/.exec(font)[1]) * 0.55;

function figureFor(state, data) {
  const text = compareSvg(state, data, measure);
  return { text, doc: new DOMParser().parseFromString(text, "image/svg+xml") };
}

test("the SVG is the same drawing as the PNG: the legend names each run, one line per run, the axis says what zero is", () => {
  const s = { ...setLabel(withRuns(2), 1, "Protein A"), align: "elution" };
  const data = new Map([[1, vectors(1)], [2, vectors(2)]]);
  const { text, doc } = figureFor(s, data);
  assert.ok(text.startsWith("<svg "));
  assert.equal(doc.getElementsByTagName("parsererror").length, 0);
  const words = [...doc.getElementsByTagName("text")].map((t) => t.textContent);
  assert.ok(words.includes("Protein A"));
  assert.ok(words.includes(defaultLabel(meta(2))));
  assert.ok(words.includes("A280 (mAU)"));
  assert.ok(words.includes(ALIGNS.elution.axis));
  assert.ok(!words.some((w) => /conductivity/i.test(w)), "no second axis until asked");
  for (const colour of RUN_COLOURS.slice(0, 2)) assert.ok(text.includes(`stroke="${colour}"`), `a line in ${colour}`);
  assert.ok(!text.includes("stroke-dasharray=\"10 7\""));
});

test("with conductivity on, a second axis is named and its lines are dashed in the run's colour", () => {
  const s = { ...withRuns(2), conductivity: true };
  const data = new Map([[1, vectors(1)], [2, vectors(2)]]);
  const { text, doc } = figureFor(s, data);
  assert.ok([...doc.getElementsByTagName("text")].some((t) => t.textContent === "Conductivity (mS/cm), dashed"));
  const dashed = [...doc.getElementsByTagName("path")].filter((p) => p.getAttribute("stroke-dasharray") === "10 7");
  assert.deepEqual([...new Set(dashed.map((p) => p.getAttribute("stroke")))].sort(), RUN_COLOURS.slice(0, 2).sort());
  assert.equal([...doc.getElementsByTagName("text")].filter((t) => /^BP900-00\d/.test(t.textContent) && t.textContent.includes("e01")).length, 2, "the legend still has one entry per run");
  assert.ok(text.includes("stroke-dasharray"));
});

test("the range typed is the range drawn, and nothing drawn is no figure", () => {
  const s = { ...withRuns(1), from: 5, to: 10 };
  const data = new Map([[1, vectors()]]);
  const o = figureOptions(s, data);
  assert.deepEqual([o.xmin, o.xmax], [5, 10]);
  assert.deepEqual(o.full, [0, 39.5]);
  assert.equal(figureOptions(withRuns(1), new Map()), null);
  assert.equal(compareSvg(withRuns(1), new Map(), measure), null);
});
