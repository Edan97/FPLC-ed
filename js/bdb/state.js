// What FPLC-ed needs to reopen a run as the person left it: the choices made on the page, not
// what is derived from the export (that is read again from the export on reopening). BDB keeps
// it as posted and hands it back with `reading.json`, so it carries a version, and an older
// state is read field by field: whatever it lacks takes the page's default.
//
// Phases and fractions are named, not numbered, so a state still fits the run if FPLC-ed comes
// to list them differently.
import { READER } from "../version.js";
import { ROLES } from "./reading.js";
import { BASELINES } from "../areas.js";

/** Bumped when the shape changes; parseState reads every version up to this one. */
export const STATE_VERSION = 1;

const LAYOUTS = ["overlay", "stacked"];
const PRESET = /^(whole|auto|custom|phase:\d+)$/;

/** The page's choices as a state document. `tables` and `fractions` give the names. */
export function exportState(s, { tables, fractions }) {
  const phases = tables.phases.map((p, i) => ({ name: p.name, tick: !!p.tick, set: i in s.ticks }));
  const fractionsOut = fractions.map((f) => ({
    name: f.name,
    kept: !!f.kept,
    set: f.index in s.kept,
    role: s.roles?.[f.index] ?? null,
  }));
  const view = (v) => ({ curves: [...v.curves], preset: v.preset, range: [...v.range] });
  return {
    version: STATE_VERSION,
    saved_by: { ...READER },
    run: { result_name: s.run.info?.Name || s.run.name, batch_id: s.run.info?.BatchId ?? null },
    phases,
    fractions: fractionsOut,
    baseline: s.baseline,
    path_cm: s.pathCm,
    buffers: { ...s.form.buffers },
    handling: s.form.handling,
    words: { ...s.form.values },
    overview: view(s.overview),
    focus: view(s.focus),
    style: { ...s.style },
    target: s.target ? { id: s.target.id, name: s.target.name } : null,
  };
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v : null);
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const range = (r) => (Array.isArray(r) && r.length === 2 && r.every(finite) && r[0] < r[1] ? [r[0], r[1]] : null);

function readView(v) {
  if (!isObj(v)) return null;
  const out = {};
  if (Array.isArray(v.curves)) out.curves = v.curves.filter((c) => typeof c === "string");
  if (typeof v.preset === "string" && PRESET.test(v.preset)) out.preset = v.preset;
  const r = range(v.range);
  if (r) out.range = r;
  return out;
}

/**
 * A state document as the page can use it, whatever version wrote it. Returns
 * { ok: true, state, notes } with only the fields that could be read, or { ok: false, message }.
 * A state from a later FPLC-ed is read as far as it goes, with a note.
 */
export function parseState(raw) {
  if (!isObj(raw)) return { ok: false, message: "The saved state is not one FPLC-ed can read." };
  const notes = [];
  const version = Number.isInteger(raw.version) ? raw.version : 0;
  if (version > STATE_VERSION) notes.push("Saved by a later FPLC-ed: some choices may not be restored.");
  const st = {};
  if (Array.isArray(raw.phases)) {
    st.phases = raw.phases.filter(isObj).map((p) => ({ name: str(p.name), tick: !!p.tick, set: p.set !== false }))
      .filter((p) => p.name);
  }
  if (Array.isArray(raw.fractions)) {
    st.fractions = raw.fractions.filter(isObj).map((f) => ({
      name: str(f.name), kept: !!f.kept, set: f.set !== false, role: ROLES.includes(f.role) ? f.role : null,
    })).filter((f) => f.name);
  }
  if (raw.baseline in BASELINES) st.baseline = raw.baseline;
  if (finite(raw.path_cm) && raw.path_cm > 0) st.pathCm = raw.path_cm;
  if (isObj(raw.buffers)) {
    st.buffers = Object.fromEntries(Object.entries(raw.buffers).filter(([, v]) => typeof v === "string"));
  }
  if (typeof raw.handling === "string") st.handling = raw.handling;
  if (isObj(raw.words)) {
    st.words = Object.fromEntries(Object.entries(raw.words).filter(([, v]) => typeof v === "string"));
  }
  for (const key of ["overview", "focus"]) {
    const v = readView(raw[key]);
    if (v) st[key] = v;
  }
  if (isObj(raw.style)) {
    const s = raw.style;
    st.style = {};
    if (LAYOUTS.includes(s.layout)) st.style.layout = s.layout;
    for (const k of ["showPhases", "showFractions", "subtitle"]) if (typeof s[k] === "boolean") st.style[k] = s[k];
    if (typeof s.title === "string") st.style.title = s.title;
    if (typeof s.size === "string" && /^\d+x\d+$/.test(s.size)) st.style.size = s.size;
  }
  if (isObj(raw.target) && Number.isInteger(raw.target.id) && typeof raw.target.name === "string") {
    st.target = { id: raw.target.id, name: raw.target.name };
  }
  if (isObj(raw.run)) st.run = { result_name: str(raw.run.result_name), batch_id: str(raw.run.batch_id) };
  return { ok: true, state: st, notes };
}

/**
 * The page's state with a parsed state laid over it. `tables` and `fractions` are those of the
 * run as opened (before the state), to find phases and fractions by name. Names the run does
 * not have are listed in notes.
 */
export function applyState(s, st, { tables, fractions }) {
  const notes = [];
  const next = { ...s };
  if (st.phases) {
    const ticks = {};
    const used = new Set();
    for (const p of st.phases) {
      if (!p.set) continue;
      const i = tables.phases.findIndex((q, j) => !used.has(j) && q.name === p.name);
      if (i === -1) notes.push(`The phase ${p.name} is not in this run.`);
      else {
        used.add(i);
        ticks[i] = p.tick;
      }
    }
    next.ticks = ticks;
  }
  if (st.fractions) {
    const index = new Map(fractions.map((f, i) => [f.name, i]));
    const kept = {};
    const roles = {};
    for (const f of st.fractions) {
      const i = index.get(f.name);
      if (i === undefined) {
        notes.push(`The fraction ${f.name} is not in this run.`);
        continue;
      }
      if (f.set) kept[i] = f.kept;
      if (f.role) roles[i] = f.role;
    }
    next.kept = kept;
    next.roles = roles;
  }
  if (st.baseline) next.baseline = st.baseline;
  if (st.pathCm) next.pathCm = st.pathCm;
  if (st.buffers || st.handling != null || st.words) {
    next.form = {
      ...s.form,
      buffers: st.buffers ? { ...st.buffers } : s.form.buffers,
      handling: st.handling ?? s.form.handling,
      values: { ...s.form.values, ...(st.words ?? {}) },
    };
  }
  const names = new Set(s.curves.map((c) => c.name));
  for (const key of ["overview", "focus"]) {
    if (!st[key]) continue;
    const v = { ...s[key], ...st[key] };
    if (st[key].curves) v.curves = st[key].curves.filter((n) => names.has(n));
    next[key] = v;
  }
  if (st.style) next.style = { ...s.style, ...st.style };
  if (st.target) next.target = { ...st.target, how: "saved" };
  return { state: next, notes };
}
