// Turn a UNICORN result export into an anonymised test fixture for tests/.
//
//   npm run fixture -- path/to/Result.zip tests/fixtures/name.json [--redact "name"]...
//
// Keeps only what the page reads: the run log, fraction events, the Sample flow and UV curves
// (and the UV cell path length), the run's end volume and column volume, the run variables and
// the method's blocks. Names, result folders, the computer, sample marks, batch IDs and the
// method's scouting runs are replaced or dropped, and the script refuses to write if any
// --redact string survives. Check the output before committing: the repo is public.
import { readFile, writeFile } from "node:fs/promises";
import { DOMParser } from "linkedom";

// vendor/jszip.min.js is a browser (UMD) build; give it a CommonJS module to fill in.
const jszip = { exports: {} };
new Function("module", "exports", await readFile(new URL("../../vendor/jszip.min.js", import.meta.url), "utf8"))(jszip, jszip.exports);
globalThis.DOMParser = DOMParser;
globalThis.JSZip = jszip.exports;
const { findResults, UnicornResult } = await import("../../js/unicorn.js");

// Sample flow, every UV trace that is switched on, and the UV cell path length.
const keepCurve = (name) => name === "Sample flow" || name === "UV cell path length" || (/^UV \d_\d+$/.test(name) && !/_0$/.test(name));

const REDACTIONS = [
  [/Result: .*? User /, "Result: /RESULTS/redacted User "],
  [/\bat computer \S+/, "at computer REDACTED"],
  [/^Set mark ".*?"/, 'Set mark "SAMPLE"'],
  [/^Batch ID: \S+/, "Batch ID: redacted"],
];

function anonymise(text) {
  return REDACTIONS.reduce((t, [re, to]) => t.replace(re, to), text);
}

const args = process.argv.slice(2);
const redact = [];
for (let i = args.indexOf("--redact"); i !== -1; i = args.indexOf("--redact")) {
  redact.push(args[i + 1]);
  args.splice(i, 2);
}
const [zipPath, outPath] = args;
if (!zipPath || !outPath) {
  console.error('usage: npm run fixture -- RESULT.zip OUT.json [--redact "name"]...');
  process.exit(2);
}

const [found] = await findResults(await readFile(zipPath), zipPath.split("/").pop());
if (!found) throw new Error(`No UNICORN result in ${zipPath}`);
const run = await UnicornResult.open(found.zip, found.name);

const end = Math.max(...run.curves.map((c) => c.volume[c.volume.length - 1]));
// No measured values leave the lab: every trace is replaced by a synthetic one on the same volume grid.
// UV: a flat baseline plus a smooth peak in each phase whose real 280 nm trace had one (the peak's
// position is taken from the run, its height and width are made up). Sample flow: a step at the
// pumped set-point (the median of the positive values) wherever the real flow was on. Path length: 0.2 cm.
const phaseSpans = run.phases.map((p, i) => ({ from: p.volume, to: run.phases[i + 1]?.volume ?? end, name: p.name }))
  .filter((p) => p.to - p.from > 0.05 && !/method settings/i.test(p.name));
const uv280 = run.curves.find((c) => c.name === "UV 1_280");
const peaks = [];
for (const span of phaseSpans) {
  let at = -1;
  for (let i = 0; uv280 && i < uv280.volume.length; i++) {
    const v = uv280.volume[i];
    if (v >= span.from && v < span.to && (at < 0 || uv280.amplitude[i] > uv280.amplitude[at])) at = i;
  }
  if (at >= 0 && uv280.amplitude[at] > 20) peaks.push({ centre: uv280.volume[at], sigma: Math.min(0.1 * (span.to - span.from), 2.5) });
}
const round3 = (v) => Math.round(v * 1000) / 1000;
function synthetic(c) {
  const grid = [...c.volume];
  let amplitude;
  if (/^UV \d_\d+$/.test(c.name)) {
    const height = c.name === "UV 1_280" ? 600 : 1800;
    amplitude = grid.map((v) => round3(0.5 + peaks.reduce((sum, p) => sum + height * Math.exp(-(((v - p.centre) / p.sigma) ** 2) / 2), 0)));
  } else if (c.name === "Sample flow") {
    const on = [...c.amplitude].filter((a) => a > 0).sort((x, y) => x - y);
    const setPoint = on.length ? Math.round(on[Math.floor(on.length / 2)] * 10) / 10 : 0;
    amplitude = [...c.amplitude].map((a) => (a > 0 ? setPoint : 0));
  } else {
    amplitude = grid.map(() => 0.2);
  }
  return { name: c.name, unit: c.unit, timeStep: c.timeStep, timeStart: c.timeStart, volume: grid, amplitude };
}
const curves = run.curves.filter((c) => keepCurve(c.name)).map(synthetic);
// The run's last recorded volume, which the other curves would otherwise supply.
curves.push({ name: "_end", unit: "", timeStep: null, timeStart: null, volume: [0, end], amplitude: [0, 0] });

// The method without its scouting runs (they hold sample names) or dialog data (SOAP blobs).
function prunedMethod(xml) {
  if (!xml) return "";
  const head = (tag) => xml.match(new RegExp(`<${tag}>[^<]*</${tag}>`))?.[0] ?? "";
  const blocks = xml.match(/<Blocks>[\s\S]*<\/Blocks>/)?.[0] ?? "";
  // Which variables are scouting variables (the reader leaves their stored defaults out).
  const scouting = [...xml.matchAll(/<Variable><VariableName>([^<]*)<\/VariableName><IsVisibleInDetailsOnly>[^<]*<\/IsVisibleInDetailsOnly><IsScoutingVariable>true</g)]
    .map((m) => `<Variable><VariableName>${m[1]}</VariableName><IsScoutingVariable>true</IsScoutingVariable></Variable>`);
  const body = ["Description", "SystemName", "TechniqueName", "NormalVolumeUnit", "NormalFlowUnit"].map(head).join("")
    + `<Variables>${scouting.join("")}</Variables>` + blocks;
  return `<Method FormatVersion="8">${body.replace(/<ConfigurationProperties>[\s\S]*?<\/ConfigurationProperties>/g, "")}</Method>`;
}

const fixture = {
  source: "UNICORN result export, anonymised by tests/tools/make-fixture.mjs. Traces (UV, sample flow, path length) are synthetic: generated on the run's volume grid, not measured.",
  info: {
    Name: "XP000 example result 001",
    SystemName: run.info.SystemName ?? "",
    FolderPath: "/DefaultHome/RESULTS/User",
    UNICORNVersion: run.info.UNICORNVersion ?? "",
    MethodStartTime: "2026-01-01T09:00:00.000",
    ColumnVolume: run.info.ColumnVolume ?? null,
    ColumnInformation: run.info.ColumnInformation ?? "",
  },
  runLog: run.runLog.map((e) => ({ ...e, text: anonymise(e.text) })),
  fractions: run.fractions,
  curves,
  variables: run.variables.map((v) => (/sample.?id/i.test(v.name) ? { ...v, value: "SAMPLE" } : v)),
  methodXml: prunedMethod(run.methodXml),
};

const json = JSON.stringify(fixture);
const leaks = redact.filter((s) => json.toLowerCase().includes(s.toLowerCase()));
if (leaks.length) {
  console.error(`Not written: still contains ${leaks.map((s) => JSON.stringify(s)).join(", ")}`);
  process.exit(1);
}
await writeFile(outPath, json);
console.log(`Wrote ${outPath} (${(json.length / 1024).toFixed(0)} kB, ${fixture.runLog.length} log entries)`);
