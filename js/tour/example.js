// The example run the tour loads when no run is on the page: a made-up affinity purification,
// drawn in code (a flat baseline and a smooth peak in each phase; nothing here was measured).
// It has the shape of a read export (UnicornResult), so the page treats it as any other run.

import { afterLoad } from "../workbench.js";
import { stateForRun } from "../ui/model.js";

const STEP = 0.02; // ml between points

/** A Gaussian of the given height, centred at `at` ml, `sigma` ml wide. */
const peak = (v, at, sigma, height) => height * Math.exp(-(((v - at) / sigma) ** 2) / 2);

const round3 = (x) => Math.round(x * 1000) / 1000;

/** The example run: 1 ml column, equilibration, load, wash, elution with fractions, a second wavelength. */
export function exampleRun() {
  const end = 50;
  const grid = Array.from({ length: Math.round(end / STEP) + 1 }, (_, i) => round3(i * STEP));
  // phases: [name, start ml, inlet A, inlet B, %B]
  const phases = [
    ["Equilibration", 0.0, 5],
    ["Sample Application", 5.0, 25],
    ["Column Wash", 25.0, 35],
    ["Elution", 35.0, 50],
  ];
  const uv280 = grid.map((v) => round3(
    2 + (v >= 5 && v < 25 ? 18 : 0) // sample passing the column
    + peak(v, 6.5, 1.2, 250) * (v < 25 ? 1 : 0) // flow-through
    + peak(v, 41, 1.6, 720)
    + peak(v, 29, 1.0, 14),
  ));
  const uv214 = grid.map((v) => round3(6 + peak(v, 6.5, 1.4, 900) * (v < 25 ? 1 : 0) + peak(v, 41, 1.8, 2100) + peak(v, 29, 1.2, 70)));
  const cond = grid.map((v) => round3(v < 5 ? 14 : v < 25 ? 16 : v < 35 ? 14.5 : 3.5 + 8 * (1 - Math.exp(-(v - 35) / 0.8))));
  const concB = grid.map((v) => (v >= 35 ? 100 : 0));
  const curve = (name, unit, amplitude, dataType) => ({
    name, unit, dataType, volume: Float64Array.from(grid), amplitude: Float64Array.from(amplitude), precision: 3, timeStep: null, timeStart: null,
  });
  const log = [];
  const entry = (volume, text) => log.push({ volume, time: round3(volume), text });
  entry(0, "Method Run 01/01/2026 9:00:00 AM +10:00 Method: Example affinity purification Result: Example is in control");
  entry(0, "Base CV, Vc=1.000 {ml}, 1 ml affinity column");
  entry(0, "Phase Method Settings (Issued) (Processing) (Completed)");
  entry(0, "Wavelength 280 {nm} Off {nm} 214 {nm} (Issued) (Processing)");
  entry(0, "Inlet A A1 (Issued) (Processing)");
  entry(0, "Inlet B B1 (Issued) (Processing)");
  entry(0, "System flow 1.000 {ml/min} Pre column pressure (Issued) (Processing)");
  for (const [name, start] of phases) {
    entry(start, `Phase ${name} (Issued) (Processing) (Completed)`);
    entry(start, "Inlet A A1 (Issued) (Processing)");
    if (name === "Sample Application") entry(start, "Sample inlet S1 (Issued) (Processing)");
    if (name === "Elution") {
      entry(start, "Inlet B B1 (Issued) (Processing)");
      entry(start, "Gradient 100.0 {%B} 0.00 {CV} (Issued) (Processing)");
      entry(start, "Fractionation Volume 12 tubes 1.0 {ml} Next tube (Issued) (Processing)");
    } else {
      entry(start, "Gradient 0.0 {%B} 0.00 {CV} (Issued) (Processing)");
    }
    entry(start, "System flow 1.000 {ml/min} Pre column pressure (Issued) (Processing)");
  }
  const fractions = [{ volume: 0, time: 0, text: "Waste(Frac)" }];
  for (let i = 0; i < 12; i++) fractions.push({ volume: 36 + i, time: round3(36 + i), text: `1.A.${i + 1}` });
  fractions.push({ volume: 48, time: 48, text: "Waste(Frac)" });
  return {
    source: "Made up for the guided tour; nothing in it was measured.",
    name: "Example run",
    info: {
      Name: "Example run (for the tour)",
      SystemName: "Example system",
      MethodStartTime: "2026-01-01T09:00:00.000",
      ColumnVolume: 1,
      ColumnInformation: "1 ml affinity column",
      UNICORNVersion: "7.12",
    },
    runLog: log,
    fractions,
    curves: [
      curve("UV 1_280", "mAU", uv280, "UV"),
      curve("Cond", "mS/cm", cond, "Conductivity"),
      curve("Conc B", "%", concB, "Concentration"),
      curve("UV 3_214", "mAU", uv214, "UV"),
      { ...curve("UV cell path length", "cm", grid.map(() => 0.2)), },
    ],
    variables: [
      { name: "Column volume", value: "1.0", unit: "ml" },
      { name: "Flow rate", value: "1.0", unit: "ml/min" },
    ],
    methodXml: "",
    phases: phases.map(([name, start]) => ({ volume: start, time: start, name })),
  };
}

/**
 * The page's state with the example run loaded, for a page with none. It has no export to send and
 * is marked, so that nothing on the page saves or shares it.
 */
export function withExample(s) {
  const run = exampleRun();
  return {
    ...afterLoad({ ...stateForRun(s, run), found: [], fileName: "Example run", runIndex: 0, exportFile: null, step: null }),
    section: "run", // the tour's next step is the run; the page's own scroll to the overview is not wanted
    example: true,
  };
}
