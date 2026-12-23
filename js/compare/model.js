// Compare mode's data handling, with no page in it: which runs are chosen, the colour and label
// each has, how each is shifted along the volume axis, the range shown, and what goes into the
// page address. The curves themselves are BDB's (js/compare/bdb.js); the drawing is plot.js's.
import { RUN_COLOURS } from "../plot.js";

/** The most runs one comparison holds: one colour each. */
export const MAX_RUNS = RUN_COLOURS.length;

/** What zero on the volume axis is, by the choice of "Align at". */
export const ALIGNS = {
  run: { name: "as run", axis: "Volume (ml), as run" },
  injection: { name: "injection", axis: "Volume from injection (ml)" },
  elution: { name: "start of elution", axis: "Volume from start of elution (ml)" },
};

export const emptyCompare = () => ({ runs: [], conductivity: false, align: "run", from: null, to: null });

const finite = (v) => typeof v === "number" && Number.isFinite(v);

/** The colour not in use that comes first in the palette; a run keeps its colour while others come and go. */
function freeColour(runs) {
  const used = new Set(runs.map((r) => r.colour));
  return RUN_COLOURS.find((c) => !used.has(c)) ?? null;
}

/**
 * What a legend says by default: what the run purified and its batch code where BDB knows it,
 * else the result name.
 */
export function defaultLabel(meta) {
  const batch = meta.lots?.[0] ?? meta.cultures?.[0] ?? null;
  if (meta.target) return batch ? `${meta.target} ${batch}` : meta.target;
  return meta.result_name || `Run ${meta.run}`;
}

/** The run added: { state, error }. A run already there, or a ninth, is refused with a plain line. */
export function addRun(state, meta, extra = {}) {
  if (state.runs.some((r) => r.id === meta.run)) return { state, error: `${meta.result_name || `Run ${meta.run}`} is already in the comparison.` };
  if (state.runs.length >= MAX_RUNS) return { state, error: `A comparison holds at most ${MAX_RUNS} runs. Take one off to add another.` };
  const run = {
    id: meta.run, meta, colour: freeColour(state.runs),
    label: extra.label ?? defaultLabel(meta), labelEdited: extra.label != null,
    offset: finite(extra.offset) ? extra.offset : 0,
  };
  return { state: { ...state, runs: [...state.runs, run] }, error: null };
}

export function removeRun(state, id) {
  return { ...state, runs: state.runs.filter((r) => r.id !== id) };
}

const mapRun = (state, id, patch) => ({ ...state, runs: state.runs.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

/** A label typed; empty puts the default back. */
export function setLabel(state, id, text) {
  const run = state.runs.find((r) => r.id === id);
  if (!run) return state;
  const t = text.trim();
  return mapRun(state, id, t ? { label: t, labelEdited: t !== defaultLabel(run.meta) } : { label: defaultLabel(run.meta), labelEdited: false });
}

/** A manual offset in mL typed; anything that is not a number is no offset. */
export function setOffset(state, id, value) {
  const v = typeof value === "string" ? (value.trim() === "" ? 0 : Number(value)) : value;
  return mapRun(state, id, { offset: finite(v) ? v : 0 });
}

/** The mark of a run for a choice of "Align at": its volume on its own axis, or null. */
export const markOf = (run, align) => (align === "run" ? 0 : run.meta.marks?.[align] ?? null);

/** Whether every chosen run has the mark an "Align at" choice needs ("as run" needs none). */
export function alignAvailable(state, align) {
  return state.runs.every((r) => finite(markOf(r, align)));
}

/** The choices that can be made now. */
export const availableAligns = (state) => Object.keys(ALIGNS).filter((a) => alignAvailable(state, a));

/** The align actually in force: the choice, or "as run" where a run has been added that lacks its mark. */
export const effectiveAlign = (state) => (alignAvailable(state, state.align) ? state.align : "run");

/** How far a run is moved along the volume axis, in mL: back by its mark, then by the offset typed. */
export function shiftOf(state, run) {
  return -(markOf(run, effectiveAlign(state)) ?? 0) + run.offset;
}

/**
 * The one place absorbance is transformed before it is drawn. Today it returns the values as they
 * are; a "normalise" option is a function of one run's values applied here, and nowhere else.
 */
export function yTransform(values /* , run */) {
  return values;
}

/** A BDB channel (values, null where there are none) as the Float64Arrays plot.js draws; NaN where null. */
function curveOf(axis, values, shift) {
  const n = values.length;
  const volume = new Float64Array(n);
  const amplitude = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    volume[i] = axis.start + i * axis.step + shift;
    amplitude[i] = values[i] == null ? NaN : values[i];
  }
  return { volume, amplitude };
}

/** The A280 and conductivity vectors of a run as BDB held them: { axis, a280, conductivity }. */
export function pickChannels(body) {
  const ok = body && body.axis && finite(body.axis.start) && finite(body.axis.step) && Array.isArray(body.channels);
  if (!ok) return null;
  const by = (f) => body.channels.find(f)?.values ?? null;
  return {
    axis: { start: body.axis.start, step: body.axis.step, count: body.axis.count },
    a280: by((c) => c.kind === "uv" && c.nm === 280),
    conductivity: by((c) => c.kind === "conductivity"),
  };
}

/**
 * The curves plot.js draws: per run A280 (solid) and, when on, conductivity (thin and dashed, in the
 * same colour) on a second axis. `data` maps run id to pickChannels(...); a run not loaded yet, or
 * with no A280, draws nothing.
 */
export function seriesOf(state, data) {
  const a280 = {}; // the group each kind of curve shares an axis by
  const cond = {};
  const first = [];
  const second = [];
  for (const run of state.runs) {
    const d = data.get(run.id);
    if (!d) continue;
    const shift = shiftOf(state, run);
    if (d.a280) {
      const c = curveOf(d.axis, yTransform(d.a280, run), shift);
      first.push({ name: `A280 ${run.id}`, unit: "mAU", ...c, color: run.colour, label: run.label, group: a280, groupLabel: "A280 (mAU)", lineWidth: 2.5 });
    }
    if (state.conductivity && d.conductivity) {
      const c = curveOf(d.axis, d.conductivity, shift);
      second.push({ name: `Cond ${run.id}`, unit: "mS/cm", ...c, color: run.colour, label: run.label, noLegend: true, group: cond, groupLabel: "Conductivity (mS/cm), dashed", dash: [10, 7], lineWidth: 1.5 });
    }
  }
  return [...first, ...second];
}

/** The volumes the curves cover together, or null with nothing to draw. */
export function fullRange(series) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of series) {
    for (let i = 0; i < c.volume.length; i++) {
      if (Number.isNaN(c.amplitude[i])) continue;
      if (c.volume[i] < lo) lo = c.volume[i];
      if (c.volume[i] > hi) hi = c.volume[i];
    }
  }
  return Number.isFinite(lo) && hi > lo ? [lo, hi] : null;
}

