// A UNICORN result export (.zip) made from a test fixture, for tests that need a whole export:
// Result.xml, one Chrom.1.Xml, each curve's points in a zip of its own in UNICORN's binary
// format, the run log and fractions as event curves, and the method as MethodData. Everything
// in it comes from the synthetic fixture plus the made-up name, BatchId and start given.
import { nodeEnv } from "./node-env.mjs";
import { loadFixture } from "../helpers.mjs";

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const HEADER = [0x00, 0x01, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0x01, 0, 0, 0, 0, 0, 0, 0];

/** A float64 array as a BinaryFormatter ArraySinglePrimitive record. */
function primitiveArray(values) {
  const buf = new Uint8Array(HEADER.length + 10 + values.length * 8);
  buf.set(HEADER);
  const dv = new DataView(buf.buffer);
  buf[HEADER.length] = 0x0f;
  dv.setInt32(HEADER.length + 1, 1, true);
  dv.setInt32(HEADER.length + 5, values.length, true);
  buf[HEADER.length + 9] = 6;
  values.forEach((v, i) => dv.setFloat64(HEADER.length + 10 + i * 8, v, true));
  return buf;
}

/** A string as a BinaryFormatter BinaryObjectString record. */
function objectString(text) {
  const utf8 = new TextEncoder().encode(text);
  const len = [];
  let n = utf8.length;
  do {
    len.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
    n >>= 7;
  } while (n);
  const buf = new Uint8Array(HEADER.length + 5 + len.length + utf8.length);
  buf.set(HEADER);
  buf[HEADER.length] = 0x06;
  buf.set(len, HEADER.length + 5);
  buf.set(utf8, HEADER.length + 5 + len.length);
  return buf;
}

const b64 = (text) => Buffer.from(text, "utf8").toString("base64");

/**
 * The fixture `name` as an export's bytes. `run` gives { name, batchId, start }; a null leaves
 * that out of the export.
 */
export async function syntheticExport(fixture, { name = "SYNTH run 001", batchId = "{00000000-0000-4000-8000-00000000A001}", start = "2026-01-01T09:00:00.000+10:00" } = {}) {
  const { JSZip } = nodeEnv();
  const r = loadFixture(fixture);
  const zip = new JSZip();
  const runInfo = r.info.ColumnInformation
    ? `<ResultRunInformation RunInformationType="ColumnInformation"><RunInformation>${b64(r.info.ColumnInformation)}</RunInformation></ResultRunInformation>`
    : "";
  const vars = (r.variables ?? []).map((v) =>
    `<ResultSearchCriteria><Name>VariableValue</Name><Keyword1>${xml(v.name)}</Keyword1><Keyword2>${xml(v.value)}</Keyword2><Keyword3>${xml(v.unit)}</Keyword3></ResultSearchCriteria>`).join("");
  zip.file("Result.xml", `<?xml version="1.0" encoding="utf-8"?><Result UNICORNVersion="${xml(r.info.UNICORNVersion ?? "7.12.0.2623")}">`
    + (name != null ? `<Name>${xml(name)}</Name>` : "")
    + (batchId != null ? `<BatchId>${xml(batchId)}</BatchId>` : "")
    + `<SystemName>${xml(r.info.SystemName ?? "A made-up system")}</SystemName>${runInfo}${vars}</Result>`);
  const curves = r.curves.filter((c) => c.name !== "_end");
  const curveXml = [];
  for (const [i, c] of curves.entries()) {
    const points = new JSZip();
    points.file("CoordinateData.Amplitudes", primitiveArray(Array.from(c.amplitude)));
    points.file("CoordinateData.Volumes", primitiveArray(Array.from(c.volume)));
    const file = `CurvePoint_${i + 1}`;
    zip.file(file, await points.generateAsync({ type: "uint8array" }));
    curveXml.push(`<Curve CurveDataType="${xml(c.dataType ?? "UV")}"><Name>${xml(c.name)}</Name><AmplitudeUnit>${xml(c.unit ?? "")}</AmplitudeUnit>`
      + `<CurveNumber>${i + 1}</CurveNumber><AmplitudePrecision>${c.precision ?? 3}</AmplitudePrecision>`
      + `<CurvePoints><CurvePoint><BinaryCurvePointsFileName>${file}</BinaryCurvePointsFileName></CurvePoint></CurvePoints></Curve>`);
  }
  const events = (label, list) => `<EventCurve EventCurveType="${label}"><Name>${label}</Name><Events>`
    + list.map((e) => `<Event><EventVolume>${e.volume}</EventVolume><EventTime>${e.time}</EventTime><EventText>${xml(e.text)}</EventText></Event>`).join("")
    + "</Events></EventCurve>";
  zip.file("Chrom.1.Xml", `<?xml version="1.0" encoding="utf-8"?><Chromatogram>`
    + (start != null ? `<MethodStartTime>${xml(start)}</MethodStartTime>` : "")
    + `<Curves>${curveXml.join("")}</Curves><EventCurves>${events("Run Log", r.runLog)}${events("Fraction", r.fractions)}</EventCurves></Chromatogram>`);
  if (r.methodXml) {
    const method = new JSZip();
    method.file("Xml", objectString(r.methodXml));
    zip.file("MethodData", await method.generateAsync({ type: "uint8array" }));
  }
  return zip.generateAsync({ type: "uint8array" });
}
