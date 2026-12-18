// The method as programmed (from the export's method definition) against what ran, the summary
// table, and which phases go into the notebook block by default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "linkedom";
import { readMethod, methodTables, summaryRows, defaultTick, kindFromName, SUMMARY_COLUMNS } from "../js/method.js";
import { phaseSummary } from "../js/summary.js";
import { loadFixture } from "./helpers.mjs";

globalThis.DOMParser = DOMParser;

const tablesFor = (name, buffers) => {
  const run = loadFixture(name);
  return { run, tables: methodTables(run, phaseSummary(run), buffers) };
};
const phase = (t, name) => t.phases.find((p) => p.name === name);
const row = (rows, label) => rows.find(([l]) => l === label)?.[1];

test("Protein A: phases in method order with the editor's names and kinds", () => {
  const { tables } = tablesFor("protein-a-1ml");
  assert.equal(tables.programmed, true);
  assert.deepEqual(tables.phases.map((p) => [p.name, p.kind]), [
    ["Method Settings", "Method Settings"],
    ["Column Wash", "Column Wash"],
    ["Elution 1 pH 3.4", "Elution"],
    ["MQW wash", "Equilibration"],
    ["Column CIP", "Column CIP"],
    ["Equilibration", "Equilibration"],
  ]);
  assert.ok(tables.phases.every((p) => p.ran));
});

test("default ticks: housekeeping equilibrations off, the water wash and everything product-bearing on", () => {
  const { tables } = tablesFor("protein-a-1ml");
  assert.deepEqual(tables.phases.map((p) => p.tick), [true, true, true, true, true, false]);
  const { tables: d } = tablesFor("desalt-001");
  assert.deepEqual(d.phases.map((p) => [p.name, p.tick]), [
    ["Method Settings", true], ["Equilibration", false], ["Sample Application", true], ["Elution", true],
  ]);
});

test("tick rule by name and kind", () => {
  for (const name of ["Equilibration", "Equilibration (20mM HEPES, 150mM Nacl)", "Re-equilibration", "Equilibration 2"]) {
    assert.equal(defaultTick(name, "Equilibration"), false, name);
  }
  for (const name of ["MQW wash", "MQ Wash", "MQW", "Milli-Q rinse", "Water wash"]) {
    assert.equal(defaultTick(name, "Equilibration"), true, name);
  }
  for (const kind of ["Method Settings", "Sample Application", "Column Wash", "Elution", "Column CIP", "Something new"]) {
    assert.equal(defaultTick("x", kind), true, kind);
  }
});

test("programmed settings of a phase, with the nested block's length", () => {
  const { tables } = tablesFor("protein-a-1ml");
  const wash = phase(tables, "Column Wash").programmed;
  assert.equal(row(wash, "Wash length"), "10 CV");
  assert.equal(row(wash, "Gradient"), "0.0 %B, step");
  assert.equal(row(wash, "Flow rate"), "1.000 ml/min");
  assert.equal(row(wash, "Fractionation"), "45.0 ml each, 50 ml tubes, Next tube");
  const elution = phase(tables, "Elution 1 pH 3.4").programmed;
  assert.equal(row(elution, "Gradient"), "100.0 %B, step");
  assert.equal(row(elution, "Isocratic length"), "5 CV");
  assert.equal(row(elution, "Fractionation"), "1.0 ml each, 15 ml tubes, Next tube");
  const cip = phase(tables, "Column CIP").programmed;
  assert.equal(row(cip, "Inlet A"), "A3");
  assert.equal(cip.filter(([l]) => l === "Outlet valve").length, 1, "a setting issued twice shows once");
});

test("Method Settings lists the column, units, pressure limits, flow, inlets and wavelengths", () => {
  const { tables } = tablesFor("protein-a-1ml");
  const ms = phase(tables, "Method Settings").programmed;
  assert.deepEqual(ms.map(([l]) => l), [
    "Column", "Column volume", "Method base unit", "Flow rate unit",
    "Pressure limit, pre-column", "Pressure limit, delta-column",
    "UV 1", "UV 2", "UV 3", "UV averaging time", "Injection valve", "Column position", "pH valve",
    "Inlet A", "Inlet B", "Air sensor alarm, inlet A", "Air sensor alarm, sample inlet", "Flow rate",
  ]);
  assert.equal(row(ms, "Column"), "HiTrap MabSelect SuRe, 1 ml (0.962 ml)");
  assert.equal(row(ms, "Pressure limit, pre-column"), "0.50 MPa");
  assert.equal(row(ms, "UV 2"), "Off");
  assert.equal(row(ms, "UV 3"), "214 nm");
  assert.equal(row(ms, "Column position"), "1, down flow");
});

