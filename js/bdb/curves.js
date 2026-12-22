// The chromatogram as BDB stores it: a few channels as vectors on one shared, regular volume
// axis, so BDB can draw the run without the export. Derived from the export alone (nothing the
// person set), so the same export gives the same `curves` every time. The areas, baselines and
// figures on the page keep using the full-resolution curves; this is only what is sent.
//
// The shape (a member of the reading) and its rules are in docs/curves.md.
import { uvChannels } from "../areas.js";

/** The number of points on the axis, for every run (fewer only when the run has fewer points). */
export const CURVE_POINTS = 4000;
/** BDB refuses more than this many points or channels. */
export const MAX_POINTS = 8000;
export const MAX_CHANNELS = 12;

// Units as BDB takes them, and what to multiply an export's unit by to get there.
const UV_UNITS = { mau: 1, au: 1000 };
const COND_UNITS = { "ms/cm": 1, "us/cm": 0.001, "µs/cm": 0.001, "μs/cm": 0.001, "s/m": 10 };
const PERCENT_UNITS = { "%": 1 };
const PH_UNITS = { ph: 1 };
const PRESSURE_UNITS = { mpa: 1, bar: 0.1, kpa: 0.001, pa: 1e-6, psi: 0.00689475729 };

const unitKey = (u) => String(u ?? "").trim().toLowerCase();

/** The factor taking `unit` to the one BDB takes, or null when the unit is not recognised. */
export function unitFactor(table, unit) {
  const k = unitKey(unit);
  return Object.hasOwn(table, k) ? table[k] : null;
}

// Each kind: how a curve is found, the unit BDB takes, and the units that convert to it.
const KINDS = [
  { kind: "conductivity", unit: "mS/cm", units: COND_UNITS, is: (n) => n === "Cond" },
  { kind: "conc_b", unit: "%", units: PERCENT_UNITS, is: (n) => n === "Conc B" },
  { kind: "ph", unit: "pH", units: PH_UNITS, is: (n) => n === "pH" },
  { kind: "delta_column_pressure", unit: "MPa", units: PRESSURE_UNITS, is: (n) => /^DeltaC pressure$/i.test(n) },
];

/** A value to 6 significant figures (BDB keeps single precision); never -0. */
export function sig6(v) {
  const r = Number(v.toPrecision(6));
  return r === 0 ? 0 : r;
}

// A curve's points as finite [volume, value] pairs, volume non-decreasing.
function points(curve, factor) {
  const v = [];
  const y = [];
  let last = -Infinity;
  for (let i = 0; i < curve.volume.length; i++) {
    const x = curve.volume[i];
    const a = curve.amplitude[i] * factor;
    if (!Number.isFinite(x) || !Number.isFinite(a) || x < last) continue;
    last = x;
    v.push(x);
    y.push(a);
  }
  return { v, y };
}

/**
 * One channel's values at start + i x step for i in 0..count-1, by linear interpolation between
 * its own neighbouring points; null where the grid point is outside its recorded range.
 * `p` is { v, y }: volumes ascending (equal volumes allowed; the later point wins), values.
 */
export function resample(p, start, step, count) {
  const n = p.v.length;
  const tol = Math.abs(step) * 1e-9;
  const out = new Array(count);
  let j = 0; // p.v[j] <= x < p.v[j + 1]
  for (let i = 0; i < count; i++) {
    const x = start + i * step;
    if (n === 0 || x < p.v[0] - tol || x > p.v[n - 1] + tol) {
      out[i] = null;
      continue;
    }
    while (j < n - 1 && p.v[j + 1] <= x) j++;
    let value;
    if (j >= n - 1 || x <= p.v[j]) value = p.y[Math.min(j, n - 1)];
    else {
      const t = (x - p.v[j]) / (p.v[j + 1] - p.v[j]);
      value = p.y[j] + t * (p.y[j + 1] - p.y[j]);
    }
    out[i] = sig6(value);
  }
  return out;
}

/**
 * The curves member of the reading, and the words for anything left out:
 *   { curves, notes }   curves is null when no channel could be sent
 * Every curve of the export has volume against it, so none needs a time-to-volume mapping.
 */
export function buildCurves(result) {
  const notes = [];
  const picked = []; // { kind, nm?, unit, p, order }
  const skip = (name, why) => notes.push(`The ${name} curve was not sent as a vector: ${why}.`);

  // UV, one per wavelength; the lowest channel number when two record the same one
  const seen = new Set();
  for (const c of uvChannels(result)) {
    if (c.curve.derivedFrom != null) continue;
    if (seen.has(c.nm)) {
      skip(c.name, `another channel already records ${c.nm} nm`);
      continue;
    }
    const f = unitFactor(UV_UNITS, c.curve.unit);
    if (f === null) {
      skip(c.name, `its unit "${c.curve.unit}" is not one it can convert to mAU`);
      continue;
    }
    seen.add(c.nm);
    picked.push({ kind: "uv", nm: c.nm, unit: "mAU", p: points(c.curve, f), rank: [0, c.nm] });
  }
  KINDS.forEach((k, ki) => {
    const found = result.curves.find((c) => c.derivedFrom == null && k.is(String(c.name ?? "").trim()));
    if (!found) return;
    const f = unitFactor(k.units, found.unit);
    if (f === null) {
      skip(found.name, `its unit "${found.unit}" is not one it can convert to ${k.unit}`);
      return;
    }
    picked.push({ kind: k.kind, unit: k.unit, p: points(found, f), rank: [ki + 1, 0] });
  });

  const usable = picked.filter((c) => c.p.v.length >= 2 && c.p.v[c.p.v.length - 1] > c.p.v[0]);
  for (const c of picked) if (!usable.includes(c)) skip(c.kind === "uv" ? `UV ${c.nm} nm` : c.kind, "it records fewer than two distinct volumes");
  usable.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]);
  const channels = usable.slice(0, MAX_CHANNELS);
  if (!channels.length) return { curves: null, notes };

  const start = Math.min(...channels.map((c) => c.p.v[0]));
  const end = Math.max(...channels.map((c) => c.p.v[c.p.v.length - 1]));
  const finest = Math.max(...channels.map((c) => c.p.v.length));
  const count = Math.max(2, Math.min(CURVE_POINTS, finest));
  const step = (end - start) / (count - 1);
  const cv = result.info?.ColumnVolume;
  return {
    curves: {
      axis: { unit: "ml", start, step, count },
      column_volume_ml: typeof cv === "number" && Number.isFinite(cv) ? cv : null,
      channels: channels.map((c) => ({
        kind: c.kind,
        ...(c.kind === "uv" ? { nm: c.nm } : {}),
        unit: c.unit,
        values: resample(c.p, start, step, count),
      })),
    },
    notes,
  };
}

/** What a share or save carries for this page state: nothing for the tour's example run. */
export function curvesToSend(s) {
  if (!s?.run || s.example) return { curves: null, notes: [] };
  return buildCurves(s.run);
}