/** The range drawn: the from and to typed (a missing one is the end of the whole), else the whole. */
export function viewRange(state, full) {
  if (!full) return null;
  const a = finite(state.from) ? state.from : full[0];
  const b = finite(state.to) ? state.to : full[1];
  return b > a ? [a, b] : full;
}

/** What the figure's file is called. */
export const fileBase = (state) => `compare_${state.runs.map((r) => r.id).join("-") || "none"}`;

// ------------------------------------------------------------------ the page address

/** The query that holds the comparison: run ids, alignment, offsets, range, conductivity and labels typed. */
export function toQuery(state) {
  if (!state.runs.length) return "";
  const q = new URLSearchParams();
  q.set("compare", state.runs.map((r) => r.id).join(","));
  if (state.align !== "run") q.set("align", state.align);
  if (state.runs.some((r) => r.offset)) q.set("offset", state.runs.map((r) => r.offset).join(","));
  if (finite(state.from)) q.set("from", String(state.from));
  if (finite(state.to)) q.set("to", String(state.to));
  if (state.conductivity) q.set("cond", "1");
  for (const r of state.runs) if (r.labelEdited) q.append("label", `${r.id}:${r.label}`);
  return q.toString();
}

/** A comparison read back from a query: { ids, align, offsets, from, to, conductivity, labels }, or null with none in it. */
export function fromQuery(search) {
  const q = new URLSearchParams(search);
  const ids = (q.get("compare") ?? "").split(",").filter((x) => /^\d+$/.test(x)).map(Number).slice(0, MAX_RUNS);
  if (!ids.length) return null;
  const n = (k) => (q.has(k) && finite(Number(q.get(k))) && q.get(k).trim() !== "" ? Number(q.get(k)) : null);
  const offsets = (q.get("offset") ?? "").split(",").map((x) => (x.trim() !== "" && finite(Number(x)) ? Number(x) : 0));
  const labels = {};
  for (const l of q.getAll("label")) {
    const at = l.indexOf(":");
    if (at > 0 && /^\d+$/.test(l.slice(0, at))) labels[Number(l.slice(0, at))] = l.slice(at + 1);
  }
  const align = q.get("align");
  return {
    ids, align: Object.hasOwn(ALIGNS, align) ? align : "run",
    offsets: Object.fromEntries(ids.map((id, i) => [id, offsets[i] ?? 0])),
    from: n("from"), to: n("to"), conductivity: q.get("cond") === "1", labels,
  };
}

/** The state a query describes, given the listing BDB returned for its ids (runs it no longer shows are dropped). */
export function restore(address, metas) {
  let state = { ...emptyCompare(), align: address.align, from: address.from, to: address.to, conductivity: address.conductivity };
  const byId = new Map(metas.map((m) => [m.run, m]));
  for (const id of address.ids) {
    const meta = byId.get(id);
    if (!meta) continue;
    state = addRun(state, meta, { label: address.labels[id], offset: address.offsets[id] }).state;
  }
  return state;
}