test("what ran sits under the programmed rows of the same phase, with buffers by inlet", () => {
  const { tables } = tablesFor("protein-a-1ml", { A1: "PBS pH 7.4", B1: "Citrate" });
  const wash = phase(tables, "Column Wash").ranRows;
  assert.equal(row(wash, "Ran: volume"), "0.00–9.66 ml (9.66 ml, 10 CV)");
  assert.equal(row(wash, "Ran: time"), "0.1–9.7 min");
  assert.equal(row(wash, "Ran: A1 (PBS pH 7.4)"), "9.66 ml (10 CV)");
  assert.equal(row(wash, "Ran: fractions"), "1.A.1 (1)");
  const el = phase(tables, "Elution 1 pH 3.4").ranRows;
  assert.equal(row(el, "Ran: B1 (Citrate)"), "4.83 ml (5 CV)");
  assert.equal(row(el, "Ran: fractions"), "3.A.1 to 3.A.5 (5)");
});

test("a variable set for the run overrides the stored default", () => {
  const run = loadFixture("protein-a-1ml");
  run.variables = run.variables.map((v) => (v.name === "Isocratic elution length" ? { ...v, value: "7.00" } : v));
  const t = methodTables(run, phaseSummary(run));
  assert.equal(row(phase(t, "Elution 1 pH 3.4").programmed, "Isocratic length"), "7 CV");
  const method = readMethod(run.methodXml, run.variables);
  assert.equal(method.baseUnit, "CV");
  assert.equal(method.technique, "Affinity");
});

test("summary table has her columns and the ticked phases, Method Settings left to its own table", () => {
  const { tables } = tablesFor("protein-a-1ml");
  assert.deepEqual(SUMMARY_COLUMNS, ["Method phase", "Column position", "Volume (CV)", "Flow rate (mL/min)", "Inlet/Buffer", "Outlet/Destination"]);
  assert.deepEqual(summaryRows(tables), [
    ["1. Column Wash", "1", "10", "1", "A1", "Fraction collector"],
    ["2. Elution 1 pH 3.4", "1", "5", "1", "B1", "Fraction collector"],
    ["3. MQW wash", "1", "5", "1", "A2", "Waste"],
    ["4. Column CIP", "1", "3", "1", "A3", "Waste"],
  ]);
  phase(tables, "Equilibration").tick = true;
  assert.equal(summaryRows(tables).length, 5);
});

test("desalting: sample pump settings, the scouted sample inlet left to the run log, and the summary", () => {
  const { tables } = tablesFor("desalt-001", { A1: "PBS" });
  const app = phase(tables, "Sample Application");
  assert.equal(row(app.programmed, "Sample inlet"), undefined, "a scouting variable's stored default is not shown");
  assert.equal(row(app.programmed, "Injection valve"), "Sample pump waste");
  assert.equal(row(app.programmed, "Sample flow rate"), "10.000 ml/min");
  assert.ok(app.ranRows.some(([l, v]) => l === "Ran: S4" && /1\.07 ml primed to waste/.test(v)));
  assert.ok(app.ranRows.some(([l, v]) => l === "Ran: note" && /max 12\.00 ml; air detected/.test(v)));
  assert.equal(row(phase(tables, "Elution").programmed, "Peak fractionation"), "50 ml tubes, up to 45.0 ml per tube, Next tube");
  assert.deepEqual(summaryRows(tables), [
    ["1. Sample Application", "2", "max sample 12 ml", "10", "A1 (PBS) + S4", "Waste"],
    ["2. Elution", "2", "1.5", "10", "A1 (PBS)", "Fraction collector"],
  ]);
});

test("a programmed phase that did not run is listed, unticked, with no ran rows", () => {
  const run = loadFixture("protein-a-1ml");
  const summary = phaseSummary(run);
  summary.phases.pop();
  const t = methodTables(run, summary);
  const last = t.phases.at(-1);
  assert.equal(last.name, "Equilibration");
  assert.deepEqual([last.ran, last.tick, last.ranRows], [false, false, []]);
});

test("an export without a method definition falls back to the run log", () => {
  const { tables } = tablesFor("protein-a");
  assert.equal(tables.programmed, false);
  assert.deepEqual(tables.phases.map((p) => [p.name, p.kind, p.tick]), [
    ["Method Settings", "Method Settings", true],
    ["Column Wash", "Column Wash", true],
    ["Elution 1 pH 3.4", "Elution", true],
    ["MQW wash", "Equilibration", true],
    ["Column CIP", "Column CIP", true],
    ["Equilibration", "Equilibration", false],
  ]);
  assert.deepEqual(phase(tables, "Column CIP").programmed, []);
  assert.ok(phase(tables, "Column Wash").ranRows.length > 0);
  assert.equal(kindFromName("Sample Application"), "Sample Application");
});
